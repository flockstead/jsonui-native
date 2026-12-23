/-
  `markdown`（仕様 13.7 節）の、行をかたまり（段落・見出し・箇条書き・コードの囲み・区切り線）に分ける規則の模型と、証明した性質。
  Swift の `JsonUIMarkdown.BlockParser`・Kotlin の `JsonUIMarkdown` と同じ順で判定する。

  ・CRLF と CR は LF にそろえて行に分ける
  ・空白だけの行は飛ばす。行ごとに、コードの囲み → 見出し → 区切り線 → 箇条書きの項目 → 段落の順に見る
  ・段落は、空行か、囲み・見出し・区切り線・項目の行（割り込み）までの行を、頭と末尾の空白を外して改行でつなぐ
  ・箇条書きは、同じ印の項目が続く間。間の空行は、次が同じ印の項目なら飛ばす。項目の後ろの割り込まない行は、その項目の続き
  ・コードの囲みは、同じ文字で開きと同じ数以上の閉じまで。中の行は、開きの字下げ（空白 3 つまで）だけ頭の空白を外してそのまま

  文の中の記法（強調・リンク・コード）は模型の外。差分テストの表は、記号を含まない文字だけで作る。
-/
namespace JsonUIMarkdownModel

abbrev Line := List Char

def isSp (c : Char) : Bool := c == ' ' || c == '\t'

def indent (l : Line) : Nat := (l.takeWhile isSp).length

def isBlank (l : Line) : Bool := l.all isSp

def trim (l : Line) : Line := ((l.dropWhile isSp).reverse.dropWhile isSp).reverse

/-- `l` の `from` から続く `c` の数。 -/
def run (l : Line) (from_ : Nat) (c : Char) : Nat := ((l.drop from_).takeWhile (· == c)).length

structure Fence where
  char : Char
  length : Nat
  indent : Nat
  language : Option String
  deriving Repr, BEq

def fence (l : Line) : Option Fence :=
  let ind := indent l
  if ind ≤ 3 ∧ ind < l.length then
    let c := l[ind]!
    if c == '`' || c == '~' then
      let n := run l ind c
      if n ≥ 3 then
        let info := trim (l.drop (ind + n))
        if c == '`' && info.contains '`' then none
        else
          let word := info.takeWhile (fun x => !isSp x)
          some { char := c, length := n, indent := ind, language := if word.isEmpty then none else some (String.ofList word) }
      else none
    else none
  else none

def closes (l : Line) (open_ : Fence) : Bool :=
  let ind := indent l
  let n := run l ind open_.char
  decide (ind ≤ 3) && decide (n ≥ open_.length) && (l.drop (ind + n)).all isSp

def heading (l : Line) : Option (Nat × Line) :=
  let ind := indent l
  let n := run l ind '#'
  if ind ≤ 3 ∧ 1 ≤ n ∧ n ≤ 6 then
    let rest := ind + n
    if rest < l.length ∧ !isSp l[rest]! then none
    else
      let content := trim (l.drop rest)
      let stripped := (content.reverse.dropWhile (· == '#')).reverse
      let content := match stripped.getLast? with
        | none => trim stripped
        | some x => if isSp x then trim stripped else content
      some (n, content)
  else none

/-- 区切り線の印を数える（空白は飛ばし、ほかの文字があれば `none`）。 -/
def breakCount : Line → Option Char → Nat → Option Nat
  | [], _, n => some n
  | c :: rest, mark, n =>
    if isSp c then breakCount rest mark n
    else if (c == '-' || c == '*' || c == '_') && (mark.isNone || mark == some c) then breakCount rest (some c) (n + 1)
    else none

def isBreak (l : Line) : Bool :=
  decide (indent l ≤ 3) && match breakCount l none 0 with | some n => decide (n ≥ 3) | none => false

structure Item where
  kind : Char
  ordered : Bool
  start : Nat
  content : Line
  deriving Repr, BEq

/-- 数字の並びの値（数字だけを渡すので、1 桁は 0〜9。`min 9` は証明のため）。 -/
def digitValue (d : Char) : Nat := min 9 (d.toNat - '0'.toNat)

def digitsValue (ds : Line) : Nat := ds.foldl (fun n d => n * 10 + digitValue d) 0

/-- 項目の印（印の後ろの位置・印の種類・番号付きか・最初の番号）。 -/
def marker (l : Line) (ind : Nat) : Option (Nat × Char × Bool × Nat) :=
  let c := l[ind]!
  if c == '-' || c == '*' || c == '+' then some (ind + 1, c, false, 0)
  else
    let ds := (l.drop ind).takeWhile Char.isDigit
    let n := min ds.length 10
    if 1 ≤ n ∧ n ≤ 9 ∧ ind + n < l.length then
      let d := l[ind + n]!
      if d == '.' || d == ')' then some (ind + n + 1, d, true, digitsValue (ds.take n)) else none
    else none

def item (l : Line) : Option Item :=
  let ind := indent l
  if ind ≤ 3 ∧ ind < l.length then
    match marker l ind with
    | none => none
    | some (after, kind, ordered, start) =>
      if after < l.length ∧ !isSp l[after]! then none
      else some { kind, ordered, start, content := trim (l.drop after) }
  else none

def interrupts (l : Line) : Bool := (fence l).isSome || (heading l).isSome || isBreak l || (item l).isSome

inductive Block where
  | paragraph (text : Line)
  | heading (level : Nat) (text : Line)
  | list (ordered : Bool) (start : Nat) (items : List Line)
  | code (text : String) (language : Option String)
  | divider
  deriving Repr, BEq

/-- 段落の続きの行（空行か割り込みの行まで）。 -/
def paraRest : List Line → List Line × List Line
  | [] => ([], [])
  | l :: rest => if isBlank l || interrupts l then ([], l :: rest) else
    let (taken, after) := paraRest rest
    (trim l :: taken, after)

def joinLines : List Line → Line
  | [] => []
  | [l] => l
  | l :: rest => l ++ ['\n'] ++ joinLines rest

/-- 箇条書きの残りの行。`items` は読み終えた項目（後ろから）、`current` は読んでいる項目。 -/
def listLoop (kind : Char) : Nat → List Line → Line → List Line → List Line × List Line
  | 0, items, current, lines => ((current :: items).reverse, lines)
  | _ + 1, items, current, [] => ((current :: items).reverse, [])
  | fuel + 1, items, current, l :: rest =>
    if isBlank l then
      let after := rest.dropWhile isBlank
      match after with
      | a :: _ =>
        match item a with
        | some it => if it.kind == kind && !isBreak a then listLoop kind fuel items current after
          else ((current :: items).reverse, l :: rest)
        | none => ((current :: items).reverse, l :: rest)
      | [] => ((current :: items).reverse, l :: rest)
    else match item l with
      | some it =>
        if !isBreak l then
          if it.kind != kind then ((current :: items).reverse, l :: rest)
          else listLoop kind fuel (current :: items) it.content rest
        else if interrupts l then ((current :: items).reverse, l :: rest)
        else listLoop kind fuel items (current ++ ['\n'] ++ trim l) rest
      | none =>
        if interrupts l then ((current :: items).reverse, l :: rest)
        else listLoop kind fuel items (current ++ ['\n'] ++ trim l) rest

/-- コードの囲みの中の行と、残りの行。 -/
def codeBody (open_ : Fence) : List Line → List Line × List Line
  | [] => ([], [])
  | l :: rest => if closes l open_ then ([], rest) else
    let drop := min ((l.takeWhile (· == ' ')).length) open_.indent
    let (body, after) := codeBody open_ rest
    (l.drop drop :: body, after)

def joinText : List Line → String
  | [] => ""
  | [l] => String.ofList l
  | l :: rest => String.ofList l ++ "\n" ++ joinText rest

def parseLines : Nat → List Line → List Block
  | 0, _ => []
  | _ + 1, [] => []
  | fuel + 1, l :: rest =>
    if isBlank l then parseLines fuel rest
    else match fence l with
    | some f =>
      let r := codeBody f rest
      .code (joinText r.1) f.language :: parseLines fuel r.2
    | none => match heading l with
      | some (n, content) => .heading n content :: parseLines fuel rest
      | none => if isBreak l then .divider :: parseLines fuel rest
        else match item l with
        | some it =>
          let r := listLoop it.kind rest.length [] it.content rest
          .list it.ordered it.start r.1 :: parseLines fuel r.2
        | none =>
          let r := paraRest rest
          .paragraph (joinLines (trim l :: r.1)) :: parseLines fuel r.2

/-- CRLF と CR を LF にそろえる。 -/
def normalize : List Char → List Char
  | [] => []
  | '\r' :: '\n' :: rest => '\n' :: normalize rest
  | '\r' :: rest => '\n' :: normalize rest
  | c :: rest => c :: normalize rest

def splitLines (s : List Char) : List Line := (s.splitOn '\n')

def parse (s : String) : List Block :=
  let lines := splitLines (normalize s.toList)
  parseLines (lines.length + 1) lines

/-! ## 証明した性質 -/

/-- 見出しの段は 1〜6。 -/
theorem heading_level (l : Line) (n : Nat) (c : Line) (h : heading l = some (n, c)) : 1 ≤ n ∧ n ≤ 6 := by
  unfold heading at h
  dsimp only at h
  split at h
  · next hc =>
    split at h
    · cases h
    · cases h; omega
  · cases h

theorem fold_lt (ds : Line) (acc : Nat) :
    ds.foldl (fun n d => n * 10 + digitValue d) acc < (acc + 1) * 10 ^ ds.length := by
  induction ds generalizing acc with
  | nil => simp
  | cons d rest ih =>
    simp only [List.foldl_cons, List.length_cons]
    have h1 := ih (acc * 10 + digitValue d)
    have h2 : digitValue d ≤ 9 := Nat.min_le_left _ _
    have h3 : (acc * 10 + digitValue d + 1) * 10 ^ rest.length ≤ (acc + 1) * 10 ^ (rest.length + 1) := by
      rw [Nat.pow_succ]
      have : acc * 10 + digitValue d + 1 ≤ (acc + 1) * 10 := by omega
      calc (acc * 10 + digitValue d + 1) * 10 ^ rest.length ≤ ((acc + 1) * 10) * 10 ^ rest.length :=
            Nat.mul_le_mul_right _ this
        _ = (acc + 1) * (10 ^ rest.length * 10) := by rw [Nat.mul_assoc, Nat.mul_comm 10]
    omega

theorem digitsValue_lt (ds : Line) : digitsValue ds < 10 ^ ds.length := by
  have := fold_lt ds 0
  simpa [digitsValue] using this

theorem marker_start_lt (l : Line) (ind a : Nat) (k : Char) (o : Bool) (s : Nat) (h : marker l ind = some (a, k, o, s)) :
    s < 10 ^ 9 := by
  unfold marker at h
  dsimp only at h
  split at h
  · cases h; decide
  · split at h
    · split at h
      · next hn =>
        cases h
        have := digitsValue_lt (((l.drop ind).takeWhile Char.isDigit).take
          (min ((l.drop ind).takeWhile Char.isDigit).length 10))
        have hp := Nat.pow_le_pow_right (n := 10) (by decide)
          (show (((l.drop ind).takeWhile Char.isDigit).take
            (min ((l.drop ind).takeWhile Char.isDigit).length 10)).length ≤ 9 by simp only [List.length_take]; omega)
        omega
      · cases h
    · cases h

/-- 番号付きの箇条書きの最初の番号は 10 億より小さい（9 桁まで。番号を足しても 64 ビットの整数であふれない）。 -/
theorem item_start_lt (l : Line) (it : Item) (h : item l = some it) : it.start < 10 ^ 9 := by
  unfold item at h
  dsimp only at h
  split at h
  · split at h
    · cases h
    · next a k o s hm =>
      split at h
      · cases h
      · cases h; exact marker_start_lt l _ a k o s hm
  · cases h

/-- 空白だけの文章は、かたまりを作らない。 -/
theorem parseLines_blank (fuel : Nat) (lines : List Line) (h : ∀ l ∈ lines, isBlank l) : parseLines fuel lines = [] := by
  induction lines generalizing fuel with
  | nil => cases fuel <;> rfl
  | cons l rest ih =>
    cases fuel with
    | zero => rfl
    | succ f =>
      simp only [parseLines, h l (by simp), if_true]
      exact ih f (fun x hx => h x (by simp [hx]))

/-- 囲みの中の行は、閉じが無ければ全部コードの中身になる（文書の終わりまで。ほかのかたまりとして読まない）。 -/
theorem codeBody_unclosed (f : Fence) (lines : List Line) (h : ∀ l ∈ lines, closes l f = false) :
    (codeBody f lines).2 = [] ∧ (codeBody f lines).1.length = lines.length := by
  induction lines with
  | nil => simp [codeBody]
  | cons l rest ih =>
    have hl := h l (by simp)
    have ih' := ih (fun x hx => h x (by simp [hx]))
    simp only [codeBody, hl, Bool.false_eq_true, if_false]
    exact ⟨ih'.1, by simp [ih'.2]⟩

/-- 字下げの無い囲みの中身は、行をそのまま（空白も外さずに）持つ。 -/
theorem codeBody_verbatim (f : Fence) (h0 : f.indent = 0) (lines : List Line) (h : ∀ l ∈ lines, closes l f = false) :
    (codeBody f lines).1 = lines := by
  induction lines with
  | nil => simp [codeBody]
  | cons l rest ih =>
    have hl := h l (by simp)
    simp only [codeBody, hl, Bool.false_eq_true, if_false, h0, Nat.min_zero, List.drop_zero]
    rw [ih (fun x hx => h x (by simp [hx]))]

theorem codeBody_le (f : Fence) (ls : List Line) : (codeBody f ls).2.length ≤ ls.length := by
  induction ls with
  | nil => simp [codeBody]
  | cons l rest ih =>
    unfold codeBody
    split
    · simp
    · simp only [List.length_cons]; omega

theorem paraRest_le (ls : List Line) : (paraRest ls).2.length ≤ ls.length := by
  induction ls with
  | nil => simp [paraRest]
  | cons l rest ih =>
    unfold paraRest
    split
    · simp
    · simp only [List.length_cons]; omega

theorem listLoop_le (k : Char) (fuel : Nat) (items : List Line) (cur : Line) (ls : List Line) :
    (listLoop k fuel items cur ls).2.length ≤ ls.length := by
  induction fuel generalizing items cur ls with
  | zero => simp [listLoop]
  | succ f ih =>
    cases ls with
    | nil => simp [listLoop]
    | cons l rest =>
      have hd : (rest.dropWhile isBlank).length ≤ rest.length := by
        have := List.takeWhile_append_dropWhile (p := isBlank) (l := rest)
        have h2 := congrArg List.length this
        simp only [List.length_append] at h2
        omega
      unfold listLoop
      dsimp only
      repeat' split
      all_goals first
        | (simp; done)
        | (refine Nat.le_trans (ih _ _ _) ?_; simp only [List.length_cons]; omega)

/-- 燃料（読む回数の上限）は行の数より多ければ足りる：それ以上増やしても結果は変わらない（どの行も読み残さない）。 -/
theorem parseLines_stable : ∀ (fuel : Nat) (lines : List Line), lines.length < fuel →
    parseLines fuel lines = parseLines (fuel + 1) lines
  | 0, _, h => absurd h (Nat.not_lt_zero _)
  | f + 1, [], _ => rfl
  | f + 1, l :: rest, h => by
    have hr : rest.length < f + 1 := by simp only [List.length_cons] at h; omega
    have hr' : ∀ xs : List Line, xs.length ≤ rest.length → xs.length < f := by
      intro xs hx; simp only [List.length_cons] at h; omega
    rw [parseLines, parseLines]
    dsimp only
    split
    · exact parseLines_stable f rest (hr' rest (Nat.le_refl _))
    · split
      · rw [parseLines_stable f _ (hr' _ (codeBody_le _ _))]
      · split
        · rw [parseLines_stable f rest (hr' rest (Nat.le_refl _))]
        · split
          · rw [parseLines_stable f rest (hr' rest (Nat.le_refl _))]
          · split
            · rw [parseLines_stable f _ (hr' _ (listLoop_le _ _ _ _ _))]
            · rw [parseLines_stable f _ (hr' _ (paraRest_le _))]

end JsonUIMarkdownModel
