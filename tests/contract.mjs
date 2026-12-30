// SPDX-License-Identifier: 0BSD
import { runBingeContract } from './binge-contract.mjs';
import { createSource } from '../logic/provider.mjs';
import { runDownloadContract } from './download-contract.mjs';
import { runHardeningContract } from './hardening-contract.mjs';
import { runAccountContract } from './account-contract.mjs';
import { runCatalogueContract } from './catalogue-contract.mjs';
import { runProgressContract } from './progress-contract.mjs';
import { runSafetyContract } from './watch-safety.mjs';
import { runWatchedContract } from './watched-contract.mjs';
function check(value, message) { if (!value) throw new Error('contract: ' + message); }
function rejection(operation, code) {
    return Promise.resolve().then(operation).then(() => { throw new Error('contract: expected ' + code); }, error => {
        check(error.message === code, 'expected ' + code + ', received ' + error.message);
    });
}
const hash = '0123456789abcdef0123456789abcdef01234567';
const origin = 'https://addon.example';
const server = 'http://127.0.0.1:11470';
const meta = { id: 'tt001', name: 'Legal Test Film', type: 'movie', poster: 'https://images.example/poster.jpg', releaseInfo: '2020' };
const series = { id: 'tt002', name: 'Legal Test Series', type: 'series', videos: [
    { id: 'tt002:0:1', season: 0, episode: 1 },
    { id: 'tt002:2:1', season: 2, episode: 1 },
    { id: 'tt002:1:2', season: 1, episode: 2, title: 'Second episode', released: '2099-01-01T00:00:00Z' },
    { id: 'tt002:1:1', season: 1, episode: 1, title: 'First episode', released: new Date(Date.now() + 5 * 3600000).toISOString() }
] };
const manifest = { id: 'test.addon', name: 'Test Add-on', version: '1.0.0', resources: ['catalog', 'meta', 'stream'],
    types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [
        { type: 'movie', id: 'top', extra: [{ name: 'skip' }, { name: 'search' }] },
        { type: 'series', id: 'series', extra: [] },
        { type: 'movie', id: 'search-only', extra: [{ name: 'search', isRequired: true }] },
        { type: 'movie', id: 'genre-required', extra: [{ name: 'genre', isRequired: true }] }
    ] };
function catalogPaginationContract() {
    let sequence = Promise.resolve();
    for (const operation of ['browse', 'search']) {
        for (const scenario of [
            { skip: { name: 'skip', isRequired: true }, backendLimit: 20, total: 40, offsets: [0, 20, 40] },
            { skip: { name: 'skip' }, backendLimit: 80, total: 80, offsets: [0, 0, 80] },
            { skip: null, backendLimit: 80, total: 80, offsets: [0, 0] }
        ]) {
            sequence = sequence.then(() => {
            const offsets = [], delivered = [];
            const metas = Array.from({ length: scenario.total }, (_, index) => ({ id: 'page-' + index, name: 'Film ' + index }));
            const pagingManifest = Object.assign({}, manifest, { catalogs: [
                { type: 'movie', id: 'paged', extra: [{ name: 'search' }].concat(scenario.skip ? [scenario.skip] : []) },
                { type: 'movie', id: 'next', extra: [{ name: 'search' }] },
                { type: 'movie', id: 'unavailable', extra: [{ name: 'search' }, { name: 'genre', isRequired: true }] }
            ] });
            const host = { http: url => {
                check(url.indexOf('/unavailable') < 0, 'required unsupported extras stay filtered');
                let rows;
                if (url.indexOf('/paged') >= 0) {
                    const match = /skip=(\d+)/.exec(url);
                    check(!match || !!scenario.skip && (Number(match[1]) > 0 || !!scenario.skip.isRequired),
                        'skip goes out past the start, and at the start only when it is required');
                    check(!!match || !scenario.skip || !scenario.skip.isRequired, 'a required skip always goes out');
                    const offset = match ? Number(match[1]) : 0;
                    offsets.push(offset);
                    rows = metas.slice(offset, offset + scenario.backendLimit);
                } else rows = [{ id: 'next-film', name: 'Next catalogue film' }];
                return Promise.resolve({ status: 200, body: JSON.stringify({ metas: rows }) });
            } };
            const source = createSource({ addons: [{ url: origin + '/manifest.json', manifest: pagingManifest }] }, host);
            let cursor = null, pages = 0;
            function nextPage() {
                check(++pages <= 5, operation + ' catalog pagination terminates');
                return source[operation]({ query: 'film', limit: 50, cursor: cursor }, host).then(result => {
                    check(result.items.length <= 50, 'host page limit is respected');
                    result.items.forEach(item => delivered.push(JSON.parse(item.id)[1]));
                    cursor = result.cursor;
                    check(result.exhausted ? cursor === null : !!cursor, 'continuation remains available until all catalogs finish');
                    return result.exhausted ? undefined : nextPage();
                });
            }
            return nextPage().then(() => {
            check(JSON.stringify(offsets) === JSON.stringify(scenario.offsets), operation + ' advances by add-on pages until empty');
            check(delivered.length === scenario.total + 1 && delivered[scenario.total] === 'next-film', operation + ' advances to the next catalog');
            for (let index = 0; index < scenario.total; ++index)
                check(delivered[index] === 'page-' + index, operation + ' delivers every backend item once in order');
            });
            });
        }
    }
    return sequence;
}
export function run() {
    const requests = [], events = [], logs = [];
    let headStatus = 200, contentType = 'video/mp4', contentLength = '1234', headLocation;
    const headTargets = {};
    const host = {
        capabilities: { 'originGrants': true, 'httpMetadata': true },
        emit: (type, payload) => events.push({ type: type, payload: payload }),
        log: (level, message, fields) => logs.push({ level: level, message: message, fields: fields }),
        isLogEnabled: () => true,
        http: (url, options) => {
            requests.push({ url: url, options: options || {} });
            if (options && options.method === 'HEAD' && headTargets[url]) return Promise.resolve(headTargets[url]);
            if (options && options.method === 'HEAD') return Promise.resolve({ status: headStatus, body: '', location: headLocation,
                headers: { 'content-type': contentType, 'content-length': contentLength } });
            let body;
            if (url === origin + '/private-config/manifest.json') body = manifest;
            else if (url === server + '/settings') body = { values: { serverVersion: '4.20.8' } };
            else if (url.endsWith('/catalog/movie/top.json') || url.endsWith('/catalog/movie/top/skip=0.json')) return Promise.resolve({ status: 307, body: '',
                location: 'https://catalog.example/catalog/movie/top/first.json' });
            else if (url.indexOf('/catalog/movie/top/') >= 0 && /skip=[1-9]/.test(url)) body = { metas: [] };
            else if (url.indexOf('/catalog/movie/') >= 0) body = { metas: [meta, { id: 'tt003', name: 'Second Film' }] };
            else if (url.indexOf('/catalog/series/') >= 0) body = { metas: [series] };
            else if (url.endsWith('/meta/movie/tt001.json')) body = { meta: meta };
            else if (url.endsWith('/meta/series/tt003.json')) body = { meta: {
                id: 'tt003', type: 'series', name: 'Unnumbered', videos: Array.from({ length: 12 }, (_, i) => ({
                    id: 'tt003:' + i, title: 'V' + i, released: i === 11 ? '2020-01-01' : '2021-01-01'
                })) } };
            else if (url.endsWith('/meta/series/tt002.json')) body = { meta: series };
            else if (url.indexOf('/stream/') >= 0) body = { streams: [
                { name: 'HTTP original', url: 'https://media.example/film.mp4?token=private', behaviorHints: { proxyHeaders: { request: { Authorization: 'Bearer private' } } } },
                { name: 'Torrent original', infoHash: hash, fileIdx: 1, sources: ['udp://tracker.example:80'] },
                { name: 'Browser', externalUrl: 'https://browser.example/watch' },
                { name: 'HLS', url: 'https://media.example/live.m3u8' },
                { name: 'Public', url: 'https://media.example/public.mp4' }
            ] };
            else if (url === server + '/' + hash + '/create') {
                const request = JSON.parse(options.body);
                check(request.torrent.infoHash === hash && request.guessFileIdx === false, 'real create protocol');
                check(request.peerSearch.sources[1] === 'tracker:udp://tracker.example:80', 'tracker normalization');
                body = { success: true };
            } else if (url === server + '/' + hash + '/stats.json') body = { files: [
                { name: 'readme.nfo', length: 20 }, { name: 'Legal Film.mp4', length: 1234 }, { name: 'sample.mkv', length: 80 }
            ] };
            else return Promise.resolve({ status: 404, body: '{}' });
            return Promise.resolve({ status: 200, body: JSON.stringify(body) });
        }
    };
    const source = createSource({}, host);
    const setup = { addons: [origin + '/private-config/manifest.json'], server: server, imageOrigins: [] };
    let itemId, publicId, directId, torrentId, hlsId, seriesId;
    return source.inspectConnections(setup, host).then(inspected => {
        check(inspected.origins.length === 1 && inspected.origins[0] === 'https://catalog.example', 'discover exact catalogue destination');
        check(!requests.some(request => request.url.startsWith('https://catalog.example')), 'discovery never contacts unapproved redirect destination');
        return rejection(() => source.validateUrls({ addons: ['http://public.example/manifest.json'] }), 'https_required');
    })
        .then(() => rejection(() => source.validateUrls({ addons: ['http://10.evil.example/manifest.json'] }), 'https_required'))
        .then(() => rejection(() => source.validateUrls({ addons: ['https://name:password@example.org/manifest.json'] }), 'invalid_url'))
        .then(() => rejection(() => source.validateUrls({ addons: ['https://example.org/manifest.json?key=x'] }), 'invalid_manifest_url'))
        .then(() => source.configure(setup, host)).then(result => {
            check(result.configuration.addons.length === 1 && result.configuration.server === server, 'configured add-on and server');
            check(events.some(event => event.type === 'configuration'), 'configuration persists through host');
            const libraries = source.libraries({});
            check(libraries.items.length === 2, 'required-extra catalogs not falsely advertised');
            return rejection(() => source.browse({ parentId: libraries.items[0].id, limit: 1 }, host), 'redirect_origin_not_allowed').then(() => {
                source.approveOrigin({ origin: 'https://catalog.example' });
                return source.browse({ parentId: libraries.items[0].id, limit: 1 }, host);
            });
        }).then(result => {
            itemId = result.items[0].id;
            check(result.items[0].title === 'Legal Test Film' && !result.items[0].posterTag, 'unapproved image omitted');
            check(!result.exhausted && !!result.cursor, 'opaque catalog continuation');
            const library = source.libraries({}).items[0];
            return source.browse({ parentId: library.id, limit: 1, cursor: result.cursor }, host);
        }).then(result => {
            check(!result.exhausted && result.items.length === 1 && result.items[0].title === 'Second Film', 'the rest of an add-on page');
            check(!requests.some(request => request.url.endsWith('/skip=1.json')), 'no skip inside an add-on page');
            return source.browse({ parentId: source.libraries({}).items[0].id, limit: 1, cursor: result.cursor }, host);
        }).then(result => {
            check(result.exhausted && result.items.length === 0, 'empty skip page terminates');
            check(requests.some(request => request.url.endsWith('/skip=2.json')), 'skip wire protocol');
            return source.search({ query: 'a/b & c', limit: 5 }, host);
        }).then(result => {
            check(result.items.length === 2 && requests.some(request => request.url.indexOf('search=a%2Fb%20%26%20c') >= 0), 'search escaping');
            return source.details({ itemId: itemId }, host);
        }).then(result => {
            check(result.item.year === 2020 && result.item.type === 'Movie', 'metadata normalization');
            source.approveOrigin({ origin: 'https://images.example' });
            return source.details({ itemId: itemId }, host);
        }).then(result => {
            check(result.item.posterTag === meta.poster, 'approved artwork enabled');
            return source.episodes({ seriesId: JSON.stringify(['series', 'tt003']), limit: 12 }, host);
        }).then(result => {
            check(result.items.map(row => row.title).join() === 'V0,V1,V2,V3,V4,V5,V6,V7,V8,V9,V10,V11',
                'unnumbered channel videos keep the add-on order');
            seriesId = JSON.stringify(['series', 'tt002']);
            return source.seasons({ seriesId: seriesId, limit: 10 }, host);
        }).then(result => {
            check(result.items.map(row => row.season).join() === '1,2,0', 'specials follow numbered seasons');
            return source.episodes({ seriesId: seriesId, limit: 10 }, host);
        }).then(result => {
            check(result.items.map(row => row.season + '.' + row.episode).join() === '1.1,1.2,2.1,0.1'
                && result.items[1].virtual === true && !result.items[0].virtual, 'future episodes and viewing order');
            return source.episodes({ seriesId: seriesId, seasonId: result.items[0].seasonId, limit: 1 }, host);
        }).then(result => {
            check(result.items[0].episode === 1 && !result.exhausted, 'episode metadata and paging');
            return source.details({ itemId: result.items[0].id }, host);
        }).then(result => {
            check(result.item.type === 'Episode' && result.item.title === 'First episode', 'episode details from owning series');
            return source.resolve({ itemId: itemId }, host);
        }).then(result => {
            check(result.pick.kind === 'stream', 'provider-owned stream picker requested');
            return source.streams({ itemId: itemId }, host);
        }).then(result => {
            publicId = result.items[4].id;
            directId = result.items[0].id; torrentId = result.items[1].id; hlsId = result.items[3].id;
            check(result.items[2].disabled && result.items[2].reason === 'unsupported_stream', 'unsupported streams visible and unavailable');
            check(directId.indexOf('private') < 0, 'choice IDs never expose configured URLs');
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.pick.kind === 'consent' && result.pick.origin === 'https://media.example', 'new media origin requires consent');
            check(!requests.some(request => request.options.method === 'HEAD'), 'unapproved media not fetched');
            source.approveOrigin({ origin: 'https://media.example' });
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.url === 'https://media.example/film.mp4?token=private' && result.headers.Authorization === 'Bearer private', 'direct playback and private headers');
            check(result.playMethod === 'DirectPlay', 'no fake transcode');
            check(result.source.sizeBytes === 1234 && result.delivery.sizeBytes === 1234,
                'finite direct-file HEAD total supplies original and delivery bytes');
            check(result.source.runtimeTicks === undefined && result.delivery.runtimeTicks === undefined,
                'catalogue metadata does not invent selected-file duration');
            return source.download({ itemId: itemId, stream: directId, mode: 'original' }, host);
        }).then(result => {
            check(result.container === 'mp4' && result.size === 1234, 'finite original download');
            return source.browserDownload({ itemId: itemId, stream: publicId }, host);
        }).then(link => {
            check(link.url === 'https://media.example/public.mp4' && link.signedIn === false, 'header-free browser file');
            return rejection(() => source.browserDownload({ itemId: itemId, stream: directId }, host), 'download_unavailable');
        }).then(() => {
            return rejection(() => source.download({ itemId: itemId, stream: hlsId, mode: 'original' }, host), 'download_not_finite');
        }).then(() => source.resolve({ itemId: itemId, stream: hlsId }, host)).then(result => {
            check(result.source === undefined && result.delivery === undefined,
                'manifest extension never advertises playlist length as media size');
        }).then(() => rejection(() => source.download({ itemId: itemId, mode: 'transcoded' }, host), 'download_transcode_unavailable'))
        .then(() => source.resolve({ itemId: itemId, stream: torrentId }, host)).then(result => {
            check(result.pick.kind === 'torrent', 'torrent file picker requested even with recommendation');
            return source.files({ itemId: itemId, stream: torrentId }, host);
        }).then(result => {
            check(result.items.length === 2 && result.items[0].id === '1' && result.items[0].recommended, 'actual playable file indices and recommendation');
            return rejection(() => source.resolve({ itemId: itemId, stream: torrentId, file: '99' }, host), 'selected_variant_unavailable');
        }).then(() => source.download({ itemId: itemId, stream: torrentId, file: '1', mode: 'original' }, host)).then(result => {
            check(result.url === server + '/' + hash + '/1' && result.size === 1234 && result.container === 'mp4', 'server original download endpoint');
            contentLength = '9999';
            return source.resolve({ itemId: itemId, stream: torrentId, file: '2' }, host);
        }).then(result => {
            check(result.url === server + '/' + hash + '/2' && result.source.sizeBytes === 80
                && result.delivery.sizeBytes === 80, 'chosen torrent file bytes take precedence over unrelated HEAD total');
            check(result.source.runtimeTicks === undefined && result.delivery.runtimeTicks === undefined,
                'torrent file without duration remains unknown');
            // Debrid links redirect to their CDN: a new host there needs the same consent as a stream host.
            headStatus = 302;
            return rejection(() => source.resolve({ itemId: itemId, stream: directId }, host), 'invalid_redirect');
        }).then(() => {
            headLocation = 'http://cdn.example/film.mp4';
            return rejection(() => source.resolve({ itemId: itemId, stream: directId }, host), 'invalid_redirect');
        }).then(() => {
            headLocation = 'https://cdn.example/d/film.mp4';
            headTargets[headLocation] = { status: 200, body: '', headers: { 'content-type': 'video/mp4', 'content-length': '4321' } };
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.pick && result.pick.kind === 'consent' && result.pick.origin === 'https://cdn.example',
                'a redirect to a new host asks for consent');
            check(!requests.some(entry => entry.url.startsWith('https://cdn.example')), 'an unconsented redirect target is not contacted');
            return source.download({ itemId: itemId, stream: directId, mode: 'original' }, host);
        }).then(result => {
            check(result.pick && result.pick.origin === 'https://cdn.example' && result.pick.download, 'downloads ask the same consent');
            headLocation = 'http://192.168.1.20/film.mp4';
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.pick && result.pick.origin === 'http://192.168.1.20', 'a redirect into the local network asks for consent');
            headLocation = 'https://cdn.example/d/film.mp4';
            source.approveOrigin({ origin: 'https://cdn.example' });
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.url === 'https://cdn.example/d/film.mp4' && result.headers === undefined && result.container === 'mp4'
                && result.source.sizeBytes === 4321, 'a consented redirect plays from its final address');
            check(requests.filter(entry => entry.url.startsWith('https://cdn.example')).every(entry => entry.options.headers === undefined),
                'the redirect target never receives the stream host credentials');
            return source.download({ itemId: itemId, stream: directId, mode: 'original' }, host);
        }).then(result => {
            check(result.url === 'https://cdn.example/d/film.mp4' && result.size === 4321, 'a consented redirect downloads from its final address');
            headLocation = undefined;
            headStatus = 405;
            return rejection(() => source.resolve({ itemId: itemId, stream: directId }, host), 'media_head_unsupported');
        }).then(() => {
            headStatus = 200; contentType = 'application/vnd.apple.mpegurl';
            return rejection(() => source.download({ itemId: itemId, stream: directId, mode: 'original' }, host), 'download_not_finite');
        }).then(() => {
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.source === undefined && result.delivery === undefined,
                'manifest content type overrides a finite-looking URL');
            contentType = 'video/mp4'; contentLength = '9007199254740992';
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.source.sizeBytes === '9007199254740992' && result.delivery.sizeBytes === '9007199254740992',
                'large unsigned decimal HEAD totals remain lossless');
            contentLength = '9223372036854775808';
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.source === undefined && result.delivery === undefined, 'overflowing signed-64-bit totals are omitted');
            contentLength = '1234'; headStatus = 206;
            return source.resolve({ itemId: itemId, stream: directId }, host);
        }).then(result => {
            check(result.source === undefined && result.delivery === undefined,
                'partial response content length is not the complete representation size');
            check(JSON.stringify(logs).indexOf('private') < 0 && JSON.stringify(logs).indexOf(hash) < 0, 'operational logging excludes secrets and hashes');
        }).then(() => catalogPaginationContract()).then(() => runHardeningContract())
        .then(() => runAccountContract()).then(() => runCatalogueContract()).then(() => runProgressContract()).then(() => runWatchedContract()).then(runSafetyContract).then(runBingeContract).then(runDownloadContract);
}
