/**
 * FactionOS Shared Formatting & Timezone Utility Layer
 * Used across modules to standardize commas, -0 guards, pluralization, and TCT/local timestamps.
 */
(function (global) {
    'use strict';

    function formatNumber(n, decimals) {
        const num = Number(n);
        if (!Number.isFinite(num)) return '0';
        const safe = (Object.is(num, -0) || Math.abs(num) === 0) ? 0 : num;
        if (typeof decimals === 'number' && decimals >= 0) {
            return safe.toLocaleString('en-US', {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals
            });
        }
        return safe.toLocaleString('en-US');
    }

    function pluralize(n, singular, plural) {
        const num = Number(n);
        const safe = Number.isFinite(num) ? Math.abs(num) : 0;
        const word = safe === 1 ? singular : (plural || (singular + 's'));
        return `${formatNumber(num)} ${word}`;
    }

    function formatTimestamp(ts, mode) {
        if (ts === null || ts === undefined || ts === '') return '—';
        let ms = Number(ts);
        if (Number.isFinite(ms)) {
            if (ms > 0 && ms < 1e12) ms *= 1000;
        } else {
            ms = Date.parse(String(ts));
        }
        if (!Number.isFinite(ms)) return '—';
        const d = new Date(ms);
        const fmt = mode || 'datetime_tct';
        const pad = (v) => String(v).padStart(2, '0');

        if (fmt === 'time_tct') {
            return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} TCT`;
        }
        if (fmt === 'timesec_tct') {
            return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} TCT`;
        }
        if (fmt === 'date_tct') {
            const mo = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
            return `${mo} ${d.getUTCDate()}, ${d.getUTCFullYear()} TCT`;
        }
        if (fmt === 'local') {
            const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
            return `${d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} (${tz})`;
        }
        // Default: datetime_tct
        const mo = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
        return `${mo} ${d.getUTCDate()}, ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} TCT`;
    }

    function formatCompactMoney(n) {
        const num = Number(n);
        if (!Number.isFinite(num) || Object.is(num, -0) || num === 0) return '$0';
        const neg = num < 0;
        const abs = Math.abs(num);
        let str;
        if (abs >= 1e9) str = '$' + (abs / 1e9).toFixed(2) + 'B';
        else if (abs >= 1e6) str = '$' + (abs / 1e6).toFixed(2) + 'M';
        else if (abs >= 1e3) str = '$' + (abs / 1e3).toFixed(1) + 'K';
        else str = '$' + formatNumber(Math.round(abs));
        return neg ? '-' + str : str;
    }

    const utils = {
        formatNumber,
        pluralize,
        formatTimestamp,
        formatCompactMoney
    };

    global.FactionOSUtils = utils;
    if (!global.fosFormatNumber) global.fosFormatNumber = formatNumber;
    if (!global.fosPluralize) global.fosPluralize = pluralize;
    if (!global.fosFormatTimestamp) global.fosFormatTimestamp = formatTimestamp;
})(typeof window !== 'undefined' ? window : globalThis);
