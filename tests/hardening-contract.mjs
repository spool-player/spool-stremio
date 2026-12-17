// SPDX-License-Identifier: 0BSD
import { createSource } from '../logic/provider.mjs';

const addon = 'https://addon.example', second = 'https://other.example', media = 'https://media.example';
const server = 'http://127.0.0.1:11470';
const secret = 'private-config-test-token';
const manifestPath = '/' + secret + '/manifest.json';
const hash = '0123456789abcdef0123456789abcdef01234567';
const film = JSON.stringify(['movie', 'film']);
const show = JSON.stringify(['series', 'show']);
const basic = { id: 'fixture', name: 'Primary', types: ['movie', 'series'], resources: ['catalog', 'meta', 'stream'],
    catalogs: [{ type: 'movie', id: 'default', extra: [{ name: 'search' }] }] };

function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('hardening contract: ' + message + ' (unexpected result)');
}
function rejects(operation, code) {
    return Promise.resolve().then(operation).then(() => {
        throw new Error('hardening contract: expected ' + code);
    }, error => equal(error.message, code, 'error code ' + code));
}
function sequence(values, run) {
    return values.reduce((result, value) => result.then(() => run(value)), Promise.resolve());
}
function reply(data, status) { return { status: status || 200, body: JSON.stringify(data) }; }
function redirect(location) { return { status: 307, body: '', location: location }; }
function deferred() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise: promise, release: release };
}
function fixture(route, options) {
    // Health notes (the SDK's status event) are kept apart: the assertions on events are about configuration.
    const requests = [], events = [], logs = [], statuses = [];
    const host = {
        capabilities: { originGrants: true, httpMetadata: true, downloads: true, search: true, unlisted: true },
        http: (url, request) => {
            requests.push({ url: url, request: request });
            return Promise.resolve(route(url, request));
        },
        emit: (type, payload) => (type === 'status' ? statuses : events).push({ type: type, payload: payload }),
        log: (level, message, fields) => logs.push({ level: level, message: message, fields: fields })
    };
    const configuration = Object.assign({ addons: [{ url: addon + manifestPath, manifest: basic }],
        approvedOrigins: [addon, second, media, server] }, options);
    return { host: host, source: createSource(configuration, host), requests: requests, events: events, logs: logs };
}
function urlsAndManifests() {
    let body = basic;
    const { source, host, requests, events } = fixture(() => reply(body), {});
    const setup = { addons: [addon + manifestPath] };
    equal(Object.keys(source.describe().capabilities).sort(), ['downloads', 'httpMetadata', 'originGrants', 'search'], 'manifest flags');
    equal(source.validateUrls({
        addons: ['HTTPS://ADDON.EXAMPLE:00443/' + secret + '/manifest.json'],
        server: 'http://[0:0:0:0:0:0:0:1]:00080/',
        imageOrigins: ['https://MEDIA.example:443/']
    }), { addons: [{ url: addon + manifestPath, origin: addon }], server: 'http://[::1]',
        serverOrigin: 'http://[::1]', imageOrigins: [media] }, 'canonical origins and IPv6 loopback');
    return sequence([
        ['file:///manifest.json', 'invalid_url'], ['https://user:password@addon.example/manifest.json', 'invalid_url'],
        ['https://addon.example:65536/manifest.json', 'invalid_url'], ['https://[:::1]/manifest.json', 'invalid_url'],
        ['https://addon..example/manifest.json', 'invalid_url'], ['http://127.000.0.1/manifest.json', 'invalid_url'],
        ['http://192.168.256.1/manifest.json', 'invalid_url'], ['http://172.32.0.1/manifest.json', 'https_required'],
        ['https://addon.example/manifest.json?key=test', 'invalid_manifest_url'], ['https://addon.example/manifest.json#section', 'invalid_url']
    ], pair => rejects(() => source.validateUrls({ addons: [pair[0]] }), pair[1])).then(() => rejects(
        () => source.configure({ addons: [addon + manifestPath], imageOrigins: [media + '/path'] }, host), 'invalid_origin'
    )).then(() => rejects(() => source.inspectConnections({ addons: [addon + manifestPath, 'https://ADDON.example:443' + manifestPath] }, host),
        'duplicate_addon')).then(() => {
        equal(requests.length, 0, 'invalid setup fails ahead of network');
        return sequence([
            [null, 'invalid_response'], [[], 'invalid_response'], [{ error: secret }, 'addon_error'],
            [{ resources: ['stream'], types: ['movie'] }, 'invalid_manifest_id'],
            [Object.assign({}, basic, { name: null }), 'invalid_manifest_name'],
            [Object.assign({}, basic, { types: 'movie' }), 'invalid_manifest_types'],
            [Object.assign({}, basic, { catalogs: false }), 'invalid_manifest_catalogs'],
            [Object.assign({}, basic, { resources: [{ name: 'stream', types: false }] }), 'invalid_manifest_resources'],
            [Object.assign({}, basic, { idPrefixes: 'tt' }), 'invalid_manifest_id_prefixes'],
            [Object.assign({}, basic, { behaviorHints: [] }), 'invalid_manifest_behavior_hints'],
            [Object.assign({}, basic, { behaviorHints: { configurationRequired: true } }), 'addon_configuration_required'],
            [Object.assign({}, basic, { resources: ['unknown'], catalogs: [] }), 'unsupported_addon_resources'],
            [Object.assign({}, basic, { catalogs: [{ id: 'popular', type: 'movie', extra: {} }] }), 'invalid_manifest_catalogs'],
            [Object.assign({}, basic, { catalogs: [{ id: 'popular', type: 'movie', extra: [null] }] }), 'invalid_manifest_catalogs']
        ], test => {
            body = test[0];
            return rejects(() => source.configure(setup, host), test[1]);
        });
    }).then(() => {
        equal(events.length, 0, 'failed setup emits no private configuration');
        body = Object.assign({}, basic, { resources: [{ name: 'subtitles', types: ['movie'] }], catalogs: [] });
        return source.configure(setup, host);
    }).then(result => {
        equal(result.configuration.addons.length, 1, 'subtitle-only add-on accepted');
        equal(source.describe().capabilities, { originGrants: true, httpMetadata: true }, 'account features reflect configured add-ons');
        equal(events.find(event => event.type === 'capabilitiesChanged').payload.capabilities,
            source.describe().capabilities, 'settings change refreshes account offers');
        // stremio-core writes every absent optional field as null, and reads null there as absent. A resource object
        // names its own types (none means none) and its own ID prefixes (none means every ID), as in its matcher.
        body = { id: 'nulls', version: '1.0.0', name: 'Nulls', contactEmail: null, description: null, logo: null, background: null,
            types: ['movie'], idPrefixes: ['tt'], behaviorHints: null, addonCatalogs: [], resources: [{ name: 'meta', types: null },
                { name: 'stream', types: ['movie'], idPrefixes: null }, { name: 'subtitles', types: null, idPrefixes: ['tt'] }],
            catalogs: [{ id: 'top', type: 'movie', name: null, extra: [{ name: 'skip', isRequired: null, options: null, optionsLimit: null }] },
                { id: 'short', type: 'movie', name: null, extra: null, extraRequired: null, extraSupported: ['search'] }] };
        return source.configure(setup, host);
    }).then(result => {
        equal(result.configuration.addons[0].manifest, { id: 'nulls', name: 'Nulls', types: ['movie'], resources: [{ name: 'meta' },
            { name: 'stream', types: ['movie'] }, { name: 'subtitles', idPrefixes: ['tt'] }], catalogs: [
            { type: 'movie', id: 'top', extraSupported: ['skip'] }, { type: 'movie', id: 'short', extraSupported: ['search'] }],
            idPrefixes: ['tt'] }, 'null optional fields read as absent and are not kept');
        return rejects(() => source.streams({ itemId: film }, host), 'invalid_streams');
    }).then(() => {
        equal(requests.pop().url, addon + '/' + secret + '/stream/movie/film.json',
            'a stream resource without ID prefixes serves every ID, whatever the manifest\'s prefixes');
        return rejects(() => source.details({ itemId: film }, host), 'metadata_unavailable');
    }).then(() => {
        equal(requests.filter(entry => entry.url.indexOf('/meta/') >= 0), [], 'a meta resource without types serves none');
    });
}

function redirectConsent() {
    const catalogManifest = Object.assign({}, basic, { catalogs: [{ type: 'movie', id: 'top', extraRequired: ['skip'] }] });
    let mode = 'companion';
    const path = '/catalog/movie/top/skip=0.json';
    const { source, host, requests } = fixture(url => {
        if (url === addon + manifestPath) return reply(catalogManifest);
        if (mode === 'loop') return redirect('?cursor=test');
        if (mode === 'invalid') return redirect('file:///fixture.json');
        if (url.endsWith(path)) return redirect('../first.json');
        if (url.endsWith('/movie/first.json')) return redirect('?cursor=test');
        if (url.endsWith('/movie/first.json?cursor=test')) return redirect('//other.example/catalog.json');
        return reply({ metas: [{ id: 'film', name: 'Film' }] });
    }, { addons: [{ url: addon + manifestPath, manifest: catalogManifest }], approvedOrigins: [addon] });
    return source.inspectConnections({ addons: [addon + manifestPath] }, host).then(result => {
        equal(result.origins, [second], 'discover exact origin after relative and query-only redirects');
        equal(requests.map(entry => entry.url), [addon + manifestPath, addon + '/' + secret + path,
            addon + '/' + secret + '/catalog/movie/first.json', addon + '/' + secret + '/catalog/movie/first.json?cursor=test'],
        'relative requests and no companion contact before consent');
        return rejects(() => source.browse({}, host), 'redirect_origin_not_allowed');
    }).then(() => {
        source.approveOrigin({ origin: second + ':00443' });
        return source.browse({}, host);
    }).then(result => {
        equal(result.items.map(item => item.id), [film], 'approved companion contacted');
        mode = 'loop';
        const start = requests.length;
        return rejects(() => source.browse({}, host), 'redirect_limit').then(() => {
            equal(requests.length - start, 4, 'three redirects at most');
        });
    }).then(() => {
        mode = 'invalid';
        return rejects(() => source.browse({}, host), 'invalid_redirect');
    });
}

// Add-ons can answer from another host: an archive add-on on Vercel answers its manifest and streams with a 307 to a
// second deployment. Set up by URL, that host is named for the same consent as a companion catalogue host, before
// Spool contacts it, and a stream request that meets it later lists the add-on with the host to allow rather than
// failing. Plain-HTTP and local-network destinations are never offered.
function redirectingAddon() {
    const front = 'https://front.example', back = 'https://back.example', film = JSON.stringify(['movie', 'tt001']);
    const archive = { id: 'archive', name: 'Archive', types: ['movie'], resources: ['stream'], idPrefixes: ['tt'], catalogs: [] };
    let target = back, catalogue = null;
    const { host, requests } = fixture(url => {
        if (catalogue && url === front + manifestPath) return reply(catalogue);
        if (catalogue && url.startsWith(front + '/' + secret + '/catalog/')) return redirect(target + '/catalog.json');
        if (url.startsWith(front + '/')) return redirect(target + url.slice(front.length));
        if (url === back + manifestPath) return reply(archive);
        if (url.startsWith(back + '/' + secret + '/stream/')) return reply({ streams: [{ name: 'Archive film', url: media + '/film.mp4' }] });
        return reply({}, 404);
    }, {});
    const setup = { addons: [front + manifestPath] }, allowed = { addons: setup.addons, imageOrigins: [back] };
    const streams = source => source.streams({ itemId: film }, host).then(result => result.items.map(entry =>
        [entry.title, entry.kind, entry.disabled, entry.reason, entry.origin]));
    let source = createSource({}, host);
    return source.inspectConnections(setup, host).then(result => {
        equal([result.origins, result.connections], [[back], [{ origin: back, addon: front, purpose: 'Add-on server' }]],
            'a manifest host is named by origin and purpose, never by path');
        equal(requests.some(entry => entry.url.startsWith(back)), false, 'and not contacted before consent');
        return source.inspectConnections(allowed, host);
    }).then(result => {
        equal(result.origins, [], 'once allowed, the manifest reads');
        return source.configure(allowed, host);
    }).then(result => streams(createSource(result.configuration, host))).then(rows => {
        equal(rows, [['Archive film', 'HTTP', false, '', undefined]], 'streams follow the allowed host');
        source = createSource({ addons: [{ url: front + manifestPath, manifest: archive }], approvedOrigins: [front] }, host);
        requests.length = 0;
        return streams(source);
    }).then(rows => {
        equal(rows, [['Archive', 'Add-on', true, 'connection_required', back]], 'a stream add-on that meets a new host asks for it');
        equal(requests.some(entry => entry.url.startsWith(back)), false, 'without contacting it');
        equal(source.configuration({}).connections, [back], 'settings list it too');
        source.approveOrigin({ origin: back, purpose: 'connection' });
        return streams(source);
    }).then(rows => {
        equal(rows, [['Archive film', 'HTTP', false, '', undefined]], 'once allowed, the add-on lists its streams');
        equal(source.configuration({}).connections, [], 'and the connection is no longer waiting');
        // Plain HTTP, local-network addresses and names, carrier-grade NAT and 0.0.0.0 are never offered.
        return sequence(['http://192.168.1.20', 'https://192.168.1.20', 'https://[fd00::1]', 'https://[::]', 'https://[::ffff:c0a8:114]',
            'https://0.0.0.0', 'https://100.64.0.10',
            'https://nas.local', 'https://media.home.arpa', 'https://router.lan', 'https://nas', 'https://router.localdomain',
            'https://[::7f00:1]', 'https://[64:ff9b::7f00:1]', 'https://[fec0::1]', 'https://[ff02::1]', 'https://224.0.0.1',
            'https://198.18.0.1', 'https://db.internal'], value => {
            target = value;
            source = createSource({ addons: [{ url: front + manifestPath, manifest: archive }], approvedOrigins: [front] }, host);
            return rejects(() => source.streams({ itemId: film }, host), 'redirect_origin_not_allowed').then(() => {
                equal(source.configuration({}).connections, [], value + ' is not offered');
                return rejects(() => createSource({}, host).inspectConnections(setup, host), 'redirect_origin_not_allowed');
            });
        });
    }).then(() => {
        // Nor does an account's settings offer it: a granted connection would hold for every add-on.
        source = createSource({ account: { authKey: 'session', user: 'viewer' }, addons: [{ url: front + manifestPath, manifest: archive }],
            approvedOrigins: [front] }, host);
        return rejects(() => source.streams({ itemId: film }, host), 'redirect_origin_not_allowed');
    }).then(() => {
        equal(source.configuration({}).connections, [], 'account settings do not list it');
        return rejects(() => source.approveOrigin({ origin: 'https://db.internal', purpose: 'connection' }), 'invalid_origin');
    }).then(() => sequence(['https://203.0.113.9', 'https://[2001:db8::1]', 'https://media.example:8443'], value => {
        // Public HTTPS addresses and ports are offered.
        target = value;
        source = createSource({ addons: [{ url: front + manifestPath, manifest: archive }], approvedOrigins: [front] }, host);
        return streams(source).then(rows => equal(rows, [['Archive', 'Add-on', true, 'connection_required', value]], value + ' is offered'));
    })).then(() => {
        // A first catalogue's companion host is offered on the same terms.
        catalogue = Object.assign({}, archive, { resources: ['catalog', 'stream'], catalogs: [{ type: 'movie', id: 'top' }] });
        target = 'http://192.168.1.20';
        return createSource({}, host).inspectConnections(setup, host);
    }).then(result => {
        equal(result.origins, [], 'a local-network companion catalogue host is not offered');
        target = 'https://catalogues.example';
        return createSource({}, host).inspectConnections(setup, host);
    }).then(result => equal(result.origins, ['https://catalogues.example'], 'an HTTPS companion catalogue host is'));
}

function serverSettings() {
    const { source, host, requests, events } = fixture(url => url === addon + manifestPath ? reply(basic) : settings, {});
    const setup = { addons: [addon + manifestPath], server: server + '/streaming/' };
    let settings;
    return sequence([
        [reply({ values: {} }), 'invalid_streaming_server'],
        [reply({ values: { serverVersion: ' ' } }), 'invalid_streaming_server'],
        [reply({ values: { serverVersion: true } }), 'invalid_streaming_server'],
        [redirect('/different/settings'), 'redirect_not_allowed'],
        [reply({ error: secret }, 429), 'http_429']
    ], entry => {
        settings = entry[0];
        return rejects(() => source.configure(setup, host), entry[1]);
    }).then(() => {
        equal(events.length, 0, 'server setup is atomic with add-on setup');
        equal(requests.filter(row => row.url.startsWith(server)).map(row => row.url), new Array(5).fill(server + '/streaming/settings'),
            'server path preserved and redirects never followed');
        settings = reply({ values: { serverVersion: 'fixture' } });
        return source.configure(setup, host);
    }).then(result => equal(result.configuration.server, server + '/streaming', 'server settings validated'));
}

function errorRedaction() {
    const exposed = 'https://addon.example/' + secret + '?key=private-query';
    let result;
    const { source, host, logs, requests } = fixture(() => {
        if (typeof result === 'function') return result();
        return result;
    }, {});
    return sequence([
        [reply({ error: exposed }, 401), 'http_401'], [reply({ error: exposed }, 403), 'http_403'],
        [reply({ error: exposed }, 429), 'http_429'], [reply({ error: exposed }, 503), 'http_503'],
        [{ status: '401/' + secret, body: '' }, 'invalid_response'],
        [{ status: 200, body: 'broken ' + exposed }, 'invalid_response'],
        [() => Promise.reject('network_error'), 'network_error'],
        [() => Promise.reject('request_timeout'), 'request_timeout'],
        [() => Promise.reject('operation_timeout'), 'operation_timeout'],
        [() => Promise.reject('http_401/' + secret), 'network_error'],
        [() => Promise.reject(new Error(exposed)), 'network_error'],
        [() => { throw new Error(exposed); }, 'network_error'],
        [() => Promise.reject(null), 'network_error']
    ], test => {
        result = test[0];
        return rejects(() => source.streams({ itemId: film }, host), test[1]);
    }).then(() => {
        equal(requests.length, 13, 'failed requests can be retried and have no hidden HTTP retries');
        equal(logs.map(row => row.fields.code), ['http_401', 'http_403', 'http_429', 'http_503',
            'invalid_response', 'invalid_response', 'network_error', 'request_timeout', 'network_error',
            'network_error', 'network_error', 'network_error'], 'only stable failure codes logged');
        equal(JSON.stringify(logs).includes(secret), false, 'credentials never reach logs');
        result = () => Promise.reject(new Error(exposed));
        return rejects(() => source.configure({ addons: [addon + manifestPath] }, host), 'network_error');
    });
}

function catalogAndEpisodes() {
    const catalogs = [{ type: 'movie', id: 'popular', extraSupported: ['skip', 'search'] },
        { type: 'movie', id: 'restricted', extraRequired: ['genre', 'skip'] }];
    const entries = [null, { id: 'film', name: {}, title: 'Film', description: true, genres: ['Drama', 7],
        releaseInfo: 'unknown', year: 2024 }, { id: '..', name: 'Invalid' }, { id: 'next', name: 'Next' }];
    const series = { id: 'show', title: 'Series', videos: [null,
        { id: 'second', season: '2', episode: '1', overview: [] },
        { id: 'special', season: 0, episode: 1, name: 'Special' },
        { id: 'special', season: 9, episode: 1 }, { id: 'unknown', season: -1, episode: {} }] };
    let catalog = 'mixed', metadata = 'fallback';
    const { source, host, requests } = fixture(url => {
        if (url.includes('/catalog/')) {
            const skip = /skip=(\d+)/.exec(url), offset = skip ? Number(skip[1]) : 0;
            if (catalog === 'malformed') return reply({ metas: {} });
            if (catalog === 'null') return reply({ metas: null });
            return reply({ metas: catalog === 'repeat' ? entries : entries.slice(offset) });
        }
        if (url.startsWith(addon)) {
            if (metadata === 'missing') return reply({});
            if (metadata === 'partial') return reply({ meta: { id: 'film', name: 'Film', videos: {} } });
            return reply({ meta: { id: 'different', name: 'Wrong item' } });
        }
        return url.endsWith('/show.json') ? reply({ meta: series }) : reply({ error: 'not found' }, 404);
    }, { addons: [{ url: addon + manifestPath, manifest: Object.assign({}, basic, { catalogs: catalogs }) },
        { url: second + manifestPath, manifest: Object.assign({}, basic, { resources: ['meta'], catalogs: [] }) }] });
    equal(source.libraries().items.length, 1, 'legacy uncallable catalog hidden');
    const parent = source.libraries().items[0].id;
    return source.browse({ parentId: parent, limit: 1 }, host).then(page => {
        equal(page.items.map(item => [item.title, item.genres, item.overview, item.year]), [['Film', ['Drama'], '', 2024]],
            'valid catalog entries survive malformed neighbors');
        return source.browse({ parentId: parent, limit: 1, cursor: page.cursor }, host);
    }).then(page => {
        equal(page.items.map(item => item.title), ['Next'], 'skip counts raw consumed rows');
        return source.browse({ parentId: parent, limit: 1, cursor: page.cursor }, host);
    }).then(page => {
        equal([page.exhausted, page.cursor], [true, null], 'empty skip page closes catalog');
        equal(requests.map(entry => (/skip=(\d+)/.exec(entry.url) || ['', 'none'])[1]), ['none', 'none', '4'], 'skip wire offsets: the rest of a page, then where it ends');
        const start = requests.length;
        return sequence([[true, null], [5, '[0,null]'], [5, '[2,0]']], pair => rejects(
            () => source.browse({ parentId: parent, limit: pair[0], cursor: pair[1] }, host), 'invalid_pagination'
        )).then(() => equal(requests.length, start, 'invalid pagination does not go on the wire'));
    }).then(() => {
        catalog = 'repeat';
        // The second page reads the rest of the first; the third, asked with skip, repeats it.
        return source.search({ query: '合法/🎬', limit: 1 }, host).then(page => source.search({ query: '合法/🎬', cursor: page.cursor }, host))
            .then(page => {
                equal([page.exhausted, page.items.map(item => item.title)], [false, ['Next']], 'the rest of the first page');
                return source.search({ query: '合法/🎬', cursor: page.cursor }, host);
            });
    }).then(page => {
        equal([page.exhausted, page.items.length], [true, 0], 'ignored skip cannot loop');
        equal(requests[3].url.endsWith('/search=' + encodeURIComponent('合法/🎬') + '.json'), true, 'search extra escaping');
        catalog = 'malformed';
        return rejects(() => source.browse({}, host), 'invalid_catalog');
    }).then(() => {
        // stremio-core reads a null list as empty, not as a broken catalogue.
        catalog = 'null';
        return source.browse({}, host);
    }).then(page => {
        equal([page.items, page.exhausted], [[], true], 'a null catalogue list is empty');
    }).then(() => source.seasons({ seriesId: show, limit: 1 }, host)).then(page => {
        equal(page.items.map(item => [item.season, item.title]), [[0, 'Specials']], 'specials and season pagination');
        return source.seasons({ seriesId: show, cursor: page.cursor }, host);
    }).then(page => {
        equal(page.items.map(item => item.season), [2], 'string season normalized and duplicate entry omitted');
        return source.episodes({ seriesId: show, seasonId: page.items[0].id }, host);
    }).then(page => {
        equal(page.items.map(item => [item.title, item.seriesName, item.season, item.episode]), [['Episode 1', 'Series', 2, 1]],
            'episode maps to actual parent and season');
        return source.details({ itemId: page.items[0].id }, host).then(result => equal(result.item.seasonId, page.items[0].seasonId,
            'episode details resolve through owning series'));
    }).then(() => rejects(() => source.episodes({ seriesId: show, seasonId: JSON.stringify([film, '2']) }, host), 'invalid_item_id'))
        .then(() => {
            metadata = 'missing';
            return rejects(() => source.details({ itemId: film }, host), 'metadata_unavailable');
        }).then(() => {
            metadata = 'partial';
            return source.items({ ids: [film, show] }, host);
        }).then(result => equal(result.items.map(item => item.title), ['Film', 'Series'], 'partial metadata is independently usable'));
}

function mediaAndSubtitles() {
    const good = { title: 'Playable', url: media + '/film.mp4?token=stream-token', behaviorHints: {
        proxyHeaders: { request: { Authorization: 'Bearer private-header' } }
    }, subtitles: [null, { url: media + '/english.srt', lang: 'eng', title: 'English CC' },
        { url: second + '/ineligible.vtt', lang: 'fre' }, { url: 'file:///local.srt' }] };
    let head = { status: 200, body: '', headers: { 'content-type': 'video/mp4', 'content-length': '12345' } };
    let subtitleBody = { subtitles: [null, {}, { url: media + '/english.srt' },
        { url: media + '/french.vtt', lang: 'fr-CA' }, { url: media + '/unlabelled.srt', lang: {} }] };
    let selections = [null, {}, { name: 'Broken torrent', infoHash: 'invalid' }, { name: 'Magnet', url: 'magnet:?xt=urn:btih:' + hash },
        good, good, { name: 'Malformed headers', url: media + '/bad.mp4', behaviorHints: { proxyHeaders: {
            request: { Authorization: 'first', authorization: 'second' } } } },
        { name: 'Playlist', url: media + '/video.m3u8', behaviorHints: { filename: 'video.mp4' } }];
    const { source, host, logs, requests } = fixture((url, options) => {
        if (options && options.method === 'HEAD') return typeof head === 'function' ? head(url) : head;
        if (url.includes('/subtitles/')) {
            return url.startsWith(second) ? reply({ error: secret }, 503) : reply(subtitleBody);
        }
        if (url.startsWith(second)) return reply({ streams: [{ name: 'Backup', url: media + '/backup.mp4' }] });
        return reply({ streams: selections });
    }, { addons: [{ url: addon + manifestPath, manifest: Object.assign({}, basic, { resources: ['stream', 'subtitles'] }) },
        { url: second + manifestPath, manifest: Object.assign({}, basic, { name: 'Backup add-on', resources: ['stream', 'subtitles'] }) }],
        approvedOrigins: [addon, second] });
    let playback, playlist;
    return source.streams({ itemId: film }, host).then(result => {
        equal(result.items.map(row => [row.title, row.kind, row.reason]), [
            ['Broken torrent', 'Unsupported', 'unsupported_stream'], ['Magnet', 'Unsupported', 'unsupported_stream'],
            ['Playable', 'HTTP', ''], ['Malformed headers', 'HTTP', 'invalid_stream_headers'], ['Playlist', 'HTTP', ''], ['Backup', 'HTTP', '']
        ], 'add-on and stream order, duplicate removal and isolated malformed streams');
        equal(JSON.stringify(result).includes('private-header'), false, 'picker hides request headers');
        playback = { itemId: film, stream: result.items[2].id };
        playlist = { itemId: film, stream: result.items[4].id, mode: 'original' };
        return rejects(() => source.files(playback, host), 'unsupported_stream').then(() => rejects(
            () => source.resolve({ itemId: film, stream: result.items[3].id }, host), 'invalid_stream_headers'
        ));
    }).then(() => source.resolve(playback, host)).then(result => {
        equal(result.pick.origin, media, 'media needs exact consent');
        equal(requests.length, 2, 'consent precedes media and subtitle negotiation');
        source.approveOrigin({ origin: media });
        return source.resolve(playback, host);
    }).then(result => {
        equal([result.source.sizeBytes, result.delivery.sizeBytes], [12345, 12345], 'chosen direct file delivery metadata');
        equal(result.streams.map(row => [row.index, row.type, row.external, row.url, row.language, row.title]), [
            [0, 'Subtitle', true, media + '/english.srt', 'eng', 'English CC'],
            [1, 'Subtitle', true, media + '/french.vtt', 'fr-CA', undefined],
            [2, 'Subtitle', true, media + '/unlabelled.srt', undefined, undefined]
        ], 'same-origin subtitle metadata without malformed or duplicate tracks');
        equal(requests[2].request.headers, { Authorization: 'Bearer private-header' }, 'media request retains its credentials');
        equal(requests.slice(3).map(row => row.request), [undefined, undefined], 'add-on subtitle requests never receive media credentials');
        equal(logs.some(row => row.fields.code === 'http_503'), true, 'failed optional subtitle add-on is isolated');
        equal(JSON.stringify(logs).includes(secret), false, 'subtitle errors omit backend body');
        subtitleBody = { subtitles: {} };
        return source.resolve(playback, host);
    }).then(result => {
        equal(result.streams.length, 1, 'malformed subtitle payload leaves the inline track intact');
        const before = requests.length;
        return source.download(Object.assign({ mode: 'original' }, playback), host).then(plan => {
            equal(plan.size, 12345, 'positive safe size for finite download');
            equal(requests.length, before + 1, 'downloads perform no subtitle lookups');
        });
    }).then(() => sequence([
        [204, 'media_empty'], [401, 'http_401'], [403, 'http_403'], [429, 'http_429'], [502, 'http_502'],
        [501, 'media_head_unsupported']
    ], pair => {
        head = { status: pair[0], body: secret, location: second + '/media' };
        return rejects(() => source.resolve(playback, host), pair[1]);
    })).then(() => {
        // Redirects are followed only between approved hosts, three hops at most, and credentials stay behind.
        head = { status: 302, body: secret, location: second + '/media' };
        const before = requests.length;
        return rejects(() => source.resolve(playback, host), 'redirect_limit').then(() => {
            equal(requests.slice(before).map(row => row.url), [media + '/film.mp4?token=stream-token',
                second + '/media', second + '/media', second + '/media'], 'redirects stop after three hops');
            equal(requests.slice(before + 1).map(row => row.request.headers), [undefined, undefined, undefined],
                'a redirect to another host drops the stream host credentials');
        });
    }).then(() => {
        head = url => url.startsWith(second) ? { status: 200, body: '', headers: { 'content-type': 'video/mp4', 'content-length': '777' } }
            : { status: 302, body: secret, location: second + '/media' };
        return source.resolve(playback, host);
    }).then(result => {
        equal([result.url, result.container, result.headers, result.source.sizeBytes], [second + '/media', 'mp4', undefined, 777],
            'playback uses the final address of an approved redirect');
        equal(result.streams.map(row => row.url), [second + '/ineligible.vtt'], 'subtitles follow the final address origin');
        return source.download(Object.assign({ mode: 'original' }, playback), host);
    }).then(plan => {
        equal([plan.url, plan.size], [second + '/media', 777], 'downloads use the final address of an approved redirect');
    }).then(() => {
        head = { status: 200, body: '', headers: { 'content-length': '0' } };
        return rejects(() => source.resolve(playback, host), 'media_empty');
    }).then(() => {
        head = { status: 200, body: '', headers: { 'content-length': '12345' } };
        return rejects(() => source.download(playlist, host), 'download_not_finite');
    }).then(() => {
        head = { status: 200, body: '', headers: { 'content-length': '9007199254740992' } };
        return rejects(() => source.download(Object.assign({ mode: 'original' }, playback), host), 'download_not_finite');
    }).then(() => {
        selections = [good];
        return source.streams({ itemId: film }, host).then(result => {
            equal(result.items[0].id, playback.stream, 'unchanged selection remains valid across reordering');
            selections = [{ title: 'Replacement', url: media + '/replacement.mp4' }];
            return source.streams({ itemId: film }, host);
        });
    }).then(() => rejects(() => source.resolve(playback, host), 'selected_variant_unavailable'));
}

function torrentFilesAndRetry() {
    const start = deferred(), finished = deferred();
    let stats = [];
    const { source, host, requests } = fixture((url, options) => {
        if (url.includes('/stream/')) return reply({ streams: [
            { name: 'First', infoHash: hash.toUpperCase(), fileIdx: 0, sources: ['udp://tracker.example:80',
                'tracker:udp://tracker.example:80', 'file:///not-a-tracker', null, 'dht:' + 'a'.repeat(40)],
                announce: ['https://tracker.example/announce'] },
            { name: 'Second', infoHash: hash, fileIdx: '2', sources: {} }
        ] });
        if (url.endsWith('/create')) {
            start.release();
            return finished.promise;
        }
        if (url.endsWith('/stats.json')) return reply({ files: stats });
        throw new Error('unexpected request');
    }, { server: server });
    let choices;
    return source.streams({ itemId: film }, host).then(result => {
        choices = result.items.map(row => ({ itemId: film, stream: row.id }));
        const first = rejects(() => source.files(choices[0], host), 'torrent_metadata_unavailable');
        const second = rejects(() => source.files(choices[1], host), 'torrent_metadata_unavailable');
        return start.promise.then(() => {
            finished.release(reply({ success: true }));
            return Promise.all([first, second]);
        });
    }).then(() => {
        stats = [{ name: 'a.mp4', length: '42' }, null, { name: 'b.mkv', length: -1 }, { name: 'info.nfo', length: 11 }];
        return Promise.all(choices.map(choice => source.files(choice, host)));
    }).then(results => {
        equal(results.map(result => result.items.map(row => [row.id, row.size, row.recommended])),
            [[['0', 42, true], ['2', 0, false]], [['0', 42, false], ['2', 0, true]]],
            'same hash shares the file list without sharing the recommendation');
        const creates = requests.filter(entry => entry.url.endsWith('/create'));
        equal(creates.length, 1, 'create is coalesced and retry polls stats');
        equal(JSON.parse(creates[0].request.body).peerSearch.sources, ['dht:' + hash, 'tracker:udp://tracker.example:80',
            'tracker:https://tracker.example/announce'], 'validated and deduplicated peer sources');
        equal(requests.filter(entry => entry.url.endsWith('/stats.json')).length, 2, 'concurrent file lookups and retry coalesced');
        return rejects(() => source.prepare(Object.assign({ file: '/a.mp4' }, choices[0]), host), 'selected_variant_unavailable');
    }).then(() => source.resolve(Object.assign({ file: null }, choices[0]), host)).then(result => {
        equal(result.pick.kind, 'torrent', 'null picker file preserves file selection');
    });
}

function subtitleDeadline() {
    const started = deferred(), response = deferred(), timer = deferred();
    const { source, host, requests } = fixture((url, options) => {
        if (options && options.method === 'HEAD') return reply({});
        if (url.includes('/stream/')) return reply({ streams: [{ url: media + '/film.mp4',
            subtitles: [{ url: media + '/inline.vtt' }] }] });
        started.release();
        return response.promise;
    }, { addons: [{ url: addon + manifestPath, manifest: Object.assign({}, basic, { resources: ['stream', 'subtitles'] }) },
        { url: second + manifestPath, manifest: Object.assign({}, basic, { resources: ['subtitles'] }) }] });
    host.delay = milliseconds => {
        equal(milliseconds, 2000, 'optional subtitle deadline');
        return timer.promise;
    };
    return source.streams({ itemId: film }, host).then(result => {
        const playback = source.resolve({ itemId: film, stream: result.items[0].id }, host);
        return started.promise.then(() => {
            timer.release();
            return playback;
        });
    }).then(result => {
        response.release(reply({ subtitles: [{ url: media + '/late.vtt' }] }));
        equal(result.streams.map(row => row.url), [media + '/inline.vtt'], 'slow optional resource preserves inline track and playback');
        equal(requests.filter(row => row.url.includes('/subtitles/')).length, 1, 'deadline stops the subtitle queue');
    });
}

function configurationRaces() {
    const oldMetadata = deferred(), oldMetadataStarted = deferred(), oldSetup = deferred(), oldSetupStarted = deferred();
    const { source, host, requests, events } = fixture(url => {
        if (url === addon + manifestPath) { oldSetupStarted.release(); return oldSetup.promise; }
        if (url === second + manifestPath) return reply(Object.assign({}, basic, { name: 'Current' }));
        if (url.startsWith(addon)) { oldMetadataStarted.release(); return oldMetadata.promise; }
        return reply({ meta: { id: 'film', name: 'New metadata' } });
    }, {});
    const inFlight = rejects(() => source.details({ itemId: film }, host), 'configuration_changed');
    const coalesced = rejects(() => source.details({ itemId: '[ "movie", "film" ]' }, host), 'configuration_changed');
    return oldMetadataStarted.promise.then(() => {
        const older = rejects(() => source.configure({ addons: [addon + manifestPath] }, host), 'configuration_changed');
        return oldSetupStarted.promise.then(() => source.configure({ addons: [second + manifestPath] }, host)).then(() => {
            oldSetup.release(reply(basic));
            oldMetadata.release(reply({ meta: { id: 'film', name: 'Stale metadata' } }));
            return Promise.all([older, inFlight, coalesced]);
        });
    }).then(() => source.details({ itemId: film }, host)).then(result => {
        equal(result.item.title, 'New metadata', 'old result cannot repopulate the metadata cache');
        equal(requests.filter(entry => entry.url.startsWith(addon) && entry.url.includes('/meta/')).length, 1,
            'equivalent in-flight metadata IDs share a request');
        equal(events.filter(entry => entry.type === 'configuration').map(event => event.payload.addons[0].manifest.name),
            ['Current'], 'only the newest setup writes configuration');
    });
}

function streamRefreshRace() {
    const started = deferred(), response = deferred();
    const { source, host, requests } = fixture(() => { started.release(); return response.promise; }, {});
    const a = source.streams({ itemId: film }, host), b = source.streams({ itemId: film }, host);
    return started.promise.then(() => {
        response.release(reply({ streams: [{ name: 'Stream', url: media + '/film.mp4' }] }));
        return Promise.all([a, b]);
    }).then(results => {
        equal(requests.length, 1, 'concurrent pickers share the request');
        equal(results[0].items[0].id, results[1].items[0].id, 'concurrent pickers use the same choice identity');
    });
}

export function runHardeningContract() {
    return sequence([urlsAndManifests, redirectConsent, redirectingAddon, serverSettings, errorRedaction, catalogAndEpisodes,
        mediaAndSubtitles, torrentFilesAndRetry, subtitleDeadline, configurationRaces, streamRefreshRace], run => run());
}
