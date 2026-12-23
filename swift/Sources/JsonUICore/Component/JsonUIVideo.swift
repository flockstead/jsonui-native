extension JsonUIComponent {
    /// 動画（仕様 13 節）。再生はアプリに入れたプレーヤーが行い、どれを再生するかは画面ごとの ``JsonUIVideoPlayback`` が決める。
    ///
    /// 枠は `image` と同じく JSON だけで決める（``JsonUIImageFrame``）。再生できない間（読み込み前・失敗・プレーヤーが無い）は
    /// `poster` を出す。
    public struct Video: Sendable, Hashable {
        /// 動画の URL。`nil` なら再生しない（`poster` だけを出す）。
        public var url: String?
        /// 再生できるまで出す画像の URL。`nil` なら黒で塗る。
        public var poster: String?
        /// 画面に半分以上見えたら、音を出さずに自動で再生するか（同時に再生するのは画面の中の 1 本だけ）。
        public var autoplay: Bool
        /// 終わったら初めから繰り返すか。
        public var loop: Bool
        /// 音を消すか。省略時は ``autoplay`` と同じ（自動の再生で、ほかのアプリの音を止めないため）。
        public var muted: Bool
        /// OS の標準の再生の操作（再生・一時停止・シーク）を出すか。
        public var controls: Bool
        /// 枠への収め方（`image` と同じ）。
        public var contentMode: JsonUIContentMode
        /// 読み上げ用の説明。`nil` なら説明なし（JSON の空文字も `nil`）。
        public var alt: String?

        /// `muted` を `nil` にすると ``autoplay`` と同じにする。
        public init(
            url: String?, poster: String? = nil, autoplay: Bool = false, loop: Bool = false, muted: Bool? = nil, controls: Bool = true,
            contentMode: JsonUIContentMode = .fit, alt: String? = nil
        ) {
            self.url = url
            self.poster = poster
            self.autoplay = autoplay
            self.loop = loop
            self.muted = muted ?? autoplay
            self.controls = controls
            self.contentMode = contentMode
            self.alt = alt
        }
    }
}

extension PropReader {
    /// `video` の `props` を読む（仕様 13 節）。`url` の読み方は `image` と同じ（キーが無ければ報告、`null` は報告しない）。
    func video(location: String, report: JsonUIIssueReporter?) -> JsonUIComponent.Video {
        func url(_ key: String) -> String? {
            read(key, "a non-empty string") { value in value.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        }
        if props.exactValue(forKey: "url") == nil {
            report?(JsonUIIssue(.invalidProp, at: "\(location).url", "video needs a url"))
        }
        let autoplay = bool("autoplay") ?? false
        return JsonUIComponent.Video(
            url: url("url"),
            poster: url("poster"),
            autoplay: autoplay,
            loop: bool("loop") ?? false,
            muted: bool("muted") ?? autoplay,
            controls: bool("controls") ?? true,
            contentMode: choice("contentMode", JsonUIContentMode.allCases) ?? .fit,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}

/// 画面の中で、どの動画を再生するか（仕様 13 節「動画の再生」）。同時に再生するのは 1 本だけ。
///
/// レンダラは、動画ごとに画面の中で一意な `id` を付け、見え方・利用者の操作・終わり・画面の表と裏を ``Event`` で渡し、
/// ``next(_:)`` が返した ``playing`` の動画だけを再生する（ほかは一時停止）。判定は純粋な遷移で、表は
/// `schema/samples/video/playback.json`。
///
/// - `id` は正規化せず、コードポイントの並びで比べる（NFC の「が」と NFD の「か + U+3099」は別の動画）。
/// - 自動の再生: `autoplay` の動画のうち、見えている割合が ``visibleThreshold`` 以上のものから 1 本選ぶ（割合の大きい順、
///   同じなら上・書き始め側・`id` のコードポイントの順）。選んだ動画が利用者に止められていれば、何も再生しない。
/// - 自動で再生している動画は、割合が ``visibleThreshold`` を下回るまで替えない（ほかがもっと見えても替えない）。
///   利用者が再生した動画は、全く見えなくなる（割合 0）まで止めない。
/// - 利用者が止めた・最後まで再生した（`loop` でない）動画と、利用者が別の動画を再生して止めた動画は、割合が
///   ``visibleThreshold`` を下回るまで自動では再生しない。
/// - 画面が裏に回る（アプリが裏に回る・別の画面が上に乗る）と何も再生せず、表に戻ると自動の再生だけを選び直す。
public struct JsonUIVideoPlayback: Sendable, Hashable {
    /// 自動で再生する、見えている割合（動画の枠の面積のうち、画面に見えている面積の割合）の下限。この値ちょうどは再生する。
    public static let visibleThreshold: Double = 0.5
    /// 見えなくなっても準備しておく動画の数（``prepared``）。
    public static let retainedLimit = 2

    /// レンダラが渡す出来事。
    public enum Event: Sendable, Hashable {
        /// 動画の見え方が変わった。`fraction` は見えている割合（0〜1。外の値は収める。数でなければ 0）、`top`・`leading` は
        /// 画面の中の枠の上端・書き始め側の端（pt / dp。同じ割合の動画の順を決める）。`autoplay` はその動画の `props.autoplay`。
        case visible(id: String, fraction: Double, top: Double, leading: Double, autoplay: Bool)
        /// 利用者が再生の操作で再生した。
        case play(id: String)
        /// 利用者が再生の操作で止めた。
        case pause(id: String)
        /// 最後まで再生した（`loop` の動画は渡さない）。
        case ended(id: String)
        /// 再生できなかった（プロバイダが失敗を知らせた）。描かなくなるまで、自動でも利用者の操作でも再生しない。
        case failed(id: String)
        /// 動画が画面から外れた（描かなくなった）。
        case removed(id: String)
        /// 画面が表に出た（`true`）・裏に回った（`false`）。
        case active(Bool)
        /// 同じコマに届いた出来事のまとめ（ふつうは画面に出た・動いた動画の ``visible(id:fraction:top:leading:autoplay:)``）。中の出来事を
        /// 順に受け、自動の再生はまとめの終わりに 1 度だけ選ぶ。同時に現れた動画のうち、届いた順ではなく仕様の順（割合の大きい順、
        /// 同じなら上から）で選ぶため。空なら何もしない。
        case batch([Event])
    }

    /// 窓の座標の四角（pt / dp）。
    public struct Rect: Sendable, Hashable {
        public var x: Double
        public var y: Double
        public var width: Double
        public var height: Double

        public init(x: Double, y: Double, width: Double, height: Double) {
            self.x = x
            self.y = y
            self.width = width
            self.height = height
        }
    }

    /// 動画の枠 `frame` と窓 `window`（同じ座標）から、見え方の出来事を作る（表は `schema/samples/video/visibility.json`）。
    /// 割合は枠のうち窓に入っている面積の割合（面積が 0 以下、または数でない・無限大の値があれば 0）。`top` は窓の上端から、`leading` は書き始め側の
    /// 端から（`rightToLeft` なら窓の右端から枠の右端まで）。
    public static func visible(id: String, frame: Rect, window: Rect, rightToLeft: Bool, autoplay: Bool) -> Event {
        let area = frame.width * frame.height
        let shownWidth = max(0, min(frame.x + frame.width, window.x + window.width) - max(frame.x, window.x))
        let shownHeight = max(0, min(frame.y + frame.height, window.y + window.height) - max(frame.y, window.y))
        // 数でない値があれば 0（min・max の NaN の扱いは Swift と Kotlin で違うので、先に外す）。
        let finite = [frame.x, frame.y, frame.width, frame.height, window.x, window.y, window.width, window.height].allSatisfy(\.isFinite)
        let fraction = finite && area > 0 ? min(1, shownWidth * shownHeight / area) : 0
        let leading = rightToLeft ? (window.x + window.width) - (frame.x + frame.width) : frame.x - window.x
        return .visible(id: id, fraction: fraction, top: frame.y - window.y, leading: leading, autoplay: autoplay)
    }

    /// 再生する動画の `id`。`nil` なら何も再生しない。
    public var playing: String? { playingKey.map { Self.string($0) } }
    /// ``playing`` を利用者が再生したか（`false` なら自動の再生。何も再生していなければ `false`）。
    public private(set) var startedByUser: Bool = false
    /// 画面が表に出ているか。
    public private(set) var isActive: Bool = true
    /// `id` はコードポイントの並びで持つ（`String` の `==` は正規等価で比べるため）。
    private typealias Key = [Unicode.Scalar]
    private var playingKey: Key?
    /// 自動では再生しない動画（利用者が止めた・最後まで再生した・別の動画に替えられた）。
    private var held: Set<Key> = []
    /// 再生できなかった動画（描かなくなるまで候補にしない）。
    private var failed: Set<Key> = []
    private var entries: [Key: Entry] = [:]
    /// 見えなくなっても準備しておく動画（見えなくなった順。古いものから手放す）。
    private var retained: [Key] = []

    /// 準備（取得・デコーダの用意）してよい動画の `id`（`id` のコードポイントの順）。少しでも見えている（割合が 0 より大きい）動画と、
    /// 再生している動画と、見えなくなった動画のうち新しく見えなくなった ``retainedLimit`` 本まで。再生できなかった動画は入れない。
    /// ここに無い動画は、プロバイダが読み込みを始めず、読み込んだものは手放す（仕様 13 節「動画の再生」。#618）。
    public var prepared: [String] {
        var keys = Set(entries.filter { $0.value.fraction > 0 }.keys).union(retained)
        if let playingKey { keys.insert(playingKey) }
        return keys.subtracting(failed).sorted { $0.lexicographicallyPrecedes($1) }.map { Self.string($0) }
    }

    /// `id` の動画を準備してよいか（``prepared`` に入っているか）。
    public func isPrepared(_ id: String) -> Bool {
        let key = Key(id.unicodeScalars)
        guard !failed.contains(key) else { return false }
        return playingKey == key || (entries[key]?.fraction ?? 0) > 0 || retained.contains(key)
    }

    private struct Entry: Sendable, Hashable {
        var fraction: Double
        var top: Double
        var leading: Double
        var autoplay: Bool
    }

    public init() {}

    /// 出来事を 1 つ受けた後の状態を返します。
    public func next(_ event: Event) -> JsonUIVideoPlayback {
        var s = applied(event)
        s.pickAutoplay()
        return s
    }

    /// 出来事を受けた後の状態（自動の再生はまだ選ばない）。
    private func applied(_ event: Event) -> JsonUIVideoPlayback {
        var s = self
        switch event {
        case let .batch(events):
            return events.reduce(s) { $0.applied($1) }
        case let .visible(name, fraction, top, leading, autoplay):
            let id = Key(name.unicodeScalars)
            let f = fraction.isFinite ? min(max(fraction, 0), 1) : 0
            let wasShown = (s.entries[id]?.fraction ?? 0) > 0
            if f > 0 {
                s.retained.removeAll { $0 == id }
            } else if wasShown, !s.failed.contains(id) {
                s.retained.removeAll { $0 == id }
                s.retained.append(id)
                if s.retained.count > Self.retainedLimit { s.retained.removeFirst(s.retained.count - Self.retainedLimit) }
            }
            s.entries[id] = Entry(fraction: f, top: top.isFinite ? top : 0, leading: leading.isFinite ? leading : 0, autoplay: autoplay)
            if f < Self.visibleThreshold { s.held.remove(id) }
            if s.playingKey == id, s.startedByUser ? f <= 0 : f < Self.visibleThreshold { s.stop() }
        case let .play(name):
            let id = Key(name.unicodeScalars)
            guard s.isActive, !s.failed.contains(id) else { return s }
            if let current = s.playingKey, current != id { s.held.insert(current) }
            s.held.remove(id)
            s.playingKey = id
            s.startedByUser = true
        case let .pause(name), let .ended(name):
            let id = Key(name.unicodeScalars)
            guard s.playingKey == id else { return s }
            s.stop()
            s.held.insert(id)
        case let .failed(name):
            let id = Key(name.unicodeScalars)
            s.failed.insert(id)
            s.retained.removeAll { $0 == id }
            if s.playingKey == id { s.stop() }
        case let .removed(name):
            let id = Key(name.unicodeScalars)
            s.entries[id] = nil
            s.held.remove(id)
            s.failed.remove(id)
            s.retained.removeAll { $0 == id }
            if s.playingKey == id { s.stop() }
        case let .active(active):
            s.isActive = active
            if !active { s.stop() }
        }
        return s
    }

    private mutating func stop() {
        playingKey = nil
        startedByUser = false
    }

    private static func string(_ key: Key) -> String {
        var view = String.UnicodeScalarView()
        view.append(contentsOf: key)
        return String(view)
    }

    /// 何も再生していなければ、自動で再生する動画を選ぶ。
    private mutating func pickAutoplay() {
        guard isActive, playingKey == nil else { return }
        var best: (id: Key, entry: Entry)?
        for (id, entry) in entries where entry.autoplay && entry.fraction >= Self.visibleThreshold && !failed.contains(id) {
            guard let b = best else {
                best = (id, entry)
                continue
            }
            if Self.precedes(id, entry, b.id, b.entry) { best = (id, entry) }
        }
        guard let best, !held.contains(best.id) else { return }
        playingKey = best.id
        startedByUser = false
    }

    /// 自動の再生で `a` を `b` より先に選ぶか（割合の大きい順、上・書き始め側・`id` のコードポイントの順）。
    private static func precedes(_ aId: Key, _ a: Entry, _ bId: Key, _ b: Entry) -> Bool {
        if a.fraction != b.fraction { return a.fraction > b.fraction }
        if a.top != b.top { return a.top < b.top }
        if a.leading != b.leading { return a.leading < b.leading }
        return aId.lexicographicallyPrecedes(bId)
    }
}
