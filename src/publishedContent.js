import MarkdownIt from 'markdown-it';

const imageFilenamePattern = /^[0-9a-f-]{36}\.(?:png|jpg|webp)$/;
const imagePath = /^\/api\/v1\/(?:tips|content)\/images\/([0-9a-f-]{36}\.(?:png|jpg|webp))$/;
const imageReferenceGlobal = /\/api\/v1\/(?:tips|content)\/images\/([0-9a-f-]{36}\.(?:png|jpg|webp))/g;
const sha256Pattern = /^[0-9a-f]{64}$/i;

const allowedInternalRoutes = new Set([
  'schedule',
  'progress',
  'rate',
  'campus-card',
  'classroom',
  'library',
  'campus-map',
  'otp',
  'notifications/announcements',
  'notifications/tips',
  'settings/webvpn',
  'settings/feedback',
  'settings/about',
  'settings/changelog',
]);

const internalRouteCatalog = [
  { route: 'shuyo://schedule', label: '课表' },
  { route: 'shuyo://progress', label: '成绩与进度' },
  { route: 'shuyo://rate', label: '课评' },
  { route: 'shuyo://campus-card', label: '校园卡' },
  { route: 'shuyo://classroom', label: '空教室' },
  { route: 'shuyo://library', label: '图书馆预约' },
  { route: 'shuyo://campus-map', label: '校园地图' },
  { route: 'shuyo://otp', label: '动态口令' },
  { route: 'shuyo://notifications/announcements', label: '系统公告' },
  { route: 'shuyo://notifications/tips', label: '使用提示' },
  { route: 'shuyo://settings/webvpn', label: 'WebVPN 设置' },
  { route: 'shuyo://settings/feedback', label: '问题与反馈' },
  { route: 'shuyo://settings/about', label: '关于与检查更新' },
  { route: 'shuyo://settings/changelog', label: '更新日志' },
];

const ANNOUNCEMENT_LEVELS = new Set(['normal', 'important', 'urgent']);
const PLATFORMS = new Set(['android', 'ios']);
const ANDROID_RELEASE_STATUSES = new Set(['draft', 'published', 'paused']);
const IOS_RELEASE_STATUSES = new Set(['draft', 'reviewing', 'phased', 'published', 'paused']);
const IOS_PROMPT_MODES = new Set(['manual_only', 'auto_when_store_ready', 'auto_direct']);

const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true });

function parseTimestamp(value) {
  if (!value) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function nowMs(now = Date.now()) {
  if (now instanceof Date) return now.getTime();
  return Number.isFinite(now) ? now : Date.now();
}

function parseBeijingDateTime(value, label = '时间') {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) {
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) throw new Error(`${label}格式无效。`);
    return date.toISOString();
  }
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?$/.exec(text);
  if (!match) throw new Error(`${label}格式无效。`);
  const iso = `${match[1]}T${match[2]}:${match[3] ?? '00'}+08:00`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error(`${label}格式无效。`);
  return date.toISOString();
}

function formatBeijingDateTimeLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}T${byType.hour}:${byType.minute}`;
}

function isAllowedHref(raw) {
  const href = String(raw ?? '').trim();
  if (!href) return false;
  if (href.startsWith('shuyo://')) {
    const target = href.slice('shuyo://'.length).replace(/^\/+|\/+$/g, '');
    return allowedInternalRoutes.has(target);
  }
  if (href.startsWith('mailto:')) {
    return href.length > 'mailto:'.length && !/[\s<>]/.test(href);
  }
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateRichMarkdown(source, { maxLength = 12000, label = '正文' } = {}) {
  const text = String(source ?? '');
  if (text.length > maxLength) throw new Error(`${label}不能超过 ${maxLength} 个字符。`);
  if (/\]\(\s*(?:javascript|vbscript|data|file):/i.test(text)) {
    throw new Error('正文链接只允许使用 HTTPS、mailto 或已支持的 shuyo:// 站内地址。');
  }
  const blocks = markdown.parse(text, {});
  function inspect(tokens) {
    for (const token of tokens) {
      if (token.type === 'image' && !imagePath.test(token.attrGet('src') ?? '')) {
        throw new Error('图片只允许使用后台上传后生成的地址。');
      }
      if (token.type === 'link_open') {
        const href = token.attrGet('href') ?? '';
        if (!isAllowedHref(href)) {
          throw new Error('正文链接只允许使用 HTTPS、mailto 或已支持的 shuyo:// 站内地址。');
        }
      }
      if (token.children) inspect(token.children);
    }
  }
  inspect(blocks);
  return text;
}

function validateTipMarkdown(source) {
  return validateRichMarkdown(source, { maxLength: 12000, label: '提示正文' });
}

function renderRichMarkdown(source, { validate = true, maxLength = 12000, label = '正文' } = {}) {
  const text = String(source ?? '');
  if (validate) validateRichMarkdown(text, { maxLength, label });
  return markdown.render(text);
}

function renderTipMarkdown(source) {
  validateTipMarkdown(source);
  return markdown.render(source);
}

function stripMarkdown(source, maxLength = 240) {
  let text = String(source ?? '');
  text = text.replace(/!\[[^\]]*\]\([^)]+\)/g, '[图片]');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ' '));
  text = text.replace(/^#{1,6}\s+/gm, '');
  text = text.replace(/^>\s?/gm, '');
  text = text.replace(/^[-*+]\s+/gm, '· ');
  text = text.replace(/[`*_~]/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (maxLength > 0 && text.length > maxLength) {
    return `${text.slice(0, maxLength - 1)}…`;
  }
  return text;
}

function extractReferencedImages(text) {
  const matches = new Set();
  for (const match of String(text ?? '').matchAll(imageReferenceGlobal)) {
    matches.add(match[1]);
  }
  return matches;
}

function visible(item) {
  return item.active !== false && item.status !== 'draft' && !item.deletedAt;
}

function ordered(items) {
  return [...items].sort((a, b) =>
    (Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0)) ||
    String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

function publicItems(items) {
  return ordered(items.filter(visible));
}

function isAnnouncementPublished(item) {
  if (!item || item.deletedAt) return false;
  if (item.status) return item.status === 'published';
  return item.active !== false;
}

function announcementLifecycleState(item, now = Date.now()) {
  if (!item || item.deletedAt) return 'deleted';
  if (!isAnnouncementPublished(item)) return 'draft';
  const current = nowMs(now);
  const starts = parseTimestamp(item.startsAt);
  if (starts !== null && starts > current) return 'scheduled';
  const expires = parseTimestamp(item.expiresAt);
  if (expires !== null && expires <= current) return 'expired';
  return 'live';
}

function isAnnouncementLive(item, now = Date.now()) {
  return announcementLifecycleState(item, now) === 'live';
}

function isReminderActive(item, now = Date.now()) {
  if (!isAnnouncementLive(item, now)) return false;
  const level = item.level ?? 'normal';
  if (level === 'normal') return false;
  const current = nowMs(now);
  const reminderExpires = parseTimestamp(item.reminderExpiresAt);
  if (reminderExpires !== null && reminderExpires <= current) return false;
  return true;
}

function normalizePlatformParam(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  return PLATFORMS.has(value) ? value : null;
}

function normalizeBuildParam(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const parsed = Number.parseInt(String(raw), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function matchesAnnouncementTarget(item, { platform = null, build = null } = {}) {
  const target = item?.target ?? {};
  const platforms = Array.isArray(target.platforms) && target.platforms.length
    ? target.platforms
    : ['android', 'ios'];
  if (platform && !platforms.includes(platform)) return false;
  if (build !== null) {
    if (Number.isInteger(target.minBuild) && target.minBuild > 0 && build < target.minBuild) {
      return false;
    }
    if (Number.isInteger(target.maxBuild) && target.maxBuild > 0 && build > target.maxBuild) {
      return false;
    }
  }
  return true;
}

function publicAnnouncements(items, { platform = null, build = null, now = Date.now() } = {}) {
  return ordered(
    items.filter((item) =>
      isAnnouncementLive(item, now) && matchesAnnouncementTarget(item, { platform, build }))
  );
}

function latestAnnouncement(items, { now = Date.now(), platform = null, build = null } = {}) {
  return [...items]
    .filter((item) =>
      isReminderActive(item, now) &&
      item.legacyPromptEnabled === true &&
      matchesAnnouncementTarget(item, { platform, build }))
    .sort((a, b) =>
      String(b.publishedAt ?? b.createdAt ?? '')
        .localeCompare(String(a.publishedAt ?? a.createdAt ?? '')))[0] ?? null;
}

function publicAnnouncementSummary(item, now = Date.now()) {
  const reminderActive = isReminderActive(item, now);
  return {
    id: item.id,
    title: item.title,
    content: item.content,
    plainSummary: item.plainSummary || stripMarkdown(item.content),
    active: true,
    level: item.level ?? 'normal',
    reminderActive,
    reminderRevision: Number(item.reminderRevision ?? 1),
    bannerDismissible: item.bannerDismissible !== false,
    popupOnUrgent: Boolean(item.popupOnUrgent),
    confirmDelaySeconds: Number(item.confirmDelaySeconds ?? 0),
    startsAt: item.startsAt ?? null,
    reminderExpiresAt: item.reminderExpiresAt ?? null,
    expiresAt: item.expiresAt ?? null,
    publishedAt: item.publishedAt ?? item.createdAt ?? null,
    target: {
      platforms: Array.isArray(item.target?.platforms) && item.target.platforms.length
        ? item.target.platforms
        : ['android', 'ios'],
      minBuild: item.target?.minBuild ?? null,
      maxBuild: item.target?.maxBuild ?? null,
    },
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function legacyPublicAnnouncement(item) {
  if (!item) return null;
  return {
    id: item.id,
    title: item.title,
    content: item.plainSummary || stripMarkdown(item.content, 0),
    active: true,
    createdAt: item.publishedAt ?? item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function buildNoticesBootstrap(items, { platform = null, build = null, now = Date.now() } = {}) {
  const live = publicAnnouncements(items, { platform, build, now });
  const mapped = live.map((item) => publicAnnouncementSummary(item, now));
  const activeBanners = mapped.filter((item) => item.reminderActive && item.level === 'urgent');
  const activePopups = mapped.filter((item) =>
    item.reminderActive && (item.level === 'important' || (item.level === 'urgent' && item.popupOnUrgent)));
  const latestPublishedAt = mapped.reduce((latest, item) => {
    const candidate = item.publishedAt ?? item.createdAt ?? '';
    return candidate > latest ? candidate : latest;
  }, '') || null;

  return {
    publishedIds: mapped.map((item) => item.id),
    itemsMeta: mapped.map((item) => ({
      id: item.id,
      level: item.level,
      reminderActive: item.reminderActive,
      reminderRevision: item.reminderRevision,
      publishedAt: item.publishedAt ?? item.createdAt,
    })),
    latestPublishedAt,
    activeBanners,
    activePopups,
  };
}

function releaseSortCompare(a, b) {
  return (Number(b.build ?? 0) - Number(a.build ?? 0)) ||
    String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
}

function isReleaseVisibleForPlatform(release, platform) {
  if (!release || release.deletedAt) return false;
  if (platform === 'android') {
    return release.android?.status === 'published';
  }
  if (platform === 'ios') {
    return release.ios?.status === 'published' || release.ios?.status === 'phased';
  }
  return release.android?.status === 'published' ||
    release.ios?.status === 'published' ||
    release.ios?.status === 'phased';
}

function publicReleaseEntry(release, updatePolicy) {
  const androidArtifacts = {};
  for (const [abi, artifact] of Object.entries(release.android?.artifacts ?? {})) {
    if (artifact?.url) {
      androidArtifacts[abi] = {
        url: artifact.url,
        sha256: artifact.sha256 || '',
        sizeBytes: Number.isFinite(artifact.sizeBytes) && artifact.sizeBytes > 0
          ? artifact.sizeBytes
          : null,
      };
    }
  }
  const iosNoLink = Boolean(release.ios?.noDownloadLink);
  const resolvedAppStoreUrl = iosNoLink
    ? ''
    : (release.ios?.appStoreUrl || updatePolicy?.ios?.defaultAppStoreUrl || '');

  return {
    id: release.id,
    version: release.version,
    build: release.build,
    title: release.title || `ShuYo ${release.version}`,
    changelog: release.changelog || '',
    plainSummary: release.plainSummary || stripMarkdown(release.changelog || ''),
    publishedAt: release.android?.publishedAt ?? release.ios?.publishedAt ?? release.createdAt,
    createdAt: release.createdAt,
    updatedAt: release.updatedAt,
    android: {
      status: release.android?.status ?? 'draft',
      build: Number(release.android?.build ?? release.build),
      publishedAt: release.android?.publishedAt ?? null,
      artifacts: androidArtifacts,
      fallbackUrl: release.android?.fallbackUrl || '',
    },
    ios: {
      status: release.ios?.status ?? 'draft',
      version: release.ios?.version || release.version,
      build: Number(release.ios?.build ?? release.build),
      publishedAt: release.ios?.publishedAt ?? null,
      promptMode: release.ios?.promptMode || 'auto_when_store_ready',
      noDownloadLink: iosNoLink,
      appStoreUrl: resolvedAppStoreUrl,
    },
  };
}

function publicReleases(releases, updatePolicy, { platform = null } = {}) {
  return [...(releases ?? [])]
    .filter((item) => isReleaseVisibleForPlatform(item, platform))
    .sort((a, b) => {
      if (platform === 'android') {
        return (Number(b.android?.build ?? b.build) - Number(a.android?.build ?? a.build)) ||
          releaseSortCompare(a, b);
      }
      if (platform === 'ios') {
        return (Number(b.ios?.build ?? b.build) - Number(a.ios?.build ?? a.build)) ||
          releaseSortCompare(a, b);
      }
      return releaseSortCompare(a, b);
    })
    .map((item) => publicReleaseEntry(item, updatePolicy));
}

function latestPublishedAndroidRelease(state) {
  const items = publicReleases(state.releases, state.updatePolicy, { platform: 'android' });
  return items[0] ?? null;
}

function latestPublishedIosRelease(state) {
  const items = publicReleases(state.releases, state.updatePolicy, { platform: 'ios' });
  return items[0] ?? null;
}

function buildUpdateBootstrap(state, { platform = 'android' } = {}) {
  const resolvedPlatform = platform === 'ios' ? 'ios' : 'android';
  const policy = state.updatePolicy?.[resolvedPlatform] ?? {};
  const latest = resolvedPlatform === 'ios'
    ? latestPublishedIosRelease(state)
    : latestPublishedAndroidRelease(state);

  return {
    platform: resolvedPlatform,
    promptEnabled: policy.promptEnabled !== false,
    minSupportedBuild: Number(policy.minSupportedBuild ?? 0),
    snoozeDays: Number(policy.snoozeDays ?? 3),
    allowedDownloadHosts: resolvedPlatform === 'android'
      ? [...(policy.allowedDownloadHosts ?? [])]
      : [],
    latest,
  };
}

function primaryAndroidDownloadUrl(release) {
  if (!release) return '';
  const artifacts = release.android?.artifacts ?? {};
  return artifacts['arm64-v8a']?.url ||
    Object.values(artifacts).find((entry) => entry?.url)?.url ||
    release.android?.fallbackUrl ||
    '';
}

function isImagePubliclyReferenced(state, filename, now = Date.now()) {
  if (!imageFilenamePattern.test(filename)) return false;
  const check = (text) => extractReferencedImages(text).has(filename);

  if ((state.tips ?? []).some((item) => !item.deletedAt && item.active !== false && check(item.content))) {
    return true;
  }
  if ((state.announcements ?? []).some((item) => isAnnouncementLive(item, now) && check(item.content))) {
    return true;
  }
  if ((state.releases ?? []).some((item) => isReleaseVisibleForPlatform(item, null) && check(item.changelog))) {
    return true;
  }
  return false;
}

function nextSortOrder(items) {
  return Math.min(0, ...items.map((item) => Number(item.sortOrder ?? 0))) - 10;
}

function moveItem(items, id, direction) {
  const orderedItems = publicItems(items);
  const index = orderedItems.findIndex((item) => item.id === id);
  if (index < 0) return false;
  const target = index + (direction === 'up' ? -1 : direction === 'down' ? 1 : 0);
  if (target < 0 || target >= orderedItems.length) return false;
  const [item] = orderedItems.splice(index, 1);
  orderedItems.splice(target, 0, item);
  orderedItems.forEach((entry, position) => { entry.sortOrder = position * 10; });
  return true;
}

function imageType(buffer) {
  if (buffer.length >= 24 &&
      buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      buffer.toString('ascii', 12, 16) === 'IHDR') return 'png';
  if (buffer.length >= 4 && buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255])) &&
      buffer.subarray(-2).equals(Buffer.from([255, 217]))) return 'jpg';
  if (buffer.length >= 16 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function validateHttpsUrl(value, label) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`${label}格式无效。`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label}必须使用 HTTPS 地址。`);
  }
  return text;
}

function validateSha256(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  if (!sha256Pattern.test(text)) {
    throw new Error('SHA-256 校验和必须为 64 位十六进制字符。');
  }
  return text;
}

export {
  ANDROID_RELEASE_STATUSES,
  ANNOUNCEMENT_LEVELS,
  IOS_PROMPT_MODES,
  IOS_RELEASE_STATUSES,
  PLATFORMS,
  allowedInternalRoutes,
  announcementLifecycleState,
  buildNoticesBootstrap,
  buildUpdateBootstrap,
  extractReferencedImages,
  formatBeijingDateTimeLocal,
  imageFilenamePattern,
  imagePath,
  imageType,
  internalRouteCatalog,
  isAllowedHref,
  isAnnouncementLive,
  isAnnouncementPublished,
  isImagePubliclyReferenced,
  isReleaseVisibleForPlatform,
  isReminderActive,
  latestAnnouncement,
  latestPublishedAndroidRelease,
  latestPublishedIosRelease,
  legacyPublicAnnouncement,
  matchesAnnouncementTarget,
  moveItem,
  nextSortOrder,
  normalizeBuildParam,
  normalizePlatformParam,
  ordered,
  parseBeijingDateTime,
  primaryAndroidDownloadUrl,
  publicAnnouncementSummary,
  publicAnnouncements,
  publicItems,
  publicReleaseEntry,
  publicReleases,
  releaseSortCompare,
  renderRichMarkdown,
  renderTipMarkdown,
  stripMarkdown,
  validateHttpsUrl,
  validateRichMarkdown,
  validateSha256,
  validateTipMarkdown,
  visible,
};
