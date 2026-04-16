// options.js — Search Guard v3.0 settings page

'use strict';

// ── Engine / target registry (mirrors background.js) ─────────────────────────

const ENGINES = {
  bing:       { id: 'bing',       name: 'Bing',       badge: 'B',  regex: '^https://(?:www\\.)?bing\\.com/search.*[?&]q=([^&#]*)' },
  duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo', badge: 'D',  regex: '^https://(?:www\\.)?duckduckgo\\.com/.*[?&]q=([^&#]*)' },
  yahoo:      { id: 'yahoo',      name: 'Yahoo',      badge: 'Y',  regex: '^https://search\\.yahoo\\.com/search.*[?&]p=([^&#]*)' },
  ecosia:     { id: 'ecosia',     name: 'Ecosia',     badge: 'E',  regex: '^https://(?:www\\.)?ecosia\\.org/search.*[?&]q=([^&#]*)' },
  brave:      { id: 'brave',      name: 'Brave',      badge: 'Br', regex: '^https://search\\.brave\\.com/search.*[?&]q=([^&#]*)' },
  ask:        { id: 'ask',        name: 'Ask',        badge: 'A',  regex: '^https://(?:www\\.)?ask\\.com/web.*[?&]q=([^&#]*)' },
  aol:        { id: 'aol',        name: 'AOL',        badge: 'Ao', regex: '^https://search\\.aol\\.com/aol/search.*[?&]q=([^&#]*)' },
};

const REDIRECT_TARGETS = {
  google:     'Google',
  bing:       'Bing',
  duckduckgo: 'DuckDuckGo',
  brave:      'Brave',
  ecosia:     'Ecosia',
  startpage:  'Startpage',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, res));

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const s = Math.floor(diff / 1000);
  if (s < 60)  return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60)  return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24)  return `${h}h ago`;
  return new Date(ts).toLocaleDateString();
}

// ── Nav (sidebar routing) ─────────────────────────────────────────────────────

document.querySelectorAll('.nav-link').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const section = link.dataset.section;
    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    link.classList.add('active');
    document.getElementById(`sec-${section}`)?.classList.add('active');
    if (section === 'history') renderHistory(_state);
    if (section === 'stats')   renderStats(_state);
  });
});

// ── State ─────────────────────────────────────────────────────────────────────

let _state = null;

async function loadState() {
  _state = await send({ type: 'getState' });
  renderAll(_state);
}

function renderAll(state) {
  renderEnginesSection(state);
  renderScheduleSection(state);
  renderCustomEnginesSection(state);
  // history + stats rendered on-demand when tab is active
  if (document.getElementById('sec-history')?.classList.contains('active')) renderHistory(state);
  if (document.getElementById('sec-stats')?.classList.contains('active'))   renderStats(state);
}

// ── Engines section ───────────────────────────────────────────────────────────

const targetButtonsEl  = document.getElementById('target-buttons');
const engineListEl     = document.getElementById('engine-list');
const blockModeEl      = document.getElementById('block-mode');

function renderEnginesSection(state) {
  // Target buttons (F2)
  targetButtonsEl.innerHTML = '';
  for (const [id, name] of Object.entries(REDIRECT_TARGETS)) {
    const btn = document.createElement('button');
    btn.className = 'target-btn' + (state.redirectTarget === id ? ' active' : '');
    btn.textContent = name;
    btn.addEventListener('click', async () => {
      await send({ type: 'setRedirectTarget', target: id });
      _state = await send({ type: 'getState' });
      renderEnginesSection(_state);
    });
    targetButtonsEl.appendChild(btn);
  }

  // Block mode (F6)
  blockModeEl.checked = state.blockMode ?? false;

  // Per-engine list (F1 + F8)
  engineListEl.innerHTML = '';
  for (const [id, engine] of Object.entries(ENGINES)) {
    const enabled = state.engineSettings?.[id]?.enabled !== false;
    const isTarget = id === state.redirectTarget && !state.blockMode;

    const li = document.createElement('li');

    const badge = document.createElement('span');
    badge.className = 'eng-badge';
    badge.textContent = engine.badge;

    const info = document.createElement('div');
    info.className = 'eng-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'eng-name';
    nameEl.textContent = engine.name + (isTarget ? ' (redirect target — skipped)' : '');
    const ruleEl = document.createElement('div');
    ruleEl.className = 'eng-rule';
    ruleEl.textContent = engine.regex;
    info.appendChild(nameEl);
    info.appendChild(ruleEl);

    const toggleWrap = document.createElement('label');
    toggleWrap.className = 'toggle-wrap';
    toggleWrap.title = `Toggle ${engine.name}`;
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = enabled;
    inp.addEventListener('change', async () => {
      await send({ type: 'setEngineEnabled', engineId: id, enabled: inp.checked });
      _state = await send({ type: 'getState' });
    });
    const sliderSpan = document.createElement('span');
    sliderSpan.className = 'slider';
    toggleWrap.appendChild(inp);
    toggleWrap.appendChild(sliderSpan);

    li.appendChild(badge);
    li.appendChild(info);
    li.appendChild(toggleWrap);
    engineListEl.appendChild(li);
  }
}

blockModeEl.addEventListener('change', async () => {
  await send({ type: 'setBlockMode', enabled: blockModeEl.checked });
  _state = await send({ type: 'getState' });
  renderEnginesSection(_state);
});

// ── Schedule section (F4) ─────────────────────────────────────────────────────

const schedActiveEl  = document.getElementById('schedule-active');
const schedStartEl   = document.getElementById('sched-start');
const schedEndEl     = document.getElementById('sched-end');
const dayPickerEl    = document.getElementById('day-picker');
const saveSchedEl    = document.getElementById('save-schedule');
const schedFieldsEl  = document.getElementById('schedule-fields');

function renderScheduleSection(state) {
  const sched = state.schedule ?? {};
  schedActiveEl.checked  = sched.active ?? false;
  schedStartEl.value     = sched.startTime ?? '09:00';
  schedEndEl.value       = sched.endTime   ?? '18:00';

  const activeDays = new Set(sched.days ?? [1, 2, 3, 4, 5]);
  dayPickerEl.querySelectorAll('.day-btn').forEach(btn => {
    btn.classList.toggle('active', activeDays.has(Number(btn.dataset.day)));
  });

  schedFieldsEl.style.display = sched.active ? 'flex' : 'none';
}

schedActiveEl.addEventListener('change', () => {
  schedFieldsEl.style.display = schedActiveEl.checked ? 'flex' : 'none';
});

dayPickerEl.querySelectorAll('.day-btn').forEach(btn => {
  btn.addEventListener('click', () => btn.classList.toggle('active'));
});

saveSchedEl.addEventListener('click', async () => {
  const days = [...dayPickerEl.querySelectorAll('.day-btn.active')]
    .map(b => Number(b.dataset.day));
  const schedule = {
    active:    schedActiveEl.checked,
    startTime: schedStartEl.value,
    endTime:   schedEndEl.value,
    days,
  };
  await send({ type: 'setSchedule', schedule });
  saveSchedEl.textContent = '✓ Saved';
  setTimeout(() => { saveSchedEl.textContent = 'Save schedule'; }, 1500);
});

// ── Custom engines section (F5) ───────────────────────────────────────────────

const customNameEl   = document.getElementById('custom-name');
const customRegexEl  = document.getElementById('custom-regex');
const addCustomBtn   = document.getElementById('add-custom-engine');
const customListEl   = document.getElementById('custom-engine-list');

function renderCustomEnginesSection(state) {
  customListEl.innerHTML = '';
  const customs = state.customEngines ?? [];
  if (customs.length === 0) {
    const empty = document.createElement('li');
    empty.style.cssText = 'padding:16px 0;color:#5f6368;font-size:12px;border-top:1px solid #2d3748';
    empty.textContent = 'No custom engines added yet.';
    customListEl.appendChild(empty);
    return;
  }

  customs.forEach((engine) => {
    const li = document.createElement('li');

    const info = document.createElement('div');
    info.className = 'custom-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'custom-name';
    nameEl.textContent = engine.name;
    const regexEl = document.createElement('div');
    regexEl.className = 'custom-regex';
    regexEl.textContent = engine.regex;
    info.appendChild(nameEl);
    info.appendChild(regexEl);

    // Enable toggle
    const toggleWrap = document.createElement('label');
    toggleWrap.className = 'toggle-wrap';
    toggleWrap.title = 'Toggle this engine';
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = engine.enabled !== false;
    inp.addEventListener('change', async () => {
      await send({ type: 'updateCustomEngine', engine: { ...engine, enabled: inp.checked } });
      _state = await send({ type: 'getState' });
    });
    const sliderSpan = document.createElement('span');
    sliderSpan.className = 'slider';
    toggleWrap.appendChild(inp);
    toggleWrap.appendChild(sliderSpan);

    // Delete button
    const delBtn = document.createElement('button');
    delBtn.className = 'btn-icon';
    delBtn.textContent = '🗑';
    delBtn.title = 'Delete';
    delBtn.addEventListener('click', async () => {
      await send({ type: 'deleteCustomEngine', engineId: engine.id });
      _state = await send({ type: 'getState' });
      renderCustomEnginesSection(_state);
    });

    li.appendChild(info);
    li.appendChild(toggleWrap);
    li.appendChild(delBtn);
    customListEl.appendChild(li);
  });
}

addCustomBtn.addEventListener('click', async () => {
  const name  = customNameEl.value.trim();
  const regex = customRegexEl.value.trim();
  if (!name || !regex) { customNameEl.focus(); return; }

  // Basic regex validation
  try { new RegExp(regex); } catch {
    customRegexEl.style.borderColor = '#ea4335';
    setTimeout(() => { customRegexEl.style.borderColor = ''; }, 2000);
    return;
  }

  const engine = {
    id:      `custom_${Date.now()}`,
    name,
    regex,
    enabled: true,
  };

  await send({ type: 'addCustomEngine', engine });
  _state = await send({ type: 'getState' });
  renderCustomEnginesSection(_state);
  customNameEl.value  = '';
  customRegexEl.value = '';
});

// ── History section (F3) ──────────────────────────────────────────────────────

const historyListEl  = document.getElementById('history-list');
const historyCountEl = document.getElementById('history-count');
const clearHistoryEl = document.getElementById('clear-history');

const ENGINE_BADGES = Object.fromEntries(
  Object.entries(ENGINES).map(([id, e]) => [id, e.badge])
);

function renderHistory(state) {
  const history = state?.history ?? [];
  historyCountEl.textContent = `${history.length} entr${history.length === 1 ? 'y' : 'ies'}`;

  if (history.length === 0) {
    historyListEl.innerHTML = '<div class="empty-state">No redirects recorded yet.</div>';
    return;
  }

  historyListEl.innerHTML = '';
  history.forEach((entry) => {
    const item = document.createElement('div');
    item.className = 'history-item';

    const badge = document.createElement('span');
    badge.className = 'hist-engine';
    badge.textContent = ENGINE_BADGES[entry.engine] ?? entry.engine?.slice(0, 2).toUpperCase() ?? '?';

    const query = document.createElement('span');
    query.className = 'hist-query';
    query.textContent = entry.query || '(no query)';

    const to = document.createElement('span');
    to.className = 'hist-to';
    to.textContent = `→ ${REDIRECT_TARGETS[entry.redirectedTo] ?? entry.redirectedTo ?? '?'}`;

    const time = document.createElement('span');
    time.className = 'hist-time';
    time.textContent = timeAgo(entry.timestamp);

    item.appendChild(badge);
    item.appendChild(query);
    item.appendChild(to);
    item.appendChild(time);
    historyListEl.appendChild(item);
  });
}

clearHistoryEl.addEventListener('click', async () => {
  if (!confirm('Clear all redirect history?')) return;
  await send({ type: 'clearHistory' });
  _state = await send({ type: 'getState' });
  renderHistory(_state);
});

// ── Stats section (F7) ────────────────────────────────────────────────────────

const statTotalEl       = document.getElementById('stat-total');
const statTopEngineEl   = document.getElementById('stat-top-engine');
const engineBreakdownEl = document.getElementById('engine-breakdown');
const topQueriesEl      = document.getElementById('top-queries');
const clearStatsEl      = document.getElementById('clear-stats');

function renderStats(state) {
  const stats = state?.stats ?? {};

  statTotalEl.textContent = (stats.redirectCount ?? 0).toLocaleString();

  const topEngines = stats.topEngines ?? {};
  const topEngine  = Object.entries(topEngines).sort((a, b) => b[1] - a[1])[0];
  statTopEngineEl.textContent = topEngine
    ? (ENGINES[topEngine[0]]?.name ?? topEngine[0])
    : '—';

  // Engine breakdown bars
  const engineEntries = Object.entries(topEngines).sort((a, b) => b[1] - a[1]);
  const maxEngineCount = engineEntries[0]?.[1] ?? 1;

  engineBreakdownEl.innerHTML = '';
  if (engineEntries.length === 0) {
    engineBreakdownEl.innerHTML = '<div class="empty-state">No data yet.</div>';
  } else {
    engineEntries.forEach(([id, count]) => {
      const row = document.createElement('div');
      row.className = 'breakdown-row';

      const label = document.createElement('span');
      label.className = 'breakdown-label';
      label.textContent = ENGINES[id]?.name ?? id;

      const barWrap = document.createElement('div');
      barWrap.className = 'breakdown-bar-wrap';
      const bar = document.createElement('div');
      bar.className = 'breakdown-bar';
      bar.style.width = `${Math.round((count / maxEngineCount) * 100)}%`;
      barWrap.appendChild(bar);

      const countEl = document.createElement('span');
      countEl.className = 'breakdown-count';
      countEl.textContent = count;

      row.appendChild(label);
      row.appendChild(barWrap);
      row.appendChild(countEl);
      engineBreakdownEl.appendChild(row);
    });
  }

  // Top queries
  const topQueries = stats.topQueries ?? {};
  const queryEntries = Object.entries(topQueries).sort((a, b) => b[1] - a[1]).slice(0, 20);
  const maxQueryCount = queryEntries[0]?.[1] ?? 1;

  topQueriesEl.innerHTML = '';
  if (queryEntries.length === 0) {
    topQueriesEl.innerHTML = '<div class="empty-state">No queries recorded yet.</div>';
  } else {
    queryEntries.forEach(([query, count]) => {
      const row = document.createElement('div');
      row.className = 'breakdown-row';

      const label = document.createElement('span');
      label.className = 'breakdown-label';
      label.textContent = query;
      label.style.maxWidth = '160px';
      label.style.overflow = 'hidden';
      label.style.textOverflow = 'ellipsis';
      label.style.whiteSpace = 'nowrap';

      const barWrap = document.createElement('div');
      barWrap.className = 'breakdown-bar-wrap';
      const bar = document.createElement('div');
      bar.className = 'breakdown-bar';
      bar.style.width = `${Math.round((count / maxQueryCount) * 100)}%`;
      barWrap.appendChild(bar);

      const countEl = document.createElement('span');
      countEl.className = 'breakdown-count';
      countEl.textContent = count;

      row.appendChild(label);
      row.appendChild(barWrap);
      row.appendChild(countEl);
      topQueriesEl.appendChild(row);
    });
  }
}

clearStatsEl.addEventListener('click', async () => {
  if (!confirm('Reset all stats? This cannot be undone.')) return;
  await send({ type: 'clearStats' });
  _state = await send({ type: 'getState' });
  renderStats(_state);
});

// ── Live updates from background ──────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'stateChanged' && msg.state) {
    _state = msg.state;
    renderAll(_state);
  }
});

// ── Boot ──────────────────────────────────────────────────────────────────────

loadState();
