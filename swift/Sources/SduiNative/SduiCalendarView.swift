#if canImport(SwiftUI)
import SwiftUI

/// `calendar`（仕様 13.1 節）。月の見出しと送りの矢印、曜日の見出し、日の升目を、iOS の暦の形の `DatePicker` に寄せて描く
/// （`MultiDatePicker` は範囲と日ごとの文字を出せないので自前で描く。今日は `tint` の色の太字、選んだ日は塗った丸、範囲の間は帯）。
/// 升目・選べる日・印・押したときに書く値はコアの `Calendar` が決め、押された日を渡すだけにする。月は矢印か横に払って送る。
struct SduiCalendarView: View {
    let calendar: SduiComponent.Calendar
    let selection: SduiCalendarSelection?
    /// 押されたときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> JsonValue
    let commit: (JsonValue) -> Void
    /// 出している月（`nil` なら初めの月）。
    @State private var shown: SduiCalendarMonth?
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let today = calendar.today ?? SduiDateConversion.today()
        let month = current(today: today)
        let accent = calendar.tint?.swiftUI ?? Color.accentColor
        let onAccent = SduiCalendarView.contentColor(on: calendar.tint, dark: colorScheme == .dark)
        // `labels` の文字は端末の文字の大きさに合わせ、大きくした分だけ升を高くする（丸と重ならないように。Compose と同じ）。
        let labelSize = CGFloat(sduiScaledTextSize(10, dynamicTypeSize: dynamicTypeSize))
        let labelRow = CGFloat(sduiScaledTextSize(12, dynamicTypeSize: dynamicTypeSize))
        let cellHeight: CGFloat = calendar.labels.isEmpty ? 44 : max(52, 40 + labelRow)
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                SwiftUI.Text(verbatim: calendar.title(of: month))
                    .font(.headline)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.leading, 8)
                chevron(forward: false, month: month, accent: accent)
                chevron(forward: true, month: month, accent: accent)
            }
            .frame(height: 44)
            HStack(spacing: 0) {
                ForEach(Array(calendar.weekdayNames.enumerated()), id: \.offset) { _, name in
                    SwiftUI.Text(verbatim: name)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 28)
            VStack(spacing: 0) {
                ForEach(Array(calendar.weeks(of: month).enumerated()), id: \.offset) { _, week in
                    HStack(spacing: 0) {
                        ForEach(0..<7, id: \.self) { i in
                            Group {
                                if let day = week[i] {
                                    cell(day, today: today, accent: accent, onAccent: onAccent, labelSize: labelSize)
                                } else {
                                    Color.clear
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .frame(height: cellHeight)
                        }
                    }
                }
            }
            .contentShape(Rectangle())
            // 横に払って月を送る（縦の動きは親のスクロールに譲る）。左へ払うと次の月（右から左の画面では逆）。
            .simultaneousGesture(
                DragGesture(minimumDistance: 20).onEnded { value in
                    let dx = value.translation.width
                    guard abs(dx) >= 48, abs(dx) > abs(value.translation.height) else { return }
                    move((dx < 0) != (layoutDirection == .rightToLeft) ? 1 : -1, from: month)
                }
            )
        }
        .disabled(!enabled)
        // 選べないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
    }

    private var enabled: Bool { !calendar.disabled && calendar.bind != nil }

    /// 出す月。覚えている月も、props が変わって送れなくなったら送れる月に収める。
    private func current(today: SduiDate?) -> SduiCalendarMonth {
        guard let shown else { return calendar.openingMonth(selection: selection, deviceToday: today) }
        return Swift.min(Swift.max(shown, calendar.firstMonth), calendar.lastMonth)
    }

    private func move(_ delta: Int, from month: SduiCalendarMonth) {
        if let next = calendar.month(month, movedBy: delta) { shown = next }
    }

    /// 前・次の月へ送る矢印。送れないときは押せない（OS が薄くする）。`chevron.forward` は右から左の画面で向きが変わる。
    private func chevron(forward: Bool, month: SduiCalendarMonth, accent: Color) -> some View {
        let delta = forward ? 1 : -1
        return SwiftUI.Button { move(delta, from: month) } label: {
            Image(systemName: forward ? "chevron.forward" : "chevron.backward")
                .font(.body.weight(.semibold))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(accent)
        .disabled(calendar.month(month, movedBy: delta) == nil)
        .opacity(calendar.month(month, movedBy: delta) == nil ? 0.3 : 1)
        .accessibilityLabel(SwiftUI.Text(verbatim: forward ? calendar.nextMonthLabel : calendar.previousMonthLabel))
    }

    /// 升目の 1 日。上に丸と日、下に `labels` の小さな文字（大きさは [labelSize]）。範囲の帯は丸の高さで升の端までつなぐ。
    private func cell(_ day: SduiDate, today: SduiDate?, accent: Color, onAccent: Color, labelSize: CGFloat) -> some View {
        let mark = calendar.mark(day, selection: selection)
        let filled = mark == .single || mark == .start || mark == .end
        let isToday = day == today
        let selectable = calendar.isSelectable(day)
        return SwiftUI.Button {
            if let value = calendar.select(day, current: latest()) { commit(value) }
        } label: {
            VStack(spacing: 0) {
                ZStack {
                    // 帯は書字方向に合わせる（HStack が右から左の画面で入れ替える）。
                    HStack(spacing: 0) {
                        (mark == .middle || mark == .end ? accent.opacity(0.18) : Color.clear)
                        (mark == .middle || mark == .start ? accent.opacity(0.18) : Color.clear)
                    }
                    if filled { Circle().fill(accent).frame(width: 40, height: 40) }
                    SwiftUI.Text(verbatim: String(day.day))
                        .font(.body.weight(isToday || filled ? .semibold : .regular))
                        .foregroundStyle(filled ? AnyShapeStyle(onAccent) : isToday ? AnyShapeStyle(accent) : AnyShapeStyle(.primary))
                        .lineLimit(1)
                }
                .frame(height: 40)
                if let label = calendar.labels[day], !label.isEmpty {
                    SwiftUI.Text(verbatim: label)
                        .font(.system(size: labelSize))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        // 升目の幅は 7 等分で決まるので、入りきらない値段は半分まで縮めて入れる（#1100。Android と同じ）。大きくした
                        // 文字は、大きくする前に入っていた値段が切れないように、元の大きさの半分（5）まで縮める。
                        .minimumScaleFactor(min(0.5, 5 / labelSize))
                        .truncationMode(.tail)
                        .padding(.horizontal, 1)
                }
                SwiftUI.Spacer(minLength: 0)
            }
            // 全体が押せないときは全体の薄さだけにする（升ごとの薄さを重ねない）。
            .opacity(selectable || !enabled ? 1 : 0.3)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!selectable)
        .accessibilityLabel(SwiftUI.Text(verbatim: calendar.accessibilityLabel(of: day)))
        .accessibilityAddTraits(mark == .unselected ? [] : .isSelected)
    }

    /// 選んだ日の丸の上の文字の色。`tint` が無ければ白（OS の強調色の上）。あれば、画面の地（ライトは白、ダークは黒）に重ねた
    /// 塗りの相対輝度が 0.5 より明るければ黒、そうでなければ白（Compose の `SduiCalendarView` と同じ。仕様 13.1 節）。
    static func contentColor(on tint: SduiColor?, dark: Bool) -> Color {
        guard let tint else { return .white }
        return luminance(of: tint, overDark: dark) > 0.5 ? .black : .white
    }

    /// 地に重ねた色の相対輝度（sRGB を線形にして 0.2126・0.7152・0.0722 で足す）。
    static func luminance(of tint: SduiColor, overDark dark: Bool) -> Double {
        let ground: Double = dark ? 0 : 1
        let a = Double(tint.alpha) / 255
        func channel(_ value: UInt8) -> Double {
            let c = Double(value) / 255 * a + ground * (1 - a)
            return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(tint.red) + 0.7152 * channel(tint.green) + 0.0722 * channel(tint.blue)
    }
}
#endif
