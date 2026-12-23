import JsonUINavModel.Proofs
import JsonUINavModel.Tabs

/-!
タブごとの画面の履歴の性質の証明。
-/
namespace JsonUINavModel

/-- タブの履歴がいつも満たすこと。 -/
structure TInv (t : Tabs) : Prop where
  len : t.stacks.length = t.roots.length
  sel : t.selected < t.roots.length
  each : ∀ s ∈ t.stacks, Inv s

theorem tinit_inv (roots : List Root) (hne : roots ≠ []) (i : Nat) : TInv (Tabs.init roots i) where
  len := by simp [Tabs.init]
  sel := by
    simp only [Tabs.init]
    split
    · assumption
    · exact List.length_pos_iff.mpr hne
  each := by
    intro s hs
    simp only [Tabs.init, List.mem_map] at hs
    obtain ⟨r, -, rfl⟩ := hs
    exact {
      ne := by simp [St.init], root := by simp [St.init], inc := by simp [St.init], lt := by simp [St.init]
      cap := by simp [St.init, maxEntries], adj := by simp [St.init], lost := by simp [St.init]
      pend := by simp [St.init] }

theorem stack_mem {t : Tabs} {i : Nat} (h : i < t.stacks.length) : t.stack i ∈ t.stacks := by
  simp [Tabs.stack, List.getElem?_eq_getElem h]

theorem stack_set_ne (t : Tabs) {i j : Nat} (s : St) (h : i ≠ j) : (t.setStack i s).stack j = t.stack j := by
  simp [Tabs.stack, Tabs.setStack, List.getElem?_set_ne h]

theorem stack_set_eq (t : Tabs) {i : Nat} (s : St) (h : i < t.stacks.length) : (t.setStack i s).stack i = s := by
  simp [Tabs.stack, Tabs.setStack, h]

theorem set_inv {t : Tabs} (ht : TInv t) {i : Nat} {s : St} (hs : Inv s) : TInv (t.setStack i s) where
  len := by simp [Tabs.setStack, ht.len]
  sel := ht.sel
  each := by
    intro x hx
    simp only [Tabs.setStack] at hx
    rcases List.mem_or_eq_of_mem_set hx with hx | rfl
    · exact ht.each x hx
    · exact hs

theorem rtr_cases (t : Tabs) (i : Nat) (g : String) :
    (∃ r q, rtr t i g = (true, t.setStack i (reset (t.stack i) r q))) ∨
    (∃ first s', (t.stack i).entries.head? = some first ∧ popTo (t.stack i) first.id = some s' ∧
      rtr t i g = (true, t.setStack i s')) ∨
    (∃ first, (t.stack i).entries.head? = some first ∧ popTo (t.stack i) first.id = none ∧ rtr t i g = (false, t)) := by
  unfold rtr
  cases hh : (t.stack i).entries.head? with
  | none => left; exact ⟨_, _, rfl⟩
  | some first =>
    simp only
    by_cases hc : g = "null" ∧ first.route = (t.roots[i]?.getD ⟨"", "null"⟩).route ∧
        first.params = (t.roots[i]?.getD ⟨"", "null"⟩).params
    · rw [if_pos hc]
      cases hp : popTo (t.stack i) first.id with
      | none => right; right; exact ⟨first, rfl, hp, rfl⟩
      | some s' => right; left; exact ⟨first, s', rfl, hp, rfl⟩
    · rw [if_neg hc]; left; exact ⟨_, _, rfl⟩

/-- 最初の画面に戻すと、いつも満たすことは崩れず、そのタブは最初の画面だけになり、ほかのタブと選択は変わらない。 -/
theorem returnToRoot_spec {t : Tabs} (ht : TInv t) {i : Nat} (hi : i < t.roots.length) (p : String) :
    TInv (returnToRoot t i p).2 ∧ ((returnToRoot t i p).2.stack i).entries.length = 1 ∧
    (∀ j, j ≠ i → (returnToRoot t i p).2.stack j = t.stack j) ∧
    (returnToRoot t i p).2.selected = t.selected ∧ (returnToRoot t i p).2.roots = t.roots := by
  have hil : i < t.stacks.length := ht.len ▸ hi
  have hs := ht.each _ (stack_mem hil)
  have hhead : ∀ first k, (t.stack i).entries.head? = some first → idxOf (t.stack i).entries first.id = some k → k = 0 := by
    intro first k hf hk
    obtain ⟨x, hx, hxid⟩ := Option.map_eq_some_iff.mp (idxOf_spec _ _ _ hk)
    exact uniq hs.inc hx (List.head?_eq_getElem? ▸ hf) hxid
  simp only [returnToRoot]
  rcases rtr_cases t i (if p = "{}" then "null" else p) with ⟨r, q, e⟩ | ⟨first, s', hf, hpop, e⟩ | ⟨first, hf, hpop, e⟩ <;> rw [e]
  · refine ⟨set_inv ht (reset_inv hs r q), ?_, fun j hj => stack_set_ne t _ (Ne.symm hj), rfl, rfl⟩
    rw [stack_set_eq t _ hil]; simp [reset, prune]
  · refine ⟨set_inv ht (popTo_inv hs hpop), ?_, fun j hj => stack_set_ne t _ (Ne.symm hj), rfl, rfl⟩
    rw [stack_set_eq t _ hil]
    simp only [popTo] at hpop
    split at hpop
    · simp at hpop
    · rename_i k hk
      have := hhead first k hf hk
      subst this
      split at hpop
      · simp only [Option.some.injEq] at hpop
        subst hpop
        simp only [prune, List.length_take]
        have := List.length_pos_iff.mpr hs.ne
        omega
      · simp at hpop
  · refine ⟨ht, ?_, fun j _ => rfl, rfl, rfl⟩
    show (t.stack i).entries.length = 1
    simp only [popTo] at hpop
    split at hpop
    · rename_i hk
      exact absurd (List.mem_map.mpr ⟨first, List.mem_of_mem_head? hf, rfl⟩) (idxOf_none _ _ hk)
    · rename_i k hk
      have := hhead first k hf hk
      subst this
      split at hpop
      · simp at hpop
      · have := List.length_pos_iff.mpr hs.ne
        omega

theorem tabIndex_lt {t : Tabs} (ht : TInv t) {r : String} {k : Nat} (h : tabIndex t r = some k) :
    k < t.roots.length := by
  simp only [tabIndex] at h
  split at h
  · simp at h; subst h; exact ht.sel
  · exact List.findIdx?_eq_some_iff_getElem.mp h |>.1

/-- OS の戻る操作ではじめのタブへ移るのは、選んでいるタブが最初の画面だけのときだけで、どのタブの履歴も変えない。 -/
theorem backToStart_keeps {t t' : Tabs} {i : Int} (h : backToStart t i = some t') :
    t'.stacks = t.stacks ∧ (t.stack t.selected).entries.length = 1 := by
  unfold backToStart at h
  split at h
  · rename_i hc
    simp only [Option.some.injEq] at h; subst h
    exact ⟨rfl, hc.1⟩
  · simp at h

theorem backToStart_roots {t t' : Tabs} {i : Int} (h : backToStart t i = some t') : t'.roots = t.roots := by
  unfold backToStart at h
  split at h
  · simp only [Option.some.injEq] at h; subst h; rfl
  · simp at h

theorem backToStart_sel {t t' : Tabs} {i : Int} (h : backToStart t i = some t') :
    t'.selected = startIndex t.roots.length i := by
  unfold backToStart at h
  split at h
  · simp only [Option.some.injEq] at h; subst h; rfl
  · simp at h

theorem startIndex_lt {n : Nat} (hn : 0 < n) (i : Int) : startIndex n i < n := by
  unfold startIndex; split
  · rename_i h; exact h.2
  · exact hn

/-- どの出来事を当てても、いつも満たすことは崩れない。 -/
theorem tstep_inv {t t' : Tabs} (ht : TInv t) : ∀ ev, tstep t ev = some t' → TInv t'
  | .select i, h => by
    simp only [tstep, select] at h
    by_cases hi : 0 ≤ i ∧ i.toNat < t.roots.length
    · rw [dif_pos hi] at h
      split at h
      · obtain ⟨h1, -, -, -, -⟩ := returnToRoot_spec ht ht.sel "null"
        split at h
        · simp only [Option.some.injEq] at h; subst h; exact h1
        · simp at h
      · simp only [Option.some.injEq] at h; subst h
        exact { ht with sel := hi.2 }
    · rw [dif_neg hi] at h; simp at h
  | .nav r q p, h => by
    simp only [tstep, tabNavigate] at h
    split at h
    · rename_i k hk
      have hk' : tabIndex t r = some k := by split at hk <;> simp_all
      have hkl := tabIndex_lt ht hk'
      obtain ⟨h1, -, -, hsel1, hroots1⟩ := returnToRoot_spec ht ht.sel "null"
      have ht2 : TInv { (returnToRoot t t.selected "null").2 with selected := k } :=
        { len := h1.len, sel := by simp [hroots1, hkl], each := h1.each }
      obtain ⟨h3, -, -, -, -⟩ := returnToRoot_spec ht2 (by simpa [hroots1] using hkl) q
      split at h
      · simp only [Option.some.injEq] at h; subst h; exact h3
      · simp at h
    · split at h
      · rename_i s' hs'
        simp only [Option.some.injEq] at h; subst h
        exact set_inv ht (openScreen_inv (ht.each _ (stack_mem (ht.len ▸ ht.sel))) hs')
      · simp at h
  | .back, h | .dismiss, h => by
    simp only [tstep, changeCurrent] at h
    split at h
    · rename_i s' hs'
      simp only [Option.some.injEq] at h; subst h
      have hs := ht.each _ (stack_mem (ht.len ▸ ht.sel))
      first
        | exact set_inv ht (back_inv hs hs')
        | exact set_inv ht (dismiss_inv hs hs')
    · simp at h
  | .backToStart i, h => by
    obtain ⟨hst, -⟩ := backToStart_keeps h
    have hsel := backToStart_sel h
    exact { len := by rw [hst, backToStart_roots h]; exact ht.len
            sel := by
              rw [backToStart_roots h, hsel]
              exact startIndex_lt (by have := ht.sel; omega) i
            each := by rw [hst]; exact ht.each }

/-- 選んでいるタブでも、移った先のタブでもないタブの履歴は変わらない（タブを切り替えても、ほかのタブの履歴は残る）。 -/
theorem other_tabs_kept {t t' : Tabs} (ht : TInv t) : ∀ ev, tstep t ev = some t' →
    ∀ j, j ≠ t.selected → j ≠ t'.selected → t'.stack j = t.stack j
  | .select i, h, j, hj, _ => by
    simp only [tstep, select] at h
    by_cases hi : 0 ≤ i ∧ i.toNat < t.roots.length
    · rw [dif_pos hi] at h
      split at h
      · obtain ⟨-, -, h3, -, -⟩ := returnToRoot_spec ht ht.sel "null"
        split at h
        · simp only [Option.some.injEq] at h; subst h; exact h3 j hj
        · simp at h
      · simp only [Option.some.injEq] at h; subst h; rfl
    · rw [dif_neg hi] at h; simp at h
  | .nav r q p, h, j, hj, hj' => by
    simp only [tstep, tabNavigate] at h
    split at h
    · rename_i k hk
      have hk' : tabIndex t r = some k := by split at hk <;> simp_all
      have hkl := tabIndex_lt ht hk'
      obtain ⟨h1, -, h3, hsel1, hroots1⟩ := returnToRoot_spec ht ht.sel "null"
      have ht2 : TInv { (returnToRoot t t.selected "null").2 with selected := k } :=
        { len := h1.len, sel := by simp [hroots1, hkl], each := h1.each }
      obtain ⟨-, -, h5, hsel3, -⟩ := returnToRoot_spec ht2 (by simpa [hroots1] using hkl) q
      split at h
      · simp only [Option.some.injEq] at h; subst h
        have hjk : j ≠ k := by simpa [hsel3] using hj'
        rw [h5 j hjk]
        exact h3 j hj
      · simp at h
    · split at h
      · simp only [Option.some.injEq] at h; subst h
        exact stack_set_ne t _ (Ne.symm hj)
      · simp at h
  | .back, h, j, hj, _ | .dismiss, h, j, hj, _ => by
    simp only [tstep, changeCurrent] at h
    split at h
    · simp only [Option.some.injEq] at h; subst h
      exact stack_set_ne t _ (Ne.symm hj)
    · simp at h
  | .backToStart i, h, j, _, _ => by
    simp only [Tabs.stack, (backToStart_keeps h).1]

/-- 選んでいるタブをもう一度選ぶと、そのタブは最初の画面だけになる（積んだ画面もモーダルも閉じる）。 -/
theorem reselect_root {t t' : Tabs} (ht : TInv t) (h : select t t.selected = some t') :
    (t'.stack t.selected).entries.length = 1 := by
  simp only [select] at h
  have hi : 0 ≤ (t.selected : Int) ∧ (t.selected : Int).toNat < t.roots.length := by simp [ht.sel]
  rw [dif_pos hi] at h
  · split at h
    · obtain ⟨-, h2, -, -, -⟩ := returnToRoot_spec ht ht.sel "null"
      split at h
      · simp only [Option.some.injEq] at h; subst h; exact h2
      · simp at h
    · simp at *

/--
`root` でタブの最初の画面へ `navigate` すると、そのタブに移り、移る前のタブと移った先のタブは、どちらも最初の画面だけになる。
-/
theorem root_switches_tab {t t' : Tabs} (ht : TInv t) {r q : String} {k : Nat} (hk : tabIndex t r = some k)
    (h : tabNavigate t r q "root" = some t') :
    t'.selected = k ∧ (t'.stack k).entries.length = 1 ∧ (t'.stack t.selected).entries.length = 1 := by
  have hkl := tabIndex_lt ht hk
  obtain ⟨h1, h2, -, hsel1, hroots1⟩ := returnToRoot_spec ht ht.sel "null"
  have ht2 : TInv { (returnToRoot t t.selected "null").2 with selected := k } :=
    { len := h1.len, sel := by simp [hroots1, hkl], each := h1.each }
  obtain ⟨-, h4, h5, hsel3, -⟩ := returnToRoot_spec ht2 (by simpa [hroots1] using hkl) q
  simp only [tabNavigate, hk, if_true] at h
  split at h
  · simp only [Option.some.injEq] at h; subst h
    refine ⟨hsel3, h4, ?_⟩
    by_cases e : t.selected = k
    · simpa [e] using h4
    · rw [h5 _ e]; exact h2
  · simp at h

end JsonUINavModel
