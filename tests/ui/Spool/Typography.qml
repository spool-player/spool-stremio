// SPDX-License-Identifier: 0BSD
// Stand-in for Spool's Typography singleton (qml/theme/Typography.qml): only what the add-ons page uses.
pragma Singleton
import QtQuick

QtObject {
    readonly property string sans: "sans"
    readonly property int sansHinting: Font.PreferDefaultHinting
}
