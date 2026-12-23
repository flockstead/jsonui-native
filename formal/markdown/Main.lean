/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-markdown-model <件数> <乱数の種>
  見出し・箇条書き・区切り線・コードの囲み・段落・空行の行を、境目の書き方（字下げ 0〜5、# の数 0〜8、10 桁の番号、閉じの短い囲みなど）で
  でたらめに並べ、模型（Blocks.lean）でかたまりを決めて、1 行に 1 件の JSON を出す（整形は difftest/table.py）。
-/
import Lean.Data.Json
import JsonUIMarkdownModel

open Lean JsonUIMarkdownModel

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

def words : List String := ["りんご", "みかん 🍊", "が", "❤️", "abc", "１２３", "a b", "text", "日本語の文", "1.5", "a-b", "x#y"]
def spaces : List String := ["", "", "", " ", "  ", "   ", "    ", "     ", "\t"]

def genLine : Gen String := do
  let ind ← pick spaces
  let trail ← pick ["", "", " ", "  ", "\t"]
  match ← below 12 with
  | 0 | 1 => return ind ++ (← pick words) ++ trail
  | 2 =>
    let n ← pick [0, 1, 2, 3, 6, 7, 8]
    let sep ← pick [" ", " ", "", "\t", "  "]
    let close ← pick ["", "", " #", " ##", "#", " # ", " \\#"]
    let body ← pick (words ++ ["", "#"])
    return ind ++ String.ofList (List.replicate n '#') ++ sep ++ body ++ close ++ trail
  | 3 | 4 =>
    let m ← pick ["-", "*", "+", "-", "1.", "2.", "3)", "10.", "0.", "007.", "123456789.", "1234567890.", "1", "a."]
    let sep ← pick [" ", " ", "", "\t", "   "]
    let body ← pick (words ++ ["", "", "-", "* x"])
    return ind ++ m ++ sep ++ body ++ trail
  | 5 => return ind ++ (← pick ["---", "***", "* * *", "___", "- - -", "--", "-_-", "----------", "_ _ _ x", "**"]) ++ trail
  | 6 =>
    let f ← pick ["```", "~~~", "````", "``", "~~~~"]
    let info ← pick ["", "", "swift", " kotlin extra", "a`b", "日本"]
    return ind ++ f ++ info ++ trail
  | 7 | 8 => return ind ++ trail
  | _ => return ind ++ (← pick words) ++ " " ++ (← pick words)

def genText : Gen String := do
  let n ← below 10
  let sep ← pick ["\n", "\n", "\n", "\r\n", "\r"]
  let mut lines : List String := []
  for _ in [0:n] do
    lines := lines ++ [← genLine]
  return sep.intercalate lines

def spansJson (l : Line) : Json :=
  if l.isEmpty then Json.arr #[] else Json.arr #[Json.mkObj [("text", .str (String.ofList l))]]

def blockJson : Block → Json
  | .paragraph t => Json.mkObj [("type", "paragraph"), ("spans", spansJson t)]
  | .heading n t => Json.mkObj [("type", "heading"), ("level", n), ("spans", spansJson t)]
  | .list o s items => Json.mkObj [("type", "list"), ("ordered", o), ("start", s), ("items", Json.arr (items.map spansJson).toArray)]
  | .code t lang => Json.mkObj [("type", "code"), ("text", .str t), ("language", match lang with | some x => .str x | none => .null)]
  | .divider => Json.mkObj [("type", "divider")]

/-- 文の中の記法で読む文字（表に入れる行の判定に使う）。 -/
def inlineTexts : Block → List String
  | .paragraph t => [String.ofList t]
  | .heading _ t => [String.ofList t]
  | .list _ _ items => items.map String.ofList
  | _ => []


/-! ## 文の中（`format: markdown`） -/

namespace InlineGen
open JsonUIMarkdownModel.Inline

def cpStr (cs : List Nat) : String := String.mk (cs.map Char.ofNat)

/-- 作者の書く文字：記法の記号を多めに、日本語・全角の空白・改行・自動のリンクの名前（`ht:`）・まれに印も。 -/
def authorAlphabet : List Nat :=
  [0x61, 0x62, 0x3042, 0x20, 0x3000, 0x2A, 0x2A, 0x2A, 0x5F, 0x5F, 0x7E, 0x7E, 0x60, 0x60, 0x5C, 0x5B, 0x5D, 0x28, 0x29,
   0x3C, 0x3E, 0x3A, 0x68, 0x74, 0x21, 0x0A]

def valueAlphabet : List Nat :=
  [0x78, 0x304C, 0x2A, 0x5F, 0x7E, 0x60, 0x5C, 0x5B, 0x5D, 0x28, 0x29, 0x3C, 0x3E, 0x3A, 0x68, 0x20]

def genChars (alphabet : List Nat) (maxLen : Nat) : Gen (List Nat) := do
  let n ← below (maxLen + 1)
  let mut cs := []
  for _ in [0:n] do
    cs := cs ++ [← pick alphabet]
  return cs

def genAuthor : Gen (List Nat) := do
  let mut cs ← genChars authorAlphabet 8
  -- 境目を作りやすく：リンクの始まり・閉じと URL・値の直前の `\` に寄せる
  if (← below 4) == 0 then cs := [0x5B] ++ cs
  if (← below 5) == 0 then cs := [0x5D, 0x28, 0x75, 0x29] ++ cs
  if (← below 4) == 0 then cs := cs ++ [0x5C]
  -- まれに作者の文の中の印（直後が記号なら印として読む）
  if (← below 25) == 0 then return cs ++ [markCp] ++ [← pick authorAlphabet] else return cs

def spanJson (s : Span) : Json :=
  let link : Json := match s.look.link with | some u => .str (cpStr u) | none => .null
  Json.mkObj [("text", .str (cpStr s.text)), ("fontSize", .null), ("fontWeight", if s.look.bold then (700 : Nat) else .null),
    ("color", if s.look.link.isSome then "#007AFFFF" else .null), ("backgroundColor", if s.look.code then "#7676801F" else .null),
    ("italic", if s.look.italic then true else .null), ("fontFamily", if s.look.code then "monospace" else .null),
    ("textDecoration", if s.look.strike then "strikethrough" else .null), ("link", link), ("isLink", s.look.link.isSome)]

/-- 1 件：作者の文と `${state.vK}` を並べた text、値、模型が決めた部分。部分が空なら `none`。 -/
def genRow (i : Nat) : Gen (Option Json) := do
  let parts ← below 4
  let mut template := ""
  let mut input : List Nat := []
  let mut values : Array (List Nat) := #[]
  let mut authored := false
  for k in [0:parts + 1] do
    let a ← genAuthor
    if !a.isEmpty then authored := true
    template := template ++ cpStr a
    input := input ++ a
    if k < parts then
      let v ← genChars valueAlphabet 5
      template := template ++ s!"$\{state.v{values.size}}"
      input := input ++ markValue v
      values := values.push v
  if !authored then
    template := template ++ "a"
    input := input ++ [0x61]
  let (spans, _) := JsonUIMarkdownModel.Inline.inline input
  if spans.isEmpty then return none
  let state := Json.mkObj ((List.range 3).map (fun k => (s!"v{k}", Json.str (cpStr (values.getD k [])))))
  return some (Json.mkObj [("name", .str s!"markdown inline: random {i}"), ("type", "text"),
    ("props", Json.mkObj [("text", .str template), ("format", "markdown")]),
    ("expect", Json.mkObj [("component", "text"), ("text", .str (cpStr (spans.flatMap (·.text)))),
      ("spans", .arr (spans.map spanJson).toArray),
      ("linkColor", if spans.any (·.look.link.isSome) then "#007AFFFF" else .null)]),
    ("issues", .arr #[]), ("state", state)])

end InlineGen

def main (args : List String) : IO Unit := do
  if args.head? == some "inline" then
    let count := (args.getD 1 "100").toNat!
    let seed := (args.getD 2 "1").toNat!
    let mut st : UInt64 := seed.toUInt64 * 0x9E3779B97F4A7C15 + 1
    for i in [0:count] do
      let (row, st') := (InlineGen.genRow i).run st
      st := st'
      if let some r := row then IO.println r.compress
    return
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut st : UInt64 := seed.toUInt64 * 0x9E3779B97F4A7C15 + 1
  for _ in [0:count] do
    let (text, st') := genText.run st
    st := st'
    let blocks := parse text
    IO.println (Json.mkObj [("text", .str text), ("blocks", Json.arr (blocks.map blockJson).toArray),
      ("inline", Json.arr ((blocks.flatMap inlineTexts).map Json.str).toArray)]).compress
