import JsonUINavModel.Stack

/-!
画面の履歴の性質の証明。
-/
namespace JsonUINavModel

/-- 履歴がいつも満たすこと。 -/
structure Inv (s : St) : Prop where
  ne : s.entries ≠ []
  root : ∀ e, s.entries.head? = some e → e.modal = false
  inc : s.entries.Pairwise (fun a b => a.id < b.id)
  lt : ∀ e ∈ s.entries, e.id < s.next
  cap : s.entries.length ≤ maxEntries
  adj : ∀ r ∈ s.reqs, ∃ k, (s.entries[k + 1]?).map (·.id) = some r.id ∧ (s.entries[k]?).map (·.id) = some r.opener
  lost : ∀ i ∈ s.lost, i ∈ s.ids
  pend : ∀ d, s.pending = some d → d.entry ∈ s.ids

theorem init_inv (root : String) : Inv (St.init root) where
  ne := by simp [St.init]
  root := by simp [St.init]
  inc := by simp [St.init]
  lt := by simp [St.init]
  cap := by simp [St.init, maxEntries]
  adj := by simp [St.init]
  lost := by simp [St.init]
  pend := by simp [St.init]

/-! ## 補題 -/

theorem uniq {l : List Entry} (h : l.Pairwise (fun a b => a.id < b.id)) {a b : Nat} {x y : Entry}
    (ha : l[a]? = some x) (hb : l[b]? = some y) (hxy : x.id = y.id) : a = b := by
  rcases List.getElem?_eq_some_iff.mp ha with ⟨ha', rfl⟩
  rcases List.getElem?_eq_some_iff.mp hb with ⟨hb', rfl⟩
  rcases Nat.lt_trichotomy a b with hab | hab | hab
  · have := List.pairwise_iff_getElem.mp h a b ha' hb' hab; omega
  · exact hab
  · have := List.pairwise_iff_getElem.mp h b a hb' ha' hab; omega

theorem idxOf_spec : ∀ (l : List Entry) i k, idxOf l i = some k → (l[k]?).map (·.id) = some i
  | [], _, _, h => by simp [idxOf] at h
  | e :: r, i, k, h => by
    simp only [idxOf] at h
    split at h
    · simp at h; subst h; simp [*]
    · simp only [Option.map_eq_some_iff] at h
      obtain ⟨j, hj, rfl⟩ := h
      simpa using idxOf_spec r i j hj

theorem idxOf_none : ∀ (l : List Entry) i, idxOf l i = none → i ∉ l.map (·.id)
  | [], _, _ => by simp
  | e :: r, i, h => by
    simp only [idxOf] at h
    split at h
    · simp at h
    · rename_i hne
      simp only [Option.map_eq_none_iff] at h
      have := idxOf_none r i h
      simp only [List.map_cons, List.mem_cons, not_or]
      exact ⟨fun e' => hne e'.symm, this⟩

theorem mem_ids_iff {l : List Entry} {i : Nat} : i ∈ l.map (·.id) ↔ ∃ (j : Nat) (e : Entry), l[j]? = some e ∧ e.id = i := by
  constructor
  · intro h
    obtain ⟨e, he, rfl⟩ := List.mem_map.mp h
    obtain ⟨j, hj⟩ := List.mem_iff_getElem?.mp he
    exact ⟨j, e, hj, rfl⟩
  · rintro ⟨j, e, hj, rfl⟩
    exact List.mem_map.mpr ⟨e, List.mem_of_getElem? hj, rfl⟩

theorem foldl_max_ge : ∀ (l : List Nat) (a : Nat), a ≤ l.foldl max a ∧ ∀ x ∈ l, x ≤ l.foldl max a
  | [], a => by simp
  | x :: r, a => by
    obtain ⟨h1, h2⟩ := foldl_max_ge r (max a x)
    refine ⟨by simp only [List.foldl_cons]; omega, ?_⟩
    intro y hy
    simp only [List.mem_cons] at hy
    rcases hy with rfl | hy
    · simp only [List.foldl_cons]; omega
    · exact h2 y hy

/-- 並びを前から `n` 個（1 個以上）に縮めて捨てるものを捨てても、いつも満たすことは崩れない。 -/
theorem prune_take {s : St} (hs : Inv s) (n : Nat) (hn : 1 ≤ n) (p : Option Pending) :
    Inv (prune { s with entries := s.entries.take n, pending := p }) where
  ne := by
    have := hs.ne
    simp only [prune, ne_eq, List.take_eq_nil_iff, not_or]
    exact ⟨by omega, this⟩
  root := by
    intro e he
    apply hs.root e
    simp only [prune] at he
    cases n with
    | zero => omega
    | succ n => cases h : s.entries with
      | nil => simp [h] at he
      | cons x r => simp [h] at he ⊢; exact he
  inc := by simpa [prune] using hs.inc.sublist (List.take_sublist n s.entries)
  lt := by
    intro e he
    simp only [prune] at he
    exact hs.lt e (List.mem_of_mem_take he)
  cap := by simp only [prune, List.length_take]; have := hs.cap; omega
  adj := by
    intro r hr
    simp only [prune, List.mem_filter, List.contains_iff_mem, St.ids] at hr
    obtain ⟨hr, hmem⟩ := hr
    obtain ⟨k, hk1, hk0⟩ := hs.adj r hr
    obtain ⟨j, e, hj, hej⟩ := mem_ids_iff.mp hmem
    rw [List.getElem?_take] at hj
    split at hj
    · rename_i hjn
      obtain ⟨x, hx, hxid⟩ := Option.map_eq_some_iff.mp hk1
      have := uniq hs.inc hj hx (hej.trans hxid.symm)
      subst this
      refine ⟨k, ?_, ?_⟩
      · simp only [prune, List.getElem?_take, if_pos hjn, hk1]
      · simp only [prune, List.getElem?_take, if_pos (by omega : k < n), hk0]
    · simp at hj
  lost := by
    intro i hi
    simp only [prune, List.mem_filter, List.contains_iff_mem] at hi
    exact hi.2
  pend := by
    intro d hd
    simp only [prune, Option.filter_eq_some_iff, List.contains_iff_mem] at hd
    exact hd.2

theorem append_inv {s s' : St} {r q : String} {m sh : Bool} (hs : Inv s) (h : append s r q m sh = some s') :
    Inv s' := by
  simp only [append] at h
  split at h
  · rename_i hlen
    simp only [Option.some.injEq] at h
    subst h
    exact {
      ne := by simp
      root := by
        intro e he
        apply hs.root e
        cases hq : s.entries with
        | nil => exact absurd hq hs.ne
        | cons x t => simp [hq] at he ⊢; exact he
      inc := by
        refine List.pairwise_append.mpr ⟨hs.inc, by simp, ?_⟩
        intro a ha b hb
        simp at hb; subst hb
        exact hs.lt a ha
      lt := by
        intro e he
        simp only [List.mem_append, List.mem_singleton] at he
        rcases he with he | rfl
        · have := hs.lt e he; simp; omega
        · simp
      cap := by simp [maxEntries] at hlen ⊢; omega
      adj := by
        intro q hq
        obtain ⟨k, hk1, hk0⟩ := hs.adj q hq
        refine ⟨k, ?_, ?_⟩
        · obtain ⟨x, hx, _⟩ := Option.map_eq_some_iff.mp hk1
          rw [List.getElem?_append_left (List.getElem?_eq_some_iff.mp hx).1]; exact hk1
        · obtain ⟨x, hx, _⟩ := Option.map_eq_some_iff.mp hk0
          rw [List.getElem?_append_left (List.getElem?_eq_some_iff.mp hx).1]; exact hk0
      lost := by
        intro i hi
        have := hs.lost i hi
        simp only [St.ids, List.map_append, List.mem_append] at this ⊢
        exact Or.inl this
      pend := by
        intro d hd
        have := hs.pend d hd
        simp only [St.ids, List.map_append, List.mem_append] at this ⊢
        exact Or.inl this }
  · simp at h

theorem reset_inv {s : St} (hs : Inv s) (r q : String) : Inv (reset s r q) where
  ne := by simp [reset, prune]
  root := by simp [reset, prune]
  inc := by simp [reset, prune]
  lt := by simp [reset, prune]
  cap := by simp [reset, prune, maxEntries]
  adj := by
    intro q hq
    simp only [reset, prune, List.mem_filter, List.contains_iff_mem, St.ids, List.map_cons,
      List.map_nil, List.mem_singleton] at hq
    obtain ⟨hq, he⟩ := hq
    obtain ⟨k, hk1, _⟩ := hs.adj q hq
    obtain ⟨x, hx, hxid⟩ := Option.map_eq_some_iff.mp hk1
    have := hs.lt x (List.mem_of_getElem? hx)
    omega
  lost := by
    intro i hi
    simp only [reset, prune, List.mem_filter, List.contains_iff_mem] at hi
    exact hi.2
  pend := by
    intro d hd
    simp only [reset, prune, Option.filter_eq_some_iff, List.contains_iff_mem] at hd
    exact hd.2

theorem topId_last {s : St} (hs : Inv s) :
    (s.entries[s.entries.length - 1]?).map (·.id) = some s.topId := by
  simp only [St.topId]
  cases h : s.entries.getLast? with
  | none => simp [List.getLast?_eq_none_iff] at h; exact absurd h hs.ne
  | some e =>
    rw [List.getLast?_eq_getElem?] at h
    simp [h]

/-- `root` でない開き方は、どれも末尾に 1 つ足す。 -/
theorem openScreen_append {s s' : St} {r q p : String} (hp : ¬ p = "root") (h : openScreen s r q p = some s') :
    ∃ m sh, append s r q m sh = some s' := by
  by_cases h1 : p = "modal"
  · subst h1; exact ⟨_, _, by simpa [openScreen] using h⟩
  by_cases h2 : p = "sheet"
  · subst h2; exact ⟨_, _, by simpa [openScreen] using h⟩
  exact ⟨_, _, by simpa [openScreen, h1, h2, hp] using h⟩

theorem openScreen_inv {s s' : St} {r q p : String} (hs : Inv s) (h : openScreen s r q p = some s') : Inv s' := by
  by_cases hp : p = "root"
  · subst hp; simp [openScreen] at h; subst h; exact reset_inv hs r q
  · obtain ⟨m, sh, ha⟩ := openScreen_append hp h
    exact append_inv hs ha

/-- `onResult` 付きの `navigate` で開いた画面は、並びの末尾に足した 1 つで、その下は送った画面。 -/
theorem openScreen_top {s s' : St} {r q p : String} (hp : ¬ p = "root") (hs : Inv s) (h : openScreen s r q p = some s') :
    s'.entries.length = s.entries.length + 1 ∧
    (s'.entries[s.entries.length]?).map (·.id) = some s'.topId ∧
    (s'.entries[s.entries.length - 1]?).map (·.id) = some s.topId ∧
    s'.reqs = s.reqs ∧ s'.lost = s.lost ∧ s'.pending = s.pending := by
  obtain ⟨m, sh, ha⟩ := openScreen_append hp h
  · simp only [append] at ha
    split at ha
    · simp only [Option.some.injEq] at ha
      subst ha
      have hl := topId_last hs
      have hne : 0 < s.entries.length := List.length_pos_iff.mpr hs.ne
      refine ⟨by simp, ?_, ?_, rfl, rfl, rfl⟩
      · simp [St.topId]
      · rw [List.getElem?_append_left (by omega)]; exact hl
    · simp at ha

theorem navigate_inv {s s' : St} {r q p : String} {n : Nat} {f : Option Nat} (hs : Inv s)
    (h : navigate s r q p n f = some s') : Inv s' := by
  simp only [navigate] at h
  split at h
  · exact openScreen_inv hs h
  · rename_i hc
    split at h
    · simp at h
    · rename_i s₁ h₁
      simp only [Option.some.injEq] at h
      subst h
      have h1 := openScreen_inv hs h₁
      have hp : ¬ p = "root" := fun e => hc (Or.inl e)
      obtain ⟨hl, ht, hb, -, -, -⟩ := openScreen_top hp hs h₁
      exact {
        ne := h1.ne, root := h1.root, inc := h1.inc, lt := h1.lt, cap := h1.cap
        adj := by
          intro q hq
          simp only [List.mem_cons] at hq
          rcases hq with rfl | hq
          · refine ⟨s.entries.length - 1, ?_, hb⟩
            have hne : 0 < s.entries.length := List.length_pos_iff.mpr hs.ne
            rw [show s.entries.length - 1 + 1 = s.entries.length by omega]; exact ht
          · exact h1.adj q hq
        lost := h1.lost, pend := h1.pend }

theorem close_inv {s s' : St} {i : Nat} {v : Option String} (hs : Inv s) (h : close s i v = some s') : Inv s' := by
  simp only [close] at h
  split at h
  · simp at h
  · simp at h
  · simp only [Option.some.injEq] at h
    subst h
    exact prune_take hs _ (by omega) _

theorem back_inv {s s' : St} {v : Option String} (hs : Inv s) (h : back s v = some s') : Inv s' :=
  close_inv hs h

theorem lastModal_spec : ∀ (l : List Entry) i, lastModal l = some i → ∃ e, l[i]? = some e ∧ e.modal = true
  | [], _, h => by simp [lastModal] at h
  | e :: r, i, h => by
    simp only [lastModal] at h
    split at h
    · rename_i j hj
      simp at h; subst h
      simpa using lastModal_spec r j hj
    · split at h
      · simp at h; subst h; exact ⟨e, rfl, by assumption⟩
      · simp at h

theorem dismiss_inv {s s' : St} (hs : Inv s) (h : dismiss s = some s') : Inv s' := by
  simp only [dismiss] at h
  split at h
  · simp at h
  · rename_i i hi
    simp only [Option.some.injEq] at h
    subst h
    obtain ⟨e, he, hm⟩ := lastModal_spec _ _ hi
    have : i ≠ 0 := by
      rintro rfl
      have := hs.root e (by simpa [List.head?_eq_getElem?] using he)
      simp_all
    exact prune_take hs _ (by omega) _

theorem popTo_inv {s s' : St} {i : Nat} (hs : Inv s) (h : popTo s i = some s') : Inv s' := by
  simp only [popTo] at h
  split at h
  · simp at h
  · split at h
    · simp only [Option.some.injEq] at h
      subst h
      exact prune_take hs _ (by omega) _
    · simp at h

theorem take_inv {s s' : St} {i : Nat} (hs : Inv s) (h : take s i = some s') : Inv s' := by
  simp only [take] at h
  split at h
  · split at h
    · simp only [Option.some.injEq] at h
      subst h
      exact { hs with pend := by simp }
    · simp at h
  · simp at h

theorem restore_inv {s : St} (hs : Inv s) : Inv (restore s) where
  ne := hs.ne
  root := hs.root
  inc := hs.inc
  lt := by
    intro e he
    have := (foldl_max_ge s.ids 0).2 e.id (List.mem_map.mpr ⟨e, he, rfl⟩)
    simp only [restore]; omega
  cap := hs.cap
  adj := by simp [restore]
  lost := by
    intro i hi
    simp only [restore, List.mem_filter, List.contains_iff_mem] at hi
    exact List.map_subset _ (List.drop_subset 1 s.entries) hi.2
  pend := by simp [restore]

/-- どの出来事を当てても、いつも満たすことは崩れない。 -/
theorem step_inv {s s' : St} (hs : Inv s) : ∀ ev, step s ev = some s' → Inv s'
  | .push _ _, h | .present _ _, h | .sheet _ _, h => append_inv hs h
  | .reset r q, h => by simp [step] at h; subst h; exact reset_inv hs r q
  | .nav _ _ _, h => openScreen_inv hs h
  | .back, h | .backR _, h => back_inv hs h
  | .dismiss, h => dismiss_inv hs h
  | .popTo _, h => popTo_inv hs h
  | .openR _ _ _ _, h => navigate_inv hs h
  | .close _ _, h => close_inv hs h
  | .take _, h => take_inv hs h
  | .restore, h => by simp [step] at h; subst h; exact restore_inv hs

/-! ## 結果の受け渡し -/

/--
結果を待つ画面を `back`（や ×）で値つきで閉じると、受け取るのは、その画面を `navigate` で開いた画面
（開いたときにいちばん上だった画面）。実装は「並びのすぐ下の画面」に置くが、それがいつも開いた側。
-/
theorem deliver_to_opener {s s' : St} {i : Nat} {v : String} {r : Req} (hs : Inv s)
    (hr : r ∈ s.reqs) (hri : r.id = i) (hfind : s.reqs.find? (·.id = i) = some r)
    (h : close s i (some v) = some s') : s'.pending = some ⟨r.opener, v, r.len⟩ := by
  simp only [close] at h
  split at h
  · simp at h
  · simp at h
  · rename_i k hk
    simp only [hfind, Option.some.injEq] at h
    subst h
    have hspec := idxOf_spec _ _ _ hk
    obtain ⟨k0, hk1, hk0⟩ := hs.adj r hr
    obtain ⟨x, hx, hxid⟩ := Option.map_eq_some_iff.mp hspec
    obtain ⟨y, hy, hyid⟩ := Option.map_eq_some_iff.mp hk1
    have : k0 + 1 = k + 1 := uniq (a := k0 + 1) (b := k + 1) hs.inc hy hx (by rw [hyid, hxid, hri])
    have hk' : k0 = k := by omega
    subst hk'
    obtain ⟨z, hz, hzid⟩ := Option.map_eq_some_iff.mp hk0
    simp only [prune, hz, Option.map_some, Option.getD_some, hzid, Option.filter_eq_some_iff,
      List.contains_iff_mem, St.ids, true_and]
    have hz' : (s.entries.take (k0 + 1))[k0]? = some z := by simp [hz]
    exact List.mem_map.mpr ⟨z, List.mem_of_getElem? hz', hzid⟩

/-- `onResult` 付きで（`root` でなく、いちばん上の画面から）開けたら、開いた画面は今の画面からの結果を待つ。 -/
theorem navigate_awaits {s s' : St} {r q p : String} {n : Nat} {f : Option Nat}
    (hp : ¬ p = "root") (hn : n ≠ 0) (hf : f.all (· = s.topId) = true)
    (h : navigate s r q p n f = some s') : ⟨s'.topId, s.topId, n⟩ ∈ s'.reqs := by
  simp only [navigate] at h
  split at h
  · rename_i hc
    rcases hc with hc | hc | hc
    · exact absurd hc hp
    · exact absurd hc hn
    · simp [hf] at hc
  · split at h
    · simp at h
    · simp only [Option.some.injEq] at h
      subst h
      simp [St.topId]

/-- 受け取った結果は消え、もう一度は受け取れない（`onResult` は 1 回だけ走る）。 -/
theorem take_once {s s' : St} {i j : Nat} (h : take s i = some s') : take s' j = none := by
  simp only [take] at h
  split at h
  · split at h
    · simp only [Option.some.injEq] at h; subst h; simp [take]
    · simp at h
  · simp at h

/-- 受け取るのは、結果を置いた画面だけ。 -/
theorem take_only_entry {s s' : St} {i : Nat} (h : take s i = some s') : ∃ d, s.pending = some d ∧ d.entry = i := by
  simp only [take] at h
  split at h
  · rename_i d hd
    split at h
    · exact ⟨d, hd, by assumption⟩
    · simp at h
  · simp at h

/-! ## 並びの形 -/

/-- `root` で入れ替える以外は、最初の画面は消えない（戻る・閉じる・払うで最初の画面まで閉じない）。 -/
theorem first_kept {s s' : St} (hs : Inv s) : ∀ ev, (∀ r q, ev ≠ .reset r q) → (∀ r q, ev ≠ .nav r q "root") →
    (∀ r n f, ev ≠ .openR r "root" n f) → step s ev = some s' → s'.entries.head? = s.entries.head? := by
  have happ : ∀ {s₁ : St} {r q m sh}, append s r q m sh = some s₁ → s₁.entries.head? = s.entries.head? := by
    intro s₁ r q m sh h
    simp only [append] at h
    split at h
    · simp only [Option.some.injEq] at h; subst h
      cases hq : s.entries with
      | nil => exact absurd hq hs.ne
      | cons x t => simp
    · simp at h
  have htake : ∀ n p, 1 ≤ n → (prune { s with entries := s.entries.take n, pending := p }).entries.head? = s.entries.head? := by
    intro n p hn
    simp only [prune]
    cases n with
    | zero => omega
    | succ n => cases hq : s.entries with
      | nil => simp
      | cons x t => simp
  have hopen : ∀ {s₁ : St} {r q p}, ¬ p = "root" → openScreen s r q p = some s₁ → s₁.entries.head? = s.entries.head? := by
    intro s₁ r q p hp h
    obtain ⟨m, sh, ha⟩ := openScreen_append hp h
    exact happ ha
  intro ev h1 h2 h3 h
  cases ev with
  | push _ _ | present _ _ | sheet _ _ => exact happ h
  | reset r q => exact absurd rfl (h1 r q)
  | nav r q p =>
    exact hopen (fun e => h2 r q (by rw [e])) h
  | back | backR _ | close _ _ =>
    simp only [step, back, close] at h
    split at h
    · simp at h
    · simp at h
    · simp only [Option.some.injEq] at h; subst h; exact htake _ _ (by omega)
  | dismiss =>
    simp only [step, dismiss] at h
    split at h
    · simp at h
    · rename_i i hi
      simp only [Option.some.injEq] at h; subst h
      obtain ⟨e, he, hm⟩ := lastModal_spec _ _ hi
      have : i ≠ 0 := by
        rintro rfl
        have := hs.root e (by simpa [List.head?_eq_getElem?] using he)
        simp_all
      exact htake _ _ (by omega)
  | popTo _ =>
    simp only [step, popTo] at h
    split at h
    · simp at h
    · split at h
      · simp only [Option.some.injEq] at h; subst h; exact htake _ _ (by omega)
      · simp at h
  | openR r p n f =>
    have hp : ¬ p = "root" := fun e => h3 r n f (by rw [e])
    simp only [step, navigate] at h
    split at h
    · exact hopen hp h
    · split at h
      · simp at h
      · rename_i s₁ h₁
        simp only [Option.some.injEq] at h; subst h
        show s₁.entries.head? = _
        exact hopen hp h₁
  | take _ =>
    simp only [step, take] at h
    split at h
    · split at h
      · simp only [Option.some.injEq] at h; subst h; rfl
      · simp at h
    · simp at h
  | restore => simp [step] at h; subst h; rfl

/-- 新しく開いた画面の番号は、並びのどの画面とも違う（同じ `route` を 2 回積んでも状態の入れ物を分けられる）。 -/
theorem append_fresh {s s' : St} {r q : String} {m sh : Bool} (hs : Inv s) (h : append s r q m sh = some s') :
    s.next ∉ s.ids ∧ s'.topId = s.next := by
  simp only [append] at h
  split at h
  · simp only [Option.some.injEq] at h; subst h
    refine ⟨fun hm => ?_, by simp [St.topId]⟩
    obtain ⟨e, he, hid⟩ := List.mem_map.mp hm
    have := hs.lt e he; omega
  · simp at h

/-- 画面は 100 枚まで。100 枚あれば開かない（`onAppear` で開き続けても止まる）。 -/
theorem append_full {s : St} {r q : String} {m sh : Bool} (h : s.entries.length = maxEntries) :
    append s r q m sh = none := by
  simp [append, h]

/-- 最初の画面だけなら、`back` は何もしない（アプリが画面を閉じる・アプリを抜けるを決める）。 -/
theorem back_root {s : St} {v : Option String} (h1 : s.entries.length = 1) : back s v = none := by
  match hq : s.entries, h1 with
  | [e], _ =>
    simp [back, close, St.topId, hq, idxOf]

end JsonUINavModel
