@_exported import SduiNativeCore

/// sdui-json-native: JSON から SwiftUI のビューを構築する SDUI ライブラリ。
///
/// 値・式・Store・画面ドキュメントは `SduiNativeCore` にあり、このモジュールから再公開しています。
/// 描画のエントリポイントは `SduiView`。アプリの設定は View のモディファイア（`sduiActionHandler`・
/// `sduiIssueReporter`・`sduiFunctions`・`sduiTheme`・`sduiImageProvider`・`sduiAsyncPlaceholder`）で渡します。
public enum SduiNative {
    /// ライブラリのバージョン。Kotlin 側 (`SduiNative.VERSION`) と揃えて管理します。
    public static let version = "0.3.0"
}
