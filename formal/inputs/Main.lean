/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-inputs-model <件数> <乱数の種>
  `textField` の受け付け（edit・accept・syncsDisplay）と `datePicker` の日付（date・pickDate・opening）に、でたらめな入力を与え、
  模型（TextField.lean・DatePicker.lean）で期待値を決めて、1 行に 1 件の JSON を出す（整形は difftest/table.py）。
-/
import Lean.Data.Json
import JsonUIInputsModel

open Lean JsonUIInputsModel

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

def chance (n : Nat) : Gen Bool := do return (← below n) == 0

def str (cs : List Nat) : Json := .str (String.mk (cs.map Char.ofNat))

/-! ## 文字列 -/

/-- 文字のもと：ASCII・ひらがな・結合の濁点（U+3099）・絵文字（サロゲートの対になる）・異体字セレクタ（U+FE0F）・全角。 -/
def alphabet : List Nat := [0x61, 0x62, 0x3042, 0x304B, 0x3099, 0x1F600, 0x2764, 0xFE0F, 0xFF21, 0x20]

def genText (maxLen : Nat) : Gen Text := do
  let n ← below (maxLen + 1)
  let mut cs := []
  for _ in [0:n] do
    cs := cs ++ [← pick alphabet]
  return cs

/-- 今の値から少し変えた入力（打ち足す・消す・置き換える・同じ）。 -/
def genInput (current : Text) : Gen Text := do
  match ← below 6 with
  | 0 => return current
  | 1 => return current ++ [← pick alphabet]
  | 2 => return current ++ [← pick alphabet, ← pick alphabet]
  | 3 => return current.dropLast
  | 4 => return current.take (← below (current.length + 1))
  | _ => genText 8

def optText : Option Text → Json
  | some t => str t
  | none => .null

def genField (i : Nat) : Gen Json := do
  let current ← genText 7
  let input ← genInput current
  let mx ← (do if ← chance 5 then return none else return some (← below 8))
  let mj : Json := match mx with | some m => (m : Nat) | none => .null
  match ← below 3 with
  | 0 =>
    return Json.mkObj [("name", .str s!"edit: random {i}"), ("fn", "edit"), ("current", str current), ("input", str input),
      ("maxLength", mj), ("expected", optText (edit mx input current))]
  | 1 =>
    let composing ← chance 2
    let a := accept mx input current composing
    return Json.mkObj [("name", .str s!"accept: random {i}"), ("fn", "accept"), ("current", str current), ("input", str input),
      ("maxLength", mj), ("composing", composing), ("expected", Json.mkObj [("write", optText a.write), ("revert", optText a.revert)])]
  | _ =>
    let composing ← chance 2
    let outside ← chance 2
    return Json.mkObj [("name", .str s!"syncsDisplay: random {i}"), ("fn", "syncsDisplay"), ("shown", str current), ("value", str input),
      ("composing", composing), ("outside", outside), ("expected", syncsDisplay current input composing outside)]

/-! ## 日付 -/

def pad (w n : Nat) : List Nat :=
  let ds := (Nat.toDigits 10 n).map Char.toNat
  List.replicate (w - ds.length) 0x30 ++ ds

def JsonUIInputsModel.Date.text (d : Date) : List Nat := pad 4 d.year ++ [0x2D] ++ pad 2 d.month ++ [0x2D] ++ pad 2 d.day

def dateJson (d : Date) : Json := str d.text

def genYear : Gen Nat := do
  if ← chance 2 then pick [1, 2, 1581, 1582, 1583, 1600, 1900, 2000, 2024, 2025, 2026, 2100, 9998, 9999]
  else return 1 + (← below 9999)

/-- 暦にある日（両端・うるう日に寄せる）。 -/
def genValid : Gen Date := do
  match ← below 6 with
  | 0 => pick [earliest, latest, ⟨1582, 10, 14⟩, ⟨1582, 10, 16⟩, ⟨1, 1, 1⟩, ⟨9999, 12, 30⟩, ⟨2024, 2, 29⟩, ⟨2000, 2, 29⟩, ⟨1582, 1, 1⟩]
  | _ =>
    let y ← genYear
    let m := 1 + (← below 12)
    let d := 1 + (← below (days y m))
    return ⟨y, m, d⟩

/-- `bind` に入りうる値：日付の形の文字列（暦に無い日を含む）・崩れた文字列・文字列でない値。 -/
def genRaw : Gen Json := do
  match ← below 8 with
  | 0 | 1 | 2 => return dateJson (← genValid)
  | 3 | 4 =>
    -- 形は合うが暦に無いかもしれない日
    let y ← pick [0, 1, 1900, 2000, 2023, 2024, 2100, 9999]
    let m ← pick [0, 1, 2, 4, 12, 13]
    let d ← pick [0, 1, 28, 29, 30, 31, 32]
    return str (pad 4 y ++ [0x2D] ++ pad 2 m ++ [0x2D] ++ pad 2 d)
  | 5 =>
    let d ← genValid
    let t := d.text
    match ← below 6 with
    | 0 => return str (t ++ [0x20])
    | 1 => return str (t.set 4 0x2F)
    | 2 => return str (t.set 9 (0xFF10 + 1))
    | 3 => return str (t.set 9 0x1F600)
    | 4 => return str (t.take 9)
    | _ => return str ((t.take 9) ++ [0x30, 0x3099].take 1 ++ [0x3099])
  | 6 => pick [Json.str "", Json.str "20261121", Json.str "+2026-11-21", Json.str "2026-11-21T00:00", Json.str "２０２６-１１-２１"]
  | _ => pick [Json.null, Json.num ⟨20261121, 0⟩, Json.bool true, Json.arr #[]]

def rawText : Json → Option (List Nat)
  | .str s => some (s.toList.map Char.toNat)
  | _ => none

def optDate (g : Gen Date) : Gen (Option Date) := do
  if ← chance 3 then return none else return some (← g)

def optJson : Option Date → Json
  | some d => dateJson d
  | none => .null

def genDate (i : Nat) : Gen Json := do
  match ← below 3 with
  | 0 =>
    let raw ← genRaw
    let (expected, issues) : Json × Array Json := match raw with
      | .null => (.null, #[])
      | _ => match (rawText raw).bind parse with
        | some d => (dateJson d, #[])
        | none => (.null, #["invalidProp@props.bind"])
    return Json.mkObj [("name", .str s!"date: random {i}"), ("fn", "date"), ("value", raw), ("expected", expected), ("issues", Json.arr issues)]
  | 1 =>
    let lo ← optDate genValid
    let hi ← optDate genValid
    let picked ← genValid
    -- 今の値：選んだ日を収めた日（書かない場合）か、でたらめな値
    let raw ← (do if ← chance 3 then return dateJson (clamp lo hi picked) else genRaw)
    let r := select lo hi picked ((rawText raw).bind parse)
    return Json.mkObj [("name", .str s!"pickDate: random {i}"), ("fn", "pickDate"), ("picked", dateJson picked), ("value", raw),
      ("min", optJson lo), ("max", optJson hi), ("expected", optJson r)]
  | _ =>
    let lo ← optDate genValid
    let hi ← optDate genValid
    let v ← optDate genValid
    let t ← optDate genValid
    let r := pickableRange lo hi
    return Json.mkObj [("name", .str s!"opening: random {i}"), ("fn", "opening"), ("value", optJson v), ("today", optJson t),
      ("min", optJson lo), ("max", optJson hi),
      ("expected", Json.mkObj [("day", dateJson (openingDay lo hi v t)), ("lower", dateJson r.1), ("upper", dateJson r.2)])]


/-! ## picker -/

namespace PickerGen
open JsonUIInputsModel.Picker

def strPool : List (List Nat) :=
  [[0x73], [0x6D], [0x31], [0x74, 0x72, 0x75, 0x65], [], [0x304C], [0x304B, 0x3099], [0x2764, 0xFE0F], [0x2764], [0x1F600], [0x30B5, 0x30A4, 0x30BA]]

def genScalar : Gen Val := do
  match ← below 3 with
  | 0 => return .str (← pick strPool)
  | 1 =>
    -- 0 と -0 が同じ選択肢に並ぶように、0 に寄せる
    if ← chance 3 then return .num 0 (← chance 2)
    let q : Int := (← below 13 : Nat) - 4
    return .num q (q == 0 && (← chance 2))
  | _ => return .bool (← chance 2)

def genVal : Gen Val := do
  match ← below 10 with
  | 0 => return .null
  | 1 => return .arr
  | 2 => return .obj
  | _ => genScalar

def numJson (q : Int) (negZero : Bool) : Json :=
  if negZero then .str "__NEGZERO__" else .num (JsonNumber.mk (q * 25) 2)

def valJson : Val → Json
  | .str cs => str cs
  | .num q z => numJson q z
  | .bool b => .bool b
  | .null => .null
  | .arr => .arr #[str [0x73]]
  | .obj => Json.mkObj [("v", str [0x73])]

def genItem : Gen (Item × Json) := do
  if ← chance 12 then
    let j ← pick [(3 : Nat), 0, 1, 2]
    return (.notObject, match j with | 0 => str [0x61] | 1 => .null | 2 => .arr #[] | _ => (3 : Nat))
  let v : Option Val ← (do if ← chance 12 then return none else return some (← genVal))
  let l : Option Val ← (do if ← chance 3 then return none else return some (← genVal))
  let fields := (match v with | some v => [("value", valJson v)] | none => []) ++
    (match l with | some l => [("label", valJson l)] | none => [])
  return (.object v l, Json.mkObj fields)

def genItems : Gen (List Item × Array Json) := do
  if ← chance 160 then
    -- 上限の前後：数値の選択肢を 999〜1002 個（重なりも少し混ぜる）
    let n := 999 + (← below 4)
    let mut items := []
    let mut js := #[]
    for i in [0:n] do
      let q : Int := if i % 97 == 50 then 4 else (i : Int) * 4
      items := items ++ [Item.object (some (.num q false)) none]
      js := js.push (Json.mkObj [("value", numJson q false)])
    return (items, js)
  let n ← below 9
  let mut items := []
  let mut js := #[]
  for _ in [0:n] do
    let (it, j) ← genItem
    items := items ++ [it]
    js := js.push j
  return (items, js)

def optionJson (o : Option') : Json := Json.mkObj [("value", valJson o.value), ("label", str o.label)]

def genParse (i : Nat) : Gen Json := do
  let (items, js) ← genItems
  let (opts, issues) := parse items
  return Json.mkObj [("name", .str s!"picker options: random {i}"), ("type", "picker"),
    ("props", Json.mkObj [("bind", "x"), ("options", .arr js)]),
    ("expect", Json.mkObj [("component", "picker"), ("bind", .arr #["state", "x"]), ("options", .arr (opts.map optionJson).toArray),
      ("placeholder", ""), ("disabled", false)]),
    ("issues", .arr (issues.map (fun s => Json.str ("invalidProp@props." ++ s))).toArray)]

def genChoose (i : Nat) : Gen Json := do
  let mut items := []
  for _ in [0:(← below 7)] do
    items := items ++ [Item.object (some (← genScalar)) none]
  let opts := (parse items).1
  let optsJson := Json.arr (opts.map (fun o => valJson o.value)).toArray
  -- 今の値：選択肢のどれか（形を変えたもの：-0・NFD など）か、でたらめな値
  let value ← (do
    if !opts.isEmpty && (← chance 2) then
      match (opts[← below opts.length]!).value with
      | .num 0 z => return .num 0 (if ← chance 2 then !z else z)
      | v => return v
    else genVal)
  if ← chance 2 then
    let (idx, reported) := selectedIndex value opts
    return Json.mkObj [("name", .str s!"selected: random {i}"), ("fn", "selected"), ("value", valJson value), ("options", optsJson),
      ("issues", .arr (if reported then #["invalidProp@props.bind"] else #[])),
      ("expected", match idx with | some k => (k : Nat) | none => .null)]
  else
    let index : Int := (← below (opts.length + 2) : Nat) - 1
    let base := [("name", Json.str s!"select: random {i}"), ("fn", "select"), ("index", Json.num (JsonNumber.fromInt index)),
      ("value", valJson value), ("options", optsJson)]
    return Json.mkObj (base ++ match select opts index value with
      | some v => [("expected", valJson v)]
      | none => [("written", false)])

end PickerGen

def main (args : List String) : IO Unit := do
  match args with
  | [count, seed] =>
    let n := count.toNat!
    let gen : Gen (Array Json) := do
      let mut out := #[]
      for i in [0:n] do
        out := out.push (← (if i % 2 == 0 then genField i else genDate i))
      return out
    let (rows, _) := gen.run (seed.toNat!.toUInt64 + 1)
    for r in rows do
      IO.println r.compress
  | ["picker", count, seed] =>
    let n := count.toNat!
    let gen : Gen (Array Json) := do
      let mut out := #[]
      for i in [0:n] do
        out := out.push (← (if i % 2 == 0 then PickerGen.genParse i else PickerGen.genChoose i))
      return out
    let (rows, _) := gen.run (seed.toNat!.toUInt64 + 1)
    for r in rows do
      IO.println r.compress
  | _ => IO.eprintln "usage: jsonui-inputs-model <count> <seed> | picker <count> <seed>"
