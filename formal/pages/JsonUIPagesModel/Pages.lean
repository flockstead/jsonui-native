/-
  `pager` の今のページ（仕様 14.3 節）と `swipeCards` のいちばん上のカード（14.4 節）の番号の決め方、
  指を離したときに払い切ったかの判定の模型と、証明した性質。

  ・`bind` の値：`null` は 0。整数は範囲に収める（`pager` は 0〜count-1、`swipeCards` は 0〜count。count は払い終えた印）。
    整数でない値は報告して 0
  ・めくって止まったページは、`bind` があり、今の値から決めたページと違うときだけ書く
  ・描くときのいちばん上は、払い終えて書いた番号 → `bind` から決めた番号 → レンダラの中の番号の順に使い、0〜count に収める
  ・払い切ったか：横の動きが 幅 × threshold 以上（逆向きに速く投げ戻していなければ）か、動いた向きに 800 以上の速さ

  数は有理数で持つ（実装は倍精度。表は倍精度でちょうど表せる数だけで作る。無限・NaN は模型の外）。
-/
namespace JsonUIPagesModel

/-- `bind` の値（数か `null` か、それ以外）。 -/
inductive Val where
  | null
  | num (q : Rat)
  | other
  deriving Repr, BEq, DecidableEq, Inhabited

def clampInt (x lo hi : Int) : Int := max lo (min x hi)

/-- `pager` の今のページと、報告したか。 -/
def page (v : Val) (count : Nat) : Int × Bool :=
  match v with
  | .null => (0, false)
  | .num q => if q.den = 1 then (if count = 0 then 0 else clampInt q.num 0 (count - 1 : Nat), false) else (0, true)
  | .other => (0, true)

/-- めくって止まったページ `settled` を書くなら、その番号。 -/
def settle (settled : Int) (v : Val) (count : Nat) (bound : Bool) : Option Int :=
  if bound && settled != (page v count).1 then some settled else none

/-- `swipeCards` のいちばん上のカードの番号と、報告したか。 -/
def top (v : Val) (count : Nat) : Int × Bool :=
  match v with
  | .null => (0, false)
  | .num q => if q.den = 1 then (clampInt q.num 0 count, false) else (0, true)
  | .other => (0, true)

/-- 描くときのいちばん上の番号。 -/
def current (bound : Option Int) (local_ : Int) (pending : Option Int) (count : Nat) : Int :=
  clampInt (pending.getD (bound.getD local_)) 0 count

inductive Dir where
  | left
  | right
  deriving Repr, BEq, DecidableEq, Inhabited

def Dir.flip : Dir → Dir
  | .left => .right
  | .right => .left

def flingVelocity : Rat := 800

/-- 指を離したときに払い切ったか（払った向き）。 -/
def decide (offset velocity width threshold : Rat) : Option Dir :=
  if width ≤ 0 ∨ offset = 0 then none else
  if 0 < offset then
    if (offset ≥ width * threshold ∧ -flingVelocity < velocity) ∨ flingVelocity ≤ velocity then some .right else none
  else
    if (-offset ≥ width * threshold ∧ -flingVelocity < -velocity) ∨ flingVelocity ≤ -velocity then some .left else none

/-! ## 証明した性質 -/

theorem clampInt_ge (x lo hi : Int) : lo ≤ clampInt x lo hi := by unfold clampInt; omega
theorem clampInt_le (x lo hi : Int) (h : lo ≤ hi) : clampInt x lo hi ≤ hi := by unfold clampInt; omega
theorem clampInt_id (x lo hi : Int) (h1 : lo ≤ x) (h2 : x ≤ hi) : clampInt x lo hi = x := by unfold clampInt; omega

/-- 出すページはいつも 0 以上で、項目があれば最後のページ以下。 -/
theorem page_range (v : Val) (count : Nat) :
    0 ≤ (page v count).1 ∧ (0 < count → (page v count).1 < count) := by
  unfold page
  split
  · simp
  · split
    · split
      · simp_all
      · next hc =>
        refine ⟨clampInt_ge _ _ _, fun _ => ?_⟩
        exact Int.lt_of_le_of_lt (clampInt_le _ 0 _ (by omega)) (by omega)
    · simp
  · simp

/-- 報告するのは、`null` でも整数でもない値のときだけ。 -/
theorem page_reported (v : Val) (count : Nat) :
    (page v count).2 = true ↔ (v = .other ∨ ∃ q, v = .num q ∧ q.den ≠ 1) := by
  unfold page
  split
  · simp
  · split <;> simp_all
  · simp

/-- 範囲の中のページを書いたら、次に同じページで止まっても書かない（書き戻しが往復しない）。 -/
theorem settle_fixed (s : Nat) (count : Nat) (b : Bool) (h : s < count) :
    settle s (.num s) count b = none := by
  unfold settle page
  have : clampInt (s : Int) 0 ((count - 1 : Nat) : Int) = s := clampInt_id _ _ _ (by omega) (by omega)
  simp [this]
  omega

/-- 書くのは `bind` があるときだけで、書く番号は止まったページそのもの。 -/
theorem settle_some (s x : Int) (v : Val) (count : Nat) (b : Bool) (h : settle s v count b = some x) :
    x = s ∧ b = true ∧ s ≠ (page v count).1 := by
  unfold settle at h
  split at h
  · next hc => cases h; simp_all
  · cases h

/-- いちばん上の番号はいつも 0〜count。 -/
theorem top_range (v : Val) (count : Nat) : 0 ≤ (top v count).1 ∧ (top v count).1 ≤ count := by
  unfold top
  split
  · simp
  · split
    · exact ⟨clampInt_ge _ _ _, clampInt_le _ _ _ (by omega)⟩
    · simp
  · simp

/-- 払い切って次の番号 t+1 を書くと、いちばん上はちょうど 1 枚進む（払い終えるまで）。 -/
theorem top_next (t : Int) (count : Nat) (h0 : 0 ≤ t) (h : t < count) : (top (.num ((t + 1 : Int) : Rat)) count).1 = t + 1 := by
  unfold top
  simp only [Rat.den_intCast, if_true, Rat.num_intCast]
  exact clampInt_id _ _ _ (by omega) (by omega)

/-- 描くときの番号はいつも 0〜count。 -/
theorem current_range (bound : Option Int) (l : Int) (pending : Option Int) (count : Nat) :
    0 ≤ current bound l pending count ∧ current bound l pending count ≤ count :=
  ⟨clampInt_ge _ _ _, clampInt_le _ _ _ (by omega)⟩

/-- 払い終えて書いた番号があれば、それを使う（`bind` が Store に追いつく前の 1 コマでも払ったカードを戻さない）。 -/
theorem current_pending (bound : Option Int) (l p : Int) (count : Nat) (h1 : 0 ≤ p) (h2 : p ≤ count) :
    current bound l (some p) count = p := by
  unfold current; exact clampInt_id _ _ _ h1 h2

/-- 動かしていなければ払わない。 -/
theorem decide_zero (v w t : Rat) : decide 0 v w t = none := by
  simp [decide]

/-- 払った向きは動いた向き。 -/
theorem decide_dir (o v w t : Rat) (d : Dir) (h : decide o v w t = some d) : (d = .right ↔ 0 < o) := by
  unfold decide at h
  split at h
  · cases h
  · split at h
    · next ho => split at h <;> cases h; simp [ho]
    · next ho => split at h <;> cases h; simp [ho]

/-- 左右を入れ替えた動きは、入れ替えた向きに払う（向きで判定が偏らない）。 -/
theorem decide_flip (o v w t : Rat) : decide (-o) (-v) w t = (decide o v w t).map Dir.flip := by
  unfold decide
  by_cases hw : w ≤ 0
  · simp [hw]
  by_cases h0 : o = 0
  · subst h0; simp
  have hn : ¬ -o = 0 := by intro e; exact h0 (by have := congrArg Neg.neg e; simpa using this)
  simp only [hw, h0, hn, false_or, if_false, Rat.neg_neg]
  by_cases hp : 0 < o
  · have : ¬ 0 < -o := by
      intro x
      have h1 := Rat.neg_lt_neg hp
      simp only [Rat.neg_zero] at h1
      exact Rat.not_lt.mpr (Rat.le_of_lt h1) x
    simp only [this, hp, if_true, if_false]
    split <;> simp [Dir.flip]
  · have : 0 < -o := by
      have h1 : o < 0 := Rat.lt_of_le_of_ne (Rat.not_lt.mp hp) h0
      have h2 := Rat.neg_lt_neg h1
      simpa using h2
    simp only [this, hp, if_true, if_false]
    split <;> simp [Dir.flip]

/-- 遠くまで動かすほど払いやすい：右へ払い切った動きより右へ大きく動かしても（速さが同じなら）払い切る。 -/
theorem decide_mono (o o' v w t : Rat) (h : decide o v w t = some .right) (hle : o ≤ o') : decide o' v w t = some .right := by
  unfold decide at h ⊢
  split at h
  · cases h
  · next hwo =>
    split at h
    · next hp =>
      have hp' : 0 < o' := Classical.byContradiction fun hn => (Rat.not_lt.mpr (Rat.le_trans hle (Rat.not_lt.mp hn))) hp
      have hw : ¬ w ≤ 0 := fun e => hwo (Or.inl e)
      have h0 : ¬ o' = 0 := fun e => by rw [e] at hp'; exact Rat.lt_irrefl hp'
      simp only [hw, h0, false_or, if_false, hp', if_true]
      split at h
      · next hc =>
        rw [if_pos]
        rcases hc with ⟨h1, h2⟩ | h3
        · exact Or.inl ⟨Rat.le_trans h1 hle, h2⟩
        · exact Or.inr h3
      · cases h
    · split at h <;> cases h

end JsonUIPagesModel
