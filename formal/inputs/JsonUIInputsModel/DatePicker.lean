/-
  `datePicker`（仕様 13.1 節）の日付の読み方と範囲の模型と、証明した性質。Swift・Kotlin の `JsonUIDate`・`JsonUIComponent.DatePicker` と同じ判定。

  ・日付は `"YYYY-MM-DD"`（ASCII の数字だけ。年 1〜9999、先発グレゴリオ暦）。暦に無い日は読めない
  ・部品で選べる範囲は `min`・`max` を 1582-10-15〜9999-12-31 に収めたもの（`max` がそれより前なら `max` の 1 日だけ）
  ・開くときの日は、選んでいる日（無ければ今日、それも無ければ範囲の最初）を範囲に収めた日
  ・選ばれた日は `min`・`max` に収めて書く。今の値と同じ文字列なら書かない
-/
namespace JsonUIInputsModel

structure Date where
  year : Nat
  month : Nat
  day : Nat
  deriving Repr, DecidableEq, BEq, Inhabited

def Date.key (d : Date) : Nat := (d.year * 13 + d.month) * 32 + d.day

instance : LT Date := ⟨fun a b => a.key < b.key⟩
instance : LE Date := ⟨fun a b => a.key ≤ b.key⟩
instance (a b : Date) : Decidable (a < b) := inferInstanceAs (Decidable (a.key < b.key))
instance (a b : Date) : Decidable (a ≤ b) := inferInstanceAs (Decidable (a.key ≤ b.key))

def leap (y : Nat) : Bool := (y % 4 == 0 && y % 100 != 0) || y % 400 == 0

def days (y m : Nat) : Nat :=
  if m == 2 then (if leap y then 29 else 28)
  else if m == 4 || m == 6 || m == 9 || m == 11 then 30 else 31

def Date.valid (d : Date) : Bool :=
  1 ≤ d.year && d.year ≤ 9999 && 1 ≤ d.month && d.month ≤ 12 && 1 ≤ d.day && d.day ≤ days d.year d.month

def digit? (c : Nat) : Option Nat := if 0x30 ≤ c ∧ c ≤ 0x39 then some (c - 0x30) else none

def number? : List Nat → Option Nat
  | [] => some 0
  | cs => cs.foldlM (fun n c => (digit? c).map (n * 10 + ·)) 0

/-- `"YYYY-MM-DD"` を読む（コードポイントの列）。 -/
def parse (s : List Nat) : Option Date :=
  if s.length = 10 ∧ s[4]? = some 0x2D ∧ s[7]? = some 0x2D then
    match number? (s.take 4), number? ((s.drop 5).take 2), number? (s.drop 8) with
    | some y, some m, some d => let date : Date := ⟨y, m, d⟩; if date.valid then some date else none
    | _, _, _ => none
  else none

def earliest : Date := ⟨1582, 10, 15⟩
def latest : Date := ⟨9999, 12, 31⟩

def dmax (a b : Date) : Date := if a < b then b else a
def dmin (a b : Date) : Date := if b < a then b else a

/-- 部品で選べる範囲（両端を含む）。 -/
def pickableRange (lo hi : Option Date) : Date × Date :=
  let lower := dmax (lo.getD earliest) earliest
  let upper := dmin (hi.getD latest) latest
  if lower ≤ upper then (lower, upper)
  else match hi with
    | some h => (h, h)
    | none => (lower, lower)

def openingDay (lo hi : Option Date) (value today : Option Date) : Date :=
  let r := pickableRange lo hi
  match value.orElse (fun _ => today) with
  | none => r.1
  | some day => dmin (dmax day r.1) r.2

def clamp (lo hi : Option Date) (d : Date) : Date :=
  match lo, hi with
  | some l, _ => if d < l then l else match hi with | some h => if h < d then h else d | none => d
  | none, some h => if h < d then h else d
  | none, none => d

/-- 選ばれた日を書くなら、その日（`current` は今の値が文字列で読めた日。読めない・文字列でなければ `none`）。 -/
def select (lo hi : Option Date) (d : Date) (current : Option Date) : Option Date :=
  let c := clamp lo hi d
  if current = some c then none else some c

/-! ## 証明した性質 -/

theorem key_le_refl (a : Date) : a ≤ a := Nat.le_refl a.key

/-- 選べる範囲はいつも空でない（最初の日 ≤ 最後の日）。どんな `min`・`max` でも、部品を開ける。 -/
theorem range_nonempty (lo hi : Option Date) : (pickableRange lo hi).1 ≤ (pickableRange lo hi).2 := by
  unfold pickableRange
  dsimp only
  split
  · assumption
  · split
    · exact key_le_refl _
    · exact key_le_refl _

/-- 範囲 `a`〜`b` が空でなければ、どの日も収めると範囲の中。 -/
theorem fit_in (a b day : Date) (hr : a ≤ b) : a ≤ dmin (dmax day a) b ∧ dmin (dmax day a) b ≤ b := by
  have hr' : a.key ≤ b.key := hr
  unfold dmin dmax
  show a.key ≤ _ ∧ _ ≤ b.key
  by_cases h1 : day < a
  · have h1' : day.key < a.key := h1
    rw [if_pos h1]
    by_cases h2 : b < a
    · have : b.key < a.key := h2; omega
    · rw [if_neg h2]; exact ⟨Nat.le_refl _, hr'⟩
  · have h1' : ¬ day.key < a.key := h1
    rw [if_neg h1]
    by_cases h2 : b < day
    · have : b.key < day.key := h2
      rw [if_pos h2]; exact ⟨hr', Nat.le_refl _⟩
    · have : ¬ b.key < day.key := h2
      rw [if_neg h2]; exact ⟨by omega, by omega⟩

/-- 開くときの日は、選べる範囲の中。 -/
theorem opening_in_range (lo hi v t : Option Date) :
    (pickableRange lo hi).1 ≤ openingDay lo hi v t ∧ openingDay lo hi v t ≤ (pickableRange lo hi).2 := by
  have hr := range_nonempty lo hi
  unfold openingDay
  dsimp only
  cases v.orElse (fun _ => t) with
  | none => exact ⟨key_le_refl _, hr⟩
  | some day => exact fit_in _ _ day hr

/-- `min`・`max` があり `min ≤ max` なら、書く日はその間（範囲の外の日を書かない）。 -/
theorem clamp_in (l h d : Date) (hlh : l ≤ h) : l ≤ clamp (some l) (some h) d ∧ clamp (some l) (some h) d ≤ h := by
  unfold clamp
  show _ ∧ _
  simp only [LE.le, LT.lt] at *
  split <;> (try split) <;> simp_all <;> omega

/-- 書くときは、今の値と違う日だけ（同じ日を選び直しても `onChange` を動かさない）。 -/
theorem select_changes (lo hi : Option Date) (d : Date) (c : Option Date) (x : Date) (h : select lo hi d c = some x) :
    c ≠ some x ∧ x = clamp lo hi d := by
  unfold select at h
  dsimp only at h
  split at h
  · cases h
  · next hc => cases h; exact ⟨hc, rfl⟩

/-- 2 月 29 日は、うるう年（4 で割り切れ、100 で割り切れないか 400 で割り切れる年）だけにある。 -/
theorem feb29 (y : Nat) (hy : 1 ≤ y ∧ y ≤ 9999) : (Date.valid ⟨y, 2, 29⟩) = leap y := by
  unfold Date.valid days
  cases h : leap y <;> simp <;> omega

end JsonUIInputsModel
