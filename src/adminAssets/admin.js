(() => {
  // 1. Mobile sidebar toggle & drawer UX
  const sidebar = document.getElementById('admin-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('mobile-menu-toggle');
  if (sidebar && backdrop && menuBtn) {
    menuBtn.setAttribute('aria-controls', 'admin-sidebar');
    menuBtn.setAttribute('aria-expanded', 'false');

    const sidebarBrand = sidebar.querySelector('.sidebar-brand');
    let closeBtn = null;
    if (sidebarBrand && !sidebarBrand.querySelector('.sidebar-close-btn')) {
      closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'sidebar-close-btn';
      closeBtn.setAttribute('aria-label', '关闭导航菜单');
      closeBtn.textContent = '×';
      sidebarBrand.appendChild(closeBtn);
    }

    let pendingBadgeTotal = 0;
    for (const badge of sidebar.querySelectorAll('.nav-badge')) {
      const count = Number.parseInt(badge.textContent || '0', 10);
      if (Number.isFinite(count) && count > 0) pendingBadgeTotal += count;
    }
    if (pendingBadgeTotal > 0 && !menuBtn.querySelector('.mobile-menu-badge')) {
      const badgeEl = document.createElement('span');
      badgeEl.className = 'mobile-menu-badge';
      badgeEl.textContent = pendingBadgeTotal > 99 ? '99+' : String(pendingBadgeTotal);
      badgeEl.setAttribute('aria-label', `${pendingBadgeTotal} 条待处理`);
      menuBtn.appendChild(badgeEl);
    }

    const setOpen = (open) => {
      sidebar.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
      document.documentElement.classList.toggle('sidebar-open', open);
      document.body.classList.toggle('sidebar-open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    const close = () => setOpen(false);

    menuBtn.addEventListener('click', () => {
      setOpen(!sidebar.classList.contains('open'));
    });
    backdrop.addEventListener('click', close);
    if (closeBtn) closeBtn.addEventListener('click', close);
    sidebar.addEventListener('click', (event) => {
      if (event.target?.closest?.('a.nav-link')) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sidebar.classList.contains('open')) close();
    });
    const desktopMq = window.matchMedia?.('(min-width: 961px)');
    if (desktopMq) {
      const onMediaChange = (event) => {
        if (event.matches) close();
      };
      if (typeof desktopMq.addEventListener === 'function') {
        desktopMq.addEventListener('change', onMediaChange);
      } else if (typeof desktopMq.addListener === 'function') {
        desktopMq.addListener(onMediaChange);
      }
    }
  }

  // 2. Dismissible toast notice
  for (const banner of document.querySelectorAll('.notice[data-auto-dismiss]')) {
    const closeBtn = banner.querySelector('.toast-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => banner.remove());
    }
    setTimeout(() => {
      if (banner.isConnected) banner.remove();
    }, 6000);
  }

  // 3. Native <dialog> confirmation for forms with data-confirm
  const modal = document.getElementById('admin-confirm-dialog');
  if (modal && typeof modal.showModal === 'function') {
    const titleEl = modal.querySelector('[data-confirm-title]');
    const bodyEl = modal.querySelector('[data-confirm-body]');
    const okBtn = modal.querySelector('[data-confirm-ok]');
    const cancelBtn = modal.querySelector('[data-confirm-cancel]');
    let pendingForm = null;

    document.addEventListener('submit', (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const message = form.dataset.confirm;
      if (!message || form.dataset.confirmed === 'true') return;
      event.preventDefault();
      pendingForm = form;
      if (titleEl) titleEl.textContent = form.dataset.confirmTitle || '确认操作';
      if (bodyEl) bodyEl.textContent = message;
      modal.showModal();
    });

    if (okBtn) {
      okBtn.addEventListener('click', () => {
        const target = pendingForm;
        pendingForm = null;
        modal.close();
        if (target) {
          target.dataset.confirmed = 'true';
          target.submit();
        }
      });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        pendingForm = null;
        modal.close();
      });
    }
  }

  // 4. Announcement level-dependent fields
  const levelRadios = document.querySelectorAll('input[name="level"]');
  const syncLevelFields = () => {
    const checked = document.querySelector('input[name="level"]:checked');
    const level = checked ? checked.value : 'normal';
    const isReminder = level === 'important' || level === 'urgent';
    const isUrgent = level === 'urgent';
    for (const el of document.querySelectorAll('[data-show-for-reminder]')) {
      el.classList.toggle('hidden', !isReminder);
    }
    for (const el of document.querySelectorAll('[data-show-for-urgent]')) {
      el.classList.toggle('hidden', !isUrgent);
    }
    updatePhonePreview();
  };
  for (const radio of levelRadios) {
    radio.addEventListener('change', syncLevelFields);
  }

  // 5. Quick-insert internal links into active markdown textarea
  let activeMarkdownEditor = document.querySelector('textarea[data-markdown-editor]');
  document.addEventListener('focusin', (event) => {
    if (event.target?.matches?.('textarea[data-markdown-editor], textarea[name="content"], textarea[name="changelog"]')) {
      activeMarkdownEditor = event.target;
    }
  });

  for (const btn of document.querySelectorAll('[data-insert-text]')) {
    btn.addEventListener('click', () => {
      const target = activeMarkdownEditor || document.querySelector('textarea[data-markdown-editor]');
      if (!target) return;
      const snippet = btn.dataset.insertText || '';
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      target.setRangeText(snippet, start, end, 'end');
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.focus();
    });
  }

  // 6. Unified async image uploader (for announcements, releases, tips)
  for (const uploadBox of document.querySelectorAll('[data-image-upload]')) {
    const fileInput = uploadBox.querySelector('input[type="file"]');
    const uploadBtn = uploadBox.querySelector('[data-upload-trigger]');
    const statusEl = uploadBox.querySelector('[data-upload-status]');
    const endpoint = uploadBox.dataset.imageUpload;
    const csrf = uploadBox.dataset.csrf;
    if (!fileInput || !uploadBtn || !endpoint) continue;

    uploadBtn.addEventListener('click', async () => {
      const file = fileInput.files?.[0];
      if (!file) {
        if (statusEl) statusEl.textContent = '请先选择图片文件。';
        return;
      }
      uploadBtn.disabled = true;
      if (statusEl) statusEl.textContent = '正在上传图片…';
      try {
        const formData = new FormData();
        if (csrf) formData.set('_csrf', csrf);
        formData.set('image', file);
        const response = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
          body: formData,
        });
        if (!response.ok) {
          throw new Error((await response.text()).slice(0, 120) || '图片上传失败');
        }
        const payload = await response.json();
        const url = payload?.data?.url;
        if (typeof url !== 'string' || !/^\/api\/v1\/(?:tips|content)\/images\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(url)) {
          throw new Error('服务器未返回有效的图片地址');
        }
        const target = activeMarkdownEditor || document.querySelector('textarea[data-markdown-editor]');
        if (target) {
          const snippet = `\n![图片](${url})\n`;
          const start = target.selectionStart ?? target.value.length;
          const end = target.selectionEnd ?? target.value.length;
          target.setRangeText(snippet, start, end, 'end');
          target.dispatchEvent(new Event('input', { bubbles: true }));
          target.focus();
        }
        fileInput.value = '';
        if (statusEl) statusEl.textContent = '已插入正文，继续编辑或保存即可。';
      } catch (error) {
        if (statusEl) statusEl.textContent = error.message || '图片上传失败，请稍后重试。';
      } finally {
        uploadBtn.disabled = false;
      }
    });
  }

  // 7. Live server-rendered Markdown preview & mobile mockup sync
  const previewContainer = document.querySelector('[data-live-preview]');
  const titleInput = document.querySelector('input[data-preview-title]');
  const markdownInput = document.querySelector('textarea[data-markdown-editor]');
  const delayInput = document.querySelector('select[name="confirmDelaySeconds"]');
  const bannerMock = document.querySelector('[data-phone-banner]');
  const dialogMock = document.querySelector('[data-phone-dialog]');
  const normalHint = document.querySelector('[data-phone-normal-hint]');
  let previewTimer = null;

  function updatePhonePreview() {
    const title = (titleInput?.value || '').trim() || '公告标题预览';
    const checked = document.querySelector('input[name="level"]:checked');
    const level = checked ? checked.value : null;
    for (const el of document.querySelectorAll('[data-preview-title-out]')) {
      el.textContent = title;
    }
    if (level) {
      if (bannerMock) bannerMock.classList.toggle('hidden', level !== 'urgent');
      if (dialogMock) {
        const popupUrgent = document.querySelector('input[name="popupOnUrgent"]')?.checked;
        dialogMock.classList.toggle('hidden', !(level === 'important' || (level === 'urgent' && popupUrgent)));
      }
      if (normalHint) normalHint.classList.toggle('hidden', level !== 'normal');
      const badge = document.querySelector('[data-preview-level-badge]');
      if (badge) {
        badge.textContent = level === 'urgent' ? '紧急通知' : '重要公告';
        badge.className = level === 'urgent' ? 'badge bad' : 'badge warn';
      }
    }
    const okLabel = document.querySelector('[data-preview-ok-btn]');
    if (okLabel && delayInput) {
      const secs = Number.parseInt(delayInput.value || '0', 10) || 0;
      okLabel.textContent = secs > 0 ? `知道了（${secs}）` : '知道了';
    }
  }

  async function refreshMarkdownPreview() {
    if (!previewContainer || !markdownInput) return;
    const csrf = previewContainer.dataset.csrf || '';
    const source = markdownInput.value || '';
    const errorEl = document.querySelector('[data-preview-error]');
    try {
      const response = await fetch('/admin/preview/markdown', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrf,
        },
        body: JSON.stringify({ _csrf: csrf, content: source }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (errorEl) {
          errorEl.textContent = data.error || '格式校验未通过';
          errorEl.classList.remove('hidden');
        }
        return;
      }
      if (errorEl) errorEl.classList.add('hidden');
      for (const out of document.querySelectorAll('[data-preview-html]')) {
        out.innerHTML = data.html || '<p class="muted">在左侧输入正文即可实时预览效果。</p>';
      }
    } catch {
      // Ignore transient network glitches during live typing.
    }
  }

  if (markdownInput && previewContainer) {
    const schedulePreview = () => {
      updatePhonePreview();
      clearTimeout(previewTimer);
      previewTimer = setTimeout(refreshMarkdownPreview, 240);
    };
    markdownInput.addEventListener('input', schedulePreview);
    if (titleInput) titleInput.addEventListener('input', updatePhonePreview);
    if (delayInput) delayInput.addEventListener('change', updatePhonePreview);
    const popupUrgentBox = document.querySelector('input[name="popupOnUrgent"]');
    if (popupUrgentBox) popupUrgentBox.addEventListener('change', updatePhonePreview);
    syncLevelFields();
    refreshMarkdownPreview();
  } else if (levelRadios.length > 0) {
    syncLevelFields();
  }

  // 8. Unified dashboard pending feedback channel filter
  const filterBtns = document.querySelectorAll('[data-inbox-filter]');
  const inboxList = document.querySelector('[data-inbox-list]');
  if (filterBtns.length > 0 && inboxList) {
    let emptyBanner = null;
    for (const btn of filterBtns) {
      btn.addEventListener('click', () => {
        const channel = btn.dataset.inboxFilter || 'all';
        for (const other of filterBtns) {
          other.classList.toggle('active', other === btn);
        }
        let visibleCount = 0;
        for (const row of inboxList.querySelectorAll('[data-inbox-channel]')) {
          const matched = channel === 'all' || row.dataset.inboxChannel === channel;
          row.classList.toggle('hidden', !matched);
          if (matched) visibleCount += 1;
        }
        if (visibleCount === 0) {
          if (!emptyBanner) {
            emptyBanner = document.createElement('div');
            emptyBanner.className = 'empty-state compact';
            emptyBanner.textContent = '该分类下暂无待处理反馈。';
            inboxList.appendChild(emptyBanner);
          }
          emptyBanner.classList.remove('hidden');
        } else if (emptyBanner) {
          emptyBanner.classList.add('hidden');
        }
      });
    }
  }

  // 9. Version distribution window switcher (7d / 1d / all)
  for (const card of document.querySelectorAll('[data-version-card]')) {
    const tabs = card.querySelectorAll('[data-version-tab]');
    const panes = card.querySelectorAll('[data-version-pane]');
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        const key = tab.dataset.versionTab;
        for (const other of tabs) {
          other.classList.toggle('active', other === tab);
        }
        for (const pane of panes) {
          pane.classList.toggle('hidden', pane.dataset.versionPane !== key);
        }
      });
    }
  }

  // 10. Touch-friendly tap-to-inspect for 14-day DAU chart bars
  const dauChart = document.querySelector('.dau-chart');
  if (dauChart) {
    const cols = dauChart.querySelectorAll('.dau-col');
    for (const col of cols) {
      col.addEventListener('click', () => {
        const wasActive = col.classList.contains('is-active');
        for (const other of cols) other.classList.remove('is-active');
        if (!wasActive) col.classList.add('is-active');
      });
    }
  }
})();
