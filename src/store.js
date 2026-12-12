import crypto from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  ANDROID_RELEASE_STATUSES,
  ANNOUNCEMENT_LEVELS,
  IOS_PROMPT_MODES,
  IOS_RELEASE_STATUSES,
  PLATFORMS,
  latestPublishedAndroidRelease,
  primaryAndroidDownloadUrl,
  stripMarkdown,
} from './publishedContent.js';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const dbPath = path.join(dataDir, 'db.json');
let mutationQueue = Promise.resolve();

const DEFAULT_ANDROID_DOWNLOAD_HOSTS = [
  'download.shuyo.work',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
];
const DEFAULT_IOS_APP_STORE_URL =
  process.env.DEFAULT_IOS_APP_STORE_URL ?? 'https://apps.apple.com/cn/app/shuyo/id6818388248';

function nowIso() {
  return new Date().toISOString();
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toOptionalPositiveInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function toOptionalIso(value) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function defaultMeta() {
  const now = nowIso();
  return {
    appName: process.env.APP_NAME ?? 'ShuYo',
    latestVersion: process.env.DEFAULT_VERSION ?? '0.1.0',
    latestBuild: toInt(process.env.DEFAULT_BUILD, 1),
    forceUpdate: false,
    updateTitle: process.env.DEFAULT_UPDATE_TITLE ?? '发现新版本',
    updateMessage: process.env.DEFAULT_UPDATE_MESSAGE ?? '欢迎使用 ShuYo。',
    downloadUrl: process.env.DEFAULT_DOWNLOAD_URL ?? '',
    noticeText: '',
    publishedAt: now,
    updatedAt: now,
  };
}

function defaultUpdatePolicy() {
  return {
    android: {
      promptEnabled: true,
      minSupportedBuild: 0,
      snoozeDays: 3,
      allowedDownloadHosts: [...DEFAULT_ANDROID_DOWNLOAD_HOSTS],
    },
    ios: {
      promptEnabled: true,
      minSupportedBuild: 0,
      snoozeDays: 3,
      defaultAppStoreUrl: DEFAULT_IOS_APP_STORE_URL,
    },
  };
}

function defaultState() {
  return {
    schemaVersion: 2,
    meta: defaultMeta(),
    updatePolicy: defaultUpdatePolicy(),
    releases: [],
    announcements: [],
    tips: [],
    feedback: [],
    blockedFeedbackDevices: [],
    presence: {},
  };
}

function normalizeBlockedFeedbackDevices(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set();
  return value
    .map((item) => ({
      deviceId: String(item?.deviceId ?? '').trim(),
      blockedAt: item?.blockedAt ?? nowIso(),
    }))
    .filter((item) => {
      if (!item.deviceId || seen.has(item.deviceId)) {
        return false;
      }
      seen.add(item.deviceId);
      return true;
    });
}

function normalizeAnnouncement(raw) {
  const deletedAt = toOptionalIso(raw?.deletedAt);
  const status = deletedAt
    ? 'draft'
    : (raw?.status === 'draft' || raw?.status === 'published')
      ? raw.status
      : (raw?.active === false ? 'draft' : 'published');
  const level = ANNOUNCEMENT_LEVELS.has(raw?.level) ? raw.level : 'normal';
  const rawPlatforms = Array.isArray(raw?.target?.platforms)
    ? raw.target.platforms.filter((item) => PLATFORMS.has(item))
    : [];
  const platforms = rawPlatforms.length ? [...new Set(rawPlatforms)] : ['android', 'ios'];
  const minBuild = toOptionalPositiveInt(raw?.target?.minBuild);
  const maxBuild = toOptionalPositiveInt(raw?.target?.maxBuild);
  const content = String(raw?.content ?? '');
  const createdAt = toOptionalIso(raw?.createdAt) ?? nowIso();
  const updatedAt = toOptionalIso(raw?.updatedAt) ?? createdAt;
  const publishedAt = toOptionalIso(raw?.publishedAt) ?? (status === 'published' ? createdAt : null);
  const delayRaw = toInt(raw?.confirmDelaySeconds, 0);
  const confirmDelaySeconds = Math.min(Math.max(delayRaw, 0), 10);
  const reminderRevision = Math.max(1, toInt(raw?.reminderRevision, 1));

  return {
    id: String(raw?.id ?? makeId('ann')),
    title: String(raw?.title ?? ''),
    content,
    plainSummary: String(raw?.plainSummary ?? '').trim() || stripMarkdown(content),
    status,
    active: status === 'published' && !deletedAt,
    level,
    bannerDismissible: raw?.bannerDismissible !== false,
    popupOnUrgent: Boolean(raw?.popupOnUrgent),
    confirmDelaySeconds,
    legacyPromptEnabled: Boolean(raw?.legacyPromptEnabled),
    reminderRevision,
    startsAt: toOptionalIso(raw?.startsAt),
    reminderExpiresAt: toOptionalIso(raw?.reminderExpiresAt),
    expiresAt: toOptionalIso(raw?.expiresAt),
    publishedAt,
    target: {
      platforms,
      minBuild,
      maxBuild: maxBuild !== null && minBuild !== null && maxBuild < minBuild ? minBuild : maxBuild,
    },
    sortOrder: Number.isFinite(Number(raw?.sortOrder)) ? Number(raw.sortOrder) : 0,
    createdAt,
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

function normalizeArtifacts(rawArtifacts) {
  const result = {};
  if (!rawArtifacts || typeof rawArtifacts !== 'object' || Array.isArray(rawArtifacts)) {
    return result;
  }
  for (const [abi, entry] of Object.entries(rawArtifacts)) {
    const cleanAbi = String(abi ?? '').trim();
    const url = String(entry?.url ?? '').trim();
    if (!cleanAbi || !url) continue;
    const sizeRaw = toInt(entry?.sizeBytes, 0);
    result[cleanAbi] = {
      url,
      sha256: String(entry?.sha256 ?? '').trim().toLowerCase(),
      sizeBytes: sizeRaw > 0 ? sizeRaw : null,
    };
  }
  return result;
}

function normalizeRelease(raw) {
  const createdAt = toOptionalIso(raw?.createdAt) ?? nowIso();
  const updatedAt = toOptionalIso(raw?.updatedAt) ?? createdAt;
  const deletedAt = toOptionalIso(raw?.deletedAt);
  const version = String(raw?.version ?? '0.1.0').trim() || '0.1.0';
  const build = Math.max(1, toInt(raw?.build, 1));
  const changelog = String(raw?.changelog ?? '');
  const androidStatus = ANDROID_RELEASE_STATUSES.has(raw?.android?.status)
    ? raw.android.status
    : 'draft';
  const iosStatus = IOS_RELEASE_STATUSES.has(raw?.ios?.status)
    ? raw.ios.status
    : 'draft';
  const iosPromptMode = IOS_PROMPT_MODES.has(raw?.ios?.promptMode)
    ? raw.ios.promptMode
    : 'auto_when_store_ready';

  return {
    id: String(raw?.id ?? makeId('rel')),
    version,
    build,
    title: String(raw?.title ?? '').trim() || `ShuYo ${version}`,
    changelog,
    plainSummary: String(raw?.plainSummary ?? '').trim() || stripMarkdown(changelog),
    createdAt,
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
    android: {
      status: deletedAt ? 'draft' : androidStatus,
      build: Math.max(1, toInt(raw?.android?.build, build)),
      publishedAt: toOptionalIso(raw?.android?.publishedAt) ??
        (androidStatus === 'published' ? createdAt : null),
      artifacts: normalizeArtifacts(raw?.android?.artifacts),
      fallbackUrl: String(raw?.android?.fallbackUrl ?? '').trim(),
    },
    ios: {
      status: deletedAt ? 'draft' : iosStatus,
      version: String(raw?.ios?.version ?? '').trim() || version,
      build: Math.max(1, toInt(raw?.ios?.build, build)),
      publishedAt: toOptionalIso(raw?.ios?.publishedAt) ??
        ((iosStatus === 'published' || iosStatus === 'phased') ? createdAt : null),
      promptMode: iosPromptMode,
      noDownloadLink: Boolean(raw?.ios?.noDownloadLink),
      appStoreUrl: String(raw?.ios?.appStoreUrl ?? '').trim(),
    },
  };
}

function normalizeUpdatePolicy(raw) {
  const defaults = defaultUpdatePolicy();
  const androidRaw = raw?.android ?? {};
  const iosRaw = raw?.ios ?? {};
  const rawHosts = Array.isArray(androidRaw.allowedDownloadHosts)
    ? androidRaw.allowedDownloadHosts.map((host) => String(host ?? '').trim().toLowerCase()).filter(Boolean)
    : [];

  return {
    android: {
      promptEnabled: androidRaw.promptEnabled !== false,
      minSupportedBuild: Math.max(0, toInt(androidRaw.minSupportedBuild, 0)),
      snoozeDays: Math.min(Math.max(1, toInt(androidRaw.snoozeDays, 3)), 30),
      allowedDownloadHosts: rawHosts.length ? [...new Set(rawHosts)] : defaults.android.allowedDownloadHosts,
    },
    ios: {
      promptEnabled: iosRaw.promptEnabled !== false,
      minSupportedBuild: Math.max(0, toInt(iosRaw.minSupportedBuild, 0)),
      snoozeDays: Math.min(Math.max(1, toInt(iosRaw.snoozeDays, 3)), 30),
      defaultAppStoreUrl: iosRaw.defaultAppStoreUrl !== undefined
        ? String(iosRaw.defaultAppStoreUrl ?? '').trim()
        : defaults.ios.defaultAppStoreUrl,
    },
  };
}

function syncLegacyMeta(state) {
  const latestAndroid = latestPublishedAndroidRelease(state);
  if (!latestAndroid) {
    state.meta.latestBuild = 0;
    state.meta.forceUpdate = false;
    state.meta.downloadUrl = '';
    state.meta.noticeText = '';
    return;
  }
  state.meta.latestVersion = latestAndroid.version;
  state.meta.latestBuild = latestAndroid.android.build;
  state.meta.forceUpdate = state.updatePolicy.android.minSupportedBuild > 0 &&
    state.updatePolicy.android.minSupportedBuild >= latestAndroid.android.build;
  state.meta.updateTitle = latestAndroid.title || `ShuYo ${latestAndroid.version}`;
  state.meta.updateMessage = latestAndroid.plainSummary || stripMarkdown(latestAndroid.changelog);
  state.meta.downloadUrl = primaryAndroidDownloadUrl(latestAndroid);
  state.meta.noticeText = '';
  state.meta.publishedAt = latestAndroid.android.publishedAt ?? latestAndroid.publishedAt ?? state.meta.publishedAt;
}

function migrateLegacyMetaToRelease(meta) {
  if (!meta || !meta.latestVersion) return [];
  const hasRealContent = Boolean(
    meta.downloadUrl ||
    meta.latestBuild > 1 ||
    (meta.latestVersion && meta.latestVersion !== '0.1.0')
  );
  if (!hasRealContent) return [];
  const publishedAt = toOptionalIso(meta.publishedAt) ?? nowIso();
  const url = String(meta.downloadUrl ?? '').trim();
  const isApk = /\.apk(?:$|\?)/i.test(url) && url.startsWith('https://');
  return [
    normalizeRelease({
      id: 'rel_legacy_initial',
      version: meta.latestVersion,
      build: meta.latestBuild,
      title: meta.updateTitle || `ShuYo ${meta.latestVersion}`,
      changelog: meta.updateMessage || '',
      createdAt: publishedAt,
      updatedAt: toOptionalIso(meta.updatedAt) ?? publishedAt,
      android: {
        status: 'published',
        build: meta.latestBuild,
        publishedAt,
        artifacts: isApk ? { 'arm64-v8a': { url, sha256: '', sizeBytes: null } } : {},
        fallbackUrl: isApk ? '' : url,
      },
      ios: {
        status: 'draft',
        version: meta.latestVersion,
        build: meta.latestBuild,
        promptMode: 'auto_when_store_ready',
        noDownloadLink: false,
        appStoreUrl: '',
      },
    }),
  ];
}

function normalizeState(raw) {
  const defaults = defaultState();
  const meta = {
    ...defaults.meta,
    ...(raw?.meta ?? {}),
  };

  meta.latestBuild = toInt(meta.latestBuild, defaults.meta.latestBuild);
  meta.forceUpdate = Boolean(meta.forceUpdate);
  meta.appName = String(meta.appName ?? defaults.meta.appName);
  meta.updateTitle = String(meta.updateTitle ?? defaults.meta.updateTitle);
  meta.updateMessage = String(meta.updateMessage ?? defaults.meta.updateMessage);
  meta.downloadUrl = String(meta.downloadUrl ?? defaults.meta.downloadUrl);
  meta.noticeText = String(meta.noticeText ?? '');
  meta.publishedAt = meta.publishedAt ?? defaults.meta.publishedAt;
  meta.updatedAt = meta.updatedAt ?? defaults.meta.updatedAt;

  const updatePolicy = normalizeUpdatePolicy(raw?.updatePolicy);
  const announcements = Array.isArray(raw?.announcements)
    ? raw.announcements.map(normalizeAnnouncement)
    : [];
  const releases = Array.isArray(raw?.releases)
    ? raw.releases.map(normalizeRelease)
    : migrateLegacyMetaToRelease(raw?.meta);
  const tips = Array.isArray(raw?.tips) ? raw.tips : [];
  const feedback = Array.isArray(raw?.feedback) ? raw.feedback : [];
  const blockedFeedbackDevices = normalizeBlockedFeedbackDevices(raw?.blockedFeedbackDevices);
  const presence = raw?.presence && typeof raw.presence === 'object' && !Array.isArray(raw.presence)
    ? raw.presence
    : {};

  const normalized = {
    schemaVersion: 2,
    meta,
    updatePolicy,
    releases,
    announcements,
    tips,
    feedback,
    blockedFeedbackDevices,
    presence,
  };
  if (releases.length > 0) {
    syncLegacyMeta(normalized);
  }
  return normalized;
}

async function ensureStorage() {
  await mkdir(dataDir, { recursive: true });

  try {
    await readFile(dbPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      await saveState(defaultState());
      return;
    }
    throw error;
  }
}

async function readState() {
  await ensureStorage();
  try {
    const raw = await readFile(dbPath, 'utf8');
    if (!raw.trim()) {
      return defaultState();
    }
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      const defaults = defaultState();
      await saveState(defaults);
      return defaults;
    }
    throw error;
  }
}

async function saveState(state) {
  await mkdir(dataDir, { recursive: true });
  const normalized = normalizeState(state);
  normalized.meta.updatedAt = nowIso();

  const tmpPath = `${dbPath}.${crypto.randomUUID()}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  await rename(tmpPath, dbPath);
  return normalized;
}

async function mutateState(mutator) {
  const task = mutationQueue.then(async () => {
    const state = await readState();
    const result = await mutator(state);
    await saveState(state);
    return result;
  });
  mutationQueue = task.catch(() => {});
  return task;
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function hashToken(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export {
  DEFAULT_ANDROID_DOWNLOAD_HOSTS,
  DEFAULT_IOS_APP_STORE_URL,
  dataDir,
  dbPath,
  ensureStorage,
  hashToken,
  makeId,
  mutateState,
  normalizeAnnouncement,
  normalizeRelease,
  normalizeState,
  nowIso,
  readState,
  saveState,
  syncLegacyMeta,
  toInt,
  toOptionalPositiveInt,
};
