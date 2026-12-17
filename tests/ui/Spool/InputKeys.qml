// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's InputKeys singleton (qml/primitives/InputKeys.qml): only what the picker uses.
// The real focus() moves focus only while the keyboard is in use, so doing nothing matches a touch viewer.
pragma Singleton
import QtQuick

QtObject {
    function focus(item) {
    }
}
