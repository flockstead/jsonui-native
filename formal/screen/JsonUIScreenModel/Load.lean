/-
  画面のドキュメントを取得するときの状態の移り変わり（`docs/spec/screen-loading.md`。`JsonUIScreenLoadState`）の模型。

  ドキュメントは番号（`Nat`）で表す（中身は比べるだけなので、番号の一致で足りる）。キャッシュの経過・`maxAge` は整数の秒。
-/
namespace JsonUIScreenModel

inductive Phase where
  | idle | loading | ready | failed
  deriving Repr, BEq, DecidableEq, Inhabited

inductive Source where
  | cache | network | fallback
  deriving Repr, BEq, DecidableEq, Inhabited

inductive Effect where
  | readCache
  | fetch (id : Nat)
  | cancel (id : Nat)
  | writeCache (doc : Nat)
  deriving Repr, BEq, DecidableEq

structure CacheEntry where
  doc : Nat
  age : Int
  deriving Repr, BEq

structure State where
  maxAge : Option Int
  fallback : Option Nat
  phase : Phase := .idle
  source : Option Source := none
  document : Option Nat := none
  /-- 最後の失敗（失敗の文言の番号）。 -/
  error : Option Nat := none
  active : Bool := false
  readingCache : Bool := false
  inFlight : Option Nat := none
  interrupted : Bool := false
  lastId : Nat := 0
  deriving Repr

def State.refreshing (s : State) : Bool := s.inFlight.isSome

/-- `maxAge` より若いか。`maxAge` が無い・正でない、経過が負なら古い。 -/
def State.isFresh (s : State) (age : Int) : Bool :=
  match s.maxAge with
  | none => false
  | some m => decide (0 < m) && decide (0 ≤ age) && decide (age < m)

/-- 取得を始める（表示されていなければ、次の start まで待つ）。 -/
def State.fetch (s : State) : State × List Effect :=
  let phase := if s.document.isNone then Phase.loading else s.phase
  if !s.active then
    ({ s with interrupted := true, phase := phase }, [])
  else
    let cancels := match s.inFlight with | some i => [Effect.cancel i] | none => []
    let next := s.lastId + 1
    ({ s with lastId := next, inFlight := some next, interrupted := false, phase := phase },
      cancels ++ [Effect.fetch next])

def State.start (s : State) : State × List Effect :=
  let s := { s with active := true }
  if s.phase == .idle then ({ s with phase := .loading, readingCache := true }, [.readCache])
  else if !s.interrupted && s.phase != .failed then (s, [])
  else s.fetch

def State.stop (s : State) : State × List Effect :=
  let s := { s with active := false }
  if s.readingCache then ({ s with readingCache := false, phase := .idle }, [])
  else match s.inFlight with
    | none => (s, [])
    | some id => ({ s with inFlight := none, interrupted := true }, [.cancel id])

def State.refresh (s : State) : State × List Effect :=
  if s.phase == .idle || s.readingCache then (s, []) else s.fetch

def State.cacheLoaded (s : State) (entry : Option CacheEntry) : State × List Effect :=
  if !s.readingCache then (s, [])
  else
    let s := { s with readingCache := false }
    match entry with
    | some e =>
      let s := { s with phase := .ready, source := some .cache, document := some e.doc }
      if s.isFresh e.age then (s, []) else s.fetch
    | none => s.fetch

def State.succeeded (s : State) (id doc : Nat) : State × List Effect :=
  if s.inFlight != some id then (s, [])
  else ({ s with inFlight := none, phase := .ready, source := some .network, document := some doc, error := none },
    [.writeCache doc])

def State.failed (s : State) (id err : Nat) : State × List Effect :=
  if s.inFlight != some id then (s, [])
  else
    let s := { s with inFlight := none, error := some err }
    if s.document.isNone then
      match s.fallback with
      | some f => ({ s with phase := .ready, source := some .fallback, document := some f }, [])
      | none => ({ s with phase := .failed }, [])
    else (s, [])

inductive Event where
  | start | stop | refresh
  | cacheLoaded (entry : Option CacheEntry)
  | succeeded (id doc : Nat)
  | failed (id err : Nat)
  deriving Repr

def State.step (s : State) : Event → State × List Effect
  | .start => s.start
  | .stop => s.stop
  | .refresh => s.refresh
  | .cacheLoaded e => s.cacheLoaded e
  | .succeeded id doc => s.succeeded id doc
  | .failed id err => s.failed id err

/-- 出来事の列を流し、出た指示を順につなぐ。 -/
def run (s : State) : List Event → State × List Effect
  | [] => (s, [])
  | e :: es =>
    let (s1, f1) := s.step e
    let (s2, f2) := run s1 es
    (s2, f1 ++ f2)

/-- 指示を順に当てたときのキャッシュの中身（最後に書いたもの）。 -/
def cacheAfter (init : Option Nat) (effects : List Effect) : Option Nat :=
  effects.foldl (fun c e => match e with | .writeCache d => some d | _ => c) init

end JsonUIScreenModel
