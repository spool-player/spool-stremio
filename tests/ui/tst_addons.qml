// SPDX-License-Identifier: 0BSD
// The page that connects Stremio, without the QtQuick.Controls module: Spool's desktop packages leave out the
// style it loads there. Spool's own components are stand-ins (tests/ui/Spool).
import QtQuick
import QtTest
import "../../ui"

Item {
    id: window
    width: 800
    height: 600

    Component {
        id: providerComponent
        QtObject {
            property string role: "login"
            property var arguments: ({})
            property var asked: []
            function request(operation, args) {
                asked = asked.concat([
                                         {
                                             "operation": operation,
                                             "args": args
                                         }
                                     ])
                return new Promise(() => {})
            }
        }
    }
    Component {
        id: page
        Addons {
            anchors.fill: parent
        }
    }

    TestCase {
        name: "Addons"
        when: windowShown

        function find(item, matches) {
            if (matches(item))
                return item
            for (const child of item.children) {
                const found = find(child, matches)
                if (found)
                    return found
            }
            return null
        }
        function button(screen, text) {
            return find(screen, item => item.kind !== undefined && item.text === text)
        }
        function type(text) {
            for (const key of text)
                keyClick(key)
        }

        function test_addon_links_typed_on_two_lines_are_sent() {
            const provider = createTemporaryObject(providerComponent, window)
            const screen = createTemporaryObject(page, window, {
                                                     "provider": provider
                                                 })
            verify(screen)
            button(screen, "Use add-on URLs instead").clicked()
            const links = find(screen, item => item.placeholderText === "https://your-addon.example/manifest.json")
            const hint = find(links, item => item !== links && item.text === links.placeholderText)
            verify(hint.visible)
            links.forceActiveFocus()
            type("https://one.example/manifest.json")
            keyClick(Qt.Key_Return)
            type("https://two.example/manifest.json")
            verify(!hint.visible)
            button(screen, "Allow listed origins and save").clicked()
            compare(provider.asked[0].operation, "validateUrls")
            compare(provider.asked[0].args.addons, ["https://one.example/manifest.json", "https://two.example/manifest.json"])
        }

        function test_direction_keys_leave_the_links_at_their_ends() {
            const screen = createTemporaryObject(page, window, {
                                                     "provider": createTemporaryObject(providerComponent, window)
                                                 })
            screen.view = "manual"
            const links = find(screen, item => item.placeholderText === "https://your-addon.example/manifest.json")
            links.text = "https://one.example/manifest.json\nhttps://two.example/manifest.json"
            links.forceActiveFocus()
            links.cursorPosition = 0
            verify(screen.routeKey(Qt.Key_Up, "press", false))
            verify(!screen.routeKey(Qt.Key_Down, "press", false))
            links.cursorPosition = links.length
            verify(screen.routeKey(Qt.Key_Down, "press", false))
            verify(!screen.routeKey(Qt.Key_Up, "press", false))
        }
    }
}
