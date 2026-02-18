/**
 * dashboard.js — FocusGuard Pro
 * UI controller: renders event log, updates stats, manages violation overlay.
 * Must load AFTER anti-bypass.js and focus-guard.js.
 */
(function () {
    'use strict';

    /* ── DOM refs ── */
    const $ = id => document.getElementById(id);

    const elLog = $('event-log');
    const elOverlay = $('violation-overlay');
    const elViolTitle = $('violation-title');
    const elViolDesc = $('violation-desc');
    const elStatusDot = $('status-indicator');
    const elStatusText = $('status-text');
    const elHeaderStatus = document.querySelector('.header-status');
    const elTimer = $('session-timer');
    const elIntBadge = $('integrity-badge');
    const elLastEvent = $('last-event-display');

    /* ── Counters ── */
    const counters = {
        violations: $('count-violations'),
        tabswitch: $('count-tabswitch'),
        devtools: $('count-devtools'),
        mouse: $('count-mouse'),
        keys: $('count-keys'),
        integrity: $('count-integrity'),
    };

    /* ── Event log storage ── */
    const eventLog = [];
    let logEmpty = true;

    /* ── Severity config ── */
    const SEVERITY_CONFIG = {
        critical: { emoji: '🚨', class: 'critical', showOverlay: true },
        warning: { emoji: '⚠️', class: 'warning', showOverlay: false },
        danger: { emoji: '🔴', class: 'danger', showOverlay: false },
        info: { emoji: '✅', class: 'info', showOverlay: false },
    };

    /* ── Type → counter mapping ── */
    const TYPE_COUNTER_MAP = {
        TAB_SWITCH: 'tabswitch',
        WINDOW_BLUR: 'tabswitch',
        DEVTOOLS: 'devtools',
        MOUSE_LEAVE: 'mouse',
        KEYBOARD: 'keys',
        INTEGRITY: 'integrity',
        BYPASS_ATTEMPT: 'integrity',
    };

    /* ── Main report function — registered globally ── */
    function report(type, title, detail, severity) {
        const cfg = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.info;
        const now = new Date();
        const timeStr = now.toLocaleTimeString('id-ID', { hour12: false });

        const entry = { type, title, detail, severity, time: timeStr, ts: now.getTime() };
        eventLog.push(entry);

        // Render log entry
        renderLogEntry(entry, cfg);

        // Update counters
        updateCounters(type, severity);

        // Update last event panel
        updateLastEvent(entry, cfg);

        // Show overlay for critical events
        if (cfg.showOverlay && severity === 'critical') {
            showViolationOverlay(title, detail);
        }

        // Flash screen for critical
        if (severity === 'critical') {
            document.body.classList.add('screen-flash');
            setTimeout(() => document.body.classList.remove('screen-flash'), 400);
        }

        // Update header status
        updateHeaderStatus(severity);

        // Update integrity badge
        if (type === 'INTEGRITY' || type === 'BYPASS_ATTEMPT') {
            updateIntegrityBadge(false);
        }
    }

    /* ── Render a log entry ── */
    function renderLogEntry(entry, cfg) {
        // Remove empty state
        if (logEmpty) {
            elLog.innerHTML = '';
            logEmpty = false;
        }

        const div = document.createElement('div');
        div.className = `log-entry ${cfg.class}`;
        div.innerHTML = `
      <span class="log-badge">${cfg.emoji}</span>
      <div class="log-body">
        <div class="log-title">${escapeHtml(entry.title)}</div>
        <div class="log-detail">${escapeHtml(entry.detail)}</div>
      </div>
      <span class="log-time">${entry.time}</span>
    `;

        elLog.appendChild(div);

        // Auto-scroll to bottom
        requestAnimationFrame(() => {
            elLog.scrollTop = elLog.scrollHeight;
        });
    }

    /* ── Update stat counters ── */
    function updateCounters(type, severity) {
        // Total violations
        const state = window.__FG_STATE__;
        if (state) {
            counters.violations.textContent = state.violations;
            counters.tabswitch.textContent = state.tabSwitches;
            counters.devtools.textContent = state.devToolsOpens;
            counters.mouse.textContent = state.mouseLeaves;
            counters.keys.textContent = state.keyViolations;
            counters.integrity.textContent = state.integrityFails;
        }

        // Flash the relevant stat card
        const counterKey = TYPE_COUNTER_MAP[type];
        if (counterKey) {
            const cardId = `stat-${counterKey}`;
            const card = $(cardId) || $('stat-violations');
            if (card) {
                card.classList.remove('triggered');
                void card.offsetWidth; // reflow
                card.classList.add('triggered');
                setTimeout(() => card.classList.remove('triggered'), 600);
            }
        }
    }

    /* ── Update last event panel ── */
    function updateLastEvent(entry, cfg) {
        elLastEvent.className = 'last-event-card';
        elLastEvent.innerHTML = `
      <div class="last-event-icon">${cfg.emoji}</div>
      <div class="last-event-title">${escapeHtml(entry.title)}</div>
      <div class="last-event-desc">${escapeHtml(entry.detail)}</div>
      <div class="last-event-time">⏱️ ${entry.time}</div>
    `;
    }

    /* ── Show violation overlay ── */
    let _overlayTimeout = null;
    function showViolationOverlay(title, detail) {
        elViolTitle.textContent = title;
        elViolDesc.textContent = detail;
        elOverlay.classList.remove('hidden');

        // Auto-dismiss after 4 seconds
        if (_overlayTimeout) clearTimeout(_overlayTimeout);
        _overlayTimeout = setTimeout(dismissViolation, 4000);
    }

    window.dismissViolation = function () {
        elOverlay.classList.add('hidden');
        if (_overlayTimeout) { clearTimeout(_overlayTimeout); _overlayTimeout = null; }
    };

    /* ── Update header status ── */
    let _statusResetTimeout = null;
    function updateHeaderStatus(severity) {
        if (severity === 'critical' || severity === 'warning') {
            elStatusDot.className = 'status-dot violation-dot';
            elStatusText.textContent = 'PELANGGARAN TERDETEKSI';
            elHeaderStatus.classList.add('violation');

            if (_statusResetTimeout) clearTimeout(_statusResetTimeout);
            _statusResetTimeout = setTimeout(() => {
                elStatusDot.className = 'status-dot active';
                elStatusText.textContent = 'MONITORING AKTIF';
                elHeaderStatus.classList.remove('violation');
            }, 3000);
        }
    }

    /* ── Update integrity badge ── */
    function updateIntegrityBadge(ok) {
        if (ok) {
            elIntBadge.className = 'integrity-badge ok';
            elIntBadge.textContent = '🛡️ INTEGRITY OK';
        } else {
            elIntBadge.className = 'integrity-badge compromised';
            elIntBadge.textContent = '⚠️ INTEGRITY COMPROMISED';
        }
    }

    /* ── Session timer ── */
    function startTimer() {
        const start = Date.now();
        setInterval(function () {
            const elapsed = Math.floor((Date.now() - start) / 1000);
            const h = Math.floor(elapsed / 3600);
            const m = Math.floor((elapsed % 3600) / 60);
            const s = elapsed % 60;
            elTimer.textContent =
                String(h).padStart(2, '0') + ':' +
                String(m).padStart(2, '0') + ':' +
                String(s).padStart(2, '0');
        }, 1000);
    }

    /* ── Clear log ── */
    window.clearLog = function () {
        eventLog.length = 0;
        elLog.innerHTML = `
      <div class="log-empty">
        <div class="log-empty-icon">👁️</div>
        <p>Log dibersihkan.<br/>Sistem monitoring tetap aktif.</p>
      </div>
    `;
        logEmpty = true;
    };

    /* ── Export log ── */
    window.exportLog = function () {
        const data = {
            exportTime: new Date().toISOString(),
            sessionDuration: elTimer.textContent,
            totalEvents: eventLog.length,
            events: eventLog,
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `focusguard-log-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    /* ── HTML escape ── */
    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /* ── Register global report function ── */
    window.__FG_REPORT__ = report;

    /* ── Init ── */
    function init() {
        startTimer();

        // Trigger startup log from focus-guard if it already ran
        // (focus-guard.js calls report() which was stubbed; now we have the real one)
        // Re-emit startup message
        report(
            'SYSTEM',
            '🛡️ FocusGuard Pro Dashboard Aktif',
            'Semua modul deteksi berjalan. Setiap aktivitas mencurigakan akan tercatat di sini secara real-time.',
            'info'
        );

        // Check for extensions immediately
        if (window.__FG_ANTI_BYPASS__) {
            const found = window.__FG_ANTI_BYPASS__.checkExtensions();
            if (found.length > 0) {
                report(
                    'BYPASS_ATTEMPT',
                    '🛡️ Extension/Userscript Terdeteksi saat Load',
                    `Sinyal ditemukan: ${found.join(', ')}`,
                    'critical'
                );
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
