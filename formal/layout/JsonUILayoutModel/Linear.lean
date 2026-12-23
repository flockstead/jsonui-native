/-
  `column` / `row` の主軸で、残りを分け合う子（`spacer`・主軸の `fill`）に長さを配る決まり（仕様 13 節）の模型。
  実装は SwiftUI の `JsonUILinearLayout`（分け合わない子を前から「残り」を提案して測り、最後の残りを分け合う子で等分する）と、
  Compose の `Column`・`Row` の `Modifier.weight(1f)`（同じ順に測り、残りを px の整数で配る）。

  長さは pt の有理数（`Rat`）。Compose が px の整数に丸める配り方は `composeShares` に別に書き、等分との差が 1 px 未満で、
  合計がちょうど残りになることを証明する。
-/
namespace JsonUILayoutModel.Linear

/-- 主軸で見た子。`fixed` は固定の長さ、`fill` は主軸の `fill`、`spacer` は `spacer`（どちらも残りを分け合う）。 -/
inductive Child where
  | fixed (len : Nat)
  | fill
  | spacer
  deriving DecidableEq, Repr, Inhabited

def Child.stretches : Child → Bool
  | .fixed _ => false
  | _ => true

def Child.fixedLen : Child → Nat
  | .fixed l => l
  | _ => 0

/-- 分け合わない子の長さの合計。 -/
def fixedSum (cs : List Child) : Nat := (cs.map Child.fixedLen).sum

/-- 分け合う子の数。 -/
def stretchCount (cs : List Child) : Nat := (cs.filter Child.stretches).length

/-- 間隔を除いた主軸の長さ（`limit` は `padding` の内側の長さ）。 -/
def available (limit spacing : Nat) (cs : List Child) : Nat := limit - spacing * (cs.length - 1)

/-- 分け合う子 1 つの長さ（固定の長さが入りきらなければ 0）。 -/
def share (limit spacing : Nat) (cs : List Child) : Rat :=
  if stretchCount cs = 0 then 0
  else (((available limit spacing cs - fixedSum cs : Nat) : Rat) / (stretchCount cs : Rat))

/-- 子の主軸の長さ（分け合う子は 1 つ分 `s`）。 -/
def lenOf (s : Rat) : Child → Rat
  | .fixed l => (l : Rat)
  | _ => s

/-- 子ごとの主軸の長さ（並べる順）。 -/
def lengths (limit spacing : Nat) (cs : List Child) : List Rat :=
  cs.map (lenOf (share limit spacing cs))

/-- 子ごとの主軸の位置（`padding` の内側の先頭から）。 -/
def positionsGo (spacing : Nat) : Rat → List Rat → List Rat
  | _, [] => []
  | p, l :: ls => p :: positionsGo spacing (p + l + spacing) ls

def positions (limit spacing : Nat) (cs : List Child) : List Rat :=
  positionsGo spacing 0 (lengths limit spacing cs)

/-! ## Compose の px の整数への配り方

  Compose の `RowColumnMeasurePolicy` は、残り `r` を重みの合計で割った 1 つ分 `r / k` を丸めた長さを子に配り、
  丸めた合計と `r` の差（`remainder`）を、前の子から 1 px ずつ足し引きして合わせる。 -/

/-- 1 つ分 `r / k` の四捨五入（0.5 は切り上げ。`Float.roundToInt` と同じ向き）。`r / k + 1/2` の切り捨てで、
  負でない数なので自然数の割り算で書ける。 -/
def roundedUnit (r k : Nat) : Nat := (2 * r + k) / (2 * k)

/-- 丸めた合計と `r` の差（正なら足りない）。 -/
def remainder (r k : Nat) : Int := (r : Int) - (roundedUnit r k : Int) * k

/-- `r` px を `k` 個の子に配る（前の子から 1 px ずつ差を合わせる）。 -/
def adjust (e rem : Int) (i : Nat) : Int :=
  if rem > 0 ∧ (i : Int) < rem then e + 1
  else if rem < 0 ∧ (i : Int) < -rem then e - 1
  else e

def composeShares (r k : Nat) : List Int :=
  (List.range k).map (adjust (roundedUnit r k) (remainder r k))

end JsonUILayoutModel.Linear
