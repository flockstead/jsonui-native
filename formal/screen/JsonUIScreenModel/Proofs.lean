import JsonUIScreenModel.Load
/-!
  画面の読み込みの状態の証明。

  - 遅れて終わった古い取得（今の取得でない番号）の成功・失敗は、状態も指示も変えない。
  - 進んでいる取得はいつも一番新しい番号（`inv`）。出来事をいくつ流しても保たれる。
  - だからキャッシュへ書く指示は、一番新しく始めた取得の結果からしか出ない。
  - 新しい取得を始めるときは、進んでいる取得を先に取り消す（同時に 2 つ進まない）。
-/
namespace JsonUIScreenModel

theorem succeeded_stale (s : State) (id doc : Nat) (h : s.inFlight ≠ some id) :
    s.succeeded id doc = (s, []) := by
  simp [State.succeeded, h]

theorem failed_stale (s : State) (id err : Nat) (h : s.inFlight ≠ some id) :
    s.failed id err = (s, []) := by
  simp [State.failed, h]

/-- 進んでいる取得は一番新しい番号。 -/
def inv (s : State) : Prop := ∀ i, s.inFlight = some i → i = s.lastId

theorem inv_initial (m : Option Int) (f : Option Nat) : inv { maxAge := m, fallback := f } := by
  intro i h; simp at h

theorem fetch_inv (s : State) (h : inv s) : inv s.fetch.1 := by
  intro i hi
  cases hA : s.active <;> simp [State.fetch, hA] at hi ⊢
  · exact h i hi
  · omega

theorem fetch_lastId (s : State) : s.lastId ≤ s.fetch.1.lastId := by
  cases hA : s.active <;> simp [State.fetch, hA]

theorem fetch_lastId_of (t : State) (n : Nat) (h : t.lastId = n) : n ≤ t.fetch.1.lastId :=
  h ▸ fetch_lastId t

theorem start_inv (s : State) (h : inv s) : inv s.start.1 := by
  unfold State.start; (try dsimp only)
  split
  · exact h
  · split
    · exact h
    · exact fetch_inv _ h

theorem stop_inv (s : State) (h : inv s) : inv s.stop.1 := by
  unfold State.stop; (try dsimp only)
  split
  · exact h
  · split
    · exact h
    · intro i hi; simp at hi

theorem refresh_inv (s : State) (h : inv s) : inv s.refresh.1 := by
  unfold State.refresh; (try dsimp only); split
  · exact h
  · exact fetch_inv _ h

theorem cacheLoaded_inv (s : State) (e : Option CacheEntry) (h : inv s) : inv (s.cacheLoaded e).1 := by
  unfold State.cacheLoaded; (try dsimp only)
  split
  · exact h
  · split
    · split
      · exact h
      · exact fetch_inv _ h
    · exact fetch_inv _ h

theorem succeeded_inv (s : State) (id doc : Nat) (h : inv s) : inv (s.succeeded id doc).1 := by
  unfold State.succeeded; (try dsimp only); split
  · exact h
  · intro i hi; simp at hi

theorem failed_inv (s : State) (id err : Nat) (h : inv s) : inv (s.failed id err).1 := by
  unfold State.failed; (try dsimp only); split
  · exact h
  · split
    · split
      · intro i hi; simp at hi
      · intro i hi; simp at hi
    · intro i hi; simp at hi

theorem step_inv (s : State) (e : Event) (h : inv s) : inv (s.step e).1 := by
  cases e with
  | start => exact start_inv s h
  | stop => exact stop_inv s h
  | refresh => exact refresh_inv s h
  | cacheLoaded x => exact cacheLoaded_inv s x h
  | succeeded i d => exact succeeded_inv s i d h
  | failed i d => exact failed_inv s i d h

/-- 出来事をいくつ流しても、進んでいる取得は一番新しい番号のまま。 -/
theorem run_inv (s : State) (es : List Event) (h : inv s) : inv (run s es).1 := by
  induction es generalizing s with
  | nil => exact h
  | cons e es ih => simp only [run]; exact ih _ (step_inv s e h)

/-- キャッシュへ書く指示は、一番新しく始めた取得の成功からしか出ない。 -/
theorem succeeded_writes_newest (s : State) (id doc : Nat) (h : inv s)
    (hw : (s.succeeded id doc).2 ≠ []) : id = s.lastId ∧ (s.succeeded id doc).2 = [.writeCache doc] := by
  by_cases hin : s.inFlight = some id
  · exact ⟨h id hin, by simp [State.succeeded, hin]⟩
  · exact absurd (by simp [State.succeeded, hin]) hw

/-- 失敗はキャッシュに触らない。 -/
theorem failed_no_effects (s : State) (id err : Nat) : (s.failed id err).2 = [] := by
  unfold State.failed; (try dsimp only); split
  · rfl
  · split
    · split <;> rfl
    · rfl

/-- 新しい取得を始めるときは、進んでいる取得を先に取り消す。 -/
theorem fetch_cancels_previous (s : State) (i : Nat) (ha : s.active = true) (hi : s.inFlight = some i) :
    s.fetch.2 = [.cancel i, .fetch (s.lastId + 1)] := by
  simp [State.fetch, ha, hi]

/-- 取得の番号は使い回さない（増えるだけ）。 -/
theorem step_lastId (s : State) (e : Event) : s.lastId ≤ (s.step e).1.lastId := by
  cases e with
  | start =>
    simp only [State.step, State.start]; (try dsimp only); (try dsimp only)
    split
    · simp
    · split
      · simp
      · exact fetch_lastId_of _ _ rfl
  | stop =>
    simp only [State.step, State.stop]; (try dsimp only); (try dsimp only)
    split
    · simp
    · split <;> simp
  | refresh =>
    simp only [State.step, State.refresh]; (try dsimp only); (try dsimp only)
    split
    · simp
    · exact fetch_lastId_of _ _ rfl
  | cacheLoaded x =>
    simp only [State.step, State.cacheLoaded]; (try dsimp only); (try dsimp only)
    split
    · simp
    · split
      · split
        · simp
        · exact fetch_lastId_of _ _ rfl
      · exact fetch_lastId_of _ _ rfl
  | succeeded i d =>
    simp only [State.step, State.succeeded]; (try dsimp only); split <;> simp
  | failed i d =>
    simp only [State.step, State.failed]; (try dsimp only); (try dsimp only)
    split
    · simp
    · split
      · split <;> simp
      · simp

end JsonUIScreenModel
