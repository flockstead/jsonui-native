/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-slider-model <件数> <乱数の種>
  `slider` の値の読み方（sliderValue・sliderBounds）と動かしたときに書く値（slide・slideThumb・nudge）に、でたらめな入力を与え、
  模型（Slider.lean）で期待値を決めて、1 行に 1 件の JSON を出す（整形は difftest/table.py）。
  `min`・`max`・`step` は小数 3 桁までの 10 進の数、指の位置と `bind` の値は刻みの位置か、分母が 2 の累乗の数
  （倍精度でちょうど表せる。真ん中を倍精度の誤差無しに作れる）にする。
-/
import Lean.Data.Json
import JsonUISliderModel

open Lean JsonUISliderModel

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

def between (lo hi : Int) : Gen Int := do
  return lo + ((← below (hi - lo + 1).toNat : Nat) : Int)

/-- 分母が 2 と 5 だけの有理数を、ちょうどの小数で JSON の数にする。 -/
def ratJson (q : Rat) : Json :=
  let k := (List.range 40).find? (fun k => (q * (10 ^ k : Nat)).den == 1) |>.getD 0
  Json.num ⟨(q * (10 ^ k : Nat)).num, k⟩

def dec (n : Int) (d : Nat) : Rat := (n : Rat) / ((10 ^ d : Nat) : Rat)

/-- `min`・`max`・`step`。 -/
def genSlider : Gen (Slider × Bool) := do
  match ← below 6 with
  | 0 => return (⟨0, 1, none⟩, ← chance 3)  -- 既定
  | 1 =>
    -- 割り切れない刻み・大きな幅
    let lo ← pick [(0 : Int), -100, 10, 1000000000]
    let w ← pick [(100 : Int), 1000, 50000, 7, 1000000000000]
    let st ← pick [(3 : Int), 7, 500, 1, 2, 4, 1000, 333]
    return (⟨lo, lo + w, some st⟩, ← chance 3)
  | 2 =>
    -- 小数の刻み（0.1・0.25・0.05…）
    let d ← pick [1, 2, 3]
    let lo ← between (-20) 20
    let w ← between 1 300
    let st ← pick [(1 : Int), 2, 3, 5, 25, 7]
    return (⟨dec lo d, dec (lo + w) d, some (dec st d)⟩, ← chance 3)
  | 3 =>
    -- 端も小数（max − min が刻みで割り切れない）
    let lo ← between (-50) 50
    let w ← between 1 120
    let st ← between 1 40
    return (⟨dec lo 1, dec (lo * 10 + w) 2, some (dec st 2)⟩, ← chance 3)
  | 4 =>
    -- min = max
    let lo ← between (-5) 5
    return (⟨lo, lo, if ← chance 2 then some 1 else none⟩, ← chance 3)
  | _ =>
    let lo ← between (-1000) 1000
    let w ← between 1 2000
    return (⟨dec lo 2, dec (lo + w) 2, none⟩, ← chance 3)

def sliderProps (s : Slider) (range : Bool) : Json :=
  Json.mkObj ([("min", ratJson s.lo), ("max", ratJson s.hi)] ++
    (match s.step with | some u => [("step", ratJson u)] | none => []) ++ (if range then [("range", Json.bool true)] else []))

/-- 指の位置・`bind` の値になる数：刻みの位置・その真ん中（分母が 2 の累乗のときだけ）・分母が 2 の累乗の数・範囲の外。 -/
def genPos (s : Slider) : Gen Rat := do
  let w := s.hi - s.lo
  match ← below 7 with
  | 0 | 1 =>
    match s.step with
    | some u =>
      let k ← below (last s u + 2)
      let x := stop s u k
      if ((x + u / 2) * 1024).den == 1 && (← chance 2) then
        return x + u / 2  -- 2 つの刻みの真ん中（真ん中ならば大きい方）
      return x
    | none => return s.lo
  | 2 | 3 =>
    -- 端と、最後の刻みと max の真ん中（真ん中ならば大きい方 = max）
    let mid := match s.step with
      | some u => (stop s u (last s u) + s.hi) / 2
      | none => s.hi
    let mid := if (mid * 1024).den == 1 then mid else s.hi
    pick [s.lo, s.hi, s.hi, s.lo - 1, s.hi + 1, mid, mid]
  | _ =>
    -- min − 幅/4 〜 max + 幅/4 の、分母 1024 の数
    let base := (s.lo * 1024).floor - ((w * 256).floor)
    let span := ((w * 1536).floor + 1).toNat
    let n := base + (← below span)
    return (n : Rat) / 1024

def genVal (s : Slider) (range : Bool) : Gen (Json × Val) := do
  match ← below 10 with
  | 0 => return (.null, .null)
  | 1 => return (← pick [Json.str "1", Json.bool true, Json.arr #[], Json.mkObj []], .other)
  | 2 => if range then return (Json.arr #[ratJson (← genPos s)], .other) else return (Json.arr #[], .other)
  | _ =>
    if range then
      let a ← genPos s
      let b ← genPos s
      return (Json.arr #[ratJson a, ratJson b], .pair a b)
    else
      let x ← genPos s
      return (ratJson x, .num x)

def optRat : Option Rat → Json
  | some x => ratJson x
  | none => .null

def optPair : Option (Rat × Rat) → Json
  | some (a, b) => Json.arr #[ratJson a, ratJson b]
  | none => .null

def issues (n : Nat) : Json := Json.arr ((List.replicate n (Json.str "invalidProp@props.bind")).toArray)

def gen (i : Nat) : Gen Json := do
  let (s, range) ← genSlider
  let props := sliderProps s range
  let (vj, v) ← genVal s range
  let base (fn : String) : List (String × Json) := [("name", .str s!"{fn}: random {i}"), ("fn", .str fn), ("props", props), ("value", vj)]
  match ← below 3 with
  | 0 =>
    if range then
      let ((a, b), n) := bounds s v
      return Json.mkObj (base "sliderBounds" ++ [("expected", Json.arr #[ratJson a, ratJson b]), ("issues", issues n)])
    else
      let (x, r) := value s v
      return Json.mkObj (base "sliderValue" ++ [("expected", ratJson x), ("issues", issues (if r then 1 else 0))])
  | 1 =>
    let raw ← genPos s
    if range then
      let t ← pick [Thumb.lower, Thumb.upper]
      return Json.mkObj (base "slideThumb" ++ [("thumb", Json.str (if t = .lower then "lower" else "upper")), ("raw", ratJson raw),
        ("expected", optPair (slideThumb s t raw v))])
    else
      return Json.mkObj (base "slide" ++ [("raw", ratJson raw), ("expected", optRat (slide s raw v))])
  | _ =>
    match s.step with
    | none =>
      let raw ← genPos s
      return Json.mkObj (base "slide" ++ [("raw", ratJson raw), ("expected", optRat (slide { s with step := none } raw (if range then .null else v)))])
    | some u =>
      let up ← chance 2
      let t ← (if range then pick [none, some Thumb.lower, some Thumb.upper] else pure none)
      let r := nudge s u range t up v
      let thumbJson : Json := match t with | some .lower => "lower" | some .upper => "upper" | none => .null
      return Json.mkObj (base "nudge" ++ [("thumb", thumbJson), ("up", Json.bool up),
        ("expected", match r with | .inl p => optPair p | .inr x => optRat x)])

def main (args : List String) : IO Unit := do
  match args with
  | [count, seed] =>
    let n := count.toNat!
    let g : Gen (Array Json) := do
      let mut out := #[]
      for i in [0:n] do
        out := out.push (← gen i)
      return out
    let (rows, _) := g.run (seed.toNat!.toUInt64 + 1)
    for r in rows do
      IO.println r.compress
  | _ => IO.eprintln "usage: jsonui-slider-model <count> <seed>"
