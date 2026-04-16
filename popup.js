// popup.js — Search Guard v3.0

'use strict';

// ── DOM refs ──────────────────────────────────────────────────────────────────

const toggleEl      = document.getElementById('toggle');
const blockModeEl   = document.getElementById('block-mode');
const statusDot     = document.getElementById('status-dot');
const statusText    = document.getElementById('status-text');
const scheduleBadge = document.getElementById('schedule-badge');
const countEl       = document.getElementById('count');
const lastEngineEl  = document.getElementById('last-engine');
const targetButtons = document.getElementById('target-buttons');
const engineList    = document.getElementById('engine-list');
const openOptions   = document.getElementById('open-options');

// ── Static registry (duplicated from background for popup use) ────────────────

const ENGINES = {
  bing:       { id: 'bing',       name: 'Bing',       badge: 'B'  },
  duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo', badge: 'D'  },
  yahoo:      { id: 'yahoo',      name: 'Yahoo',      badge: 'Y'  },
  ecosia:     { id: 'ecosia',     name: 'Ecosia',     badge: 'E'  },
  brave:      { id: 'brave',      name: 'Brave',      badge: 'Br' },
  ask:        { id: 'ask',        name: 'Ask',        badge: 'A'  },
  aol:        { id: 'aol',        name: 'AOL',        badge: 'Ao' },
};

const REDIRECT_TARGETS = {
  google:     'Google',
  bing:       'Bing',
  duckduckgo: 'DuckDuckGo',
  brave:      'Brave',
  ecosia:     'Ecosia',
  startpage:  'Startpage',
};

// ── Build engine list once ────────────────────────────────────────────────────

let _engineToggles = {}; // engineId → <input checkbox>

function buildEngineList() {
  engineList.innerHTML = '';
  for (const [id, engine] of Object.entries(ENGINES)) {
    const li = document.createElement('li');
    li.dataset.engine = id;

    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = engine.badge;

    const label = document.createElement('span');
    label.className = 'engine-name';
    label.textContent = engine.name;

    // Per-engine toggle (F1 + F8)
    const toggleWrap = document.createElement('label');
    toggleWrap.className = 'toggle-wrap toggle-sm engine-toggle-wrap';
    toggleWrap.title = `Toggle ${engine.name} redirect`;

    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = true;
    inp.addEventListener('change', () => {
      chrome.runtime.sendMessage({ type: 'setEngineEnabled', engineId: id, enabled: inp.checked });
    });
    _engineToggles[id] = inp;

    const sliderSpan = document.createElement('span');
    sliderSpan.className = 'slider';

    toggleWrap.appendChild(inp);
    toggleWrap.appendChild(sliderSpan);

    li.appendChild(badge);
    li.appendChild(label);
    li.appendChild(toggleWrap);
    engineList.appendChild(li);
  }
}

// ── Build target buttons once ─────────────────────────────────────────────────

let _targetBtns = {}; // targetId → <button>

function buildTargetButtons() {
  targetButtons.innerHTML = '';
  for (const [id, name] of Object.entries(REDIRECT_TARGETS)) {
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = name;
    btn.dataset.target = id;
    btn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'setRedirectTarget', target: id });
      applyTarget(id);
    });
    _targetBtns[id] = btn;
    targetButtons.appendChild(btn);
  }
}

function applyTarget(targetId) {
  for (const [id, btn] of Object.entries(_targetBtns)) {
    btn.classList.toggle('active', id === targetId);
  }
}

// ── Apply full state to UI ────────────────────────────────────────────────────

function applyState(state) {
  const { enabled = true, redirectTarget = 'google', blockMode = false,
          engineSettings = {}, schedule = {}, stats = {}, history = [] } = state;

  // Master toggle
  toggleEl.checked = enabled;
  blockModeEl.checked = blockMode;

  // Status
  if (enabled) {
    statusDot.className = blockMode ? 'dot dot--off' : 'dot dot--on';
    statusText.textContent = blockMode
      ? 'Block mode — searches intercepted'
      : `Active → ${REDIRECT_TARGETS[redirectTarget] ?? redirectTarget}`;
    document.body.classList.remove('disabled');
  } else {
    statusDot.className = 'dot dot--off';
    statusText.textContent = 'Paused — searches go to default engine';
    document.body.classList.add('disabled');
  }

  // Schedule badge (F4)
  scheduleBadge.classList.toggle('hidden', !schedule.active);

  // Target buttons (F2)
  applyTarget(redirectTarget);

  // Engine list (F1 + F8)
  for (const [id, engine] of Object.entries(ENGINES)) {
    const li = engineList.querySelector(`[data-engine="${id}"]`);
    if (!li) continue;
    const engineEnabled = engineSettings[id]?.enabled !== false;
    const isTarget = id === redirectTarget && !blockMode;

    li.classList.toggle('redirected', engineEnabled && !isTarget);
    li.classList.toggle('disabled-engine', !engineEnabled);

    const inp = _engineToggles[id];
    if (inp) inp.checked = engineEnabled;
  }

  // Stats (F7)
  countEl.textContent = (stats.redirectCount ?? 0).toLocaleString();
  const lastEng = stats.lastEngine;
  lastEngineEl.textContent = lastEng
    ? (ENGINES[lastEng]?.name ?? lastEng)
    : '—';
}

// ── Init ──────────────────────────────────────────────────────────────────────

buildEngineList();
buildTargetButtons();

chrome.runtime.sendMessage({ type: 'getState' }, (state) => {
  if (state) applyState(state);
});

// ── Event: master toggle ──────────────────────────────────────────────────────

toggleEl.addEventListener('change', () => {
  const enabled = toggleEl.checked;
  chrome.runtime.sendMessage({ type: 'setEnabled', enabled }, (resp) => {
    if (!resp?.ok) {
      toggleEl.checked = !enabled; // roll back
    }
  });
});

// ── Event: block mode (F6) ────────────────────────────────────────────────────

blockModeEl.addEventListener('change', () => {
  chrome.runtime.sendMessage({ type: 'setBlockMode', enabled: blockModeEl.checked });
});

// ── Event: open options (F10) ─────────────────────────────────────────────────

openOptions.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// ── Live updates from background ──────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'stateChanged' && msg.state) applyState(msg.state);
});

// Fallback poll every 3 s in case background message missed
setInterval(() => {
  chrome.runtime.sendMessage({ type: 'getState' }, (state) => {
    if (state) applyState(state);
  });
}, 3000);
