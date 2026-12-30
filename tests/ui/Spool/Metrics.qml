// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's Metrics singleton (qml/theme/Metrics.qml): only what the pages use.
pragma Singleton
import QtQuick

QtObject {
    readonly property int pageMarginPx: 24
    readonly property int titleSizePx: 34
    readonly property int bodySizePx: 20
    function scaled(value) {
        return value
    }
}
