#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 入力系（`textField`・`toggle`・`datePicker`・`calendar`・`slider`・`picker`）を描き、入力を `bind` に書く。
extension JsonUINodeView {
    /// 文字を打つ欄。
    @ViewBuilder
    func textFieldContent(_ field: JsonUIComponent.TextField, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        let value = field.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        JsonUITextFieldView(
            field: field,
            current: JsonUIComponent.TextField.text(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: {
                // 報告は描画の方で出すので、ここでは出さない。
                JsonUIComponent.TextField.text(of: field.bind.map { store.value(at: $0) } ?? .null, location: "", report: nil)
            },
            textStyle: textStyle,
            // template の中の欄は、どの項目も同じ id なので id では選ばない（外すときだけ見る。仕様 9 節）。
            focus: JsonUIFocusSlot(id: itemKeys.isEmpty ? node.id : nil, targets: context.model.focusTargets),
            commit: { write(.string($0), to: field.bind, propsLocation: propsLocation) },
            submit: { fire("onSubmit") },
            blur: { fire("onBlur") },
            origin: JsonUIInputOrigin(model: context.model, key: gateKey("onChange"), bind: field.bind)
        )
    }

    /// オン・オフの切り替え。
    @ViewBuilder
    func toggleContent(_ toggle: JsonUIComponent.Toggle, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        let value = toggle.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        JsonUIToggleView(
            toggle: toggle,
            isOn: JsonUIComponent.Toggle.isOn(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: {
                JsonUIComponent.Toggle.isOn(of: toggle.bind.map { store.value(at: $0) } ?? .null, location: "", report: nil)
            },
            textStyle: textStyle,
            commit: { write(.bool($0), to: toggle.bind, propsLocation: propsLocation) }
        )
    }

    /// 日付・時刻を選ぶ欄。
    @ViewBuilder
    func datePickerContent(_ picker: JsonUIComponent.DatePicker, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        let value = picker.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        JsonUIDatePickerView(
            picker: picker,
            date: JsonUIComponent.DatePicker.date(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: { picker.bind.map { store.value(at: $0) } ?? .null },
            textStyle: textStyle,
            commit: { write(.string($0), to: picker.bind, propsLocation: propsLocation) }
        )
        // 中の文字の切れを、配置の検査ではこのノードに残す（#1075）。
        .environment(\.jsonUILayoutOwner, JsonUILayoutOwner(location: location, itemKeys: itemKeys))
    }

    /// その場に出す月のカレンダー。
    @ViewBuilder
    func calendarContent(_ calendar: JsonUIComponent.Calendar, propsLocation: String) -> some View {
        let value = calendar.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        JsonUICalendarView(
            calendar: calendar,
            selection: calendar.selection(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: { calendar.bind.map { store.value(at: $0) } ?? .null },
            commit: { write($0, to: calendar.bind, propsLocation: propsLocation) }
        )
    }

    /// スライダー。動かしている間は書くだけで、指を離したときに onChange を実行する。
    @ViewBuilder
    func sliderContent(_ slider: JsonUIComponent.Slider, propsLocation: String) -> some View {
        let value = slider.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        let at = "\(propsLocation).bind"
        JsonUISliderView(
            slider: slider,
            shown: slider.isRange
                ? slider.bounds(of: value, location: at, report: context.report)
                : slider.min...slider.value(of: value, location: at, report: context.report),
            latest: { slider.bind.map { store.value(at: $0) } ?? .null },
            // 動かしている間は書くだけで、onChange は指を離したときに実行する（仕様 13.1 節）。
            write: { value in
                guard let path = slider.bind else { return }
                context.model.commitInput(
                    value, to: path, onChange: nil, at: location, gateKey: "", propsLocation: propsLocation, locals: locals,
                    runner: context.runner, report: context.report
                )
            },
            finish: { fire("onChange") }
        )
    }

    /// 選択肢から 1 つ選ぶ欄。
    @ViewBuilder
    func pickerContent(_ picker: JsonUIComponent.Picker, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        let value = picker.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        JsonUIPickerView(
            picker: picker,
            selected: JsonUIComponent.Picker.selectedIndex(
                of: value, options: picker.options, location: "\(propsLocation).bind", report: context.report
            ),
            latest: { picker.bind.map { store.value(at: $0) } ?? .null },
            textStyle: textStyle,
            commit: { write($0, to: picker.bind, propsLocation: propsLocation) }
        )
        // 中の文字の切れを、配置の検査ではこのノードに残す（#1075）。
        .environment(\.jsonUILayoutOwner, JsonUILayoutOwner(location: location, itemKeys: itemKeys))
    }

    /// 表。`bind` があれば並べ替えの状態を読んで行を並べ替え、`sortable` の列の見出しを押すと次の状態を書いて `onChange` を実行する
    /// （仕様 13 節「表」）。データの行を押すと、その行の item・index（並べ替える前の位置）で `onRowTap`。
    @ViewBuilder
    func tableContent(_ table: JsonUIComponent.Table, props: [String: JsonValue], propsLocation: String) -> some View {
        let store = context.model.store
        let read = JsonUITableSort.read(table.bind.map { store.value(at: $0) } ?? .null, columns: table.columns)
        let _ = read.problem.map { context.report?(JsonUIIssue(.invalidProp, at: "\(propsLocation).bind", $0)) }
        let shown = table.sorted(by: read.sort)
        JsonUITableView(
            table: shown,
            textStyle: JsonUITextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report),
            location: propsLocation, report: context.report,
            // 並べ替えたあとの行の番号から、その行の出どころ（書いた位置の item・index）を引く。
            tapRow: (node.events["onRowTap"]?.isEmpty ?? true) ? nil : { row in
                if let extra = shown.locals(ofRow: row) { fire("onRowTap", extra: extra) }
            },
            sort: read.sort,
            tapHeader: table.bind == nil ? nil : { column in
                // 押した時点の値から次を決める（描いた後に state が変わっていても、今の向きを裏返す）。
                let current = JsonUITableSort.read(table.bind.map { store.value(at: $0) } ?? .null, columns: table.columns).sort
                write(JsonUITableSort.next(after: current, tapping: column), to: table.bind, propsLocation: propsLocation)
            }
        )
    }

    /// 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節）。
    func write(_ value: JsonValue, to path: JsonPath?, propsLocation: String) {
        guard let path else { return }
        context.model.commitInput(
            value, to: path, onChange: node.events["onChange"], at: location, gateKey: gateKey("onChange"),
            propsLocation: propsLocation, locals: locals, runner: context.runner, report: context.report
        )
    }
}
#endif
