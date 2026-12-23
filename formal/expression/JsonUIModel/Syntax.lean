/-
  式の構文（仕様 5.1・5.2）：字句と、優先順位のついた構文木。
  構文解析は終わることを証明しない（`partial`）。評価（Eval.lean）は全域関数。
-/
import JsonUIModel.Value

namespace JsonUIModel

inductive BinOp where
  | add | sub | mul | div | mod
  | eq | ne | lt | le | gt | ge
  deriving Repr, BEq, Inhabited

/-- 構文木。括弧は木に残さない。 -/
inductive Expr where
  | lit (v : Value)
  | name (n : String)
  | member (target : Expr) (key : String)      -- `.name`
  | index (target : Expr) (key : Expr)         -- `[式]`
  | not (e : Expr)
  | neg (e : Expr)
  | bin (op : BinOp) (l r : Expr)
  | and (l r : Expr)
  | or (l r : Expr)
  | coalesce (l r : Expr)                      -- `??`
  | cond (test thenE elseE : Expr)             -- `?:`
  | call (fn : String) (args : List Expr)
  deriving Inhabited

inductive Tok where
  | num (x : Float)
  | str (s : String)
  | ident (s : String)
  | memberName (s : String)   -- `.` の直後の名前か数字だけの並び
  | punct (s : String)
  deriving Inhabited

def isDigit (c : Char) : Bool := '0' ≤ c && c ≤ '9'
def isAlpha (c : Char) : Bool := ('A' ≤ c && c ≤ 'Z') || ('a' ≤ c && c ≤ 'z') || c == '_'
def isSpace (c : Char) : Bool := c == ' ' || c == '\t' || c == '\n' || c == '\r'

/-- 10 進の数字の並びを、最も近い倍精度の数にする（Lean の `Float.ofScientific` は正しく丸める）。 -/
def decimalToFloat (intPart frac : List Char) : Float :=
  let digits := intPart ++ frac
  let m := digits.foldl (fun acc c => acc * 10 + (c.toNat - '0'.toNat)) 0
  Float.ofScientific m true frac.length

/-- 字句に分ける。読めない字があれば `none`。 -/
partial def tokenize (cs : List Char) (acc : Array Tok := #[]) : Option (Array Tok) :=
  match cs with
  | [] => some acc
  | c :: rest =>
    if isSpace c then tokenize rest acc
    else if c == '.' then
      -- `.` の後（空白を挟んでよい）：名前か、数字だけの並び（`items.0`）。
      let rest := rest.dropWhile isSpace
      match rest with
      | d :: _ =>
        if isDigit d then
          let ds := rest.takeWhile isDigit
          tokenize (rest.drop ds.length) (acc.push (.memberName (String.ofList ds)))
        else if isAlpha d then
          let ns := rest.takeWhile (fun x => isAlpha x || isDigit x)
          tokenize (rest.drop ns.length) (acc.push (.memberName (String.ofList ns)))
        else none
      | [] => none
    else if isDigit c then
      let ip := cs.takeWhile isDigit
      let r := cs.drop ip.length
      match r with
      | '.' :: d :: r2 =>
        if isDigit d then
          let fp := (d :: r2).takeWhile isDigit
          let r3 := (d :: r2).drop fp.length
          -- 数の直後に名前の字が続くのは読めない（`1a`）。`.` が続けばメンバー（`1.5.0` は 1.5 の `.0`）
          match r3 with
          | x :: _ => if isAlpha x then none
                      else tokenize r3 (acc.push (.num (decimalToFloat ip fp)))
          | [] => tokenize r3 (acc.push (.num (decimalToFloat ip fp)))
        else
          -- `.` の後が数字でなければ、数はここまでで、`.` はメンバー（`1.a` は 1 の `.a`、`1. 5` は 1 の `.5`）
          tokenize r (acc.push (.num (decimalToFloat ip [])))
      | '.' :: [] => tokenize r (acc.push (.num (decimalToFloat ip [])))
      | x :: _ => if isAlpha x then none else tokenize r (acc.push (.num (decimalToFloat ip [])))
      | [] => tokenize r (acc.push (.num (decimalToFloat ip [])))
    else if isAlpha c then
      let ns := cs.takeWhile (fun x => isAlpha x || isDigit x)
      tokenize (cs.drop ns.length) (acc.push (.ident (String.ofList ns)))
    else if c == '\'' then
      -- 文字列：エスケープは \' \\ \n \t だけ
      let rec str (xs : List Char) (out : List Char) : Option (String × List Char) :=
        match xs with
        | [] => none
        | '\'' :: r => some (String.ofList out.reverse, r)
        | '\\' :: e :: r =>
          if e == '\'' then str r ('\'' :: out)
          else if e == '\\' then str r ('\\' :: out)
          else if e == 'n' then str r ('\n' :: out)
          else if e == 't' then str r ('\t' :: out)
          else none
        | '\\' :: [] => none
        | x :: r => str r (x :: out)
      match str rest [] with
      | some (s, r) => tokenize r (acc.push (.str s))
      | none => none
    else
      let two := String.ofList (cs.take 2)
      if ["??", "||", "&&", "==", "!=", "<=", ">="].contains two then
        tokenize (cs.drop 2) (acc.push (.punct two))
      else if "?:<>+-*/%![](),".toList.contains c then
        tokenize rest (acc.push (.punct (String.singleton c)))
      else none

abbrev P := StateT (List Tok) Option

def peekPunct : P (Option String) := do
  match (← get) with
  | .punct p :: _ => pure (some p)
  | _ => pure none

def expect (p : String) : P Unit := do
  match (← get) with
  | .punct q :: rest => if p == q then set rest else failure
  | _ => failure

def binOpOf : String → Option BinOp
  | "+" => some .add | "-" => some .sub | "*" => some .mul | "/" => some .div | "%" => some .mod
  | "==" => some .eq | "!=" => some .ne | "<" => some .lt | "<=" => some .le
  | ">" => some .gt | ">=" => some .ge | _ => none

mutual
partial def parseCond : P Expr := do
  let test ← parseCoalesce
  if (← peekPunct) == some "?" then
    expect "?"
    let t ← parseCond
    expect ":"
    let e ← parseCond
    pure (.cond test t e)
  else pure test

partial def parseCoalesce : P Expr := do
  let mut l ← parseOr
  while (← peekPunct) == some "??" do
    expect "??"
    l := .coalesce l (← parseOr)
  pure l

partial def parseOr : P Expr := do
  let mut l ← parseAnd
  while (← peekPunct) == some "||" do
    expect "||"
    l := .or l (← parseAnd)
  pure l

partial def parseAnd : P Expr := do
  let mut l ← parseLevel ["==", "!="] (parseLevel ["<", "<=", ">", ">="] (parseLevel ["+", "-"] (parseLevel ["*", "/", "%"] parseUnary)))
  while (← peekPunct) == some "&&" do
    expect "&&"
    l := .and l (← parseLevel ["==", "!="] (parseLevel ["<", "<=", ">", ">="] (parseLevel ["+", "-"] (parseLevel ["*", "/", "%"] parseUnary))))
  pure l

/-- 左結合の 2 項演算の段。 -/
partial def parseLevel (ops : List String) (next : P Expr) : P Expr := do
  let mut l ← next
  repeat
    match (← peekPunct) with
    | some p =>
      if ops.contains p then
        expect p
        match binOpOf p with
        | some op => l := .bin op l (← next)
        | none => failure
      else break
    | none => break
  pure l

partial def parseUnary : P Expr := do
  match (← peekPunct) with
  | some "!" => expect "!"; pure (.not (← parseUnary))
  | some "-" => expect "-"; pure (.neg (← parseUnary))
  | _ => parsePostfix (← parsePrimary)

partial def parsePostfix (e : Expr) : P Expr := do
  match (← get) with
  | .memberName n :: rest => set rest; parsePostfix (.member e n)
  | .punct "[" :: rest =>
    set rest
    let k ← parseCond
    expect "]"
    parsePostfix (.index e k)
  | _ => pure e

partial def parseArgs : P (List Expr) := do
  if (← peekPunct) == some ")" then expect ")"; pure []
  else
    let mut args := #[← parseCond]
    while (← peekPunct) == some "," do
      expect ","
      args := args.push (← parseCond)
    expect ")"
    pure args.toList

partial def parsePrimary : P Expr := do
  match (← get) with
  | .num x :: rest => set rest; pure (.lit (.num x))
  | .str s :: rest => set rest; pure (.lit (.str s))
  | .ident "null" :: rest => set rest; pure (.lit .null)
  | .ident "true" :: rest => set rest; pure (.lit (.bool true))
  | .ident "false" :: rest => set rest; pure (.lit (.bool false))
  | .ident n :: .punct "(" :: rest => set rest; pure (.call n (← parseArgs))
  | .ident n :: rest => set rest; pure (.name n)
  | .punct "(" :: rest =>
    set rest
    let e ← parseCond
    expect ")"
    pure e
  | _ => failure
end

/-- 構文木の高さ（葉は 1。括弧は数えない。仕様 5.5）。 -/
partial def Expr.height : Expr → Nat
  | .lit _ | .name _ => 1
  | .member t _ | .not t | .neg t => 1 + t.height
  | .index t k | .bin _ t k | .and t k | .or t k | .coalesce t k => 1 + max t.height k.height
  | .cond a b c => 1 + max a.height (max b.height c.height)
  | .call _ args => 1 + (args.map Expr.height).foldl max 0

/-- 式の文字列を構文木にする。読めなければ `none`（仕様 3 節：構文エラーは `null` と `expressionSyntax`）。 -/
def parse (src : String) : Option Expr := do
  let toks ← tokenize src.toList
  -- 有限でない数（桁があふれたリテラル）は読めない（仕様 5.1）
  if toks.any (fun t => match t with | .num x => !x.isFinite | _ => false) then none
  match parseCond.run toks.toList with
  | some (e, []) => some e
  | _ => none

end JsonUIModel
