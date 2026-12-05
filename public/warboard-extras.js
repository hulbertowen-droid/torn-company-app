/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — PHASE 5: EXTRAS (3AM COMMAND TOOLS)
   Strict isolation: loaded only by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function fmtCompact(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '—';
        if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
        return String(Math.round(v));
    }

    function renderExtras() {
        const host = document.getElementById('wb-extras-section');
        if (host) host.innerHTML = '';
    }

    window.wbRenderExtras = renderExtras;
    window.wbInstantStrikeNow = async function (targetId) {
        if (typeof window.claimTarget === 'function') {
            try { await window.claimTarget(targetId); } catch (_) {}
        }
        window.open(`https://www.torn.com/loader.php?sid=attack&user2ID=${encodeURIComponent(targetId)}`, '_blank', 'noopener,noreferrer');
    };
})();
