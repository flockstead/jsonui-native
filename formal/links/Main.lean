/-
  差分テストの模型の実行ファイル。
  入力（引数のファイル）：{"cases": [{"links": [...], "urls": [...], "canOpen"?: [...]}, ...]}
  出力（標準出力）：1 行に 1 つ、URL ごとの行き先の配列（{"route", "params", "presentation"} か null）。
  `params` のひな形の置き換え（仕様 18.2 節）はここで行う（模型は取った値までを決める）。
-/
import Lean.Data.Json
import JsonUILinkModel

open Lean JsonUILinkModel

instance : Inhabited Link := ⟨⟨[], ""⟩⟩

def bytesOf (s : String) : Bytes := s.toUTF8.toList

def strOf (b : Bytes) : String := (String.fromUTF8? ⟨b.toArray⟩).getD ""

/-- 文字の並びが名前の形か（ASCII だけ）。 -/
def charsName (cs : List Char) : Bool := cs.all (fun c => c.val < 128) && isName (bytesOf (String.ofList cs))

/-- 文字列の中の `{名前}` を置き換える。 -/
partial def fillChars (vs : Values) : List Char → List Char
  | [] => []
  | c :: rest =>
    if c = '{' then
      match rest.idxOf? '}' with
      | some j =>
        let inner := rest.take j
        if charsName inner then
          ((lookup vs (bytesOf (String.ofList inner))).map (fun b => (strOf b).toList) |>.getD []) ++ fillChars vs (rest.drop (j + 1))
        else c :: fillChars vs rest
      | none => c :: fillChars vs rest
    else c :: fillChars vs rest

partial def fill (vs : Values) : Json → Json
  | .str s =>
    let cs := s.toList
    if cs.length ≥ 3 ∧ cs.head? = some '{' ∧ cs.getLast? = some '}' ∧ charsName ((cs.drop 1).dropLast) then
      match lookup vs (bytesOf (String.ofList ((cs.drop 1).dropLast))) with
      | some b => .str (strOf b)
      | none => .null
    else .str (String.ofList (fillChars vs cs))
  | .arr xs => .arr (xs.map (fill vs))
  | .obj kvs => Json.mkObj (kvs.toList.map fun (k, v) => (k, fill vs v))
  | j => j

def main (args : List String) : IO Unit := do
  let some file := args.head? | throw (IO.userError "usage: jsonui-link-model <input.json>")
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile file))
  let cases ← IO.ofExcept (json.getObjValAs? (Array Json) "cases")
  for c in cases do
    let raw ← IO.ofExcept (c.getObjValAs? (Array Json) "links")
    let mut links : Array (Link × Json × String) := #[]
    for l in raw do
      let pattern ← IO.ofExcept (l.getObjValAs? String "pattern")
      let route ← IO.ofExcept (l.getObjValAs? String "route")
      let some segs := parsePattern (bytesOf pattern) | throw (IO.userError s!"bad pattern {pattern}")
      let params := (l.getObjVal? "params").toOption.getD .null
      let pres := (l.getObjValAs? String "presentation").toOption.getD "push"
      links := links.push (⟨segs, route⟩, params, pres)
    let canOpen : String → Bool := match c.getObjValAs? (Array String) "canOpen" with
      | .ok rs => fun r => rs.contains r
      | .error _ => fun _ => true
    let urls ← IO.ofExcept (c.getObjValAs? (Array String) "urls")
    let out := urls.map fun u =>
      match matchLinks (links.toList.map (·.1)) (bytesOf u) canOpen with
      | some (k, vs) =>
        let (l, params, pres) : Link × Json × String := links[k]!
        Json.mkObj [("route", .str l.route), ("params", fill vs params), ("presentation", .str pres)]
      | none => Json.null
    IO.println (Json.arr out).compress
