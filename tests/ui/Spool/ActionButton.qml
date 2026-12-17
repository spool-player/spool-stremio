// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's ActionButton (qml/primitives/ActionButton.qml): only what the picker uses, with no behaviour.
// A test presses it by emitting clicked() when it is visible and enabled, as the real button's tap does.
import QtQuick

Item {
    property string kind: "secondary"
    property string text: ""
    signal clicked
}
