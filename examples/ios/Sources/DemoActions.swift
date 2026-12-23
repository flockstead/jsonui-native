import JsonUI

/// サンプルの画面が `custom` で呼ぶアプリの処理（`JsonUIAppActions` で型として受ける。Android の `DemoAction` と同じ宣言）。
/// case の名前が JSON の `name`、値のラベルが `params` のキー。ここに無い名前（エディタで公開した画面の `custom` など）は、
/// 外側の `DemoHandler` が受ける。処理は出した知らせの文言を返し、画面の `onSuccess` が `result` で読む（部品カタログの
/// 「アプリのアクション」の画面）。
enum DemoAction: JsonUIAppAction {
    case showToast(message: String)
    case share(id: String)
    case play(id: String)
    case openMap(query: String)
    case openDrawer
    case attachFile
    case pickPhoto
    case pickLocation
    case openSettings
    case openPaymentSettings
    case cast
    case logout

    /// case の名前の全部（`examples/shared/capabilities.json` と突き合わせる）。Swift は enum の case を列挙できないので、
    /// case を足したらここにも足す（足し忘れると、宣言に足し忘れた名前を CapabilitiesContractTests が見つけられない）。
    static let names = [
        "showToast", "share", "play", "openMap", "openDrawer", "attachFile",
        "pickPhoto", "pickLocation", "openSettings", "openPaymentSettings", "cast", "logout",
    ]

    /// サンプルでは処理の代わりに知らせを出す。本物のアプリでは、ここで共有シート・再生・ログアウトなどをする。
    var message: String {
        switch self {
        case let .showToast(message): message
        case let .share(id): "共有: \(id)"
        case let .play(id): "再生: \(id)"
        case let .openMap(query): "地図を開く: \(query)"
        case .openDrawer: "メニューを開く"
        case .attachFile: "ファイルを添付する"
        case .pickPhoto: "写真を選ぶ"
        case .pickLocation: "場所を選ぶ"
        case .openSettings: "設定を開く"
        case .openPaymentSettings: "支払いの設定を開く"
        case .cast: "キャストする"
        case .logout: "ログアウトしました"
        }
    }
}
