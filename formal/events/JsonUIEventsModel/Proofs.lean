/-
  連打の扱い（Gate.lean）について証明すること。
  - レンダラが指示どおりに動けば、同じイベントの実行が 2 つ同時に走ることはない（`at_most_one_running`）
  - 実行の番号は 1 から増える一方（`start_is_fresh`）
  - `drop` は取り消さない（`drop_never_cancels`）
  - `debounceMs` があるとき、イベントが来ただけでは始めない（`debounce_trigger_only_schedules`）
  - 期限前の `tick` は同じ期限をもう一度予約し、待っているイベントを失わない（`early_tick_keeps_deadline`）
  - 今の実行でない番号の `finished` は何も変えない（`finished_other_keeps`）
-/
import JsonUIEventsModel.Gate

namespace JsonUIEventsModel

/-- 走っている実行は、ゲートが今の実行として覚えている 1 つだけ。 -/
def Inv (g : Gate) (live : List Nat) : Prop := ∀ x ∈ live, g.running = some x

theorem applyEffects_cons_start (live : List Nat) (id : Nat) (es : List Effect) :
    applyEffects live (.start id :: es) = applyEffects (id :: live) es := rfl

theorem fire_inv (g : Gate) (live : List Nat) (h : Inv g live) :
    Inv (fire g).1 (applyEffects live (fire g).2) := by
  unfold fire
  cases hr : g.running with
  | none =>
    simp only [applyEffects]
    intro x hx
    simp at hx
    rcases hx with rfl | hx
    · rfl
    · have := h x hx; rw [hr] at this; cases this
  | some cur =>
    cases hc : g.concurrency with
    | drop => simp only [applyEffects]; intro x hx; have := h x hx; simpa [hr] using this
    | replace =>
      simp only [applyEffects]
      intro x hx
      simp at hx
      rcases hx with rfl | ⟨hx, hne⟩
      · rfl
      · have := h x hx; rw [hr] at this; cases this; exact absurd rfl hne

/-- レンダラが指示どおりに実行を始め・取り消し、終わったら `finished` を渡すなら、走っている実行はいつも高々 1 つで、
  それはゲートの今の実行。`replace` で前の実行を取り消し忘れることも、`drop` で 2 つ目を始めることもない。 -/
theorem at_most_one_running (g : Gate) (live : List Nat) (e : Event) (h : Inv g live) :
    Inv (step g e).1 (applyEffects (applyEvent live e) (step g e).2) := by
  cases e with
  | trigger now =>
    simp only [step, applyEvent]
    split
    · simp only [applyEffects]; intro x hx; exact h x hx
    · exact fire_inv _ live h
  | tick now =>
    simp only [step, applyEvent]
    split
    · simp only [applyEffects]; intro x hx; exact h x hx
    · split
      · exact fire_inv _ live h
      · simp only [applyEffects]; intro x hx; exact h x hx
  | finished id =>
    simp only [step, applyEvent, applyEffects]
    intro x hx
    simp at hx
    obtain ⟨hx, hne⟩ := hx
    have := h x hx
    split
    · rename_i heq; rw [heq] at this; cases this; exact absurd rfl hne
    · exact this

theorem at_most_one (g : Gate) (live : List Nat) (h : Inv g live) : ∀ x ∈ live, ∀ y ∈ live, x = y := by
  intro x hx y hy
  have := h x hx; rw [h y hy] at this; cases this; rfl

/-- 始める実行の番号は、それまでのどの番号より大きい（`lastID + 1`）。 -/
theorem start_is_fresh (g : Gate) (e : Event) (id : Nat) (h : Effect.start id ∈ (step g e).2) :
    id = g.lastID + 1 ∧ (step g e).1.lastID = id := by
  cases e with
  | trigger now =>
    simp only [step] at h ⊢
    split at h
    · simp at h
    · rename_i hd
      simp only [hd, if_false]
      unfold fire at h ⊢
      split at h <;> (try split at h) <;> simp_all
  | tick now =>
    simp only [step] at h ⊢
    split at h
    · simp at h
    · rename_i d hd
      simp only [hd]
      split at h
      · rename_i hle
        simp only [hle, if_true]
        unfold fire at h ⊢
        split at h <;> (try split at h) <;> simp_all
      · simp at h
  | finished i => simp [step] at h

theorem fire_drop_no_cancel (g : Gate) (hc : g.concurrency = .drop) (id : Nat) :
    Effect.cancel id ∉ (fire g).2 := by
  unfold fire
  split
  · rw [hc]; simp
  · simp

/-- `drop`（既定）は、どの入力でも実行を取り消さない。 -/
theorem drop_never_cancels (g : Gate) (hc : g.concurrency = .drop) (e : Event) (id : Nat) :
    Effect.cancel id ∉ (step g e).2 := by
  cases e with
  | trigger now =>
    simp only [step]
    split
    · simp
    · exact fire_drop_no_cancel _ (by simpa using hc) id
  | tick now =>
    simp only [step]
    split
    · simp
    · split
      · exact fire_drop_no_cancel _ (by simpa using hc) id
      · simp
  | finished i => simp [step]

/-- `debounceMs` が正なら、イベントが来ただけでは始めも取り消しもせず、期限を予約するだけ。 -/
theorem debounce_trigger_only_schedules (g : Gate) (now : Int) (hd : g.debounce > 0) :
    (step g (.trigger now)).2 = [.schedule (now + g.debounce)] ∧
      (step g (.trigger now)).1.running = g.running := by
  simp [step, hd]

/-- 期限より前の `tick` は、同じ期限をもう一度予約し、待っているイベントを残す（タイマーが早く起きても失わない）。 -/
theorem early_tick_keeps_deadline (g : Gate) (now d : Int) (hd : g.deadline = some d) (hlt : now < d) :
    (step g (.tick now)).2 = [.schedule d] ∧ (step g (.tick now)).1.deadline = some d := by
  have : ¬ (now ≥ d) := by omega
  simp [step, hd, this]

/-- 今の実行でない番号の `finished` は、何も変えない（取り消した古い実行の終わりで、今の実行を忘れない）。 -/
theorem finished_other_keeps (g : Gate) (id : Nat) (h : g.running ≠ some id) :
    (step g (.finished id)).1.running = g.running ∧ (step g (.finished id)).2 = [] := by
  simp [step, h]

/-- 実行中か待っているイベントがあるときだけ「忙しい」（引っ張って更新のインジケータ）。`finished` で今の実行が
  終わり、待っているものも無ければ忙しくない。 -/
theorem finished_current_idle (g : Gate) (id : Nat) (h : g.running = some id) (hd : g.deadline = none) :
    (step g (.finished id)).1.busy = false := by
  simp [step, h, hd, Gate.busy]

end JsonUIEventsModel
