(function initMonitorApp() {
  'use strict';

  const POLL_ACTIVE_MS = 250;
  const POLL_IDLE_MS = 1000;

  const el = (id) => document.getElementById(id);

  let previousRawState = '';
  let lastState = null;
  const expandedTimelines = new Set();
  const rawViewRuns = new Set();

  function createNode(parent, tag, text, cls) {
    const node = document.createElement(tag);
    if (text) {
      node.textContent = text;
    }
    if (cls) {
      node.className = cls;
    }
    if (parent) {
      parent.append(node);
    }
    return node;
  }

  function formatDuration(seconds) {
    if (typeof seconds !== 'number' || Number.isNaN(seconds) || seconds < 0) {
      return '';
    }
    if (seconds < 60) {
      return `${seconds.toFixed(1)} s`;
    }
    const mins = Math.floor(seconds / 60);
    const rem = Math.round(seconds % 60);
    return `${mins}m ${String(rem).padStart(2, '0')}s`;
  }

  function formatTokens(usage) {
    if (!usage || typeof usage !== 'object') {
      return '';
    }
    const total = usage.total_tokens || (usage.input_tokens || 0) + (usage.output_tokens || 0);
    if (!total) {
      return '';
    }
    return `${total.toLocaleString('en-US')} tokens`;
  }

  function formatModelBadge(run) {
    const model = run.model || (run.configuredModel ? run.configuredModel + ' (mặc định)' : 'Chưa rõ model');
    return run.effort ? model + ' · ' + run.effort : model;
  }

  function getRunOutputText(run) {
    if (typeof run.finalOutput === 'string' && run.finalOutput.length > 0) {
      return run.finalOutput;
    }
    if (typeof run.reply === 'string' && run.reply.length > 0) {
      return run.reply;
    }
    return '';
  }

  function copyText(text, button) {
    const originalLabel = button.textContent;
    const markCopied = () => {
      button.textContent = 'Đã sao chép';
      setTimeout(() => {
        if (button.isConnected) {
          button.textContent = originalLabel;
        }
      }, 1500);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(() => fallbackCopy(text, markCopied));
    } else {
      fallbackCopy(text, markCopied);
    }
  }

  function fallbackCopy(text, onSuccess) {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      onSuccess();
    } catch {
      // Ignore clipboard failure when running in restricted frames.
    }
  }

  function getStatusMeta(run) {
    if (run.ok === true) {
      return { cls: 'ok', active: false, label: run.state || 'Hoàn tất' };
    }
    if (run.ok === false) {
      return { cls: 'bad', active: false, label: run.state || 'Chưa hoàn tất' };
    }
    if (run.state === 'Gián đoạn') {
      return { cls: 'warn', active: false, label: 'Gián đoạn' };
    }
    return { cls: 'active', active: true, label: run.state || 'Đang xử lý' };
  }

  function renderOutputContent(container, text, isStreaming, isRaw) {
    if (isRaw) {
      const pre = document.createElement('pre');
      pre.className = 'output-raw';
      pre.textContent = text;
      if (isStreaming) {
        const caret = document.createElement('span');
        caret.className = 'stream-caret';
        pre.append(caret);
      }
      container.replaceChildren(pre);
      return;
    }

    const body = document.createElement('div');
    body.className = 'output-body';
    window.AgyMarkdown.renderMarkdown(body, text, { streaming: isStreaming });
    container.replaceChildren(body);
  }

  function createRunCard(run, threadId, runKey) {
    const status = getStatusMeta(run);
    const isRunning = !run.end && status.active;
    const outputText = getRunOutputText(run);

    const card = createNode(
      null,
      'article',
      '',
      `run-card${isRunning ? ' is-active' : ''}${run.ok === false ? ' is-error' : ''}`
    );

    // Keep active and failed states visible.
    const header = createNode(card, 'div', '', 'run-header');
    const left = createNode(header, 'div', '', 'run-header-left');
    const right = createNode(header, 'div', '', 'run-header-right');

    if (status.cls !== 'ok') {
      const badge = createNode(left, 'span', '', `status-badge ${status.cls}`);
      createNode(badge, 'span', '', `dot${isRunning ? ' pulse' : ''}`);
      createNode(badge, 'span', status.label);
    }

    const modeLabel = run.mode === 'accept-edits' ? 'EDIT' : 'PLAN';
    createNode(
      left,
      'span',
      modeLabel,
      `chip mono${run.mode === 'accept-edits' ? ' mode-edit' : ''}`
    );

    createNode(left, 'span', formatModelBadge(run), 'run-model');

    const tokensText = formatTokens(run.usage);
    if (tokensText) {
      createNode(right, 'span', tokensText, 'chip mono');
    }

    const durationNode = createNode(right, 'span', '', 'chip mono');
    if (typeof run.durationSeconds === 'number') {
      durationNode.textContent = formatDuration(run.durationSeconds);
    } else if (run.end && run.start) {
      durationNode.textContent = formatDuration((run.end - run.start) / 1000);
    } else if (run.start && isRunning) {
      durationNode.dataset.liveStart = String(run.start);
      durationNode.textContent = formatDuration((Date.now() - run.start) / 1000);
    } else {
      durationNode.remove();
    }

    const body = createNode(card, 'div', '', 'run-body');

    // Input prompt section.
    const promptWrap = createNode(body, 'div');
    const promptLabel = createNode(promptWrap, 'div', '', 'block-label');
    createNode(promptLabel, 'span', 'Yêu cầu', 'block-title');
    createNode(promptWrap, 'div', run.task || '', 'prompt-box');

    // Collapsible execution timeline section.
    const timeline = createNode(body, 'details', '', 'timeline');
    timeline.open = expandedTimelines.has(runKey);
    timeline.ontoggle = () => {
      if (timeline.isConnected) {
        if (timeline.open) {
          expandedTimelines.add(runKey);
        } else {
          expandedTimelines.delete(runKey);
        }
      }
    };

    const summary = createNode(timeline, 'summary');
    const summaryLeft = createNode(summary, 'span', '', 'timeline-summary-left');
    createNode(summaryLeft, 'span', '', 'timeline-chevron');

    const lastStep = run.steps.at(-1);
    const activeToolTitle =
      isRunning && lastStep && lastStep.title.startsWith('Đang chạy')
        ? lastStep.title
        : run.steps.length > 0
          ? `Tiến trình thực thi · ${lastStep.title}`
          : 'Chi tiết phiên làm việc';
    createNode(summaryLeft, 'span', activeToolTitle, 'timeline-summary-text');
    createNode(summary, 'span', `${run.steps.length} bước`, 'timeline-count');

    const timelineBody = createNode(timeline, 'div', '', 'timeline-content');
    const idsRow = createNode(timelineBody, 'div', '', 'timeline-ids');
    createNode(idsRow, 'span', `Codex: ${threadId}`);
    if (run.id) {
      createNode(idsRow, 'span', `AGY: ${run.id}`);
    }

    for (const step of run.steps) {
      const row = createNode(timelineBody, 'div', '', 'step-row');
      createNode(row, 'time', new Date(step.time).toLocaleTimeString('vi-VN'), 'step-time');
      createNode(row, 'span', step.title, 'step-title');
      if (step.target) {
        const shortTarget = step.target.includes('\\') || step.target.includes('/')
          ? step.target.split(/[\\/]/).pop()
          : step.target;
        const targetEl = createNode(row, 'code', shortTarget, 'step-target');
        targetEl.title = step.target;
      }
    }

    // Error details callout when a run failed.
    if (run.ok === false && run.error) {
      createNode(body, 'div', run.error, 'error-box');
    }

    // Dedicated Output / Report section (streaming while running, delivered when done).
    const shouldShowOutputBox = Boolean(outputText) || isRunning || Boolean(run.end);
    if (shouldShowOutputBox) {
      const outputBox = createNode(body, 'div', '', 'output-box');
      const outputHeader = createNode(outputBox, 'div', '', 'output-header');
      const outLeft = createNode(outputHeader, 'div', '', 'output-header-left');
      const outActions = createNode(outputHeader, 'div', '', 'output-actions');

      createNode(outLeft, 'span', 'Kết quả báo cáo', 'block-title');

      if (isRunning) {
        createNode(
          outLeft,
          'span',
          outputText ? 'Đang stream' : 'Đang chờ phản hồi',
          'output-tag streaming'
        );
      } else if (run.ok !== true) {
        createNode(outLeft, 'span', 'Chưa hoàn tất', 'output-tag failed');
      }

      const contentHost = createNode(outputBox, 'div');

      if (outputText) {
        const isRaw = rawViewRuns.has(runKey);
        const toggleBtn = createNode(
          outActions,
          'button',
          isRaw ? 'Định dạng' : 'Raw',
          `btn${isRaw ? ' active' : ''}`
        );
        toggleBtn.type = 'button';
        toggleBtn.onclick = () => {
          const nextRaw = !rawViewRuns.has(runKey);
          if (nextRaw) {
            rawViewRuns.add(runKey);
          } else {
            rawViewRuns.delete(runKey);
          }
          toggleBtn.textContent = nextRaw ? 'Định dạng' : 'Raw';
          toggleBtn.className = `btn${nextRaw ? ' active' : ''}`;
          renderOutputContent(contentHost, outputText, isRunning, nextRaw);
        };

        const copyBtn = createNode(outActions, 'button', 'Sao chép', 'btn');
        copyBtn.type = 'button';
        copyBtn.onclick = () => copyText(outputText, copyBtn);

        renderOutputContent(contentHost, outputText, isRunning, isRaw);
      } else if (isRunning) {
        const placeholder = createNode(
          contentHost,
          'div',
          'AGY đang xử lý và chưa xuất nội dung phản hồi',
          'output-placeholder'
        );
        createNode(placeholder, 'span', '', 'stream-caret');
      } else {
        createNode(
          contentHost,
          'div',
          'Không có nội dung phản hồi từ AGY.',
          'output-placeholder'
        );
      }
    }

    return card;
  }

  const dateFormat = new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short', timeStyle: 'short',
  });

  function normalize(text) {
    return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  }

  async function deleteThread(threadId, button) {
    if (typeof confirm === 'function' && !confirm('Xóa toàn bộ lịch sử hội thoại này?')) {
      return;
    }
    button.disabled = true;
    button.textContent = 'Đang xóa...';
    try {
      const response = await fetch('/' + encodeURIComponent(threadId) + '/', {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (!response.ok) {
        let message = 'Không thể xóa hội thoại';
        try {
          const data = await response.json();
          if (data && data.error) message = data.error;
        } catch {
          // Keep default error message.
        }
        throw new Error(message);
      }
      previousRawState = '';
      await pollState();
    } catch (err) {
      button.disabled = false;
      button.textContent = 'Xóa';
      if (typeof alert === 'function') {
        alert(err && err.message ? err.message : 'Không thể xóa hội thoại');
      }
    }
  }

  function renderHome() {
    const { threads } = lastState;
    document.title = 'Hội thoại · AGY Subagent Monitor';
    el('home').hidden = false;
    const query = normalize(el('search').value.trim());
    const onlyActive = el('active-only').checked;
    const results = threads.filter((item) =>
      (!onlyActive || item.active) && normalize(item.title + ' ' + item.thread).includes(query)
    );
    const list = el('threads');
    const focused = document.activeElement?.dataset?.thread;
    const rows = document.createDocumentFragment();
    let restoreFocus;
    for (const item of results) {
      const row = createNode(rows, 'div', '', 'thread-row');
      row.dataset.thread = item.thread;
      const link = createNode(row, 'a', '', 'thread-link');
      link.href = '/' + encodeURIComponent(item.thread) + '/';
      link.dataset.thread = item.thread;
      if (focused === item.thread) restoreFocus = link;
      const info = createNode(link, 'div', '', 'thread-info');
      createNode(info, 'strong', item.title || 'Hội thoại AGY', 'thread-title');
      const meta = createNode(info, 'div', '', 'thread-meta');
      createNode(meta, 'span', item.count + ' tác vụ');
      createNode(meta, 'code', item.thread.slice(-8)).title = item.thread;
      createNode(link, 'time', dateFormat.format(item.updated), 'updated');
      const tone = item.active ? 'live' : item.state === 'Hoàn tất' ? 'done' : 'stopped';
      const status = createNode(link, 'span', '', 'thread-status ' + tone);
      createNode(status, 'span', '', 'dot');
      createNode(status, 'span', item.state);
      createNode(link, 'span', '›', 'thread-arrow').setAttribute('aria-hidden', 'true');
      const delBtn = createNode(row, 'button', 'Xóa', 'btn btn-danger thread-delete');
      delBtn.type = 'button';
      delBtn.dataset.deleteThread = item.thread;
      delBtn.setAttribute('aria-label', 'Xóa hội thoại ' + (item.title || item.thread));
      if (item.active) {
        delBtn.disabled = true;
        delBtn.title = 'Không thể xóa khi đang có tác vụ chạy';
      } else {
        delBtn.onclick = () => deleteThread(item.thread, delBtn);
      }
    }
    if (!results.length) {
      const empty = createNode(rows, 'div', '', 'empty-state');
      createNode(empty, 'p', threads.length ? 'Không tìm thấy hội thoại' : 'Chưa có hội thoại AGY', 'empty-title');
      createNode(empty, 'p', threads.length ? 'Thử đổi từ khóa hoặc bỏ bộ lọc.' :
        'Hội thoại sẽ xuất hiện ở đây khi Codex giao việc cho AGY.', 'empty-sub');
    }
    list.replaceChildren(rows);
    restoreFocus?.focus({ preventScroll: true });
  }

  el('search').addEventListener('input', renderHome);
  el('active-only').addEventListener('change', renderHome);

  function renderState(state) {
    if (state.threads) return renderHome();
    el('back-home').hidden = false;
    el('count-pill').hidden = false;
    const shouldAutoScroll =
      !previousRawState ||
      document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 96;

    const threadPill = el('thread-pill');
    if (state.thread) {
      threadPill.textContent = `Thread ${state.thread.slice(0, 8)}`;
      threadPill.title = state.thread;
      threadPill.hidden = false;
    }

    const countPill = el('count-pill');
    countPill.textContent = `${state.runs.length} tác vụ`;

    const feed = el('feed');

    if (!state.runs.length) {
      feed.replaceChildren();
      const empty = createNode(feed, 'div', '', 'empty-state');
      createNode(empty, 'p', 'Đang chờ Codex giao nhiệm vụ', 'empty-title');
      createNode(
        empty,
        'p',
        'Khi tác vụ bắt đầu, tiến trình thực thi và kết quả báo cáo sẽ hiển thị trực tiếp tại đây.',
        'empty-sub'
      );
    } else {
      const existingByKey = new Map();
      for (const child of Array.from(feed.children)) {
        if (child.dataset && child.dataset.runKey) {
          existingByKey.set(child.dataset.runKey, child);
        } else {
          child.remove();
        }
      }

      const activeKeys = new Set();
      state.runs.forEach((run, index) => {
        const runKey = run.runId || `${run.start}-${run.pid || index}`;
        const snapshot = JSON.stringify(run);
        activeKeys.add(runKey);

        const existing = existingByKey.get(runKey);
        if (existing && existing.dataset.snapshot === snapshot) {
          return;
        }

        const nextCard = createRunCard(run, state.thread, runKey);
        nextCard.dataset.runKey = runKey;
        nextCard.dataset.snapshot = snapshot;

        if (existing) {
          existing.replaceWith(nextCard);
        } else {
          feed.append(nextCard);
        }
      });

      for (const [key, node] of existingByKey.entries()) {
        if (!activeKeys.has(key)) {
          node.remove();
        }
      }
    }

    if (shouldAutoScroll) {
      window.scrollTo(0, document.documentElement.scrollHeight);
    }
  }

  function updateLiveTimers() {
    const nodes = document.querySelectorAll('[data-live-start]');
    const now = Date.now();
    for (const node of nodes) {
      const start = Number(node.dataset.liveStart);
      if (start) {
        node.textContent = formatDuration((now - start) / 1000);
      }
    }
  }

  function hasActiveRuns(state) {
    if (!state || !Array.isArray(state.runs)) {
      return false;
    }
    return state.runs.some((run) => !run.end && run.state !== 'Gián đoạn');
  }

  function setConnectionStatus(online) {
    const statusEl = el('conn-status');
    const label = statusEl.querySelector('.conn-label');
    if (online) {
      statusEl.className = 'conn-pill';
      label.textContent = 'Trực tuyến';
    } else {
      statusEl.className = 'conn-pill offline';
      label.textContent = 'Mất kết nối · Đang thử lại';
    }
  }

  let refreshTimer;
  let fetching = false;
  let dirty = false;
  const events = typeof EventSource === 'function' ? new EventSource('/events') : null;
  if (events) {
    events.onmessage = () => pollState();
    events.onerror = () => pollState();
  }

  async function pollState() {
    if (fetching) {
      dirty = true;
      return;
    }
    fetching = true;
    if (refreshTimer) clearTimeout(refreshTimer);
    let nextInterval = POLL_IDLE_MS;
    try {
      const response = await fetch('state', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error('Bad state response');
      }
      const raw = await response.text();
      if (previousRawState !== raw) {
        lastState = JSON.parse(raw);
        renderState(lastState);
        previousRawState = raw;
      }
      setConnectionStatus(true);
      if (lastState.threads) {
        nextInterval = document.hidden ? 15000 : 3000;
      } else if (hasActiveRuns(lastState)) {
        nextInterval = POLL_ACTIVE_MS;
      }
    } catch {
      setConnectionStatus(false);
      nextInterval = POLL_IDLE_MS;
    }
    fetching = false;
    if (events?.readyState === 1) nextInterval = 15000;
    refreshTimer = setTimeout(pollState, dirty ? 0 : nextInterval);
    dirty = false;
  }

  setInterval(updateLiveTimers, 500);
  pollState();
})();
