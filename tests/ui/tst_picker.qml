// SPDX-License-Identifier: 0BSD
// The stream picker as a viewer meets it: rows are activated and buttons pressed, and the test reads what is on
// screen and what the picker asked the provider for. Spool's own components are stand-ins (tests/ui/Spool).
import QtQuick
import QtTest
import "../../ui"

Item {
    id: window
    width: 800
    height: 600

    readonly property var streams: [
        {
            "id": "stream-http",
            "title": "1080p",
            "addon": "Example Add-on",
            "kind": "HTTP"
        },
        {
            "id": "stream-torrent",
            "title": "Example torrent",
            "addon": "Example Add-on",
            "kind": "Torrent"
        }
    ]
    readonly property var files: [
        {
            "id": 0,
            "title": "example-episode.mkv",
            "size": 1200000000,
            "recommended": true
        },
        {
            "id": 1,
            "title": "example-extra.mkv",
            "size": 20000000
        }
    ]

    Component {
        id: pickerComponent
        Picker {}
    }

    // Stands in for the host's ProviderUiContext: answers what each test scripts and records every call in order.
    Component {
        id: providerComponent
        QtObject {
            property var arguments: ({
                                         "kind": "stream",
                                         "itemId": "example-item"
                                     })
            property var rows: []
            // operation -> {value}, {error} or {hold: true}; lists: operation -> {items, value} or {error}
            property var answers: ({})
            property var lists: ({})
            property var calls: []
            property var held: []
            function note(name, args) {
                calls = calls.concat([
                                         {
                                             "name": name,
                                             "args": args
                                         }
                                     ])
            }
            function answer(script) {
                return new Promise((resolve, reject) => {
                    if (script.hold)
                        held.push({
                                      "resolve": resolve,
                                      "reject": reject
                                  })
                    else if (script.error !== undefined)
                        reject(script.error)
                    else
                        resolve(script.value)
                })
            }
            function request(operation, args) {
                note(operation, args)
                return answer(answers[operation] || {
                                  "value": {}
                              })
            }
            function requestList(operation, args) {
                note("list " + operation, args)
                const script = lists[operation] || {
                    "items": []
                }
                // As the host does, the rows arrive with the answer.
                return answer(script).then(value => {
                    rows = (script.items || []).map(item => ({
                        "record": item
                    }))
                    return value
                })
            }
            function allowOrigin(url, options) {
                note("allowOrigin", {
                         "url": url,
                         "options": options
                     })
                return answer(answers.allowOrigin || {
                                  "value": {}
                              })
            }
            function complete(result) {
                note("complete", result)
            }
            function close() {
                note("close", {})
            }
        }
    }

    TestCase {
        name: "Picker"
        when: windowShown

        property var provider: null
        property var picker: null
        // Every text the picker has shown, in order, so a screen that came and went is still caught.
        property var seen: []

        function descendants(item, accept, out) {
            out = out || []
            for (let i = 0; i < item.children.length; ++i) {
                const child = item.children[i]
                if (accept(child))
                    out.push(child)
                descendants(child, accept, out)
            }
            if (item.contentItem && item.contentItem !== item && item.children.indexOf(item.contentItem) < 0)
                descendants(item.contentItem, accept, out)
            return out
        }
        function isText(item) {
            return item instanceof Text
        }
        function visibleTexts() {
            return descendants(picker, isText).filter(item => item.visible).map(item => item.text)
        }
        function shown(text) {
            return visibleTexts().indexOf(text) >= 0
        }
        function button(text) {
            const found = descendants(picker, item => item.kind !== undefined && item.clicked !== undefined
                                                      && item.text === text && item.visible)
            return found.length ? found[0] : null
        }
        function press(text) {
            const target = button(text)
            verify(target, "no visible button reads \"" + text + "\"")
            verify(target.enabled, "\"" + text + "\" cannot be pressed")
            target.clicked()
        }
        function row(label) {
            const found = descendants(picker, item => item.label === label && item.activated !== undefined
                                                      && item.visible)
            return found.length ? found[0] : null
        }
        function activate(label) {
            const target = row(label)
            verify(target, "no visible row reads \"" + label + "\"")
            target.activated()
        }
        function names() {
            return provider.calls.map(call => call.name)
        }
        function callsOf(name) {
            return provider.calls.filter(call => call.name === name)
        }

        function open(script) {
            provider = createTemporaryObject(providerComponent, window, script)
            verify(provider)
            seen = []
            picker = createTemporaryObject(pickerComponent, window, {
                                               "provider": provider,
                                               "width": window.width,
                                               "height": window.height
                                           })
            verify(picker)
            for (const text of descendants(picker, isText)) {
                seen.push(text.text)
                text.textChanged.connect(() => seen.push(text.text))
            }
        }
        function openWithStreams(extra) {
            const script = {
                "lists": {
                    "streams": {
                        "items": window.streams,
                        "value": {}
                    },
                    "files": {
                        "items": window.files,
                        "value": {}
                    }
                },
                "answers": {
                    "prepare": {
                        "value": {
                            "origin": "https://cdn.example",
                            "approved": true
                        }
                    }
                }
            }
            for (const key in extra || {})
            script[key] = extra[key]
            open(script)
            tryVerify(() => row("1080p") !== null && !shown("Loading…"), 2000, "the stream list never appeared")
        }
        function verifyConsentNeverShown() {
            verify(seen.indexOf("Confirm connection") < 0, "the Confirm connection screen was shown")
            verify(seen.filter(text => /^Connects to /.test(text)).length === 0, "a host was named for consent")
            compare(callsOf("allowOrigin").length, 0, "asked to allow a host that is already allowed")
        }

        function test_allowed_stream_plays_at_once() {
            openWithStreams()
            activate("1080p")
            tryVerify(() => callsOf("complete").length === 1, 2000, "choosing the stream did not play it")
            wait(50)
            compare(names(), ["list streams", "prepare", "complete"])
            compare(callsOf("complete")[0].args, {
                        "itemId": "example-item",
                        "stream": "stream-http"
                    })
            verifyConsentNeverShown()
        }

        function test_allowed_torrent_plays_the_chosen_file() {
            openWithStreams()
            activate("Example torrent")
            tryVerify(() => shown("Choose the actual video file. The add-on's recommended file is marked.") && row(
                                "example-episode.mkv") !== null, 2000, "the torrent's files were never listed")
            activate("example-episode.mkv")
            tryVerify(() => callsOf("complete").length === 1, 2000, "choosing the file did not play it")
            wait(50)
            compare(names(), ["list streams", "list files", "prepare", "complete"])
            compare(callsOf("complete")[0].args, {
                        "itemId": "example-item",
                        "stream": "stream-torrent",
                        "file": 0
                    })
            verifyConsentNeverShown()
        }

        function test_allowed_download_starts_at_once() {
            openWithStreams({
                                "arguments": {
                                    "kind": "stream",
                                    "itemId": "example-item",
                                    "download": true
                                }
                            })
            activate("1080p")
            tryVerify(() => callsOf("complete").length === 1, 2000, "choosing the stream did not download it")
            wait(50)
            compare(callsOf("complete")[0].args, {
                        "itemId": "example-item",
                        "stream": "stream-http"
                    })
            verifyConsentNeverShown()
        }

        function test_new_host_asks_before_playing() {
            openWithStreams({
                                "answers": {
                                    "prepare": {
                                        "value": {
                                            "origin": "https://cdn.example",
                                            "approved": false
                                        }
                                    },
                                    "allowOrigin": {
                                        "value": {
                                            "domain": "cdn.example"
                                        }
                                    }
                                }
                            })
            activate("1080p")
            tryVerify(() => shown("Confirm connection"), 2000, "the Confirm connection screen did not appear")
            verify(shown("Connects to https://cdn.example"), "the screen does not name the host")
            verify(button("Allow and play"), "the button does not read Allow and play")
            wait(50)
            compare(names(), ["list streams", "prepare"], "something happened before the viewer allowed the host")

            press("Allow and play")
            tryVerify(() => callsOf("complete").length === 1, 2000, "allowing the host did not play the stream")
            wait(50)
            compare(names(), ["list streams", "prepare", "allowOrigin", "approveOrigin", "complete"])
            compare(callsOf("allowOrigin")[0].args, {
                        "url": "https://cdn.example",
                        "options": {
                            "domain": true
                        }
                    })
            compare(callsOf("approveOrigin")[0].args, {
                        "origin": "https://cdn.example",
                        "domain": "cdn.example"
                    })
            compare(callsOf("complete")[0].args, {
                        "itemId": "example-item",
                        "stream": "stream-http"
                    })
        }

        function test_redirect_consent_asks_at_once() {
            open({
                     "arguments": {
                         "kind": "consent",
                         "itemId": "example-item",
                         "stream": "stream-http",
                         "origin": "https://media.example"
                     }
                 })
            verify(shown("Confirm connection"), "the Confirm connection screen is not shown")
            verify(shown("Connects to https://media.example"), "the screen does not name the redirect's host")
            verify(button("Allow and play"), "the button does not read Allow and play")
            wait(50)
            compare(names(), [], "the picker asked for something before the viewer answered")
        }

        function test_one_choice_gives_one_answer() {
            openWithStreams({
                                "answers": {
                                    "prepare": {
                                        "hold": true
                                    }
                                }
                            })
            activate("1080p")
            tryVerify(() => callsOf("prepare").length === 1, 2000)
            verify(shown("Loading…"), "the helper line does not say Loading… while the choice is prepared")
            activate("1080p")
            activate("Example torrent")
            wait(50)
            compare(names(), ["list streams", "prepare"], "a second press while preparing sent something")
            verify(button("Cancel") && button("Cancel").enabled, "Cancel is not available while preparing")

            provider.held[0].resolve({
                                         "origin": "https://cdn.example",
                                         "approved": true
                                     })
            tryVerify(() => callsOf("complete").length === 1, 2000, "the allowed choice did not play")
            activate("1080p")
            activate("Example torrent")
            wait(50)
            compare(names(), ["list streams", "prepare", "complete"], "a press after playing sent something")
            verifyConsentNeverShown()

            press("Cancel")
            compare(callsOf("close").length, 1, "Cancel did not close the picker")
        }

        function test_failed_prepare_shows_the_error() {
            openWithStreams({
                                "answers": {
                                    "prepare": {
                                        "error": "http_403"
                                    }
                                }
                            })
            activate("1080p")
            const text
                  = "The server denied access to the stream. Check your add-on configuration or choose another stream."
            tryVerify(() => shown(text), 2000, "the error is not shown")
            verify(shown("Choose a stream"), "the stream list was left")
            verify(row("1080p"), "the streams are no longer listed")
            wait(50)
            compare(callsOf("complete").length, 0, "a failed choice completed")
            verifyConsentNeverShown()
        }
    }
}
