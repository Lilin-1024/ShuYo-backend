function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function renderToast(message, isError = false) {
  if (!message) return '';
  if (isError) {
    return `<div class="error" role="alert"><span>${escapeHtml(message)}</span></div>`;
  }
  return `<div class="notice" data-auto-dismiss role="status">
    <span>${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="关闭提示">&times;</button>
  </div>`;
}

function shell(title, body, csrfToken = '') {
  const pageBody = csrfToken
    ? body.replace(/(<form\b[^>]*method="post"[^>]*>)/gi,
      (form) => form + '<input type="hidden" name="_csrf" value="' + escapeHtml(csrfToken) + '" />')
    : body;

  const marker = '<!--SIDEBAR_END-->';
  let layoutHtml;
  if (pageBody.includes(marker)) {
    const [sidebarPart, contentPart] = pageBody.split(marker);
    layoutHtml = `<div class="admin-layout">
      ${sidebarPart}
      <div class="main-wrap">
        <main class="page">${contentPart}</main>
      </div>
    </div>`;
  } else {
    layoutHtml = `<div class="auth-page">${pageBody}</div>`;
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · ShuYo 后台</title>
  <link rel="stylesheet" href="/admin/assets/admin.css" />
</head>
<body>
  ${layoutHtml}
  <dialog id="admin-confirm-dialog" class="confirm-modal">
    <h3 data-confirm-title>确认操作</h3>
    <p data-confirm-body></p>
    <div class="modal-actions">
      <button type="button" class="btn secondary" data-confirm-cancel>取消</button>
      <button type="button" class="btn danger-solid" data-confirm-ok>确认</button>
    </div>
  </dialog>
  <script src="/admin/assets/admin.js" defer></script>
</body>
</html>`;
}

function adminNav(active, admin) {
  const isSuper = admin?.role === 'superadmin';
  const navCounts = admin?.navCounts ?? {};
  const appOpen = Number(navCounts.appFeedbackOpen ?? 0);
  const rateOpen = isSuper ? Number(navCounts.rateFeedbackOpen ?? 0) : 0;
  const groups = [
    {
      label: '概览',
      items: [['', 'dashboard', '控制台', 0]],
    },
    {
      label: '内容与发布',
      items: [
        ['announcements', 'announcements', '系统公告', 0],
        ['tips', 'tips', '使用提示', 0],
        ['version', 'version', '版本发布', 0],
      ],
    },
    {
      label: '用户反馈',
      items: [
        ['feedback', 'feedback', '应用反馈', appOpen],
        ...(isSuper ? [
          ['rate/feedback', 'rate/feedback', '课评反馈', rateOpen],
          ['rate', 'rate', '课评管理', 0],
        ] : []),
      ],
    },
    ...(isSuper ? [{
      label: '系统管理',
      items: [
        ['admins', 'admins', '管理员', 0],
        ['students', 'students', '学生身份', 0],
        ['audit', 'audit', '操作记录', 0],
      ],
    }] : []),
  ];

  const groupsHtml = groups.map((group) => `
    <div class="nav-group">
      <div class="nav-group-label">${escapeHtml(group.label)}</div>
      ${group.items.map(([route, key, label, badgeCount]) => `
        <a class="nav-link${active === key ? ' active' : ''}" href="/admin${route ? `/${route}` : ''}">
          <span>${escapeHtml(label)}</span>
          ${badgeCount > 0 ? `<span class="nav-badge warn" aria-label="${badgeCount} 条待处理">${badgeCount}</span>` : ''}
        </a>
      `).join('')}
    </div>
  `).join('');

  return `<aside id="admin-sidebar" class="sidebar" aria-label="后台导航">
    <div class="sidebar-brand">
      <div class="brand-dot">S</div>
      <div>
        <div class="brand-name">ShuYo 后台</div>
        <div class="brand-sub">内容与发布控制台</div>
      </div>
    </div>
    <nav class="sidebar-scroll">${groupsHtml}</nav>
    <div class="sidebar-footer">
      <div class="sidebar-account">
        <div class="account-meta">
          <div class="account-name">${escapeHtml(admin?.username ?? '')}</div>
          <div class="account-role">${isSuper ? '总管理员' : '内容管理员'}</div>
        </div>
      </div>
      <div class="sidebar-footer-actions">
        <a class="btn secondary${active === 'account' ? ' soft' : ''}" href="/admin/account">我的账号</a>
        <form method="post" action="/admin/logout"><button class="btn secondary" type="submit">退出</button></form>
      </div>
    </div>
  </aside>
  <div id="sidebar-backdrop" class="sidebar-backdrop"></div>
  <header class="mobile-topbar">
    <div class="row">
      <button type="button" id="mobile-menu-toggle" class="mobile-menu-btn">菜单</button>
      <strong>ShuYo 后台</strong>
    </div>
    <span class="small">${escapeHtml(admin?.username ?? '')}</span>
  </header><!--SIDEBAR_END-->`;
}

function renderLoginPage({ errorMessage = '', csrfToken = '' } = {}) {
  const error = errorMessage
    ? `<div class="error">${escapeHtml(errorMessage)}</div>`
    : '';

  return shell(
    '管理员登录',
    `<div class="auth-card">
      <div class="row" style="margin-bottom: 18px;">
        <div class="brand-dot">S</div>
        <div>
          <h1 class="title" style="font-size: 20px;">ShuYo 后台登录</h1>
          <p class="subtitle" style="margin-top: 2px;">管理公告、版本发布与反馈处理</p>
        </div>
      </div>
      ${error}
      <form class="editor-form" method="post" action="/admin/login">
        <label for="username">登录名
          <input id="username" name="username" type="text" autocomplete="username" required />
        </label>
        <label for="password">管理员密码
          <input id="password" name="password" type="password" autocomplete="current-password" required />
        </label>
        <button type="submit" style="width: 100%; padding: 10px 14px;">登录</button>
      </form>
    </div>`,
    csrfToken
  );
}

function previewText(value, maxLength) {
  const text = String(value ?? '');
  return `${escapeHtml(text.slice(0, maxLength))}${text.length > maxLength ? '…' : ''}`;
}

function feedbackBadgeClass(status) {
  if (status === 'open') return 'warn';
  if (status === 'closed') return 'slate';
  return 'ok';
}

function feedbackStatusLabel(status) {
  if (status === 'open') return '待处理';
  if (status === 'replied') return '已回复';
  if (status === 'closed') return '已关闭';
  return String(status ?? '');
}

function blockedFeedbackDevice(state, deviceId) {
  const normalized = String(deviceId ?? '').trim();
  if (!normalized) return null;
  return (state?.blockedFeedbackDevices ?? []).find((item) => item.deviceId === normalized) ?? null;
}

function feedbackDeviceText(item) {
  const deviceId = String(item?.deviceId ?? '').trim();
  return deviceId || '-';
}

function renderFeedbackDeviceBlockForm({ deviceId, blocked, returnTo }) {
  const normalized = String(deviceId ?? '').trim();
  if (!normalized || normalized === '-') return '';

  return `<form method="post" action="/admin/feedback/device-block" style="display: inline;">
    <input type="hidden" name="deviceId" value="${escapeHtml(normalized)}" />
    <input type="hidden" name="blocked" value="${blocked ? 'false' : 'true'}" />
    <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}" />
    <button class="small-btn ${blocked ? 'secondary' : 'danger'}" type="submit">${blocked ? '解除拉黑' : '拉黑'}</button>
  </form>`;
}

function renderFeedbackAccountBlockForm({ accountId, blocked, returnTo }) {
  if (!accountId) return '';
  return `<form method="post" action="/admin/feedback/account-block" style="display: inline;">
    <input type="hidden" name="accountId" value="${escapeHtml(accountId)}" />
    <input type="hidden" name="blocked" value="${blocked ? 'false' : 'true'}" />
    <input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}" />
    <button class="small-btn ${blocked ? 'secondary' : 'danger'}" type="submit">${blocked ? '解除账户拉黑' : '拉黑账户'}</button>
  </form>`;
}

function renderFeedbackItems(feedbackItems, state, returnTo) {
  if (!feedbackItems.length) {
    return '<div class="empty-state">当前筛选条件下暂无反馈。</div>';
  }

  return feedbackItems
    .map((item) => {
      const deviceId = feedbackDeviceText(item);
      const student = item.source === 'student';
      const blocked = student ? item.blocked : Boolean(blockedFeedbackDevice(state, deviceId));
      return `
        <div class="item">
          <div class="row" style="justify-content: space-between; align-items: start;">
            <div style="min-width: 0; flex: 1;">
              <div class="row" style="gap: 8px; margin-bottom: 4px;">
                <span class="badge ${feedbackBadgeClass(item.status)}">${escapeHtml(feedbackStatusLabel(item.status))}</span>
                <span class="badge ${student ? 'info' : 'slate'}">${student ? '账户反馈' : '旧版反馈'}</span>
                ${blocked ? '<span class="badge bad">已拉黑</span>' : ''}
                <a style="font-weight: 600;" href="/admin/feedback/${encodeURIComponent(item.id)}">${escapeHtml(item.title || '未命名反馈')}</a>
              </div>
              <div class="small">${previewText(item.content, 140)}</div>
              <div class="small" style="margin-top: 6px;">${escapeHtml(formatDateTime(item.createdAt))} · ${escapeHtml(item.appVersion || '-')} · ${escapeHtml(item.platform || '-')}</div>
              <div class="small mono" style="margin-top: 4px;">${student ? '已核验账户：' + escapeHtml(item.accountId) : '旧版设备码：' + escapeHtml(deviceId)}</div>
            </div>
            <div class="row" style="justify-content: flex-end; flex-shrink: 0;">
              <a class="btn secondary small-btn" href="/admin/feedback/${encodeURIComponent(item.id)}">${item.status === 'open' ? '去回复' : '查看'}</a>
              ${student
                ? renderFeedbackAccountBlockForm({ accountId: item.accountId, blocked, returnTo })
                : renderFeedbackDeviceBlockForm({ deviceId, blocked, returnTo })}
            </div>
          </div>
        </div>`;
    })
    .join('');
}

function renderBlockedFeedbackDevices(state) {
  const devices = state.blockedFeedbackDevices ?? [];
  if (!devices.length) {
    return '<div class="small">暂无拉黑标识。</div>';
  }

  return devices
    .map(
      (item) => `
        <div class="item">
          <div class="row" style="justify-content: space-between; align-items: start;">
            <div>
              <div class="mono">${escapeHtml(item.deviceId)}</div>
              <div class="small" style="margin-top: 4px;">拉黑时间：${escapeHtml(formatDateTime(item.blockedAt))}</div>
            </div>
            ${renderFeedbackDeviceBlockForm({
              deviceId: item.deviceId,
              blocked: true,
              returnTo: '/admin/feedback',
            })}
          </div>
        </div>`
    )
    .join('');
}

function renderAccountPage({ admin, csrfToken, message = '' }) {
  return shell('我的账号', `${adminNav('account', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">账号安全</p>
        <h1 class="title">我的账号</h1>
        <p class="subtitle">${escapeHtml(admin.username)} · ${admin.role === 'superadmin' ? '总管理员' : '内容管理员'}</p>
      </div>
    </header>
    ${renderToast(message)}
    <section class="panel" style="max-width: 520px;">
      <div class="section-heading"><h2>修改密码</h2><p>密码须不少于 12 位，修改后所有旧会话将失效。</p></div>
      <form class="editor-form" method="post" action="/admin/account/password">
        <label>当前密码<input name="currentPassword" type="password" autocomplete="current-password" required /></label>
        <label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="12" required /></label>
        <div><button type="submit">保存新密码</button></div>
      </form>
    </section>`, csrfToken);
}

function renderAdminListPage({ admins, admin, csrfToken, message = '' }) {
  const rows = admins.map((item) => `
    <div class="admin-row">
      <div>
        <div class="row">
          <strong>${escapeHtml(item.username)}</strong>
          <span class="badge ${item.active ? 'ok' : 'bad'}">${item.active ? '正常' : '已停用'}</span>
        </div>
        <div class="small mono" style="margin-top: 4px;">${escapeHtml(item.id)}</div>
      </div>
      <div>
        <form method="post" action="/admin/admins/${encodeURIComponent(item.id)}/update">
          <select name="role" aria-label="角色">
            <option value="content"${item.role === 'content' ? ' selected' : ''}>内容管理员</option>
            <option value="superadmin"${item.role === 'superadmin' ? ' selected' : ''}>总管理员</option>
          </select>
          <select name="active" aria-label="账号状态">
            <option value="true"${item.active ? ' selected' : ''}>正常</option>
            <option value="false"${item.active ? '' : ' selected'}>停用</option>
          </select>
          <button class="small-btn" type="submit">保存</button>
        </form>
        <form method="post" action="/admin/admins/${encodeURIComponent(item.id)}/password">
          <input name="password" type="password" minlength="12" autocomplete="new-password" placeholder="新密码（至少 12 位）" aria-label="新密码" required />
          <button class="small-btn secondary" type="submit">重设密码</button>
        </form>
      </div>
    </div>`).join('');
  return shell('管理员', `${adminNav('admins', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">系统管理</p>
        <h1 class="title">管理员账号</h1>
        <p class="subtitle">管理后台操作人员与角色权限。</p>
      </div>
    </header>
    ${renderToast(message)}
    <div class="split">
      <section class="card">
        <div class="section-heading"><h2>现有账号</h2></div>
        ${rows || '<p class="small">暂无账号。</p>'}
      </section>
      <section class="card">
        <div class="section-heading"><h2>添加管理员</h2></div>
        <form class="editor-form" method="post" action="/admin/admins">
          <label>登录名<input name="username" type="text" pattern="[a-z][a-z0-9_-]{2,31}" required /></label>
          <label>初始密码<input name="password" type="password" minlength="12" autocomplete="new-password" required /></label>
          <label>权限<select name="role"><option value="content">内容管理员</option><option value="superadmin">总管理员</option></select></label>
          <div><button type="submit">创建账号</button></div>
        </form>
      </section>
    </div>`, csrfToken);
}

function renderStudentListPage({ accounts, accountId = '', admin, csrfToken }) {
  const rows = accounts.map((item) => `
    <div class="admin-row">
      <div>
        <strong>${escapeHtml(item.student_id_masked)}</strong>
        <div class="small mono">${escapeHtml(item.id)}</div>
        <div class="small">最近核验：${escapeHtml(formatDateTime(item.last_verified_at))}</div>
      </div>
      <form method="post" action="/admin/students/${encodeURIComponent(item.id)}/reveal">
        <select name="reason" aria-label="查看原因" required>
          <option value="feedback">反馈处理</option>
          <option value="appeal">账号申诉</option>
          <option value="security">安全排查</option>
        </select>
        <button class="small-btn" type="submit">查看完整学号</button>
      </form>
    </div>`).join('');
  return shell('学生身份', `${adminNav('students', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">系统管理</p>
        <h1 class="title">学生身份</h1>
        <p class="subtitle">按需查询脱敏记录，完整查看均记入审计。</p>
      </div>
    </header>
    <section class="card">
      <form method="get" action="/admin/students" class="row" style="margin-bottom: 16px;">
        <input style="max-width: 340px; margin-top: 0;" name="accountId" aria-label="账户 ID" placeholder="按账户 ID 查找" value="${escapeHtml(accountId)}" />
        <button type="submit">查找</button>
        ${accountId ? '<a class="btn secondary" href="/admin/students">重置</a>' : ''}
      </form>
      ${rows || '<p class="small">暂无已核验账户。</p>'}
    </section>`, csrfToken);
}

function renderStudentRevealPage({ account, studentId, admin, csrfToken }) {
  return shell('完整学号', `${adminNav('students', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">敏感查询（已记入审计）</p>
        <h1 class="title">完整学号</h1>
      </div>
      <a class="btn secondary" href="/admin/students">返回学生身份</a>
    </header>
    <section class="card">
      <div class="mono" style="font-size: 22px; font-weight: 700;">${escapeHtml(studentId)}</div>
      <p class="small mono" style="margin-top: 8px;">账户 ${escapeHtml(account.id)}</p>
    </section>`, csrfToken);
}

function renderAuditPage({ entries, admin, csrfToken }) {
  const rows = entries.map((item) => `<tr>
    <td>${escapeHtml(formatDateTime(item.occurred_at))}</td>
    <td>${escapeHtml(item.actor_name || '-')}</td>
    <td><span class="badge">${escapeHtml(item.action)}</span></td>
    <td class="mono">${escapeHtml(item.target_id || '-')}</td>
    <td>${escapeHtml(item.detail)}</td>
  </tr>`).join('');
  return shell('操作记录', `${adminNav('audit', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">系统管理</p>
        <h1 class="title">操作记录</h1>
        <p class="subtitle">仅保留最近 100 条后台操作审计。</p>
      </div>
    </header>
    <section class="card" style="padding: 0; overflow: hidden;">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>目标</th><th>说明</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="small">暂无记录。</td></tr>'}</tbody>
      </table></div>
    </section>`, csrfToken);
}

function renderDauChart(presenceTrend = {}) {
  const series = Array.isArray(presenceTrend.series) ? presenceTrend.series : [];
  if (!series.length) return '';
  const peak = Math.max(Number(presenceTrend.peak ?? 0), 1);
  const bars = series.map((point, index) => {
    const count = Number(point.count ?? 0);
    const pct = count > 0 ? Math.max(Math.round((count / peak) * 100), 8) : 0;
    const showTick = index === 0 || index === series.length - 1 || index % 3 === 0;
    const tickLabel = point.isToday ? '今天' : point.label;
    return `<div class="dau-col${point.isToday ? ' is-today' : ''}" title="${escapeHtml(point.day)}：${count} 位活跃用户">
      <div class="dau-bar-track">
        <div class="dau-bar-fill${count === 0 ? ' is-zero' : ''}" style="height: ${pct}%;">
          ${count > 0 ? `<span class="dau-bar-tip">${count}</span>` : ''}
        </div>
      </div>
      <span class="dau-tick${showTick ? '' : ' is-muted-tick'}">${showTick ? escapeHtml(tickLabel) : ''}</span>
    </div>`;
  }).join('');

  return `<div class="dau-chart-wrap">
    <div class="dau-chart-head">
      <span class="small">近 ${series.length} 日活跃趋势（按日去重）</span>
      <span class="small">峰值 <strong>${Number(presenceTrend.peak ?? 0)}</strong> · 日均 <strong>${Number(presenceTrend.avg ?? 0)}</strong></span>
    </div>
    <div class="dau-chart" role="img" aria-label="近 ${series.length} 日每日活跃用户柱状图">
      ${bars}
    </div>
  </div>`;
}

function renderUnifiedInboxRow(item, { showStatus = false } = {}) {
  const isRate = item.channel === 'rate';
  const channelBadge = isRate
    ? '<span class="badge purple">课评反馈</span>'
    : '<span class="badge info">应用反馈</span>';
  const legacyBadge = item.legacy ? '<span class="badge slate">旧版</span>' : '';
  const blockedBadge = item.blocked ? '<span class="badge bad">已拉黑</span>' : '';
  const statusBadge = showStatus
    ? `<span class="badge ${feedbackBadgeClass(item.status)}">${escapeHtml(feedbackStatusLabel(item.status))}</span>`
    : '';
  const metaParts = [formatDateTime(item.createdAt)];
  if (item.appVersion) metaParts.push(`v${item.appVersion.replace(/^v/i, '')}`);
  if (item.platform) metaParts.push(item.platform);

  return `<a class="inbox-row" href="${escapeHtml(item.href)}" data-inbox-channel="${escapeHtml(item.channel)}">
    <div class="inbox-row-main">
      <div class="inbox-row-top">
        <div class="row" style="gap: 6px;">
          ${channelBadge}
          ${statusBadge}
          ${legacyBadge}
          ${blockedBadge}
          <span class="inbox-title">${escapeHtml(item.title)}</span>
        </div>
        <span class="small inbox-time">${escapeHtml(metaParts[0])}</span>
      </div>
      ${item.subtitle ? `<div class="inbox-target">关联：${escapeHtml(item.subtitle)}</div>` : ''}
      <div class="inbox-excerpt">${previewText(item.content, 130)}</div>
      ${metaParts.length > 1 ? `<div class="small inbox-meta">${escapeHtml(metaParts.slice(1).join(' · '))}</div>` : ''}
    </div>
    <div class="inbox-row-cta">
      <span class="inbox-action-pill">${item.status === 'open' ? '去处理 →' : '查看 →'}</span>
    </div>
  </a>`;
}

function renderActiveNoticeRailItem(item) {
  const levelBadge = item.lifecycle === 'scheduled'
    ? '<span class="badge info">定时上线</span>'
    : item.level === 'urgent'
      ? '<span class="badge bad">紧急横幅</span>'
      : '<span class="badge warn">重要弹窗</span>';
  const timeHint = item.lifecycle === 'scheduled'
    ? `生效：${formatDateTime(item.startsAt)}`
    : item.reminderExpiresAt
      ? `提醒截止：${formatDateTime(item.reminderExpiresAt)}`
      : '持续提醒中';

  return `<a class="rail-item" href="/admin/announcements/${encodeURIComponent(item.id)}/edit">
    <div class="row" style="justify-content: space-between; align-items: center;">
      ${levelBadge}
      <span class="small">${escapeHtml(timeHint)}</span>
    </div>
    <div class="rail-item-title">${escapeHtml(item.title)}</div>
  </a>`;
}

function renderVersionDistributionCard(versionDistribution = null) {
  if (!versionDistribution) return '';
  const windows = [
    ['7d', '近 7 日', '活跃账户', versionDistribution.active7d],
    ['1d', '今日', '活跃账户', versionDistribution.active1d],
    ['all', '累计', '已核验账户', versionDistribution.all],
  ];

  const tabsHtml = windows.map(([key, label], index) => `
    <button type="button" class="mini-tab${index === 0 ? ' active' : ''}" data-version-tab="${key}">${label}</button>
  `).join('');

  const panesHtml = windows.map(([key, , unitLabel, bucket], index) => {
    const total = Number(bucket?.total ?? 0);
    const versions = Array.isArray(bucket?.versions) ? bucket.versions : [];
    const platforms = bucket?.platforms ?? {};
    const knownTotal = Number(platforms.knownTotal ?? 0);
    const androidCount = Number(platforms.android ?? 0);
    const iosCount = Number(platforms.ios ?? 0);
    const unknownPlat = Number(platforms.unknown ?? 0);
    const androidPct = Number(platforms.androidPercent ?? 0);
    const iosPct = Number(platforms.iosPercent ?? 0);
    const knownCount = Number(bucket?.knownCount ?? 0);
    const adoptedPct = total > 0 ? Math.round((knownCount / total) * 100) : 0;

    let bodyHtml;
    if (total === 0 || versions.length === 0) {
      bodyHtml = '<div class="empty-state compact">该时间窗口内暂无活跃账户数据。</div>';
    } else {
      const barsHtml = versions.map((item) => {
        const displayLabel = item.isLegacy ? item.label : `v${item.label}`;
        const width = item.count > 0 ? Math.max(item.percent, 3) : 0;
        return `<div class="ver-row">
          <div class="ver-row-head">
            <span class="ver-label${item.isLegacy ? ' is-legacy' : ''}">${escapeHtml(displayLabel)}</span>
            <span class="ver-val">${item.count} 人 · ${item.percent}%</span>
          </div>
          <div class="ver-bar-track">
            <div class="ver-bar-fill${item.isLegacy ? ' is-legacy' : ''}" style="width: ${width}%;"></div>
          </div>
        </div>`;
      }).join('');

      const platformHtml = knownTotal > 0
        ? `<div class="platform-dist">
            <div class="platform-dist-head">
              <span class="small">已上报平台分布</span>
              <span class="small">Android ${androidCount} (${androidPct}%) · iOS ${iosCount} (${iosPct}%)</span>
            </div>
            <div class="platform-split-bar" role="img" aria-label="Android ${androidPct}%，iOS ${iosPct}%">
              ${androidCount > 0 ? `<div class="platform-seg android" style="width: ${androidPct}%;"></div>` : ''}
              ${iosCount > 0 ? `<div class="platform-seg ios" style="width: ${iosPct}%;"></div>` : ''}
            </div>
            ${unknownPlat > 0 ? `<div class="small" style="margin-top: 4px;">另有 ${unknownPlat} 位旧版（&lt; 1.1.0）未上报平台</div>` : ''}
          </div>`
        : '<div class="platform-dist small">平台分布将在 1.1.0+ 客户端上报后自动展示。</div>';

      bodyHtml = `<div class="ver-meta-row small">
        <span>共 ${total} 位${unitLabel}</span>
        ${knownCount > 0 ? `<span class="delta-pill up">1.1.0+ 占 ${adoptedPct}%</span>` : '<span>均来自 &lt; 1.1.0</span>'}
      </div>
      <div class="ver-list">${barsHtml}</div>
      ${platformHtml}`;
    }

    return `<div class="ver-pane${index === 0 ? '' : ' hidden'}" data-version-pane="${key}">${bodyHtml}</div>`;
  }).join('');

  return `<section class="card rail-card" data-version-card>
    <div class="section-heading" style="align-items: center;">
      <h2>版本分布</h2>
      <div class="mini-tabs" role="tablist" aria-label="版本分布统计窗口">${tabsHtml}</div>
    </div>
    ${panesHtml}
  </section>`;
}

function renderDashboard({
  state,
  pendingInbox = [],
  recentHandled = [],
  feedbackCounts = {},
  announcementSummary = {},
  activeNoticeItems = [],
  tipsSummary = {},
  releaseSummary = {},
  rateSummary = null,
  presence = {},
  presenceTrend = {},
  versionDistribution = null,
  webVpnStatus = {},
  recentAudit = [],
  message = '',
  csrfToken = '',
  admin,
}) {
  const isSuper = admin?.role === 'superadmin';
  const meta = state.meta;
  const active1d = Number(presence.active1d ?? 0);
  const active3d = Number(presence.active3d ?? 0);
  const active7d = Number(presence.active7d ?? 0);
  const totalUsers = Number(presence.total ?? 0);
  const newToday = Number(presenceTrend.newToday ?? 0);
  const delta1d = Number(presenceTrend.deltaVsYesterday ?? 0);
  const ratio3dOf7d = active7d > 0 ? Math.round((active3d / active7d) * 100) : null;
  const ratio7dOfTotal = totalUsers > 0 ? Math.round((active7d / totalUsers) * 100) : null;

  const deltaBadge = delta1d > 0
    ? `<span class="delta-pill up">较昨日 +${delta1d}</span>`
    : delta1d < 0
      ? `<span class="delta-pill down">较昨日 ${delta1d}</span>`
      : '<span class="delta-pill flat">与昨日持平</span>';

  const totalOpen = Number(feedbackCounts.totalOpen ?? pendingInbox.length);
  const appOpen = Number(feedbackCounts.appOpen ?? 0);
  const rateOpen = isSuper ? Number(feedbackCounts.rateOpen ?? 0) : 0;

  const webVpnPresentation = {
    available: { label: '正常', badge: 'ok' },
    degraded: { label: '可能不稳定', badge: 'warn' },
    unavailable: { label: '不可用', badge: 'bad' },
    unknown: { label: '状态未知', badge: 'slate' },
  }[webVpnStatus.status] ?? { label: '状态未知', badge: 'slate' };
  const webVpnCheckedAt = webVpnStatus.checkedAt
    ? formatDateTime(webVpnStatus.checkedAt)
    : '尚未检查';
  const webVpnLastSuccess = webVpnStatus.lastSuccessAt
    ? formatDateTime(webVpnStatus.lastSuccessAt)
    : '-';
  const webVpnLatency = Number.isFinite(webVpnStatus.latencyMs) ? `${webVpnStatus.latencyMs} ms` : '-';

  const androidLabel = releaseSummary.androidVersion
    ? `v${releaseSummary.androidVersion.replace(/^v/i, '')} #${releaseSummary.androidBuild ?? '-'}`
    : (meta.latestVersion ? `v${meta.latestVersion.replace(/^v/i, '')} #${meta.latestBuild}` : '未发布');
  const iosLabel = releaseSummary.iosVersion
    ? `v${releaseSummary.iosVersion.replace(/^v/i, '')} #${releaseSummary.iosBuild ?? '-'}`
    : '待发布';

  const inboxFiltersHtml = isSuper && totalOpen > 0
    ? `<div class="inbox-filter-bar" role="tablist" aria-label="筛选待处理来源">
        <button type="button" class="filter-tab active" data-inbox-filter="all">全部 <span class="tab-count">${totalOpen}</span></button>
        <button type="button" class="filter-tab" data-inbox-filter="app">应用反馈 <span class="tab-count">${appOpen}</span></button>
        <button type="button" class="filter-tab" data-inbox-filter="rate">课评反馈 <span class="tab-count">${rateOpen}</span></button>
      </div>`
    : '';

  const visiblePending = pendingInbox.slice(0, 12);
  const pendingListHtml = visiblePending.length
    ? `<div class="inbox-list" data-inbox-list>
        ${visiblePending.map((item) => renderUnifiedInboxRow(item)).join('')}
      </div>
      ${pendingInbox.length > visiblePending.length
        ? `<div class="inbox-more small">当前展示最新 ${visiblePending.length} 条，还有 ${pendingInbox.length - visiblePending.length} 条待处理请在对应列表中查看。</div>`
        : ''}`
    : `<div class="inbox-zero">
        <div class="inbox-zero-icon" aria-hidden="true">✓</div>
        <div>
          <div class="inbox-zero-title">全部反馈已清零</div>
          <div class="small">当前没有积压的待处理反馈，干得漂亮。</div>
        </div>
      </div>`;

  const recentHandledSection = recentHandled.length
    ? (totalOpen > 0
      ? `<details class="inbox-handled-details">
          <summary>最近已处理动态（${recentHandled.length}）</summary>
          <div class="inbox-list compact" style="margin-top: 10px;">
            ${recentHandled.map((item) => renderUnifiedInboxRow(item, { showStatus: true })).join('')}
          </div>
        </details>`
      : `<div class="inbox-handled-block">
          <div class="inbox-subhead">最近已处理动态</div>
          <div class="inbox-list compact">
            ${recentHandled.map((item) => renderUnifiedInboxRow(item, { showStatus: true })).join('')}
          </div>
        </div>`)
    : '';

  const fourthKpiHtml = isSuper && rateSummary
    ? `<a class="kpi-card kpi-link" href="/admin/rate">
        <div class="kpi-head">
          <span class="kpi-label">课程评价</span>
          <span class="kpi-arrow" aria-hidden="true">→</span>
        </div>
        <div class="kpi-value">${Number(rateSummary.totalReviews ?? 0)}</div>
        <div class="kpi-foot">近 7 日 +${Number(rateSummary.reviews7d ?? 0)} · ${rateSummary.latestCatalogTerm ? escapeHtml(rateSummary.latestCatalogTerm) : '未导入课程库'}</div>
      </a>`
    : `<a class="kpi-card kpi-link" href="/admin/tips">
        <div class="kpi-head">
          <span class="kpi-label">使用提示</span>
          <span class="kpi-arrow" aria-hidden="true">→</span>
        </div>
        <div class="kpi-value">${Number(tipsSummary.publicCount ?? 0)}</div>
        <div class="kpi-foot">公开 ${Number(tipsSummary.publicCount ?? 0)} · 待选择 ${Number(tipsSummary.draftCount ?? 0)}</div>
      </a>`;

  const auditRailHtml = isSuper
    ? `<section class="card rail-card">
        <div class="section-heading">
          <div>
            <h2>最近管理操作</h2>
          </div>
          <a class="small" href="/admin/audit">全部 →</a>
        </div>
        ${recentAudit.length
          ? `<div class="audit-mini-list">
              ${recentAudit.map((entry) => `<div class="audit-mini-row">
                <div class="row" style="justify-content: space-between; align-items: center;">
                  <span class="badge slate">${escapeHtml(entry.action)}</span>
                  <span class="small">${escapeHtml(formatDateTime(entry.occurred_at))}</span>
                </div>
                <div class="small" style="margin-top: 4px;">${escapeHtml(entry.actor_name || '-')}${entry.detail ? ` · ${previewText(entry.detail, 48)}` : ''}</div>
              </div>`).join('')}
            </div>`
          : '<div class="small">暂无后台操作记录。</div>'}
      </section>`
    : '';

  return shell(
    '控制台',
    `${adminNav('dashboard', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">运行概览</p>
        <div class="row" style="gap: 12px; align-items: center;">
          <h1 class="title">${escapeHtml(meta.appName)} 控制台</h1>
          <span class="health-pill ${webVpnPresentation.badge}" title="WebVPN 最近检查：${escapeHtml(webVpnCheckedAt)}">
            <span class="health-dot"></span>
            WebVPN ${webVpnPresentation.label}${webVpnLatency !== '-' ? ` · ${escapeHtml(webVpnLatency)}` : ''}
          </span>
        </div>
        <p class="subtitle">用户活跃趋势、统一待办收件箱与线上内容发布态势。</p>
      </div>
      <div class="row">
        <a class="btn secondary" href="/admin/announcements/new">新建公告</a>
        <a class="btn" href="/admin/releases/new">新建版本发布</a>
      </div>
    </header>
    ${renderToast(message)}

    <section class="card audience-card">
      <div class="section-heading" style="margin-bottom: 14px;">
        <div>
          <h2>用户活跃度</h2>
          <p>按北京时间自然日及已核验学生账户去重统计（未核验设备不计入）。</p>
        </div>
      </div>
      <div class="audience-metrics">
        <div class="audience-metric is-primary">
          <div class="audience-metric-label">近 1 日活跃（今日）</div>
          <div class="audience-metric-value accent">${active1d}</div>
          <div class="audience-metric-foot">${deltaBadge}</div>
        </div>
        <div class="audience-metric">
          <div class="audience-metric-label">近 3 日活跃</div>
          <div class="audience-metric-value">${active3d}</div>
          <div class="audience-metric-foot">${ratio3dOf7d !== null ? `占近 7 日 ${ratio3dOf7d}%` : '最近 3 个自然日'}</div>
        </div>
        <div class="audience-metric">
          <div class="audience-metric-label">近 7 日活跃</div>
          <div class="audience-metric-value">${active7d}</div>
          <div class="audience-metric-foot">${ratio7dOfTotal !== null ? `占累计用户 ${ratio7dOfTotal}%` : '最近 7 个自然日'}</div>
        </div>
        <div class="audience-metric">
          <div class="audience-metric-label">累计已核验用户</div>
          <div class="audience-metric-value">${totalUsers}</div>
          <div class="audience-metric-foot">${newToday > 0 ? `<span class="delta-pill up">今日新增 +${newToday}</span>` : '历史累计去重账户'}</div>
        </div>
      </div>
      ${renderDauChart(presenceTrend)}
    </section>

    <div class="kpi-grid">
      <a class="kpi-card kpi-link${totalOpen > 0 ? ' is-attention' : ''}" href="#pending-inbox">
        <div class="kpi-head">
          <span class="kpi-label">待处理反馈</span>
          <span class="kpi-arrow" aria-hidden="true">↓</span>
        </div>
        <div class="kpi-value ${totalOpen > 0 ? 'warn' : 'ok'}">${totalOpen}</div>
        <div class="kpi-foot">${isSuper ? `应用反馈 ${appOpen} · 课评反馈 ${rateOpen}` : (appOpen > 0 ? `${appOpen} 条待回复` : '当前无积压')}</div>
      </a>
      <a class="kpi-card kpi-link" href="/admin/announcements">
        <div class="kpi-head">
          <span class="kpi-label">生效中公告提醒</span>
          <span class="kpi-arrow" aria-hidden="true">→</span>
        </div>
        <div class="kpi-value ${Number(announcementSummary.urgentBanners ?? 0) > 0 ? 'danger' : ''}">${Number(announcementSummary.activeReminders ?? 0)}</div>
        <div class="kpi-foot">横幅 ${Number(announcementSummary.urgentBanners ?? 0)} · 弹窗 ${Number(announcementSummary.activePopups ?? 0)} · 定时 ${Number(announcementSummary.scheduled ?? 0)} · 公开 ${Number(announcementSummary.publicCount ?? 0)}</div>
      </a>
      <a class="kpi-card kpi-link" href="/admin/version">
        <div class="kpi-head">
          <span class="kpi-label">线上版本</span>
          <span class="kpi-arrow" aria-hidden="true">→</span>
        </div>
        <div class="platform-version-stack">
          <div class="platform-version-row">
            <span class="platform-tag">Android</span>
            <span class="platform-ver">${escapeHtml(androidLabel)}</span>
          </div>
          <div class="platform-version-row">
            <span class="platform-tag">iOS</span>
            <span class="platform-ver${releaseSummary.iosPublished ? '' : ' is-muted'}">${escapeHtml(iosLabel)}</span>
          </div>
        </div>
      </a>
      ${fourthKpiHtml}
    </div>

    <div class="workbench-grid">
      <section id="pending-inbox" class="card workbench-main">
        <div class="section-heading">
          <div>
            <div class="row" style="gap: 8px; align-items: center;">
              <h2>待处理反馈</h2>
              <span class="badge ${totalOpen > 0 ? 'warn' : 'ok'}">${totalOpen}</span>
            </div>
            <p>${isSuper ? '已合并应用反馈与课评反馈的待处理项，按提交时间倒序排列。' : '仅展示尚未回复或关闭的应用反馈，点击直接处理。'}</p>
          </div>
          <div class="row" style="gap: 6px;">
            <a class="btn secondary small-btn" href="/admin/feedback">应用反馈</a>
            ${isSuper ? '<a class="btn secondary small-btn" href="/admin/rate/feedback">课评反馈</a>' : ''}
          </div>
        </div>
        ${inboxFiltersHtml}
        ${pendingListHtml}
        ${recentHandledSection}
      </section>

      <aside class="workbench-rail">
        ${renderVersionDistributionCard(versionDistribution)}

        <section class="card rail-card">
          <div class="section-heading">
            <div>
              <h2>公告提醒动态</h2>
            </div>
            <a class="small" href="/admin/announcements">管理 →</a>
          </div>
          ${activeNoticeItems.length
            ? `<div class="rail-list">${activeNoticeItems.slice(0, 5).map(renderActiveNoticeRailItem).join('')}</div>`
            : '<div class="empty-state compact">当前无生效中的弹窗、横幅或定时公告。</div>'}
        </section>

        <section class="card rail-card">
          <div class="section-heading">
            <div>
              <h2>WebVPN 监测</h2>
            </div>
            <span class="badge ${webVpnPresentation.badge}">${webVpnPresentation.label}</span>
          </div>
          <dl class="kv-list">
            <div class="kv-row"><dt>最近检查</dt><dd>${escapeHtml(webVpnCheckedAt)}</dd></div>
            <div class="kv-row"><dt>探测延迟</dt><dd>${escapeHtml(webVpnLatency)}</dd></div>
            <div class="kv-row"><dt>最近正常</dt><dd>${escapeHtml(webVpnLastSuccess)}</dd></div>
          </dl>
        </section>

        ${auditRailHtml}
      </aside>
    </div>`,
    csrfToken
  );
}

function renderFeedbackListPage({ state, feedbackItems, counts = {}, status = '', accountBlocks = [], message = '', csrfToken = '', admin }) {
  const isSuper = admin?.role === 'superadmin';
  const totalCount = Number(counts.total ?? feedbackItems.length);
  const openCount = Number(counts.open ?? feedbackItems.filter((item) => item.status === 'open').length);
  const repliedCount = Number(counts.replied ?? feedbackItems.filter((item) => item.status === 'replied').length);
  const closedCount = Number(counts.closed ?? feedbackItems.filter((item) => item.status === 'closed').length);
  const tabs = [
    ['', '全部', totalCount],
    ['open', '待处理', openCount],
    ['replied', '已回复', repliedCount],
    ['closed', '已关闭', closedCount],
  ].map(([key, label, count]) => `<a class="filter-tab${status === key ? ' active' : ''}" href="/admin/feedback${key ? `?status=${key}` : ''}">${label} <span class="tab-count">${count}</span></a>`).join('');

  const returnTo = status ? `/admin/feedback?status=${encodeURIComponent(status)}` : '/admin/feedback';

  return shell(
    '应用反馈',
    `${adminNav('feedback', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">用户反馈</p>
        <h1 class="title">应用反馈</h1>
        <p class="subtitle">共 ${totalCount} 条，当前 ${openCount} 条待处理。</p>
      </div>
      ${isSuper ? '<div class="row"><a class="btn secondary" href="/admin/rate/feedback">切换到课评反馈</a></div>' : ''}
    </header>
    ${renderToast(message)}
    <div class="filter-bar">${tabs}</div>
    <div class="card">
      <div class="item-list">
        ${renderFeedbackItems(feedbackItems, state, returnTo)}
      </div>
    </div>
    <div class="card">
      <div class="section-heading">
        <div>
          <h2>已拉黑发送者</h2>
          <p>旧版按设备码拉黑；新版按已核验学生账户拉黑。</p>
        </div>
      </div>
      <div class="item-list">
        ${renderBlockedFeedbackDevices(state)}
        ${accountBlocks.map((item) => `<div class="item"><div class="row" style="justify-content: space-between;"><div class="small mono">已核验账户：${escapeHtml(item.accountId)} · ${escapeHtml(formatDateTime(item.blockedAt))}</div>${renderFeedbackAccountBlockForm({ accountId: item.accountId, blocked: true, returnTo })}</div></div>`).join('')}
      </div>
    </div>`,
    csrfToken
  );
}

function renderFeedbackDetail({ state, item, message = '', csrfToken = '', admin }) {
  const replies = Array.isArray(item.replies) ? item.replies : [];
  const deviceId = feedbackDeviceText(item);
  const student = item.source === 'student';
  const blockedDevice = student ? null : blockedFeedbackDevice(state, deviceId);
  const isBlocked = student ? item.blocked : Boolean(blockedDevice);

  return shell(
    `反馈 ${item.id}`,
    `${adminNav('feedback', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow"><a href="/admin/feedback">应用反馈</a> / 详情</p>
        <h1 class="title">${escapeHtml(item.title || '未命名反馈')}</h1>
        <p class="subtitle mono">${escapeHtml(item.id)}</p>
      </div>
      <div class="row">
        <span class="badge ${feedbackBadgeClass(item.status)}">${escapeHtml(feedbackStatusLabel(item.status))}</span>
        <span class="badge ${student ? 'info' : 'slate'}">${student ? '账户反馈' : '旧版反馈'}</span>
        ${isBlocked ? '<span class="badge bad">发送者已拉黑</span>' : ''}
      </div>
    </header>
    ${renderToast(message)}
    <div class="card">
      <div class="grid">
        <div><div class="small">提交时间</div><div style="margin-top: 4px;">${escapeHtml(formatDateTime(item.createdAt))}</div></div>
        <div><div class="small">客户端版本 / 平台</div><div style="margin-top: 4px;">${escapeHtml(item.appVersion || '-')} · ${escapeHtml(item.platform || '-')}</div></div>
        <div><div class="small">联系方式</div><div style="margin-top: 4px;">${escapeHtml(item.contact || '-')}</div></div>
        <div>
          <div class="small">${student ? '已核验账户标识' : '旧版设备码'}</div>
          <div class="mono" style="margin-top: 4px;">${escapeHtml(student ? item.accountId : deviceId)}</div>
          ${student && admin.role === 'superadmin' ? `<a class="small" href="/admin/students?accountId=${encodeURIComponent(item.accountId)}">按用途查看学号</a>` : ''}
        </div>
      </div>
      <div class="row" style="margin-top: 14px;">
        <span class="small">${isBlocked ? '该发送者已被拉黑。' : '该发送者当前未被拉黑。'}</span>
        ${student
          ? renderFeedbackAccountBlockForm({ accountId: item.accountId, blocked: isBlocked, returnTo: `/admin/feedback/${encodeURIComponent(item.id)}` })
          : renderFeedbackDeviceBlockForm({ deviceId, blocked: isBlocked, returnTo: `/admin/feedback/${encodeURIComponent(item.id)}` })}
      </div>
      <div style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border);">
        <div class="small">反馈内容</div>
        <div style="margin-top: 6px; white-space: pre-wrap; line-height: 1.65;">${escapeHtml(item.content)}</div>
      </div>
    </div>

    <div class="split">
      <div class="card">
        <div class="section-heading"><h2>回复记录</h2></div>
        ${
          replies.length
            ? replies
                .map(
                  (reply) => `
              <div class="item">
                <div class="small">${escapeHtml(formatDateTime(reply.createdAt))} · ${escapeHtml(reply.author || 'admin')}</div>
                <div style="margin-top: 6px; white-space: pre-wrap; line-height: 1.6;">${escapeHtml(reply.message)}</div>
              </div>`
                )
                .join('')
            : '<div class="small">暂无回复。</div>'
        }
      </div>

      <div class="card">
        <div class="section-heading"><h2>新增回复</h2></div>
        <form class="editor-form" method="post" action="/admin/feedback/${encodeURIComponent(item.id)}/reply">
          <label for="replyMessage">回复内容
            <textarea id="replyMessage" name="message" required></textarea>
          </label>
          <label for="status">状态
            <select id="status" name="status">
              <option value="auto"${item.status === 'closed' ? '' : ' selected'}>回复后设为已回复</option>
              <option value="open">保持待处理</option>
              <option value="closed"${item.status === 'closed' ? ' selected' : ''}>关闭</option>
            </select>
          </label>
          <div><button type="submit">保存回复</button></div>
        </form>
      </div>
    </div>`,
    csrfToken
  );
}

export {
  adminNav,
  escapeHtml,
  formatDateTime,
  renderAccountPage,
  renderAdminListPage,
  renderAuditPage,
  renderDashboard,
  renderFeedbackDetail,
  renderFeedbackListPage,
  renderLoginPage,
  renderStudentListPage,
  renderStudentRevealPage,
  renderToast,
  shell,
};
