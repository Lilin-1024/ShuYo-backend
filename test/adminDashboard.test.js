import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  engagementStore.recordPresence(s1.accountId);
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
