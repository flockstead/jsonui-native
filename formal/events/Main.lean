/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-events-model <件数> <乱数の種>（締め切りのイベントは jsonui-events-model expire <件数> <乱数の種>）
  でたらめな出来事の列（イベントが来た・予約した時刻になった・実行が終わった）を作り、模型（Gate.lean）で各段の指示を決めて、
  schema/samples/events/gate.json と同じ形の JSON で出す（整形は difftest/table.py）。
-/
import Lean.Data.Json
import JsonUIEventsModel

open Lean JsonUIEventsModel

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

def effectText : Effect → String
  | .start id => s!"start {id}"
  | .cancel id => s!"cancel {id}"
  | .schedule t => s!"schedule {t}"

def eventJson : Event → Json
  | .trigger t => Json.mkObj [("trigger", toJson t)]
  | .tick t => Json.mkObj [("tick", toJson t)]
  | .finished id => Json.mkObj [("finished", toJson id)]

def genCase (idx : Nat) : Gen Json := do
  let conc ← pick [Concurrency.drop, .replace]
  let deb : Int ← pick [0, 0, 100, 300, -5]
  let n := (← below 12) + 1
  let mut g : Gate := { concurrency := conc, debounce := deb }
  let mut now : Int := Int.ofNat (← below 50)
  let mut events : Array Json := #[]
  let mut expect : Array Json := #[]
  let mut busy : Array Json := #[]
  let mut dropped : Array Json := #[]
  for _ in [0:n] do
    now := now + Int.ofNat (← pick [0, 1, 50, 99, 100, 101, 250, 300, 301])
    let kind ← below 3
    let e : Event ← match kind with
      | 0 => pure (.trigger now)
      | 1 => do
        let t ← match g.deadline with
          | some d => pick [d, d - 1, d + 1, now]
          | none => pure now
        now := max now t
        pure (.tick t)
      | _ => do
        let id ← pick [g.running.getD 0, g.lastID, g.lastID - 1, g.lastID + 1, 0]
        pure (.finished id)
    let (g', effs) := step g e
    g := g'
    events := events.push (eventJson e)
    expect := expect.push (toJson (effs.map effectText))
    busy := busy.push (.bool g.busy)
    dropped := dropped.push (.bool g.droppedLast)
  let concName := match conc with | .drop => "drop" | .replace => "replace"
  let base := [("name", Json.str s!"model {idx}: {concName}, debounce {deb}, {n} events"), ("concurrency", .str concName)]
  let deb' := if deb == 0 then [] else [("debounceMs", toJson deb)]
  return Json.mkObj (base ++ deb' ++ [("events", .arr events), ("expect", .arr expect), ("busy", .arr busy), ("dropped", .arr dropped)])

/-! ## 締め切りのイベント（Expiry.lean）の表

`jsonui-events-model expire <件数> <乱数の種>`。締め切り・`env.now` を、基準の時刻 1700000000000 の前後の少ない値から選び、
同じ値が続く・戻る・読めない値（番号 0〜3）・`null` が出やすいようにする。読めない値の JSON への直しは difftest/expire.py。
-/

def expireBase : Int := 1700000000000

def expireValJson : Expiry.Val → Json
  | .num ms => toJson ms
  | .null => .null
  | .bad k => Json.mkObj [("bad", toJson k)]

def genExpireCase (idx : Nat) : Gen Json := do
  let n := (← below 8) + 1
  let mut mark : Option Expiry.Mark := none
  let mut steps : Array Json := #[]
  let mut now : Int := expireBase + (← pick [-2000, -1000, -1, 0])
  for _ in [0:n] do
    let e : Expiry.Val ← match ← below 6 with
      | 0 => pure .null
      | 1 => pure (.bad (← below 4))
      | _ => pure (.num (expireBase + (← pick [-1000, 0, 0, 1, 1000, 2000])))
    -- env.now は進むのが多いが、止まる・戻る・null も混ぜる
    now := now + (← pick [0, 0, 1, 999, 1000, -1, -1000])
    let t : Option Int ← if (← below 8) == 0 then pure none else pure (some now)
    let d := Expiry.decide e t mark
    mark := some d.mark
    steps := steps.push (Json.mkObj [
      ("expiresAt", expireValJson e), ("now", match t with | some v => toJson v | none => .null),
      ("fires", .bool d.fires), ("issues", toJson d.issues),
      ("fired", match d.mark.fired with | some v => toJson v | none => .null)])
  return Json.mkObj [("name", .str s!"model expire {idx}: {n} steps"), ("steps", .arr steps)]

def main (args : List String) : IO UInt32 := do
  if let ["expire", countText, seedText] := args then
    let gen : Gen (Array Json) := do
      let mut cases := #[]
      for i in [0:countText.toNat!] do cases := cases.push (← genExpireCase i)
      return cases
    let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
    IO.println (Json.compress (Json.mkObj [("decide", .arr cases)]))
    return 0
  let [countText, seedText] := args | IO.eprintln "usage: jsonui-events-model [expire] <count> <seed>"; return 2
  let gen : Gen (Array Json) := do
    let mut cases := #[]
    for i in [0:countText.toNat!] do cases := cases.push (← genCase i)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
  return 0
