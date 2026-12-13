import crypto from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function dateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?$/;
const VALID_PLATFORMS = new Set(['android', 'ios']);

function sanitizeAppVersion(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 24 || !VERSION_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function sanitizeAppBuild(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value).trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000000) return null;
  return parsed;
}

function sanitizePlatform(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return VALID_PLATFORMS.has(normalized) ? normalized : null;
}

function compareSemverDesc(a, b) {
  const parse = (v) => String(v).split('-')[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return String(b).localeCompare(String(a));
}

class EngagementStore {
  constructor({ filename, hmacSecret }) {
    if (typeof hmacSecret !== 'string' || !hmacSecret.trim() || hmacSecret.startsWith('change-')) {
      throw new Error('PRESENCE_HMAC_SECRET must be configured');
    }
    this.hmacSecret = hmacSecret;
    if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename, { timeout: 5000 });
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
    const version = Number(this.db.prepare('PRAGMA user_version').get().user_version);
    if (version > 2) throw new Error(`Unsupported engagement database version: ${version}`);
    if (version === 0) this.db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE feedback (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, title TEXT NOT NULL,
        content TEXT NOT NULL, contact TEXT NOT NULL, app_version TEXT NOT NULL,
        platform TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','replied','closed')),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX feedback_account_idx ON feedback(account_id, created_at DESC);
      CREATE TABLE feedback_replies (
        id TEXT PRIMARY KEY, feedback_id TEXT NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
        author TEXT NOT NULL, author_id TEXT NOT NULL, message TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX feedback_replies_feedback_idx ON feedback_replies(feedback_id, created_at);
      CREATE TABLE feedback_blocks (
        account_id TEXT PRIMARY KEY, blocked_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE presence_accounts (
        account_key TEXT PRIMARY KEY, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
        last_app_version TEXT, last_app_build INTEGER, last_platform TEXT
      ) STRICT;
      CREATE TABLE presence_days (
        day TEXT NOT NULL, account_key TEXT NOT NULL REFERENCES presence_accounts(account_key) ON DELETE CASCADE,
        PRIMARY KEY(day, account_key)
      ) STRICT;
      PRAGMA user_version = 2;
      COMMIT;
    `);
    if (version === 1) this.db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE presence_accounts ADD COLUMN last_app_version TEXT;
      ALTER TABLE presence_accounts ADD COLUMN last_app_build INTEGER;
      ALTER TABLE presence_accounts ADD COLUMN last_platform TEXT;
      PRAGMA user_version = 2;
      COMMIT;
    `);
  }

  transaction(callback) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  accountKey(accountId) {
    return crypto.createHmac('sha256', this.hmacSecret).update(accountId).digest('hex');
  }

  recordPresence(accountId, now = new Date(), clientInfo = null) {
    const key = this.accountKey(accountId);
    const at = now.toISOString();
    const day = dateKey(now);
    const appVersion = sanitizeAppVersion(clientInfo?.appVersion);
    const appBuild = sanitizeAppBuild(clientInfo?.appBuild);
    const platform = sanitizePlatform(clientInfo?.platform);
    this.transaction(() => {
      this.db.prepare(`INSERT INTO presence_accounts(
          account_key, first_seen_at, last_seen_at, last_app_version, last_app_build, last_platform
        )
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_key) DO UPDATE SET
          last_seen_at = excluded.last_seen_at,
          last_app_version = COALESCE(excluded.last_app_version, presence_accounts.last_app_version),
          last_app_build = COALESCE(excluded.last_app_build, presence_accounts.last_app_build),
          last_platform = COALESCE(excluded.last_platform, presence_accounts.last_platform)`)
        .run(key, at, at, appVersion, appBuild, platform);
      this.db.prepare('INSERT OR IGNORE INTO presence_days(day, account_key) VALUES (?, ?)').run(day, key);
    });
  }

  presenceStats(now = new Date()) {
    const today = dateKey(now);
    const start = (days) => dateKey(new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86400000));
    const count = (days) => this.db.prepare('SELECT COUNT(DISTINCT account_key) AS n FROM presence_days WHERE day BETWEEN ? AND ?')
      .get(start(days), today).n;
    return {
      active1d: count(1), active3d: count(3), active7d: count(7),
      total: this.db.prepare('SELECT COUNT(*) AS n FROM presence_accounts').get().n
    };
  }

  presenceTrend(days = 14, now = new Date()) {
    const countDays = Math.max(1, Math.min(Number(days) || 14, 60));
    const today = dateKey(now);
    const todayUtc = Date.parse(`${today}T00:00:00Z`);
    const dayKeys = [];
    for (let i = countDays - 1; i >= 0; i -= 1) {
      dayKeys.push(dateKey(new Date(todayUtc - i * 86400000)));
    }
    const rows = this.db.prepare(
      'SELECT day, COUNT(DISTINCT account_key) AS n FROM presence_days WHERE day BETWEEN ? AND ? GROUP BY day'
    ).all(dayKeys[0], today);
    const countsByDay = new Map(rows.map((row) => [row.day, Number(row.n) || 0]));
    const series = dayKeys.map((day) => ({
      day,
      label: day.slice(5).replace('-', '/'),
      count: countsByDay.get(day) ?? 0,
      isToday: day === today,
    }));
    const todayStartIso = new Date(todayUtc - 8 * 3600000).toISOString();
    const tomorrowStartIso = new Date(todayUtc + 16 * 3600000).toISOString();
    const newToday = Number(this.db.prepare(
      'SELECT COUNT(*) AS n FROM presence_accounts WHERE first_seen_at >= ? AND first_seen_at < ?'
    ).get(todayStartIso, tomorrowStartIso)?.n ?? 0);
    const todayCount = series[series.length - 1]?.count ?? 0;
    const yesterdayCount = series.length >= 2 ? series[series.length - 2].count : 0;
    const peak = series.reduce((max, item) => Math.max(max, item.count), 0);
    const avg = series.length
      ? Math.round(series.reduce((sum, item) => sum + item.count, 0) / series.length)
      : 0;
    return {
      series,
      newToday,
      todayCount,
      yesterdayCount,
      deltaVsYesterday: todayCount - yesterdayCount,
      peak,
      avg,
    };
  }

  versionDistribution(now = new Date()) {
    const today = dateKey(now);
    const todayUtc = Date.parse(`${today}T00:00:00Z`);
    const dayStart = (days) => dateKey(new Date(todayUtc - (days - 1) * 86400000));

    const summarizeRows = (rows) => {
      const total = rows.length;
      const versionMap = new Map();
      let legacyCount = 0;
      const platforms = { android: 0, ios: 0, unknown: 0 };

      for (const row of rows) {
        const ver = sanitizeAppVersion(row.last_app_version);
        const build = sanitizeAppBuild(row.last_app_build) ?? 0;
        const plat = sanitizePlatform(row.last_platform);
        if (plat === 'android') platforms.android += 1;
        else if (plat === 'ios') platforms.ios += 1;
        else platforms.unknown += 1;

        if (!ver) {
          legacyCount += 1;
        } else {
          const entry = versionMap.get(ver) ?? {
            version: ver,
            label: ver,
            count: 0,
            isLegacy: false,
            maxBuild: 0,
          };
          entry.count += 1;
          if (build > entry.maxBuild) entry.maxBuild = build;
          versionMap.set(ver, entry);
        }
      }

      const versions = [...versionMap.values()]
        .sort((a, b) => compareSemverDesc(a.version, b.version) || b.maxBuild - a.maxBuild);
      if (legacyCount > 0) {
        versions.push({
          version: 'legacy',
          label: '< 1.1.0',
          count: legacyCount,
          isLegacy: true,
          maxBuild: 0,
        });
      }
      for (const item of versions) {
        item.percent = total > 0 ? Math.round((item.count / total) * 100) : 0;
      }

      const knownPlatformTotal = platforms.android + platforms.ios;
      return {
        total,
        knownCount: total - legacyCount,
        legacyCount,
        versions,
        platforms: {
          ...platforms,
          knownTotal: knownPlatformTotal,
          androidPercent: knownPlatformTotal > 0 ? Math.round((platforms.android / knownPlatformTotal) * 100) : 0,
          iosPercent: knownPlatformTotal > 0 ? Math.round((platforms.ios / knownPlatformTotal) * 100) : 0,
        },
      };
    };

    const rowsForDays = (days) => this.db.prepare(`
      SELECT a.last_app_version, a.last_app_build, a.last_platform
      FROM presence_accounts a
      WHERE EXISTS (
        SELECT 1 FROM presence_days d
        WHERE d.account_key = a.account_key AND d.day BETWEEN ? AND ?
      )
    `).all(dayStart(days), today);

    const allRows = this.db.prepare(
      'SELECT last_app_version, last_app_build, last_platform FROM presence_accounts'
    ).all();

    return {
      active1d: summarizeRows(rowsForDays(1)),
      active7d: summarizeRows(rowsForDays(7)),
      all: summarizeRows(allRows),
    };
  }

  openFeedbackCount() {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM feedback WHERE status = 'open'").get()?.n ?? 0);
  }

  isBlocked(accountId) {
    return Boolean(this.db.prepare('SELECT 1 FROM feedback_blocks WHERE account_id = ?').get(accountId));
  }

  setBlocked(accountId, blocked, now = new Date()) {
    if (blocked) this.db.prepare('INSERT OR IGNORE INTO feedback_blocks(account_id, blocked_at) VALUES (?, ?)')
      .run(accountId, now.toISOString());
    else this.db.prepare('DELETE FROM feedback_blocks WHERE account_id = ?').run(accountId);
  }

  listBlocks() {
    return this.db.prepare('SELECT account_id AS accountId, blocked_at AS blockedAt FROM feedback_blocks ORDER BY blocked_at DESC').all();
  }

  createFeedback(accountId, { title, content, contact, appVersion, platform }, now = new Date()) {
    return this.transaction(() => {
      if (this.isBlocked(accountId)) return { error: 'blocked' };
      const recent = this.db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE account_id = ? AND created_at >= ?')
        .get(accountId, new Date(now.getTime() - 10 * 60 * 1000).toISOString()).n;
      if (recent >= 5) return { error: 'rate_limited' };
      const id = `sf_${crypto.randomUUID()}`;
      const at = now.toISOString();
      this.db.prepare(`INSERT INTO feedback
        (id, account_id, title, content, contact, app_version, platform, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`)
        .run(id, accountId, title || '未命名反馈', content, contact, appVersion, platform, at, at);
      return { id, status: 'open', createdAt: at };
    });
  }

  rowToFeedback(row) {
    if (!row) return null;
    return {
      source: 'student', id: row.id, accountId: row.account_id,
      title: row.title, content: row.content, contact: row.contact,
      appVersion: row.app_version, platform: row.platform, status: row.status,
      createdAt: row.created_at, updatedAt: row.updated_at,
      blocked: this.isBlocked(row.account_id),
      replies: this.db.prepare(`SELECT id, author, message, created_at AS createdAt
        FROM feedback_replies WHERE feedback_id = ? ORDER BY created_at, rowid`).all(row.id)
    };
  }

  getFeedback(id, accountId = null) {
    const row = accountId === null
      ? this.db.prepare('SELECT * FROM feedback WHERE id = ?').get(id)
      : this.db.prepare('SELECT * FROM feedback WHERE id = ? AND account_id = ?').get(id, accountId);
    return this.rowToFeedback(row);
  }

  listFeedback(accountId = null) {
    const rows = accountId === null
      ? this.db.prepare('SELECT * FROM feedback ORDER BY created_at DESC').all()
      : this.db.prepare('SELECT * FROM feedback WHERE account_id = ? ORDER BY created_at DESC').all(accountId);
    return rows.map((row) => this.rowToFeedback(row));
  }

  closeFeedback(id, accountId, now = new Date()) {
    return this.db.prepare(`UPDATE feedback SET status = 'closed', updated_at = ?
      WHERE id = ? AND account_id = ? AND status != 'closed'`)
      .run(now.toISOString(), id, accountId).changes;
  }

  reply(id, { author, authorId, message, status }, now = new Date()) {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT id FROM feedback WHERE id = ?').get(id);
      if (!row) return false;
      const at = now.toISOString();
      this.db.prepare(`INSERT INTO feedback_replies(id, feedback_id, author, author_id, message, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(crypto.randomUUID(), id, author, authorId, message, at);
      this.db.prepare('UPDATE feedback SET status = ?, updated_at = ? WHERE id = ?')
        .run(status, at, id);
      return true;
    });
  }

  deleteAccount(accountId) {
    this.transaction(() => {
      this.db.prepare('DELETE FROM feedback WHERE account_id = ?').run(accountId);
      this.db.prepare('DELETE FROM feedback_blocks WHERE account_id = ?').run(accountId);
      this.db.prepare('DELETE FROM presence_accounts WHERE account_key = ?').run(this.accountKey(accountId));
    });
  }

  close() { this.db.close(); }
}

export { EngagementStore, dateKey };
