import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ReviewStore } from '../src/reviewStore.js';

test('catalog CLI requires an explicit academic term, reports skips and leaves review answers alone', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'shuyo-catalog-cli-'));
  const filename = path.join(directory, 'reviews.sqlite');
  const catalog = path.join(directory, 'catalog.json');
  const script = fileURLToPath(new URL('../scripts/import-course-catalog.js', import.meta.url));
  const row = { 课程号: 'C1', 课程名称: '课程', 教学班ID: 'FALL', 上课教师工号: 'T1', 上课教师姓名: '教师' };
  const writeRows = (rows) => writeFileSync(catalog, JSON.stringify(rows));
  const run = (term) => spawnSync(process.execPath, [script, catalog, term], {
    env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8'
  });
  try {
    const store = new ReviewStore({ filename });
    try {
      store.importCatalog([row], '2026-2027-1');
      store.saveReview('account', store.course('C1').units[0].id, { overall: 4 });
      // Catalog imports are not answer cleanup operations, even on a historical file.
      store.db.exec("INSERT INTO review_answers SELECT id, 'teacher_tags', 'clear' FROM reviews");
    } finally {
      store.close();
    }
    const missing = { ...row, 教学班ID: 'PLACEHOLDER', 上课教师工号: '---', 上课教师姓名: '---' };
    writeRows([missing]);
    assert.equal(run('2026-2028-3').status, 2);
    const empty = run('2026-2027-2');
    assert.equal(empty.status, 1);
    assert.equal(JSON.parse(empty.stdout).skippedRows[0].sectionId, 'PLACEHOLDER');
    writeRows([{ ...row, 教学班ID: 'SUMMER' }, missing]);
    const imported = run('2026-2027-3');
    assert.equal(imported.status, 0, imported.stderr);
    assert.equal(JSON.parse(imported.stdout).skipped, 1);
    const db = new DatabaseSync(filename, { readOnly: true });
    try {
      assert.deepEqual(db.prepare('SELECT term FROM catalog_imports ORDER BY term').all().map(({ term }) => term),
        ['2026-2027-1', '2026-2027-3']);
      assert.equal(db.prepare('SELECT option FROM review_answers').get().option, 'clear');
    } finally {
      db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
