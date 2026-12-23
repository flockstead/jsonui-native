/-
  締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節。実装は `JsonUIExpiry.decide`）の模型と証明。

  決まり:
  - `env.now ≥ 締め切り` なら走る（ちょうど同じ時刻でも走る）。
  - 同じ締め切りではもう走らない。締め切りの値が変われば、新しい値でもう一度走れる。
  - 走ったときと同じ `env.now` の間は、別の締め切りでも走らない（`onExpire` が締め切りを書き換え続けても止まる）。
  - 読めない `expiresAt` は、前の判定と値が違うときだけ報告する。`null` は締め切りが無い（報告しない）。
  - `env.now` が数値でなければ走らない。

  値は、締め切りの数値（エポックからのミリ秒）・`null`・読めない値（番号で区別する）に絞る。
-/
namespace JsonUIEventsModel.Expiry

inductive Val
  | num (ms : Int)
  | null
  /-- 読めない値（番号が同じなら同じ値）。 -/
  | bad (k : Nat)
  deriving Repr, BEq, DecidableEq, Inhabited

def Val.deadline : Val → Option Int
  | .num ms => some ms
  | _ => none

def Val.unreadable : Val → Bool
  | .bad _ => true
  | _ => false

/-- 画面がノードごとに覚えるもの。 -/
structure Mark where
  fired : Option Int
  checked : Val
  firedAt : Option Int
  deriving Repr, BEq, DecidableEq, Inhabited

structure Decision where
  fires : Bool
  mark : Mark
  /-- この判定で出す報告の数（0 か 1）。 -/
  issues : Nat
  deriving Repr, Inhabited

/-- 走らないときの結果。読めない値は、前の判定の値と違うときだけ報告する。 -/
def quiet (e : Val) (m : Option Mark) : Decision :=
  ⟨false, ⟨m.bind (·.fired), e, m.bind (·.firedAt)⟩, if e.unreadable && !(m.any (·.checked == e)) then 1 else 0⟩

def decide (e : Val) (now : Option Int) (m : Option Mark) : Decision :=
  match e.deadline, now with
  | some d, some t =>
    if d ≤ t ∧ m.bind (·.fired) ≠ some d ∧ m.bind (·.firedAt) ≠ some t then ⟨true, ⟨some d, e, some t⟩, 0⟩
    else quiet e m
  | _, _ => quiet e m

/-- 判定を順に呼ぶ。最初の印は無し。 -/
def run : List (Val × Option Int) → Option Mark → List Decision
  | [], _ => []
  | (e, t) :: rest, m => let r := decide e t m; r :: run rest (some r.mark)

/-! ## 証明 -/

/-- 判定の場合分け: 走るのは、締め切りが読めて、`env.now` が達していて、前に走った締め切りとも時刻とも違うときだけ。 -/
theorem decide_cases (e : Val) (now : Option Int) (m : Option Mark) :
    (∃ d t, e.deadline = some d ∧ now = some t ∧ d ≤ t ∧ m.bind (·.fired) ≠ some d ∧ m.bind (·.firedAt) ≠ some t ∧
      decide e now m = ⟨true, ⟨some d, e, some t⟩, 0⟩) ∨ decide e now m = quiet e m := by
  unfold decide
  cases hd : e.deadline <;> cases now <;> simp only []
  · simp
  · simp
  · simp
  · rename_i d t
    split
    · rename_i hc; exact Or.inl ⟨d, t, rfl, rfl, hc.1, hc.2.1, hc.2.2, rfl⟩
    · exact Or.inr rfl

/-- 走るのは、締め切りが読めて、`env.now` がそれに達しているときだけ。 -/
theorem fires_reached (e : Val) (now : Option Int) (m : Option Mark) (h : (decide e now m).fires = true) :
    ∃ d t, e.deadline = some d ∧ now = some t ∧ d ≤ t := by
  rcases decide_cases e now m with ⟨d, t, hd, ht, hle, -, -, -⟩ | hq
  · exact ⟨d, t, hd, ht, hle⟩
  · rw [hq] at h; simp [quiet] at h

/-- 走ったら、印は走った締め切りと `env.now` を覚える。 -/
theorem fires_mark (e : Val) (now : Option Int) (m : Option Mark) (h : (decide e now m).fires = true) :
    (decide e now m).mark.fired = e.deadline ∧ (decide e now m).mark.firedAt = now := by
  rcases decide_cases e now m with ⟨d, t, hd, ht, -, -, -, he⟩ | hq
  · rw [he, hd, ht]; exact ⟨rfl, rfl⟩
  · rw [hq] at h; simp [quiet] at h

/-- 走らなければ、走った締め切りと時刻は前のまま。 -/
theorem quiet_keeps (e : Val) (now : Option Int) (m : Option Mark) (h : (decide e now m).fires = false) :
    (decide e now m).mark.fired = m.bind (·.fired) ∧ (decide e now m).mark.firedAt = m.bind (·.firedAt) := by
  rcases decide_cases e now m with ⟨d, t, -, -, -, -, -, he⟩ | hq
  · rw [he] at h; simp at h
  · rw [hq]; exact ⟨rfl, rfl⟩

/-- 前の判定で走った締め切り・時刻とは、同じ締め切りでも同じ時刻でも走らない。 -/
theorem no_refire (e : Val) (now : Option Int) (m : Mark) (h : (decide e now (some m)).fires = true) :
    e.deadline ≠ m.fired ∧ now ≠ m.firedAt := by
  rcases decide_cases e now (some m) with ⟨d, t, hd, ht, -, hf, ha, -⟩ | hq
  · rw [hd, ht]; simp at hf ha; exact ⟨fun e => hf e.symm, fun e => ha e.symm⟩
  · rw [hq] at h; simp [quiet] at h

/-- 締め切りが読めて、`env.now` が達していて、前に走った締め切りとも時刻とも違えば、必ず走る（取りこぼさない）。 -/
theorem fires_when_due (e : Val) (d t : Int) (m : Option Mark) (hd : e.deadline = some d) (ht : d ≤ t)
    (hf : m.bind (·.fired) ≠ some d) (ha : m.bind (·.firedAt) ≠ some t) : (decide e (some t) m).fires = true := by
  unfold decide
  simp only [hd]
  rw [if_pos ⟨ht, hf, ha⟩]

/-- 報告は、読めない値が前の判定の値と違うときだけ（走るときは報告しない）。 -/
theorem issues_only_new (e : Val) (now : Option Int) (m : Option Mark) :
    (decide e now m).issues = 1 ↔ e.unreadable = true ∧ ¬ m.any (·.checked == e) = true := by
  rcases decide_cases e now m with ⟨d, t, hd, -, -, -, -, he⟩ | hq
  · have : e.unreadable = false := by cases e <;> simp_all [Val.deadline, Val.unreadable]
    rw [he]; simp [this]
  · rw [hq]; unfold quiet; split <;> simp_all

/-- 締め切りが変わらず `env.now` が進むだけなら、走るのは多くて 1 回。 -/
theorem fixed_deadline_once (e : Val) (d : Int) (hd : e.deadline = some d) :
    ∀ (ts : List (Option Int)) (m : Option Mark), m.bind (·.fired) = some d →
      ((run (ts.map (e, ·)) m).filter (·.fires)).length = 0
  | [], _, _ => by simp [run]
  | t :: ts, m, hm => by
    simp only [List.map_cons, run]
    have hq : (decide e t m).fires = false := by
      cases hf : (decide e t m).fires
      · rfl
      · have := (fires_mark e t m hf).1
        cases m with
        | none => simp at hm
        | some m =>
          have := (no_refire e t m hf).1; simp at hm; rw [hd, hm] at this; exact absurd rfl this
    have hk := (quiet_keeps e t m hq).1
    rw [List.filter_cons_of_neg (by simp [hq])]
    exact fixed_deadline_once e d hd ts _ (by simpa [hk] using hm)

theorem fixed_deadline_at_most_once (e : Val) (d : Int) (hd : e.deadline = some d) :
    ∀ (ts : List (Option Int)) (m : Option Mark), ((run (ts.map (e, ·)) m).filter (·.fires)).length ≤ 1
  | [], _ => by simp [run]
  | t :: ts, m => by
    simp only [List.map_cons, run]
    cases hf : (decide e t m).fires
    · rw [List.filter_cons_of_neg (by simp [hf])]
      exact fixed_deadline_at_most_once e d hd ts _
    · rw [List.filter_cons_of_pos (by simp [hf])]
      have := (fires_mark e t m hf).1
      have h0 := fixed_deadline_once e d hd ts (some (decide e t m).mark) (by simp [this, hd])
      simp [h0]

end JsonUIEventsModel.Expiry
