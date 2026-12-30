// SPDX-License-Identifier: 0BSD
import { createSource } from '../logic/provider.mjs';

// A download goes on for days, over restarts, with lists that change meanwhile.
export function runDownloadContract() {
    function check(ok, message) { if (!ok) throw new Error('download: ' + message); }
    const media = 'https://media.invalid', server = 'http://127.0.0.1:11470', hash = 'b'.repeat(40);
    const addons = ['first', 'second'].map(id => ({ url: 'https://' + id + '.invalid/key-' + id + '/manifest.json',
        manifest: { id: id, name: 'Add-on ' + id, types: ['series'], resources: ['stream'], catalogs: [] } }));
    const config = { addons: addons, approvedOrigins: ['https://first.invalid', 'https://second.invalid', media, server], server: server };
    let lists, broken = '', files = [], refused = 0, asked = 0;
    const host = { log: () => {}, emit: () => {}, http: (url, options) => {
        if (options && options.method === 'HEAD') return Promise.resolve({ status: refused || 200, headers: { 'content-length': '1234' } });
        if (url.endsWith('/create')) return Promise.resolve({ status: 200, body: '{}' });
        if (url.endsWith('/stats.json')) return Promise.resolve({ status: 200, body: JSON.stringify({ files: files }) });
        const name = url.includes('first.invalid') ? 'first' : 'second';
        ++asked;
        if (broken === name) return Promise.reject(new Error('network_error'));
        return Promise.resolve({ status: 200, body: JSON.stringify({ streams: lists[name] || [] }) });
    } };
    const item = episode => JSON.stringify(['series', 'show:1:' + episode, 'show']);
    const file = (path, filename, group, size) => ({ name: 'HD', url: media + path,
        behaviorHints: { filename: filename, videoSize: size, bingeGroup: group } });
    // Every call is a new start of Spool, with a new list.
    function download(episode, answer) {
        return createSource(config, host).download(Object.assign({ itemId: item(episode), mode: 'original' }, answer), host);
    }
    function rows(episode) {
        return createSource(config, host).streams({ itemId: item(episode) }, host).then(list => list.items);
    }
    function fails(action, expected) {
        return Promise.resolve().then(action).then(() => { throw new Error('download: expected ' + expected); },
            error => check(error.message === expected, 'expected ' + expected + ', got ' + error.message));
    }
    const asks = plan => check(plan.pick && plan.pick.kind === 'stream' && plan.pick.lasting, 'a lasting question');
    let saved, other;
    lists = { first: [file('/a?ticket=1', 'film.720p.mkv', 'g720', 700), file('/b?ticket=2', 'film.1080p.mkv', 'g1080', 1080)],
        second: [file('/c?ticket=3', 'film.1080p.mkv', 'g1080', 1080)] };
    return download(1).then(asks).then(() => rows(1)).then(items => {
        saved = items[1].id;
        other = items[0].id;
        check(new Set(items.map(row => row.id)).size === 3, 'each row has its own name');
        check(!/ticket|media|key-|film|\/|b{8}/.test(items.map(row => row.id).join()), 'and it tells nothing');
        return download(1, { stream: saved });
    }).then(plan => {
        check(plan.url === media + '/b?ticket=2', 'the saved stream after a restart');
        // The same file with a new link, at another place in the list.
        lists.first = [file('/x?ticket=8', 'film.2160p.mkv', 'g2160', 2160), file('/n/9?ticket=9', 'film.1080p.mkv', 'g1080', 1080),
            file('/a?ticket=7', 'film.720p.mkv', 'g720', 700)];
        return download(1, { stream: saved });
    }).then(plan => check(plan.url === media + '/n/9?ticket=9', 'the same file, not the same place'))
        .then(() => download(1, { stream: other })).then(plan => check(plan.url === media + '/a?ticket=7', 'the other one too'))
        .then(() => {
            broken = 'first';
            return fails(() => download(1, { stream: saved }), 'network_error');
        }).then(() => {
            broken = '';
            lists.first = [file('/n/9?ticket=9', 'film.1080p.mkv', 'g1080', 999)];
            return fails(() => download(1, { stream: saved }), 'selected_variant_unavailable');
        }).then(() => fails(() => download(1, { stream: '2' }), 'selected_variant_unavailable'))
        .then(() => {
            // Without a file name only the address and the words of the add-on tell files apart.
            lists = { first: [{ name: '1080p', url: media + '/play.mkv?id=1' }, { name: '720p', url: media + '/play.mkv?id=2' }] };
            return rows(2);
        }).then(items => {
            saved = items[0].id;
            lists.first.reverse();
            return download(2, { stream: saved });
        }).then(plan => {
            check(plan.url.endsWith('id=1'), 'told apart by the add-on\'s words');
            lists.first.pop();
            return fails(() => download(2, { stream: saved }), 'selected_variant_unavailable');
        }).then(() => {
            lists = { first: [{ url: media + '/play.mkv?id=1' }, { url: media + '/play.mkv?id=2' }] };
            return rows(2);
        }).then(items => {
            saved = items[1].id;
            return download(2, { stream: saved });
        }).then(plan => {
            check(plan.url.endsWith('id=2'), 'the very same link');
            lists.first = [{ url: media + '/play.mkv?id=3' }, { url: media + '/play.mkv?id=4' }];
            return fails(() => download(2, { stream: saved }), 'selected_variant_unavailable');
        }).then(() => {
            // A link that the server took back.
            lists = { first: [file('/b', 'film.mkv', 'g1080', 1080)] };
            return rows(1);
        }).then(items => {
            saved = items[0].id;
            refused = 404;
            return fails(() => download(1, { stream: saved }), 'selected_variant_unavailable');
        }).then(() => {
            refused = 0;
            // The chosen release is gone, and another one looks like it. A name alone does not make it the same file.
            const other = [
                ['a name without a size', file('/b', 'film.mkv', 'g1080'), file('/z', 'film.mkv', 'g720')],
                ['a name in the same group', file('/b', 'film.mkv', 'g1080'), file('/z', 'film.mkv', 'g1080')],
                ['another group', file('/b', 'film.mkv', 'g1080', 1080), file('/z', 'film.mkv', 'g720', 1080)],
                ['no group at all', file('/b', 'film.mkv', undefined, 1080), file('/z', 'film.mkv', undefined, 1080)],
                ['the same words', { name: 'HD', url: media + '/play.mkv?id=1' }, { name: 'HD', url: media + '/play.mkv?id=2' }]
            ];
            return other.reduce((before, row) => before.then(() => {
                lists = { first: [row[1]] };
                return rows(1);
            }).then(items => {
                saved = items[0].id;
                lists.first = [row[2]];
                return download(1, { stream: saved }).then(() => check(false, 'took another release: ' + row[0]),
                    error => check(error.message === 'selected_variant_unavailable', row[0] + ': ' + error.message));
            }), Promise.resolve());
        }).then(() => {
            // A torrent's hash is the file, whatever the add-on calls its group today.
            lists = { first: [{ name: 'T', infoHash: hash, fileIdx: 1, behaviorHints: { bingeGroup: 'g' } }] };
            files = [{ name: 'e1.mkv', length: 5 }];
            return rows(1);
        }).then(items => {
            saved = items[0].id;
            lists.first[0].behaviorHints.bingeGroup = 'h';
            return download(1, { stream: saved, file: '0' });
        }).then(plan => {
            check(plan.url === server + '/' + hash + '/0', 'the same torrent in another group');
            lists = { first: [file('/b', 'film.mkv', 'g1080', 1080)] };
            return rows(1);
        }).then(items => {
            saved = items[0].id;
            // The next episodes take the like of the first one's answer.
            lists = { first: [file('/2/720', 'e2.720p.mkv', 'g720', 7), file('/2/1080', 'e2.1080p.mkv', 'g1080', 8)],
                second: [file('/2/other', 'e2.other.mkv', 'g1080', 9)] };
            return download(2, { follow: { stream: saved } });
        }).then(plan => {
            check(plan.url === media + '/2/1080' && !plan.pick, 'the same release of the same add-on');
            const answer = plan.answer;
            check(answer.stream !== saved, 'with an answer of its own');
            return download(2, answer).then(again => check(again.url === plan.url, 'which finds it again'));
        }).then(() => {
            lists.first.pop();
            return download(2, { follow: { stream: saved } });
        }).then(asks).then(() => {
            broken = 'first';
            return fails(() => download(2, { follow: { stream: saved } }), 'network_error');
        }).then(() => {
            broken = '';
            lists = { first: [{ name: 'HD', url: media + '/plain.mkv' }] };
            return rows(1);
        }).then(items => download(2, { follow: { stream: items[0].id } })).then(asks).then(() => {
            lists = { first: [{ name: 'T', infoHash: hash, fileIdx: 1, behaviorHints: { bingeGroup: 'g' } }] };
            files = [{ name: 'e1.mkv', length: 5 }, { name: 'e2.mkv', length: 6 }];
            return rows(1);
        }).then(items => {
            saved = items[0].id;
            return download(1, { stream: saved });
        }).then(plan => {
            check(plan.pick.kind === 'torrent' && plan.pick.lasting, 'a torrent asks which file');
            return download(2, { follow: { stream: saved, file: '0' } });
        }).then(plan => check(plan.url === server + '/' + hash + '/1' && plan.answer.file === '1', 'the file meant for this episode'))
        .then(() => {
            // A queue that goes on after a break needs no list that is minutes old.
            lists = { first: [file('/b', 'film.mkv', 'g', 1)] };
            const source = createSource(config, host);
            return source.streams({ itemId: item(1) }, host).then(list => {
                asked = 0;
                return source.download({ itemId: item(1), mode: 'original', stream: list.items[0].id }, host).then(() => {
                    check(asked === 0, 'the list that was just shown is used');
                    const now = Date.now;
                    Date.now = () => now() + 10 * 60 * 1000;
                    return source.download({ itemId: item(1), mode: 'original', stream: list.items[0].id }, host)
                        .then(() => { Date.now = now; }, error => { Date.now = now; throw error; });
                }).then(() => check(asked === 2, 'and an old one is asked for again'));
            });
        });
}
