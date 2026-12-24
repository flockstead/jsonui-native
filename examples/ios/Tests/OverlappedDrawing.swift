import SduiNative
import UIKit
import XCTest

/// 画面が落ち着くのを待つ長さ（秒）。
let settleTimeout: TimeInterval = 20

/// 1 回の描画が終わらなかった理由（作り直して撮り直す。最後の回だけテストを落とす）。
struct RenderFailure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

/// 見本の画面を新しい窓に開いたもの。撮る画面が最初の画面でなければ、``open()`` で開くまで最初の画面が出ている。
@MainActor
final class OpenedSample {
    let sample: SampleCase
    let window: UIWindow
    let issues: IssueLog
    let navigator: NavigatorHolder
    let recorders: LayoutRecorders
    /// 最初の画面から開くときの開き方（撮るのが最初の画面なら nil）。
    let presentation: SduiPresentation?

    init(
        sample: SampleCase, window: UIWindow, issues: IssueLog, navigator: NavigatorHolder, recorders: LayoutRecorders,
        presentation: SduiPresentation?
    ) {
        self.sample = sample
        self.window = window
        self.issues = issues
        self.navigator = navigator
        self.recorders = recorders
        self.presentation = presentation
    }

    /// 撮る画面のノードが 1 つも置かれていなければ投げる。何も描かれない画面は絵が変わらず、検査も見るものが無いので、そのまま通ってしまう。
    func requireNodes() throws {
        if recorder.frames.isEmpty { throw RenderFailure("\(sample): 撮る画面のノードが 1 つも置かれていない") }
    }

    /// 撮る画面のノードの配置の記録。
    var recorder: SduiLayoutRecorder { recorders.recorder(for: sample.screen) }

    /// 最初の画面から、撮る画面を開く。
    func open() throws {
        guard let presentation else { return }
        guard let opener = navigator.value else {
            throw RenderFailure("\(sample): 最初の画面が描かれていない")
        }
        // 移る動きは前にある（key の）窓に付くので、何枚か重ねて描いているときも、この窓を前にしてから開く。
        window.makeKey()
        guard opener.navigate(sample.screen, presentation: presentation) else {
            throw RenderFailure("\(sample): 開けない")
        }
    }

    func close() {
        window.isHidden = true
        window.rootViewController = nil
    }
}

/// 何枚かの画面を別々の窓に重ねて描き、落ち着くのを待つ時間を重ねる（1 回の描画の 7 割は、絵が変わらないのを見張る待ちだった）。
///
/// 落ち着いたと見る決まりは、1 枚ずつ描くとき（``SampleScreenshotTests`` の `settle`）と同じ：0.3 秒あけた 2 枚か、0.15 秒おきの
/// 続けた 3 枚が同じ絵になるまで待つ。違いは 2 つで、どちらも厳しい側にする。
/// - 待った長さを時計でなく「run loop を回した回数」で数える。ほかの窓を組み立てる間に時計だけが進み、この窓が描き進まないまま同じ絵が
///   2 枚撮れて、描きかけを落ち着いたと見ないように。
/// - OS のガラスのバーの上も緩めない（緩めないと落ち着かない画面は、1 枚ずつ描く方に回す）。
///
/// 検査で何か見つかった・描けなかった画面は、ここでは落とさず返す。呼ぶ側が、これまでと同じ描き方で 1 枚ずつ描き直して決める
/// （ここで通るのは、落ち着いた絵で検査が全部通った画面だけ）。
@MainActor
enum OverlappedDrawing {
    /// 同時に開く窓の数。1 なら重ねない。`SDUI_SCREENSHOT_OVERLAP` で変える（重ねる前との比べ・調べるとき）。
    static let width = ProcessInfo.processInfo.environment["SDUI_SCREENSHOT_OVERLAP"].flatMap(Int.init).map { max(1, $0) } ?? 3

    /// 1 回に run loop を回す長さ（秒）。
    static let slice: TimeInterval = 0.05

    /// ここで待っても落ち着かない画面は、1 枚ずつ描く方に回す（秒）。
    static let patience: TimeInterval = 8

    /// `samples` を重ねて描き、`check`（落ち着いた窓と、その絵を読んで、見つけたものを返す）が何も見つけなかった画面を `passed` に渡す。
    /// 通らなかった画面を返す。`linger` は、落ち着いてから検査までさらに待つ長さ（秒）。
    static func run(
        _ samples: [SampleCase], linger: TimeInterval = 0, open: (SampleCase) throws -> OpenedSample,
        check: (OpenedSample, ScreenshotFile.Pixels) -> [String], passed: (SampleCase) -> Void
    ) throws -> [SampleCase] {
        guard width > 1, !samples.isEmpty else { return samples }
        // 画面を積む・シートを出す OS の動きは省かない。省くと、まれに積んだ画面が描かれないまま止まった。動きの間の待ちも重なる。
        cost = Cost()
        let started = Date()
        defer { cost.note(samples.count, seconds: Date().timeIntervalSince(started)) }
        var waiting = samples[...]
        var active: [Drawing] = []
        var rest: [SampleCase] = []
        defer { for drawing in active { drawing.opened.close() } }
        while !waiting.isEmpty || !active.isEmpty {
            // 1 巡に開く窓は 1 つ（組み立ては重いので、続けて開くとほかの窓の見張りが空く）。
            if active.count < width, let sample = waiting.popFirst() {
                try autoreleasepool { active.append(Drawing(try open(sample), linger: linger)) }
            }
            let turned = Date()
            autoreleasepool { RunLoop.main.run(until: turned.addingTimeInterval(slice)) }
            cost.drawing += max(0, Date().timeIntervalSince(turned) - slice)
            cost.turns += 1
            var remaining: [Drawing] = []
            for drawing in active {
                // 1 枚ごとに autorelease の池で包む（窓を溜めない。``SampleScreenshotTests`` の `capture`）。
                let finished = autoreleasepool { () -> Bool in
                    let sample = drawing.opened.sample
                    switch drawing.step() {
                    case .waiting:
                        return false
                    case let .settled(pixels):
                        let found = check(drawing.opened, pixels) + drawing.opened.issues.all
                        if found.isEmpty {
                            passed(sample)
                        } else {
                            rest.append(sample)
                            note(sample, found.joined(separator: "、"))
                        }
                    case let .failed(message):
                        rest.append(sample)
                        note(sample, message)
                    }
                    drawing.opened.close()
                    return true
                }
                if !finished { remaining.append(drawing) }
            }
            active = remaining
            // 閉じた窓が前にあったときは、残った窓を前にする（アプリの窓が前になると、その大きさで appear を判定してしまう）。
            if let last = active.last, !active.contains(where: { $0.opened.window.isKeyWindow }) { last.opened.window.makeKey() }
        }
        return rest
    }

    /// 1 枚ずつ描き直す画面と理由（`scripts/ci-ios-screenshots.sh` が数をログに出す。揺れが増えたら気づけるように）。
    private static func note(_ sample: SampleCase, _ reason: String) {
        ScreenshotFile.appendNote("redrawn.txt", "\(sample.app)/\(sample): \(reason.prefix(300))")
    }

    /// 重ねて描いた 1 回分の時間の内訳（どこに時間がかかるかを CI のログで見る）。
    private static var cost = Cost()

    private struct Cost {
        var turns = 0
        var shots = 0
        /// ``slice`` を超えて run loop が戻らなかった分（画面を組んで描いていた時間）。
        var drawing: TimeInterval = 0
        /// 窓を撮って画素に直した時間。
        var capturing: TimeInterval = 0

        @MainActor func note(_ samples: Int, seconds: TimeInterval) {
            ScreenshotFile.appendNote("overlapped.txt", String(
                format: "%d 枚 %.0f 秒（待つ %.0f・描く %.0f・撮る %.0f 秒 %d 回）", samples, seconds, Double(turns) * slice, drawing, capturing, shots
            ))
        }
    }

    /// 描いている途中の 1 枚。
    @MainActor
    private final class Drawing {
        enum Step {
            case waiting
            case settled(ScreenshotFile.Pixels)
            case failed(String)
        }

        private enum Phase {
            /// 最初の画面が描かれて、開く係ができるのを待つ。
            case opening
            /// 撮る画面のノードが 1 つでも置かれるのを待つ。
            case placing
            case settling
            case lingering(ScreenshotFile.Pixels, turns: Int)

            var unfinished: String {
                switch self {
                case .opening: "最初の画面が描かれない"
                case .placing: "撮る画面が描かれない"
                case .settling, .lingering: "落ち着かない"
                }
            }
        }

        let opened: OpenedSample
        private let linger: Int
        private let deadline = Date().addingTimeInterval(patience)
        private var phase: Phase
        private var watch = SettleWatch<ScreenshotFile.Pixels>()

        init(_ opened: OpenedSample, linger: TimeInterval) {
            self.opened = opened
            self.linger = Int((linger / slice).rounded(.up))
            phase = opened.presentation == nil ? .placing : .opening
        }

        /// run loop を 1 回（``slice``）回した後に呼ぶ。
        func step() -> Step {
            if Date() > deadline { return .failed("\(Int(patience)) 秒たっても\(phase.unfinished)") }
            switch phase {
            case .opening:
                guard opened.navigator.value != nil else { return .waiting }
                do { try opened.open() } catch { return .failed((error as? RenderFailure)?.message ?? "\(error)") }
                phase = .placing
            case .placing:
                if !opened.recorder.frames.isEmpty { phase = .settling }
            case .settling:
                guard watch.turn() else { return .waiting }
                let before = Date()
                let shot = ScreenshotFile.pixels(ScreenshotFile.capture(opened.window))
                cost.capturing += Date().timeIntervalSince(before)
                cost.shots += 1
                guard let pixels = shot else { return .failed("窓を撮れない") }
                guard watch.shot(pixels, same: { ScreenshotFile.differingPixels($0, $1) == 0 }) else { return .waiting }
                do { try opened.requireNodes() } catch { return .failed("ノードが 1 つも置かれていない") }
                if linger == 0 { return .settled(pixels) }
                phase = .lingering(pixels, turns: linger)
            case let .lingering(pixels, turns):
                if turns <= 1 { return .settled(pixels) }
                phase = .lingering(pixels, turns: turns - 1)
            }
            return .waiting
        }
    }
}

/// 絵が落ち着いたかの見張り（``OverlappedDrawing``）。run loop を回した回数で、次に撮る時と、落ち着いたかを決める。
struct SettleWatch<Shot> {
    /// 2 枚目までの間（0.3 秒）と、その後の間（0.15 秒）。初めの 1 枚も 0.15 秒たってから撮る。
    static var longTurns: Int { 6 }
    static var shortTurns: Int { 3 }

    private var turns = 0
    private var shots: [Shot] = []
    private var count = 0

    /// run loop を 1 回回した。今撮るなら true。
    mutating func turn() -> Bool {
        turns += 1
        guard turns >= (count == 1 ? Self.longTurns : Self.shortTurns) else { return false }
        turns = 0
        return true
    }

    /// 撮った絵を渡す。落ち着いたなら true（2 枚目が 1 枚目と同じか、続けた 3 枚が同じ）。
    mutating func shot(_ shot: Shot, same: (Shot, Shot) -> Bool) -> Bool {
        count += 1
        defer { shots = Array((shots + [shot]).suffix(2)) }
        if count == 2 { return same(shots[0], shot) }
        return shots.count == 2 && same(shots[1], shot) && same(shots[0], shot)
    }
}
