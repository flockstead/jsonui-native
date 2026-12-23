/-
  `slider` の値の読み方と、動かしたときに書く値（仕様 13.1 節）の模型と、証明した性質。Swift・Kotlin の `JsonUIComponent.Slider`
  （`value`・`bounds`・`snap`・`slide`・`nudge`）と同じ判定。数は有理数でちょうど数える（実装は 10 進の整数に直して数える）。

  ・選べる位置は `min`・`min + step`・`min + 2 × step`… と `max`。動かした位置・`bind` の値は、`min`〜`max` に収めてから、
    その中で最も近い位置にする（真ん中ならば大きい方）。刻まないなら収めた位置のまま
  ・範囲のつまみは、もう片方を越えない（越えたら同じ位置で止まる）
  ・1 段動かすと、隣の位置へ（端ならそのまま）
-/
namespace JsonUISliderModel

structure Slider where
  lo : Rat
  hi : Rat
  step : Option Rat

/-- `bind` に入りうる値。 -/
inductive Val where
  | null
  | num (x : Rat)
  | pair (a b : Rat)
  /-- 数でない値・2 つの数でない配列。 -/
  | other

def clampR (lo hi x : Rat) : Rat := if x < lo then lo else if hi < x then hi else x

/-- 最後の刻みの番号（`min + last × step ≤ max` となる最大の `last`）。 -/
def last (s : Slider) (u : Rat) : Nat := ((s.hi - s.lo) / u).floor.toNat

def stop (s : Slider) (u : Rat) (k : Nat) : Rat := s.lo + k * u

def dist (v a : Rat) : Rat := if a ≤ v then v - a else a - v

/-- `a` の方が `v` に近いか、同じ近さで大きい。 -/
def better (v a b : Rat) : Bool := dist v a < dist v b || (dist v a == dist v b && b < a)

def best (v a b : Rat) : Rat := if better v b a then b else a

/-- `min`〜`max` の中の `v` に最も近い位置（真ん中ならば大きい方）。`v` の前後の刻みと `max` の 3 つから選ぶ。 -/
def nearest (s : Slider) (u v : Rat) : Rat :=
  let k := ((v - s.lo) / u).floor.toNat
  let n := last s u
  best v (best v (stop s u (min k n)) (stop s u (min (k + 1) n))) s.hi

def snap (s : Slider) (raw : Rat) : Rat :=
  let c := clampR s.lo s.hi raw
  match s.step with
  | some u => nearest s u c
  | none => c

/-- 1 つの値の位置と、報告するか。 -/
def value (s : Slider) : Val → Rat × Bool
  | .null => (s.lo, false)
  | .num x => (snap s x, decide (x < s.lo ∨ s.hi < x))
  | _ => (s.lo, true)

/-- 範囲の 2 つの位置と、報告の数（外にある・順が逆、の 2 つは別に数える）。 -/
def bounds (s : Slider) : Val → (Rat × Rat) × Nat
  | .null => ((s.lo, s.hi), 0)
  | .pair a b =>
    let outside := decide (a < s.lo ∨ s.hi < a ∨ b < s.lo ∨ s.hi < b)
    let reversed := decide (b < a)
    let lo := snap s (if b < a then b else a)
    let hi := snap s (if b < a then a else b)
    ((lo, hi), (if outside then 1 else 0) + (if reversed then 1 else 0))
  | _ => ((s.lo, s.hi), 1)

def slide (s : Slider) (raw : Rat) (cur : Val) : Option Rat :=
  let n := snap s raw
  if n = (value s cur).1 then none else some n

inductive Thumb where
  | lower
  | upper
  deriving DecidableEq, Repr, Inhabited

/-- つまみ `t` を位置 `m` へ動かしたあとの 2 つの位置（もう片方を越えたら、もう片方と同じ位置で止める）。 -/
def thumbNext (t : Thumb) (m : Rat) (now : Rat × Rat) : Rat × Rat :=
  match t with
  | .lower => (if m < now.2 then m else now.2, now.2)
  | .upper => (now.1, if m < now.1 then now.1 else m)

def slideThumb (s : Slider) (t : Thumb) (raw : Rat) (cur : Val) : Option (Rat × Rat) :=
  let now := (bounds s cur).1
  let next := thumbNext t (snap s raw) now
  if next = now then none else some next

/-- 刻みのある `slider` で、位置 `v` の 1 段上・下の位置（端ならそのまま）。 -/
def neighbor (s : Slider) (u v : Rat) (up : Bool) : Rat :=
  if up then
    if s.hi ≤ v then s.hi
    else
      let k := ((v - s.lo) / u).floor.toNat + 1
      if k ≤ last s u then stop s u k else s.hi
  else
    if v ≤ s.lo then s.lo
    else stop s u ((v - s.lo) / u).ceil.toNat.pred

def nudge (s : Slider) (u : Rat) (isRange : Bool) (t : Option Thumb) (up : Bool) (cur : Val) : Option (Rat × Rat) ⊕ Option Rat :=
  if isRange then
    let now := (bounds s cur).1
    let which := t.getD .lower
    .inl (slideThumb s which (neighbor s u (if which = .lower then now.1 else now.2) up) cur)
  else .inr (slide s (neighbor s u (value s cur).1 up) cur)

end JsonUISliderModel

namespace JsonUISliderModel

/-! ## 証明した性質 -/

theorem floorNat (q : Rat) (h : 0 ≤ q) : ((q.floor.toNat : Nat) : Rat) ≤ q ∧ q < ((q.floor.toNat : Nat) : Rat) + 1 := by
  have h0 : (0 : Int) ≤ q.floor := Rat.le_floor_iff.mpr (by simpa using h)
  have e := Int.toNat_of_nonneg h0
  have hc : ((q.floor.toNat : Nat) : Rat) = ((q.floor : Int) : Rat) := by
    rw [(Rat.intCast_natCast _).symm, e]
  rw [hc]
  refine ⟨Rat.floor_le q, ?_⟩
  have := Rat.lt_floor_add_one q
  simpa using this

theorem ceilLt (q : Rat) : (q.ceil : Rat) < q + 1 := by
  rw [Rat.ceil_eq_neg_floor_neg]
  have := Rat.lt_floor_add_one (-q)
  push_cast at *
  grind

theorem divNonneg {a u : Rat} (ha : 0 ≤ a) (hu : 0 < u) : 0 ≤ a / u := by
  rw [Rat.div_def]; exact Rat.mul_nonneg ha (Rat.le_of_lt (Rat.inv_pos.mpr hu))

theorem divPos {a u : Rat} (ha : 0 < a) (hu : 0 < u) : 0 < a / u := by
  rw [Rat.div_def]; exact Rat.mul_pos ha (Rat.inv_pos.mpr hu)

/-- 刻みの位置は番号の順に並ぶ。 -/
theorem stop_mono (s : Slider) (u : Rat) (hu : 0 < u) {i j : Nat} (h : i ≤ j) : stop s u i ≤ stop s u j := by
  unfold stop
  have := Rat.mul_le_mul_of_nonneg_right (Rat.natCast_le_natCast.mpr h) (Rat.le_of_lt hu)
  grind

/-- 番号 `j` が `q`（= (v − min) / step）以下なら、その位置は `v` 以下。`q` より大きければ `v` より先。 -/
theorem stop_le_of (s : Slider) (u v : Rat) (hu : 0 < u) (j : Nat) (hj : (j : Rat) ≤ (v - s.lo) / u) : stop s u j ≤ v := by
  unfold stop
  have := Rat.mul_le_mul_of_nonneg_right hj (Rat.le_of_lt hu)
  rw [Rat.div_mul_cancel (Rat.ne_of_gt hu)] at this
  grind

theorem stop_lt_of (s : Slider) (u v : Rat) (hu : 0 < u) (j : Nat) (hj : (j : Rat) < (v - s.lo) / u) : stop s u j < v := by
  unfold stop
  have := Rat.mul_lt_mul_of_pos_right hj hu
  rw [Rat.div_mul_cancel (Rat.ne_of_gt hu)] at this
  grind

theorem lt_stop_of (s : Slider) (u v : Rat) (hu : 0 < u) (j : Nat) (hj : (v - s.lo) / u < (j : Rat)) : v < stop s u j := by
  unfold stop
  have := Rat.mul_lt_mul_of_pos_right hj hu
  rw [Rat.div_mul_cancel (Rat.ne_of_gt hu)] at this
  grind

/-- 最初の位置は `min`、最後の刻みまでの位置は `max` 以下。 -/
theorem lo_le_stop (s : Slider) (u : Rat) (hu : 0 < u) (j : Nat) : s.lo ≤ stop s u j := by
  have h0 : (0 : Rat) ≤ (j : Rat) := by simpa using Rat.natCast_le_natCast.mpr (Nat.zero_le j)
  have := Rat.mul_nonneg h0 (Rat.le_of_lt hu)
  unfold stop
  grind

theorem stop_le_hi (s : Slider) (u : Rat) (hu : 0 < u) (h : s.lo ≤ s.hi) {j : Nat} (hj : j ≤ last s u) : stop s u j ≤ s.hi := by
  have hq : 0 ≤ (s.hi - s.lo) / u := divNonneg (by grind) hu
  have hl := (floorNat _ hq).1
  have := stop_le_of s u s.hi hu j (Rat.le_trans (Rat.natCast_le_natCast.mpr hj) hl)
  exact this

theorem best_mem (v a b : Rat) : best v a b = a ∨ best v a b = b := by
  unfold best; split <;> simp

theorem dist_best_le_left (v a b : Rat) : dist v (best v a b) ≤ dist v a := by
  unfold best better
  split
  · next h =>
    simp only [Bool.or_eq_true, decide_eq_true_eq, Bool.and_eq_true, beq_iff_eq] at h
    rcases h with h | ⟨h, _⟩
    · exact Rat.le_of_lt h
    · rw [h]; exact Rat.le_refl
  · exact Rat.le_refl

theorem dist_best_le_right (v a b : Rat) : dist v (best v a b) ≤ dist v b := by
  unfold best better
  split
  · exact Rat.le_refl
  · next h =>
    simp only [Bool.or_eq_true, decide_eq_true_eq, Bool.and_eq_true, beq_iff_eq, not_or, not_and] at h
    exact Rat.not_lt.mp h.1

theorem dist_le_of_le (v a b : Rat) (hab : a ≤ b) (hb : b ≤ v) : dist v b ≤ dist v a := by
  unfold dist; split <;> split <;> grind

theorem dist_le_of_ge (v a b : Rat) (hab : a ≤ b) (hv : v < a) : dist v a ≤ dist v b := by
  unfold dist; split <;> split <;> grind

/-- いちばん近い：選んだ位置は、どの刻みの位置・`max` よりも `v` から遠くない（`v` は `min` 以上）。 -/
theorem nearest_closest (s : Slider) (u v : Rat) (hu : 0 < u) (hv : s.lo ≤ v) (j : Nat) (hj : j ≤ last s u) :
    dist v (nearest s u v) ≤ dist v (stop s u j) ∧ dist v (nearest s u v) ≤ dist v s.hi := by
  unfold nearest
  dsimp only
  have hq : 0 ≤ (v - s.lo) / u := divNonneg (by grind) hu
  obtain ⟨hk1, hk2⟩ := floorNat _ hq
  generalize ((v - s.lo) / u).floor.toNat = k at hk1 hk2
  refine ⟨?_, dist_best_le_right _ _ _⟩
  refine Rat.le_trans (dist_best_le_left _ _ _) ?_
  by_cases hjk : j ≤ min k (last s u)
  · -- j 番は v の手前：手前の候補の方が近い
    refine Rat.le_trans (dist_best_le_left _ _ _) ?_
    apply dist_le_of_le v _ _ (stop_mono s u hu hjk)
    apply stop_le_of s u v hu
    refine Rat.le_trans (Rat.natCast_le_natCast.mpr (Nat.min_le_left _ _)) hk1
  · -- j 番は v の先：先の候補 k + 1 の方が近い
    have hk : k + 1 ≤ j := by omega
    have hmin : min (k + 1) (last s u) = k + 1 := by omega
    refine Rat.le_trans (dist_best_le_right _ _ _) ?_
    rw [hmin]
    apply dist_le_of_ge v _ _ (stop_mono s u hu hk)
    apply lt_stop_of s u v hu
    simpa using hk2

/-- 収めて刻みに合わせた位置は、いつも `min`〜`max` の中。 -/
theorem snap_in (s : Slider) (h : s.lo ≤ s.hi) (hu : ∀ u, s.step = some u → 0 < u) (raw : Rat) :
    s.lo ≤ snap s raw ∧ snap s raw ≤ s.hi := by
  have hc : s.lo ≤ clampR s.lo s.hi raw ∧ clampR s.lo s.hi raw ≤ s.hi := by
    unfold clampR; split <;> (try split) <;> grind
  unfold snap
  dsimp only
  split
  · next u hs =>
    have hu := hu u hs
    unfold nearest
    dsimp only
    have cand : ∀ j, j ≤ last s u → s.lo ≤ stop s u j ∧ stop s u j ≤ s.hi :=
      fun j hj => ⟨lo_le_stop s u hu j, stop_le_hi s u hu h hj⟩
    have h1 := cand _ (Nat.min_le_right (((clampR s.lo s.hi raw - s.lo) / u).floor.toNat) (last s u))
    have h2 := cand _ (Nat.min_le_right (((clampR s.lo s.hi raw - s.lo) / u).floor.toNat + 1) (last s u))
    rcases best_mem (clampR s.lo s.hi raw) (best (clampR s.lo s.hi raw) _ _) s.hi with e | e <;> rw [e]
    · rcases best_mem (clampR s.lo s.hi raw) (stop s u _) (stop s u _) with e' | e' <;> rw [e']
      · exact h1
      · exact h2
    · exact ⟨h, Rat.le_refl⟩
  · exact hc

/-- 範囲のつまみを動かしても、下限 ≤ 上限のまま（もう片方を越えない）で、動かさない方のつまみは動かない。 -/
theorem slideThumb_ordered (s : Slider) (t : Thumb) (raw : Rat) (cur : Val) (p : Rat × Rat) (h : slideThumb s t raw cur = some p) :
    p.1 ≤ p.2 ∧ (t = .lower → p.2 = (bounds s cur).1.2) ∧ (t = .upper → p.1 = (bounds s cur).1.1) := by
  have hp : p = thumbNext t (snap s raw) (bounds s cur).1 := by
    unfold slideThumb at h
    dsimp only at h
    split at h
    · cases h
    · cases h; rfl
  subst hp
  cases t with
  | lower =>
    refine ⟨?_, fun _ => rfl, (fun h => nomatch h)⟩
    unfold thumbNext; dsimp only; split
    · exact Rat.le_of_lt (by assumption)
    · exact Rat.le_refl
  | upper =>
    refine ⟨?_, (fun h => nomatch h), fun _ => rfl⟩
    unfold thumbNext; dsimp only; split
    · exact Rat.le_refl
    · exact Rat.not_lt.mp (by assumption)

/-- 書くのは、今の位置と違うときだけで、書く値は動かした位置を収めて刻みに合わせたもの。 -/
theorem slide_changes (s : Slider) (raw : Rat) (cur : Val) (x : Rat) (h : slide s raw cur = some x) :
    x = snap s raw ∧ x ≠ (value s cur).1 := by
  unfold slide at h
  dsimp only at h
  split at h
  · cases h
  · next hn => cases h; exact ⟨rfl, hn⟩

/-- 1 段上げると先へ進み（`max` にいれば `max` のまま）、1 段下げると手前へ戻る（`min` にいれば `min` のまま）。 -/
theorem neighbor_up (s : Slider) (u v : Rat) (hu : 0 < u) (hv : s.lo ≤ v) (hlt : v < s.hi) : v < neighbor s u v true := by
  unfold neighbor
  simp only [if_true]
  rw [if_neg (Rat.not_le.mpr hlt)]
  split
  · apply lt_stop_of s u v hu
    have hq : 0 ≤ (v - s.lo) / u := divNonneg (by grind) hu
    have := (floorNat _ hq).2
    simpa using this
  · exact hlt

theorem neighbor_down (s : Slider) (u v : Rat) (hu : 0 < u) (hgt : s.lo < v) : neighbor s u v false < v := by
  unfold neighbor
  simp only [Bool.false_eq_true, if_false]
  rw [if_neg (Rat.not_le.mpr hgt)]
  have hq : 0 < (v - s.lo) / u := divPos (by grind) hu
  have hc0 : (0 : Int) < ((v - s.lo) / u).ceil := by
    have h1 := @Rat.le_ceil ((v - s.lo) / u)
    have h2 : (0 : Rat) < (((v - s.lo) / u).ceil : Rat) := by grind
    exact Rat.intCast_lt_intCast.mp (by simpa using h2)
  have e := Int.toNat_of_nonneg (Int.le_of_lt hc0)
  have hlt := ceilLt ((v - s.lo) / u)
  apply stop_lt_of s u v hu
  have hs : ((v - s.lo) / u).ceil.toNat.pred + 1 = ((v - s.lo) / u).ceil.toNat := Nat.succ_pred_eq_of_pos (by omega)
  have hc : (((v - s.lo) / u).ceil.toNat : Rat) = (((v - s.lo) / u).ceil : Rat) := by
    rw [(Rat.intCast_natCast _).symm, e]
  have hp : ((((v - s.lo) / u).ceil.toNat.pred : Nat) : Rat) + 1 = (((v - s.lo) / u).ceil.toNat : Rat) := by
    rw [← hs]; push_cast; rfl
  grind

/-- 刻みが少なくても多くても、1 段は隣の位置：1 段上げた位置と今の位置の間に、選べる位置は無い。 -/
theorem neighbor_up_next (s : Slider) (u v : Rat) (hu : 0 < u) (hv : s.lo ≤ v) (hlt : v < s.hi) (j : Nat) (hj : j ≤ last s u)
    (hvj : v < stop s u j) : neighbor s u v true ≤ stop s u j := by
  unfold neighbor
  simp only [if_true]
  rw [if_neg (Rat.not_le.mpr hlt)]
  have hq : 0 ≤ (v - s.lo) / u := divNonneg (by grind) hu
  have hk1 := (floorNat _ hq).1
  have hk : ((v - s.lo) / u).floor.toNat + 1 ≤ j := by
    apply Nat.succ_le_of_lt
    apply Nat.lt_of_not_le
    intro hle
    have := stop_le_of s u v hu j (Rat.le_trans (Rat.natCast_le_natCast.mpr hle) hk1)
    grind
  split
  · exact stop_mono s u hu hk
  · omega

end JsonUISliderModel
