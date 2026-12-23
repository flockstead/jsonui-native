/-
  差分テストの模型の実行ファイル。
  入力（引数のファイル）：{"scope": {...}, "templates": ["${式}", "文字と ${式}", ...]}（仕様 3 節の文字列の値）
  出力（標準出力）：1 行に 1 つ、{"value": 値, "issues": [...]}。
  数値は丸めの差が出ないように {"__num__": "<IEEE 754 のビットの 10 進>"} で出す（読む側で数に戻す）。
-/
import Lean.Data.Json
import JsonUIModel

open Lean JsonUIModel

partial def ofJson : Json → Value
  | .null => .null
  | .bool b => .bool b
  | .num n =>
    let m := n.mantissa
    let x := Float.ofScientific m.natAbs true n.exponent
    .num (if m < 0 then -x else x)
  | .str s => .str s
  | .arr xs => .arr (xs.toList.map ofJson)
  | .obj kvs =>
    -- Lean の JSON は -0 を持てないので、差分テストの入力は -0 を {"__negzero__": true} で書く
    if kvs.toList.map (·.1) == ["__negzero__"] then .num (-0)
    else .obj (kvs.toList.map fun (k, v) => (k, ofJson v))

partial def toJson : Value → Json
  | .null => .null
  | .bool b => .bool b
  | .num x => Json.mkObj [("__num__", .str (toString x.toBits))]
  | .str s => .str s
  | .arr xs => .arr (xs.map toJson).toArray
  | .obj kvs => Json.mkObj (kvs.map fun (k, v) => (k, toJson v))

/-- `${}` を含む文字列が読む根のすぐ下のキー（どの `${}` の分も合わせる。閉じていない `${` は文字）。 -/
def templateReads (root t : String) : Reads :=
  (segments t.toList).1.foldl (fun acc seg => match seg with
    | .expr src => acc.union (readsOf root src)
    | .text _ => acc) (.keys [])

def readsJson : Reads → Json
  | .all => .str "all"
  | .keys ks => .arr (ks.map Json.str).toArray

def main (args : List String) : IO UInt32 := do
  -- reads <input.json>：templates ごとに、state と data のすぐ下の読むキー（並べ替え・重なりの除きは difftest/reads.py）
  if let ["reads", path] := args then
    let input ← IO.ofExcept (Json.parse (← IO.FS.readFile path))
    let templates ← IO.ofExcept (input.getObjValAs? (Array String) "templates")
    let out ← IO.getStdout
    for t in templates do
      out.putStrLn (Json.compress (Json.mkObj [("state", readsJson (templateReads "state" t)),
        ("data", readsJson (templateReads "data" t))]))
    return 0
  let some path := args.head? | IO.eprintln "usage: jsonui-model [reads] <input.json>"; return 2
  let text ← IO.FS.readFile path
  let input ← IO.ofExcept (Json.parse text)
  let scope := match input.getObjValD "scope" |> ofJson with
    | .obj kvs => kvs
    | _ => []
  let templates ← IO.ofExcept (input.getObjValAs? (Array String) "templates")
  let out ← IO.getStdout
  for t in templates do
    let (v, issues) := resolveTemplate scope t
    out.putStrLn (Json.compress (Json.mkObj [("value", toJson v), ("issues", .arr (issues.map Json.str).toArray)]))
  return 0
