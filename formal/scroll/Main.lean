/-
  差分テストの表を作る実行ファイル。
  使い方:
    jsonui-scroll-model spy <件数> <乱数の種>   … scroll-spy.json と同じ形（cases・holds）
    jsonui-scroll-model end <件数> <乱数の種>   … end-reached.json と同じ形（cases）
  長さは 1/4 pt、時刻は 1/4 秒の整数で決め、JSON には 4 で割った数で書く。
-/
import Lean.Data.Json
import JsonUIScrollModel

open Lean JsonUIScrollModel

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

/-- 1/4 単位の整数を JSON の数に（q / 4 = q·25 / 100）。 -/
def quarter (q : Int) : Json := .num (JsonNumber.mk (q * 25) 2)

def optStr : Option String → Json
  | some s => .str s
  | none => .null

def names : List String := ["a", "b", "c", "d", "e", "f", "g", "h"]

/-! ## 節 -/

def genSpy (idx : Nat) : Gen Json := do
  let n := (← below 7) + 1
  -- id（たまに書かない・たまに同じ名前を 2 度使う）
  let mut ids : List (Option String) := []
  for k in [0:n] do
    let none? ← chance 4
    let dup ← chance 8
    ids := ids ++ [if none? then none else if dup && k > 0 then some names[k - 1]! else some names[k]!]
  let mut sticky : List Nat := []
  for k in [0:n] do
    if ← chance 5 then sticky := sticky ++ [k]
  let inset : Int ← pick [0, 0, 0, 40, 200]
  let useInset ← chance 3
  let inset := if useInset then inset else 0
  -- 並べた位置（0 から下へ）
  let mut tops : List Int := []
  let mut y : Int := 0
  for _ in [0:n] do
    tops := tops ++ [y]
    y := y + Int.ofNat (← pick [0, 4, 40, 100, 400, 1000])
  let bottoms := (tops.drop 1) ++ [y]
  -- 上端の線の前後に、どれかの子の上端が来るように送る。
  let target ← below n
  let d : Int ← pick [-3, -2, -1, 0, 1, 2, 3, 40, -40]
  let offset := tops[target]! - (inset + d)
  let lazy ← chance 2
  let atEnd ← chance 5
  -- 遅延なら、置かれている子は続いた一部（[lo, hi)）。貼り付く子は置かれていれば上端に貼り付く。
  let lo ← if lazy then below n else pure 0
  let hi ← if lazy then do pure (lo + (← below (n - lo)) + 1) else pure n
  let mut frames : List (Nat × Frame) := []
  let mut framesJson : List (String × Json) := []
  for k in [0:n] do
    let placed := lo ≤ k && k < hi
    let stickyPlaced := sticky.contains k && (← chance 2)
    if placed || stickyPlaced then
      let t0 := tops[k]! - offset
      let b0 := bottoms[k]! - offset
      let (t, b) := if sticky.contains k && t0 < inset then (inset, inset + (b0 - t0)) else (t0, b0)
      frames := frames ++ [(k, { top := t, bottom := b })]
      framesJson := framesJson ++ [(toString k, Json.mkObj [("top", quarter t), ("bottom", quarter b)])]
  let expect := sectionOf ids sticky frames lazy atEnd inset
  let base := [("name", Json.str s!"model {idx}: {n} children, lazy {lazy}, atEnd {atEnd}"),
    ("ids", toJson (ids.map optStr)), ("sticky", toJson sticky), ("frames", Json.mkObj framesJson),
    ("lazy", .bool lazy), ("atEnd", .bool atEnd)]
  let insetJson := if useInset then [("inset", quarter inset)] else []
  return Json.mkObj (base ++ insetJson ++ [("expect", optStr expect)])

def genHold (idx : Nat) : Gen Json := do
  let n := (← below 5) + 1
  let ids : List (Option String) := (List.range n).map (fun k => some names[k]!)
  let mut sticky : List Nat := []
  for k in [0:n] do
    if ← chance 4 then sticky := sticky ++ [k]
  let key ← pick (names.take (n + 1))
  let from? : Option Int ← if ← chance 4 then pure none else do pure (some (Int.ofNat (← pick [0, 100, 4000])))
  let now0 : Int ← pick [0, 4, 400]
  let mut held := hold key ids sticky from? now0
  let heldAtStart := held.isSome
  let steps := (← below 4) + 1
  let mut now := now0
  let mut stepsJson : Array Json := #[]
  for _ in [0:steps] do
    now := now + Int.ofNat (← pick [0, 1, 2, 5, 6, 7])
    let found ← pick (ids.filterMap id)
    let base := from?.getD 0
    let offset := base + (← pick [-1, 0, 1, 2, 3, 400])
    let atEnd ← chance 3
    held := held.bind (fun h => resolve h (some found) offset atEnd now)
    let w := written held (some found)
    stepsJson := stepsJson.push (Json.mkObj [("found", .str found), ("offset", quarter offset),
      ("atEnd", .bool atEnd), ("now", quarter now), ("expect", optStr w)])
  let fromJson := match from? with | some f => quarter f | none => .null
  return Json.mkObj [("name", .str s!"model {idx}: key {key}, {steps} steps"), ("key", .str key),
    ("ids", toJson (ids.map optStr)), ("sticky", toJson sticky), ("from", fromJson), ("now", quarter now0),
    ("held", .bool heldAtStart), ("steps", .arr stepsJson)]

/-! ## 端に届いたときの呼び出し -/

def genEnd (idx : Nat) : Gen Json := do
  let edge ← pick [Edge.finish, Edge.finish, Edge.start]
  let threshold : Int ← pick [1, 2, 3, 5, 5, 100]
  let mut g := Gate.new threshold edge
  let mut count : Int ← pick [0, 1, 3, 10, 20]
  let n := (← below 14) + 1
  let mut steps : Array Json := #[]
  let mut shown : List Int := []
  for _ in [0:n] do
    let kind ← below 10
    if kind < 5 then
      -- 描かれた（端の近く・範囲の境目・範囲の外・数の外）
      if ← chance 4 then count := count + Int.ofNat (← pick [0, 1, 5, 10])
      let near : Int := if edge == .finish then count - 1 else 0
      let i : Int ← pick [near, near, count - g.threshold, count - g.threshold - 1, 0, count, count + 1, -1]
      let (g', fire) := g.appeared i count
      g := g'
      shown := i :: shown
      steps := steps.push (Json.mkObj [("appeared", toJson i), ("count", toJson count), ("fire", .bool fire)])
    else if kind < 7 then
      let i ← if shown.isEmpty then pure 0 else pick shown
      let withCount ← chance 2
      let c := if withCount then some count else none
      g := g.disappeared i c
      let base := [("disappeared", toJson i)]
      steps := steps.push (Json.mkObj (base ++ (match c with | some c => [("count", toJson c)] | none => [])))
    else if kind < 8 then
      g := g.dropped
      steps := steps.push (Json.mkObj [("dropped", .bool true)])
    else
      let (g', fire) := g.idle
      g := g'
      steps := steps.push (Json.mkObj [("idle", .bool true), ("fire", .bool fire)])
  let edgeJson := if edge == .start then [("edge", Json.str "start")] else []
  return Json.mkObj ([("name", Json.str s!"model {idx}: threshold {threshold}, {n} steps")] ++ edgeJson ++
    [("threshold", toJson threshold), ("steps", .arr steps)])

def run (gen : Nat → Gen Json) (count seed : Nat) (s : UInt64) : Array Json × UInt64 := Id.run do
  let mut st := s
  let mut out := #[]
  for i in [0:count] do
    let (j, st') := (gen (i + 1)).run st
    st := st'
    out := out.push j
  return (out, st)

def main (args : List String) : IO Unit := do
  match args with
  | [kind, count, seed] =>
    let count := count.toNat!
    let s : UInt64 := (seed.toNat! + 0x9E3779B97F4A7C15).toUInt64
    match kind with
    | "spy" =>
      let (cases, s1) := run genSpy count 0 s
      let (holds, _) := run genHold (count / 4 + 10) 0 s1
      IO.println (Json.mkObj [("cases", .arr cases), ("holds", .arr holds)]).compress
    | "end" =>
      let (cases, _) := run genEnd count 0 s
      IO.println (Json.mkObj [("cases", .arr cases)]).compress
    | _ => throw (IO.userError "kind は spy か end")
  | _ => throw (IO.userError "使い方: jsonui-scroll-model spy|end <件数> <乱数の種>")
