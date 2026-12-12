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
  const groups = [
    {
      label: '概览',
      items: [['', 'dashboard', '仪表盘']],
    },
    {
      label: '内容与发布',
      items: [
        ['announcements', 'announcements', '系统公告'],
        ['tips', 'tips', '使用提示'],
        ['version', 'version', '版本发布'],
      ],
    },
    {
      label: '用户反馈',
      items: [
        ['feedback', 'feedback', '应用反馈'],
        ...(isSuper ? [
          ['rate', 'rate', '课评管理'],
          ['rate/feedback', 'rate/feedback', '课评反馈'],
        ] : []),
      ],
    },
    ...(isSuper ? [{
      label: '系统管理',
      items: [
        ['admins', 'admins', '管理员'],
        ['students', 'students', '学生身份'],
        ['audit', 'audit', '操作记录'],
      ],
    }] : []),
  ];

  const groupsHtml = groups.map((group) => `
    <div class="nav-group">
      <div class="nav-group-label">${escapeHtml(group.label)}</div>
      ${group.items.map(([route, key, label]) => `
        <a class="nav-link${active === key ? ' active' : ''}" href="/admin${route ? `/${route}` : ''}">${escapeHtml(label)}</a>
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
  if (status === 'closed') return 'bad';
  return 'ok';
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
    return '<div class="small">暂无反馈。</div>';
  }

  return feedbackItems
    .map((item) => {
      const deviceId = feedbackDeviceText(item);
      const student = item.source === 'student';
      const blocked = student ? item.blocked : Boolean(blockedFeedbackDevice(state, deviceId));
      return `
        <div class="item">
          <div class="row" style="justify-content: space-between; align-items: start;">
            <div>
              <div style="font-weight: 600;">
                <a href="/admin/feedback/${encodeURIComponent(item.id)}">${escapeHtml(item.title || '未命名反馈')}</a>
              </div>
              <div class="small">${previewText(item.content, 120)}</div>
              <div class="small" style="margin-top: 6px;">${escapeHtml(formatDateTime(item.createdAt))} · ${escapeHtml(item.appVersion || '-')}</div>
              <div class="small mono" style="margin-top: 4px;">${student ? '已核验账户：' + escapeHtml(item.accountId) : '旧版设备码：' + escapeHtml(deviceId)}</div>
            </div>
            <div class="row" style="justify-content: flex-end;">
              ${blocked ? '<span class="badge bad">已拉黑</span>' : ''}
              <span class="badge ${student ? 'info' : 'warn'}">${student ? '账户反馈' : '旧版反馈'}</span>
              <span class="badge ${feedbackBadgeClass(item.status)}">${escapeHtml(item.status)}</span>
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

function renderDashboard({
  state,
  feedbackItems,
  announcementSummary = {},
  releaseSummary = {},
  presence = {},
  webVpnStatus = {},
  message = '',
  csrfToken = '',
  admin,
}) {
  const meta = state.meta;
  const openCount = feedbackItems.filter((item) => item.status === 'open').length;
  const repliedCount = feedbackItems.filter((item) => item.status === 'replied').length;
  const closedCount = feedbackItems.filter((item) => item.status === 'closed').length;
  const latestFeedback = feedbackItems.slice(0, 6);
  const webVpnPresentation = {
    available: { label: '正常', badge: 'ok' },
    degraded: { label: '可能不稳定', badge: 'warn' },
    unavailable: { label: '不可用', badge: 'bad' },
    unknown: { label: '状态未知', badge: 'warn' },
  }[webVpnStatus.status] ?? { label: '状态未知', badge: 'warn' };
  const webVpnCheckedAt = webVpnStatus.checkedAt
    ? formatDateTime(webVpnStatus.checkedAt)
    : '尚未检查';

  return shell(
    '仪表盘',
    `${adminNav('dashboard', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">概览</p>
        <h1 class="title">${escapeHtml(meta.appName)} 控制台</h1>
        <p class="subtitle">监控服务状态、内容公告、版本发布与学生反馈。</p>
      </div>
      <div class="row">
        <a class="btn secondary" href="/admin/announcements/new">新建公告</a>
        <a class="btn" href="/admin/releases/new">新建版本发布</a>
      </div>
    </header>
    ${renderToast(message)}
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">近 1 日活跃账户</div>
        <div class="kpi-value accent">${Number(presence.active1d ?? 0)}</div>
        <div class="small" style="margin-top: 4px;">近 7 日 ${Number(presence.active7d ?? 0)} · 累计 ${Number(presence.total ?? 0)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">生效中提醒公告</div>
        <div class="kpi-value ${Number(announcementSummary.urgentBanners ?? 0) > 0 ? 'danger' : ''}">${Number(announcementSummary.activeReminders ?? 0)}</div>
        <div class="small" style="margin-top: 4px;">横幅 ${Number(announcementSummary.urgentBanners ?? 0)} · 弹窗 ${Number(announcementSummary.activePopups ?? 0)} · 定时 ${Number(announcementSummary.scheduled ?? 0)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">线上最新版本</div>
        <div class="kpi-value" style="font-size: 20px;">${escapeHtml(releaseSummary.androidVersion || meta.latestVersion || '-')}</div>
        <div class="small" style="margin-top: 4px;">Android #${escapeHtml(releaseSummary.androidBuild ?? meta.latestBuild)} · iOS ${escapeHtml(releaseSummary.iosVersion || '未配置')}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">待处理反馈</div>
        <div class="kpi-value ${openCount > 0 ? 'warn' : ''}">${openCount}</div>
        <div class="small" style="margin-top: 4px;">共 ${feedbackItems.length} 条 · 已回复 ${repliedCount} · 已关闭 ${closedCount}</div>
      </div>
    </div>

    <div class="card">
      <div class="row" style="justify-content: space-between; align-items: center;">
        <div>
          <div style="font-weight: 600;">WebVPN 服务状态</div>
          <div class="small" style="margin-top: 4px;">最近检查：${escapeHtml(webVpnCheckedAt)} · 按北京时间自然日及已核验学生账户去重统计活跃度</div>
        </div>
        <span class="badge ${webVpnPresentation.badge}">${webVpnPresentation.label}</span>
      </div>
    </div>

    <div class="card">
      <div class="section-heading">
        <div>
          <h2>最近反馈</h2>
          <p>按提交时间倒序展示最新 6 条。</p>
        </div>
        <a class="btn secondary small-btn" href="/admin/feedback">查看全部反馈</a>
      </div>
      <div class="item-list">
        ${renderFeedbackItems(latestFeedback, state, '/admin')}
      </div>
    </div>`,
    csrfToken
  );
}

function renderFeedbackListPage({ state, feedbackItems, accountBlocks = [], message = '', csrfToken = '', admin }) {
  const openCount = feedbackItems.filter((item) => item.status === 'open').length;

  return shell(
    '应用反馈',
    `${adminNav('feedback', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">用户反馈</p>
        <h1 class="title">应用反馈</h1>
        <p class="subtitle">共 ${feedbackItems.length} 条，${openCount} 条待处理。</p>
      </div>
    </header>
    ${renderToast(message)}
    <div class="card">
      <div class="item-list">
        ${renderFeedbackItems(feedbackItems, state, '/admin/feedback')}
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
        ${accountBlocks.map((item) => `<div class="item"><div class="row" style="justify-content: space-between;"><div class="small mono">已核验账户：${escapeHtml(item.accountId)} · ${escapeHtml(formatDateTime(item.blockedAt))}</div>${renderFeedbackAccountBlockForm({ accountId: item.accountId, blocked: true, returnTo: '/admin/feedback' })}</div></div>`).join('')}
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
        <span class="badge ${feedbackBadgeClass(item.status)}">${escapeHtml(item.status)}</span>
        <span class="badge ${student ? 'info' : 'warn'}">${student ? '账户反馈' : '旧版反馈'}</span>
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
