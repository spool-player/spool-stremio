// SPDX-License-Identifier: 0BSD
// Stremio watched bitfield ({anchor}:{length}:{base64(zlib(bytes))}): RFC 1950/1951 inflate with hard bounds, stored-block writer.
const maxChars = 16384, maxBytes = 16384, b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const clOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function decodeBase64(s) {
    if (typeof s !== 'string' || !s || s.length > maxChars || s.length % 4) return null;
    const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0, out = new Uint8Array((s.length >> 2) * 3 - pad);
    for (let i = 0, o = 0; i < s.length; i += 4) {
        let n = 0;
        for (let k = 0; k < 4; ++k) { const v = s[i + k] === '=' && i + k >= s.length - pad ? 0 : b64.indexOf(s[i + k]); if (v < 0) return null; n = (n << 6) | v; }
        if (i + 4 === s.length && ((pad === 2 && (n & 65535)) || (pad === 1 && (n & 255)))) return null;
        out[o++] = n >> 16; if (o < out.length) out[o++] = (n >> 8) & 255; if (o < out.length) out[o++] = n & 255;
    }
    return out;
}
function encodeBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
        out += b64[(n >> 18) & 63] + b64[(n >> 12) & 63] + (i + 1 < bytes.length ? b64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? b64[n & 63] : '=');
    }
    return out;
}
function adler32(bytes) {
    let a = 1, b = 0;
    for (let i = 0; i < bytes.length; ++i) { a = (a + bytes[i]) % 65521; b = (b + a) % 65521; }
    return ((b << 16) | a) >>> 0;
}
function zlibStore(bytes) {
    const len = bytes.length, sum = adler32(bytes), out = new Uint8Array(len + 11);
    out.set([0x78, 0x01, 1, len & 255, len >> 8, (~len) & 255, (~len >> 8) & 255], 0);
    out.set(bytes, 7); out.set([(sum >>> 24) & 255, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255], len + 7);
    return out;
}
function huff(lengths) {
    const count = new Int32Array(16), off = new Int32Array(16), first = new Int32Array(16);
    for (let i = 0; i < lengths.length; ++i) { if (lengths[i] > 15) return null; if (lengths[i]) count[lengths[i]]++; }
    for (let len = 1, code = 0, total = 0, left = 1; len <= 15; ++len) {
        if ((left = (left << 1) - count[len]) < 0) return null;
        first[len] = code; off[len] = total; code = (code + count[len]) << 1; total += count[len];
    }
    const syms = new Int32Array(off[15] + count[15]), next = off.slice();
    for (let i = 0; i < lengths.length; ++i) if (lengths[i]) syms[next[lengths[i]]++] = i;
    return { count: count, first: first, off: off, syms: syms };
}
const fixLit = huff(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), fixDist = huff(new Array(32).fill(5));
function zlibInflate(bytes) {
    if (!bytes || bytes.length < 6 || (bytes[0] & 15) !== 8 || (bytes[0] >> 4) > 7 || ((bytes[0] << 8) | bytes[1]) % 31 || (bytes[1] & 32)) return null;
    const end = bytes.length - 4, out = [];
    let pos = 2, buf = 0, bits = 0, bfinal = 0;
    const take = n => { while (bits < n) { if (pos >= end) return -1; buf |= bytes[pos++] << bits; bits += 8; } const v = buf & ((1 << n) - 1); buf >>>= n; bits -= n; return v; };
    const dec = t => { for (let len = 1, code = 0; len <= 15; ++len) { const bit = take(1); if (bit < 0) return -1; code = (code << 1) | bit; const idx = code - t.first[len]; if (idx >= 0 && idx < t.count[len]) return t.syms[t.off[len] + idx]; } return -1; };
    while (!bfinal) {
        bfinal = take(1); const btype = take(2);
        if (bfinal < 0 || btype < 0 || btype === 3) return null;
        if (btype === 0) {
            pos -= bits >> 3; buf = 0; bits = 0;
            if (pos + 4 > end) return null;
            const len = bytes[pos] | (bytes[pos + 1] << 8), nlen = bytes[pos + 2] | (bytes[pos + 3] << 8); pos += 4;
            if (((len ^ nlen) & 0xffff) !== 0xffff || pos + len > end || out.length + len > maxBytes) return null;
            for (let i = 0; i < len; ++i) out.push(bytes[pos++]);
            continue;
        }
        let lit = fixLit, dist = fixDist;
        if (btype === 2) {
            const hlit = take(5) + 257, hdist = take(5) + 1, hclen = take(4) + 4, cl = new Array(19).fill(0);
            if (hlit < 257 || hlit > 286 || hdist < 1 || hdist > 30 || hclen < 4) return null;
            for (let i = 0; i < hclen; ++i) { const v = take(3); if (v < 0) return null; cl[clOrder[i]] = v; }
            const clt = huff(cl), all = new Array(hlit + hdist); if (!clt) return null;
            for (let i = 0; i < all.length;) {
                const s = dec(clt); if (s < 0) return null;
                if (s < 16) all[i++] = s; else {
                    const ex = s === 16 ? take(2) : s === 17 ? take(3) : take(7), rep = ex + (s === 18 ? 11 : 3);
                    if (ex < 0 || (s === 16 && !i) || i + rep > all.length) return null;
                    for (let k = 0, val = s === 16 ? all[i - 1] : 0; k < rep; ++k) all[i++] = val;
                }
            }
            if (!(lit = huff(all.slice(0, hlit))) || !(dist = huff(all.slice(hlit)))) return null;
        }
        for (;;) {
            const s = dec(lit); if (s < 0 || s > 285) return null;
            if (s === 256) break;
            if (s < 256) { if (out.length >= maxBytes) return null; out.push(s); continue; }
            const li = s - 257, le = li < 8 || li === 28 ? 0 : (li - 4) >> 2, ex = take(le), ds = dec(dist);
            if (ex < 0 || ds < 0 || ds > 29) return null;
            const de = ds < 4 ? 0 : (ds - 2) >> 1, dex = take(de);
            const len = (li === 28 ? 258 : li < 8 ? 3 + li : 3 + ((4 + (li & 3)) << le)) + ex, back = (ds < 4 ? 1 + ds : 1 + ((2 + (ds & 1)) << de)) + dex;
            if (dex < 0 || back > out.length || out.length + len > maxBytes) return null;
            for (let i = 0; i < len; ++i) out.push(out[out.length - back]);
        }
    }
    pos -= bits >> 3;
    return pos === end && adler32(out) === (((bytes[end] << 24) | (bytes[end + 1] << 16) | (bytes[end + 2] << 8) | bytes[end + 3]) >>> 0) ? new Uint8Array(out) : null;
}
const num = v => Number.isInteger(v) && v >= 0 && v <= 0xffffffff;
const relMs = v => { const ms = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(ms) ? ms : -Infinity; };
export const maxEpisodes = 10000;
// Stremio's order: by season, episode and date, where an entry has both numbers or neither, and those with neither come
// first. Entries alike in all three keep the order of the list, which Qt's sort alone does not do.
export const sortedVideoIds = videos => (Array.isArray(videos) && videos.length <= maxEpisodes ? videos : []).map((v, at) => {
    const known = num(v.season) && num(v.episode);
    return { id: v.id, season: known ? v.season : -1, episode: known ? v.episode : -1, date: relMs(v.released), at: at };
}).sort((a, b) => a.season - b.season || a.episode - b.episode || a.date - b.date || a.at - b.at).map(row => row.id);
const unknown = { status: 'unreadable' };
function lastSet(bytes) {
    for (let i = bytes.length - 1; i >= 0; --i)
        if (bytes[i]) return i * 8 + 31 - Math.clz32(bytes[i]);
    return -1;
}
export function decodeWatched(raw) {
    if (typeof raw !== 'string' || raw.length > maxChars) return null;
    const end = raw.lastIndexOf(':'), split = raw.lastIndexOf(':', end - 1);
    const anchor = raw.slice(0, split), len = raw.slice(split + 1, end);
    if (split < 1 || !/^[1-9]\d{0,5}$/.test(len)) return null;
    const old = zlibInflate(decodeBase64(raw.slice(end + 1)));
    if (!old) return null;
    const last = lastSet(old);
    if (Number(len) !== Math.max(0, last) + 1) return null;
    return { anchor: anchor, last: last, old: old };
}
export function parseWatched(raw, ids) {
    if (ids.length > maxEpisodes) return unknown;
    const n = Math.ceil(ids.length / 8);
    if (raw === null || raw === undefined || raw === '') return { status: 'empty', bytes: new Uint8Array(n) };
    const decoded = decodeWatched(raw);
    if (!decoded) return unknown;
    const { old, anchor, last } = decoded, idx = ids.indexOf(anchor);
    if (idx < 0 && last >= 0) return unknown;
    const bytes = new Uint8Array(n), offset = last < 0 ? 0 : last - idx;
    // As Stremio does: ticks follow the last ticked episode (the anchor), both indices within the new list's length.
    for (let i = 0; i < ids.length; ++i) {
        const j = i + offset;
        if (j >= 0 && j < ids.length && (old[j >> 3] & (1 << (j & 7)))) bytes[i >> 3] |= 1 << (i & 7);
    }
    // Episodes added before the anchor lose no tick. Where some are gone, writing this view would drop theirs.
    return { status: 'ok', bytes: bytes, incomplete: offset > 0 };
}
export function watchedAt(p, i) {
    if (!p || p.status !== 'ok') return undefined;
    return !!(p.bytes[i >> 3] & (1 << (i & 7)));
}
export function getWatched(p, ids, id) {
    const i = ids.indexOf(id);
    return i < 0 ? undefined : watchedAt(p, i);
}
// `marked` is one episode ID or a list of them.
export function setWatched(raw, ids, marked, value, parsed) {
    const p = parsed || parseWatched(raw, ids), wanted = new Set([].concat(marked));
    if (p.status === 'unreadable' || p.incomplete || !ids.some(id => wanted.has(id))) return null;
    ids.forEach((id, i) => {
        if (!wanted.has(id)) return;
        if (value) p.bytes[i >> 3] |= 1 << (i & 7);
        else p.bytes[i >> 3] &= ~(1 << (i & 7));
    });
    p.status = 'ok';
    const last = Math.max(0, lastSet(p.bytes));
    if (ids[last].length > maxChars) return null;
    const result = ids[last] + ':' + (last + 1) + ':' + encodeBase64(zlibStore(p.bytes));
    return result.length <= maxChars ? result : null;
}
