// SPDX-License-Identifier: 0BSD
import { fixture } from './progress-contract.mjs';
import { getWatched, parseWatched, setWatched, sortedVideoIds } from '../logic/watched.mjs';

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
// Starts a write, holds its first request to `part`, runs `action`, then lets the write go on.
function hold(f, part, write, action) {
    let resume, entered, held = false;
    const wait = new Promise(resolve => { resume = resolve; });
    const loading = new Promise(resolve => { entered = resolve; });
    intercept(f, part, next => {
        if (held) return next();
        held = true;
        entered();
        return wait.then(next);
    });
    const pending = write();
    return loading.then(action).then(() => { resume(); return pending; });
}
// Lets everything that waits for nothing else run on.
function turns() {
    let turn = Promise.resolve();
    for (let i = 0; i < 200; ++i) turn = turn.then(() => undefined);
    return turn;
}
const ids = f => sortedVideoIds(f.metas.tt2001.videos);
// The episodes Stremio shows as watched, from the entry as Spool left it.
function ticked(f) {
    const parsed = parseWatched(series(f).state.watched, ids(f));
    return ids(f).filter(id => getWatched(parsed, ids(f), id)).join();
}
const special = n => ({ id: 'tt2001:0:' + n, season: 0, episode: n, released: '2025-01-0' + n + 'T00:00:00Z' });
const second = { url: 'https://second.example/manifest.json', manifest: { id: 'example.second', name: 'Second', version: '1.0.0',
    resources: ['meta'], types: ['series'], idPrefixes: ['tt'], catalogs: [] } };
// Puts an add-on on a host not allowed yet into the account, first or last in its order.
function addSecond(f, first, meta) {
    intercept(f, '/addonCollectionGet', next => next().then(response => {
        const addons = JSON.parse(response.body).result.addons;
        addons[first ? 'unshift' : 'push']({ transportUrl: second.url, manifest: second.manifest });
        return answer({ addons: addons });
    }));
    intercept(f, 'second.example/meta/', () => Promise.resolve({ status: 200, body: JSON.stringify({ meta: meta() }) }));
}
const minute = 60000;
// A play made `ago` minutes ago, as Spool sends it: to the end, or left at `seconds`.
const late = (f, n, ago, seconds) => ({ itemId: n ? ep(n) : movie, deviceAt: f.now - ago * minute,
    positionTicks: String((seconds === undefined ? 2300 : seconds) * 10000000), runtimeTicks: '24000000000', played: seconds === undefined });
const send = (f, plays, results) => f.source.pastPlays({ plays: plays }, f.host)
    .then(reply => check(JSON.stringify(reply) === JSON.stringify({ results: results })));
// The entry as another device left it `ago` minutes ago: playing `video` there, unless `state` says otherwise.
function elsewhere(f, id, ago, video, state, entry) {
    const at = new Date(f.now - ago * minute).toISOString();
    Object.assign(f.library.find(x => x._id === id), { _mtime: at }, entry)
        .state = Object.assign({}, f.library.find(x => x._id === id).state, { video_id: video, lastWatched: at }, state);
}
// Late plays of that many saved films.
const films = (f, count) => Array.from({ length: count }, (_, i) => {
    f.library.push(Object.assign({}, f.library[0], { _id: 'tt5' + i }));
    return Object.assign(late(f, 0, 80 - i), { itemId: JSON.stringify(['movie', 'tt5' + i]) });
});
const agoOf = (f, value) => (f.now - Date.parse(value)) / minute;
const richer = f => Object.assign({}, f.metas.tt2001, { videos: [special(1)].concat(f.metas.tt2001.videos) });
const allowSecond = f => f.source.approveOrigin({ origin: 'https://second.example', purpose: 'connection' }, f.host);
const cases = {
    staleCompletion(f) {
        elsewhere(f, 'tt1001', 0.05, 'tt1001', { timeOffset: 900000 });
        const deviceAt = f.now - 9000;
        return report(f, 'stop', 0, 2300, { deviceAt: deviceAt })
            .then(() => check(!f.puts.length))
            .then(() => f.source.played({ itemId: movie, value: true, deviceAt: deviceAt }, f.host))
            .then(() => check(!f.puts.length))
            .then(() => f.source.played({ itemId: movie, value: true }, f.host))
            .then(() => check(f.saved() === 0));
    },
    delayedCompletion(f) {
        const deviceAt = f.now - 9000;
        return report(f, 'stop', 0, 2300, { deviceAt: deviceAt })
            .then(() => f.source.played({ itemId: movie, value: true, deviceAt: deviceAt }, f.host))
            .then(() => check(f.puts.length === 2 && f.saved() === 0));
    },
    interveningPlay(f) {
        const deviceAt = f.now;
        return report(f, 'stop', 0, 2300).then(() => {
            f.now += 5000;
            elsewhere(f, 'tt1001', 0, 'tt1001', { timeOffset: 900000 });
            return f.source.played({ itemId: movie, value: true, deviceAt: deviceAt }, f.host);
        }).then(() => check(f.puts.length === 1));
    },
    slowBody(f) {
        elsewhere(f, 'tt1001', 1.05, null, { timeOffset: 5000 });
        intercept(f, '/datastoreGet', next => next().then(response => {
            response.receivedAt = f.now;
            f.now += 4500;
            return response;
        }));
        return send(f, [late(f, 0, 1, 300)], ['applied']).then(() => check(f.saved() === 300000));
    },
    malformedLibrary(f) {
        let reads = 0;
        intercept(f, '/datastoreGet', next => ++reads === 1 ? answer(null) : next());
        const resume = () => f.source.resume({}, f.host);
        return rejects(resume(), 'invalid_response').then(resume)
            .then(page => check(reads === 2 && page.items.length > 0));
    },
    account(f) {
        intercept(f, '/login', () => answer({ authKey: 'fixture', user: { _id: 'another' } }));
        return rejects(hold(f, '/meta/', () => mark(f, 1), () => f.source.signIn({ email: 'fixture@example.invalid', password: 'fixture' }, f.host)
            .then(() => f.source.finishSignIn())), 'configuration_changed').then(() => check(!f.puts.length));
    },
    signOut(f) {
        intercept(f, '/logout', () => answer({ success: true }));
        return rejects(hold(f, '/datastoreGet', () => report(f, 'stop', 1, 100), () => f.source.signOut({}, f.host)), 'configuration_changed').then(() => check(!f.puts.length));
    },
    stale(f) {
        series(f)._mtime = new Date(f.now - 10000).toISOString();
        return report(f, 'stop', 2, 30, { deviceAt: f.now - 60000 }).then(() => check(!f.puts.length));
    },
    undated(f) {
        const progress = n => f.source.progress({ itemId: ep(n), positionTicks: '800000000' }, f.host);
        return progress(2).then(() => { series(f).removed = true; return progress(1); }).then(() => check(!f.puts.length));
    },
    order(f) {
        let later;
        return hold(f, '/datastoreGet', () => report(f, 'stop', 1, 100), () => {
            later = f.source.progress({ itemId: ep(1), positionTicks: '5000000000' }, f.host);
            // Give an unqueued progress write enough time to overtake the stop.
            return turns();
        }).then(() => later).then(() => check(f.saved() === 500000));
    },
    // Another app adds the title while Spool looks up its details: that entry is updated, never replaced.
    elsewhere(f) {
        const added = { _id: 'tt1002', name: 'Added elsewhere', type: 'movie', removed: false, temp: false, _mtime: '2026-01-01T00:00:00Z',
            state: { timesWatched: 3 } };
        return hold(f, '/meta/', () => f.source.progress({ itemId: JSON.stringify(['movie', 'tt1002']), positionTicks: '800000000' }, f.host),
            () => { f.library.push(added); }).then(() => {
            const put = f.puts[0];
            check(put.name === added.name && put.state.timesWatched === 3 && !put.removed && put.state.timeOffset === 80000);
        });
    },
    // A report saves the place and nothing else, whatever the add-ons answer. `played` ticks and advances.
    position(f) {
        f.failing = 'lookup';
        series(f).state.timeWatched = 1700000;
        return report(f, 'start', 1, 2000).then(() => { f.now += 60000; return report(f, 'progress', 1, 2060); })
            .then(() => { f.now += 60000; return report(f, 'stop', 1, 2280); }).then(() => {
                const state = series(f).state;
                check(!f.requests.includes('meta') && f.puts.length === 3 && f.saved() === 2280000);
                check(state.video_id === 'tt2001:1:1' && !state.watched && !state.flaggedWatched && !state.timesWatched);
            });
    },
    // Spool up to 0.12 sends no dates. Its reports still move the series to the episode being played.
    olderHost(f) {
        return f.report('start', 100, false, ep(2)).then(() => check(series(f).state.video_id === 'tt2001:1:2' && f.saved() === 100000))
            .then(() => f.report('stop', 2200, false, ep(2), { runtimeTicks: '24000000000' }))
            .then(() => check(!series(f).state.watched && series(f).state.video_id === 'tt2001:1:2' && f.saved() === 0));
    },
    // Stremio's apps drop the whole title over one date that is not full RFC 3339.
    dates(f) {
        const full = value => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value);
        const expected = { '2025-01-08': '2025-01-08', '2025-02-30T00:00:00Z': '2025-03-02', '2025-01-08T01:00:00+02:00': '2025-01-07' };
        return Object.keys(expected).reduce((chain, day) => chain.then(() => fixture()).then(g => {
            g.metas.tt2001.videos[0].released = day;
            series(g)._ctime = day;
            return mark(g, 1).then(() => {
                const put = series(g);
                [put._ctime, put.state.lastWatched].forEach(value => check(full(value) && value.startsWith(expected[day])));
                put.state.lastWatched = day;
                return report(g, 'start', 0, 1).then(() => g.source.progress({ itemId: ep(2), positionTicks: '10000000' }, g.host));
            }).then(() => {
                series(g).state.lastWatched = day;
                return mark(g, 1);
            }).then(() => check(full(series(g).state.lastWatched)));
        }), Promise.resolve());
    },
    // Episodes added before the last ticked one move every tick along with its episode, as Stremio reads the entry.
    specialAdded(f) {
        const videos = f.metas.tt2001.videos;
        videos.push(special(1));
        series(f).state.watched = setWatched(null, ids(f), 'tt2001:1:1', true);
        videos.push(special(2), special(3));
        return mark(f, 2).then(() => {
            check(ticked(f) === 'tt2001:1:1,tt2001:1:2' && series(f).state.watched.startsWith('tt2001:1:2:5:'));
            return mark(f, 1, false);
        }).then(() => check(ticked(f) === 'tt2001:1:2'));
    },
    // Episodes gone from before it would take ticks with them, so nothing is marked. The position still saves.
    specialGone(f) {
        const videos = f.metas.tt2001.videos;
        videos.push(special(1), special(2));
        const raw = series(f).state.watched = setWatched(setWatched(null, ids(f), 'tt2001:0:1', true), ids(f), 'tt2001:1:1', true);
        videos.splice(3, 1);
        return rejects(mark(f, 2), 'invalid_request').then(() => check(!f.puts.length)).then(() => report(f, 'stop', 1, 100))
            .then(() => check(f.saved() === 100000 && series(f).state.watched === raw));
    },
    // With nothing ticked there is nothing to lose, wherever the last ticked episode went.
    nothingTicked(f) {
        series(f).state.watched = setWatched(setWatched(null, ['gone'], 'gone', true), ['gone'], 'gone', false);
        return mark(f, 2).then(() => check(ticked(f) === 'tt2001:1:2'));
    },
    season(f) {
        const videos = f.metas.tt2001.videos, season = JSON.stringify([show, '1']);
        const played = value => f.source.played({ itemId: season, value: value }, f.host);
        videos[2].released = videos[1].released;
        videos.push(special(1), { id: 'tt2001:2:1', season: 2, episode: 1, released: '2025-02-01T00:00:00Z' });
        return rejects(f.source.played({ itemId: JSON.stringify([show, '7']), value: true }, f.host), 'invalid_request')
            .then(() => played(true)).then(() => {
                check(f.puts.length === 1 && ticked(f) === 'tt2001:1:1,tt2001:1:2,tt2001:1:3');
                check(series(f).state.video_id === 'tt2001:2:1' && f.saved() === 1);
                return played(false);
            }).then(() => check(f.puts.length === 2 && ticked(f) === '' && series(f).state.video_id === 'tt2001:2:1' && f.saved() === 1))
            .then(() => rejects(played(false), 'item_not_found'));
    },
    // Unmarking a season takes its ticks and leaves every place alone.
    unmarkedSeason(f) {
        const unmark = () => f.source.played({ itemId: JSON.stringify([show, '1']), value: false }, f.host);
        return rejects(unmark(), 'item_not_found').then(() => check(!f.puts.length)).then(() => mark(f, 2)).then(unmark)
            .then(() => check(ticked(f) === '' && series(f).state.video_id === 'tt2001:1:1' && f.saved() === 600000));
    },
    // Released Spool only set a flag for the current episode. The first ticks of a series keep what it said.
    flagged(f) {
        series(f).state.flaggedWatched = 1;
        return mark(f, 2).then(() => check(ticked(f) === 'tt2001:1:1,tt2001:1:2')).then(() => mark(f, 1, false))
            .then(() => check(ticked(f) === 'tt2001:1:2'));
    },
    // A whole-series change ticks released episodes and leaves the place alone.
    wholeSeries(f) {
        const change = value => f.source.played({ itemId: show, value: value }, f.host);
        const detail = () => f.source.details({ itemId: show }, f.host);
        return change(true).then(() => {
            check(ticked(f) === 'tt2001:1:1,tt2001:1:2' && f.saved() === 600000);
            return f.start();
        }).then(detail).then(result => {
            check(result.item.played === true);
            return f.source.episodes({ seriesId: show }, f.host);
        }).then(page => {
            check(page.items.filter(row => row.played).length === 2);
            return change(false);
        }).then(detail).then(result => {
            check(result.item.played === false && ticked(f) === '' && f.saved() === 600000);
            check(series(f).state.video_id === 'tt2001:1:1');
        });
    },
    // One title no add-on knows is left out; the rest of the batch still answers.
    batch(f) {
        const movies = ['tt1002', 'tt9999', 'tt1003'].map(id => JSON.stringify(['movie', id]));
        return f.source.items({ ids: movies.concat(ep(1)) }, f.host)
            .then(page => check(page.items.map(row => row.id).join() === [movies[0], movies[2], ep(1)].join()));
    },
    // A title played but never added is temporary, not removed by hand.
    temporary(f) {
        Object.assign(series(f), { removed: true, temp: true });
        return f.source.progress({ itemId: ep(1), positionTicks: '8000000000' }, f.host)
            .then(() => check(f.saved() === 800000 && series(f).removed && series(f).temp));
    },
    // Marking a future episode in Stremio sets lastWatched to its release date.
    futureRelease(f) {
        series(f).state.lastWatched = new Date(f.now + 28 * 86400000).toISOString();
        return report(f, 'stop', 1, 100).then(() => check(f.saved() === 100000));
    },
    // Ticks count positions in the list of the account's first add-on for the title, which may still wait for permission.
    waiting(f) {
        addSecond(f, true, () => richer(f));
        return f.source.refreshAccount({}, f.host).then(() => rejects(mark(f, 1), 'invalid_request')).then(() => check(!f.puts.length))
            .then(() => allowSecond(f)).then(() => mark(f, 1))
            .then(() => check(series(f).state.watched.startsWith('tt2001:1:1:2:')));
    },
    // Which add-on is first, the account must have said since the start. A mark asks once more, and fails so that it may be tried again.
    unconfirmed(f) {
        const raw = series(f).state.watched = setWatched(null, ['tt2001:0:1', 'tt2001:1:1'], 'tt2001:1:1', true);
        const first = () => f.source.episodes({ seriesId: show }, f.host).then(page => page.items.find(row => row.id === ep(1)).played);
        addSecond(f, true, () => richer(f));
        f.failing = 'addons';
        return f.start({ pendingAddons: [second] }).then(() => allowSecond(f)).then(first).then(played => check(played === undefined))
            .then(() => rejects(mark(f, 2), 'network_error')).then(() => check(!f.puts.length && series(f).state.watched === raw)).then(() => {
                f.failing = '';
                return mark(f, 2);
            }).then(() => check(series(f).state.watched.startsWith('tt2001:1:2:3:'))).then(first).then(played => check(played === true));
    },
    // A new first add-on arrives while a mark reads the entry: the list it holds is no longer the one that counts.
    reordered(f) {
        addSecond(f, true, () => richer(f));
        return rejects(hold(f, '/datastoreGet', () => mark(f, 1), () => f.source.refreshAccount({}, f.host)), 'configuration_changed')
            .then(() => check(!f.puts.length));
    },
    // What the first refresh has not answered yet is waited for, not shown as unknown.
    early(f) {
        series(f).state.watched = setWatched(null, ids(f), 'tt2001:1:1', true);
        return hold(f, '/addonCollectionGet', () => {
            f.start();
            return Promise.all([f.source.episodes({ seriesId: show }, f.host), f.source.details({ itemId: ep(1) }, f.host)]);
        }, turns).then(([page, reply]) => check(page.items[0].played === true && reply.item.played === true));
    },
    // Signing in reads the account's order, so ticks show without another refresh.
    signedIn(f) {
        series(f).state.watched = setWatched(null, ids(f), 'tt2001:1:1', true);
        intercept(f, '/login', () => answer({ authKey: 'fixture', user: { _id: 'example-user' } }));
        return f.start({ account: null, addons: [] }).then(() => f.source.signIn({ email: 'fixture@example.invalid', password: 'fixture' }, f.host))
            .then(() => f.source.finishSignIn()).then(() => { f.failing = 'addons'; return f.source.episodes({ seriesId: show }, f.host); })
            .then(page => check(page.items[0].played === true));
    },
    // Qt 6.12 crashes on a WeakSet or WeakMap once garbage was collected, which takes an evening's worth of lists.
    longSession(f) {
        const videos = f.metas.tt2001.videos = Array.from({ length: 60 }, (_, i) =>
            ({ id: 'tt2001:1:' + (i + 1), season: 1, episode: i + 1, overview: 'Text '.repeat(20) }));
        return videos.concat(videos).reduce((chain, video, i) => chain.then(() => mark(f, i % 60 + 1))
            .then(() => f.source.episodes({ seriesId: show, limit: 60 }, f.host)), Promise.resolve())
            .then(page => check(page.items.every(row => row.played === true)));
    },
    // An evening offline, one episode after the other: one write, dated as the last play.
    lateSeries(f) {
        const plays = [late(f, 1, 90), late(f, 2, 50, 700)];
        return send(f, plays, ['applied', 'applied']).then(() => {
            const entry = series(f), state = entry.state;
            check(f.puts.length === 1 && ticked(f) === 'tt2001:1:1' && state.video_id === 'tt2001:1:2' && f.saved() === 700000);
            check(state.timesWatched === 1 && agoOf(f, state.lastWatched) === 50 && agoOf(f, entry._mtime) === 50);
            // A later play that missed this batch is still newer than what the batch wrote.
            return send(f, [late(f, 2, 20)], ['applied']);
        }).then(() => check(ticked(f) === 'tt2001:1:1,tt2001:1:2' && agoOf(f, series(f)._mtime) === 20));
    },
    // Another device went on to a newer episode: the old one gets its tick, and the series stays where it is.
    lateOld(f) {
        elsewhere(f, 'tt2001', 10, 'tt2001:1:3', { timeOffset: 900000 });
        const was = series(f);
        return send(f, [late(f, 1, 90), late(f, 2, 60, 700)], ['applied', 'superseded']).then(() => {
            const state = series(f).state;
            check(f.puts.length === 1 && ticked(f) === 'tt2001:1:1' && state.video_id === 'tt2001:1:3' && f.saved() === 900000);
            check(state.lastWatched === series(f)._mtime && !state.timesWatched);
            // Stremio's apps fetch an entry whose date is a second later. A newer edit of theirs must still win.
            check(Date.parse(series(f)._mtime) === Date.parse(was._mtime) + 1000);
            return send(f, [late(f, 2, 50)], ['applied']);
        }).then(() => check(ticked(f) === 'tt2001:1:1,tt2001:1:2' && series(f).state.video_id === 'tt2001:1:3'));
    },
    lateFilm(f) {
        elsewhere(f, 'tt1001', 10, 'tt1001', { timeOffset: 900000 });
        return send(f, [late(f, 0, 90, 300)], ['superseded']).then(() => send(f, [late(f, 0, 10.5, 300)], ['superseded'])).then(() => send(f, [late(f, 0, 90)], ['superseded'])).then(() => {
            check(!f.puts.length);
            return send(f, [late(f, 0, 5, 1200)], ['applied']);
        }).then(() => check(f.puts.length === 1 && f.saved() === 1200000 && agoOf(f, f.puts[0]._mtime) === 5))
            .then(() => send(f, [late(f, 0, 2)], ['applied']))
            .then(() => check(f.saved() === 0 && f.puts[1].state.timesWatched === 1 && agoOf(f, f.puts[1].state.lastWatched) === 2));
    },
    lateNewTitle(f) {
        const plays = [Object.assign(late(f, 0, 30, 600), { itemId: JSON.stringify(['movie', 'tt1002']) }),
            Object.assign(late(f, 0, 20), { itemId: JSON.stringify(['series', 'tt2002:1:1', 'tt2002']) })];
        return send(f, plays, ['applied', 'applied']).then(() => {
            const [film, other] = ['tt1002', 'tt2002'].map(id => f.library.find(entry => entry._id === id));
            check(f.puts.length === 2 && film.state.timeOffset === 600000 && film.removed && film.temp && agoOf(f, film._mtime) === 30);
            check(other.state.timesWatched === 1 && !!other.state.watched);
        });
    },
    lateRemoved(f) {
        elsewhere(f, 'tt2001', 10, 'tt2001:1:3', {}, { removed: true });
        elsewhere(f, 'tt1001', 10, 'tt1001', {}, { removed: true });
        return send(f, [late(f, 1, 90), late(f, 2, 80, 700), late(f, 0, 70), late(f, 0, 60, 300)],
            ['superseded', 'superseded', 'superseded', 'superseded']).then(() => check(!f.puts.length));
    },
    // Marked unwatched since, whichever episode the series is at. An edit leaves lastWatched alone, a play does not.
    lateUnmarked(f) {
        elsewhere(f, 'tt2001', 10, 'tt2001:1:1', { timeOffset: 0, lastWatched: '2026-01-01T00:00:00Z' });
        elsewhere(f, 'tt1001', 10, 'tt1001', { timeOffset: 0, lastWatched: '2026-01-01T00:00:00Z' });
        return send(f, [late(f, 1, 90), late(f, 0, 80)], ['superseded', 'superseded']).then(() => {
            elsewhere(f, 'tt2001', 10, 'tt2001:1:3', { timeOffset: 900000, lastWatched: new Date(f.now - 15 * minute).toISOString() });
            return send(f, [late(f, 1, 90)], ['superseded']);
        }).then(() => {
            // Being watched again there: whether its tick was taken first, nothing says.
            elsewhere(f, 'tt2001', 10, 'tt2001:1:1', { timeOffset: 300000 });
            return send(f, [late(f, 1, 90)], ['superseded']);
        }).then(() => check(!f.puts.length));
    },
    // Unmarked right after a play: an edit all the same, however soon it came.
    lateUnmarkedSoon(f) {
        const soon = () => { f.now += 5000; };
        return mark(f, 1).then(soon).then(() => report(f, 'stop', 2, 600)).then(soon).then(() => mark(f, 1, false))
            .then(() => send(f, [late(f, 1, 90)], ['superseded'])).then(() => check(ticked(f) === '' && series(f).state.video_id === 'tt2001:1:2'))
            .then(() => report(f, 'stop', 0, 600)).then(soon).then(() => f.source.favorite({ itemId: movie, value: true }, f.host))
            .then(() => f.source.favorite({ itemId: movie, value: false }, f.host)).then(() => send(f, [late(f, 0, 90)], ['superseded']));
    },
    // Another Spool finished an episode there. Its mark comes seconds after its stop, and takes nothing away.
    lateFinished(f) {
        return report(f, 'stop', 2, 2300).then(() => { f.now += 4000; return mark(f, 2); }).then(() => {
            f.now += 60 * minute;
            return send(f, [late(f, 1, 90)], ['applied']);
        }).then(() => check(ticked(f) === 'tt2001:1:1,tt2001:1:2' && series(f).state.video_id !== 'tt2001:1:1'));
    },
    // A mark by hand, long after the play, keeps the date of that play as before.
    lateHand(f) {
        const at = new Date(f.now).toISOString();
        return report(f, 'stop', 2, 600).then(() => { f.now += 60 * minute; return mark(f, 2); }).then(() => check(series(f).state.lastWatched === at));
    },
    // In whole seconds a play from just before the other device's looks as new as that one. It has to be newer for certain.
    lateTie(f) {
        const before = () => Object.assign(late(f, 0, 0, 1200), { deviceAt: f.now - 600 });
        elsewhere(f, 'tt1001', 0, 'tt1001', { timeOffset: 0, flaggedWatched: 1, timesWatched: 1 });
        return send(f, [before()], ['superseded']).then(() => {
            elsewhere(f, 'tt1001', 0, 'tt1001', { timeOffset: 0, flaggedWatched: 1, timesWatched: 1 });
            // The finish at 0.9 s, the play at 0.3 s, told at 2.0 s.
            f.library.find(entry => entry._id === 'tt1001')._mtime = new Date(f.now).toISOString();
            f.now += 2000;
            return send(f, [Object.assign(late(f, 0, 0, 1200), { deviceAt: f.now - 1700 })], ['superseded']);
        }).then(() => check(!f.puts.length));
    },
    // This device's clock ran three hours ahead and was then put right: the date is still to come, so it says nothing.
    lateClock(f) {
        const ahead = 180 * minute, plays = [late(f, 1, 90 - 180), late(f, 2, 60 - 180)], real = Date.now;
        f.metas.tt2001.videos[2].released = f.metas.tt2001.videos[1].released;
        Date.now = () => f.now + ahead;
        return send(f, plays, ['applied', 'applied']).then(() => { Date.now = real; return send(f, plays, ['superseded', 'superseded']); }).then(() => {
            check(f.puts.length === 1 && series(f).state.timesWatched === 2 && series(f).state.video_id === 'tt2001:1:3');
            elsewhere(f, 'tt1001', 10, 'tt1001', { lastWatched: null }, { removed: true });
            return send(f, [late(f, 0, -120, 700)], ['superseded']);
        }).then(() => send(f, [Object.assign(late(f, 0, -120, 700), { itemId: JSON.stringify(['movie', 'tt1002']) })], ['applied']))
            .then(() => check(f.puts.length === 2 && agoOf(f, f.puts[1]._mtime) === 0)).then(() => {
                // Neither a tick for another episode, nor the end of the one whose place it happens to match.
                elsewhere(f, 'tt2001', 10, 'tt2001:1:2', { timeOffset: 2300000, watched: null });
                return send(f, [late(f, 1, -120), late(f, 2, -120)], ['superseded', 'superseded']);
            }).then(() => check(f.puts.length === 2 && f.library.find(entry => entry._id === 'tt2001').state.timeOffset === 2300000));
    },
    // A tick dates the entry no later than now, so a stop that follows at once is still newer.
    lateNow(f) {
        return report(f, 'stop', 2, 600).then(() => send(f, [late(f, 1, 90)], ['applied'])).then(() => report(f, 'stop', 2, 800))
            .then(() => check(ticked(f) === 'tt2001:1:1' && f.saved() === 800000 && agoOf(f, series(f)._mtime) === 0));
    },
    // Sixteen old episodes, each told on its own, all get their ticks, and Stremio's apps a date to fetch each by.
    lateOneByOne(f) {
        f.metas.tt2001.videos = Array.from({ length: 20 }, (_, i) => ({ id: 'tt2001:1:' + (i + 1), season: 1, episode: i + 1 }));
        elsewhere(f, 'tt2001', 10, 'tt2001:1:18', { timeOffset: 900000 });
        const numbers = Array.from({ length: 16 }, (_, i) => i + 1);
        return numbers.reduce((chain, n) => chain.then(() => {
            const was = Date.parse(series(f)._mtime);
            return send(f, [late(f, n, 90 - n)], ['applied']).then(() => check(Date.parse(series(f)._mtime) === was + 1000));
        }), Promise.resolve()).then(() => check(ticked(f).split(',').length === 16 && series(f).state.video_id === 'tt2001:1:18' && f.saved() === 900000));
    },
    // An entry dated ahead of the server's clock keeps that date: Stremio's apps would push theirs over an earlier one.
    lateAhead(f) {
        elsewhere(f, 'tt2001', -120, 'tt2001:1:3', { timeOffset: 900000 });
        return send(f, [late(f, 1, 90)], ['applied']).then(() => check(ticked(f) === 'tt2001:1:1' && agoOf(f, series(f)._mtime) === -120));
    },
    // The write arrived and its answer did not, so everything comes again, now with the server's clock read a second later.
    lateTwice(f) {
        const plays = [late(f, 0, 100), late(f, 1, 90), late(f, 2, 50)];
        let lost = 2, second = 0;
        const videos = f.metas.tt2001.videos;
        videos[2].released = videos[1].released;
        intercept(f, '/datastorePut', next => next().then(reply => { if (lost-- > 0) throw 'network_error'; return reply; }));
        intercept(f, '/datastoreGet', next => next().then(reply => {
            reply.headers.date = new Date(f.now + second).toUTCString();
            return reply;
        }));
        const again = seconds => { second = seconds * 1000; return f.source.pastPlays({ plays: plays }, f.host); };
        return rejects(again(0), 'network_error').then(() => again(2)).then(() => again(0)).then(() => again(-3)).then(reply => {
            const state = series(f).state;
            check(reply.results.length === 3 && ticked(f) === 'tt2001:1:1,tt2001:1:2');
            check(state.video_id === 'tt2001:1:3' && state.timeOffset === 1 && state.timesWatched === 2);
            // The film and the series were each written once.
            check(f.library.find(entry => entry._id === 'tt1001').state.timesWatched === 1 && f.puts.length === 2);
        });
    },
    // The stop arrived and only the mark is missing: its date is before the entry's, which this very play made.
    lateMark(f) {
        const at = f.now - 2500, stop = n => report(f, 'stop', n, 2300, { deviceAt: at });
        return stop(1).then(() => stop(0)).then(() => {
            f.now += 3000;
            return send(f, [1, 0].map(n => Object.assign(late(f, n, 0), { deviceAt: at })), ['applied', 'applied']);
        }).then(() => {
            check(ticked(f) === 'tt2001:1:1' && series(f).state.video_id === 'tt2001:1:2');
            check(f.library.find(entry => entry._id === 'tt1001').state.timesWatched === 1);
        });
    },
    // The stop arrived and its answer did not: there is nothing left to write.
    lateStop(f) {
        return report(f, 'stop', 1, 700, { deviceAt: f.now - 2500 }).then(() => send(f, [Object.assign(late(f, 1, 0, 700),
            { deviceAt: f.now - 2500 })], ['applied'])).then(() => check(f.puts.length === 1));
    },
    // The only play of its title is unusable.
    lateAlone(f) {
        return send(f, [Object.assign(late(f, 1, 70), { positionTicks: 'x' })], ['rejected']).then(() => check(!f.puts.length));
    },
    lateUnusable(f) {
        f.library.push({ _id: 'tt3001', name: 'Damaged', type: 'series', removed: false, temp: false, _mtime: '2026-01-01T00:00:00Z',
            state: { watched: 'broken' } });
        const bad = [{ itemId: 'nonsense' }, { itemId: JSON.stringify(['movie', 'tt9999']) }, { deviceAt: '1' }, { positionTicks: 'x' },
            { itemId: JSON.stringify(['series', 'tt3001:1:1', 'tt3001']) }, { itemId: JSON.stringify([show, '1']) }]
            .map(change => Object.assign(late(f, 0, 70), change));
        return send(f, [late(f, 1, 90)].concat(bad, null, late(f, 0, 60, 300)),
            ['applied'].concat(bad.map(() => 'rejected'), 'rejected', 'applied')).then(() => check(f.puts.length === 2 && ticked(f) === 'tt2001:1:1'));
    },
    // Where Spool cannot be sure of the episode list, the place is still saved, and an old play has nothing to give.
    lateUntickable(f) {
        let found = { id: 'tt2001', type: 'series', name: 'Without episodes' };
        intercept(f, '/meta/', () => Promise.resolve({ status: 200, body: JSON.stringify({ meta: found }) }));
        return send(f, [late(f, 1, 95)], ['applied']).then(() => { found = null; return send(f, [late(f, 1, 90)], ['applied']); }).then(() => check(f.saved() === 2300000 && !series(f).state.watched)).then(() => {
            elsewhere(f, 'tt2001', 10, 'tt2001:1:3', { timeOffset: 900000 });
            return send(f, [late(f, 1, 80)], ['rejected']);
        }).then(() => check(f.puts.length === 2));
    },
    // Half of the batch is written when the server goes away. The rest follows with the next try, and nothing twice.
    lateCut(f) {
        const film = n => Object.assign(late(f, 0, 90 - n), { itemId: JSON.stringify(['movie', 'tt100' + n]) });
        const plays = [late(f, 1, 95), film(1), film(2), film(3)], count = id => f.library.find(entry => entry._id === id).state.timesWatched;
        let left = 2;
        intercept(f, '/datastorePut', next => left-- > 0 ? next() : Promise.reject('network_error'));
        return f.source.pastPlays({ plays: plays }, f.host).then(reply => {
            // Only what the server took counts as told.
            const told = plays.filter((_, i) => reply.results[i] === 'applied').map(play => JSON.parse(play.itemId).pop());
            check(reply.results.filter(result => result === 'later').length === 2 && told.sort().join() === f.puts.map(put => put._id).sort().join());
            left = 9;
        }).then(() => send(f, plays, ['applied', 'applied', 'applied', 'applied'])).then(() => {
            check(f.puts.length === 4 && ticked(f) === 'tt2001:1:1' && series(f).state.timesWatched === 1);
            check(['tt1001', 'tt1002', 'tt1003'].every(id => count(id) === 1));
        });
    },
    // One add-on that does not answer keeps only its own title waiting.
    lateLookup(f) {
        intercept(f, '/meta/series/', () => Promise.reject('network_error'));
        return send(f, [late(f, 1, 90)].concat(films(f, 6)), ['later'].concat(Array(6).fill('applied'))).then(() => check(f.puts.length === 6))
            .then(() => send(f, [late(f, 1, 90)], ['later']));
    },
    // Nor do titles the server fails on, however many, stop the ones after them.
    lateRefused(f) {
        const plays = films(f, 16), bad = i => i < 3 || i > 7 && i % 2 === 0;
        intercept(f, '/datastorePut', (next, opts) => {
            const i = Number(JSON.parse(opts.body).changes[0]._id.slice(3));
            if (bad(i)) return Promise.resolve({ status: 200, body: JSON.stringify({ error: { code: 9, message: 'no' } }) });
            return i === 3 ? turns().then(next) : next();
        });
        return send(f, plays, plays.map((_, i) => bad(i) ? 'later' : 'applied'));
    },
    // An expired sign-in is the account's to hear about, whatever was written before it.
    lateSignIn(f) {
        let left = 2;
        intercept(f, '/datastorePut', next => left-- > 0 ? next()
            : Promise.resolve({ status: 200, body: JSON.stringify({ error: { code: 1, message: 'Session does not exist' } }) }));
        const plays = films(f, 12);
        return rejects(f.source.pastPlays({ plays: plays }, f.host), 'http_401');
    },
    // The call ends before Spool's 15 seconds do. What is still on its way then may arrive, and is known when it comes again.
    lateSlow(f) {
        const plays = films(f, 8), waits = [], held = [];
        let puts = 0;
        f.host.delay = ms => new Promise(resolve => { waits.push({ ms: ms, end: resolve }); });
        intercept(f, '/datastorePut', next => ++puts <= 2 ? next() : new Promise(resolve => { held.push(() => resolve(next())); }));
        const call = f.source.pastPlays({ plays: plays }, f.host);
        return turns().then(() => { waits[0].end(); return turns(); }).then(() => { waits[1].end(); return call; }).then(reply => {
            const total = waits.reduce((sum, wait) => sum + wait.ms, 0);
            check(waits.every(wait => wait.ms <= 10000) && total >= 11000 && total <= 14000);
            check(reply.results.join() === 'applied,applied,later,later,later,later,later,later');
            held.splice(0).forEach(go => go());
            return turns();
        }).then(() => {
            check(f.puts.length === 6);
            puts = -99;
            return send(f, plays, Array(8).fill('applied'));
        }).then(() => check(f.puts.length === 8 && plays.every((_, i) => f.library.find(entry => entry._id === 'tt5' + i).state.timesWatched === 1)));
    },
    // With the account itself out of reach there is no use in asking for every title.
    lateAway(f) {
        const plays = films(f, 12), before = f.requests.length;
        f.failing = 'read';
        return rejects(f.source.pastPlays({ plays: plays }, f.host), 'network_error').then(() => check(f.requests.length - before === 4))
            // The account's add-on order is the account's answer too, not an add-on's.
            .then(() => { f.failing = 'addons'; return f.start(); })
            .then(() => rejects(f.source.pastPlays({ plays: [late(f, 1, 90)] }, f.host), 'network_error'));
    },
    lateAccount(f) {
        intercept(f, '/login', () => answer({ authKey: 'fixture', user: { _id: 'another' } }));
        let switched = false;
        intercept(f, '/datastorePut', next => next().then(reply => {
            if (!switched) f.source.finishSignIn();
            switched = true;
            return reply;
        }));
        // Some writes were on their way. What comes after them must not go to the other account.
        return f.source.signIn({ email: 'fixture@example.invalid', password: 'fixture' }, f.host)
            .then(() => rejects(f.source.pastPlays({ plays: films(f, 12) }, f.host), 'configuration_changed'))
            .then(() => check(f.puts.length <= 4));
    },
    // Another account signs in while a page waits. What it had of the first one must not show.
    switched(f) {
        const other = () => f.source.signIn({ email: 'fixture@example.invalid', password: 'fixture' }, f.host).then(() => f.source.finishSignIn());
        const views = [() => f.source.episodes({ seriesId: show }, f.host), () => f.source.details({ itemId: ep(1) }, f.host),
            () => f.source.items({ ids: [ep(1)] }, f.host)];
        const holds = views.map(view => ['/addonCollectionGet', view]).concat([['/meta/movie/', () => f.source.items({ ids: [ep(1), movie] }, f.host)],
            ['/datastoreGet', () => f.source.resume({ limit: 10 }, f.host)], ['/datastoreGet', () => f.source.browse({ parentId: 'library' }, f.host)]]);
        return holds.reduce((chain, [part, view]) => chain.then(() => fixture()).then(g => {
            f = g;
            intercept(f, '/login', () => answer({ authKey: 'fixture', user: { _id: 'another' } }));
            f.failing = part === '/addonCollectionGet' ? 'addons' : '';
            return f.start();
        }).then(() => {
            f.failing = '';
            return hold(f, part, view, other).then(page => check(!/favorite|played|resumeTicks|datePlayed/.test(JSON.stringify(page))),
                error => check(error.message === 'configuration_changed'));
        }), Promise.resolve());
    },
    // Started offline: the ticks show with the first library the account sends, in the same view.
    offlineStart(f) {
        const orders = () => f.requests.filter(name => name === 'addonCollectionGet').length;
        const views = () => Promise.all([f.source.episodes({ seriesId: show }, f.host), f.source.details({ itemId: ep(1) }, f.host)]);
        series(f).state.watched = setWatched(null, ids(f), 'tt2001:1:1', true);
        f.failing = 'addons';
        return f.start().then(views).then(([page]) => {
            // One more try with the library, none with what is still remembered of it.
            check(page.items[0].played === undefined && orders() === 3);
            return views();
        }).then(() => {
            check(orders() === 3);
            f.failing = '';
            f.now += 60000;
            return views();
        }).then(([page, details]) => {
            check(page.items[0].played === true && page.items[1].played === false && details.item.played === true && orders() === 4);
            f.now += 60000;
            return views();
        }).then(() => check(orders() === 4));
    },
    shift() {
        const ids = ['a', 'b', 'c', 'd'];
        const raw = setWatched(setWatched(null, ids, 'a', true), ids, 'c', true);
        check(setWatched(raw, ids.slice(1), 'd', true) === null);
        check(setWatched(raw, ids.concat('e'), 'e', true));
    },
    fallback(f) {
        let reads = 0;
        intercept(f, '/meta/', () => answer(null));
        series(f).state.watched = setWatched(null, ['tt2001:1:1'], 'tt2001:1:1', true);
        addSecond(f, false, () => { ++reads; return f.metas.tt2001; });
        return f.source.refreshAccount({}, f.host).then(() => allowSecond(f))
            .then(() => f.source.episodes({ seriesId: show }, f.host)).then(page => {
                check(page.items.length && page.items[0].played === undefined);
                return rejects(mark(f, 1), 'invalid_request');
            }).then(() => check(!f.puts.length && reads === 1));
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
    // An id is a name: Kitsu and others number episodes differently from their ids.
    names(f) {
        f.metas.tt2001.videos[1].episode = 4;
        return mark(f, 2).then(() => check(ticked(f) === 'tt2001:1:2'));
    },
    // Stremio keeps the first of two entries with one id, and rejects a list with an entry that has none.
    duplicate(f) {
        const videos = f.metas.tt2001.videos;
        videos.unshift({ id: 'tt2001:1:1', season: 1, episode: 1 });
        videos.push({ id: 'tt2001:1:1', season: 3, episode: 1 });
        return mark(f, 2).then(() => check(series(f).state.watched.startsWith('tt2001:1:2:2:')));
    },
    nameless(f) {
        f.metas.tt2001.videos.push({ season: 0, episode: 1 });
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
            .then(() => check(f.saved() === 550000 && series(f).state.duration === 2400000));
    },
    failedSwitch(f) {
        return report(f, 'stop', 2, 0, { failed: true }).then(() => check(!f.puts.length));
    },
    // Spool closes a play it never saw a place of, such as a source that stopped answering.
    failedStop(f) {
        return report(f, 'start', 0, 700).then(() => {
            f.now += minute;
            return report(f, 'stop', 0, 0, { failed: true });
        }).then(() => check(f.saved() === 700000)).then(() => {
            f.now += minute;
            return report(f, 'stop', 0, 900, { failed: true });
        }).then(() => check(f.saved() === 900000));
    },
    reset(f) {
        series(f).state.timeWatched = 2000000;
        return mark(f, 1, false).then(() => report(f, 'start', 1, 0)).then(() => check(!series(f).state.flaggedWatched));
    },
    count(f) {
        f.library[0].state.duration = 2400000;
        f.library[0].state.timeWatched = 1700000;
        const played = () => f.source.played({ itemId: movie, value: true }, f.host);
        // Spool tells a play again when it cannot know that the first call arrived.
        return report(f, 'start', 0, 1700).then(() => report(f, 'stop', 0, 2200)).then(played).then(played)
            .then(() => check(f.puts[f.puts.length - 1].state.timesWatched === 1));
    },
    advance(f) {
        const videos = f.metas.tt2001.videos;
        videos[2].released = videos[1].released;
        videos.reverse();
        return mark(f, 2).then(() => mark(f, 1)).then(() => check(series(f).state.video_id === 'tt2001:1:3' && f.saved() === 1));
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
        return ['broken', false, 0].reduce((chain, value) => chain.then(() => {
            series(f).state.watched = value;
            return rejects(report(f, 'stop', 2, 354), 'invalid_request');
        }), Promise.resolve()).then(() => check(!f.puts.length));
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
