import Darwin
import QuartzCore
import SwiftUI
import UIKit

/// 画面を開く時間とスクロールの滑らかさを測るモード（#18。`scripts/measure-ios.sh` が使う。環境変数があるときだけ動く）。
///
/// - `JSONUI_MEASURE_URL`（`jsonui-example://…`）か `JSONUI_MEASURE_APP`（公開したアプリの名前）で、起動したら開く画面を決める。
/// - 起動から最初のフレームまでと、公開画面の中身を初めて描いたフレームまでの時間（プロセスの起動から）を測る。
/// - 中身を描いてから少し待ち、いちばん大きい縦のスクロールを表示のリンクで 10 回払うように動かし、そのあいだの
///   フレームの数・遅れたフレーム（間隔が 1.5 フレームを超えたもの）・落ちたフレーム・引っかかり（1 フレームを超えた遅れの合計）・
///   メインスレッドの CPU 時間を測る。
/// - 結果は標準出力に `JSONUI_MEASURE {…}` の 1 行で出す（スクリプトが読む）。
@MainActor
enum MeasureMode {
    nonisolated static let url: String? = ProcessInfo.processInfo.environment["JSONUI_MEASURE_URL"]
    nonisolated static let app: String? = ProcessInfo.processInfo.environment["JSONUI_MEASURE_APP"]
    nonisolated static var isOn: Bool { url != nil || app != nil }

    private static var firstFrameMs: Double?
    private static var contentMs: Double?
    private static var started = false
    private static var probe: FrameProbe?
    static var probeMoved: CGFloat = 0
    private static var libraryMs: Double?
    private static var parseMs: Double?

    /// 公開画面の 1 つ目を読んだときの、部品の束を待った時間とパースの時間（ms）。
    static func noteParse(library: Double, parse: Double) {
        guard isOn, libraryMs == nil else { return }
        libraryMs = library
        parseMs = parse
    }

    /// 起動の直後に呼ぶ。最初のフレームの時刻を覚える。初めて呼んだときだけ `true`（そのときだけ画面を開く）。
    static func start() -> Bool {
        guard isOn, !started else { return false }
        started = true
        afterNextFrame { firstFrameMs = sinceProcessStart() }
        return true
    }

    /// 公開画面の中身が出た（`onAppear`）。次のフレームで時刻を取り、スクロールを始める。
    static func contentAppeared() {
        guard isOn, contentMs == nil else { return }
        contentMs = -1
        afterNextFrame {
            contentMs = sinceProcessStart()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { scroll() }
        }
    }

    private static func afterNextFrame(_ body: @escaping @MainActor () -> Void) {
        let probe = OneShot(body)
        probe.start()
    }

    private static func scroll() {
        guard let view = largestVerticalScrollView() else {
            report(frames: 0, late: 0, dropped: 0, hitch: 0, mainCPU: 0, wall: 0, note: "no-scroll-view")
            return
        }
        let probe = FrameProbe(view: view) { frames, late, dropped, hitch, cpu, wall in
            let note = "\(type(of: view)) h=\(Int(view.contentSize.height)) moved=\(Int(probeMoved))"
            report(frames: frames, late: late, dropped: dropped, hitch: hitch, mainCPU: cpu, wall: wall, note: note)
        }
        self.probe = probe
        probe.start()
    }

    private static func report(frames: Int, late: Int, dropped: Int, hitch: Double, mainCPU: Double, wall: Double, note: String?) {
        var fields = [
            "\"firstFrameMs\":\(Int(firstFrameMs ?? -1))",
            "\"contentMs\":\(Int(contentMs ?? -1))",
            "\"libraryMs\":\(Int(libraryMs ?? -1))",
            "\"parseMs\":\(Int(parseMs ?? -1))",
            "\"frames\":\(frames)",
            "\"late\":\(late)",
            "\"dropped\":\(dropped)",
            "\"hitchMs\":\(Int(hitch * 1000))",
            "\"mainCpuMs\":\(Int(mainCPU * 1000))",
            "\"wallMs\":\(Int(wall * 1000))",
        ]
        if let note { fields.append("\"note\":\"\(note)\"") }
        print("JSONUI_MEASURE {\(fields.joined(separator: ","))}")
        fflush(stdout)
    }

    /// プロセスの起動からの時間（ms）。
    private static func sinceProcessStart() -> Double {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&mib, 4, &info, &size, nil, 0) == 0 else { return -1 }
        let start = info.kp_proc.p_starttime
        var now = timeval()
        gettimeofday(&now, nil)
        return Double(now.tv_sec - start.tv_sec) * 1000 + Double(now.tv_usec - start.tv_usec) / 1000
    }

    private static func largestVerticalScrollView() -> UIScrollView? {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        var best: UIScrollView?
        var bestArea: CGFloat = 0
        func visit(_ view: UIView) {
            if let scroll = view as? UIScrollView, !view.isHidden, view.window != nil,
               scroll.contentSize.height > scroll.bounds.height + 1 {
                let area = scroll.bounds.width * scroll.bounds.height
                if area > bestArea { best = scroll; bestArea = area }
            }
            view.subviews.forEach(visit)
        }
        // 全画面で出した公開アプリの下にある一覧は見ない（いちばん上に出ている画面の中だけを探す）。
        for window in windows where window.isKeyWindow {
            var top = window.rootViewController
            while let presented = top?.presentedViewController { top = presented }
            if let view = top?.view { visit(view) }
        }
        if best == nil { windows.forEach(visit) }
        return best
    }
}

/// 次のフレームで 1 回だけ呼ぶ。
@MainActor
private final class OneShot: NSObject {
    private let body: @MainActor () -> Void
    private var link: CADisplayLink?
    private var keep: OneShot?
    init(_ body: @escaping @MainActor () -> Void) { self.body = body }
    func start() {
        keep = self
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
    }
    @objc private func tick() {
        link?.invalidate()
        link = nil
        body()
        keep = nil
    }
}

/// スクロールを表示のリンクで動かし、フレームの間隔とメインスレッドの CPU 時間を測る。
/// 1 回の払いは、画面の高さの 1.2 倍を 0.6 秒で（減速しながら）動かし、0.25 秒止める。端に着いたら向きを変える。
@MainActor
private final class FrameProbe: NSObject {
    private weak var view: UIScrollView?
    private let done: @MainActor (Int, Int, Int, Double, Double, Double) -> Void
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private var frames = 0
    private var late = 0
    private var dropped = 0
    private var hitch: CFTimeInterval = 0
    private var startTime: CFTimeInterval = 0
    private var startCPU: Double = 0
    private var flick = 0
    private var flickStart: CFTimeInterval = 0
    private var from: CGFloat = 0
    private var direction: CGFloat = 1
    private let flicks = 10
    private let duration: CFTimeInterval = 0.6
    private let pause: CFTimeInterval = 0.25

    init(view: UIScrollView, done: @escaping @MainActor (Int, Int, Int, Double, Double, Double) -> Void) {
        self.view = view
        self.done = done
    }

    func start() {
        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        self.link = link
        startCPU = Self.mainThreadCPU()
    }

    @objc private func tick(_ link: CADisplayLink) {
        guard let view else { finish(); return }
        let now = link.timestamp
        if startTime == 0 {
            startTime = now
            flickStart = now
            from = view.contentOffset.y
            last = now
            return
        }
        let expected = link.duration > 0 ? link.duration : 1.0 / 60
        frames += 1
        let gap = now - last
        if gap > expected * 1.5 {
            late += 1
            dropped += Int((gap / expected).rounded()) - 1
            hitch += gap - expected
        }
        last = now
        let t = now - flickStart
        let maxY = max(0, view.contentSize.height - view.bounds.height + view.adjustedContentInset.bottom)
        let minY = -view.adjustedContentInset.top
        if t <= duration {
            let p = 1 - pow(1 - t / duration, 3)
            let y = min(max(from + direction * view.bounds.height * 1.2 * p, minY), maxY)
            MeasureMode.probeMoved += abs(y - view.contentOffset.y)
            view.setContentOffset(CGPoint(x: view.contentOffset.x, y: y), animated: false)
        } else if t > duration + pause {
            flick += 1
            if flick >= flicks { finish(); return }
            flickStart = now
            from = view.contentOffset.y
            if from >= maxY - 1 { direction = -1 } else if from <= minY + 1 { direction = 1 }
        }
    }

    private func finish() {
        let wall = startTime > 0 ? CACurrentMediaTime() - startTime : 0
        link?.invalidate()
        link = nil
        done(frames, late, dropped, hitch, Self.mainThreadCPU() - startCPU, wall)
    }

    /// メインスレッドが使った CPU 時間（秒。ユーザーとシステムの和）。メインスレッドから呼ぶ。
    private static func mainThreadCPU() -> Double {
        let thread = mach_thread_self()
        defer { mach_port_deallocate(mach_task_self_, thread) }
        var info = thread_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<thread_basic_info>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                thread_info(thread, thread_flavor_t(THREAD_BASIC_INFO), $0, &count)
            }
        }
        guard result == KERN_SUCCESS else { return 0 }
        return Double(info.user_time.seconds + info.system_time.seconds)
            + Double(info.user_time.microseconds + info.system_time.microseconds) / 1_000_000
    }
}
