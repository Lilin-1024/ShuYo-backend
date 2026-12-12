import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

import { extractReferencedImages, imageFilenamePattern } from './publishedContent.js';

const graceMs = 7 * 24 * 60 * 60 * 1000;
const intervalMs = 24 * 60 * 60 * 1000;

async function cleanupUnusedTipImages({
  directory,
  tips = [],
  announcements = [],
  releases = [],
  now = Date.now(),
}) {
  const referenced = new Set();
  const collect = (items, field) => {
    for (const item of items ?? []) {
      if (!item || item.deletedAt) continue;
      for (const name of extractReferencedImages(item[field])) {
        referenced.add(name);
      }
    }
  };
  collect(tips, 'content');
  collect(announcements, 'content');
  collect(releases, 'changelog');

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }

  let removed = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !imageFilenamePattern.test(entry.name) ||
        referenced.has(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    try {
      const file = await stat(filename);
      if (now - file.mtimeMs < graceMs) continue;
      await unlink(filename);
      removed++;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return removed;
}

function startTipImageCleanup({ directory, loadTips, loadState }) {
  async function run() {
    try {
      const source = loadState ? await loadState() : { tips: await loadTips() };
      const removed = await cleanupUnusedTipImages({
        directory,
        tips: source?.tips ?? [],
        announcements: source?.announcements ?? [],
        releases: source?.releases ?? [],
      });
      if (removed > 0) console.log(`[content-images] removed ${removed} unused images`);
    } catch (error) {
      console.error('[content-images] cleanup failed', error);
    }
  }
  void run();
  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref();
  return timer;
}

export { cleanupUnusedTipImages, graceMs, startTipImageCleanup };
