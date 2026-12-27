// SPDX-License-Identifier: 0BSD
import { createSource } from '../logic/provider.mjs';

export function runBingeContract() {
    function check(ok, message) { if (!ok) throw new Error('binge: ' + message); }
    const media = 'https://media.invalid';
    const addons = ['first', 'second'].map(id => ({ url: 'https://' + id + '.invalid/manifest.json',
        manifest: { id: id, name: 'Same name', types: ['series'], resources: ['stream', 'subtitles'], catalogs: [] } }));
    const config = { addons: addons, approvedOrigins: addons.map(addon => addon.url.split('/manifest')[0]),
        mediaOrigins: [media], account: { user: 'one', authKey: 'fixture' } };
    let missing = false, slow = false, broken = false, heads = 0, torrent = false;
    const server = 'http://127.0.0.1:11470';
    let reverse = false, firstReply, deadline, releaseTimer, started;
    const subtitleRequests = [];
    const host = {
        log: () => {},
        emit: (name, patch) => { if (name === 'configuration') Object.assign(config, patch); },
        http: (url, options) => {
            if (options && options.method === 'HEAD') {
                ++heads;
                return Promise.resolve({ status: broken ? 403 : 200 });
            }
            if (url.endsWith('addonCollectionGet')) return Promise.resolve({ status: 200,
                body: JSON.stringify({ result: { addons: addons.map(addon =>
                    ({ transportUrl: addon.url, manifest: addon.manifest })) } }) });
            if (url.endsWith('datastoreGet')) return Promise.resolve({ status: 200,
                headers: { date: new Date().toUTCString() },
                body: JSON.stringify({ result: [{ _id: 'show', type: 'series', name: 'Show', removed: false,
                    temp: false, _mtime: '2025-01-01T00:00:00.000Z', state: {} }] }) });
            if (url.endsWith('datastorePut')) return Promise.resolve({ status: 200, body: '{"result":{"success":true}}' });
            if (url.endsWith('/create')) return Promise.resolve({ status: 200, body: '{}' });
            if (url.endsWith('/stats.json')) return Promise.resolve({ status: 200,
                body: JSON.stringify({ files: [{ name: 'sample.mp4' }, { name: 'episode.mkv' }] }) });
            const first = url.includes('first.invalid');
            if (url.includes('/subtitles/')) {
                const name = first ? 'first' : 'second';
                subtitleRequests.push(name);
                const response = { status: 200, body: JSON.stringify({ subtitles: [
                    { url: media + '/' + name + '.vtt', title: name }, { url: 'https://elsewhere.invalid/ignored.vtt' }
                ] }) };
                if (first && slow) return new Promise(() => {});
                if (reverse && first) return new Promise(resolve => { firstReply = () => resolve(response); });
                if (reverse && firstReply) Promise.resolve().then(firstReply);
                return Promise.resolve(response);
            }
            if (first && slow) return new Promise(() => {});
            const streams = [{ name: 'HD', url: media + '/other.mp4' },
                { name: 'HD', url: media + (first ? '/wrong.mp4' : '/right.mp4'),
                    subtitles: [{ url: media + '/inline.vtt', title: 'inline' }],
                    behaviorHints: { bingeGroup: missing && !first ? 'different' : 'release' } }];
            if (torrent) streams[1] = { infoHash: 'a'.repeat(40), fileIdx: 1, behaviorHints: { bingeGroup: 'release' } };
            return Promise.resolve({ status: 200, body: JSON.stringify({ streams: streams }) });
        }
    };
    let source = createSource(config, host);
    function item(series, episode) { return JSON.stringify(['series', series + ':' + episode, series]); }
    function choose(series, index) {
        const id = item(series, 1);
        return source.streams({ itemId: id }, host).then(list =>
            source.resolve({ itemId: id, stream: list.items[index].id }, host));
    }
    function next(series) { return source.resolve({ itemId: item(series, 2), autoAdvance: true }, host); }
    function picker(result) { check(result.pick && result.pick.kind === 'stream', 'expected stream picker'); }
    function plays(result) { check(result.url === media + '/right.mp4', 'match group and add-on'); }
    function titles(result) { return result.streams.map(track => track.title).join(','); }
    function simultaneousAdvances() {
        const many = Array.from({ length: 6 }, (_, i) => ({ url: 'https://addon' + i + '.invalid/manifest.json',
            manifest: { id: 'addon' + i, name: 'Add-on', types: ['series'], resources: ['stream', 'subtitles'], catalogs: [] } }));
        const setup = { addons: many, approvedOrigins: many.map(a => a.url.split('/manifest')[0]).concat(media),
            releases: { user: null, items: [{ series: 'show', addon: 'addon1', group: 'release' }] } };
        function bounded(shared) {
            let active = 0;
            const state = { peak: 0, subtitles: 0, log: () => {}, emit: () => {}, http: (url, options) => {
                check(shared === url.includes('/stream/'), 'only the shared host fetches the matching release');
                if (shared) check(url.includes('addon1.invalid'), 'only the selected add-on is queried for streams');
                if (url.includes('/subtitles/')) ++state.subtitles;
                state.peak = Math.max(state.peak, ++active);
                check(active <= 4, 'Spool refuses a fifth concurrent request per host');
                return host.http(url, options).then(value => { --active; return value; });
            } };
            return state;
        }
        const shared = bounded(true);
        const account = createSource(setup, shared);
        return Promise.all(many.map((_, i) => {
            const operation = bounded(false);
            return account.resolve({ itemId: item('show', i + 1), autoAdvance: true }, operation).then(result => {
                plays(result);
                check(operation.subtitles === many.length && operation.peak <= 4, 'each Next visits every subtitle add-on');
            });
        })).then(() => check(shared.peak === 4, 'simultaneous Next requests fill the shared queue without overflowing it'));
    }
    return simultaneousAdvances().then(() => choose('show', 3)).then(result => {
        check(titles(result) === 'inline,first,second', 'manual subtitle order');
        reverse = true;
        source = createSource(config, host);
        return next('show');
    }).then(result => {
        plays(result);
        check(titles(result) === 'inline,first,second', 'Next preserves all subtitle sources in manual order');
        reverse = false;
    }).then(() => source.resolve({ itemId: item('show', 2) }, host)).then(picker)
        .then(() => source.streams({ itemId: item('show', 2) }, host)).then(list => {
            return source.resolve({ itemId: item('show', 2), stream: list.items[0].id }, host);
        }).then(result => {
            plays(result);
            return source.report({ event: 'stop', itemId: item('show', 2), variantId: result.variantId,
                positionTicks: '1000000', subtitleStreamIndex: 2 }, host);
        }).then(() => {
            subtitleRequests.length = 0;
            return source.resolve({ itemId: item('show', 3), autoAdvance: true }, host);
        }).then(result => {
            check(subtitleRequests.join(',') === 'second,first', 'previously used subtitle source gets priority');
            check(titles(result) === 'inline,first,second', 'priority keeps the displayed order');
            return source.download({ itemId: item('show', 2), autoAdvance: true, mode: 'original' }, host);
        }).then(picker).then(() => {
            missing = true;
            return next('show');
        }).then(picker).then(() => {
            missing = false;
            broken = true;
            heads = 0;
            return next('show');
        }).then(result => {
            picker(result);
            check(heads === 1, 'failed auto choice tried once');
            broken = false;
            const id = item('show', 2);
            return source.streams({ itemId: id }, host).then(list =>
                source.resolve({ itemId: id, autoAdvance: true, stream: list.items[1].id }, host));
        }).then(result => {
            check(result.url === media + '/other.mp4', 'manual fallback wins and clears the old group');
        }).then(() => next('show')).then(picker).then(() => {
            let chain = Promise.resolve();
            for (let i = 0; i <= 100; ++i) chain = chain.then(() => choose('s' + i, 3));
            return chain;
        }).then(() => {
            check(config.releases.items.length === 100, 'bounded persisted series list');
            source = createSource(config, host);
            return next('s0');
        }).then(picker).then(() => next('s1')).then(plays).then(() => {
            const other = createSource(Object.assign({}, config, { account: { user: 'two', authKey: 'fixture' } }), host);
            return other.resolve({ itemId: item('s100', 2), autoAdvance: true }, host);
        }).then(picker).then(() => {
            source = createSource(Object.assign({}, config, { mediaOrigins: [] }), host);
            return next('s100');
        }).then(result => {
            check(result.pick && result.pick.kind === 'consent', 'auto choice needs media consent');
            source.approveOrigin({ origin: media }, host);
            return source.resolve({ itemId: item('s100', 2), autoAdvance: true, stream: result.pick.stream }, host);
        }).then(plays).then(() => {
            torrent = true;
            source = createSource(Object.assign({}, config, { server: server }), host);
            return next('s100');
        }).then(result => {
            check(result.url && result.url.endsWith('/1'), 'torrent uses enumerated recommended file');
            torrent = false;
            slow = true;
            subtitleRequests.length = 0;
            host.delay = ms => {
                deadline = ms;
                return new Promise(resolve => { releaseTimer = resolve; });
            };
            const head = new Promise(resolve => { started = resolve; });
            const request = host.http;
            host.http = (url, options) => {
                if (options && options.method === 'HEAD') {
                    check(subtitleRequests.length === 2, 'subtitle requests start before preflight');
                    started();
                }
                return request(url, options);
            };
            const playback = next('s100');
            check(deadline === 3000, 'automatic deadline starts on Next');
            return head.then(() => {
                releaseTimer();
                return playback;
            });
        }).then(result => {
            plays(result);
            check(titles(result) === 'inline,second', 'deadline keeps completed subtitles despite stalled first add-on');
        });
}
