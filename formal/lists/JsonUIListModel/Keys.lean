/-
  list・grid の項目のキー（仕様 14.1 節。実装は `JsonUIList` の項目の解釈）の模型と証明。

  決まり:
  - `key` のパスで引いた値が文字列なら `k:<文字列>`、数値なら `k:<最短表現>`。
  - `key` が無いときは `i:<添字>`。
  - 引けない（無い・`null`・bool・配列・オブジェクト）か、前の項目と同じキーなら `i:<添字>` にし、
    「引けない」と「重なった」をそれぞれ 1 回だけ報告する。
  - 比べるのは文字列そのもの（正規化しない）。数値の 1 と文字列の "1" は同じキー。

  キーは `Key.k s` / `Key.i n` の形で持つ（表に書き出すときに `k:` / `i:` を付けた文字列にする）。
  描画の仕組み（LazyColumn・ForEach）は、同じキーが 2 つあると落ちる・崩れるので、
  どんな items でもキーが重ならないこと（`keys_nodup`）が一番大事な性質。
-/
namespace JsonUIListModel

/-- 項目を `key` のパスで引いた値。数値は最短表現にした文字列で持つ。 -/
inductive Found
  | str (s : String)
  | num (canonical : String)
  /-- 引けない（無い・`null`・bool・配列・オブジェクト・項目がオブジェクトでない）。 -/
  | none
  deriving Repr, BEq, DecidableEq, Inhabited

/-- 比べるときの値（文字列と数値は同じ並びで比べる）。 -/
def Found.text : Found → Option String
  | .str s => some s
  | .num c => some c
  | .none => Option.none

inductive Key
  | k (s : String)
  | i (n : Nat)
  deriving Repr, BEq, DecidableEq, Inhabited

def Key.render : Key → String
  | .k s => "k:" ++ s
  | .i n => "i:" ++ toString n

/-- 項目のキーを前から順に決める。`seen` はそれまでに使った `k:` の値。 -/
def go : List Found → Nat → List String → List Key
  | [], _, _ => []
  | x :: xs, n, seen =>
    match x.text with
    | some s => if s ∈ seen then .i n :: go xs (n + 1) seen else .k s :: go xs (n + 1) (s :: seen)
    | Option.none => .i n :: go xs (n + 1) seen

/-- `hasPath` は `key` を書いた（パスとして読めた）か。 -/
def keys (hasPath : Bool) (items : List Found) : List Key :=
  if hasPath then go items 0 [] else (List.range items.length).map .i

/-- 「引けない」項目があったか。 -/
def missing (hasPath : Bool) (items : List Found) : Bool :=
  hasPath && items.any (·.text.isNone)

/-- 前の項目と同じ値の項目があったか。 -/
def dupGo : List Found → List String → Bool
  | [], _ => false
  | x :: xs, seen =>
    match x.text with
    | some s => if s ∈ seen then true else dupGo xs (s :: seen)
    | Option.none => dupGo xs seen

def duplicated (hasPath : Bool) (items : List Found) : Bool := hasPath && dupGo items []

/-- 報告（場所は `props.key`。「引けない」と「重なった」がそれぞれ 1 回だけ）。 -/
def issues (hasPath : Bool) (items : List Found) : List String :=
  (if missing hasPath items then ["invalidProp@props.key"] else []) ++
  (if duplicated hasPath items then ["invalidProp@props.key"] else [])

/-! ## 証明 -/

theorem go_length : ∀ (xs : List Found) n seen, (go xs n seen).length = xs.length
  | [], _, _ => rfl
  | x :: xs, n, seen => by
    unfold go
    split
    · split <;> simp [go_length]
    · simp [go_length]

/-- 項目と同じ数のキーができる。 -/
theorem keys_length (hasPath : Bool) (items : List Found) : (keys hasPath items).length = items.length := by
  unfold keys; split <;> simp [go_length]

/-- `go xs n seen` の `i` は n 以上で、`k` は `seen` に無い。 -/
theorem go_bounds : ∀ (xs : List Found) n seen key, key ∈ go xs n seen →
    (∀ m, key = .i m → n ≤ m) ∧ (∀ s, key = .k s → s ∉ seen)
  | [], _, _, _, h => by simp [go] at h
  | x :: xs, n, seen, key, h => by
    unfold go at h
    split at h
    · rename_i s hs
      split at h
      · rcases List.mem_cons.mp h with h | h
        · subst h; simp
        · obtain ⟨h1, h2⟩ := go_bounds xs (n + 1) seen key h
          exact ⟨fun m hm => by have := h1 m hm; omega, h2⟩
      · rename_i hns
        rcases List.mem_cons.mp h with h | h
        · subst h; simp [hns]
        · obtain ⟨h1, h2⟩ := go_bounds xs (n + 1) (s :: seen) key h
          refine ⟨fun m hm => by have := h1 m hm; omega, fun t ht => ?_⟩
          have := h2 t ht
          simp at this ⊢; exact this.2
    · rcases List.mem_cons.mp h with h | h
      · subst h; simp
      · obtain ⟨h1, h2⟩ := go_bounds xs (n + 1) seen key h
        exact ⟨fun m hm => by have := h1 m hm; omega, h2⟩

theorem go_nodup : ∀ (xs : List Found) n seen, (go xs n seen).Nodup
  | [], _, _ => by simp [go]
  | x :: xs, n, seen => by
    unfold go
    split
    · rename_i s hs
      split
      · refine List.nodup_cons.mpr ⟨fun h => ?_, go_nodup xs (n + 1) seen⟩
        have := (go_bounds xs (n + 1) seen _ h).1 n rfl; omega
      · refine List.nodup_cons.mpr ⟨fun h => ?_, go_nodup xs (n + 1) (s :: seen)⟩
        have := (go_bounds xs (n + 1) (s :: seen) _ h).2 s rfl; simp at this
    · refine List.nodup_cons.mpr ⟨fun h => ?_, go_nodup xs (n + 1) seen⟩
      have := (go_bounds xs (n + 1) seen _ h).1 n rfl; omega

/-- どんな items でも、キーは重ならない。 -/
theorem keys_nodup (hasPath : Bool) (items : List Found) : (keys hasPath items).Nodup := by
  unfold keys
  split
  · exact go_nodup items 0 []
  · exact List.Pairwise.map Key.i (fun a b h e => h (Key.i.inj e)) List.nodup_range

/-- 重なりの無い文字列・数値だけなら、どの項目も自分の値の `k:` になる（添字に落ちない）。 -/
theorem go_all_found : ∀ (xs : List Found) n seen (ss : List String),
    xs.map Found.text = ss.map some → (ss ++ seen).Nodup → go xs n seen = ss.map .k
  | [], _, _, ss, h, _ => by cases ss <;> simp_all [go]
  | x :: xs, n, seen, [], h, _ => by simp at h
  | x :: xs, n, seen, s :: ss, h, hnd => by
    simp only [List.map_cons, List.cons.injEq] at h
    obtain ⟨hx, hxs⟩ := h
    have hs : s ∉ seen := by
      intro hm; simp [List.nodup_cons] at hnd; exact hnd.1.2 hm
    have hnd' : (ss ++ s :: seen).Nodup := List.perm_middle.nodup_iff.mpr hnd
    unfold go
    rw [hx]
    simp [hs, go_all_found xs (n + 1) (s :: seen) ss hxs hnd']

/-- キーの値が全部引けて重ならなければ、報告は無い。 -/
theorem dupGo_false : ∀ (xs : List Found) seen (ss : List String),
    xs.map Found.text = ss.map some → (ss ++ seen).Nodup → dupGo xs seen = false
  | [], _, ss, h, _ => by simp [dupGo]
  | x :: xs, seen, [], h, _ => by simp at h
  | x :: xs, seen, s :: ss, h, hnd => by
    simp only [List.map_cons, List.cons.injEq] at h
    obtain ⟨hx, hxs⟩ := h
    have hs : s ∉ seen := by
      intro hm; simp [List.nodup_cons] at hnd; exact hnd.1.2 hm
    unfold dupGo
    rw [hx]
    simp only [hs, if_false]
    exact dupGo_false xs (s :: seen) ss hxs (List.perm_middle.nodup_iff.mpr hnd)

/-- 「重なった」の報告は、ある項目の値がそれより前の項目の値と同じときだけ出る。 -/
theorem dupGo_true_iff : ∀ (xs : List Found) seen,
    dupGo xs seen = true ↔ ∃ pre x post s, xs = pre ++ x :: post ∧ x.text = some s ∧
      (s ∈ seen ∨ some s ∈ pre.map Found.text)
  | [], seen => by simp [dupGo]
  | x :: xs, seen => by
    unfold dupGo
    split
    · rename_i s hs
      split
      · rename_i hm
        simp only [true_iff]
        exact ⟨[], x, xs, s, rfl, hs, Or.inl hm⟩
      · rename_i hm
        rw [dupGo_true_iff xs (s :: seen)]
        constructor
        · rintro ⟨pre, y, post, t, rfl, ht, hin⟩
          refine ⟨x :: pre, y, post, t, rfl, ht, ?_⟩
          simp at hin ⊢
          rcases hin with (h | h) | h
          · subst h; exact Or.inr (Or.inl hs.symm)
          · exact Or.inl h
          · exact Or.inr (Or.inr h)
        · rintro ⟨pre, y, post, t, he, ht, hin⟩
          cases pre with
          | nil =>
            simp at he; obtain ⟨rfl, rfl⟩ := he
            rw [hs] at ht; cases ht; simp at hin; exact absurd hin hm
          | cons z pre =>
            simp at he; obtain ⟨rfl, rfl⟩ := he
            refine ⟨pre, y, post, t, rfl, ht, ?_⟩
            simp at hin ⊢
            rcases hin with h | h | h
            · exact Or.inl (Or.inr h)
            · rw [hs] at h; cases h; exact Or.inl (Or.inl rfl)
            · exact Or.inr h
    · rename_i hs
      rw [dupGo_true_iff xs seen]
      constructor
      · rintro ⟨pre, y, post, t, rfl, ht, hin⟩
        refine ⟨x :: pre, y, post, t, rfl, ht, ?_⟩
        simp at hin ⊢; rcases hin with h | h
        · exact Or.inl h
        · exact Or.inr (Or.inr h)
      · rintro ⟨pre, y, post, t, he, ht, hin⟩
        cases pre with
        | nil => simp at he; obtain ⟨rfl, rfl⟩ := he; rw [hs] at ht; cases ht
        | cons z pre =>
          simp at he; obtain ⟨rfl, rfl⟩ := he
          refine ⟨pre, y, post, t, rfl, ht, ?_⟩
          simp at hin ⊢; rcases hin with h | h | h
          · exact Or.inl h
          · rw [hs] at h; cases h
          · exact Or.inr h

/-- 報告は多くて 2 件（「引けない」と「重なった」がそれぞれ 1 回だけ）。 -/
theorem issues_at_most_two (hasPath : Bool) (items : List Found) : (issues hasPath items).length ≤ 2 := by
  unfold issues; split <;> split <;> simp

end JsonUIListModel
