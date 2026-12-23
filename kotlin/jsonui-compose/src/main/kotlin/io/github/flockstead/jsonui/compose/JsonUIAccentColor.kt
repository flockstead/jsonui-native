package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.isSpecified

/**
 * 色を書かない部品が使う、アプリの強調の色（Material 3 の `colorScheme.primary` に当たる。iOS のアプリの Asset の `AccentColor` と同じ役）。
 * `progress`・`slider`・`toggle`・`calendar` の色・引っ張って更新の印・読み込み中の既定のくるくるが、JSON に色が無いときに使う。
 * JSON の `color`・`tint` があればそちらが勝つ。1 色で受けるので、テーマの `appearance` を固定した画面では、アプリがその見た目に合う色を渡す。
 *
 * ライブラリは Material に依存しないので、アプリのテーマの色は自動では届かない。アプリのテーマに合わせるときは、画面の外側で渡す:
 * ```
 * CompositionLocalProvider(LocalJsonUIAccentColor provides MaterialTheme.colorScheme.primary) { JsonUIView(document) }
 * ```
 * 既定は [Color.Unspecified]（渡さない）で、そのときは今までどおり Material 3 の既定の配色（baseline）の色で描く（くるくるは灰色）。
 */
public val LocalJsonUIAccentColor: ProvidableCompositionLocal<Color> = compositionLocalOf { Color.Unspecified }

/** アプリが渡した強調の色（[LocalJsonUIAccentColor]）。渡していなければ `null`。 */
@Composable
internal fun jsonUIAccent(): Color? = LocalJsonUIAccentColor.current.takeIf { it.isSpecified }
