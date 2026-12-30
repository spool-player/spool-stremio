// SPDX-License-Identifier: 0BSD
// Qt ES2020: account state belongs to this closure, never to module globals.
import { decodeWatched, getWatched, maxEpisodes, parseWatched, setWatched, sortedVideoIds, watchedAt } from './watched.mjs';
const video = /\.(mkv|mp4|m4v|mov|avi|webm|ogv|ts|m2ts|mpeg|mpg)$/i;
const finiteContainers = ['mkv', 'mp4', 'm4v', 'mov', 'avi', 'webm', 'ogv', 'ts', 'm2ts', 'mpeg', 'mpg'];
const infoHash = /^[a-f0-9]{40}$/i;
const hostErrors = new Set(['network_error', 'request_timeout', 'operation_timeout', 'cancelled',
    'action_cancelled', 'operation_cancelled', 'origin_denied', 'request_denied', 'request_limit', 'response_limit',
    'method_denied', 'header_denied', 'unsupported_capability', 'account_locked']);
// Stremio account mode. api.strem.io is a manifest origin, so sign-in needs no grant.
const api = 'https://api.strem.io/api/';
const libraryId = 'library';
const accountAddonLimit = 32, catalogueLimit = 96, addonCatalogueLimit = 32, companionLimit = 16, artworkOriginLimit = 16, libraryLimit = 10000;
const libraryPart = 500;
// Spool drops configuration events above 5000 nodes or 256 KiB; leave room for the other keys.
const addonNodes = 4000, addonBytes = 192 * 1024;
const ticksPerMs = 10000, progressWriteMs = 60000, libraryTtlMs = 30000, catalogueTtlMs = 300000;
// Companion probing stops well inside Spool's 15 s operation deadline.
const inspectMs = 8000;
// How far two readings of the server's clock for one play may lie apart, slow answers included.
const lateSlackMs = 60000;
const typeNouns = { movie: 'movies', series: 'series', channel: 'channels', tv: 'TV' };
const typeWords = { movie: /\b(movies?|films?)\b/i, series: /\b(series|shows?|tv)\b/i, channel: /\bchannels?\b/i, tv: /\btv\b/i };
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
    return { url: origin + path + query, origin: origin, path: path, query: query, local: local };
}
function manifestUrl(value) {
    const url = parseUrl(value);
    if (url.query || !url.path.endsWith('/manifest.json')) fail('invalid_manifest_url');
    return url.url;
}
// Account transport URLs may carry configuration in a query; stremio-core keeps it after each resource path.
function accountManifestUrl(value) {
    const url = parseUrl(value);
    if (!url.path.endsWith('/manifest.json')) fail('invalid_manifest_url');
    return url.url;
}
function addonOrigin(addon) { return parseUrl(addon.url).origin; }
function unique(values) { return values.filter((value, index) => values.indexOf(value) === index); }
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
// A media grant is an exact origin, or a registrable domain the host granted with every server under it
// (Spool checks it against the Public Suffix List). A domain covers only HTTPS on the default port outside the
// local network: a host named exactly the domain or ending in "." and the domain.
const grantDomain = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function mediaGrant(value) { return typeof value === 'string' && grantDomain.test(value) ? value : originUrl(value); }
function covers(domain, destination) {
    const host = /^https:\/\/([a-z0-9.-]+)$/.exec(destination.origin);
    return grantDomain.test(domain) && !!host && consentable(destination) && (host[1] === domain || host[1].endsWith('.' + domain));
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
function fingerprint(text) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; ++index) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    return (hash >>> 0).toString(36);
}
// Names a stream so that a later list, also after a restart, finds the same file: the add-on, its release group,
// the file, and the very link. Links expire and change their place in the list, and one in a saved ID could hold a
// key, so all of it is hashed. The file part is empty where nothing but the link tells files apart.
function streamId(addonId, stream) {
    const hints = object(stream.behaviorHints) ? stream.behaviorHints : {};
    const url = words(stream.url) || '', query = url.indexOf('?');
    const said = [words(stream.name), words(stream.title), words(stream.description)].join('\n').slice(0, 500);
    const file = typeof stream.infoHash === 'string' ? key([stream.infoHash.toLowerCase(), String(stream.fileIdx)])
        : words(hints.filename) ? key([words(hints.filename), finiteSize(hints.videoSize)])
            : query < 0 || said.trim() ? key([query < 0 ? url : url.slice(0, query), said]) : '';
    return [addonId, words(hints.bingeGroup) || '', file, url].map(part => part && fingerprint(part)).join('.');
}
// stremio-core's is_resource_supported: a resource object names its own types (none means none) and
// replaces the manifest's ID prefixes; an empty prefix list accepts every ID.
function prefixed(prefixes, id) { return !prefixes || !prefixes.length || prefixes.some(prefix => id.startsWith(prefix)); }
function supports(addon, resource, type, id) {
    return addon.manifest.resources.some(entry => typeof entry === 'string'
        ? entry === resource && addon.manifest.types.includes(type) && prefixed(addon.manifest.idPrefixes, id)
        : entry.name === resource && !!entry.types && entry.types.includes(type) && prefixed(entry.idPrefixes, id));
}
function extras(catalog) {
    if (Array.isArray(catalog.extra)) return catalog.extra.map(extra => typeof extra === 'string' ? { name: extra } : extra);
    const required = strings(catalog.extraRequired) ? catalog.extraRequired : [];
    return Array.from(new Set((strings(catalog.extraSupported) ? catalog.extraSupported : []).concat(required)))
        .map(name => ({ name: name, isRequired: required.includes(name) }));
}
// stremio-core serializes a manifest with every absent optional field as null (contactEmail, description, logo,
// background, idPrefixes, a resource's types and idPrefixes, a catalogue's name), and a Stremio account stores
// each add-on's manifest that way. Null means absent here, as in stremio-core's parser (behaviorHints, extra and
// an extra's options read null as absent there too), so nothing past this point sees a null field.
function absent(value) {
    if (!object(value)) return value;
    const result = {};
    Object.keys(value).forEach(name => {
        if (value[name] !== null && name !== '__proto__') result[name] = value[name];
    });
    return result;
}
function normalizeManifest(manifest) {
    const result = absent(manifest);
    if (!object(result)) return result;
    if (object(result.behaviorHints)) result.behaviorHints = absent(result.behaviorHints);
    if (Array.isArray(result.resources)) result.resources = result.resources.map(absent);
    if (Array.isArray(result.catalogs)) result.catalogs = result.catalogs.map(catalog => {
        const entry = absent(catalog);
        if (object(entry) && Array.isArray(entry.extra)) entry.extra = entry.extra.map(absent);
        return entry;
    });
    return result;
}
// A manifest Spool cannot read fails with a code naming its part, and the field, for the log.
function invalid(code, field) {
    const error = new Error(code);
    error.field = field;
    throw error;
}
// Strict where stremio-core's parser is (a malformed resource or catalogue fails the manifest), lenient
// where it is not: any number of catalogues, and a repeated catalogue ID keeps its first entry.
function validateManifest(value, installed) {
    const manifest = normalizeManifest(value);
    if (!object(manifest)) fail('invalid_manifest');
    if (!words(manifest.id)) invalid('invalid_manifest_id', 'id');
    if (!words(manifest.name)) invalid('invalid_manifest_name', 'name');
    if (!strings(manifest.types)) invalid('invalid_manifest_types', 'types');
    if (!Array.isArray(manifest.resources)) invalid('invalid_manifest_resources', 'resources');
    if (manifest.idPrefixes !== undefined && !strings(manifest.idPrefixes)) invalid('invalid_manifest_id_prefixes', 'idPrefixes');
    if (manifest.behaviorHints !== undefined && !object(manifest.behaviorHints)) invalid('invalid_manifest_behavior_hints', 'behaviorHints');
    if (manifest.catalogs !== undefined && !Array.isArray(manifest.catalogs)) invalid('invalid_manifest_catalogs', 'catalogs');
    manifest.resources.forEach((entry, index) => {
        const field = 'resources[' + index + ']';
        if (words(entry)) return;
        if (!object(entry) || !words(entry.name)) invalid('invalid_manifest_resources', field);
        ['types', 'idPrefixes'].forEach(name => {
            if (entry[name] !== undefined && !strings(entry[name])) invalid('invalid_manifest_resources', field + '.' + name);
        });
    });
    // Stremio refuses to install such an add-on but uses one an account already has, as its stored manifest says.
    if (!installed && manifest.behaviorHints && manifest.behaviorHints.configurationRequired) fail('addon_configuration_required');
    const seen = new Set();
    const catalogs = (manifest.catalogs || []).filter((catalog, index) => {
        const field = 'catalogs[' + index + ']';
        if (!object(catalog)) invalid('invalid_manifest_catalogs', field);
        ['type', 'id'].forEach(name => {
            if (!identifier(catalog[name])) invalid('invalid_manifest_catalogs', field + '.' + name);
        });
        if (catalog.extra !== undefined && !Array.isArray(catalog.extra)) invalid('invalid_manifest_catalogs', field + '.extra');
        ['extraSupported', 'extraRequired'].forEach(name => {
            if (catalog[name] !== undefined && !strings(catalog[name])) invalid('invalid_manifest_catalogs', field + '.' + name);
        });
        extras(catalog).forEach((extra, position) => {
            if (!object(extra) || !words(extra.name) || extra.isRequired !== undefined && typeof extra.isRequired !== 'boolean')
                invalid('invalid_manifest_catalogs', field + (Array.isArray(catalog.extra) ? '.extra[' + position + ']' : '.extraSupported'));
        });
        const id = key([catalog.type, catalog.id]);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
    // Catalogues need no "catalog" resource: stremio-core plans catalogue requests from the list alone.
    if (!catalogs.length && !manifest.resources.some(entry => ['meta', 'stream', 'subtitles'].includes(typeof entry === 'string' ? entry : entry.name)))
        fail('unsupported_addon_resources');
    return Object.assign({}, manifest, { catalogs: catalogs });
}
// Persist only what requests use: option lists, artwork and descriptions can push a configuration
// event past Spool's bounds, which then drops it. Uncallable catalogues are left out.
function compactManifest(manifest) {
    const resources = manifest.resources.filter(entry => ['catalog', 'meta', 'stream', 'subtitles']
        .includes(typeof entry === 'string' ? entry : entry.name)).map(entry => typeof entry === 'string' ? entry
        : Object.assign({ name: entry.name }, entry.types ? { types: entry.types } : {}, entry.idPrefixes ? { idPrefixes: entry.idPrefixes } : {}));
    const result = { id: manifest.id, name: manifest.name, types: manifest.types, resources: resources,
        catalogs: manifest.catalogs.filter(catalog => extras(catalog).every(extra => !extra.isRequired || extra.name === 'skip'
            || extra.name === 'search')).slice(0, addonCatalogueLimit).map(catalog => {
            const fields = extras(catalog), entry = { type: catalog.type, id: catalog.id };
            const required = fields.filter(extra => extra.isRequired).map(extra => extra.name);
            if (words(catalog.name)) entry.name = catalog.name;
            if (fields.length) entry.extraSupported = fields.map(extra => extra.name);
            if (required.length) entry.extraRequired = required;
            return entry;
        }) };
    if (manifest.idPrefixes) result.idPrefixes = manifest.idPrefixes;
    return result;
}
// Counted the way Spool bounds event payloads: every value is a node, strings and keys are UTF-16.
function measure(value, total) {
    total.nodes += 1;
    if (typeof value === 'string') total.bytes += value.length * 2;
    else if (Array.isArray(value)) value.forEach(entry => measure(entry, total));
    else if (object(value)) Object.keys(value).forEach(name => {
        total.bytes += name.length * 2;
        measure(value[name], total);
    });
    return total;
}
function endpoint(addon, resource, type, id, extra) {
    const query = addon.url.indexOf('?');
    const base = query < 0 ? addon.url : addon.url.slice(0, query);
    return base.slice(0, -'manifest.json'.length) + [resource, type, id].map(encodeURIComponent).join('/')
        + (extra ? '/' + extra : '') + '.json' + (query < 0 ? '' : addon.url.slice(query));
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
// Spool may ask for a redirect host by name only when it is HTTPS outside the local network: an add-on must not be
// able to steer requests to plain HTTP or into the viewer's network. Stricter than parseUrl's local, which decides
// where plain HTTP is allowed: single-label and network-only names, special-purpose IPv4 ranges and any IPv6 address
// outside global unicast (2000::/3: not ::, IPv4-mapped or -compatible, NAT64, site-local or multicast) count too.
function consentable(destination) {
    if (!destination.origin.startsWith('https://') || destination.local) return false;
    const host = destination.origin.slice('https://'.length).replace(/:\d+$/, '').replace(/\.$/, '');
    if (host.startsWith('[')) return /^\[[23][0-9a-f]{3}:/.test(host);
    const ipv4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
    if (ipv4) {
        const a = Number(ipv4[1]), b = Number(ipv4[2]);
        return !(a === 0 || a === 100 && b >= 64 && b <= 127 || a === 192 && b === 0 || a === 198 && (b === 18 || b === 19) || a >= 224);
    }
    return host.indexOf('.') > 0 && !/(^|\.)(local|localhost|localdomain|internal|intranet|lan|home|corp|private|home\.arpa)$/.test(host);
}
// Spool runs four HTTP requests at once per host object (the source host, or one operation's) and refuses a
// fifth with request_denied. Home asks for every row at once, so requests past four wait for a free slot.
// Only shared reads and writes need a queue. Each operation already bounds its own fan-out.
// Never hold an operation host here: a cancelled request may never settle.
const httpSlots = 4;
function limited(host) {
    const queue = { active: 0, waiting: [] };
    const http = (url, options) => new Promise((resolve, reject) => {
        function start() {
            queue.active += 1;
            Promise.resolve().then(() => host.http(url, options)).then(resolve, reject).then(() => {
                queue.active -= 1;
                if (queue.waiting.length) queue.waiting.shift()();
            });
        }
        if (queue.active < httpSlots) start();
        else queue.waiting.push(start);
    });
    return Object.create(host, { http: { value: http } });
}
function request(host, url, options) {
    return Promise.resolve().then(() => host.http(url, options)).then(response => {
        if (!object(response) || !Number.isInteger(response.status) || response.status < 100 || response.status > 599)
            fail('invalid_response');
        return response;
    }, error => {
        const code = typeof error === 'string' ? error : error && error.message;
        const failure = new Error(hostErrors.has(code) || typeof code === 'string' && /^http_[45][0-9]{2}$/.test(code) ? code : 'network_error');
        // Within the four-request bound, a refusal means this device has no grant for the host.
        if (failure.message === 'request_denied') try { failure.origin = parseUrl(url).origin; } catch (_) { }
        throw failure;
    });
}
function isRedirect(status) { return [301, 302, 303, 307, 308].includes(status); }
function successful(response) {
    if (response.status < 200 || response.status >= 300) fail('http_' + response.status);
}
function json(host, url, options, allowed, redirects, blocked) {
    return request(host, url, options).then(response => {
        if (isRedirect(response.status)) {
            if (!allowed) fail('redirect_not_allowed');
            if ((redirects || 0) >= 3) fail('redirect_limit');
            const destination = redirectUrl(url, response.location);
            if (!allowed.includes(destination.origin)) {
                if (blocked) blocked(destination);
                fail('redirect_origin_not_allowed');
            }
            return json(host, destination.url, options, allowed, (redirects || 0) + 1, blocked);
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
// An add-on's credentials are for its stream host: a redirect to another host keeps only the other headers.
function crossOriginHeaders(headers) {
    if (!headers) return undefined;
    const kept = {};
    Object.keys(headers).forEach(name => {
        if (!/^(authorization|cookie)$/i.test(name)) kept[name] = headers[name];
    });
    return Object.keys(kept).length ? kept : undefined;
}
function log(host, level, message, fields) { host.log(level, message, fields); }
function errorCode(error) {
    const message = error && error.message;
    return typeof message === 'string' && /^[a-z0-9_]{1,64}$/.test(message) ? message : 'script_error';
}
function firstCatalog(manifest) {
    return (manifest.catalogs || []).find(entry => !extras(entry).some(extra => extra.isRequired && extra.name !== 'skip'));
}
// The probe asks for the page browsing asks for first: a static host serves only the pages it publishes.
function catalogProbe(addon, catalog) {
    return endpoint(addon, 'catalog', catalog.type, catalog.id, extras(catalog).some(extra => extra.name === 'skip' && extra.isRequired)
        ? 'skip=0' : '');
}
// Follows redirects within allowed origins and names the first destination outside them, uncontacted.
function companion(host, url, allowed, depth) {
    return request(host, url).then(response => {
        if (!isRedirect(response.status)) return undefined;
        if (depth >= 3) fail('redirect_limit');
        const target = redirectUrl(url, response.location);
        return allowed.includes(target.origin) ? companion(host, target.url, allowed, depth + 1) : target.origin;
    });
}
function pool(values, size, run) {
    let next = 0;
    function worker() {
        if (next >= values.length) return Promise.resolve();
        const value = values[next++];
        return Promise.resolve().then(() => run(value)).then(worker);
    }
    return Promise.all(Array.from({ length: Math.min(size, values.length) }, worker));
}
// Stremio answers {result} or {error:{code,message}}; messages never leave this function.
function apiError(error) {
    const message = typeof error.message === 'string' ? error.message : '';
    if (error.code === 1 || /session does not exist/i.test(message)) return 'http_401';
    if (error.wrongPass === true || error.code === 3 || /wrong passphrase|user not found/i.test(message)) return 'wrong_credentials';
    return 'stremio_error';
}
function apiCall(host, method, body, clock) {
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    if (clock) options.responseHeaders = ['date'];
    return request(host, api + method, options).then(response => {
        if (response.status >= 400) successful(response);
        if (clock) {
            clock.now = time(response.headers && response.headers.date);
            clock.receivedAt = Number.isSafeInteger(response.receivedAt) && response.receivedAt > 0 ? response.receivedAt : undefined;
        }
        let payload;
        try { payload = JSON.parse(response.body); } catch (_) { payload = undefined; }
        if (object(payload) && object(payload.error)) fail(apiError(payload.error));
        if (object(payload) && payload.error) fail('invalid_response');
        if (isRedirect(response.status)) fail('redirect_not_allowed');
        successful(response);
        if (!object(payload) || !Object.prototype.hasOwnProperty.call(payload, 'result')) fail('invalid_response');
        return payload.result;
    });
}
// Why an account add-on is not used, as a code the settings screen explains. Never its URL: it can hold keys.
// A manifest that fails validation names its part; any other failure is unexpected_error, never a manifest fault.
const skipReasons = ['local_files', 'legacy_addon', 'addon_configuration_required', 'https_required', 'invalid_url',
    'unsupported_addon_resources', 'invalid_manifest', 'invalid_manifest_id', 'invalid_manifest_name', 'invalid_manifest_types',
    'invalid_manifest_resources', 'invalid_manifest_id_prefixes', 'invalid_manifest_catalogs', 'invalid_manifest_behavior_hints',
    'duplicate_addon', 'addon_limit', 'unexpected_error'];
// The manifest field a skip names: a fixed name and positions, never anything the add-on wrote.
const skipField = /^[A-Za-z]{1,16}(?:\[\d{1,4}\](?:\.[A-Za-z]{1,16})?){0,2}$/;
const skippedLimit = 32;
function addonName(manifest) {
    const name = object(manifest) && words(manifest.name) ? manifest.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
    return name ? name.slice(0, 64) : 'Unnamed add-on';
}
function resourceNames(manifest) {
    return object(manifest) && Array.isArray(manifest.resources)
        ? manifest.resources.map(entry => object(entry) ? entry.name : entry).filter(words) : [];
}
function skippedEntry(manifest, failure) {
    const code = typeof failure === 'string' ? failure : failure && failure.message;
    const known = skipReasons.includes(code);
    const entry = { name: addonName(manifest), reason: known ? code : 'unexpected_error', streams: resourceNames(manifest).includes('stream') };
    if (known && object(failure) && typeof failure.field === 'string' && skipField.test(failure.field)) entry.field = failure.field;
    return entry;
}
function skippedList(values) {
    return Array.isArray(values) ? values.filter(entry => object(entry) && words(entry.name) && skipReasons.includes(entry.reason))
        .slice(0, skippedLimit).map(entry => {
            const kept = { name: entry.name.slice(0, 64), reason: entry.reason, streams: entry.streams === true };
            if (typeof entry.field === 'string' && skipField.test(entry.field)) kept.field = entry.field;
            return kept;
        }) : [];
}
function transportUrl(value) {
    if (typeof value === 'string' && /^https?:\/\/[^?#]*\/stremio\/v1\/?(?:[?#].*)?$/i.test(value.trim())) fail('legacy_addon');
    try { return accountManifestUrl(value); } catch (error) {
        fail(error.message === 'https_required' ? 'https_required' : 'invalid_url');
    }
}
// The account's add-ons in its order, minus those Spool cannot use, bounded to fit a configuration event.
// Every usable add-on is kept before any catalogue, so catalogue-heavy add-ons never crowd out streams.
function collectionAddons(result) {
    if (!object(result) || !Array.isArray(result.addons)) fail('invalid_response');
    const usable = [], skipped = [], seen = new Set();
    result.addons.forEach(descriptor => {
        const manifest = object(descriptor) ? descriptor.manifest : undefined;
        try {
            if (!object(manifest)) fail('invalid_manifest');
            if (manifest.id === 'org.stremio.local') fail('local_files');
            const url = transportUrl(descriptor.transportUrl);
            if (/\/local-addon\/manifest\.json$/.test(parseUrl(url).path)) fail('local_files');
            if (seen.has(url)) fail('duplicate_addon');
            usable.push({ url: url, manifest: compactManifest(validateManifest(manifest, true)) });
            seen.add(url);
        } catch (error) {
            skipped.push(skippedEntry(manifest, error));
        }
    });
    const addons = [], catalogs = [];
    let size = { nodes: 0, bytes: 0 };
    usable.forEach(addon => {
        const entries = addon.manifest.catalogs;
        addon.manifest.catalogs = [];
        const total = measure(addon, { nodes: size.nodes, bytes: size.bytes });
        if (addons.length >= accountAddonLimit || total.nodes > addonNodes || total.bytes > addonBytes) {
            skipped.push(skippedEntry(addon.manifest, 'addon_limit'));
            return;
        }
        size = total;
        addons.push(addon);
        catalogs.push(entries);
    });
    let count = 0, dropped = 0;
    addons.forEach((addon, index) => catalogs[index].forEach(catalog => {
        const total = measure(catalog, { nodes: size.nodes, bytes: size.bytes });
        if (count >= catalogueLimit || total.nodes > addonNodes || total.bytes > addonBytes) {
            ++dropped;
            return;
        }
        size = total;
        ++count;
        addon.manifest.catalogs.push(catalog);
    }));
    return { addons: addons, skipped: skipped.slice(0, skippedLimit), droppedCatalogs: dropped };
}
function logSkipped(host, found) {
    found.skipped.forEach(entry => log(host, 'info', 'Stremio add-on skipped', entry.field
        ? { addon: entry.name, code: entry.reason, field: entry.field } : { addon: entry.name, code: entry.reason }));
    if (found.droppedCatalogs) log(host, 'info', 'Stremio catalogues over the limit left out', { count: found.droppedCatalogs });
}
// Home rows show library titles verbatim, so each names its type unless the catalogue already does: "Popular movies".
function catalogTitle(catalog) {
    const name = words(catalog.name) || catalog.id;
    // Any identifier is a catalogue type, "toString" included: only the tables' own entries count.
    const known = Object.prototype.hasOwnProperty.call(typeNouns, catalog.type);
    if (known ? typeWords[catalog.type].test(name) : name.toLowerCase().indexOf(catalog.type.toLowerCase()) >= 0) return name;
    return known ? name + ' ' + typeNouns[catalog.type]
        : name + ' · ' + catalog.type.charAt(0).toUpperCase() + catalog.type.slice(1);
}
// The add-on follows what the row lists, which then survives a shortened title; a catalogue named after its add-on
// says the name once.
function sourcedTitle(row) {
    const title = catalogTitle(row.catalog), addon = row.addon.manifest.name;
    return (words(row.catalog.name) || row.catalog.id).trim().toLowerCase() === addon.trim().toLowerCase() ? title : title + ' · ' + addon;
}
function milliseconds(value) { return Number.isSafeInteger(value) && value > 0 ? value : 0; }
function ticks(value) {
    const result = milliseconds(value) * ticksPerMs;
    return Number.isSafeInteger(result) && result > 0 ? result : undefined;
}
function positionMs(value) {
    if (Number.isSafeInteger(value) && value >= 0) return Math.floor(value / ticksPerMs);
    if (typeof value !== 'string' || !/^\d{1,19}$/.test(value)) fail('invalid_position');
    const result = value.length > 4 ? Number(value.slice(0, -4)) : 0;
    if (!Number.isSafeInteger(result)) fail('invalid_position');
    return result;
}
// Qt does not preserve the input order of equal rows.
function stableSort(rows, compare) {
    const order = new Map(rows.map((row, i) => [row, i]));
    return rows.sort((a, b) => compare(a, b) || order.get(a) - order.get(b));
}
function time(value) {
    const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
}
function isoDate(value) { return time(value) ? value : undefined; }
// A time by this device's clock as the server's, whose Date has whole seconds.
function serverTime(deviceAt, clock, round) {
    const age = (clock.receivedAt || Date.now()) - deviceAt;
    return clock.now - Math.max(0, (round || Math.floor)(age / 1000)) * 1000;
}
// On an episode list from the first add-on for its title: the add-ons it was chosen from. No WeakSet or WeakMap holds
// this, because Qt 6.12's garbage collector leaves dead entries in both and the next lookup crashes.
const ticksOrder = Symbol('ticksOrder');
// Stremio's apps drop a whole title over one date that is not full RFC 3339, such as a bare day from an add-on.
function fullDate(value) {
    if (!value) return value;
    const date = new Date(value);
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value) && date.getUTCDate() === Number(value.slice(8, 10))) return value;
    return isFinite(date) ? date.toISOString() : null;
}
function libraryRecord(value) {
    return object(value) && identifier(value._id) && value._id.length <= 512 && identifier(value.type) && value.type.length <= 64
        && typeof value.name === 'string' && object(value.state) ? value : undefined;
}
// stremio-core's library is every entry not removed (a watched temporary entry stays); live entries
// never join Continue Watching.
function live(record) { return record.type === 'tv' || object(record.behaviorHints) && record.behaviorHints.isLive === true; }
function watched(record) { return milliseconds(record.state.timesWatched) > 0 || milliseconds(record.state.flaggedWatched) > 0; }
function itemTypes(value) {
    if (typeof value === 'string') return value.split(',').map(entry => entry.trim()).filter(entry => entry);
    return Array.isArray(value) ? value.filter(entry => typeof entry === 'string') : [];
}
// A Spool item ID as the Stremio library entry it belongs to: episodes record on their series.
// stremio-core's LibraryItem state; datastorePut replaces whole items, so writes always send every field.
function blankState() {
    return { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0,
        duration: 0, video_id: null, watched: null, noNotif: false };
}
function libraryTarget(itemId, seasons) {
    const parts = unpack(itemId, 2), series = seasons && parts[0][0] === '[' ? unpack(parts[0], 2) : [];
    if (series.length === 2 && series[0] === 'series' && /^\d{1,9}$/.test(parts[1]))
        return { id: series[1], type: 'series', season: Number(parts[1]) };
    const target = parts.length === 3 ? { id: parts[2], type: 'series', video: parts[1] } : { id: parts[1], type: parts[0] };
    if (!/^[a-z0-9_-]{1,64}$/i.test(target.type)) fail('invalid_item_id');
    return target;
}

export function createSource(configuration, sourceHost) {
    if (sourceHost.http) sourceHost = limited(sourceHost);
    const given = object(configuration) ? configuration : {};
    // A reconnect draft carries the saved account privately; it signs in again rather than reusing it.
    const draft = object(given.setupContext);
    const stored = object(given.setupAccount) ? given.setupAccount : given;
    const saved = object(stored.account) && words(stored.account.authKey) && stored.account.authKey.length <= 1024
        && identifier(stored.account.user) ? { authKey: stored.account.authKey, user: stored.account.user,
            email: typeof stored.account.email === 'string' ? stored.account.email.slice(0, 320) : '' } : null;
    function addonList(values) {
        const result = [];
        if (Array.isArray(values)) values.slice(0, saved ? accountAddonLimit : 8).forEach(addon => {
            try {
                const url = saved ? accountManifestUrl(addon.url) : manifestUrl(addon.url);
                if (!result.some(entry => entry.url === url))
                    result.push({ url: url, manifest: compactManifest(validateManifest(addon.manifest, !!saved)) });
            } catch (_) { }
        });
        return result;
    }
    function originList(values, limit, read) {
        const result = [];
        if (Array.isArray(values)) values.forEach(value => {
            try { result.push((read || originUrl)(value)); } catch (_) { }
        });
        return unique(result).slice(0, limit);
    }
    let server = '';
    try { server = serverUrl(stored.server); } catch (_) { }
    let config = { addons: addonList(stored.addons), server: server, approvedOrigins: originList(stored.approvedOrigins),
        account: draft ? null : saved, pendingAddons: saved ? addonList(stored.pendingAddons) : [],
        mediaOrigins: saved ? originList(stored.mediaOrigins, undefined, mediaGrant) : [],
        artworkOrigins: saved ? originList(stored.artworkOrigins, artworkOriginLimit) : [],
        skipped: saved ? skippedList(stored.skipped) : [] };
    const streams = new Map(), torrents = new Map(), torrentCreates = new Map(), metadata = new Map(), catalogues = new Map();
    const writes = new Map(), reports = new Map();
    let setupGeneration = 0, signin = null, blocked = [], artworkSave = false, accountOrder = [], orderFailed = false;
    let library = { account: null, items: undefined, fetched: 0, pending: undefined };
    function current(snapshot) {
        if (config !== snapshot) fail('configuration_changed');
    }
    // What Spool keeps privately. Manual mode keeps its original shape.
    function persisted(value) {
        if (!value.account) return { account: null, addons: value.addons, server: value.server, approvedOrigins: value.approvedOrigins };
        return { account: value.account, addons: value.addons, pendingAddons: value.pendingAddons, server: value.server,
            approvedOrigins: value.approvedOrigins, mediaOrigins: value.mediaOrigins, artworkOrigins: value.artworkOrigins,
            skipped: value.skipped };
    }
    // A host an add-on redirected to waits for the viewer's consent, in settings and the stream picker alike, only
    // when it is HTTPS outside the local network: a granted connection holds in every add-on's requests.
    function block(destination) {
        const origin = destination.origin;
        if (config.approvedOrigins.includes(origin) || !consentable(destination)) return false;
        if (!blocked.includes(origin)) {
            if (blocked.length >= companionLimit) return false;
            blocked = blocked.concat(origin);
        }
        return true;
    }
    function addonJson(host, addon, resource, type, id, extra, snapshot, waiting) {
        current(snapshot);
        const allowed = snapshot.approvedOrigins.concat(parseUrl(addon.url).origin);
        return json(host, endpoint(addon, resource, type, id, extra), undefined, allowed, 0, destination => {
            if (block(destination) && waiting) waiting(destination.origin);
        }).then(response => {
            current(snapshot);
            return response;
        }, error => {
            if (error.message === 'request_denied' && error.origin && config === snapshot) regrant(error.origin);
            throw error;
        });
    }
    // Spool refused a host this account counts as granted: the grant is not on this device. Its add-ons wait for
    // consent again, once, where settings and the stream picker ask for it, instead of failing on every launch.
    function regrant(origin) {
        if (!config.account || !config.approvedOrigins.includes(origin)) return;
        const moved = config.addons.filter(addon => addonOrigin(addon) === origin);
        config = Object.assign({}, config, { approvedOrigins: config.approvedOrigins.filter(value => value !== origin),
            addons: config.addons.filter(addon => moved.indexOf(addon) < 0), pendingAddons: config.pendingAddons.concat(moved) });
        if (!moved.length) block(parseUrl(origin));
        reset();
        announce();
        log(sourceHost, 'info', 'Stremio add-on host needs permission', moved.length
            ? { addon: moved[0].manifest.name, code: 'request_denied', addons: moved.length } : { code: 'request_denied' });
    }
    function cached(cache, id, host, load, refresh, maxAge) {
        const previous = cache.get(id);
        if (previous && previous.pending && Date.now() - previous.started < 15000) return previous.pending;
        if (previous && previous.value !== undefined && !refresh && (!maxAge || Date.now() - previous.loaded < maxAge))
            return Promise.resolve(previous.value);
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
            entry.loaded = Date.now();
            entry.pending = undefined;
            return value;
        }).catch(error => {
            entry.pending = undefined;
            if (entry.value === undefined && cache.get(id) === entry) cache.delete(id);
            throw error;
        });
        cache.delete(id);
        if (cache.size >= 128) cache.delete(cache.keys().next().value);
        cache.set(id, entry);
        return entry.pending;
    }
    // Account mode trusts add-on hosts for requests, never for media: each media host, or the registrable domain
    // Spool granted for it, needs consent once.
    function approved(url) {
        try {
            const destination = parseUrl(url), origin = destination.origin;
            if (!config.account) return config.approvedOrigins.indexOf(origin) >= 0;
            return config.mediaOrigins.some(grant => grant === origin || covers(grant, destination))
                || !!config.server && parseUrl(config.server).origin === origin;
        } catch (_) { return false; }
    }
    // Spool fetches artwork itself, outside account grants. An account approves the HTTPS artwork
    // hosts its add-ons and library use, up to a bound; other hosts and manual mode stay omitted.
    function image(url) {
        let parsed;
        try { parsed = parseUrl(url); } catch (_) { return undefined; }
        if (config.approvedOrigins.includes(parsed.origin) || config.artworkOrigins.includes(parsed.origin)) return parsed.url;
        if (!config.account || !parsed.origin.startsWith('https://') || config.artworkOrigins.length >= artworkOriginLimit) return undefined;
        config.artworkOrigins = config.artworkOrigins.concat(parsed.origin);
        if (!artworkSave) {
            artworkSave = true;
            Promise.resolve().then(() => {
                artworkSave = false;
                if (config.account) sourceHost.emit('configuration', { artworkOrigins: config.artworkOrigins });
            });
        }
        return parsed.url;
    }
    // A title that no stream add-on can serve is only a lookup (Item.playable false). An add-on still waiting for a
    // connection grant counts as able to serve, since granting it makes the title playable.
    function lookupOnly(type, id) {
        return !config.addons.concat(config.pendingAddons).some(addon => supports(addon, 'stream', type, id));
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
        const runtime = words(meta.runtime) && /^(\d{1,4})\s*min/i.exec(meta.runtime.trim());
        if (runtime && Number(runtime[1]) > 0) result.runtimeTicks = Number(runtime[1]) * 60000 * ticksPerMs;
        if (lookupOnly(type, meta.id)) result.playable = false;
        return result;
    }
    function catalogs(search) {
        const rows = [];
        config.addons.forEach(addon => (addon.manifest.catalogs || []).forEach(catalog => {
            const fields = extras(catalog);
            const required = fields.filter(extra => extra.isRequired && extra.name !== 'skip');
            if (search ? fields.some(extra => extra.name === 'search') && required.every(extra => extra.name === 'search') : !required.length)
                rows.push({ addon: addon, catalog: catalog, skip: fields.some(extra => extra.name === 'skip'),
                    skipRequired: fields.some(extra => extra.name === 'skip' && extra.isRequired) });
        }));
        return rows;
    }
    function capabilities() {
        const declared = sourceHost.capabilities || {}, offers = {};
        if (declared.originGrants === true) offers.originGrants = true;
        if (declared.httpMetadata === true) offers.httpMetadata = true;
        if (config.account && declared.userState === true) offers.userState = true;
        if (config.account && declared.reporting === true) offers.reporting = true;
        if (declared.search === true && catalogs(true).length) {
            offers.search = true;
            if (declared.searchItemTypes === true) offers.searchItemTypes = true;
        }
        if (declared.downloads === true && config.addons.some(addon => addon.manifest.resources.some(resource =>
            (typeof resource === 'string' ? resource : resource.name) === 'stream'))) offers.downloads = true;
        if (offers.downloads && declared.browserDownload === true) offers.browserDownload = true;
        return offers;
    }
    // Account add-ons change remotely, so their rows keep IDs by add-on rather than position.
    function catalogId(row) {
        const index = config.addons.indexOf(row.addon);
        if (!config.account) return key([String(index), row.catalog.type, row.catalog.id]);
        const twins = config.addons.slice(0, index).filter(addon => addon.manifest.id === row.addon.manifest.id).length;
        return key([row.addon.manifest.id + (twins ? '#' + twins : ''), row.catalog.type, row.catalog.id]);
    }
    function catalogPage(args, host, search, reuse) {
        const all = catalogs(search);
        let selected = args.parentId ? all.filter(row => catalogId(row) === args.parentId) : all;
        if (args.parentId && !selected.length) fail('catalog_unavailable');
        if (search && Array.isArray(args.includeItemTypes))
            selected = selected.filter(row => args.includeItemTypes.includes(seriesType(row.catalog.type)));
        if (search && Array.isArray(args.excludeItemTypes))
            selected = selected.filter(row => !args.excludeItemTypes.includes(seriesType(row.catalog.type)));
        const limit = Math.max(1, bounded(args.limit, search ? 301 : 100, 50));
        if (search && selected.length > 1 && (args.includeItemTypes || args.excludeItemTypes
            || selected.some(row => row.catalog.type !== selected[0].catalog.type))) {
            // Give every matching catalogue a turn before a popular one fills the answer.
            const items = [], seen = new Set();
            const streams = selected.map(row => ({ row: row, cursor: null }));
            function read(active, remaining) {
                return pool(active, 3, stream => readCatalog(Object.assign({}, args, { cursor: stream.cursor }),
                    host, true, false, [stream.row], limit - items.length).then(page => {
                    stream.items = page.items;
                    stream.cursor = page.cursor;
                })).then(() => {
                    for (let i = 0; items.length < limit && active.some(s => i < s.items.length); ++i) {
                        for (const stream of active) {
                            const value = stream.items[i];
                            if (!value || seen.has(value.id)) continue;
                            seen.add(value.id);
                            items.push(value);
                            if (items.length === limit) break;
                        }
                    }
                    const next = active.filter(stream => stream.cursor);
                    if (items.length < limit && next.length && remaining > 1) return read(next, remaining - 1);
                    return { items: items, exhausted: true, cursor: null };
                });
            }
            return read(streams, 256);
        }
        return readCatalog(args, host, search, reuse, selected, limit);
    }
    function readCatalog(args, host, search, reuse, selected, limit) {
        const snapshot = config;
        // A skip catalogue's cursor names the add-on's page (its skip) and how far into it the host has read.
        let index = 0, offset = 0, previous, within = 0;
        if (args.cursor !== undefined && args.cursor !== null) {
            let cursor;
            try { cursor = JSON.parse(args.cursor); } catch (_) { fail('invalid_pagination'); }
            if (!Array.isArray(cursor) || cursor.length < 2 || cursor.length > 4 || !cursor.every(Number.isInteger)) fail('invalid_pagination');
            index = bounded(cursor[0], selected.length, 0); offset = bounded(cursor[1], 1000000, 0);
            if (cursor.length >= 3) previous = bounded(cursor[2], 0xffffffff, 0);
            if (cursor.length === 4) within = bounded(cursor[3], 1000000, 0);
        }
        if (index >= selected.length) return { items: [], exhausted: true, cursor: null };
        const row = selected[index];
        const extra = [];
        if (search) {
            if (typeof args.query !== 'string') fail('invalid_search');
            try { extra.push('search=' + encodeURIComponent(args.query)); } catch (_) { fail('invalid_search'); }
        }
        // As in stremio-core, a first page carries no skip unless the catalogue requires one: a static host publishes
        // ia-classics.json and ia-classics/skip=100.json, never ia-classics/skip=0.json.
        if (row.skip && (offset || row.skipRequired)) extra.push('skip=' + offset);
        const extraText = extra.join('&');
        function load(network, state) {
            return addonJson(network, row.addon, 'catalog', row.catalog.type, row.catalog.id, extraText, state).then(response => {
                if (response.metas === null) return [];
                if (!Array.isArray(response.metas)) fail('invalid_catalog');
                return response.metas;
            });
        }
        // Home asks for every row at once and again on each refresh; one request serves them all for a while.
        const page = !reuse ? load(host, snapshot)
            : cached(catalogues, endpoint(row.addon, 'catalog', row.catalog.type, row.catalog.id, extraText), host, load, false, catalogueTtlMs);
        return page.then(metas => {
            const rows = row.skip ? metas.slice(within) : metas.slice(offset);
            const fingerprint = row.skip && metas.length ? catalogFingerprint(metas) : undefined;
            // An add-on that ignores skip would otherwise keep the catalogue open indefinitely. Reading on inside a
            // page asks for that page again, so only a new page can repeat the last one.
            const repeated = !within && fingerprint !== undefined && fingerprint === previous;
            const items = [];
            let consumed = 0;
            while (!repeated && consumed < rows.length && items.length < limit) {
                const value = item(rows[consumed++], row.catalog.type);
                if (value) items.push(value);
            }
            // The next skip is where the add-on's page ends, as in stremio-core: a static host publishes only its own
            // page boundaries, so a host page smaller than the add-on's reads the rest of that page next.
            const read = Math.min(within, metas.length) + consumed, end = row.skip ? offset + metas.length : offset + consumed;
            const next = repeated || !metas.length || end > 1000000 ? [index + 1, 0]
                : row.skip ? read < metas.length ? [index, offset, fingerprint, read] : [index, end, fingerprint]
                    : consumed < rows.length ? [index, end] : [index + 1, 0];
            const exhausted = next[0] >= selected.length;
            return { items: items, exhausted: exhausted, cursor: exhausted ? null : JSON.stringify(next) };
        }, error => {
            error.addon = row.addon.manifest.name;
            // A static host has no page past its last one: a later page that is not there ends the catalogue.
            const ended = row.skip && offset > 0 && error.message === 'http_404';
            // Search spans every catalogue: one failing add-on costs its own results only.
            if (!ended && (!search || args.parentId || cancelled(error) || error.message === 'configuration_changed')) throw error;
            if (!ended) log(host, 'warn', 'Stremio catalogue skipped', { addon: error.addon, code: error.message });
            const exhausted = index + 1 >= selected.length;
            return { items: [], exhausted: exhausted, cursor: exhausted ? null : JSON.stringify([index + 1, 0]) };
        });
    }
    function meta(args, host, forTicks) {
        const parts = unpack(args.itemId, 2);
        if (parts.length !== 2) fail('invalid_item_id');
        return cached(metadata, key(parts), host, (network, snapshot) => {
            const candidates = snapshot.addons.filter(addon => supports(addon, 'meta', parts[0], parts[1]));
            function next(index, failure) {
                if (index >= candidates.length || (forTicks && index > 0)) fail(failure || 'metadata_unavailable');
                return addonJson(network, candidates[index], 'meta', parts[0], parts[1], '', snapshot).then(response => {
                    if (response.meta === undefined || response.meta === null) return next(index + 1, failure);
                    if (item(response.meta, parts[0]) && response.meta.id === parts[1]) {
                        // Ticks count positions in the list of the first add-on for a title. One still waiting may be it.
                        if (!index && !snapshot.pendingAddons.some(addon => supports(addon, 'meta', parts[0], parts[1])))
                            response.meta[ticksOrder] = snapshot.addons;
                        return response.meta;
                    }
                    return next(index + 1, failure || 'invalid_metadata');
                }, error => {
                    if (cancelled(error) || error.message === 'configuration_changed') throw error;
                    return next(index + 1, failure || (error.message === 'http_404' ? '' : error.message));
                });
            }
            return next(0);
        }, forTicks);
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
    function seasonOrder(a, b) {
        return (a || Infinity) - (b || Infinity);
    }
    function episodeItem(entry, parent, parentId) {
        const season = episodeNumber(entry.season), episode = episodeNumber(entry.episode);
        const result = { id: key(['series', entry.id, unpack(parentId, 2)[1]]),
            title: words(entry.title) || words(entry.name) || (episode === undefined ? 'Episode' : 'Episode ' + episode),
            type: 'Episode', seriesId: parentId, seriesName: words(parent.name) || words(parent.title),
            seasonId: season === undefined ? undefined : key([parentId, String(season)]), season: season, episode: episode,
            overview: words(entry.overview) || '', thumbTag: image(entry.thumbnail), posterTag: image(parent.poster),
            premiereDate: words(entry.released) };
        if (time(entry.released) > Date.now() + 24 * 60 * 60 * 1000) result.virtual = true;
        if (lookupOnly('series', entry.id)) result.playable = false;
        return result;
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
    // Keep only opaque series, manifest and group identifiers in this account's private configuration.
    const releases = new Map();
    if (object(stored.releases) && stored.releases.user === (saved && saved.user) && Array.isArray(stored.releases.items))
        stored.releases.items.slice(-100).forEach(entry => {
            if (object(entry) && identifier(entry.series) && words(entry.addon) && words(entry.group))
                releases.set(entry.series, { series: entry.series, addon: entry.addon, group: entry.group });
        });
    function group(row) {
        const hints = row.stream && row.stream.behaviorHints;
        return object(hints) && words(hints.bingeGroup);
    }
    function preferred(parts) {
        const entry = parts.length === 3 && releases.get(parts[2]);
        if (!entry) return;
        // Two installations can share a manifest id. Never guess which configuration the viewer picked.
        const matches = config.addons.concat(config.pendingAddons).filter(addon => addon.manifest.id === entry.addon);
        if (matches.length === 1 && config.addons.includes(matches[0])) return entry;
    }
    function matchesRelease(row, entry) {
        return !row.disabled && row.addonId === entry.addon && group(row) === entry.group;
    }
    function remember(series, row) {
        const removed = releases.delete(series);
        const value = group(row);
        // At most 100 UTF-16 records must fit in a 256 KiB configuration event.
        if (value && series.length + row.addonId.length + value.length <= 1024) {
            releases.set(series, { series: series, addon: row.addonId, group: value });
            if (releases.size > 100) releases.delete(releases.keys().next().value);
        } else if (!removed) return;
        sourceHost.emit('configuration', { releases: { user: config.account && config.account.user,
            items: Array.from(releases.values()) } });
    }
    function streamList(args, host, refresh, release, maxAge) {
        const parts = unpack(args.itemId, 2);
        return cached(streams, release ? key([parts, release.addon]) : key(parts), host, (network, snapshot) => {
            const candidates = snapshot.addons.filter(addon => (!release || addon.manifest.id === release.addon)
                && supports(addon, 'stream', parts[0], parts[1]));
            const rows = [], errors = [], connections = [], failed = new Map();
            // Add-ons whose streams are missing here only because they did not answer.
            rows.failed = failed;
            const seen = new Set(), ids = new Map();
            // Two rows alike in everything a file can be told by.
            function unique(id) {
                const count = ids.get(id) || 0;
                ids.set(id, count + 1);
                return count ? id + '~' + count : id;
            }
            let chain = Promise.resolve();
            candidates.forEach((addon, addonIndex) => {
                let waiting;
                chain = chain.then(() => addonJson(network, addon, 'stream', parts[0], parts[1], '', snapshot, origin => {
                    waiting = origin;
                })).then(response => {
                    if (response.streams !== null && !Array.isArray(response.streams)) fail('invalid_streams');
                    (response.streams || []).forEach((stream, index) => {
                        if (!object(stream) || !Object.keys(stream).length) return;
                        const identity = key([addonIndex, stream]);
                        if (seen.has(identity)) return;
                        seen.add(identity);
                        const torrent = !stream.url && typeof stream.infoHash === 'string' && infoHash.test(stream.infoHash);
                        let direct, headers, reason = '';
                        try { direct = parseUrl(stream.url); } catch (error) {
                            if (error.message === 'https_required') reason = 'https_required';
                        }
                        if (direct) {
                            try { headers = streamHeaders(object(stream.behaviorHints) ? stream.behaviorHints : {}); }
                            catch (error) { reason = error.message; }
                        } else if (torrent && !snapshot.server) reason = 'streaming_server_required';
                        else if (!torrent && !reason) reason = 'unsupported_stream';
                        rows.push({ id: unique(streamId(addon.manifest.id, stream)), identity: identity,
                            title: words(stream.name) || words(stream.title) || 'Stream ' + (index + 1),
                            addonId: addon.manifest.id, detail: words(stream.description) || words(stream.title) || '', addon: addon.manifest.name,
                            direct: direct, headers: headers, kind: torrent ? 'Torrent' : direct ? 'HTTP' : 'Unsupported',
                            disabled: !!reason, reason: reason, stream: stream });
                    });
                }).catch(error => {
                    if (cancelled(error) || error.message === 'configuration_changed') throw error;
                    if (waiting && error.message === 'redirect_origin_not_allowed') connections.push({ name: addon.manifest.name, origin: waiting });
                    else {
                        errors.push(error.message);
                        failed.set(addon.manifest.id, error.message);
                    }
                    log(network, 'warn', 'Add-on stream request failed', { code: error.message });
                });
            });
            return chain.then(() => {
                // A stream add-on for this title whose host this device has not granted is listed for the picker to
                // ask right there, whatever else plays: allowing it lists its streams.
                const waiting = snapshot.pendingAddons.filter(addon => supports(addon, 'stream', parts[0], parts[1]))
                    .map(addon => ({ name: addon.manifest.name, origin: addonOrigin(addon) }));
                if (!rows.length && !connections.length && !waiting.length && errors.length) fail(errors[0]);
                log(network, 'debug', 'Loaded stream choices', { count: rows.length, failedAddons: errors.length });
                waiting.forEach(entry => {
                    const identity = key(['connection', entry.name, entry.origin]);
                    if (seen.has(identity)) return;
                    seen.add(identity);
                    rows.push({ id: unique(fingerprint(identity)), identity: identity, title: entry.name,
                        detail: entry.origin, addon: '', kind: 'Add-on', disabled: true, reason: 'connection_required', origin: entry.origin });
                });
                // With nothing playable, the stream add-ons Spool could not use say why, as entries of their own.
                if (rows.some(row => !row.disabled)) return rows;
                // A stream add-on that answered from a host not yet allowed names it, for the picker to ask.
                connections.forEach(entry => {
                    const identity = key(['connection', entry.name, entry.origin]);
                    if (seen.has(identity)) return;
                    seen.add(identity);
                    rows.push({ id: unique(fingerprint(identity)), identity: identity, title: entry.name,
                        detail: entry.origin, addon: '', kind: 'Add-on', disabled: true, reason: 'connection_required', origin: entry.origin });
                });
                streamNotices(snapshot).forEach(notice => {
                    const identity = key(['notice', notice.name, notice.reason]);
                    if (seen.has(identity)) return;
                    seen.add(identity);
                    rows.push({ id: unique(fingerprint(identity)), identity: identity, title: notice.name, detail: '',
                        addon: '', kind: 'Add-on', disabled: true, reason: notice.reason });
                });
                if (!rows.length) {
                    log(network, 'info', 'No stream choices', { code: candidates.length ? 'nothing_to_play' : 'no_stream_addons' });
                    fail(candidates.length ? 'nothing_to_play' : 'no_stream_addons');
                }
                return rows;
            });
        }, refresh, maxAge);
    }
    // Stream add-ons of the account that Spool skipped or that wait for a connection grant. Local Files is
    // in every account and never usable here, so it would only hide that no stream add-on is installed.
    function streamNotices(snapshot) {
        return snapshot.skipped.filter(entry => entry.streams && entry.reason !== 'local_files')
            .map(entry => ({ name: entry.name, reason: entry.reason }));
    }
    function chosen(args, host) {
        return streamList(args, host).then(rows => {
            const choice = rows.find(row => row.id === args.stream);
            if (!choice) fail('selected_variant_unavailable');
            if (choice.disabled) fail(choice.reason);
            return choice;
        });
    }
    // The row a download saved, `like` the first episode's for the others of a season. Links in an old list have expired.
    function savedStream(args, host, id, like) {
        return streamList(args, host, false, undefined, 5 * 60 * 1000).then(rows => {
            const parts = String(id).split('~')[0].split('.');
            const same = (row, from, to) => row.stream && row.id.split('~')[0].split('.').slice(from, to).join('.') === parts.slice(from, to).join('.');
            let choice;
            if (parts.length === 4 && like) {
                if (parts[1]) choice = rows.find(row => !row.disabled && same(row, 0, 2));
            } else if (parts.length === 4) {
                // On a new link only a torrent's hash, or a name with its size in the same group, is surely that file.
                choice = rows.find(row => row.id === id) || parts[2] && rows.find(row => {
                    const hints = (row.stream || {}).behaviorHints || {};
                    return same(row, 0, 1) && same(row, 2, 3) && (typeof row.stream.infoHash === 'string'
                        || parts[1] && same(row, 1, 2) && words(hints.filename) && finiteSize(hints.videoSize));
                });
            }
            if (choice || like && !parts[1]) return choice;
            rows.failed.forEach((code, addonId) => { if (fingerprint(addonId) === parts[0]) fail(code); });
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
    // Reported track indexes are a scheduling hint only. Keep the source mapping local to this playback.
    let lastTracks;
    function subtitleLookup(parts, host, snapshot, automatic) {
        const candidates = snapshot.addons.filter(addon => supports(addon, 'subtitles', parts[0], parts[1]));
        const results = [];
        if (!candidates.length) return Promise.resolve(results);
        const order = candidates.map((addon, index) => index);
        if (automatic && lastTracks && lastTracks.series === parts[2]) {
            const index = candidates.indexOf(lastTracks.selected);
            if (index > 0) order.unshift(order.splice(index, 1)[0]);
        }
        let expired = false;
        // Reserve one operation HTTP slot for the media preflight. Keep manual lookup sequential.
        const requests = pool(order, automatic ? httpSlots - 1 : 1, index => {
            if (expired) return;
            const addon = candidates[index];
            return addonJson(host, addon, 'subtitles', parts[0], parts[1], '', snapshot).then(response => {
                if (!expired) results[index] = { addon: addon, entries: response.subtitles };
            }, error => {
                if (cancelled(error) || error.message === 'configuration_changed') throw error;
                if (!expired) log(host, 'warn', 'Add-on subtitle request failed', { code: error.message });
            });
        });
        function finish() {
            expired = true;
            return results;
        }
        // The lookup can finish before the stream, or outlive a miss/consent prompt. Observe errors immediately.
        const ready = requests.then(finish, error => {
            expired = true;
            return { error: error };
        });
        if (!host.delay) return ready;
        return Promise.race([ready, host.delay(automatic ? 3000 : 2000).then(finish, finish)]);
    }
    function subtitles(parts, choice, result, host, snapshot, lookup) {
        const sources = [];
        const rows = [], seen = new Set();
        function append(entries, addon) {
            if (!Array.isArray(entries)) return;
            entries.forEach(entry => {
                if (!object(entry) || rows.length >= 64) return;
                let parsed;
                try { parsed = parseUrl(entry.url); } catch (_) { return; }
                if (parsed.origin !== result.origin || seen.has(parsed.url)) return;
                seen.add(parsed.url);
                const language = words(entry.lang);
                sources.push(addon);
                rows.push({ index: rows.length, type: 'Subtitle', external: true, url: parsed.url,
                    language: language && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language) ? language : undefined,
                    title: words(entry.title) });
            });
        }
        append(choice.stream.subtitles);
        const pending = lookup || (rows.length >= 64 ? Promise.resolve([]) : subtitleLookup(parts, host, snapshot, false));
        return pending.then(results => {
            current(snapshot);
            if (results.error) throw results.error;
            results.forEach(value => append(value.entries, value.addon));
            lastTracks = { series: parts[2], itemId: key(parts), variantId: result.variantId, sources: sources };
            return rows.length ? rows : undefined;
        });
    }
    function resolve(args, host, download, browser) {
        if (download && args.mode !== 'original') fail('download_transcode_unavailable');
        if (!download && args.forceTranscode) fail('transcode_unavailable');
        const snapshot = config;
        const parts = unpack(args.itemId, 2);
        const picker = { pick: { kind: 'stream', itemId: args.itemId, download: !!download, lasting: true } };
        const release = !download && args.autoAdvance === true && preferred(parts);
        if (args.stream) {
            // A consent answer resumes the matched row. A fresh picker answer always wins, even on Next.
            const cachedAuto = release && streams.get(key([parts, release.addon]));
            const auto = cachedAuto && cachedAuto.value && cachedAuto.value.find(row =>
                row.id === args.stream && matchesRelease(row, release));
            if (auto) return open(auto, args.file, subtitleLookup(parts, host, snapshot, true)).catch(fallback);
            if (download) return savedStream(args, host, args.stream).then(choice => {
                if (!choice) fail('selected_variant_unavailable');
                if (choice.disabled) fail(choice.reason);
                return open(choice, args.file);
            });
            return chosen(args, host).then(choice => open(choice, args.file));
        }
        if (download && object(args.follow) && typeof args.follow.stream === 'string')
            return savedStream(args, host, args.follow.stream, true).then(choice => {
                if (!choice) return picker;
                if (choice.kind !== 'Torrent') return open(choice).then(plan => answered(plan, { stream: choice.id }));
                return torrentFiles(choice, host).then(files => {
                    const file = fileOf(files);
                    return file ? open(choice, file.id).then(plan => answered(plan, { stream: choice.id, file: file.id })) : picker;
                });
            });
        if (!release) return Promise.resolve(picker);
        const lookup = subtitleLookup(parts, host, snapshot, true);
        // Only this add-on can match. The picker still fetches the full list on a miss.
        return streamList(args, host, true, release).then(rows => {
            const choice = rows.find(row => matchesRelease(row, release));
            if (!choice) return picker;
            if (choice.kind !== 'Torrent') return open(choice, undefined, lookup);
            return torrentFiles(choice, host).then(files => {
                const file = fileOf(files);
                return file ? open(choice, file.id, lookup) : picker;
            });
        }).catch(fallback);
        function fileOf(files) { return files.find(row => row.recommended) || (files.length === 1 && files[0]); }
        function answered(plan, answer) { return plan.pick ? plan : Object.assign({ answer: answer }, plan); }
        function fallback(error) {
            if (cancelled(error) || error.message === 'configuration_changed') throw error;
            return picker;
        }
        function open(choice, file, lookup) {
            current(snapshot);
            if (browser && (choice.kind !== 'HTTP' || Object.keys(choice.headers || {}).length))
                fail('download_unavailable');
            if (choice.kind === 'Torrent' && (file === undefined || file === null)) return { pick: { kind: 'torrent', itemId: args.itemId,
                stream: choice.id, download: !!download, lasting: true } };
            function consent(origin) {
                return { pick: { kind: 'consent', itemId: args.itemId, stream: choice.id,
                    file: file === undefined ? null : file, origin: origin, download: !!download, lasting: true } };
            }
            // Debrid and other resolver links answer with a redirect to their CDN. The player would follow it
            // unchecked, so it is followed here: each new host needs the same consent as a stream host, and the
            // player and downloader get the final address.
            function preflight(url, headers, hops) {
                return request(host, url, { method: 'HEAD', headers: headers,
                    responseHeaders: ['content-type', 'content-length'] }).then(response => {
                    current(snapshot);
                    if (!isRedirect(response.status)) return { response: response, url: url, headers: headers };
                    if (hops >= 3) fail('redirect_limit');
                    const destination = redirectUrl(url, response.location);
                    if (!approved(destination.url)) return { consent: destination.origin };
                    return preflight(destination.url, destination.origin === parseUrl(url).origin ? headers
                        : crossOriginHeaders(headers), hops + 1);
                });
            }
            return target(choice, file, host, snapshot).then(result => {
                current(snapshot);
                if (!approved(result.url)) return consent(result.origin);
                return preflight(result.url, result.headers, 0).then(final => {
                    if (final.consent) return consent(final.consent);
                    const response = final.response, origin = parseUrl(final.url).origin;
                    result = Object.assign({}, result, { url: final.url, origin: origin, headers: final.headers });
                    if (response.status === 405 || response.status === 501) fail('media_head_unsupported');
                    // The list is fresh and its link is refused: a download can only take another stream.
                    if (download && [401, 403, 404, 410].indexOf(response.status) >= 0) fail('selected_variant_unavailable');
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
                        if (browser) return { url: result.url, signedIn: false };
                        return { url: result.url, headers: result.headers, container: result.container,
                            size: size };
                    }
                    return subtitles(parts, choice, result, host, snapshot, lookup).then(tracks => {
                        current(snapshot);
                        if (parts.length === 3 && !lookup) remember(parts[2], choice);
                        return { url: result.url, headers: result.headers, container: result.container, streams: tracks,
                            variantId: result.variantId, playMethod: 'DirectPlay',
                            source: size ? { bitrate: 0, width: 0, height: 0, sizeBytes: size } : undefined,
                            delivery: size ? { sizeBytes: size } : undefined };
                    });
                });
            });
        }
    }
    function reset() {
        lastTracks = undefined;
        catalogues.clear();
        streams.clear();
        torrents.clear();
        torrentCreates.clear();
        metadata.clear();
    }
    function announce() {
        sourceHost.emit('configuration', persisted(config));
        sourceHost.emit('capabilitiesChanged', { capabilities: capabilities() });
        sourceHost.emit('changed', {});
    }
    function network(host) { return sourceHost.http ? sourceHost : host; }
    // Library and Home operations name their failure in the log, so a phone log says which and why.
    function reported(operation, run) {
        return (args, host) => Promise.resolve().then(() => run(args, host)).catch(error => {
            if (cancelled(error) || error.message === 'unsupported_operation') throw error;
            log(host || sourceHost, 'warn', 'Stremio operation failed', defined({ operation: operation, code: errorCode(error) },
                { addon: typeof error.addon === 'string' ? error.addon : undefined }));
            throw error;
        });
    }
    function defined(target, values) {
        Object.keys(values).forEach(name => { if (values[name] !== undefined) target[name] = values[name]; });
        return target;
    }
    // What the account screen may show: no credentials or add-on URLs, which can embed private keys.
    function summary() {
        const describe = addon => ({ name: addon.manifest.name, origin: addonOrigin(addon) });
        return { mode: 'account', email: config.account.email, server: config.server, addons: config.addons.map(describe),
            pending: config.pendingAddons.map(describe), connections: blocked.slice(), skipped: config.skipped.length,
            skippedAddons: config.skipped.map(entry => ({ name: entry.name, reason: entry.reason })) };
    }
    // Add-ons whose host this account has not granted wait as pending: only the host may grant it.
    function refresh(host) {
        const snapshot = config;
        if (!snapshot.account) fail('sign_in_required');
        return apiCall(host, 'addonCollectionGet', { type: 'AddonCollectionGet', authKey: snapshot.account.authKey, update: true })
            .then(result => {
                current(snapshot);
                const found = collectionAddons(result);
                accountOrder = found.addons.map(addon => addon.url);
                const ready = found.addons.filter(addon => snapshot.approvedOrigins.includes(addonOrigin(addon)));
                const pending = found.addons.filter(addon => ready.indexOf(addon) < 0);
                if (JSON.stringify([ready, pending, found.skipped])
                    === JSON.stringify([snapshot.addons, snapshot.pendingAddons, snapshot.skipped])) return false;
                config = Object.assign({}, snapshot, { addons: ready, pendingAddons: pending, skipped: found.skipped });
                reset();
                announce();
                log(host, 'info', 'Stremio add-ons changed', { addons: ready.length, pending: pending.length, skipped: found.skipped.length });
                logSkipped(host, found);
                return true;
            });
    }
    // Another account may sign in during any wait. What was read for the one before must not reach its pages.
    function sameAccount(session) { if (config.account !== session) fail('configuration_changed'); }
    function libraryItems(host, fresh) {
        const session = config.account;
        if (!session) fail('sign_in_required');
        if (library.account !== session) library = { account: session, items: undefined, fetched: 0, pending: undefined };
        const state = library, mine = items => { sameAccount(session); return items; };
        if (state.pending) return state.pending.then(mine);
        if (state.items && !fresh && Date.now() - state.fetched < libraryTtlMs) return Promise.resolve(state.items);
        state.pending = apiCall(network(host), 'datastoreGet', { authKey: session.authKey, collection: 'libraryItem', ids: [], all: true })
            .catch(error => {
                if (error.message !== 'response_limit') throw error;
                log(host, 'info', 'Stremio library loads in parts', { code: error.message });
                return libraryInParts(network(host), session);
            }).then(result => {
                if (!Array.isArray(result)) fail('invalid_response');
                const items = new Map();
                result.slice(0, libraryLimit).forEach(value => {
                    if (libraryRecord(value)) items.set(value._id, value);
                });
                state.items = items;
                state.fetched = Date.now();
                state.pending = undefined;
                // The account answers again.
                if (orderFailed) starting = start();
                return items;
            }).catch(error => {
                state.pending = undefined;
                throw error;
            });
        return state.pending.then(mine);
    }
    // A library past Spool's 8 MiB response bound: the newest entries by ID, a few hundred per request,
    // which also keeps each parse well inside the script time budget.
    function libraryInParts(host, session) {
        return apiCall(host, 'datastoreMeta', { authKey: session.authKey, collection: 'libraryItem' }).then(meta => {
            if (!Array.isArray(meta)) fail('invalid_response');
            const valid = meta.filter(entry => Array.isArray(entry) && identifier(entry[0]) && entry[0].length <= 512);
            const ids = stableSort(valid, (a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0)).slice(0, libraryLimit).map(entry => entry[0]);
            const parts = [];
            for (let index = 0; index < ids.length; index += libraryPart)
                parts.push({ index: parts.length, ids: ids.slice(index, index + libraryPart) });
            const results = [];
            return pool(parts, 2, part => apiCall(host, 'datastoreGet', { authKey: session.authKey, collection: 'libraryItem', ids: part.ids,
                all: false }).then(result => {
                if (!Array.isArray(result)) fail('invalid_response');
                results[part.index] = result;
            })).then(() => results.reduce((all, result) => all.concat(result), []));
        });
    }
    function libraryEntry(record) {
        const state = record.state;
        const result = defined({ id: key([record.type, record._id]), title: words(record.name) || record._id, type: seriesType(record.type),
            favorite: !record.removed }, { posterTag: image(record.poster), runtimeTicks: ticks(state.duration),
            datePlayed: isoDate(state.lastWatched), dateCreated: isoDate(record._ctime),
            playable: lookupOnly(record.type, record._id) ? false : undefined });
        // A series' position and watch count belong to its last episode, not the whole series.
        if (record.type !== 'series')
            defined(result, { played: watched(record), playCount: milliseconds(state.timesWatched), resumeTicks: ticks(state.timeOffset) });
        else defined(result, { played: seriesPlayed(record) });
        return result;
    }
    function cachedMeta(type, id) {
        const entry = metadata.get(key([type, id]));
        return entry && entry.value;
    }
    function resumeEntry(record, upcoming) {
        const state = record.state, parent = cachedMeta(record.type, record._id);
        const progress = { resumeTicks: upcoming ? undefined : ticks(state.timeOffset), runtimeTicks: ticks(state.duration), datePlayed: isoDate(state.lastWatched) };
        if (record.type === 'series' && identifier(state.video_id)) {
            const parentId = key(['series', record._id]);
            const video = parent && episodesOf(parent).find(entry => entry.id === state.video_id);
            const numbers = /:(\d{1,6}):(\d{1,6})$/.exec(state.video_id);
            // Kitsu's IDs are the series' own and a number, and its add-on calls every season 1.
            if (numbers && state.video_id === record._id + ':' + numbers[2]) numbers[1] = '1';
            const season = numbers ? episodeNumber(numbers[1]) : undefined, episode = numbers ? episodeNumber(numbers[2]) : undefined;
            const entry = video ? episodeItem(video, parent, parentId) : defined({ id: key(['series', state.video_id, record._id]),
                title: episode === undefined ? 'Episode' : 'Episode ' + episode, type: 'Episode', seriesId: parentId,
                seriesName: words(record.name) || record._id }, { season: season, episode: episode,
                seasonId: season === undefined ? undefined : key([parentId, String(season)]),
                playable: lookupOnly('series', state.video_id) ? false : undefined });
            return defined(entry, Object.assign({ seriesPosterTag: image(record.poster), posterTag: entry.posterTag || image(record.poster) }, progress));
        }
        const result = libraryEntry(record), rich = parent && item(parent, record.type);
        if (rich) defined(result, { overview: rich.overview || undefined, backdropTag: rich.backdropTag, logoTag: rich.logoTag,
            year: rich.year, communityRating: rich.communityRating, runtimeTicks: result.runtimeTicks ? undefined : rich.runtimeTicks });
        return defined(result, progress);
    }
    function libraryPage(args, host) {
        return libraryItems(host).then(items => {
            const filters = object(args.filters) ? args.filters : {};
            const types = itemTypes(filters.includeItemTypes), flags = itemTypes(filters.filters);
            const field = ['DatePlayed', 'SeriesDatePlayed'].includes(args.sortBy) ? record => time(record.state.lastWatched)
                : args.sortBy === 'DateCreated' ? record => time(record._ctime)
                    : args.sortBy === 'PlayCount' ? record => milliseconds(record.state.timesWatched) : null;
            const direction = (args.sortOrder ? args.sortOrder === 'Descending' : !!field) ? -1 : 1;
            const rows = [];
            items.forEach(record => {
                if (record.removed || types.length && !types.includes(seriesType(record.type))
                    || flags.includes('IsPlayed') && !watched(record) || flags.includes('IsUnplayed') && watched(record)
                    || flags.includes('IsResumable') && !milliseconds(record.state.timeOffset)) return;
                rows.push({ record: record, value: field ? field(record) : 0, name: (words(record.name) || record._id).toLowerCase() });
            });
            rows.sort((a, b) => (a.value - b.value) * direction || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) * (field ? 1 : direction)
                || (a.record._id < b.record._id ? -1 : a.record._id > b.record._id ? 1 : 0));
            return localPage(rows, args, row => libraryEntry(row.record));
        });
    }
    // Known only for the list of the add-on that is first in the order the account gave since the start, and still is.
    // Stremio keeps the first of two entries with one id, and rejects a list with an entry that has none.
    function tickIds(parent) {
        if (!parent || !accountOrder.length || parent[ticksOrder] !== config.addons || !Array.isArray(parent.videos)
            || parent.videos.length > maxEpisodes || !parent.videos.every(entry => object(entry) && identifier(entry.id))) return [];
        return sortedVideoIds(episodesOf(parent));
    }
    function applyEpisodeState(result, record, videoId, watchedState, videoIds) {
        if (!record || record.type !== 'series') return result;
        const state = record.state, bit = watchedState ? getWatched(watchedState, videoIds, videoId) : undefined;
        if (state.video_id !== videoId) return bit === undefined ? result : defined(result, { played: bit });
        return defined(result, { resumeTicks: milliseconds(state.timeOffset) > 1 ? ticks(state.timeOffset) : undefined,
            played: bit !== undefined ? bit : (!state.watched && milliseconds(state.flaggedWatched) > 0 || undefined), datePlayed: isoDate(state.lastWatched) });
    }
    function withLibrary(value, itemId, host, snapshot) {
        let target;
        try { target = libraryTarget(itemId); } catch (_) { return Promise.resolve(value); }
        const session = config.account;
        if (!session || !value) return Promise.resolve(value);
        return Promise.resolve(snapshot || libraryItems(host)).then(items => target.video ? starting.then(() => items) : items).then(items => {
            sameAccount(session);
            const record = items.get(target.id);
            if (!record || record.type !== target.type) return value;
            const state = record.state, result = Object.assign({}, value);
            if (target.video) {
                const ids = tickIds(cachedMeta('series', target.id));
                return applyEpisodeState(result, record, target.video, ids.length ? parseWatched(state.watched, ids) : null, ids);
            }
            result.favorite = !record.removed;
            if (!result.runtimeTicks) defined(result, { runtimeTicks: ticks(state.duration) });
            defined(result, { datePlayed: isoDate(state.lastWatched) });
            if (record.type !== 'series') defined(result, { played: watched(record), playCount: milliseconds(state.timesWatched),
                resumeTicks: ticks(state.timeOffset) });
            else defined(result, { played: seriesPlayed(record) });
            return result;
        }, error => {
            // Metadata stays usable without the library; Continue Watching reports an expired session.
            if (cancelled(error)) throw error;
            return value;
        });
    }
    // Played items join the account the way Stremio's player adds them: temporary, outside the library.
    function freshRecord(target, host) {
        return meta({ itemId: key([target.type, target.id]) }, host).then(value => {
            let poster = null;
            try { poster = parseUrl(value.poster).url; } catch (_) { }
            return { _id: target.id, name: words(value.name) || words(value.title) || target.id, type: target.type, poster: poster,
                posterShape: ['square', 'landscape', 'poster'].includes(value.posterShape) ? value.posterShape : 'poster',
                removed: true, temp: true, state: blankState(),
                behaviorHints: { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false } };
        });
    }
    // The entry as the server holds it now. A whole-item write built on the cached library could undo
    // another client's recent change, or replace an entry the cache dropped with a blank one.
    function serverRecord(target, host, session, clock) {
        return apiCall(network(host), 'datastoreGet', { authKey: session.authKey, collection: 'libraryItem', ids: [target.id], all: false }, clock)
            .then(result => {
                if (!Array.isArray(result) || result.length > 1 || !clock.now) fail('invalid_response');
                if (!result.length) return undefined;
                const found = result[0];
                if (!libraryRecord(found) || found._id !== target.id || found.type !== target.type || !time(found._mtime)
                    || typeof found.removed !== 'boolean' || typeof found.temp !== 'boolean') fail('invalid_request');
                if (library.account === session && library.items) library.items.set(found._id, found);
                return found;
            });
    }
    // Which request of a library write failed, for its warning: read, lookup or write. Never anything from the request.
    function step(name) {
        return error => {
            if (error && typeof error === 'object' && !error.step) error.step = name;
            throw error;
        };
    }
    // One write at a time per library entry. datastorePut replaces the whole entry and has no conditional variant,
    // so everything else a write needs is fetched first: nothing waits between reading the entry and writing it back.
    // `marks`: the change ticks episodes, and is refused without their list, or with 'late' does what it can.
    function writeLibrary(itemId, host, create, change, deviceAt, marks) {
        const session = config.account;
        if (!session) fail('unsupported_capability');
        const target = libraryTarget(itemId, marks), clock = {};
        const previous = writes.get(target.id) || Promise.resolve();
        const active = () => sameAccount(session);
        const read = () => { active(); return serverRecord(target, host, session, clock).catch(step('read')); };
        let fresh, parent;
        const next = previous.catch(() => {}).then(() => {
            active();
            if (!marks || !target.video && (target.type !== 'series' || marks === 'late')) return undefined;
            return starting.then(() => accountOrder.length || refresh(network(host)).catch(step('read')))
                .then(() => meta({ itemId: key([target.type, target.id]) }, host, true)).then(value => { parent = value; }, error => {
                    if (!['metadata_unavailable', 'invalid_metadata'].includes(error.message)) throw error;
                    if (marks !== 'late') fail('invalid_request');
                }).catch(step('lookup'));
        }).then(read).then(found => {
            if (found || !create) return found;
            return freshRecord(target, host).catch(step('lookup')).then(value => { fresh = value; return read(); });
        }).then(found => {
            active();
            const record = found || fresh;
            // The entry's own change date decides: lastWatched can be a release date ahead of it. HTTP Date has whole seconds.
            if (!record || found && deviceAt !== undefined && time(found._mtime) > serverTime(deviceAt, clock)) return undefined;
            if (![undefined, null, ''].includes(record.state.watched) && !decodeWatched(record.state.watched)) fail('invalid_request');
            const updated = JSON.parse(JSON.stringify(record)), now = new Date(clock.now).toISOString();
            if (!found) updated._ctime = now;
            updated.state = Object.assign(blankState(), updated.state);
            const changed = change(updated, updated.state, target, now, !!found, parent, clock);
            if (changed === false) return undefined;
            if (changed === 'settled') return found;
            updated._mtime = typeof changed === 'number' ? new Date(changed).toISOString() : now;
            updated._ctime = fullDate(updated._ctime);
            updated.state.lastWatched = fullDate(updated.state.lastWatched);
            return apiCall(network(host), 'datastorePut', { authKey: session.authKey, collection: 'libraryItem', changes: [updated] })
                .then(reply => {
                    if (!reply || reply.success !== true) fail('invalid_response');
                    if (library.account === session && library.items) library.items.set(updated._id, updated);
                    return updated;
                }).catch(step('write'));
        });
        writes.set(target.id, next);
        const settle = () => { if (writes.get(target.id) === next) writes.delete(target.id); };
        next.then(settle, settle);
        return next;
    }
    function runtimeOf(target) {
        const parent = cachedMeta(target.type, target.id), value = parent && item(parent, target.type);
        return value && value.runtimeTicks ? value.runtimeTicks / ticksPerMs : 0;
    }
    function nextVideo(state, video) {
        if (state.video_id === video) return false;
        state.video_id = video;
        state.duration = 0;
        state.overallTimeWatched = milliseconds(state.overallTimeWatched) + milliseconds(state.timeWatched);
        state.timeWatched = 0;
        state.flaggedWatched = 0;
        return true;
    }
    // Spool reports progress every few seconds; Stremio needs far fewer writes. Playing writes at most once a minute.
    // A pause or seek saves its place at once, then repeated paused reports write nothing; failed attempts never throttle retries.
    function progressDue(last, position, paused, reason, now) {
        if (!last || !last.saved) return true;
        if (reason === 'seek') return position !== last.position;
        if (reason === 'pause') return !last.paused || Math.abs(position - last.position) >= 1000;
        if (paused && Math.abs(position - last.position) >= 1000) return true;
        if (paused) return false;
        return now - last.at >= progressWriteMs;
    }
    function videoOf(record, target) {
        return target.video || (object(record.behaviorHints) && identifier(record.behaviorHints.defaultVideoId)
            ? record.behaviorHints.defaultVideoId : record._id);
    }
    function isNextUp(record) {
        const offset = milliseconds(record.state.timeOffset);
        return record.type === 'series' && identifier(record.state.video_id) && offset > 0 && offset < 5000;
    }
    function continueWatching(args, host, upcoming) {
        if (!config.account) return Promise.resolve({ items: [], cursor: null, exhausted: true });
        return libraryItems(host).then(items => {
            const rows = [];
            items.forEach(record => {
                if (record.type !== 'other' && !live(record) && (!record.removed || record.temp)
                    && milliseconds(record.state.timeOffset) > 0 && isNextUp(record) === upcoming)
                    rows.push({ record: record, at: time(record._mtime) || time(record.state.lastWatched) });
            });
            stableSort(rows, (a, b) => b.at - a.at);
            return localPage(rows, args, row => resumeEntry(row.record, upcoming));
        });
    }
    // The episodes a mark covers, one or a season's, and the ticks as stored. Refused where either is unsure.
    function releasedBy(video, cutoff) {
        const released = time(video.released);
        return !!released && released <= cutoff;
    }
    function seriesPlayed(record) {
        if (!record.state.watched) return undefined;
        const parent = cachedMeta('series', record._id), ids = tickIds(parent);
        if (!ids.length) return undefined;
        const parsed = parseWatched(record.state.watched, ids);
        if (parsed.status !== 'ok' || parsed.incomplete) return undefined;
        const now = Date.now(), released = new Set(episodesOf(parent).filter(video => releasedBy(video, now)).map(video => video.id));
        return released.size ? ids.every((id, i) => !released.has(id) || watchedAt(parsed, i)) : undefined;
    }
    function episodeState(parent, state, target, now) {
        // The add-ons changed since the list was fetched. Trying again gets the right one.
        if (parent[ticksOrder] && parent[ticksOrder] !== config.addons) fail('configuration_changed');
        const ids = tickIds(parent), videos = new Map(episodesOf(parent).map(entry => [entry.id, entry]));
        const cutoff = time(now);
        const marked = ids.filter(id => target.video ? id === target.video : target.season === undefined
            ? releasedBy(videos.get(id), cutoff) : episodeNumber(videos.get(id).season) === target.season);
        // Before a series has ticks, a flag says whether its current episode was watched.
        const first = !state.watched && milliseconds(state.flaggedWatched) ? setWatched(null, ids, state.video_id, true) : null;
        const parsed = parseWatched(first || state.watched, ids);
        if (!marked.length || parsed.status === 'unreadable' || parsed.incomplete) fail('invalid_request');
        return { ids: ids, videos: videos, marked: marked, parsed: parsed };
    }
    function advanceSeries(state, episode, now) {
        state.timeOffset = 0;
        const { ids, parsed, videos } = episode, index = ids.indexOf(state.video_id);
        const special = !episodeNumber(videos.get(ids[index]).season), cutoff = time(now);
        for (let i = index + 1; i < ids.length; ++i) {
            const next = videos.get(ids[i]);
            if (special !== !episodeNumber(next.season) || time(next.released) > cutoff) return;
            if (watchedAt(parsed, i)) continue;
            nextVideo(state, next.id);
            state.timeOffset = 1;
            return;
        }
    }
    // A report saves the place only. `played`, which Spool sends for every finished play, ticks and advances.
    function playback(record, state, target, exists, now, args, attempt) {
        const video = videoOf(record, target), position = attempt.position;
        if (args.failed && exists && target.video && video !== state.video_id) return 'settled';
        state.lastWatched = now;
        if (!nextVideo(state, video) && args.reason !== 'seek') {
            const delta = Math.min(Math.max(0, position - milliseconds(state.timeOffset)), attempt.elapsed);
            state.timeWatched = milliseconds(state.timeWatched) + delta;
            state.overallTimeWatched = milliseconds(state.overallTimeWatched) + delta;
        }
        state.duration = attempt.playerDuration || milliseconds(state.duration) || runtimeOf(target);
        // Spool up to 0.12, which sends no dates, relies on a stop in the credits to clear the place.
        state.timeOffset = args.deviceAt === undefined && args.event === 'stop' && state.duration && position > state.duration * 0.9 ? 0 : position;
        if (record.temp && !milliseconds(state.timesWatched)) record.removed = true;
        if (record.removed) record.temp = true;
    }
    // Whether the last change to an entry was a play: a play writes lastWatched and the change date alike, here and in
    // Stremio's apps, while an unmark or a removal leaves lastWatched behind.
    function byPlay(record, state) {
        return Math.abs(time(record._mtime) - time(state.lastWatched)) < 1000 && !(record.removed && !record.temp);
    }
    function markPlayed(record, state, target, value, now, episode) {
        if (episode) {
            // The place moves with a mark, or when its own episode is unmarked. Unmarking a season only takes ticks.
            const { ids, videos, marked, parsed } = episode;
            const current = marked.includes(state.video_id) && (target.video || value && target.season !== undefined);
            if (!value && !current && !marked.some(id => getWatched(parsed, ids, id))) fail('item_not_found');
            state.watched = setWatched(state.watched, ids, marked, value, parsed);
            if (!state.watched) fail('invalid_request');
            if (!current) return;
            const released = videos.get(marked[marked.length - 1]).released;
            // Spool marks a finished play seconds after its stop.
            if (value && byPlay(record, state) && time(now) - time(state.lastWatched) <= lateSlackMs) state.lastWatched = now;
            else if (value && time(released) > time(state.lastWatched))
                state.lastWatched = time(released) > time(now) ? now : released;
        } else if (value) {
            state.lastWatched = now;
        }
        if (value) {
            if (!milliseconds(state.flaggedWatched)) state.timesWatched = milliseconds(state.timesWatched) + 1;
            state.flaggedWatched = 1;
        } else {
            if (!episode) state.timesWatched = 0;
            state.timeWatched = state.flaggedWatched = 0;
        }
        if (value && episode && !live(record)) advanceSeries(state, episode, now);
        else state.timeOffset = 0;
    }
    // One play made at `at`, on an entry changed at `found` by the server. It moves the entry only when it is newer for certain.
    function latePlay(record, state, play, at, found, now, parent) {
        const video = videoOf(record, play.target), marks = play.played && !!play.target.video, other = state.video_id !== video;
        let episode;
        try { if (marks && parent) episode = episodeState(parent, state, play.target); } catch (error) {
            if (error.message !== 'invalid_request') throw error;
        }
        const recorded = found > at - lateSlackMs;
        // It came before, and its answer was lost: the series moved on from it, or the film or last episode is at its end.
        if (recorded && other && episode && getWatched(episode.parsed, episode.ids, video)) return 'applied';
        if (recorded && play.played && !other && milliseconds(state.flaggedWatched) && !milliseconds(state.timeOffset)) return 'applied';
        // Its own stop is what changed the entry; at most the mark is missing.
        const stopped = recorded && found < at + lateSlackMs && !other && byPlay(record, state)
            && Math.abs(milliseconds(state.timeOffset) - play.position) < 1000;
        if (stopped && !play.played) return 'applied';
        if (found >= at && !stopped) {
            // After a later play of another episode the tick is missing because nobody told; after an edit it may have been taken.
            if (!marks || !other || !byPlay(record, state)) return 'superseded';
            const raw = episode && setWatched(state.watched, episode.ids, episode.marked, true, episode.parsed);
            if (!raw) return 'rejected';
            state.watched = raw;
            return 'ticked';
        }
        playback(record, state, play.target, true, new Date(at).toISOString(), play,
            { position: play.position, playerDuration: play.duration, elapsed: 0 });
        if (play.played && (episode || !marks)) markPlayed(record, state, play.target, true, now, episode);
        return 'moved';
    }
    // The late plays of one library entry, oldest first, in one write. It gets the date of the last play, as Stremio's apps
    // date what they did offline: what happened after that, here or elsewhere, still counts as newer.
    function latePlays(plays, host) {
        const results = [], marked = plays.find(play => play.played && play.target.video);
        return writeLibrary((marked || plays[0]).itemId, host, true, (record, state, target, now, exists, parent, clock) => {
            const found = exists ? time(record._mtime) : 0;
            let last = 0, written = false;
            plays.forEach(play => {
                // A date still to come, from a clock put right since, says nothing: it changes no entry the account has.
                const ahead = exists && play.deviceAt > Date.now() + lateSlackMs, at = serverTime(play.deviceAt, clock, Math.ceil);
                const result = ahead ? 'superseded' : latePlay(record, state, play, at, found, now, parent);
                if (result === 'moved') last = Math.max(last, at);
                written = written || result === 'moved' || result === 'ticked';
                results.push(['moved', 'ticked'].includes(result) ? 'applied' : result);
            });
            if (!written) return 'settled';
            // Stremio's apps fetch an entry only when its date is in a later second than theirs. It must not pass the present,
            // or a stop that follows at once would look older.
            const date = Math.max(found, last, Math.min(Math.floor(found / 1000) * 1000 + 1000, time(now)));
            state.lastWatched = new Date(date).toISOString();
            return date;
        }, undefined, marked && 'late').then(() => results);
    }
    // Ticks need the account's add-on order, so whatever shows or writes them waits until this has ended.
    // After a failure, such as a start offline, the next library the account sends starts it again.
    function start() {
        orderFailed = false;
        return Promise.resolve().then(() => refresh(sourceHost)).catch(error => {
            if (error.message === 'configuration_changed') return;
            orderFailed = !accountOrder.length;
            log(sourceHost, 'warn', 'Stremio add-on refresh failed', { code: error.message });
        });
    }
    let starting = config.account ? start() : Promise.resolve();
    return {
        describe: () => ({ capabilities: capabilities() }),
        // A reconnect draft holds the saved account, which QML must not see.
        configuration: () => draft ? { mode: 'setup' } : config.account ? summary() : { mode: 'manual', connections: blocked.slice(),
            configuration: { addons: config.addons, server: config.server, approvedOrigins: config.approvedOrigins } },
        validateUrls: args => {
            const setup = setupUrls(args);
            return { addons: setup.urls.map(url => ({ url: url, origin: parseUrl(url).origin })),
                server: setup.server, serverOrigin: setup.serverOrigin, imageOrigins: setup.imageOrigins };
        },
        inspectConnections: (args, host) => {
            const setup = setupUrls(args);
            const allowed = setup.urls.map(url => parseUrl(url).origin).concat(setup.imageOrigins);
            const origins = [], addons = [], connections = [];
            let chain = Promise.resolve();
            setup.urls.forEach(url => { chain = chain.then(() => {
                let redirected;
                return json(host, url, undefined, allowed, 0, destination => {
                    if (consentable(destination)) redirected = destination.origin;
                }).catch(error => {
                    // A manifest answered from another host is named for consent like a companion catalogue host;
                    // saving with it allowed reads the manifest. Its path stays out: it can hold private keys.
                    if (!redirected || error.message !== 'redirect_origin_not_allowed') throw error;
                    if (origins.indexOf(redirected) < 0) {
                        origins.push(redirected);
                        connections.push({ origin: redirected, addon: parseUrl(url).origin, purpose: 'Add-on server' });
                    }
                    return null;
                });
            }).then(manifest => {
                if (!manifest) return undefined;
                const valid = validateManifest(manifest);
                addons.push({ name: valid.name, resources: valid.resources.map(entry => typeof entry === 'string' ? entry : entry.name) });
                const catalog = firstCatalog(valid);
                if (catalog) return companion(host, catalogProbe({ url: url }, catalog), allowed, 0).then(origin => {
                    if (origin && consentable(parseUrl(origin)) && origins.indexOf(origin) < 0) {
                        origins.push(origin);
                        connections.push({ origin: origin, addon: manifest.name, purpose: 'Companion catalogue' });
                    }
                });
            }); });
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
                }).then(manifest => addons.push({ url: url, manifest: compactManifest(validateManifest(manifest)) }));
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
                if (config.account || (draft && saved)) releases.clear();
                config = { addons: addons, server: server,
                    approvedOrigins: Array.from(new Set(allowed.concat(setup.serverOrigin ? [setup.serverOrigin] : []))),
                    account: null, pendingAddons: [], mediaOrigins: [], artworkOrigins: [], skipped: [] };
                signin = null;
                blocked = [];
                reset();
                announce();
                return { account: 'stremio', label: 'Stremio', detail: addons.length + ' add-ons', configuration: persisted(config) };
            });
        },
        // Sign-in, step 1: the password goes to Stremio only; the add-on hosts come back for the login screen to grant.
        signIn: (args, host) => {
            const email = typeof args.email === 'string' ? args.email.trim() : '';
            const password = typeof args.password === 'string' ? args.password : '';
            if (!email || email.length > 320 || !password || password.length > 4096) fail('credentials_required');
            const generation = ++setupGeneration;
            signin = null;
            return apiCall(host, 'login', { type: 'Login', email: email, password: password, facebook: false }).then(result => {
                if (!object(result) || !words(result.authKey) || result.authKey.length > 1024 || !object(result.user)
                    || !identifier(result.user._id) || result.user._id.length > 256) fail('invalid_response');
                const session = { authKey: result.authKey, user: result.user._id,
                    email: (words(result.user.email) ? result.user.email.trim() : email).slice(0, 320) };
                return apiCall(host, 'addonCollectionGet', { type: 'AddonCollectionGet', authKey: session.authKey, update: true })
                    .then(collection => {
                        if (generation !== setupGeneration) fail('configuration_changed');
                        const found = collectionAddons(collection);
                        signin = { session: session, addons: found.addons, skipped: found.skipped, companions: [] };
                        log(host, 'info', 'Signed in to Stremio', { addons: found.addons.length, skipped: found.skipped.length });
                        logSkipped(host, found);
                        return { origins: unique(found.addons.map(addonOrigin)), addons: found.addons.length, skipped: found.skipped.length };
                    }).catch(error => apiCall(host, 'logout', { type: 'Logout', authKey: session.authKey })
                        .then(() => { throw error; }, () => { throw error; }));
            });
        },
        // Step 2, once those hosts are granted: name the companion catalogue hosts their catalogues redirect to.
        // Bounded so slow add-ons cannot fail sign-in; a host found later waits for consent in settings.
        // Only HTTPS hosts outside the local network are granted unasked: a redirect never opens a private-network address.
        inspectAccount: (args, host) => {
            const attempt = signin;
            if (!attempt) fail('sign_in_required');
            const allowed = unique(attempt.addons.map(addonOrigin)), found = [];
            let expired = false;
            const probes = pool(attempt.addons.map((addon, index) => ({ addon: addon, index: index })), 4, entry => {
                const catalog = firstCatalog(entry.addon.manifest);
                if (!catalog || expired) return undefined;
                return companion(host, catalogProbe(entry.addon, catalog), allowed, 0).then(origin => { found[entry.index] = origin; }, error => {
                    if (cancelled(error)) throw error;
                    log(host, 'warn', 'Stremio add-on inspection failed', { code: error.message });
                });
            });
            probes.catch(() => undefined);
            return (host.delay ? Promise.race([probes, host.delay(inspectMs)]) : probes).then(() => {
                expired = true;
                if (signin !== attempt) fail('configuration_changed');
                attempt.companions = unique(found.filter(origin => origin && consentable(parseUrl(origin)))).slice(0, companionLimit);
                return { origins: attempt.companions };
            });
        },
        // Step 3: the account becomes this source's configuration. No credential returns to QML.
        finishSignIn: () => {
            const attempt = signin;
            if (!attempt) fail('sign_in_required');
            signin = null;
            ++setupGeneration;
            const serverOrigin = config.server ? parseUrl(config.server).origin : '';
            const previous = draft ? saved : config.account;
            if (!previous || previous.user !== attempt.session.user) releases.clear();
            config = { account: attempt.session, addons: attempt.addons, pendingAddons: [], server: config.server,
                approvedOrigins: unique(attempt.addons.map(addonOrigin).concat(attempt.companions, serverOrigin ? [serverOrigin] : [])),
                mediaOrigins: config.mediaOrigins, artworkOrigins: config.artworkOrigins, skipped: attempt.skipped };
            accountOrder = attempt.addons.map(addon => addon.url);
            blocked = [];
            reset();
            announce();
            const count = attempt.addons.length;
            return { account: 'stremio:' + attempt.session.user, label: 'Stremio', detail: attempt.session.email + ' · ' + count
                + (count === 1 ? ' add-on' : ' add-ons') + (attempt.skipped.length ? ' (' + attempt.skipped.length + ' skipped)' : '') };
        },
        refreshAccount: (args, host) => refresh(host).then(() => summary()),
        validateServer: args => {
            const value = serverUrl(args.server);
            return { server: value, origin: value ? parseUrl(value).origin : '' };
        },
        saveServer: (args, host) => {
            if (!config.account) fail('sign_in_required');
            const value = serverUrl(args.server), snapshot = config;
            return (value ? json(host, value + '/settings') : Promise.resolve(null)).then(settings => {
                if (settings && (!object(settings.values) || !words(settings.values.serverVersion))) fail('invalid_streaming_server');
                current(snapshot);
                // The replaced server's origin stops being trusted unless an add-on lives there.
                const old = snapshot.server ? parseUrl(snapshot.server).origin : '';
                const kept = snapshot.approvedOrigins.filter(origin => origin !== old
                    || snapshot.addons.concat(snapshot.pendingAddons).some(addon => addonOrigin(addon) === origin));
                config = Object.assign({}, snapshot, { server: value,
                    approvedOrigins: value ? unique(kept.concat(parseUrl(value).origin)) : kept });
                reset();
                sourceHost.emit('configuration', persisted(config));
                return summary();
            });
        },
        signOut: (args, host) => {
            const session = config.account || signin && signin.session;
            if (!session) return {};
            config = Object.assign({}, config, { account: null });
            reports.clear();
            return apiCall(host, 'logout', { type: 'Logout', authKey: session.authKey }).then(() => ({}), error => {
                log(host, 'warn', 'Stremio sign-out failed', { code: error.message });
                return {};
            });
        },
        approveOrigin: args => {
            const origin = originUrl(args.origin);
            if (config.account && args.purpose === 'connection') {
                // Granted by the host for a pending add-on or a catalogue host one was redirected to. A pending add-on
                // on that host is used at once: the stream picker lists its streams again right after.
                const ready = config.pendingAddons.filter(addon => addonOrigin(addon) === origin);
                if (!ready.length && !blocked.includes(origin)) fail('invalid_origin');
                blocked = blocked.filter(value => value !== origin);
                if (ready.length) {
                    const addons = config.addons.concat(ready);
                    // Back in the account's order at once: the first add-on for a title decides its ticks.
                    if (accountOrder.length) stableSort(addons, (a, b) => accountOrder.indexOf(a.url) - accountOrder.indexOf(b.url));
                    config = Object.assign({}, config, { approvedOrigins: unique(config.approvedOrigins.concat(origin)),
                        addons: addons, pendingAddons: config.pendingAddons.filter(addon => ready.indexOf(addon) < 0) });
                    reset();
                    announce();
                    return {};
                }
                if (config.approvedOrigins.includes(origin)) return {};
                config.approvedOrigins = config.approvedOrigins.concat(origin);
                sourceHost.emit('configuration', { approvedOrigins: config.approvedOrigins });
                return {};
            }
            if (config.account) {
                // A host that grants the whole registrable domain names it; one that does not cover this origin
                // (or an older host, which names none) leaves the grant to this exact origin.
                const domain = typeof args.domain === 'string' ? args.domain.toLowerCase() : '';
                const grant = domain && covers(domain, parseUrl(origin)) ? domain : origin;
                if (config.mediaOrigins.includes(grant) && config.approvedOrigins.includes(origin)) return {};
                config.mediaOrigins = unique(config.mediaOrigins.concat(grant));
                config.approvedOrigins = unique(config.approvedOrigins.concat(origin));
                sourceHost.emit('configuration', { approvedOrigins: config.approvedOrigins, mediaOrigins: config.mediaOrigins });
                return {};
            }
            blocked = blocked.filter(value => value !== origin);
            if (config.approvedOrigins.includes(origin)) return {};
            config.approvedOrigins = config.approvedOrigins.concat(origin);
            sourceHost.emit('configuration', { approvedOrigins: config.approvedOrigins });
            return {};
        },
        libraries: () => {
            const rows = catalogs(false);
            const collection = row => row.catalog.type === 'series' ? 'tvshows' : 'movies';
            if (!config.account)
                return { items: rows.map(row => ({ id: catalogId(row), title: sourcedTitle(row), collectionType: collection(row) })) };
            // One library for the account; catalogues are Home rows (Spool versions without placement list them too).
            const titles = rows.map(row => catalogTitle(row.catalog));
            return { items: [{ id: libraryId, title: 'Stremio' }].concat(rows.map((row, index) => ({ id: catalogId(row),
                title: titles.indexOf(titles[index]) !== titles.lastIndexOf(titles[index]) ? sourcedTitle(row) : titles[index],
                collectionType: collection(row), placement: 'home' }))) };
        },
        browse: reported('browse', (args, host) => config.account && args.parentId === libraryId ? libraryPage(args, host)
            : catalogPage(args, host, false)),
        latest: reported('latest', (args, host) => {
            const limit = Math.min(100, Math.max(1, bounded(args.limit, 1000, 20)));
            if (!config.account || !args.parentId) return { items: [], cursor: null, exhausted: true };
            return (args.parentId === libraryId ? libraryPage({ limit: limit, sortBy: 'DateCreated', sortOrder: 'Descending' }, host)
                : catalogPage({ parentId: args.parentId, limit: limit }, host, false, true))
                .then(page => ({ items: page.items, cursor: null, exhausted: true }));
        }),
        filterOptions: reported('filterOptions', (args, host) => {
            if (!config.account || args.parentId !== libraryId) fail('unsupported_operation');
            return libraryItems(host).then(items => {
                const types = [], labels = { Movie: 'Movies', Series: 'Series', Video: 'Other' };
                items.forEach(record => {
                    const type = seriesType(record.type);
                    if (!record.removed && !types.includes(type)) types.push(type);
                });
                return { itemTypes: types.sort().map(type => ({ label: labels[type], value: type })),
                    supported: ['includeItemTypes', 'filters:IsPlayed', 'filters:IsUnplayed', 'filters:IsResumable'] };
            });
        }),
        // Stremio's Continue Watching: in-progress entries in resume, advanced next episodes (<5 s) in nextUp.
        resume: reported('resume', (args, host) => continueWatching(args, host, false)),
        nextUp: reported('nextUp', (args, host) => continueWatching(args, host, true)),
        report: (args, host) => {
            if (!config.account) fail('unsupported_capability');
            if (!['start', 'progress', 'stop'].includes(args.event)) fail('invalid_report');
            const position = positionMs(args.positionTicks);
            // Spool ends a play that never told it a place with 0. The entry keeps the place it has.
            if (args.failed && !position) return {};
            const playerDuration = args.runtimeTicks !== undefined && args.runtimeTicks !== null ? positionMs(args.runtimeTicks) : 0;
            if (args.deviceAt !== undefined && (!Number.isSafeInteger(args.deviceAt) || args.deviceAt <= 0)) fail('invalid_request');
            if (lastTracks && lastTracks.itemId === args.itemId && lastTracks.variantId === args.variantId)
                lastTracks.selected = lastTracks.sources[args.subtitleStreamIndex];
            const now = args.deviceAt || Date.now(), previous = reports.get(args.itemId);
            const last = previous && !previous.stopped && previous.session === config.account && previous.play === args.playSessionId ? previous : null;
            if (args.event === 'progress' && !progressDue(last, position, args.paused === true, args.reason, now)) return {};
            const elapsed = last && args.event !== 'start' ? Math.max(0, now - last.at + 5000) : 0;
            const attempt = { at: now, position: position, playerDuration: playerDuration, elapsed: elapsed,
                paused: args.paused === true, saved: false, session: config.account, play: args.playSessionId };
            reports.delete(args.itemId);
            attempt.stopped = args.event === 'stop';
            if (!attempt.stopped || args.deviceAt !== undefined) reports.set(args.itemId, attempt);
            if (reports.size > 64) reports.delete(reports.keys().next().value);
            return writeLibrary(args.itemId, host, true, (record, state, target, date, exists) =>
                playback(record, state, target, exists, date, args, attempt), args.deviceAt).then(written => {
                attempt.saved = true;
                if (attempt.stopped && written) {
                    attempt.modified = time(written._mtime);
                    attempt.video = written.state.video_id;
                }
                return {};
            }, error => {
                if (error.message !== 'http_401' && !cancelled(error))
                    log(host, 'warn', 'Stremio progress write failed', defined({ code: error.message }, { step: error.step }));
                throw error;
            });
        },
        progress: (args, host) => {
            const position = positionMs(args.positionTicks);
            return writeLibrary(args.itemId, host, position > 0, (record, state, target, now, exists) => {
                const other = target.video && state.video_id !== target.video;
                if (!position && other) fail('item_not_found');
                if (position && exists && (record.removed && !record.temp || other)) return 'settled';
                if (!exists) {
                    nextVideo(state, videoOf(record, target));
                    state.duration = runtimeOf(target);
                    state.lastWatched = now;
                }
                state.timeOffset = position;
            }).then(written => { if (!written) fail('item_not_found'); return {}; });
        },
        played: (args, host) => {
            if (typeof args.value !== 'boolean') fail('invalid_value');
            const at = args.deviceAt;
            if (at !== undefined && (!args.value || !Number.isSafeInteger(at) || at <= 0)) fail('invalid_request');
            return writeLibrary(args.itemId, host, args.value, (record, state, target, now, exists, parent, clock) => {
                // Only automatic marks carry a date. Our own delayed stop can have a later modification date.
                if (at !== undefined && exists) {
                    const stop = reports.get(args.itemId);
                    if (stop && stop.stopped && stop.session === config.account && stop.at === at && stop.saved) {
                        if (stop.modified !== time(record._mtime) || stop.position !== state.timeOffset || stop.video !== state.video_id)
                            return 'settled';
                    } else if (time(record._mtime) > serverTime(at, clock)) return 'settled';
                }
                return markPlayed(record, state, target, args.value, now, parent && episodeState(parent, state, target, now));
            }, undefined, true).then(written => { if (!written) fail('item_not_found'); return {}; });
        },
        pastPlays: (args, host) => {
            const session = config.account, entries = new Map(), results = [];
            if (!session) fail('unsupported_capability');
            if (!Array.isArray(args.plays)) fail('invalid_request');
            args.plays.forEach((play, index) => {
                try {
                    if (!Number.isSafeInteger(play.deviceAt) || play.deviceAt <= 0) fail('invalid_request');
                    const target = libraryTarget(play.itemId), entry = key([target.type, target.id]);
                    const row = { index: index, itemId: play.itemId, target: target, deviceAt: play.deviceAt, played: play.played === true,
                        position: positionMs(play.positionTicks), duration: play.runtimeTicks ? positionMs(play.runtimeTicks) : 0 };
                    if (!entries.has(entry)) entries.set(entry, []);
                    entries.get(entry).push(row);
                } catch (_) { results[index] = 'rejected'; }
            });
            let failure, failed = 0, answered = false, over = false;
            const never = ['invalid_request', 'invalid_item_id', 'metadata_unavailable', 'invalid_metadata', 'http_400', 'http_413', 'http_422'];
            const signedOut = () => !!failure && failure.message === 'http_401';
            // Four entries at once, as an operation has 15 seconds.
            const told = pool(Array.from(entries.values()), 4, plays => {
                // After four failures in a row it is the account that is out of reach, not a title.
                if (over || failed > 3) return undefined;
                return Promise.resolve().then(() => {
                    sameAccount(session);
                    return latePlays(plays, host);
                }).catch(error => {
                    if (error.message !== 'http_401' && !cancelled(error))
                        log(host, 'warn', 'Stremio late play failed', defined({ code: error.message }, { step: error.step }));
                    if (never.includes(error.message)) return plays.map(() => 'rejected');
                    // An add-on that does not answer says nothing about the account.
                    if (error.step !== 'lookup') {
                        ++failed;
                        if (!signedOut()) failure = error;
                    }
                    return undefined;
                }).then(answers => {
                    if (!answers) return;
                    plays.forEach((play, index) => { results[play.index] = answers[index]; });
                    answered = true;
                    failed = 0;
                });
            });
            // It ends before its time does. A write still on its way after 12.5 seconds is known when its play comes again.
            const late = host.delay(10000).then(() => host.delay(2500)).catch(() => told);
            return Promise.race([told, late]).then(() => {
                over = true;
                sameAccount(session);
                if (failure && (!answered || signedOut())) throw failure;
                return { results: args.plays.map((_, index) => results[index] || 'later') };
            });
        },
        // Stremio has no separate favourites: its library is the saved list, so favourite means in the library.
        favorite: (args, host) => {
            if (typeof args.value !== 'boolean') fail('invalid_value');
            return writeLibrary(args.itemId, host, args.value, record => {
                if (args.value ? !record.removed && !record.temp : record.removed && !record.temp) return false;
                record.removed = !args.value;
                record.temp = false;
            }).then(written => {
                // Membership changes what the Stremio library lists; the item's own state Spool publishes itself.
                if (written) sourceHost.emit('changed', { itemId: args.itemId });
                return {};
            });
        },
        search: (args, host) => catalogPage(args, host, true),
        details: (args, host) => detail(args, host).then(value => withLibrary(value, args.itemId, host)).then(value => ({ item: value })),
        items: (args, host) => {
            // Replay compares these rows against the queued play. Never substitute an unknown state.
            const session = config.account, snapshot = session ? libraryItems(host, true) : Promise.resolve();
            return snapshot.then(items => {
                const rows = [], ids = args.ids || []; let chain = Promise.resolve();
                ids.forEach(id => {
                    chain = chain.then(() => detail({ itemId: id }, host)).then(value => withLibrary(value, id, host, items))
                        .then(value => rows.push(value), error => {
                            // One title no add-on knows is left out of a batch, not the batch with it.
                            if (ids.length < 2 || !['metadata_unavailable', 'invalid_metadata'].includes(error.message)) throw error;
                        });
                });
                return chain.then(() => { sameAccount(session); return { items: rows, cursor: null, exhausted: true }; });
            });
        },
        seasons: (args, host) => meta({ itemId: args.seriesId }, host).then(value => {
            const numbers = Array.from(new Set(episodesOf(value).map(entry => episodeNumber(entry.season)))).filter(number => number !== undefined);
            numbers.sort(seasonOrder);
            return localPage(numbers, args, number => ({
                id: key([args.seriesId, String(number)]), title: number === 0 ? 'Specials' : 'Season ' + number,
                type: 'Season', season: number, seriesId: args.seriesId }));
        }),
        episodes: (args, host) => meta({ itemId: args.seriesId }, host).then(value => {
            const season = args.seasonId ? unpack(args.seasonId, 2) : null;
            if (season && (season.length !== 2 || season[0] !== args.seriesId || episodeNumber(season[1]) === undefined)) fail('invalid_item_id');
            const videos = episodesOf(value).filter(entry => !season || episodeNumber(entry.season) === Number(season[1]));
            if (videos.some(video => episodeNumber(video.season) !== undefined || episodeNumber(video.episode) !== undefined))
                stableSort(videos, (a, b) => seasonOrder(episodeNumber(a.season), episodeNumber(b.season))
                    || (episodeNumber(a.episode) ?? Infinity) - (episodeNumber(b.episode) ?? Infinity)
                    || time(a.released) - time(b.released));
            const series = unpack(args.seriesId, 2)[1];
            const session = config.account, loaded = session ? libraryItems(host).then(items => starting.then(() => items.get(series)), error => {
                if (cancelled(error)) throw error;
                return undefined;
            }) : Promise.resolve(undefined);
            return loaded.then(record => {
                sameAccount(session);
                const ids = tickIds(value);
                const watchedState = record && ids.length ? parseWatched(record.state.watched, ids) : null;
                return localPage(videos, args, entry => applyEpisodeState(episodeItem(entry, value, args.seriesId), record, entry.id, watchedState, ids));
            });
        }),
        // With nothing playable, connect names the first add-on host to allow, for the picker to ask at once.
        streams: (args, host) => streamList(args, host, true).then(rows => {
            const release = preferred(unpack(args.itemId, 2));
            const index = release ? rows.findIndex(row => matchesRelease(row, release)) : -1;
            if (index > 0) rows.unshift(rows.splice(index, 1)[0]);
            const result = { items: rows.map(row => ({ id: row.id, title: row.title, detail: row.detail, addon: row.addon, kind: row.kind,
                disabled: row.disabled, reason: row.reason, origin: row.origin })) };
            const ask = !rows.some(row => !row.disabled) && rows.find(row => row.reason === 'connection_required' && row.origin);
            if (ask) result.connect = { name: ask.title, origin: ask.origin };
            return result;
        }),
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
        browserDownload: (args, host) => resolve(Object.assign({}, args, { mode: 'original' }), host, true, true),
        download: (args, host) => resolve(args, host, true)
    };
}
