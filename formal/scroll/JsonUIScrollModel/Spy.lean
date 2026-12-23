/-
  縦の `scroll` の `scrollState` の `section`（仕様 13.8 節。`JsonUIScrollSpy`）の模型。

  長さは 1/4 pt を 1 とする整数で持つ（表に書くときに 4 で割る。1/4 の倍数は倍精度でちょうど表せるので、
  実装の `Double` の比べと同じ結果になる）。時刻も 1/4 秒を 1 とする整数。
-/
namespace JsonUIScrollModel

/-- 子の枠（スクロールの枠の上端から測った上端・下端。1/4 pt）。 -/
structure Frame where
  top : Int
  bottom : Int
  deriving Repr, BEq, Inhabited

/-- 境目のゆらぎ 0.5 pt。 -/
def tol : Int := 2

/-- 置かれている子の枠を引く。 -/
def frameAt (frames : List (Nat × Frame)) (i : Nat) : Option Frame :=
  (frames.find? (·.1 == i)).map (·.2)

/-- 上端の線：`inset` に貼り付いている貼り付く子の下端の最大と `inset` の大きい方（負なら 0）。 -/
def line (sticky : List Nat) (frames : List (Nat × Frame)) (inset : Int) : Int :=
  let pinned := (sticky.filterMap (frameAt frames)).filter (·.top ≤ inset + tol) |>.map (·.bottom)
  let p := pinned.foldl max 0
  max (max p inset) 0

/-- 遅延の並びで、置かれている貼り付かない子の最初の添字（無ければ 0）。遅延でなければ 0。 -/
def before (sticky : List Nat) (frames : List (Nat × Frame)) (lazy : Bool) : Nat :=
  if lazy then
    match (frames.map (·.1)).filter (fun i => !sticky.contains i) with
    | [] => 0
    | i :: is => is.foldl min i
  else 0

/-- 添字 `i` の子が節の候補として数えられるか（上端が線より上・通り過ぎた・末尾まで送った）。 -/
def counts (sticky : List Nat) (frames : List (Nat × Frame)) (lazy atEnd : Bool) (inset : Int) (i : Nat) : Bool :=
  match frameAt frames i with
  | some f => atEnd || decide (f.top ≤ line sticky frames inset + tol)
  | none => decide (i < before sticky frames lazy)

/-- 上端に来ている節の `id`：数えられる貼り付かない `id` の子の最後。 -/
def sectionOf (ids : List (Option String)) (sticky : List Nat) (frames : List (Nat × Frame))
    (lazy atEnd : Bool) (inset : Int) : Option String :=
  (ids.zipIdx.foldl (fun found (id?, i) =>
    match id? with
    | some id => if !sticky.contains i && counts sticky frames lazy atEnd inset i then some id else found
    | none => found) none)

/-- `scrollTo` で節へ動かしている間の行き先。`deadline` は 1/4 秒。 -/
structure Hold where
  key : String
  from? : Option Int
  deadline : Int
  deriving Repr, BEq

/-- 行き先を書き続ける長さの上限 1.5 秒。 -/
def holdLimit : Int := 6

/-- `key` が節（ids にあって貼り付かない子）なら行き先を作る。 -/
def hold (key : String) (ids : List (Option String)) (sticky : List Nat) (offset : Option Int) (now : Int) : Option Hold :=
  if ids.zipIdx.any (fun (id?, i) => id? == some key && !sticky.contains i) then
    some { key, from? := offset, deadline := now + holdLimit }
  else none

/-- 測り直したときの行き先。着いたら `none`。 -/
def resolve (held : Hold) (found : Option String) (offset : Int) (atEnd : Bool) (now : Int) : Option Hold :=
  let movedDown := match held.from? with
    | some f => decide (offset > f + tol)
    | none => true
  let arrived := found == some held.key || (atEnd && movedDown) || decide (now ≥ held.deadline)
  if arrived then none else some held

/-- 書く `section`：行き先があればその `key`、無ければ決めた節。 -/
def written (held : Option Hold) (found : Option String) : Option String :=
  match held with
  | some h => some h.key
  | none => found

end JsonUIScrollModel
