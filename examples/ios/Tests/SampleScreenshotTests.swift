import SduiNative
import SwiftUI
import XCTest
@testable import SduiExample

/// 見本のアプリ（`tools/editor/samples`）の全画面を、見本のアプリと同じ部品（下のタブ・画面の履歴・上のバー）で描き、
/// 前に撮った画像（`examples/ios/screenshots`）と比べる（Android の `SampleScreenshotTest` と同じ）。
///
/// - 下のタブのあるアプリは、骨格の最初のタブから、タブの画面ならタブを切り替え、ほかの画面は積んで開く（見本のアプリで開いたときと同じ）。
/// - 画面は見本のアプリの公開画面と同じ ``PublishedScreenBody`` で描く（テーマ・地の色のバー）。
/// - データはネットワークを使わずにすぐ返す（``SampleScreens/fetcher()``）。画像は取得しない（ライブラリの既定の空の枠）。
/// - 文字の大きさは端末の標準（`large`）と大きめ（`xxxLarge`。本文が約 1.35 倍。Android の 1.3 倍に近い段）。大きめは絵を撮らず、
///   配置の検査と色の検査だけを当てる。
///   ダークは、見た目を固定していない（骨格に `appearance` が無い）アプリだけ。
/// - 描くときに報告（式のエラー・読めない props など）が出たら落とす（見本の JSON の崩れの煙テストを兼ねる）。
///
/// シミュレータの機種で画像の大きさが変わるので、CI と同じ機種で回す（`scripts/ci-ios-screenshots.sh`）。
@MainActor
final class SampleScreenshotTests: XCTestCase {
    func testScreens() throws {
        // 絵を撮るのは、描画の記録が書けない見た目を見せる部品カタログの画面だけ（``pictured(_:)``）。
        // アプリの見本は記録と配置・色の検査で比べる。
        try drawAll(try mine({ SampleCase(app: $0, screen: $1, size: .large, dark: false) }))
        // 大きめの文字は絵を撮らず、配置の検査と色の検査だけを当てる（大きめの絵だけが見つけていた崩れ＝旅のホームの
        // 「受け取 / る」は、配置の検査の「割れ」が見つける。``LayoutRegression``。Android の 1.3 倍と同じ）。
        try drawAll(try mine({ SampleCase(app: $0, screen: $1, size: .xxxLarge, dark: false) }))
    }

    /// 全部の見本の画面（`apps` を渡せばそのアプリだけ）を `make` の描き方で描くときの、この run の受け持ち（``ScreenshotShard``）。
    private func mine(apps: [String]? = nil, _ make: (_ app: String, _ screen: String) -> SampleCase) throws -> [SampleCase] {
        ScreenshotShard.mine(try (apps ?? SampleScreens.apps()).flatMap { app in try SampleScreens.screens(app).map { make(app, $0) } })
    }

    func testDarkScreens() throws {
        let apps = try SampleScreens.apps().filter { try SampleScreens.appDocument($0)?.appearance == nil }
        // 絵を撮るのは部品カタログだけ（部品の OS の標準の見た目のダーク）。アプリの見本は絵を撮らず、配置の検査と色の検査
        // （文字・塗った印が地に溶けていないか・状態バーの帯）だけを当てる（Android の SampleScreenshotNightTest と同じ）。
        try drawAll(try mine(apps: apps, { SampleCase(app: $0, screen: $1, size: .large, dark: true) }))
    }

    /// 期待画像を撮って比べる画面か（標準の文字の大きさだけ。``SampleScreens/pictured(_:_:)``）。
    private func pictured(_ sample: SampleCase) throws -> Bool {
        try sample.size == .large && SampleScreens.pictured(sample.app, sample.screen)
    }

    /// 画面を何枚か重ねて描き、期待画像との比べ（``pictured(_:)`` の画面）と検査をする（``OverlappedDrawing``）。通らなかった画面は、
    /// ``capture(_:)``・``inspect(_:)`` で 1 枚ずつ描き直して決める。撮り直し（record）で画像・描画の記録を書く画面は重ねない。
    private func drawAll(_ samples: [SampleCase]) throws {
        let pictures = Set(try samples.filter(pictured).map { "\($0.app)/\($0)" })
        let overlaps = { (sample: SampleCase) in !(ScreenshotFile.recording && recordsPaint(sample)) }
        let rest = try OverlappedDrawing.run(samples.filter(overlaps), open: { try self.openWindow($0) }, check: { opened, pixels in
            let name = "\(opened.sample.app)/\(opened.sample)"
            if pictures.contains(name),
               !ScreenshotFile.matches(ScreenshotFile.capture(opened.window), name: name, bars: ScreenshotFile.barFrames(opened.window)) {
                return ["期待画像と違う"]
            }
            return self.checked(opened, pixels) { window, recorder in
                layoutFindings(opened.sample, recorder, window) + paintFindings(recorder, window, screen: bandScreen(opened.sample))
                    + paintRecordFindings(opened.sample, recorder, window)
            }
        }, passed: ScreenshotShard.drew)
        for sample in rest + samples.filter({ !overlaps($0) }) {
            if pictures.contains("\(sample.app)/\(sample)") { try capture(sample) } else { try inspect(sample) }
            ScreenshotShard.drew(sample)
        }
    }

    /// 重ねて描いた窓を、落ち着いたときの絵 `pixels` で検査する。
    private func checked(
        _ opened: OpenedSample, _ pixels: ScreenshotFile.Pixels, _ inspect: (UIWindow, SduiLayoutRecorder) -> [String]
    ) -> [String] {
        settledPixels.set(opened.window, pixels)
        defer { settledPixels.set(nil, nil) }
        return inspect(opened.window, opened.recorder)
    }

    /// 絵を撮らずに描き、配置の検査と色の検査（``recordsPaint(_:)`` の見本なら描画の記録も）だけを当てる。
    ///
    /// 描画の記録を比べる画面（``recordsPaint(_:)``）は、絵を撮る画面（``capture(_:)``）と同じく、一回限りの揺れ
    /// （遅れた描き替え・混んだ Mac で描画が途中で止まる）で落とさないよう、窓から作り直して ``retries`` 回まで描き直す。
    /// 撮り直し（record）では、続けて 2 回同じ記録になってから書く（途中の描画を記録にしない）。
    private func inspect(_ sample: SampleCase) throws {
        let name = "\(sample.app)/\(sample)"
        let screen = bandScreen(sample)
        let recorded = recordsPaint(sample)
        var previous: [String]?
        var retried = false
        // 記録を比べない画面も、混んだ Mac でアイコンが描かれる前の絵を見ることがあるので、1 回だけ作り直す。
        let attempts = recorded ? retries + 1 : 1
        for attempt in 0...attempts {
            let last = attempt == attempts || rerenders.left == 0
            let shot: (found: [String], lines: [String])
            do {
                shot = try autoreleasepool {
                    try render(sample, compare: false) { window, recorder in
                        let checks = layoutFindings(sample, recorder, window) + paintFindings(recorder, window, screen: screen)
                        guard recorded else { return (checks, []) }
                        let lines = paintRecordLines(recorder, window)
                        // 撮り直しでは、前の回と同じ記録になるまで書かない（1 回目は比べる相手が無いので書かない）。
                        if ScreenshotFile.recording, lines != previous, !last { return (checks, lines) }
                        return (checks + PaintRecord.verify(name, lines), lines)
                    }.inspected
                }
            } catch let failure as RenderFailure {
                if last {
                    XCTFail(failure.message)
                    return
                }
                rerenders.left -= 1
                retried = true
                continue
            }
            let settled = !ScreenshotFile.recording || shot.lines == previous || !recorded
            if (shot.found.isEmpty && settled) || last {
                if retried, shot.found.isEmpty { ScreenshotFile.noteRetried(name, attempts: attempt + 1) }
                for line in shot.found { ScreenshotFile.appendNote("layout.txt", "\(name): \(line)") }
                XCTAssertEqual(shot.found, [], "\(name): 配置の検査（重なり・はみ出し・切れ）・文字・塗った印が地に溶けていないこと（#1107）・描画の記録")
                return
            }
            previous = shot.lines
            // 撮り直しで記録が落ち着いたかを見るための描き直しは、作り直しの予算を使わない（違ったときだけ使う）。
            if !shot.found.isEmpty {
                rerenders.left -= 1
                retried = true
            }
        }
    }

    /// いちばん大きい文字の段に近い大きさ（`accessibility2`。本文が約 1.9 倍。Android の `SampleLargeFontTest` の倍率 2.0 に近い段）で
    /// 全画面を描き、英数字の語が行の途中で切れていないことを確かめる（幅が足りず部品が潰れた崩れ。``WordBreakCheck``）。
    /// 絵は撮らない（崩れた絵を期待画像にしても緑になるだけなので、文字の折り返しで見る）。
    func testLargestTextKeepsWords() throws {
        // 撮り直し（record）では回さない（撮り直しの run を、絵と関係の無い崩れの検査で落とさない）。
        try XCTSkipIf(ScreenshotFile.recording, "撮り直しでは回さない")
        try XCTSkipUnless(ScreenshotFile.layoutPasses, "見本・描き方の変わらない PR では回さない（#1573）")
        // 読み上げの木を作らせる（終わったら元に戻す。あとで回るスクショのテストに残さない）。
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        defer { try? AccessibilitySwitch.setEnabled(original) }
        var broken: [String] = []
        // 読み上げの木は描いたあとに少し遅れて揃うので、一呼吸（0.3 秒）置いてから読む。配置の検査（Android の SampleLargeFontTest と
        // 同じく、いちばん大きい文字にも当てる）も、そのあとに読む。
        // 文字のノードがあるのに読み上げの文字が 1 つも無ければ、木ができていない（折れた語を見つけられないまま通さない）。
        let check = { (sample: SampleCase, window: UIWindow, recorder: SduiLayoutRecorder) in
            let unread = recorder.frames.contains { $0.type == "text" } && !WordBreakCheck.hasTexts(in: window)
            let words = unread ? ["読み上げの木に文字が無い"]
                : WordBreakCheck.brokenWords(in: window, tables: WordBreakCheck.tables(in: recorder, window: window))
            return words + layoutFindings(sample, recorder, window) + paintFindings(recorder, window, screen: bandScreen(sample))
        }
        let samples = try mine({ SampleCase(app: $0, screen: $1, size: .accessibility2, dark: false) })
        let rest = try OverlappedDrawing.run(samples, linger: 0.3, open: { try self.openWindow($0) }, check: { opened, pixels in
            self.checked(opened, pixels) { check(opened.sample, $0, $1) }
        }, passed: ScreenshotShard.drew)
        for sample in rest {
            do {
                let words = try foundTwice(sample) {
                    try self.render(sample, compare: false) { window, recorder in
                        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
                        return check(sample, window, recorder)
                    }.inspected
                }
                broken += words.map { "\(sample): \($0)" }
                ScreenshotShard.drew(sample)
            } catch let failure as RenderFailure {
                XCTFail(failure.message)
            }
        }
        for found in broken { ScreenshotFile.appendNote("layout.txt", found) }
        XCTAssertEqual(broken, [], "英数字の語が途中で折り返していないこと（幅が足りず部品が潰れている）・配置の検査（重なり・はみ出し・切れ・真ん中のずれ・高さの不揃い）")
    }

    /// #1823：幅 390pt の iPhone のいちばん大きい文字で、表の「180g」が語の途中で折れていない（スクショの機種の 402pt だけでは見えない幅）。
    /// 表の列は、折り返せない語の幅を守って、長い文の列の方を細くする（コアの `SduiTableLayout.columnWidths`）。
    func testTableKeepsWordsAt390() throws {
        try ScreenshotShard.only(on: 1)
        try XCTSkipIf(ScreenshotFile.recording, "撮り直しでは回さない")
        try XCTSkipUnless(ScreenshotFile.layoutPasses, "見本・描き方の変わらない PR では回さない（#1573）")
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        defer { try? AccessibilitySwitch.setEnabled(original) }
        let sample = SampleCase(app: "catalog", screen: "catalog-table", size: .accessibility2, dark: false, common: true)
        do {
            let broken = try foundTwice(sample) {
                try self.render(sample, compare: false) { window, recorder in
                    // 読み上げの木は描いたあとに少し遅れて揃うので、一呼吸置いてから読む。
                    RunLoop.main.run(until: Date().addingTimeInterval(0.3))
                    // 表のセルを読めていないまま「見つからない」で緑にしない。
                    guard WordBreakCheck.labels(in: window).contains("180g") else { return ["表の「180g」が読み上げの木に無い"] }
                    return WordBreakCheck.brokenWords(in: window, tables: WordBreakCheck.tables(in: recorder, window: window))
                }.inspected
            }
            XCTAssertEqual(broken, [], "幅 390pt の表で、英数字の語が途中で折り返していないこと")
        } catch let failure as RenderFailure {
            XCTFail(failure.message)
        }
    }

    /// 狭い画面（幅 320pt・高さ 568pt。今の iPhone でいちばん狭い幅）で全画面を描き、配置の検査と色の検査を当てる（
    /// Android の `SampleNarrowTest`（320x640dp）と同じ）。窓の大きさだけを変え、文字の大きさは標準。絵は撮らず、描画の記録とも比べない
    /// （記録は CI の機種の幅で書いたもの）。高さ 640dp でスクロールしない画面の下の行が潰れた崩れ（yozora-mylist）を見つけた。
    func testNarrowScreens() throws {
        try checkWindowScreens(narrow: true, "幅 320pt の画面")
    }

    /// 広い画面（幅 768pt・高さ 1024pt。小さいタブレットの縦）で全画面を描き、配置の検査と色の検査を当てる（Android の
    /// `SampleWideTest`（768x1024dp）と同じ）。狭い画面と同じく窓の大きさだけを変え、絵は撮らず、描画の記録とも比べない。
    /// 幅いっぱいに伸ばした箱・升の並び・真ん中寄せの崩れは、端末の幅（400pt 前後）では見えない。
    func testWideScreens() throws {
        try checkWindowScreens(narrow: false, "幅 768pt の画面")
    }

    /// [draw] で描いて検査し、見つかったものを返す。混んだ Mac でアイコンが描かれる前の絵を落ち着いたと見ることがあるので、
    /// 見つけたら窓から作り直してもう 1 回だけ描く。本当の崩れは 2 回目にも出る。
    private func foundTwice(_ sample: SampleCase, _ draw: () throws -> [String]) throws -> [String] {
        let found = try autoreleasepool { try draw() }
        guard !found.isEmpty, rerenders.left > 0 else { return found }
        rerenders.left -= 1
        let again = try autoreleasepool { try draw() }
        if again.isEmpty { ScreenshotFile.noteRetried("\(sample.app)/\(sample)", attempts: 2) }
        return again
    }

    /// 窓の大きさだけを変えて（``narrowWindow``・``wideWindow``）全画面を描き、配置の検査と色の検査を当てる。
    private func checkWindowScreens(narrow: Bool, _ what: String) throws {
        // 撮り直し（record）では回さない（撮り直しの run を、絵と関係の無い崩れの検査で落とさない）。
        try XCTSkipIf(ScreenshotFile.recording, "撮り直しでは回さない")
        try XCTSkipUnless(ScreenshotFile.layoutPasses, "見本・描き方の変わらない PR では回さない（#1573）")
        var broken: [String] = []
        let check = { (sample: SampleCase, window: UIWindow, recorder: SduiLayoutRecorder) in
            layoutFindings(sample, recorder, window) + paintFindings(recorder, window, screen: bandScreen(sample))
        }
        let samples = try mine({ SampleCase(app: $0, screen: $1, size: .large, dark: false, narrow: narrow, wide: !narrow) })
        let rest = try OverlappedDrawing.run(samples, open: { try self.openWindow($0) }, check: { opened, pixels in
            self.checked(opened, pixels) { check(opened.sample, $0, $1) }
        }, passed: ScreenshotShard.drew)
        for sample in rest {
            do {
                let found = try foundTwice(sample) {
                    try self.render(sample, compare: false) { window, recorder in check(sample, window, recorder) }.inspected
                }
                broken += found.map { "\(sample): \($0)" }
                ScreenshotShard.drew(sample)
            } catch let failure as RenderFailure {
                XCTFail(failure.message)
            }
        }
        for found in broken { ScreenshotFile.appendNote("layout.txt", found) }
        XCTAssertEqual(broken, [], "\(what)で、配置の検査（重なり・はみ出し・切れ・真ん中のずれ・高さの不揃い・押し縮められたアイコン）と色の検査が通ること")
    }

    /// 配置の検査（``LayoutCheck``）が、過去に見本で起きた崩れ（``LayoutRegression/all``。直す前の JSON に戻した版）を見つけることを
    /// 確かめる（#1075 の broken-variant。Android の `LayoutRegressionTest` と同じ組）。スクショを外すのは、そのスクショが見つけていた崩れを
    /// ここに足してから。
    func testLayoutRegressions() throws {
        try ScreenshotShard.only(on: 0)
        try XCTSkipIf(ScreenshotFile.recording, "撮り直しでは回さない")
        var missed: [String] = []
        for regression in LayoutRegression.all {
            do {
                let found = try autoreleasepool {
                    try render(regression.sample, compare: false, mutate: regression.mutate) { window, recorder in
                        layoutFindings(regression.sample, recorder, window)
                    }.inspected
                }
                ScreenshotFile.appendNote("layout.txt", "戻した版 \(regression): \(found)")
                if !found.contains(where: { line in regression.expect.contains { line.hasPrefix($0) } }) {
                    missed.append("\(regression)：\(regression.expect) の行が出ない（出たもの：\(found)）")
                }
            } catch let failure as RenderFailure {
                missed.append("\(regression)：\(failure.message)")
            }
        }
        // 重ねて描く道（``OverlappedDrawing``）でも、崩れた画面を通さず、1 枚ずつ描く方に回すこと（開く順は渡した順）。
        var mutations = LayoutRegression.all.map(\.mutate)[...]
        _ = try OverlappedDrawing.run(LayoutRegression.all.map(\.sample), open: { try self.openWindow($0, mutate: mutations.popFirst()) }, check: { opened, pixels in
            self.checked(opened, pixels) { layoutFindings(opened.sample, $1, $0) }
        }, passed: { missed.append("重ねて描くと通る \($0)") })
        for line in missed { ScreenshotFile.appendNote("layout.txt", "見逃し \(line)") }
        XCTAssertEqual(missed, [], "過去の崩れを戻した版で、配置の検査が崩れを見つけること")
    }

    /// 下のタブのあるアプリで、OS のタブのバーの場所が取れている（取れないと、ガラスの揺れを緩める範囲が無くなり、比べが揺れる）。
    func testTabBarIsFound() throws {
        try ScreenshotShard.only(on: 6)
        let apps = try SampleScreens.apps().filter { try SampleScreens.appDocument($0)?.tabs.isEmpty == false }
        guard let app = apps.first, let document = try SampleScreens.appDocument(app),
              document.tabs.indices.contains(document.initialTab) else {
            XCTFail("下のタブのある見本のアプリが無い")
            return
        }
        let shot = try render(SampleCase(app: app, screen: document.tabs[document.initialTab].route, size: .large, dark: false))
        let height = shot.image.size.height
        XCTAssertTrue(shot.bars.contains { $0.maxY >= height * 0.8 }, "\(app): 下のタブのバーが見つからない（\(shot.bars)）")
    }

    /// 撮って期待画像と比べる。違ったら、窓から作り直してもう一度撮る（2 回まで）。
    ///
    /// 同じ Mac で別の CI が重なって混んでいると、まれに 1 回の描画が途中のまま止まる（スケルトンが明滅の途中の明るさのまま・
    /// 横のスクロールの中の 1 文字が描かれない・10 秒たっても落ち着かない、など。どれも同じ commit の次の run では出なかった）。
    /// 本当に見た目が変わったなら、作り直しても違うままなので落ちる。作り直して通ったものは `retried.txt` に残し、
    /// `scripts/ci-ios-screenshots.sh` が警告に出す（揺れが増えたら気づけるように）。
    private func capture(_ sample: SampleCase) throws {
        let name = "\(sample.app)/\(sample)"
        let started = Date()
        timing.settles = 0
        defer {
            let seconds = String(format: "%.2f", Date().timeIntervalSince(started))
            ScreenshotFile.appendNote("timing.txt", "\(seconds)\t\(timing.settles)\t\(name)")
        }
        // 撮り直すとき（record）も、違ったら作り直して撮り直してから書き換える。作り直さずに書き換えていた頃は、
        // 撮り直すたびに描き方を変えていない画面が 40 枚ほど、ガラスのタブのバーの 2 通りの絵（バイトまで同じ）の間で
        // 入れ替わった。本当に見た目が変わった画面は、作り直しても違うので書き換わる
        let compares = ScreenshotFile.hasExpected(name: name)
        for attempt in 0...retries {
            let last = attempt == retries
            let shot: (image: UIImage, bars: [CGRect], layout: [String])
            do {
                // 1 枚ごとに autorelease の池で包む。テストのメソッド（testScreens）は全部の画面を 1 回で回すので、包まないと
                // 池が最後まで空にならず、描き終えた窓・UIHostingController が 1 枚も解放されない。SwiftUI の属性グラフが
                // 1 プロセスで 260 窓ほどたまると、AttributeGraph の表があふれて（AG::data::table::grow_region）アプリごと落ちた
                shot = try autoreleasepool { try render(sample) }
            } catch let failure as RenderFailure {
                if last || rerenders.left == 0 {
                    XCTFail(failure.message)
                    return
                }
                rerenders.left -= 1
                continue
            }
            let matched = ScreenshotFile.matches(shot.image, name: name, bars: shot.bars)
            if matched || !compares || last || rerenders.left == 0 {
                if matched, attempt > 0 { ScreenshotFile.noteRetried(name, attempts: attempt + 1) }
                ScreenshotFile.verify(shot.image, name: name, bars: shot.bars)
                // 配置の検査（Android の SampleScreenshotTest と同じ）。全部をログにも出す（落ちた理由は 1 つしか表示されない）。
                for found in shot.layout { ScreenshotFile.appendNote("layout.txt", "\(name): \(found)") }
                XCTAssertEqual(shot.layout, [], "\(name): 配置の検査（重なり・はみ出し・切れ）・文字・塗った印が地に溶けていないこと（#1107）")
                return
            }
            rerenders.left -= 1
        }
    }

    /// 新しい窓に描いて、落ち着いてから撮る。描けなければ ``RenderFailure``（作り直して撮り直す。最後の回だけ落とす）。
    private func render(_ sample: SampleCase) throws -> (image: UIImage, bars: [CGRect], layout: [String]) {
        // 配置の検査と、文字・塗った印が地に溶けていないか・状態バーの帯の段差の検査。
        let screen = bandScreen(sample)
        let shot = try render(sample, compare: true) { window, recorder in
            layoutFindings(sample, recorder, window) + paintFindings(recorder, window, screen: screen) + paintRecordFindings(sample, recorder, window)
        }
        return (shot.image, shot.bars, shot.inspected)
    }

    /// 新しい窓に描いて、落ち着いてから撮り、窓を閉じる前に [inspect] で窓とノードの配置の記録を読む。[compare] が false なら
    /// 期待画像と比べて撮り直さない（絵を使わないとき）。
    private func render<T>(
        _ sample: SampleCase, compare: Bool, mutate: ((NSMutableDictionary) -> Void)? = nil, inspect: (UIWindow, SduiLayoutRecorder) -> T
    ) throws -> (image: UIImage, bars: [CGRect], inspected: T) {
        let started = Date()
        let settlesBefore = timing.settles
        let capturingBefore = timing.capturing
        let convertingBefore = timing.converting
        let opened = try openWindow(sample, mutate: mutate)
        let window = opened.window
        let shown = Date()
        defer { opened.close() }
        // 撮るのが最初の画面でなければ、最初の画面が描き終わるのは待たず、開く係（navigator）ができたらすぐ開く。
        // 撮るのは開いた後の画面で、その画面は下で落ち着くのを待つ（最初の画面を落ち着かせる待ちが、1 枚あたり 1 秒ほどかかっていた）
        if opened.presentation != nil {
            try waitForNavigator(opened.navigator, sample)
            try opened.open()
            try waitForNodes(opened.recorder, sample)
        }
        var settled = try settle(window, sample)
        // まれに、落ち着いたと見えた後に 1 か所だけ遅れて描き替わる（15 回に 1 回、hitokoto-compose-xxxLarge で 592 画素）。
        // 期待画像と違ったら、落ち着くのをもう一度待って撮り直す（2 回まで）。本当に見た目が変わったなら、撮り直しても違うまま。
        // 撮り直すとき（record）も同じにする（遅れた描き替えの途中の絵で期待画像を書き換えない）。
        let name = "\(sample.app)/\(sample)"
        // 絵を使わない（compare が false）ときは撮らない（検査は落ち着いたときの絵 settled を使う）。
        var image = compare ? ScreenshotFile.capture(window) : UIImage()
        var bars = compare ? ScreenshotFile.barFrames(window) : []
        for _ in 0..<2 where compare && !ScreenshotFile.matches(image, name: name, bars: bars) {
            settled = try settle(window, sample)
            image = ScreenshotFile.capture(window)
            bars = ScreenshotFile.barFrames(window)
        }
        try opened.requireNodes()
        XCTAssertEqual(opened.issues.all, [], "\(sample): 報告なしで描けること")
        let drawn = Date()
        // 検査（色・塗り・描画の記録）は、落ち着いたと見た絵をそのまま読む（同じ窓を撮り直さない。1 回撮るのに 0.1 秒ほどかかり、
        // 検査ごとに撮り直すと 1 回の描画で 3 回撮っていた）。
        settledPixels.set(window, settled)
        defer { settledPixels.set(nil, nil) }
        let inspected = inspect(window, opened.recorder)
        // 1 回の描画の時間の内訳（窓を出すまで・落ち着いて撮るまで・検査、秒）と、落ち着くのを待って撮った回数・画面・そのうち窓を撮る
        // のと画素に直すのにかかった時間。
        let phases = [shown.timeIntervalSince(started), drawn.timeIntervalSince(shown), Date().timeIntervalSince(drawn)]
            .map { String(format: "%.2f", $0) }.joined(separator: "\t")
        let captures = [timing.capturing - capturingBefore, timing.converting - convertingBefore]
            .map { String(format: "%.3f", $0) }.joined(separator: "\t")
        ScreenshotFile.appendNote("phases.txt", "\(phases)\t\(timing.settles - settlesBefore)\t\(name)\t\(captures)")
        return (image, bars, inspected)
    }

    /// 新しい窓に見本のアプリを描き始める（待たない。開く・閉じるのは ``OpenedSample``）。
    private func openWindow(_ sample: SampleCase, mutate: ((NSMutableDictionary) -> Void)? = nil) throws -> OpenedSample {
        let app = try SampleScreens.appDocument(sample.app)
        var documents: [String: SduiDocument] = [:]
        for screen in try SampleScreens.screens(sample.app) {
            if let mutate, screen == sample.screen {
                documents[screen] = try SampleScreens.document(sample.app, screen, mutate: mutate)
            } else {
                documents[screen] = try SampleScreens.document(sample.app, screen)
            }
        }
        let issues = IssueLog()
        let theme = try SampleScreens.theme(sample.app, report: { issues.add("theme: \($0)") })
        let navigator = NavigatorHolder()
        // 配置の記録は画面ごとに分ける（履歴・タブに残った前の画面の枠と、場所の名前が重ならないように）。
        let recorders = LayoutRecorders()
        let root = SampleRoot(
            app: app, stackRoot: stackRoot(sample.app), documents: documents, theme: theme, fetcher: try SampleScreens.fetcher(),
            navigator: navigator, issues: issues, recorders: recorders
        )

        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw RenderFailure("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        if sample.narrow {
            // 狭い画面。窓を左上に寄せて小さくする（上の安全な所は端末と同じ、下の家のバーの分は無くなる）。
            window.frame = CGRect(origin: .zero, size: narrowWindow)
        } else if sample.wide {
            // 広い画面。端末の画面より大きい窓を左上から置く。
            window.frame = CGRect(origin: .zero, size: wideWindow)
        } else if sample.common {
            // 幅 390pt の iPhone。
            window.frame = CGRect(origin: .zero, size: commonWindow)
        }
        window.overrideUserInterfaceStyle = sample.dark ? .dark : .light
        if #available(iOS 17.0, *) {
            window.traitOverrides.preferredContentSizeCategory = UIContentSizeCategory(sample.size)
        }
        window.rootViewController = UIHostingController(rootView: root.environment(\.dynamicTypeSize, sample.size).modifier(HiddenBottomScrollEdge()))
        let first: String
        if let app {
            guard app.tabs.indices.contains(app.initialTab) else {
                throw RenderFailure("\(sample): 骨格の最初のタブ（\(app.initialTab)）が無い")
            }
            first = app.tabs[app.initialTab].route
        } else {
            first = stackRoot(sample.app)
        }
        let isTab = app?.tabs.contains { $0.route == sample.screen } == true
        let presentation: SduiPresentation = isTab ? .root : presentations[sample.screen] ?? .push()
        window.makeKeyAndVisible()
        return OpenedSample(
            sample: sample, window: window, issues: issues, navigator: navigator, recorders: recorders,
            presentation: sample.screen == first ? nil : presentation
        )
    }

    /// 最初の画面が描かれて、開く係（``NavigatorHolder``）ができるまで待つ（``settleTimeout`` まで）。
    private func waitForNavigator(_ navigator: NavigatorHolder, _ sample: SampleCase) throws {
        let deadline = Date().addingTimeInterval(settleTimeout)
        while navigator.value == nil, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        if navigator.value == nil {
            throw RenderFailure("\(sample): \(Int(settleTimeout)) 秒たっても最初の画面が描かれない")
        }
    }

    /// 撮る画面のノードが 1 つでも置かれるまで待つ（``settleTimeout`` まで）。開く動きが遅れて始まると、前の画面のまま変わらない絵を
    /// 落ち着いたと見て、記録が空のまま検査を通してしまう。
    private func waitForNodes(_ recorder: SduiLayoutRecorder, _ sample: SampleCase) throws {
        let deadline = Date().addingTimeInterval(settleTimeout)
        while recorder.frames.isEmpty, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        if recorder.frames.isEmpty {
            throw RenderFailure("\(sample): \(Int(settleTimeout)) 秒たっても開いた画面が描かれない")
        }
    }

    /// 描き終わるまで待つ。決まった時間ではなく、0.15 秒おき（初めの 2 枚だけ 0.3 秒おき）に撮って、0.3 秒のあいだ同じ絵（許す差の中）が続いたら終わる
    /// （Mac が混んでいて積む・シートの動きが遅れても、動きの途中を撮らない）。20 秒で落ち着かなければ落とす（読み込み中の
    /// くるくるが回り続けている、など。混んだ Mac で 10 秒では足りなかったことがある）。
    ///
    /// 初めの ``strictSettle`` 秒は、OS のガラスのバーの上も緩めずに比べる。バーの上を ``ScreenshotFile/barTolerance`` まで
    /// 緩めて比べると、ガラスのタブのバーがまだゆっくり動いている途中（0.3 秒で差が 24 に届かない動き）でも落ち着いたと見て撮り、
    /// Mac の混み具合で撮る瞬間がずれて、run ごとにバーの絵が 2 通りに分かれた（同じ期待画像で、同じ 53 画素・607 画素
    /// だけ違う run と通る run があった）。ガラスが描くたびにゆらいで厳しくは落ち着かない画面のために、それを過ぎたらバーの上を
    /// 緩めて比べる。
    @discardableResult
    private func settle(_ window: UIWindow, _ sample: SampleCase) throws -> ScreenshotFile.Pixels? {
        let started = Date()
        let deadline = started.addingTimeInterval(settleTimeout)
        // 0.15 秒おきに撮り、今の絵が 1 つ前（0.15 秒前）とも 2 つ前（0.3 秒前）とも同じなら落ち着いたとみなす。0.3 秒前と比べるので、
        // ゆっくりした動きを見分ける強さは 0.3 秒おきに比べていた頃と同じで、落ち着いた画面は 0.15 秒早く抜ける（
        // 1 回描くのに 2 秒近くかかり、スクショのテストは約 740 回描く）。
        // 初めの 2 枚だけは 0.3 秒あけて撮り、同じなら間の 1 枚を撮らずに抜ける（ほとんどの画面は初めから落ち着いている）。見張る長さは
        // 0.3 秒おきに 2 枚を比べていた頃と同じで、3 枚を撮るより 1 枚を撮る分（約 0.2 秒）だけ短い。OS のガラスのバーの上は緩めずに比べる
        // （バーのゆらぎを緩めて抜けるのは、下の 3 枚の比べだけ）。
        var previous: ScreenshotFile.Pixels?
        var beforePrevious: ScreenshotFile.Pixels?
        var shots = 0
        while Date() < deadline {
            let second = shots == 1
            RunLoop.main.run(until: Date().addingTimeInterval(second ? 0.3 : 0.15))
            timing.settles += 1
            shots += 1
            let before = Date()
            let shot = ScreenshotFile.capture(window)
            let captured = Date()
            let image = ScreenshotFile.pixels(shot)
            timing.capturing += captured.timeIntervalSince(before)
            timing.converting += Date().timeIntervalSince(captured)
            let bars = Date().timeIntervalSince(started) < strictSettle ? [] : ScreenshotFile.barFrames(window)
            if second, let previous, let image, ScreenshotFile.differingPixels(previous, image, bars: []) == 0 {
                return image
            }
            if let previous, let beforePrevious, let image,
               ScreenshotFile.differingPixels(previous, image, bars: bars) == 0,
               ScreenshotFile.differingPixels(beforePrevious, image, bars: bars) == 0 {
                return image
            }
            beforePrevious = previous
            previous = image
        }
        throw RenderFailure("\(sample): \(Int(settleTimeout)) 秒たっても画面が落ち着かない（動き続けている部品がある）")
    }
}

/// 配置の検査（``LayoutCheck``・揃いと高さの ``AlignCheck``）の結果から、わざと見せている崩れ（``intendedLayout``）を除いたもの。
@MainActor
private func layoutFindings(_ sample: SampleCase, _ recorder: SduiLayoutRecorder, _ window: UIWindow) -> [String] {
    (LayoutCheck.check(LayoutCheck.boxes(recorder), viewport: window.bounds) + AlignCheck.check(AlignCheck.nodes(recorder), viewport: window.bounds, heights: sample.size != .accessibility2)).filter { found in
        !(intendedLayout[sample.screen] ?? []).contains { found.contains($0) }
    }
}

/// 描画の記録（部品が使った大きさ・塗り・角丸・余白・文字の見た目を文字で書き出して比べる。#1107、``PaintRecord``）を比べる見本か。
/// 全部の見本の標準の文字の大きさのライトと、部品カタログのダーク（Android の `SampleScreenshotTest`・`SampleScreenshotNightTest` と同じ）。
private func recordsPaint(_ sample: SampleCase) -> Bool {
    sample.size == .large && !sample.narrow && !sample.wide && !sample.common && (!sample.dark || sample.app == "catalog")
}

/// 描画の記録の違い（``recordsPaint(_:)`` の見本だけ）。
@MainActor private func paintRecordFindings(_ sample: SampleCase, _ recorder: SduiLayoutRecorder, _ window: UIWindow) -> [String] {
    guard recordsPaint(sample) else { return [] }
    return PaintRecord.verify("\(sample.app)/\(sample)", paintRecordLines(recorder, window))
}

/// 描いた窓の描画の記録の行（``PaintRecord/lines(_:pixels:scale:hidden:)``）。
@MainActor private func paintRecordLines(_ recorder: SduiLayoutRecorder, _ window: UIWindow) -> [String] {
    // シートを開いた画面は、シートの下の塗りを絵から読まない（Android もパネルの窓を開いた画面は読まない）。
    let pixels = window.rootViewController?.presentedViewController == nil ? settledPixels.pixels(of: window) : nil
    return PaintRecord.lines(recorder, pixels: pixels, scale: ScreenshotFile.scale, hidden: ScreenshotFile.barFrames(window))
}

/// 文字・塗った印・アイコンが地に溶けていないかの検査（``ContrastCheck``・``FillCheck``・``IconCheck``。Android の `SampleScreenshotTest` と同じく、配置の検査と同じ所に当てる）。
/// [screen]（描いた画面の JSON）を渡すと、状態バーの帯の段差（``BandCheck``。iOS だけ）も見る。
@MainActor
private func paintFindings(_ recorder: SduiLayoutRecorder, _ window: UIWindow, screen: NSDictionary? = nil) -> [String] {
    guard let pixels = settledPixels.pixels(of: window) else { return ["文字の色の検査: 窓を撮れない"] }
    let nodes = ContrastCheck.nodes(recorder)
    return ContrastCheck.check(nodes, pixels: pixels, scale: ScreenshotFile.scale, viewport: window.bounds)
        + FillCheck.check(nodes, pixels: pixels, scale: ScreenshotFile.scale, viewport: window.bounds)
        + IconCheck.check(nodes, pixels: pixels, scale: ScreenshotFile.scale, viewport: window.bounds, hidden: ScreenshotFile.barFrames(window))
        + bandFindings(pixels, window, recorder, screen)
        + safeAreaFindings(window, recorder, screen)
}

/// 押せる部品が状態バーの帯・ホームのバーの所に掛かっていないか（``SafeAreaCheck``。iOS だけ）。[screen] は描いた画面の JSON
/// （nil なら見ない）。シート・パネルを開いた画面は見ない。OS のバーが上にある画面は上の縁を見ない。
@MainActor
private func safeAreaFindings(_ window: UIWindow, _ recorder: SduiLayoutRecorder, _ screen: NSDictionary?) -> [String] {
    guard let screen, window.rootViewController?.presentedViewController == nil else { return [] }
    let safe = window.bounds.inset(by: window.safeAreaInsets)
    let types = Dictionary(recorder.frames.map { ($0.location, $0.type) }, uniquingKeysWith: { first, _ in first })
    let nodes = recorder.frames.map { frame in
        SafeAreaCheck.Node(
            location: frame.location, type: frame.type, id: frame.id, bounds: frame.bounds,
            tappable: SafeAreaCheck.node(at: frame.location, in: screen).map(SafeAreaCheck.tappable) ?? false,
            scrolls: SafeAreaCheck.ancestors(of: frame.location).contains { types[$0].map(SafeAreaCheck.scrolling.contains) ?? false }
        )
    }
    let checksTop = !ScreenshotFile.barFrames(window).contains { $0.minY <= safe.minY + 1 }
    return SafeAreaCheck.check(nodes, safe: safe, viewport: window.bounds, checksTop: checksTop)
}

/// 状態バーの帯と画面の上端の段差（``BandCheck``）。[screen] は描いた画面の JSON（nil なら見ない）。OS のバーが上にある画面と、
/// パネル・シートを開いた画面は見ない。
@MainActor
private func bandFindings(_ pixels: ScreenshotFile.Pixels, _ window: UIWindow, _ recorder: SduiLayoutRecorder, _ screen: NSDictionary?) -> [String] {
    guard let screen else { return [] }
    let top = window.safeAreaInsets.top
    if ScreenshotFile.barFrames(window).contains(where: { $0.minY <= top + 1 }) { return [] }
    if window.rootViewController?.presentedViewController != nil { return [] }
    let reasons = recorder.frames.compactMap { frame -> String? in
        guard abs(frame.bounds.minY - top) <= 1, frame.bounds.width >= window.bounds.width - 1,
              let props = BandCheck.props(at: frame.location, in: screen) else { return nil }
        // 地を透明（アルファ 0）に塗った見出しは、帯に塗るものが無い（下の絵がそのまま見える。yozora-home の止まっている間の見出し。
        // 下の斜めのグラデーションが狭い窓で急になり、帯とすぐ下の色が違って見えた）。
        if props["material"] == nil, let background = frame.background, background.alpha == 0 { return nil }
        return BandCheck.reason(props)
    }
    guard let reason = reasons.first else { return [] }
    return BandCheck.check(pixels, bandHeight: Int((top * ScreenshotFile.scale).rounded(.down))).map { "\($0)。\(reason)" }
}

/// 帯の検査に渡す、描いた画面の JSON（読めなければ nil）。
private func bandScreen(_ sample: SampleCase) -> NSDictionary? {
    try? SampleScreens.json(sample.app, sample.screen)
}

/// わざと見せている崩れ・ふつうの折り返し（画面と、検査の結果に含まれる文字）。カタログの「固定の高さに入りきらない文字」は、高さ 44 の枠に
/// 3 行ぶんの文を入れ、収まらない行の見え方を両 OS で比べる見本（Android は切るだけで … を付けないので検査に掛からない）。
private let intendedLayout: [String: [String]] = [
    "catalog-text": ["text(body.children.0.children.2.children.1.children.0)、maxLines を書いていない"],
]

/// 落ち着くのを待つあいだ、OS のガラスのバーの上も緩めずに比べる長さ（秒。``SampleScreenshotTests`` の `settle`）。
private let strictSettle: TimeInterval = 3

/// 1 枚を撮るのにかかった時間と、落ち着くのを待って撮った回数（CI のログに出し、どこに時間がかかるかを見る）。
@MainActor private let timing = ShotTiming()

@MainActor private final class ShotTiming {
    var settles = 0
    /// 落ち着くのを待つあいだに、窓を撮るのと画素に直すのにかかった時間の合計（秒）。
    var capturing: TimeInterval = 0
    var converting: TimeInterval = 0
}

/// 描いて落ち着いたと見たときの窓の絵（``SampleScreenshotTests`` の `render` が検査の間だけ置く）。検査はこれを読み、同じ窓を撮り直さない。
@MainActor private let settledPixels = SettledPixels()

@MainActor private final class SettledPixels {
    private weak var window: UIWindow?
    private var pixels: ScreenshotFile.Pixels?

    func set(_ window: UIWindow?, _ pixels: ScreenshotFile.Pixels?) {
        self.window = window
        self.pixels = pixels
    }

    /// [window] の絵。落ち着いたときの絵があればそれを、無ければ（別の窓・置いていない）今撮る。
    func pixels(of window: UIWindow) -> ScreenshotFile.Pixels? {
        if window === self.window, let pixels { return pixels }
        return ScreenshotFile.pixels(ScreenshotFile.capture(window))
    }
}

/// 期待画像と違った・描けなかったときに、窓から作り直して撮り直す回数。
private let retries = 2

/// 期待画像と違って作り直す回数の、1 台（``ScreenshotShard``）ごとの上限。本当に多くの画面の見た目が変わった PR で、全部の画面を 3 回ずつ
/// 描いて CI の時間切れ（差分の画像が上がらない）にしない。比べるときは、揺れで作り直すのは 1 run に数画面まで。
/// 撮り直すとき（record）は、ガラスのタブのバーの 2 通りの絵が入れ替わる画面が 40 枚ほどあったので、それを
/// 作り直しで救える大きさにする（作り直しは 1 回 2〜3 秒ほど。全部の画面の見た目が変わっても数分の延びで済む）。
@MainActor private let rerenders = RerenderBudget(left: ScreenshotFile.recording ? 120 : 10)

@MainActor private final class RerenderBudget {
    var left: Int
    init(left: Int) { self.left = left }
}

/// 撮る 1 枚。`description` が画像のファイル名になる。
struct SampleCase: CustomStringConvertible {
    let app: String
    let screen: String
    let size: DynamicTypeSize
    let dark: Bool
    /// 狭い窓（``narrowWindow``）で描くか。
    var narrow = false
    /// 広い窓（``wideWindow``）で描くか。
    var wide = false
    /// 幅 390pt の窓（``commonWindow``）で描くか。
    var common = false

    var description: String {
        screen + (dark ? "-dark" : "") + (size == .large ? "" : size == .xxxLarge ? "-xxxLarge" : "-\(size)") + (narrow ? "-narrow" : "") + (wide ? "-wide" : "") + (common ? "-390" : "")
    }
}

/// 狭い画面の窓の大きさ（pt。幅 320 の iPhone。Android の `SampleNarrowTest` は 320x640dp）。
private let narrowWindow = CGSize(width: 320, height: 568)

/// 広い画面の窓の大きさ（pt。小さいタブレットの縦。Android の `SampleWideTest` と同じ 768x1024）。
private let wideWindow = CGSize(width: 768, height: 1024)

/// 幅 390pt の iPhone の窓の大きさ（pt）。スクショの機種（幅 402pt）より狭く、表の列の幅が足りなくなる。
private let commonWindow = CGSize(width: 390, height: 844)

/// 骨格の無いアプリの最初の画面（画面の履歴だけで描く）。Android の `STACK_ROOTS` と同じ。
private let stackRoots: [String: String] = {
    var roots: [String: String] = [:]
    return roots
}()

/// 骨格の無いアプリの最初の画面。表に無ければ `<アプリ>-home`。
func stackRoot(_ app: String) -> String { stackRoots[app] ?? "\(app)-home" }

/// 見本の画面の、`navigate` の `presentation`（積む以外で開く画面だけ）。見本のアプリで開いたときと同じ見た目にする。
private let presentations: [String: SduiPresentation] = [
    "catalog-modal": .modal(), "catalog-pick": .modal(),
]

/// スクロールの下の端のぼかし（iOS 26 からの scroll edge effect）を、撮るときだけ消す。下の端に重なった文字・部品の
/// ぼかし方が run ごとに 2 通りになり、同じ画面でも比べが揺れる（違う画素は画面の下の端の 60 pt ほどに集まり、
/// 色の差は 1〜10 ほど）。ぼかしは OS が描くもので、sdui-json-native の描き方ではないので、見た目のテストからは外す。
private struct HiddenBottomScrollEdge: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.scrollEdgeEffectHidden(true, for: .bottom)
        } else {
            content
        }
    }
}

/// 見本のアプリと同じ形で描く（骨格があれば下のタブ、無ければ画面の履歴）。端末の流れのテスト（``DeviceFlowTests``）も使う。
struct SampleRoot: View {
    let app: SduiAppDocument?
    /// 骨格が無いときの最初の画面。
    let stackRoot: String
    let documents: [String: SduiDocument]
    let theme: SduiTheme
    let fetcher: any SduiDataFetcher
    let navigator: NavigatorHolder
    let issues: IssueLog
    let recorders: LayoutRecorders

    var body: some View {
        Group {
            if let app {
                SduiTabHost(app: app, canOpen: { [documents] in documents[$0] != nil }) { entry, navigator in
                    screen(entry, navigator)
                }
            } else {
                SduiNavigationHost(root: stackRoot, canOpen: { [documents] in documents[$0] != nil }) { entry, navigator in
                    screen(entry, navigator)
                }
            }
        }
        .sduiTheme(theme)
        .sduiDataFetcher(fetcher)
        .sduiIssueReporter { [issues] in issues.add("\($0)") }
    }

    @ViewBuilder
    private func screen(_ entry: SduiNavigationStack.Entry, _ navigator: SduiNavigator) -> some View {
        let _ = self.navigator.keep(navigator)
        if let document = documents[entry.route] {
            PublishedScreenBody(document: document, theme: theme, params: entry.params, now: SampleScreens.fixedNow)
                .navigationBarTitleDisplayMode(.inline)
                .sduiLayoutRecording(recorders.recorder(for: entry.route))
        } else {
            let _ = issues.add("unknown route \(entry.route)")
            Text(entry.route)
        }
    }
}

/// 画面ごとの配置の記録係（``LayoutCheck``。Android の `recorders` と同じ）。
@MainActor
final class LayoutRecorders {
    private var recorders: [String: SduiLayoutRecorder] = [:]

    func recorder(for screen: String) -> SduiLayoutRecorder {
        if let recorder = recorders[screen] { return recorder }
        let recorder = SduiLayoutRecorder()
        recorders[screen] = recorder
        return recorder
    }
}

/// 最初に描いた画面の ``SduiNavigator``（そこから撮る画面を開く）。
@MainActor
final class NavigatorHolder {
    private(set) var value: SduiNavigator?

    func keep(_ navigator: SduiNavigator) {
        if value == nil { value = navigator }
    }
}

/// 描くときの報告（どのスレッドからも届きうる）。
final class IssueLog: @unchecked Sendable {
    private let lock = NSLock()
    private var issues: [String] = []

    func add(_ issue: String) {
        lock.lock()
        defer { lock.unlock() }
        issues.append(issue)
    }

    var all: [String] {
        lock.lock()
        defer { lock.unlock() }
        return issues
    }
}
