// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's Theme singleton (qml/theme/Theme.qml): only what the add-ons page uses.
pragma Singleton
import QtQuick

QtObject {
    readonly property color textPrimary: "white"
    readonly property color textMuted: "gray"
    readonly property color accent: "blue"
    readonly property color accentText: "white"
    readonly property color bgRaised: "black"
    readonly property color bgPanel: "black"
    readonly property color border: "gray"
    readonly property int radiusMedium: 4
    readonly property int focusBorderWidth: 2
    readonly property int normalTextRenderType: Text.QtRendering
}
