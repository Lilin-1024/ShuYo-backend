import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import columns from './columns.json' with { type: 'json' };
import { parseList, mergeItems } from './parser.mjs';
import { collector, publish } from './collector.mjs';

const date = '2026-12-01';
const now = Date.parse(date);
const link = '<a href="/info/1.htm">通知</a>';
const home = `<div class="ej_main"><div class="list"><ul><li><a href="/info/1.htm"><p class="bt">通知</p><p class="sj">${date}</p><p class="zy">摘要</p></a></li></ul></div></div><a href="2.htm">下一页</a>`;
const fixtures = {
  shuHome: home,
  onlyList: `<div class="only-list"><ul><li>${link} 2026年12月1日</li></ul></div>`,
  artList: `<table class="ArtList"><tr><td><a class="linkfont1" href="/info/1.htm">通知</a></td><td><span class="linkfont1">${date}</span></td></tr></table>`,
  vsbTable: `<table><tr id="line_u1_0"><td>${link}</td><td>${date}</td></tr></table>`,
  centreList: `<div class="list-centre-right-down"><li class="clearfix">${link}<p class="list-centre-right-down-p">${date}</p></li></div>`,
  rightList: `<div class="right-list"><li>${link}<span>${date}</span></li></div>`,
  rightListUl: `<ul class="rightList"><li><a href="/info/1.htm">通知<span>${date}</span></a></li></ul>`,
  vsbNewList: `<li id="line_u1_0">${link}<i>${date}</i></li>`,
  listPage: `<ul class="listPage"><li>${link}<span>${date}</span></li></ul>`,
  sjList: `<ul class="sj-list-ul"><li id="line_u1_0">${link}<p>${date}</p></li></ul>`,
  bareSpanList: `<li id="line_u1_0">${link}<span>${date}</span></li>`,
  mbaList: `<ul class="news-list"><li class="news-item" onclick="window.open('/info/1.htm')"><div class="news-title">通知</div><span class="date-day">01</span><span class="date-ym">2026-12</span></li></ul>`,
  sjcList: `<div class="jjyRight fr"><li class="clearfix">${link}<span class="fr">${date}</span></li></div>`,
  nestedListUl: `<ul class="listUL"><ul class="listUL"><li><a href="/info/1.htm"><div class="whitespace">通知</div><p class="day">${date}</p></a></li></ul></ul>`,
  xwLt: '<div class="tzgg"><li><a href="/info/1.htm"><div class="tz-d"><b>01</b><span>2026-12</span></div><h3>通知</h3></a></li></div>',
  listPageList: `<ul class="listPageList"><li><a href="/info/1.htm"><p>通知</p><span>摘要</span></a><div>${date}</div></li></ul>`,
  listRLb: `<div class="listR-lb"><li>${link}<i>${date}</i></li></div>`,
  filmNotice: '<div class="right"><li class="notice-item"><a class="notice-title" href="/info/1.htm">通知</a></li></div>',
  contentBoxList: `<div class="content-box fr zsxx"><li id="line_u1_0">${link}</li></div>`
};

test('all 40 sources / 46 allowed columns extract dates, original links, and column labels', () => {
  assert.equal(new Set(columns.map(c => c.id)).size, 40);
  assert.equal(new Set(columns.map(c => c.url)).size, 46);
  assert.equal(columns.filter(c => c.hours === 2).length, 7);
  for (const c of columns) {
    assert.match(c.url, /^https:\/\/[a-z0-9]+\.shu\.edu\.cn\//);
    const [row] = parseList(fixtures[c.format], c);
    assert.equal(row.title, '通知', c.id);
    assert.equal(row.url, new URL('/info/1.htm', c.url).href);
    assert.equal(row.dateText, ['sfa', 'utseus'].includes(c.id) ? '' : date, c.id);
    assert.equal(row.column, c.column);
  }
  for (const href of ['javascript:void(0)', 'https://shu.edu.cn.example.org/a', '//127.0.0.1/a', '#top']) {
    assert.throws(() => parseList(home.replace('/info/1.htm', href), columns[0]));
  }
});

test('publication dates can precede the link and must not come from its title', () => {
  const html = '<div class="only-list"><ul><li><span>2026-12-01</span>' +
    '<a href="/info/2.htm">2027-01-02 考试安排</a></li></ul></div>';
  const [item] = parseList(html, columns.find(c => c.id === 'bksy'));
  assert.equal(item.dateText, '2026-12-01');
  assert.equal(item.title, '2027-01-02 考试安排');
});

test('stable deduplication, cutoff and ordering, including undated items', () => {
  const item = (url, dateText = '') => ({ url, dateText });
  const rows = [item('u'), item('old', '2023-01-01'), item('a', date), item('b', date), item('a'), item('v')];
  assert.deepEqual(mergeItems(rows, now).map(i => i.url), ['a', 'b', 'u', 'v']);
});

async function setup(t, reply) {
  const dir = await mkdtemp(join(tmpdir(), 'shuyo-index-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const publicDir = join(dir, 'public');
  await mkdir(publicDir);
  const calls = [];
  const config = { publicDir, stateDir: dir, log: () => {}, clock: () => clock,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return reply(url, options);
    } };
  let clock = now;
  const worker = collector(config);
  await worker.initialize();
  return { worker, config, calls, publicDir,
    read: name => readFile(join(publicDir, name), 'utf8'),
    state: async () => JSON.parse(await readFile(join(dir, 'scheduler.json'), 'utf8')),
    advance: (minutes = 6) => { clock += minutes * 60000; } };
}

test('PAUSED boot, durable slot, policy first, no pagination/details, verifiable manifest', async t => {
  const f = await setup(t, url => url.endsWith('robots.txt') ? new Response('', { status: 404 }) : new Response(home));
  const pause = join(f.config.stateDir, 'PAUSED');
  await writeFile(pause, '');
  await f.worker.tick();
  assert.equal(f.calls.length, 0);
  await rm(pause);
  await f.worker.tick();
  const restarted = collector(f.config);
  await restarted.initialize();
  await restarted.tick();
  assert.equal(f.calls.length, 1);
  f.advance();
  await restarted.tick();
  assert.deepEqual(f.calls.map(c => c.url), ['https://www.shu.edu.cn/robots.txt', columns[0].url]);
  assert.ok(f.calls.every(c => c.options.redirect === 'manual'));
  const body = await f.read('shu.json');
  assert.equal(JSON.parse(body).items[0].summary, '摘要');
  assert.deepEqual(JSON.parse(await f.read('manifest.json')), { schema: 1, sources: { shu: createHash('sha256').update(body).digest('hex') } });
  assert.deepEqual((await readdir(f.publicDir)).sort(), ['manifest.json', 'shu.json']);
});

test('denied paths, failed hosts and redirects never fetched; no bursts or more than 240 attempts in a day', async t => {
  const f = await setup(t, url => {
    if (url === 'https://www.shu.edu.cn/robots.txt') return new Response('User-agent: *\nDisallow: /tzgg.htm');
    if (url.includes('bksy.')) return new Response('', { status: 302, headers: { location: 'https://example.com' } });
    if (url.endsWith('/robots.txt')) return new Response('');
    return new Response('', { status: 429, headers: { 'Retry-After': '86400' } });
  });
  for (let i = 0; i < 1440; i++) { await f.worker.tick(); f.advance(1); }
  assert.ok(f.calls.length > 40 && f.calls.length <= 240);
  assert.ok(!f.calls.some(c => [columns[0].url, columns[1].url, 'https://example.com'].includes(c.url)));
  assert.equal(f.calls.filter(c => c.url === columns[2].url).length, 1);
  assert.deepEqual(JSON.parse(await f.read('manifest.json')).sources, {});
});

test('conditional reads, 304, malformed list and timeout preserve last good data and digest', async t => {
  let response = () => new Response(home, { headers: { etag: '"test"' } });
  const f = await setup(t, url => url.endsWith('robots.txt') ? new Response('') : response());
  await f.worker.tick(); f.advance(); await f.worker.tick();
  const initial = await f.read('manifest.json');
  const file = join(f.publicDir, 'manifest.json');
  const modified = (await stat(file)).mtimeMs;
  for (const next of [() => new Response(null, { status: 304 }), () => new Response('unavailable'), () => { throw new Error('timeout'); }]) {
    const state = await f.state();
    for (const c of columns.slice(1)) state.pages[c.url] = { due: now + 48 * 3600000 };
    await writeFile(join(f.config.stateDir, 'scheduler.json'), JSON.stringify(state));
    const restarted = collector(f.config);
    await restarted.initialize();
    response = next;
    f.advance(360); await restarted.tick();
    assert.equal(f.calls.at(-1).options.headers['If-None-Match'], '"test"');
    assert.equal(await f.read('manifest.json'), initial);
    assert.equal((await stat(file)).mtimeMs, modified);
  }
  assert.equal((await f.state()).hosts['https://www.shu.edu.cn'].failures, 2);
});

test('two college columns publish a single source and keep independent snapshots', async t => {
  const f = await setup(t, () => { throw new Error('unexpected request'); });
  const pages = {};
  for (const c of columns.filter(c => c.id === 'mat')) {
    pages[c.url] = { items: parseList(fixtures[c.format].replace('/info/1.htm', c.url + '/1.htm'), c) };
  }
  await publish(f.publicDir, { pages }, now);
  assert.deepEqual(JSON.parse(await f.read('mat.json')).items.map(i => i.column), ['通知公告（本科生）', '通知公告（研究生）']);
});
