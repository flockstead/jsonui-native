/-
  `${}` の埋め込み（仕様 3 節）と、数値の文字列表現（仕様 4 節：JavaScript の `Number#toString` と同じ）。
-/
import JsonUIModel.Eval

namespace JsonUIModel

/-! ## 数値の文字列表現（仕様 4 節） -/

/-- 有限の正の数を、ちょうどの分数 a / b にする。 -/
def exactFraction (x : Float) : Nat × Nat :=
  let bits := x.toBits.toNat
  let expField : Nat := (bits / 2 ^ 52) % 2048
  let frac : Nat := bits % 2 ^ 52
  let (m, e) : Nat × Int :=
    if expField == 0 then (frac, -1074) else (frac + 2 ^ 52, (expField : Int) - 1075)
  if e ≥ 0 then (m * 2 ^ e.toNat, 1) else (m, 2 ^ (-e).toNat)

/-- a / b を最も近い整数に丸める（ちょうど半分なら偶数へ）。 -/
def roundHalfEven (a b : Nat) : Nat :=
  let q := a / b
  let r := a % b
  if 2 * r > b then q + 1 else if 2 * r < b then q else if q % 2 == 0 then q else q + 1

/-- 10^(n-1) ≤ a/b < 10^n となる n。 -/
def decimalExponent (a b : Nat) : Int := Id.run do
  -- 倍精度の範囲なら -330〜310 に収まる
  let mut n : Int := -330
  for _ in [0:700] do
    let lhs := if n ≥ 0 then a else a * 10 ^ (-n).toNat
    let rhs := if n ≥ 0 then b * 10 ^ n.toNat else b
    if lhs < rhs then return n
    n := n + 1
  return n

def scientificToFloat (q : Nat) (e : Int) : Float :=
  if e ≥ 0 then Float.ofScientific q false e.toNat else Float.ofScientific q true (-e).toNat

/--
  最短で元の値に戻る 10 進の桁（数字の並びと、小数点の位置 n。値は 0.d₁d₂… × 10^n）。
  桁数 k を 1 から増やし、k 桁に正しく丸めた値が元の値に戻った最初の k を使う。
-/
def shortestDigits (x : Float) : List Char × Int := Id.run do
  let (a, b) := exactFraction x
  let n0 := decimalExponent a b
  for k in [1:18] do
    -- a/b × 10^(k - n0) を丸める
    let shift : Int := (k : Int) - n0
    let (num, den) := if shift ≥ 0 then (a * 10 ^ shift.toNat, b) else (a, b * 10 ^ (-shift).toNat)
    let q := roundHalfEven num den
    let (q, n) := if q == 10 ^ k then (10 ^ (k - 1), n0 + 1) else (q, n0)
    if scientificToFloat q (n - k) == x then
      let ds := (toString q).toList
      -- 末尾の 0 を落とす
      let ds := (ds.reverse.dropWhile (· == '0')).reverse
      return (ds, n)
  return ((toString (roundHalfEven a b)).toList, 0)

def zeros (n : Nat) : List Char := List.replicate n '0'

/-- 仕様 4 節：JavaScript の `Number#toString`。 -/
def numberToString (x : Float) : String :=
  if Num.isZero x then "0"
  else if x.isNaN then "NaN"
  else if !x.isFinite then (if x < 0 then "-Infinity" else "Infinity")
  else
    let sign := if x < 0 then "-" else ""
    let (ds, n) := shortestDigits (if x < 0 then -x else x)
    let k : Int := ds.length
    let body : List Char :=
      if k ≤ n && n ≤ 21 then ds ++ zeros (n - k).toNat
      else if 0 < n && n ≤ 21 then ds.take n.toNat ++ ['.'] ++ ds.drop n.toNat
      else if -6 < n && n ≤ 0 then ['0', '.'] ++ zeros (-n).toNat ++ ds
      else
        let e := n - 1
        let es := (if e ≥ 0 then "+" else "-") ++ toString e.natAbs
        (if k == 1 then ds else ds.take 1 ++ ['.'] ++ ds.drop 1) ++ ['e'] ++ es.toList
    sign ++ String.ofList body

/-! ## 埋め込みの文字列（仕様 3 節） -/

def hex4 (n : Nat) : String :=
  let h := "0123456789abcdef".toList
  String.ofList [h.getD (n / 4096 % 16) '0', h.getD (n / 256 % 16) '0', h.getD (n / 16 % 16) '0', h.getD (n % 16) '0']

/-- JSON の文字列。`"`・`\`・制御文字だけをエスケープする（JavaScript の `JSON.stringify` と同じ）。 -/
def jsonString (s : String) : String :=
  "\"" ++ String.join (s.toList.map fun c =>
    if c == '"' then "\\\"" else if c == '\\' then "\\\\"
    else if c == '\n' then "\\n" else if c == '\r' then "\\r" else if c == '\t' then "\\t"
    else if c.toNat == 8 then "\\b" else if c.toNat == 12 then "\\f"
    else if c.toNat < 0x20 then "\\u" ++ hex4 c.toNat
    else String.singleton c) ++ "\""

def keyLt (a b : String × Value) : Bool := lexLt (utf16 a.1) (utf16 b.1)

/-- 正規化した JSON（キーを UTF-16 の順に並べ、空白なし）。 -/
partial def canonicalJson : Value → String
  | .null => "null"
  | .bool b => if b then "true" else "false"
  | .num x => if x.isFinite then numberToString x else "null"
  | .str s => jsonString s
  | .arr xs => "[" ++ ",".intercalate (xs.map canonicalJson) ++ "]"
  | .obj kvs =>
    let sorted := stableSort keyLt kvs
    "{" ++ ",".intercalate (sorted.map fun (k, v) => jsonString k ++ ":" ++ canonicalJson v) ++ "}"

/-- 埋め込みの文字列：null は空、真偽は true/false、数値は 4 節、配列・オブジェクトは正規化した JSON。 -/
def embedText : Value → String
  | .null => ""
  | .bool b => if b then "true" else "false"
  | .num x => numberToString x
  | .str s => s
  | v => canonicalJson v

inductive Segment where
  | text (s : String)
  | expr (src : String)

/--
  文字列を文字と `${式}` に分ける（仕様 3 節）。`$${` は `${` という文字。`${` の後、文字列リテラルの外の
  最初の `}` までが式。閉じていなければ `${` から後ろを文字として残し、`unclosed` を真にする。
-/
partial def segments (cs : List Char) (text : List Char := []) (acc : Array Segment := #[]) : Array Segment × Bool :=
  let flush (acc : Array Segment) := if text.isEmpty then acc else acc.push (.text (String.ofList text.reverse))
  match cs with
  | [] => (flush acc, false)
  | '$' :: '$' :: '{' :: rest => segments rest ('{' :: '$' :: text) acc
  | '$' :: '{' :: rest =>
    -- 閉じる `}` を探す
    let rec scan (xs : List Char) (quoted : Bool) (body : List Char) : Option (List Char × List Char) :=
      match xs with
      | [] => none
      | '\\' :: y :: r => if quoted then scan r quoted (y :: '\\' :: body) else scan (y :: r) quoted ('\\' :: body)
      | '\'' :: r => scan r (!quoted) ('\'' :: body)
      | '}' :: r => if quoted then scan r quoted ('}' :: body) else some (body.reverse, r)
      | y :: r => scan r quoted (y :: body)
    match scan rest false [] with
    | some (body, r) => segments r [] ((flush acc).push (.expr (String.ofList body)))
    | none => (flush acc |>.push (.text (String.ofList cs)), true)
  | c :: rest => segments rest (c :: text) acc

/-- 文字や複数の `${}` をつないで作る文字列の長さの上限（UTF-16、仕様 5.5）。 -/
def maxJoined : Nat := 1000000

/-- 文字列の値（テンプレート）を解決する。全体が 1 つの `${式}` なら型を保つ。 -/
def resolveTemplate (scope : List (String × Value)) (t : String) : Value × List String :=
  let (segs, unclosed) := segments t.toList
  let extra := if unclosed then ["expressionSyntax"] else []
  match segs.toList with
  | [.expr src] => let (v, is) := evaluate scope src; (v, is ++ extra)
  | segs =>
    let (parts, issues) := segs.foldl (fun (acc : List String × List String) seg =>
      match seg with
      | .text s => (acc.1 ++ [s], acc.2)
      | .expr src => let (v, is) := evaluate scope src; (acc.1 ++ [embedText v], acc.2 ++ is)) ([], [])
    let s := String.join parts
    if (utf16 s).length > maxJoined then (.null, issues ++ extra ++ ["evaluationStepLimit"])
    else (.str s, issues ++ extra)

end JsonUIModel
