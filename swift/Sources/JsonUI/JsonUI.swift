@_exported import JsonUICore

/// JsonUI: JSON から SwiftUI のビューを構築する SDUI ライブラリ。
///
/// 値・式・Store・画面ドキュメントは `JsonUICore` にあり、このモジュールから再公開しています。
/// 描画のエントリポイントは `JsonUIView`。アプリの設定は View のモディファイア（`jsonUIActionHandler`・
/// `jsonUIIssueReporter`・`jsonUIFunctions`・`jsonUITheme`・`jsonUIImageProvider`・`jsonUIAsyncPlaceholder`）で渡します。
public enum JsonUI {
    /// ライブラリのバージョン。Kotlin 側 (`JsonUI.VERSION`) と揃えて管理します。
    public static let version = "0.1.0"
}
