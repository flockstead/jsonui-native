/// 日付・カレンダー・「3 日前」に使う、言語ごとの言葉（`docs/spec/schema-v1.md` の 5.4 節の表）。端末の表は使わない（両 OS で同じ
/// 文字にするため）。言語を足すときは `SduiDateFormat.Language` に名前を、ここに 1 組を足す（Kotlin の同じ名前の型とそろえる）。
struct SduiDateWords: Sendable {
    /// `MMM`・`MMMM` の月の名前（1 月から）。
    let months: [String]
    let longMonths: [String]
    /// `E`・`EEEE` の曜日の名前（日曜から）。
    let weekdays: [String]
    let longWeekdays: [String]
    /// `calendar` の升目の上の曜日（日曜から）。
    let calendarWeekdays: [String]
    let am: String
    let pm: String
    /// `calendar` の月の見出しと、日の読み上げの書式。
    let titlePattern: String
    let spokenPattern: String
    /// `calendar` の月を送るボタンの読み上げ。
    let previousMonth: String
    let nextMonth: String
    /// 並べ替えられる `list` の行の、読み上げの操作（14.1 節）。
    let moveUp: String
    let moveDown: String
    /// `relativeTime` の 1 分未満（前・後）。
    let justNow: String
    let soon: String
    /// `relativeTime` の単位（分・時間・日・月・年の順）。
    let units: [Unit]
    let past: Around
    let future: Around

    /// 数の後ろに付ける単位。`one` は数が 1 のとき。
    struct Unit: Sendable {
        let one: String
        let other: String
    }

    /// 数と単位を挟む文字。
    struct Around: Sendable {
        let before: String
        let after: String
    }

    /// `relativeTime` の文字。`unit` は `units` の添字。
    func relative(_ count: Int, unit: Int, isFuture: Bool) -> String {
        let around = isFuture ? future : past
        let name = count == 1 ? units[unit].one : units[unit].other
        return "\(around.before)\(count)\(name)\(around.after)"
    }

    static func of(_ language: SduiDateFormat.Language) -> SduiDateWords {
        switch language {
        case .en: return en
        case .ja: return ja
        case .zhHant: return zhHant
        case .zhHans: return zhHans
        case .ko: return ko
        }
    }

    private static let enMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    private static let enWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

    private static func numberedMonths(_ suffix: String) -> [String] { (1...12).map { "\($0)\(suffix)" } }

    static let en = SduiDateWords(
        months: enMonths.map { String($0.prefix(3)) }, longMonths: enMonths,
        weekdays: enWeekdays.map { String($0.prefix(3)) }, longWeekdays: enWeekdays, calendarWeekdays: enWeekdays.map { String($0.prefix(3)) },
        am: "AM", pm: "PM",
        titlePattern: "MMMM y", spokenPattern: "EEEE, MMMM d, y", previousMonth: "Previous month", nextMonth: "Next month",
        moveUp: "Move up", moveDown: "Move down",
        justNow: "just now", soon: "in a moment",
        units: ["minute", "hour", "day", "month", "year"].map { Unit(one: " \($0)", other: " \($0)s") },
        past: Around(before: "", after: " ago"), future: Around(before: "in ", after: "")
    )

    static let ja = SduiDateWords(
        months: numberedMonths("月"), longMonths: numberedMonths("月"),
        weekdays: ["日", "月", "火", "水", "木", "金", "土"], longWeekdays: ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"], calendarWeekdays: ["日", "月", "火", "水", "木", "金", "土"],
        am: "午前", pm: "午後",
        titlePattern: "y年M月", spokenPattern: "y年M月d日(E)", previousMonth: "前の月", nextMonth: "次の月",
        moveUp: "上へ移動", moveDown: "下へ移動",
        justNow: "たった今", soon: "まもなく",
        units: ["分", "時間", "日", "か月", "年"].map { Unit(one: $0, other: $0) },
        past: Around(before: "", after: "前"), future: Around(before: "", after: "後")
    )

    static let zhHant = SduiDateWords(
        months: numberedMonths("月"), longMonths: numberedMonths("月"),
        weekdays: ["週日", "週一", "週二", "週三", "週四", "週五", "週六"], longWeekdays: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"], calendarWeekdays: ["日", "一", "二", "三", "四", "五", "六"],
        am: "上午", pm: "下午",
        titlePattern: "y年M月", spokenPattern: "y年M月d日 EEEE", previousMonth: "上個月", nextMonth: "下個月",
        moveUp: "上移", moveDown: "下移",
        justNow: "剛剛", soon: "馬上",
        units: [" 分鐘", " 小時", " 天", " 個月", " 年"].map { Unit(one: $0, other: $0) },
        past: Around(before: "", after: "前"), future: Around(before: "", after: "後")
    )

    static let zhHans = SduiDateWords(
        months: numberedMonths("月"), longMonths: numberedMonths("月"),
        weekdays: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"], longWeekdays: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"], calendarWeekdays: ["日", "一", "二", "三", "四", "五", "六"],
        am: "上午", pm: "下午",
        titlePattern: "y年M月", spokenPattern: "y年M月d日 EEEE", previousMonth: "上个月", nextMonth: "下个月",
        moveUp: "上移", moveDown: "下移",
        justNow: "刚刚", soon: "马上",
        units: ["分钟", "小时", "天", "个月", "年"].map { Unit(one: $0, other: $0) },
        past: Around(before: "", after: "前"), future: Around(before: "", after: "后")
    )

    static let ko = SduiDateWords(
        months: numberedMonths("월"), longMonths: numberedMonths("월"),
        weekdays: ["일", "월", "화", "수", "목", "금", "토"], longWeekdays: ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"], calendarWeekdays: ["일", "월", "화", "수", "목", "금", "토"],
        am: "오전", pm: "오후",
        titlePattern: "y년 M월", spokenPattern: "y년 M월 d일 EEEE", previousMonth: "이전 달", nextMonth: "다음 달",
        moveUp: "위로 이동", moveDown: "아래로 이동",
        justNow: "방금", soon: "곧",
        units: ["분", "시간", "일", "개월", "년"].map { Unit(one: $0, other: $0) },
        past: Around(before: "", after: " 전"), future: Around(before: "", after: " 후")
    )
}
