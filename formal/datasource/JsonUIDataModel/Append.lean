/-
  値を足していく規則（仕様 11.2 節の続きのページのつなぎ方、11.4 節の `mode: "append"`）について証明した性質。

  ・残すのは `limit` 個（文字列はコードポイント）まで。捨てるのは古い側だけで、残りは足した値の末尾そのまま
  ・文字列を切った先頭は結合文字にならない。切った先頭の結合文字のほかは、`limit` まで残す
  ・`limit` に収まるなら、今の値の後ろに届いた値をそのままつなぐ（並びを変えない）
  ・`null` が届いたら値を変えない。型が合わなくても、届いた値だけで作り直す（今の値を混ぜない）
  ・続きのページは「今の項目 + 新しい項目」（`prepend` は逆）で、項目の数は足し算
  ・続きを読むのは項目が 10000 個に届くまで
-/
import JsonUIDataModel.State

namespace JsonUIDataModel

open Lean

/-! ## 文字列の切り方 -/

/-- 文字の列を `limit` まで切る（`trimmed` の文字列の所と同じ）。 -/
def cutChars (limit : Nat) (cs : List Char) : List Char :=
  if cs.length > limit then (cs.drop (cs.length - limit)).dropWhile isCombining else cs

theorem trimmed_str (limit : Nat) (s : String) :
    trimmed limit (.str s) = .str (String.ofList (cutChars limit s.toList)) := by
  unfold trimmed cutChars
  by_cases h : s.toList.length > limit
  · simp [h]
  · simp [h]

theorem cutChars_length (limit : Nat) (cs : List Char) : (cutChars limit cs).length ≤ limit ∨ cutChars limit cs = cs := by
  unfold cutChars
  by_cases h : cs.length > limit
  · left; rw [if_pos h]
    have h1 := (List.dropWhile_suffix isCombining (l := cs.drop (cs.length - limit))).length_le
    simp at h1; omega
  · right; rw [if_neg h]

/-- 残す文字は `limit` 個まで。 -/
theorem cutChars_le (limit : Nat) (cs : List Char) (h : cs.length > limit) : (cutChars limit cs).length ≤ limit := by
  rcases cutChars_length limit cs with h1 | h1
  · exact h1
  · unfold cutChars at h1; rw [if_pos h] at h1
    have h2 := (List.dropWhile_suffix isCombining (l := cs.drop (cs.length - limit))).length_le
    rw [h1] at h2; simp at h2; omega

/-- 残すのは元の列の末尾（捨てるのは古い側だけ）。 -/
theorem cutChars_suffix (limit : Nat) (cs : List Char) : cutChars limit cs <:+ cs := by
  unfold cutChars
  split
  · exact (List.dropWhile_suffix _).trans (List.drop_suffix _ _)
  · exact List.suffix_refl _

/-- 切ったら、先頭は結合文字にならない（文字の途中から始めない）。 -/
theorem cutChars_head (limit : Nat) (cs : List Char) (h : cs.length > limit) (w : cutChars limit cs ≠ []) :
    isCombining ((cutChars limit cs).head w) = false := by
  unfold cutChars at w ⊢
  simp only [if_pos h] at w ⊢
  exact List.head_dropWhile_not _ w

/-- 切った所から後ろに残した文字は、結合文字を捨てた分のほかは減らない：
  `limit` 個の末尾から、先頭に続く結合文字だけを除いたもの。 -/
theorem cutChars_keeps (limit : Nat) (cs : List Char) (h : cs.length > limit) :
    ∃ marks, (∀ c ∈ marks, isCombining c = true) ∧ marks ++ cutChars limit cs = cs.drop (cs.length - limit) := by
  unfold cutChars; rw [if_pos h]
  refine ⟨(cs.drop (cs.length - limit)).takeWhile isCombining, ?_, List.takeWhile_append_dropWhile⟩
  intro c hc
  have := List.all_takeWhile (l := cs.drop (cs.length - limit)) (p := isCombining)
  rw [List.all_eq_true] at this
  exact this c hc

/-- `limit` に収まる文字列はそのまま。 -/
theorem cutChars_short (limit : Nat) (cs : List Char) (h : cs.length ≤ limit) : cutChars limit cs = cs := by
  unfold cutChars; rw [if_neg (by omega)]

/-! ## 配列の切り方 -/

theorem trimmed_arr (limit : Nat) (a : Array Json) :
    trimmed limit (.arr a) = if a.size > limit then .arr (a.extract (a.size - limit) a.size) else .arr a := rfl

/-- 残す項目は `limit` 個まで。 -/
theorem trimmed_arr_le (limit : Nat) (a : Array Json) (h : a.size > limit) :
    trimmed limit (.arr a) = .arr (a.extract (a.size - limit) a.size) ∧ (a.extract (a.size - limit) a.size).size = limit := by
  rw [trimmed_arr, if_pos h]; simp [Array.size_extract]; omega

/-- 捨てるのは古い側だけ：残した項目は足した配列の末尾。 -/
theorem trimmed_arr_suffix (limit : Nat) (a : Array Json) :
    ∃ b, trimmed limit (.arr a) = .arr b ∧ b.toList <:+ a.toList := by
  rw [trimmed_arr]
  split
  · refine ⟨_, rfl, ?_⟩
    have : (a.extract (a.size - limit) a.size).toList = a.toList.drop (a.size - limit) := by
      simp only [Array.toList_extract, List.extract]
      apply List.take_of_length_le; simp
    rw [this]; exact List.drop_suffix _ _
  · exact ⟨_, rfl, List.suffix_refl _⟩

/-! ## 足し方 -/

/-- `null` が届いたら値を変えない。 -/
theorem streamAppend_null (limit : Nat) (current : Json) : streamAppend limit current .null = current := rfl

/-- 配列に配列が届いて `limit` に収まるなら、今の項目の後ろに届いた項目をそのままつなぐ。 -/
theorem streamAppend_arrays (limit : Nat) (a b : Array Json) (h : a.size + b.size ≤ limit) :
    streamAppend limit (.arr a) (.arr b) = .arr (a ++ b) := by
  simp only [streamAppend, joined, trimmed, Array.size_append]
  rw [if_neg (by omega)]

/-- 文字列に文字列が届いて `limit` に収まるなら、そのまま連結する。 -/
theorem streamAppend_strings (limit : Nat) (a b : String) (h : a.toList.length + b.toList.length ≤ limit) :
    streamAppend limit (.str a) (.str b) = .str (a ++ b) := by
  simp only [streamAppend, joined]
  rw [trimmed_str, String.toList_append, cutChars_short _ _ (by simp; omega)]
  simp

/-- 型が合わないとき（文字列の今の値にオブジェクトが届いた など）は、今の値を混ぜずに届いた値だけで作り直す。 -/
theorem streamAppend_mismatch (limit : Nat) (current incoming : Json) (hn : incoming ≠ .null)
    (h : joined current incoming = none) :
    streamAppend limit current incoming = streamAppend limit .null incoming := by
  cases incoming <;> simp_all [streamAppend, joined]

/-- 今の値が `null` なら必ず足せる（型が合わない作り直しは、もう一度型が合わないことにならない）。 -/
theorem joined_null (incoming : Json) : (joined .null incoming).isSome := by
  cases incoming <;> simp [joined]

/-- 文字列に文字列が届いたら、連結してから `limit` まで切る（切り方は `cutChars` の性質のとおり）。 -/
theorem streamAppend_str (limit : Nat) (a b : String) :
    streamAppend limit (.str a) (.str b) = .str (String.ofList (cutChars limit (a.toList ++ b.toList))) := by
  simp only [streamAppend, joined]; rw [trimmed_str, String.toList_append]

/-- 今の値が `null` か、文字列を足せない値（数・真偽・オブジェクト）なら、届いた文字列だけを `limit` まで切る。 -/
theorem streamAppend_str_fresh (limit : Nat) (current : Json) (b : String)
    (h : current = .null ∨ (∃ x, current = .bool x) ∨ (∃ n, current = .num n) ∨ (∃ o, current = .obj o)) :
    streamAppend limit current (.str b) = .str (String.ofList (cutChars limit b.toList)) := by
  rcases h with h | ⟨_, h⟩ | ⟨_, h⟩ | ⟨_, h⟩ <;> subst h <;> simp [streamAppend, joined, trimmed_str]

/-! ## 続きのページ -/

/-- 続きのページをつないだ項目は「今の項目 + 新しい項目」（`prepend` は逆）で、新しいページの項目が空だったかも返す。 -/
theorem mergePage_items (p : Paging) (current page : Json) (old new : Array Json)
    (ho : get? current p.items = some (.arr old)) (hn : get? page p.items = some (.arr new)) :
    mergePage p current page =
      some (set page p.items (.arr (if p.direction == .prepend then new ++ old else old ++ new)), new.isEmpty) := by
  unfold mergePage; rw [ho, hn]

/-- つないだ項目の数は、今の項目の数と新しい項目の数の足し算（どちらの向きでも、項目を捨てない・重ねない）。 -/
theorem mergePage_size (p : Paging) (old new : Array Json) :
    (if p.direction == .prepend then new ++ old else old ++ new).size = old.size + new.size := by
  split <;> simp [Array.size_append]; omega

/-- どちらかの項目が配列でなければ、つながない（値を残して `invalid page` にする）。 -/
theorem appendPage_invalid (src : Source) (s : St) (page : Json) (p : Paging) (hp : src.paging = some p)
    (h : ∀ old, get? s.value p.items = some (.arr old) → ∀ new, get? page p.items ≠ some (.arr new)) :
    (appendPage src s page).value = s.value ∧ (appendPage src s page).moreError = some { message := "invalid page" } := by
  unfold appendPage
  have : mergePage p s.value page = none := by
    unfold mergePage
    split
    · next old new ho hn => exact absurd hn (h old ho new)
    · rfl
  simp [hp, this]

/-- 項目が 10000 個に届いたら、続きは無いことにする（`loadMore` しても読まない）。 -/
theorem hasMore_cap (src : Source) (s : St) (p : Paging) (hp : src.paging = some p) (items : Array Json)
    (hi : get? s.value p.items = some (.arr items)) (hc : maxPagedItems ≤ items.size) : s.hasMore src = false := by
  unfold St.hasMore; rw [hp]; simp only
  split
  · rfl
  · rw [hi]; simp only; rw [if_neg (by omega)]

end JsonUIDataModel
