import Combine

/// アプリが持っていて、画面とタブの式の `env` に入れる数（Android の `AppCounts` と同じ）。画面をまたぐ値なので、画面の JSON ではなく
/// アプリが持つ。本物のアプリでは、カートの点数・未読の件数などをサーバの答えからここに入れる。
struct AppCounts: Equatable {
    /// カートの点数（`env.cartCount`。タブのバッジと、カートの画面の `reloadOn`）。
    var cartCount: Int32 = 0
}

/// アプリに 1 つの、今の数。変わったら、読んでいる画面とタブを描き直す。
@MainActor
final class AppCountsModel: ObservableObject {
    static let shared = AppCountsModel()
    @Published var counts = AppCounts()
}
