// SPDX-License-Identifier: 0BSD
// Account health notes (the SDK's status event) and the account's name, against a scripted api.strem.io and
// add-ons. Every name and host here is invented; nothing live is contacted.
import { createSource } from '../logic/provider.mjs';

const api = 'https://api.strem.io/api/';
const email = 'alex@example.com', password = 'example password', authKey = 'example-session-key';
const catalog = 'https://catalog.example.com', torrents = 'https://torrents.example.com', addon = 'https://addon.example.com';
const mirror = 'https://mirror.example.com', server = 'http://127.0.0.1:11470';
const hosts = ['catalog.example.com', 'torrents.example.com', 'addon.example.com', 'mirror.example.com', 'legacy.example.com',
    '127.0.0.1', 'api.strem.io'];
const film = JSON.stringify(['movie', 'tt001']);
const hash = '0123456789abcdef0123456789abcdef01234567';
const review = { action: 'settings', actionLabel: 'Review add-ons' };

const streamManifest = (id, name) => ({ id: id, name: name, version: '1.0.0', resources: ['stream'], types: ['movie'],
    idPrefixes: ['tt'], catalogs: [] });
const entries = {
    catalog: { transportUrl: catalog + '/manifest.json', manifest: { id: 'example.catalog', name: 'Example Catalogue', version: '1.0.0',
        resources: ['catalog', 'meta'], types: ['movie'], idPrefixes: ['tt'], catalogs: [{ type: 'movie', id: 'top', name: 'Popular' },
            { type: 'movie', id: 'mirrored', name: 'Mirrored' }] } },
    torrents: { transportUrl: torrents + '/example-key/manifest.json', manifest: streamManifest('example.torrents', 'Example Torrents') },
    torrentsTwo: { transportUrl: torrents + '/second/manifest.json', manifest: streamManifest('example.torrents.two', 'Example Torrents Two') },
    addon: { transportUrl: addon + '/manifest.json', manifest: streamManifest('example.addon', 'Example Add-on') },
    local: { transportUrl: server + '/local-addon/manifest.json', manifest: { id: 'org.stremio.local', name: 'Local Files',
        resources: ['catalog', 'meta', 'stream'], types: ['movie'], catalogs: [] } },
    legacy: { transportUrl: 'https://legacy.example.com/stremio/v1', manifest: { id: 'example.legacy', name: 'Example Legacy',
        version: '1.0.0', resources: ['subtitles'], types: ['movie'], catalogs: [] } }
};
// Every reason a skip can record, and what the viewer reads for it.
const reasons = {
    local_files: 'plays files on the other device only', legacy_addon: 'uses an older add-on format',
    addon_configuration_required: 'needs setting up in Stremio first', https_required: 'uses an unsecured connection',
    invalid_url: "its address can't be used", unsupported_addon_resources: 'offers nothing Spool can show',
    invalid_manifest: 'its description could not be read', invalid_manifest_id: 'its description could not be read',
    invalid_manifest_name: 'its description could not be read', invalid_manifest_types: 'its description could not be read',
    invalid_manifest_resources: 'its description could not be read', invalid_manifest_id_prefixes: 'its description could not be read',
    invalid_manifest_catalogs: 'its description could not be read', invalid_manifest_behavior_hints: 'its description could not be read',
    duplicate_addon: 'installed twice', addon_limit: 'over the add-on limit', unexpected_error: 'could not be read'
};

function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('health contract: ' + message + ': ' + JSON.stringify(actual));
}
function check(value, message) { if (!value) throw new Error('health contract: ' + message); }
function rejects(operation, code) {
    return Promise.resolve().then(operation).then(() => { throw new Error('health contract: expected ' + code); },
        error => equal(error.message, code, 'error code ' + code));
}
function sequence(values, run) { return values.reduce((result, value) => result.then(() => run(value)), Promise.resolve()); }
function flush() {
    let chain = Promise.resolve();
    for (let index = 0; index < 50; ++index) chain = chain.then(() => undefined);
    return chain;
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function reply(data, status) { return { status: status || 200, body: JSON.stringify(data) }; }

function fixture(collection) {
    const f = { statuses: [], events: [], collection: collection.map(copy) };
    f.host = {
        capabilities: { originGrants: true, httpMetadata: true, search: true, userState: true },
        emit: (type, payload) => (type === 'status' ? f.statuses : f.events).push(type === 'status' ? copy(payload)
            : { type: type, payload: copy(payload) }),
        log: () => undefined,
        http: (url, request) => {
            if (url.startsWith(api)) {
                const method = url.slice(api.length);
                if (method === 'login') return Promise.resolve(reply({ result: { authKey: authKey, user: { _id: 'user-1', email: email } } }));
                if (method === 'logout') return Promise.resolve(reply({ result: { success: true } }));
                // A collection that never answers keeps the saved state as it was, for the notes it gives.
                if (method === 'addonCollectionGet')
                    return f.collection ? Promise.resolve(reply({ result: { addons: copy(f.collection) } })) : new Promise(() => undefined);
                return Promise.resolve(reply({ error: { code: 404, message: 'unknown method' } }));
            }
            if (url === catalog + '/manifest.json') return Promise.resolve(reply(entries.catalog.manifest));
            if (url === catalog + '/catalog/movie/top.json') return Promise.resolve(reply({ metas: [] }));
            if (url === catalog + '/catalog/movie/mirrored.json')
                return Promise.resolve({ status: 307, body: '', location: mirror + '/catalog/movie/mirrored.json' });
            if (url.startsWith(mirror)) return Promise.resolve(reply({ metas: [{ id: 'tt001', name: 'Example Film' }] }));
            if (url === server + '/settings') return Promise.resolve(reply({ values: { serverVersion: '4.20.8' } }));
            if (url.startsWith(torrents) && url.indexOf('/stream/') >= 0)
                return Promise.resolve(reply({ streams: [{ name: 'Example 1080p', infoHash: hash }] }));
            return Promise.resolve(reply({}, 404));
        }
    };
    return f;
}
function last(f) { return f.statuses[f.statuses.length - 1].issues; }
function codes(f) { return last(f).map(issue => issue.code); }
function saved(f) { return f.events.filter(event => event.type === 'configuration').pop().payload; }
function signIn(f) {
    const source = createSource({}, f.host);
    return source.signIn({ email: email, password: password }, f.host).then(() => source.inspectAccount({}, f.host))
        .then(() => source.finishSignIn({}, f.host)).then(result => ({ source: source, result: result }));
}
// The account as Spool starts it again, from what sign-in saved. Only its notes from then on are kept.
function restored(f, changes) {
    return signIn(f).then(() => {
        const configuration = Object.assign(copy(saved(f)), changes || {});
        f.statuses.length = 0;
        const source = createSource(configuration, f.host);
        return flush().then(() => source);
    });
}
// What Spool enforces, plus what this provider promises: no address in any line, and no list sent twice in a row.
function bounded(f, message) {
    f.statuses.forEach((payload, index) => {
        check(Array.isArray(payload.issues) && payload.issues.length <= 4, message + ': at most four notes');
        check(index === 0 || JSON.stringify(payload) !== JSON.stringify(f.statuses[index - 1]), message + ': no list repeats');
        payload.issues.forEach(issue => {
            const text = JSON.stringify(issue);
            check(/^[a-z][a-z0-9_]{0,47}$/.test(issue.code), message + ': code ' + issue.code);
            check(['info', 'warning', 'error'].includes(issue.severity), message + ': severity ' + text);
            check(typeof issue.summary === 'string' && issue.summary.length <= 120 && !/[\n\r]|:\/\//.test(issue.summary),
                message + ': summary ' + text);
            check(issue.details === undefined || Array.isArray(issue.details) && issue.details.length <= 8, message + ': details ' + text);
            (issue.details || []).forEach(line => {
                check(typeof line === 'string' && line.length <= 80 && !/[\n\r]|:\/\//.test(line), message + ': detail ' + line);
                hosts.forEach(name => check(line.toLowerCase().indexOf(name) < 0, message + ': no host in ' + line));
            });
            check(issue.action === undefined || ['settings', 'signIn', 'retry'].includes(issue.action), message + ': action ' + text);
            check(issue.actionLabel === undefined || issue.actionLabel.length <= 24, message + ': label ' + text);
        });
    });
}

// The account is named by its email alone; its health notes say what Spool skips.
function namedByEmail() {
    const f = fixture([entries.catalog, entries.torrents, entries.local, entries.legacy]);
    return signIn(f).then(signed => {
        equal(signed.result, { account: 'stremio:user-1', label: 'Stremio', detail: email }, 'the account is its email');
        equal(signed.source.describe().detail, email, 'and describes itself so');
        equal(f.statuses, [{ issues: [{ code: 'addons_unsupported', severity: 'info', summary: "2 add-ons aren't used by Spool",
            details: ['Local Files: plays files on the other device only', 'Example Legacy: uses an older add-on format'] }] }],
            'signing in sends the notes once; a permanent skip is info with no action');
        bounded(f, 'sign-in');
        // Spool replaces the line it saved at sign-in with the one a starting account describes.
        const again = createSource(copy(saved(f)), f.host);
        equal(again.describe().detail, email, 'a source started from saved configuration describes itself with the email');
        const draft = createSource({ setupContext: { accountId: 'a', purpose: 'reconnect' }, setupAccount: copy(saved(f)) }, f.host);
        check(!('detail' in draft.describe()), 'a reconnect draft describes no account');
        check(!('detail' in createSource({}, f.host).describe()), 'nor does a source not yet set up');
    });
}

// A source set up from add-on URLs has no account to name.
function addonsOnly() {
    const f = fixture([]);
    const source = createSource({}, f.host);
    return flush().then(() => {
        equal(f.statuses.length, 0, 'a source not yet set up sends no notes');
        return source.configure({ addons: [catalog + '/manifest.json'] }, f.host);
    }).then(result => {
        equal(result.detail, 'Add-ons only', 'without an account the subtitle says so');
        equal([source.describe().detail, createSource(result.configuration, f.host).describe().detail], ['Add-ons only', 'Add-ons only'],
            'and so does the source, set up or started again');
        equal(codes(f), ['no_stream_addons'], 'and its notes still say nothing can play');
        bounded(f, 'add-ons only');
    });
}

// Nothing wrong: an empty list, sent once, and not again when the add-ons are read again unchanged.
function cleanAccount() {
    const f = fixture([entries.catalog, entries.torrents]);
    return restored(f).then(source => source.refreshAccount({}, f.host)).then(() => {
        equal(f.statuses, [{ issues: [] }], 'a clean account sends issues: [] once');
        bounded(f, 'clean');
    });
}

function noStreamAddons() {
    const f = fixture([entries.catalog]);
    return signIn(f).then(() => {
        equal(last(f), [Object.assign({ code: 'no_stream_addons', severity: 'warning',
            summary: 'No add-on on this account provides streams.' }, review)], 'no stream add-on is one warning without details');
        bounded(f, 'no stream add-ons');
    });
}

// Torrent add-ons need a streaming server: the note names them once their streams have been listed, uses the code
// resolve throws, goes when a server is set and comes back when it is cleared.
function streamingServer() {
    const f = fixture([entries.catalog, entries.torrents, entries.torrentsTwo]);
    let source, rows;
    return restored(f).then(value => {
        source = value;
        equal(last(f), [], 'nothing is known about the add-ons before their streams are listed');
        return source.streams({ itemId: film }, f.host);
    }).then(result => {
        rows = result.items;
        equal(rows.map(row => row.reason), ['streaming_server_required', 'streaming_server_required'], 'both offer only torrents');
        equal(last(f), [Object.assign({ code: 'streaming_server_required', severity: 'warning',
            summary: '2 add-ons need a streaming server', details: ['Example Torrents', 'Example Torrents Two'] }, review)],
            'the add-ons are named');
        return source.streams({ itemId: film }, f.host);
    }).then(() => {
        equal(f.statuses.length, 2, 'listing the streams again sends nothing new');
        return rejects(() => source.resolve({ itemId: film, stream: rows[0].id }, f.host), last(f)[0].code);
    }).then(() => source.saveServer({ server: server }, f.host)).then(() => {
        equal(last(f), [], 'setting a server sends the list without it');
        return source.streams({ itemId: film }, f.host);
    }).then(() => source.saveServer({ server: '' }, f.host)).then(() => {
        equal(codes(f), ['streaming_server_required'], 'clearing it brings the note back');
        bounded(f, 'streaming server');
    });
}

// An add-on new in the account, and one whose catalogue answers from another host, wait for permission; granting
// each sends the list without it.
function connections() {
    const f = fixture([entries.catalog, entries.torrents]);
    let source;
    return restored(f).then(value => {
        source = value;
        f.collection.push(copy(entries.addon));
        return source.refreshAccount({}, f.host);
    }).then(() => {
        equal(last(f), [Object.assign({ code: 'connection_required', severity: 'warning',
            summary: '1 add-on is waiting for permission to connect', details: ['Example Add-on'] }, review)], 'the new add-on waits');
        source.approveOrigin({ origin: addon, purpose: 'connection' });
        equal(last(f), [], 'granting it sends the list without it');
        const row = source.libraries({}).items.find(entry => entry.title === 'Mirrored movies').id;
        return rejects(() => source.browse({ parentId: row, limit: 5 }, f.host), 'redirect_origin_not_allowed');
    }).then(() => {
        equal(last(f), [Object.assign({ code: 'connection_required', severity: 'warning',
            summary: '1 add-on is waiting for permission to connect', details: ['Example Catalogue'] }, review)],
            'an add-on whose catalogue answers from another host names the add-on, never the host');
        source.approveOrigin({ origin: mirror, purpose: 'connection' });
        equal(last(f), [], 'allowing that host clears it');
        bounded(f, 'connections');
    });
}

// Every note at once comes most urgent first.
function urgency() {
    const f = fixture([entries.catalog, entries.torrents, entries.local]);
    let source;
    return restored(f).then(value => {
        source = value;
        f.collection.push(copy(entries.addon));
        return source.refreshAccount({}, f.host);
    }).then(() => source.streams({ itemId: film }, f.host)).then(() => {
        equal(codes(f), ['streaming_server_required', 'connection_required', 'addons_unsupported'], 'most urgent first');
        bounded(f, 'urgency');
    });
}

// Every reason a skip records reads as words, never "can't be used"; long lists and long or hostile names stay
// within bounds and never show an address.
function skipReasons() {
    const names = Object.keys(reasons);
    const groups = [names.slice(0, 8), names.slice(8, 16), names.slice(16)];
    const account = { authKey: authKey, user: 'user-1', email: email };
    const notes = skipped => {
        const f = fixture([]);
        f.collection = null;
        createSource({ account: account, addons: [{ url: entries.torrents.transportUrl, manifest: entries.torrents.manifest }],
            approvedOrigins: [torrents], skipped: skipped }, f.host);
        return flush().then(() => {
            bounded(f, 'skip reasons');
            return last(f);
        });
    };
    return sequence(groups, group => notes(group.map((reason, index) => ({ name: 'Example Add-on ' + index, reason: reason })))
        .then(issues => {
            check(group.every(reason => reasons[reason] !== "can't be used"), 'every reason has its own words');
            equal(issues, [{ code: 'addons_unsupported', severity: 'info',
                summary: group.length === 1 ? "1 add-on isn't used by Spool" : group.length + " add-ons aren't used by Spool",
                details: group.map((reason, index) => 'Example Add-on ' + index + ': ' + reasons[reason]) }], 'reasons ' + group);
        })).then(() => notes(names.slice(0, 10).map(reason => ({ name: 'Example Add-on', reason: reason })))).then(issues => {
        equal([issues[0].summary, issues[0].details.length, issues[0].details[7]],
            ["10 add-ons aren't used by Spool", 8, 'and 3 more'], 'past eight lines the last says how many more');
        return notes([{ name: 'Example Add-on https://torrents.example.com/example-key/manifest.json', reason: 'addon_limit' },
            { name: 'Example '.repeat(8), reason: 'invalid_manifest_behavior_hints' }]);
    }).then(issues => {
        equal(issues[0].details[0], 'Example Add-on: over the add-on limit', 'an address in a name is left out');
        check(issues[0].details[1].length === 80 && /\u2026: its description could not be read$/.test(issues[0].details[1]),
            'a long name is cut to fit: ' + issues[0].details[1]);
    });
}

export function runHealthContract() {
    return [namedByEmail, addonsOnly, cleanAccount, noStreamAddons, streamingServer, connections, urgency, skipReasons]
        .reduce((chain, test) => chain.then(() => test().catch(error => {
            throw new Error(error.message + ' (' + test.name + ')');
        })), Promise.resolve());
}
