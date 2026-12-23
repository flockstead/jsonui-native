/-
  データソース 1 つの読み込みの状態と、その移り変わり（仕様 11 節・11.2〜11.4 節）の模型。

  出来事（表示された・消えた・reload・loadMore・refresh・reloadOn の変化・取得の結果）を受け取って、
  次の状態と、取得の開始・取り消しの指示を返す 1 つの関数 `step` として書く。
  値は Lean の JSON（`Lean.Json`）のまま持つ。証明（Proofs.lean）は取得の番号の決まりだけを見るので、
  値の中身には立ち入らない。
-/
import Lean.Data.Json

namespace JsonUIDataModel

open Lean

inductive Status | idle | loading | success | error
  deriving DecidableEq, Repr

def Status.name : Status → String
  | .idle => "idle" | .loading => "loading" | .success => "success" | .error => "error"

inductive Load | onAppear | manual
  deriving DecidableEq, Repr

inductive Direction | append | prepend
  deriving DecidableEq, Repr

/-- パス。`""`（応答そのもの）は空の列、`a.b` は `["a", "b"]`。
  模型が読むのはキーだけのパス（配列の添字のセグメントは模型の外。表もキーだけで作る）。
  `refreshInterval` も整数の秒だけを扱う（小数の間隔は模型の外）。 -/
abbrev Path := List String

structure Paging where
  items : Path
  cursor : Option Path := none
  hasMore : Option Path := none
  direction : Direction := .append

inductive Mode | replace | append
  deriving DecidableEq, Repr

/-- データソースの宣言（`request`・`reloadOn` は状態の移り変わりに関わらないので持たない）。 -/
structure Source where
  load : Load := .onAppear
  paging : Option Paging := none
  /-- 取得し直す間隔（秒）。 -/
  refreshInterval : Option Nat := none
  mode : Mode := .replace
  limit : Nat := 1000
  initial : Json := .null

structure Err where
  message : String
  data : Json := .null
  deriving Inhabited

inductive Effect | fetch (id : Nat) | cancel (id : Nat)
  deriving DecidableEq, Repr

inductive Event
  | start (changedWhileStopped : Bool)
  | stop
  | loadMore
  | reload
  | refresh
  | changed
  | succeeded (id : Nat) (value : Json)
  | received (id : Nat) (value : Json)
  | finished (id : Nat)
  | failed (id : Nat) (error : Err)

structure St where
  status : Status := .idle
  value : Json
  error : Option Err := none
  /-- 表示されている（start から stop まで）。 -/
  active : Bool := false
  /-- 今の 1 ページ目の取得（購読なら値を流している間も持つ）。 -/
  inFlight : Option Nat := none
  /-- 値を流している途中の購読を止めた。 -/
  interrupted : Bool := false
  lastID : Nat := 0
  /-- 続きのページの取得。 -/
  moreInFlight : Option Nat := none
  moreError : Option Err := none
  pages : Nat := 0
  lastPageEmpty : Bool := false
  failures : Nat := 0
  /-- `append` のとき、値を足し始めた購読の番号。 -/
  appendingID : Option Nat := none

def St.init (src : Source) : St := { value := src.initial }

/-! ## 値の小道具 -/

def get? : Json → Path → Option Json
  | j, [] => some j
  | .obj kvs, k :: ks => match kvs.get? k with
    | some v => get? v ks
    | none => none
  | _, _ :: _ => none

/-- `path` の値を `v` にする（表ではいつも在るパスにしか書かない）。 -/
def set : Json → Path → Json → Json
  | _, [], v => v
  | .obj kvs, k :: ks, v =>
    let inner := (kvs.get? k).getD (.obj ∅)
    .obj (kvs.insert k (set inner ks v))
  | _, k :: ks, v => .obj ((∅ : Std.TreeMap.Raw String Json).insert k (set (.obj ∅) ks v))

/-- `list` の項目の上限。足していった項目がここまで来たら続きは読まない。 -/
def maxPagedItems : Nat := 10000

/-! ## 足していく値（11.4 節） -/

def isCombining (c : Char) : Bool :=
  let n := c.toNat
  (0x0300 ≤ n && n ≤ 0x036F) || (0x3099 ≤ n && n ≤ 0x309A) || (0xFE00 ≤ n && n ≤ 0xFE0F) || n == 0x200D
    || (0x1F3FB ≤ n && n ≤ 0x1F3FF) || (0xE0100 ≤ n && n ≤ 0xE01EF)

def joined : Json → Json → Option Json
  | .arr a, .arr b => some (.arr (a ++ b))
  | .null, .arr b => some (.arr b)
  | .str a, .str b => some (.str (a ++ b))
  | .null, .str b => some (.str b)
  | .arr a, x => some (.arr (a.push x))
  | .null, x => some (.arr #[x])
  | _, _ => none

def trimmed (limit : Nat) : Json → Json
  | .arr items => if items.size > limit then .arr (items.extract (items.size - limit) items.size) else .arr items
  | .str s =>
    let cs := s.toList
    if cs.length > limit then .str (String.ofList ((cs.drop (cs.length - limit)).dropWhile isCombining)) else .str s
  | v => v

def streamAppend (limit : Nat) (current incoming : Json) : Json :=
  match incoming with
  | .null => current
  | _ => match joined current incoming with
    | some j => trimmed limit j
    | none => trimmed limit ((joined .null incoming).getD incoming)

/-! ## 状態から読むもの -/

def backoffDelay (interval failures : Nat) : Nat := interval * 2 ^ min failures 3

def St.refreshDelay (src : Source) (s : St) : Option Nat :=
  match src.refreshInterval with
  | some i =>
    if s.active && s.inFlight.isNone && s.moreInFlight.isNone && (s.status == .success || s.status == .error)
    then some (backoffDelay i s.failures) else none
  | none => none

def St.hasMore (src : Source) (s : St) : Bool :=
  match src.paging with
  | none => false
  | some p =>
    if s.pages == 0 then false else
    match get? s.value p.items with
    | some (.arr items) =>
      if items.size < maxPagedItems then
        match p.hasMore with
        | some h => match get? s.value h with
          | some (.bool true) => true
          | _ => false
        | none => !s.lastPageEmpty
      else false
    | _ => false

/-- 番号 `id` の取得に渡す `page`。 -/
def St.page (src : Source) (s : St) (id : Nat) : Json :=
  if s.moreInFlight == some id then
    let cursor := match src.paging.bind (·.cursor) with
      | some c => (get? s.value c).getD .null
      | none => .null
    Json.mkObj [("index", toJson s.pages), ("cursor", cursor)]
  else Json.mkObj [("index", toJson (0 : Nat)), ("cursor", .null)]

def errJson : Option Err → Json
  | some e => Json.mkObj [("message", .str e.message), ("data", e.data)]
  | none => .null

def St.published (src : Source) (s : St) : Json :=
  let base := [("status", Json.str s.status.name), ("value", s.value), ("error", errJson s.error)]
  match src.paging with
  | none => Json.mkObj base
  | some _ => Json.mkObj (base ++ [("loadingMore", .bool s.moreInFlight.isSome),
      ("hasMore", .bool (s.hasMore src)), ("moreError", errJson s.moreError)])

/-! ## 移り変わり -/

/-- 続きの取得をやめる。 -/
def cancelMore (s : St) : St × List Effect :=
  match s.moreInFlight with
  | some id => ({ s with moreInFlight := none }, [.cancel id])
  | none => (s, [])

/-- 1 ページ目から取得し直す。 -/
def fetch (s : St) : St × List Effect :=
  let e1 := (cancelMore s).2
  let e2 := match s.inFlight with
    | some old => [Effect.cancel old]
    | none => []
  let id := s.lastID + 1
  let s' := { s with moreInFlight := none, moreError := none, lastID := id, inFlight := some id }
  ({ s' with interrupted := false, status := .loading }, e1 ++ e2 ++ [.fetch id])

/-- 1 ページ目（ページ送りでなければただの値）を受け取った。 -/
def firstPage (src : Source) (s : St) (v : Json) : St :=
  let s := { s with value := v, error := none, failures := 0 }
  match src.paging with
  | none => s
  | some p => { s with pages := 1, lastPageEmpty := match get? v p.items with
      | some (.arr items) => items.isEmpty
      | _ => true }

/-- 続きのページを今の値につないだ値と、新しいページの項目が空だったか。どちらかの項目が配列でなければ `none`。 -/
def mergePage (p : Paging) (current page : Json) : Option (Json × Bool) :=
  match get? current p.items, get? page p.items with
  | some (.arr old), some (.arr new) =>
    some (set page p.items (.arr (if p.direction == .prepend then new ++ old else old ++ new)), new.isEmpty)
  | _, _ => none

/-- 続きのページが届いた。 -/
def appendPage (src : Source) (s : St) (page : Json) : St :=
  match src.paging.bind (fun p => mergePage p s.value page) with
  | some (v, empty) => { s with moreInFlight := none, value := v, pages := s.pages + 1, lastPageEmpty := empty }
  | none => { s with moreInFlight := none, moreError := some { message := "invalid page" } }

def step (src : Source) (s : St) : Event → St × List Effect
  | .start changed =>
    let s := { s with active := true }
    if src.load == .onAppear && (s.status == .idle || s.interrupted) then fetch s
    else if changed && s.status != .idle then fetch s
    else (s, [])
  | .stop =>
    let e := (cancelMore s).2
    let s := { s with active := false, moreInFlight := none }
    match s.inFlight with
    | none => (s, e)
    | some id =>
      let s := { s with inFlight := none }
      let s := if s.status == .loading then { s with status := .idle } else { s with interrupted := true }
      (s, e ++ [.cancel id])
  | .loadMore =>
    if src.paging.isSome && s.active && s.status == .success && s.inFlight.isNone && s.moreInFlight.isNone
        && s.hasMore src then
      let id := s.lastID + 1
      ({ s with lastID := id, moreInFlight := some id, moreError := none }, [.fetch id])
    else (s, [])
  | .reload => fetch s
  | .refresh => if (s.refreshDelay src).isSome then fetch s else (s, [])
  | .changed => if s.active && s.status != .idle then fetch s else (s, [])
  | .succeeded id v =>
    if s.moreInFlight == some id then (appendPage src s v, [])
    else if s.inFlight == some id then
      (firstPage src { s with inFlight := none, status := .success } v, [])
    else (s, [])
  | .received id v =>
    if s.inFlight == some id then
      let s := { s with status := .success }
      let s := if src.mode == .append then
          let base := if s.appendingID == some id then s.value else src.initial
          firstPage src { s with appendingID := some id } (streamAppend src.limit base v)
        else firstPage src s v
      if s.active then (s, []) else ({ s with inFlight := none, interrupted := true }, [.cancel id])
    else (s, [])
  | .finished id =>
    if s.inFlight == some id then
      let s := { s with inFlight := none }
      if s.status == .loading then
        ({ s with status := .error, error := some { message := "no value" }, failures := s.failures + 1 }, [])
      else (s, [])
    else (s, [])
  | .failed id e =>
    if s.moreInFlight == some id then ({ s with moreInFlight := none, moreError := some e }, [])
    else if s.inFlight == some id then
      ({ s with inFlight := none, status := .error, error := some e, failures := s.failures + 1 }, [])
    else (s, [])

end JsonUIDataModel
