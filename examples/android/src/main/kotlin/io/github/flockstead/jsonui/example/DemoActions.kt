package io.github.flockstead.jsonui.example

import io.github.flockstead.jsonui.serialization.JsonUIAppAction
import kotlinx.serialization.Serializable

/**
 * サンプルの画面が `custom` で呼ぶアプリの処理（`jsonUIAppActions` で型として受ける。iOS の `DemoAction` と同じ宣言）。
 * 子のクラスの名前（先頭を小文字）が JSON の `name`、プロパティが `params` のキー。ここに無い名前（エディタで公開した画面の
 * `custom` など）は、`demoHandler` が受ける。処理は出した知らせの文言を返し、画面の `onSuccess` が `result` で読む（部品カタログの
 * 「アプリのアクション」の画面）。
 */
@Serializable
sealed interface DemoAction : JsonUIAppAction {
    @Serializable data class ShowToast(val message: String) : DemoAction

    @Serializable data class Share(val id: String) : DemoAction

    @Serializable data class Play(val id: String) : DemoAction

    @Serializable data class OpenMap(val query: String) : DemoAction

    @Serializable data object OpenDrawer : DemoAction

    @Serializable data object AttachFile : DemoAction

    @Serializable data object PickPhoto : DemoAction

    @Serializable data object PickLocation : DemoAction

    @Serializable data object OpenSettings : DemoAction

    @Serializable data object OpenPaymentSettings : DemoAction

    @Serializable data object Cast : DemoAction

    @Serializable data object Logout : DemoAction
}

/** サンプルでは処理の代わりに知らせを出す。本物のアプリでは、ここで共有シート・再生・ログアウトなどをする。 */
internal val DemoAction.message: String
    get() = when (this) {
        is DemoAction.ShowToast -> message
        is DemoAction.Share -> "共有: $id"
        is DemoAction.Play -> "再生: $id"
        is DemoAction.OpenMap -> "地図を開く: $query"
        DemoAction.OpenDrawer -> "メニューを開く"
        DemoAction.AttachFile -> "ファイルを添付する"
        DemoAction.PickPhoto -> "写真を選ぶ"
        DemoAction.PickLocation -> "場所を選ぶ"
        DemoAction.OpenSettings -> "設定を開く"
        DemoAction.OpenPaymentSettings -> "支払いの設定を開く"
        DemoAction.Cast -> "キャストする"
        DemoAction.Logout -> "ログアウトしました"
    }
