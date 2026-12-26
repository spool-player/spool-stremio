// SPDX-License-Identifier: 0BSD
// Catalogue requests and row titles for add-ons set up by URL, against a static file host and add-ons shaped as
// they are published. Nothing live is contacted.
import { createSource } from '../logic/provider.mjs';
import * as real from './addon-manifests.mjs';

const pages = 'https://lu70707.github.io', site = pages + '/stremio-classics';
const film = JSON.stringify(['movie', 'iaf-first']);

function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('catalogue contract: ' + message + ': ' + JSON.stringify(actual));
}
function check(value, message) { if (!value) throw new Error('catalogue contract: ' + message); }
function rejects(operation, code) {
    return Promise.resolve().then(operation).then(() => { throw new Error('catalogue contract: expected ' + code); },
        error => equal(error.message, code, 'error code ' + code));
}
function sequence(values, run) { return values.reduce((result, value) => result.then(() => run(value)), Promise.resolve()); }
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function reply(data) { return { status: 200, body: JSON.stringify(data) }; }

// GitHub Pages serves the files an add-on publishes and nothing else: no path is computed on request.
function staticHost() {
    const meta = { id: 'iaf-first', type: 'movie', name: 'First Classic', releaseInfo: '1938' };
    const f = { requests: [], logs: [], files: {
        '/stremio-classics/manifest.json': real.classics.manifest,
        '/stremio-classics/catalog/movie/ia-classics.json': { metas: [meta, { id: 'iaf-second', type: 'movie', name: 'Second Classic' }] },
        '/stremio-classics/catalog/movie/ia-classics/skip=2.json': { metas: [{ id: 'iaf-third', type: 'movie', name: 'Third Classic' }] },
        '/stremio-classics/catalog/movie/ia-classics/skip=3.json': { metas: [] },
        '/stremio-classics/meta/movie/iaf-first.json': { meta: meta },
        '/stremio-classics/stream/movie/iaf-first.json': { streams: [{ name: 'Archive', url: pages + '/media/first.mp4' }] },
        '/stremio-classics/subtitles/movie/iaf-first.json': { subtitles: [{ id: 'en', lang: 'en', url: pages + '/media/first.en.vtt' }] }
    } };
    f.host = {
        capabilities: { originGrants: true, httpMetadata: true, search: true, downloads: true },
        emit: () => undefined,
        log: (level, message, fields) => f.logs.push({ level: level, message: message, fields: fields }),
        http: (url, request) => {
            f.requests.push(url);
            if (request && request.method === 'HEAD') return Promise.resolve({ status: 200, body: '', headers: {
                'content-type': 'video/mp4', 'content-length': '1234' } });
            const file = url.startsWith(pages) && f.files[url.slice(pages.length)];
            return Promise.resolve(file ? reply(file) : { status: 404, body: '<html>Not Found</html>' });
        }
    };
    return f;
}
function paths(f, part) { return f.requests.filter(url => url.indexOf(part) >= 0).map(url => url.slice(site.length)); }
// The published add-on with a subtitles resource added, so every resource request meets the static host.
function classicsAddon() {
    const manifest = copy(real.classics.manifest);
    manifest.resources = manifest.resources.concat('subtitles');
    return { url: real.classics.transportUrl, manifest: manifest };
}

// Stremio leaves extras out of a path that has none, skip included on a catalogue's first page, so a static host
// that publishes ia-classics.json and ia-classics/skip=100.json serves every request. A page it does not have is
// an error Spool can retry, never an empty library.
function staticHostCatalogue() {
    const f = staticHost();
    let source = createSource({}, f.host), parent;
    return source.inspectConnections({ addons: [real.classics.transportUrl] }, f.host).then(() => {
        equal(paths(f, '/catalog/'), ['/catalog/movie/ia-classics.json'], 'setup probes the first page the library asks for');
        source = createSource({ addons: [classicsAddon()], approvedOrigins: [pages] }, f.host);
        parent = source.libraries({}).items[0].id;
        return source.browse({ parentId: parent, limit: 2 }, f.host);
    }).then(page => {
        equal(page.items.map(entry => entry.title), ['First Classic', 'Second Classic'], 'the first page lists');
        return source.browse({ parentId: parent, limit: 2, cursor: page.cursor }, f.host);
    }).then(page => {
        equal(page.items.map(entry => entry.title), ['Third Classic'], 'later pages carry skip');
        return source.browse({ parentId: parent, limit: 2, cursor: page.cursor }, f.host);
    }).then(page => {
        equal([page.items, page.exhausted], [[], true], 'an empty page ends the catalogue');
        equal(paths(f, '/catalog/').slice(1), ['/catalog/movie/ia-classics.json', '/catalog/movie/ia-classics/skip=2.json',
            '/catalog/movie/ia-classics/skip=3.json'], 'catalogue paths as Stremio requests them');
        return source.details({ itemId: film, videoPreviews: false }, f.host);
    }).then(value => {
        equal(value.item.title, 'First Classic', 'details read the meta file');
        return source.streams({ itemId: film }, f.host);
    }).then(result => source.resolve({ itemId: film, stream: result.items[0].id }, f.host)).then(result => {
        equal(result.streams.map(entry => entry.url), [pages + '/media/first.en.vtt'], 'add-on subtitles found');
        equal(paths(f, '/meta/').concat(paths(f, '/stream/'), paths(f, '/subtitles/')), ['/meta/movie/iaf-first.json',
            '/stream/movie/iaf-first.json', '/subtitles/movie/iaf-first.json'], 'meta, stream and subtitle paths carry no extra segment');
        check(!f.requests.some(url => /\/\.json|skip=0\b/.test(url)), 'no empty extra segment or leading skip on the wire');
        delete f.files['/stremio-classics/catalog/movie/ia-classics.json'];
        return rejects(() => source.browse({ parentId: parent, limit: 2 }, f.host), 'http_404');
    }).then(() => {
        equal(f.logs.filter(entry => entry.message === 'Stremio operation failed').map(entry => entry.fields),
            [{ operation: 'browse', code: 'http_404', addon: 'Classic Films 1900-1999' }], 'a failed read is logged by add-on name and code');
        check(JSON.stringify(f.logs).indexOf('lu70707') < 0, 'add-on URLs stay out of logs');
    });
}

// A static host publishes the add-on's own pages only (here four films each) and no page past the last. Spool's
// pages can be smaller: the rest of an add-on page is read from the same file, the next skip is where that page
// ends, and the missing page after the last ends the catalogue rather than failing it.
function staticHostPaging() {
    const f = staticHost(), films = Array.from({ length: 8 }, (_, index) => ({ id: 'iaf-' + index, type: 'movie', name: 'Classic ' + index }));
    f.files['/stremio-classics/catalog/movie/ia-classics.json'] = { metas: films.slice(0, 4) };
    f.files['/stremio-classics/catalog/movie/ia-classics/skip=4.json'] = { metas: films.slice(4) };
    delete f.files['/stremio-classics/catalog/movie/ia-classics/skip=2.json'];
    delete f.files['/stremio-classics/catalog/movie/ia-classics/skip=3.json'];
    const source = createSource({ addons: [classicsAddon()], approvedOrigins: [pages] }, f.host);
    const parent = source.libraries({}).items[0].id, titles = [];
    let count = 0;
    function next(cursor) {
        check(++count <= 8, 'paging ends');
        return source.browse({ parentId: parent, limit: 3, cursor: cursor }, f.host).then(page => {
            check(page.items.length <= 3, 'the host page size holds');
            page.items.forEach(entry => titles.push(entry.title));
            return page.exhausted ? page : next(page.cursor);
        });
    }
    return next(null).then(page => {
        equal([page.cursor, titles], [null, films.map(entry => entry.name)], 'every film once, in order, and then the end');
        equal(paths(f, '/catalog/'), ['/catalog/movie/ia-classics.json', '/catalog/movie/ia-classics.json',
            '/catalog/movie/ia-classics/skip=4.json', '/catalog/movie/ia-classics/skip=4.json', '/catalog/movie/ia-classics/skip=8.json'],
        'skip only at the add-on\'s page boundaries');
        equal(f.logs.filter(entry => entry.level === 'warn'), [], 'the end is not a failure');
    });
}

// Without an account every catalogue is a library. Titles lead with what the row lists, name its type unless the
// catalogue already does, and name a catalogue's add-on once.
function rowTitles() {
    // Any identifier is a valid catalogue type, including names Object.prototype holds.
    const odd = { id: 'odd', name: 'Odd', types: ['toString', 'constructor'], resources: ['catalog'], catalogs: [
        { type: 'toString', id: 'list', name: 'List' }, { type: 'constructor', id: 'shelf', name: 'Shelf' }] };
    const source = createSource({ addons: [{ url: 'https://cinemeta.example/manifest.json', manifest: real.cinemeta.manifest },
        classicsAddon(), { url: 'https://odd.example/manifest.json', manifest: odd }], approvedOrigins: [] }, staticHost().host);
    equal(source.libraries({}).items.map(entry => entry.title), ['Popular movies · Cinemeta', 'Popular series · Cinemeta',
        'Featured movies · Cinemeta', 'Featured series · Cinemeta', 'Classic Films 1900-1999', 'List · ToString · Odd',
        'Shelf · Constructor · Odd'], 'manual library titles');
}

function searchItemTypesContract() {
    const f = staticHost();
    f.host.capabilities.searchItemTypes = true;
    const addon = {
        url: site + '/manifest.json',
        manifest: {
            id: 'test.search', name: 'Searchable', version: '1.0.0', types: ['movie', 'series'],
            resources: ['catalog'], catalogs: [
                { type: 'movie', id: 'films', extra: [{ name: 'search', isRequired: true }] },
                { type: 'series', id: 'shows', extra: [{ name: 'search', isRequired: true }] }
            ]
        }
    };
    f.files['/stremio-classics/catalog/movie/films/search=pilot.json'] = { metas: [{ id: 'm1', type: 'movie', name: 'Pilot Film' }] };
    f.files['/stremio-classics/catalog/series/shows/search=pilot.json'] = { metas: [{ id: 's1', type: 'series', name: 'Pilot Show' }] };
    const source = createSource({ addons: [addon], approvedOrigins: [pages] }, f.host);
    const legacy = createSource({ addons: [addon], approvedOrigins: [pages] }, { capabilities: { search: true }, emit: () => {} });
    check(source.describe().capabilities.searchItemTypes === true && !legacy.describe().capabilities.searchItemTypes,
        'searchItemTypes is offered only when host declares it');
    return Promise.resolve(source.search({ query: 'pilot', limit: 10, includeItemTypes: ['Episode'] }, f.host)).then(episodes => {
        equal([episodes.items, episodes.exhausted, f.requests.length], [[], true, 0],
            'episode search skips non-episode catalogues with zero HTTP calls');
        return source.search({ query: 'pilot', limit: 10, excludeItemTypes: ['Movie'] }, f.host);
    }).then(shows => {
        equal(shows.items.map(entry => entry.title), ['Pilot Show'], 'excluded movies leave shows');
        equal(paths(f, '/catalog/'), ['/catalog/series/shows/search=pilot.json'], 'film catalogue is not requested');
        return source.search({ query: 'pilot', limit: 301, includeItemTypes: ['Movie'] }, f.host);
    }).then(movies => {
        equal(movies.items.map(entry => entry.title), ['Pilot Film'], 'including movies skips shows');
        const kinds = ['movie', 'album', 'series', 'collection'];
        addon.manifest.types = kinds;
        addon.manifest.catalogs = kinds.map(type => ({ type: type, id: type, extra: [{ name: 'search' }] }));
        for (const type of kinds)
            f.files['/stremio-classics/catalog/' + type + '/' + type + '/search=Love.json'] = {
                metas: Array.from({ length: type === 'movie' ? 90 : 1 }, (_, i) =>
                    ({ id: type + i, type: type, name: 'Love ' + type + i }))
            };
        const busy = createSource({ addons: [addon], approvedOrigins: [pages] }, f.host);
        return busy.search({ query: 'Love', limit: 81, excludeItemTypes: ['Episode'] }, f.host).then(page => {
            equal(page.items.length, 81, 'full answer includes the overflow check');
            equal(page.items.slice(0, 4).map(row => row.title),
                ['Love movie0', 'Love album0', 'Love series0', 'Love collection0'], '90 films cannot hide another catalogue');
            return busy.search({ query: 'Love', limit: 301, includeItemTypes: ['Movie'] }, f.host);
        });
    }).then(page => {
        equal(page.items.length, 90, 'the film grid recovers every film');
    });
}

export function runCatalogueContract() {
    return sequence([staticHostCatalogue, staticHostPaging, rowTitles, searchItemTypesContract], run => run());
}
