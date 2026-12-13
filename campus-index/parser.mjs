import { parse } from 'node-html-parser';

// Only parse the configured list container. Never walk pagination or open links.
const layouts = {
  shuHome: { root: '.ej_main .list', rows: 'ul > li > a', title: '.bt', date: '.sj', summary: '.zy' },
  onlyList: { root: 'div.only-list, div.only-list1', date: 'row' },
  artList: { rows: 'table.ArtList', anchor: 'a.linkfont1', date: 'span.linkfont1' },
  vsbTable: { rows: 'tr[id^="line_u"]', date: 'td:nth-of-type(2)' },
  centreList: { root: 'div.list-centre-right-down', rows: 'li.clearfix', date: 'p.list-centre-right-down-p' },
  rightList: { root: 'div.right-list', date: 'span' },
  rightListUl: { root: 'ul.rightList', date: 'span' },
  vsbNewList: { rows: 'li[id^="line_u"]', date: 'i' },
  listPage: { root: 'ul.listPage', date: 'span' },
  sjList: { root: 'ul.sj-list-ul', rows: 'li[id^="line_u"]', date: 'p' },
  bareSpanList: { rows: 'li[id^="line_u"]', date: 'span' },
  mbaList: { root: 'ul.news-list', rows: 'li.news-item', title: 'div.news-title', splitDate: ['.date-ym', '.date-day'] },
  sjcList: { root: 'div.jjyRight.fr', rows: 'li.clearfix', date: 'span.fr' },
  nestedListUl: { root: 'ul.listUL ul.listUL', title: '.whitespace', date: '.day' },
  xwLt: { root: 'div.xw-lt, div.tzgg', title: 'h3', splitDate: ['.xw-date span, .tz-d span', '.xw-date b, .tz-d b'], summary: '.xw-tx p, .tz-tx p' },
  listPageList: { root: 'ul.listPageList', title: 'a p', date: 'div', summary: 'a span' },
  listRLb: { root: 'div.listR-lb', date: 'i' },
  filmNotice: { rows: 'div.right li.notice-item', anchor: 'a.notice-title', summary: '.notice-content' },
  contentBoxList: { root: 'div.content-box.fr.zsxx', rows: 'li[id^="line_u"]' }
};

function text(node) {
  return (node?.text ?? '').replace(/\s+/gu, ' ').trim();
}

function dateOf(value) {
  const parts = value.match(/(\d{4})[.\-/年](\d{1,2})[.\-/月](\d{1,2})/);
  if (!parts) return '';
  const [, year, month, day] = parts;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return new Date(Date.UTC(+year, +month - 1, +day)).toISOString().startsWith(iso) ? iso : '';
}

function articleUrl(href, base) {
  if (!href?.trim() || href.trim().startsWith('#') || href.length > 2048) return null;
  try {
    const url = new URL(href.trim(), base);
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) return null;
    if (!url.hostname.endsWith('.shu.edu.cn') && !['shu.edu.cn', 'mp.weixin.qq.com'].includes(url.hostname)) return null;
    url.hash = '';
    return url.href === base ? null : url.href;
  } catch { return null; }
}

export function parseList(html, column) {
  const layout = layouts[column.format];
  const document = parse(html);
  const root = layout.root ? document.querySelector(layout.root) : document;
  const items = [];
  for (const row of root?.querySelectorAll(layout.rows ?? 'li') ?? []) {
    const anchor = row.tagName === 'A' ? row : row.querySelector(layout.anchor ?? 'a');
    const href = column.format === 'mbaList'
      ? row.getAttribute('onclick')?.match(/window\.open\(['"]([^'"]+)['"]/u)?.[1]
      : anchor?.getAttribute('href');
    const url = articleUrl(href, column.url);
    if (!url) continue;
    const field = selector => text(row.querySelector(selector));
    let title = layout.title ? field(layout.title) : text(anchor);
    let raw = '';
    if (layout.splitDate) raw = layout.splitDate.map(field).join('-');
    else if (layout.date === 'row') raw = text(row).replace(title, '').trim();
    else if (layout.date) raw = field(layout.date);
    if (raw && title.endsWith(raw) && title !== raw) title = title.slice(0, -raw.length).trim();
    if (!title) continue;
    const summary = layout.summary ? field(layout.summary) : '';
    items.push({ title: title.slice(0, 300), url, dateText: dateOf(raw),
      ...(column.column && { column: column.column }), ...(summary && { summary: summary.slice(0, 120) }) });
    if (items.length === 60) break;
  }
  if (!items.length) throw new Error('no valid article rows');
  return items;
}

export function mergeItems(items, now) {
  // Dates are calendar dates in Shanghai; undated rows keep the order on the site.
  const cutoff = new Date(now + 8 * 3600000 - 180 * 86400000).toISOString().slice(0, 10);
  const byUrl = new Map();
  for (const item of items) {
    if (item.dateText && item.dateText < cutoff) continue;
    if (!byUrl.has(item.url)) byUrl.set(item.url, item);
  }
  return [...byUrl.values()].sort((a, b) => b.dateText.localeCompare(a.dateText)).slice(0, 30);
}
