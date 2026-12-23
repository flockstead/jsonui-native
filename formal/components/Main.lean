/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-components-model <件数> <乱数の種>
  でたらめな部品の表（画面の `components` と、ときどき部品の束）と画面の `body` を作り、模型（Expand.lean）で
  outline と報告を決めて、`schema/samples/parse/component-library.json` と同じ形の JSON を標準出力に出す（整形は difftest/table.py）。
  展開の上限に届く形（使う数を掛け算で増やす・深い入れ子の部品を 8 段つなぐ・循環）を多めに混ぜる。
-/
import Lean.Data.Json
import JsonUIComponentsModel

open Lean JsonUIComponentsModel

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

def chance (p : Nat) : Gen Bool := do return (← below 100) < p

/-- 部品の名前の材料（空の名前・日本語を含む。正規等価な名前は並べない）。 -/
def namePool : List String := ["a", "b", "c", "d", "行", "部品", ""]

def use (name : String) (given : List String) : N := .node ("@component/" ++ name) [] [] given

def plain (t : String) (cs : List N) (ss : List (String × N) := []) : N := .node t cs ss []

def genGiven : Gen (List String) := do
  let mut g := []
  for k in ["t", "n", "x"] do
    if ← chance 30 then g := g ++ [k]
  return g

/-- でたらめな中身。`d` は入れ子の残り。部品を使うノード・知らない名前・スロット・list を混ぜる。 -/
partial def genNode (d : Nat) (names : List String) : Gen N := do
  if d == 0 then
    if ← chance 40 then return use (← pick (names ++ ["z"])) (← genGiven)
    return plain "text" []
  match ← below 6 with
  | 0 | 1 => return use (← pick (names ++ ["z"])) (← genGiven)
  | 2 => return plain "text" []
  | 3 =>
    if ← chance 70 then return plain "list" [] [("template", ← genNode (d - 1) names)]
    return plain "list" []
  | _ =>
    let n ← below 4
    let mut cs := []
    for _ in [0:n] do cs := cs ++ [← genNode (d - 1) names]
    let mut ss := []
    if ← chance 25 then ss := ss ++ [("header", ← genNode (d - 1) names)]
    if ← chance 15 then ss := ss ++ [("footer", ← genNode (d - 1) names)]
    return plain (← pick ["column", "row"]) cs ss

abbrev Defs := List (String × List String × Option N)

def genArgs : Gen (List String) := do
  let mut a := []
  for k in ["t", "n"] do
    if ← chance 50 then a := a ++ [k]
  return a

/-- ふつうの部品の表。 -/
def genDefs : Gen Defs := do
  let mut defs := []
  for name in namePool do
    if ← chance 55 then
      let body ← match ← below 12 with
        | 0 => pure none
        | 1 => pure (some (use (← pick namePool) []))
        | _ => pure (some (← genNode 3 namePool))
      defs := defs ++ [(name, ← genArgs, body)]
  return defs

/-- 使う数を掛け算で増やす部品の表（展開の回数・ノードの数の上限に届く）。 -/
def genFanOut : Gen (Defs × N) := do
  let k ← pick [7, 9, 10, 11]
  let leaf ← below 12
  let names := ["a", "b", "c", "d"]
  let mut defs : Defs := [("d", [], some (plain "column" ((List.range leaf).map fun _ => plain "text" [])))]
  for (n, m) in [("c", "d"), ("b", "c"), ("a", "b")] do
    defs := defs ++ [(n, [], some (plain "column" ((List.range k).map fun _ => use m [])))]
  let top ← pick names
  let times ← pick [1, 2, 5, 10]
  return (defs, plain "column" ((List.range times).map fun _ => use top []))

/-- 深い入れ子の部品を 8〜9 段つなぐ表（入れ子 8 段・木の深さ 512 段の上限に届く）。 -/
def genDeep : Gen (Defs × N) := do
  let levels ← pick [7, 8, 9]
  let depth ← pick [55, 60, 63, 64, 65, 70]
  let names := (List.range levels).map fun i => s!"p{i}"
  let chain (n : Nat) (bottom : N) : N := (List.range n).foldl (fun acc _ => plain "column" [acc]) bottom
  let mut defs : Defs := []
  for i in [0:levels] do
    let bottom := if i + 1 < levels then use s!"p{i + 1}" [] else plain "text" []
    defs := defs ++ [(names[i]!, [], some (chain depth bottom))]
  let top := chain (← pick [0, 1, 5]) (use "p0" [])
  return (defs, plain "column" [top])

/-- 循環する部品の表。 -/
def genCycle : Gen (Defs × N) := do
  let defs : Defs := [("a", [], some (plain "column" [use "b" [], plain "text" []])),
    ("b", [], some (plain "row" [use (← pick ["a", "b", "c"]) [], use "c" []])),
    ("c", [], some (plain "column" [plain "text" []] [("header", use (← pick ["a", "c", "z"]) [])]))]
  return (defs, plain "column" [use (← pick ["a", "b", "c"]) [], plain "list" [] [("template", use "a" [])]])

/-! ## JSON に書く -/

partial def nodeJson : N → Json
  | .node t cs ss given =>
    let base := [("type", Json.str t)]
    let ch := if cs.isEmpty then [] else [("children", Json.arr (cs.map nodeJson).toArray)]
    let sl := ss.map fun (k, v) => (k, nodeJson v)
    let ar := if given.isEmpty then [] else [("args", Json.mkObj (given.map fun k => (k, Json.str ("値" ++ k))))]
    Json.mkObj (base ++ ch ++ sl ++ ar)

def defsJson (defs : Defs) : Json :=
  Json.mkObj (defs.map fun (name, args, body) =>
    (name, Json.mkObj ((if args.isEmpty then [] else [("args", Json.mkObj (args.map fun k => (k, Json.str "既定")))]) ++
      [("body", match body with | some b => nodeJson b | none => .null)])))

def strs (xs : List String) : Json := .arr ((xs.mergeSort (· ≤ ·)).map fun x => Json.str ("invalidNode@" ++ x)).toArray

def genCase (i : Nat) : Gen Json := do
  let kind ← below 10
  let (defs, body) ← match kind with
    | 0 | 1 => genFanOut
    | 2 | 3 => genDeep
    | 4 => genCycle
    | _ => do pure (← genDefs, plain "column" (← (List.range ((← below 4) + 1)).mapM fun _ => genNode 2 namePool))
  -- 束：3 割の件で、ふつうの部品の表を束にする（画面と同じ名前もある）。深い・掛け算の表は束に移すこともある
  let (screenDefs, libDefs) ← if ← chance 30 then
      if kind ≤ 3 && (← chance 50) then pure ([], some defs) else pure (defs, some (← genDefs))
    else pure (defs, none)
  let (libTable, libIssues) := match libDefs with
    | some ld => readLibrary ld
    | none => ([], [])
  let (r, issues) := readScreen screenDefs libTable body
  let lines := ["version 1", "state {}"] ++ (match r with | some o => outline "body" o | none => [])
  let outlineJson := if lines.length > 120 then [("outlineLines", toJson lines.length)]
    else [("outline", .arr (lines.map Json.str).toArray)]
  let expect := Json.mkObj (outlineJson ++ [("issues", strs issues)] ++
    (match libDefs with | some _ => [("libraryIssues", strs libIssues)] | none => []))
  let input := Json.mkObj ((if screenDefs.isEmpty then [] else [("components", defsJson screenDefs)]) ++ [("body", nodeJson body)])
  let lib := match libDefs with
    | some ld => [("library", Json.mkObj [("version", toJson (1 : Nat)), ("components", defsJson ld)])]
    | none => []
  return Json.mkObj ([("name", .str s!"model {i}")] ++ lib ++ [("input", input), ("expect", expect)])

def main (args : List String) : IO UInt32 := do
  let [countText, seedText] := args | IO.eprintln "usage: jsonui-components-model <count> <seed>"; return 2
  let gen : Gen (Array Json) := do
    let mut cases := #[]
    for i in [0:countText.toNat!] do cases := cases.push (← genCase i)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
  return 0
