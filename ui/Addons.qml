// SPDX-License-Identifier: 0BSD
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Spool

FocusScope {
    id: root
    property var provider
    property bool busy: false
    property string error: ""
    property var reviewOrigins: []
    // The host whose connection the viewer declined, named in the error.
    property string deniedOrigin: ""
    property string reviewDescription: ""
    // signIn: the default login; manual: add-on URLs; account: settings of a signed-in account.
    property string view: root.provider && root.provider.role === "settings" ? "loading" : "signIn"
    property var account: ({})
    property string status: ""
    readonly property var listedOrigins: visibleOrigins()
    readonly property bool reconnecting: !!root.provider && !!root.provider.arguments && !!root.provider.arguments.setupContext
                                         && root.provider.arguments.setupContext.purpose === "reconnect"
    readonly property var pendingOrigins: unique((root.account.pending || []).map(addon => addon.origin).concat(
                                                     root.account.connections || []))
    function back() {
        if (root.view === "manual" && root.provider.role === "login" && !addons.activeFocus && !images.activeFocus &&
                !root.busy) {
            root.error = ""
            root.view = "signIn"
            InputKeys.focus(emailField)
            return true
        }
        if (!addons.activeFocus && !images.activeFocus)
            return false
        Qt.inputMethod.hide()
        InputKeys.focus(cancelButton)
        return true
    }
    function routeKey(key, phase, repeat) {
        const field = addons.activeFocus ? addons : images.activeFocus ? images : null
        if (!field || phase !== "press")
            return false
        if (key === Qt.Key_Up && field.cursorRectangle.y <= field.topPadding + 1) {
            InputKeys.focus(field === images ? serverField : cancelButton)
            return true
        }
        if (key === Qt.Key_Down && field.cursorRectangle.y + field.cursorRectangle.height >= field.contentHeight
                + field.topPadding - 1) {
            InputKeys.focus(field === addons ? serverField : cancelButton)
            return true
        }
        return false
    }

    function message(code) {
        const messages = {
            "addons_required": "Add at least one manifest URL (up to eight).",
            "duplicate_addon": "Each add-on can be added once.",
            "invalid_manifest_url": "Use the full add-on URL ending in /manifest.json, without a query or fragment.",
            "invalid_url": "Enter an HTTP(S) URL without embedded credentials or a fragment.",
            "invalid_server_url": "Enter a streaming server URL without a query string.",
            "https_required": "Public servers require HTTPS. HTTP is allowed only on a local network or this device.",
            "invalid_origin": "Additional permissions need an origin only, such as https://images.example.org.",
            "invalid_manifest": "The add-on did not return a compatible Stremio manifest.",
            "invalid_manifest_id": "The add-on's manifest has no usable ID.",
            "invalid_manifest_name": "The add-on's manifest has no usable name.",
            "invalid_manifest_types": "The add-on's manifest lists its content types in a form Spool cannot read.",
            "invalid_manifest_resources": "The add-on's manifest lists its resources in a form Spool cannot read.",
            "invalid_manifest_id_prefixes": "The add-on's manifest lists its ID prefixes in a form Spool cannot read.",
            "invalid_manifest_catalogs": "The add-on's manifest lists its catalogues in a form Spool cannot read.",
            "invalid_manifest_behavior_hints": "The add-on's manifest has behaviour hints in a form Spool cannot read.",
            "addon_configuration_required":
            "Configure this add-on in your browser first, then paste the full manifest link it provides.",
            "unsupported_addon_resources":
            "This add-on provides no catalogue, metadata, stream or subtitle resources Spool can use.",
            "invalid_streaming_server": "This server did not return Stremio streaming-server settings.",
            "origin_denied": root.deniedOrigin ? "Spool did not connect to " + root.deniedOrigin
                                                 + ". Nothing was saved." :
                                                 "Connection permission was not granted. Nothing was saved.",
            "redirect_not_allowed": "Redirects are not followed. Enter the final manifest or server address.",
            "redirect_origin_not_allowed":
            "An add-on requested another server. Review discovered connections, or add its trusted origin below before saving.",
            "network_error": "Could not connect. Check the address and that the server is running.",
            "request_timeout": "The server took too long to respond. Try again.",
            "operation_timeout": "The server took too long to respond. Try again.",
            "http_401": "The server rejected the credentials. Check the add-on configuration or server access settings.",
            "http_403": "The server denied access. Check the add-on configuration or server access settings.",
            "http_429": "The server is rate limiting requests. Wait a moment and try again.",
            "configuration_changed":
            "These settings changed while validation was running. Review the addresses and try again.",
            "credentials_required": "Enter the email and password of your Stremio account.",
            "wrong_credentials": "Stremio did not accept this email and password. Check them and try again.",
            "stremio_error": "Stremio could not complete this request. Try again later.",
            "sign_in_required": "Sign in to your Stremio account first.",
            "source_changed": "The sign-in was interrupted. Try again."
        }
        if (root.view !== "manual") {
            if (code === "http_401")
                return "Your Stremio session has ended. Sign in again when Spool asks, or remove and add this account."
            if (code === "origin_denied")
                return "Connection permission was not granted."
            if (code === "invalid_response")
                return "Stremio returned an unexpected response. Try again later."
            if (code === "network_error")
                return "Could not reach Stremio. Check your connection and try again."
        }
        const status = /^http_([1-5][0-9]{2})$/.exec(code)
        if (Object.prototype.hasOwnProperty.call(messages, code))
            return messages[code]
        return status ? "The server returned HTTP " + status[1] + ". Check its URL and access settings." :
                        "Could not validate these settings. Check the URLs and try again."
    }
    // Why an account add-on is not used; the provider reports a code, never the add-on's URL.
    function skipReason(code) {
        const reasons = {
            "local_files": "works only inside the Stremio app",
            "legacy_addon": "uses Stremio's old add-on protocol, which Spool does not support",
            "https_required": "uses plain HTTP, which Spool allows only on your local network",
            "invalid_url": "its address is not one Spool can use",
            "unsupported_addon_resources": "offers no catalogues, streams or subtitles Spool can use",
            "invalid_manifest": "its manifest is not compatible",
            "invalid_manifest_id": "its manifest has no usable ID",
            "invalid_manifest_name": "its manifest has no usable name",
            "invalid_manifest_types": "its manifest's content types cannot be read",
            "invalid_manifest_resources": "its manifest's resources cannot be read",
            "invalid_manifest_id_prefixes": "its manifest's ID prefixes cannot be read",
            "invalid_manifest_catalogs": "its manifest's catalogues cannot be read",
            "invalid_manifest_behavior_hints": "its manifest's behaviour hints cannot be read",
            "duplicate_addon": "installed twice",
            "addon_limit": "Spool uses at most 32 add-ons from an account",
            "unexpected_error": "Spool could not read it"
        }
        return Object.prototype.hasOwnProperty.call(reasons, code) ? reasons[code] : "cannot be used here"
    }
    function unique(values) {
        return values.filter((value, index) => values.indexOf(value) === index)
    }
    function grant(origins) {
        let chain = Promise.resolve()
        origins.forEach(origin => {
            chain = chain.then(() => root.provider.allowOrigin(origin))
        })
        return chain
    }
    function failed(code) {
        root.busy = false
        root.status = ""
        root.error = root.message(code)
    }
    // The password goes straight to the provider, which sends it only to Stremio; nothing returns it.
    function signIn() {
        if (root.busy)
            return
        root.busy = true
        root.error = ""
        root.status = "Signing in…"
        const credentials = {
            "email": emailField.text.trim(),
            "password": passwordField.text
        }
        root.provider.request("signIn", credentials).then(root.connectAccount).then(() => root.provider.request(
                                                                                              "finishSignIn", {})).then(
                    root.signedIn, code => {
                        if (code === "wrong_credentials")
                            passwordField.text = ""
                        root.failed(code)
                    })
    }
    // Hosts of the account's add-ons, then the catalogue hosts they redirect to: login grants ask nothing.
    function connectAccount(result) {
        root.status = "Connecting " + result.addons + (result.addons === 1 ? " add-on…" : " add-ons…")
        return root.grant(result.origins).then(() => root.provider.request("inspectAccount", {})).then(inspected
                                                                                                       => root.grant(
                                                                                                              inspected.origins))
    }
    function signedIn(result) {
        root.busy = false
        passwordField.text = ""
        root.provider.complete(result)
    }
    function showAccount(result) {
        root.account = result
        root.view = "account"
    }
    // A saved account's new hosts need the viewer's consent: Spool prompts once per host.
    function approveConnection(origin) {
        return root.provider.allowOrigin(origin).then(() => root.provider.request("approveOrigin", {
                                                                                      "origin": origin,
                                                                                      "purpose": "connection"
                                                                                  }))
    }
    function allowPending() {
        root.busy = true
        root.error = ""
        let chain = Promise.resolve()
        root.pendingOrigins.forEach(origin => {
            chain = chain.then(() => root.approveConnection(origin))
        })
        chain.then(() => root.provider.request("refreshAccount", {})).then(result => {
            root.busy = false
            root.showAccount(result)
        }, root.failed)
    }
    function storeServer(result) {
        const allowed = result.origin ? root.provider.allowOrigin(result.origin) : Promise.resolve()
        return allowed.then(() => root.provider.request("saveServer", {
                                                            "server": result.server
                                                        }))
    }
    function saveAccount() {
        if (accountServer.text.trim() === (root.account.server || "")) {
            root.provider.complete({})
            return
        }
        root.busy = true
        root.error = ""
        root.provider.request("validateServer", {
                                  "server": accountServer.text.trim()
                              }).then(root.storeServer).then(() => {
                                  root.busy = false
                                  root.provider.complete({})
                              }, root.failed)
    }
    function lines(text) {
        return text.split(/\n/).map(value => value.trim()).filter(value => value.length > 0)
    }
    function visibleOrigins() {
        const urls = lines(addons.text).concat(serverField.text ? [serverField.text] : []).concat(lines(images.text))
        const origins = urls.map(url => {
            const match = /^(https?):\/\/(\[[a-f0-9:]+\]|[a-z0-9.-]+)(?::([0-9]+))?(?=[/?#]|$)/i.exec(url)
            if (!match)
                return ""
            const scheme = match[1].toLowerCase()
            const port = Number(match[3])
            return scheme + "://" + match[2].toLowerCase() + (port && port !== (scheme === "https" ? 443 : 80) ? ":" + port :
                                                                                                                 "")
        }).filter(origin => origin.length > 0)
        return origins.filter((origin, index) => origins.indexOf(origin) === index)
    }
    function save() {
        busy = true
        error = ""
        deniedOrigin = ""
        const input = {
            "addons": lines(addons.text),
            "server": serverField.text.trim(),
            "imageOrigins": lines(images.text).concat(reviewOrigins)
        }
        root.provider.request("validateUrls", input).then(result => {
            const origins = result.addons.map(addon => addon.origin).concat(result.serverOrigin ? [result.serverOrigin] :
                                                                                                  []).concat(
                      result.imageOrigins)
            let chain = Promise.resolve()
            origins.filter((origin, index) => origins.indexOf(origin) === index).forEach(origin => {
                chain = chain.then(() => root.provider.allowOrigin(origin).catch(code => {
                    if (code === "origin_denied")
                        root.deniedOrigin = origin
                    throw code
                }))
            })
            return chain.then(() => {
                images.text = input.imageOrigins.join("\n")
                return root.provider.request("inspectConnections", input)
            }).then(inspected => {
                if (inspected.origins.length > 0) {
                    reviewOrigins = inspected.origins
                    reviewDescription = inspected.connections.map(connection => connection.addon + ": " + connection.origin
                                                                                + " (" + connection.purpose + ")").join(
                                "\n")
                    busy = false
                    return null
                }
                return root.provider.request("configure", input)
            })
        }).then(result => {
            if (!result)
                return
            busy = false
            root.provider.complete(root.provider.role === "login" ? result : {
                                                                        "configuration": result.configuration
                                                                    })
        }, code => {
            busy = false
            error = message(code)
        })
    }
    Component.onCompleted: {
        if (root.provider.role === "login")
            InputKeys.focus(emailField)
        if (root.provider.role === "settings") {
            busy = true
            root.provider.request("configuration", {}).then(result => {
                if (result.mode === "account") {
                    root.showAccount(result)
                    accountServer.text = result.server || ""
                    // Picks up add-ons installed or removed in Stremio since the account last refreshed.
                    root.provider.request("refreshAccount", {}).then(refreshed => {
                        busy = false
                        root.showAccount(refreshed)
                    }, code => {
                        busy = false
                        error = message(code)
                    })
                    return
                }
                root.view = "manual"
                addons.text = result.configuration.addons.map(addon => addon.url).join("\n")
                serverField.text = result.configuration.server || ""
                const serviceOrigins = result.configuration.addons.map(addon => addon.url.match(/^https?:\/\/[^/]+/)[0])
                if (serverField.text)
                    serviceOrigins.push(serverField.text.match(/^https?:\/\/[^/]+/)[0])
                images.text = result.configuration.approvedOrigins.filter(origin => serviceOrigins.indexOf(origin) < 0).join(
                            "\n")

                // Hosts add-ons redirected to since setup wait here: saving asks Spool to allow them.
                reviewOrigins = result.connections || []
                reviewDescription = reviewOrigins.map(origin => "An add-on redirected to " + origin).join("\n")

                busy = false
            }, code => {
                busy = false
                error = message(code)
            })
        }
    }
    ScrollView {
        id: signInView
        anchors.fill: parent
        contentWidth: availableWidth
        contentHeight: signInColumn.implicitHeight + Metrics.pageMarginPx * 2
        visible: root.view === "signIn"
        ColumnLayout {
            id: signInColumn
            x: (signInView.availableWidth - width) / 2
            y: Metrics.pageMarginPx
            width: Math.max(0, Math.min(signInView.availableWidth - Metrics.pageMarginPx * 2, Metrics.scaled(760)))
            spacing: Metrics.scaled(12)
            AppText {
                text: root.reconnecting ? "Sign in to Stremio again" : "Sign in to Stremio"
                font.pixelSize: Metrics.titleSizePx
                font.weight: Font.DemiBold
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Use the account you sign in with at web.stremio.com. Spool sets up your add-ons, library and watch progress from it. Your password goes only to Stremio and is not saved."
                wrapMode: Text.WordWrap
            }
            TextFieldRow {
                id: emailField
                Layout.fillWidth: true
                label: "Email"
                enabled: !root.busy
                inputMethodHints: Qt.ImhEmailCharactersOnly | Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText
                KeyNavigation.tab: passwordField
                KeyNavigation.backtab: urlsButton
                onAccepted: InputKeys.focus(passwordField)
            }
            TextFieldRow {
                id: passwordField
                Layout.fillWidth: true
                label: "Password"
                echoMode: TextInput.Password
                enabled: !root.busy
                inputMethodHints: Qt.ImhSensitiveData | Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText
                                  | Qt.ImhHiddenText
                KeyNavigation.tab: signInButton
                KeyNavigation.backtab: emailField
                onAccepted: root.signIn()
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Selecting a stream still asks before Spool connects to a new media host. Torrents need your own streaming server, which you can add in this account's settings."
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: root.error.length > 0
                text: root.error
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                visible: root.busy
                text: root.status
            }
            RowLayout {
                Layout.alignment: Qt.AlignRight
                ActionButton {
                    text: "Cancel"
                    kind: "flat"
                    onClicked: root.provider.close()
                }
                ActionButton {
                    id: signInButton
                    text: "Sign in"
                    enabled: !root.busy && emailField.text.trim().length > 0 && passwordField.text.length > 0
                    KeyNavigation.tab: urlsButton
                    KeyNavigation.backtab: passwordField
                    onClicked: root.signIn()
                }
            }
            ActionButton {
                id: urlsButton
                text: "Use add-on URLs instead"
                enabled: !root.busy
                KeyNavigation.tab: emailField
                KeyNavigation.backtab: signInButton
                onClicked: {
                    root.error = ""
                    root.view = "manual"
                    InputKeys.focus(addons)
                }
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Without an account, paste the manifest link of each add-on you trust."
                wrapMode: Text.WordWrap
            }
        }
    }
    ScrollView {
        id: accountView
        anchors.fill: parent
        contentWidth: availableWidth
        contentHeight: accountColumn.implicitHeight + Metrics.pageMarginPx * 2
        visible: root.view === "account"
        ColumnLayout {
            id: accountColumn
            x: (accountView.availableWidth - width) / 2
            y: Metrics.pageMarginPx
            width: Math.max(0, Math.min(accountView.availableWidth - Metrics.pageMarginPx * 2, Metrics.scaled(760)))
            spacing: Metrics.scaled(12)
            AppText {
                text: "Stremio account"
                font.pixelSize: Metrics.titleSizePx
                font.weight: Font.DemiBold
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Signed in as " + (root.account.email || "your Stremio account")
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Add-ons, their order and your library come from your Stremio account. Install, remove or reorder add-ons in Stremio: Spool picks up changes when it starts and when you open this page."
                wrapMode: Text.WordWrap
            }
            AppText {
                text: "Add-ons"
            }
            SecondaryText {
                Layout.fillWidth: true
                text: (root.account.addons || []).length > 0 ? (root.account.addons || []).map(addon => addon.name).join(
                                                                   "\n") : "No add-ons Spool can use yet."
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: (root.account.skippedAddons || []).length > 0
                text: "Not used by Spool:\n" + (root.account.skippedAddons || []).map(addon => addon.name + ": "
                                                                                               + root.skipReason(
                                                                                                   addon.reason)).join(
                          "\n")
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: root.pendingOrigins.length > 0
                text: "New in your account, waiting for permission to connect:\n" + (root.account.pending || []).map(
                          addon => addon.name + " (" + addon.origin + ")").concat(root.account.connections || []).join(
                          "\n") + "\nSpool asks once for each new host. Other hosts stay blocked."
                wrapMode: Text.WordWrap
            }
            ActionButton {
                text: root.pendingOrigins.length === 1 ? "Allow this connection" : "Allow these connections"
                visible: root.pendingOrigins.length > 0
                enabled: !root.busy
                onClicked: root.allowPending()
            }
            TextFieldRow {
                id: accountServer
                Layout.fillWidth: true
                label: "Streaming server (optional)"
                placeholderText: "http://localhost:11470"
                enabled: !root.busy
                inputMethodHints: Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText | Qt.ImhUrlCharactersOnly
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "HTTP streams play directly. Torrents require your external Stremio-compatible streaming server, which may connect to peers and trackers. On a TV or phone, localhost means that device, not your computer. Selecting a stream asks before connecting to a new media host."
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: root.error.length > 0
                text: root.error
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                visible: root.busy
                text: "Checking your Stremio account…"
            }
            RowLayout {
                Layout.alignment: Qt.AlignRight
                ActionButton {
                    text: "Cancel"
                    kind: "flat"
                    onClicked: root.provider.close()
                }
                ActionButton {
                    text: "Save"
                    enabled: !root.busy
                    onClicked: root.saveAccount()
                }
            }
        }
    }
    ScrollView {
        id: manualView
        anchors.fill: parent
        contentWidth: availableWidth
        contentHeight: manualColumn.implicitHeight + Metrics.pageMarginPx * 2
        visible: root.view === "manual"
        ColumnLayout {
            id: manualColumn
            x: (manualView.availableWidth - width) / 2
            y: Metrics.pageMarginPx
            width: Math.max(0, Math.min(manualView.availableWidth - Metrics.pageMarginPx * 2, Metrics.scaled(760)))
            spacing: Metrics.scaled(12)
            AppText {
                text: root.provider && root.provider.role === "settings" ? "Manage Stremio add-ons" :
                                                                           "Connect Stremio add-ons"
                font.pixelSize: Metrics.titleSizePx
                font.weight: Font.DemiBold
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Add trusted add-ons to browse and search their catalogues. No add-ons are installed by default, and Spool does not run a torrent engine."
                wrapMode: Text.WordWrap
            }
            ActionButton {
                text: "Sign in with a Stremio account instead"
                visible: root.provider && root.provider.role === "login"
                enabled: !root.busy
                onClicked: {
                    root.error = ""
                    root.view = "signIn"
                    InputKeys.focus(emailField)
                }
            }
            AppText {
                text: "Add-on manifest URLs — one per line"
            }
            TextArea {
                id: addons
                Layout.fillWidth: true
                Layout.preferredHeight: Metrics.scaled(130)
                placeholderText: "https://your-addon.example/manifest.json"
                enabled: !root.busy
                onTextChanged: root.reviewOrigins = []
                wrapMode: TextEdit.WrapAnywhere
                selectByMouse: true
                activeFocusOnTab: true
                Accessible.name: "Add-on manifest URLs"
                inputMethodHints: Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText | Qt.ImhSensitiveData
                color: Theme.textPrimary
                placeholderTextColor: Theme.textMuted
                selectionColor: Theme.accent
                selectedTextColor: Theme.accentText
                font.family: Typography.sans
                font.hintingPreference: Typography.sansHinting
                font.pixelSize: Metrics.bodySizePx
                renderType: Theme.normalTextRenderType
                padding: Metrics.scaled(14)
                KeyNavigation.priority: KeyNavigation.BeforeItem
                KeyNavigation.tab: serverField
                KeyNavigation.backtab: cancelButton
                background: Rectangle {
                    color: addons.activeFocus ? Theme.bgRaised : Theme.bgPanel
                    radius: Theme.radiusMedium
                    border.width: addons.activeFocus ? Theme.focusBorderWidth : 1
                    border.color: addons.activeFocus ? Theme.accent : Theme.border
                }
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Reorder lines to change priority; delete a line to remove an add-on. Existing native connection permissions stay until the account is removed. URLs may contain private configuration: do not share them."
                wrapMode: Text.WordWrap
            }
            TextFieldRow {
                id: serverField
                Layout.fillWidth: true
                label: "Streaming server (optional)"
                placeholderText: "http://localhost:11470"
                enabled: !root.busy
                onTextChanged: root.reviewOrigins = []
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "HTTP streams play directly. Torrents require your external Stremio-compatible streaming server, which may connect to peers and trackers. On a TV or phone, localhost means that device, not your computer."
                wrapMode: Text.WordWrap
            }
            AppText {
                text: "Additional trusted add-on/image/media origins — optional, one per line"
            }
            TextArea {
                id: images
                Layout.fillWidth: true
                Layout.preferredHeight: Metrics.scaled(85)
                placeholderText: "https://images.example.org"
                enabled: !root.busy
                onTextChanged: root.reviewOrigins = []
                wrapMode: TextEdit.WrapAnywhere
                selectByMouse: true
                activeFocusOnTab: true
                Accessible.name: "Additional trusted origins"
                inputMethodHints: Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText | Qt.ImhSensitiveData
                color: Theme.textPrimary
                placeholderTextColor: Theme.textMuted
                selectionColor: Theme.accent
                selectedTextColor: Theme.accentText
                font.family: Typography.sans
                font.hintingPreference: Typography.sansHinting
                font.pixelSize: Metrics.bodySizePx
                renderType: Theme.normalTextRenderType
                padding: Metrics.scaled(14)
                KeyNavigation.priority: KeyNavigation.BeforeItem
                KeyNavigation.tab: cancelButton
                KeyNavigation.backtab: serverField
                background: Rectangle {
                    color: images.activeFocus ? Theme.bgRaised : Theme.bgPanel
                    radius: Theme.radiusMedium
                    border.width: images.activeFocus ? Theme.focusBorderWidth : 1
                    border.color: images.activeFocus ? Theme.accent : Theme.border
                }
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Only approved origins can be contacted. Artwork from other hosts is omitted. Selecting a stream asks permission for its media host if needed. Approval covers this account's requests to that origin, not every website."
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                text: "Before continuing, allow this account to connect to these exact origins:\n"
                      + root.listedOrigins.join("\n")
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: root.reviewOrigins.length > 0
                text: "More connections needed\n" + root.reviewDescription
                      + "\nSpool has not connected to these new hosts. Allowing them exposes your IP address and what you browse to them. Other hosts stay blocked. Cancel keeps previous provider settings; any already-approved connection permissions remain until you remove this account."
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                Layout.fillWidth: true
                visible: root.error.length > 0
                text: root.error
                wrapMode: Text.WordWrap
            }
            SecondaryText {
                visible: root.busy
                text: "Granting connections and validating add-ons…"
            }
            RowLayout {
                Layout.alignment: Qt.AlignRight
                ActionButton {
                    id: cancelButton
                    text: "Cancel"
                    kind: "flat"
                    onClicked: root.provider.close()
                }
                ActionButton {
                    text: root.reviewOrigins.length > 0 ? "Allow these additional origins and save" :
                                                          "Allow listed origins and save"
                    enabled: !root.busy
                    onClicked: root.save()
                }
            }
        }
    }
}
