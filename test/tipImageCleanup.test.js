import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { cleanupUnusedTipImages, graceMs } from '../src/tipImageCleanup.js';

test('retains referenced or recent images across tips, announcements, and releases and removes old unused files', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'shuyo-tip-images-'));
  const now = Date.parse('2026-10-08T12:00:00Z');
  const names = {
    publicTip: '00000000-0000-4000-8000-000000000001.png',
    draftTip: '00000000-0000-4000-8000-000000000002.jpg',
    unused: '00000000-0000-4000-8000-000000000003.webp',
    recent: '00000000-0000-4000-8000-000000000004.png',
    announcement: '00000000-0000-4000-8000-000000000005.png',
    release: '00000000-0000-4000-8000-000000000006.webp',
  };
  try {
    for (const name of Object.values(names)) {
      const filename = path.join(directory, name);
      writeFileSync(filename, 'test');
      utimesSync(filename, new Date(now - graceMs - 1000),
        new Date(now - graceMs - 1000));
    }
    utimesSync(path.join(directory, names.recent), new Date(now), new Date(now));
    const tips = [
      { active: true, content: `![图](/api/v1/tips/images/${names.publicTip})` },
      { active: false, content: `![图](/api/v1/tips/images/${names.draftTip})` },
    ];
    const announcements = [
      { status: 'draft', content: `![公告图](/api/v1/content/images/${names.announcement})` },
    ];
    const releases = [
      { changelog: `![更新图](/api/v1/content/images/${names.release})` },
    ];
    assert.equal(await cleanupUnusedTipImages({ directory, tips, announcements, releases, now }), 1);
    assert.equal(existsSync(path.join(directory, names.unused)), false);
    assert.equal(existsSync(path.join(directory, names.publicTip)), true);
    assert.equal(existsSync(path.join(directory, names.draftTip)), true);
    assert.equal(existsSync(path.join(directory, names.announcement)), true);
    assert.equal(existsSync(path.join(directory, names.release)), true);
    assert.equal(existsSync(path.join(directory, names.recent)), true);

    tips[1].deletedAt = new Date(now).toISOString();
    announcements[0].deletedAt = new Date(now).toISOString();
    assert.equal(await cleanupUnusedTipImages({ directory, tips, announcements, releases, now }), 2);
    assert.equal(existsSync(path.join(directory, names.draftTip)), false);
    assert.equal(existsSync(path.join(directory, names.announcement)), false);
    assert.equal(existsSync(path.join(directory, names.release)), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
