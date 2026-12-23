/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-snapshot-model <件数> <乱数の種>
  でたらめな初めの state・今の state・保存した文字列を作り、模型（Snapshot.lean）で保存する文字列と戻す値を決め、
  `schema/samples/state/snapshot.json` と同じ形の JSON を標準出力に出す（整形は difftest/table.py）。
  保存の行のすぐ後に、その文字列を戻す行を置く（保存して戻すと同じ値になることを、実装でも確かめる）。
-/
import Lean.Data.Json
import JsonUISnapshotModel

open Lean JsonUISnapshotModel

/-! ## 乱数（xorshift64*） -/

abbrev Gen := StateM UInt64

def next : Gen UInt64 := do
  let mut x ← get
  x := x ^^^ (x >>> 12)
  x := x ^^^ (x <<< 25)
  x := x ^^^ (x >>> 27)
  set x
  return x * 2685821657736338717

def below (n : Nat) : Gen Nat := do
  if n == 0 then return 0
  return ((← next) >>> 11).toNat % n

def pick {α} [Inhabited α] (xs : List α) : Gen α := do
  return xs[(← below xs.length)]!

def chance (percent : Nat) : Gen Bool := do
  return (← below 100) < percent

/-! ## 値の材料 -/

/-- キーの材料。UTF-16 の順とコードポイントの順が逆になる組（U+FF21 と U+1F600 など）、NFC と NFD、制御文字を混ぜる。 -/
def keyPool : List String :=
  ["a", "b", "A", "名前", "が", "が", "😀", "Ａ", "", "￿", "𠀋", "a\u0001", "", " ", "initial", "state",
   "x\"y", "\\", "\u007F", "\u001F"]

def charPool : List Nat :=
  [0x61, 0x3042, 0x304B, 0x3099, 0x1F600, 0x2764, 0xFE0F, 0x1, 0x1F, 0x7F, 0x0A, 0x09, 0x0D, 0x22, 0x5C, 0x2F, 0x2028,
   0xFFFF, 0x20, 0x80, 0x7FF, 0x800, 0x10000, 0x10FFFF, 0xE9]

def genText : Gen String := do
  let n ← pick [0, 1, 2, 4, 7]
  let mut out := ""
  for _ in [0:n] do out := out.push (Char.ofNat (← pick charPool))
  return out

instance : Inhabited V := ⟨.null⟩
instance : Inhabited FList := ⟨.nil⟩
instance : Inhabited VList := ⟨.nil⟩

def VList.ofList : List V → VList
  | [] => .nil
  | v :: vs => .cons v (VList.ofList vs)

def FList.ofList : List (String × V) → FList
  | [] => .nil
  | (k, v) :: rest => .cons k v (FList.ofList rest)

def genScalar : Gen V := do
  match ← below 6 with
  | 0 => return .null
  | 1 => return .bool (← chance 50)
  | 2 => return .num (((← below 2001 : Nat) : Int) - 1000)
  | 3 => return .num (if ← chance 50 then 9007199254740991 else -1)
  | _ => return .str (← genText)

/-- 比べるためのキーの形。正規等価なキー（NFD の「か + U+3099」と NFC の「が」）は、読むときに 1 つにまとまる（仕様 7 節）ので、
  1 つのオブジェクトに両方を入れない。材料の中で正規等価なのはこの組だけ。 -/
def canonKey (k : String) : String := if k == "か\u3099" then "が" else k

/-- 重ならない（正規等価でもない）キーを最大 `n` 個選ぶ。 -/
def genKeys (n : Nat) : Gen (List String) := do
  let mut ks : List String := []
  for _ in [0:n] do
    let k ← pick keyPool
    if !(ks.map canonKey).contains (canonKey k) then ks := ks ++ [k]
  return ks

mutual
  partial def genValue (d : Nat) : Gen V := do
    if d == 0 then return (← genScalar)
    match ← below 5 with
    | 0 | 1 => genScalar
    | 2 =>
      let n ← below 4
      let mut a := []
      for _ in [0:n] do a := a ++ [← genValue (d - 1)]
      return .arr (VList.ofList a)
    | _ => return .obj (← genObj (d - 1))
  partial def genObj (d : Nat) : Gen FList := do
    let ks ← genKeys (← below 5)
    let mut fs := []
    for k in ks do fs := fs ++ [(k, ← genValue d)]
    return FList.ofList fs
end

def genObject (d : Nat) : Gen V := do
  return .obj (← genObj d)

/-- 深さ `n` の入れ子（オブジェクトと配列を混ぜる）。いちばん内側はスカラー。 -/
def deepChain : Nat → Bool → V
  | 0, _ => .num 1
  | n + 1, useArr => if useArr then .arr (.cons (deepChain n false) .nil) else .obj (.cons "a" (deepChain n true) .nil)

/-- 深さがちょうど `n`（1 段目はオブジェクト）の state。 -/
def deepState (n : Nat) : V := .obj (.cons "a" (deepChain (n - 1) true) .nil)

/-! ## 出力 -/

mutual
  partial def toJ : V → Json
    | .null => .null
    | .bool b => .bool b
    | .num n => .num (JsonNumber.fromInt n)
    | .str s => .str s
    | .arr items => .arr (toJL items).toArray
    | .obj fields => Json.mkObj (toJF fields)
  partial def toJL : VList → List Json
    | .nil => []
    | .cons v rest => toJ v :: toJL rest
  partial def toJF : FList → List (String × Json)
    | .nil => []
    | .cons k v rest => (k, toJ v) :: toJF rest
end

/-- Lean の JSON の読み手の結果を模型の値にする。整数でない数は読めないものとする（表では作らない）。 -/
partial def ofJ : Json → Option V
  | .null => some .null
  | .bool b => some (.bool b)
  | .num n =>
    let p : Int := (10 : Int) ^ n.exponent
    if n.mantissa % p == 0 then some (.num (n.mantissa / p)) else none
  | .str s => some (.str s)
  | .arr items => do
    let vs ← items.toList.mapM ofJ
    return .arr (VList.ofList vs)
  | .obj kvs => do
    let fs ← kvs.toList.mapM fun (k, v) => do return (k, ← ofJ v)
    return .obj (FList.ofList fs)

def parseText (t : String) : Option V :=
  match Json.parse t with
  | .ok j => ofJ j
  | .error _ => none

def issues (bad : Bool) : Json := .arr (if bad then #[.str "invalidState@state"] else #[])

def encodeCase (name : String) (initial state : V) (maxBytes : Option Nat) : Json × Option String :=
  let m := maxBytes.getD defaultMaxBytes
  let r := encode m initial state
  -- 表のファイルも JSON の入れ子の上限（512 段）で読むので、深い state は文字列（stateText）で書く
  let st := if depth state > 100 then ("stateText", Json.str (render state)) else ("state", toJ state)
  let base := [("name", Json.str name), ("fn", .str "encode"), ("initial", toJ initial), st]
  let mb := match maxBytes with | some b => [("maxBytes", toJson b)] | none => []
  (Json.mkObj (base ++ mb ++ [("expected", match r with | some t => .str t | none => .null), ("issues", issues r.isNone)]), r)

def decodeCase (name : String) (initial : V) (text : String) (maxBytes : Option Nat) : Json :=
  let m := maxBytes.getD defaultMaxBytes
  let (expected, bad) := match decode parseText m text initial with
    | .restored v => (if depth v > 100 then ("expectedText", Json.str (render v)) else ("expected", toJ v), false)
    | .ignored => (("expected", Json.null), false)
    | .invalid => (("expected", Json.null), true)
  let mb := match maxBytes with | some b => [("maxBytes", toJson b)] | none => []
  Json.mkObj ([("name", Json.str name), ("fn", .str "decode"), ("initial", toJ initial), ("text", .str text)] ++ mb ++
    [expected, ("issues", issues bad)])

/-- 保存した文字列を少し変える（形を壊す・`initial` を変える・キーの並びを変える）。 -/
def mutate (t : String) (initial state : V) : Gen (String × String) := do
  match ← below 12 with
  | 0 => return ("truncated", (t.take (t.length / 2)).toString)
  | 1 => return ("not an object", "[" ++ t ++ "]")
  | 2 => return ("no state", render (.obj (.cons "initial" initial .nil)))
  | 3 => return ("no initial", render (.obj (.cons "state" state .nil)))
  | 4 => return ("state is not an object", render (wrap initial (.arr (.cons state .nil))))
  | 5 => return ("extra key", render (.obj (.cons "initial" initial (.cons "state" state (.cons "x" (.num 1) .nil)))))
  | 6 => return ("initial is null", render (wrap .null state))
  | 7 => return ("state is null", render (wrap initial .null))
  | 8 => return ("other initial", render (wrap (← genObject 2) state))
  | 9 => return ("spaces", " " ++ t ++ "\n")
  | 10 => return ("empty", "")
  | _ => return ("keys in another order", "{\"state\":" ++ render state ++ ",\"initial\":" ++ render initial ++ "}")

def genCase (i : Nat) : Gen (List Json) := do
  let initial ← genObject 2
  let kind ← below 10
  let state ← match kind with
    | 0 => pure (deepState (← pick [510, 511, 512]))
    | _ => genObject 3
  let tight ← chance 30
  let size := (render (wrap initial state)).utf8ByteSize
  let maxBytes : Option Nat ← if tight then pure (some (size - 1 + (← below 3))) else pure none
  let (enc, saved) := encodeCase s!"model {i}: encode" initial state maxBytes
  let mut rows := [enc]
  match saved with
  | some t =>
    rows := rows ++ [decodeCase s!"model {i}: decode what was saved" initial t maxBytes]
    if ← chance 60 then
      let (what, t2) ← mutate t initial state
      rows := rows ++ [decodeCase s!"model {i}: decode ({what})" initial t2 none]
  | none =>
    -- 保存しなかった値の文字列を直に渡したら（深すぎる・大きすぎるは読めない）
    rows := rows ++ [decodeCase s!"model {i}: decode a text that was not saved" initial (render (wrap initial state)) maxBytes]
  return rows

def main (args : List String) : IO UInt32 := do
  let [countText, seedText] := args | IO.eprintln "usage: jsonui-snapshot-model <count> <seed>"; return 2
  let gen : Gen (List Json) := do
    let mut cases := []
    for i in [0:countText.toNat!] do cases := cases ++ (← genCase i)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases.toArray)]))
  return 0
