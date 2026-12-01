import { readFileSync } from 'node:fs';

import { ReviewStore } from '../src/reviewStore.js';
import { dataDir } from '../src/store.js';

// Preview by setting DATA_DIR to a restored copy. Redirect stdout to retain the JSON report;
// skippedRows[].row is the one-based position in the converted JSON array.
const [file, term] = process.argv.slice(2);
const academicYear = /^(\d{4})-(\d{4})-[1-3]$/.exec(term ?? '');
if (!file || !academicYear || Number(academicYear[2]) !== Number(academicYear[1]) + 1) {
  process.stderr.write('用法：node scripts/import-course-catalog.js <catalog.json> <学年-学期，如 2026-2027-2>\n');
  process.stderr.write('学期：1 秋、2 春、3 夏；以教务确认的学年为准，不从文件名推断。\n');
  process.exit(2);
}

const rows = JSON.parse(readFileSync(file, 'utf8'));
const required = ['课程号', '课程名称', '上课教师工号', '上课教师姓名'];
if (!Array.isArray(rows) || !rows.length || !rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))
    || !required.every((key) => Object.hasOwn(rows[0], key))) {
  process.stderr.write('文件不是 xls-to-json.py 生成的课程一览。\n');
  process.exit(1);
}

const store = new ReviewStore({ filename: dataDir + '/reviews.sqlite', pruneRetiredAnswers: false });
try {
  const report = store.importCatalog(rows, term);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.leadUnits) process.exitCode = 1;
} finally {
  store.close();
}
