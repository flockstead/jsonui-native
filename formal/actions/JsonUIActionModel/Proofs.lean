/-
  アクション列の実行の模型（Run.lean）について確かめたこと。

  - `inv_preserved` / `run_bounds`：1 回の実行で、アプリに渡すアクションは 1000 個まで、数えたアクションは 1001 個まで、
    入る `call` は 32 段まで。「上限に達した」の印は数が 1000 を超えたときだけ立つ。
  - `exhausted_frozen`：上限に達した後は、`finally` を含めて何も実行せず、報告も増えない（報告は 1 回だけ）。
  - `stop_on_failure`：列の途中のアクションが失敗したら、後ろのアクションは実行しない。
  - `finally_runs`：上限に達しておらず取り消されていなければ、`finally` は本体の結果によらず実行する。
  - `stop_on_cancel` / `finally_skipped_on_cancel`：取り消されたら（画面が閉じたなど）、続くアクションも `finally` も実行しない。
  - `failed_custom_fails`：`custom` が failed を返したら、`onFailure` の結果によらず成功にはならない。
-/
import JsonUIActionModel.Run

namespace JsonUIActionModel

/-- 実行の間ずっと保たれる性質。 -/
def Inv (s : St) : Prop :=
  s.calls.length ≤ s.count ∧ s.calls.length ≤ maxActions ∧ s.count ≤ maxActions + 1 ∧
  (s.exhausted = true ↔ maxActions < s.count) ∧ s.maxDepth ≤ maxCallDepth

/-- 1 つのアクションを実行する直前（数えた後）に保たれる性質。 -/
def PInv (s : St) : Prop :=
  s.calls.length < s.count ∧ s.count ≤ maxActions ∧ s.exhausted = false ∧ s.maxDepth ≤ maxCallDepth

theorem inv_report {s : St} (k loc : String) (h : Inv s) : Inv (s.report k loc) := by
  simpa [St.report, Inv] using h

theorem inv_fuel {s : St} (h : Inv s) : Inv { s with fuelOut := true } := by
  simpa [Inv] using h

theorem pinv_inv {s : St} (h : PInv s) : Inv s := by
  obtain ⟨h1, h2, h3, h4⟩ := h
  refine ⟨by omega, by omega, by omega, ?_, h4⟩
  simp [h3]; omega

theorem inv_preserved (env : Defs) : ∀ f : Nat,
    (∀ l loc d s, d ≤ maxCallDepth → Inv s → Inv (execList env f l loc d s).2) ∧
    (∀ xs lf i d s, d ≤ maxCallDepth → Inv s → Inv (execSteps env f xs lf i d s).2) ∧
    (∀ a loc d s, d ≤ maxCallDepth → PInv s → Inv (perform env f a loc d s).2) := by
  intro f
  induction f with
  | zero =>
    refine ⟨?_, ?_, ?_⟩
    · intro l loc d s _ h; simp only [execList]; exact inv_fuel h
    · intro xs lf i d s _ h; simp only [execSteps]; exact inv_fuel h
    · intro a loc d s _ h; simp only [perform]; exact inv_fuel (pinv_inv h)
  | succ f ih =>
    obtain ⟨ihL, ihS, ihP⟩ := ih
    refine ⟨?_, ?_, ?_⟩
    · intro l loc d s hd h
      cases l with
      | mk form steps fin =>
        simp only [execList]
        have h1 := ihS steps (stepLoc form loc) 0 d s hd h
        split
        · exact h1
        · split
          · exact h1
          · exact ihS fin (finLoc form loc) 0 d _ hd h1
    · intro xs lf i d s hd h
      cases xs with
      | nil => simpa [execSteps] using h
      | cons a rest =>
        simp only [execSteps]
        obtain ⟨h1, h2, h3, h4, h5⟩ := h
        split
        · exact ⟨h1, h2, h3, h4, h5⟩
        · rename_i hex
          split
          · rename_i hlim
            simp only [St.report, Inv]
            refine ⟨by omega, h2, ?_, by simp; omega, h5⟩
            have : s.count ≤ maxActions := by
              cases hc : s.exhausted
              · have := mt h4.mpr (by simp [hc]); omega
              · exact absurd hc hex
            omega
          · rename_i hlim
            have hp : PInv { s with count := s.count + 1 } := by
              refine ⟨by simp; omega, by simp; omega, by simpa using hex, by simpa using h5⟩
            have hr := ihP a (lf i) d _ hd hp
            split
            · exact ihS rest lf (i + 1) d _ hd hr
            · exact hr
    · intro a loc d s hd h
      cases a with
      | custom id r onS onF =>
        obtain ⟨h1, h2, h3, h4⟩ := h
        have hs : Inv { s with calls := s.calls ++ [callLine id r] } := by
          refine ⟨by simp; omega, by simp; omega, by simp; omega, ?_, by simpa using h4⟩
          simp [h3]; omega
        cases r with
        | ok => simp only [perform]; exact ihL onS _ d _ hd hs
        | ng => simp only [perform]; exact ihL onF _ d _ hd hs
        | nh => simp only [perform]; exact inv_report _ _ hs
        | cancel => simp only [perform]; exact hs
      | cond c t e =>
        simp only [perform]
        split
        · exact ihL t _ d s hd (pinv_inv h)
        · exact ihL e _ d s hd (pinv_inv h)
      | call n =>
        simp only [perform]
        split
        · exact inv_report _ _ (pinv_inv h)
        · rename_i l _
          split
          · rename_i hlt
            obtain ⟨h1, h2, h3, h4, h5⟩ := pinv_inv h
            refine ihL l _ (d + 1) _ (by unfold maxCallDepth at *; omega) ?_
            refine ⟨h1, h2, h3, h4, ?_⟩
            simp only [maxCallDepth] at *
            omega
          · exact inv_report _ _ (pinv_inv h)

theorem inv_start : Inv ({} : St) := by
  simp [Inv, maxActions, maxCallDepth]

/-- 1 回の実行で、アプリに渡すアクションは 1000 個まで、入る `call` は 32 段まで。 -/
theorem run_bounds (env : Defs) (fuel : Nat) (l : AList) :
    (run env fuel l).2.calls.length ≤ maxActions ∧ (run env fuel l).2.count ≤ maxActions + 1 ∧
    (run env fuel l).2.maxDepth ≤ maxCallDepth := by
  have h := (inv_preserved env fuel).1 l "run" 0 {} (by simp [maxCallDepth]) inv_start
  exact ⟨h.2.1, h.2.2.1, h.2.2.2.2⟩

/-- 上限に達した後は何も実行せず、報告も数も変わらない（`finally` も実行しない）。 -/
theorem exhausted_frozen (env : Defs) : ∀ f : Nat,
    (∀ l loc d s, s.exhausted = true →
      let r := (execList env f l loc d s).2
      r.calls = s.calls ∧ r.issues = s.issues ∧ r.count = s.count ∧ r.exhausted = true) ∧
    (∀ xs lf i d s, s.exhausted = true →
      let r := (execSteps env f xs lf i d s).2
      r.calls = s.calls ∧ r.issues = s.issues ∧ r.count = s.count ∧ r.exhausted = true) := by
  intro f
  induction f with
  | zero => exact ⟨fun _ _ _ s h => by simp [execList, h], fun _ _ _ _ s h => by simp [execSteps, h]⟩
  | succ f ih =>
    obtain ⟨_, ihS⟩ := ih
    refine ⟨?_, ?_⟩
    · intro l loc d s h
      cases l with
      | mk form steps fin =>
        simp only [execList]
        have h1 := ihS steps (stepLoc form loc) 0 d s h
        split
        · exact h1
        · split
          · exact h1
          obtain ⟨a1, a2, a3, a4⟩ := h1
          have h2 := ihS fin (finLoc form loc) 0 d _ a4
          obtain ⟨b1, b2, b3, b4⟩ := h2
          exact ⟨b1.trans a1, b2.trans a2, b3.trans a3, b4⟩
    · intro xs lf i d s h
      cases xs with
      | nil => simp [execSteps, h]
      | cons a rest => simp [execSteps, h]

/-- 列の途中のアクションが失敗したら、後ろのアクションは実行しない（そのアクションの結果がそのまま列の結果）。 -/
theorem stop_on_failure (env : Defs) (f : Nat) (a : Act) (rest : List Act) (lf : Nat → String) (i d : Nat) (s : St)
    (hex : s.exhausted = false) (hlim : s.count + 1 ≤ maxActions)
    (hfail : (perform env f a (lf i) d { s with count := s.count + 1 }).1 = .failed) :
    execSteps env (f + 1) (a :: rest) lf i d s = perform env f a (lf i) d { s with count := s.count + 1 } := by
  have : ¬ maxActions < s.count + 1 := by omega
  simp only [execSteps]
  rw [if_neg (by simp [hex]), if_neg this]
  split
  · rename_i h; rw [hfail] at h; exact absurd h (by decide)
  · rfl

theorem cancelled_beq (o : Outcome) : (o == Outcome.cancelled) = true ↔ o = .cancelled := by
  cases o <;> decide

/-- 上限に達しておらず取り消されていなければ、`finally` は本体の結果（成功・失敗）によらず、本体の後の状態から実行する。 -/
theorem finally_runs (env : Defs) (f : Nat) (form : Form) (steps fin : List Act) (loc : String) (d : Nat) (s : St)
    (hfin : fin ≠ []) (hc : (execSteps env f steps (stepLoc form loc) 0 d s).1 ≠ .cancelled) :
    (execList env (f + 1) (.mk form steps fin) loc d s).2 =
      (execSteps env f fin (finLoc form loc) 0 d (execSteps env f steps (stepLoc form loc) 0 d s).2).2 := by
  have : fin.isEmpty = false := by cases fin <;> simp_all
  simp only [execList, this, Bool.false_eq_true, if_false]
  rw [if_neg (by rw [cancelled_beq]; exact hc)]

/-- 取り消されたら `finally` は実行しない（本体の結果がそのまま列の結果）。 -/
theorem finally_skipped_on_cancel (env : Defs) (f : Nat) (form : Form) (steps fin : List Act) (loc : String) (d : Nat)
    (s : St) (hc : (execSteps env f steps (stepLoc form loc) 0 d s).1 = .cancelled) :
    execList env (f + 1) (.mk form steps fin) loc d s = execSteps env f steps (stepLoc form loc) 0 d s := by
  simp only [execList]
  split
  · rfl
  · rw [if_pos (by rw [cancelled_beq]; exact hc)]

/-- 取り消されたら、列の後ろのアクションは実行しない（取り消しは外の列へそのまま伝わる）。 -/
theorem stop_on_cancel (env : Defs) (f : Nat) (a : Act) (rest : List Act) (lf : Nat → String) (i d : Nat) (s : St)
    (hex : s.exhausted = false) (hlim : s.count + 1 ≤ maxActions)
    (hc : (perform env f a (lf i) d { s with count := s.count + 1 }).1 = .cancelled) :
    execSteps env (f + 1) (a :: rest) lf i d s = perform env f a (lf i) d { s with count := s.count + 1 } := by
  have : ¬ maxActions < s.count + 1 := by omega
  simp only [execSteps]
  rw [if_neg (by simp [hex]), if_neg this]
  split
  · rename_i h; rw [hc] at h; exact absurd h (by decide)
  · rfl

/-- `custom` が failed を返したら、`onFailure` の結果によらず成功にはならない（`onFailure` の中で取り消されたときだけ取り消し）。 -/
theorem failed_custom_fails (env : Defs) (f id : Nat) (onS onF : AList) (loc : String) (d : Nat) (s : St) :
    (perform env (f + 1) (.custom id .ng onS onF) loc d s).1 ≠ .completed := by
  simp only [perform]
  split <;> decide

end JsonUIActionModel
