package io.github.flockstead.sdui.example

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import io.github.flockstead.sdui.compose.LocalSduiAccentColor

/**
 * サンプルの一覧と画面を 1 つの Activity で出す。端末のライト・ダークに合わせて描く（テーマの色は `@color/…` の
 * `{light, dark}`、骨格で `appearance` を固定したアプリはその見た目）。
 *
 * `sdui-example://…` の URL（マニフェストの intent-filter）で起動・前に出たら、その URL を [SampleApp] に渡す
 * （`singleTop` なので、動いているときは [onNewIntent] に来る）。
 */
class MainActivity : ComponentActivity() {
    /** OS から届いた、まだ開いていない URL。[SampleApp] が開き終えたら消す（同じ URL を続けて開けるように）。 */
    private var link by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        // 作り直し（回転など）では、起動の URL をもう一度開かない（履歴はホストが戻す）。
        if (savedInstanceState == null) link = intent?.dataString
        // targetSdk 35 以上では端から端まで描く。システムバーとキーボードの分は SampleApp で空ける
        // （システムバーの文字・アイコンの明暗は SampleApp が下の色から決める）。
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            // 背景はアプリが塗る（sdui-json-native は背景を塗らない）。
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme()) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    // 色を書かない progress・slider などと読み込み中のくるくるを、アプリのテーマの色にする。
                    CompositionLocalProvider(LocalSduiAccentColor provides MaterialTheme.colorScheme.primary) {
                        SampleApp(link = link, onLink = { _, _ -> link = null })
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.dataString?.let { link = it }
    }
}
