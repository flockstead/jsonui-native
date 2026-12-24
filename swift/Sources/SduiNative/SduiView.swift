#if canImport(SwiftUI)
import Foundation
import SduiNativeCore
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// 画面ドキュメントを SwiftUI で描くエントリポイント。
///
/// ```swift
/// SduiView(document: try SduiDocument.parse(json), env: ["locale": "ja"])
///     .sduiDataFetcher(MyFetcher(api: apiClient))
///     .sduiActionHandler(MyHandler(router: router))
///     .sduiStrings(SduiStrings { key in Bundle.main.localizedString(forKey: key, value: nil, table: nil) })
///     .sduiIssueReporter { issue in logger.report(issue) }
/// ```
///
/// `state` はこのビューが持ち、画面が消えるまで残る。`env` は変われば Store に流し込む。
/// 画面の `data` は画面が出たときに読み、隠れたら取得を止める（仕様 11 節）。データソースはいつも今渡している
/// fetcher・文言の表・報告先を呼ぶ（式から呼べる関数は、初めて描いたときのものを使い続ける）。
/// 同じビューで別のドキュメントを出すときは `.id(...)` を変えて作り直してください（`state` も初めからになる）。
///
/// `restorationID` を渡すと、`state` をシーンの保存先（`SceneStorage`）に保存し、プロセスが作り直されてシーンが
/// 戻ったときだけ戻す（仕様 2.1 節）。同じプロセスの中で保存したものは戻さない。ID はシーンの中で、画面の履歴の
/// 項目ごとに一意にする（開くたびに新しい ID を作り、ナビゲーションの履歴と一緒に保存する。同じ画面を開き直すたびに
/// 同じ ID を使うと、プロセスの作り直しの後に開き直した画面にも前の値が戻りうる）。ID を変えるときは `.id(...)` も変える。
/// 戻すまで中身は描かない（ノードの `onAppear` は戻した後に走る）。上に画面を積んで隠れている間の変化は保存しない。
public struct SduiView: View {
    @StateObject private var model: SduiScreenModel
    private let env: JsonValue
    private let restorationID: String?

    /// - Parameters:
    ///   - document: パース済みの画面ドキュメント。パースの問題（`issues`）は、画面が出たときに報告に流す。
    ///   - env: 式の `env`（ロケール・ログイン状態など、アプリが決める読み取り専用の値）。
    ///   - restorationID: プロセスの作り直しの後に `state` を戻すための、シーンの中で一意な ID。`nil` なら保存しない。
    public init(document: SduiDocument, env: JsonValue = .object([:]), restorationID: String? = nil) {
        _model = StateObject(wrappedValue: SduiScreenModel(document: document, env: env))
        self.env = env
        self.restorationID = restorationID
    }

    public var body: some View {
        // env の変化は Store に流し込むだけにし、中身（`SduiScreenFrame`）は描き直さない（読むノードだけが描き直す。仕様 2.2 節）。
        // 中身をこのビューに書くと、アプリが env を変えるたびにこの body が走り、画面ごと描き直す。
        SduiScreenFrame(model: model, restorationID: restorationID)
            .onChange(of: env) { model.updateEnv($0) }
    }
}

/// ``SduiView`` の中身を包む、プロパティラッパーを持たない入れ物（同じモデル・同じ ID なら SwiftUI が body を飛ばす）。
/// `@Environment`・`@ObservedObject` を持つビューは、親の body が走るたびに作り直されて比べると違うとみなされ（`.equatable()` も効かない。
/// 2026-12-10 に macOS で確かめた）、画面ごと描き直す。それを避けるため、比べる所と中身を分ける。
struct SduiScreenFrame: View, @preconcurrency Equatable {
    let model: SduiScreenModel
    let restorationID: String?

    var body: some View {
        SduiScreenContent(model: model, restorationID: restorationID)
    }

    /// 同じモデル・同じ ID なら同じ（`env` の変化はモデルが Store に流し、読むノードだけが描き直す）。
    static func == (a: SduiScreenFrame, b: SduiScreenFrame) -> Bool {
        a.model === b.model && a.restorationID == b.restorationID
    }
}

/// ``SduiView`` の中身。
struct SduiScreenContent: View {
    @ObservedObject var model: SduiScreenModel
    let restorationID: String?

    @Environment(\.sduiActionHandler) private var handler
    @Environment(\.sduiDataFetcher) private var fetcher
    @Environment(\.sduiStrings) private var strings
    @Environment(\.sduiIssueReporter) private var report
    @Environment(\.sduiFunctions) private var functions
    @Environment(\.sduiTheme) private var theme
    @Environment(\.sduiImageProvider) private var imageProvider
    @Environment(\.sduiAsyncPlaceholder) private var asyncPlaceholder
    @Environment(\.sduiComponents) private var components
    @Environment(\.sduiNavigationPage) private var navigationPage
    @Environment(\.sduiNavigationResultSource) private var navigationResults
    @Environment(\.sduiNestedScreen) private var nested
    @Environment(\.sduiScreenSchemeSink) private var screenSchemeSink
    @Environment(\.colorScheme) private var systemScheme

    /// `focus` アクションで欄にフォーカスを移す関数（iOS だけ。ほかは `nil` で、ランナーは `actionNotHandled` にする。仕様 9 節）。
    /// モデルは弱く持つ。式の中に閉包を書くとコンパイラが型を推し量れずに止まるので、関数に分けておく。
    @MainActor
    private static func focusAction(_ model: SduiScreenModel?) -> (@MainActor (String?) async -> Bool)? {
        #if os(iOS)
        return { [weak model] id in
            guard let model else { return false }
            return await model.focusTargets.focus(id)
        }
        #else
        return nil
        #endif
    }

    var body: some View {
        let store = model.store
        // データソースが次に呼ぶものを、今の環境のものにする（描き直しの合図ではないので、描画中に書いてよい）。
        let _ = model.services.update(fetcher: fetcher, strings: strings, report: report)
        // 初めて描くときに画面の data を作り、initial を最初の描画から見せる（Store は描き直しの合図ではない）。
        let _ = model.prepareDataSources(functions: functions)
        // 描画中の報告は重ねず、描画の外で流す。アクションの実行中の報告（描画の外）はそのまま流す。
        let renderReport = model.reporter(forwardingTo: report)
        let actions = model.document.actions
        // 式と reload は、その場所から見える data の範囲で引く（仕様 11.1 節）。
        // モデルは弱く持つ（ランナーを持つ Task がモデルを生かし続けない）。
        let makeRunner: @MainActor (SduiDataScope) -> SduiActionRunner = { [weak model] dataScope in
            let runner = SduiActionRunner(
                store: store,
                actions: actions,
                // share・copy・haptic・openSettings・requestReview は、アプリのハンドラが処理しなければ OS の標準で処理する（仕様 1.3 節）。
                // 入れ子の画面から送った navigate の onResult は捨てて報告する（仕様 1.5 節）。
                handler: SduiSystemActionHandler(app: nested ? SduiNestedScreenHandler(app: handler, report: report) : handler),
                fetcher: fetcher,
                functions: functions,
                report: report,
                strings: strings,
                reload: { name in await model?.reload(name, in: dataScope) ?? .notHandled },
                loadMore: { name in await model?.loadMore(name, in: dataScope) ?? .notHandled },
                scroll: { request in await model?.scrollTargets.scroll(request) ?? .notHandled },
                swipe: { target, direction in await model?.swipeTargets.swipe(target, direction) ?? .notHandled },
                focus: Self.focusAction(model)
            )
            return runner.scoped(to: dataScope)
        }
        let screenData = SduiDataScope()
        // テーマの appearance で描く見た目を決め、その見た目の色で解釈する（仕様 15.3 節）。
        // 画面の navigation.appearance で固定した見た目（仕様 1.4 節）。テーマの appearance より勝つ。入れ子の SduiView は読まない。
        let screenScheme = nested ? nil : model.document.navigation?.appearance.fixedScheme
        let scheme = screenScheme ?? theme?.colorScheme(system: systemScheme == .dark ? .dark : .light)
        let drawTheme = scheme.flatMap { theme?.resolved(for: $0) }
        let context = SduiRenderContext(
            model: model,
            runner: makeRunner(screenData),
            scope: store.scope(functions: functions, strings: strings),
            theme: drawTheme,
            report: renderReport,
            imageProvider: imageProvider,
            asyncPlaceholder: asyncPlaceholder,
            components: components,
            dataScope: screenData,
            makeScope: { store.scope(functions: functions, data: $0, strings: strings) },
            makeRunner: makeRunner,
            // 画面ごと描き直した回。子はこれが変わると描き直す（仕様 2.2 節）。
            generation: model.nextGeneration()
        )
        // 描いたときの値を覚え、出たとき（購読を張るとき）に比べる。子より前に覚える（onAppear などに移すと、子を描いてから覚えるまでの書き込みを見逃す）。
        let _ = model.markDrawn()
        // 画面の navigation を描き直すたびに評価し、標準のバーに出す（仕様 1.4 節）。ボタンはこの画面のモデルで実行する。
        // 画面の中の部品として描いた入れ子の SduiView は、バーに何も付けない。
        // バーの式が env.now・state を読んでも、時刻が進む・state が変わるたびにバーだけ評価し直す（画面全体は描き直さない。仕様 2.2・5.4 節）。
        let navigation = nested ? nil : model.document.navigation
        let barRunner = context.runner
        let onBarTap: @MainActor (SduiNavigationBar.Item) -> Void = { [weak model] item in
            model?.triggerNavigationItem(item, runner: barRunner)
        }
        let searchStore = model.store
        let searchActions = SduiNavigationSearchActions(
            current: { SduiNavigationBar.Search.text(of: searchStore.value(at: $0.bind)) ?? "" },
            input: { [weak model] input, search in
                model?.commitNavigationSearch(input, search: search, runner: barRunner, report: renderReport)
            },
            submit: { [weak model] search in model?.triggerNavigationSearch(search.onSubmit, event: "onSubmit", runner: barRunner) },
            cancel: { [weak model] search in model?.cancelNavigationSearch(search, runner: barRunner, report: renderReport) }
        )
        // `body` が何も描かない間（`visible` が偽・項目の無い list など）も、いつも 1 つある View にする。SwiftUI は描くものの無い View の
        // `onAppear` を呼ばないので、包まないと `data` の取得が始まらず、`data` を待つ `body` はいつまでも出ない。
        let content = ZStack {
            SduiNodeView(node: model.document.body, location: "body", locals: [:], itemKeys: [], context: context)
        }
            .environment(\.sduiNestedScreen, true)
            .onAppear {
                // ホストの画面なら、閉じるボタン（×）を出すか・誰が描くかを伝える（どちらも式で変わらない）。
                if !nested {
                    navigationPage?.backHidden = model.document.navigation?.back == .hidden
                    navigationPage?.drawsClose = model.document.navigation?.hasLeadingActions == true
                }
                model.start()
                if model.takeParseIssues(), let report {
                    model.document.issues.forEach(report)
                }
            }
            .onDisappear { model.stop() }
            // 背景にいる間は env.now を進めず、動画も止める（仕様 5.4・13 節）。UIKit のアプリに載せた画面でも分かるように、窓のシーンも見る。
            .modifier(SduiForegroundReader { [weak model] active in model?.setActive(active) })
            .modifier(SduiVideoOverlay(videos: model.videos))
            // スクロールしたらキーボードを下げる（指に合わせて下がる。仕様 13.1 節）。中のスクロールすべてに効く。
            .scrollDismissesKeyboard(.interactively)
        // 戻すまで中身を出さない画面でも、最初のフレームからバーを決める（push の途中でバーがちらつかない）。
        Group {
            if let restorationID {
                SduiRestorationHost(model: model, id: restorationID, report: renderReport) { content }
            } else {
                content
            }
        }
        .modifier(SduiLiveNavigationBar(
            now: model.nowTicker, env: model.anyEnvTicker, state: model.anyStateTicker, data: model.anyDataTicker, navigation: navigation, context: context, onTap: onBarTap, search: searchActions
        ))
        // 開いた画面が返した結果で、navigate の onResult をこの画面のモデルで実行する（仕様 1.5 節。入れ子の SduiView は受け取らない）。
        .modifier(SduiNavigationResultReceiver(results: nested ? nil : navigationResults) { [weak model] delivery in
            model?.trigger(
                // ゲートは列ごと（列の concurrency・debounceMs をその列のものにし、別の navigate の結果を捨てない）。
                delivery.onResult, at: SduiNavigationResultReceiver.location,
                gateKey: "\(SduiNavigationResultReceiver.location)#\(delivery.onResult.hashValue)",
                locals: ["result": delivery.result], runner: barRunner
            )
        })
        // 画面（navigation.appearance。仕様 1.4 節）かテーマで見た目を固定したら、中の既定の色（文字・入力など）もその見た目で描く。
        // バー・タブのバー・状態バーは、標準のホストが下の層のいちばん上の画面の見た目で描く（ここからホストに伝える）。
        .modifier(SduiFixedColorScheme(scheme: screenScheme ?? theme?.fixedScheme, preferred: false))
        .modifier(SduiScreenSchemeReporter(scheme: screenScheme, sink: nested ? nil : screenSchemeSink))
    }

}

/// ホストの画面全体（ウィンドウ・シート）の見た目（`preferredColorScheme`）。`scheme` が `nil` なら端末の見た目。
///
/// 一度見た目を固定したウィンドウは、`preferredColorScheme(nil)` に戻しても固定した見た目のまま残る（iOS で確かめた）。
/// そのため、固定したことがあれば、外すときは端末の見た目（画面の traitCollection。ウィンドウの上書きを受けない）を明示する。
/// 端末の見た目を切り替えたとき（コントロールセンターなど。アプリは一度非アクティブになる）にも読み直す。
struct SduiHostColorScheme: ViewModifier {
    let scheme: SduiColorScheme?
    @State private var overridden = false
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        let fixed: ColorScheme? = scheme.map { $0 == .dark ? .dark : .light }
        // scenePhase を読む（戻ったときに端末の見た目を読み直す）。
        let _ = scenePhase
        content
            .preferredColorScheme(fixed ?? (overridden ? Self.deviceScheme : nil))
            .onAppear { if fixed != nil { overridden = true } }
            .onChange(of: scheme) { if $0 != nil { overridden = true } }
    }

    /// 端末の見た目（アプリの上書きを受けない、画面の traitCollection）。分からなければ `nil`。
    @MainActor
    private static var deviceScheme: ColorScheme? {
        #if os(iOS)
        let screen = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.screen }.first
        switch screen?.traitCollection.userInterfaceStyle {
        case .dark?: return .dark
        case .light?: return .light
        default: return nil
        }
        #else
        return nil
        #endif
    }
}

/// 画面の見た目をホストに伝える（出たとき・変わったとき。`sink` が無ければ何もしない）。
struct SduiScreenSchemeReporter: ViewModifier {
    let scheme: SduiColorScheme?
    let sink: SduiScreenSchemeSink?

    func body(content: Content) -> some View {
        content
            .onAppear { sink?.report(scheme) }
            .onChange(of: scheme) { sink?.report($0) }
    }
}

/// テーマで固定した見た目（`nil` なら端末のまま。何も付けない）を、中のビューの `colorScheme` にする。
/// `preferred` なら、画面全体（最も近いプレゼンテーション。ふつうはウィンドウ）の見た目にする（`preferredColorScheme`）。
struct SduiFixedColorScheme: ViewModifier {
    let scheme: SduiColorScheme?
    let preferred: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        let colorScheme: ColorScheme? = scheme.map { $0 == .dark ? .dark : .light }
        if preferred {
            // 枝で分けない（いちばん上の画面の見た目で固定・解除が切り替わっても、中の画面を作り直さない）。
            content.preferredColorScheme(colorScheme)
        } else if let colorScheme {
            content.environment(\.colorScheme, colorScheme)
        } else {
            content
        }
    }
}

/// `restorationID` のある画面の `state` を `SceneStorage` に保存して戻す（仕様 2.1 節）。保存先をここに閉じ込め、
/// 書いても `SduiView` の本体を描き直さない。戻すまでは中身を出さない。
struct SduiRestorationHost<Content: View>: View {
    @ObservedObject var model: SduiScreenModel
    let report: SduiIssueReporter?
    let content: () -> Content
    /// 保存した state（`<プロセスの印>\n<SduiStateSnapshot.encode の文字列>`）。
    @SceneStorage private var saved: String

    init(model: SduiScreenModel, id: String, report: SduiIssueReporter?, @ViewBuilder content: @escaping () -> Content) {
        self.model = model
        self.report = report
        self.content = content
        _saved = SceneStorage(wrappedValue: "", Self.storagePrefix + id)
    }

    /// 保存先の鍵の頭（アプリの SceneStorage の鍵とぶつけない）。
    static var storagePrefix: String { "io.github.flockstead.sdui.state." }
    /// このプロセスの印。保存したときと違えば、プロセスが作り直されたとみなして戻す。
    static var processToken: String { SduiProcessToken.value }

    var body: some View {
        if model.restoreChecked {
            content()
                .onAppear(perform: save)
                .onDisappear(perform: save)
                .onChange(of: model.revision) { _ in save() }
                // state だけが変わったときは revision が進まない（仕様 2.2 節）。合図の購読は包みに分ける（この body を描き直さない）。
                .modifier(SduiStateSaver(ticker: model.anyStateTicker, save: save))
        } else {
            Color.clear.onAppear {
                model.restore(from: Self.restorable(saved, token: Self.processToken), report: report)
            }
        }
    }

    /// 今の state を保存する。同じ文字列なら書かない。大きすぎて保存できなければ、保存した値も消す。
    private func save() {
        let state = model.store.value(at: JsonPath([SduiStore.stateScope]))
        let text = SduiStateSnapshot.encode(initial: model.document.state, state: state, report: report)
        let next = text.map { Self.processToken + "\n" + $0 } ?? ""
        if next != saved { saved = next }
    }

    /// 保存した値のうち、戻してよいもの（`token` と違うプロセスで保存したもの）の JSON。同じプロセスで保存したもの・
    /// 形の違うものは戻さない。
    static func restorable(_ saved: String, token: String) -> String? {
        guard let newline = saved.firstIndex(of: "\n") else { return nil }
        guard saved[..<newline] != token[...] else { return nil }
        return String(saved[saved.index(after: newline)...])
    }
}

/// `state` のどこかが変わったら保存する（`SduiRestorationHost`）。`ViewModifier` の `content` は描き直さないので、
/// 合図が進んでも中の画面は描き直さない。
struct SduiStateSaver: ViewModifier {
    @ObservedObject var ticker: SduiRedrawTicker
    let save: () -> Void

    func body(content: Content) -> some View {
        content.onChange(of: ticker.tick) { _ in save() }
    }
}

/// プロセスごとの印（起動のたびに変わる）。
private enum SduiProcessToken {
    static let value = UUID().uuidString
}
#endif
