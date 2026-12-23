# calendar の模型（Lean 4）

`calendar`（仕様 13.1 節）の `bind` の値の読み方・押せる日・押したときに書く値・升目の印・升目の並び・初めに出す月・月の送り方を、
Lean 4 の関数として書き直したもの。Swift・Kotlin の `JsonUIComponent.Calendar`（`selection`・`isSelectable`・`select`・`mark`・
`weeks`・`openingMonth`・`month`）と同じ判定。Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

曜日は 0001-01-01（月曜）からの通し番号で決める。実装は Sakamoto の式なので、別の数え方どうしを突き合わせることになる。

| ファイル | 中身 |
| --- | --- |
| `JsonUICalendarModel/Calendar.lean` | 模型と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <表>` で表を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `select_selectable`・`select_changes` | 書くのは押せる日を押したときだけで、今の値と違う値だけ |
| `select_range` | 範囲を書くとき、終わりは押した日、始まり ≤ 終わりで、間に選べない日は無い |
| `select_range_selectable` | 始まりが押せる日なら、書いた範囲の間の日はどれも押せる日（範囲に選べない日・`min`〜`max` の外の日が入らない） |
| `first_day_monday`・`weekday_next` | 0001-01-01 は月曜で、次の日の曜日は 1 つ先（月の変わり目・年の変わり目・うるう年も） |
| `weeks_cells` | 升目を週の順に並べ直すと、空けた升・1 日〜月末・埋めの升そのもの（どの日も 1 回ずつ順に）。どの週も 7 つで、空けた升は 7 未満 |
| `move_back` | 送った月を逆に送ると元の月に戻る |
| `opening_in_range` | 初めに出す月は送れる月の中 |

## 突き合わせ

模型が期待値を決めた表は `schema/samples/calendar/model-random.json`（種 20261208、1500 件。形は `behavior.json` と同じで、
`CalendarTests`・`CalendarTest` が 2 つの表を読む）。

年は 0001・9999・1582・1900・2000・2100・今ごろとでたらめな年、日はその月の前後 1 か月、`min`・`max`（`max` が前のときを含む）・
`disabledDates`（重なりあり）・`disabled`・`today`・`weekStart` を混ぜ、`bind` の値は日付・崩れた文字列・`start`・`end` の
有り無し・`null`・数・余計なキー・逆順の範囲。押す日は選べない日・`min` の日にも寄せる。月送りは ±1・±12・±12 万・Int の端。

- Kotlin は 3 万件で模型と一致した。範囲で始まりの日を押し直したときに 1 日の範囲にしない・Sakamoto の式の月の境を 2 月にずらす・
  400 年の規則を落とした Kotlin は赤になる。
- 実装との食い違いは無かった。
- 仕様のとおりだが気づいたこと：範囲の始まりがサーバの値で、押せない日（`disabledDates`・`min` より前）でも、終わりを押せば
  その始まりのまま範囲になる（始まりは確かめ直さない）。押して書いた始まりなら、`select_range_selectable` のとおり起きない。
- 模型の外：見出しと読み上げの文字（`names`）、`labels`、描き方。
