/-
  差分テストの表を作る実行ファイル。
  使い方: sdui-layout-model <件数> <乱数の種>
  でたらめな子の大きさ・行の幅・間隔を作り、模型（Flow.lean）で置き方を決めて JSON で出す。
  長さは 1/4 pt を 1 とする整数のまま出す（pt への直しと整形は difftest/table.py）。
  高さは 0.5 pt の倍数にして、真ん中揃えのずれ（差の半分）も 1/4 pt の倍数になるようにする。
  幅は「ちょうど入る・ゆらぎ 0.5 pt でぎりぎり入る・入らない」が出やすいように、少ない値から選ぶ。
-/
import Lean.Data.Json
import SduiLayoutModel

open Lean SduiLayoutModel

abbrev Gen := StateM UInt64

def next : Gen UInt64 := do
  let mut x ← get
  x := x ^^^ (x >>> 12)
  x := x ^^^ (x <<< 25)
  x := x ^^^ (x >>> 27)
  set x
  return x * 2685821657736338717

def below (n : Nat) : Gen Nat := do
  if n == 0 then return 0
  return ((← next) >>> 11).toNat % n

def pick {α} [Inhabited α] (xs : List α) : Gen α := do
  return xs[(← below xs.length)]!

def genCase : Gen Json := do
  let n ← below 9
  let widths := [0, 1, 2, 3, 40, 80, 118, 119, 120, 121, 122, 160, 400, 401]
  let mut items : List Item := []
  for i in [0:n] do
    let w ← if (← below 4) == 0 then below 500 else pick widths
    let h := 2 * (← pick [0, 10, 12, 16, 20, 21, 40])
    items := items ++ [{ idx := i, w, h }]
  let lim ← pick [none, some 0, some 240, some 238, some 242, some 400, some 360, some 1200, some (← below 600)]
  let gap ← pick [0, 0, 1, 2, 16, 32, 33]
  let lineGap ← pick [0, 0, 2, 16, 33]
  let a ← pick [Alignment.start, .center, .«end»]
  let p := place items lim gap lineGap a
  let aName := match a with | .start => "start" | .center => "center" | .«end» => "end"
  return Json.mkObj [
    ("sizes", toJson (items.map fun it => [it.w, it.h])),
    ("width", match lim with | some l => toJson l | none => .null),
    ("spacing", toJson gap), ("lineSpacing", toJson lineGap), ("alignment", .str aName),
    ("expect", Json.mkObj [
      ("positions", toJson (p.positions.map fun (x, y) => [x, y])),
      ("lines", toJson p.lines),
      ("size", toJson [p.width, p.height])])]

/-! ## 大きさの判定の表（全部の組み合わせ） -/

/-- 表に書く部品（種類・props）と、模型の種類。 -/
def sizingKinds : List (String × List (String × Json) × Kind) :=
  let items (n : Bool) : List (String × Json) := [("items", .arr (if n then #[toJson (1 : Nat)] else #[]))]
  [("spacer", [], .spacer),
   ("scroll", [("axis", .str "vertical")], .scroll .vertical),
   ("scroll", [("axis", .str "horizontal")], .scroll .horizontal),
   ("list", items true, .list true), ("list", items false, .list false),
   ("grid", items true, .grid true), ("grid", items false, .grid false),
   ("pager", items true, .pager true), ("pager", items false, .pager false),
   ("swipeCards", items true, .swipeCards true), ("swipeCards", items false, .swipeCards false),
   ("marquee", [], .marquee)] ++
  (["divider", "markdown", "textField", "toggle", "picker", "datePicker", "calendar", "slider"].map fun t => (t, [], Kind.wide)) ++
  [("progress", [("shape", .str "bar")], .progress true), ("progress", [("shape", .str "circle")], .progress false),
   ("skeleton", [("shape", .str "circle")], .skeleton true), ("skeleton", [("shape", .str "text")], .skeleton false),
   ("skeleton", [("shape", .str "rect")], .skeleton false)] ++
  (["text", "image", "button", "column", "row", "stack", "firstFit"].map fun t => (t, [], Kind.other))

def sizeJson : Size → Option Json
  | .none => none
  | .fixed => some (toJson (100 : Nat))
  | .fill => some (.str "fill")

def sizingTable : Array Json := Id.run do
  let mut rows := #[]
  let sizes := [Size.none, .fixed, .fill]
  for (type, base, kind) in sizingKinds do
    -- emptyFills が効くのは項目の無い list・grid・pager だけ
    let emptyChoices := match kind with
      | .list false | .grid false | .pager false => [false, true]
      | _ => [false]
    for w in sizes do
      for h in sizes do
        for ar in [false, true] do
          for axis in [Axis.vertical, .horizontal] do
            for unbounded in [false, true] do
             -- 上限は、aspectRatio と親の上限の有無に関わらず同じ所にしか効かないので、どちらも無い組だけで試す
             for (mw, mh) in (if ar || unbounded then [(false, false)] else [(false, false), (true, false), (false, true)]) do
              for ef in emptyChoices do
                let style : Style := { width := w, height := h, aspectRatio := ar, maxWidth := mw, maxHeight := mh }
                let props := base ++ ((sizeJson w).map (("width", ·))).toList ++ ((sizeJson h).map (("height", ·))).toList ++
                  (if ar then [("aspectRatio", toJson (1.5 : Float))] else []) ++
                  (if mw then [("maxWidth", toJson (200 : Nat))] else []) ++ (if mh then [("maxHeight", toJson (200 : Nat))] else [])
                rows := rows.push (Json.mkObj [
                  ("type", .str type), ("props", Json.mkObj props),
                  ("axis", .str (if axis == .vertical then "vertical" else "horizontal")),
                  ("mainUnbounded", .bool unbounded), ("emptyFills", .bool ef),
                  ("expect", Json.mkObj [
                    ("stretches", .bool (stretches kind style axis unbounded ef)),
                    ("hugsCrossAxis", .bool (hugsCrossAxis kind style axis)),
                    ("followsCrossAxis", .bool (followsCrossAxis kind style axis))])])
  return rows

/-! ## 位置を保つ決まりの表（でたらめな場面） -/

def rowJson (id : Nat) : Option Keep.Row → Json
  | some r => toJson [toJson id, toJson r.minY, toJson r.height]
  | none => toJson [toJson id, Json.null]

def ratJson (q : Rat) : Json := toJson [toJson q.num, toJson q.den]

def restoreJson : Option Keep.Restore → Json
  | none => .null
  | some r => Json.mkObj [("id", toJson r.id), ("anchorY", ratJson r.anchorY), ("minY", toJson r.minY)]

/-- 項目を上から並べた枠（高さは 1 pt 以上なので、どの 2 つも 0.5 pt を超えて離れる）。 -/
def layoutRows (ids : List Nat) (start : Int) : Gen (List (Nat × Keep.Row)) := do
  let mut y := start
  let mut out := []
  for id in ids do
    let h : Int := Int.ofNat (← pick [4, 40, 160, 200, 201, 320, 2000])
    out := out ++ [(id, { minY := y, height := h })]
    y := y + h + Int.ofNat (← pick [0, 0, 32, 3])
  return out

/-- グリッドの行に並べた枠。同じ行の項目は上端がほぼそろう（-3〜3 だけずらす。±2 がちょうど 0.5 pt、±3 は 0.5 pt を超える。
  負のずらしは行の中で縦に中央へそろえた背の違う項目に当たり、後ろの項目が前より上に来る＝選び直しの境目を通る）。 -/
def layoutGrid (ids : List Nat) (start : Int) : Gen (List (Nat × Keep.Row)) := do
  let cols ← pick [2, 2, 3]
  let mut y := start
  let mut out := []
  let mut col := 0
  let mut rowHeight : Int := 0
  for id in ids do
    if col == cols then
      y := y + rowHeight + Int.ofNat (← pick [0, 32])
      col := 0
      rowHeight := 0
    let h : Int := Int.ofNat (← pick [160, 200, 320, 640])
    let jitter ← pick [3, 3, 3, 0, 1, 2, 4, 5, 6]
    let shift : Int := if col == 0 then 0 else Int.ofNat jitter - 3
    out := out ++ [(id, { minY := y + shift, height := h })]
    rowHeight := max rowHeight (h + shift)
    col := col + 1
  return out

def genKeepWith (layout : List Nat → Int → Gen (List (Nat × Keep.Row))) : Gen Json := do
  let k ← below 8
  let ids := List.range k
  let frame : Keep.Frame := { height := Int.ofNat (← pick [2400, 3168, 3168, 0, 200]),
                               top := Int.ofNat (← pick [0, 0, 188]), bottom := Int.ofNat (← pick [0, 136]) }
  let start : Int := Int.ofNat (← below 2000) - 1400
  let laid ← layout ids start
  -- 測る項目（いくつかは測らない・測ってから忘れる・並びに無い古い項目も混ぜる）
  let mut measured : List (Nat × Option Keep.Row) := []
  for (id, r) in laid do
    match ← below 6 with
    | 0 => pure ()
    | 1 => measured := measured ++ [(id, some r), (id, none)]
    | _ => measured := measured ++ [(id, some r)]
  if (← below 4) == 0 then measured := measured ++ [(100, some { minY := start - 10, height := 400 })]
  -- 順を入れ替える（辞書の順は決まらない）
  if (← below 2) == 0 then measured := measured.reverse
  -- 次の並び
  let freshN := (← below 3) + 1
  let fresh := (List.range freshN).map (· + 50)
  let kind ← below 8
  let next := match kind with
    | 0 | 1 | 2 => fresh ++ ids              -- 前に足す
    | 3 => ids ++ fresh                      -- 後ろに足す
    | 4 => ids.drop 1                        -- 先頭を消す
    | 5 => fresh ++ ids.drop 2               -- 前を入れ替える
    | 6 => ids                               -- 同じ
    | _ => []                                -- 空
  let note ← pick [true, true, false]
  -- 並べ直した後に測り直す（前に足したぶん下へずれる。SwiftUI が保たないとき）
  let shift : Int := Int.ofNat (fresh.length * 200)
  let remeasure ← pick [true, false]
  let after : List (Nat × Option Keep.Row) :=
    if remeasure && kind ≤ 2 then laid.map fun (id, r) => (id, some { r with minY := r.minY + shift }) else []
  -- 模型で決める
  let mut s : Keep.State := { frame }
  s := (Keep.entries s ids).2
  for (id, r) in measured do s := Keep.setRow s id r
  if note then s := Keep.willDraw s next
  for (id, r) in after do s := Keep.setRow s id r
  let (restore, s') := Keep.entries s next
  let probe := (ids ++ next ++ [100]).eraseDups
  return Json.mkObj [
    ("frame", toJson [frame.height, frame.top, frame.bottom]),
    ("entries", toJson ids),
    ("rows", .arr (measured.map fun (id, r) => rowJson id r).toArray),
    ("willDraw", .bool note),
    ("after", .arr (after.map fun (id, r) => rowJson id r).toArray),
    ("next", toJson next),
    ("expect", Json.mkObj [
      ("restore", restoreJson restore),
      ("holds", toJson (probe.filter (Keep.holds s')))])]

def genKeep : Gen Json := genKeepWith layoutRows

/-- `scrollTo` が別の長さで合わせたときの合わせ直し。 -/
def genCorrected : Gen Json := do
  let frame : Keep.Frame := { height := Int.ofNat (← pick [3168, 2400]), top := Int.ofNat (← pick [0, 188]),
                               bottom := Int.ofNat (← pick [0, 136]) }
  let minY : Int := Int.ofNat (← below 2400) - 400
  let height : Int := Int.ofNat (← pick [160, 200, 400])
  let anchor := Keep.anchorY minY height frame
  let r : Keep.Restore := { id := 0, anchorY := anchor, minY }
  let measuredSpan := Keep.span frame height
  -- scrollTo が使った長さ：測ったとおり・下の余白を数えない・少し違う
  let used : Int := measuredSpan + (← pick [0, frame.bottom, Int.ofNat (← below 9), -3])
  let placed := Keep.placedAt frame (used : Rat) anchor
  return Json.mkObj [
    ("frame", toJson [frame.height, frame.top, frame.bottom]),
    ("restore", Json.mkObj [("anchorY", ratJson anchor), ("minY", toJson minY)]),
    ("placed", ratJson placed),
    ("expect", match Keep.corrected r placed frame with
      | some y => ratJson y
      | none => .null)]

/-! ## 残りを分け合う決まりの表（レイアウトの表と同じ形） -/

def ratInt (q : Rat) : Json := if q.den == 1 then toJson q.num else toJson (Float.ofInt q.num / Float.ofNat q.den)

def genLinear (idx : Nat) : Gen Json := do
  let vertical := (← below 2) == 0
  let n := (← below 6) + 1
  let pad ← pick [0, 0, 8, 16]
  let spacing ← pick [0, 0, 4, 8, 12]
  let align ← pick ["start", "center", "end"]
  -- 交わる向きの長さ（内側の長さが偶数になるように）
  let crossLimit := if vertical then 320 else 480
  let cross := 2 * pad + 2 * ((← below 60) + 40)
  let cross := min cross crossLimit
  let inner := cross - 2 * pad
  let mut kids : List (Linear.Child × Option Nat) := []  -- 子と、交わる向きの長さ（none は fill）
  for _ in [0:n] do
    let kind ← below 5
    let fl ← pick [2, 10, 24, 40, 60]
    let c : Linear.Child := match kind with
      | 0 | 1 => .fixed fl
      | 2 | 3 => .fill
      | _ => .spacer
    let fillCross := (← below 3) == 0
    let w := 2 * ((← below (inner / 2)) + 1)
    let cw : Option Nat := if fillCross then none else some w
    kids := kids ++ [(c, cw)]
  let cs := kids.map (·.1)
  let k := Linear.stretchCount cs
  let q ← pick [1, 10, 25, 40, 64]
  let mainLimit := if vertical then 480 else 320
  let slack ← below 40
  let mainLen := 2 * pad + spacing * (n - 1) + Linear.fixedSum cs + k * q + (if k == 0 then slack else 0)
  if mainLen > mainLimit then return .null
  let limit := mainLen - 2 * pad
  let lens := Linear.lengths limit spacing cs
  let poss := Linear.positions limit spacing cs
  let mut frames : List (String × Json) := [("c", toJson [0, 0, (if vertical then cross else mainLen), (if vertical then mainLen else cross)])]
  let mut children : Array Json := #[]
  for i in [0:n] do
    let (c, cw) := kids[i]!
    let len := lens[i]!
    let pos := (pad : Rat) + poss[i]!
    let crossSize : Nat := cw.getD inner
    let off : Nat := match align with
      | "center" => (inner - crossSize) / 2
      | "end" => inner - crossSize
      | _ => 0
    let crossPos := pad + off
    let mainJson : Json := match c with | .fixed l => toJson l | _ => .str "fill"
    let crossJson : Json := match cw with | some w => toJson w | none => .str "fill"
    match c with
    | .spacer => children := children.push (Json.mkObj [("type", .str "spacer")])
    | _ =>
      let id := s!"k{i}"
      let props := if vertical then [("width", crossJson), ("height", mainJson)] else [("width", mainJson), ("height", crossJson)]
      children := children.push (Json.mkObj [("type", .str "stack"), ("id", .str id), ("props", Json.mkObj props)])
      let f := if vertical then [toJson crossPos, ratInt pos, toJson crossSize, ratInt len]
               else [ratInt pos, toJson crossPos, ratInt len, toJson crossSize]
      frames := frames ++ [(id, toJson f)]
  let containerProps := [("width", toJson (if vertical then cross else mainLen)), ("height", toJson (if vertical then mainLen else cross)),
    ("padding", toJson pad), ("spacing", toJson spacing), ("alignment", .str align)]
  let body := Json.mkObj [("type", .str "column"), ("id", .str "root"), ("props", Json.mkObj [("width", .str "fill"), ("height", .str "fill")]),
    ("children", .arr #[Json.mkObj [("type", .str (if vertical then "column" else "row")), ("id", .str "c"),
      ("props", Json.mkObj containerProps), ("children", .arr children)]])]
  return Json.mkObj [("name", .str s!"model {idx}: {if vertical then "column" else "row"} of {n} children, {k} sharing"),
    ("document", Json.mkObj [("version", toJson (1 : Nat)), ("body", body)]), ("frames", Json.mkObj frames)]

def main (args : List String) : IO UInt32 := do
  if let ["linear", countText, seedText] := args then
    let gen : Gen (Array Json) := do
      let mut cases := #[]
      let mut i := 0
      while cases.size < countText.toNat! do
        let c ← genLinear i
        i := i + 1
        if c != .null then cases := cases.push c
      return cases
    let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
    IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
    return 0
  if let ["keep", countText, seedText] := args then
    let gen : Gen (Array Json × Array Json) := do
      let mut cases := #[]
      for _ in [0:countText.toNat!] do cases := cases.push (← genKeep)
      let mut corr := #[]
      for _ in [0:countText.toNat! / 4] do corr := corr.push (← genCorrected)
      -- グリッドの同じ行に並ぶ場面（前の表の場面を変えないよう、後ろに足す）
      for _ in [0:countText.toNat! / 3] do cases := cases.push (← genKeepWith layoutGrid)
      return (cases, corr)
    let ((cases, corr), _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
    IO.println (Json.compress (Json.mkObj [("cases", .arr cases), ("corrected", .arr corr)]))
    return 0
  if args == ["sizing"] then
    IO.println (Json.compress (Json.mkObj [("cases", .arr sizingTable)]))
    return 0
  let [countText, seedText] := args | IO.eprintln "usage: sdui-layout-model <count> <seed> | sizing | keep <count> <seed>"; return 2
  let gen : Gen (Array Json) := do
    let mut cases := #[]
    for _ in [0:countText.toNat!] do cases := cases.push (← genCase)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
  return 0
