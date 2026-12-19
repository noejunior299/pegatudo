#!/usr/bin/env node
// Converts a cookie export into the JSON array accepted by
// context.addCookies (X_COOKIES_JSON, YOUTUBE_COOKIES_JSON, ...).
//
// Supported inputs:
//   - JSON array (Cookie-Editor export, or an already normalized array)
//   - Netscape cookies.txt ("Get cookies.txt LOCALLY", yt-dlp --cookies)
//
// Usage:
//   node scripts/cookies.js my-cookies.json
//   X_COOKIES_JSON="$(node scripts/cookies.js my-cookies.json)" xvfb-run -a npm test

function normalizeSameSite(value) {
    const v = String(value || '').toLowerCase();
    if (v === 'strict') return 'Strict';
    if (v === 'none' || v === 'no_restriction') return 'None';
    return 'Lax';
}

function normalizeCookie(cookie) {
    const normalized = {
        name: cookie.name,
        value: String(cookie.value ?? ''),
        domain: cookie.domain,
        path: cookie.path || '/',
        sameSite: normalizeSameSite(cookie.sameSite),
        httpOnly: cookie.httpOnly ?? false,
        secure: cookie.secure ?? false,
    };
    const expires = cookie.expires ?? cookie.expirationDate;
    if (typeof expires === 'number' && expires > 0) normalized.expires = expires;
    return normalized;
}

function parseNetscape(text) {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && (!line.startsWith('#') || line.startsWith('#HttpOnly_')))
        .map((line) => {
            const httpOnly = line.startsWith('#HttpOnly_');
            const parts = (httpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t');
            if (parts.length < 7) return null;
            const [domain, , path, secure, expires, name, value] = parts;
            return normalizeCookie({
                domain, path, name, value, httpOnly,
                secure: secure === 'TRUE',
                expirationDate: Number(expires) || undefined,
            });
        })
        .filter(Boolean);
}

function convertCookies(input) {
    if (Array.isArray(input)) {
        return input
            .filter((cookie) => cookie && cookie.name && cookie.domain)
            .map(normalizeCookie);
    }
    if (typeof input === 'string') return parseNetscape(input);
    throw new Error('Unsupported cookie format');
}

module.exports = { convertCookies, parseNetscape, normalizeCookie, normalizeSameSite };

if (require.main === module) {
    const fs = require('fs');
    const raw = fs.readFileSync(process.argv[2] || 0, 'utf8');
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        parsed = raw;
    }
    process.stdout.write(JSON.stringify(convertCookies(parsed)));
}
