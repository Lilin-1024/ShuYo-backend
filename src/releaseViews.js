import {
  latestPublishedAndroidRelease,
  latestPublishedIosRelease,
  releaseSortCompare,
} from './publishedContent.js';
import { adminNav, escapeHtml, formatDateTime, renderToast, shell } from './views.js';

const androidStatusLabels = {
  draft: { label: '草稿', cls: '' },
  published: { label: '已发布', cls: 'ok' },
  paused: { label: '已暂停', cls: 'warn' },
};

const iosStatusLabels = {
  draft: { label: '草稿', cls: '' },
  reviewing: { label: '审核中', cls: 'info' },
  phased: { label: '分阶段发布', cls: 'info' },
  published: { label: '全量已发布', cls: 'ok' },
  paused: { label: '已暂停', cls: 'warn' },
};

const iosPromptModeLabels = {
  manual_only: '仅手动检查',
  auto_when_store_ready: '商店确认后启动提示',
  auto_direct: '直接启动提示',
};

function statusBadge(map, status) {
  const info = map[status] ?? { label: status, cls: '' };
  return `<span class="badge ${info.cls}">${escapeHtml(info.label)}</span>`;
}

function renderReleasesDashboardPage({
  state,
  message = '',
  errorMessage = '',
  csrfToken,
  admin,
}) {
  const policy = state.updatePolicy;
  const releases = [...(state.releases ?? [])]
    .filter((item) => !item.deletedAt)
    .sort(releaseSortCompare);
  const latestAndroid = latestPublishedAndroidRelease(state);
  const latestIos = latestPublishedIosRelease(state);

  const releaseRows = releases.map((release) => {
    const baseRoute = `/admin/releases/${encodeURIComponent(release.id)}`;
    const arm64 = release.android?.artifacts?.['arm64-v8a'];
    const canDelete = release.android?.status === 'draft' && release.ios?.status === 'draft';
    const nextAndroidStatus = release.android?.status === 'published' ? 'paused' : 'published';
    const nextAndroidLabel = release.android?.status === 'published' ? '暂停 Android' : '发布 Android';
    const nextIosStatus = release.ios?.status === 'published' ? 'paused' : 'published';
    const nextIosLabel = release.ios?.status === 'published' ? '暂停 iOS' : '全量发布 iOS';

    return `<article class="publication-card">
      <div class="publication-top">
        <div>
          <div class="publication-title-row">
            <h3>${escapeHtml(release.title || `ShuYo ${release.version}`)}</h3>
            <span class="badge info">v${escapeHtml(release.version)} · Build ${release.build}</span>
            ${arm64?.sha256 ? '<span class="badge ok">已配 SHA-256 直装</span>' : '<span class="badge">浏览器下载</span>'}
          </div>
          <p class="publication-meta">
            创建于 ${escapeHtml(formatDateTime(release.createdAt))} · 更新于 ${escapeHtml(formatDateTime(release.updatedAt))}
          </p>
        </div>
        <a class="btn secondary small-btn" href="${baseRoute}/edit">编辑版本</a>
      </div>
      ${release.plainSummary ? `<p class="publication-excerpt">${escapeHtml(release.plainSummary)}</p>` : ''}
      <div class="grid" style="margin-top: 12px;">
        <div class="sub-box">
          <div class="row" style="justify-content: space-between;">
            <strong>Android 渠道</strong>
            ${statusBadge(androidStatusLabels, release.android?.status ?? 'draft')}
          </div>
          <div class="small">Build ${release.android?.build ?? release.build}${arm64?.url ? ` · ${escapeHtml(arm64.url)}` : ' · 未配直链'}</div>
        </div>
        <div class="sub-box">
          <div class="row" style="justify-content: space-between;">
            <strong>iOS / App Store 渠道</strong>
            ${statusBadge(iosStatusLabels, release.ios?.status ?? 'draft')}
          </div>
          <div class="small">
            v${escapeHtml(release.ios?.version || release.version)} (${release.ios?.build ?? release.build})
            · ${escapeHtml(iosPromptModeLabels[release.ios?.promptMode] ?? release.ios?.promptMode)}
            ${release.ios?.noDownloadLink ? ' · 无链接纯提示' : ''}
          </div>
        </div>
      </div>
      <div class="publication-actions">
        <form method="post" action="${baseRoute}/channel-status">
          <input type="hidden" name="channel" value="android" />
          <input type="hidden" name="status" value="${nextAndroidStatus}" />
          <button class="btn secondary small-btn" type="submit">${nextAndroidLabel}</button>
        </form>
        <form method="post" action="${baseRoute}/channel-status">
          <input type="hidden" name="channel" value="ios" />
          <input type="hidden" name="status" value="${nextIosStatus}" />
          <button class="btn secondary small-btn" type="submit">${nextIosLabel}</button>
        </form>
        ${canDelete ? `
        <form method="post" action="${baseRoute}/delete" data-confirm-title="删除版本草稿" data-confirm="删除后该草稿将从版本列表中移除。">
          <button class="btn danger small-btn" type="submit">删除草稿</button>
        </form>` : '<span class="small">仅双端均为草稿时可删除</span>'}
      </div>
    </article>`;
  }).join('');

  return shell('版本发布', `${adminNav('version', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow">内容与发布</p>
        <h1 class="title">版本发布与更新策略</h1>
        <p class="subtitle">独立控制 Android 与 iOS 最低兼容水位、更新日志与渠道发布状态。</p>
      </div>
      <div class="row">
        <a class="btn secondary" href="/api/v1/releases" target="_blank" rel="noopener noreferrer">查看更新日志接口</a>
        <a class="btn" href="/admin/releases/new">新建版本发布</a>
      </div>
    </header>
    ${renderToast(message)}
    ${errorMessage ? renderToast(errorMessage, true) : ''}
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Android 当前推荐</div>
        <div class="kpi-value accent" style="font-size: 20px;">${latestAndroid ? `v${escapeHtml(latestAndroid.version)} (#${latestAndroid.android.build})` : '暂未发布'}</div>
        <div class="small" style="margin-top: 4px;">最低兼容 Build：${policy.android.minSupportedBuild || '不强制'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">iOS 当前推荐</div>
        <div class="kpi-value accent" style="font-size: 20px;">${latestIos ? `v${escapeHtml(latestIos.ios.version)} (#${latestIos.ios.build})` : '暂未发布'}</div>
        <div class="small" style="margin-top: 4px;">最低兼容 Build：${policy.ios.minSupportedBuild || '不强制'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">版本记录总数</div>
        <div class="kpi-value">${releases.length}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">稍后提醒冷却</div>
        <div class="kpi-value" style="font-size: 20px;">Android ${policy.android.snoozeDays} 天 / iOS ${policy.ios.snoozeDays} 天</div>
      </div>
    </div>

    <section class="panel">
      <div class="section-heading">
        <div>
          <h2>双端全局更新策略</h2>
          <p>低于「最低兼容 Build」的版本会触发不可跳过的强制更新；服务端会拒绝高于最新已发布 Build 的危险配置。</p>
        </div>
      </div>
      <form class="editor-form" method="post" action="/admin/version/policy">
        <div class="grid">
          <div class="sub-box">
            <p class="sub-box-title">Android 策略</p>
            <label class="checkbox-row">
              <input type="checkbox" name="androidPromptEnabled" value="true"${policy.android.promptEnabled ? ' checked' : ''} />
              启用启动自动更新提示
            </label>
            <label>最低兼容 Build（0 = 不强制更新）
              <input type="number" min="0" name="androidMinSupportedBuild" value="${policy.android.minSupportedBuild}" required />
            </label>
            <label>「稍后提醒」冷却天数（1–30 天）
              <input type="number" min="1" max="30" name="androidSnoozeDays" value="${policy.android.snoozeDays}" required />
            </label>
            <label>应用内下载信任域名（逗号分隔）
              <input type="text" name="androidAllowedHosts" value="${escapeHtml((policy.android.allowedDownloadHosts ?? []).join(', '))}" />
            </label>
          </div>
          <div class="sub-box">
            <p class="sub-box-title">iOS / App Store 策略</p>
            <label class="checkbox-row">
              <input type="checkbox" name="iosPromptEnabled" value="true"${policy.ios.promptEnabled ? ' checked' : ''} />
              启用启动自动更新提示
            </label>
            <label>最低兼容 Build（0 = 不强制更新）
              <input type="number" min="0" name="iosMinSupportedBuild" value="${policy.ios.minSupportedBuild}" required />
            </label>
            <label>「稍后提醒」冷却天数（1–30 天）
              <input type="number" min="1" max="30" name="iosSnoozeDays" value="${policy.ios.snoozeDays}" required />
            </label>
            <label>默认 App Store 链接（留空则无链接纯提示）
              <input type="url" name="iosDefaultAppStoreUrl" value="${escapeHtml(policy.ios.defaultAppStoreUrl)}" placeholder="https://apps.apple.com/cn/app/shuyo/id6818388248" />
            </label>
          </div>
        </div>
        <div><button type="submit">保存全局策略</button></div>
      </form>
    </section>

    <section class="panel">
      <div class="section-heading">
        <div>
          <h2>版本发布记录</h2>
          <p>按构建号倒序排列；公开版本同步展示在客户端「关于 ShuYo → 更新日志」中。</p>
        </div>
      </div>
      <div class="publication-list">
        ${releaseRows || '<p class="small">暂无版本记录，点击右上角「新建版本发布」添加首个版本。</p>'}
      </div>
    </section>`, csrfToken);
}

function renderReleaseEditorPage({
  release = null,
  policy,
  csrfToken,
  admin,
  errorMessage = '',
}) {
  const isEdit = Boolean(release);
  const action = isEdit ? `/admin/releases/${encodeURIComponent(release.id)}/edit` : '/admin/releases';
  const arm64 = release?.android?.artifacts?.['arm64-v8a'] ?? {};
  const androidStatus = release?.android?.status ?? 'draft';
  const iosStatus = release?.ios?.status ?? 'draft';
  const iosPromptMode = release?.ios?.promptMode ?? 'auto_when_store_ready';

  return shell(isEdit ? '编辑版本发布' : '新建版本发布', `${adminNav('version', admin)}
    <header class="page-header">
      <div>
        <p class="eyebrow"><a href="/admin/version">版本发布</a> / ${isEdit ? '编辑' : '新建'}</p>
        <h1 class="title">${isEdit ? `编辑 ShuYo ${escapeHtml(release.version)}` : '新建版本发布'}</h1>
        <p class="subtitle">填写更新日志并分别配置 Android APK 校验信息与 iOS App Store 发布状态。</p>
      </div>
      <a class="btn secondary" href="/admin/version">返回版本发布</a>
    </header>
    ${errorMessage ? renderToast(errorMessage, true) : ''}
    <div class="editor-shell">
      <section class="panel">
        <form class="editor-form" method="post" action="${action}">
          <div class="grid">
            <label>版本号
              <input name="version" value="${escapeHtml(release?.version ?? '')}" placeholder="例如 1.1.0" required />
            </label>
            <label>逻辑 Build 号
              <input type="number" min="1" name="build" value="${escapeHtml(release?.build ?? '')}" placeholder="例如 28" required />
            </label>
          </div>
          <label>更新标题
            <input name="title" data-preview-title maxlength="160" value="${escapeHtml(release?.title ?? '')}" placeholder="留空默认 ShuYo {版本号}" />
          </label>
          <div>
            <label>更新日志（Markdown）
              <textarea name="changelog" data-markdown-editor rows="10" placeholder="### 新增&#10;- 全新通知公告与未读红点&#10;- Android 应用内下载更新">${escapeHtml(release?.changelog ?? '')}</textarea>
            </label>
            <div class="upload-box" style="margin-top: 8px;" data-image-upload="/admin/content/images" data-csrf="${escapeHtml(csrfToken)}">
              <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传更新说明配图" />
              <button type="button" class="btn secondary small-btn" data-upload-trigger>上传并插入图片</button>
              <span class="small" data-upload-status>PNG/JPEG/WebP，单张 ≤ 2 MB</span>
            </div>
          </div>

          <div class="sub-box">
            <p class="sub-box-title">Android 渠道配置</p>
            <div class="grid">
              <label>Android 发布状态
                <select name="androidStatus">
                  <option value="draft"${androidStatus === 'draft' ? ' selected' : ''}>草稿（不对外展示）</option>
                  <option value="published"${androidStatus === 'published' ? ' selected' : ''}>已发布（参与推荐与日志）</option>
                  <option value="paused"${androidStatus === 'paused' ? ' selected' : ''}>已暂停（紧急停止推送）</option>
                </select>
              </label>
              <label>Android Build 号（留空同主 Build）
                <input type="number" min="1" name="androidBuild" value="${escapeHtml(release?.android?.build ?? '')}" />
              </label>
            </div>
            <label>arm64-v8a APK 直链（HTTPS）
              <input type="url" name="androidApkUrl" value="${escapeHtml(arm64.url ?? '')}" placeholder="https://download.shuyo.work/ShuYo-v1.1.0.apk" />
            </label>
            <div class="grid">
              <label>APK SHA-256（64 位十六进制，填后启用应用内直装）
                <input class="mono" name="androidSha256" value="${escapeHtml(arm64.sha256 ?? '')}" placeholder="粘贴 .sha256 文件中的 64 位哈希" />
                <span class="field-hint">留空时客户端将自动回退外部浏览器下载</span>
              </label>
              <label>APK 字节大小（选填）
                <input type="number" min="1" name="androidSizeBytes" value="${escapeHtml(arm64.sizeBytes ?? '')}" placeholder="字节数，便于提前检查空间" />
              </label>
            </div>
            <label>备用浏览器下载页（HTTPS，选填）
              <input type="url" name="androidFallbackUrl" value="${escapeHtml(release?.android?.fallbackUrl ?? '')}" placeholder="https://github.com/shuosc/ShuYo/releases/tag/v1.1.0" />
            </label>
          </div>

          <div class="sub-box">
            <p class="sub-box-title">iOS / App Store 渠道配置</p>
            <div class="grid">
              <label>iOS 发布状态
                <select name="iosStatus">
                  <option value="draft"${iosStatus === 'draft' ? ' selected' : ''}>草稿</option>
                  <option value="reviewing"${iosStatus === 'reviewing' ? ' selected' : ''}>审核中（绝不提醒）</option>
                  <option value="phased"${iosStatus === 'phased' ? ' selected' : ''}>分阶段发布（仅手动检查可更）</option>
                  <option value="published"${iosStatus === 'published' ? ' selected' : ''}>全量已发布（可启动提示）</option>
                  <option value="paused"${iosStatus === 'paused' ? ' selected' : ''}>已暂停</option>
                </select>
              </label>
              <label>iOS 启动提醒策略
                <select name="iosPromptMode">
                  <option value="auto_when_store_ready"${iosPromptMode === 'auto_when_store_ready' ? ' selected' : ''}>商店确认可更后启动提示（推荐）</option>
                  <option value="auto_direct"${iosPromptMode === 'auto_direct' ? ' selected' : ''}>直接按后台版本启动提示</option>
                  <option value="manual_only"${iosPromptMode === 'manual_only' ? ' selected' : ''}>仅设置页手动检查</option>
                </select>
              </label>
            </div>
            <div class="grid">
              <label>iOS 版本号（留空同主版本）
                <input name="iosVersion" value="${escapeHtml(release?.ios?.version ?? '')}" />
              </label>
              <label>iOS Build 号（留空同主 Build）
                <input type="number" min="1" name="iosBuild" value="${escapeHtml(release?.ios?.build ?? '')}" />
              </label>
            </div>
            <label>App Store 链接（留空则继承全局：${escapeHtml(policy?.ios?.defaultAppStoreUrl || '无默认链接')}）
              <input type="url" name="iosAppStoreUrl" value="${escapeHtml(release?.ios?.appStoreUrl ?? '')}" placeholder="https://apps.apple.com/cn/app/shuyo/id6818388248" />
            </label>
            <label class="checkbox-row">
              <input type="checkbox" name="iosNoDownloadLink" value="true"${release?.ios?.noDownloadLink ? ' checked' : ''} />
              无下载链接纯提示模式（不显示跳转链接，仅提示用户前往 App Store 更新）
            </label>
          </div>

          <div class="row">
            <button type="submit">${isEdit ? '保存版本' : '创建版本'}</button>
            <a class="btn secondary" href="/admin/version">取消</a>
          </div>
        </form>
      </section>

      <aside class="panel preview-sticky" data-live-preview data-csrf="${escapeHtml(csrfToken)}">
        <div class="section-heading">
          <div><h2>更新弹窗实时预览</h2><p>预览更新日志在客户端纯白卡片弹窗中的呈现效果。</p></div>
        </div>
        <div class="error hidden" data-preview-error></div>
        <div class="phone-preview">
          <div class="phone-dialog-mock">
            <div class="phone-dialog-head">
              <span class="badge info">发现新版本</span>
              <h4 data-preview-title-out>${escapeHtml(release?.title || 'ShuYo 新版本')}</h4>
            </div>
            <div class="phone-dialog-body markdown-preview" data-preview-html></div>
            <div class="phone-dialog-foot">
              <span class="btn secondary small-btn" style="pointer-events: none;">稍后提醒</span>
              <span class="btn small-btn" style="pointer-events: none;">立即更新</span>
            </div>
          </div>
        </div>
      </aside>
    </div>`, csrfToken);
}

export {
  renderReleaseEditorPage,
  renderReleasesDashboardPage,
};
