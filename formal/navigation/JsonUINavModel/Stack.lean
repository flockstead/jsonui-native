/-
ライブラリ標準の画面の履歴（仕様 1.5 節、実装は `JsonUINavigationStack`）の模型。

- 画面の並び `entries`、次に振る番号 `next`、結果を待つ画面 `reqs`（開いた側の画面の番号と `onResult` の長さ）、
  読み戻しで `onResult` を失った画面 `lost`、受け取っていない結果 `pending`。
- `navigate`（push・modal・sheet・root）、`back`（結果つきも）、`close`、`dismiss`、`popTo`、結果の受け取り、保存からの読み戻し。
- 結果の値は表の JSON の文字列のまま持つ（模型は中身を見ない）。シートの高さは既定だけを扱う。
-/
namespace JsonUINavModel

structure Entry where
  id : Nat
  route : String
  /-- `params` の正規化した JSON（無ければ `null`）。 -/
  params : String
  modal : Bool
  sheet : Bool
  deriving Repr, DecidableEq

/-- 結果を待つ画面。`opener` は `navigate` を送った（開いた側の）画面の番号。 -/
structure Req where
  id : Nat
  opener : Nat
  len : Nat
  deriving Repr, DecidableEq

structure Pending where
  entry : Nat
  result : String
  len : Nat
  deriving Repr, DecidableEq

structure St where
  entries : List Entry
  next : Nat
  reqs : List Req
  lost : List Nat
  pending : Option Pending
  deriving Repr

def maxEntries : Nat := 100

def St.init (root : String) (params : String := "null") : St := ⟨[⟨0, root, params, false, false⟩], 1, [], [], none⟩

def St.ids (s : St) : List Nat := s.entries.map (·.id)

def St.topId (s : St) : Nat := (s.entries.getLast?.map (·.id)).getD 0

/-- 並びの中の `id` の位置。 -/
def idxOf : List Entry → Nat → Option Nat
  | [], _ => none
  | e :: r, i => if e.id = i then some 0 else (idxOf r i).map (· + 1)

/-- 並びから消えた画面の、結果を待つことと受け取っていない結果を捨てる。 -/
def prune (s : St) : St :=
  let ids := s.ids
  { s with
    reqs := s.reqs.filter (fun r => ids.contains r.id)
    lost := s.lost.filter (fun i => ids.contains i)
    pending := s.pending.filter (fun d => ids.contains d.entry) }

def append (s : St) (route params : String) (modal sheet : Bool) : Option St :=
  if s.entries.length < maxEntries then
    some { s with entries := s.entries ++ [⟨s.next, route, params, modal, sheet⟩], next := s.next + 1 }
  else none

def reset (s : St) (route params : String) : St :=
  prune { s with entries := [⟨s.next, route, params, false, false⟩], next := s.next + 1 }

def openScreen (s : St) (route params pres : String) : Option St :=
  if pres = "modal" then append s route params true false
  else if pres = "sheet" then append s route params true true
  else if pres = "root" then some (reset s route params)
  else append s route params false false

/-- `navigate`。`onResult` の長さが 0 でなく、`root` でなく、送った画面がいちばん上なら、開いた画面の結果を待つ。 -/
def navigate (s : St) (route params pres : String) (len : Nat) (sender : Option Nat) : Option St :=
  let fromTop := sender.all (· = s.topId)
  if pres = "root" ∨ len = 0 ∨ fromTop = false then openScreen s route params pres
  else
    match openScreen s route params pres with
    | none => none
    | some s' => some { s' with reqs := ⟨s'.topId, s.topId, len⟩ :: s'.reqs }

/-- `id` の画面とその上を閉じる。`result` があり、`id` の画面が結果を待たれていれば、すぐ下の画面に返す（実装と同じく、
開いた側の番号でなく並びのすぐ下の画面に置く。それが開いた側であることは `deliver_to_opener` が示す）。 -/
def close (s : St) (id : Nat) (result : Option String) : Option St :=
  match idxOf s.entries id with
  | none => none
  | some 0 => none
  | some (k + 1) =>
    let kept := s.entries.take (k + 1)
    let pending :=
      match result, s.reqs.find? (·.id = id) with
      | some v, some r => some ⟨(s.entries[k]?.map (·.id)).getD 0, v, r.len⟩
      | _, _ => s.pending
    some (prune { s with entries := kept, pending := pending })

def back (s : St) (result : Option String) : Option St := close s s.topId result

def take (s : St) (id : Nat) : Option St :=
  match s.pending with
  | some d => if d.entry = id then some { s with pending := none } else none
  | none => none

/-- 最後のモーダルの始まりの位置。 -/
def lastModal : List Entry → Option Nat
  | [] => none
  | e :: r => match lastModal r with
    | some i => some (i + 1)
    | none => if e.modal then some 0 else none

def dismiss (s : St) : Option St :=
  match lastModal s.entries with
  | none => none
  | some i => some (prune { s with entries := s.entries.take i })

def popTo (s : St) (id : Nat) : Option St :=
  match idxOf s.entries id with
  | none => none
  | some k => if k + 1 < s.entries.length then some (prune { s with entries := s.entries.take (k + 1) }) else none

/-- 結果を待っている画面（読み戻しで失ったものも）。 -/
def St.awaiting (s : St) : List Nat := s.reqs.map (·.id) ++ s.lost

/-- 保存からの読み戻し。番号は並びの最大の次から振り直す。結果を待つことは失った印だけ残す。 -/
def restore (s : St) : St :=
  { entries := s.entries
    next := (s.ids.foldl max 0) + 1
    reqs := []
    lost := s.awaiting.filter (fun i => (s.entries.drop 1).map (·.id) |>.contains i)
    pending := none }

inductive Ev where
  | push (route params : String)
  | present (route params : String)
  | sheet (route params : String)
  | reset (route params : String)
  | nav (route params pres : String)
  | back
  | backR (v : String)
  | dismiss
  | popTo (id : Nat)
  | openR (route pres : String) (len : Nat) (sender : Option Nat)
  | close (id : Nat) (v : Option String)
  | take (id : Nat)
  | restore

/-- 1 つの出来事を当てる。`none` は「変わらない」（`changed` が偽）。 -/
def step (s : St) : Ev → Option St
  | .push r q => append s r q false false
  | .present r q => append s r q true false
  | .sheet r q => append s r q true true
  | .reset r q => some (reset s r q)
  | .nav r q p => openScreen s r q p
  | .back => back s none
  | .backR v => back s (some v)
  | .dismiss => dismiss s
  | .popTo i => popTo s i
  | .openR r p n f => navigate s r "null" p n f
  | .close i v => close s i v
  | .take i => take s i
  | .restore => some (restore s)

/-- 左上のボタン。 -/
def leading (s : St) (i : Nat) : String :=
  match s.entries[i]? with
  | none => "none"
  | some e => if e.modal then "close" else if i = 0 then "none" else "back"

end JsonUINavModel
