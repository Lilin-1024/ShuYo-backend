import {
  announcementLifecycleState,
  formatBeijingDateTimeLocal,
  internalRouteCatalog,
  isReminderActive,
} from './publishedContent.js';
import { adminNav, escapeHtml, formatDateTime, renderToast, shell } from './views.js';

function levelBadge(level) {
  if (level === 'urgent') return '<span class="badge bad">紧急 · 横幅</span>';
  if (level === 'important') return '<span class="badge warn">重要 · 弹窗</span>';
  return '<span class="badge">普通 · 列表</span>';
}

function lifecycleBadge(item, now) {
  const state = announcementLifecycleState(item, now);
  if (state === 'draft') return '<span class="badge">待选择</span>';
  if (state === 'scheduled') return '<span class="badge info">定时待生效</span>';
  if (state === 'expired') return '<span class="badge">已过期</span>';
  if (item.level !== 'normal' && !isReminderActive(item, now)) {
    return '<span class="badge ok">公开中</span><span class="badge">提醒已截止</span>';
  }
  return '<span class="badge ok">生效中</span>';
}

function targetSummary(target) {
  const platforms = Array.isArray(target?.platforms) && target.platforms.length
    ? target.platforms
    : ['android', 'ios'];
  const platformLabel = platforms.length === 2
    ? '全平台'
    : platforms[0] === 'android' ? '仅 Android' : '仅 iOS';
  const bounds = [];
  if (target?.minBuild) bounds.push(`Build ≥ ${target.minBuild}`);
  if (target?.maxBuild) bounds.push(`Build ≤ ${target.maxBuild}`);
  return bounds.length ? `${platformLabel} · ${bounds.join(' 且 ')}` : platformLabel;
}

function renderAnnouncementsListPage({
  items,
  filter = 'all',
  message = '',
  csrfToken,
  admin,
  now = Date.now(),
}) {
  const live = items.filter((item) => announcementLifecycleState(item, now) === 'live');
  const scheduled = items.filter((item) => announcementLifecycleState(item, now) === 'scheduled');
  const expired = items.filter((item) => announcementLifecycleState(item, now) === 'expired');
  const drafts = items.filter((item) => announcementLifecycleState(item, now) === 'draft');
  const publishedSection = items.filter((item) => item.status === 'published');
  const activeBanners = live.filter((item) => isReminderActive(item, now) && item.level === 'urgent');
  const activePopups = live.filter((item) =>
    isReminderActive(item, now) && (item.level === 'important' || (item.level === 'urgent' && item.popupOnUrgent)));

  const tabs = [
    ['all', `全部 (${items.length})`],
    ['live', `生效中 (${live.length})`],
    ['scheduled', `定时待生效 (${scheduled.length})`],
    ['expired', `已过期 (${expired.length})`],
    ['draft', `待选择 (${drafts.length})`],
  ];

  const renderCard = (item, index, listLength, isPublishedList) => {
    const itemRoute = `/admin/announcements/${encodeURIComponent(item.id)}`;
    const isPub = item.status === 'published';
    const reminderOn = isReminderActive(item, now);
    const timeMeta = [];
    if (item.startsAt) timeMeta.push(`生效 ${formatDateTime(item.startsAt)}`);
    if (item.reminderExpiresAt) timeMeta.push(`提醒截止 ${formatDateTime(item.reminderExpiresAt)}`);
    if (item.expiresAt) timeMeta.push(`列表下线 ${formatDateTime(item.expiresAt)}`);

    return `<article class="publication-card">
      <div class="publication-top">
        <div style="min-width: 0; flex: 1;">
          <div class="publication-title-row">
            <h3>${escapeHtml(item.title)}</h3>
            ${levelBadge(item.level)}
            ${lifecycleBadge(item, now)}
            <span class="badge">r${Number(item.reminderRevision ?? 1)}</span>
            ${item.legacyPromptEnabled ? '<span class="badge info">兼容旧端弹窗</span>' : ''}
          </div>
          <p class="publication-meta">
            ${escapeHtml(targetSummary(item.target))}
            · 创建于 ${escapeHtml(formatDateTime(item.createdAt))}
            · 更新于 ${escapeHtml(formatDateTime(item.updatedAt))}
            ${timeMeta.length ? ' · ' + escapeHtml(timeMeta.join(' / ')) : ''}
          </p>
        </div>
        <a class="btn secondary small-btn" href="${itemRoute}/edit">编辑</a>
      </div>
      <p class="publication-excerpt">${escapeHtml(item.plainSummary || item.content)}</p>
      <div class="publication-actions">
        <form method="post" action="${itemRoute}/visibility">
          <input type="hidden" name="active" value="${isPub ? 'false' : 'true'}" />
          <button class="btn secondary small-btn" type="submit">${isPub ? '撤回到待选择' : '立即公开'}</button>
        </form>
        ${reminderOn ? `
        <form method="post" action="${itemRoute}/stop-reminder" data-confirm-title="停止主动提醒" data-confirm="停止后不再弹窗或展示横幅，正文仍会保留在系统公告列表中。">
          <button class="btn secondary small-btn" type="submit">停止提醒</button>
        </form>` : ''}
        ${isPublishedList && isPub ? `
        <form method="post" action="${itemRoute}/move">
          <input type="hidden" name="direction" value="up" />
          <button class="btn secondary small-btn" type="submit" ${index === 0 ? 'disabled' : ''}>上移</button>
        </form>
        <form method="post" action="${itemRoute}/move">
          <input type="hidden" name="direction" value="down" />
          <button class="btn secondary small-btn" type="submit" ${index === listLength - 1 ? 'disabled' : ''}>下移</button>
        </form>` : ''}
        ${!isPub ? `
        <form method="post" action="${itemRoute}/delete" data-confirm-title="删除公告" data-confirm="删除后将从待选择列表移除，审计记录会继续保留。">
          <button class="btn danger small-btn" type="submit">删除</button>
        </form>` : ''}
      </div>
    </article>`;
  };

  let bodySections = '';
  if (filter === 'all') {
    bodySections = `
      <section class="panel">
        <div class="section-heading">
          <div><h2>公开区</h2><p>从上到下即为客户端「系统公告」列表的显示顺序；撤回或过期均不会触发旧公告回弹。</p></div>
        </div>
        <div class="publication-list">
          ${publishedSection.map((item, i) => renderCard(item, i, publishedSection.length, true)).join('') || '<p class="small">暂无公开公告。</p>'}
        </div>
      </section>
      <section class="panel">
        <div class="section-heading">
          <div><h2>待选择</h2><p>草稿或已撤回的公告不会对外展示，可继续编辑、重新公开或删除。</p></div>
        </div>
        <div class="publication-list">
          ${drafts.map((item, i) => renderCard(item, i, drafts.length, false)).join('') || '<p class="small">暂无待选择公告。</p>'}
        </div>
      </section>`;
  } else {
    const filteredMap = { live, scheduled, expired, draft: drafts };
    const list = filteredMap[filter] ?? items;
    const isPubFilter = filter !== 'draft';
    bodySections = `
      <section class="panel">
        <div class="publication-list">
          ${list.map((item, i) => renderCard(item, i, list.length, isPubFilter)).join('') || '<p class="small">当前筛选条件下暂无公告。</p>'}
        </div>
      </section>`;
  }

  return shell('系统公告', `${adminNav('announcements', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">内容与发布</p>
        <h1 class="title">系统公告</h1>
        <p class="subtitle">支持普通（列表+红点）、重要（启动弹窗）与紧急（顶部横幅）三级精准触达。</p>
      </div>
      <div class="row">
        <a class="btn secondary" href="/api/v1/announcements" target="_blank" rel="noopener noreferrer">查看公开接口</a>
        <a class="btn" href="/admin/announcements/new">新建公告</a>
      </div>
    </header>
    ${renderToast(message)}
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">生效中紧急横幅</div><div class="kpi-value ${activeBanners.length ? 'danger' : ''}">${activeBanners.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">生效中启动弹窗</div><div class="kpi-value ${activePopups.length ? 'warn' : ''}">${activePopups.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">定时待生效</div><div class="kpi-value accent">${scheduled.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">公开中 / 待选择</div><div class="kpi-value">${live.length} <span class="small">/ ${drafts.length}</span></div></div>
    </div>
    <div class="filter-tabs" role="tablist">
      ${tabs.map(([key, label]) => `<a class="filter-tab${filter === key ? ' active' : ''}" href="/admin/announcements${key === 'all' ? '' : `?filter=${key}`}">${escapeHtml(label)}</a>`).join('')}
    </div>
    ${bodySections}`, csrfToken);
}

function renderAnnouncementEditorPage({
  item = null,
  csrfToken,
  admin,
  errorMessage = '',
}) {
  const isEdit = Boolean(item);
  const action = isEdit ? `/admin/announcements/${encodeURIComponent(item.id)}/edit` : '/admin/announcements';
  const level = item?.level ?? 'normal';
  const platforms = item?.target?.platforms ?? ['android', 'ios'];
  const delay = Number(item?.confirmDelaySeconds ?? 0);
  const quickLinkChips = internalRouteCatalog
    .map((entry) => `<button type="button" class="chip-btn" data-insert-text="[${escapeHtml(entry.label)}](${escapeHtml(entry.route)})">${escapeHtml(entry.label)}</button>`)
    .join('');

  return shell(isEdit ? '编辑公告' : '新建公告', `${adminNav('announcements', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow"><a href="/admin/announcements">系统公告</a> / ${isEdit ? '编辑' : '新建'}</p>
        <h1 class="title">${isEdit ? '编辑公告' : '新建公告'}</h1>
        <p class="subtitle">${isEdit ? `当前修订号 r${Number(item.reminderRevision ?? 1)} · 静默修改不会重复打扰已关闭用户。` : '正文支持受限 Markdown、站内图片、HTTPS 外链与 shuyo:// 站内跳转。'}</p>
      </div>
      <a class="btn secondary" href="/admin/announcements">返回列表</a>
    </header>
    ${errorMessage ? renderToast(errorMessage, true) : ''}
    <div class="editor-shell">
      <section class="panel">
        <form class="editor-form" method="post" action="${action}">
          <label>标题
            <input name="title" data-preview-title maxlength="160" value="${escapeHtml(item?.title ?? '')}" placeholder="简明说明主题，如：今晚教务系统例行维护" required />
          </label>

          <div>
            <label>正文（Markdown）
              <textarea name="content" data-markdown-editor rows="10" placeholder="支持 **加粗**、列表、引用、站内图片、[外链](https://...) 与 [查看课表](shuyo://schedule)" required>${escapeHtml(item?.content ?? '')}</textarea>
            </label>
            <div class="upload-box" style="margin-top: 8px;" data-image-upload="/admin/content/images" data-csrf="${escapeHtml(csrfToken)}">
              <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传配图" />
              <button type="button" class="btn secondary small-btn" data-upload-trigger>上传并插入图片</button>
              <span class="small" data-upload-status>PNG/JPEG/WebP，单张 ≤ 2 MB</span>
            </div>
            <div class="chip-bar" aria-label="快捷插入站内跳转">
              <span class="small" style="align-self: center;">插入站内跳转：</span>
              ${quickLinkChips}
            </div>
          </div>

          <div>
            <span style="font-size: 13px; font-weight: 600; color: var(--text-secondary);">公告级别与触达方式</span>
            <div class="level-grid">
              <label class="level-option">
                <input type="radio" name="level" value="normal"${level === 'normal' ? ' checked' : ''} />
                <strong>普通</strong>
                <span>仅进入系统公告列表并点亮未读红点，不弹窗打断启动。</span>
              </label>
              <label class="level-option">
                <input type="radio" name="level" value="important"${level === 'important' ? ' checked' : ''} />
                <strong>重要</strong>
                <span>启动弹窗提醒 1 次，提供「稍后再看（留红点）」与「知道了（清红点）」。</span>
              </label>
              <label class="level-option">
                <input type="radio" name="level" value="urgent"${level === 'urgent' ? ' checked' : ''} />
                <strong>紧急</strong>
                <span>在全部主页面顶部持续显示警示横幅，适合故障与停服通告。</span>
              </label>
            </div>
          </div>

          <div class="sub-box${level === 'urgent' ? '' : ' hidden'}" data-show-for-urgent>
            <p class="sub-box-title">紧急横幅选项</p>
            <label class="checkbox-row">
              <input type="checkbox" name="bannerDismissible" value="true"${item?.bannerDismissible !== false ? ' checked' : ''} />
              允许用户手动关闭顶部横幅
            </label>
            <label class="checkbox-row">
              <input type="checkbox" name="popupOnUrgent" value="true"${item?.popupOnUrgent ? ' checked' : ''} />
              同时在启动时弹出一次强提醒弹窗
            </label>
          </div>

          <div class="sub-box${level === 'normal' ? ' hidden' : ''}" data-show-for-reminder>
            <p class="sub-box-title">提醒交互与旧版兼容</p>
            <label>「知道了」按钮防误触等待
              <select name="confirmDelaySeconds">
                <option value="0"${delay === 0 ? ' selected' : ''}>无等待（推荐，常规重要公告）</option>
                <option value="3"${delay === 3 ? ' selected' : ''}>等待 3 秒（「稍后再看」仍立即可点）</option>
              </select>
            </label>
            <label class="checkbox-row">
              <input type="checkbox" name="legacyPromptEnabled" value="true"${item?.legacyPromptEnabled ? ' checked' : ''} />
              同步为旧版客户端（v1.0.1 及以前）推送纯文本启动弹窗
            </label>
          </div>

          <div class="sub-box">
            <p class="sub-box-title">生效时间窗（北京时间，选填）</p>
            <div class="grid-3">
              <label>定时生效时间
                <input type="datetime-local" name="startsAt" value="${escapeHtml(formatBeijingDateTimeLocal(item?.startsAt))}" />
                <span class="field-hint">留空则立即生效</span>
              </label>
              <label>提醒截止时间
                <input type="datetime-local" name="reminderExpiresAt" value="${escapeHtml(formatBeijingDateTimeLocal(item?.reminderExpiresAt))}" />
                <span class="field-hint">到期后停弹窗/横幅，保留列表</span>
              </label>
              <label>列表下线时间
                <input type="datetime-local" name="expiresAt" value="${escapeHtml(formatBeijingDateTimeLocal(item?.expiresAt))}" />
                <span class="field-hint">留空则永久保留在列表</span>
              </label>
            </div>
          </div>

          <div class="sub-box">
            <p class="sub-box-title">定向投放（选填）</p>
            <div class="row" style="gap: 18px;">
              <label class="checkbox-row">
                <input type="checkbox" name="platforms" value="android"${platforms.includes('android') ? ' checked' : ''} /> Android
              </label>
              <label class="checkbox-row">
                <input type="checkbox" name="platforms" value="ios"${platforms.includes('ios') ? ' checked' : ''} /> iOS / iPadOS
              </label>
            </div>
            <div class="grid">
              <label>最低逻辑 Build
                <input type="number" min="1" name="minBuild" value="${escapeHtml(item?.target?.minBuild ?? '')}" placeholder="留空不限" />
              </label>
              <label>最高逻辑 Build
                <input type="number" min="1" name="maxBuild" value="${escapeHtml(item?.target?.maxBuild ?? '')}" placeholder="留空不限，如 27" />
              </label>
            </div>
          </div>

          ${isEdit ? `
          <div class="sub-box">
            <p class="sub-box-title">修改通知方式</p>
            <label class="checkbox-row">
              <input type="checkbox" name="reNotify" value="true" />
              保存并重新提醒已关闭用户（将修订号从 r${Number(item.reminderRevision ?? 1)} 升至 r${Number(item.reminderRevision ?? 1) + 1}）
            </label>
          </div>` : `
          <label class="checkbox-row">
            <input type="checkbox" name="active" value="true" checked /> 立即公开（取消勾选则先存为待选择草稿）
          </label>`}

          <div class="row">
            <button type="submit">${isEdit ? '保存修改' : '创建公告'}</button>
            <a class="btn secondary" href="/admin/announcements">取消</a>
          </div>
        </form>
      </section>

      <aside class="panel preview-sticky" data-live-preview data-csrf="${escapeHtml(csrfToken)}">
        <div class="section-heading">
          <div><h2>实时效果预览</h2><p>服务端同款 Markdown 安全渲染与移动端形态模拟。</p></div>
        </div>
        <div class="error hidden" data-preview-error></div>
        <div class="phone-preview">
          <div class="small" style="margin-bottom: 8px;">移动端形态预览</div>
          <div class="phone-banner-mock hidden" data-phone-banner>
            <strong style="flex-shrink: 0;">紧急</strong>
            <span data-preview-title-out style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"></span>
          </div>
          <div class="phone-dialog-mock hidden" data-phone-dialog style="margin-top: 8px;">
            <div class="phone-dialog-head">
              <span class="badge warn" data-preview-level-badge>重要公告</span>
              <h4 data-preview-title-out></h4>
            </div>
            <div class="phone-dialog-body markdown-preview" data-preview-html></div>
            <div class="phone-dialog-foot">
              <span class="btn secondary small-btn" style="pointer-events: none;">稍后再看</span>
              <span class="btn small-btn" data-preview-ok-btn style="pointer-events: none;">知道了</span>
            </div>
          </div>
          <div class="small" data-phone-normal-hint>普通公告不会弹窗，仅在通知列表展示并点亮顶部铃铛未读红点。</div>
        </div>
        <div style="margin-top: 16px;">
          <div class="small" style="margin-bottom: 6px;">详情页 Markdown 渲染预览</div>
          <div class="markdown-preview" data-preview-html></div>
        </div>
      </aside>
    </div>`, csrfToken);
}

function renderContentListPage({
  kind, label, items, message = '', image = '', csrfToken, admin, renderMarkdown,
}) {
  const route = kind === 'tips' ? '/admin/tips' : '/admin/announcements';
  const isTip = kind === 'tips';
  const published = items.filter((item) => item.active !== false);
  const pending = items.filter((item) => item.active === false)
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  const renderCard = (item, index, listLength) => {
    const itemRoute = route + '/' + encodeURIComponent(item.id);
    const publicItem = item.active !== false;
    const preview = isTip
      ? '<div class="markdown-preview" style="max-height: 220px; overflow: auto; margin-top: 10px;">' +
        renderMarkdown(item.content)
          .replaceAll('src="/api/v1/tips/images/', 'src="/admin/tips/images/')
          .replaceAll('src="/api/v1/content/images/', 'src="/admin/content/images/') + '</div>'
      : '<p class="publication-excerpt">' + escapeHtml(item.content) + '</p>';
    return `<article class="publication-card">
      <div class="publication-top">
        <div>
          <div class="publication-title-row">
            <h3>${escapeHtml(item.title)}</h3>
            <span class="badge ${publicItem ? 'ok' : ''}">${publicItem ? '公开' : '待选择'}</span>
          </div>
          <p class="publication-meta">创建于 ${escapeHtml(formatDateTime(item.createdAt))} · 更新于 ${escapeHtml(formatDateTime(item.updatedAt))}</p>
        </div>
      </div>
      ${preview}
      <div class="publication-actions">
        <form method="post" action="${itemRoute}/visibility">
          <input type="hidden" name="active" value="${publicItem ? 'false' : 'true'}" />
          <button class="btn secondary small-btn" type="submit">${publicItem ? '撤回到待选择' : '公开'}</button>
        </form>
        ${publicItem ? `
        <form method="post" action="${itemRoute}/move">
          <input type="hidden" name="direction" value="up" />
          <button class="btn secondary small-btn" type="submit" ${index === 0 ? 'disabled' : ''} aria-label="上移 ${escapeHtml(item.title)}">上移</button>
        </form>
        <form method="post" action="${itemRoute}/move">
          <input type="hidden" name="direction" value="down" />
          <button class="btn secondary small-btn" type="submit" ${index === listLength - 1 ? 'disabled' : ''} aria-label="下移 ${escapeHtml(item.title)}">下移</button>
        </form>` : ''}
      </div>
      <details class="publication-editor">
        <summary>编辑内容</summary>
        <form method="post" action="${itemRoute}/edit" class="editor-form" style="margin-top: 14px;">
          <label>标题<input name="title" value="${escapeHtml(item.title)}" maxlength="160" required /></label>
          <label>正文<textarea name="content" rows="${isTip ? 10 : 8}" required>${escapeHtml(item.content)}</textarea></label>
          <div><button type="submit">保存修改</button></div>
        </form>
      </details>
      ${publicItem ? '' : `<details class="publication-delete">
        <summary>删除</summary>
        <p class="small">删除后将从待选择列表移除，操作记录会保留。</p>
        <form method="post" action="${itemRoute}/delete">
          <button class="btn danger small-btn" type="submit">确认删除</button>
        </form>
      </details>`}
    </article>`;
  };
  const upload = isTip ? `<section class="panel">
    <div class="section-heading"><div><h2>上传图片</h2><p>图片链接会插入当前正在编辑的正文。支持 PNG、JPEG、WebP，单张不超过 2 MB。</p></div></div>
    <form id="tip-image-upload" method="post" action="/admin/tips/images" enctype="multipart/form-data" class="row">
      <input type="file" name="image" accept="image/png,image/jpeg,image/webp" style="width: auto; margin: 0;" required />
      <button type="submit" class="secondary">上传图片</button>
    </form>
    <p id="tip-image-status" class="small" role="status" aria-live="polite" style="margin-top: 8px;"></p>
    ${/^\/api\/v1\/(?:tips|content)\/images\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(image)
      ? `<label style="margin-top: 10px;">将这一行插入提示正文<input readonly value="![图片](${escapeHtml(image)})" /></label>`
      : ''}
  </section>` : '';
  return shell(label + '管理', `${adminNav(kind, admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">内容与发布</p>
        <h1 class="title">${escapeHtml(label)}</h1>
        <p class="subtitle">公开 ${published.length} 条 · 待选择 ${pending.length} 条</p>
      </div>
      <a class="btn secondary" href="${isTip ? '/api/v1/tips' : '/api/v1/announcements'}" target="_blank" rel="noopener noreferrer">查看公开列表</a>
    </header>
    ${renderToast(message)}
    <section class="panel">
      <div class="section-heading"><div><h2>新建${escapeHtml(label)}</h2>
        <p>${isTip ? '正文支持 Markdown 与图片；上传后链接自动插入光标位置。' : '可同时公开多条公告。'}</p></div></div>
      <form method="post" action="${route}" class="editor-form">
        <label>标题<input name="title" maxlength="160" required /></label>
        <label>正文<textarea name="content" rows="${isTip ? 10 : 8}" ${isTip ? 'data-tip-editor' : ''} required></textarea></label>
        <label class="checkbox-row"><input type="checkbox" name="active" /> 立即公开</label>
        <div><button type="submit">创建${escapeHtml(label)}</button></div>
      </form>
    </section>
    ${upload}
    <section class="panel">
      <div class="section-heading"><div><h2>公开</h2><p>此处从上到下，就是客户端的显示次序。</p></div></div>
      <div class="publication-list">${published.map((item, index) => renderCard(item, index, published.length)).join('') || '<p class="small">暂无公开内容。</p>'}</div>
    </section>
    <section class="panel">
      <div class="section-heading"><div><h2>待选择</h2><p>此处的内容不会在客户端显示，可继续编辑、公开或删除。</p></div></div>
      <div class="publication-list">${pending.map((item, index) => renderCard(item, index, pending.length)).join('') || '<p class="small">暂无待选择内容。</p>'}</div>
    </section>
    ${isTip ? '<script src="/admin/assets/tip-editor.js" defer></script>' : ''}`, csrfToken);
}

export {
  renderAnnouncementEditorPage,
  renderAnnouncementsListPage,
  renderContentListPage,
};
