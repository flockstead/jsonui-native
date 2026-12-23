package io.github.flockstead.sdui.example

import android.os.Bundle
import android.util.Log
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.core.os.bundleOf
import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import androidx.fragment.app.commit
import androidx.fragment.app.setFragmentResult
import androidx.fragment.app.setFragmentResultListener
import io.github.flockstead.sdui.compose.LocalSduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.compose.navigation.SduiNavigationIcon
import io.github.flockstead.sdui.compose.navigation.SduiTopAppBar
import io.github.flockstead.sdui.compose.rememberSduiNavigationBarState
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument

/**
 * 既存の Fragment のアプリに、sdui-json-native の画面を 1 つだけ入れる形の見本（#893。ガイドは `docs/guide/coexistence.md`）。
 *
 * アプリの画面（[CampaignHostFragment]）から、JSON の画面（[EmbeddedCampaignFragment]。アセットの `embedded-campaign.json`。
 * iOS の `CampaignHostViewController` と同じ JSON）を Fragment の履歴に積む。JSON の `navigation` のタイトルとボタンは、
 * `LocalSduiNavigationBarState` で受けて Material 3 のトップバー（`SduiTopAppBar`）に出す。JSON の `back` はアプリの
 * ハンドラが受け、`result` を Fragment Result API で開いた画面に渡してから、Fragment の履歴を 1 つ戻す。
 */
class EmbeddedCampaignActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(FragmentContainerView(this).apply { id = R.id.embedded_container })
        // 作り直し（回転など）では、FragmentManager が履歴を戻す。
        if (savedInstanceState == null) {
            supportFragmentManager.commit { add(R.id.embedded_container, CampaignHostFragment()) }
        }
    }
}

/** JSON の画面が返す結果の鍵（Fragment Result API）。 */
internal const val CAMPAIGN_RESULT = "campaign"

/** アプリが自分で描く画面。JSON の画面を開き、返った結果を出す。 */
class CampaignHostFragment : Fragment() {
    /** JSON の画面が `back` で返した結果（応募の種類）。作り直しでも残す。 */
    private var entry by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        entry = savedInstanceState?.getString(CAMPAIGN_RESULT)
        setFragmentResultListener(CAMPAIGN_RESULT) { _, bundle -> entry = bundle.getString("entry") }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(CAMPAIGN_RESULT, entry)
    }

    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View = ComposeView(requireContext()).apply {
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
        setContent {
            EmbeddedTheme {
                Scaffold(
                    topBar = {
                        TopAppBar(
                            title = { Text("Fragment のアプリ") },
                            navigationIcon = {
                                IconButton(onClick = { requireActivity().finish() }) {
                                    Icon(painterResource(R.drawable.ic_close), contentDescription = "閉じる")
                                }
                            },
                        )
                    },
                ) { padding ->
                    Column(
                        Modifier.fillMaxSize().padding(padding).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        val shown = entry
                        Text(
                            if (shown == null) "まだ応募していません" else "応募しました（$shown）",
                            color = if (shown == null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                        )
                        Button(onClick = ::openCampaign) { Text("キャンペーンを開く") }
                    }
                }
            }
        }
    }

    private fun openCampaign() {
        parentFragmentManager.commit {
            replace(R.id.embedded_container, EmbeddedCampaignFragment())
            addToBackStack(null)
        }
    }
}

/** JSON の画面を 1 つ描く Fragment。バーは Material 3 のトップバーに、`back` は Fragment の履歴に写す。 */
class EmbeddedCampaignFragment : Fragment() {
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View = ComposeView(requireContext()).apply {
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
        val document = campaignDocument()
        setContent {
            EmbeddedTheme {
                val navigationBar = rememberSduiNavigationBarState()
                // JSON の back を Fragment の履歴に写す。result があれば開いた画面に渡す。ほかはライブラリの既定に任せる。
                val handler = remember {
                    SduiActionHandler { action ->
                        when (action) {
                            is SduiAction.Back -> {
                                // アクション列の途中でアプリが裏に回り、状態の保存の後に届いた back では Fragment の履歴を動かせない
                                // （FragmentManager が例外を投げる）。戻らずに失敗として報告する。
                                if (parentFragmentManager.isStateSaved) {
                                    return@SduiActionHandler SduiActionResult.Failed(SduiError("cannot go back after the state was saved"))
                                }
                                action.result?.get("entry")?.stringValue?.let { setFragmentResult(CAMPAIGN_RESULT, bundleOf("entry" to it)) }
                                parentFragmentManager.popBackStack()
                                SduiActionResult.Handled()
                            }
                            else -> SduiActionResult.NotHandled
                        }
                    }
                }
                // バー（colorScheme.background）と同じ色で下地を塗る（窓の地が透けて、バーの下に境目が出ないように）。
                Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).navigationBarsPadding()) {
                    // ← は Fragment の履歴を戻す（OS の戻る操作と同じ。結果は返さない）。
                    SduiTopAppBar(navigationBar, navigationIcon = SduiNavigationIcon.BACK, onNavigationIcon = { parentFragmentManager.popBackStack() })
                    if (document == null) {
                        Text("キャンペーンの画面を読めません", Modifier.padding(16.dp))
                    } else {
                        SduiConfiguration(actionHandler = handler, issueReporter = { issue -> Log.w("SduiNative", issue.toString()) }) {
                            CompositionLocalProvider(LocalSduiNavigationBarState provides navigationBar) { SduiView(document) }
                        }
                    }
                }
            }
        }
    }

    /** アセットの `embedded-campaign.json`。読めなければ（同梱なので起きないはず）ログに出して null。 */
    private fun campaignDocument(): SduiDocument? = try {
        SduiDocument.parse(requireContext().assets.open("embedded-campaign.json").use { it.readBytes() })
    } catch (e: Exception) {
        Log.w("SduiNative", "cannot read embedded-campaign.json", e)
        null
    }
}

/** 見本のアプリと同じ、端末のライト・ダークに合わせた Material 3 の色。 */
@Composable
private fun EmbeddedTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme(), content = content)
}
