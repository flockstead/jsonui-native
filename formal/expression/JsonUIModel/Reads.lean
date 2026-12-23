/-
  描き直す範囲（仕様 2.2 節）のうち、式が `state`（`data`）のどのすぐ下のキーを読むかの判定の模型と証明。

  決まり:
  - `state.<キー>`・`state['<キー>']` はそのキーを読む。
  - `state` を丸ごと使う式・`state[式]`（文字列の書き文字でない添字）で引く式は、どのキーも読む（`all`）。
  - 構文エラー・長すぎる・深すぎる式は読まない（評価せずに `null` になるため）。
  - `data` も同じ決め方（根の名前を替えるだけ）。

  一番大事な性質（`eval_reads`）：読むキーの値が同じなら、`state` のほかの所がどう違っても、式の値・報告・数え上げは同じ。
  これが成り立つので、読むキーが変わらなかったノードを描き直さなくても、見た目は画面ごと描き直したときと同じになる。
-/
import JsonUIModel.Eval

namespace JsonUIModel

/-- 式が読む、根（`state` か `data`）のすぐ下のキー。 -/
inductive Reads where
  | all
  | keys (ks : List String)
  deriving Repr, BEq, Inhabited

def Reads.union : Reads → Reads → Reads
  | .all, _ => .all
  | _, .all => .all
  | .keys a, .keys b => .keys (a ++ b)

mutual
def reads (root : String) : Expr → Reads
  | .lit _ => .keys []
  | .name n => if n == root then .all else .keys []
  | .member (.name n) k => if n == root then .keys [k] else .keys []
  | .member t _ => reads root t
  | .index (.name n) (.lit (.str k)) => if n == root then .keys [k] else .keys []
  | .index t k => (reads root t).union (reads root k)
  | .not e => reads root e
  | .neg e => reads root e
  | .bin _ l r => (reads root l).union (reads root r)
  | .and l r => (reads root l).union (reads root r)
  | .or l r => (reads root l).union (reads root r)
  | .coalesce l r => (reads root l).union (reads root r)
  | .cond a b c => ((reads root a).union (reads root b)).union (reads root c)
  | .call _ args => readsList root args
def readsList (root : String) : List Expr → Reads
  | [] => .keys []
  | e :: es => (reads root e).union (readsList root es)
end

/-- 式の文字列が読むキー（`evaluate` と同じ順に、長すぎる・読めない・深すぎる式は読まない）。 -/
def readsOf (root src : String) : Reads :=
  if (utf16 src).length > maxLength then .keys []
  else match parse src with
  | none => .keys []
  | some e => if e.height > maxHeight then .keys [] else reads root e

/-- 2 つの根の値が、読むキーの所で同じ。`all` なら丸ごと同じ。 -/
def Agrees (s₁ s₂ : Value) : Reads → Prop
  | .all => s₁ = s₂
  | .keys ks => ∀ k ∈ ks, memberValue s₁ k = memberValue s₂ k ∧ indexValue s₁ (.str k) = indexValue s₂ (.str k)

theorem agrees_union {s₁ s₂ : Value} {a b : Reads} (h : Agrees s₁ s₂ (a.union b)) :
    Agrees s₁ s₂ a ∧ Agrees s₁ s₂ b := by
  cases a with
  | all => exact ⟨h, by cases b <;> simp_all [Agrees, Reads.union]⟩
  | keys xs =>
    cases b with
    | all => exact ⟨by simp_all [Agrees, Reads.union], h⟩
    | keys ys =>
      simp only [Reads.union, Agrees] at h
      exact ⟨fun k hk => h k (List.mem_append_left _ hk), fun k hk => h k (List.mem_append_right _ hk)⟩

theorem lookup_other (root n : String) (s₁ s₂ : Value) (rest : List (String × Value)) (hn : (n == root) = false) :
    lookupName ((root, s₁) :: rest) n = lookupName ((root, s₂) :: rest) n := by
  have : (root == n) = false := by
    cases h : (root == n)
    · rfl
    · simp at h hn; exact absurd h.symm hn
  simp [lookupName, List.find?, this]

theorem reads_member (root : String) (t : Expr) (k : String) (ht : ∀ n, t ≠ .name n) :
    reads root (.member t k) = reads root t := by
  cases t <;> simp_all [reads]

theorem reads_index (root : String) (t k : Expr) (ht : ∀ n str, ¬ (t = .name n ∧ k = .lit (.str str))) :
    reads root (.index t k) = (reads root t).union (reads root k) := by
  cases t with
  | name n =>
    cases k with
    | lit v =>
      cases v with
      | str str => exact absurd ⟨rfl, rfl⟩ (ht n str)
      | _ => simp [reads]
    | _ => simp [reads]
  | _ => simp [reads]

theorem eval_name_root (root : String) (s : Value) (rest : List (String × Value)) :
    lookupName ((root, s) :: rest) root = s := by
  simp [lookupName, List.find?]

mutual
/-- 読むキーの値が同じなら、評価（値・報告・数え上げ）は同じ。 -/
theorem eval_reads (root : String) (s₁ s₂ : Value) (rest : List (String × Value)) :
    ∀ e, Agrees s₁ s₂ (reads root e) → eval ((root, s₁) :: rest) e = eval ((root, s₂) :: rest) e
  | .lit v, _ => by simp only [eval]
  | .name n, h => by
    simp only [eval]
    cases hn : (n == root)
    · rw [lookup_other root n s₁ s₂ rest hn]
    · simp only [reads, hn, if_true, Agrees] at h; rw [h]
  | .member t k, h => by
    by_cases ht : ∃ n, t = .name n
    · obtain ⟨n, rfl⟩ := ht
      cases hn : (n == root)
      · simp only [eval]; rw [lookup_other root n s₁ s₂ rest hn]
      · have hr : n = root := by simpa using hn
        subst hr
        have hk : memberValue s₁ k = memberValue s₂ k := by
          simp only [reads, hn, if_true, Agrees, List.mem_singleton, forall_eq] at h; exact h.1
        simp only [eval, eval_name_root, bind_assoc, pure_bind, hk]
    · have ht' : ∀ n, t ≠ .name n := fun n e => ht ⟨n, e⟩
      rw [reads_member root t k ht'] at h
      simp only [eval]; rw [eval_reads root s₁ s₂ rest t h]
  | .index t k, h => by
    by_cases ht : ∃ n str, t = .name n ∧ k = .lit (.str str)
    · obtain ⟨n, str, rfl, rfl⟩ := ht
      cases hn : (n == root)
      · simp only [eval]; rw [lookup_other root n s₁ s₂ rest hn]
      · have hr : n = root := by simpa using hn
        subst hr
        have hk : indexValue s₁ (.str str) = indexValue s₂ (.str str) := by
          simp only [reads, hn, if_true, Agrees, List.mem_singleton, forall_eq] at h; exact h.2
        simp only [eval, eval_name_root, bind_assoc, pure_bind, hk]
    · have ht' : ∀ n str, ¬ (t = .name n ∧ k = .lit (.str str)) := fun n str e => ht ⟨n, str, e⟩
      rw [reads_index root t k ht'] at h
      have ⟨hl, hr⟩ := agrees_union h
      simp only [eval]; rw [eval_reads root s₁ s₂ rest t hl, eval_reads root s₁ s₂ rest k hr]
  | .not e, h => by simp only [eval]; rw [eval_reads root s₁ s₂ rest e (by simpa [reads] using h)]
  | .neg e, h => by simp only [eval]; rw [eval_reads root s₁ s₂ rest e (by simpa [reads] using h)]
  | .bin o l r, h => by
    have ⟨hl, hr⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := reads root l) (b := reads root r) (by simpa [reads] using h)
    simp only [eval]; rw [eval_reads root s₁ s₂ rest l hl, eval_reads root s₁ s₂ rest r hr]
  | .and l r, h => by
    have ⟨hl, hr⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := reads root l) (b := reads root r) (by simpa [reads] using h)
    simp only [eval]; rw [eval_reads root s₁ s₂ rest l hl, eval_reads root s₁ s₂ rest r hr]
  | .or l r, h => by
    have ⟨hl, hr⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := reads root l) (b := reads root r) (by simpa [reads] using h)
    simp only [eval]; rw [eval_reads root s₁ s₂ rest l hl, eval_reads root s₁ s₂ rest r hr]
  | .coalesce l r, h => by
    have ⟨hl, hr⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := reads root l) (b := reads root r) (by simpa [reads] using h)
    simp only [eval]; rw [eval_reads root s₁ s₂ rest l hl, eval_reads root s₁ s₂ rest r hr]
  | .cond a b c, h => by
    have ⟨hab, hc⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := (reads root a).union (reads root b)) (b := reads root c) (by simpa [reads] using h)
    have ⟨ha, hb⟩ := agrees_union hab
    simp only [eval]
    rw [eval_reads root s₁ s₂ rest a ha, eval_reads root s₁ s₂ rest b hb, eval_reads root s₁ s₂ rest c hc]
  | .call f args, h => by
    simp only [eval]; rw [evalArgs_reads root s₁ s₂ rest args (by simpa [reads] using h)]

theorem evalArgs_reads (root : String) (s₁ s₂ : Value) (rest : List (String × Value)) :
    ∀ es, Agrees s₁ s₂ (readsList root es) → evalArgs ((root, s₁) :: rest) es = evalArgs ((root, s₂) :: rest) es
  | [], _ => by simp only [evalArgs]
  | e :: es, h => by
    have ⟨he, hes⟩ := agrees_union (s₁ := s₁) (s₂ := s₂) (a := reads root e) (b := readsList root es) (by simpa [readsList] using h)
    simp only [evalArgs]; rw [eval_reads root s₁ s₂ rest e he, evalArgs_reads root s₁ s₂ rest es hes]
end

end JsonUIModel
