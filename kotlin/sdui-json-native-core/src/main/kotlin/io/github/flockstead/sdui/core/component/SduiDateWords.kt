package io.github.flockstead.sdui.core.component

/**
 * 日付・カレンダー・「3 日前」に使う、言語ごとの言葉（`docs/spec/schema-v1.md` の 5.4 節の表）。端末の表は使わない（両 OS で同じ
 * 文字にするため）。言語を足すときは [SduiDateFormat.Language] に名前を、[of] に 1 組を足す（Swift の同じ名前の型とそろえる）。
 */
internal class SduiDateWords(
    /** `MMM`・`MMMM` の月の名前（1 月から）。 */
    val months: List<String>,
    val longMonths: List<String>,
    /** `E`・`EEEE` の曜日の名前（日曜から）。 */
    val weekdays: List<String>,
    val longWeekdays: List<String>,
    /** `calendar` の升目の上の曜日（日曜から）。 */
    val calendarWeekdays: List<String>,
    val am: String,
    val pm: String,
    /** `calendar` の月の見出しと、日の読み上げの書式。 */
    val titlePattern: String,
    val spokenPattern: String,
    /** `calendar` の月を送るボタンの読み上げ。 */
    val previousMonth: String,
    val nextMonth: String,
    /** 並べ替えられる `list` の行の、読み上げの操作（14.1 節）。 */
    val moveUp: String,
    val moveDown: String,
    /** `relativeTime` の 1 分未満（前・後）。 */
    val justNow: String,
    val soon: String,
    /** `relativeTime` の単位（分・時間・日・月・年の順）。 */
    val units: List<Unit>,
    val past: Around,
    val future: Around,
) {
    /** 数の後ろに付ける単位。[one] は数が 1 のとき。 */
    class Unit(val one: String, val other: String)

    /** 数と単位を挟む文字。 */
    class Around(val before: String, val after: String)

    /** `relativeTime` の文字。[unit] は [units] の添字。 */
    fun relative(count: Long, unit: Int, isFuture: Boolean): String {
        val around = if (isFuture) future else past
        val name = units[unit].let { if (count == 1L) it.one else it.other }
        return "${around.before}$count$name${around.after}"
    }

    companion object {
        private val EN_MONTHS = listOf(
            "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
        )
        private val EN_WEEKDAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")

        private fun numberedMonths(suffix: String): List<String> = (1..12).map { "$it$suffix" }

        private val ALL = SduiDateFormat.Language.entries.associateWith(::make)

        // 不変条件: ALL は言語の全部を持つので、make に落ちない。
        fun of(language: SduiDateFormat.Language): SduiDateWords = ALL[language] ?: make(language)

        private fun make(language: SduiDateFormat.Language): SduiDateWords = when (language) {
            SduiDateFormat.Language.EN -> SduiDateWords(
                months = EN_MONTHS.map { it.take(3) }, longMonths = EN_MONTHS,
                weekdays = EN_WEEKDAYS.map { it.take(3) }, longWeekdays = EN_WEEKDAYS, calendarWeekdays = EN_WEEKDAYS.map { it.take(3) },
                am = "AM", pm = "PM",
                titlePattern = "MMMM y", spokenPattern = "EEEE, MMMM d, y", previousMonth = "Previous month", nextMonth = "Next month",
                moveUp = "Move up", moveDown = "Move down",
                justNow = "just now", soon = "in a moment",
                units = listOf("minute", "hour", "day", "month", "year").map { Unit(" $it", " ${it}s") },
                past = Around("", " ago"), future = Around("in ", ""),
            )
            SduiDateFormat.Language.JA -> SduiDateWords(
                months = numberedMonths("月"), longMonths = numberedMonths("月"),
                weekdays = listOf("日", "月", "火", "水", "木", "金", "土"), longWeekdays = listOf("日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"), calendarWeekdays = listOf("日", "月", "火", "水", "木", "金", "土"),
                am = "午前", pm = "午後",
                titlePattern = "y年M月", spokenPattern = "y年M月d日(E)", previousMonth = "前の月", nextMonth = "次の月",
                moveUp = "上へ移動", moveDown = "下へ移動",
                justNow = "たった今", soon = "まもなく",
                units = listOf("分", "時間", "日", "か月", "年").map { Unit(it, it) },
                past = Around("", "前"), future = Around("", "後"),
            )
            SduiDateFormat.Language.ZH_HANT -> SduiDateWords(
                months = numberedMonths("月"), longMonths = numberedMonths("月"),
                weekdays = listOf("週日", "週一", "週二", "週三", "週四", "週五", "週六"), longWeekdays = listOf("星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"), calendarWeekdays = listOf("日", "一", "二", "三", "四", "五", "六"),
                am = "上午", pm = "下午",
                titlePattern = "y年M月", spokenPattern = "y年M月d日 EEEE", previousMonth = "上個月", nextMonth = "下個月",
                moveUp = "上移", moveDown = "下移",
                justNow = "剛剛", soon = "馬上",
                units = listOf(" 分鐘", " 小時", " 天", " 個月", " 年").map { Unit(it, it) },
                past = Around("", "前"), future = Around("", "後"),
            )
            SduiDateFormat.Language.ZH_HANS -> SduiDateWords(
                months = numberedMonths("月"), longMonths = numberedMonths("月"),
                weekdays = listOf("周日", "周一", "周二", "周三", "周四", "周五", "周六"), longWeekdays = listOf("星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"), calendarWeekdays = listOf("日", "一", "二", "三", "四", "五", "六"),
                am = "上午", pm = "下午",
                titlePattern = "y年M月", spokenPattern = "y年M月d日 EEEE", previousMonth = "上个月", nextMonth = "下个月",
                moveUp = "上移", moveDown = "下移",
                justNow = "刚刚", soon = "马上",
                units = listOf("分钟", "小时", "天", "个月", "年").map { Unit(it, it) },
                past = Around("", "前"), future = Around("", "后"),
            )
            SduiDateFormat.Language.KO -> SduiDateWords(
                months = numberedMonths("월"), longMonths = numberedMonths("월"),
                weekdays = listOf("일", "월", "화", "수", "목", "금", "토"), longWeekdays = listOf("일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"), calendarWeekdays = listOf("일", "월", "화", "수", "목", "금", "토"),
                am = "오전", pm = "오후",
                titlePattern = "y년 M월", spokenPattern = "y년 M월 d일 EEEE", previousMonth = "이전 달", nextMonth = "다음 달",
                moveUp = "위로 이동", moveDown = "아래로 이동",
                justNow = "방금", soon = "곧",
                units = listOf("분", "시간", "일", "개월", "년").map { Unit(it, it) },
                past = Around("", " 전"), future = Around("", " 후"),
            )
        }
    }
}
