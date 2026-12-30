# Stremio for Spool

An original, independently maintained [Spool](https://github.com/spool-player/spool) provider,
not a fork of an existing media-server provider. It speaks the Stremio add-on HTTP protocol
and delegates torrents to an external Stremio-compatible streaming server that you run.
No default add-ons, embedded torrent engine or on-device encoding are included.

Release **0.2.10** adds:

- The next episode plays from the same release, and Spool finds the stream of a saved
  download again. It asks when it cannot tell which file was meant.
- Finished episodes are ticked in Stremio and the series moves on, also after watching
  offline.
- **Download in browser** on supported desktops. Choose a direct file that needs no extra
  headers. Add-ons may include a signed link. Torrents are unsupported.
- Episodes come in the right order, and search shows results from every add-on.
- The page that connects Stremio opens in Spool's packages for Linux.

Release **0.2.0** signs in with a Stremio account by default: add-ons, library and watch progress
come from the account. Manual add-on URLs remain available without an account.

## Connect and use

Install from `https://github.com/spool-player/spool-stremio` in Spool's provider settings.

### Stremio account (default)

Enter the email and password you use at web.stremio.com. The password goes only to `api.strem.io`
(the manifest's one pre-approved origin) and is never stored, logged or returned to the screen; the
account keeps only Stremio's session key and the email for display. Signing in takes the account's
add-ons in its order (up to 32) and grants their hosts, and the companion catalogue hosts (HTTPS,
outside the local network) their first catalogues redirect to within a few seconds, with no further
questions; other such redirect hosts wait for consent in the account's settings. Add-ons are read as
stremio-core reads them: the account stores each manifest with every absent optional field written as
`null` (such as Torrentio's `idPrefixes`, which it declares per resource), and `null` counts as absent;
catalogues need no `catalog` resource, any number are accepted (Spool keeps
32 per add-on and 96 in all, never at the cost of a stream add-on), and `configurationRequired` only
matters when setting up add-on URLs by hand, because Stremio uses an installed add-on regardless.
Add-ons Spool cannot use are skipped, and the account's settings name each with its reason (it is
also logged by name and code): Local Files, the legacy `/stremio/v1` protocol, plain-HTTP public
hosts, add-ons without catalogue/metadata/stream/subtitle resources, manifests with a part Spool cannot
read (named by part, such as resources or catalogues, with the field in the log), duplicates and add-ons
past 32. Transport URLs may keep a query string; it follows each resource
path as in stremio-core.

The account has one library, **Stremio**, with your saved items and their progress; add-on
catalogues are Home rows (`placement: "home"`, shown as libraries by Spool versions that predate
it), titled by catalogue and type, such as "Popular movies", with the add-on's name after it only
when two rows would read alike. Continue Watching, progress, played and favourite (library
membership) write back to the account, each from the entry as Stremio holds it at that moment.
Playing saves the position. An episode played to its end, or an episode or season marked as played, is
ticked in Stremio, and the series moves to its next episode. Nothing is ticked where the episode list
lost episodes before the last tick, or where the account's first add-on for the title does not have it
or still needs permission. Plays made offline follow with the date they were made: one older than the
entry can tick its episode, but never moves the series or a film back, nor undoes a later mark or removal.
Stremio keeps one date of change per title, which sets limits. An episode unmarked before the title's latest
play, or within the same second as it, is ticked again by an older play. After a pause of a second or more
before Stremio's own app saves, the title looks edited, and an older play adds no tick. A play dated more than
a minute in the future, from a clock that was wrong, changes no title the account already has; once the wrong
date has passed, nobody can tell.
The add-on list refreshes when the account starts and when its settings open; add-ons on
a host the account has not granted wait for Spool's consent prompt, one per host: the account's settings
allow them all in one step, and the stream picker asks for one a title needs right there, then lists its
streams. A host the account counts as granted that Spool refuses (no grant on this device) puts its add-ons
back in that wait once, instead of failing on every launch. Requests wait for a free slot past Spool's four
at once, so Home rows load together. Artwork
hosts used by the account's add-ons are approved automatically, up to 16. Selecting a stream still
asks before connecting to a new media host, even an add-on's own host. Where Spool grants a media host with its
registrable domain, one consent covers every HTTPS server under that domain on the default port, such as every
`*.download.real-debrid.com` server after allowing real-debrid.com. Spool checks the domain against the Public
Suffix List and grants IP addresses, plain HTTP and hosts directly under a public suffix such as github.io one
host at a time, as do older Spool versions for every host. A stream address that redirects (debrid links) is followed for up to three hops: each new host on the way asks the same
consent, the stream's `Authorization` and `Cookie` headers stay with its own host, and playback and
downloads use the final address. When nothing can play, the stream list shows the account's
stream add-ons that are skipped, and says whether no stream add-on is
installed or the installed ones found nothing; torrents without a streaming server stay listed,
disabled. Titles that no stream add-on can serve are marked as lookups (`playable: false`), so
search prefers a playable copy from another source; a stream add-on waiting for permission still
counts. Home rows reuse a catalogue response for five minutes, and a library past Spool's 8 MiB
response bound loads in parts. Add a streaming server in
the account's settings. Removing the account signs it out of Stremio. Premium profile add-on lists
are not used.

### Add-on URLs

**Use add-on URLs instead** on the sign-in screen opens the manual setup.
It accepts up to eight full manifest URLs, one per line, such as
`https://v3-cinemeta.strem.io/manifest.json` (a catalogue/metadata add-on, not a stream source).
Configured URLs may contain private keys in their path: keep them private. Query strings,
fragments, embedded username/password credentials and non-HTTP(S) URLs are rejected.
Add a stream add-on appropriate to content you have permission to access.

Before **Allow listed origins and save**, review every manifest/server address and optional
trusted additional add-on/image/media origin. The initial login button is explicit consent;
subsequent origin additions use Spool's host-owned permission dialog. Onboarding inspects each
manifest's first usable catalogue without contacting unapproved redirected hosts. Discovered
origins (for example Cinemeta's companion catalogue host) appear in a separate review, requiring
**Allow these additional origins and save** before any request to that origin. No CDN hostname
needs to be guessed for Cinemeta. Manifests are validated before saving.
Add-ons are ordered: edit their line order to change catalogue/stream order and metadata priority.
Delete a line to remove an add-on; saving also refreshes its manifest. Settings can change/test/remove
the streaming server by editing its address and saving.

The multiline URL/origin editors explicitly use Spool's dark field/focus/selection palette,
wrap long addresses, and use Tab/Shift+Tab to move between controls rather than insert tabs.
Up/Down edit within multiline text; at the first/last displayed line they leave the field.
Back exits multiline editing before closing the provider screen.

Browse libraries supplied by callable catalogues, titled like "Popular movies · Cinemeta" (a
catalogue named after its add-on gives the name once); search uses catalogues advertising the
`search` extra. Requests follow Stremio's paths: no extras means no extra segment, and a first
page sends `skip` only when the catalogue requires it, so add-ons published as static files (for
example on GitHub Pages) list. As in stremio-core, `skip` advances to where the add-on's page
ends: a host page smaller than the add-on's reads the rest of that page next, so a static host
meets only the page boundaries it publishes. Paging ends on an empty or repeated page, or a later
page that is not there (HTTP 404), even when individual records are malformed. A catalogue whose
first page cannot be read fails with its code, never as an empty library.
IDs stay opaque, and series metadata supplies seasons and episode IDs. Required-extra catalogues
that cannot be called without configuration are not advertised. A stream-only add-on supplies nothing to browse;
add a catalogue add-on.

Opening an episode by hand shows the stream picker with the last matching release first.
On Next or automatic advance, Spool can reuse the same add-on's exact `behaviorHints.bingeGroup`
for that series. The account keeps up to 100 series. Choosing an ungrouped stream clears that
series' preference. A missing or ambiguous match or failed preflight returns to the picker.
New media hosts still need consent. For torrents, automatic playback uses the add-on's
recommended video or a sole video from the server's file list.

Unsupported external-player/browser/YouTube
streams and torrents without a server remain visible with an actionable explanation. HTTP
streams play directly with the add-on's `behaviorHints.proxyHeaders.request`. Torrent selection
creates the torrent through your server, reads its actual file list and asks which video to
play (the add-on's `fileIdx` recommendation is marked). Retry is available when metadata has
not yet arrived. Only an enumerated file index is accepted, never arbitrary paths or indices.
The remaining choices keep add-on and stream order. Playback includes inline and add-on subtitle
files on the selected media origin, as Spool fetches them with that stream's request headers.
On Next and automatic advance, subtitle requests run alongside stream lookup. Spool waits up
to three seconds from the start of lookup and lists the available tracks in the usual order.

## External streaming server

Use a Stremio service URL such as `http://127.0.0.1:11470` on the same computer, or the literal
LAN IP of a server reachable from the device. `localhost` on a TV/phone means that device, not
your computer. HTTPS is required for public endpoints and DNS hostnames; unencrypted HTTP is
allowed only for localhost and literal loopback/private/link-local/ULA addresses.
A reachable server must return Stremio `GET /settings` with `values.serverVersion`.

The supported torrent protocol is `POST /<infoHash>/create` with `{torrent:{infoHash},
guessFileIdx:false,peerSearch?}`, then `GET /<infoHash>/stats.json` with an actual `files` array
(`name`, `length`). Playback/download uses the original-byte `/<infoHash>/<fileIndex>` endpoint.
Sources/announce trackers are passed to the server's peer search; Spool itself connects only to
the server. Server-side P2P access and legal responsibility remain with the user.
These endpoints follow [Stremio's video implementation](https://github.com/Stremio/stremio-video/tree/master/src/withStreamingServer).
No HLS/transcode route is substituted when the server is missing or fails.

## Permissions and limitations

The manifest has **no wildcard** and pre-approves only `https://api.strem.io`. Add-on/server
fetches are gated by Spool's exact account allowlist. This provider independently omits unapproved
artwork URLs and requests exact media-origin consent before returning playback/download URLs. In
manual setup, add optional image origins in settings to load artwork; unknown image hosts result
in no artwork request. Signed-in accounts approve the HTTPS artwork hosts their add-ons use, up to 16.
Removing an add-on does not revoke Spool's already-granted native permission: remove the account
to discard its native grants. Editing trusted image/media origins also restricts this provider's
own returned URLs. Origin approval allows any account request to that exact origin, not merely
one file.
Add-on GET redirects are bounded to three hops and follow only same-origin or already explicitly
approved exact origins. Unapproved destinations are never fetched. An add-on that
answers from another HTTPS host outside the local network (some answer their manifest and streams
with a redirect to a second deployment) names that host for consent instead: setup lists it with
the other discovered connections, the stream picker offers to allow it and then lists the streams
again, and settings list hosts met since setup. Plain-HTTP and local-network destinations
(private, special-purpose and non-global IPv6 addresses, single-label and network-only names such
as `.local`, `.lan` or `.internal`) are refused in both modes. Media preflight redirects are
handled more strictly, as below.

Media is preflighted with HEAD and redirects are rejected rather than silently authorizing a new
host. Servers rejecting HEAD return an explicit unsupported-preflight error; select another
stream. This is not a security sandbox or proof of mpv redirect containment: a destination can
change after preflight, and HLS/DASH can contain additional destinations. Install only trusted
provider code and add-ons. Spool's reviewed in-process provider model is documented in the SDK.

**Downloads:** only original finite media-file negotiation is declared. The same stream/torrent
picker chooses the endpoint, headers and original container; HEAD checks reject redirects and
playlist/text responses. A known positive file size is required from HEAD or torrent metadata.
HLS/DASH, unknown filename containers, unknown sizes and expired links are not offered as
downloaded files. A stream's ID is made of hashes of its add-on, release group, file and link, so a
download that goes on after a break or a restart finds the same file in a fresh list, whatever its link and
place are by then; if it is gone, Spool asks again. The other episodes of a season take the stream with the
same add-on and release group as the first answer, or ask if there is none. Native Spool owns transfer, cancellation and storage. No `downloadTranscode`,
quality-control, preview or speed-test capability is claimed; watch state is offered only to
signed-in accounts. Direct HTTP media and
external-server original torrent files are supported; no fake server transcoding is implemented.

Provider logging uses shared `host.log` and records only stable messages, counts and error codes:
never configured URLs, header values, metadata bodies, infohashes or tokens.

The curated registry marks `appleAppStore: false`; this provider is excluded from Apple App Store
builds. That is registry/build policy, not a provider manifest capability.

## Contract, package and release

The pinned Spool SDK is in `sdk/`, with upstream revision and SHA-256 values in `sdk.lock.json`.

```sh
python3 tools/check-sdk.py
cmake -S sdk -B build/sdk -G Ninja && cmake --build build/sdk
build/sdk/provider-contract-runner tests/contract.mjs
QV4_FORCE_INTERPRETER=1 build/sdk/provider-contract-runner tests/contract.mjs
node tests/network-smoke.mjs
QT_QPA_PLATFORM=offscreen qmltestrunner -import tests/ui -input tests/ui/tst_picker.qml
QT_QPA_PLATFORM=offscreen qmltestrunner -import tests/ui -input tests/ui/tst_addons.qml
VERSION=$(python3 -c 'import json; print(json.load(open("manifest.json"))["version"])')
python3 sdk/spool-provider.py build . --output "dist/spool.stremio-$VERSION.szo"
python3 sdk/spool-provider.py validate "dist/spool.stremio-$VERSION.szo"
```

Future packages use `.szo` (Spool Zstandard Object), with the same format-3 zstd USTAR
bytes. Existing published package URLs remain unchanged.

The Qt contract drives the public provider operations against scripted protocol responses,
including malformed payloads, credential-safe failures, consent, paging, series, subtitles,
real file choice, finite download rejection and concurrent requests.
The network smoke drives HTTP through a local legal-content add-on/server protocol fixture,
consumes the negotiated bytes, and with `--live` checks Cinemeta's real manifest/catalog/meta/search.
It is a protocol fixture, not a claim that a torrent engine or mpv was tested.
The screen tests (Qt 6.5 or later) drive the pages as a viewer does, against stand-ins for
the Spool components they import (`tests/ui/Spool`) and a scripted provider: a stream on an allowed
host plays at once, a new host asks first, and one choice sends one answer; add-on links typed on
several lines are sent, without QtQuick.Controls, whose style Spool's desktop packages leave out.

For native account/QML/download testing, keep the same fixture running:

```sh
node tests/network-smoke.mjs --serve --port 11472 --media /path/to/legal.mp4
```

It prints the exact manifest/server URL, account origins, `createSource` configuration and item
ID. Configure the native provider through its real onboarding using those URLs. `--media` supplies
actual locally owned/legal MP4 bytes, including Range support; without it the fixture intentionally
serves deterministic wire-test bytes, not a playable video. Stop with SIGINT/SIGTERM. Torrent
create/stats/file endpoints are protocol fixtures only, never a claim of P2P engine verification.

Push a tag matching the manifest version after the final SDK pin is tested. The release workflow
checks the pin, runs Qt JIT/interpreter contracts, local HTTP smoke and the screen test, validates the reproducible
archive and publishes the archive plus its real `spool-provider.json` feed. Curated entries must
use the published asset URL, exact archive size and SHA-256, never placeholders.

## License

Provider code: 0BSD. Vendored SDK: see its SPDX notices and `sdk/LICENSE`.

## Current capability contract

Packages use manifest format 3, with no `api` or `extensions` fields.
`capabilities` declares supported operations; `describe().capabilities` offers
strict boolean account availability. Host declarations are not authorization:
origin approval and operation-specific policy checks remain required. The copied
SDK is pinned by `sdk.lock.json`; releases must use those exact host SDK bytes.
