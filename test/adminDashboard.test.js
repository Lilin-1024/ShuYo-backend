import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const directory = mkdtempSync(path.join(os.tmpdir(), 'shuyo-dashboard-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = directory;
process.env.COOKIE_SECRET = 'test-cookie-secret';
process.env.COOKIE_SECURE = 'false';
process.env.PRESENCE_HMAC_SECRET = 'test-presence-secret';
process.env.STUDENT_ID_HMAC_SECRET = '11'.repeat(32);
process.env.STUDENT_ID_ENCRYPTION_KEY = '22'.repeat(32);
process.env.SHARE_DATA_KEY = '33'.repeat(32);

const {
  app,
  adminStore,
  studentIdentityStore,
  engagementStore,
  reviewStore,
} = await import('../src/server.js');
const { EngagementStore } = await import('../src/engagementStore.js');

function csrf(html) {
  const match = /name="_csrf" value="([^"]+)"/.exec(html);
  assert.ok(match, 'expected CSRF token');
  return match[1];
}

function cookie(response, name) {
  const value = response.headers.getSetCookie()
    .map((item) => item.split(';')[0])
    .find((item) => item.startsWith(name + '='));
  assert.ok(value, 'expected cookie ' + name);
  return value;
}

test('EngagementStore presenceTrend computes 14-day series, delta and new accounts today', () => {
  const store = new EngagementStore({ filename: ':memory:', hmacSecret: 'trend-secret' });
  const now = new Date('2026-12-13T04:00:00Z'); // 2026-12-13 12:00 CST
  store.recordPresence('acc-1', new Date('2026-12-11T04:00:00Z')); // 2 days ago
  store.recordPresence('acc-2', new Date('2026-12-12T04:00:00Z')); // yesterday
  store.recordPresence('acc-1', new Date('2026-12-13T02:00:00Z')); // returning today
  store.recordPresence('acc-3', new Date('2026-12-13T03:00:00Z')); // brand new today

  const stats = store.presenceStats(now);
  assert.deepEqual(stats, { active1d: 2, active3d: 3, active7d: 3, total: 3 });

  const trend = store.presenceTrend(14, now);
  assert.equal(trend.series.length, 14);
  assert.equal(trend.todayCount, 2);
  assert.equal(trend.yesterdayCount, 1);
  assert.equal(trend.deltaVsYesterday, 1);
  assert.equal(trend.newToday, 1);
  assert.equal(trend.peak, 2);
  assert.equal(trend.series[13].isToday, true);
  assert.equal(trend.series[13].count, 2);
  assert.equal(trend.series[12].count, 1);
  store.close();
});

test('EngagementStore migrates v1 database to v2 and tracks version/platform distribution cleanly', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'shuyo-eng-migrate-'));
  const dbFile = path.join(dir, 'engagement.sqlite');
  try {
    // Seed a real v1 engagement.sqlite schema with one existing presence account
    const seedDb = new DatabaseSync(dbFile);
    seedDb.exec(`
      CREATE TABLE feedback (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, title TEXT NOT NULL,
        content TEXT NOT NULL, contact TEXT NOT NULL, app_version TEXT NOT NULL,
        platform TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','replied','closed')),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE feedback_replies (
        id TEXT PRIMARY KEY, feedback_id TEXT NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
        author TEXT NOT NULL, author_id TEXT NOT NULL, message TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE feedback_blocks (
        account_id TEXT PRIMARY KEY, blocked_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE presence_accounts (
        account_key TEXT PRIMARY KEY, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE presence_days (
        day TEXT NOT NULL, account_key TEXT NOT NULL REFERENCES presence_accounts(account_key) ON DELETE CASCADE,
        PRIMARY KEY(day, account_key)
      ) STRICT;
      PRAGMA user_version = 1;
    `);
    seedDb.prepare(
      'INSERT INTO presence_accounts(account_key, first_seen_at, last_seen_at) VALUES (?, ?, ?)'
    ).run('preexisting-key', '2026-12-01T00:00:00.000Z', '2026-12-10T00:00:00.000Z');
    seedDb.prepare(
      'INSERT INTO presence_days(day, account_key) VALUES (?, ?)'
    ).run('2026-12-10', 'preexisting-key');
    seedDb.close();

    const store = new EngagementStore({ filename: dbFile, hmacSecret: 'migrate-secret' });
    const now = new Date('2026-12-13T04:00:00Z');
    // Legacy user without version
    store.recordPresence('legacy-user', now);
    // New 1.1.0 Android user
    store.recordPresence('android-user', now, { appVersion: '1.1.0', appBuild: 28, platform: 'android' });
    // Newer 1.2.0 iOS user, later sending an empty heartbeat from an old secondary device shouldn't erase 1.2.0
    store.recordPresence('ios-user', now, { appVersion: '1.2.0', appBuild: 30, platform: 'ios' });
    store.recordPresence('ios-user', now);
    // Dirty values are safely ignored and fall back to legacy bucket
    store.recordPresence('dirty-user', now, { appVersion: '<script>1.0</script>', appBuild: -5, platform: 'windows' });

    const dist = store.versionDistribution(now);
    // 7d window includes preexisting-key (2026-12-10) + 4 today users = 5
    assert.equal(dist.active7d.total, 5);
    assert.deepEqual(
      dist.active7d.versions.map((v) => [v.label, v.count, v.isLegacy]),
      [
        ['1.2.0', 1, false],
        ['1.1.0', 1, false],
        ['< 1.1.0', 3, true],
      ]
    );
    assert.equal(dist.active7d.platforms.android, 1);
    assert.equal(dist.active7d.platforms.ios, 1);
    assert.equal(dist.active7d.platforms.unknown, 3);
    // 1d window has only the 4 today users
    assert.equal(dist.active1d.total, 4);
    assert.equal(dist.all.total, 5);

    // Once legacy-user upgrades to 1.1.0, they migrate cleanly out of < 1.1.0 without duplicating count
    store.recordPresence('legacy-user', now, { appVersion: '1.1.0', appBuild: 28, platform: 'android' });
    const afterUpgrade = store.versionDistribution(now);
    assert.equal(afterUpgrade.active1d.total, 4);
    assert.deepEqual(
      afterUpgrade.active1d.versions.map((v) => [v.label, v.count]),
      [
        ['1.2.0', 1],
        ['1.1.0', 2],
        ['< 1.1.0', 1],
      ]
    );
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dashboard displays 1/3/7/all user metrics and merges app + course-review pending feedback for superadmin only', async () => {
  const ownerId = adminStore.bootstrap('owner', 'a long private password');
  adminStore.createAdmin(ownerId, 'editor', 'another long password', 'content');

  reviewStore.importCatalog([{
    课程号: 'CS101',
    课程名称: '程序设计基础',
    上课教师工号: 'T01',
    上课教师姓名: '王老师',
    教学班ID: 'S101',
  }], '2026-2027-2');
  const unitId = reviewStore.course('CS101').units[0].id;

  const s1 = studentIdentityStore.createSession({ studentId: '23111111' });
  const s2 = studentIdentityStore.createSession({ studentId: '23222222' });
  engagementStore.recordPresence(s1.accountId, new Date(), {
    appVersion: '1.1.0',
    appBuild: 28,
    platform: 'android',
  });
  engagementStore.recordPresence(s2.accountId);

  const appOpen = engagementStore.createFeedback(s1.accountId, {
    title: '课表同步偶发超时',
    content: '早八打开课表刷新较慢',
    contact: '',
    appVersion: '1.0.1',
    platform: 'android',
  });
  const appClosed = engagementStore.createFeedback(s2.accountId, {
    title: '旧问题已解决',
    content: '已经好了',
    contact: '',
    appVersion: '1.0.0',
    platform: 'ios',
  });
  engagementStore.closeFeedback(appClosed.id, s2.accountId);

  const rateOpen = reviewStore.createFeedback(s2.accountId, {
    kind: 'incorrect',
    unitId,
    content: '教师职称需要更正',
    appVersion: '1.0.1',
    platform: 'ios',
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (route, sessionCookie) => fetch(base + route, {
    redirect: 'manual',
    headers: { cookie: sessionCookie },
  });
  const post = (route, sessionCookie, body) => fetch(base + route, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: sessionCookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  async function login(username, password) {
    const page = await fetch(base + '/admin/login');
    const res = await post('/admin/login', cookie(page, 'shuyo_admin_login_csrf'), {
      username,
      password,
      _csrf: csrf(await page.text()),
    });
    assert.equal(res.status, 302);
    return cookie(res, 'shuyo_admin_session');
  }

  try {
    const ownerCookie = await login('owner', 'a long private password');
    const editorCookie = await login('editor', 'another long password');

    // Superadmin dashboard: all 4 user windows + merged pending count (1 app + 1 rate = 2) + both items in inbox
    const ownerHtml = await (await get('/admin', ownerCookie)).text();
    assert.match(ownerHtml, /近 1 日活跃（今日）/);
    assert.match(ownerHtml, /近 3 日活跃/);
    assert.match(ownerHtml, /近 7 日活跃/);
    assert.match(ownerHtml, /累计已核验用户/);
    assert.match(ownerHtml, /近 14 日活跃趋势/);
    assert.match(ownerHtml, /版本分布/);
    assert.match(ownerHtml, /v1\.1\.0/);
    assert.match(ownerHtml, /&lt; 1\.1\.0/);
    assert.match(ownerHtml, /Android 1 \(100%\)/);

    // Heartbeat endpoint accepts both empty body (legacy) and JSON version payload
    const hbRes = await fetch(base + '/api/v1/student/presence/heartbeat', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${s2.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ appVersion: '1.1.0', appBuild: 28, platform: 'ios' }),
    });
    assert.equal(hbRes.status, 204);
    const updatedDist = engagementStore.versionDistribution();
    assert.equal(updatedDist.active1d.platforms.ios, 1);
    assert.equal(updatedDist.active1d.legacyCount, 0);
    assert.match(ownerHtml, /应用反馈 1 · 课评反馈 1/);
    assert.match(ownerHtml, new RegExp(`/admin/feedback/${appOpen.id}`));
    assert.match(ownerHtml, new RegExp(`/admin/rate/feedback/${rateOpen.id}`));
    assert.match(ownerHtml, /课表同步偶发超时/);
    assert.match(ownerHtml, /教师职称需要更正/);
    assert.match(ownerHtml, /程序设计基础/);
    assert.match(ownerHtml, /2026-2027-2/);
    // Sidebar badges appear for both channels
    assert.match(ownerHtml, /href="\/admin\/feedback"[\s\S]*?nav-badge warn[^>]*>1</);
    assert.match(ownerHtml, /href="\/admin\/rate\/feedback"[\s\S]*?nav-badge warn[^>]*>1</);

    // Content editor dashboard: all 4 user windows, ONLY app pending feedback, zero mention of 课评
    const editorHtml = await (await get('/admin', editorCookie)).text();
    assert.match(editorHtml, /近 1 日活跃（今日）/);
    assert.match(editorHtml, /近 3 日活跃/);
    assert.match(editorHtml, /近 7 日活跃/);
    assert.match(editorHtml, /累计已核验用户/);
    assert.match(editorHtml, /课表同步偶发超时/);
    assert.doesNotMatch(editorHtml, /课评/);
    assert.doesNotMatch(editorHtml, /教师职称需要更正/);

    // /admin/feedback status filter tabs
    const openOnlyHtml = await (await get('/admin/feedback?status=open', ownerCookie)).text();
    assert.match(openOnlyHtml, /课表同步偶发超时/);
    assert.doesNotMatch(openOnlyHtml, /旧问题已解决/);
    const closedOnlyHtml = await (await get('/admin/feedback?status=closed', ownerCookie)).text();
    assert.match(closedOnlyHtml, /旧问题已解决/);
    assert.doesNotMatch(closedOnlyHtml, /课表同步偶发超时/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    engagementStore.close();
    reviewStore.close();
    studentIdentityStore.close();
    adminStore.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
