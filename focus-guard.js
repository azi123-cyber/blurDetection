/**
 * focus-guard.js — FocusGuard Pro
 * Core detection engine. Runs in IIFE, uses native API snapshots from anti-bypass.js.
 *
 * Detection modules:
 *  1. Page Visibility API (tab switch, minimize)
 *  2. Window blur / focus
 *  3. DevTools (size heuristic + debugger trap + console timing)
 *  4. Keyboard shortcuts (F12, Ctrl+Shift+I/J/C/U, Ctrl+U, Ctrl+S)
 *  5. Context menu (right-click)
 *  6. Mouse leave window
 *  7. Fullscreen change
 *  8. Print (Ctrl+P / beforeprint)
 *  9. Copy / Cut / Paste
 * 10. Network offline
 * 11. Integrity heartbeat (verify listeners still attached)
 * 12. DevTools console timing trick
 * 13. Screen orientation change (mobile)
 * 14. Pointer lock change
 */
(function () {
    'use strict';

    /* ── Retrieve native API snapshots from anti-bypass.js ── */
    const _sym = window.__FG_NATIVE_SYM__;
    const NATIVE = _sym ? window[_sym] : null;

    // Safe addEventListener that uses native version if available
    function _addEvent(target, type, handler, options) {
        if (NATIVE && NATIVE.addEventListener) {
            NATIVE.addEventListener.call(target, type, handler, options || false);
        } else {
            target.addEventListener(type, handler, options || false);
        }
    }

    /* ── State ── */
    const state = Object.seal({
        sessionStart: Date.now(),
        violations: 0,
        tabSwitches: 0,
        devToolsOpens: 0,
        mouseLeaves: 0,
        keyViolations: 0,
        integrityFails: 0,
        devToolsOpen: false,
        windowFocused: true,
        lastEventTime: null,
    });

    /* ── Report function (set by dashboard.js, stubbed here) ── */
    // We override the stub set by anti-bypass.js once dashboard is ready
    function report(type, title, detail, severity) {
        // severity: 'info' | 'warning' | 'critical' | 'danger'
        if (typeof window.__FG_REPORT__ === 'function') {
            window.__FG_REPORT__(type, title, detail, severity || 'warning');
        }
        state.lastEventTime = new Date().toISOString();
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 1 — Page Visibility API
       Detects: tab switch, window minimize, browser hide
    ══════════════════════════════════════════════════════════ */
    function initVisibility() {
        function onVisibilityChange() {
            // Try to read document.hidden via the native property descriptor
            // to defeat spoofing attempts like `Object.defineProperty(document, 'hidden', {get: () => false})`
            let isHidden = false;
            try {
                const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') ||
                    Object.getOwnPropertyDescriptor(document, 'hidden');
                if (desc && desc.get) {
                    isHidden = desc.get.call(document);
                } else {
                    isHidden = document.hidden;
                }
            } catch (_) {
                isHidden = document.hidden;
            }

            const visState = document.visibilityState;

            if (isHidden || visState === 'hidden') {
                state.violations++;
                state.tabSwitches++;
                report(
                    'TAB_SWITCH',
                    '🚨 Tab Disembunyikan / Minimize',
                    `visibilityState: "${visState}" | document.hidden: ${isHidden} | Waktu: ${new Date().toLocaleTimeString('id-ID')}`,
                    'critical'
                );
            } else {
                report(
                    'TAB_RETURN',
                    '✅ Kembali ke Tab',
                    `User kembali ke tab ini. visibilityState: "${visState}"`,
                    'info'
                );
            }
        }

        _addEvent(document, 'visibilitychange', onVisibilityChange);

        // Fallback: pagehide / pageshow
        _addEvent(window, 'pagehide', function () {
            state.violations++;
            state.tabSwitches++;
            report('TAB_SWITCH', '🚨 Page Hide Event', 'pagehide event fired — tab/window tersembunyi', 'critical');
        });

        _addEvent(window, 'pageshow', function (e) {
            report('TAB_RETURN', '✅ Page Show Event', `pageshow fired. persisted: ${e.persisted}`, 'info');
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 2 — Window Blur / Focus
       Detects: clicking outside browser, alt-tab, switching apps
    ══════════════════════════════════════════════════════════ */
    function initWindowFocus() {
        _addEvent(window, 'blur', function () {
            if (state.windowFocused) {
                state.windowFocused = false;
                state.violations++;
                state.tabSwitches++;
                report(
                    'WINDOW_BLUR',
                    '🚨 Window Kehilangan Fokus',
                    `Window blur terdeteksi — user mungkin alt-tab atau klik di luar browser. Waktu: ${new Date().toLocaleTimeString('id-ID')}`,
                    'critical'
                );
            }
        });

        _addEvent(window, 'focus', function () {
            if (!state.windowFocused) {
                state.windowFocused = true;
                report(
                    'WINDOW_FOCUS',
                    '✅ Window Mendapat Fokus Kembali',
                    `User kembali ke window ini. Waktu: ${new Date().toLocaleTimeString('id-ID')}`,
                    'info'
                );
            }
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 3 — DevTools Detection
       Multi-method: window size heuristic + debugger trap + console timing
    ══════════════════════════════════════════════════════════ */
    function initDevToolsDetection() {
        const THRESHOLD = 160; // px difference that suggests DevTools panel
        let _lastDevToolsState = false;

        // Method A: Window size heuristic
        function checkDevToolsSize() {
            const widthDiff = window.outerWidth - window.innerWidth;
            const heightDiff = window.outerHeight - window.innerHeight;
            const isOpen = widthDiff > THRESHOLD || heightDiff > THRESHOLD;

            if (isOpen && !_lastDevToolsState) {
                _lastDevToolsState = true;
                state.devToolsOpen = true;
                state.violations++;
                state.devToolsOpens++;
                report(
                    'DEVTOOLS',
                    '🔧 DevTools Dibuka',
                    `Ukuran window berubah signifikan. outerWidth-innerWidth: ${widthDiff}px, outerHeight-innerHeight: ${heightDiff}px`,
                    'critical'
                );
            } else if (!isOpen && _lastDevToolsState) {
                _lastDevToolsState = false;
                state.devToolsOpen = false;
                report('DEVTOOLS_CLOSED', '✅ DevTools Ditutup', 'Window kembali ke ukuran normal', 'info');
            }
        }

        // Method B: console.log object trick
        // When DevTools is open, accessing a getter on a logged object triggers it
        let _consoleTrapFired = false;
        function checkDevToolsConsole() {
            if (_consoleTrapFired) return;
            const trap = {
                get id() {
                    if (!_consoleTrapFired) {
                        _consoleTrapFired = true;
                        state.violations++;
                        state.devToolsOpens++;
                        report(
                            'DEVTOOLS',
                            '🔧 DevTools Terdeteksi (Console Trap)',
                            'Object getter dipanggil — DevTools console sedang aktif',
                            'critical'
                        );
                    }
                    return 'fg-trap';
                }
            };
            // eslint-disable-next-line no-console
            console.log('%c ', 'font-size:0', trap);
        }

        // Method C: debugger timing
        function checkDevToolsDebugger() {
            const start = performance.now();
            // eslint-disable-next-line no-debugger
            debugger; // If DevTools is open, this pauses execution
            const elapsed = performance.now() - start;
            if (elapsed > 100) {
                state.violations++;
                state.devToolsOpens++;
                report(
                    'DEVTOOLS',
                    '🔧 DevTools Terdeteksi (Debugger Pause)',
                    `Debugger statement menyebabkan delay ${elapsed.toFixed(0)}ms — DevTools aktif`,
                    'critical'
                );
            }
        }

        // Run size check every 500ms
        setInterval(checkDevToolsSize, 500);

        // Run console trap every 3s (resets _consoleTrapFired to re-check)
        setInterval(function () {
            _consoleTrapFired = false;
            checkDevToolsConsole();
        }, 3000);

        // Run debugger check every 5s
        setInterval(checkDevToolsDebugger, 5000);

        // Also check on resize
        _addEvent(window, 'resize', checkDevToolsSize);
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 4 — Keyboard Shortcut Guard
       Blocks and logs: F12, Ctrl+Shift+I/J/C/U, Ctrl+U, Ctrl+S, Ctrl+P
    ══════════════════════════════════════════════════════════ */
    function initKeyboardGuard() {
        const BLOCKED_KEYS = new Map([
            ['F12', { label: 'F12 (DevTools)', severity: 'critical' }],
            ['F5', { label: 'F5 (Refresh)', severity: 'warning' }],
            ['F11', { label: 'F11 (Fullscreen toggle)', severity: 'info' }],
        ]);

        const BLOCKED_COMBOS = [
            { ctrl: true, shift: true, key: 'I', label: 'Ctrl+Shift+I (DevTools)', severity: 'critical' },
            { ctrl: true, shift: true, key: 'J', label: 'Ctrl+Shift+J (Console)', severity: 'critical' },
            { ctrl: true, shift: true, key: 'C', label: 'Ctrl+Shift+C (Inspector)', severity: 'critical' },
            { ctrl: true, shift: true, key: 'K', label: 'Ctrl+Shift+K (Console FF)', severity: 'critical' },
            { ctrl: true, shift: false, key: 'U', label: 'Ctrl+U (View Source)', severity: 'critical' },
            { ctrl: true, shift: false, key: 'S', label: 'Ctrl+S (Save Page)', severity: 'warning' },
            { ctrl: true, shift: false, key: 'P', label: 'Ctrl+P (Print)', severity: 'warning' },
            { ctrl: true, shift: false, key: 'A', label: 'Ctrl+A (Select All)', severity: 'info' },
            { ctrl: true, shift: false, key: 'C', label: 'Ctrl+C (Copy)', severity: 'info' },
            { ctrl: true, shift: false, key: 'V', label: 'Ctrl+V (Paste)', severity: 'info' },
            { ctrl: true, shift: false, key: 'F', label: 'Ctrl+F (Find)', severity: 'info' },
            { alt: true, shift: false, key: 'F4', label: 'Alt+F4 (Close Window)', severity: 'warning' },
        ];

        _addEvent(document, 'keydown', function (e) {
            const key = e.key.toUpperCase();

            // Check single keys
            if (BLOCKED_KEYS.has(e.key)) {
                const info = BLOCKED_KEYS.get(e.key);
                e.preventDefault();
                state.violations++;
                state.keyViolations++;
                report(
                    'KEYBOARD',
                    `⌨️ Shortcut Terdeteksi: ${info.label}`,
                    `Key: "${e.key}" | Ctrl: ${e.ctrlKey} | Shift: ${e.shiftKey} | Alt: ${e.altKey}`,
                    info.severity
                );
                return;
            }

            // Check combos
            for (const combo of BLOCKED_COMBOS) {
                const ctrlMatch = combo.ctrl ? e.ctrlKey : !e.ctrlKey;
                const shiftMatch = combo.shift ? e.shiftKey : !e.shiftKey;
                const altMatch = combo.alt ? e.altKey : true; // alt is optional unless specified
                const keyMatch = key === combo.key.toUpperCase() || e.key === combo.key;

                if (ctrlMatch && shiftMatch && keyMatch) {
                    e.preventDefault();
                    state.violations++;
                    state.keyViolations++;
                    report(
                        'KEYBOARD',
                        `⌨️ Shortcut Terdeteksi: ${combo.label}`,
                        `Kombinasi keyboard terlarang ditekan. Key: "${e.key}"`,
                        combo.severity
                    );
                    return;
                }
            }
        }, true); // useCapture = true to intercept before page handlers
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 5 — Context Menu (Right-Click)
    ══════════════════════════════════════════════════════════ */
    function initContextMenu() {
        _addEvent(document, 'contextmenu', function (e) {
            e.preventDefault();
            state.violations++;
            report(
                'CONTEXT_MENU',
                '🖱️ Klik Kanan Terdeteksi',
                `Klik kanan pada koordinat (${e.clientX}, ${e.clientY}). Context menu diblokir.`,
                'warning'
            );
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 6 — Mouse Leave Detection
    ══════════════════════════════════════════════════════════ */
    function initMouseLeave() {
        let _mouseInside = true;
        let _leaveTimeout = null;

        _addEvent(document, 'mouseleave', function (e) {
            // Only fire if mouse actually left the viewport
            if (e.clientY <= 0 || e.clientX <= 0 ||
                e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
                _leaveTimeout = setTimeout(function () {
                    if (!_mouseInside) {
                        state.mouseLeaves++;
                        report(
                            'MOUSE_LEAVE',
                            '🖱️ Mouse Keluar dari Window',
                            `Mouse meninggalkan area browser. Posisi terakhir: (${e.clientX}, ${e.clientY})`,
                            'info'
                        );
                    }
                }, 200); // small debounce
                _mouseInside = false;
            }
        });

        _addEvent(document, 'mouseenter', function () {
            _mouseInside = true;
            if (_leaveTimeout) { clearTimeout(_leaveTimeout); _leaveTimeout = null; }
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 7 — Fullscreen Change
    ══════════════════════════════════════════════════════════ */
    function initFullscreen() {
        function onFullscreenChange() {
            const isFullscreen = !!(
                document.fullscreenElement ||
                document.webkitFullscreenElement ||
                document.mozFullScreenElement
            );
            report(
                'FULLSCREEN',
                isFullscreen ? '🖥️ Masuk Fullscreen' : '🖥️ Keluar Fullscreen',
                `Fullscreen state berubah: ${isFullscreen ? 'MASUK' : 'KELUAR'}`,
                'info'
            );
        }

        _addEvent(document, 'fullscreenchange', onFullscreenChange);
        _addEvent(document, 'webkitfullscreenchange', onFullscreenChange);
        _addEvent(document, 'mozfullscreenchange', onFullscreenChange);
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 8 — Print Detection
    ══════════════════════════════════════════════════════════ */
    function initPrint() {
        _addEvent(window, 'beforeprint', function () {
            state.violations++;
            report(
                'PRINT',
                '🖨️ Print Terdeteksi',
                'User mencoba mencetak halaman (Ctrl+P atau menu print)',
                'warning'
            );
        });

        _addEvent(window, 'afterprint', function () {
            report('PRINT_DONE', '🖨️ Print Selesai/Dibatalkan', 'Dialog print ditutup', 'info');
        });

        // Also detect via matchMedia
        if (window.matchMedia) {
            const printMQ = window.matchMedia('print');
            if (printMQ.addEventListener) {
                printMQ.addEventListener('change', function (e) {
                    if (e.matches) {
                        state.violations++;
                        report('PRINT', '🖨️ Print Mode Aktif (matchMedia)', 'Print media query aktif', 'warning');
                    }
                });
            }
        }
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 9 — Copy / Cut / Paste
    ══════════════════════════════════════════════════════════ */
    function initClipboard() {
        _addEvent(document, 'copy', function () {
            report('CLIPBOARD', '📋 Copy Terdeteksi', 'User menyalin konten dari halaman', 'info');
        });

        _addEvent(document, 'cut', function () {
            report('CLIPBOARD', '✂️ Cut Terdeteksi', 'User memotong konten dari halaman', 'info');
        });

        _addEvent(document, 'paste', function () {
            report('CLIPBOARD', '📌 Paste Terdeteksi', 'User menempelkan konten ke halaman', 'info');
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 10 — Network Monitor
    ══════════════════════════════════════════════════════════ */
    function initNetwork() {
        _addEvent(window, 'offline', function () {
            state.violations++;
            report(
                'NETWORK',
                '📡 Koneksi Terputus',
                'Browser mendeteksi koneksi internet terputus (offline event)',
                'warning'
            );
        });

        _addEvent(window, 'online', function () {
            report('NETWORK', '📡 Koneksi Kembali', 'Koneksi internet kembali (online event)', 'info');
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 11 — Integrity Heartbeat
       Periodically verify that our event listeners are still active
       and that key APIs haven't been spoofed.
    ══════════════════════════════════════════════════════════ */
    function initIntegrityHeartbeat() {
        const checks = [];

        // Check 1: document.hidden descriptor intact
        checks.push(function checkHiddenDescriptor() {
            try {
                const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
                if (!desc || typeof desc.get !== 'function') {
                    return 'document.hidden descriptor removed/replaced';
                }
                // Verify it returns a boolean
                const val = desc.get.call(document);
                if (typeof val !== 'boolean') {
                    return `document.hidden returns non-boolean: ${typeof val}`;
                }
            } catch (e) {
                return `document.hidden check threw: ${e.message}`;
            }
            return null;
        });

        // Check 2: addEventListener still native
        checks.push(function checkAddEventListener() {
            try {
                if (NATIVE && NATIVE.toString) {
                    const str = NATIVE.toString.call(EventTarget.prototype.addEventListener);
                    if (!str.includes('[native code]')) {
                        return 'EventTarget.prototype.addEventListener overridden';
                    }
                }
            } catch (e) {
                return `addEventListener check threw: ${e.message}`;
            }
            return null;
        });

        // Check 3: visibilityState descriptor intact
        checks.push(function checkVisibilityState() {
            try {
                const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
                if (!desc || typeof desc.get !== 'function') {
                    return 'document.visibilityState descriptor removed/replaced';
                }
            } catch (e) {
                return `visibilityState check threw: ${e.message}`;
            }
            return null;
        });

        // Check 4: performance.now not spoofed (should always increase)
        let _lastPerfNow = performance.now();
        checks.push(function checkPerfNow() {
            const now = performance.now();
            if (now <= _lastPerfNow && now !== 0) {
                return `performance.now() not increasing: ${now} <= ${_lastPerfNow}`;
            }
            _lastPerfNow = now;
            return null;
        });

        // Check 5: Tampermonkey globals
        checks.push(function checkGMGlobals() {
            const gmGlobals = ['GM', 'GM_info', 'unsafeWindow', 'GM_getValue'];
            const found = gmGlobals.filter(g => {
                try { return typeof window[g] !== 'undefined'; } catch (_) { return false; }
            });
            if (found.length > 0) return `Userscript globals found: ${found.join(', ')}`;
            return null;
        });

        setInterval(function () {
            for (const check of checks) {
                const result = check();
                if (result) {
                    state.integrityFails++;
                    state.violations++;
                    report(
                        'INTEGRITY',
                        '🛡️ Integrity Violation Terdeteksi',
                        `Check gagal: ${result}`,
                        'critical'
                    );
                }
            }
        }, 1500);
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 12 — Screen Orientation (Mobile)
    ══════════════════════════════════════════════════════════ */
    function initOrientation() {
        if (screen.orientation) {
            _addEvent(screen.orientation, 'change', function () {
                report(
                    'ORIENTATION',
                    '📱 Orientasi Layar Berubah',
                    `Orientasi: ${screen.orientation.type} | Angle: ${screen.orientation.angle}°`,
                    'info'
                );
            });
        }
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 13 — Pointer Lock Change
    ══════════════════════════════════════════════════════════ */
    function initPointerLock() {
        _addEvent(document, 'pointerlockchange', function () {
            const locked = !!document.pointerLockElement;
            report(
                'POINTER_LOCK',
                locked ? '🔒 Pointer Lock Aktif' : '🔓 Pointer Lock Dilepas',
                `Pointer lock state: ${locked ? 'LOCKED' : 'UNLOCKED'}`,
                'info'
            );
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 14 — Selection Guard
    ══════════════════════════════════════════════════════════ */
    function initSelectionGuard() {
        _addEvent(document, 'selectstart', function (e) {
            // Allow selection but log it
            report('SELECTION', '🔤 Seleksi Teks Dimulai', 'User mulai menyeleksi teks di halaman', 'info');
        });
    }

    /* ══════════════════════════════════════════════════════════
       MODULE 15 — Drag Detection
    ══════════════════════════════════════════════════════════ */
    function initDragDetection() {
        _addEvent(document, 'dragstart', function (e) {
            report('DRAG', '🖱️ Drag Terdeteksi', 'User mencoba drag konten dari halaman', 'info');
        });
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API — expose state for dashboard.js
    ══════════════════════════════════════════════════════════ */
    window.__FG_STATE__ = state;

    /* ══════════════════════════════════════════════════════════
       INIT — start all modules
    ══════════════════════════════════════════════════════════ */
    function init() {
        initVisibility();
        initWindowFocus();
        initDevToolsDetection();
        initKeyboardGuard();
        initContextMenu();
        initMouseLeave();
        initFullscreen();
        initPrint();
        initClipboard();
        initNetwork();
        initIntegrityHeartbeat();
        initOrientation();
        initPointerLock();
        initSelectionGuard();
        initDragDetection();

        // Log startup
        report(
            'SYSTEM',
            '🛡️ FocusGuard Pro Aktif',
            `Semua ${15} modul deteksi berhasil diinisialisasi. Session dimulai: ${new Date().toLocaleString('id-ID')}`,
            'info'
        );
    }

    if (document.readyState === 'loading') {
        _addEvent(document, 'DOMContentLoaded', init);
    } else {
        init();
    }

})();
