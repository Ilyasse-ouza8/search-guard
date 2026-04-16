// block.js — Search Guard block-mode interstitial

'use strict';

const ENGINE_NAMES = {
  bing:       'Bing',
  duckduckgo: 'DuckDuckGo',
  yahoo:      'Yahoo',
  ecosia:     'Ecosia',
  brave:      'Brave',
  ask:        'Ask.com',
  aol:        'AOL Search',
};

const ENGINE_SEARCH_URLS = {
  bing:       (q) => `https://www.bing.com/search?q=${q}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${q}`,
  yahoo:      (q) => `https://search.yahoo.com/search?p=${q}`,
  ecosia:     (q) => `https://www.ecosia.org/search?q=${q}`,
  brave:      (q) => `https://search.brave.com/search?q=${q}`,
  ask:        (q) => `https://www.ask.com/web?q=${q}`,
  aol:        (q) => `https://search.aol.com/aol/search?q=${q}`,
};

const TARGET_NAMES = {
  google:     'Google',
  bing:       'Bing',
  duckduckgo: 'DuckDuckGo',
  brave:      'Brave',
  ecosia:     'Ecosia',
  startpage:  'Startpage',
};

const TARGET_SEARCH_URLS = {
  google:     (q) => `https://www.google.com/search?q=${q}`,
  bing:       (q) => `https://www.bing.com/search?q=${q}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${q}`,
  brave:      (q) => `https://search.brave.com/search?q=${q}`,
  ecosia:     (q) => `https://www.ecosia.org/search?q=${q}`,
  startpage:  (q) => `https://www.startpage.com/sp/search?q=${q}`,
};

// ── Parse URL params ──────────────────────────────────────────────────────────

const params   = new URLSearchParams(window.location.search);
const engineId = params.get('e') ?? 'unknown';
const rawQuery = params.get('q') ?? '';
const query    = decodeURIComponent(rawQuery.replace(/\+/g, ' ')).trim();

// ── Populate page ─────────────────────────────────────────────────────────────

document.getElementById('engine-name').textContent  = ENGINE_NAMES[engineId] ?? engineId;
document.getElementById('engine-name-2').textContent = ENGINE_NAMES[engineId] ?? engineId;
document.getElementById('query-text').textContent   = query || '(empty query)';

// Get redirect target from storage to label the primary button correctly
chrome.storage.local.get('searchGuard', (data) => {
  const redirectTarget = data?.searchGuard?.redirectTarget ?? 'google';
  const targetLabel    = TARGET_NAMES[redirectTarget] ?? redirectTarget;
  document.getElementById('target-name').textContent = targetLabel;

  // ── Actions ────────────────────────────────────────────────────────────────

  document.getElementById('btn-redirect').addEventListener('click', () => {
    const buildUrl = TARGET_SEARCH_URLS[redirectTarget] ?? TARGET_SEARCH_URLS.google;
    window.location.href = buildUrl(encodeURIComponent(query));
  });

  document.getElementById('btn-continue').addEventListener('click', () => {
    const buildUrl = ENGINE_SEARCH_URLS[engineId];
    if (buildUrl) {
      window.location.href = buildUrl(encodeURIComponent(query));
    } else {
      history.back();
    }
  });
});
