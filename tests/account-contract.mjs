// SPDX-License-Identifier: 0BSD
// Stremio account mode against a scripted api.strem.io and add-ons. No live account is contacted.
import { createSource } from '../logic/provider.mjs';
import * as real from './addon-manifests.mjs';

const api = 'https://api.strem.io/api/';
const email = 'viewer@example.org', password = 'correct horse battery staple', authKey = 'account-session-key';
const cinemeta = 'https://cinemeta.example', streams = 'https://streams.example', catalogues = 'https://catalogues.example';
const companion = 'https://cinemeta-catalogs.example', media = 'https://media.example', fresh = 'https://new.example';
const streamsUrl = streams + '/private-token/manifest.json', cataloguesUrl = catalogues + '/manifest.json?key=private-query';
const libraryId = 'library', server = 'http://127.0.0.1:11470';
const film = JSON.stringify(['movie', 'tt001']), show = JSON.stringify(['series', 'tt002']);

const cinemetaManifest = { id: 'com.linvo.cinemeta', name: 'Cinemeta', version: '3.0.0', resources: ['catalog', 'meta'],
    types: ['movie', 'series'], idPrefixes: ['tt'], logo: 'https://cinemeta.example/logo.png', catalogs: [
        { type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'genre', options: ['Drama', 'Comedy'] }, { name: 'search' }, { name: 'skip' }] },
        { type: 'series', id: 'top', name: 'Popular', extra: [{ name: 'skip' }] },
        { type: 'movie', id: 'year', name: 'By year', extra: [{ name: 'genre', isRequired: true, options: ['2020'] }] }] };
const streamManifest = { id: 'example.streams', name: 'Streams', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'],
    idPrefixes: ['tt'], catalogs: [] };
const keyedManifest = { id: 'example.keyed', name: 'Keyed', version: '1.0.0', resources: ['catalog'], types: ['movie', 'series'],
    catalogs: [{ type: 'movie', id: 'top', name: 'Popular' }, { type: 'series', id: 'shows', name: 'New Shows' }] };
const collection = [
    { transportUrl: cinemeta + '/manifest.json', manifest: cinemetaManifest, flags: { official: true, protected: true } },
    { transportUrl: 'http://127.0.0.1:11470/local-addon/manifest.json', manifest: { id: 'org.stremio.local', name: 'Local Files',
        resources: ['catalog', 'meta', 'stream'], types: ['movie', 'other'], catalogs: [] }, flags: { official: true, protected: false } },
    { transportUrl: streamsUrl, manifest: streamManifest, flags: { official: false, protected: false } },
    { transportUrl: 'https://opensubtitles.example/stremio/v1', manifest: { id: 'org.stremio.opensubtitles', name: 'OpenSubtitles',
        version: '1.0.0', resources: ['subtitles'], types: ['movie', 'series'], catalogs: [] } },
    { transportUrl: 'http://public.example/manifest.json', manifest: streamManifest },
    { transportUrl: cataloguesUrl, manifest: keyedManifest },
    { transportUrl: 'https://addons.example/manifest.json', manifest: { id: 'addon.catalogs', name: 'Add-on catalogs',
        resources: ['addon_catalog'], types: ['other'], catalogs: [] } },
    { transportUrl: streamsUrl, manifest: streamManifest }
];
const state = (values) => Object.assign({ lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0,
    flaggedWatched: 0, duration: 0, video_id: null, watched: null, noNotif: false }, values);
const hints = { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false };
const library = [
    { _id: 'tt001', name: 'Beta Film', type: 'movie', poster: 'https://images.example/beta.jpg', posterShape: 'poster', removed: false,
        temp: false, _ctime: '2026-01-02T00:00:00Z', _mtime: '2026-03-01T00:00:00Z', behaviorHints: hints, state: state({
            lastWatched: '2026-03-01T00:00:00Z', timeWatched: 600000, timeOffset: 600000, overallTimeWatched: 600000,
            duration: 6000000, video_id: 'tt001' }) },
    { _id: 'tt002', name: 'alpha Series', type: 'series', poster: 'https://images.example/alpha.jpg', posterShape: 'poster',
        removed: false, temp: false, _ctime: '2026-01-03T00:00:00Z', _mtime: '2026-03-05T00:00:00Z', behaviorHints: hints, state: state({
            lastWatched: '2026-03-05T00:00:00Z', timeWatched: 100000, timeOffset: 120000, overallTimeWatched: 900000,
            timesWatched: 1, duration: 2400000, video_id: 'tt002:1:2', watched: 'tt002:1:2:1:eJxjBAAAAgAC' }) },
    { _id: 'tt003', name: 'Gamma Film', type: 'movie', poster: null, posterShape: 'poster', removed: false, temp: false,
        _ctime: '2026-01-01T00:00:00Z', _mtime: '2026-01-01T00:00:00Z', behaviorHints: hints, state: { timesWatched: 2, flaggedWatched: 1 } },
    { _id: 'tt004', name: 'Removed Film', type: 'movie', poster: null, posterShape: 'poster', removed: true, temp: false,
        _ctime: '2026-01-04T00:00:00Z', _mtime: '2026-03-09T00:00:00Z', behaviorHints: hints, state: state({
            lastWatched: '2026-03-09T00:00:00Z', timeOffset: 50000 }) },
    { _id: 'tt005', name: 'Temporary Film', type: 'movie', poster: null, posterShape: 'poster', removed: true, temp: true,
        _ctime: '2026-01-05T00:00:00Z', _mtime: '2026-03-07T00:00:00Z', behaviorHints: hints, state: state({
            lastWatched: '2026-03-07T00:00:00Z', timeOffset: 30000, duration: 900000 }) },
    { _id: '..', name: 'Malformed', type: 'movie', removed: false, temp: false, state: state({}) },
    null
];
const metas = {
    tt001: { id: 'tt001', type: 'movie', name: 'Beta Film', poster: 'https://images.example/beta.jpg', runtime: '100 min' },
    tt002: { id: 'tt002', type: 'series', name: 'alpha Series', poster: 'https://images.example/alpha.jpg', videos: [
        { id: 'tt002:1:2', season: 1, episode: 2, title: 'Second', thumbnail: 'https://episodes.example/tt002/1/2.jpg' },
        { id: 'tt002:1:3', season: 1, episode: 3, title: 'Third' }] },
    tt003: { id: 'tt003', type: 'movie', name: 'Gamma Film' },
    tt009: { id: 'tt009', type: 'movie', name: 'Unsaved Film', poster: 'https://images.example/unsaved.jpg', runtime: '90 min' }
};

function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('account contract: ' + message + ': ' + JSON.stringify(actual));
}
function check(value, message) { if (!value) throw new Error('account contract: ' + message); }
function rejects(operation, code) {
    return Promise.resolve().then(operation).then(() => { throw new Error('account contract: expected ' + code); },
        error => equal(error.message, code, 'error code ' + code));
}
function sequence(values, run) { return values.reduce((result, value) => result.then(() => run(value)), Promise.resolve()); }
function ticks(count) {
    let chain = Promise.resolve();
    for (let index = 0; index < count; ++index) chain = chain.then(() => undefined);
    return chain;
}
function flush() { return ticks(50); }
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function reply(data, status) { return { status: status || 200, headers: { date: new Date(Date.now()).toUTCString() }, body: JSON.stringify(data) }; }
function nodes(value) {
    let count = 1;
    if (Array.isArray(value)) value.forEach(entry => { count += nodes(entry); });
    else if (value && typeof value === 'object') Object.keys(value).forEach(name => { count += nodes(value[name]); });
    return count;
}
function fixture() {
    const f = { requests: [], events: [], logs: [], puts: [], logouts: [], collection: copy(collection), library: copy(library),
        session: authKey, catalogMetas: [{ id: 'tt001', name: 'Beta Film', poster: 'https://images.example/beta.jpg',
            background: 'https://art.example/beta.jpg' }, { id: 'tt006', name: 'Plain Film', poster: 'http://insecure.example/p.jpg' }] };
    function account(method, body) {
        if (method === 'login') {
            equal([body.type, body.facebook, body.email], ['Login', false, email], 'login request shape');
            return body.password === password ? reply({ result: { authKey: authKey, user: { _id: 'user-1', email: email } } })
                : reply({ error: { code: 3, message: 'Wrong passphrase', wrongPass: true } });
        }
        if (body.authKey !== f.session) return reply({ error: { code: 1, message: 'Session does not exist' } });
        if (method === 'addonCollectionGet') {
            equal([body.type, body.update], ['AddonCollectionGet', true], 'collection request shape');
            return reply({ result: { addons: f.collection, lastModified: '2026-03-01T00:00:00Z' } });
        }
        if (method === 'datastoreGet') {
            if (body.all) {
                equal([body.collection, body.ids, body.all], ['libraryItem', [], true], 'library request shape');
                return reply({ result: f.library });
            }
            equal([body.collection, body.ids.length, body.all], ['libraryItem', 1, false], 'library item request shape');
            return reply({ result: f.library.filter(entry => entry && entry._id === body.ids[0]) });
        }
        if (method === 'datastorePut') {
            equal([body.collection, body.changes.length], ['libraryItem', 1], 'library write shape');
            f.puts.push(body);
            const index = f.library.findIndex(entry => entry && entry._id === body.changes[0]._id);
            f.library.splice(index < 0 ? f.library.length : index, index < 0 ? 0 : 1, copy(body.changes[0]));
            return reply({ result: { success: true } });
        }
        if (method === 'logout') {
            f.logouts.push(body);
            return reply({ result: { success: true } });
        }
        return reply({ error: { code: 404, message: 'unknown method' } });
    }
    f.host = {
        capabilities: { originGrants: true, httpMetadata: true, search: true, downloads: true, userState: true, reporting: true },
        emit: (type, payload) => f.events.push({ type: type, payload: copy(payload) }),
        log: (level, message, fields) => f.logs.push({ level: level, message: message, fields: fields }),
        http: (url, request) => {
            f.requests.push({ url: url, request: request || {} });
            if (url.startsWith(api)) {
                equal([request.method, request.headers['Content-Type']], ['POST', 'application/json'], 'API requests are JSON posts');
                return Promise.resolve(account(url.slice(api.length), JSON.parse(request.body)));
            }
            if (request && request.method === 'HEAD') return Promise.resolve({ status: 200, body: '', headers: {
                'content-type': 'video/mp4', 'content-length': '1234' } });
            if (url === cinemeta + '/catalog/movie/top.json')
                return Promise.resolve({ status: 307, body: '', location: companion + '/top/catalog/movie/top.json' });
            if (url.startsWith(companion)) return Promise.resolve(reply({ metas: f.catalogMetas }));
            if (url === server + '/settings') return Promise.resolve(reply({ values: { serverVersion: '4.20.8' } }));
            if (url.startsWith(cinemeta + '/catalog/series/')) return Promise.resolve(reply({ metas: [metas.tt002] }));
            const metaMatch = /^https:\/\/cinemeta\.example\/meta\/(movie|series)\/(tt\d+)\.json$/.exec(url);
            if (metaMatch) return Promise.resolve(metas[metaMatch[2]] ? reply({ meta: metas[metaMatch[2]] }) : reply({}, 404));
            if (url.startsWith(streams + '/private-token/stream/')) return Promise.resolve(reply({ streams: [
                { name: 'Media host', url: media + '/film.mp4' }, { name: 'Add-on host', url: streams + '/direct/film.mp4' }] }));
            if (url.startsWith(catalogues)) {
                check(/\.json\?key=private-query$/.test(url), 'account transport query follows the resource path');
                return Promise.resolve(reply({ metas: [{ id: 'tt007', name: 'Keyed Film' }] }));
            }
            return Promise.resolve(reply({}, 404));
        }
    };
    return f;
}
// What the test collection's unusable add-ons are skipped for, in account order: names and codes, never URLs.
const skippedAddons = [{ name: 'Local Files', reason: 'local_files', streams: true },
    { name: 'OpenSubtitles', reason: 'legacy_addon', streams: false }, { name: 'Streams', reason: 'https_required', streams: true },
    { name: 'Add-on catalogs', reason: 'unsupported_addon_resources', streams: false }, { name: 'Streams', reason: 'duplicate_addon', streams: true }];
const signedIn = { account: { authKey: authKey, user: 'user-1', email: email }, server: '', pendingAddons: [], mediaOrigins: [],
    artworkOrigins: [], skipped: skippedAddons, approvedOrigins: [cinemeta, streams, catalogues, companion], addons: [
        { url: cinemeta + '/manifest.json', manifest: cinemetaManifest }, { url: streamsUrl, manifest: streamManifest },
        { url: cataloguesUrl, manifest: keyedManifest }] };
function live(f, changes) {
    const source = createSource(Object.assign(copy(signedIn), changes || {}), f.host);
    return flush().then(() => source);
}
function secretsAbsent(f, message) {
    const logs = JSON.stringify(f.logs);
    [password, authKey, email, 'private-token', 'private-query'].forEach(secret => check(logs.indexOf(secret) < 0, message + ' (logs)'));
    check(JSON.stringify(f.events).indexOf(password) < 0, message + ' (configuration)');
}

function signIn() {
    const f = fixture();
    const again = createSource({ setupContext: { accountId: 'a', serverId: '', serverName: '', serverOrigin: '', purpose: 'reconnect' },
        setupAccount: copy(signedIn) }, f.host);
    equal(again.configuration({}), { mode: 'setup' }, 'a reconnect draft shows QML nothing of the saved account');
    const source = createSource({ setupContext: { accountId: '', serverId: '', serverName: '', serverOrigin: '', purpose: 'addProfile' } }, f.host);
    return rejects(() => source.signIn({ email: email, password: 'wrong' }, f.host), 'wrong_credentials').then(() => {
        equal(f.events.length, 0, 'a refused sign-in persists nothing');
        return rejects(() => source.signIn({ email: '  ', password: password }, f.host), 'credentials_required');
    }).then(() => rejects(() => source.finishSignIn({}, f.host), 'sign_in_required'))
        .then(() => source.signIn({ email: ' ' + email + ' ', password: password }, f.host)).then(result => {
            equal(result, { origins: [cinemeta, streams, catalogues], addons: 3, skipped: 5 },
                'usable add-on hosts in account order; local, legacy, plain-HTTP, unsupported and duplicate add-ons skipped');
            equal(f.events.length, 0, 'nothing is persisted before sign-in finishes');
            return source.inspectAccount({}, f.host);
        }).then(result => {
            equal(result.origins, [companion], 'companion catalogue host found without contacting it');
            check(!f.requests.some(entry => entry.url.startsWith(companion)), 'companion host not contacted before its grant');
            check(f.requests.some(entry => entry.url === catalogues + '/catalog/movie/top.json?key=private-query'), 'query-string add-on probed');
            return source.finishSignIn({}, f.host);
        }).then(result => {
            equal(result, { account: 'stremio:user-1', label: 'Stremio', detail: email + ' · 3 add-ons (5 skipped)' },
                'login result carries no credential or configuration');
            const saved = f.events.filter(event => event.type === 'configuration');
            equal(saved.length, 1, 'one private configuration write');
            const configuration = saved[0].payload;
            equal(configuration.account, { authKey: authKey, user: 'user-1', email: email }, 'only the session key and email are kept');
            equal(configuration.addons.map(addon => addon.url), [cinemeta + '/manifest.json', streamsUrl, cataloguesUrl],
                'account order with the transport query kept');
            equal(configuration.approvedOrigins, [cinemeta, streams, catalogues, companion], 'add-on and companion hosts trusted');
            equal(configuration.mediaOrigins, [], 'no media host is trusted by signing in');
            equal(configuration.skipped, skippedAddons, 'each skipped add-on is kept with its reason');
            equal(f.logs.filter(entry => entry.message === 'Stremio add-on skipped').map(entry => entry.fields),
                skippedAddons.map(entry => ({ addon: entry.name, code: entry.reason })), 'skipped add-ons logged by name and code');
            equal(configuration.addons[0].manifest, { id: 'com.linvo.cinemeta', name: 'Cinemeta', types: ['movie', 'series'],
                resources: ['catalog', 'meta'], catalogs: [{ type: 'movie', id: 'top', name: 'Popular', extraSupported: ['genre', 'search', 'skip'] },
                    { type: 'series', id: 'top', name: 'Popular', extraSupported: ['skip'] }], idPrefixes: ['tt'] },
            'persisted manifests keep only what requests use');
            equal(Object.keys(source.describe().capabilities).sort(), ['downloads', 'httpMetadata', 'originGrants', 'reporting',
                'search', 'userState'], 'account offers user state and reporting');
            const shown = JSON.stringify(source.configuration());
            [authKey, password, 'private-token', 'private-query'].forEach(secret => check(shown.indexOf(secret) < 0, 'account screen gets no secrets'));
            secretsAbsent(f, 'password, session key and add-on keys stay out of logs');
        });
}

// A stalled add-on must not run sign-in past Spool's operation deadline, and a redirect must not
// get a private-network host granted unasked.
function inspectionBounds() {
    const f = fixture(), http = f.host.http;
    let budget = 0;
    f.collection = [collection[0], collection[5], { transportUrl: 'https://slow.example/manifest.json',
        manifest: Object.assign({}, keyedManifest, { id: 'slow', name: 'Slow' }) }, { transportUrl: 'https://lan.example/manifest.json',
        manifest: Object.assign({}, keyedManifest, { id: 'lan', name: 'LAN' }) }];
    f.host.http = (url, request) => {
        if (url.startsWith('https://slow.example/')) return new Promise(() => undefined);
        if (url.startsWith(catalogues + '/catalog/')) return Promise.resolve({ status: 302, body: '', location: 'http://192.168.1.20:8080/top.json' });
        // HTTPS does not make a local-network host one to grant unasked.
        if (url.startsWith('https://lan.example/catalog/')) return Promise.resolve({ status: 302, body: '', location: 'https://192.168.1.20/top.json' });
        return http(url, request);
    };
    f.host.delay = milliseconds => {
        budget = milliseconds;
        return ticks(200);
    };
    const source = createSource({}, f.host);
    return source.signIn({ email: email, password: password }, f.host)
        .then(() => Promise.race([source.inspectAccount({}, f.host), ticks(2000).then(() => 'stalled')])).then(result => {
            equal(result.origins, [companion], 'companion hosts found in time; private-network redirects left for consent');
            check(budget > 0 && budget < 15000, 'inspection ends inside the operation deadline');
            return source.finishSignIn({}, f.host);
        }).then(() => {
            const configuration = f.events.find(event => event.type === 'configuration').payload;
            check(configuration.approvedOrigins.indexOf('http://192.168.1.20:8080') < 0, 'private-network host not trusted');
            check(configuration.approvedOrigins.indexOf('https://192.168.1.20') < 0, 'private-network HTTPS host not trusted');
        });
}

function addonBounds() {
    const f = fixture();
    const options = Array.from({ length: 40 }, (_, index) => 'Genre ' + index);
    f.collection = Array.from({ length: 34 }, (_, index) => ({ transportUrl: 'https://addon' + index + '.example/manifest.json',
        manifest: { id: 'bulk.' + index, name: 'Bulk ' + index, description: 'x'.repeat(500), resources: ['catalog', 'meta'], types: ['movie'],
            catalogs: Array.from({ length: 30 }, (_, catalog) => ({ type: 'movie', id: 'c' + catalog, name: 'Catalogue ' + catalog,
                extra: [{ name: 'genre', options: options }, { name: 'skip' }] })) } }));
    const source = createSource({}, f.host);
    return source.signIn({ email: email, password: password }, f.host).then(result => {
        equal([result.addons, result.skipped], [32, 2], 'at most 32 account add-ons');
        return source.finishSignIn({}, f.host);
    }).then(() => {
        const configuration = f.events.find(event => event.type === 'configuration').payload;
        check(nodes(configuration) < 5000 && JSON.stringify(configuration).length * 2 < 256 * 1024,
            'configuration stays within Spool event bounds');
        equal(configuration.addons.reduce((total, addon) => total + addon.manifest.catalogs.length, 0), 96, 'catalogue bound');
    });
}

function refreshAndPermissions() {
    const f = fixture();
    let source, rows;
    return live(f).then(value => {
        source = value;
        rows = source.libraries({}).items.map(entry => entry.id);
        equal(f.requests.filter(entry => entry.url === api + 'addonCollectionGet').length, 1, 'collection refreshed on start');
        equal(f.events.length, 0, 'unchanged collection writes nothing');
        equal([source.configuration().skipped, source.configuration().skippedAddons], [5, skippedAddons.map(entry =>
            ({ name: entry.name, reason: entry.reason }))], 'the account screen names each skipped add-on and why');
        f.collection = [collection[0], collection[5], { transportUrl: fresh + '/manifest.json', manifest: Object.assign({}, streamManifest,
            { id: 'fresh', name: 'Fresh' }) }];
        return source.refreshAccount({}, f.host);
    }).then(summary => {
        equal(summary.addons.map(addon => addon.name), ['Cinemeta', 'Keyed'], 'removed add-on dropped');
        equal(summary.pending, [{ name: 'Fresh', origin: fresh }], 'add-on on an ungranted host waits');
        equal(source.libraries({}).items.map(entry => entry.id), rows, 'Home rows keep their IDs when an earlier add-on goes');
        const saved = f.events.filter(event => event.type === 'configuration');
        equal(saved.length, 1, 'changed collection written once');
        equal(saved[0].payload.addons.map(addon => addon.url), [cinemeta + '/manifest.json', cataloguesUrl], 'only usable add-ons active');
        return source.refreshAccount({}, f.host);
    }).then(() => {
        equal(f.events.filter(event => event.type === 'configuration').length, 1, 'repeated refresh is quiet');
        return rejects(() => source.approveOrigin({ origin: 'https://elsewhere.example', purpose: 'connection' }), 'invalid_origin');
    }).then(() => {
        source.approveOrigin({ origin: fresh, purpose: 'connection' });
        return source.refreshAccount({}, f.host);
    }).then(summary => {
        equal([summary.addons.map(addon => addon.name), summary.pending], [['Cinemeta', 'Keyed', 'Fresh'], []], 'granted add-on joins in order');
        f.session = 'expired';
        return rejects(() => source.refreshAccount({}, f.host), 'http_401');
    }).then(() => rejects(() => source.browse({ parentId: libraryId, limit: 10 }, f.host), 'http_401')).then(() => {
        f.session = authKey;
        return source.signOut({}, f.host);
    }).then(() => {
        equal(f.logouts, [{ type: 'Logout', authKey: authKey }], 'sign-out ends the Stremio session');
        secretsAbsent(f, 'refresh keeps secrets out of logs');
    });
}

function libraryAndResume() {
    const f = fixture();
    let source;
    const page = (args) => source.browse(Object.assign({ parentId: libraryId, limit: 10 }, args), f.host)
        .then(result => result.items.map(entry => JSON.parse(entry.id)[1]));
    return live(f).then(value => {
        source = value;
        const libraries = source.libraries({}).items;
        equal(libraries[0], { id: libraryId, title: 'Stremio' }, 'one Stremio library first');
        equal(libraries.slice(1).map(entry => [entry.title, entry.collectionType, entry.placement]), [
            ['Popular movies · Cinemeta', 'movies', 'home'], ['Popular series', 'tvshows', 'home'],
            ['Popular movies · Keyed', 'movies', 'home'], ['New Shows', 'tvshows', 'home']], 'catalogues are titled Home rows');
        return page({ sortBy: 'SortName', sortOrder: 'Ascending' });
    }).then(ids => {
        equal(ids, ['tt002', 'tt001', 'tt003'], 'saved items only, by name');
        return page({ sortBy: 'DatePlayed', sortOrder: 'Descending' });
    }).then(ids => {
        equal(ids, ['tt002', 'tt001', 'tt003'], 'last watched first');
        return page({ sortBy: 'DateCreated', sortOrder: 'Ascending' });
    }).then(ids => {
        equal(ids, ['tt003', 'tt001', 'tt002'], 'date added');
        return page({ filters: { includeItemTypes: ['Movie'], filters: ['IsResumable'] } });
    }).then(ids => {
        equal(ids, ['tt001'], 'type and progress filters');
        return source.browse({ parentId: libraryId, limit: 1, sortBy: 'SortName', sortOrder: 'Ascending' }, f.host);
    }).then(result => {
        equal([result.items.length, result.cursor, result.exhausted], [1, '1', false], 'library pages');
        return source.browse({ parentId: libraryId, limit: 10, filters: { includeItemTypes: ['Movie'] }, sortBy: 'SortName' }, f.host);
    }).then(result => {
        equal(result.items[0], { id: film, title: 'Beta Film', type: 'Movie', favorite: true, posterTag: 'https://images.example/beta.jpg',
            runtimeTicks: 60000000000, datePlayed: '2026-03-01T00:00:00Z', dateCreated: '2026-01-02T00:00:00Z', played: false,
            playCount: 0, resumeTicks: 6000000000 }, 'library entry with progress in ticks');
        equal([result.items[1].played, result.items[1].playCount], [true, 2], 'watched count');
        equal(f.requests.filter(entry => entry.url === api + 'datastoreGet').length, 1, 'library read is cached briefly');
        return source.filterOptions({ parentId: libraryId }, f.host);
    }).then(options => {
        equal(options, { itemTypes: [{ label: 'Movies', value: 'Movie' }, { label: 'Series', value: 'Series' }],
            supported: ['includeItemTypes', 'filters:IsPlayed', 'filters:IsUnplayed', 'filters:IsResumable'] }, 'declared filters');
        return rejects(() => source.filterOptions({ parentId: source.libraries({}).items[1].id }, f.host), 'unsupported_operation');
    }).then(() => source.resume({ limit: 10 }, f.host)).then(result => {
        equal(result.items.map(entry => entry.id), [JSON.stringify(['movie', 'tt005']), JSON.stringify(['series', 'tt002:1:2', 'tt002']), film],
            'Continue Watching: in progress, temporary included, newest first');
        equal(result.items[1], { id: JSON.stringify(['series', 'tt002:1:2', 'tt002']), title: 'Episode 2', type: 'Episode', seriesId: show,
            seriesName: 'alpha Series', season: 1, episode: 2, seasonId: JSON.stringify([show, '1']),
            seriesPosterTag: 'https://images.example/alpha.jpg', posterTag: 'https://images.example/alpha.jpg', resumeTicks: 1200000000,
            runtimeTicks: 24000000000, datePlayed: '2026-03-05T00:00:00Z' }, 'series resume is its episode');
        return source.latest({ parentId: libraryId, limit: 120 }, f.host);
    }).then(result => {
        equal([result.items.map(entry => JSON.parse(entry.id)[1]), result.exhausted], [['tt002', 'tt001', 'tt003'], true], 'recently added');
        return source.latest({ parentId: source.libraries({}).items[2].id, limit: 20 }, f.host);
    }).then(result => {
        equal(result.items.map(entry => entry.title), ['alpha Series'], 'catalogue Home row is its first page');
        return source.details({ itemId: show }, f.host);
    }).then(result => {
        equal([result.item.favorite, result.item.played, result.item.resumeTicks], [true, undefined, undefined], 'series state stays series-level');
        return source.details({ itemId: JSON.stringify(['series', 'tt002:1:2', 'tt002']) }, f.host);
    }).then(result => {
        equal([result.item.title, result.item.resumeTicks], ['Second', 1200000000], 'episode details carry its position');
        return source.resume({ limit: 10 }, f.host);
    }).then(result => {
        equal(result.items[1].thumbTag, 'https://episodes.example/tt002/1/2.jpg', 'loaded metadata enriches Continue Watching');
    });
}

function progressWrites() {
    const f = fixture();
    const realNow = Date.now, start = realNow();
    let now = start, source;
    Date.now = () => now;
    const last = () => f.puts[f.puts.length - 1].changes[0];
    const episode = JSON.stringify(['series', 'tt002:1:3', 'tt002']);
    return live(f).then(value => {
        source = value;
        return source.report({ event: 'start', itemId: film, positionTicks: '6500000000' }, f.host);
    }).then(() => {
        equal(f.puts.length, 1, 'start writes');
        equal(f.puts[0].authKey, authKey, 'writes use the session');
        const item = last();
        equal([item._id, item.state.timeOffset, item.state.timeWatched, item.state.video_id, item.removed, item.behaviorHints],
            ['tt001', 650000, 600000, 'tt001', false, hints], 'position written on the whole item');
        check(item._mtime !== library[0]._mtime && item.state.lastWatched !== library[0].state.lastWatched, 'write times updated');
        now += 5000;
        return source.report({ event: 'progress', itemId: film, positionTicks: '6550000000' }, f.host);
    }).then(() => {
        equal(f.puts.length, 1, 'frequent progress is throttled');
        now += 61000;
        return source.report({ event: 'progress', itemId: film, positionTicks: '7000000000' }, f.host);
    }).then(() => {
        equal([last().state.timeOffset, last().state.timeWatched, last().state.overallTimeWatched], [700000, 650000, 650000],
            'watch time grows by played time');
        return source.report({ event: 'stop', itemId: film, positionTicks: '55000000000' }, f.host);
    }).then(() => {
        equal(last().state.timeOffset, 0, 'stopping in the credits clears the position');
        return source.played({ itemId: film, value: true }, f.host);
    }).then(() => {
        equal([last().state.timesWatched, last().state.flaggedWatched, last().state.timeOffset], [1, 1, 0], 'marked watched');
        return source.report({ event: 'start', itemId: episode, deviceAt: now, positionTicks: '100000000' }, f.host);
    }).then(() => {
        const item = last();
        equal([item._id, item.state.video_id, item.state.timeWatched, item.state.overallTimeWatched, item.state.timeOffset,
            item.state.watched], ['tt002', 'tt002:1:3', 0, 1000000, 10000, 'tt002:1:2:1:eJxjBAAAAgAC'], 'next episode recorded on its series');
        const writes = f.puts.length;
        return source.played({ itemId: JSON.stringify(['series', 'tt002:1:2', 'tt002']), value: true }, f.host)
            .then(() => equal([f.puts.length, last().state.video_id, last().state.timeOffset], [writes + 1, 'tt002:1:3', 10000],
                'marking another episode writes its bit in watched without clobbering the current episode'));
    }).then(() => source.played({ itemId: episode, value: true }, f.host)).then(() => {
        equal([last().state.video_id, last().state.flaggedWatched, last().state.timeOffset], ['tt002:1:3', 1, 0], 'current episode marked watched');
        return source.report({ event: 'start', itemId: JSON.stringify(['movie', 'tt009']), positionTicks: '0' }, f.host);
    }).then(() => {
        const item = last();
        equal([item._id, item.name, item.type, item.poster, item.removed, item.temp, item.state.duration],
            ['tt009', 'Unsaved Film', 'movie', 'https://images.example/unsaved.jpg', true, true, 5400000],
            'an unsaved title joins as temporary, like Stremio playback');
        return source.progress({ itemId: JSON.stringify(['movie', 'tt005']), positionTicks: '0' }, f.host);
    }).then(() => {
        equal([last()._id, last().state.timeOffset], ['tt005', 0], 'clear progress');
        return source.favorite({ itemId: JSON.stringify(['movie', 'tt003']), value: false }, f.host);
    }).then(() => {
        equal([last()._id, last().removed, last().temp], ['tt003', true, false], 'unfavourite removes from the library');
        equal(Object.keys(last().state).sort(), Object.keys(state({})).sort(), 'a whole item replaces a partial state without losing fields');
        return source.favorite({ itemId: JSON.stringify(['movie', 'tt009']), value: true }, f.host);
    }).then(() => {
        equal([last()._id, last().removed, last().temp], ['tt009', false, false], 'favourite saves to the library');
        check(f.events.some(event => event.type === 'changed' && event.payload.itemId === JSON.stringify(['movie', 'tt009'])), 'change announced');
        const writes = f.puts.length, events = f.events.length;
        return source.favorite({ itemId: JSON.stringify(['movie', 'tt009']), value: true }, f.host)
            .then(() => equal([f.puts.length, f.events.length], [writes, events], 'unchanged state is not rewritten or announced'));
    }).then(() => source.browse({ parentId: libraryId, limit: 10, sortBy: 'SortName' }, f.host)).then(result => {
        equal(result.items.map(entry => JSON.parse(entry.id)[1]), ['tt002', 'tt001', 'tt009'], 'library reflects writes');
        return rejects(() => source.played({ itemId: JSON.stringify([show, '1']), value: true }, f.host), 'invalid_item_id');
    }).then(() => rejects(() => source.report({ event: 'progress', itemId: film, positionTicks: '-1' }, f.host), 'invalid_position'))
        .then(() => { Date.now = realNow; }, error => { Date.now = realNow; throw error; });
}

// datastorePut replaces whole items, so each write starts from the entry as the server holds it.
function writesReadServer() {
    const f = fixture();
    const last = () => f.puts[f.puts.length - 1].changes[0];
    const entry = id => f.library.find(value => value && value._id === id);
    let source;
    return live(f).then(value => {
        source = value;
        return source.browse({ parentId: libraryId, limit: 10 }, f.host);
    }).then(() => {
        // Another Stremio client changes and adds entries after Spool cached the library.
        entry('tt001').state.timesWatched = 3;
        f.library.push({ _id: 'tt009', name: 'Unsaved Film', type: 'movie', poster: null, posterShape: 'poster', removed: false,
            temp: false, _ctime: '2026-12-01T00:00:00Z', _mtime: '2026-12-01T00:00:00Z', behaviorHints: hints, state: state({ timesWatched: 1 }) });
        return source.report({ event: 'start', itemId: film, positionTicks: '6500000000' }, f.host);
    }).then(() => {
        equal([last()._id, last().state.timesWatched], ['tt001', 3], "a write keeps another client's newer change");
        return source.report({ event: 'start', itemId: JSON.stringify(['movie', 'tt009']), positionTicks: '0' }, f.host);
    }).then(() => {
        equal([last()._id, last().removed, last().temp, last().state.timesWatched], ['tt009', false, false, 1],
            'an entry missing from the cached library is updated, not replaced by a blank one');
        entry('tt003').name = null;
        const writes = f.puts.length;
        return rejects(() => source.played({ itemId: JSON.stringify(['movie', 'tt003']), value: true }, f.host), 'invalid_request')
            .then(() => rejects(() => source.report({ event: 'start', itemId: JSON.stringify(['movie', 'tt003']), positionTicks: '0' }, f.host),
                'invalid_request'))
            .then(() => equal(f.puts.length, writes, 'an entry Spool cannot read is never overwritten'));
    });
}

function consentAndArtwork() {
    const f = fixture();
    let source, ids;
    return live(f).then(value => {
        source = value;
        return source.streams({ itemId: film }, f.host);
    }).then(result => {
        ids = result.items.map(row => row.id);
        return source.resolve({ itemId: film, stream: ids[0] }, f.host);
    }).then(result => {
        equal(result.pick ? [result.pick.kind, result.pick.origin] : result.url, ['consent', media], 'new media host still needs consent');
        return source.resolve({ itemId: film, stream: ids[1] }, f.host);
    }).then(result => {
        equal(result.pick ? [result.pick.kind, result.pick.origin] : result.url, ['consent', streams], 'a trusted add-on host is not a trusted media host');
        check(!f.requests.some(entry => entry.request.method === 'HEAD'), 'no media contact before consent');
        source.approveOrigin({ origin: streams });
        equal(f.events.filter(event => event.type === 'configuration').pop().payload.mediaOrigins, [streams], 'consent persisted');
        return source.resolve({ itemId: film, stream: ids[1] }, f.host);
    }).then(result => {
        equal(result.url, streams + '/direct/film.mp4', 'approved media plays');
        return source.browse({ parentId: source.libraries({}).items[1].id, limit: 10 }, f.host);
    }).then(result => {
        equal(result.items.map(entry => [entry.posterTag, entry.backdropTag]), [['https://images.example/beta.jpg', 'https://art.example/beta.jpg'],
            [undefined, undefined]], 'artwork hosts used by account add-ons approved; plain HTTP artwork omitted');
        return flush();
    }).then(() => {
        equal(f.events.filter(event => event.type === 'configuration').pop().payload, { artworkOrigins: ['https://images.example',
            'https://art.example'] }, 'approved artwork hosts persisted');
        f.catalogMetas = Array.from({ length: 20 }, (_, index) => ({ id: 'tt1' + index, name: 'Film ' + index,
            poster: 'https://art' + index + '.example/poster.jpg' }));
        return source.browse({ parentId: source.libraries({}).items[1].id, limit: 20 }, f.host);
    }).then(result => {
        equal(result.items.filter(entry => entry.posterTag).length, 14, 'artwork approval is bounded');
        secretsAbsent(f, 'playback keeps secrets out of logs');
    });
}

function accountServer() {
    const f = fixture();
    const saved = () => f.events.filter(event => event.type === 'configuration').pop().payload;
    let source;
    return live(f).then(value => {
        source = value;
        return source.saveServer({ server: server }, f.host);
    }).then(summary => {
        equal([summary.server, saved().server, saved().approvedOrigins.includes(server)], [server, server, true], 'server saved and trusted');
        return source.saveServer({ server: '' }, f.host);
    }).then(summary => {
        equal([summary.server, saved().approvedOrigins], ['', signedIn.approvedOrigins], 'a cleared server is no longer trusted');
    });
}

function manualUnchanged() {
    const f = fixture();
    const source = createSource({ addons: [{ url: cinemeta + '/manifest.json', manifest: cinemetaManifest }], approvedOrigins: [cinemeta] }, f.host);
    return flush().then(() => {
        check(!f.requests.some(entry => entry.url.startsWith(api)), 'manual mode never contacts Stremio accounts');
        equal(source.libraries({}).items.map(entry => entry.placement), [undefined, undefined], 'manual catalogues stay libraries');
        equal(Object.keys(source.describe().capabilities).sort(), ['httpMetadata', 'originGrants', 'search'], 'no account offers');
        equal(source.configuration({}).mode, 'manual', 'manual settings screen');
        return source.resume({ limit: 10 }, f.host);
    }).then(result => {
        equal(result.items, [], 'no Continue Watching without an account');
        return rejects(() => source.report({ event: 'start', itemId: film, positionTicks: '0' }, f.host), 'unsupported_capability');
    }).then(() => rejects(() => source.validateUrls({ addons: [cataloguesUrl] }), 'invalid_manifest_url'));
}


// Spool runs four requests at once per host and refuses a fifth with request_denied. Home asks every row's latest
// at once (as it does right after add-ons are allowed), so requests past four wait for a free slot rather than fail.
function requestBounds() {
    const f = fixture(), http = f.host.http;
    let active = 0, peak = 0, refused = 0;
    f.host.http = (url, request) => {
        if (url.startsWith(api)) return http(url, request);
        if (active >= 4) {
            ++refused;
            return Promise.reject(new Error('request_denied'));
        }
        peak = Math.max(peak, ++active);
        return ticks(5).then(() => http(url, request)).then(response => {
            --active;
            return response;
        });
    };
    return live(f).then(source => Promise.all(source.libraries({}).items.filter(row => row.id !== libraryId)
        .map(row => source.latest({ parentId: row.id, limit: 5 }, f.host)).concat([film, show, JSON.stringify(['movie', 'tt003'])]
            .map(id => source.details({ itemId: id }, f.host).catch(error => error.message))))).then(results => {
        equal(results.slice(0, 4).map(page => page.items.length > 0), [true, true, true, true], 'every Home row loads');
        equal(results.slice(4).map(value => value.item ? value.item.title : value), ['Beta Film', 'alpha Series', 'Gamma Film'],
            'and every title');
        equal([peak, refused], [4, 0], 'requests past four wait for a free slot, so none is refused');
    });
}

// A host the account counts as granted that Spool refuses has no grant on this device. Its add-on waits for consent
// once, where settings and the stream picker ask for it, rather than failing on every launch.
function deniedHost() {
    const f = fixture(), http = f.host.http, hits = [];
    f.host.http = (url, request) => {
        if (!url.startsWith(catalogues)) return http(url, request);
        hits.push(url);
        return Promise.reject(new Error('request_denied'));
    };
    let saved;
    return live(f).then(source => {
        const row = source.libraries({}).items.find(entry => entry.title === 'New Shows').id;
        return rejects(() => source.browse({ parentId: row, limit: 5 }, f.host), 'request_denied').then(flush).then(() => {
            saved = f.events.filter(event => event.type === 'configuration').pop().payload;
            equal([saved.addons.map(addon => addon.manifest.name), saved.pendingAddons.map(addon => addon.manifest.name),
                saved.approvedOrigins.includes(catalogues)], [['Cinemeta', 'Streams'], ['Keyed'], false], 'its add-on waits for consent again');
            equal(source.configuration().pending, [{ name: 'Keyed', origin: catalogues }], 'the account screen offers to allow it');
            equal(f.logs.filter(entry => entry.message === 'Stremio add-on host needs permission').map(entry => entry.fields),
                [{ addon: 'Keyed', code: 'request_denied', addons: 1 }], 'logged once by name');
            check(!source.libraries({}).items.some(entry => entry.title === 'New Shows'), 'its rows wait too');
        });
    }).then(() => {
        const next = createSource(saved, f.host);
        return flush().then(() => {
            check(!next.libraries({}).items.some(entry => entry.title === 'New Shows'), 'the next launch keeps it waiting');
            equal(hits.length, 1, 'and does not ask the refused host again');
            next.approveOrigin({ origin: catalogues, purpose: 'connection' });
            check(next.libraries({}).items.some(entry => entry.title === 'New Shows'), 'allowing it brings its rows back');
        });
    });
}

// The real ecosystem: official add-ons and popular public ones, as their manifests are published.
function realCollection() {
    const f = fixture();
    f.collection = copy(real.collection);
    const source = createSource({}, f.host);
    return source.signIn({ email: email, password: password }, f.host).then(result => {
        equal([result.addons, result.skipped], [12, 3], 'every usable public add-on is kept');
        return source.finishSignIn({}, f.host);
    }).then(() => {
        const configuration = f.events.find(event => event.type === 'configuration').payload;
        equal(configuration.addons.map(addon => addon.manifest.name), ['Cinemeta', 'OpenSubtitles v3', 'WatchHub', 'YouTube',
            'Public Domain Movies', 'Torrentio', 'Torrentio RD', 'Comet | ElfHosted', 'MediaFusion | ElfHosted', 'The Movie Database Addon',
            'Anime Kitsu', 'Streaming Catalogs'], 'usable add-ons in account order');
        equal(configuration.skipped, [{ name: 'Local Files (without catalog support)', reason: 'local_files', streams: true },
            { name: 'OpenSubtitles', reason: 'legacy_addon', streams: false },
            { name: 'AIOStreams | ElfHosted', reason: 'unsupported_addon_resources', streams: false }],
        'Local Files, the legacy OpenSubtitles and an unconfigured AIOStreams are skipped with their reasons');
        check(nodes(configuration) < 5000 && JSON.stringify(configuration).length * 2 < 256 * 1024, 'configuration stays within Spool event bounds');
        const rows = createSource(configuration, f.host).libraries({}).items.map(entry => entry.title);
        check(rows.includes('RealDebrid · Other'), 'a catalogue without a "catalog" resource is a Home row, as in Stremio');
        equal(rows.filter(title => /Cinemeta$|^Featured/.test(title)), ['Popular movies · Cinemeta', 'Popular series · Cinemeta',
            'Featured movies', 'Featured series'], 'Cinemeta rows that need no genre or video list');
    });
}

// An add-on that keeps configurationRequired at its configured address works in Stremio, so it works here.
function installedConfiguration() {
    const f = fixture();
    const kept = copy(real.torrentioDebrid);
    kept.manifest.behaviorHints.configurationRequired = true;
    f.collection = [copy(real.cinemeta), kept];
    const source = createSource({}, f.host);
    return source.signIn({ email: email, password: password }, f.host).then(result => {
        equal([result.addons, result.skipped], [2, 0], 'an installed add-on is used whatever its configuration hint says');
    });
}

// The account stores each manifest as stremio-core writes it, with null for every absent optional field: null
// means absent. Torrentio RD declares its ID prefixes per resource ("idPrefixes": null) and serves IMDb IDs.
function storedCollection() {
    const f = fixture(), http = f.host.http;
    const broken = copy(real.stored.streamingCatalogs);
    broken.transportUrl = 'https://broken.example/manifest.json';
    broken.manifest.name = 'Broken Catalogs';
    broken.manifest.catalogs[1].extra = 'skip';
    f.collection = [copy(real.stored.cinemeta), copy(real.stored.opensubtitlesV3), copy(real.stored.torrentioDebrid),
        copy(real.stored.streamingCatalogs), broken];
    const asked = [];
    f.host.http = (url, request) => {
        if (!url.startsWith('https://torrentio.strem.fun/realdebrid=fixture-key/stream/')) return http(url, request);
        asked.push(url.slice('https://torrentio.strem.fun/realdebrid=fixture-key/stream/'.length));
        return Promise.resolve(reply({ streams: [{ name: '[RD+] Torrentio\n4k', title: 'Legal.Test.Film.2160p.mkv',
            url: 'https://torrentio.strem.fun/resolve/realdebrid/fixture-key/' + '0'.repeat(40) + '/null/0/Legal.Test.Film.2160p.mkv' }] }));
    };
    const source = createSource({}, f.host);
    let configuration;
    return source.signIn({ email: email, password: password }, f.host).then(result => {
        equal([result.addons, result.skipped], [4, 1], 'stored manifests with null optional fields are used');
        return source.finishSignIn({}, f.host);
    }).then(() => {
        configuration = f.events.find(event => event.type === 'configuration').payload;
        equal(configuration.addons.map(addon => addon.manifest.name), ['Cinemeta', 'OpenSubtitles v3', 'Torrentio RD', 'Streaming Catalogs'],
            'every stored add-on in account order');
        equal(configuration.addons[2].manifest, { id: 'com.stremio.torrentio.addon', name: 'Torrentio RD', types: ['movie', 'series', 'anime', 'other'],
            resources: [{ name: 'stream', types: ['movie', 'series', 'anime'], idPrefixes: ['tt', 'kitsu'] },
                { name: 'meta', types: ['other'], idPrefixes: ['realdebrid'] }],
            catalogs: [{ type: 'other', id: 'torrentio-realdebrid', name: 'RealDebrid', extraSupported: ['skip'] }] },
        'Torrentio RD keeps its per-resource prefixes and debrid catalogue, and no null');
        equal(configuration.addons[3].manifest.catalogs, [{ type: 'movie', id: 'nfx', name: 'Netflix' }, { type: 'series', id: 'nfx', name: 'Netflix' },
            { type: 'movie', id: 'hbm', name: 'HBO Max' }], 'empty stored extra lists leave a catalogue without extras');
        check(JSON.stringify(configuration.addons).indexOf('null') < 0, 'no null reaches the saved manifests');
        equal(configuration.skipped, [{ name: 'Broken Catalogs', reason: 'invalid_manifest_catalogs', streams: false, field: 'catalogs[1].extra' }],
            'a manifest Spool cannot read is skipped with the field that is wrong');
        equal(f.logs.filter(entry => entry.message === 'Stremio add-on skipped').map(entry => entry.fields),
            [{ addon: 'Broken Catalogs', code: 'invalid_manifest_catalogs', field: 'catalogs[1].extra' }], 'and logged by name, code and field');
        const written = f.events.length, signed = createSource(configuration, f.host);
        return flush().then(() => {
            equal(f.events.length, written, 'the saved skip, with its field, matches a fresh read: refreshing writes nothing');
            return Promise.all([signed.streams({ itemId: film }, f.host),
                signed.streams({ itemId: JSON.stringify(['series', 'tt002:1:1']) }, f.host)]);
        });
    }).then(results => {
        equal(results.map(result => result.items.map(row => [row.title, row.addon, row.kind, row.disabled])),
            [[['[RD+] Torrentio\n4k', 'Torrentio RD', 'HTTP', false]], [['[RD+] Torrentio\n4k', 'Torrentio RD', 'HTTP', false]]],
        'Torrentio RD offers its debrid links as HTTP streams for IMDb films and episodes');
        equal(asked, ['movie/tt001.json', 'series/tt002%3A1%3A1.json'], 'the stream resource is asked for IMDb IDs');
        secretsAbsent(f, 'stored manifests keep secrets out of logs');
        check(JSON.stringify(f.logs).indexOf('fixture-key') < 0, 'the debrid key is never logged');
    });
}

// Torrentio RD, as the account stores it, listing a Real-Debrid link: a URL on torrentio.strem.fun that carries
// the debrid key and redirects to the download server in d.server.
function debridAccount() {
    const f = fixture(), http = f.host.http;
    const d = { f: f, torrentio: 'https://torrentio.strem.fun', server: 'https://41.download.real-debrid.com', heads: [] };
    d.resolver = d.torrentio + '/resolve/realdebrid/fixture-key/' + '0123456789abcdef'.repeat(2) + '01234567/null/0/Legal.Test.Film.2160p.mkv';
    d.final = () => d.server + '/d/FIXTURE0LINK/Legal.Test.Film.2160p.mkv';
    f.host.http = (url, request) => {
        if (url === d.torrentio + '/realdebrid=fixture-key/stream/movie/tt001.json') return Promise.resolve(reply({ streams: [
            { name: '[RD+] Torrentio\n4k', title: 'Legal.Test.Film.2160p.mkv\n💾 6.91 GB ⚙️ Fixture', url: d.resolver,
                behaviorHints: { bingeGroup: 'torrentio|4k', filename: 'Legal.Test.Film.2160p.mkv' } }] }));
        if (request && request.method === 'HEAD') {
            d.heads.push(/^https:\/\/[^/]+/.exec(url)[0]);
            if (url === d.resolver) return Promise.resolve({ status: 302, body: '', location: d.final() });
            if (url === d.final()) return Promise.resolve({ status: 200, body: '', headers: { 'content-type': 'video/x-matroska',
                'content-length': '7419789312' } });
        }
        return http(url, request);
    };
    f.collection = [copy(real.stored.cinemeta), copy(real.stored.torrentioDebrid)];
    d.open = grants => {
        const source = createSource(Object.assign(copy(signedIn), { addons: [], skipped: [], mediaOrigins: grants || [],
            approvedOrigins: ['https://v3-cinemeta.strem.io', d.torrentio] }), f.host);
        return flush().then(() => source.refreshAccount({}, f.host)).then(() => source.streams({ itemId: film }, f.host)).then(result => {
            d.source = source;
            d.id = result.items[0].id;
            d.play = () => source.resolve({ itemId: film, stream: d.id }, f.host);
            return result;
        });
    };
    return d;
}

// The debrid link is an HTTP stream. Consent names each host by origin (the keyed resolver URL is never logged
// or shown), and playback and downloads get the final download address.
function debridStreams() {
    const d = debridAccount(), f = d.f, shown = [];
    return d.open().then(result => {
        shown.push(result);
        equal(result.items.map(row => [row.title, row.detail, row.addon, row.kind, row.disabled, row.reason]), [['[RD+] Torrentio\n4k',
            'Legal.Test.Film.2160p.mkv\n💾 6.91 GB ⚙️ Fixture', 'Torrentio RD', 'HTTP', false, '']], 'the debrid link is an HTTP stream');
        return d.source.prepare({ itemId: film, stream: d.id }, f.host);
    }).then(result => {
        shown.push(result);
        equal(result, { origin: d.torrentio, approved: false, container: 'mkv' }, 'the resolver host is a media host still to approve');
        return d.play();
    }).then(result => {
        shown.push(result);
        equal([result.pick.kind, result.pick.origin], ['consent', d.torrentio], 'consent names the resolver host first');
        equal(d.heads, [], 'nothing is contacted before consent');
        d.source.approveOrigin({ origin: d.torrentio });
        return d.play();
    }).then(result => {
        shown.push(result);
        equal([result.pick.kind, result.pick.origin], ['consent', d.server], 'then the Real-Debrid download server it redirects to');
        equal(d.heads, [d.torrentio], 'the download server is not contacted before its consent');
        d.source.approveOrigin({ origin: d.server });
        return d.play();
    }).then(result => {
        equal([result.url, result.container, result.delivery], [d.final(), 'mkv', { sizeBytes: 7419789312 }],
            'playback gets the final download address, never the keyed resolver');
        return d.source.download({ itemId: film, stream: d.id, mode: 'original' }, f.host);
    }).then(result => {
        equal([result.url, result.size], [d.final(), 7419789312], 'and so does a download');
        shown.push(d.source.configuration());
        const visible = JSON.stringify(shown) + JSON.stringify(f.logs);
        ['fixture-key', '/resolve/'].forEach(secret => check(visible.indexOf(secret) < 0, 'the keyed resolver address is never logged or shown'));
    });
}

// Spool grants a media host with its registrable domain where it can: allowOrigin(url, {domain: true}) answers
// {domain}, which the picker passes on. One consent then covers every download server under it. An older Spool
// answers nothing and grants the exact origin, so each server asks.
function mediaDomainGrants() {
    const d = debridAccount(), f = d.f;
    const granted = () => f.events.filter(event => event.type === 'configuration').pop().payload.mediaOrigins;
    const asked = result => result.pick ? ['consent', result.pick.origin] : ['play', result.url];
    return d.open([d.torrentio, d.server]).then(() => d.play()).then(result => {
        equal(asked(result), ['play', d.final()], 'an exactly granted server plays');
        d.server = 'https://52.download.real-debrid.com';
        return d.play();
    }).then(result => {
        equal(asked(result), ['consent', d.server], 'with exact grants another download server asks again');
        d.source.approveOrigin({ origin: d.server, domain: 'Real-Debrid.com' });
        equal(granted(), [d.torrentio, 'https://41.download.real-debrid.com', 'real-debrid.com'], 'the domain Spool granted is kept');
        d.server = 'https://77.download.real-debrid.com';
        return d.play();
    }).then(result => {
        equal(asked(result), ['play', d.final()], 'the domain covers every server under it without asking');
        d.server = 'https://download.real-debrid.com.example.net';
        return d.play();
    }).then(result => {
        equal(asked(result), ['consent', d.server], 'a host that only contains the domain is not covered');
        d.server = 'https://41.download.real-debrid.com:8443';
        return d.play();
    }).then(result => {
        equal(asked(result), ['consent', d.server], 'nor is another port');
        d.source.approveOrigin({ origin: 'https://cdn.example', domain: 'real-debrid.com' });
        equal(granted().pop(), 'https://cdn.example', 'a domain that does not cover the host grants only the host');
        d.server = 'https://9.download.real-debrid.com';
        return d.open([d.torrentio, 'real-debrid.com', 'not a grant']);
    }).then(() => d.play()).then(result => {
        equal(asked(result), ['play', d.final()], 'a saved domain grant still covers its servers');
    });
}

// What the stream list says when nothing can play: no stream add-on, skipped or waiting ones, or nothing found.
function streamFeedback() {
    const f = fixture(), http = f.host.http;
    let found = [];
    f.host.http = (url, request) => url.startsWith('https://torrentio.strem.fun/') || url.startsWith('https://watchhub.strem.io/')
        ? Promise.resolve(reply({ streams: found })) : http(url, request);
    const defaults = [copy(real.cinemeta), copy(real.local), copy(real.opensubtitlesLegacy), copy(real.opensubtitlesV3)];
    function account(collection, approved) {
        f.collection = collection;
        const source = createSource(Object.assign(copy(signedIn), { addons: [], skipped: [], approvedOrigins: approved }), f.host);
        return flush().then(() => source.refreshAccount({}, f.host)).then(() => source);
    }
    const rows = result => result.items.map(row => [row.title, row.kind, row.disabled, row.reason]);
    return account([copy(real.cinemeta), copy(real.opensubtitlesV3)], ['https://v3-cinemeta.strem.io', 'https://opensubtitles-v3.strem.io'])
        .then(source => rejects(() => source.streams({ itemId: film }, f.host), 'no_stream_addons'))
        .then(() => account(defaults, ['https://v3-cinemeta.strem.io', 'https://opensubtitles-v3.strem.io']))
        .then(source => rejects(() => source.streams({ itemId: film }, f.host), 'no_stream_addons'))
        .then(() => account(defaults.concat(copy(real.torrentio)), ['https://v3-cinemeta.strem.io', 'https://opensubtitles-v3.strem.io']))
        .then(source => source.streams({ itemId: film }, f.host).then(result => {
            equal([rows(result), result.connect], [[['Torrentio', 'Add-on', true, 'connection_required']],
                { name: 'Torrentio', origin: 'https://torrentio.strem.fun' }], 'a stream add-on awaiting permission is asked for right there');
            source.approveOrigin({ origin: 'https://torrentio.strem.fun', purpose: 'connection' });
            const saved = f.events.filter(event => event.type === 'configuration').pop().payload;
            equal([saved.addons.map(addon => addon.manifest.name), saved.pendingAddons, saved.approvedOrigins.includes('https://torrentio.strem.fun')],
                [['Cinemeta', 'OpenSubtitles v3', 'Torrentio'], [], true], 'allowing its host uses the add-on at once');
            found = [{ name: 'Torrentio\n1080p', url: 'https://torrentio.strem.fun/resolve/film.mkv' }];
            return source.streams({ itemId: film }, f.host);
        })).then(result => {
            equal([rows(result), result.connect], [[['Torrentio\n1080p', 'HTTP', false, '']], undefined], 'and the picker lists its streams');
            const plain = copy(real.watchhub);
            plain.transportUrl = 'http://watchhub.example/manifest.json';
            return account(defaults.concat(plain), ['https://v3-cinemeta.strem.io', 'https://opensubtitles-v3.strem.io']);
        }).then(source => source.streams({ itemId: film }, f.host)).then(result => {
            equal(rows(result), [['WatchHub', 'Add-on', true, 'https_required']], 'a skipped stream add-on is listed with why, Local Files is not');
            return account([copy(real.cinemeta), copy(real.torrentio)], ['https://v3-cinemeta.strem.io', 'https://torrentio.strem.fun']);
        }).then(source => {
            found = [];
            return rejects(() => source.streams({ itemId: film }, f.host), 'nothing_to_play').then(() => {
                found = [{ name: 'Torrentio\n1080p', title: 'Film.1080p.mkv', infoHash: '0123456789abcdef0123456789abcdef01234567', fileIdx: 0 }];
                return source.streams({ itemId: film }, f.host);
            });
        }).then(result => {
            equal(rows(result), [['Torrentio\n1080p', 'Torrent', true, 'streaming_server_required']],
                'torrents without a server stay listed, disabled, with why');
            return account([copy(real.watchhub)], ['https://watchhub.strem.io']);
        }).then(source => {
            found = [{ name: 'Debrid', url: 'https://watchhub.strem.io/resolve/film.mkv' }];
            return source.streams({ itemId: film }, f.host);
        }).then(result => {
            equal(rows(result), [['Debrid', 'HTTP', false, '']], 'an HTTP (debrid) stream is playable and shows no notices');
        });
}

// Titles that no stream add-on can serve are lookups (playable: false); playable titles leave the field out.
function playableItems() {
    const f = fixture(), http = f.host.http;
    f.host.http = (url, request) => url.startsWith(cinemeta + '/catalog/movie/top/search=')
        ? Promise.resolve(reply({ metas: [{ id: 'tt001', name: 'Beta Film' }, { id: 'kitsu:1', name: 'Anime Film' }] })) : http(url, request);
    f.catalogMetas.push({ id: 'kitsu:2', name: 'Anime Show' });
    const playable = page => page.items.map(entry => [entry.title, entry.playable]);
    const streamless = signedIn.addons.filter(addon => addon.manifest.id !== streamManifest.id);
    const episode = JSON.stringify(['series', 'tt002:1:2', 'tt002']);
    let source;
    return live(f).then(value => {
        source = value;
        return source.search({ query: 'film', limit: 10 }, f.host);
    }).then(page => {
        equal(playable(page), [['Beta Film', undefined], ['Anime Film', false]], 'a search result no stream add-on serves is a lookup');
        const row = source.libraries({}).items.find(entry => entry.title === 'Popular movies · Cinemeta').id;
        return source.browse({ parentId: row, limit: 10 }, f.host);
    }).then(page => {
        equal(playable(page), [['Beta Film', undefined], ['Plain Film', undefined], ['Anime Show', false]],
            'catalogue rows mark only the titles no stream add-on serves');
        return Promise.all([source.details({ itemId: film }, f.host), source.details({ itemId: episode }, f.host)]);
    }).then(values => {
        equal(values.map(value => [value.item.title, value.item.playable]), [['Beta Film', undefined], ['Second', undefined]],
            'details a stream add-on serves leave playable out');
        f.collection = collection.filter(entry => entry.manifest.id !== streamManifest.id);
        return live(f, { addons: streamless });
    }).then(value => {
        source = value;
        return source.resume({ limit: 10 }, f.host);
    }).then(page => {
        // The series' metadata is not loaded yet, so its episode is built from the library entry alone.
        equal(page.items.map(entry => [entry.title, entry.playable]), [['Temporary Film', false], ['Episode 2', false],
            ['Beta Film', false]], 'without a stream add-on, Continue Watching entries are lookups');
        return Promise.all([source.details({ itemId: film }, f.host), source.details({ itemId: show }, f.host),
            source.details({ itemId: episode }, f.host), source.browse({ parentId: libraryId, limit: 10 }, f.host)]);
    }).then(values => {
        equal(values.slice(0, 3).map(value => [value.item.title, value.item.playable]), [['Beta Film', false], ['alpha Series', false],
            ['Second', false]], 'without a stream add-on, details are lookups');
        check(values[3].items.length && values[3].items.every(entry => entry.playable === false), 'and so are library entries');
        f.collection = copy(collection);
        return live(f, { addons: streamless, pendingAddons: [{ url: streamsUrl, manifest: streamManifest }],
            approvedOrigins: signedIn.approvedOrigins.filter(origin => origin !== streams) });
    }).then(value => value.details({ itemId: film }, f.host)).then(value => {
        equal([value.item.title, value.item.playable], ['Beta Film', undefined], 'a stream add-on waiting for a connection grant still counts');
    });
}

// Home asks for every row at once and again on refreshes; a row is fetched once a while, not each time.
function homeRowsAndLibrary() {
    const f = fixture(), http = f.host.http;
    let failing = false;
    f.host.http = (url, request) => failing && url.startsWith(catalogues) ? Promise.resolve(reply({}, 500)) : http(url, request);
    f.library.push({ _id: 'tt010', name: 'Watched Temporary', type: 'movie', posterShape: 'poster', removed: false, temp: true,
        _ctime: '2026-01-06T00:00:00Z', _mtime: '2026-03-02T00:00:00Z', behaviorHints: hints, state: state({ timesWatched: 1 }) },
    { _id: 'tv1', name: 'Live Channel', type: 'tv', posterShape: 'square', removed: false, temp: false, _mtime: '2026-03-10T00:00:00Z',
        behaviorHints: hints, state: state({ timeOffset: 5000, lastWatched: '2026-03-10T00:00:00Z' }) });
    let source, row;
    const catalogueRequests = () => f.requests.filter(entry => entry.url.startsWith(catalogues)).length;
    return live(f).then(value => {
        source = value;
        row = source.libraries({}).items.find(entry => entry.title === 'Popular movies · Keyed').id;
        return Promise.all([source.latest({ parentId: row, limit: 20 }, f.host), source.latest({ parentId: row, limit: 120 }, f.host)]);
    }).then(results => {
        equal(results.map(result => result.items.map(entry => entry.title)), [['Keyed Film'], ['Keyed Film']], 'both Home requests answered');
        equal(catalogueRequests(), 1, 'concurrent Home requests for a row share one add-on request');
        return source.latest({ parentId: row, limit: 20 }, f.host);
    }).then(() => {
        equal(catalogueRequests(), 1, 'a Home refresh reuses the recent catalogue');
        return source.browse({ parentId: row, limit: 20 }, f.host);
    }).then(() => {
        equal(catalogueRequests(), 2, 'browsing a catalogue still asks the add-on');
        return source.browse({ parentId: libraryId, limit: 20, sortBy: 'SortName', sortOrder: 'Ascending' }, f.host);
    }).then(result => {
        check(result.items.some(entry => entry.title === 'Watched Temporary' && entry.favorite), 'a watched temporary entry is in the library, as in Stremio');
        return source.resume({ limit: 10 }, f.host);
    }).then(result => {
        check(!result.items.some(entry => entry.title === 'Live Channel'), 'live entries never join Continue Watching');
        failing = true;
        source = createSource(copy(signedIn), f.host);
        return rejects(() => source.latest({ parentId: row, limit: 20 }, f.host), 'http_500');
    }).then(() => {
        equal(f.logs.filter(entry => entry.message === 'Stremio operation failed').map(entry => entry.fields).pop(),
            { operation: 'latest', code: 'http_500', addon: 'Keyed' }, 'a failing Home row names its operation, add-on and code');
        failing = false;
        return source.latest({ parentId: row, limit: 20 }, f.host);
    }).then(result => {
        equal(result.items.map(entry => entry.title), ['Keyed Film'], 'a failed Home row is not kept: the next load asks again');
    });
}

// Past Spool's response bound the library loads in parts, newest first, instead of failing.
function libraryInParts() {
    const f = fixture(), http = f.host.http;
    const many = Array.from({ length: 1100 }, (_, index) => ({ _id: 'tt9' + String(index).padStart(5, '0'), name: 'Film ' + index, type: 'movie',
        posterShape: 'poster', removed: false, temp: false, _ctime: '2026-01-01T00:00:00Z', _mtime: '2026-01-01T00:00:00Z',
        behaviorHints: hints, state: state({}) }));
    f.library = many;
    const parts = [];
    f.host.http = (url, request) => {
        if (url === api + 'datastoreGet' && JSON.parse(request.body).all) {
            f.requests.push({ url: url, request: request });
            return Promise.reject(new Error('response_limit'));
        }
        if (url === api + 'datastoreMeta') {
            f.requests.push({ url: url, request: request });
            const body = JSON.parse(request.body);
            equal([body.authKey, body.collection], [authKey, 'libraryItem'], 'meta request shape');
            return Promise.resolve(reply({ result: many.map((entry, index) => [entry._id, 1700000000000 + index]).concat([['..', 1], null]) }));
        }
        if (url === api + 'datastoreGet') {
            const body = JSON.parse(request.body);
            parts.push(body.ids.length);
            return Promise.resolve(reply({ result: many.filter(entry => body.ids.includes(entry._id)) }));
        }
        return http(url, request);
    };
    return live(f).then(source => source.browse({ parentId: libraryId, limit: 5, sortBy: 'DateCreated', sortOrder: 'Descending' }, f.host)
        .then(result => {
            equal(parts, [500, 500, 100], 'the library is read a few hundred entries at a time');
            equal(result.items.length, 5, 'a large library still lists');
            return source.filterOptions({ parentId: libraryId }, f.host);
        })).then(options => equal(options.itemTypes, [{ label: 'Movies', value: 'Movie' }], 'and filters'));
}

export function runAccountContract() {
    return sequence([signIn, inspectionBounds, addonBounds, refreshAndPermissions, libraryAndResume, progressWrites, writesReadServer,
        consentAndArtwork, accountServer, manualUnchanged, realCollection, installedConfiguration, storedCollection, debridStreams,
        mediaDomainGrants, requestBounds, deniedHost, streamFeedback, playableItems, homeRowsAndLibrary, libraryInParts],
        run => run());
}
