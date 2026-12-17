// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's MenuRow (qml/primitives/MenuRow.qml): only what the picker uses, with no behaviour.
// A test activates a row the way a tap or the accept key does, by emitting activated().
import QtQuick

Item {
    property string label: ""
    property string detail: ""
    property string iconName: ""
    property bool highlighted: false
    signal activated
    signal hovered
    implicitHeight: 10
}
