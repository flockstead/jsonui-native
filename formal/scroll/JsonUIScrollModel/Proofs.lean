/-
  模型の性質の証明。
-/
import JsonUIScrollModel.Spy
import JsonUIScrollModel.EndReached

namespace JsonUIScrollModel

/-! ## 節（Spy） -/

/-- 節の候補を畳む途中の値は、最初の値か、貼り付かない添字の `id` のどれか。 -/
theorem section_fold_mem (ids : List (Option String)) (sticky : List Nat) (frames : List (Nat × Frame))
    (lazy atEnd : Bool) (inset : Int) (xs : List (Option String × Nat)) (init : Option String)
    (hxs : ∀ p ∈ xs, ids[p.2]? = some p.1) :
    ∀ x, (xs.foldl (fun found (p : Option String × Nat) =>
      match p.1 with
      | some id => if !sticky.contains p.2 && counts sticky frames lazy atEnd inset p.2 then some id else found
      | none => found) init) = some x →
      init = some x ∨ ∃ i, ids[i]? = some (some x) ∧ sticky.contains i = false := by
  induction xs generalizing init with
  | nil => intro x h; exact Or.inl h
  | cons p rest ih =>
    intro x h
    have hrest : ∀ q ∈ rest, ids[q.2]? = some q.1 := fun q hq => hxs q (List.mem_cons_of_mem _ hq)
    have hi := hxs p List.mem_cons_self
    rcases ih _ hrest x h with h1 | h1
    · rcases p with ⟨id?, j⟩
      cases id? with
      | none => exact Or.inl h1
      | some id =>
        simp only at h1 hi
        by_cases hc : (!sticky.contains j && counts sticky frames lazy atEnd inset j) = true
        · rw [if_pos hc] at h1
          injection h1 with h1
          subst h1
          simp only [Bool.and_eq_true, Bool.not_eq_true'] at hc
          exact Or.inr ⟨j, hi, hc.1⟩
        · rw [if_neg hc] at h1
          exact Or.inl h1
    · exact Or.inr h1

/-- 決めた節は、すぐ中の貼り付かない子の `id` のどれか（無いものを書かない）。 -/
theorem section_is_child (ids : List (Option String)) (sticky : List Nat) (frames : List (Nat × Frame))
    (lazy atEnd : Bool) (inset : Int) (x : String)
    (h : sectionOf ids sticky frames lazy atEnd inset = some x) :
    ∃ i, ids[i]? = some (some x) ∧ sticky.contains i = false := by
  unfold sectionOf at h
  have hz : ∀ p ∈ ids.zipIdx, ids[p.2]? = some p.1 := by
    intro p hp
    rcases p with ⟨a, i⟩
    exact List.mk_mem_zipIdx_iff_getElem?.mp hp
  rcases section_fold_mem ids sticky frames lazy atEnd inset _ none hz x h with h1 | h1
  · cases h1
  · exact h1

/-- 行き先は、上限の時刻を過ぎたら必ず外れる（いつまでも書き続けない）。 -/
theorem resolve_expires (held : Hold) (found : Option String) (offset : Int) (atEnd : Bool) (now : Int)
    (h : now ≥ held.deadline) : resolve held found offset atEnd now = none := by
  unfold resolve
  simp [h]

/-- 行き先を持つのは、節（貼り付かない子の `id`）へ動かすときだけ。 -/
theorem hold_only_sections (key : String) (ids : List (Option String)) (sticky : List Nat) (offset : Option Int) (now : Int)
    (h : ∀ i, ids[i]? = some (some key) → sticky.contains i = true) : hold key ids sticky offset now = none := by
  unfold hold
  rw [if_neg]
  intro hany
  rw [List.any_eq_true] at hany
  obtain ⟨⟨a, i⟩, hm, hc⟩ := hany
  have hi := List.mk_mem_zipIdx_iff_getElem?.mp hm
  simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hc
  rw [hc.1] at hi
  have := h i hi
  rw [this] at hc
  exact Bool.noConfusion hc.2

/-! ## 端に届いたときの呼び出し（EndReached） -/

theorem clampThreshold_range (t : Int) : 1 ≤ clampThreshold t ∧ clampThreshold t ≤ maxThreshold := by
  unfold clampThreshold maxThreshold
  omega

/-- 実行するのは、描かれた項目が端の範囲にあるときだけ。 -/
theorem appeared_fires_in_zone (g : Gate) (index count : Int) (h : (g.appeared index count).2 = true) :
    0 < count ∧ g.zoneStart count ≤ g.key index count ∧ g.key index count < count := by
  unfold Gate.appeared at h
  simp only at h
  split at h
  · simp at h
  · rename_i hn
    simp only [Bool.or_eq_true, decide_eq_true_eq] at hn
    omega

theorem appeared_fired (g : Gate) (i count : Int) (h : (g.appeared i count).2 = true) :
    (g.appeared i count).1.firedCount = some count := by
  unfold Gate.appeared at h ⊢
  simp only at h ⊢
  split at h
  · simp at h
  · split at h
    · simp at h
    · rename_i h1 h2
      rw [if_neg h1, if_neg h2]

theorem appeared_visible (g : Gate) (i count : Int) :
    (g.appeared i count).1.visible.contains (g.key i count) = true := by
  unfold Gate.appeared
  simp only
  split <;> (try split) <;> by_cases hc : g.visible.contains (g.key i count) = true <;> simp_all [List.contains_iff_mem]

theorem appeared_keeps (g : Gate) (i count : Int) :
    (g.appeared i count).1.threshold = g.threshold ∧ (g.appeared i count).1.edge = g.edge := by
  unfold Gate.appeared
  simp only
  split <;> (try split) <;> simp

/-- 同じ項目の数で実行済みで、範囲に描かれている項目があれば、実行しない。 -/
theorem appeared_quiet (g : Gate) (j count : Int) (hf : g.firedCount = some count) (hz : g.zoneVisible count = true) :
    (g.appeared j count).2 = false := by
  unfold Gate.appeared
  simp only
  split
  · rfl
  · rw [if_pos (by simp [hf, hz])]

/-- 実行した直後に、同じ項目の数のまま範囲の中の項目が描かれても、もう実行しない（範囲の中のスクロールで繰り返さない）。 -/
theorem appeared_no_repeat (g : Gate) (i j count : Int) (h : (g.appeared i count).2 = true) :
    ((g.appeared i count).1.appeared j count).2 = false := by
  apply appeared_quiet _ _ _ (appeared_fired g i count h)
  have hz := appeared_fires_in_zone g i count h
  have hv := appeared_visible g i count
  obtain ⟨ht, he⟩ := appeared_keeps g i count
  unfold Gate.zoneVisible
  rw [List.any_eq_true]
  refine ⟨g.key i count, List.contains_iff_mem.mp hv, ?_⟩
  simp only [Gate.zoneStart, ht, Bool.and_eq_true, decide_eq_true_eq]
  simp only [Gate.zoneStart] at hz
  omega

/-- 捨てた実行が無ければ、列が終わっても実行しない。 -/
theorem idle_without_pending (g : Gate) (h : g.pending = false) : (g.idle).2 = false := by
  unfold Gate.idle
  simp [h]

end JsonUIScrollModel
