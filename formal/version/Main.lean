/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-version-model <件数> <乱数の種>
  画面ドキュメント・アプリの骨格・部品の束の `version` に、でたらめな値（書き方を変えた数・範囲の境目・数でない値・無い）を書き、
  模型（Version.lean）で読んだ版と報告を決めて、JSON を標準出力に出す（整形は difftest/table.py）。
  値は JSON の書き方のまま（`versionText`）出し、テストはそれをそのまま埋め込んだ文書を読む（`1.0`・`1e6`・`-0` を区別するため）。
-/
import Lean.Data.Json
import JsonUIVersionModel

open Lean JsonUIVersionModel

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

instance : Inhabited Val := ⟨.null⟩

/-- 決まった書き方の値（JSON の書き方と、模型の値）。 -/
def fixedPool : List (String × Val) :=
  [("null", .null), ("true", .bool true), ("false", .bool false), ("\"1\"", .str "1"), ("\"\"", .str ""), ("\"２\"", .str "２"),
   ("[]", .arr), ("[1]", .arr), ("{}", .obj), ("{\"v\":1}", .obj),
   ("1", .num ⟨1, 0⟩), ("1.0", .num ⟨10, -1⟩), ("1e0", .num ⟨1, 0⟩), ("10e-1", .num ⟨10, -1⟩), ("0.1e1", .num ⟨1, 0⟩),
   ("2", .num ⟨2, 0⟩), ("2.0", .num ⟨20, -1⟩), ("2E+0", .num ⟨2, 0⟩), ("0", .num ⟨0, 0⟩), ("-0", .num ⟨0, 0⟩),
   ("-0.0", .num ⟨0, -1⟩), ("-1", .num ⟨-1, 0⟩), ("0.5", .num ⟨5, -1⟩), ("1.5", .num ⟨15, -1⟩), ("0.999", .num ⟨999, -3⟩),
   ("1000000", .num ⟨1000000, 0⟩), ("1e6", .num ⟨1, 6⟩), ("1E6", .num ⟨1, 6⟩), ("1000000.0", .num ⟨10000000, -1⟩),
   ("999999", .num ⟨999999, 0⟩), ("999999.5", .num ⟨9999995, -1⟩), ("1000000.5", .num ⟨10000005, -1⟩),
   ("1000001", .num ⟨1000001, 0⟩), ("1e7", .num ⟨1, 7⟩), ("2147483648", .num ⟨2147483648, 0⟩),
   ("9007199254740993", .num ⟨9007199254740993, 0⟩), ("1e-7", .num ⟨1, -7⟩), ("-1e6", .num ⟨-1, 6⟩), ("12e5", .num ⟨12, 5⟩)]

/-- でたらめな数（整数・小数・指数の書き方）。倍精度でちょうど表せる範囲だけを作る。 -/
def genNumber : Gen (String × Val) := do
  match ← below 4 with
  | 0 =>
    let n ← pick [3, 7, 42, 100, 65535, 65536, 500000, 999998, 1000002, 3000000]
    return (toString n, .num ⟨n, 0⟩)
  | 1 =>
    let n := (← below 2000000 : Nat)
    return (toString n, .num ⟨n, 0⟩)
  | 2 =>
    let n := (← below 30 : Nat)
    let f ← pick [25, 5, 75]
    return (s!"{n}.{f}", .num ⟨n * (if f < 10 then 10 else 100) + f, if f < 10 then -1 else -2⟩)
  | _ =>
    let m := (← below 20 : Nat) + 1
    let e := (← below 8 : Nat)
    return (s!"{m}e{e}", .num ⟨m, e⟩)

def kinds : List (String × Kind) := [("screen", .screen), ("app", .app), ("library", .library)]

instance : Inhabited Kind := ⟨.screen⟩

def issueJson : Option Issue → Json
  | some .invalidVersion => .arr #[.str "invalidVersion@version"]
  | some .unsupportedVersion => .arr #[.str "unsupportedVersion@version"]
  | none => .arr #[]

def genCase (i : Nat) : Gen Json := do
  let (kname, k) ← pick kinds
  let v : Option (String × Val) ← match ← below 10 with
    | 0 => pure none
    | 1 | 2 | 3 | 4 | 5 => pure (some (← pick fixedPool))
    | _ => pure (some (← genNumber))
  let (n, issue) := readVersion k (v.map (·.2))
  let text : Json := match v with | some (t, _) => .str t | none => .null
  return Json.mkObj [("name", .str s!"model {i}"), ("kind", .str kname), ("versionText", text),
    ("expected", toJson n), ("issues", issueJson issue)]

def main (args : List String) : IO UInt32 := do
  let [countText, seedText] := args | IO.eprintln "usage: jsonui-version-model <count> <seed>"; return 2
  let gen : Gen (Array Json) := do
    let mut cases := #[]
    for i in [0:countText.toNat!] do cases := cases.push (← genCase i)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
  return 0
