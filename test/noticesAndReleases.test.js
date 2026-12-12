import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const directory = mkdtempSync(path.join(os.tmpdir(), 'shuyo-v2-notices-releases-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = directory;
process.env.COOKIE_SECRET = 'test-cookie-secret';
process.env.COOKIE_SECURE = 'false';
process.env.STUDENT_ID_HMAC_SECRET = '11'.repeat(32);
process.env.STUDENT_ID_ENCRYPTION_KEY = '22'.repeat(32);

// Seed a v1 db.json before loading server to test automatic migration & no-resurrection!
const legacyDb = {
  meta: {
    appName: 'ShuYo',
    latestVersion: '1.0.1',
    latestBuild: 27,
    forceUpdate: false,
    updateTitle: '发现新版本',
    updateMessage: '旧版更新说明',
    downloadUrl: 'https://download.shuyo.work/ShuYo-v1.0.1.apk',
    noticeText: '冗余旧通告',
    publishedAt: '2026-11-01T08:00:00.000Z',
    updatedAt: '2026-11-01T08:00:00.000Z',
  },
  announcements: [
    {
      id: 'ann_legacy_a',
      title: '历史旧公告 A',
      content: '这是存量旧公告',
      active: true,
      sortOrder: 0,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
  ],
  tips: [],
  feedback: [],
  blockedFeedbackDevices: [],
  presence: {},
};
writeFileSync(path.join(directory, 'db.json'), JSON.stringify(legacyDb, null, 2));

const { app, adminStore, studentIdentityStore } = await import('../src/server.js');
const { readState } = await import('../src/store.js');

function cookie(response, name) {
  return response.headers.getSetCookie().map((value) => value.split(';')[0])
    .find((value) => value.startsWith(name + '='));
}

test('v2 announcements lifecycle, targeting, markdown links, releases, safety guards and legacy compatibility', async () => {
  adminStore.bootstrap('owner', 'a long private password');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (route, session = '', extraHeaders = {}) => fetch(base + route, {
    redirect: 'manual',
    headers: { ...(session ? { cookie: session } : {}), ...extraHeaders },
  });
  const post = (route, session, fields) => {
    const body = new URLSearchParams();
    for (const [key, val] of Object.entries(fields)) {
      if (Array.isArray(val)) {
        for (const entry of val) body.append(key, entry);
      } else {
        body.append(key, String(val));
      }
    }
    return fetch(base + route, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: session, 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  };

  try {
    // 1. Legacy v1 migration: old announcement A stays in public list, NEVER pops up!
    const initialBootRes = await get('/api/v1/bootstrap?platform=android&build=27&protocol=2');
    assert.equal(initialBootRes.status, 200);
    assert.equal(initialBootRes.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    const initialEtag = initialBootRes.headers.get('etag');
    assert.ok(initialEtag);
    assert.equal((await get('/api/v1/bootstrap?platform=android&build=27&protocol=2', '', {
      'if-none-match': initialEtag,
    })).status, 304);

    const initialBoot = (await initialBootRes.json()).data;
    assert.equal(initialBoot.protocolVersion, 2);
    assert.equal(initialBoot.latestAnnouncement, null);
    assert.equal(initialBoot.version.announcement, null);
    assert.equal(initialBoot.version.latestVersion, '1.0.1');
    assert.equal(initialBoot.version.latestBuild, 27);
    assert.equal(initialBoot.version.noticeText, '');
    assert.deepEqual(initialBoot.notices.publishedIds, ['ann_legacy_a']);
    assert.deepEqual(initialBoot.notices.activeBanners, []);
    assert.deepEqual(initialBoot.notices.activePopups, []);

    // Modern CSS & JS assets are served for login and admin shell
    assert.equal((await get('/admin/assets/admin.css')).status, 200);
    assert.equal((await get('/admin/assets/admin.js')).status, 200);

    // Login as admin
    const loginPage = await get('/admin/login');
    const loginCsrf = /name="_csrf" value="([^"]+)"/.exec(await loginPage.text())[1];
    const loginRes = await post('/admin/login', cookie(loginPage, 'shuyo_admin_login_csrf'), {
      username: 'owner', password: 'a long private password', _csrf: loginCsrf,
    });
    assert.equal(loginRes.status, 302);
    const session = cookie(loginRes, 'shuyo_admin_session');
    const annListHtml = await (await get('/admin/announcements', session)).text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(annListHtml)[1];

    // New editor page renders cleanly with CSRF
    const newEditorHtml = await (await get('/admin/announcements/new', session)).text();
    assert.match(newEditorHtml, /新建公告/);
    assert.match(newEditorHtml, /shuyo:\/\/schedule/);

    // 2. Link & image validation + live preview endpoint
    assert.equal((await post('/admin/announcements', session, {
      title: '坏链接', content: '[点我](javascript:alert(1))', level: 'normal', active: 'true', _csrf: csrf,
    })).status, 400);
    assert.equal((await post('/admin/announcements', session, {
      title: '未授权站内链接', content: '[点我](shuyo://admin-secret)', level: 'normal', active: 'true', _csrf: csrf,
    })).status, 400);
    assert.equal((await post('/admin/announcements', session, {
      title: '非 HTTPS 外链', content: '[点我](http://example.com)', level: 'normal', active: 'true', _csrf: csrf,
    })).status, 400);

    // Upload content image
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLytAAAAABJRU5ErkJggg==',
      'base64'
    );
    const imgForm = new FormData();
    imgForm.set('_csrf', csrf);
    imgForm.set('image', new Blob([pngBytes], { type: 'image/png' }), 'notice.png');
    const imgUpload = await fetch(base + '/admin/content/images', {
      method: 'POST', redirect: 'manual',
      headers: { cookie: session, accept: 'application/json' },
      body: imgForm,
    });
    assert.equal(imgUpload.status, 200);
    const contentImgUrl = (await imgUpload.json()).data.url;
    assert.match(contentImgUrl, /^\/api\/v1\/content\/images\/[0-9a-f-]+\.png$/);
    // Unreferenced image returns 404 publicly
    assert.equal((await get(contentImgUrl)).status, 404);

    // Live Markdown preview endpoint
    const previewRes = await fetch(base + '/admin/preview/markdown', {
      method: 'POST',
      headers: { cookie: session, 'content-type': 'application/json' },
      body: JSON.stringify({ _csrf: csrf, content: `**加粗** [课表](shuyo://schedule) ![图](${contentImgUrl})` }),
    });
    assert.equal(previewRes.status, 200);
    const previewJson = await previewRes.json();
    assert.equal(previewJson.success, true);
    assert.match(previewJson.html, /<strong>加粗<\/strong>/);
    assert.match(previewJson.html, /\/admin\/content\/images\//);

    // 3. Publish important announcement B (with legacy prompt & confirm delay & Android <= 27 targeting)
    assert.equal((await post('/admin/announcements', session, {
      title: '重要通告 B',
      content: `请查看 [课表](shuyo://schedule) 和 [官网](https://shuyo.work)\n\n![说明](${contentImgUrl})`,
      level: 'important',
      confirmDelaySeconds: '3',
      legacyPromptEnabled: 'true',
      platforms: ['android'],
      maxBuild: '27',
      active: 'true',
      _csrf: csrf,
    })).status, 302);

    let state = await readState();
    const annB = state.announcements.find((item) => item.title === '重要通告 B');
    assert.ok(annB);
    assert.equal(annB.reminderRevision, 1);
    assert.equal(annB.confirmDelaySeconds, 3);
    // Referenced image is now publicly accessible!
    assert.equal((await get(contentImgUrl)).status, 200);

    // Android build 27 sees B in activePopups AND legacy latestAnnouncement (plain text!)
    const bootAndroid27 = (await (await get('/api/v1/bootstrap?platform=android&build=27&protocol=2')).json()).data;
    assert.equal(bootAndroid27.notices.activePopups.length, 1);
    assert.equal(bootAndroid27.notices.activePopups[0].id, annB.id);
    assert.equal(bootAndroid27.notices.activePopups[0].confirmDelaySeconds, 3);
    assert.equal(bootAndroid27.latestAnnouncement.id, annB.id);
    assert.doesNotMatch(bootAndroid27.latestAnnouncement.content, /shuyo:\/\//);

    // Android build 28 & iOS build 27 do NOT see B (targeted to android <= 27)
    const bootAndroid28 = (await (await get('/api/v1/bootstrap?platform=android&build=28&protocol=2')).json()).data;
    assert.equal(bootAndroid28.notices.activePopups.length, 0);
    const bootIos27 = (await (await get('/api/v1/bootstrap?platform=ios&build=27&protocol=2')).json()).data;
    assert.equal(bootIos27.notices.activePopups.length, 0);

    // 4. Silent edit keeps reminderRevision=1; reNotify edit increments to 2
    assert.equal((await post(`/admin/announcements/${annB.id}/edit`, session, {
      title: '重要通告 B（改错字）',
      content: annB.content,
      level: 'important',
      confirmDelaySeconds: '3',
      legacyPromptEnabled: 'true',
      platforms: ['android'],
      maxBuild: '27',
      _csrf: csrf,
    })).status, 302);
    state = await readState();
    assert.equal(state.announcements.find((i) => i.id === annB.id).reminderRevision, 1);

    assert.equal((await post(`/admin/announcements/${annB.id}/edit`, session, {
      title: '重要通告 B（重大变更）',
      content: annB.content,
      level: 'important',
      confirmDelaySeconds: '3',
      legacyPromptEnabled: 'true',
      platforms: ['android'],
      maxBuild: '27',
      reNotify: 'true',
      _csrf: csrf,
    })).status, 302);
    state = await readState();
    assert.equal(state.announcements.find((i) => i.id === annB.id).reminderRevision, 2);

    // 5. Stop reminder keeps B in public list, stops popup & legacyAnnouncement (A does NOT resurrect!)
    assert.equal((await post(`/admin/announcements/${annB.id}/stop-reminder`, session, {
      _csrf: csrf,
    })).status, 302);
    const bootAfterStop = (await (await get('/api/v1/bootstrap?platform=android&build=27&protocol=2')).json()).data;
    assert.equal(bootAfterStop.latestAnnouncement, null);
    assert.equal(bootAfterStop.notices.activePopups.length, 0);
    assert.ok(bootAfterStop.notices.publishedIds.includes(annB.id));
    assert.ok(bootAfterStop.notices.publishedIds.includes('ann_legacy_a'));

    // 6. Urgent banner + scheduled future announcement + expired reminder window
    assert.equal((await post('/admin/announcements', session, {
      title: '紧急故障横幅',
      content: '教务系统临时维护',
      level: 'urgent',
      bannerDismissible: 'true',
      popupOnUrgent: 'false',
      active: 'true',
      _csrf: csrf,
    })).status, 302);
    assert.equal((await post('/admin/announcements', session, {
      title: '未来定时公告',
      content: '明天生效',
      level: 'important',
      startsAt: '2099-01-01T08:00',
      active: 'true',
      _csrf: csrf,
    })).status, 302);
    assert.equal((await post('/admin/announcements', session, {
      title: '提醒已过期但列表可见',
      content: '维护已结束存档',
      level: 'urgent',
      reminderExpiresAt: '2020-01-01T08:00',
      active: 'true',
      _csrf: csrf,
    })).status, 302);

    const bootUrgent = (await (await get('/api/v1/bootstrap?platform=android&build=28&protocol=2')).json()).data;
    assert.equal(bootUrgent.notices.activeBanners.length, 1);
    assert.equal(bootUrgent.notices.activeBanners[0].title, '紧急故障横幅');
    assert.equal(bootUrgent.notices.activePopups.length, 0);
    const latestState = await readState();
    const scheduledItem = latestState.announcements.find((i) => i.title === '未来定时公告');
    assert.ok(!bootUrgent.notices.publishedIds.includes(scheduledItem.id));
    const archivedItem = latestState.announcements.find((i) => i.title === '提醒已过期但列表可见');
    assert.ok(bootUrgent.notices.publishedIds.includes(archivedItem.id));

    // 7. Releases & dual-platform update policy + safety guards
    const validSha = 'a'.repeat(64);
    assert.equal((await post('/admin/releases', session, {
      version: '1.1.0',
      build: '28',
      title: 'ShuYo 1.1.0',
      changelog: '### 新增\n- 全新公告系统\n- 应用内更新',
      androidStatus: 'published',
      androidApkUrl: 'https://download.shuyo.work/ShuYo-v1.1.0.apk',
      androidSha256: validSha,
      androidSizeBytes: '25000000',
      androidFallbackUrl: 'https://github.com/shuosc/ShuYo/releases/tag/v1.1.0',
      iosStatus: 'reviewing',
      iosPromptMode: 'auto_when_store_ready',
      _csrf: csrf,
    })).status, 302);

    // Reject invalid SHA-256
    assert.equal((await post('/admin/releases', session, {
      version: '1.1.1',
      build: '29',
      androidStatus: 'draft',
      androidApkUrl: 'https://download.shuyo.work/ShuYo-v1.1.1.apk',
      androidSha256: 'not-a-sha',
      iosStatus: 'draft',
      _csrf: csrf,
    })).status, 400);

    // Android bootstrap gets 1.1.0 with SHA-256 artifact; iOS bootstrap does NOT see reviewing 1.1.0!
    const bootAndroidRel = (await (await get('/api/v1/bootstrap?platform=android&build=27&protocol=2')).json()).data;
    assert.equal(bootAndroidRel.update.latest.version, '1.1.0');
    assert.equal(bootAndroidRel.update.latest.android.artifacts['arm64-v8a'].sha256, validSha);
    assert.equal(bootAndroidRel.version.latestVersion, '1.1.0');
    assert.equal(bootAndroidRel.version.latestBuild, 28);

    const bootIosReviewing = (await (await get('/api/v1/bootstrap?platform=ios&build=27&protocol=2')).json()).data;
    assert.equal(bootIosReviewing.update.latest, null);

    // Safety guard: cannot set minSupportedBuild higher than latest published build (28 -> reject 29; iOS has none -> reject 1)
    assert.equal((await post('/admin/version/policy', session, {
      androidPromptEnabled: 'true',
      androidMinSupportedBuild: '29',
      androidSnoozeDays: '3',
      iosPromptEnabled: 'true',
      iosMinSupportedBuild: '0',
      iosSnoozeDays: '3',
      _csrf: csrf,
    })).status, 400);

    // Valid policy update: Android minSupportedBuild = 20
    assert.equal((await post('/admin/version/policy', session, {
      androidPromptEnabled: 'true',
      androidMinSupportedBuild: '20',
      androidSnoozeDays: '5',
      iosPromptEnabled: 'true',
      iosMinSupportedBuild: '0',
      iosSnoozeDays: '3',
      iosDefaultAppStoreUrl: 'https://apps.apple.com/cn/app/shuyo/id6818388248',
      _csrf: csrf,
    })).status, 302);

    // Switch iOS to published with noDownloadLink=true -> exposes empty appStoreUrl
    const rel110 = (await readState()).releases.find((item) => item.version === '1.1.0');
    assert.equal((await post(`/admin/releases/${rel110.id}/edit`, session, {
      version: '1.1.0',
      build: '28',
      title: 'ShuYo 1.1.0',
      changelog: '### 新增\n- 全新公告系统',
      androidStatus: 'published',
      androidApkUrl: 'https://download.shuyo.work/ShuYo-v1.1.0.apk',
      androidSha256: validSha,
      iosStatus: 'published',
      iosPromptMode: 'auto_direct',
      iosNoDownloadLink: 'true',
      _csrf: csrf,
    })).status, 302);

    const bootIosNoLink = (await (await get('/api/v1/bootstrap?platform=ios&build=27&protocol=2')).json()).data;
    assert.equal(bootIosNoLink.update.latest.ios.status, 'published');
    assert.equal(bootIosNoLink.update.latest.ios.noDownloadLink, true);
    assert.equal(bootIosNoLink.update.latest.ios.appStoreUrl, '');

    // /api/v1/releases returns published changelog history
    const releasesAndroid = (await (await get('/api/v1/releases?platform=android')).json()).data;
    assert.equal(releasesAndroid.length, 2); // 1.1.0 + migrated 1.0.1
    assert.equal(releasesAndroid[0].version, '1.1.0');

    // Pausing Android 1.1.0 falls back to 1.0.1 (build 27 >= minSupportedBuild 20), and updates legacy meta!
    assert.equal((await post(`/admin/releases/${rel110.id}/channel-status`, session, {
      channel: 'android', status: 'paused', _csrf: csrf,
    })).status, 302);
    const bootAndroidPaused = (await (await get('/api/v1/bootstrap?platform=android&build=27&protocol=2')).json()).data;
    assert.equal(bootAndroidPaused.update.latest.version, '1.0.1');
    assert.equal(bootAndroidPaused.version.latestBuild, 27);

    // Safety guard: cannot pause 1.0.1 while android minSupportedBuild=20!
    const rel101 = (await readState()).releases.find((item) => item.version === '1.0.1');
    assert.equal((await post(`/admin/releases/${rel101.id}/channel-status`, session, {
      channel: 'android', status: 'paused', _csrf: csrf,
    })).status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    adminStore.close();
    studentIdentityStore.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
