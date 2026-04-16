// background.js — Search Guard v3.0
// Features: F1 per-engine toggle, F2 any-to-any redirect, F3 history log,
//           F4 schedule, F5 custom engines, F6 block mode, F7 query stats,
//           F8 allowlist (via per-engine toggle), F9 keyboard shortcut

'use strict';

// ── Engine & target registry ──────────────────────────────────────────────────

/** @type {Record<string, { id: string, name: string, badge: string, ruleId: number, domain: string, regex: string }>} */
const ENGINES = {
  bing:       { id: 'bing',       name: 'Bing',       badge: 'B',  ruleId: 1, domain: 'bing.com',      regex: '^https://(?:www\\.)?bing\\.com/search.*[?&]q=([^&#]*)' },
  duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo', badge: 'D',  ruleId: 2, domain: 'duckduckgo.com', regex: '^https://(?:www\\.)?duckduckgo\\.com/.*[?&]q=([^&#]*)' },
  yahoo:      { id: 'yahoo',      name: 'Yahoo',      badge: 'Y',  ruleId: 3, domain: 'yahoo.com',     regex: '^https://[^/]*\\.yahoo\\.com/.*[?&]p=([^&#]*)' },
  ecosia:     { id: 'ecosia',     name: 'Ecosia',     badge: 'E',  ruleId: 4, domain: 'ecosia.org',    regex: '^https://(?:www\\.)?ecosia\\.org/search.*[?&]q=([^&#]*)' },
  brave:      { id: 'brave',      name: 'Brave',      badge: 'Br', ruleId: 5, domain: 'brave.com',     regex: '^https://search\\.brave\\.com/search.*[?&]q=([^&#]*)' },
  ask:        { id: 'ask',        name: 'Ask',        badge: 'A',  ruleId: 6, domain: 'ask.com',       regex: '^https://(?:www\\.)?ask\\.com/web.*[?&]q=([^&#]*)' },
  aol:        { id: 'aol',        name: 'AOL',        badge: 'Ao', ruleId: 7, domain: 'aol.com',       regex: '^https://search\\.aol\\.com/aol/search.*[?&]q=([^&#]*)' },
};

/** @type {Record<string, { id: string, name: string, url: string }>} */
const REDIRECT_TARGETS = {
  google:     { id: 'google',     name: 'Google',     url: 'https://www.google.com/search?q=\\1' },
  bing:       { id: 'bing',       name: 'Bing',       url: 'https://www.bing.com/search?q=\\1' },
  duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=\\1' },
  brave:      { id: 'brave',      name: 'Brave',      url: 'https://search.brave.com/search?q=\\1' },
  ecosia:     { id: 'ecosia',     name: 'Ecosia',     url: 'https://www.ecosia.org/search?q=\\1' },
  startpage:  { id: 'startpage',  name: 'Startpage',  url: 'https://www.startpage.com/sp/search?q=\\1' },
};

const KEY                = 'searchGuard';
const MAX_HISTORY        = 100;
const MAX_TOP_QUERIES    = 50;
const CUSTOM_ID_START    = 101;
const SCHEDULE_ALARM     = 'scheduleCheck';

// ── Default state ─────────────────────────────────────────────────────────────

const DEFAULT_STATE = () => ({
  enabled: true,
  redirectTarget: 'google',       // F2: configurable redirect target
  blockMode: false,               // F6: block mode
  engineSettings: Object.fromEntries( // F1 + F8: per-engine toggle / allowlist
    Object.keys(ENGINES).map(k => [k, { enabled: true }])
  ),
  schedule: {                     // F4: schedule
    active: false,
    startTime: '09:00',
    endTime:   '18:00',
    days: [1, 2, 3, 4, 5],        // 0=Sun … 6=Sat
  },
  customEngines: [],              // F5: custom engines
  history: [],                    // F3: history log
  stats: {                        // F7: query stats
    redirectCount: 0,
    lastRedirectAt: null,
    lastEngine: null,
    topQueries: {},
    topEngines: {},
  },
});

// ── State helpers ─────────────────────────────────────────────────────────────

async function getState() {
  const data = await chrome.storage.local.get(KEY);
  const saved = data[KEY];
  if (!saved) return DEFAULT_STATE();
  // Ensure new fields exist on old saves
  const defaults = DEFAULT_STATE();
  return {
    ...defaults,
    ...saved,
    engineSettings: { ...defaults.engineSettings, ...(saved.engineSettings ?? {}) },
    schedule:       { ...defaults.schedule,       ...(saved.schedule ?? {}) },
    stats:          { ...defaults.stats,          ...(saved.stats ?? {}) },
  };
}

async function saveState(state) {
  await chrome.storage.local.set({ [KEY]: state });
}

// ── Rule builder ──────────────────────────────────────────────────────────────

/**
 * Builds a single declarativeNetRequest dynamic rule.
 * @param {number}  ruleId
 * @param {string}  regex       - Source URL regex with one capture group for query
 * @param {string}  targetUrl   - regexSubstitution destination URL (\1 = captured query)
 */
function buildRule(ruleId, regex, targetUrl) {
  return {
    id: ruleId,
    priority: 2,
    action: {
      type: 'redirect',
      redirect: { regexSubstitution: targetUrl },
    },
    condition: {
      regexFilter: regex,
      resourceTypes: ['main_frame'],
    },
  };
}

/**
 * Rebuilds and applies all dynamic redirect rules from current state.
 * @param {object} state
 */
async function applyRules(state) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map(r => r.id);
  const addRules = [];

  if (state.enabled) {
    const target = REDIRECT_TARGETS[state.redirectTarget] ?? REDIRECT_TARGETS.google;

    // F1 + F2 + F6 + F8 — built-in engines
    for (const [id, engine] of Object.entries(ENGINES)) {
      const setting = state.engineSettings?.[id] ?? { enabled: true };
      if (!setting.enabled) continue;                            // F1/F8: skip disabled
      if (id === state.redirectTarget && !state.blockMode) continue; // skip self-redirect

      const destUrl = state.blockMode
        ? `${chrome.runtime.getURL('block.html')}?q=\\1&e=${id}` // F6: block
        : target.url;                                              // F2: any target

      addRules.push(buildRule(engine.ruleId, engine.regex, destUrl));
    }

    // F5 — custom engines
    (state.customEngines ?? []).forEach((custom, idx) => {
      if (!custom.enabled || !custom.regex) return;
      const destUrl = state.blockMode
        ? `${chrome.runtime.getURL('block.html')}?q=\\1&e=${encodeURIComponent(custom.id)}`
        : target.url;
      addRules.push(buildRule(CUSTOM_ID_START + idx, custom.regex, destUrl));
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

// ── Schedule (F4) ─────────────────────────────────────────────────────────────

async function checkSchedule() {
  const state = await getState();
  if (!state.schedule.active) return;

  const now = new Date();
  const dayOfWeek = now.getDay();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const [startH, startM] = state.schedule.startTime.split(':').map(Number);
  const [endH,   endM]   = state.schedule.endTime.split(':').map(Number);
  const startMins = startH * 60 + startM;
  const endMins   = endH   * 60 + endM;

  const shouldBeEnabled =
    state.schedule.days.includes(dayOfWeek) &&
    currentMins >= startMins &&
    currentMins < endMins;

  if (state.enabled !== shouldBeEnabled) {
    const next = { ...state, enabled: shouldBeEnabled };
    await saveState(next);
    await applyRules(next);
    broadcastState(next);
  }
}

// ── History + Stats (F3 + F7) ─────────────────────────────────────────────────

/**
 * Records one redirect into history and updates stats.
 * @param {object} state
 * @param {{ engine: string, query: string }} redirect
 * @returns {object} mutated copy of state
 */
function recordRedirect(state, { engine, query }) {
  const entry = {
    engine,
    query: decodeURIComponent((query ?? '').replace(/\+/g, ' ')).trim(),
    redirectedTo: state.redirectTarget,
    timestamp: Date.now(),
  };

  const history = [entry, ...(state.history ?? [])].slice(0, MAX_HISTORY);

  const stats = { ...(state.stats ?? {}) };
  stats.redirectCount = (stats.redirectCount ?? 0) + 1;
  stats.lastRedirectAt = Date.now();
  stats.lastEngine = engine;

  // Top queries (F7)
  if (entry.query) {
    stats.topQueries = { ...(stats.topQueries ?? {}) };
    const key = entry.query.toLowerCase();
    stats.topQueries[key] = (stats.topQueries[key] ?? 0) + 1;
    // Prune to MAX_TOP_QUERIES most frequent
    const sorted = Object.entries(stats.topQueries).sort((a, b) => b[1] - a[1]);
    stats.topQueries = Object.fromEntries(sorted.slice(0, MAX_TOP_QUERIES));
  }

  // Top engines (F7)
  stats.topEngines = { ...(stats.topEngines ?? {}) };
  stats.topEngines[engine] = (stats.topEngines[engine] ?? 0) + 1;

  return { ...state, history, stats };
}

// ── Navigation listeners ──────────────────────────────────────────────────────

// Transient state for the in-flight redirect (cleared after recording)
const _pending = { engine: null, query: null };

// Capture source engine + query right before redirect fires
chrome.webNavigation.onBeforeNavigate.addListener(
  (details) => {
    if (details.frameId !== 0) return;
    for (const [id, engine] of Object.entries(ENGINES)) {
      if (new RegExp(engine.regex).test(details.url)) {
        try {
          const params = new URL(details.url).searchParams;
          _pending.engine = id;
          _pending.query  = params.get('q') ?? params.get('p') ?? '';
        } catch {
          _pending.engine = id;
          _pending.query  = '';
        }
        return;
      }
    }
  },
  { url: Object.values(ENGINES).map(e => ({ hostSuffix: e.domain })) }
);

// Record redirect when we arrive at destination (server_redirect = declarativeNetRequest fired)
chrome.webNavigation.onCommitted.addListener(
  async (details) => {
    if (details.frameId !== 0) return;
    if (!_pending.engine) return;

    const isServerRedirect = (details.transitionQualifiers ?? []).includes('server_redirect');
    const isBlockPage = details.url.startsWith(chrome.runtime.getURL('block.html'));

    if (!isServerRedirect && !isBlockPage) return;

    const state = await getState();
    const next = recordRedirect(state, { engine: _pending.engine, query: _pending.query });
    _pending.engine = null;
    _pending.query  = null;
    await saveState(next);
    broadcastState(next);
  }
);

// ── Broadcast helpers ─────────────────────────────────────────────────────────

function broadcastState(state) {
  chrome.runtime.sendMessage({ type: 'stateChanged', state }).catch(() => {
    // Popup / options not open — ignore
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const existing = await chrome.storage.local.get(KEY);
  if (!existing[KEY]) {
    await saveState(DEFAULT_STATE());
  }
  const state = await getState();
  await applyRules(state);
  // F4: schedule alarm (fires every minute)
  await chrome.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  console.log(`[Search Guard] ${reason} — v3.0 ready`);
});

chrome.runtime.onStartup.addListener(async () => {
  const state = await getState();
  await applyRules(state);
  await chrome.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
});

// ── Alarms (F4) ───────────────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SCHEDULE_ALARM) {
    await checkSchedule();
    // Re-verify rules are in place (guards against Chrome clearing dynamic rules)
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const state = await getState();
    if (state.enabled && existing.length === 0) {
      console.warn('[Search Guard] Rules missing — reapplying');
      await applyRules(state);
    }
  }
});

// ── Keyboard shortcut (F9) ────────────────────────────────────────────────────

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-redirect') return;
  const state = await getState();
  const next = { ...state, enabled: !state.enabled };
  await saveState(next);
  await applyRules(next);
  broadcastState(next);
});

// ── Message bus ───────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then(sendResponse)
    .catch(err => sendResponse({ ok: false, error: err.message }));
  return true; // async response
});

async function handleMessage(msg) {
  switch (msg.type) {

    case 'getState':
      return await getState();

    case 'getEngineRegistry':
      return { engines: ENGINES, targets: REDIRECT_TARGETS };

    // F1 / master toggle
    case 'setEnabled': {
      const state = await getState();
      const next = { ...state, enabled: msg.enabled };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    // F1 + F8: per-engine toggle / allowlist
    case 'setEngineEnabled': {
      const state = await getState();
      const engineSettings = {
        ...state.engineSettings,
        [msg.engineId]: { ...(state.engineSettings?.[msg.engineId] ?? {}), enabled: msg.enabled },
      };
      const next = { ...state, engineSettings };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    // F2: choose redirect target
    case 'setRedirectTarget': {
      const state = await getState();
      const next = { ...state, redirectTarget: msg.target };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    // F6: block mode
    case 'setBlockMode': {
      const state = await getState();
      const next = { ...state, blockMode: msg.enabled };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    // F4: schedule
    case 'setSchedule': {
      const state = await getState();
      const next = { ...state, schedule: { ...state.schedule, ...msg.schedule } };
      await saveState(next);
      await checkSchedule();
      return { ok: true };
    }

    // F5: custom engines CRUD
    case 'addCustomEngine': {
      const state = await getState();
      const next = { ...state, customEngines: [...(state.customEngines ?? []), msg.engine] };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    case 'updateCustomEngine': {
      const state = await getState();
      const customEngines = (state.customEngines ?? []).map(e =>
        e.id === msg.engine.id ? { ...e, ...msg.engine } : e
      );
      const next = { ...state, customEngines };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    case 'deleteCustomEngine': {
      const state = await getState();
      const customEngines = (state.customEngines ?? []).filter(e => e.id !== msg.engineId);
      const next = { ...state, customEngines };
      await saveState(next);
      await applyRules(next);
      return { ok: true };
    }

    // F3: history
    case 'clearHistory': {
      const state = await getState();
      const next = { ...state, history: [] };
      await saveState(next);
      return { ok: true };
    }

    // F7: stats
    case 'clearStats': {
      const state = await getState();
      const next = {
        ...state,
        stats: {
          redirectCount: 0,
          lastRedirectAt: null,
          lastEngine: null,
          topQueries: {},
          topEngines: {},
        },
      };
      await saveState(next);
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown type: ${msg.type}` };
  }
}
