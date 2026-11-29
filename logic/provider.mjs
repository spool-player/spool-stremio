// SPDX-License-Identifier: 0BSD
// Qt ES2020: account state belongs to this closure, never to module globals.
const video = /\.(mkv|mp4|m4v|mov|avi|webm|ogv|ts|m2ts|mpeg|mpg)$/i;
const finiteContainers = ['mkv', 'mp4', 'm4v', 'mov', 'avi', 'webm', 'ogv', 'ts', 'm2ts', 'mpeg', 'mpg'];
const infoHash = /^[a-f0-9]{40}$/i;
const hostErrors = new Set(['network_error', 'request_timeout', 'operation_timeout', 'cancelled',
    'action_cancelled', 'operation_cancelled', 'origin_denied', 'request_denied', 'request_limit', 'response_limit',
    'method_denied', 'header_denied', 'unsupported_capability', 'account_locked']);
function fail(code) { throw new Error(code); }
function cancelled(error) { return ['cancelled', 'action_cancelled', 'operation_cancelled', 'operation_timeout'].includes(error.message); }
function object(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function words(value) { return typeof value === 'string' && value.trim() ? value : undefined; }
function strings(value) { return Array.isArray(value) && value.every(entry => typeof entry === 'string'); }
function identifier(value) { return !!words(value) && value !== '.' && value !== '..' && !/[\uD800-\uDFFF]/u.test(value); }
function finiteSize(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : undefined;
    if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
    const decimal = value.replace(/^0+/, '');
    if (!decimal || decimal.length > 19 || decimal.length === 19 && decimal > '9223372036854775807') return undefined;
    const size = Number(decimal);
    return Number.isSafeInteger(size) ? size : decimal;
}
function ipv6(value) {
    const halves = value.split('::');
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const missing = 8 - left.length - right.length;
    if (halves.length > 2 || (halves.length === 1 ? missing !== 0 : missing <= 0)
        || left.concat(right).some(group => !/^[a-f0-9]{1,4}$/.test(group))) fail('invalid_url');
    const groups = left.concat(Array(missing).fill('0'), right).map(group => parseInt(group, 16));
    let start = 0, length = 1;
    for (let i = 0; i < groups.length;) {
        if (groups[i] !== 0) { ++i; continue; }
        let end = i + 1;
        while (groups[end] === 0) ++end;
        if (end - i > length) { start = i; length = end - i; }
        i = end;
    }
    const hex = groups.map(group => group.toString(16));
    const host = length > 1 ? hex.slice(0, start).join(':') + '::' + hex.slice(start + length).join(':') : hex.join(':');
    return { host: '[' + host + ']', local: host === '::1' || (groups[0] & 0xfe00) === 0xfc00
        || (groups[0] & 0xffc0) === 0xfe80 };
}
function cleanPath(path) {
    const parts = path.split('/');
    const result = [];
    parts.slice(1).forEach((part, index) => {
        const dots = part.replace(/%2e/ig, '.');
        if (dots !== '.' && dots !== '..') result.push(part);
        else {
            if (dots === '..') result.pop();
            if (index === parts.length - 2) result.push('');
        }
    });
    return '/' + result.join('/');
}
function parseUrl(value) {
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) fail('invalid_url');
    const text = value.trim();
    const match = /^(https?):\/\/(\[[a-f0-9:]+\]|[a-z0-9.-]+)(?::([0-9]+))?(\/[^?#]*)?(\?[^#]*)?$/i.exec(text);
    if (!match || /[\s\\]|%(?![a-f0-9]{2})/i.test(text)) fail('invalid_url');
    const scheme = match[1].toLowerCase(), port = Number(match[3]);
    if (match[3] && (port < 1 || port > 65535)) fail('invalid_url');
    let host = match[2].toLowerCase(), local = host === 'localhost';
    if (host.startsWith('[')) {
        const address = ipv6(host.slice(1, -1));
        host = address.host;
        local = address.local;
    } else {
        const labels = host.replace(/\.$/, '').split('.');
        if (host.length > 253 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) fail('invalid_url');
        if (labels.every(label => /^(?:\d+|0x[a-f0-9]+)$/.test(label))) {
            if (host.endsWith('.') || labels.length !== 4 || labels.some(label => !/^(?:0|[1-9]\d{0,2})$/.test(label) || Number(label) > 255))
                fail('invalid_url');
            const [a, b] = labels.map(Number);
            local = a === 127 || a === 10 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31
                || a === 169 && b === 254;
        }
    }
    if (scheme === 'http' && !local) fail('https_required');
    const origin = scheme + '://' + host + (port && port !== (scheme === 'https' ? 443 : 80) ? ':' + port : '');
    const path = cleanPath(match[4] || '/'), query = match[5] || '';
    return { url: origin + path + query, origin: origin, path: path, query: query };
}
function manifestUrl(value) {
    const url = parseUrl(value);
    if (url.query || !url.path.endsWith('/manifest.json')) fail('invalid_manifest_url');
    return url.url;
}
function serverUrl(value) {
    if (value === undefined || typeof value === 'string' && !value.trim()) return '';
    const url = parseUrl(value);
    if (url.query) fail('invalid_server_url');
    return url.url.replace(/\/$/, '');
}
function originUrl(value) {
    const url = parseUrl(value);
    if (!/^https?:\/\/[^/?#]+\/?$/i.test(value.trim())) fail('invalid_origin');
    return url.origin;
}
function setupUrls(args) {
    if (!Array.isArray(args.addons) || !args.addons.length || args.addons.length > 8) fail('addons_required');
    const urls = args.addons.map(manifestUrl);
    if (new Set(urls).size !== urls.length) fail('duplicate_addon');
    if (args.imageOrigins !== undefined && !Array.isArray(args.imageOrigins)) fail('invalid_origin');
    const server = serverUrl(args.server);
    return { urls: urls, server: server, serverOrigin: server ? parseUrl(server).origin : '',
        imageOrigins: (args.imageOrigins || []).map(originUrl) };
}
function key(parts) { return JSON.stringify(parts); }
function unpack(id, length) {
    if (typeof id !== 'string') fail('invalid_item_id');
    let parts;
    try { parts = JSON.parse(id); } catch (_) { fail('invalid_item_id'); }
    if (!Array.isArray(parts) || (parts.length !== length && !(length === 2 && parts.length === 3 && parts[0] === 'series'))
        || parts.some(part => !identifier(part))) fail('invalid_item_id');
    return parts;
}
function bounded(value, maximum, fallback) {
    const number = value === undefined || value === null ? fallback
        : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(number) || number < 0 || number > maximum) fail('invalid_pagination');
    return number;
}
function localPage(values, args, convert) {
    const offset = bounded(args.cursor, 1000000, 0), limit = Math.max(1, bounded(args.limit, 100, 50));
    const end = offset + limit;
    const exhausted = end >= Math.min(values.length, 1000001);
    return { items: values.slice(offset, end).map(convert), exhausted: exhausted, cursor: exhausted ? null : String(end) };
}
function catalogFingerprint(rows) {
    const ids = JSON.stringify(rows.map(row => object(row) && typeof row.id === 'string' ? row.id : null));
    let hash = 0;
    for (let index = 0; index < ids.length; ++index) hash = (Math.imul(hash, 31) + ids.charCodeAt(index)) >>> 0;
    return hash;
}
function supports(addon, resource, type, id) {
    return addon.manifest.resources.some(entry => {
        if (typeof entry === 'string') return entry === resource && addon.manifest.types.indexOf(type) >= 0
            && (!addon.manifest.idPrefixes || addon.manifest.idPrefixes.some(prefix => id.startsWith(prefix)));
        return entry && entry.name === resource && (!entry.types || entry.types.indexOf(type) >= 0)
            && (!entry.idPrefixes || entry.idPrefixes.some(prefix => id.startsWith(prefix)));
    });
}
function catalogResource(manifest, catalog) {
    return manifest.resources.some(entry => entry === 'catalog' || entry.name === 'catalog'
        && (!entry.types || entry.types.includes(catalog.type)));
}
function extras(catalog) {
    if (catalog.extra !== undefined) return catalog.extra.map(extra => typeof extra === 'string' ? { name: extra } : extra);
    const required = catalog.extraRequired || [];
    return Array.from(new Set((catalog.extraSupported || []).concat(required))).map(name => ({ name: name, isRequired: required.includes(name) }));
}
function validateManifest(manifest) {
    if (!object(manifest) || !words(manifest.id) || !words(manifest.name) || !Array.isArray(manifest.resources)
        || !strings(manifest.types) || manifest.catalogs !== undefined && !Array.isArray(manifest.catalogs)
        || (manifest.catalogs || []).length > 32 || manifest.idPrefixes !== undefined && !strings(manifest.idPrefixes)
        || manifest.behaviorHints !== undefined && !object(manifest.behaviorHints)) fail('invalid_manifest');
    if (manifest.resources.some(entry => !words(entry) && (!object(entry) || !words(entry.name)
        || entry.types !== undefined && !strings(entry.types)
        || entry.idPrefixes !== undefined && !strings(entry.idPrefixes)))) fail('invalid_manifest');
    if (manifest.behaviorHints && manifest.behaviorHints.configurationRequired) fail('addon_configuration_required');
    if (!manifest.resources.some(entry => ['catalog', 'meta', 'stream', 'subtitles'].includes(typeof entry === 'string' ? entry : entry.name)))
        fail('unsupported_addon_resources');
    const seen = new Set();
    (manifest.catalogs || []).forEach(catalog => {
        if (!object(catalog) || !identifier(catalog.type) || !identifier(catalog.id)
            || catalog.extra !== undefined && !Array.isArray(catalog.extra)
            || catalog.extraSupported !== undefined && !strings(catalog.extraSupported)
            || catalog.extraRequired !== undefined && !strings(catalog.extraRequired)
            || extras(catalog).some(extra => !object(extra) || !words(extra.name)
                || extra.isRequired !== undefined && typeof extra.isRequired !== 'boolean')) fail('invalid_manifest');
        const id = key([catalog.type, catalog.id]);
        if (seen.has(id)) fail('invalid_manifest');
        seen.add(id);
    });
    return manifest;
}
function endpoint(addon, resource, type, id, extra) {
    return addon.url.slice(0, -'manifest.json'.length) + [resource, type, id].map(encodeURIComponent).join('/')
        + (extra ? '/' + extra : '') + '.json';
}
function redirectUrl(url, location) {
    if (typeof location !== 'string' || !location || /[\u0000-\u0020\u007f\\#]/.test(location)) fail('invalid_redirect');
    const base = parseUrl(url);
    const destination = /^[a-z][a-z0-9+.-]*:/i.test(location) ? location : location.startsWith('//')
        ? base.origin.split(':')[0] + ':' + location : location.startsWith('/')
            ? base.origin + location : base.origin + (location.startsWith('?') ? base.path
                : base.path.slice(0, base.path.lastIndexOf('/') + 1)) + location;
    try { return parseUrl(destination); } catch (_) { fail('invalid_redirect'); }
}
function request(host, url, options) {
    return Promise.resolve().then(() => host.http(url, options)).then(response => {
        if (!object(response) || !Number.isInteger(response.status) || response.status < 100 || response.status > 599)
            fail('invalid_response');
        return response;
    }, error => {
        const code = typeof error === 'string' ? error : error && error.message;
        fail(hostErrors.has(code) || typeof code === 'string' && /^http_[45][0-9]{2}$/.test(code) ? code : 'network_error');
    });
}
function isRedirect(status) { return [301, 302, 303, 307, 308].includes(status); }
function successful(response) {
    if (response.status < 200 || response.status >= 300) fail('http_' + response.status);
}
function json(host, url, options, allowed, redirects) {
    return request(host, url, options).then(response => {
        if (isRedirect(response.status)) {
            if (!allowed) fail('redirect_not_allowed');
            if ((redirects || 0) >= 3) fail('redirect_limit');
            const destination = redirectUrl(url, response.location);
            if (!allowed.includes(destination.origin)) fail('redirect_origin_not_allowed');
            return json(host, destination.url, options, allowed, (redirects || 0) + 1);
        }
        successful(response);
        let result;
        try { result = JSON.parse(response.body); } catch (_) { fail('invalid_response'); }
        if (!object(result)) fail('invalid_response');
        if (result.error) fail('addon_error');
        return result;
    });
}
function seriesType(type) { return type === 'series' ? 'Series' : type === 'movie' ? 'Movie' : 'Video'; }
function container(name) {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || '').split(/[?#]/)[0]);
    return match ? match[1].toLowerCase() : '';
}
function peerSources(stream, hash) {
    const candidates = (Array.isArray(stream.sources) ? stream.sources : [])
        .concat(Array.isArray(stream.announce) ? stream.announce : []);
    const sources = new Set();
    candidates.forEach(value => {
        if (typeof value !== 'string') return;
        const source = value.replace(/^tracker:/i, '');
        if (/^(?:https?|udp):\/\/(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?(?:[/?][^#]*)?$/i.test(source)
            && !/[\s\\\u0000-\u001f\u007f]/.test(source)) sources.add('tracker:' + source);
    });
    const useDht = candidates.some(value => typeof value === 'string' && value.toLowerCase() === 'dht:' + hash);
    return sources.size || useDht ? ['dht:' + hash].concat(Array.from(sources)) : [];
}
function streamHeaders(hints) {
    if (hints.proxyHeaders === undefined) return undefined;
    if (!object(hints.proxyHeaders)) fail('invalid_stream_headers');
    const headers = hints.proxyHeaders.request;
    if (headers === undefined) return undefined;
    const seen = new Set();
    if (!object(headers) || Object.keys(headers).some(name => {
        const key = name.toLowerCase();
        if (seen.has(key) || /^(host|content-length|connection|transfer-encoding|upgrade|proxy-.*)$/.test(key)) return true;
        seen.add(key);
        return !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,256}$/.test(name) || typeof headers[name] !== 'string'
            || /[\u0000-\u0008\u000a-\u001f\u007f]/.test(headers[name]);
    })) fail('invalid_stream_headers');
    return headers;
}
function log(host, level, message, fields) { host.log(level, message, fields); }

export function createSource(configuration, sourceHost) {
    const stored = object(configuration) ? configuration : {};
    const addons = [], approvedOrigins = [];
    let server = '';
    if (Array.isArray(stored.addons)) stored.addons.slice(0, 8).forEach(addon => {
        try {
            const url = manifestUrl(addon.url);
            if (!addons.some(entry => entry.url === url)) addons.push({ url: url, manifest: validateManifest(addon.manifest) });
        } catch (_) { }
    });
    if (Array.isArray(stored.approvedOrigins)) stored.approvedOrigins.forEach(value => {
        try { approvedOrigins.push(originUrl(value)); } catch (_) { }
    });
    try { server = serverUrl(stored.server); } catch (_) { }
    let config = { addons: addons, server: server, approvedOrigins: Array.from(new Set(approvedOrigins)) };
    const streams = new Map(), torrents = new Map(), torrentCreates = new Map(), metadata = new Map();
    let streamGeneration = 0, setupGeneration = 0;
    function current(snapshot) {
        if (config !== snapshot) fail('configuration_changed');
    }
    function addonJson(host, addon, resource, type, id, extra, snapshot) {
        current(snapshot);
        const allowed = snapshot.approvedOrigins.concat(parseUrl(addon.url).origin);
        return json(host, endpoint(addon, resource, type, id, extra), undefined, allowed).then(response => {
            current(snapshot);
            return response;
        });
    }
    function cached(cache, id, host, load, refresh) {
        const previous = cache.get(id);
        if (previous && previous.pending && Date.now() - previous.started < 15000) return previous.pending;
        if (previous && previous.value !== undefined && !refresh) return Promise.resolve(previous.value);
        const snapshot = config;
        const entry = { value: previous && previous.value, started: Date.now() };
        // Shared requests must outlive any one waiting operation's cancellation.
        const network = sourceHost.http ? sourceHost : host;
        entry.pending = Promise.resolve().then(() => {
            current(snapshot);
            return load(network, snapshot, entry.value);
        }).then(value => {
            current(snapshot);
            entry.value = value;
            entry.pending = undefined;
            return value;
        }, error => {
            entry.pending = undefined;
            if (entry.value === undefined && cache.get(id) === entry) cache.delete(id);
            throw error;
        });
        cache.delete(id);
        if (cache.size >= 128) cache.delete(cache.keys().next().value);
        cache.set(id, entry);
        return entry.pending;
    }
    function approved(url) {
        try { return config.approvedOrigins.indexOf(parseUrl(url).origin) >= 0; } catch (_) { return false; }
    }
    function image(url) {
        try {
            const parsed = parseUrl(url);
            return config.approvedOrigins.includes(parsed.origin) ? parsed.url : undefined;
        } catch (_) { return undefined; }
    }
    function item(meta, type) {
        if (!object(meta) || !identifier(meta.id)) return undefined;
        const title = words(meta.name) || words(meta.title);
        if (!title) return undefined;
        const result = { id: key([type, meta.id]), title: title, type: seriesType(type),
            overview: words(meta.description) || '', posterTag: image(meta.poster), backdropTag: image(meta.background),
            logoTag: image(meta.logo), genres: Array.isArray(meta.genres) ? meta.genres.filter(words) : [] };
        const release = words(meta.releaseInfo);
        const year = release && /^\d{4}\b/.test(release) ? Number(release.slice(0, 4))
            : typeof meta.year === 'number' || typeof meta.year === 'string' && /^\d{4}$/.test(meta.year) ? Number(meta.year) : 0;
        if (year > 1800 && year < 3000) result.year = year;
        const rating = typeof meta.imdbRating === 'number' || words(meta.imdbRating) ? Number(meta.imdbRating) : 0;
        if (rating > 0 && rating <= 10) result.communityRating = rating;
        return result;
    }
    function catalogs(search) {
        const rows = [];
        config.addons.forEach(addon => (addon.manifest.catalogs || []).forEach(catalog => {
            if (!catalogResource(addon.manifest, catalog)) return;
            const fields = extras(catalog);
            const required = fields.filter(extra => extra.isRequired && extra.name !== 'skip');
            if (search ? fields.some(extra => extra.name === 'search') && required.every(extra => extra.name === 'search') : !required.length)
                rows.push({ addon: addon, catalog: catalog, skip: fields.some(extra => extra.name === 'skip') });
        }));
        return rows;
    }
    function capabilities() {
        const declared = sourceHost.capabilities || {}, offers = {};
        if (declared.originGrants === true) offers.originGrants = true;
        if (declared.httpMetadata === true) offers.httpMetadata = true;
        if (declared.search === true && catalogs(true).length) offers.search = true;
        if (declared.downloads === true && config.addons.some(addon => addon.manifest.resources.some(resource =>
            (typeof resource === 'string' ? resource : resource.name) === 'stream'))) offers.downloads = true;
        return offers;
    }
    function catalogId(row) { return key([String(config.addons.indexOf(row.addon)), row.catalog.type, row.catalog.id]); }
    function catalogPage(args, host, search) {
        const snapshot = config;
        const all = catalogs(search);
        const selected = args.parentId ? all.filter(row => catalogId(row) === args.parentId) : all;
        if (args.parentId && !selected.length) fail('catalog_unavailable');
        const limit = Math.max(1, bounded(args.limit, 100, 50));
        let index = 0, offset = 0, previous;
        if (args.cursor !== undefined && args.cursor !== null) {
            let cursor;
            try { cursor = JSON.parse(args.cursor); } catch (_) { fail('invalid_pagination'); }
            if (!Array.isArray(cursor) || cursor.length < 2 || cursor.length > 3 || !cursor.every(Number.isInteger)) fail('invalid_pagination');
            index = bounded(cursor[0], selected.length, 0); offset = bounded(cursor[1], 1000000, 0);
            if (cursor.length === 3) previous = bounded(cursor[2], 0xffffffff, 0);
        }
        if (index >= selected.length) return { items: [], exhausted: true, cursor: null };
        const row = selected[index];
        const extra = [];
        if (search) {
            if (typeof args.query !== 'string') fail('invalid_search');
            try { extra.push('search=' + encodeURIComponent(args.query)); } catch (_) { fail('invalid_search'); }
        }
        if (row.skip) extra.push('skip=' + offset);
        return addonJson(host, row.addon, 'catalog', row.catalog.type, row.catalog.id, extra.join('&'), snapshot).then(response => {
            if (!Array.isArray(response.metas)) fail('invalid_catalog');
            const rows = row.skip ? response.metas : response.metas.slice(offset);
            const fingerprint = row.skip && rows.length ? catalogFingerprint(rows) : undefined;
            // An add-on that ignores skip would otherwise keep the catalogue open indefinitely.
            const repeated = fingerprint !== undefined && fingerprint === previous;
            const items = [];
            let consumed = 0;
            while (!repeated && consumed < rows.length && items.length < limit) {
                const value = item(rows[consumed++], row.catalog.type);
                if (value) items.push(value);
            }
            const end = offset + consumed;
            const more = !repeated && end <= 1000000 && (row.skip ? consumed > 0 : consumed < rows.length);
            const next = more ? row.skip ? [index, end, fingerprint] : [index, end] : [index + 1, 0];
            const exhausted = next[0] >= selected.length;
            return { items: items, exhausted: exhausted, cursor: exhausted ? null : JSON.stringify(next) };
        });
    }
    function meta(args, host) {
        const parts = unpack(args.itemId, 2);
        if (parts.length !== 2) fail('invalid_item_id');
        return cached(metadata, key(parts), host, (network, snapshot) => {
            const candidates = snapshot.addons.filter(addon => supports(addon, 'meta', parts[0], parts[1]));
            function next(index, failure) {
                if (index >= candidates.length) fail(failure || 'metadata_unavailable');
                return addonJson(network, candidates[index], 'meta', parts[0], parts[1], '', snapshot).then(response => {
                    if (response.meta === undefined || response.meta === null) return next(index + 1, failure);
                    if (item(response.meta, parts[0]) && response.meta.id === parts[1]) return response.meta;
                    return next(index + 1, failure || 'invalid_metadata');
                }, error => {
                    if (cancelled(error) || error.message === 'configuration_changed') throw error;
                    return next(index + 1, failure || (error.message === 'http_404' ? '' : error.message));
                });
            }
            return next(0);
        });
    }
    function episodesOf(parent) {
        if (!Array.isArray(parent.videos)) return [];
        const seen = new Set();
        return parent.videos.filter(entry => {
            if (!object(entry) || !identifier(entry.id) || seen.has(entry.id)) return false;
            seen.add(entry.id);
            return true;
        });
    }
    function episodeNumber(value) {
        if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
        return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    }
    function episodeItem(entry, parent, parentId) {
        const season = episodeNumber(entry.season), episode = episodeNumber(entry.episode);
        return { id: key(['series', entry.id, unpack(parentId, 2)[1]]),
            title: words(entry.title) || words(entry.name) || (episode === undefined ? 'Episode' : 'Episode ' + episode),
            type: 'Episode', seriesId: parentId, seriesName: words(parent.name) || words(parent.title),
            seasonId: season === undefined ? undefined : key([parentId, String(season)]), season: season, episode: episode,
            overview: words(entry.overview) || '', thumbTag: image(entry.thumbnail), posterTag: image(parent.poster),
            premiereDate: words(entry.released) };
    }
    function detail(args, host) {
        const parts = unpack(args.itemId, 2);
        if (parts.length === 3) {
            const parentId = key([parts[0], parts[2]]);
            return meta({ itemId: parentId }, host).then(parent => {
                const entry = episodesOf(parent).find(video => video.id === parts[1]);
                if (!entry) fail('metadata_unavailable');
                return episodeItem(entry, parent, parentId);
            });
        }
        return meta(args, host).then(value => item(value, parts[0]));
    }
    function streamList(args, host, refresh) {
        const parts = unpack(args.itemId, 2);
        return cached(streams, key(parts), host, (network, snapshot, previous) => {
            const candidates = snapshot.addons.filter(addon => supports(addon, 'stream', parts[0], parts[1]));
            const rows = [], errors = [];
            const prior = new Map((previous || []).map(row => [row.identity, row.id]));
            const seen = new Set();
            let chain = Promise.resolve();
            candidates.forEach((addon, addonIndex) => {
                chain = chain.then(() => addonJson(network, addon, 'stream', parts[0], parts[1], '', snapshot)).then(response => {
                    if (!Array.isArray(response.streams)) fail('invalid_streams');
                    response.streams.forEach((stream, index) => {
                        if (!object(stream) || !Object.keys(stream).length) return;
                        const identity = key([addonIndex, stream]);
                        if (seen.has(identity)) return;
                        seen.add(identity);
                        const torrent = !stream.url && typeof stream.infoHash === 'string' && infoHash.test(stream.infoHash);
                        let direct, headers, reason = '';
                        try { direct = parseUrl(stream.url); } catch (_) { }
                        if (direct) {
                            try { headers = streamHeaders(object(stream.behaviorHints) ? stream.behaviorHints : {}); }
                            catch (error) { reason = error.message; }
                        } else if (torrent && !snapshot.server) reason = 'streaming_server_required';
                        else if (!torrent) reason = 'unsupported_stream';
                        rows.push({ id: prior.get(identity) || String(++streamGeneration), identity: identity,
                            title: words(stream.name) || words(stream.title) || 'Stream ' + (index + 1),
                            detail: words(stream.description) || words(stream.title) || '', addon: addon.manifest.name,
                            direct: direct, headers: headers, kind: torrent ? 'Torrent' : direct ? 'HTTP' : 'Unsupported',
                            disabled: !!reason, reason: reason, stream: stream });
                    });
                }).catch(error => {
                    if (cancelled(error) || error.message === 'configuration_changed') throw error;
                    errors.push(error.message);
                    log(network, 'warn', 'Add-on stream request failed', { code: error.message });
                });
            });
            return chain.then(() => {
                if (!rows.length && errors.length) fail(errors[0]);
                log(network, 'debug', 'Loaded stream choices', { count: rows.length, failedAddons: errors.length });
                return rows;
            });
        }, refresh).then(rows => {
            if (!rows.length) fail('nothing_to_play');
            return rows;
        });
    }
    function chosen(args, host) {
        return streamList(args, host).then(rows => {
            const choice = rows.find(row => row.id === args.stream);
            if (!choice) fail('selected_variant_unavailable');
            if (choice.disabled) fail(choice.reason);
            return choice;
        });
    }
    function torrentFiles(choice, host) {
        if (choice.kind !== 'Torrent') fail('unsupported_stream');
        if (!config.server) fail('streaming_server_required');
        const stream = choice.stream;
        const hash = stream.infoHash.toLowerCase();
        return cached(torrents, hash, host, (network, snapshot) => {
            const base = snapshot.server + '/' + hash;
            const sources = peerSources(stream, hash);
            const body = { torrent: { infoHash: hash }, guessFileIdx: false };
            if (sources.length) body.peerSearch = { sources: sources, min: 40, max: 200 };
            return cached(torrentCreates, hash, network, service => json(service, base + '/create', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            })).then(() => {
                current(snapshot);
                return json(network, base + '/stats.json').catch(error => {
                    if (config === snapshot && error.message === 'http_404') torrentCreates.delete(hash);
                    throw error;
                });
            }).then(stats => {
                if (!Array.isArray(stats.files)) fail('torrent_metadata_unavailable');
                const rows = [];
                stats.files.forEach((file, index) => {
                    if (object(file) && typeof file.name === 'string' && video.test(file.name)) rows.push({ id: String(index),
                        title: file.name, size: finiteSize(file.length) || 0, container: container(file.name) });
                });
                if (!stats.files.length) fail('torrent_metadata_unavailable');
                if (!rows.length) fail('torrent_no_video_files');
                return rows;
            });
        }).then(rows => rows.map(row => Object.assign({}, row, { recommended: String(stream.fileIdx) === row.id })));
    }
    function target(choice, fileId, host, snapshot) {
        current(snapshot);
        if (choice.kind === 'Torrent') return torrentFiles(choice, host).then(files => {
            current(snapshot);
            if (typeof fileId !== 'string' && !Number.isSafeInteger(fileId)) fail('selected_variant_unavailable');
            const file = files.find(row => row.id === String(fileId));
            if (!file) fail('selected_variant_unavailable');
            const url = snapshot.server + '/' + choice.stream.infoHash.toLowerCase() + '/' + file.id;
            return { url: url, origin: parseUrl(url).origin, container: file.container, size: file.size, variantId: choice.id + ':' + file.id };
        });
        const parsed = choice.direct, hints = choice.stream.behaviorHints || {};
        const format = container(parsed.path);
        const selected = ['m3u8', 'mpd'].includes(format) ? format : container(words(hints.filename)) || format;
        return Promise.resolve({ url: parsed.url, origin: parsed.origin, container: selected,
            headers: choice.headers, variantId: choice.id });
    }
    function subtitles(args, choice, origin, host, snapshot) {
        const parts = unpack(args.itemId, 2);
        const rows = [], seen = new Set();
        let expired = false;
        function append(entries) {
            if (expired || !Array.isArray(entries)) return;
            entries.forEach(entry => {
                if (!object(entry) || rows.length >= 64) return;
                let parsed;
                try { parsed = parseUrl(entry.url); } catch (_) { return; }
                if (parsed.origin !== origin || seen.has(parsed.url)) return;
                seen.add(parsed.url);
                const language = words(entry.lang);
                rows.push({ index: rows.length, type: 'Subtitle', external: true, url: parsed.url,
                    language: language && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language) ? language : undefined,
                    title: words(entry.title) });
            });
        }
        append(choice.stream.subtitles);
        const candidates = snapshot.addons.filter(addon => supports(addon, 'subtitles', parts[0], parts[1]));
        function found() { return rows.length ? rows.slice() : undefined; }
        if (!candidates.length || rows.length >= 64) return Promise.resolve(found());
        let chain = Promise.resolve();
        candidates.forEach(addon => {
            chain = chain.then(() => {
                if (!expired && rows.length < 64) return addonJson(host, addon, 'subtitles', parts[0], parts[1], '', snapshot);
                return undefined;
            }).then(response => {
                if (response) append(response.subtitles);
            }, error => {
                if (cancelled(error) || error.message === 'configuration_changed') throw error;
                if (!expired) log(host, 'warn', 'Add-on subtitle request failed', { code: error.message });
            });
        });
        if (!host.delay) return chain.then(found);
        // Leave time to settle the playback operation when optional add-ons stall.
        function finish() {
            expired = true;
            return found();
        }
        return Promise.race([chain.then(found), host.delay(2000).then(finish, finish)]);
    }
    function resolve(args, host, download) {
        if (download && args.mode !== 'original') fail('download_transcode_unavailable');
        if (!download && args.forceTranscode) fail('transcode_unavailable');
        const snapshot = config;
        unpack(args.itemId, 2);
        if (!args.stream) return Promise.resolve({ pick: { kind: 'stream', itemId: args.itemId, download: !!download } });
        return chosen(args, host).then(choice => {
            current(snapshot);
            if (choice.kind === 'Torrent' && (args.file === undefined || args.file === null)) return { pick: { kind: 'torrent', itemId: args.itemId,
                stream: args.stream, download: !!download } };
            return target(choice, args.file, host, snapshot).then(result => {
                current(snapshot);
                if (!approved(result.url)) return { pick: { kind: 'consent', itemId: args.itemId, stream: args.stream,
                    file: args.file === undefined ? null : args.file, origin: result.origin, download: !!download } };
                return request(host, result.url, { method: 'HEAD', headers: result.headers,
                    responseHeaders: ['content-type', 'content-length'] }).then(response => {
                    current(snapshot);
                    if (isRedirect(response.status)) fail('redirect_not_allowed');
                    if (response.status === 405 || response.status === 501) fail('media_head_unsupported');
                    successful(response);
                    if (response.status === 204 || response.status === 205) fail('media_empty');
                    const headers = response.headers || {};
                    const contentType = String(headers['content-type'] || '').toLowerCase();
                    const contentLength = headers['content-length'];
                    if (response.status === 200 && (contentLength === 0 || typeof contentLength === 'string'
                        && /^0+$/.test(contentLength))) fail('media_empty');
                    const finite = finiteContainers.indexOf(result.container) >= 0
                        && !/mpegurl|text\/|json|xml/.test(contentType);
                    // A manifest's length describes its playlist, not the media it references.
                    const size = finite ? result.size || (response.status === 200
                        ? finiteSize(contentLength) : undefined) : undefined;
                    if (download) {
                        if (!Number.isSafeInteger(size) || size <= 0) fail('download_not_finite');
                        return { url: result.url, headers: result.headers, container: result.container,
                            size: size };
                    }
                    return subtitles(args, choice, result.origin, host, snapshot).then(tracks => {
                        current(snapshot);
                        return { url: result.url, headers: result.headers, container: result.container, streams: tracks,
                            variantId: result.variantId, playMethod: 'DirectPlay',
                            source: size ? { bitrate: 0, width: 0, height: 0, sizeBytes: size } : undefined,
                            delivery: size ? { sizeBytes: size } : undefined };
                    });
                });
            });
        });
    }
    return {
        describe: () => ({ capabilities: capabilities() }),
        configuration: () => ({ configuration: config }),
        validateUrls: args => {
            const setup = setupUrls(args);
            return { addons: setup.urls.map(url => ({ url: url, origin: parseUrl(url).origin })),
                server: setup.server, serverOrigin: setup.serverOrigin, imageOrigins: setup.imageOrigins };
        },
        inspectConnections: (args, host) => {
            const setup = setupUrls(args);
            const allowed = setup.urls.map(url => parseUrl(url).origin).concat(setup.imageOrigins);
            const origins = [], addons = [], connections = [];
            function inspect(url, depth, name) {
                return request(host, url).then(response => {
                    if (!isRedirect(response.status)) return;
                    if (depth >= 3) fail('redirect_limit');
                    const target = redirectUrl(url, response.location);
                    if (!allowed.includes(target.origin)) {
                        if (origins.indexOf(target.origin) < 0) {
                            origins.push(target.origin);
                            connections.push({ origin: target.origin, addon: name, purpose: 'Companion catalogue' });
                        }
                        return;
                    }
                    return inspect(target.url, depth + 1, name);
                });
            }
            let chain = Promise.resolve();
            setup.urls.forEach(url => { chain = chain.then(() => json(host, url, undefined, allowed).then(manifest => {
                validateManifest(manifest);
                addons.push({ name: manifest.name, resources: manifest.resources.map(entry => typeof entry === 'string' ? entry : entry.name) });
                const catalog = (manifest.catalogs || []).find(entry => catalogResource(manifest, entry)
                    && !extras(entry).some(extra => extra.isRequired && extra.name !== 'skip'));
                if (catalog) return inspect(endpoint({ url: url }, 'catalog', catalog.type, catalog.id,
                    extras(catalog).some(extra => extra.name === 'skip') ? 'skip=0' : ''), 0, manifest.name);
            })); });
            return chain.then(() => ({ origins: origins, addons: addons, connections: connections }));
        },
        configure: (args, host) => {
            const setup = setupUrls(args);
            const generation = ++setupGeneration;
            const allowed = setup.urls.map(url => parseUrl(url).origin).concat(setup.imageOrigins);
            const addons = []; let chain = Promise.resolve();
            setup.urls.forEach(url => {
                chain = chain.then(() => {
                    if (generation !== setupGeneration) fail('configuration_changed');
                    return json(host, url, undefined, allowed);
                }).then(manifest => addons.push({ url: url, manifest: validateManifest(manifest) }));
            });
            const server = setup.server;
            if (server) chain = chain.then(() => {
                if (generation !== setupGeneration) fail('configuration_changed');
                return json(host, server + '/settings');
            }).then(settings => {
                if (!object(settings.values) || !words(settings.values.serverVersion)) fail('invalid_streaming_server');
            });
            return chain.then(() => {
                if (generation !== setupGeneration) fail('configuration_changed');
                config = { addons: addons, server: server,
                    approvedOrigins: Array.from(new Set(allowed.concat(setup.serverOrigin ? [setup.serverOrigin] : []))) };
                streams.clear();
                torrents.clear();
                torrentCreates.clear();
                metadata.clear();
                sourceHost.emit('configuration', config);
                sourceHost.emit('capabilitiesChanged', { capabilities: capabilities() });
                sourceHost.emit('changed', {});
                return { account: 'stremio', label: 'Stremio', detail: addons.length + ' add-ons', configuration: config };
            });
        },
        approveOrigin: args => {
            const origin = originUrl(args.origin);
            if (config.approvedOrigins.includes(origin)) return {};
            config.approvedOrigins = config.approvedOrigins.concat(origin);
            sourceHost.emit('configuration', { approvedOrigins: config.approvedOrigins });
            return {};
        },
        libraries: () => ({ items: catalogs(false).map(row => ({ id: catalogId(row), title: row.addon.manifest.name + ' · '
            + (words(row.catalog.name) || row.catalog.id), collectionType: row.catalog.type === 'series' ? 'tvshows' : 'movies' })) }),
        browse: (args, host) => catalogPage(args, host, false),
        search: (args, host) => catalogPage(args, host, true),
        details: (args, host) => detail(args, host).then(value => ({ item: value })),
        items: (args, host) => {
            const rows = []; let chain = Promise.resolve();
            (args.ids || []).forEach(id => {
                chain = chain.then(() => detail({ itemId: id }, host)).then(value => rows.push(value), error => {
                    if (!['metadata_unavailable', 'invalid_metadata'].includes(error.message)) throw error;
                });
            });
            return chain.then(() => ({ items: rows, cursor: null, exhausted: true }));
        },
        seasons: (args, host) => meta({ itemId: args.seriesId }, host).then(value => {
            const numbers = Array.from(new Set(episodesOf(value).map(entry => episodeNumber(entry.season)))).filter(number => number !== undefined);
            numbers.sort((a, b) => a - b);
            return localPage(numbers, args, number => ({
                id: key([args.seriesId, String(number)]), title: number === 0 ? 'Specials' : 'Season ' + number,
                type: 'Season', season: number, seriesId: args.seriesId }));
        }),
        episodes: (args, host) => meta({ itemId: args.seriesId }, host).then(value => {
            const season = args.seasonId ? unpack(args.seasonId, 2) : null;
            if (season && (season.length !== 2 || season[0] !== args.seriesId || episodeNumber(season[1]) === undefined)) fail('invalid_item_id');
            const videos = episodesOf(value).filter(entry => !season || episodeNumber(entry.season) === Number(season[1]));
            return localPage(videos, args, entry => episodeItem(entry, value, args.seriesId));
        }),
        streams: (args, host) => streamList(args, host, true).then(rows => ({ items: rows.map(row => ({ id: row.id, title: row.title,
            detail: row.detail, addon: row.addon, kind: row.kind, disabled: row.disabled, reason: row.reason })) })),
        files: (args, host) => {
            const snapshot = config;
            return chosen(args, host).then(choice => {
                current(snapshot);
                return torrentFiles(choice, host);
            }).then(rows => ({ items: rows }));
        },
        prepare: (args, host) => {
            const snapshot = config;
            return chosen(args, host).then(choice => target(choice, args.file, host, snapshot)).then(result => {
                current(snapshot);
                return { origin: result.origin, approved: approved(result.url), container: result.container };
            });
        },
        resolve: (args, host) => resolve(args, host, false),
        download: (args, host) => resolve(args, host, true)
    };
}
