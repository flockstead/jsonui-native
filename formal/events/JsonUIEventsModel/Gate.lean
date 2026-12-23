/-
  連打の扱い（仕様 10 節、`concurrency`・`debounceMs`）の模型。実装は両方のコアの `JsonUIEventGate`。
  時刻（ミリ秒）を受け取って、レンダラへの指示（実行を始める・取り消す・時刻を予約する）を返すだけの状態機械。
  時刻の足し算の溢れ（2^63-1 に丸める）は模型では扱わない（`Int` は溢れない。各実装のテストで確かめている）。
-/
namespace JsonUIEventsModel

inductive Concurrency where
  | drop
  | replace
  deriving DecidableEq, Repr, Inhabited

/-- レンダラへの指示。 -/
inductive Effect where
  | start (id : Nat)
  | cancel (id : Nat)
  | schedule (at_ : Int)
  deriving DecidableEq, Repr

/-- 入力。 -/
inductive Event where
  | trigger (now : Int)
  | tick (now : Int)
  | finished (id : Nat)
  deriving DecidableEq, Repr

structure Gate where
  concurrency : Concurrency := .drop
  /-- 0 以下なら debounce しない。 -/
  debounce : Int := 0
  running : Option Nat := none
  deadline : Option Int := none
  lastID : Nat := 0
  droppedLast : Bool := false
  deriving Repr

def Gate.busy (g : Gate) : Bool := g.running.isSome || g.deadline.isSome

/-- 実行する（実行中なら `drop` は捨て、`replace` は取り消してから始める）。 -/
def fire (g : Gate) : Gate × List Effect :=
  match g.running with
  | some cur =>
    match g.concurrency with
    | .drop => ({ g with droppedLast := true }, [])
    | .replace => ({ g with running := some (g.lastID + 1), lastID := g.lastID + 1 }, [.cancel cur, .start (g.lastID + 1)])
  | none => ({ g with running := some (g.lastID + 1), lastID := g.lastID + 1 }, [.start (g.lastID + 1)])

def step (g : Gate) : Event → Gate × List Effect
  | .trigger now =>
    let g := { g with droppedLast := false }
    if g.debounce > 0 then ({ g with deadline := some (now + g.debounce) }, [.schedule (now + g.debounce)])
    else fire g
  | .tick now =>
    let g := { g with droppedLast := false }
    match g.deadline with
    | none => (g, [])
    | some d => if now ≥ d then fire { g with deadline := none } else (g, [.schedule d])
  | .finished id =>
    (if g.running = some id then { g with running := none } else g, [])

/-- 出来事の列を順に与え、各段の指示と、終わった状態を返す。 -/
def run (g : Gate) : List Event → List (List Effect) × Gate
  | [] => ([], g)
  | e :: es =>
    let r := step g e
    let rest := run r.1 es
    (r.2 :: rest.1, rest.2)

/-! ## レンダラの側：いま走っている実行の集まり -/

/-- 指示どおりに動いたときの、走っている実行の番号の集まり。 -/
def applyEffects (live : List Nat) : List Effect → List Nat
  | [] => live
  | .start id :: es => applyEffects (id :: live) es
  | .cancel id :: es => applyEffects (live.filter (· != id)) es
  | .schedule _ :: es => applyEffects live es

/-- 実行が終わった（`finished`）ときは、その番号を集まりから除く。 -/
def applyEvent (live : List Nat) : Event → List Nat
  | .finished id => live.filter (· != id)
  | _ => live

end JsonUIEventsModel
