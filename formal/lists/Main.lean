/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-list-model <件数> <乱数の種>
  でたらめな items（key のパスで引いた値を、文字列・数値・引けない値の小さな集まりから選ぶ）を作り、
  模型（Keys.lean）でキーと報告を決めて JSON で出す。項目は集まりの中の名前で出し、
  JSON の値への直しは difftest/table.py が受け持つ（-0 など Lean の JSON で書けない値があるため）。
-/
import Lean.Data.Json
import JsonUIListModel

open Lean JsonUIListModel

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

/-- 値の集まり。名前は difftest/table.py の VALUES と対応する。 -/
def pool : List (String × Found) := [
  ("s:a", .str "a"), ("s:b", .str "b"), ("s:ga-nfc", .str "が"), ("s:ga-nfd", .str "が"),
  ("s:1", .str "1"), ("s:0", .str "0"), ("s:i:0", .str "i:0"), ("s:empty", .str ""), ("s:heart", .str "❤️"),
  ("s:combining", .str "゙a"),
  ("n:1", .num "1"), ("n:0", .num "0"), ("n:-0", .num "0"), ("n:1.5", .num "1.5"), ("n:10", .num "10"),
  ("x:absent", .none), ("x:null", .none), ("x:true", .none), ("x:array", .none), ("x:object", .none),
  ("x:not-object", .none)]

def genCase (i : Nat) : Gen Json := do
  let hasPath := (← below 6) != 0
  let n ← below 9
  -- 小さな集まりから選ぶと重なりがよく出る。ときどき集まりの前半だけにして、もっと重ねる。
  let width := if (← below 3) == 0 then 4 else pool.length
  let mut names : Array String := #[]
  let mut found : List Found := []
  for _ in [0:n] do
    let (name, f) := pool[(← below width)]!
    names := names.push name
    found := found ++ [f]
  let ks := keys hasPath found
  return Json.mkObj [
    ("name", Json.str s!"list: model keys {i}"),
    ("hasPath", Json.bool hasPath),
    ("items", Json.arr (names.map Json.str)),
    ("keys", Json.arr (ks.map (Json.str ∘ Key.render)).toArray),
    ("issues", Json.arr ((issues hasPath found).map Json.str).toArray)]

def main (args : List String) : IO UInt32 := do
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut st : UInt64 := UInt64.ofNat (seed * 2654435761 + 1)
  let mut out : Array Json := #[]
  for i in [0:count] do
    let (c, st') := (genCase i).run st
    st := st'
    out := out.push c
  IO.println (Json.arr out).compress
  return 0
