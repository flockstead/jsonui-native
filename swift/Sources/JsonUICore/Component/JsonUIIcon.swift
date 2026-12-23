/// `icon` の絵をどこから引くか（仕様 13.5 節）。
public enum JsonUIIconSource: String, Sendable, Hashable, CaseIterable {
    /// アプリが登録した絵。
    case app
    /// 組み込みの絵（iOS は SF Symbols、Android は同梱の Material Symbols）。
    case builtIn
    /// どちらにも無い名前。大きさぶん空けて、`props.name` に報告する。
    case missing
    /// 名前が無い（`null`・読めない値）。大きさぶん空け、ここでは報告しない（読むときに報告済み）。
    case unset
}

extension JsonUIComponent.Icon {
    /// 絵をどこから引くかを決める。アプリの絵が組み込みより勝つ。名前は正規化せず、コードポイントの並びで比べる
    /// （`hasApp`・`hasBuiltIn` もそう比べること）。`heart` を登録しても `heart.fill` は覆わない。
    public func source(hasApp: (String) -> Bool, hasBuiltIn: (String) -> Bool) -> JsonUIIconSource {
        guard let name else { return .unset }
        if hasApp(name) { return .app }
        if hasBuiltIn(name) { return .builtIn }
        return .missing
    }
}
