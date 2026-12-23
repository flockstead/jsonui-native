/-
  前に項目が入っても、見ている項目の位置を保つ決まり（仕様 14.1 節、`onStartReached` を持つ縦の `list`・`grid`）の模型。
  実装は SwiftUI のレンダラの純粋な型 `JsonUIKeepPosition`（Compose の Lazy の並びは、見えている先頭の項目をキーで覚えて
  自分で位置を保つので、Kotlin に同じ判定は無い）。

  長さは 1/4 pt を 1 とする整数（`Int`、上へはみ出せば負）。`scrollTo` の `anchor` の縦の位置は比なので `Rat`。
  Swift は枠を辞書に持ち、選ぶときは前の描画の並びの順に回す（同じ行に並ぶ項目は並びのいちばん前を選ぶ。#807）。
  模型も枠を書き留めた順（辞書の順の代わり）でなく、前の描画の並びの順に回す。どの順で回しても選ぶ位置が 0.5 pt の幅に
  収まること（`top_near_min`）と、同じ行（0.5 pt 以内）に並ぶ項目なら並びの前を選ぶこと（`top_same_row`）を証明する。
-/
namespace JsonUILayoutModel.Keep

/-- 項目の枠。`minY` はスクロールの枠の上端から項目の上端まで、`height` は高さ。 -/
structure Row where
  minY : Int
  height : Int
  deriving DecidableEq, Repr

/-- スクロールの枠。`top`・`bottom` は上下の安全領域。 -/
structure Frame where
  height : Int
  top : Int := 0
  bottom : Int := 0
  deriving DecidableEq, Repr

/-- 戻す先。`id` の項目を `anchorY` に合わせる。`minY` は書き留めた上端の位置。 -/
structure Restore where
  id : Nat
  anchorY : Rat
  minY : Int
  deriving DecidableEq, Repr

/-- 0.5 pt（1/4 pt を 1 とする長さで 2）。 -/
def half : Int := 2

/-- 見えている（下端が枠の上端より下にあり、高さがある）。 -/
def visible (r : Row) : Bool := decide (r.minY + r.height > 0) && decide (r.height > 0)

/-- 見えている先頭の項目を選ぶ（Swift の `top(in:)`）。候補 `l` を前から回し、見えていない項目は飛ばし、いま選んでいるものより
  0.5 pt を超えて上にあるものが来たときだけ選び直す（同じ行なら前のものを保つ）。 -/
def topGo : List (Nat × Row) → Option (Nat × Row) → Option (Nat × Row)
  | [], best => best
  | (id, r) :: rest, best =>
    if visible r then
      match best with
      | none => topGo rest (some (id, r))
      | some (bid, br) => topGo rest (if r.minY < br.minY - half then some (id, r) else some (bid, br))
    else topGo rest best

/-- 並び `order` の順に、測った枠（`rows`）のある項目を並べた候補。測っていない項目・並びに無い項目は入らない。 -/
def candidates (rows : List (Nat × Row)) (order : List Nat) : List (Nat × Row) :=
  order.filterMap fun id => (rows.lookup id).map fun r => (id, r)

/-- 並び `order`（前の描画の並び）の中から、見えている先頭の項目を選ぶ。 -/
def top (rows : List (Nat × Row)) (order : List Nat) : Option (Nat × Row) :=
  topGo (candidates rows order) none

/-- 項目の上端を枠の上端から `minY` に置く `anchor` の縦の位置（Swift の `anchorY`）。
  `scrollTo` は項目の `anchor` の点を、余白の内側の枠の同じ点に合わせる：`top + y * (内側の高さ - 項目の高さ) = minY`。 -/
def span (f : Frame) (height : Int) : Int := f.height - f.top - f.bottom - height

def anchorY (minY height : Int) (f : Frame) : Rat :=
  let s := span f height
  if f.height > 0 && decide (s.natAbs > half.natAbs) then ((minY - f.top : Int) : Rat) / (s : Rat) else 0

/-- 長さ `s` で合わせる `scrollTo` が、`anchor` の縦の位置 `y` の項目を置く位置。 -/
def placedAt (f : Frame) (s : Rat) (y : Rat) : Rat := (f.top : Rat) + y * s

/-- 置かれた位置 `placed` から、`scrollTo` が使った長さを求めて合わせ直す位置（Swift の `corrected`）。
  ずれが 0.5 pt 以下・上端に合わせた（`anchorY` が 0）・長さが 0.5 pt 以下なら `none`。 -/
def corrected (r : Restore) (placed : Rat) (f : Frame) : Option Rat :=
  let off := placed - (r.minY : Rat)
  if off.num.natAbs * 1 ≤ 2 * off.den ∨ r.anchorY = 0 then none
  else
    let s := (placed - (f.top : Rat)) / r.anchorY
    if s.num.natAbs ≤ 2 * s.den then none
    else some (((r.minY - f.top : Int) : Rat) / s)

/-- 判定の状態。`ids` は前の描画の並び、`pending` は並べ直す前に書き留めた見えている先頭の項目。 -/
structure State where
  rows : List (Nat × Row) := []
  frame : Frame := { height := 0 }
  ids : List Nat := []
  pending : Option (List Nat × (Nat × Row)) := none
  deriving Repr

/-- 前の描画の並びに無い項目を、まだ `onStartReached` に伝えないか。初めの並びの前はどれも伝える。 -/
def holds (s : State) (id : Nat) : Bool := !s.ids.isEmpty && !decide (id ∈ s.ids)

/-- 項目の枠を書き留める（`none` なら忘れる）。前に同じ項目があれば置き換える（位置は後ろに回る：辞書の順は決まらない）。 -/
def setRow (s : State) (id : Nat) (r : Option Row) : State :=
  let rest := s.rows.filter (fun p => p.1 != id)
  { s with rows := match r with | some r => rest ++ [(id, r)] | none => rest }

/-- 次の並びを描く前に、いま見えている先頭の項目を書き留める（同じ並びなら初めのものを保つ）。 -/
def willDraw (s : State) (next : List Nat) : State :=
  if next == s.ids || (s.pending.map (·.1 == next)).getD false then s
  else { s with pending := (top s.rows s.ids).map (fun t => (next, t)) }

/-- 並びが `next` に変わったときの戻す先。見えている先頭の項目の添字が変わったなら返す。
  並べ直す前に書き留めた項目（`willDraw`）があればそれを、無ければ今の枠から前の並びの項目を選ぶ。 -/
def restoreFor (s : State) (next : List Nat) : Option Restore :=
  let noted := match s.pending with
    | some (ids, t) => if ids == next then some t else none
    | none => none
  let chosen := match noted with
    | some t => some t
    | none => top s.rows s.ids
  match chosen with
  | none => none
  | some (id, r) =>
    match s.ids.idxOf? id, next.idxOf? id with
    | some old, some new =>
      if old == new then none
      else some { id, anchorY := anchorY r.minY r.height s.frame, minY := r.minY }
    | _, _ => none

/-- 並びが変わった（Swift の `entries`）。戻す先と、次の状態（前の描画の並びを `next` にし、書き留めたものを捨てる）。 -/
def entries (s : State) (next : List Nat) : Option Restore × State :=
  (restoreFor s next, { s with ids := next, pending := none })

end JsonUILayoutModel.Keep
