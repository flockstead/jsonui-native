/-
  `state` の保存と復元（仕様 2.1 節。`JsonUIStateSnapshot`）の模型。

  ・保存（`encode`）：`{"initial": 文書の初めの state, "state": 今の state}` の正規化した JSON（キーを UTF-16 の順、空白なし）。
    UTF-8 で上限（既定 65,536 バイト）を超える・入れ子が 512 段を超えるときは保存しない（報告する）。
  ・戻す（`decode`）：形を先に確かめ（大きすぎる・読めない・オブジェクトでない・`initial` か `state` が無い・`state` がオブジェクトでない
    なら報告）、`initial` が今の文書の初めの `state` と同じ（型まで同じ。キーの並びは見ない。文字列は正規化しない）ときだけ `state` を戻す。
    違えば報告せずに戻さない。

  数は整数だけを持つ（`1.0`・`-0` は読むときに整数にする。小数の数の書き方は模型の外）。
  JSON の文字列の読み方は `parse` として外から受け取り、証明はどんな `parse` でも成り立つ形で書く（実行ファイルは Lean の JSON の読み手を使う）。
-/

namespace JsonUISnapshotModel

mutual
  inductive V where
    | null
    | bool (b : Bool)
    | num (n : Int)
    | str (s : String)
    | arr (items : VList)
    | obj (fields : FList)
  inductive VList where
    | nil
    | cons (v : V) (rest : VList)
  inductive FList where
    | nil
    | cons (k : String) (v : V) (rest : FList)
end

/-! ## 入れ子の深さ（オブジェクト・配列だけを数える。スカラーは段を増やさない） -/

mutual
  def depth : V → Nat
    | .arr items => depthL items + 1
    | .obj fields => depthF fields + 1
    | _ => 0
  def depthL : VList → Nat
    | .nil => 0
    | .cons v rest => max (depth v) (depthL rest)
  def depthF : FList → Nat
    | .nil => 0
    | .cons _ v rest => max (depth v) (depthF rest)
end

/-! ## 正規化した JSON -/

/-- 文字の UTF-16 のコード単位。 -/
def utf16 (c : Char) : List Nat :=
  let n := c.toNat
  if n < 0x10000 then [n] else
    let m := n - 0x10000
    [0xD800 + m / 0x400, 0xDC00 + m % 0x400]

def utf16Units (s : String) : List Nat := s.toList.flatMap utf16

/-- UTF-16 のコード単位の辞書順（Kotlin の `String.compareTo`・Swift の `utf16Less`）。 -/
def lexLe : List Nat → List Nat → Bool
  | [], _ => true
  | _ :: _, [] => false
  | a :: as, b :: bs => if a < b then true else if b < a then false else lexLe as bs

def keyLe (a b : String × String) : Bool := lexLe (utf16Units a.1) (utf16Units b.1)

def hex4 (n : Nat) : String :=
  let d := fun (k : Nat) => (Nat.toDigits 16 k).headD '0'
  String.ofList [d (n / 4096 % 16), d (n / 256 % 16), d (n / 16 % 16), d (n % 16)]

def escapeChar (c : Char) : String :=
  if c == '"' then "\\\"" else if c == '\\' then "\\\\" else if c == '\n' then "\\n"
  else if c == '\r' then "\\r" else if c == '\t' then "\\t"
  else if c.toNat < 0x20 then "\\u" ++ hex4 c.toNat else String.singleton c

def quote (s : String) : String := "\"" ++ String.join (s.toList.map escapeChar) ++ "\""

mutual
  def render : V → String
    | .null => "null"
    | .bool b => if b then "true" else "false"
    | .num n => toString n
    | .str s => quote s
    | .arr items => "[" ++ ",".intercalate (renderL items) ++ "]"
    | .obj fields =>
      "{" ++ ",".intercalate (((renderF fields).mergeSort keyLe).map fun (k, v) => quote k ++ ":" ++ v) ++ "}"
  def renderL : VList → List String
    | .nil => []
    | .cons v rest => render v :: renderL rest
  def renderF : FList → List (String × String)
    | .nil => []
    | .cons k v rest => (k, render v) :: renderF rest
end

/-! ## 型まで同じ値（5 節の `==`。キーの並びは見ない） -/

mutual
  def find (k : String) : FList → Option V
    | .nil => none
    | .cons k' v rest => if k == k' then some v else find k rest
end

def FList.length : FList → Nat
  | .nil => 0
  | .cons _ _ rest => rest.length + 1

mutual
  def same : V → V → Bool
    | .null, .null => true
    | .bool a, .bool b => a == b
    | .num a, .num b => a == b
    | .str a, .str b => a == b
    | .arr a, .arr b => sameL a b
    | .obj a, .obj b => a.length == b.length && sameF a b
    | _, _ => false
  def sameL : VList → VList → Bool
    | .nil, .nil => true
    | .cons a as, .cons b bs => same a b && sameL as bs
    | _, _ => false
  /-- `a` のどのキーも `b` にあり、値が同じ。 -/
  def sameF : FList → FList → Bool
    | .nil, _ => true
    | .cons k v rest, b => sameIn k v b && sameF rest b
  def sameIn (k : String) (v : V) : FList → Bool
    | .nil => false
    | .cons k' v' rest => if k == k' then same v v' else sameIn k v rest
end

/-! ## 保存と復元 -/

def defaultMaxBytes : Nat := 65536
def maxDepth : Nat := 512

def wrap (initial state : V) : V := .obj (.cons "initial" initial (.cons "state" state .nil))

/-- 保存する文字列。保存しないなら `none`（そのときは報告する）。 -/
def encode (maxBytes : Nat) (initial state : V) : Option String :=
  let w := wrap initial state
  let text := render w
  if text.utf8ByteSize > maxBytes then none
  else if depth w > maxDepth then none
  else some text

/-- 戻すかの判定。 -/
inductive Outcome where
  /-- 形が違う（報告して初めの値） -/
  | invalid
  /-- `initial` が違う（報告せずに初めの値） -/
  | ignored
  /-- 保存した `state` を戻す -/
  | restored (state : V)

/-- 保存した `text` から戻すもの。`parse` は JSON の読み手（読めなければ `none`。入れ子の上限は読み手の外で見る）。 -/
def decode (parse : String → Option V) (maxBytes : Nat) (text : String) (initial : V) : Outcome :=
  if text.utf8ByteSize > maxBytes then .invalid else
  match parse text with
  | none => .invalid
  | some saved =>
    if depth saved > maxDepth then .invalid else
    match saved with
    | .obj fields =>
      match find "initial" fields, find "state" fields with
      | some i, some (.obj s) => if same i initial then .restored (.obj s) else .ignored
      | _, _ => .invalid
    | _ => .invalid

end JsonUISnapshotModel
