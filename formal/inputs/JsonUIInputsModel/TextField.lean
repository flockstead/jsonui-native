/-
  `textField` の入力の受け付け（仕様 13.1 節）の模型と、証明した性質。Swift・Kotlin の `JsonUIComponent.TextField` の
  `edit`・`accept`・`syncsDisplay` と同じ判定。文字はコードポイントの列（`List Nat`）で持つ（正規化しない）。

  ・`edit`：今の表示と同じなら書かない。`maxLength` を超える入力は受け付けない。ただし今より短くなる入力は受け付ける
  ・`accept`：受け付けたら書き、受け付けないなら表示を戻す（変換中は戻さない）
  ・`syncsDisplay`：`bind` の値が変わったら表示を合わせる。変換中は、ほかのアクションが書いたときだけ合わせる
-/
namespace JsonUIInputsModel

abbrev Text := List Nat

def edit (maxLength : Option Nat) (input current : Text) : Option Text :=
  if input = current then none
  else match maxLength with
    | some m => if input.length > m ∧ input.length ≥ current.length then none else some input
    | none => some input

structure Acceptance where
  write : Option Text
  revert : Option Text
  deriving Repr, DecidableEq

def accept (maxLength : Option Nat) (input current : Text) (composing : Bool) : Acceptance :=
  if input = current then ⟨none, none⟩
  else match edit maxLength input current with
    | none => ⟨none, if composing then none else some current⟩
    | some w => ⟨some w, none⟩

def syncsDisplay (shown value : Text) (composing outside : Bool) : Bool :=
  if shown = value then false else !composing || outside

/-! ## 欄の動き（レンダラが `accept`・`syncsDisplay` のとおりに書き・表示を戻したときの、値・表示・変換中の移り変わり） -/

structure Field where
  stored : Text
  shown : Text
  composing : Bool

inductive Event where
  /-- 欄に `input` が打たれた（`composing` は変換中か）。 -/
  | type (input : Text) (composing : Bool)
  /-- `bind` の値が `value` に変わった（`outside` はその欄の入力・`onChange` の列でないアクションが書いたか）。 -/
  | write (value : Text) (outside : Bool)

def step (maxLength : Option Nat) (f : Field) : Event → Field
  | .type input composing =>
    let a := accept maxLength input f.stored composing
    match a.write with
    | some w => { stored := w, shown := input, composing }
    | none => { stored := f.stored, shown := a.revert.getD input, composing }
  | .write value outside =>
    if syncsDisplay f.shown value f.composing outside then
      { stored := value, shown := value, composing := f.composing && !outside }
    else { stored := value, shown := f.shown, composing := f.composing }

/-! ## 証明した性質 -/

/-- 値が `maxLength` に収まっていれば、受け付けた入力も収まる（打って上限を超えることはない）。 -/
theorem edit_within (m : Nat) (input current w : Text) (hc : current.length ≤ m) (h : edit (some m) input current = some w) :
    w.length ≤ m := by
  unfold edit at h
  split at h
  · cases h
  · simp only at h
    split at h
    · cases h
    · next hn => cases h; omega

/-- 今より短くなる入力は、上限があっても受け付ける（値がすでに上限を超えていても消せる）。 -/
theorem edit_shorter (mx : Option Nat) (input current : Text) (h : input.length < current.length) :
    edit mx input current = some input := by
  have hne : input ≠ current := fun e => by rw [e] at h; omega
  unfold edit
  simp only [hne, if_false]
  cases mx with
  | none => rfl
  | some m => simp only; rw [if_neg]; omega

/-- 受け付けるのは、書く文字列が打たれた入力そのもの（切ったり直したりしない）。 -/
theorem edit_some (mx : Option Nat) (input current w : Text) (h : edit mx input current = some w) : w = input ∧ input ≠ current := by
  unfold edit at h
  split at h
  · cases h
  · next hne =>
    cases mx with
    | none => cases h; exact ⟨rfl, hne⟩
    | some m =>
      simp only at h
      split at h
      · cases h
      · cases h; exact ⟨rfl, hne⟩

/-- 変換中は表示を戻さない（未確定の文字を壊さない）。 -/
theorem accept_composing (mx : Option Nat) (input current : Text) : (accept mx input current true).revert = none := by
  unfold accept
  split
  · rfl
  · split <;> rfl

/-- 書くか戻すかのどちらか一方だけ。 -/
theorem accept_exclusive (mx : Option Nat) (input current : Text) (c : Bool) :
    (accept mx input current c).write = none ∨ (accept mx input current c).revert = none := by
  unfold accept
  split
  · simp
  · split <;> simp

/-- 欄の不変条件：変換中でなければ、表示はいつも値と同じ（打った文字が消える・古い値が出たままになることがない）。 -/
def Field.ok (f : Field) : Prop := f.composing = false → f.shown = f.stored

theorem step_ok (mx : Option Nat) (f : Field) (e : Event) (h : f.ok) : (step mx f e).ok := by
  unfold Field.ok at *
  cases e with
  | type input composing =>
    unfold step accept
    dsimp only
    by_cases hs : input = f.stored
    · simp only [hs, if_true]
      intro hc; simp
    · simp only [hs, if_false]
      cases he : edit mx input f.stored with
      | none =>
        simp only
        intro hc
        simp [hc]
      | some w =>
        simp only
        intro _
        exact ((edit_some _ _ _ _ he).1).symm
  | write value outside =>
    unfold step syncsDisplay
    dsimp only
    by_cases hs : f.shown = value
    · simp only [hs, if_true, Bool.false_eq_true, if_false]
      intro _; trivial
    · simp only [hs, if_false]
      cases hc : f.composing
      · simp
      · cases outside
        · simp [hc]
        · simp

/-- どんな打ち方・書き方の列のあとでも、変換中でなければ表示は値と同じ。 -/
theorem run_ok (mx : Option Nat) (es : List Event) (f : Field) (h : f.ok) : (es.foldl (step mx) f).ok := by
  induction es generalizing f with
  | nil => exact h
  | cons e rest ih => exact ih _ (step_ok mx f e h)

end JsonUIInputsModel
