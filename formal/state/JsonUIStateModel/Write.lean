/-
setState のパスへの書き込みと、書いた後の state の上限（仕様 7 節・9 節）の模型。

- 値は JSON と同じ 6 種類。オブジェクトのフィールドと配列の要素は、証明しやすいように
  自前の並び（`FList`・`VList`）で持つ（`List` の入れ子を避ける）。
- 正規等価（NFC と NFD の「が」、KELVIN SIGN と `K`）は関数 `canon` で表す。書き込みは
  `canon` が同じキーを探してその綴りのまま書き、読み出しは完全一致で引く（仕様 7 節）。
- 実装の `JsonValue.setting` と `JsonUIStateLimits`・`JsonUIActionRunner.setState` に合わせる。
-/
namespace JsonUIStateModel

mutual
  inductive V where
    | null
    | bool (b : Bool)
    | num (n : Int)
    | str (s : String)
    | arr (xs : VList)
    | obj (fs : FList)
  inductive VList where
    | nil
    | cons (v : V) (rest : VList)
  inductive FList where
    | nil
    | cons (k : String) (v : V) (rest : FList)
end

instance : Inhabited V := ⟨.null⟩

/-- 配列の添字として読めるか（`JsonPath.index`）。`0` か、先頭が 0 でない 9 桁までの数字。 -/
def index (s : String) : Option Nat :=
  let cs := s.toList
  if cs.isEmpty || !cs.all Char.isDigit then none
  else if cs.head? == some '0' && cs.length > 1 then none
  else if cs.length > 9 then none
  else s.toNat?

/-- UTF-16 の長さ。 -/
def utf16Len (s : String) : Nat :=
  s.toList.foldl (fun n c => n + (if c.val > 0xFFFF then 2 else 1)) 0

section
variable (canon : String → String)

/-! ## 読み出し -/

/-- 完全一致でフィールドを引く（読み出し）。 -/
def findE : FList → String → Option V
  | .nil, _ => none
  | .cons k v r, j => if k = j then some v else findE r j

/-- `canon` が同じ最初のフィールドを引く（書き込みが見るフィールド）。 -/
def findC : FList → String → Option V
  | .nil, _ => none
  | .cons k v r, j => if canon k = canon j then some v else findC r j

def nth : VList → Nat → Option V
  | .nil, _ => none
  | .cons v _, 0 => some v
  | .cons _ r, n + 1 => nth r n

def len : VList → Nat
  | .nil => 0
  | .cons _ r => len r + 1

/-- パスの値（完全一致。`JsonValue.value(at:)`）。 -/
def get : V → List String → Option V
  | v, [] => some v
  | .obj fs, k :: p => (findE fs k).bind (get · p)
  | .arr xs, k :: p => (index k).bind (nth xs ·) |>.bind (get · p)
  | _, _ :: _ => none

/-- 書き込みと同じ引き方でパスの値を引く。 -/
def getC : V → List String → Option V
  | v, [] => some v
  | .obj fs, k :: p => (findC canon fs k).bind (getC · p)
  | .arr xs, k :: p => (index k).bind (nth xs ·) |>.bind (getC · p)
  | _, _ :: _ => none

/-! ## 書き込み -/

/-- `null` やまだ無いキーの下に書くときに作る、途中のオブジェクト。 -/
def mk : List String → V → V
  | [], w => w
  | k :: p, w => .obj (.cons k (mk p w) .nil)

mutual
  /-- パスに書いた値。書けなければ `none`（配列の範囲外・添字でない区切り・スカラーの下）。 -/
  def set : V → List String → V → Option V
    | _, [], w => some w
    | .obj fs, k :: p, w => (setF fs k p w).map .obj
    | .null, k :: p, w => some (mk (k :: p) w)
    | .arr xs, k :: p, w =>
      match index k with
      | some i => (setL xs i p w).map .arr
      | none => none
    | .bool _, _ :: _, _ => none
    | .num _, _ :: _, _ => none
    | .str _, _ :: _, _ => none
  def setF : FList → String → List String → V → Option FList
    | .nil, k, p, w => some (.cons k (mk p w) .nil)
    | .cons k' v r, k, p, w =>
      if canon k' = canon k then (set v p w).map (.cons k' · r)
      else (setF r k p w).map (.cons k' v ·)
  def setL : VList → Nat → List String → V → Option VList
    | .nil, _, _, _ => none
    | .cons v r, 0, p, w => (set v p w).map (.cons · r)
    | .cons v r, n + 1, p, w => (setL r n p w).map (.cons v ·)
end

/-! ## 正規等価なキーを 2 つ持たない -/

mutual
  def wf : V → Prop
    | .arr xs => wfL xs
    | .obj fs => wfF fs
    | _ => True
  def wfL : VList → Prop
    | .nil => True
    | .cons v r => wf v ∧ wfL r
  def wfF : FList → Prop
    | .nil => True
    | .cons k v r => findC canon r k = none ∧ wf v ∧ wfF r
end

end

/-! ## 大きさ -/

/-- 深さ・値の数・文字列の長さの合計（仕様 9 節）。 -/
structure Sz where
  d : Nat
  c : Nat
  s : Nat
  deriving Repr, DecidableEq

def Sz.le (a b : Sz) : Prop := a.d ≤ b.d ∧ a.c ≤ b.c ∧ a.s ≤ b.s

instance : LE Sz := ⟨Sz.le⟩

instance (a b : Sz) : Decidable (a ≤ b) := inferInstanceAs (Decidable (_ ∧ _ ∧ _))

mutual
  def size : V → Sz
    | .str s => ⟨0, 1, utf16Len s⟩
    | .arr xs => let z := sizeL xs; ⟨z.d + 1, z.c + 1, z.s⟩
    | .obj fs => let z := sizeF fs; ⟨z.d + 1, z.c + 1, z.s⟩
    | _ => ⟨0, 1, 0⟩
  /-- 子の並びの大きさ（深さは最大、ほかは和）。 -/
  def sizeL : VList → Sz
    | .nil => ⟨0, 0, 0⟩
    | .cons v r => let a := size v; let b := sizeL r; ⟨max a.d b.d, a.c + b.c, a.s + b.s⟩
  def sizeF : FList → Sz
    | .nil => ⟨0, 0, 0⟩
    | .cons _ v r => let a := size v; let b := sizeF r; ⟨max a.d b.d, a.c + b.c, a.s + b.s⟩
end

/-- 上限（実装は深さ 512・値の数 100000・文字列の長さ 1000000）。証明は上限によらない。 -/
structure Limits where
  depth : Nat
  values : Nat
  strings : Nat

def Limits.std : Limits := ⟨512, 100000, 1000000⟩

def fits (L : Limits) (v : V) : Prop :=
  (size v).d ≤ L.depth ∧ (size v).c ≤ L.values ∧ (size v).s ≤ L.strings

instance (L : Limits) (v : V) : Decidable (fits L v) := inferInstanceAs (Decidable (_ ∧ _ ∧ _))

/--
上限を超えた state で、書き込みを通してよいか（`JsonUIStateLimits.allowsShrinking`）。
書く先がまだ無ければ通さない。書く値は上限に収まること。前の値が上限を超えていれば、比べずに通す。
-/
def allowsShrinking (L : Limits) (w : V) (old : Option V) : Bool :=
  match old with
  | none => false
  | some o => decide (fits L w) && (!decide (fits L o) || decide (size w ≤ size o))

/-- `setState` の区切りの上限。 -/
def maxSegments : Nat := 256

/-- 1 回の `setState`。`none` は `actionFailed`（state は変えない）。 -/
def write (canon : String → String) (L : Limits) (cur : V) (p : List String) (w : V) : Option V :=
  if p.length > maxSegments then none
  else
    match set canon cur p w with
    | none => none
    | some next =>
      if fits L next then some next
      else if !fits L cur && allowsShrinking L w (get cur p) then some next
      else none

/-- 書き込みを順に行い、最初の失敗で止める。結果は state と、失敗した番号。 -/
def run (canon : String → String) (L : Limits) : V → List (List String × V) → V × Option Nat
  | s, [] => (s, none)
  | s, (p, w) :: rest =>
    match write canon L s p w with
    | none => (s, some 0)
    | some s' => let r := run canon L s' rest; (r.1, r.2.map (· + 1))

end JsonUIStateModel
