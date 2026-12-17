// SPDX-License-Identifier: 0BSD
pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import Spool

FocusScope {
    id: root
    property var provider
    property string stage: provider ? provider.arguments.kind : "stream"
    property string stream: provider ? provider.arguments.stream || "" : ""
    property var file: provider ? provider.arguments.file : null
    property bool busy: false
    property string error: ""
    property string destination: provider ? provider.arguments.origin || "" : ""
    property bool destinationApproved: false
    // A stream add-on answered from a host not yet allowed: allowing it lists the streams again.
    property string connectionAddon: ""
    // Hosts the picker asked for unprompted: each is offered once, and again only when its row is chosen.
    property var asked: []

    function message(code) {
        const messages = {
            "streaming_server_required":
            "This torrent needs a streaming server. Set one in Manage Stremio add-ons, then try again.",
            "unsupported_stream":
            "This add-on returned an external player, browser or unsupported stream. Choose an HTTP stream or torrent.",
            "nothing_to_play": "Your stream add-ons found nothing to play for this title.",
            "no_stream_addons":
            "None of your add-ons provides streams for this title. Install a stream add-on in Stremio, then try again.",
            "connection_required": "Lists its streams from this host. Select it to allow the connection.",
            "local_files": "Not used: Local Files works only inside the Stremio app.",
            "legacy_addon": "Not used: this add-on uses Stremio's old add-on protocol, which Spool does not support.",
            "https_required": "Uses plain HTTP, which Spool allows only on your local network.",
            "invalid_url": "Not used: this add-on's address is not one Spool can use.",
            "invalid_manifest": "Not used: this add-on's manifest is not compatible.",
            "invalid_manifest_id": "Not used: this add-on's manifest has no usable ID.",
            "invalid_manifest_name": "Not used: this add-on's manifest has no usable name.",
            "invalid_manifest_types": "Not used: this add-on's manifest content types cannot be read.",
            "invalid_manifest_resources": "Not used: this add-on's manifest resources cannot be read.",
            "invalid_manifest_id_prefixes": "Not used: this add-on's manifest ID prefixes cannot be read.",
            "invalid_manifest_catalogs": "Not used: this add-on's manifest catalogues cannot be read.",
            "invalid_manifest_behavior_hints": "Not used: this add-on's manifest behaviour hints cannot be read.",
            "duplicate_addon": "Not used: this add-on is installed twice.",
            "addon_limit": "Not used: Spool uses at most 32 add-ons from an account.",
            "unexpected_error": "Not used: Spool could not read this add-on.",
            "invalid_redirect": "This stream redirects to an address Spool cannot play. Choose another stream.",
            "redirect_limit": "This stream redirects too many times. Choose another stream.",
            "torrent_metadata_unavailable":
            "The server has not returned the torrent file list yet. Wait a moment and retry, or choose another stream.",
            "torrent_no_video_files": "This torrent contains no supported video files. Choose another stream.",
            "selected_variant_unavailable": "This choice expired or is no longer available. Go back and choose again.",
            "origin_denied": "Connection permission was not granted. Choose another stream.",
            "redirect_not_allowed":
            "This media address redirects. Redirected destinations cannot be safely approved here. Choose a direct stream.",
            "redirect_origin_not_allowed":
            "An add-on requested an unapproved server. Open Manage Stremio add-ons and review its additional connections before retrying.",
            "media_head_unsupported":
            "This server rejects HEAD preflight (HTTP 405/501). This provider cannot safely preflight that stream; choose another.",
            "download_not_finite":
            "This is not a downloadable complete media file. Choose a stream with a supported video filename, not HLS/DASH.",
            "network_error": "Could not reach the add-on or streaming server. Check the connection and retry.",
            "request_timeout": "The server took too long to respond. Try again.",
            "operation_timeout": "The server took too long to respond. Try again.",
            "http_401":
            "The server rejected the stream credentials. Refresh your add-on configuration or choose another stream.",
            "http_403":
            "The server denied access to the stream. Check your add-on configuration or choose another stream.",
            "http_429": "The server is rate limiting requests. Wait a moment and try again.",
            "invalid_stream_headers":
            "The add-on provided invalid request headers for this stream. Choose another stream.",
            "media_empty": "The server returned an empty response for this media. Choose another stream.",
            "configuration_changed": "Add-on settings changed. Choose a stream again."
        }
        const status = /^http_([1-5][0-9]{2})$/.exec(code)
        if (Object.prototype.hasOwnProperty.call(messages, code))
            return messages[code]
        return status ? "The server returned HTTP " + status[1] + ". The link may have expired; choose another stream." :
                        "Could not load this choice. Retry or choose another stream."
    }
    function args() {
        const result = {
            "itemId": provider.arguments.itemId,
            "stream": stream
        }
        if (file !== null && file !== undefined)
            result.file = file
        return result
    }
    function load() {
        busy = true
        error = ""
        if (stage === "consent") {
            busy = false
            InputKeys.focus(confirmButton)
            return
        }
        provider.requestList(stage === "torrent" ? "files" : "streams", args()).then(result => {
            busy = false
            // Nothing plays until an add-on's host is allowed: ask for it right here.
            const connect = stage === "stream" && result ? result.connect : null
            if (connect && connect.origin && asked.indexOf(connect.origin) < 0) {
                asked = asked.concat(connect.origin)
                connectionAddon = connect.name || ""
                destination = connect.origin
                destinationApproved = false
                stage = "consent"
                InputKeys.focus(confirmButton)
                return
            }
            InputKeys.focus(list)
        }, code => {
            busy = false
            error = message(code)
        })
    }
    function prepare() {
        busy = true
        error = ""
        provider.request("prepare", args()).then(result => {
            busy = false
            destination = result.origin
            destinationApproved = result.approved
            stage = "consent"
            InputKeys.focus(confirmButton)
        }, code => {
            busy = false
            error = message(code)
        })
    }
    function select(record) {
        if (record.disabled && record.reason === "connection_required" && record.origin) {
            error = ""
            connectionAddon = record.title
            destination = record.origin
            destinationApproved = false
            stage = "consent"
            InputKeys.focus(confirmButton)
            return
        }
        if (record.disabled) {
            error = message(record.reason)
            return
        }
        if (stage === "stream") {
            stream = record.id
            if (record.kind === "Torrent") {
                stage = "torrent"
                file = null
                load()
            } else
                prepare()
        } else {
            file = record.id
            prepare()
        }
    }
    function connect() {
        busy = true
        error = ""
        provider.allowOrigin(destination).then(() => provider.request("approveOrigin", {
                                                                          "origin": destination,
                                                                          "purpose": "connection"
                                                                      })).then(() => {
                                                                          busy = false
                                                                          showStreams()
                                                                      }, code => {
                                                                          busy = false
                                                                          error = code === "origin_denied"
                                                                                  ? "Spool did not connect to "
                                                                                    + destination + ", so "
                                                                                    + connectionAddon
                                                                                    + " cannot list its streams." :
                                                                                    message(code)
                                                                      })
    }
    // A media host is granted with its registrable domain where Spool can, so one consent covers every download
    // server of a debrid service, and Spool answers {domain}. Older hosts ignore the option and grant the exact origin.
    function allowMedia() {
        return provider.allowOrigin(destination, {
                                        "domain": true
                                    }).then(granted => {
                                        const approval = {
                                            "origin": destination
                                        }
                                        if (granted && typeof granted.domain === "string")
                                            approval.domain = granted.domain
                                        return provider.request("approveOrigin", approval)
                                    })
    }
    function finish() {
        if (connectionAddon) {
            connect()
            return
        }
        busy = true
        error = ""
        const grant = destinationApproved ? Promise.resolve() : allowMedia()
        grant.then(() => {
            busy = false
            provider.complete(args())
        }, code => {
            busy = false
            error = message(code)
        })
    }
    function showStreams() {
        stage = "stream"
        stream = ""
        file = null
        destination = ""
        connectionAddon = ""
        load()
    }
    function back() {
        if (stage === "stream" || busy)
            return false
        showStreams()
        return true
    }
    function routeKey(key, phase, repeat) {
        if (!list.activeFocus || phase !== "press" || busy)
            return false
        if (key === Qt.Key_Down && list.currentIndex < list.count - 1) {
            list.incrementCurrentIndex()
            return true
        }
        if (key === Qt.Key_Up && list.currentIndex > 0) {
            list.decrementCurrentIndex()
            return true
        }
        return false
    }
    function size(bytes) {
        if (!bytes)
            return "Size unknown"
        let value = Number(bytes), unit = 0
        const units = ["B", "KB", "MB", "GB", "TB"]
        while (value >= 1000 && unit < units.length - 1) {
            value /= 1000
            unit++
        }
        return value.toFixed(unit > 1 ? 1 : 0) + " " + units[unit]
    }
    Component.onCompleted: load()
    ColumnLayout {
        anchors.fill: parent
        anchors.margins: Metrics.pageMarginPx
        spacing: Metrics.scaled(12)
        AppText {
            text: root.stage === "torrent" ? "Choose a file from this torrent" : root.stage === "consent" ? "Confirm connection" :
                                                                                                            "Choose a stream"
            font.pixelSize: Metrics.titleSizePx
            font.weight: Font.DemiBold
        }
        SecondaryText {
            Layout.fillWidth: true
            text: root.busy ? (root.stage === "torrent" ? "Fetching the file list from your server…" : "Loading…") :
                              root.error || (root.stage === "torrent"
                                             ? "Choose the actual video file. The add-on's recommended file is marked." :
                                               root.stage === "consent" ? (root.connectionAddon ? root.connectionAddon
                                                                                                  + " lists its streams from "
                                                                                                  + root.destination :
                                                                                                  "Connects to "
                                                                                                  + root.destination) :
                                                                          "Stream details come from your add-ons. HTTP plays directly; torrents use your configured server.")
            wrapMode: Text.WordWrap
        }
        SecondaryText {
            Layout.fillWidth: true
            visible: root.stage === "consent"
            text: "Only use content and add-ons you trust and have permission to access. Torrents may connect your external server to peers and trackers. Spool does not run a torrent engine."
            wrapMode: Text.WordWrap
        }
        ListView {
            id: list
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: root.stage !== "consent"
            clip: true
            focus: true
            keyNavigationEnabled: true
            model: root.provider ? root.provider.rows : null
            delegate: MenuRow {
                id: streamRow
                required property var record
                required property int index
                width: list.width
                label: record.title
                detail: root.stage === "torrent" ? root.size(record.size) + (record.recommended ? " · Recommended by add-on" :
                                                                                                  "") : [record.addon,
                                                                                                         record.kind,
                                                                                                         record.detail,
                                                                                                         record.disabled
                                                                                                         ? root.message(
                                                                                                               record.reason) :
                                                                                                           ""].filter(
                                                       part => part).join(" · ")
                iconName: record.disabled ? "block" : record.kind === "Torrent" ? "folder" : "play_arrow"
                highlighted: streamRow.ListView.isCurrentItem && list.activeFocus
                onHovered: list.currentIndex = index
                onActivated: if (!root.busy)
                                 root.select(record)
            }
            function activate() {
                const row = list.currentItem as MenuRow
                if (row)
                    row.activated()
            }
        }
        Item {
            Layout.fillHeight: true
            visible: root.stage === "consent"
        }
        RowLayout {
            Layout.alignment: Qt.AlignRight
            ActionButton {
                text: "Cancel"
                kind: "flat"
                onClicked: root.provider.close()
            }
            ActionButton {
                text: "Other streams"
                kind: "flat"
                visible: root.stage !== "stream"
                enabled: !root.busy
                onClicked: root.showStreams()
            }
            ActionButton {
                text: "Retry"
                visible: root.error.length > 0 && root.stage !== "consent"
                enabled: !root.busy
                onClicked: root.load()
            }
            ActionButton {
                id: confirmButton
                text: root.connectionAddon ? "Allow and list streams" : root.provider
                                             && root.provider.arguments.download ? (root.destinationApproved
                                                                                    ? "Download original" :
                                                                                      "Allow and download original") : (
                                                                                       root.destinationApproved
                                                                                       ? "Play" : "Allow and play")
                visible: root.stage === "consent"
                enabled: !root.busy
                onClicked: root.finish()
            }
        }
    }
}
