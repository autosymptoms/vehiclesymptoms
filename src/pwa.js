// Home-screen app support: registers the offline service worker and shows a one-time
// "add to your home screen" hint on phones. Nothing here is required for the site to work.
(function () {
  'use strict';

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch (e) { return null; }
  }

  // ---------- offline support ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    var hadController = !!navigator.serviceWorker.controller;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').then(function (reg) {
        // Home-screen apps on iPhone often resume without reloading, so check for a new
        // version of the site each time the app comes back to the screen.
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') reg.update().catch(function () {});
        });
      }).catch(function () {});
    });
    // When a new version takes over, never reload by itself: the driver may be partway through a guide or
    // reading a "Stop — don't drive it" result. The next page they open uses the new version anyway.
    // A small bar offers the update now; it covers nothing important and goes away when closed.
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; } // first install: nothing on screen changed
      showUpdateBar();
    });
  }

  function showUpdateBar() {
    if (document.querySelector('[data-vs-update]')) return;
    if (!document.getElementById('vs-update-style')) {
      var css = document.createElement('style');
      css.id = 'vs-update-style';
      css.textContent = '.vs-update{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:59;display:flex;align-items:center;gap:6px;max-width:520px;margin:0 auto;padding:4px 4px 4px 6px;background:#0A1B2E;color:#fff;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);font-size:14px;line-height:1.35}' +
        '.vs-update .vu-go{flex:1;min-height:44px;background:transparent;color:#fff;border:0;text-align:left;font:inherit;font-weight:700;padding:6px 8px;cursor:pointer;text-decoration:underline}' +
        '.vs-update .vu-x{flex:0 0 44px;width:44px;height:44px;background:transparent;color:#B7C2CE;border:0;font-size:24px;line-height:1;padding:0;cursor:pointer}' +
        '@media print{.vs-update{display:none!important}}';
      document.head.appendChild(css);
    }
    var bar = document.createElement('div');
    bar.className = 'vs-update';
    bar.setAttribute('data-vs-update', '');
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<button type="button" class="vu-go">Updated version ready — tap to refresh</button>' +
      '<button type="button" class="vu-x" aria-label="Close. The update applies on the next page you open.">×</button>';
    document.body.appendChild(bar);
    bar.querySelector('.vu-go').addEventListener('click', function () { location.reload(); });
    bar.querySelector('.vu-x').addEventListener('click', function () { if (bar.parentNode) bar.parentNode.removeChild(bar); });
  }

  // ---------- one-time install hint ----------
  var HINT_KEY = 'vs-home-hint';
  var VIEWS_KEY = 'vs-page-views';
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', function () {
    store(HINT_KEY, 'installed');
    removeHint();
    if (window.va) window.va('event', { name: 'home_screen_installed' });
  });

  if (standalone) {
    store(HINT_KEY, 'installed');
    return;
  }
  if (!(isIOS || isAndroid) || store(HINT_KEY)) return;

  // Show it on the second page a visitor opens, so the first visit stays about their car.
  var views = parseInt(store(VIEWS_KEY) || '0', 10) + 1;
  store(VIEWS_KEY, String(views));
  if (views < 2) return;

  var hint;
  function removeHint() {
    if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
    hint = null;
  }

  function showHint() {
    if (store(HINT_KEY)) return;
    store(HINT_KEY, 'shown');

    hint = document.createElement('div');
    hint.className = 'home-hint';
    hint.setAttribute('role', 'dialog');
    hint.setAttribute('aria-label', 'Add VehicleSymptoms to your home screen');

    var icon = '<img src="/icon-192.png" alt="" width="40" height="40">';
    var text;
    if (deferredPrompt) {
      text = '<b>Keep VehicleSymptoms on your phone.</b> Once saved, warning lights and key roadside guides can open with no signal.';
    } else if (isIOS) {
      text = '<b>Keep VehicleSymptoms on your phone.</b> Tap <span class="hh-share" aria-label="Share">' +
        '<svg width="14" height="16" viewBox="0 0 14 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10V1M3.5 4.5 7 1l3.5 3.5M4.5 7H2v8h10V7H9.5"/></svg>' +
        ' Share</span>, then <b>Add to Home Screen</b>. Once saved, warning lights can open with no signal.';
    } else {
      text = '<b>Keep VehicleSymptoms on your phone.</b> Tap the <b>⋮</b> menu, then <b>Add to Home screen</b> or <b>Install app</b>.';
    }

    hint.innerHTML = icon + '<p>' + text + '</p>' +
      (deferredPrompt ? '<button type="button" class="hh-add">Add</button>' : '') +
      '<button type="button" class="hh-close" aria-label="Close">×</button>';
    document.body.appendChild(hint);

    var add = hint.querySelector('.hh-add');
    if (add) add.addEventListener('click', function () {
      var p = deferredPrompt;
      deferredPrompt = null;
      removeHint();
      if (p) p.prompt();
    });
    hint.querySelector('.hh-close').addEventListener('click', removeHint);
    if (window.va) window.va('event', { name: 'home_screen_hint_shown' });
  }

  // Never cover the answer someone came for: wait at least 8 seconds, then show it only once
  // they've scrolled most of the way down the page (past the guide's questions and safety steps).
  var ready = false;
  function nearEnd() {
    var doc = document.documentElement;
    return window.scrollY + window.innerHeight >= doc.scrollHeight * 0.75;
  }
  function check() {
    if (ready && nearEnd()) {
      window.removeEventListener('scroll', check);
      showHint();
    }
  }
  window.addEventListener('load', function () {
    setTimeout(function () { ready = true; check(); }, 8000);
  });
  window.addEventListener('scroll', check, { passive: true });
})();
