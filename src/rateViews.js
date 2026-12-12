import { adminNav, escapeHtml, formatDateTime, renderToast, shell } from './views.js';

const statusLabels = { open: '待处理', replied: '已回复', closed: '已关闭' };
const statusBadges = { open: 'warn', replied: 'ok', closed: 'slate' };

function answerText(questions, answers) {
  return questions.filter((question) => answers[question.key]?.length).map((question) => {
    const labels = answers[question.key]
      .map((key) => question.options.find((option) => option.key === key)?.label ?? key);
    return `${question.title}：${labels.join('、')}`;
  }).join('；');
}

function blockForm({ accountId, blocked, returnTo, purge = false }) {
  return `<form method="post" action="/admin/rate/accounts/${encodeURIComponent(accountId)}/block" style="display: inline;">
    <input type="hidden" name="blocked" value="${blocked ? 'false' : 'true'}" />
    <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}" />
    ${purge ? '<input type="hidden" name="purge" value="true" />' : ''}
    <button class="small-btn ${blocked ? 'secondary' : 'danger'}" type="submit">${blocked ? '解除封禁' : purge ? '封禁并删除全部评价' : '封禁'}</button>
  </form>`;
}

function unitText(unit) {
  if (!unit) return '';
  return `${escapeHtml(unit.course.name)}（${escapeHtml(unit.course.id)}）· ${escapeHtml(unit.teacher.name)}`;
}

function renderRateReviewsPage({
  reviews, total, page, pageSize, query = '', accountId = '', blocks, imports, questions,
  message = '', csrfToken, admin
}) {
  const returnTo = `/admin/rate?${new URLSearchParams({ q: query, accountId, page: String(page) })}`;
  const rows = reviews.map((item) => `<div class="item">
    <div class="row" style="justify-content: space-between; align-items: start;">
      <div style="min-width: 0; flex: 1;">
        <div style="font-weight: 600;">${escapeHtml(item.courseName)}（${escapeHtml(item.courseId)}）· ${escapeHtml(item.teacherName)}</div>
        <div class="small" style="margin-top: 4px;">${'★'.repeat(item.overall)}${'☆'.repeat(5 - item.overall)} · ${escapeHtml(answerText(questions, item.answers) || '未填写其他题目')}</div>
        <div class="small" style="margin-top: 6px;">提交 ${escapeHtml(formatDateTime(item.createdAt))} · 修改 ${escapeHtml(formatDateTime(item.updatedAt))}</div>
        <div class="small mono" style="margin-top: 4px;"><a href="/admin/rate?accountId=${encodeURIComponent(item.accountId)}">账户：${escapeHtml(item.accountId)}</a></div>
      </div>
      <div class="row" style="justify-content: flex-end; flex-shrink: 0;">
        ${item.blocked ? '<span class="badge bad">已封禁</span>' : ''}
        <form method="post" action="/admin/rate/reviews/${encodeURIComponent(item.id)}/delete" style="display: inline;">
          <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}" />
          <button class="small-btn danger" type="submit">删除</button>
        </form>
        ${blockForm({ accountId: item.accountId, blocked: item.blocked, returnTo })}
      </div>
    </div>
  </div>`).join('');
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (target) => `/admin/rate?${new URLSearchParams({ q: query, accountId, page: String(target) })}`;
  const lastImport = imports[0];
  return shell('课评管理', `${adminNav('rate', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">用户反馈与社区</p>
        <h1 class="title">课评管理</h1>
        <p class="subtitle">共 ${total} 条评价 · ${lastImport
          ? `课程库 ${escapeHtml(lastImport.term)}（${lastImport.report.courses} 门课程，导入于 ${escapeHtml(formatDateTime(lastImport.importedAt))}）`
          : '尚未导入课程库'}</p>
      </div>
      <div class="row"><a class="btn secondary" href="/admin/rate/feedback">查看课评反馈</a></div>
    </header>
    ${renderToast(message)}
    <form method="get" action="/admin/rate" class="card" style="padding: 16px 18px;">
      <div class="row" style="gap: 10px; align-items: center;">
        <input style="max-width: 300px;" name="q" aria-label="搜索" placeholder="搜索课程号、课程名或教师" value="${escapeHtml(query)}" />
        <input style="max-width: 300px;" name="accountId" aria-label="账户 ID" placeholder="按账户 ID 筛选" value="${escapeHtml(accountId)}" />
        <button type="submit">筛选</button>
        ${query || accountId ? '<a class="btn secondary" href="/admin/rate">清除筛选</a>' : ''}
      </div>
    </form>
    ${accountId ? `<div class="card"><div class="row" style="align-items: center; justify-content: space-between;">
      <span class="small mono">当前筛选账户：${escapeHtml(accountId)}</span>
      <div class="row">
        ${blockForm({ accountId, blocked: blocks.some((item) => item.accountId === accountId), returnTo })}
        ${blocks.some((item) => item.accountId === accountId) ? '' : blockForm({ accountId, blocked: false, returnTo, purge: true })}
      </div>
    </div></div>` : ''}
    <div class="card">
      <div class="item-list">${rows || '<div class="empty-state">暂无匹配的评价记录。</div>'}</div>
      <div class="row" style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); justify-content: space-between;">
        <span class="small">第 ${page} / ${pages} 页</span>
        <span class="row">${page > 1 ? `<a class="btn secondary small-btn" href="${escapeHtml(link(page - 1))}">上一页</a>` : ''}${page < pages ? `<a class="btn secondary small-btn" href="${escapeHtml(link(page + 1))}">下一页</a>` : ''}</span>
      </div>
    </div>
    <div class="card">
      <div class="section-heading">
        <div>
          <h2>已封禁账户</h2>
          <p>封禁后不能发布评价和课评反馈，与应用反馈的拉黑互不影响。</p>
        </div>
      </div>
      <div class="item-list">${blocks.map((item) => `<div class="item"><div class="row" style="justify-content: space-between;">
        <a class="small mono" href="/admin/rate?accountId=${encodeURIComponent(item.accountId)}">${escapeHtml(item.accountId)}</a>
        <span class="row"><span class="small">${escapeHtml(formatDateTime(item.blockedAt))}</span>
        ${blockForm({ accountId: item.accountId, blocked: true, returnTo: '/admin/rate' })}</span>
      </div></div>`).join('') || '<div class="small">暂无封禁账户。</div>'}</div>
    </div>`, csrfToken);
}

function renderRateFeedbackListPage({ items, counts = {}, status = '', kinds, message = '', csrfToken, admin }) {
  const totalCount = Number(counts.total ?? items.length);
  const openCount = Number(counts.open ?? items.filter((item) => item.status === 'open').length);
  const repliedCount = Number(counts.replied ?? items.filter((item) => item.status === 'replied').length);
  const closedCount = Number(counts.closed ?? items.filter((item) => item.status === 'closed').length);

  const tabs = [
    ['', '全部', totalCount],
    ['open', '待处理', openCount],
    ['replied', '已回复', repliedCount],
    ['closed', '已关闭', closedCount],
  ].map(([key, label, count]) => `<a class="filter-tab${status === key ? ' active' : ''}" href="/admin/rate/feedback${key ? `?status=${key}` : ''}">${label} <span class="tab-count">${count}</span></a>`).join('');

  const rows = items.map((item) => `<div class="item">
    <div class="row" style="justify-content: space-between; align-items: start;">
      <div style="min-width: 0; flex: 1;">
        <div class="row" style="gap: 8px; margin-bottom: 4px;">
          <span class="badge ${statusBadges[item.status]}">${statusLabels[item.status]}</span>
          <span class="badge purple">${escapeHtml(kinds.find((kind) => kind.key === item.kind)?.label ?? item.kind)}</span>
          ${item.blocked ? '<span class="badge bad">已封禁</span>' : ''}
          <a style="font-weight: 600;" href="/admin/rate/feedback/${encodeURIComponent(item.id)}">${item.unit ? unitText(item.unit) : item.course ? `${escapeHtml(item.course.name)}（${escapeHtml(item.course.id)}）` : '课评反馈'}</a>
        </div>
        <div class="small">${escapeHtml(item.content.slice(0, 140))}${item.content.length > 140 ? '…' : ''}</div>
        <div class="small" style="margin-top: 6px;">${escapeHtml(formatDateTime(item.createdAt))} · ${escapeHtml(item.appVersion || '-')} · ${escapeHtml(item.platform || '-')}</div>
        <div class="small mono" style="margin-top: 4px;">账户：${escapeHtml(item.accountId)}</div>
      </div>
      <div class="row" style="justify-content: flex-end; flex-shrink: 0;">
        <a class="btn secondary small-btn" href="/admin/rate/feedback/${encodeURIComponent(item.id)}">${item.status === 'open' ? '去回复' : '查看'}</a>
      </div>
    </div>
  </div>`).join('');

  return shell('课评反馈', `${adminNav('rate/feedback', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">用户反馈</p>
        <h1 class="title">课评反馈</h1>
        <p class="subtitle">共 ${totalCount} 条，当前 ${openCount} 条待处理。</p>
      </div>
      <div class="row">
        <a class="btn secondary" href="/admin/feedback">切换到应用反馈</a>
        <a class="btn secondary" href="/admin/rate">课评管理</a>
      </div>
    </header>
    ${renderToast(message)}
    <div class="filter-bar">${tabs}</div>
    <div class="card"><div class="item-list">${rows || '<div class="empty-state">当前筛选条件下暂无课评反馈。</div>'}</div></div>`, csrfToken);
}

function renderRateFeedbackDetail({ item, message = '', csrfToken, admin }) {
  const returnTo = `/admin/rate/feedback/${encodeURIComponent(item.id)}`;
  const target = item.unit ? unitText(item.unit)
    : item.course ? `${escapeHtml(item.course.name)}（${escapeHtml(item.course.id)}）` : '-';
  const targetQuery = item.unit?.course.id ?? item.course?.id ?? '';
  return shell('课评反馈详情', `${adminNav('rate/feedback', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow"><a href="/admin/rate/feedback">课评反馈</a> / 详情</p>
        <h1 class="title">${escapeHtml(item.kindLabel)}</h1>
        <p class="subtitle mono">${escapeHtml(item.id)}</p>
      </div>
      <div class="row">
        <span class="badge ${statusBadges[item.status]}">${statusLabels[item.status]}</span>
        <span class="badge purple">课评反馈</span>
        ${item.blocked ? '<span class="badge bad">账户已封禁</span>' : ''}
      </div>
    </header>
    ${renderToast(message)}
    <div class="card">
      <div class="grid">
        <div><div class="small">类型</div><div style="margin-top: 4px;">${escapeHtml(item.kindLabel)}</div></div>
        <div><div class="small">关联课程 / 教师</div><div style="margin-top: 4px;">${target}
          ${targetQuery ? ` · <a href="/admin/rate?q=${encodeURIComponent(targetQuery)}">查看评价</a>` : ''}</div></div>
        <div><div class="small">提交时间</div><div style="margin-top: 4px;">${escapeHtml(formatDateTime(item.createdAt))}</div></div>
        <div><div class="small">客户端版本 / 平台</div><div style="margin-top: 4px;">${escapeHtml(item.appVersion || '-')} · ${escapeHtml(item.platform || '-')}</div></div>
        <div>
          <div class="small">已核验账户标识</div>
          <div class="mono" style="margin-top: 4px;">${escapeHtml(item.accountId)}</div>
          <a class="small" href="/admin/rate?accountId=${encodeURIComponent(item.accountId)}">查看该账户的评价</a>
        </div>
      </div>
      <div class="row" style="margin-top: 14px;">
        ${blockForm({ accountId: item.accountId, blocked: item.blocked, returnTo })}
        ${item.status === 'closed' ? '' : `<form method="post" action="/admin/rate/feedback/${encodeURIComponent(item.id)}/close" style="display: inline;">
          <button class="small-btn secondary" type="submit">关闭反馈</button></form>`}
      </div>
      <div style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border);">
        <div class="small">反馈内容</div>
        <div style="margin-top: 6px; white-space: pre-wrap; line-height: 1.65;">${escapeHtml(item.content)}</div>
      </div>
    </div>
    <div class="split">
      <div class="card">
        <div class="section-heading"><h2>回复记录</h2></div>
        ${item.replies.map((reply) => `<div class="item">
          <div class="small">${escapeHtml(formatDateTime(reply.createdAt))} · ${escapeHtml(reply.author)}</div>
          <div style="margin-top: 6px; white-space: pre-wrap; line-height: 1.6;">${escapeHtml(reply.message)}</div>
        </div>`).join('') || '<div class="small">暂无回复。</div>'}
      </div>
      <div class="card">
        <div class="section-heading"><h2>新增回复</h2></div>
        <form class="editor-form" method="post" action="/admin/rate/feedback/${encodeURIComponent(item.id)}/reply">
          <label for="replyMessage">回复内容
            <textarea id="replyMessage" name="message" required></textarea>
          </label>
          <label for="status">状态
            <select id="status" name="status">
              <option value="replied" selected>回复后设为已回复</option>
              <option value="open">保持待处理</option>
              <option value="closed">回复并关闭</option>
            </select>
          </label>
          <div><button type="submit">保存回复</button></div>
        </form>
      </div>
    </div>`, csrfToken);
}

export { renderRateFeedbackDetail, renderRateFeedbackListPage, renderRateReviewsPage };
