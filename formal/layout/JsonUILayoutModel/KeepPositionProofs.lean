/-
  位置を保つ決まり（KeepPosition.lean）について証明すること。
  - 選ぶ項目は見えていて、前の描画の並びにあり、測った枠を使う（`top_eligible`）
  - 選ぶ項目は見えている中でいちばん上の項目から 0.5 pt 以内（`top_near_min`。回す順によらない `topGo_near` から）
  - 同じ行（0.5 pt 以内）に並ぶ項目なら、前の描画の並びの前を選ぶ（`top_same_row`、#807）
  - 前に項目を足したら、見ていた項目を書き留めた位置に戻す（`prepend_restores`）。後ろに足しただけなら戻さない（`append_keeps`）
  - 戻す `anchor` の縦の位置で `scrollTo` すると、項目の上端は書き留めた位置に来る（`anchorY_places`）
  - `scrollTo` が別の長さで合わせても、合わせ直した位置で書き留めた位置に来る（`corrected_places`）
-/
import JsonUILayoutModel.KeepPosition

namespace JsonUILayoutModel.Keep

/-- 候補は、並びにあって枠を測った項目。 -/
theorem mem_candidates (rows : List (Nat × Row)) (order : List Nat) (p : Nat × Row) :
    p ∈ candidates rows order ↔ p.1 ∈ order ∧ rows.lookup p.1 = some p.2 := by
  obtain ⟨id, r⟩ := p
  simp only [candidates, List.mem_filterMap, Option.map_eq_some_iff, Prod.mk.injEq]
  constructor
  · rintro ⟨a, ha, r', hl, rfl, rfl⟩
    exact ⟨ha, hl⟩
  · rintro ⟨ha, hl⟩
    exact ⟨id, ha, r, hl, rfl, rfl⟩

/-- 選んだものは、いま選んでいるものか、候補の中の見えている項目（`P` はそのどちらにも成り立つ性質）。 -/
theorem topGo_inv (P : Nat × Row → Prop) :
    ∀ (l : List (Nat × Row)) (best : Option (Nat × Row)) (b : Nat × Row),
      (∀ c, best = some c → P c) → (∀ p ∈ l, visible p.2 = true → P p) → topGo l best = some b → P b
  | [], best, b, hb, _, h => hb b h
  | (id, r) :: rest, best, b, hb, hl, h => by
    have hrest : ∀ p ∈ rest, visible p.2 = true → P p := fun p hp => hl p (List.mem_cons_of_mem _ hp)
    unfold topGo at h
    split at h
    · rename_i hv
      have hp : P (id, r) := hl (id, r) List.mem_cons_self hv
      split at h
      · exact topGo_inv P rest _ b (by intro c hc; cases hc; exact hp) hrest h
      · refine topGo_inv P rest _ b ?_ hrest h
        intro c hc
        split at hc
        · cases hc; exact hp
        · cases hc; exact hb _ rfl
    · exact topGo_inv P rest best b hb hrest h

/-- 選ぶ項目は見えていて、前の描画の並びにあり、その枠は測った枠。 -/
theorem top_eligible (rows : List (Nat × Row)) (order : List Nat) (b : Nat × Row)
    (h : top rows order = some b) : visible b.2 = true ∧ b.1 ∈ order ∧ rows.lookup b.1 = some b.2 := by
  refine topGo_inv (fun p => visible p.2 = true ∧ p.1 ∈ order ∧ rows.lookup p.1 = some p.2)
    (candidates rows order) none b (by intro c hc; cases hc) ?_ h
  intro p hp hv
  exact ⟨hv, (mem_candidates rows order p).1 hp⟩

/-- 回している間、選んでいるものは上へ動くだけ。 -/
theorem topGo_mono :
    ∀ (l : List (Nat × Row)) (c : Nat × Row),
      ∃ b, topGo l (some c) = some b ∧ b.2.minY ≤ c.2.minY
  | [], c => ⟨c, rfl, Int.le_refl _⟩
  | (id, r) :: rest, c => by
    unfold topGo
    split
    · try dsimp only
      split
      · rename_i hlt
        obtain ⟨b, hb, hle⟩ := topGo_mono rest (id, r)
        have h2 : half = 2 := rfl
        exact ⟨b, hb, by simp at hle hlt; omega⟩
      · exact topGo_mono rest c
    · exact topGo_mono rest c

/-- 見えている項目が候補にあれば、何かを選び、それはその項目から 0.5 pt 以内の上にある。 -/
theorem topGo_near :
    ∀ (l : List (Nat × Row)) (best : Option (Nat × Row)) (x : Nat × Row),
      x ∈ l → visible x.2 = true → ∃ b, topGo l best = some b ∧ b.2.minY ≤ x.2.minY + half
  | [], _, _, hx, _ => by simp at hx
  | (id, r) :: rest, best, x, hx, he => by
    rcases List.mem_cons.1 hx with rfl | hx
    · unfold topGo
      rw [if_pos he]
      cases best with
      | none =>
        obtain ⟨b, hb, hle⟩ := topGo_mono rest (id, r)
        exact ⟨b, hb, by simp [half] at hle ⊢; omega⟩
      | some c =>
        try dsimp only
        split
        · obtain ⟨b, hb, hle⟩ := topGo_mono rest (id, r)
          exact ⟨b, hb, by simp [half] at hle ⊢; omega⟩
        · rename_i hnot
          obtain ⟨b, hb, hle⟩ := topGo_mono rest c
          exact ⟨b, hb, by simp [half] at hle hnot ⊢; omega⟩
    · unfold topGo
      split
      · try dsimp only
        split
        · exact topGo_near rest _ x hx he
        · exact topGo_near rest _ x hx he
      · exact topGo_near rest best x hx he

/-- 並びの中に見えている測った項目 `x` があれば、必ず 1 つ選び、それは `x` と比べて 0.5 pt を超えて下にない。
  選ぶ位置は回す順によらずこの幅に収まる（候補 `l` がどんな並びでも成り立つ `topGo_near` から）。 -/
theorem top_near_min (rows : List (Nat × Row)) (order : List Nat) (x : Nat × Row)
    (hx : x.1 ∈ order) (hl : rows.lookup x.1 = some x.2) (hv : visible x.2 = true) :
    ∃ b, top rows order = some b ∧ visible b.2 = true ∧ b.1 ∈ order ∧ b.2.minY ≤ x.2.minY + half := by
  obtain ⟨b, hb, hle⟩ := topGo_near (candidates rows order) none x ((mem_candidates rows order x).2 ⟨hx, hl⟩) hv
  have he := top_eligible rows order b hb
  exact ⟨b, hb, he.1, he.2.1, hle⟩

/-- 選んでいる `c` より 0.5 pt を超えて上にある見えている項目が後ろに無ければ、`c` を保つ。 -/
theorem topGo_keeps :
    ∀ (l : List (Nat × Row)) (c : Nat × Row),
      (∀ p ∈ l, visible p.2 = true → c.2.minY - half ≤ p.2.minY) → topGo l (some c) = some c
  | [], _, _ => rfl
  | (id, r) :: rest, c, h => by
    have hrest : ∀ p ∈ rest, visible p.2 = true → c.2.minY - half ≤ p.2.minY :=
      fun p hp => h p (List.mem_cons_of_mem _ hp)
    unfold topGo
    split
    · rename_i hv
      have hle := h (id, r) List.mem_cons_self hv
      obtain ⟨cid, cr⟩ := c
      try dsimp only
      rw [if_neg (by simp at hle ⊢; omega)]
      exact topGo_keeps rest (cid, cr) hrest
    · exact topGo_keeps rest c hrest

/-- 同じ行なら並びの前を選ぶ（#807）。候補を並びの順に見て、見えている最初の項目 `x` より 0.5 pt を超えて上にある
  見えている項目が後ろに無ければ（グリッドの同じ行に並ぶ項目など）、`x` を選ぶ。Compose の Lazy の並びが覚える
  見えている先頭の要素（並びのいちばん前）と同じになる。 -/
theorem topGo_same_row (pre post : List (Nat × Row)) (x : Nat × Row)
    (hpre : ∀ p ∈ pre, visible p.2 = false) (hx : visible x.2 = true)
    (hpost : ∀ p ∈ post, visible p.2 = true → x.2.minY - half ≤ p.2.minY) :
    topGo (pre ++ x :: post) none = some x := by
  induction pre with
  | nil =>
    obtain ⟨id, r⟩ := x
    simp only [List.nil_append]
    unfold topGo
    rw [if_pos hx]
    exact topGo_keeps post (id, r) hpost
  | cons p ps ih =>
    obtain ⟨id, r⟩ := p
    have hp : visible r = false := hpre (id, r) List.mem_cons_self
    simp only [List.cons_append]
    unfold topGo
    rw [if_neg (by simp [hp])]
    exact ih (fun q hq => hpre q (List.mem_cons_of_mem _ hq))

theorem top_same_row (rows : List (Nat × Row)) (order : List Nat) (pre post : List (Nat × Row)) (x : Nat × Row)
    (hc : candidates rows order = pre ++ x :: post) (hpre : ∀ p ∈ pre, visible p.2 = false)
    (hx : visible x.2 = true) (hpost : ∀ p ∈ post, visible p.2 = true → x.2.minY - half ≤ p.2.minY) :
    top rows order = some x := by
  unfold top
  rw [hc]
  exact topGo_same_row pre post x hpre hx hpost

/-! ## 並びが変わったとき -/

theorem idxOf?_prepend (l a : List Nat) (x : Nat) (h : x ∉ a) :
    (a ++ l).idxOf? x = (l.idxOf? x).map (· + a.length) := by
  induction a with
  | nil => simp
  | cons y ys ih =>
    simp_all [List.idxOf?_cons]
    have : y ≠ x := fun e => h.1 e.symm
    simp [this, Function.comp_def, Nat.add_assoc]

theorem idxOf?_append (l a : List Nat) (x : Nat) (h : x ∈ l) :
    (l ++ a).idxOf? x = l.idxOf? x := by
  induction l with
  | nil => simp at h
  | cons y ys ih =>
    by_cases hy : y = x
    · simp [List.idxOf?_cons, hy]
    · have : x ∈ ys := by
        simp at h; rcases h with h | h
        · exact absurd h.symm hy
        · exact h
      simp [List.idxOf?_cons, hy, ih this]

theorem idxOf?_isSome (l : List Nat) (x : Nat) (h : x ∈ l) : ∃ i, l.idxOf? x = some i := by
  induction l with
  | nil => simp at h
  | cons y ys ih =>
    by_cases hy : y = x
    · exact ⟨0, by simp [List.idxOf?_cons, hy]⟩
    · have : x ∈ ys := by
        simp at h; rcases h with h | h
        · exact absurd h.symm hy
        · exact h
      obtain ⟨i, hi⟩ := ih this
      exact ⟨i + 1, by simp [List.idxOf?_cons, hy, hi]⟩

/-- 前に項目を足した（`added` は空でなく、前の並びと重ならない）。並べ直す前に見えている先頭の項目 `t` を書き留めていれば、
  並びが変わったとき、その項目を書き留めた位置に戻す。 -/
theorem prepend_restores (s : State) (added : List Nat) (t : Nat × Row)
    (hp : s.pending = none) (hne : added ≠ []) (hdis : ∀ x ∈ added, x ∉ s.ids)
    (ht : top s.rows s.ids = some t) :
    (entries (willDraw s (added ++ s.ids)) (added ++ s.ids)).1 =
      some { id := t.1, anchorY := anchorY t.2.minY t.2.height s.frame, minY := t.2.minY } := by
  have hmem : t.1 ∈ s.ids := (top_eligible _ _ t ht).2.1
  have hnot : t.1 ∉ added := fun h => hdis _ h hmem
  obtain ⟨i, hi⟩ := idxOf?_isSome s.ids t.1 hmem
  have hneq : (added ++ s.ids == s.ids) = false := by
    cases added with
    | nil => exact absurd rfl hne
    | cons y ys =>
      simp only [beq_eq_false_iff_ne, ne_eq]
      intro h
      have := congrArg List.length h
      simp at this
      omega
  obtain ⟨id, r⟩ := t
  simp only [willDraw, hneq, hp, Option.map_none, Option.getD_none, Bool.or_false, Bool.false_eq_true,
    if_false, ht, Option.map_some]
  simp only [entries, restoreFor, beq_self_eq_true, if_true, idxOf?_prepend s.ids added id hnot, hi, Option.map_some]
  have : (i == i + added.length) = false := by
    cases added with
    | nil => exact absurd rfl hne
    | cons y ys => simp
  simp [this]

/-- 後ろに足しただけ（見えている先頭の項目は前の並びにある）なら、戻さない。 -/
theorem append_keeps (s : State) (added : List Nat) (hp : s.pending = none) :
    (entries (willDraw s (s.ids ++ added)) (s.ids ++ added)).1 = none := by
  unfold willDraw
  split
  · -- 並びが同じ（足したものが空）
    simp only [entries, restoreFor, hp]
    split
    · rfl
    · rename_i id r hc
      have hmem : id ∈ s.ids := (top_eligible _ _ (id, r) hc).2.1
      obtain ⟨i, hi⟩ := idxOf?_isSome s.ids id hmem
      simp [idxOf?_append s.ids added id hmem, hi]
  · cases ht : top s.rows s.ids with
    | none => simp [entries, restoreFor, ht]
    | some t =>
      obtain ⟨id, r⟩ := t
      have hmem : id ∈ s.ids := (top_eligible _ _ (id, r) ht).2.1
      obtain ⟨i, hi⟩ := idxOf?_isSome s.ids id hmem
      simp [entries, restoreFor, idxOf?_append s.ids added id hmem, hi]

/-- 初めの並びを受け取る前は、どの項目も `onStartReached` に伝える（開いたときの先頭は読む）。 -/
theorem holds_initial (s : State) (id : Nat) (h : s.ids = []) : holds s id = false := by
  simp [holds, h]

theorem entries_ids (s : State) (next : List Nat) : (entries s next).2.ids = next := rfl

/-- 並びを受け取った後、その並びの項目は伝える。 -/
theorem holds_after_entries (s : State) (next : List Nat) (id : Nat) (h : id ∈ next) :
    holds (entries s next).2 id = false := by
  simp [holds, entries_ids, h]

/-! ## `scrollTo` で戻した位置 -/

private theorem add_sub_cancel' (m t : Rat) : t + (m - t) = m := by
  rw [Rat.sub_eq_add_neg, Rat.add_comm m, ← Rat.add_assoc, Rat.add_neg_cancel, Rat.zero_add]

/-- `anchorY` で `scrollTo` すると（測った枠の内側の長さで合わせるなら）、項目の上端は `minY` に来る。 -/
theorem anchorY_places (minY height : Int) (f : Frame) (hf : f.height > 0)
    (hs : (span f height).natAbs > half.natAbs) :
    placedAt f (span f height) (anchorY minY height f) = minY := by
  have hne : ((span f height : Int) : Rat) ≠ 0 := by
    intro h
    have : span f height = 0 := by exact_mod_cast h
    simp [this, half] at hs
  simp only [placedAt, anchorY, hf, decide_true, hs, Bool.and_self, if_true]
  rw [Rat.div_mul_cancel hne, Rat.intCast_sub, add_sub_cancel']

/-- `scrollTo` が測った枠と違う長さ `s'` で合わせ、`placed` に置いた。合わせ直す位置で同じ長さの `scrollTo` をすると、
  項目の上端は書き留めた位置に来る。 -/
theorem corrected_places (r : Restore) (f : Frame) (s' : Rat) (y : Rat) (hs' : s' ≠ 0)
    (h : corrected r (placedAt f s' r.anchorY) f = some y) :
    placedAt f s' y = r.minY := by
  unfold corrected at h
  dsimp only at h
  split at h
  · cases h
  · rename_i hc
    have ha : r.anchorY ≠ 0 := fun e => hc (Or.inr e)
    have hspan : (placedAt f s' r.anchorY - (f.top : Rat)) / r.anchorY = s' := by
      simp only [placedAt]
      rw [Rat.add_comm, Rat.add_sub_cancel, Rat.mul_comm, Rat.mul_div_cancel ha]
    simp only [hspan] at h
    split at h
    · cases h
    · cases h
      simp only [placedAt]
      rw [Rat.div_mul_cancel hs', Rat.intCast_sub, add_sub_cancel']

end JsonUILayoutModel.Keep
