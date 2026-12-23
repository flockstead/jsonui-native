/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-pages-model <件数> <乱数の種>
  `pager` のページ（page・settle）と `swipeCards` の番号（top・current）・払い切ったかの判定（decide）に、でたらめな入力を与え、
  模型（Pages.lean）で期待値を決めて、1 行に 1 件の JSON を出す（整形は difftest/table.py）。
  数は倍精度でちょうど表せるもの（整数と、分母が 2 の累乗の小数）だけを作る。
-/
import Lean.Data.Json
import JsonUIPagesModel

open Lean JsonUIPagesModel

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

def between (lo hi : Int) : Gen Int := do
  return lo + ((← below (hi - lo + 1).toNat : Nat) : Int)

/-- 分母が 2 の累乗（2^10 まで）の有理数を、ちょうどの小数で JSON の数にする（q = num / 2^k = num × 5^k / 10^k）。 -/
def ratJson (q : Rat) : Json :=
  if q.den == 1 then Json.num (JsonNumber.fromInt q.num)
  else
    let k := (List.range 11).find? (fun k => 2 ^ k == q.den) |>.getD 10
    Json.num ⟨q.num * ((5 ^ k : Nat) : Int), k⟩

/-- でたらめな `bind` の値（JSON と模型の値）。 -/
def genVal (count : Nat) : Gen (Json × Val) := do
  match ← below 10 with
  | 0 => return (.null, .null)
  | 1 | 2 | 3 =>
    -- 範囲の中と境目
    let n ← between (-2) (count + 2)
    return (ratJson n, .num n)
  | 4 =>
    let n ← pick [(-1000000 : Int), 4503599627370496, 9007199254740992, -9007199254740992, 1000000000000]
    return (ratJson n, .num n)
  | 5 | 6 =>
    let n ← between (-20) 60
    let d ← pick [2, 4, 8]
    let q : Rat := (n : Rat) / (d : Rat)
    return (ratJson q, .num q)
  | 7 => return (.str (← pick ["1", "", "１", "0", "２"]), .other)
  | 8 => return (← pick [Json.bool true, Json.bool false, Json.arr #[(1 : Nat)], Json.mkObj [("page", (1 : Nat))], Json.arr #[]], .other)
  | _ => return (Json.num ⟨0, 1⟩, .num 0)  -- 0.0

def genPage (i : Nat) : Gen Json := do
  let count : Nat ← pick [0, 1, 2, 3, 5, 10, 100]
  let (vj, v) ← genVal count
  if ← (do return (← below 2) == 0) then
    let (p, reported) := page v count
    return Json.mkObj [("table", "inputs"), ("name", .str s!"page: random {i}"), ("fn", "page"), ("value", vj), ("count", count),
      ("expected", ratJson p), ("issues", Json.arr (if reported then #["invalidProp@props.bind"] else #[]))]
  else
    let settled ← between (-1) (count + 1)
    let bound ← (do return (← below 5) != 0)
    let r := settle settled v count bound
    return Json.mkObj [("table", "inputs"), ("name", .str s!"settle: random {i}"), ("fn", "settle"), ("settled", ratJson settled),
      ("value", vj), ("count", count), ("bound", bound), ("expected", match r with | some x => ratJson x | none => .null)]

def optInt : Option Int → Json
  | some x => ratJson x
  | none => .null

def genSwipe (i : Nat) : Gen Json := do
  match ← below 3 with
  | 0 =>
    let count : Nat ← pick [0, 1, 2, 3, 5, 10, 100]
    let (vj, v) ← genVal count
    let (t, reported) := top v count
    return Json.mkObj [("table", "top"), ("name", .str s!"random {i}"), ("value", vj), ("count", count), ("expect", ratJson t),
      ("reported", reported)]
  | 1 =>
    let count : Nat ← pick [0, 1, 3, 5, 10]
    let gen : Gen (Option Int) := do if (← below 3) == 0 then return none else return some (← between (-2) (count + 2))
    let bound ← gen
    let pending ← gen
    let l ← between (-2) (count + 2)
    return Json.mkObj [("table", "current"), ("name", .str s!"random {i}"), ("bound", optInt bound), ("local", ratJson l),
      ("pending", optInt pending), ("count", count), ("expect", ratJson (current bound l pending count))]
  | _ =>
    let width : Rat ← pick [0, -1, 100, 300, 375, (751 : Rat) / 2, 1000]
    let threshold : Rat ← pick [(1 : Rat) / 4, (1 : Rat) / 2, (1 : Rat) / 8, 1, (3 : Rat) / 8]
    let offset : Rat ← match ← below 4 with
      | 0 => pure (width * threshold)                      -- ちょうど届く
      | 1 => pure (-(width * threshold))
      | 2 => pure ((← pick [(0 : Rat), (1 : Rat) / 2, -(1 : Rat) / 2]) + width * threshold * (← pick [1, -1]))
      | _ => do let n ← between (-1200) 1200; pure ((n : Rat) / 2)
    let velocity : Rat ← match ← below 3 with
      | 0 => pick [800, -800, 799, -799, 801, -801, 0]
      | _ => do let n ← between (-2000) 2000; pure (n : Rat)
    let d := decide offset velocity width threshold
    return Json.mkObj [("table", "decide"), ("name", .str s!"random {i}"), ("offset", ratJson offset), ("velocity", ratJson velocity),
      ("width", ratJson width), ("threshold", ratJson threshold),
      ("expect", match d with | some .left => "left" | some .right => "right" | none => .null)]

def main (args : List String) : IO Unit := do
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut st : UInt64 := seed.toUInt64 * 0x9E3779B97F4A7C15 + 1
  for i in [0:count] do
    let (c, st') := (genPage i).run st
    st := st'
    IO.println c.compress
    let (c, st') := (genSwipe i).run st
    st := st'
    IO.println c.compress
