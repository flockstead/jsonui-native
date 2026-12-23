import JsonUINavModel.Stack

/-
タブごとの画面の履歴（仕様 18.1 節、実装は `JsonUITabNavigation`）の模型。
タブごとに `St`（画面の履歴）を持ち、選んでいるタブの切り替え、選んでいるタブをもう一度選んだときの最初の画面への戻り、
`navigate` の `root` でのタブの移動、OS の戻る操作でのはじめのタブへの移動を扱う。
`route`・`params` は正規化せずに比べる（`params` は正規化した JSON の文字列）。
-/
namespace JsonUINavModel

structure Root where
  route : String
  params : String
  deriving Repr, DecidableEq

structure Tabs where
  roots : List Root
  stacks : List St
  selected : Nat

def Tabs.init (roots : List Root) (selected : Nat) : Tabs :=
  { roots, stacks := roots.map (fun r => St.init r.route r.params),
    selected := if selected < roots.length then selected else 0 }

def Tabs.stack (t : Tabs) (i : Nat) : St := t.stacks[i]?.getD (St.init "")

def Tabs.setStack (t : Tabs) (i : Nat) (s : St) : Tabs := { t with stacks := t.stacks.set i s }

/--
`i` のタブを最初の画面に戻す。最初の画面がタブの最初の画面のままで `params` を渡していなければ、その上を閉じる（画面の state を残す）。
そうでなければタブの最初の画面で作り直す。返す真偽は履歴が変わったか。
-/
def rtr (t : Tabs) (i : Nat) (given : String) : Bool × Tabs :=
  let root := t.roots[i]?.getD ⟨"", "null"⟩
  match (t.stack i).entries.head? with
  | some first =>
    if given = "null" ∧ first.route = root.route ∧ first.params = root.params then
      match popTo (t.stack i) first.id with
      | some s' => (true, t.setStack i s')
      | none => (false, t)
    else (true, t.setStack i (reset (t.stack i) root.route (if given = "null" then root.params else given)))
  | none => (true, t.setStack i (reset (t.stack i) root.route (if given = "null" then root.params else given)))

/--
`i` のタブを最初の画面に戻す。最初の画面がタブの最初の画面のままで `params` を渡していなければ（`{}` も渡していないとみなす）、
その上を閉じる（画面の state を残す）。そうでなければタブの最初の画面で作り直す。返す真偽は履歴が変わったか。
-/
def returnToRoot (t : Tabs) (i : Nat) (params : String) : Bool × Tabs :=
  rtr t i (if params = "{}" then "null" else params)

/-- `route` を最初の画面に持つタブ（選んでいるタブを優先）。 -/
def tabIndex (t : Tabs) (route : String) : Option Nat :=
  if (t.roots[t.selected]?.map (·.route)) = some route then some t.selected
  else t.roots.findIdx? (·.route = route)

/-- タブを選ぶ。選んでいるタブなら最初の画面に戻る。 -/
def select (t : Tabs) (i : Int) : Option Tabs :=
  if _h : 0 ≤ i ∧ i.toNat < t.roots.length then
    if i.toNat = t.selected then
      let (c, t') := returnToRoot t t.selected "null"
      if c then some t' else none
    else some { t with selected := i.toNat }
  else none

/-- はじめのタブの添字（範囲の外なら最初のタブ）。 -/
def startIndex (n : Nat) (start : Int) : Nat :=
  if 0 ≤ start ∧ start.toNat < n then start.toNat else 0

/-- OS の戻る操作を選んでいるタブの最初の画面で受けた。最初の画面だけで、はじめのタブでなければ、そこへ移る。 -/
def backToStart (t : Tabs) (start : Int) : Option Tabs :=
  if (t.stack t.selected).entries.length = 1 ∧ t.selected ≠ startIndex t.roots.length start then
    some { t with selected := startIndex t.roots.length start }
  else none

/-- `navigate`。`root` でタブの最初の画面へなら、そのタブへ移り、移る前と後のタブを最初の画面に戻す。 -/
def tabNavigate (t : Tabs) (route params pres : String) : Option Tabs :=
  match (if pres = "root" then tabIndex t route else none) with
  | some target =>
    let (left, t1) := returnToRoot t t.selected "null"
    let moved := target ≠ t.selected
    let (arrived, t3) := returnToRoot { t1 with selected := target } target params
    if left || moved || arrived then some t3 else none
  | none =>
    match openScreen (t.stack t.selected) route params pres with
    | some s' => some (t.setStack t.selected s')
    | none => none

def changeCurrent (t : Tabs) (f : St → Option St) : Option Tabs :=
  match f (t.stack t.selected) with
  | some s' => some (t.setStack t.selected s')
  | none => none

inductive TEv where
  | select (i : Int)
  | nav (route params pres : String)
  | back
  | dismiss
  | backToStart (i : Int)

def tstep (t : Tabs) : TEv → Option Tabs
  | .select i => select t i
  | .nav r q p => tabNavigate t r q p
  | .back => changeCurrent t (fun s => JsonUINavModel.back s none)
  | .dismiss => changeCurrent t dismiss
  | .backToStart i => backToStart t i

end JsonUINavModel
