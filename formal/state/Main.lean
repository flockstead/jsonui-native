/-
  差分テストの模型の実行ファイル。
  入力（引数のファイル）：{"cases": [{"state": {...}, "run": [{"path": "a.b", "value": 値}, ...]}, ...]}
  値の中の文字列が "${state.k1.k2}" そのものなら、書く直前の state のそのパス（完全一致。無ければ null）に置き換える。
  出力（標準出力）：1 行に 1 つ、{"state": 書いた後の state, "failedAt": 失敗した番号か null}。
-/
import Lean.Data.Json
import JsonUIStateModel

open Lean JsonUIStateModel

/-- 表で使う正規等価：NFD の「か + U+3099」と NFC の「が」、KELVIN SIGN と `K`。 -/
def canon (s : String) : String :=
  if s = "が" then "が" else if s = "K" then "K" else s

partial def ofJson : Json → V
  | .null => .null
  | .bool b => .bool b
  | .num n => .num n.mantissa
  | .str s => .str s
  | .arr xs => .arr (xs.toList.foldr (fun x r => .cons (ofJson x) r) .nil)
  | .obj kvs => .obj (kvs.toList.foldr (fun (k, v) r => .cons k (ofJson v) r) .nil)

mutual
  partial def toJson : V → Json
    | .null => .null
    | .bool b => .bool b
    | .num n => .num (JsonNumber.fromInt n)
    | .str s => .str s
    | .arr xs => .arr (toJsonL xs).toArray
    | .obj fs => Json.mkObj (toJsonF fs)
  partial def toJsonL : VList → List Json
    | .nil => []
    | .cons v r => toJson v :: toJsonL r
  partial def toJsonF : FList → List (String × Json)
    | .nil => []
    | .cons k v r => (k, toJson v) :: toJsonF r
end

/-- 値の中の "${state.…}" を、書く直前の state の値に置き換える。 -/
partial def resolve (cur : V) : Json → V
  | .str s =>
    if s.startsWith "${state." && s.endsWith "}" then
      let body := ((s.drop 8).dropEnd 1).toString
      (get cur (body.splitOn ".")).getD .null
    else .str s
  | .arr xs => .arr (xs.toList.foldr (fun x r => .cons (resolve cur x) r) .nil)
  | .obj kvs => .obj (kvs.toList.foldr (fun (k, v) r => .cons k (resolve cur v) r) .nil)
  | j => ofJson j

/-- 書き込みを順に行い、最初の失敗で止める（値は書く直前の state で決める）。 -/
def runCase (s : V) : List (String × Json) → Nat → V × Option Nat
  | [], _ => (s, none)
  | (p, w) :: rest, i =>
    match write canon Limits.std s (p.splitOn ".") (resolve s w) with
    | none => (s, some i)
    | some s' => runCase s' rest (i + 1)

def main (args : List String) : IO Unit := do
  let some file := args.head? | throw (IO.userError "usage: jsonui-state-model <input.json>")
  let text ← IO.FS.readFile file
  let json ← IO.ofExcept (Json.parse text)
  let cases ← IO.ofExcept (json.getObjValAs? (Array Json) "cases")
  for c in cases do
    let state := ofJson ((c.getObjVal? "state").toOption.getD (Json.mkObj []))
    let steps ← IO.ofExcept (c.getObjValAs? (Array Json) "run")
    let writes ← steps.toList.mapM fun st => do
      let p ← IO.ofExcept (st.getObjValAs? String "path")
      let v := (st.getObjVal? "value").toOption.getD .null
      pure (p, v)
    let (s, failed) := runCase state writes 0
    let failedJson : Json := match failed with
      | some i => .num (JsonNumber.fromNat i)
      | none => .null
    IO.println (Json.mkObj [("state", toJson s), ("failedAt", failedJson)]).compress
