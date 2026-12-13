import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import robotsParser from 'robots-parser';
import columns from './columns.json' with { type: 'json' };
import { mergeItems, parseList } from './parser.mjs';

const hour = 3600_000;
const day = 24 * hour;
const agent = 'ShuYoIndex';
const maxBytes = 1024 * 1024;
const sources = [...new Set(columns.map(c => c.id))];

async function readOptional(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function replace(path, contents, mode) {
  await writeFile(`${path}.tmp`, contents, { mode, flush: true });
  await rename(`${path}.tmp`, path);
}

// Public files never contain validators, robots data, errors or request state.
// Publish complete shards before the manifest; interrupted publishes heal on restart.
export async function publish(directory, state, now) {
  const versions = {};
  for (const id of sources) {
    const parts = columns.filter(c => c.id === id).map(c => state.pages[c.url]?.items).filter(Boolean);
    if (!parts.length) continue;
    const contents = JSON.stringify({ sourceId: id, items: mergeItems(parts.flat(), now) });
    const file = join(directory, `${id}.json`);
    if (await readOptional(file) !== contents) await replace(file, contents, 0o644);
    versions[id] = createHash('sha256').update(contents).digest('hex');
  }
  const manifest = join(directory, 'manifest.json');
  const contents = JSON.stringify({ schema: 1, sources: versions });
  if (await readOptional(manifest) !== contents) await replace(manifest, contents, 0o644);
}

function nextTask(state, now) {
  const tasks = [];
  for (const column of columns) {
    const origin = new URL(column.url).origin;
    const host = state.hosts[origin] ?? {};
    const due = state.pages[column.url]?.due ?? 0;
    if (now < due || now < host.waitUntil) continue;
    const policy = !(now < host.expires);
    if (!policy && !host.allowed.includes(column.url)) continue;
    tasks.push({ column, origin, due, policy });
  }
  // Oldest due first, including never-visited columns. No catch-up bursts.
  return tasks.sort((a, b) => a.due - b.due)[0];
}

async function readLimited(response) {
  const buffers = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error('response too large');
    buffers.push(chunk);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(buffers));
}

function retryAt(value, now) {
  if (!value) return 0;
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

async function request(task, page, host, now, fetchImpl) {
  const { policy, origin, column } = task;
  const url = policy ? `${origin}/robots.txt` : column.url;
  const headers = { 'User-Agent': `${agent}/1.0 (+https://shuyo.work)` };
  if (!policy && page.etag) headers['If-None-Match'] = page.etag;
  if (!policy && page.modified) headers['If-Modified-Since'] = page.modified;
  const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10000), redirect: 'manual' });
  try {
    if (policy && [200, 404, 410].includes(response.status)) {
      const text = response.status === 200 ? await readLimited(response) : '';
      if (/^\s*</.test(text)) throw new Error('unexpected policy response');
      const rules = robotsParser(url, text);
      host.allowed = columns.filter(c => new URL(c.url).origin === origin && rules.isAllowed(c.url, agent) === true).map(c => c.url);
      host.expires = now + day;
      host.delay = Math.max(0, Number(rules.getCrawlDelay(agent)) || 0) * 1000;
      return `policy: ${host.allowed.length} eligible`;
    }
    if (!policy && response.status === 304 && page.items) return 'not modified';
    if (policy || response.status !== 200) {
      host.waitUntil = Math.max(host.waitUntil ?? 0, retryAt(response.headers.get('retry-after'), now));
      if (response.status === 403) host.waitUntil = Math.max(host.waitUntil, now + day);
      throw new Error(`HTTP ${response.status}`);
    }
    const fresh = parseList(await readLimited(response), column);
    // Keep older history beyond the first page, not withdrawn items within it.
    const oldest = fresh.map(i => i.dateText).filter(Boolean).sort()[0];
    const older = (page.items ?? []).filter(i => i.dateText && i.dateText < oldest);
    page.items = mergeItems([...fresh, ...older], now);
    page.etag = response.headers.get('etag');
    page.modified = response.headers.get('last-modified');
    return `${page.items.length} items`;
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}

export function collector({ stateDir, publicDir, fetchImpl = fetch, clock = Date.now, log = console.log }) {
  const file = join(stateDir, 'scheduler.json');
  const save = state => replace(file, JSON.stringify(state), 0o600);
  let state;
  async function initialize() {
    const saved = await readOptional(file);
    if (saved === undefined) {
      if (await readOptional(join(publicDir, 'manifest.json')) !== undefined) throw new Error('missing request ledger');
      state = { next: 0, pages: {}, hosts: {} };
      await save(state);
    } else {
      state = JSON.parse(saved);
      if (!Number.isFinite(state.next) || !state.pages || !state.hosts) throw new Error('invalid request ledger');
    }
    await publish(publicDir, state, clock());
  }
  async function tick() {
    const now = clock();
    if (now < state.next || await readOptional(join(stateDir, 'PAUSED')) !== undefined) return;
    const task = nextTask(state, now);
    if (!task) return;
    const { origin, column, policy } = task;
    const page = state.pages[column.url] ??= {};
    const host = state.hosts[origin] ??= {};
    // Spend a global six-minute slot BEFORE I/O, including policy checks, failures
    // and 304s. Persisted across restarts; no retries or automatic redirects.
    state.next = now + day / 240;
    await save(state);
    const key = `${column.id} ${policy ? 'robots' : column.column ?? 'list'}`;
    try {
      const result = await request(task, page, host, now, fetchImpl);
      if (!policy) page.due = now + column.hours * hour;
      host.waitUntil = now + (host.delay ?? 0);
      host.failures = 0;
      log(`${key}: ${result}`);
    } catch (error) {
      host.failures = Math.min(5, (host.failures ?? 0) + 1);
      const delay = Math.min(24, column.hours * 2 ** host.failures) * hour;
      host.waitUntil = Math.max(host.waitUntil ?? 0, now + delay);
      log(`${key}: ${error.message}; paused until ${new Date(host.waitUntil).toISOString()}`);
    }
    await save(state);
    await publish(publicDir, state, now);
  }
  return { initialize, tick };
}
