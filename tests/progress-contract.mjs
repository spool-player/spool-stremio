// SPDX-License-Identifier: 0BSD
// Progress reports against a scripted api.strem.io: what a pause saves, what is never rewritten, and what a failure logs.
import { createSource } from '../logic/provider.mjs';

const api = 'https://api.strem.io/api/', authKey = 'example-session-key', addon = 'https://addon.example';
const film = JSON.stringify(['movie', 'tt1001']), unsaved = JSON.stringify(['movie', 'tt1002']);
const show = JSON.stringify(['series', 'tt2001']), unsavedShow = JSON.stringify(['series', 'tt2002']);
const ep = (s, n) => JSON.stringify(['series', s + ':1:' + n, s]);
const manifest = { id: 'example.addon', name: 'Example Add-on', version: '1.0.0', resources: ['meta'], types: ['movie', 'series'],
    idPrefixes: ['tt'], catalogs: [] };
const metas = {
    tt1002: { id: 'tt1002', type: 'movie', name: 'Example Unsaved Film', runtime: '90 min' },
    tt1003: { id: 'tt1003', type: 'movie', name: 'Example No Runtime Film' },
    tt2001: { id: 'tt2001', type: 'series', name: 'Example Series', videos: [
        { id: 'tt2001:1:1', season: 1, episode: 1, title: 'One', released: '2025-01-01T00:00:00Z' },
        { id: 'tt2001:1:2', season: 1, episode: 2, title: 'Two', released: '2025-01-08T00:00:00Z' },
        { id: 'tt2001:1:3', season: 1, episode: 3, title: 'Three', released: '2099-01-01T00:00:00Z' }
    ] },
    tt2002: { id: 'tt2002', type: 'series', name: 'Example Unsaved Series', videos: [
        { id: 'tt2002:1:1', season: 1, episode: 1, title: 'Pilot', released: '2025-01-01T00:00:00Z' },
        { id: 'tt2002:0:1', season: 0, episode: 1, title: 'Special', released: '2025-01-02T00:00:00Z' }
    ] }
};
const blank = { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0,
    duration: 0, video_id: null, watched: null, noNotif: false };
const hints = { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false };

function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('progress contract: ' + message + ': ' + JSON.stringify(actual));
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function reply(data, status) { return { status: status || 200, body: JSON.stringify(data) }; }
function flush() {
    let chain = Promise.resolve();
    for (let index = 0; index < 50; ++index) chain = chain.then(() => undefined);
    return chain;
}
function rejects(run, code) {
    return Promise.resolve().then(run).then(() => { throw new Error('progress contract: expected ' + code); },
        error => equal(error.message, code, 'expected ' + code));
}
const seconds = value => String(value * 10000000);

// One signed-in account with one saved film and one saved series. `failing` names the request that fails, as the host fails it.
export function fixture() {
    const f = { metas: copy(metas), now: 1800000000000, requests: [], puts: [], logs: [], failing: '', library: [
        { _id: 'tt1001', name: 'Example Film', type: 'movie', poster: null, posterShape: 'poster', removed: false, temp: false,
            _ctime: '2026-01-01T00:00:00Z', _mtime: '2026-01-01T00:00:00Z', behaviorHints: hints,
            state: Object.assign({}, blank, { video_id: 'tt1001', duration: 6000000 }) },
        { _id: 'tt2001', name: 'Example Series', type: 'series', poster: null, posterShape: 'poster', removed: false, temp: false,
            _ctime: '2026-01-01T00:00:00Z', _mtime: '2026-01-01T00:00:00Z', behaviorHints: hints,
            state: Object.assign({}, blank, { video_id: 'tt2001:1:1', duration: 2400000, timeOffset: 600000 }) }] };
    f.host = {
        capabilities: { originGrants: true, httpMetadata: true, userState: true, reporting: true },
        emit: () => undefined,
        // No time passes by itself.
        delay: () => new Promise(() => undefined),
        log: (level, message, fields) => f.logs.push({ level: level, message: message, fields: copy(fields || {}) }),
        http: (url, request) => {
            f.requests.push(url.startsWith(api) ? url.slice(api.length) : 'meta');
            if (url.startsWith(addon + '/meta/')) {
                if (f.failing === 'lookup') return Promise.reject('network_error');
                const id = decodeURIComponent(url.split('/').pop().slice(0, -5));
                return Promise.resolve(f.metas[id] ? reply({ meta: f.metas[id] }) : reply({}, 404));
            }
            if (!url.startsWith(api)) return Promise.resolve(reply({}, 404));
            const method = url.slice(api.length), body = JSON.parse(request.body);
            if (method === 'addonCollectionGet')
                return f.failing === 'addons' ? Promise.reject('network_error')
                    : Promise.resolve(reply({ result: { addons: [{ transportUrl: addon + '/manifest.json', manifest: manifest }] } }));
            if (method === 'datastoreGet') {
                if (f.failing === 'read') return Promise.reject('network_error');
                const result = body.all ? f.library : f.library.filter(entry => body.ids.includes(entry._id));
                return Promise.resolve(Object.assign(reply({ result: result }), { headers: { date: new Date(f.now).toUTCString() } }));
            }
            if (method === 'datastorePut') {
                if (f.failing === 'write') return Promise.reject('network_error');
                const change = copy(body.changes[0]);
                f.puts.push(change);
                f.library = f.library.filter(entry => entry._id !== change._id).concat([change]);
                return Promise.resolve(reply({ result: { success: true } }));
            }
            return Promise.resolve(reply({ error: { code: 404, message: 'unknown method' } }));
        }
    };
    // Starts the source as Spool does with what it stored, and waits for it to settle.
    f.start = stored => {
        f.source = createSource(Object.assign({ account: { authKey: authKey, user: 'example-user', email: 'viewer@example.org' }, server: '',
            pendingAddons: [], mediaOrigins: [], artworkOrigins: [], skipped: [], approvedOrigins: [addon],
            addons: [{ url: addon + '/manifest.json', manifest: manifest }] }, stored), f.host);
        return flush();
    };
    // A skipped report answers at once, a write with a promise; either way the test waits for it.
    f.report = (event, position, paused, itemId, extra) => Promise.resolve(f.source.report(Object.assign({ event: event,
        itemId: itemId || film, positionTicks: seconds(position) }, paused === undefined ? {} : { paused: paused }, extra || {}), f.host));
    // Advances the clock, reports, and answers how many requests the report sent.
    f.after = (wait, event, position, paused, itemId, extra) => {
        f.now += wait * 1000;
        const before = f.requests.length;
        return f.report(event, position, paused, itemId, extra).then(() => f.requests.length - before);
    };
    f.saved = () => f.puts.length ? f.puts[f.puts.length - 1].state.timeOffset : undefined;
    f.warnings = () => f.logs.filter(entry => entry.message === 'Stremio progress write failed').map(entry => entry.fields);
    return f.start().then(() => f);
}

// Runs a scenario with Date.now on the fixture's clock.
function scenario(run) {
    const realNow = Date.now;
    return fixture().then(f => {
        Date.now = () => f.now;
        return run(f);
    }).then(() => { Date.now = realNow; }, error => { Date.now = realNow; throw error; });
}

// A pause saves its place at once, whatever the minute between playing writes says.
function pauseSavesAtOnce() {
    return scenario(f => f.report('start', 100).then(() => {
        equal(f.saved(), 100000, 'start writes');
        return f.after(30, 'progress', 130, true);
    }).then(sent => {
        equal([sent, f.puts.length, f.saved()], [2, 2, 130000], 'a pause 30 s after the last write saves its place at once');
        equal(f.puts[1].state.timeWatched, 30000, 'the 30 s played before the pause count as watched');
    }));
}

// A saved pause is never rewritten, however long it lasts.
function savedPauseNotRewritten() {
    return scenario(f => f.report('start', 100).then(() => f.after(30, 'progress', 130, true)).then(() => {
        const writes = f.puts.length;
        let chain = Promise.resolve([]);
        [5, 60, 180, 300].forEach(wait => { chain = chain.then(sent => f.after(wait, 'progress', 130, true).then(one => sent.concat(one))); });
        return chain.then(sent => equal([sent, f.puts.length - writes], [[0, 0, 0, 0], 0], 'paused reports minutes apart send nothing'));
    }));
}

// A seek while paused saves the new place once.
function seekWhilePaused() {
    return scenario(f => f.report('start', 100).then(() => f.after(30, 'progress', 130, true)).then(() => {
        return f.after(5, 'progress', 400, true);
    }).then(sent => {
        equal([sent, f.puts.length, f.saved()], [2, 3, 400000], 'a seek while paused saves the new place');
        return f.after(5, 'progress', 400, true);
    }).then(sent => equal(sent, 0, 'the new place is not rewritten')));
}

// Playing again is held to one write a minute, counted from the last attempt.
function playingAgain() {
    return scenario(f => f.report('start', 100).then(() => f.after(30, 'progress', 130, true)).then(() => {
        equal(f.puts.length, 2, 'the pause is saved');
        return f.after(5, 'progress', 135).then(a => f.after(50, 'progress', 185).then(b => [a, b]));
    }).then(sent => {
        equal([sent, f.puts.length], [[0, 0], 2], 'playing within a minute of the pause write sends nothing');
        return f.after(5, 'progress', 190);
    }).then(sent => {
        equal([sent, f.puts.length, f.saved()], [2, 3, 190000], 'playing writes a minute after the pause write');
        return f.after(5, 'progress', 195);
    }).then(sent => equal(sent, 0, 'and then waits another minute')));
}

// A failed attempt cannot make a later retry look saved.
function failedPauseRetries() {
    return scenario(f => f.report('start', 100).then(() => {
        f.failing = 'write';
        return rejects(() => f.after(30, 'progress', 130, true), 'network_error');
    }).then(() => {
        equal(f.warnings(), [{ code: 'network_error', step: 'write' }], 'the failed pause write is logged with its step');
        f.failing = '';
        return f.after(5, 'progress', 130, true);
    }).then(sent => {
        equal([sent, f.puts.length, f.saved()], [2, 2, 130000], 'the retry saves the pause');
        return f.after(5, 'progress', 130, true);
    }).then(sent => equal(sent, 0, 'a saved pause stays quiet')));
}

// Start and stop write whatever the pause state.
function startAndStop() {
    return scenario(f => f.report('start', 100).then(() => f.after(30, 'progress', 130, true)).then(() => {
        const writes = f.puts.length;
        return f.after(5, 'stop', 130, true).then(sent => {
            equal([sent, f.puts.length - writes, f.saved()], [2, 1, 130000], 'stop while paused writes');
            return f.after(5, 'start', 130);
        }).then(sent => equal([sent, f.puts.length - writes], [2, 2], 'start writes'));
    }));
}

// The warning names the request that failed, rejects so Spool can retry, and never logs a URL, an id or the session.
function warningSteps() {
    const cases = [{ failing: 'read', itemId: film }, { failing: 'lookup', itemId: unsaved }, { failing: 'write', itemId: film }];
    return cases.reduce((chain, entry) => chain.then(() => scenario(f => {
        f.failing = entry.failing;
        return rejects(() => f.report('start', 100, undefined, entry.itemId), 'network_error').then(() => {
            equal(f.warnings(), [{ code: 'network_error', step: entry.failing }], 'a failed ' + entry.failing + ' names its step');
            const logs = JSON.stringify(f.logs);
            ['https:', 'tt100', authKey].forEach(secret => equal(logs.indexOf(secret), -1, 'the warning leaves out ' + secret));
        });
    })), Promise.resolve());
}

// New titles are temporary. Undated writes cannot move another episode.
function conservativeWrites() {
    return scenario(f => f.source.progress({ itemId: unsaved, positionTicks: seconds(120) }, f.host).then(() => {
        const created = f.puts[f.puts.length - 1];
        equal([created._id, created.removed, created.temp, created.state.video_id, created.state.timeOffset],
            ['tt1002', true, true, 'tt1002', 120000], 'progress outside the library creates a temporary record');
        if (!created.state.lastWatched) throw new Error('progress contract: progress sets lastWatched');
        return f.source.browse({ parentId: 'library', limit: 20 }, f.host);
    }).then(page => {
        equal(page.items.some(entry => entry.id === unsaved), false, 'temporary records stay out of the saved library');
        return f.source.progress({ itemId: ep('tt2001', 2), positionTicks: seconds(90) }, f.host);
    }).then(() => {
        equal(f.puts.length, 1, 'progress for another episode is settled without writing');
        return f.source.played({ itemId: ep('tt2002', 1), value: true }, f.host);
    }).then(() => {
        const created = f.puts[f.puts.length - 1];
        equal([created._id, created.removed, created.temp, Boolean(created.state.watched), created.state.lastWatched],
            ['tt2002', true, true, true, null], 'played for an unsaved episode creates a temporary series record with watched bitfield');
        return f.source.played({ itemId: ep('tt2001', 2), value: true }, f.host);
    }).then(() => {
        const updated = f.puts[f.puts.length - 1];
        equal([updated._id, updated.state.video_id, updated.state.timeOffset, Boolean(updated.state.watched)],
            ['tt2001', 'tt2001:1:1', 600000, true], 'played for another episode updates the watched bitfield without clobbering progress');
        const writes = f.puts.length;
        return rejects(() => f.source.progress({ itemId: JSON.stringify(['movie', 'tt9999']), positionTicks: '0' }, f.host), 'item_not_found')
            .then(() => rejects(() => f.source.progress({ itemId: ep('tt2001', 2), positionTicks: '0' }, f.host), 'item_not_found'))
            .then(() => rejects(() => f.source.played({ itemId: JSON.stringify(['movie', 'tt9999']), value: false }, f.host), 'item_not_found'))
            .then(() => rejects(() => f.source.progress({ itemId: JSON.stringify(['movie', 'tt9999']), positionTicks: seconds(60) }, f.host), 'metadata_unavailable'))
            .then(() => {
                f.failing = 'lookup';
                return rejects(() => f.source.progress({ itemId: JSON.stringify(['movie', 'tt9998']), positionTicks: seconds(60) }, f.host), 'network_error');
            }).then(() => equal(f.puts.length, writes, 'failed writes never put anything'));
    }));
}

// S1: an episode marked at its end moves the series to the next released episode (not season 0), listed in nextUp, not resume.
function finishedEpisodeAdvances() {
    const finish = (f, n) => f.report('start', 100, false, ep('tt2001', n), { deviceAt: f.now })
        .then(() => f.after(20, 'stop', 2200, false, ep('tt2001', n), { deviceAt: f.now + 20000 }))
        .then(() => f.source.played({ itemId: ep('tt2001', n), value: true }, f.host)).then(() => f.puts[f.puts.length - 1]);
    return scenario(f => finish(f, 1).then(put => {
        equal([put._id, put.state.video_id, put.state.timeOffset, put.state.flaggedWatched, put.state.timesWatched],
            ['tt2001', 'tt2001:1:2', 1, 0, 1], 'a finished episode advances to episode 2 with timeOffset 1');
        return Promise.all([f.source.resume({ limit: 10 }, f.host), f.source.nextUp({ limit: 10 }, f.host)]);
    }).then(([resume, nextUp]) => {
        equal(resume.items.map(entry => entry.id), [], 'advanced episode leaves resume');
        equal(nextUp.items.map(entry => [entry.id, entry.resumeTicks]), [[ep('tt2001', 2), undefined]], 'advanced episode appears in nextUp');
        // Episode 3 is unreleased (2099), so finishing episode 2 clears the position instead of advancing to it.
        return finish(f, 2);
    }).then(put => equal([put.state.video_id, put.state.timeOffset], ['tt2001:1:2', 0], 'no released next episode clears position')));
}

// reason: pause, seek and stop write at once; repeated paused reports write nothing; S4: runtimeTicks fills missing duration.
function reasonAndRuntimeTicks() {
    const noRuntime = JSON.stringify(['movie', 'tt1003']);
    return scenario(f => f.report('start', 100, false).then(() => {
        // Playing seek inside the 60 s window writes immediately without inflating timeWatched.
        return f.after(10, 'progress', 500, false, film, { reason: 'seek' });
    }).then(sent => {
        equal([sent, f.saved(), f.puts[f.puts.length - 1].state.timeWatched], [2, 500000, 0],
            'playing seek writes at once without counting jumped time as watched');
        // Pause right after seek (same second) still writes because playback transitioned to paused.
        return f.after(1, 'progress', 500, true, film, { reason: 'pause' });
    }).then(sent => {
        equal(sent, 2, 'pause writes immediately on transition to paused');
        // Repeated paused reports (tick, volume, pause, unknown) write nothing.
        return f.after(10, 'progress', 500, true, film, { reason: 'tick' })
            .then(a => f.after(10, 'progress', 500, true, film, { reason: 'volume' }).then(b => [a, b]))
            .then(pair => f.after(60, 'progress', 500, true, film, { reason: 'pause' }).then(c => pair.concat(c)))
            .then(list => f.after(60, 'progress', 500, true, film, { reason: 'unknown_future' }).then(d => list.concat(d)));
    }).then(sent => {
        equal(sent, [0, 0, 0, 0], 'repeated paused reports write nothing');
        // S4: player runtimeTicks fills missing duration so the 90% credits rule works; the player knows the actual runtime.
        return f.report('start', 100, false, film, { runtimeTicks: seconds(1234) });
    }).then(() => {
        equal(f.puts[f.puts.length - 1].state.duration, 1234000, 'player duration overrides stale metadata');
        return f.report('start', 10, false, noRuntime, { runtimeTicks: seconds(1000) });
    }).then(() => {
        equal(f.puts[f.puts.length - 1].state.duration, 1000000, 'player runtimeTicks fills missing duration');
        return f.after(5, 'stop', 950, false, noRuntime, { runtimeTicks: seconds(1000) });
    }).then(() => {
        equal([f.puts[f.puts.length - 1].state.duration, f.puts[f.puts.length - 1].state.timeOffset], [1000000, 0],
            'filled duration enables the 90% credits clear on stop');
    }));
}

// Before details are loaded, a row reads its numbers from the episode's ID. Kitsu's hold the series' number and no season.
function numbersFromIds() {
    return scenario(f => {
        const row = (id, video) => Object.assign({}, f.library[1], { _id: id, state: Object.assign({}, blank, { video_id: video, timeOffset: 600000 }) });
        f.library = [row('kitsu:7442', 'kitsu:7442:5'), row('tt2001', 'tt2001:3:4')];
        return f.source.resume({ limit: 10 }, f.host).then(page => {
            const numbers = page.items.map(entry => [entry.seriesId, entry.season, entry.episode, entry.title, entry.seasonId]);
            const kitsu = JSON.stringify(['series', 'kitsu:7442']);
            equal(numbers.sort(), [[kitsu, 1, 5, 'Episode 5', JSON.stringify([kitsu, '1'])], [show, 3, 4, 'Episode 4', JSON.stringify([show, '3'])]],
                'cold Continue Watching rows name the season the details name');
        });
    });
}

// Older host omitting all new optional report fields produces the exact same wire bodies byte for byte.
function olderHostCompatibility() {
    const fixed = '2027-01-15T08:00:00.000Z';
    const realIso = Date.prototype.toISOString;
    return scenario(f => {
        const bodies = [];
        const origHttp = f.host.http;
        f.host.http = (url, req) => {
            if (url === api + 'datastorePut') bodies.push(req.body);
            return origHttp(url, req);
        };
        Date.prototype.toISOString = () => fixed;
        return f.source.report({ event: 'start', itemId: film, positionTicks: seconds(100) }, f.host).then(() => {
            f.now += 30000;
            return f.source.report({ event: 'progress', itemId: film, positionTicks: seconds(130), paused: true }, f.host);
        }).then(() => {
            f.now += 60000;
            return f.source.report({ event: 'progress', itemId: film, positionTicks: seconds(130), paused: true }, f.host);
        }).then(() => {
            f.now += 5000;
            return f.source.report({ event: 'stop', itemId: film, positionTicks: seconds(130), paused: true }, f.host);
        }).then(() => {
            Date.prototype.toISOString = realIso;
            const makePut = (offset, watched) => JSON.stringify({
                authKey: authKey, collection: 'libraryItem', changes: [{
                    _id: 'tt1001', name: 'Example Film', type: 'movie', poster: null, posterShape: 'poster', removed: false, temp: false,
                    _ctime: '2026-01-01T00:00:00Z', _mtime: fixed, behaviorHints: hints,
                    state: Object.assign({}, blank, { lastWatched: fixed, timeWatched: watched, timeOffset: offset,
                        overallTimeWatched: watched, duration: 6000000, video_id: 'tt1001' })
                }]
            });
            equal(bodies, [makePut(100000, 0), makePut(130000, 30000), makePut(130000, 30000)],
                'older host without new fields sends byte-for-byte identical datastorePut bodies');
        }, error => { Date.prototype.toISOString = realIso; throw error; });
    });
}

// Point 5: datePlayed on series and episode details/listings, and S6 Continue Watching sorted by _mtime.
function datePlayedAndOrder() {
    return scenario(f => {
        f.library[0]._mtime = '2026-04-05T00:00:00Z';
        f.library[0].state.timeOffset = 300000;
        f.library[0].state.lastWatched = '2026-04-01T00:00:00Z';
        f.library[1]._mtime = '2026-04-02T00:00:00Z';
        f.library[1].state.lastWatched = '2026-04-04T00:00:00Z';
        return Promise.all([
            f.source.details({ itemId: show }, f.host),
            f.source.details({ itemId: ep('tt2001', 1) }, f.host),
            f.source.episodes({ seriesId: show, limit: 10 }, f.host),
            f.source.resume({ limit: 10 }, f.host)
        ]).then(([seriesDetails, epDetails, epList, resume]) => {
            equal(seriesDetails.item.datePlayed, '2026-04-04T00:00:00Z', 'series details carry datePlayed');
            equal(epDetails.item.datePlayed, '2026-04-04T00:00:00Z', 'episode details carry datePlayed');
            equal([epList.items[0].datePlayed, epList.items[0].resumeTicks], ['2026-04-04T00:00:00Z', 6000000000],
                'episodes listing carries current episode state and datePlayed');
            equal(resume.items.map(entry => entry.id), [film, ep('tt2001', 1)],
                'S6: Continue Watching sorts by _mtime ahead of lastWatched');
        });
    });
}

export function runProgressContract() {
    return [pauseSavesAtOnce, savedPauseNotRewritten, seekWhilePaused, playingAgain, failedPauseRetries, startAndStop, warningSteps,
        conservativeWrites, finishedEpisodeAdvances, reasonAndRuntimeTicks, numbersFromIds, olderHostCompatibility, datePlayedAndOrder]
        .reduce((chain, run) => chain.then(() => run()), Promise.resolve());
}
