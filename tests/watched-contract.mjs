// SPDX-License-Identifier: 0BSD
// S2 watched bitfield and S7 release-date lastWatched contracts against Stremio's public vectors and zlib levels 0..9.
import { createSource } from '../logic/provider.mjs';
import { getWatched, parseWatched, setWatched, sortedVideoIds } from '../logic/watched.mjs';

const api = 'https://api.strem.io/api/', authKey = 'example-session-key', addon = 'https://addon.example';
const manifest = { id: 'example.addon', name: 'Example Add-on', version: '1.0.0', resources: ['meta'], types: ['movie', 'series'],
    idPrefixes: ['tt'], catalogs: [] };
const blank = { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0,
    duration: 0, video_id: null, watched: null, noNotif: false };
const hints = { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false };

function check(ok, message) { if (!ok) throw new Error('watched contract: ' + message); }
function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('watched contract: ' + message + ': ' + JSON.stringify(actual));
}
function rejects(run, code) {
    return Promise.resolve().then(run).then(() => { throw new Error('watched contract: expected ' + code); },
        error => equal(error.message, code, 'expected ' + code));
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function reply(data, status) { return { status: status || 200, headers: { date: new Date(Date.now()).toUTCString() }, body: JSON.stringify(data) }; }
function flush() {
    let chain = Promise.resolve();
    for (let i = 0; i < 50; ++i) chain = chain.then(() => undefined);
    return chain;
}

// Public vectors from Stremio/stremio-core@5cddc90 stremio-watched-bitfield/src/watched_bitfield.rs.
function stremioPublicVectors() {
    const nine = Array.from({ length: 9 }, (_, i) => 'tt2934286:1:' + (i + 1));
    const parsed = parseWatched('tt2934286:1:5:5:eJyTZwAAAEAAIA==', nine);
    equal(parsed.status, 'ok', 'public 5-of-9 vector parses');
    for (let i = 0; i < 9; ++i) equal(getWatched(parsed, nine, nine[i]), i < 5, '5-of-9 bit ' + i);

    const twentyFour = Array.from({ length: 24 }, (_, i) => 'tt7767422:' + (Math.floor(i / 8) + 1) + ':' + ((i % 8) + 1));
    const full = parseWatched('tt7767422:3:8:24:eJz7//8/AAX9Av4=', twentyFour);
    equal(full.status, 'ok', 'public 24-of-24 vector parses');
    for (let i = 0; i < 24; ++i) equal(getWatched(full, twentyFour, twentyFour[i]), true, '24-of-24 bit ' + i);

    const empty = parseWatched('undefined:1:eJwDAAAAAAE=', nine);
    equal(empty.status, 'ok', 'public empty vector parses');
    for (let i = 0; i < 9; ++i) equal(getWatched(empty, nine, nine[i]), false, 'empty bit ' + i);
}

// Real zlib outputs across levels 0..9: stored (btype 0), fixed Huffman (btype 1), and dynamic Huffman (btype 2).
function zlibAllCompressionLevels() {
    const fixedIds = Array.from({ length: 500 }, (_, i) => 'tt1:1:' + (i + 1));
    const fixedExpected = i => (i * 7 + Math.floor(i / 13)) % 3 === 0 || (i > 120 && i < 200) || i === 499;
    const fixedVectors = [
        'eAEBPwDA/0lSkpCkJClJSFKSlCQkKf////////////+SkoQkJUlJQpKSpCQhSUlSkpCkJClJSFKSlCQkKUlKEpKUJCUJCeIEG4g=',
        'eAHzDJo0YYmKpqdH0KQpKiqa/+Fg0qQWFVVPT6dJk5aoKHp6oirz9BICKlfl5AQA4gQbiA==',
        'eF7zDJo0YYmKpqdH0KQpKiqa/+Fg0qQWFVVPT6dJk5aoKHp6oirz9BICKlfl5AQA4gQbiA==',
        'eF7zDJo0YYmKpqdH0KQpKiqa/+Fg0qQWFVVPT6dJk5aoKHp6oirz9BIC0qqcnADiBBuI',
        'eJzzDJo0YYmKpqdH0KQpKiqa/+Fg0qQWFVVPT6dJk5aoKHp6oirz9BIC0qqcnADiBBuI',
        'eNrzDJo0YYmKpqdH0KQpKiqa/+Fg0qQWFVVPT6dJk5aoKHp6oirz9BIC0qqcnADiBBuI'
    ];
    fixedVectors.forEach((b64, level) => {
        const parsed = parseWatched('tt1:1:500:500:' + b64, fixedIds);
        equal(parsed.status, 'ok', 'fixed/stored vector ' + level + ' inflates');
        for (let i = 0; i < 500; ++i) equal(getWatched(parsed, fixedIds, fixedIds[i]), fixedExpected(i), 'fixed bit ' + i);
    });

    // 4000-episode skewed pattern triggering dynamic Huffman (btype 2) on zlib levels 1..9 and stored on level 0.
    const dynIds = Array.from({ length: 4000 }, (_, i) => 'tt2:1:' + (i + 1));
    const palette = [0x00, 0x00, 0x00, 0xff, 0xff, 0x01, 0x03, 0x07, 0x0f, 0x1f, 0x3f, 0x7f, 0x55, 0xaa, 0x11, 0x88];
    const dynBytes = new Uint8Array(500);
    let seed = 12345;
    for (let i = 0; i < 500; ++i) {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        dynBytes[i] = palette[(seed >>> 16) % palette.length];
    }
    dynBytes[499] |= 0x80;
    const dynVectors = [
        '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'
    ];
    dynVectors.forEach((b64, index) => {
        const parsed = parseWatched('tt2:1:4000:4000:' + b64, dynIds);
        equal(parsed.status, 'ok', 'dynamic vector ' + index + ' inflates');
        for (let i = 0; i < 4000; ++i)
            equal(getWatched(parsed, dynIds, dynIds[i]), ((dynBytes[i >> 3] >> (i & 7)) & 1) !== 0, 'dyn bit ' + i);
    });
}

// Anchor and length shifting when episodes are added or removed, plus damaged values never throw or overwrite.
function shiftingAndDamage() {
    const base = 'tt2934286:1:5:5:eJyTZwAAAEAAIA==';
    // Insert a special before ep 1: bits shift right by 1.
    const withSpecial = ['tt2934286:0:1', 'tt2934286:1:1', 'tt2934286:1:2', 'tt2934286:1:3', 'tt2934286:1:4', 'tt2934286:1:5', 'tt2934286:1:6'];
    const shiftedRight = parseWatched(base, withSpecial);
    equal(withSpecial.map(id => getWatched(shiftedRight, withSpecial, id)), [false, true, true, true, true, true, false],
        'inserting before anchor shifts bits right');
    // Core bounds both old and new indices by the shorter list.
    const trimmed = ['tt2934286:1:2', 'tt2934286:1:3', 'tt2934286:1:4', 'tt2934286:1:5'];
    const shiftedLeft = parseWatched(base, trimmed);
    equal(trimmed.map(id => getWatched(shiftedLeft, trimmed, id)), [true, true, true, false],
        'shifted index at the new length is out of range');
    // Modifying one episode changes only that episode and updates the anchor to the last watched video.
    // Written back after a special was added, every tick stays with its episode. Where episodes are gone, nothing is written.
    const grown = setWatched(base, withSpecial, 'tt2934286:1:6', true);
    equal([grown.split(':').slice(0, 4).join(':'), withSpecial.map(id => getWatched(parseWatched(grown, withSpecial), withSpecial, id))],
        ['tt2934286:1:6:7', [false, true, true, true, true, true, true]], 'an added special keeps every tick');
    equal(setWatched(base, trimmed, 'tt2934286:1:5', true), null, 'missing episodes are never written over');
    const exact = withSpecial.slice(1).concat(['tt2934286:1:7', 'tt2934286:1:8', 'tt2934286:1:9']);
    const marked = setWatched(base, exact, 'tt2934286:1:6', true);
    check(marked && marked.startsWith('tt2934286:1:6:6:'), 'marking ep 6 moves anchor to ep 6 at length 6');
    const reread = parseWatched(marked, exact);
    equal(exact.map(id => getWatched(reread, exact, id)), [true, true, true, true, true, true, false, false, false],
        'marking one episode changes only that one');
    const unmarked = setWatched(marked, exact, 'tt2934286:1:6', false);
    check(unmarked && unmarked.startsWith('tt2934286:1:5:5:'), 'unmarking last watched moves anchor back to ep 5');
    equal(exact.map(id => getWatched(parseWatched(unmarked, exact), exact, id)),
        [true, true, true, true, true, false, false, false, false], 'unmarking one episode changes only that one');

    // Damaged, truncated, bad-checksum, zip-bomb, oversized and missing-anchor bitfields are unreadable and never overwritten.
    const badInputs = [
        'not-a-bitfield',
        'tt1:1:1:abc:eJyTZwAAAEAAIA==',
        'tt1:1:1:1:!!!invalid!!!',
        'tt2934286:1:5:5:eJyTZwAAAEAAIQ==', // bad Adler-32
        'tt2934286:1:5:5:eJyTZw==',         // truncated
        'tt2934286:1:5:5:AAAA',             // invalid zlib header
        'tt2934286:1:5:5:eNrtwTEBAAAAwqD1T20ND6AAAAAAAAAAAAAAAAAAAAAAAAAAeDBOIAAB', // 20 KiB zip bomb > 16 KiB limit
        'tt2934286:1:5:5:' + 'A'.repeat(20000), // oversized base64 > 16 KiB limit
        'tt2934286:9:9:5:eJyTZwAAAEAAIA=='  // anchor episode missing from list
    ];
    badInputs.forEach((raw, idx) => {
        const parsed = parseWatched(raw, withSpecial);
        equal(parsed.status, 'unreadable', 'bad input ' + idx + ' is unreadable');
        equal(getWatched(parsed, withSpecial, 'tt2934286:1:1'), undefined, 'bad input ' + idx + ' returns unknown');
        equal(setWatched(raw, withSpecial, 'tt2934286:1:1', true), null, 'bad input ' + idx + ' is never overwritten');
    });

    // Video sorting matches stremio-core (season, episode, released).
    const unsorted = [
        { id: 's2e1', season: 2, episode: 1, released: '2025-02-01T00:00:00Z' },
        { id: 's1e2', season: 1, episode: 2, released: '2025-01-08T00:00:00Z' },
        { id: 's1e1', season: 1, episode: 1, released: '2025-01-01T00:00:00Z' }
    ];
    equal(sortedVideoIds(unsorted), ['s1e1', 's1e2', 's2e1'], 'videos sort by season, episode, released');
    // Qt's sort does not keep the order of equal entries; Stremio's does.
    const alike = Array.from({ length: 40 }, (_, i) => ({ id: 'v' + i, season: i % 3 ? 1 : 2, episode: 1 }));
    equal(sortedVideoIds(alike), alike.filter(v => v.season === 1).concat(alike.filter(v => v.season === 2)).map(v => v.id),
        'entries alike in season, episode and date keep the order of the list');
    // To Stremio an entry has both numbers or neither, and text is not a number. Those without come first, by date.
    const half = [{ id: 'a', season: 1, episode: 1 }, { id: 'b', season: 1, episode: 2 }, { id: 'x', season: 2, released: '2025-01-02T00:00:00Z' },
        { id: 'c', season: 2, episode: 1 }, { id: 'y', season: '1', episode: '1', released: '2025-01-01T00:00:00Z' }, { id: 'z', episode: 9 }];
    equal(sortedVideoIds(half), ['z', 'y', 'x', 'a', 'b', 'c'], 'half known numbers count as none');
}

// End-to-end provider contract: S2 reading/writing bitfield, preserving current progress, never overwriting damaged bitfield, and S7 lastWatched.
function providerBitfieldAndS7() {
    const seriesMeta = { id: 'tt2934286', type: 'series', name: 'Example Show', videos: [
        { id: 'tt2934286:1:6', season: 1, episode: 6, title: 'Six', released: '2025-06-01T00:00:00Z' },
        { id: 'tt2934286:1:1', season: 1, episode: 1, title: 'One', released: '2025-01-01T00:00:00Z' },
        { id: 'tt2934286:1:2', season: 1, episode: 2, title: 'Two', released: '2025-02-01T00:00:00Z' },
        { id: 'tt2934286:1:3', season: 1, episode: 3, title: 'Three', released: '2025-03-01T00:00:00Z' },
        { id: 'tt2934286:1:4', season: 1, episode: 4, title: 'Four', released: '2025-04-01T00:00:00Z' },
        { id: 'tt2934286:1:5', season: 1, episode: 5, title: 'Five', released: '2025-05-01T00:00:00Z' },
        { id: 'tt2934286:1:7', season: 1, episode: 7, title: 'Seven', released: '2025-07-01T00:00:00Z' }
    ] };
    const damagedMeta = { id: 'tt9001', type: 'series', name: 'Damaged Show', videos: [
        { id: 'tt9001:1:1', season: 1, episode: 1, title: 'One', released: '2025-01-01T00:00:00Z' },
        { id: 'tt9001:1:2', season: 1, episode: 2, title: 'Two', released: '2025-02-01T00:00:00Z' }
    ] };
    const show = JSON.stringify(['series', 'tt2934286']);
    const ep = (id, n) => JSON.stringify(['series', id + ':1:' + n, id]);
    const puts = [];
    let library = [
        { _id: 'tt2934286', name: 'Example Show', type: 'series', poster: null, posterShape: 'poster', removed: false, temp: false,
            _ctime: '2025-01-01T00:00:00Z', _mtime: '2025-05-10T00:00:00Z', behaviorHints: hints,
            state: Object.assign({}, blank, { video_id: 'tt2934286:1:6', timeOffset: 120000, duration: 2400000,
                lastWatched: '2025-05-15T00:00:00Z', watched: 'tt2934286:1:5:5:eJyTBwAAIAAg' }) },
        { _id: 'tt9001', name: 'Damaged Show', type: 'series', poster: null, posterShape: 'poster', removed: false, temp: false,
            _ctime: '2025-01-01T00:00:00Z', _mtime: '2025-05-10T00:00:00Z', behaviorHints: hints,
            state: Object.assign({}, blank, { video_id: 'tt9001:1:1', timeOffset: 60000, watched: 'tt9001:1:1:1:!!!corrupt!!!' }) }
    ];
    const host = {
        capabilities: { originGrants: true, httpMetadata: true, userState: true, reporting: true },
        emit: () => undefined,
        log: () => undefined,
        http: (url, request) => {
            if (url === addon + '/meta/series/tt2934286.json') return Promise.resolve(reply({ meta: seriesMeta }));
            if (url === addon + '/meta/series/tt9001.json') return Promise.resolve(reply({ meta: damagedMeta }));
            if (!url.startsWith(api)) return Promise.resolve(reply({}, 404));
            const method = url.slice(api.length), body = JSON.parse(request.body);
            if (method === 'addonCollectionGet')
                return Promise.resolve(reply({ result: { addons: [{ transportUrl: addon + '/manifest.json', manifest: manifest }] } }));
            if (method === 'datastoreGet')
                return Promise.resolve(reply({ result: body.all ? library : library.filter(entry => body.ids.includes(entry._id)) }));
            if (method === 'datastorePut') {
                const change = copy(body.changes[0]);
                puts.push(change);
                library = library.filter(entry => entry._id !== change._id).concat([change]);
                return Promise.resolve(reply({ result: { success: true } }));
            }
            return Promise.resolve(reply({ error: { code: 404, message: 'unknown' } }));
        }
    };
    const source = createSource({ account: { authKey: authKey, user: 'example-user', email: 'viewer@example.org' }, server: '',
        pendingAddons: [], mediaOrigins: [], artworkOrigins: [], skipped: [], approvedOrigins: [addon],
        addons: [{ url: addon + '/manifest.json', manifest: manifest }] }, host);
    return flush().then(() => source.episodes({ seriesId: show, limit: 10 }, host)).then(page => {
        const byId = new Map(page.items.map(entry => [JSON.parse(entry.id)[1], entry]));
        equal([byId.get('tt2934286:1:1').played, byId.get('tt2934286:1:5').played, byId.get('tt2934286:1:6').played,
            byId.get('tt2934286:1:7').played], [true, true, false, false], 'S2: episodes list reflects watched bitfield');
        // Mark ep 7 watched (not the current ep 6). Only the tick changes.
        return source.played({ itemId: ep('tt2934286', 7), value: true }, host);
    }).then(() => {
        const put = puts[puts.length - 1];
        equal([put.state.video_id, put.state.timeOffset, put.state.lastWatched],
            ['tt2934286:1:6', 120000, '2025-05-15T00:00:00Z'],
            'marking ep 7 preserves the current position and date');
        const ids = sortedVideoIds(seriesMeta.videos);
        const parsed = parseWatched(put.state.watched, ids);
        equal(ids.map(id => getWatched(parsed, ids, id)), [true, true, true, true, true, false, true],
            'S2: marking ep 7 changes only ep 7 in bitfield');
        // Mark ep 1 watched again (earlier release date 2025-01-01): S7 keeps newer lastWatched 2025-05-15.
        return source.played({ itemId: ep('tt2934286', 1), value: true }, host);
    }).then(() => {
        equal(puts[puts.length - 1].state.lastWatched, '2025-05-15T00:00:00Z', 'S7: earlier release date does not move lastWatched backward');
        // Unmark ep 7: only ep 7 becomes false, lastWatched stays put.
        return source.played({ itemId: ep('tt2934286', 7), value: false }, host);
    }).then(() => {
        const put = puts[puts.length - 1];
        const ids = sortedVideoIds(seriesMeta.videos);
        equal(ids.map(id => getWatched(parseWatched(put.state.watched, ids), ids, id)),
            [true, true, true, true, true, false, false], 'S2: unmarking ep 7 clears only ep 7');
        equal(put.state.lastWatched, '2025-05-15T00:00:00Z', 'S7: unmarking leaves lastWatched unchanged');
        // Marking current ep 6 watched sets ep 6 bit AND advances pointer to ep 7 with timeOffset 1.
        return source.played({ itemId: ep('tt2934286', 6), value: true }, host);
    }).then(() => {
        const put = puts[puts.length - 1];
        const ids = sortedVideoIds(seriesMeta.videos);
        equal([put.state.video_id, put.state.timeOffset], ['tt2934286:1:7', 1], 'marking current ep 6 advances to ep 7');
        equal(ids.map(id => getWatched(parseWatched(put.state.watched, ids), ids, id)),
            [true, true, true, true, true, true, false], 'marking current ep 6 sets ep 6 bit in watched');
        // Damaged bitfield: reading returns unknown without error, and marking another episode refuses to overwrite it.
        return source.episodes({ seriesId: JSON.stringify(['series', 'tt9001']), limit: 10 }, host);
    }).then(page => {
        equal([page.items[0].played, page.items[1].played], [undefined, undefined], 'damaged bitfield reads as unknown');
        const writes = puts.length;
        return rejects(() => source.played({ itemId: ep('tt9001', 2), value: true }, host), 'invalid_request')
            .then(() => equal(puts.length, writes, 'damaged bitfield is never overwritten'));
    });
}

export function runWatchedContract() {
    stremioPublicVectors();
    zlibAllCompressionLevels();
    shiftingAndDamage();
    return providerBitfieldAndS7();
}
