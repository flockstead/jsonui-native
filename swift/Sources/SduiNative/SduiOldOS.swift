#if canImport(SwiftUI)
import Foundation

/// 古い OS 向けの分岐（`if #available(…)` の `else`）を、新しい OS のシミュレータで通すための切り替え。
/// CI のシミュレータは最新の iOS だけなので、`#available` で分けただけでは、古い側のコードが 1 度もテストされない。
enum SduiOldOS {
    /// 開発のビルドで環境変数 `SDUI_OLD_OS_PATHS=1`（`scripts/ci-ios-device.sh` が渡す）のとき真。本番のビルドではいつも偽。
    static let forced: Bool = {
        #if DEBUG
        return ProcessInfo.processInfo.environment["SDUI_OLD_OS_PATHS"] == "1"
        #else
        return false
        #endif
    }()
}
#endif
