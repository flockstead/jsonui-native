# 既存のアプリとの共存

既存のアプリを一度に置き換えず、画面の一部・画面 1 つずつ sdui-json-native に移すための使い方です。

## アプリの画面の一部に埋める

`SduiView` はふつうのビュー・Composable なので、アプリの画面のどこにでも置けます。

```swift
ScrollView {
    VStack(spacing: 16) {
        HomeHeader()                       // アプリの部品
        SduiView(document: campaignBlock) // サーバから差し替えるブロック
        RecommendedItems()                 // アプリの部品
    }
}
```

```kotlin
Column(Modifier.verticalScroll(rememberScrollState())) {
    HomeHeader()
    SduiView(campaignBlock)
    RecommendedItems()
}
```

- 大きさは中身で決まります（親いっぱいには広がりません）。横いっぱいにしたいときは、ブロックのルートに `"width": "fill"` を書きます。
- 外側が縦にスクロールするなら、ブロックの JSON に縦の `scroll`・`list`・`grid` を置かないでください。落ちはしませんが、`scroll` はスクロールせずに並べるだけになり、`list`・`grid` は見えていない項目まで全部作ります（[仕様 13 節](../spec/schema-v1.md)）。
- ブロックごとに `state` を持ちます。ブロックどうしで値は共有しません。共有したい値は、アプリが `env` で渡します（読み取り専用）。
- 画面を JSON ごと取得するなら `SduiScreenView`（[導入ガイド](getting-started.md)）を、同じように埋められます。

## 画面を 1 つずつ入れる（UIKit・Fragment・Activity のアプリ）

アプリ全体を sdui-json-native の作りに変えなくても、既存のナビゲーションの中に sdui-json-native の画面を 1 つだけ置けます。`SduiScreenView` は SwiftUI の View・Compose の Composable なので、UIKit なら `UIHostingController` で、Fragment・Activity なら `ComposeView`・`setContent` で包みます。

最小の設定は 2 つです。

- 画面（と画面の `data`）を取得する fetcher（[導入ガイド](getting-started.md)の「データの取得」）
- `navigate`・`back` を受けて、アプリのナビゲーションで移るハンドラ

テーマ・画像・文言などは無くても描けます（OS 標準の見た目になり、`image` は場所だけ取ります）。アプリのデザインシステムに合わせるときは、色・余白・ボタンのスタイルをテーマで渡します（[導入ガイド](getting-started.md)の「テーマ」）。

設定は 1 つの値にまとめて、画面ごとに渡します。iOS は `SduiConfiguration` と `.sduiConfiguration(_:)`、Compose は `SduiConfiguration(…) { }` です。

```swift
// アプリで 1 つ作っておく
let sdui = SduiConfiguration(
    dataFetcher: AppFetcher(api: apiClient),
    actionHandler: AppSduiRouter(navigationController: navigationController),
    theme: appTheme,
    issueReporter: { issue in logger.report(issue) }
)

// 既存の UINavigationController に 1 画面として積む
let screen = SduiScreenView(request: ["screen": "campaign"], fallback: bundledCampaign)
    .sduiConfiguration(sdui)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) // 中身が短い画面も上から置く
navigationController.pushViewController(UIHostingController(rootView: screen), animated: true)
```

```kotlin
// 既存の Fragment に 1 画面として置く（Activity なら setContent { … } に同じものを書く）
class CampaignFragment : Fragment() {
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View =
        ComposeView(requireContext()).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                SduiConfiguration(
                    dataFetcher = remember { AppFetcher(apiClient) },
                    actionHandler = remember { AppSduiRouter(findNavController()) },
                    theme = appTheme,
                    issueReporter = { issue -> logger.report(issue) },
                ) {
                    SduiScreenView(request = JsonValue.Object(mapOf("screen" to JsonValue.Str("campaign"))))
                }
            }
        }
}
```

- `state` は Fragment の ViewModelStore に置かれるので、回転や戻ったときにも残ります。iOS でプロセスの作り直しの後にも戻すには、`restorationID` を渡します（`UIHostingController` で UIKit に載せた画面で、アプリが終わらされた後に戻るかは未確認です）。
- Android で、1 つの Fragment・Activity に `ComposeView` を 2 つ以上置くときは、それぞれに別の `id` を付けます（XML に置くか `id = R.id.…`）。付けないと、2 つ目の画面の `state` は回転で初めに戻ります（Compose の決まり）。
- Android で、Fragment を `hide` / `show` で切り替えるアプリ（下のタブなど）では、隠した画面も動き続けます。`onHiddenChanged` で覚えた値を見て、隠れている間は `LocalSduiScreenVisibility` に `SduiScreenVisibility.HIDDEN` を渡すと、`onDisappear` が走り、データの取得・動画・カウントダウンが止まります（`replace` で入れ替えるなら要りません）。
- 行き先が sdui-json-native の画面でもアプリの画面でも、ハンドラが `navigate` の `route` を見てアプリの画面を開きます（下の「アプリのナビゲーションで移る」）。知らない `route` は `failed` にして落とさないでください。
- sdui-json-native の画面の `back` もハンドラに届きます。`back` の `result`（[仕様 1.5 節](../spec/schema-v1.md)）は、そのまま開いた側のアプリの画面に渡せます（UIKit ならデリゲート・クロージャ、Android なら Fragment Result API など）。開いた側も sdui-json-native の画面で、`onResult` で受けたいときは、下の「開いた画面から結果を受け取る」を使います。
- 画面の `navigation` のタイトルとボタンは、UIKit では何もしなくても `UINavigationController` のバーに出ます（`UIHostingController` の `navigationItem` に写ります）。Fragment・Activity では、`rememberSduiNavigationBarState()` で作った値を `LocalSduiNavigationBarState` で渡して受け、`SduiTopAppBar`（`sdui-json-native-compose-navigation`）に出します。動く見本は、見本アプリの一覧の「既存のアプリに入れる」（iOS は `examples/ios/Sources/UIKitEmbedding.swift`、Android は `examples/android/.../EmbeddedCampaign.kt`。同じ JSON の `examples/shared/embedded-campaign.json`）です。

```swift
@MainActor
final class AppSduiRouter: SduiActionHandler {
    weak var navigationController: UINavigationController?
    var onResult: ((JsonValue) -> Void)?   // 開いた側のアプリの画面が受け取る

    init(navigationController: UINavigationController) { self.navigationController = navigationController }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .navigate(route, params, _, _):
            guard let name = route.stringValue, let controller = AppScreens.make(name, params: params) else {
                return .failed(SduiError("unknown route"))
            }
            navigationController?.pushViewController(controller, animated: true)
            return .handled()
        case let .back(result):
            if let result { onResult?(result) }
            navigationController?.popViewController(animated: true)
            return .handled()
        default:
            return .notHandled
        }
    }
}
```

## 画面の移動とバー

画面の移り方は 2 つから選べます。

- **ライブラリ標準の遷移に任せる**（[仕様 1.5 節](../spec/schema-v1.md)）。`SduiNavigationHost` が `navigate`・`back` を受けて、iOS は `NavigationStack` とシート、Android は Navigation 3（`sdui-json-native-compose-navigation`）で移ります。画面のタイトル・ボタン・← と × も標準のバーに出ます。アプリは `route` ごとに画面を返すだけです。アプリのコードから移るときは、画面と一緒に渡る `SduiNavigator` を使います。開かない `route`（`canOpen` が `false`）と、最初の画面での `back`、ほかのアクションは、アプリのハンドラに届きます。

  ```swift
  SduiNavigationHost(root: "home", canOpen: { routes.contains($0) }) { entry, navigator in
      MyScreen(route: entry.route, params: entry.params)
  }
  .sduiActionHandler(MyHandler())
  ```

  ```kotlin
  SduiConfiguration(actionHandler = MyHandler()) {
      SduiNavigationHost(root = "home", canOpen = { it in routes }) { entry, navigator ->
          MyScreen(entry.route, entry.params)
      }
  }
  ```

- **アプリのナビゲーションで移る。** `navigate`・`back` はアプリのハンドラに届くので、アプリのナビゲーション（`NavigationStack` / Navigation Compose）で移ります。行き先はアプリの画面でも、別の sdui-json-native の画面でもかまいません。

```swift
case let .navigate(route, _, presentation, _):
    // 4 つめは onResult（開いた画面が back の result で値を返したときの列）。開いた画面で実行するには、下の
    // 「開いた画面から結果を受け取る」のように、自分の履歴に預けて SduiView に渡す。
    // 画面の移り方（standard・none・fade）は presentation.transition。
    guard let name = route.stringValue, let destination = AppRoute(sdui: name) else { return .failed(SduiError("unknown route")) }
    switch presentation {
    case .modal:
        sheet = destination
    case let .sheet(style):
        // 下から出るシート。style.detents（medium・large）を .presentationDetents に渡す。
        sheet = destination
        detents = Set(style.detents.map { $0 == .medium ? PresentationDetent.medium : .large })
    case .root:
        // 開いているモーダルを閉じ、履歴を消して行き先だけにする（戻る操作で前の画面に戻れない）。
        sheet = nil
        path = destination.isHome ? [] : [destination]
    case .push:
        path.append(destination)
    }
    return .handled()
```

```kotlin
is SduiAction.Navigate -> {
    // Navigation Compose は知らない route で例外を投げるので、アプリの行き先の表で引いてから移る。
    val destination = action.route.stringValue?.let(AppRoute::fromSdui)
        ?: return@SduiActionHandler SduiActionResult.Failed(SduiError("unknown route"))
    when (val presentation = action.presentation) {
        // 下から出るシート（ModalBottomSheet などで出す）。止まれる高さは presentation.sheet.detents。
        is SduiPresentation.Sheet -> openSheet(destination, presentation.sheet)
        // 履歴を消して行き先だけにする（戻る操作で前の画面に戻れない）。
        SduiPresentation.Root -> navController.navigate(destination.route) {
            popUpTo(navController.graph.id) { inclusive = true }
            launchSingleTop = true
        }
        is SduiPresentation.Push, is SduiPresentation.Modal -> navController.navigate(destination.route)
    }
    SduiActionResult.Handled()
}
```

- **開いた画面から結果を受け取る。** `navigate` に `onResult` があれば、開いた画面が `back` の `result` で返した値で、開いた側の画面がその列を実行します（[仕様 1.5 節](../spec/schema-v1.md)）。標準の遷移では何もしなくても動きます。アプリのナビゲーションで移るときは、履歴の決め方をライブラリの `SduiNavigationStack` に任せ（`navigate` に `onResult` を付けて預け、`back(result:)` で返す）、画面ごとに「受け取っていない結果があるか」と「受け取る」を `SduiNavigationResults` として `SduiView` に渡します。iOS は `.sduiNavigationResults(_:)`、Compose は `LocalSduiNavigationResults` です。中に入れ子にした `SduiView` は受け取りません。

  ```swift
  struct AppResults: SduiNavigationResults {
      @Binding var stack: SduiNavigationStack   // アプリの @State の履歴
      let id: Int                                 // この画面の履歴の項目（Entry.id）
      var hasPending: Bool { stack.pendingResult?.entryID == id }
      func take() -> SduiNavigationStack.ResultDelivery? { stack.takeResult(for: id) }
  }

  SduiView(document: document).sduiNavigationResults(AppResults(stack: $stack, id: entry.id))
  ```

  ```kotlin
  class AppResults(private val stack: MutableState<SduiNavigationStack>, private val id: Long) : SduiNavigationResults {
      override val hasPending: Boolean get() = stack.value.pendingResult?.entryId == id
      override fun take(): SduiNavigationStack.ResultDelivery? =
          stack.value.takeResult(id)?.let { (delivery, next) -> stack.value = next; delivery }
  }

  CompositionLocalProvider(LocalSduiNavigationResults provides remember(entry.id) { AppResults(stack, entry.id) }) {
      SduiView(document)
  }
  ```

- ナビゲーションバー・ツールバー・タブバーはアプリのものを使います。画面ドキュメントに `navigation`（[仕様 1.4 節](../spec/schema-v1.md)）があれば、sdui-json-native の画面のタイトルと左右のボタンはそのバーに出ます。
  - iOS: `SduiView` が自分に `navigationTitle`・`toolbar` を付けるので、`NavigationStack` の中に置くだけで標準のバーに出ます。`navigation` の無い画面には何も付けないので、アプリが外から付けたものがそのまま出ます。`navigation` のある画面はタイトルを持ちます（`title` が無ければ空のタイトル）。macOS では何も付けません。
  - Compose: 画面の中から外のバーを決める仕組みが無いので、`LocalSduiNavigationBarState` を渡さないと `navigation` は使われません（報告もしません）。`SduiNavigationBarState` を画面ごとに作って `LocalSduiNavigationBarState` で渡し、バーを描く側がその `bar` を読みます。Material 3 の TopAppBar で描くなら `sdui-json-native-compose-navigation` の `SduiTopAppBar` が使えます（左端の ← と × はアプリが履歴を見て `navigationIcon` で選びます）。バーを自分で描くなら、右のボタンは `bar.items`、左のボタンは `bar.leadingItems` を並べ、押されたら `tap(item)` を呼びます。題は、`showsTitleImage` が真なら `TitleImage()`、偽なら `bar.title` を描きます。

    ```kotlin
    val navigationBar = rememberSduiNavigationBarState()
    Column {
        SduiTopAppBar(navigationBar, navigationIcon = SduiNavigationIcon.BACK, onNavigationIcon = { backStack.removeLastOrNull() })
        CompositionLocalProvider(LocalSduiNavigationBarState provides navigationBar) { SduiView(document) }
    }
    ```
  - バーのボタンを押すと、その画面の `onTap` を画面のモデルで実行します（ハンドラに届くのは中の `navigate` などのアクションです）。戻る・閉じるはアプリの履歴の操作で、アクションは実行しません。
- `presentation`（型は `SduiPresentation`）は `push`（既定）・`modal`・`sheet`・`root` のどれかです。`sheet` は下から出るシートで、止まれる高さ（`medium`・`large`）を値に持ちます。画面の移り方（`transition`）は `push`・`modal` が持ちます。`root` はログアウトのあとにホームへ戻すときなどに使い、開いているモーダルを閉じて履歴を消します（[仕様 1.3 節](../spec/schema-v1.md)）。ログアウトの処理そのものは、その前に `custom` でアプリに頼みます（`[{ "type": "custom", "name": "logout" }, { "type": "navigate", "route": "home", "presentation": "root" }]`）。
- 行き先の名前はサーバの JSON が決めるので、知らない名前は `failed`（報告に流れる）にして、落とさないでください。
- 上に画面を積んで戻ったとき、下の sdui-json-native の画面の `state` はそのまま残ります（iOS はビューの状態、Compose は画面の履歴の項目ごとの ViewModel）。プロセスが作り直された後にも戻すには、iOS は履歴の項目ごとに一意な `restorationID` を渡します（`UIHostingController` で UIKit に載せた画面で戻るかは未確認です）。Compose は保存した状態から自動で戻ります。

## sdui-json-native の中にアプリの部品を出す

アプリの既存のビュー・Composable は、カスタムコンポーネントとして `type` に登録すると、JSON から置けます（[カスタムコンポーネント](custom-components.md)）。

```json
{ "type": "nativeBadge", "props": { "label": "アプリの部品（ネイティブ）" } }
```

登録の無い古いアプリに新しい `type` を配信すると、そのノードは描かれず、`invalidNode` が報告されます。新しい部品を使う JSON は、部品を入れた版のアプリにだけ配信してください（`env` に版を渡し、`visible` で出し分ける方法もあります）。
