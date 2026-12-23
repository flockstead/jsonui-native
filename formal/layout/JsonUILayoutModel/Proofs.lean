/-
  折り返しの並び（Flow.lean）について証明した性質。
  ・行を順につなぐと、もとの子の並びに戻る（子が消えない・重ならない・順が変わらない）
  ・どの行も空でない
  ・2 つ以上の子を持つ行は、行の幅 + ゆらぎ 0.5 pt に収まる（収まらないのは「1 つだけで行より広い子」だけ）
  ・貪欲：次の行の最初の子は、前の行の残りに入らなかった（詰められるのに送った行は無い）
  ・行の幅が決まらなければ 1 行
-/
import JsonUILayoutModel.Flow

namespace JsonUILayoutModel

theorem lineWidth_snoc (gap : Nat) (cur : List Item) (x : Item) (h : cur ≠ []) :
    lineWidth gap (cur ++ [x]) = lineWidth gap cur + gap + x.w := by
  unfold lineWidth
  obtain ⟨k, hk⟩ : ∃ k, cur.length = k + 1 := by cases cur <;> simp_all
  simp [List.sum_append, hk, Nat.mul_succ]
  omega

theorem lineWidth_single (gap : Nat) (x : Item) : lineWidth gap [x] = x.w := by
  simp [lineWidth]

/-- 行を順につなぐと、今の行と残りの子をつないだものに戻る。 -/
theorem breakGo_flatten (lim : Option Nat) (gap : Nat) (xs : List Item) :
    ∀ cur used, (breakGo lim gap cur used xs).flatten = cur ++ xs := by
  induction xs with
  | nil => intro cur used; simp only [breakGo]; split <;> simp_all
  | cons x xs ih =>
    intro cur used
    simp only [breakGo]
    split
    · split
      · simp [ih]
      · simp [ih]
    · simp [ih]

/-- 子が消えない・重ならない・順が変わらない。 -/
theorem breakLines_flatten (lim : Option Nat) (gap : Nat) (items : List Item) :
    (breakLines lim gap items).flatten = items := by
  simp [breakLines, breakGo_flatten]

theorem breakGo_nonempty (lim : Option Nat) (gap : Nat) (xs : List Item) :
    ∀ cur used, ∀ l ∈ breakGo lim gap cur used xs, l ≠ [] := by
  induction xs with
  | nil => intro cur used l hl; simp only [breakGo] at hl; split at hl <;> simp_all
  | cons x xs ih =>
    intro cur used l hl
    simp only [breakGo] at hl
    split at hl
    · split at hl
      · next hc =>
        simp only [List.mem_cons] at hl
        rcases hl with h | h
        · subst h; simp at hc; simp [hc.1]
        · exact ih _ _ _ h
      · exact ih _ _ _ hl
    · exact ih _ _ _ hl

/-- どの行も空でない。 -/
theorem breakLines_nonempty (lim : Option Nat) (gap : Nat) (items : List Item) :
    ∀ l ∈ breakLines lim gap items, l ≠ [] := breakGo_nonempty _ _ _ _ _

/-- 行が「1 つだけ」か「行の幅 + ゆらぎに収まる」。 -/
def Fits (L gap : Nat) (l : List Item) : Prop := l.length ≤ 1 ∨ lineWidth gap l ≤ L + tol

theorem breakGo_fits (L gap : Nat) (xs : List Item) :
    ∀ cur used, (cur = [] → used = 0) → (cur ≠ [] → used = lineWidth gap cur) → Fits L gap cur →
      ∀ l ∈ breakGo (some L) gap cur used xs, Fits L gap l := by
  induction xs with
  | nil =>
    intro cur used _ _ hf l hl
    simp only [breakGo] at hl; split at hl
    · simp at hl
    · simp at hl; subst hl; exact hf
  | cons x xs ih =>
    intro cur used h0 hu hf l hl
    simp only [breakGo] at hl
    split at hl
    · next hc =>
      simp only [List.mem_cons] at hl
      rcases hl with h | h
      · subst h; exact hf
      · exact ih [x] x.w (by simp) (fun _ => (lineWidth_single gap x).symm) (Or.inl (by simp)) l h
    · next hc =>
      apply ih _ _ _ _ _ l hl
      · simp
      · intro _
        by_cases he : cur = []
        · subst he; simp [lineWidth_single]
        · simp [he, lineWidth_snoc gap cur x he, hu he]
      · by_cases he : cur = []
        · subst he; left; simp
        · right
          rw [lineWidth_snoc gap cur x he, ← hu he]
          simp [he] at hc
          omega

/-- 2 つ以上の子を持つ行は、行の幅 + 0.5 pt に収まる。 -/
theorem breakLines_fit (L gap : Nat) (items : List Item) :
    ∀ l ∈ breakLines (some L) gap items, l.length ≤ 1 ∨ lineWidth gap l ≤ L + tol :=
  breakGo_fits L gap items [] 0 (fun _ => rfl) (by simp) (Or.inl (by simp))

/-- 今の行が空でなければ、最初の行は今の行から始まる。 -/
theorem breakGo_head (lim : Option Nat) (gap : Nat) (xs : List Item) :
    ∀ cur used, cur ≠ [] → ∃ l rest, breakGo lim gap cur used xs = l :: rest ∧ cur <+: l := by
  induction xs with
  | nil => intro cur used hc; refine ⟨cur, [], ?_, List.prefix_refl _⟩; simp [breakGo]; simpa using hc
  | cons x xs ih =>
    intro cur used hc
    simp only [breakGo]
    split
    · split
      · exact ⟨cur, _, rfl, List.prefix_refl _⟩
      · obtain ⟨l, rest, he, hp⟩ := ih (cur ++ [x]) _ (by simp)
        exact ⟨l, rest, he, (List.prefix_append _ _).trans hp⟩
    · obtain ⟨l, rest, he, hp⟩ := ih (cur ++ [x]) _ (by simp)
      exact ⟨l, rest, he, (List.prefix_append _ _).trans hp⟩

/-- となり合うどの 2 つも `R` を満たす。 -/
def Adjacent {α} (R : α → α → Prop) : List α → Prop
  | a :: b :: rest => R a b ∧ Adjacent R (b :: rest)
  | _ => True

/-- 貪欲：となり合う 2 行 `a`・`b` で、`b` の最初の子は `a` の残りに入らなかった。 -/
def Greedy (L gap : Nat) (a b : List Item) : Prop :=
  ∀ x ∈ b.head?, lineWidth gap a + gap + x.w > L + tol

theorem breakGo_greedy (L gap : Nat) (xs : List Item) :
    ∀ cur used, (cur ≠ [] → used = lineWidth gap cur) →
      Adjacent (Greedy L gap) (breakGo (some L) gap cur used xs) := by
  induction xs with
  | nil => intro cur used _; simp only [breakGo]; split <;> simp [Adjacent]
  | cons x xs ih =>
    intro cur used hu
    simp only [breakGo]
    split
    · next hc =>
      simp at hc
      obtain ⟨l, rest, he, hp⟩ := breakGo_head (some L) gap xs [x] x.w (by simp)
      have hch := ih [x] x.w (fun _ => (lineWidth_single gap x).symm)
      rw [he] at hch ⊢
      refine ⟨?_, hch⟩
      intro y hy
      simp at hy
      obtain ⟨t, rfl⟩ := hp
      simp at hy; subst hy
      rw [← hu hc.1]; omega
    · next hc =>
      apply ih
      intro _
      by_cases he : cur = []
      · subst he; simp [lineWidth_single]
      · simp [he, lineWidth_snoc gap cur x he, hu he]

/-- 詰められるのに次の行へ送った子は無い。 -/
theorem breakLines_greedy (L gap : Nat) (items : List Item) :
    Adjacent (Greedy L gap) (breakLines (some L) gap items) :=
  breakGo_greedy L gap items [] 0 (by simp)

theorem breakGo_none_length (gap : Nat) (xs : List Item) :
    ∀ cur used, (breakGo none gap cur used xs).length ≤ 1 := by
  induction xs with
  | nil => intro cur used; simp only [breakGo]; split <;> simp
  | cons x xs ih => intro cur used; simp only [breakGo]; exact ih _ _

/-- 行の幅が決まらなければ折り返さない（1 行以下）。 -/
theorem breakLines_unbounded (gap : Nat) (items : List Item) : (breakLines none gap items).length ≤ 1 :=
  breakGo_none_length gap items [] 0

end JsonUILayoutModel
