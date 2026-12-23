#if canImport(SwiftUI)
import Foundation
import JsonUICore

/// 画面のデータソースが呼ぶ、アプリの fetcher・文言の表・報告先。描くたびに今のものに差し替える（仕様 11 節）。
///
/// データソースは画面（`JsonUIScreenModel`）と同じだけ生き、作ったときの値を持ち続ける。この箱を通すと、
/// 後から環境で渡し直したもの（言語を切り替えた文言の表など）を、次の取得から使う。どのスレッドからも触れる。
final class JsonUICurrentServices: @unchecked Sendable {
    // 不変条件: 下の 3 つは `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var currentFetcher: (any JsonUIDataFetcher)?
    private var currentStrings = JsonUIStrings()
    private var currentReport: JsonUIIssueReporter?

    func update(fetcher: (any JsonUIDataFetcher)?, strings: JsonUIStrings, report: JsonUIIssueReporter?) {
        lock.lock()
        defer { lock.unlock() }
        currentFetcher = fetcher
        currentStrings = strings
        currentReport = report
    }

    var fetcher: (any JsonUIDataFetcher)? {
        lock.lock()
        defer { lock.unlock() }
        return currentFetcher
    }

    var report: JsonUIIssueReporter? {
        lock.lock()
        defer { lock.unlock() }
        return currentReport
    }

    /// 今の文言の表を引く表。
    var strings: JsonUIStrings {
        JsonUIStrings { [self] key in
            lock.lock()
            let strings = currentStrings
            lock.unlock()
            return strings.string(for: key)
        }
    }

    /// 今の報告先に、次のメインキューの順番で流す報告先（データソースは描画の中で作るので、その場では呼ばない。
    /// Compose と同じ順番にそろえる）。
    var forwardingReport: JsonUIIssueReporter {
        { [self] issue in
            DispatchQueue.main.async { self.report?(issue) }
        }
    }
}
#endif
