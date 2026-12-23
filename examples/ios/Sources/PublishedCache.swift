import Foundation
import SduiNative

/// 配信から取ったバイト列を端末に保存しておく、見本の小さなキャッシュ（取得と保存はアプリのコード。ライブラリは HTTP を叩かない。
/// Android のサンプルの `PublishedCache` と同じ考え方）。
///
/// - 開くときは保存した版をすぐに出し、裏で取り直して、中身が変わっていたら差し替える。
/// - 保存先はアプリの Caches（OS が空きの少ないときに消してよい場所）。読めない・書けないときはログに出して、無いものとして続ける。
/// - 書き込みは `.atomic`（途中で落ちても壊れた JSON を残さない）。
enum PublishedCache {
    /// 保存した版（無ければ `nil`）。ファイルの読み込みはメインアクターの外で行う。
    static func cached(_ path: String) async -> Data? {
        await Task.detached(priority: .userInitiated) { read(path) }.value
    }

    /// 配信から取り直して保存する。
    static func fetch(_ path: String) async throws -> Data {
        let data = try await fetchPublished(path)
        await Task.detached(priority: .utility) { write(path, data) }.value
        return data
    }

    /// 保存した版を消す（まだ公開していないテーマなど、配信に無くなったもの）。
    static func remove(_ path: String) async {
        await Task.detached(priority: .utility) {
            guard let file = file(path) else { return }
            try? FileManager.default.removeItem(at: file)
        }.value
    }

    /// 配信の経路から保存先のファイル（`screens/<名前>` → `published/screens_<名前>.json`）。画面名は英数字・`_`・`-` だけなので、
    /// `/` を `_` に変えれば 1 つのファイル名になる。
    private static func file(_ path: String) -> URL? {
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
        return caches.appendingPathComponent("published", isDirectory: true)
            .appendingPathComponent(path.replacingOccurrences(of: "/", with: "_") + ".json")
    }

    private static func read(_ path: String) -> Data? {
        guard let file = file(path), FileManager.default.fileExists(atPath: file.path) else { return nil }
        do {
            return try Data(contentsOf: file)
        } catch {
            print("SduiNative: cannot read cache \(path):", error)
            return nil
        }
    }

    private static func write(_ path: String, _ data: Data) {
        guard let file = file(path) else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
        } catch {
            print("SduiNative: cannot write cache \(path):", error)
        }
    }
}

/// 画面の JSON を読む（メインアクターの外で。大きな画面ではパースに時間がかかり、メインで読むと画面が止まる）。
/// 部品の束（``PublishedComponents``）の部品も使える。
func parsePublishedDocument(_ data: Data) async throws -> SduiDocument {
    let t0 = CFAbsoluteTimeGetCurrent()
    let library = await PublishedComponents.shared.library()
    let t1 = CFAbsoluteTimeGetCurrent()
    let document = try await Task.detached(priority: .userInitiated) { try SduiDocument.parse(data, componentLibrary: library) }.value
    let t2 = CFAbsoluteTimeGetCurrent()
    if MeasureMode.isOn { await MeasureMode.noteParse(library: (t1 - t0) * 1000, parse: (t2 - t1) * 1000) }
    return document
}

/// テーマの JSON を読む（メインアクターの外で）。JSON として不正なら `nil`（ほかの問題はログに出して、読めた分を使う）。
func parsePublishedTheme(_ data: Data) async -> SduiTheme? {
    await Task.detached(priority: .userInitiated) {
        do {
            return SduiTheme.parse(try JsonValue.parse(data), report: { print("SduiNative:", $0) })
        } catch {
            print("SduiNative: theme is not JSON:", error)
            return nil
        }
    }.value
}
