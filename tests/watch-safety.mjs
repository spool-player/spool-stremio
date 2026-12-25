// SPDX-License-Identifier: 0BSD
import { fixture } from './progress-contract.mjs';
import { parseWatched, setWatched } from '../logic/watched.mjs';

const show = JSON.stringify(['series', 'tt2001']), movie = JSON.stringify(['movie', 'tt1001']);
const ep = n => JSON.stringify(['series', 'tt2001:1:' + n, 'tt2001']);
const series = f => f.library.find(x => x._id === 'tt2001');
const mark = (f, n, value) => f.source.played({ itemId: ep(n), value: value !== false }, f.host);
const report = (f, event, n, seconds, extra) => f.report(event, seconds, false, n ? ep(n) : movie,
    Object.assign({ deviceAt: f.now, runtimeTicks: '24000000000' }, extra));
function check(ok) { if (!ok) throw new Error('unexpected state'); }
function rejects(promise, code) {
    return promise.then(() => { throw new Error('expected rejection'); }, error => check(error.message === code));
}
function intercept(f, part, handler) {
    const http = f.host.http;
    f.host.http = (url, opts) => url.includes(part) ? handler(() => http(url, opts), opts) : http(url, opts);
}
function answer(result) { return Promise.resolve({ status: 200, body: JSON.stringify({ result: result }) }); }
function holdMeta(f, action) {
    let resume, entered;
    const wait = new Promise(resolve => { resume = resolve; });
    const loading = new Promise(resolve => { entered = resolve; });
    intercept(f, '/meta/', next => { entered(); return wait.then(next); });
    const pending = report(f, 'stop', 1, 100);
    return loading.then(action).then(() => { resume(); return pending; });
}
const cases = {
    account(f) {
        intercept(f, '/login', () => answer({ authKey: 'fixture', user: { _id: 'another' } }));
        return rejects(holdMeta(f, () => f.source.signIn({ email: 'fixture@example.invalid', password: 'fixture' }, f.host)
            .then(() => f.source.finishSignIn())), 'configuration_changed').then(() => check(!f.puts.length));
    },
    signOut(f) {
        intercept(f, '/logout', () => answer({ success: true }));
        return rejects(holdMeta(f, () => f.source.signOut({}, f.host)), 'configuration_changed').then(() => check(!f.puts.length));
    },
    stale(f) {
        series(f)._mtime = new Date(f.now - 10000).toISOString();
        return report(f, 'stop', 2, 30, { deviceAt: f.now - 60000 }).then(() => check(!f.puts.length));
    },
    staleWithoutMetadata(f) {
        series(f)._mtime = new Date(f.now - 10000).toISOString();
        f.failing = 'lookup';
        return report(f, 'stop', 2, 30, { deviceAt: f.now - 60000 }).then(() => check(!f.puts.length));
    },
    undated(f) {
        const progress = n => f.source.progress({ itemId: ep(n), positionTicks: '800000000' }, f.host);
        return progress(2).then(() => { series(f).removed = true; return progress(1); }).then(() => check(!f.puts.length));
    },
    order(f) {
        let later;
        return holdMeta(f, () => {
            later = f.source.progress({ itemId: ep(1), positionTicks: '5000000000' }, f.host);
            // Give an unqueued progress write enough time to overtake the stop.
            let turn = Promise.resolve();
            for (let i = 0; i < 50; ++i) turn = turn.then(() => undefined);
            return turn;
        }).then(() => later).then(() => check(f.saved() === 500000));
    },
    concurrent(f) {
        let first = true;
        intercept(f, '/datastoreGet', next => next().then(result => {
            if (first) { first = false; series(f).removed = true; series(f).extra = 'changed'; }
            return result;
        }));
        return report(f, 'start', 1, 400).then(() => check(!f.puts.length && series(f).removed));
    },
    shift() {
        const ids = ['a', 'b', 'c', 'd'];
        const raw = setWatched(setWatched(null, ids, 'a', true), ids, 'c', true);
        check(setWatched(raw, ids.slice(1), 'd', true) === null);
        check(setWatched(raw, ids.concat('e'), 'e', true));
    },
    fallback(f) {
        const second = 'https://second.example/manifest.json';
        intercept(f, '/addonCollectionGet', next => next().then(response => {
            const addons = JSON.parse(response.body).result.addons;
            addons.push({ transportUrl: second, manifest: Object.assign({}, addons[0].manifest, { id: 'example.second' }) });
            return answer({ addons: addons });
        }));
        intercept(f, '/meta/', () => answer(null));
        let fallbackReads = 0;
        intercept(f, 'second.example/meta/', () => {
            ++fallbackReads;
            return Promise.resolve({ status: 200, body: JSON.stringify({ meta: f.metas.tt2001 }) });
        });
        series(f).state.watched = setWatched(null, ['tt2001:1:1'], 'tt2001:1:1', true);
        return f.source.refreshAccount({}, f.host).then(() => f.source.approveOrigin({ origin: 'https://second.example', purpose: 'connection' }, f.host))
            .then(() => f.source.episodes({ seriesId: show }, f.host)).then(page => {
                check(page.items.length && page.items[0].played === undefined);
                return rejects(mark(f, 1), 'invalid_request');
            }).then(() => check(!f.puts.length && fallbackReads === 1));
    },
    length() {
        const ids = ['a', 'b', 'c', 'd', 'e'];
        for (const n of [0, 2, 99999]) {
            const raw = 'e:' + n + ':eJyTZwAAAEAAIA==';
            check(parseWatched(raw, ids).status === 'unreadable' && setWatched(raw, ids, 'b', false) === null);
        }
    },
    missingTitle(f) {
        delete f.metas.tt2001;
        return rejects(mark(f, 2), 'invalid_request').then(() => check(!f.puts.length));
    },
    inconsistent(f) {
        f.metas.tt2001.videos[1].episode = 4;
        return rejects(mark(f, 2), 'invalid_request').then(() => check(!f.puts.length));
    },
    missing(f) {
        f.metas.tt2001.videos = [];
        return rejects(mark(f, 2), 'invalid_request').then(() => check(!f.puts.length));
    },
    noTickToClear(f) {
        return rejects(mark(f, 2, false), 'item_not_found').then(() => check(!f.puts.length));
    },
    removed(f) {
        series(f).removed = true;
        return mark(f, 1).then(() => check(series(f).removed && !series(f).temp));
    },
    flags(f) {
        series(f).state.flaggedWatched = 1;
        return f.source.details({ itemId: ep(1) }, f.host).then(reply => check(reply.item.played === true));
    },
    permanent(f) {
        series(f).state.watched = 'tt2001:1:1:2:eJyTZwAAAEAAIA==';
        return rejects(mark(f, 1), 'invalid_request').then(() => check(!f.puts.length));
    },
    duration(f) {
        series(f).state.duration = 600000;
        return report(f, 'start', 2, 0).then(() => report(f, 'stop', 2, 550))
            .then(() => check(f.saved() === 550000 && series(f).state.duration === 2400000 && !series(f).state.watched));
    },
    failedSwitch(f) {
        return report(f, 'stop', 2, 0, { failed: true }).then(() => check(!f.puts.length));
    },
    restart(f) {
        return report(f, 'start', 1, 2200).then(() => report(f, 'stop', 1, 2200, { transition: 'restart' }))
            .then(() => check(f.saved() === 2200000 && !series(f).state.watched));
    },
    seek(f) {
        return report(f, 'start', 1, 0).then(() => report(f, 'progress', 1, 2200, { reason: 'seek' }))
            .then(() => report(f, 'stop', 1, 2200)).then(() => check(f.saved() === 2200000 && !series(f).state.watched));
    },
    reset(f) {
        series(f).state.timeWatched = 2000000;
        return mark(f, 1, false).then(() => report(f, 'start', 1, 0)).then(() => check(!series(f).state.flaggedWatched));
    },
    count(f) {
        f.library[0].state.duration = 2400000;
        f.library[0].state.timeWatched = 1700000;
        return report(f, 'start', 0, 1700).then(() => report(f, 'stop', 0, 2200))
            .then(() => f.source.played({ itemId: movie, value: true }, f.host))
            .then(() => check(f.puts[f.puts.length - 1].state.timesWatched === 1));
    },
    advance(f) {
        const videos = f.metas.tt2001.videos;
        videos[2].released = videos[1].released;
        videos.reverse();
        return mark(f, 2).then(() => report(f, 'start', 1, 100)).then(() => report(f, 'stop', 1, 2200))
            .then(() => check(series(f).state.video_id === 'tt2001:1:3' && f.saved() === 1));
    },
    threshold(f) {
        return report(f, 'start', 1, 2199).then(() => report(f, 'stop', 1, 2200))
            .then(() => check(!series(f).state.watched && f.saved() === 1));
    },
    date(f) {
        series(f).state.video_id = 'tt2001:1:3';
        return mark(f, 3).then(() => check(Date.parse(series(f).state.lastWatched) <= f.now));
    },
    sameSecond(f) {
        return report(f, 'start', 1, 30).then(() => {
            f.now += 50;
            return report(f, 'stop', 1, 31, { deviceAt: f.now - 1 });
        }).then(() => check(f.saved() === 31000));
    },
    badRecord(f) {
        series(f).state.watched = 'broken';
        return rejects(report(f, 'start', 1, 50), 'invalid_request').then(() => check(!f.puts.length));
    },
    missingClock(f) {
        intercept(f, '/datastoreGet', next => next().then(reply => { delete reply.headers; return reply; }));
        return rejects(report(f, 'start', 1, 50), 'invalid_response').then(() => check(!f.puts.length));
    },
    clock(f) {
        const server = f.now - 3600000;
        intercept(f, '/datastoreGet', next => next().then(reply => { reply.headers.date = new Date(server).toUTCString(); return reply; }));
        return report(f, 'start', 1, 30).then(() => check(Date.parse(series(f)._mtime) === server && Date.parse(series(f).state.lastWatched) === server));
    },
    acknowledgement(f) {
        intercept(f, '/datastorePut', () => answer({ success: false }));
        return rejects(report(f, 'stop', 1, 100), 'invalid_response');
    },
    ambiguous(f) {
        intercept(f, '/datastorePut', () => Promise.resolve({ status: 200, body: '{"error":"failed","result":{"success":true}}' }));
        return rejects(report(f, 'stop', 1, 100), 'invalid_response');
    },
    forbidden(f) {
        intercept(f, '/datastoreGet', () => Promise.resolve({ status: 403, body: '{"error":{"code":403}}' }));
        return rejects(report(f, 'start', 1, 10), 'http_403');
    },
    retry(f) {
        f.failing = 'write';
        return rejects(report(f, 'progress', 1, 100), 'network_error').then(() => {
            f.failing = '';
            f.now += 5000;
            return report(f, 'progress', 1, 100);
        }).then(() => check(f.saved() === 100000));
    },
    lookup(f) {
        f.failing = 'read';
        return rejects(f.source.items({ ids: [ep(1)] }, f.host), 'network_error');
    },
    omitted(f) {
        f.metas.tt2001.videos = [];
        return rejects(f.source.items({ ids: [ep(1)] }, f.host), 'metadata_unavailable');
    },
    bounds() {
        check(setWatched(null, new Array(98217).fill('a'), 'a', true) === null);
        check(parseWatched('a:'.repeat(10000) + '1:eJwDAAAAAAE=', ['a']).status === 'unreadable');
    },
    large(f) {
        const videos = f.metas.tt2001.videos = Array.from({ length: 4000 }, (_, i) =>
            ({ id: 'tt2001:1:' + (i + 1), season: 1, episode: i + 1 }));
        series(f).state.watched = 'tt2001:1:4000:4000:eJz7/38UjDQAAHc78hw=';
        return mark(f, 1).then(() => check(series(f).state.timeOffset === 0 && videos.length === 4000));
    },
    legacy(f) {
        return f.report('start', 100, false, ep(1)).then(() => f.report('stop', 2200, false, ep(1)))
            .then(() => check(!series(f).state.watched && series(f).state.video_id === 'tt2001:1:1' && f.saved() === 0));
    }
};

export function runSafetyContract() {
    const failed = [], now = Date.now;
    return Object.keys(cases).reduce((chain, name) => chain.then(() => fixture().then(f => {
        Date.now = () => f.now;
        return cases[name](f);
    }).catch(() => failed.push(name)).then(() => { Date.now = now; })), Promise.resolve()).then(() => {
        if (failed.length) throw new Error('watch safety failures ' + failed.join(', '));
    });
}
