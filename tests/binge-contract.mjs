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
            if (url.endsWith('/create')) return Promise.resolve({ status: 200, body: '{}' });
            if (url.endsWith('/stats.json')) return Promise.resolve({ status: 200,
                body: JSON.stringify({ files: [{ name: 'sample.mp4' }, { name: 'episode.mkv' }] }) });
            const first = url.includes('first.invalid');
            if (first && slow) return new Promise(() => {});
            if (url.includes('/subtitles/')) return Promise.resolve({ status: 200, body: '{"subtitles":[]}' });
            const streams = [{ name: 'HD', url: media + '/other.mp4' },
                { name: 'HD', url: media + (first ? '/wrong.mp4' : '/right.mp4'),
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
    return choose('show', 3).then(() => {
        source = createSource(config, host);
        return next('show');
    }).then(plays).then(() => source.resolve({ itemId: item('show', 2) }, host)).then(picker)
        .then(() => source.streams({ itemId: item('show', 2) }, host)).then(list => {
            return source.resolve({ itemId: item('show', 2), stream: list.items[0].id }, host);
        }).then(plays).then(() => {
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
            return next('s100');
        }).then(plays);
}
