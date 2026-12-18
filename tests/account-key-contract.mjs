// SPDX-License-Identifier: 0BSD
// The account key is permanent. Spool tells accounts apart by it, so a changed
// key is a new account: the viewer's sign-in, settings and downloads stay with
// the old one. Never change what these checks expect.
import { createSource } from '../logic/provider.mjs';

const manifest = { id: 'test.addon', name: 'Test Add-on', version: '1.0.0', resources: ['catalog', 'meta'], types: ['movie'],
    catalogs: [{ type: 'movie', id: 'top', name: 'Popular' }] };
function reply(value) { return Promise.resolve({ status: 200, body: JSON.stringify(value) }); }
function expect(keys, expected) {
    if (keys.some(value => value !== expected)) throw new Error('account key: expected ' + expected + ', got ' + keys.join(' and '));
}

function accountKey(email, addon) {
    const answers = { login: { authKey: 'session-' + email, user: { _id: 'user-1', email: email } },
        addonCollectionGet: { addons: [{ transportUrl: addon + '/manifest.json', manifest: manifest }] } };
    const host = { emit: () => {}, log: () => {}, http: url => reply({ result: answers[url.split('/').pop()] }) };
    const source = createSource({}, host);
    return source.signIn({ email: email, password: 'x' }, host).then(() => source.finishSignIn({}, host)).then(result => result.account);
}
function addonsKey(addon) {
    const host = { emit: () => {}, log: () => {}, http: () => reply(manifest) };
    return createSource({}, host).configure({ addons: [addon + '/manifest.json'], server: '', imageOrigins: [] }, host)
        .then(result => result.account);
}

export function runAccountKeyContract() {
    // Neither the e-mail address nor an add-on is part of it.
    return Promise.all([accountKey('ann@example.org', 'https://one.example'), accountKey('anna@example.org', 'https://two.example')])
        .then(keys => expect(keys, 'stremio:user-1'))
        .then(() => Promise.all([addonsKey('https://one.example'), addonsKey('https://two.example')]))
        .then(keys => expect(keys, 'stremio'));
}
