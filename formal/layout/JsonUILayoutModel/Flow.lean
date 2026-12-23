/-
  折り返しの並び（`row` の `wrap`。仕様 13 節）の置き方の模型。

  長さは 1/4 pt を 1 とする自然数で持つ（表の値は 0.25 pt の倍数にして、Swift・Kotlin の浮動小数でも誤差なく比べられるようにする）。
  入るかの判定のゆらぎ 0.5 pt は 2。
-/

namespace JsonUILayoutModel

/-- 入るかを決めるときに許すはみ出し（0.5 pt = 1/4 pt の 2 つ分）。 -/
def tol : Nat := 2

/-- 子 1 つ（`idx` は子の番号）。 -/
structure Item where
  idx : Nat
  w : Nat
  h : Nat
  deriving DecidableEq, Repr

inductive Alignment | start | center | «end»
  deriving DecidableEq, Repr, Inhabited

/-- 1 行の幅（子の幅の和と、子の間の `gap`）。 -/
def lineWidth (gap : Nat) (l : List Item) : Nat := (l.map (·.w)).sum + gap * (l.length - 1)

/-- 行に分ける。`cur` は今の行、`used` はその幅。 -/
def breakGo (lim : Option Nat) (gap : Nat) (cur : List Item) (used : Nat) : List Item → List (List Item)
  | [] => if cur.isEmpty then [] else [cur]
  | x :: xs =>
    match lim with
    | some L =>
      if !cur.isEmpty && decide (used + gap + x.w > L + tol) then cur :: breakGo lim gap [x] x.w xs
      else breakGo lim gap (cur ++ [x]) (if cur.isEmpty then x.w else used + gap + x.w) xs
    | none => breakGo lim gap (cur ++ [x]) (if cur.isEmpty then x.w else used + gap + x.w) xs

/-- 子を書き始めの側から並べ、次の子が行の残りに入らなければ次の行に送る。行の幅が決まらなければ 1 行。 -/
def breakLines (lim : Option Nat) (gap : Nat) (items : List Item) : List (List Item) := breakGo lim gap [] 0 items

def lineHeight (l : List Item) : Nat := (l.map (·.h)).foldl max 0

def offset (a : Alignment) (height h : Nat) : Nat :=
  match a with
  | .start => 0
  | .center => (height - h) / 2
  | .«end» => height - h

/-- 1 行の子の位置（番号, x, y）。 -/
def placeLine (gap : Nat) (a : Alignment) (top : Nat) (l : List Item) : List (Nat × Nat × Nat) :=
  let height := lineHeight l
  (l.foldl (fun (acc : List (Nat × Nat × Nat) × Nat) it =>
    (acc.1 ++ [(it.idx, acc.2, top + offset a height it.h)], acc.2 + it.w + gap)) ([], 0)).1

structure Placement where
  /-- 子の番号の順の位置 (x, y)。 -/
  positions : List (Nat × Nat)
  lines : List (List Nat)
  width : Nat
  height : Nat

/-- 置く。 -/
def place (items : List Item) (lim : Option Nat) (gap lineGap : Nat) (a : Alignment) : Placement :=
  let ls := breakLines lim gap items
  let (pts, top, widest, _) := ls.foldl (fun (acc : List (Nat × Nat × Nat) × Nat × Nat × Nat) l =>
    let (pts, top, widest, n) := acc
    let top := if n > 0 then top + lineGap else top
    (pts ++ placeLine gap a top l, top + lineHeight l, max widest (lineWidth gap l), n + 1)) ([], 0, 0, 0)
  let positions := items.map fun it => match pts.find? (·.1 == it.idx) with
    | some (_, x, y) => (x, y)
    | none => (0, 0)
  { positions, lines := ls.map (·.map (·.idx)), width := lim.getD widest, height := top }

end JsonUILayoutModel
