import SduiNative
import SwiftUI
import UIKit

/// 既存の UIKit のアプリに、sdui-json-native の画面を 1 つだけ入れる形の見本（#893。ガイドは `docs/guide/coexistence.md`）。
///
/// アプリの画面（`CampaignHostViewController`）は `UINavigationController` の最初の画面で、ボタンで JSON の画面
/// （同梱の `embedded-campaign.json`。Android の `EmbeddedCampaignFragment` と同じ JSON）を `UIHostingController` で積む。
/// JSON の `navigation` のタイトルとボタンは、包む物を足さなくても UIKit のバーに出る（SwiftUI の `navigationTitle`・
/// `toolbar` が積んだ画面の `navigationItem` に写る）。JSON の `back` はアプリのハンドラ（`CampaignRouter`）が受け、
/// `result` を開いた画面に渡してから UIKit の履歴を 1 つ戻す。
final class CampaignHostViewController: UIViewController {
    /// JSON の画面が `back` で返した結果を出す欄。
    let resultLabel = UILabel()
    /// 閉じる（SwiftUI の一覧に戻る）。nil なら閉じるボタンを出さない（テストで単独に使う）。
    private let close: (() -> Void)?

    init(close: (() -> Void)? = nil) {
        self.close = close
        super.init(nibName: nil, bundle: nil)
        title = "UIKit のアプリ"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        if close != nil {
            navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.close?() })
        }
        resultLabel.text = "まだ応募していません"
        resultLabel.textColor = .secondaryLabel
        resultLabel.numberOfLines = 0
        resultLabel.textAlignment = .center
        var configuration = UIButton.Configuration.filled()
        configuration.title = "キャンペーンを開く"
        let open = UIButton(configuration: configuration, primaryAction: UIAction { [weak self] _ in self?.openCampaign() })
        let stack = UIStackView(arrangedSubviews: [resultLabel, open])
        stack.axis = .vertical
        stack.spacing = 16
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    /// JSON の画面を積む。読めなければ（同梱の JSON なので起きないはず）欄に出して積まない。
    func openCampaign() {
        // 積むアニメーションの間の 2 度押しで、同じ画面を 2 枚積まない。
        guard navigationController?.topViewController === self else { return }
        guard let document = Self.campaignDocument() else {
            resultLabel.text = "キャンペーンの画面を読めません"
            return
        }
        let router = CampaignRouter(host: self)
        let hosting = UIHostingController(rootView: SduiView(document: document).sduiActionHandler(router))
        navigationController?.pushViewController(hosting, animated: true)
    }

    /// JSON の画面が `back` で戻った。結果があれば欄に出し、UIKit の履歴を JSON の画面の前まで戻す。
    func campaignFinished(result: JsonValue?) {
        if let entry = result?["entry"]?.stringValue {
            resultLabel.text = "応募しました（\(entry)）"
            resultLabel.textColor = .label
        }
        navigationController?.popToViewController(self, animated: true)
    }

    /// 同梱の `embedded-campaign.json`。
    static func campaignDocument() -> SduiDocument? {
        guard let url = Bundle.main.url(forResource: "embedded-campaign", withExtension: "json") else {
            print("SduiNative: embedded-campaign.json が無い")
            return nil
        }
        do {
            return try SduiDocument.parse(Data(contentsOf: url))
        } catch {
            print("SduiNative: embedded-campaign.json を読めない:", error)
            return nil
        }
    }
}

/// JSON の画面のアクションのうち、遷移を UIKit の履歴に写すアプリのハンドラ。ほかはライブラリの既定に任せる。
@MainActor
final class CampaignRouter: SduiActionHandler {
    private weak var host: CampaignHostViewController?

    init(host: CampaignHostViewController) {
        self.host = host
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .back(result):
            host?.campaignFinished(result: result)
            return .handled()
        default:
            return .notHandled
        }
    }
}

/// SwiftUI の一覧から全画面で出す、UIKit のアプリの入れ物。
struct UIKitEmbeddingSample: UIViewControllerRepresentable {
    let close: () -> Void

    func makeUIViewController(context _: Context) -> UINavigationController {
        UINavigationController(rootViewController: CampaignHostViewController(close: close))
    }

    func updateUIViewController(_: UINavigationController, context _: Context) {}
}
