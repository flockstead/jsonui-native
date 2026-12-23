#if canImport(SwiftUI)
import SwiftUI

/// `datePicker`（仕様 13.1 節）。横に広がり、選んでいる日（`format` の書式、無ければ `"YYYY-MM-DD"`。どの日も選んでいなければ `placeholder` を薄く）を先頭に、暦の印を末尾に置く。
/// 押すと暦の形の `DatePicker` をシートで出し、日が選ばれたらコアの `DatePicker.select` で書くかを決めて書いて閉じる。
/// 日付と `Date` の変換は UTC のグレゴリオ暦で行う（端末のタイムゾーンで日がずれないように）。
struct JsonUIDatePickerView: View {
    let picker: JsonUIComponent.DatePicker
    let date: JsonUIDate?
    /// 選ばれたときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> JsonValue
    let textStyle: JsonUITextStyle
    let commit: (String) -> Void
    @State private var presented = false

    var body: some View {
        SwiftUI.Button { presented = true } label: {
            HStack(spacing: 8) {
                SwiftUI.Text(verbatim: date.map(picker.display) ?? picker.placeholder)
                    .jsonUITextStyle(textStyle)
                    // 配置の検査（テストで記録係を入れたときだけ）：中の文字が 1 行に収まらず切れていないか（#1075）。
                    .modifier(JsonUITextFitProbe(
                        enabled: true, singleLine: true,
                        measured: SwiftUI.Text(verbatim: date.map(picker.display) ?? picker.placeholder).jsonUITextStyle(textStyle)
                    ))
                    .opacity(date == nil ? 0.5 : 1)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "calendar")
                    .imageScale(.small)
                    .foregroundStyle(.secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        // 選べないときに薄くするのは JsonUINodeView（背景・枠線を含めて。dimsWhenDisabled）。
        .sheet(isPresented: $presented) {
            JsonUIDateSheet(picker: picker, initial: picker.openingDay(value: date, today: JsonUIDateConversion.today())) { chosen in
                presented = false
                if let chosen, let text = picker.select(chosen, current: latest()) { commit(text) }
            }
        }
        // 開いたまま選べなくなったら閉じる。
        .onChange(of: enabled) { if !$0 { presented = false } }
    }

    private var enabled: Bool { !picker.disabled && picker.bind != nil }
}

/// シートの中の暦。日を押すか、確定の印を押したら `choose` を呼ぶ（月をめくっただけでは呼ばない）。
/// 開いたときに選んである日（今日など）は押しても変わらないので、確定の印でそのまま選べるようにする（Android の OK と同じ）。
/// 閉じる印は選ばずに閉じる。`choose` に `nil` が来るのは暦の日を変換できなかったとき（閉じるだけで書かない）。
private struct JsonUIDateSheet: View {
    let picker: JsonUIComponent.DatePicker
    let choose: (JsonUIDate?) -> Void
    @State private var selection: Date
    @Environment(\.dismiss) private var dismiss

    init(picker: JsonUIComponent.DatePicker, initial: JsonUIDate, choose: @escaping (JsonUIDate?) -> Void) {
        self.picker = picker
        self.choose = choose
        _selection = State(initialValue: JsonUIDateConversion.date(initial))
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                SwiftUI.Button { dismiss() } label: { Image(systemName: "xmark") }
                    .keyboardShortcut(.cancelAction)
                SwiftUI.Spacer()
                SwiftUI.Button { choose(JsonUIDateConversion.day(selection)) } label: { Image(systemName: "checkmark") }
                    .keyboardShortcut(.defaultAction)
            }
            .buttonStyle(.borderless)
            .padding([.horizontal, .top])
            calendar
                .datePickerStyle(.graphical)
                .labelsHidden()
                .environment(\.calendar, JsonUIDateConversion.calendar)
                .environment(\.timeZone, JsonUIDateConversion.calendar.timeZone)
                .padding()
        }
        // 暦の高さ（約 360pt）は小さい iPhone の半分の高さを超えるので、いつも全体の高さで出す。
        .presentationDetents([.large])
    }

    /// 暦で日を選んだら、その場で書く（操作への反応なので `onChange` で値の変化を待たない）。同じ日を選び直したときは書かない（前の `onChange` と同じ）。
    private var picked: Binding<Date> {
        Binding(
            get: { selection },
            set: { value in
                guard value != selection else { return }
                selection = value
                choose(JsonUIDateConversion.day(value))
            }
        )
    }

    @ViewBuilder
    private var calendar: some View {
        // 選べる範囲はコアが決める（1582-10-15 より前は端末の暦がユリウス暦なので選ばせない。両端の大小もそろえてある）。
        let range = picker.pickableRange
        let lower = JsonUIDateConversion.date(range.lowerBound)
        let upper = JsonUIDateConversion.date(range.upperBound)
        if lower <= upper {
            SwiftUI.DatePicker("", selection: picked, in: lower...upper, displayedComponents: .date)
        } else {
            // 変換に失敗して大小が逆になったときも落とさない（範囲なしで出し、書くときにコアが範囲に収める）。
            SwiftUI.DatePicker("", selection: picked, displayedComponents: .date)
        }
    }
}

/// `JsonUIDate` と `Date` の変換（UTC のグレゴリオ暦の正午。日の境目の丸めでずれないように）。
enum JsonUIDateConversion {
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? calendar.timeZone
        return calendar
    }()

    static func date(_ day: JsonUIDate) -> Date {
        let components = DateComponents(year: day.year, month: day.month, day: day.day, hour: 12)
        // 年・月・日は JsonUIDate が範囲を保証しているので、作れないことはない。作れなければ今にする（落とさない）。
        return calendar.date(from: components) ?? Date()
    }

    static func day(_ date: Date) -> JsonUIDate? {
        let c = calendar.dateComponents([.era, .year, .month, .day], from: date)
        // 紀元前（era 0）の年は JsonUIDate に無い。
        guard c.era == 1, let year = c.year, let month = c.month, let day = c.day else { return nil }
        return JsonUIDate(year: year, month: month, day: day)
    }

    /// 端末の今日（端末のタイムゾーン・グレゴリオ暦）。どの日も選んでいないときに、暦を開く初めの日。
    static func today() -> JsonUIDate? {
        var local = Calendar(identifier: .gregorian)
        local.timeZone = .current
        let c = local.dateComponents([.year, .month, .day], from: Date())
        guard let year = c.year, let month = c.month, let day = c.day else { return nil }
        return JsonUIDate(year: year, month: month, day: day)
    }
}
#endif
