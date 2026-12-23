/-
  式の評価（仕様 5.3・5.4・5.5）。全域関数として書く（どんな式・値でも必ず値を返して終わる）。
-/
import JsonUIModel.Syntax

namespace JsonUIModel

/-- 1 回の評価で訪れるノード数の上限（仕様 5.5）。 -/
def maxSteps : Nat := 10000

structure EvalState where
  steps : Nat := 0
  issues : List String := []

/-- 評価の計算。上限を超えたら `throw ()` で式全体を打ち切る。 -/
abbrev M := ExceptT Unit (StateM EvalState)

def tick : M Unit := do
  let s ← get
  if s.steps + 1 > maxSteps then throw ()
  set { s with steps := s.steps + 1 }

def report (code : String) : M Unit :=
  modify fun s => { s with issues := s.issues ++ [code] }

/-- 有限でなければ `null`（仕様 5.3）。 -/
def finite (x : Float) : Value := if x.isFinite then .num x else .null

/-- 2 節の添字の文字列：`0` か、0 で始まらない 9 桁までの ASCII の数字。 -/
def indexOfKey (k : String) : Option Nat :=
  let cs := k.toList
  if cs == ['0'] then some 0
  else if cs.length ≥ 1 && cs.length ≤ 9 && cs.all isDigit && cs.head? != some '0' then
    some (cs.foldl (fun acc c => acc * 10 + (c.toNat - '0'.toNat)) 0)
  else none

/-- `.name`（仕様 5.3）。 -/
def memberValue (v : Value) (key : String) : Value :=
  match v with
  | .obj kvs => (kvs.find? (·.1 == key)).map (·.2) |>.getD .null
  | .arr xs => match indexOfKey key with
    | some i => xs.getD i .null
    | none => .null
  | _ => .null

/-- `[式]`（仕様 5.3）：オブジェクトは文字列のキー、配列は 0 以上の整数の数値。 -/
def indexValue (v : Value) (k : Value) : Value :=
  match v, k with
  | .obj kvs, .str key => (kvs.find? (·.1 == key)).map (·.2) |>.getD .null
  | .arr xs, .num x =>
    if Num.isInteger x && x ≥ 0 && x < xs.length.toFloat then xs.getD x.toUInt64.toNat .null
    else .null
  | _, _ => .null

def binValue (op : BinOp) (l r : Value) : Value :=
  match op with
  | .eq => .bool (l.eq r)
  | .ne => .bool (!(l.eq r))
  | .lt | .le | .gt | .ge =>
    match l, r with
    | .num a, .num b =>
      -- NaN が入ると 4 つとも false（Float の比較は IEEE 754 どおり）
      .bool (match op with
        | .lt => a < b | .le => a ≤ b | .gt => a > b | _ => a ≥ b)
    | .str a, .str b =>
      let (x, y) := (utf16 a, utf16 b)
      .bool (match op with
        | .lt => lexLt x y | .le => !(lexLt y x) | .gt => lexLt y x | _ => !(lexLt x y))
    | _, _ => .bool false
  | .add =>
    match l, r with
    | .num a, .num b => finite (a + b)
    | .str a, .str b => .str (a ++ b)
    | _, _ => .null
  | .sub | .mul | .div | .mod =>
    match l, r with
    | .num a, .num b =>
      match op with
      | .sub => finite (a - b)
      | .mul => finite (a * b)
      | .div => if Num.isZero b then .null else finite (a / b)
      | _ => if Num.isZero b then .null else finite (Num.fmod a b)
    | _, _ => .null

/-! ## 関数（仕様 5.4） -/

/-- trim と `\s` の空白：Unicode の White_Space。 -/
def isWhiteSpace (c : Char) : Bool :=
  let n := c.toNat
  (0x9 ≤ n && n ≤ 0xD) || n == 0x20 || n == 0x85 || n == 0xA0 || n == 0x1680 ||
  (0x2000 ≤ n && n ≤ 0x200A) || n == 0x2028 || n == 0x2029 || n == 0x202F || n == 0x205F || n == 0x3000

def trimList (cs : List Char) : List Char :=
  ((cs.dropWhile isWhiteSpace).reverse.dropWhile isWhiteSpace).reverse

/-- `toNumber` の文字列：`-?[0-9]+(\.[0-9]+)?`（ASCII の数字だけ）。 -/
def parseNumberText (cs : List Char) : Option Float :=
  let (neg, body) := match cs with
    | '-' :: r => (true, r)
    | _ => (false, cs)
  let ip := body.takeWhile isDigit
  let rest := body.drop ip.length
  if ip.isEmpty then none else
  let fp? : Option (List Char) := match rest with
    | [] => some []
    | '.' :: fs => if !fs.isEmpty && fs.all isDigit then some fs else none
    | _ => none
  match fp? with
  | none => none
  | some fp =>
    let x := decimalToFloat ip fp
    let x := if neg then -x else x
    if x.isFinite then some x else none

/-- `null` は空の配列として読む（仕様 5.4 の配列の関数）。 -/
def asArray : Value → Option (List Value)
  | .null => some []
  | .arr xs => some xs
  | _ => none

/-- 添字の引数：整数の数値だけ。とても大きい値は ±2^53 に収める（配列の長さより十分大きい）。 -/
def intArg : Value → Option Int
  | .num x =>
    if !Num.isInteger x then none
    else if x ≥ 9007199254740992 then some 9007199254740992
    else if x ≤ -9007199254740992 then some (-9007199254740992)
    else if x ≥ 0 then some (Int.ofNat x.toUInt64.toNat)
    else some (-(Int.ofNat (-x).toUInt64.toNat))
  | _ => none

def containsEq (xs : List Value) (x : Value) : Bool := xs.any (·.eq x)

def sliceList (xs : List Value) (f : Int) (t : Int) : List Value :=
  let n : Int := xs.length
  let norm (i : Int) : Int := if i < 0 then max 0 (n + i) else min i n
  let (a, b) := (norm f, norm t)
  if b ≤ a then [] else (xs.drop a.toNat).take (b - a).toNat

def moveList (xs : List Value) (f t : Int) : List Value :=
  let n : Int := xs.length
  if f < 0 || f ≥ n || t < 0 || t ≥ n then xs
  else
    let x := xs.getD f.toNat .null
    let rest := xs.eraseIdx f.toNat
    rest.insertIdx t.toNat x

/-- `filter`・`sortBy` のパス：`.` で区切り、空の区切りは読めない。 -/
def pathSegments : Value → Option (List String)
  | .str p =>
    let segs := p.splitOn "."
    if p.isEmpty || segs.any (·.isEmpty) then none else some segs
  | _ => none

def walk (v : Value) : List String → Value
  | [] => v
  | k :: ks => walk (memberValue v k) ks

/-- 安定な挿入ソート。 -/
def insertBy (lt : α → α → Bool) (x : α) : List α → List α
  | [] => [x]
  | y :: ys => if lt x y then x :: y :: ys else y :: insertBy lt x ys

def stableSort (lt : α → α → Bool) (xs : List α) : List α :=
  xs.foldl (fun acc x => insertBy lt x acc) [] |> fun r => r
-- foldl で後ろへ順に入れるので、等しい要素は後から来たものが後ろ（`lt` が厳密なとき安定）。

def sortByList (xs : List Value) (segs : List String) (desc : Bool) : List Value :=
  let key (v : Value) := walk v segs
  let nums := xs.filter fun v => match key v with | .num x => x.isFinite | _ => false
  let strs := xs.filter fun v => match key v with | .str _ => true | _ => false
  let others := xs.filter fun v => match key v with
    | .num x => !x.isFinite | .str _ => false | _ => true
  let numLt (a b : Value) : Bool := match key a, key b with
    | .num x, .num y => if desc then y < x else x < y | _, _ => false
  let strLt (a b : Value) : Bool := match key a, key b with
    | .str x, .str y => if desc then lexLt (utf16 y) (utf16 x) else lexLt (utf16 x) (utf16 y)
    | _, _ => false
  stableSort numLt nums ++ stableSort strLt strs ++ others

def builtinNames : List String :=
  ["length", "isEmpty", "lowercase", "uppercase", "trim", "contains", "toNumber", "t", "matches",
   "append", "remove", "toggle", "concat", "slice", "formatNumber", "formatDate", "timestamp",
   "durationParts", "formatDuration", "relativeTime", "formatCurrency", "move", "filter", "sortBy"]

/-- 模型が持つ関数。持たない組み込み（整形・時刻・正規表現・大文字小文字）は `none`。 -/
def callBuiltin (fn : String) (args : List Value) : Option Value :=
  match fn, args with
  | "length", [.str s] => some (.num s.length.toFloat)
  | "length", [.arr xs] => some (.num xs.length.toFloat)
  | "length", [.obj kvs] => some (.num kvs.length.toFloat)
  | "length", [_] => some .null
  | "isEmpty", [v] => some (.bool (match v with
      | .null => true | .str s => s.isEmpty | .arr xs => xs.isEmpty | .obj kvs => kvs.isEmpty
      | _ => false))
  | "trim", [.str s] => some (.str (String.ofList (trimList s.toList)))
  | "trim", [_] => some .null
  | "contains", [.arr xs, x] => some (.bool (containsEq xs x))
  | "contains", [.str a, .str b] => some (.bool (b.isEmpty || (a.splitOn b).length > 1))
  | "contains", [_, _] => some .null
  | "toNumber", [.num x] => some (.num x)
  | "toNumber", [.str s] => some ((parseNumberText (trimList s.toList)).map Value.num |>.getD .null)
  | "toNumber", [_] => some .null
  | "append", [a, x] => some ((asArray a).map (fun xs => Value.arr (xs ++ [x])) |>.getD .null)
  | "remove", [a, x] => some ((asArray a).map (fun xs => Value.arr (xs.filter (!·.eq x))) |>.getD .null)
  | "toggle", [a, x] => some ((asArray a).map (fun xs =>
      Value.arr (if containsEq xs x then xs.filter (!·.eq x) else xs ++ [x])) |>.getD .null)
  | "concat", [a, b] => some (match asArray a, asArray b with
      | some xs, some ys => .arr (xs ++ ys) | _, _ => .null)
  | "slice", [a, f] => some (match asArray a, intArg f with
      | some xs, some i => .arr (sliceList xs i xs.length) | _, _ => .null)
  | "slice", [a, f, t] => some (match asArray a, intArg f, intArg t with
      | some xs, some i, some j => .arr (sliceList xs i j) | _, _, _ => .null)
  | "move", [a, f, t] => some (match asArray a, intArg f, intArg t with
      | some xs, some i, some j => .arr (moveList xs i j) | _, _, _ => .null)
  | "filter", [a, p, x] => some (match asArray a, pathSegments p with
      | some xs, some segs => .arr (xs.filter fun v => (walk v segs).eq x) | _, _ => .null)
  | "sortBy", [a, p] => some (match asArray a, pathSegments p with
      | some xs, some segs => .arr (sortByList xs segs false) | _, _ => .null)
  | "sortBy", [a, p, .str d] => some (match asArray a, pathSegments p with
      | some xs, some segs =>
        if d == "asc" then .arr (sortByList xs segs false)
        else if d == "desc" then .arr (sortByList xs segs true) else .null
      | _, _ => .null)
  | "sortBy", [_, _, _] => some .null
  | name, _ =>
    -- 引数の数が合わない組み込みは null（報告なし）。模型が持たない組み込みは none。
    if ["length", "isEmpty", "trim", "contains", "toNumber", "append", "remove", "toggle",
        "concat", "slice", "move", "filter", "sortBy"].contains name then some .null else none

/-- 名前の解決：一時スコープと `state`・`data`・`env` を 1 つのオブジェクトで渡す。 -/
def lookupName (scope : List (String × Value)) (n : String) : Value :=
  (scope.find? (·.1 == n)).map (·.2) |>.getD .null

mutual
def eval (scope : List (String × Value)) : Expr → M Value
  | .lit v => do tick; pure v
  | .name n => do tick; pure (lookupName scope n)
  | .member t k => do tick; pure (memberValue (← eval scope t) k)
  | .index t k => do tick; let tv ← eval scope t; let kv ← eval scope k; pure (indexValue tv kv)
  | .not e => do tick; pure (.bool !(← eval scope e).truthy)
  | .neg e => do
    tick
    match (← eval scope e) with
    | .num x => pure (finite (-x))
    | _ => pure .null
  | .bin op l r => do tick; let lv ← eval scope l; let rv ← eval scope r; pure (binValue op lv rv)
  | .and l r => do
    tick
    if (← eval scope l).truthy then pure (.bool (← eval scope r).truthy) else pure (.bool false)
  | .or l r => do
    tick
    if (← eval scope l).truthy then pure (.bool true) else pure (.bool (← eval scope r).truthy)
  | .coalesce l r => do
    tick
    let lv ← eval scope l
    if lv.isNull then eval scope r else pure lv
  | .cond a b c => do
    tick
    if (← eval scope a).truthy then eval scope b else eval scope c
  | .call fn args => do
    tick
    let vs ← evalArgs scope args
    match callBuiltin fn vs with
    | some v => pure v
    | none =>
      if builtinNames.contains fn then pure .null  -- 模型が持たない組み込み（差分テストでは生成しない）
      else do report "unknownFunction"; pure .null

def evalArgs (scope : List (String × Value)) : List Expr → M (List Value)
  | [] => pure []
  | e :: es => do let v ← eval scope e; let vs ← evalArgs scope es; pure (v :: vs)
end

/-- 式の長さの上限（UTF-16）と構文木の高さの上限（仕様 5.5）。 -/
def maxLength : Nat := 2048
def maxHeight : Nat := 64

/-- 式の文字列を評価する。結果と報告（コード）を返す。 -/
def evaluate (scope : List (String × Value)) (src : String) : Value × List String :=
  if (utf16 src).length > maxLength then (.null, ["expressionTooLong"])
  else match parse src with
  | none => (.null, ["expressionSyntax"])
  | some e =>
    if e.height > maxHeight then (.null, ["expressionTooDeep"])
    else
      let (r, s) := (eval scope e).run.run {}
      match r with
      | .ok v => (v, s.issues)
      | .error _ => (.null, s.issues ++ ["evaluationStepLimit"])

end JsonUIModel
