/-
  文の中の Markdown の記法（仕様 13.6 節の `format: markdown`・13.7 節の「文の中」）の模型。

  文字はコードポイントの配列で持つ。読む記法は `\` の後の ASCII の記号・コード・自動のリンク `<scheme:…>`・リンク `[文字](URL)`・
  強調の記号（`*`・`_`・`~~`）。強調の組み方は CommonMark の決まり（3 の倍数の決まりを含む）で、閉じから開きを探すのは
  記号ごとの積み上げの上から 32 個まで。埋め込んだ値の ASCII の記号の前には印（U+FFFF）があり、印の直後の記号はどこにあっても
  ただの文字で、印は描かない。

  字句を読む関数（`tokenize`）と組を作る関数（`pair`）は配列の位置で歩くので `partial` で書き、性質は 1 歩ごとの判定
  （記号の開き・閉じ、組になれるか、使う数、値の印）について証明する。
-/
namespace JsonUIMarkdownModel.Inline

def markCp : Nat := 0xFFFF
def star : Nat := 0x2A
def underscore : Nat := 0x5F
def tilde : Nat := 0x7E
def backtick : Nat := 0x60
def backslash : Nat := 0x5C

/-- 空白（強調の前後を見るもの）。全角の空白も入る。 -/
def isSpace (c : Nat) : Bool := c == 0x20 || c == 0x09 || c == 0x0A || c == 0x3000
def isLetter (c : Nat) : Bool := (0x61 ≤ c && c ≤ 0x7A) || (0x41 ≤ c && c ≤ 0x5A)
def isAlnum (c : Nat) : Bool := isLetter c || (0x30 ≤ c && c ≤ 0x39)
/-- ASCII の記号。 -/
def isPunct (c : Nat) : Bool :=
  (0x21 ≤ c && c ≤ 0x2F) || (0x3A ≤ c && c ≤ 0x40) || (0x5B ≤ c && c ≤ 0x60) || (0x7B ≤ c && c ≤ 0x7E)

/-- 値を埋め込む形：ASCII の記号の前に印を置く。 -/
def markValue : List Nat → List Nat
  | [] => []
  | c :: rest => (if isPunct c then [markCp, c] else [c]) ++ markValue rest

/-- 強調の記号の並び。`left` は残りの数、`opens`・`closes` は開き・閉じとして使った数（使った順）。 -/
structure Delim where
  char : Nat
  len : Nat
  canOpen : Bool
  canClose : Bool
  left : Nat
  opens : List Nat := []
  closes : List Nat := []
  deriving Repr, Inhabited

inductive Tok where
  | text (cs : List Nat)
  | delim (d : Delim)
  | code (cs : List Nat)
  | link (url : List Nat) (kids : List Tok)
  deriving Repr, Inhabited

/-! ## 1 歩ごとの判定 -/

/-- 前の文字 `before`・後の文字 `after`（端は `none`）から、開き・閉じになれるか。 -/
def flank (c : Nat) (before after : Option Nat) : Bool × Bool :=
  let o := match after with | some a => !isSpace a | none => false
  let cl := match before with | some b => !isSpace b | none => false
  if c == underscore then
    (o && !(before.map isAlnum).getD false, cl && !(after.map isAlnum).getD false)
  else (o, cl)

/-- 開き `o` と閉じ `c` が組になれるか（`~~` は両方 2 つ以上残っているとき。`*`・`_` は 3 の倍数の決まり）。 -/
def pairs (o c : Delim) : Bool :=
  if c.char == tilde then 2 ≤ o.left && 2 ≤ c.left
  else
    let both := (o.canOpen && o.canClose) || (c.canOpen && c.canClose)
    !(both && (o.len + c.len) % 3 == 0 && !(o.len % 3 == 0 && c.len % 3 == 0))

/-- 組にしたときに使う数（`~~` と、両方に 2 つ以上残っている `*`・`_` は 2＝太字、ほかは 1＝斜体）。 -/
def used (o c : Delim) : Nat :=
  if c.char == tilde || (2 ≤ o.left && 2 ≤ c.left) then 2 else 1

/-! ## 字句 -/

section Lex
variable (cps : Array Nat)

def at? (k : Nat) : Nat := cps[k]?.getD 0

/-- `k` が値の印（印 + ASCII の記号）の始まりか（`to` の手前まで）。 -/
def isMark (k to : Nat) : Bool := at? cps k == markCp && k + 1 < to && isPunct (at? cps (k + 1))

/-- `p` から同じ文字が続く数（`to` まで）。 -/
def run (p to : Nat) : Nat := Id.run do
  let c := at? cps p
  let mut n := 0
  for k in [p:to] do
    if at? cps k == c then n := n + 1 else break
  return n

/-- `lo` から先で、ちょうど `n` 個の逆引用符の並び（両端まで続くもの）の始まり。印の直後の逆引用符は数えない。 -/
def codeClose (lo to n : Nat) : Option Nat := Id.run do
  let mut k := lo
  for _ in [0:to - lo + 1] do
    if k ≥ to then return none
    if isMark cps k to then k := k + 2
    else if at? cps k == backtick then
      let m := run cps k to
      if m == n then return some k
      k := k + m
    else k := k + 1
  return none

/-- `lo` から `to` の文字から値の印を外す。 -/
def unmarked (lo to : Nat) : List Nat := Id.run do
  let mut out := #[]
  let mut k := lo
  for _ in [0:to - lo + 1] do
    if k ≥ to then break
    if isMark cps k to then k := k + 1
    out := out.push (at? cps k)
    k := k + 1
  return out.toList

/-- コードの中身：改行は空白に、両端が空白で空白だけでなければ 1 つずつ外す。 -/
def codeBody (body : List Nat) : List Nat :=
  let b := body.map (fun c => if c == 0x0A then 0x20 else c)
  if 2 ≤ b.length && b.head? == some 0x20 && b.getLast? == some 0x20 && b.any (· != 0x20) then (b.drop 1).dropLast else b

/-- `<scheme:…>` の `>` の位置。 -/
def autolinkEnd (lo to : Nat) : Option Nat := Id.run do
  let mut q := lo
  for _ in [0:to - lo + 1] do
    if q ≥ to then break
    let c := at? cps q
    if c == 0x3E || c == 0x3C || isSpace c then break
    if c == markCp then return none
    q := q + 1
  if q ≥ to || at? cps q != 0x3E then return none
  if !(lo < q && isLetter (at? cps lo)) then return none
  let mut k := lo
  for _ in [0:q - lo + 1] do
    if k < q && (isAlnum (at? cps k) || at? cps k == 0x2B || at? cps k == 0x2E || at? cps k == 0x2D) then k := k + 1 else break
  let scheme := k - lo
  if scheme < 2 || scheme > 32 || k ≥ q || at? cps k != 0x3A then return none
  return some q

/-- `[文字](URL)` の `]`・URL の始まり・`)` の位置。`[` と `]` の間は 500 コードポイントまで。 -/
def linkAt (op to : Nat) : Option (Nat × Nat × Nat) := Id.run do
  let mut level := 1
  let mut k := op + 1
  let mut closed := false
  for _ in [0:to - op + 1] do
    if !(k < to && k - op - 1 ≤ 500) then break
    let c := at? cps k
    if isMark cps k to then k := k + 2
    else if c == backslash && k + 1 < to && isPunct (at? cps (k + 1)) then k := k + 2
    else if c == backtick then
      let n := run cps k to
      match codeClose cps (k + n) to n with
      | some cl => k := cl + n
      | none => k := k + n
    else if c == 0x5B then level := level + 1; k := k + 1
    else if c == 0x5D then
      level := level - 1
      if level == 0 then closed := true; break
      k := k + 1
    else k := k + 1
  if !closed || k + 1 ≥ to || at? cps (k + 1) != 0x28 then return none
  let urlFrom := k + 2
  let mut r := urlFrom
  for _ in [0:to - urlFrom + 1] do
    if r ≥ to || at? cps r == 0x29 then break
    if isMark cps r to then r := r + 2
    else if isSpace (at? cps r) || at? cps r == 0x3C || at? cps r == 0x28 then return none
    else r := r + 1
  if r ≥ to then return none
  return some (k, urlFrom, r)

end Lex

/-! ## 組を作る -/

/-- 積み上げ（上が先頭）の上から 32 個までで、閉じ `c` と組になれる開きの深さ。 -/
def findOpener (toks : Array Tok) (own : List Nat) (c : Delim) : Option Nat :=
  ((own.take 32).zipIdx.find? (fun (i, _) => match toks[i]? with
    | some (.delim o) => pairs o c
    | _ => false)).map (·.2)

def getDelim (toks : Array Tok) (i : Nat) : Delim :=
  match toks[i]? with | some (.delim d) => d | _ => default

def charSlot (c : Nat) : Nat := if c == star then 0 else if c == underscore then 1 else 2

/-- 強調の開きと閉じを組にする（記号ごとの積み上げ。組は交差させず、間の開きは捨てる）。 -/
def pair (toks0 : Array Tok) : Array Tok := Id.run do
  let mut toks := toks0
  let mut stacks : Array (List Nat) := #[[], [], []]
  for i in [0:toks.size] do
    match toks[i]? with
    | some (.delim d0) =>
      let s := charSlot d0.char
      if d0.canClose then
        for _ in [0:d0.len + 1] do
          let c := getDelim toks i
          if c.left == 0 then break
          let own := stacks[s]!
          match findOpener toks own c with
          | none => break
          | some depth =>
            let top := own[depth]!
            let o := getDelim toks top
            let use := used o c
            let mut own' := own.drop depth
            for t in [0:3] do
              if t != s then stacks := stacks.set! t (stacks[t]!.dropWhile (· > top))
            let o' := { o with opens := o.opens ++ [use], left := o.left - use }
            toks := toks.set! top (.delim o')
            toks := toks.set! i (.delim { c with closes := c.closes ++ [use], left := c.left - use })
            if o'.left == 0 then own' := own'.drop 1
            stacks := stacks.set! s own'
      let c := getDelim toks i
      if c.canOpen && c.left > 0 then stacks := stacks.set! s (i :: stacks[s]!)
    | _ => pure ()
  return toks

/-! ## 読む -/

/-- 字句を順に読む（`inLink` ならリンクを作らない）。 -/
partial def tokenize (cps : Array Nat) (lo to : Nat) (inLink : Bool) : List Tok := Id.run do
  let mut toks : Array Tok := #[]
  let mut buf : Array Nat := #[]
  let mut p := lo
  for _ in [0:to - lo + 1] do
    if p ≥ to then break
    let c := at? cps p
    -- 文字のまま足すもの（`some (文字, 数, 次)`）か、トークン（`none` のとき下で読む）
    let lit : Option (Nat × Nat × Nat) :=
      if isMark cps p to then some (at? cps (p + 1), 1, p + 2)
      else if c == backslash && p + 1 < to && isPunct (at? cps (p + 1)) then some (at? cps (p + 1), 1, p + 2)
      else none
    match lit with
    | some (ch, n, nx) =>
      buf := buf ++ (List.replicate n ch).toArray; p := nx
    | none =>
      let found : Option (Tok × Nat) ⊕ (Nat × Nat × Nat) :=
        if c == backtick then
          let n := run cps p to
          match codeClose cps (p + n) to n with
          | some cl => .inl (some (.code (codeBody (unmarked cps (p + n) cl)), cl + n))
          | none => .inr (backtick, n, p + n)
        else if c == 0x3C && !inLink && (autolinkEnd cps (p + 1) to).isSome then
          let q := (autolinkEnd cps (p + 1) to).getD 0
          let body := (List.range (q - p - 1)).map (fun j => at? cps (p + 1 + j))
          .inl (some (.link body [.text body], q + 1))
        else if c == 0x5B && !inLink && (linkAt cps p to).isSome then
          let (textEnd, urlFrom, urlTo) := (linkAt cps p to).getD (0, 0, 0)
          let kids := (pair (tokenize cps (p + 1) textEnd true).toArray).toList
          .inl (some (.link (unmarked cps urlFrom urlTo) kids, urlTo + 1))
        else if c == star || c == underscore || (c == tilde && 2 ≤ run cps p to) then
          let n := run cps p to
          let before := if p > lo then some (at? cps (p - 1)) else none
          let after := if p + n < to then some (at? cps (p + n)) else none
          let (o, cl) := flank c before after
          .inl (some (.delim { char := c, len := n, canOpen := o, canClose := cl, left := n }, p + n))
        else .inr (c, 1, p + 1)
      match found with
      | .inr (ch, n, nx) => buf := buf ++ (List.replicate n ch).toArray; p := nx
      | .inl (some (t, nx)) =>
        if !buf.isEmpty then toks := toks.push (.text buf.toList); buf := #[]
        toks := toks.push t; p := nx
      | .inl none => p := p + 1
  if !buf.isEmpty then toks := toks.push (.text buf.toList)
  return toks.toList

/-! ## 部分にする -/

structure Look where
  bold : Bool
  italic : Bool
  strike : Bool
  code : Bool
  link : Option (List Nat)
  deriving Repr, BEq, Inhabited

structure Span where
  text : List Nat
  look : Look
  deriving Repr, Inhabited

structure Style where
  bold : Int := 0
  italic : Int := 0
  strike : Int := 0
  deriving Repr, Inhabited

def Style.apply (s : Style) (char use : Nat) (sign : Int) : Style :=
  if char == tilde then { s with strike := s.strike + sign }
  else if use == 2 then { s with bold := s.bold + sign }
  else { s with italic := s.italic + sign }

def look (s : Style) (link : Option (List Nat)) (code : Bool) : Look :=
  ⟨s.bold > 0, s.italic > 0, s.strike > 0, code, link⟩

partial def emit (toks : List Tok) (outer : Style) (link : Option (List Nat)) : List Span := Id.run do
  let mut style := outer
  let mut out : Array Span := #[]
  for t in toks do
    match t with
    | .text cs => out := out.push ⟨cs, look style link false⟩
    | .code cs => out := out.push ⟨cs, look style link true⟩
    | .link url kids => out := out ++ (emit kids style (some url)).toArray
    | .delim d =>
      for u in d.closes do style := style.apply d.char u (-1)
      if d.left > 0 then out := out.push ⟨List.replicate d.left d.char, look style link false⟩
      for u in d.opens do style := style.apply d.char u 1
  return out.toList

/-- 見た目とリンクが同じ隣り合う部分をつなぎ、空の部分を捨てる。 -/
def merge (spans : List Span) : List Span :=
  (spans.filter (fun s => !s.text.isEmpty)).foldl (fun acc s =>
    match acc.getLast? with
    | some h => if h.look == s.look then acc.dropLast ++ [⟨h.text ++ s.text, h.look⟩] else acc ++ [s]
    | none => [s]) []

def maxSpans : Nat := 1000

/-- 部分が 1000 を超えたら、999 番目までを残して残りを飾らない 1 つの部分にまとめる（`true` は報告）。 -/
def cap (spans : List Span) : List Span × Bool :=
  if spans.length ≤ maxSpans then (spans, false)
  else (spans.take (maxSpans - 1) ++ [⟨((spans.drop (maxSpans - 1)).map (·.text)).flatten, ⟨false, false, false, false, none⟩⟩], true)

/-- 文の中の記法を読む（CRLF・CR は LF にそろえてから）。 -/
def inline (text : List Nat) : List Span × Bool :=
  let cps := text.toArray
  cap (merge (emit (pair (tokenize cps 0 cps.size false).toArray).toList {} none))

/-! ## 性質 -/

/-- 値だけを読んだとき：印の付いた記号は文字に、印の無い記号があれば `none`（記法として読まれうる）。 -/
def lexPlain : List Nat → Option (List Nat)
  | [] => some []
  | [c] => if isPunct c then none else some [c]
  | c :: d :: rest =>
    if c == markCp && isPunct d then (lexPlain rest).map (d :: ·)
    else if isPunct c then none
    else (lexPlain (d :: rest)).map (c :: ·)

theorem markCp_not_punct : isPunct markCp = false := by decide

theorem markValue_head (v : List Nat) (d : Nat) (rest : List Nat) (h : markValue v = d :: rest) : isPunct d = false := by
  cases v with
  | nil => simp [markValue] at h
  | cons x xs =>
    simp only [markValue] at h
    by_cases hx : isPunct x = true
    · simp only [hx, if_true, List.cons_append, List.singleton_append, List.cons.injEq] at h
      rw [← h.1]; exact markCp_not_punct
    · simp only [hx, Bool.false_eq_true, if_false, List.singleton_append, List.cons.injEq] at h
      rw [← h.1]; simpa using hx

/-- 埋め込んだ値は、どの文字も記法にならずに値のとおりの文字として読める（印の付け方の正しさ）。 -/
theorem markValue_reads_back (v : List Nat) : lexPlain (markValue v) = some v := by
  induction v with
  | nil => simp [markValue, lexPlain]
  | cons x rest ih =>
    by_cases hx : isPunct x = true
    · simp only [markValue, hx, if_true, List.cons_append, List.singleton_append]
      simp [lexPlain, hx, ih]
    · have hx' : isPunct x = false := by simpa using hx
      simp only [markValue, hx', Bool.false_eq_true, if_false, List.singleton_append]
      cases hm : markValue rest with
      | nil => rw [hm] at ih; simp [lexPlain] at ih; subst ih; simp [lexPlain, hx']
      | cons d tail =>
        have hd := markValue_head rest d tail hm
        rw [hm] at ih
        simp [lexPlain, hd, hx', ih]

/-- `~~` は両方 2 つ以上残っていないと組にならず、組にしたら 2 つずつ使う（打ち消しの開きと閉じの数がずれない）。 -/
theorem pairs_tilde (o c : Delim) (hc : c.char = tilde) (h : pairs o c = true) :
    used o c = 2 ∧ 2 ≤ o.left ∧ 2 ≤ c.left := by
  simp [pairs, used, hc] at *
  exact h

/-- 使う数は、開きと閉じの残りのどちらも超えない（`*`・`_` で残りが 1 以上なら）。 -/
theorem used_le (o c : Delim) (ho : 1 ≤ o.left) (hc : 1 ≤ c.left) (hp : pairs o c = true) :
    used o c ≤ o.left ∧ used o c ≤ c.left := by
  have hp2 := hp
  unfold used
  split
  · next h =>
    simp only [Bool.or_eq_true, beq_iff_eq, Bool.and_eq_true, decide_eq_true_eq] at h
    rcases h with h | h
    · have := pairs_tilde o c h hp2; omega
    · omega
  · omega

/-- 組になれるかは、開きと閉じを入れ替えても同じ（`*`・`_`。3 の倍数の決まりは長さの和と両方の性質だけで決まる）。 -/
theorem pairs_symm (o c : Delim) (ho : o.char ≠ tilde) (hc : c.char ≠ tilde) : pairs o c = pairs c o := by
  simp only [pairs, beq_iff_eq, ho, hc, if_false, Nat.add_comm o.len c.len]
  cases o.canOpen <;> cases o.canClose <;> cases c.canOpen <;> cases c.canClose <;> simp [Bool.and_comm]

/-- 空白の前後では開き・閉じにならない（`a * b` の `*` は文字）。 -/
theorem flank_space (c : Nat) (b a : Nat) (hb : isSpace b = true) (ha : isSpace a = true) :
    flank c (some b) (some a) = (false, false) := by
  simp [flank, hb, ha]

/-- `_` は前後が英数字なら開きにも閉じにもならない（`snake_case`）。 -/
theorem flank_snake (b a : Nat) (hb : isAlnum b = true) (ha : isAlnum a = true) :
    flank underscore (some b) (some a) = (false, false) := by
  simp [flank, hb, ha]

end JsonUIMarkdownModel.Inline
