/-
  `picker` の選択肢と選択（仕様 13.1 節）の模型。

  - `options` の読み方：オブジェクトでない要素、`value` が文字列・数値・bool でない要素、`value` が前の要素と式の `==` で
    等しい要素は報告して除く。1000 個を超えた分は `options` に 1 回報告して読まない。`label` は無い・`null` なら `value` を
    埋め込みの形で、配列・オブジェクトなら報告して同じく `value`。
  - 選んでいる選択肢（`selectedIndex`）：`bind` の値と `==` で等しい `value` の選択肢。
  - 選ぶ（`select`）：範囲の外の添字・今の値と等しい値なら書かない。

  数値は 1/4 刻みの整数 `q`（値は q/4）で持つ。`negZero` は JSON の `-0` を表すだけで、`==` では 0 と同じ。
-/
namespace JsonUIInputsModel.Picker

/-- JSON の値（選択肢と `bind` の値に出るもの）。 -/
inductive Val where
  | str (cs : List Nat)
  | num (q : Int) (negZero : Bool)
  | bool (b : Bool)
  | null
  | arr
  | obj
  deriving Repr, Inhabited

/-- 式の `==`（5.3 節）。文字列はコードポイントの並び、数値は値（`-0` と `0` は等しい）、型が違えば等しくない。 -/
def Val.same : Val → Val → Bool
  | .str a, .str b => a == b
  | .num a _, .num b _ => a == b
  | .bool a, .bool b => a == b
  | _, _ => false

/-- 選択肢の `value` に使える値か（文字列・数値・bool）。 -/
def Val.scalar : Val → Bool
  | .str _ | .num _ _ | .bool _ => true
  | _ => false

theorem Val.same_refl (a : Val) (h : a.scalar = true) : a.same a = true := by
  cases a <;> simp_all [Val.same, Val.scalar]

/-- `options` の要素。`value`・`label` の `none` は書いていないこと。 -/
inductive Item where
  | notObject
  | object (value : Option Val) (label : Option Val)
  deriving Repr, Inhabited

/-- 数値を埋め込みの形（4 節）にする。q/4 は小数 2 桁まで。 -/
def numText (q : Int) : String :=
  let sign := if q < 0 then "-" else ""
  let a := q.natAbs
  let whole := toString (a / 4)
  match a % 4 with
  | 1 => sign ++ whole ++ ".25"
  | 2 => sign ++ whole ++ ".5"
  | 3 => sign ++ whole ++ ".75"
  | _ => if a = 0 then "0" else sign ++ whole

/-- 埋め込みの文字（文字列はそのまま、数値は 4 節の形、bool は true / false）。 -/
def embed : Val → List Nat
  | .str cs => cs
  | .num q _ => (numText q).toList.map Char.toNat
  | .bool b => (if b then "true" else "false").toList.map Char.toNat
  | _ => []

structure Option' where
  value : Val
  label : List Nat
  deriving Repr, Inhabited

def maxOptions : Nat := 1000

/-- 1 つの要素を読む。前に残した選択肢 `kept` と比べて、足すものと報告を返す。 -/
def readItem (kept : List Option') (i : Nat) : Item → Option Option' × List String
  | .notObject => (none, [s!"options.{i}"])
  | .object none _ => (none, [s!"options.{i}.value"])
  | .object (some v) label =>
    if !v.scalar then (none, [s!"options.{i}.value"])
    else if kept.any (fun o => o.value.same v) then (none, [s!"options.{i}.value"])
    else
      match label with
      | none | some .null => (some ⟨v, embed v⟩, [])
      | some .arr | some .obj => (some ⟨v, embed v⟩, [s!"options.{i}.label"])
      | some l => (some ⟨v, embed l⟩, [])

/-- 添字 `i` から順に読む。 -/
def readFrom (kept : List Option') (i : Nat) : List Item → List Option' × List String
  | [] => (kept, [])
  | it :: rest =>
    let r := readItem kept i it
    let kept' := match r.1 with
      | some o => kept ++ [o]
      | none => kept
    let tail := readFrom kept' (i + 1) rest
    (tail.1, r.2 ++ tail.2)

/-- `options` を読む。報告は `props.` を除いた場所。 -/
def parse (items : List Item) : List Option' × List String :=
  let over := if items.length > maxOptions then ["options"] else []
  let r := readFrom [] 0 (items.take maxOptions)
  (r.1, over ++ r.2)

/-- 選んでいる選択肢の添字。`null`・どれとも等しくない値は `none`。配列・オブジェクトは報告して `none`。 -/
def selectedIndex (value : Val) (opts : List Option') : Option Nat × Bool :=
  match value with
  | .null => (none, false)
  | .arr | .obj => (none, true)
  | v => (opts.findIdx? (fun o => o.value.same v), false)

/-- `index` の選択肢を選んだときに書く値。`none` は書かない。 -/
def select (opts : List Option') (index : Int) (current : Val) : Option Val :=
  if h : 0 ≤ index ∧ index.toNat < opts.length then
    let v := (opts[index.toNat]'h.2).value
    if v.same current then none else some v
  else none

/-! ## 性質 -/

/-- どの 2 つの選択肢の値も `==` で等しくない。 -/
def Distinct : List Option' → Prop
  | [] => True
  | o :: rest => (∀ p ∈ rest, o.value.same p.value = false) ∧ Distinct rest

theorem distinct_append (xs : List Option') (o : Option')
    (hx : Distinct xs) (hn : xs.any (fun p => p.value.same o.value) = false) : Distinct (xs ++ [o]) := by
  induction xs with
  | nil => simp [Distinct]
  | cons p rest ih =>
    simp only [List.any_cons, Bool.or_eq_false_iff] at hn
    obtain ⟨h1, h2⟩ := hx
    rw [List.cons_append]
    refine ⟨?_, ih h2 hn.2⟩
    intro q hq
    simp only [List.mem_append, List.mem_singleton] at hq
    rcases hq with hq | rfl
    · exact h1 q hq
    · exact hn.1

theorem readItem_value (kept : List Option') (i : Nat) (it : Item) (o : Option')
    (h : (readItem kept i it).1 = some o) :
    o.value.scalar = true ∧ kept.any (fun p => p.value.same o.value) = false := by
  cases it with
  | notObject => simp [readItem] at h
  | object v label =>
    cases v with
    | none => simp [readItem] at h
    | some v =>
      simp only [readItem] at h
      by_cases hs : v.scalar = true
      · by_cases hk : kept.any (fun p => p.value.same v) = true
        · simp [hs, hk] at h
        · simp only [hs, hk, Bool.not_true, Bool.false_eq_true, if_false] at h
          have hk' : kept.any (fun p => p.value.same v) = false := by simpa using hk
          split at h <;> (simp only [Option.some.injEq] at h; subst h; exact ⟨hs, hk'⟩)
      · simp [hs] at h

theorem readFrom_scalar (kept : List Option') (i : Nat) (items : List Item)
    (hk : ∀ o ∈ kept, o.value.scalar = true) : ∀ o ∈ (readFrom kept i items).1, o.value.scalar = true := by
  induction items generalizing kept i with
  | nil => simpa [readFrom] using hk
  | cons it rest ih =>
    simp only [readFrom]
    apply ih
    split
    · next o ho =>
      intro p hp
      simp only [List.mem_append, List.mem_singleton] at hp
      rcases hp with hp | rfl
      · exact hk p hp
      · exact (readItem_value kept i it p ho).1
    · exact hk

theorem readFrom_distinct (kept : List Option') (i : Nat) (items : List Item)
    (hk : Distinct kept) : Distinct (readFrom kept i items).1 := by
  induction items generalizing kept i with
  | nil => simpa [readFrom] using hk
  | cons it rest ih =>
    simp only [readFrom]
    apply ih
    split
    · next o ho => exact distinct_append kept o hk (readItem_value kept i it o ho).2
    · exact hk

/-- 読んだ選択肢の値はどれも `==` で等しくない（だから `bind` の値に当たる選択肢は高々 1 つ）。 -/
theorem parse_distinct (items : List Item) : Distinct (parse items).1 :=
  readFrom_distinct [] 0 _ trivial

/-- 読んだ選択肢の値はどれも文字列・数値・bool。 -/
theorem parse_scalar (items : List Item) : ∀ o ∈ (parse items).1, o.value.scalar = true :=
  readFrom_scalar [] 0 _ (by simp)

theorem readFrom_length (kept : List Option') (i : Nat) (items : List Item) :
    (readFrom kept i items).1.length ≤ kept.length + items.length := by
  induction items generalizing kept i with
  | nil => simp [readFrom]
  | cons it rest ih =>
    simp only [readFrom, List.length_cons]
    split
    · next o _ => have := ih (kept ++ [o]) (i + 1); simp at this; omega
    · have := ih kept (i + 1); omega

/-- 選択肢は 1000 個まで。 -/
theorem parse_length (items : List Item) : (parse items).1.length ≤ maxOptions := by
  have := readFrom_length [] 0 (items.take maxOptions)
  simp only [List.length_nil, Nat.zero_add, List.length_take] at this
  simp only [parse]; omega

theorem findIdx_distinct (opts : List Option') (hd : Distinct opts) (hs : ∀ o ∈ opts, o.value.scalar = true)
    (k : Nat) (hk : k < opts.length) :
    opts.findIdx? (fun o => o.value.same (opts[k]'hk).value) = some k := by
  induction opts generalizing k with
  | nil => simp at hk
  | cons p rest ih =>
    obtain ⟨h1, h2⟩ := hd
    cases k with
    | zero =>
      simp [List.findIdx?_cons, Val.same_refl _ (hs p (by simp))]
    | succ k =>
      have hk' : k < rest.length := by simpa using hk
      have hp : p.value.same (rest[k]'hk').value = false := h1 _ (List.getElem_mem hk')
      have := ih h2 (fun o ho => hs o (by simp [ho])) k hk'
      simp [List.findIdx?_cons, hp, this]

/-- 選んだ値を書いた後は、その選択肢を選んでいることになる（読んだ選択肢なら）。 -/
theorem select_then_selected (items : List Item) (index : Int) (current v : Val)
    (h : select (parse items).1 index current = some v) :
    ∃ k : Nat, index = (k : Int) ∧ (selectedIndex v (parse items).1).1 = some k := by
  simp only [select] at h
  split at h
  · next hb =>
    split at h
    · simp at h
    · simp only [Option.some.injEq] at h
      subst h
      refine ⟨index.toNat, by omega, ?_⟩
      have hsc := parse_scalar items _ (List.getElem_mem hb.2)
      have hf := findIdx_distinct _ (parse_distinct items) (parse_scalar items) _ hb.2
      revert hsc hf
      generalize ((parse items).1[index.toNat]'hb.2).value = w
      intro hsc hf
      cases w <;> simp_all [selectedIndex, Val.scalar]
  · simp at h

/-- 今選んでいる選択肢を選び直しても書かない（`onChange` も実行しない）。 -/
theorem select_same (opts : List Option') (hs : ∀ o ∈ opts, o.value.scalar = true) (k : Nat) (hk : k < opts.length) :
    select opts k (opts[k]'hk).value = none := by
  have hk' : 0 ≤ (k : Int) ∧ (k : Int).toNat < opts.length := by simp [hk]
  simp only [select, dif_pos hk']
  simp [Val.same_refl _ (hs _ (List.getElem_mem hk))]

/-- 書いた値は今の値と `==` で等しくない（書けば必ず変わる）。 -/
theorem select_changes (opts : List Option') (index : Int) (current v : Val)
    (h : select opts index current = some v) : v.same current = false := by
  simp only [select] at h
  split at h
  · split at h
    · simp at h
    · next hn => simp only [Option.some.injEq] at h; subst h; simpa using hn
  · simp at h

/-- 範囲の外の添字では書かない。 -/
theorem select_outside (opts : List Option') (index : Int) (current : Val)
    (h : index < 0 ∨ opts.length ≤ index.toNat) : select opts index current = none := by
  simp only [select]
  split
  · omega
  · rfl

end JsonUIInputsModel.Picker
