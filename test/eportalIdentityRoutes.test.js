import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const directory = mkdtempSync(path.join(os.tmpdir(), 'shuyo-eportal-identity-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = directory;
process.env.COOKIE_SECRET = 'test-cookie-secret';
process.env.STUDENT_ID_HMAC_SECRET = '11'.repeat(32);
process.env.STUDENT_ID_ENCRYPTION_KEY = '22'.repeat(32);
process.env.SHARE_DATA_KEY = '33'.repeat(32);

const { app, adminStore, studentIdentityStore, engagementStore, shareStore } =
  await import('../src/server.js');

test('eportal proof supports student session enrollment, expiry/validation errors, and data deletion', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'eportal.shu.edu.cn') {
      assert.equal(parsed.pathname, '/api/Identity/User/GetUserInfo');
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers.cookie, undefined);
      const token = parsed.searchParams.get('access_token');
      if (token === 'expired-eportal-token-0000') {
        return Response.json({ type: 3, errorcode: 500, message: '登录失效', data: null });
      }
      assert.equal(token, 'fresh-eportal-token-25120281');
      return Response.json({
        type: 1,
        errorcode: 0,
        message: 'ok',
        data: { userid: '25120281' }
      });
    }
    return originalFetch(url, options);
  };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method, body) => originalFetch(base + route, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

  try {
    const invalidToken = await request('/api/v1/student/sessions', 'POST', {
      schoolSession: { source: 'eportal', token: 'short' },
      expectedStudentId: '25120281',
      userInitiated: true
    });
    assert.equal(invalidToken.status, 400);
    assert.equal((await invalidToken.json()).code, 'invalid_token');

    const expired = await request('/api/v1/student/sessions', 'POST', {
      schoolSession: { source: 'eportal', token: 'expired-eportal-token-0000' },
      expectedStudentId: '25120281',
      userInitiated: true
    });
    assert.equal(expired.status, 401);
    assert.equal((await expired.json()).code, 'session_expired');

    const mismatch = await request('/api/v1/student/sessions', 'POST', {
      schoolSession: { source: 'eportal', token: 'fresh-eportal-token-25120281' },
      expectedStudentId: '25129999',
      userInitiated: true
    });
    assert.equal(mismatch.status, 409);
    assert.equal((await mismatch.json()).code, 'student_mismatch');

    const enrolled = await request('/api/v1/student/sessions', 'POST', {
      schoolSession: { source: 'eportal', token: 'fresh-eportal-token-25120281' },
      expectedStudentId: '25120281',
      userInitiated: true
    });
    assert.equal(enrolled.status, 201);
    const enrolledBody = await enrolled.json();
    assert.equal(enrolledBody.data.maskedStudentId, '25****81');
    assert.equal(enrolledBody.data.token.length, 43);

    const deletion = await request('/api/v1/student/data-deletion/verify', 'POST', {
      schoolSession: { source: 'eportal', token: 'fresh-eportal-token-25120281' },
      expectedStudentId: '25120281'
    });
    assert.equal(deletion.status, 200);
    const grant = (await deletion.json()).data;
    assert.equal(grant.maskedStudentId, '25****81');
    assert.equal(
      (await request('/api/v1/student/data', 'DELETE', { token: grant.token })).status,
      204
    );
    assert.equal(studentIdentityStore.getAccount(enrolledBody.data.accountId), null);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
  }
});

test.after(() => {
  shareStore.close();
  engagementStore.close();
  studentIdentityStore.close();
  adminStore.close();
  rmSync(directory, { recursive: true, force: true });
});
