/-
  部品の展開（Expand.lean）について証明した性質。

  ・展開の上限の判定：展開してよいなら、循環でなく、入れ子は 8 段未満、展開は 1000 回未満
  ・どんなノード・どんな部品の表でも、読んでいる間ずっと「展開した回数は 1000 回まで、展開している部品は 8 段まで」が成り立つ
    （`parse_inv`。上限が効いているので、部品が自分を使う・互いに使う JSON でも膨らみ続けない）
-/
import JsonUIComponentsModel.Expand

namespace JsonUIComponentsModel

/-- 展開の上限が守られている。 -/
def Inv (s : St) : Prop := s.expansions ≤ maxExpansions ∧ s.stack.length ≤ maxNesting

/-- 計算 `m` が `Inv` を保つ。 -/
def Pres {α} (m : M α) : Prop := ∀ s, Inv s → Inv (m.run s).2

theorem pres_pure {α} (a : α) : Pres (pure a : M α) := fun _ h => h

theorem pres_bind {α β} {m : M α} {f : α → M β} (hm : Pres m) (hf : ∀ a, Pres (f a)) : Pres (m >>= f) := by
  intro s hs
  show Inv ((f (m.run s).1).run (m.run s).2).2
  exact hf _ _ (hm s hs)

theorem pres_get : Pres (get : M St) := fun _ h => h

theorem pres_modify (g : St → St) (hg : ∀ s, Inv s → Inv (g s)) : Pres (modify g : M Unit) := fun s h => hg s h

theorem pres_ite {α} {c : Prop} [Decidable c] {a b : M α} (ha : Pres a) (hb : Pres b) : Pres (if c then a else b) := by
  split <;> assumption

theorem pres_forIn {α β} (xs : List α) (b : β) (f : α → β → M (ForInStep β)) (hf : ∀ x y, Pres (f x y)) :
    Pres (forIn xs b f) := by
  induction xs generalizing b with
  | nil => exact pres_pure _
  | cons x rest ih =>
    rw [List.forIn_cons]
    apply pres_bind (hf x b)
    intro r
    cases r with
    | done y => exact pres_pure _
    | yield y => exact ih y

theorem pres_report (q : Bool) (a : String) : Pres (report q a) :=
  pres_modify _ fun s h => by split <;> exact h

theorem pres_reportExpansion (a : String) : Pres (reportExpansion a) :=
  pres_modify _ fun _ h => h

theorem pres_pop : Pres pop :=
  pres_modify _ fun s h => ⟨h.1, by simp only [List.length_dropLast]; have := h.2; omega⟩

theorem pres_enter : Pres enter := pres_modify _ fun _ h => h
theorem pres_leave : Pres leave := pres_modify _ fun _ h => h

-- ここから先は `Pres` を開かずに、上の組み合わせだけで示す（`intro` が状態まで開かないように）。
attribute [irreducible] Pres

/-- `Pres` を、計算の形に沿って分けて示す 1 歩。 -/
syntax "pres_step" : tactic
macro_rules
  | `(tactic| pres_step) => `(tactic| first
      | exact pres_pure _
      | exact pres_get
      | exact pres_reportExpansion _
      | exact pres_report _ _
      | exact pres_pop
      | exact pres_enter
      | exact pres_leave
      | (apply pres_modify; intro _ h; exact h)
      | (apply pres_bind)
      | (apply pres_ite)
      | (apply pres_forIn)
      | intro _
      | (dsimp only)
      | split)

theorem pres_allowsDepth (d : Nat) (a : String) : Pres (allowsDepth d a) := by
  unfold allowsDepth; repeat pres_step

theorem pres_countNode (a : String) : Pres (countNode a) := by
  unfold countNode; repeat pres_step

/-- 展開してよいなら、循環でなく、入れ子は 8 段未満、展開は 1000 回未満。 -/
theorem expansionLimit_false (s : St) (name : String) (lib : Bool) (h : expansionLimit s name lib = false) :
    ¬ s.stack.contains (name, lib) = true ∧ s.stack.length < maxNesting ∧ s.expansions < maxExpansions := by
  unfold expansionLimit at h
  simp only [Bool.or_eq_false_iff, decide_eq_false_iff_not, Nat.not_le] at h
  exact ⟨by simpa using h.1.1, h.1.2, h.2⟩

/-- 上限に掛からないときだけ展開を始めるので、上限は守られる。 -/
theorem pushed_inv (name : String) (lib : Bool) (s : St) (h : Inv s) : Inv (pushed name lib s) := by
  unfold pushed
  split
  · exact h
  · next hl =>
    have := expansionLimit_false s name lib (by simpa using hl)
    show s.expansions + 1 ≤ maxExpansions ∧ (s.stack ++ [(name, lib)]).length ≤ maxNesting
    simp only [List.length_append, List.length_singleton]
    omega

theorem pres_tryPush (name : String) (lib : Bool) : Pres (tryPush name lib) := by
  unfold tryPush
  apply pres_bind pres_get; intro s
  apply pres_ite (pres_pure _)
  exact pres_bind (pres_modify _ (pushed_inv name lib)) fun _ => pres_pure _

/-- どんなノード・どんな部品の表でも、読んでいる間ずっと上限が守られる。 -/
theorem parse_inv (fuel : Nat) : ∀ (q : Bool) (loc : String) (n : N), Pres (parse fuel q loc n) := by
  induction fuel with
  | zero => intro q loc n; exact pres_pure _
  | succ fuel ih =>
    intro q loc n
    obtain ⟨type, children, slots, given⟩ := n
    unfold parse
    repeat (first | exact ih _ _ _ | exact pres_tryPush _ _ | exact pres_allowsDepth _ _ | exact pres_countNode _ | pres_step)

/-- 部品の束の部品の中（展開している部品の一番内側が束の部品）では、束の中だけから探す。 -/
theorem definition_in_library (s : St) (name : String) (h : (s.stack.getLast?.map (·.2)).getD false = true) :
    definition s name = (lookup name s.library).map (·, true) := by
  unfold definition; rw [if_pos h]

/-- 画面の部品・画面では、画面の `components` に同じ名前があればそれを使う（束の同じ名前より優先）。 -/
theorem definition_screen_first (s : St) (name : String) (d : Def)
    (h : (s.stack.getLast?.map (·.2)).getD false = false) (hd : lookup name s.screen = some d) :
    definition s name = some (d, false) := by
  unfold definition; rw [if_neg (by simp [h]), hd]

end JsonUIComponentsModel
