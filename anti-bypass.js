/**
 * anti-bypass.js — FocusGuard Pro
 * Hardening layer: detects extension injection, native API spoofing,
 * and userscript managers BEFORE the main detection engine loads.
 *
 * Runs in an IIFE to keep everything out of global scope.
 */
(function () {
  'use strict';

  /* ── Snapshot native functions before any script can override them ── */
  const _nativeAddEventListener    = EventTarget.prototype.addEventListener;
  const _nativeRemoveEventListener = EventTarget.prototype.removeEventListener;
  const _nativeDefineProperty      = Object.defineProperty;
  const _nativeGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  const _nativeToString            = Function.prototype.toString;

  /* ── Store on a sealed object so we can reference them later ── */
  const NATIVE = Object.freeze({
    addEventListener:    _nativeAddEventListener,
    removeEventListener: _nativeRemoveEventListener,
    defineProperty:      _nativeDefineProperty,
    getOwnPropertyDescriptor: _nativeGetOwnPropertyDescriptor,
    toString:            _nativeToString,
  });

  /* ── Expose to focus-guard.js via a hidden symbol ── */
  const _sym = Symbol('__fg_native__');
  Object.defineProperty(window, _sym, {
    value: NATIVE,
    writable: false,
    configurable: false,
    enumerable: false,
  });
  window.__FG_NATIVE_SYM__ = _sym;

  /* ── Extension / userscript manager detection ── */
  const extensionSignals = [];

  // Tampermonkey / Greasemonkey / Violentmonkey expose these globals
  const gmGlobals = [
    'GM', 'GM_info', 'GM_getValue', 'GM_setValue', 'GM_xmlhttpRequest',
    'unsafeWindow', 'GM_addStyle', 'GM_log', 'GM_openInTab',
    'GM_registerMenuCommand', 'GM_getResourceText',
  ];

  function checkExtensions() {
    const found = [];
    for (const g of gmGlobals) {
      try {
        if (typeof window[g] !== 'undefined') found.push(g);
      } catch (_) {}
    }

    // Detect if native addEventListener was replaced
    try {
      const str = _nativeToString.call(EventTarget.prototype.addEventListener);
      if (!str.includes('[native code]')) {
        found.push('addEventListener_overridden');
      }
    } catch (_) {}

    // Detect if document.hidden descriptor was tampered with
    try {
      const desc = _nativeGetOwnPropertyDescriptor(Document.prototype, 'hidden');
      if (!desc || typeof desc.get !== 'function') {
        found.push('document.hidden_tampered');
      }
    } catch (_) {}

    // Detect Tampermonkey's content script injection via DOM
    try {
      const scripts = document.querySelectorAll('script[src*="tampermonkey"], script[src*="greasemonkey"], script[src*="violentmonkey"]');
      if (scripts.length > 0) found.push('userscript_script_tag');
    } catch (_) {}

    return found;
  }

  /* ── MutationObserver: watch for injected scripts ── */
  const injectedScripts = [];
  const _observer = new MutationObserver(function (mutations) {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.tagName === 'SCRIPT' && node.src && !node.src.startsWith(location.origin)) {
          injectedScripts.push(node.src);
          window.__FG_REPORT__('BYPASS_ATTEMPT', 'Script Injection Terdeteksi', `External script injected: ${node.src}`, 'critical');
        }
        // Detect injected style overrides
        if (node.tagName === 'STYLE' || (node.tagName === 'LINK' && node.rel === 'stylesheet')) {
          window.__FG_REPORT__('BYPASS_ATTEMPT', 'Style Injection Terdeteksi', 'External stylesheet injected into page', 'warning');
        }
      }
    }
  });

  // Start observing as early as possible
  document.addEventListener('DOMContentLoaded', function () {
    _observer.observe(document.documentElement, { childList: true, subtree: true });
  });

  /* ── Periodic extension check ── */
  let _extCheckInterval = null;
  function startExtensionMonitor() {
    _extCheckInterval = setInterval(function () {
      const found = checkExtensions();
      if (found.length > 0) {
        window.__FG_REPORT__(
          'BYPASS_ATTEMPT',
          'Extension / Userscript Terdeteksi',
          `Sinyal terdeteksi: ${found.join(', ')}`,
          'critical'
        );
      }
    }, 2000);
  }

  /* ── Integrity: verify our own event listeners are still attached ── */
  // We'll register a sentinel and check it periodically
  const _sentinelKey = Symbol('__fg_sentinel__');
  window[_sentinelKey] = 0;

  function sentinelHandler() { window[_sentinelKey]++; }

  /* ── Expose public API for focus-guard.js ── */
  // __FG_REPORT__ will be set by dashboard.js; stub it here
  window.__FG_REPORT__ = window.__FG_REPORT__ || function () {};

  window.__FG_ANTI_BYPASS__ = Object.freeze({
    startExtensionMonitor,
    checkExtensions,
    getInjectedScripts: function () { return [...injectedScripts]; },
    sentinelHandler,
    sentinelKey: _sentinelKey,
    NATIVE,
  });

  // Auto-start after DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startExtensionMonitor);
  } else {
    startExtensionMonitor();
  }

})();
