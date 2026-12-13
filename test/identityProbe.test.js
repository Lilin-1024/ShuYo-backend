import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchSchoolStudentId, probeSchoolIdentity } from '../src/identityProbe.js';

const expectedStudentId = '23123456';
const cookieHeader = 'JSESSIONID=fixture-session';
const home = '<input type="hidden" id="sessionUserKey" value="23123456" />';

test('JWXT reads the logged-in identity from the homepage, not academic progress', async () => {
  const result = await probeSchoolIdentity({
    cookieHeader: `${cookieHeader}; route=node-a; SHU_OAUTH2=not-for-jwxt; GS_SESSIONID=not-for-jwxt`,
    expectedStudentId,
    fetchImpl: async (url, request) => {
      assert.equal(url, 'https://jwxt.shu.edu.cn/jwglxt/xtgl/index_initMenu.html?jsdm=xs&echarts=1');
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.headers.cookie, `${cookieHeader}; route=node-a`);
      assert.equal(request.body, undefined);
      return new Response(home);
    }
  });
  assert.deepEqual(result, { status: 'verified', matchesLocal: true, maskedStudentId: '23****56' });
  assert.equal(JSON.stringify(result).includes(expectedStudentId), false);
});

for (const code of ['0', 0]) {
  test(`YJS reads data.userId with success code ${JSON.stringify(code)} and only the portal cookie`, async () => {
    const result = await probeSchoolIdentity({
      source: 'yjs',
      cookieHeader: 'GS_SESSIONID=fixture-portal; SHU_OAUTH2=not-for-yjs; JSESSIONID=not-for-yjs',
      expectedStudentId: '23ABC456',
      fetchImpl: async (url, request) => {
        assert.equal(url, 'https://yjs.shu.edu.cn/gsapp/sys/yjsemaphome/modules/pubWork/getUserInfo.do');
        assert.equal(request.method, 'POST');
        assert.equal(request.redirect, 'manual');
        assert.equal(request.headers.cookie, 'GS_SESSIONID=fixture-portal');
        assert.equal(request.body, undefined);
        return Response.json({ code, data: { userId: ' 23abc456 ' } });
      }
    });
    assert.deepEqual(result, { status: 'verified', matchesLocal: true, maskedStudentId: '23****56' });
  });
}

test('eportal reads data.userid from GetUserInfo without cookies', async () => {
  const result = await probeSchoolIdentity({
    source: 'eportal',
    token: 'eportal-access-token-fixture-1234',
    expectedStudentId: '25120281',
    fetchImpl: async (url, request) => {
      assert.equal(
        url,
        'https://eportal.shu.edu.cn/api/Identity/User/GetUserInfo?access_token=eportal-access-token-fixture-1234'
      );
      assert.equal(request.method, 'POST');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.headers.cookie, undefined);
      assert.equal(request.headers['content-length'], '0');
      assert.equal(request.body, undefined);
      return Response.json({
        type: 1,
        errorcode: 0,
        message: 'ok',
        data: { userid: ' 25120281 ' }
      });
    }
  });
  assert.deepEqual(result, { status: 'verified', matchesLocal: true, maskedStudentId: '25****81' });
  assert.equal(JSON.stringify(result).includes('25120281'), false);
});

test('eportal maps expired token JSON and redirects to session_expired', async () => {
  const expired = await fetchSchoolStudentId({
    source: 'eportal',
    token: 'expired-eportal-token-0000',
    fetchImpl: async () => Response.json({
      type: 3,
      errorcode: 500,
      message: '登录失效',
      data: null
    })
  });
  assert.deepEqual(expired, { status: 'session_expired' });

  const redirected = await fetchSchoolStudentId({
    source: 'eportal',
    token: 'redirected-eportal-token-0000',
    fetchImpl: async (url, options) => {
      assert.equal(new URL(url).hostname, 'eportal.shu.edu.cn');
      assert.equal(options.redirect, 'manual');
      return new Response(null, {
        status: 302,
        headers: { location: 'https://newsso.shu.edu.cn/oauth2/login/' }
      });
    }
  });
  assert.deepEqual(redirected, { status: 'session_expired' });
});

test('rejects unsupported sources and missing or malformed school credentials without contacting upstream', async () => {
  const fetchImpl = async () => assert.fail('must not contact school');
  for (const [source, cookie, token, status] of [
    [null, cookieHeader, undefined, 'invalid_school_source'],
    ['unsupported', cookieHeader, undefined, 'invalid_school_source'],
    ['jwxt', 'JSESSIONID=ok\r\n', undefined, 'invalid_cookie'],
    ['yjs', 'SHU_OAUTH2=sso-only', undefined, 'invalid_cookie'],
    ['yjs', 'GS_SESSIONID=fixture-a; GS_SESSIONID=fixture-b', undefined, 'invalid_cookie'],
    ['eportal', undefined, undefined, 'invalid_token'],
    ['eportal', undefined, 'short', 'invalid_token'],
    ['eportal', undefined, 'has space in token', 'invalid_token'],
    ['eportal', undefined, 'line\r\nbreak-token', 'invalid_token'],
    ['eportal', undefined, 'a'.repeat(2049), 'invalid_token']
  ]) {
    assert.deepEqual(
      await fetchSchoolStudentId({ source, cookieHeader: cookie, token, fetchImpl }),
      { status }
    );
  }
});

for (const source of ['jwxt', 'yjs']) {
  test(`${source} does not follow an expired-session redirect`, async () => {
    const calls = [];
    const result = await fetchSchoolStudentId({
      source,
      cookieHeader: source === 'yjs' ? 'GS_SESSIONID=fixture-portal' : cookieHeader,
      fetchImpl: async (url, options) => {
        calls.push(new URL(url).hostname);
        assert.equal(options.redirect, 'manual');
        return new Response(null, {
          status: 302,
          headers: { location: 'https://newsso.shu.edu.cn/oauth2/login/' }
        });
      }
    });
    assert.deepEqual(calls, [`${source}.shu.edu.cn`]);
    assert.deepEqual(result, { status: 'session_expired' });
  });
}

test('success requires an unambiguous school-owned identity, not other fields or an HTML login page', async () => {
  for (const body of [`<!-- ${home} -->`, `<script>${JSON.stringify(home)}</script>`, home + home,
    '<form id="form"><input name="xh_id" value="23123456"></form>']) {
    const result = await fetchSchoolStudentId({ cookieHeader, fetchImpl: async () => new Response(body) });
    assert.equal(result.status, 'no_student_id');
  }
  for (const body of ['<html>请登录</html>', '{"code":"0","userId":"23123456"}',
    '{"code":"1","data":{"userId":"23123456"}}', '{"code":"0","data":{"userId":""}}']) {
    const result = await fetchSchoolStudentId({
      source: 'yjs', cookieHeader: 'GS_SESSIONID=fixture-portal', fetchImpl: async () => new Response(body)
    });
    assert.equal(result.status, 'no_student_id');
  }
  for (const body of ['<html>请登录</html>', '{"type":1,"errorcode":1,"data":{"userid":"25120281"}}',
    '{"type":3,"errorcode":500,"message":"系统异常","data":null}',
    '{"type":1,"errorcode":0,"data":{"userid":""}}']) {
    const result = await fetchSchoolStudentId({
      source: 'eportal',
      token: 'valid-shape-token-1234',
      fetchImpl: async () => new Response(body)
    });
    assert.equal(result.status, 'no_student_id');
  }
});

test('cancels an oversized homepage or eportal response without accepting an identity from it', async () => {
  const encoder = new TextEncoder();
  let canceled = false;
  const schoolResponse = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(home));
      controller.enqueue(encoder.encode('x'.repeat(512 * 1024)));
    },
    cancel() { canceled = true; }
  }));
  const result = await fetchSchoolStudentId({ cookieHeader, fetchImpl: async () => schoolResponse });
  assert.equal(result.status, 'school_response_too_large');
  assert.equal(canceled, true);

  let eportalCanceled = false;
  const eportalResponse = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"type":1,"errorcode":0,"data":{"userid":"25120281","pad":"'));
      controller.enqueue(encoder.encode('x'.repeat(16 * 1024)));
    },
    cancel() { eportalCanceled = true; }
  }));
  const eportalResult = await fetchSchoolStudentId({
    source: 'eportal',
    token: 'valid-shape-token-1234',
    fetchImpl: async () => eportalResponse
  });
  assert.equal(eportalResult.status, 'school_response_too_large');
  assert.equal(eportalCanceled, true);
});
