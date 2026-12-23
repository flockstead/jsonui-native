/-
URL から開く画面の対応表（仕様 18.2 節、実装は `JsonUIDeepLinks`）のうち、URL を分けて読み、パターンに当て、値を取るところの模型。
文字列はバイトの並び（UTF-8）で扱う（実装も OS の URL の型を使わず、バイトで分けて読む）。
`params` のひな形の置き換え（`fill`）は、表を作る実行ファイルの側で行い、ここでは取った値までを決める。
-/
namespace JsonUILinkModel

abbrev Bytes := List UInt8

def slash : UInt8 := 0x2F
def question : UInt8 := 0x3F
def hash : UInt8 := 0x23
def colon : UInt8 := 0x3A
def amp : UInt8 := 0x26
def equals : UInt8 := 0x3D
def openBrace : UInt8 := 0x7B
def closeBrace : UInt8 := 0x7D
def percent : UInt8 := 0x25
def plus : UInt8 := 0x2B
def space : UInt8 := 0x20

def isAlpha (b : UInt8) : Bool := (0x41 ≤ b && b ≤ 0x5A) || (0x61 ≤ b && b ≤ 0x7A)
def isDigit (b : UInt8) : Bool := 0x30 ≤ b && b ≤ 0x39

def hexValue (b : UInt8) : Option UInt8 :=
  if 0x30 ≤ b && b ≤ 0x39 then some (b - 0x30)
  else if 0x41 ≤ b && b ≤ 0x46 then some (b - 0x41 + 10)
  else if 0x61 ≤ b && b ≤ 0x66 then some (b - 0x61 + 10)
  else none

/-- パーセントエンコードを解く（`plusIsSpace` なら `+` は空白）。`%` の後に 16 進の 2 桁が無ければ `none`。 -/
def unescape (plusIsSpace : Bool) : Bytes → Option Bytes
  | [] => some []
  | b :: rest =>
    if b = percent then
      match rest with
      | h :: l :: rest' =>
        match hexValue h, hexValue l with
        | some hv, some lv => (unescape plusIsSpace rest').map ((hv <<< 4 ||| lv) :: ·)
        | _, _ => none
      | _ => none
    else (unescape plusIsSpace rest).map ((if plusIsSpace && b = plus then space else b) :: ·)

def validUtf8 (bs : Bytes) : Bool := (String.fromUTF8? ⟨bs.toArray⟩).isSome

/-- パーセントエンコードを解き、UTF-8 として読めるものだけ返す。 -/
def decode (plusIsSpace : Bool) (bs : Bytes) : Option Bytes :=
  (unescape plusIsSpace bs).filter validUtf8

/-- 名前（英字か `_` で始まり、英数字と `_`）。 -/
def isName : Bytes → Bool
  | [] => false
  | b :: rest => (isAlpha b || b = 0x5F) && rest.all (fun c => isAlpha c || isDigit c || c = 0x5F)

inductive Segment where
  | lit (text : Bytes)
  | cap (name : Bytes)
  deriving Repr, DecidableEq

/-- `{名前}` の区切りなら名前。 -/
def braceName (raw : Bytes) : Option Bytes :=
  if raw.length ≥ 3 ∧ raw.head? = some openBrace ∧ raw.getLast? = some closeBrace then
    let inner := (raw.drop 1).dropLast
    if isName inner then some inner else none
  else none

/-- 区切りを順に読む（取る名前が重なれば `none`）。 -/
def segmentsOf : List Bytes → List Bytes → Option (List Segment)
  | [], _ => some []
  | raw :: rest, names =>
    if raw.isEmpty then segmentsOf rest names
    else if raw.contains openBrace || raw.contains closeBrace then
      match braceName raw with
      | some n => if names.contains n then none else (segmentsOf rest (n :: names)).map (.cap n :: ·)
      | none => none
    else
      match decode false raw with
      | some t => (segmentsOf rest names).map (.lit t :: ·)
      | none => none

/-- パターンを区切りに分ける。`/` で始まらない・`?`・`#` を含むなら `none`。空の区切りは数えない。 -/
def parsePattern (p : Bytes) : Option (List Segment) :=
  if p.head? = some slash ∧ !p.contains question ∧ !p.contains hash then segmentsOf (p.splitOn slash) []
  else none

def isScheme : Bytes → Bool
  | [] => false
  | b :: rest => isAlpha b && rest.all (fun c => isAlpha c || isDigit c || c = plus || c = 0x2D || c = 0x2E)

def lower (b : UInt8) : UInt8 := if 0x41 ≤ b && b ≤ 0x5A then b + 0x20 else b

/-- パスの部分（`/` で始まる、またはスキームと `://` の後）。読めなければ `none`。 -/
def pathPart (bytes : Bytes) : Option Bytes :=
  if bytes.head? = some slash then some bytes
  else
    match bytes.idxOf? colon with
    | none => none
    | some c =>
      let scheme := bytes.take c
      let after := bytes.drop c
      if after.take 3 = [colon, slash, slash] ∧ isScheme scheme then
        let rest := after.drop 3
        if scheme.map lower = "http".toUTF8.toList ∨ scheme.map lower = "https".toUTF8.toList then
          some (rest.drop ((rest.idxOf? slash).getD rest.length))
        else some (slash :: rest)
      else none

/-- 区切りを解く。どれか解けなければ `none`。空の区切りは数えない。 -/
def decodeAll : List Bytes → Option (List Bytes)
  | [] => some []
  | raw :: rest =>
    if raw.isEmpty then decodeAll rest
    else match decode false raw with
      | some t => (decodeAll rest).map (t :: ·)
      | none => none

/-- クエリの組（解けない組・名前が空の組は読み飛ばす）。 -/
def queryPairs : List Bytes → List (Bytes × Bytes)
  | [] => []
  | pair :: rest =>
    if pair.isEmpty then queryPairs rest
    else
      let k := pair.takeWhile (· ≠ equals)
      let hasEq := pair.contains equals
      let v := (pair.dropWhile (· ≠ equals)).drop 1
      match decode true k, (if hasEq then decode true v else some []) with
      | some key, some value => if key.isEmpty then queryPairs rest else (key, value) :: queryPairs rest
      | _, _ => queryPairs rest

/-- URL を、解いたパスの区切りとクエリに分ける。 -/
def request (url : Bytes) : Option (List Bytes × List (Bytes × Bytes)) :=
  let noFrag := url.takeWhile (· ≠ hash)
  let pathBytes := noFrag.takeWhile (· ≠ question)
  let queryBytes := (noFrag.dropWhile (· ≠ question)).drop 1
  match pathPart pathBytes with
  | none => none
  | some p =>
    match decodeAll (p.splitOn slash) with
    | none => none
    | some segs => some (segs, queryPairs (queryBytes.splitOn amp))

/-- 取った値（名前と値。後に足したものほど前）。 -/
abbrev Values := List (Bytes × Bytes)

def lookup (vs : Values) (k : Bytes) : Option Bytes := (vs.find? (·.1 = k)).map (·.2)

/-- パターンの区切りがパスの区切りにちょうど当たれば、取った値。 -/
def capture : List Segment → List Bytes → Option Values
  | [], [] => some []
  | .lit t :: ps, part :: rest => if t = part then capture ps rest else none
  | .cap n :: ps, part :: rest => (capture ps rest).map ((n, part) :: ·)
  | _, _ => none

/-- クエリの値を、まだ取っていない名前だけ足す（同じ名前はパスが先、クエリの中では先のもの）。 -/
def addQuery (vs : Values) : List (Bytes × Bytes) → Values
  | [] => vs
  | (k, v) :: rest => if (lookup vs k).isSome then addQuery vs rest else addQuery (vs ++ [(k, v)]) rest

structure Link where
  segments : List Segment
  route : String
  deriving Repr

/-- 対応を前から順に見て、パスに当たった最初の対応の番号と取った値。その `route` を `canOpen` が断れば `none`（次の対応は見ない）。 -/
def firstMatch (path : List Bytes) (query : List (Bytes × Bytes)) (canOpen : String → Bool) :
    List Link → Nat → Option (Nat × Values)
  | [], _ => none
  | l :: rest, i =>
    match capture l.segments path with
    | none => firstMatch path query canOpen rest (i + 1)
    | some vs => if canOpen l.route then some (i, addQuery vs query) else none

/-- URL に当たる対応の番号と取った値。 -/
def matchLinks (links : List Link) (url : Bytes) (canOpen : String → Bool) : Option (Nat × Values) :=
  match request url with
  | none => none
  | some (path, query) => firstMatch path query canOpen links 0

end JsonUILinkModel
