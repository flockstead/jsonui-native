/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-calendar-model <件数> <乱数の種>
  `calendar` の selection・selectable・select・mark・weeks・opening・move に、でたらめな入力を与え、模型（Calendar.lean）で
  期待値を決めて、1 行に 1 件の JSON を出す（整形は difftest/table.py）。
-/
import Lean.Data.Json
import JsonUICalendarModel

open Lean JsonUICalendarModel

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
def dateJson (d : Date) : Json := str d.text
def monthText (m : Month) : Json := str ((Date.text ⟨m.year, m.month, 1⟩).take 7)

/-- 場面の月：両端（0001・9999）、ユリウス暦との境（1582）、うるう年の境（1900・2000・2100）、今ごろ。 -/
def genMonth : Gen Month := do
  let y ← pick [1, 1, 2, 1582, 1600, 1900, 2000, 2024, 2025, 2026, 2026, 2027, 2100, 9998, 9999, 9999]
  let y ← (do if ← chance 4 then return 1 + (← below 9999) else return y)
  return ⟨y, 1 + (← below 12)⟩

/-- 月 `m` の前後 1 か月の中の日。 -/
def genDay (m : Month) : Gen Date := do
  let delta : Int ← pick [-1, 0, 0, 0, 1]
  let n := (Month.ofIndex (m.index + delta)).getD m
  let d := 1 + (← below (days n.year n.month))
  return ⟨n.year, n.month, d⟩

def optDate (m : Month) (k : Nat) : Gen (Option Date) := do
  if ← chance k then return some (← genDay m) else return none

def genCalendar (m : Month) : Gen (Calendar × Json × Nat) := do
  let range ← chance 2
  let lo ← optDate m 3
  let hi ← optDate m 3
  let n ← pick [0, 0, 1, 3, 8]
  let mut dd : List Date := []
  for _ in [0:n] do
    dd := dd ++ [← genDay m]
  let disabled ← (do return (← below 12) == 0)
  let today ← optDate m 3
  let ws ← pick [0, 1]
  let c := Calendar.make range lo hi dd disabled today
  let props := Json.mkObj ((if range then [("range", Json.bool true)] else []) ++
    (match lo with | some d => [("min", dateJson d)] | none => []) ++
    (match hi with | some d => [("max", dateJson d)] | none => []) ++
    (if dd.isEmpty then [] else [("disabledDates", Json.arr (dd.map dateJson).toArray)]) ++
    (if disabled then [("disabled", Json.bool true)] else []) ++
    (match today with | some d => [("today", dateJson d)] | none => []) ++
    (if ws == 1 then [("weekStart", Json.str "monday")] else []))
  return (c, props, ws)

def genText (m : Month) : Gen Text := do
  match ← below 6 with
  | 0 => pick [[], "2026-1-05".toList.map Char.toNat, "2026-02-30".toList.map Char.toNat, "２０２６-１２-０５".toList.map Char.toNat,
      "0000-01-01".toList.map Char.toNat, "2026-12-05T00:00".toList.map Char.toNat]
  | _ => return (← genDay m).text

def genField (m : Month) : Gen (Field × Option Json) := do
  match ← below 8 with
  | 0 => return (.missing, none)
  | 1 | 2 => return (.null, some .null)
  | 3 => return (.other, some (Json.num ⟨7, 0⟩))
  | _ => let t ← genText m; return (.str t, some (str t))

def genCur (m : Month) (c : Calendar) (sel : Bool) : Gen (Cur × Json) := do
  match ← below 10 with
  | 0 => return (.null, .null)
  | 1 => return (.other, ← pick [Json.num ⟨42, 0⟩, Json.bool true, Json.arr #[]])
  | 2 | 3 | 4 =>
    if c.range && !sel then
      -- 始まりだけ選んだ途中（押したときの判定に効く）
      let t := (← genDay m).text
      return (.obj (.str t) .null false, Json.mkObj [("start", str t), ("end", .null)])
    let t ← genText m
    return (.str t, str t)
  | _ =>
    let (s, sj) ← genField m
    let (f, fj) ← genField m
    let extra ← (do return (← below 8) == 0)
    let fields := (match sj with | some j => [("start", j)] | none => []) ++ (match fj with | some j => [("end", j)] | none => []) ++
      (if extra then [("note", Json.num ⟨1, 0⟩)] else [])
    return (.obj s f extra, Json.mkObj fields)

def selJson : Option Selection → Json
  | some ⟨s, f⟩ => Json.mkObj [("start", dateJson s), ("end", match f with | some e => dateJson e | none => .null)]
  | none => .null

def outJson : Option Out → Json
  | some o => match o.toCur with
    | .str t => str t
    | .obj (.str s) (.str e) _ => Json.mkObj [("start", str s), ("end", str e)]
    | .obj (.str s) _ _ => Json.mkObj [("start", str s), ("end", .null)]
    | _ => .null
  | none => .null

def issues (n : Nat) : Json := Json.arr ((List.replicate n (Json.str "invalidProp@bind")).toArray)

def gen (i : Nat) : Gen Json := do
  let m ← genMonth
  let (c, props, ws) ← genCalendar m
  let base (fn : String) : List (String × Json) := [("fn", .str fn), ("name", .str s!"{fn}: random {i}"), ("props", props)]
  match ← below 9 with
  | 0 =>
    let (cur, cj) ← genCur m c true
    let (sel, n) := c.selection cur
    return Json.mkObj (base "selection" ++ [("value", cj), ("expect", selJson sel), ("issues", issues n)])
  | 1 =>
    let d ← genDay m
    return Json.mkObj (base "selectable" ++ [("day", dateJson d), ("expect", Json.bool (c.selectable d))])
  | 2 | 3 | 4 =>
    let (cur, cj) ← genCur m c false
    let d ← (do
      -- 押せない日・始まりの日も押す
      if ← chance 4 then return (← pick (c.disabledDates ++ (match c.lo with | some l => [l] | none => []) ++ [← genDay m]))
      else genDay m)
    return Json.mkObj (base "select" ++ [("current", cj), ("day", dateJson d), ("expect", outJson (c.select d cur))])
  | 5 =>
    let s ← genDay m
    let f ← (do if ← chance 3 then return none else return some (← genDay m))
    let f := if (← chance 6) then some s else f
    let d ← pick [s, f.getD s, ← genDay m, ← genDay m]
    return Json.mkObj (base "mark" ++ [("selection", selJson (some ⟨s, f⟩)), ("day", dateJson d), ("expect", Json.str (match mark d (some ⟨s, f⟩) with
      | .unselected => "unselected" | .single => "single" | .start => "start" | .finish => "end" | .middle => "middle"))])
  | 6 =>
    let w := weeks ws m.year m.month
    return Json.mkObj (base "weeks" ++ [("month", monthText m),
      ("expect", Json.arr (w.map (fun wk => Json.arr (wk.map (fun x => match x with | some n => Json.num ⟨n, 0⟩ | none => .null)).toArray)).toArray)])
  | 7 =>
    let (cur, cj) ← genCur m c true
    let dt ← optDate m 2
    let sel := (c.selection cur).1
    return Json.mkObj (base "opening" ++ [("value", cj)] ++ (match dt with | some d => [("deviceToday", dateJson d)] | none => []) ++
      [("expect", monthText (c.openingMonth sel dt))])
  | _ =>
    let delta : Int ← pick [-1, 1, -1, 1, 0, -12, 12, -13, 25, -120000, 120000, -2147483648, 2147483647]
    let r := c.move m delta
    return Json.mkObj (base "move" ++ [("month", monthText m), ("delta", Json.num ⟨delta, 0⟩), ("expect", match r with | some n => monthText n | none => .null)])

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
  | _ => IO.eprintln "usage: jsonui-calendar-model <count> <seed>"
