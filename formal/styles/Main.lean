/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-styles-model <件数> <乱数の種>
  でたらめなテーマ（名前付きのスタイルと `defaults`）・`type`・ノードの `props`（`props.style` の参照・`null`・面の見た目のキー）を作り、
  模型（Styles.lean）で重ねた `props` と報告の場所を、iOS と Android の組み込みの既定でそれぞれ決めて、1 行に 1 件の JSON を出す
  （整形は difftest/table.py）。
-/
import Lean.Data.Json
import JsonUIStylesModel

open Lean JsonUIStylesModel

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

def chance (n : Nat) : Gen Bool := return (← below n) == 0

/-- 組み込みの既定（仕様 15.2 節。iOS と Android）。 -/
def standardIOS : List (String × Props) :=
  [("button", [("background", .str "#007AFF"), ("color", .str "#FFFFFF"), ("cornerRadius", (10 : Nat)),
    ("padding", Json.mkObj [("horizontal", (16 : Nat)), ("vertical", (10 : Nat))]), ("fontWeight", .str "semibold"),
    ("textAlign", .str "center")])]

def standardAndroid : List (String × Props) :=
  [("button", [("background", .str "#6750A4"), ("color", .str "#FFFFFF"), ("cornerRadius", (20 : Nat)),
    ("padding", Json.mkObj [("horizontal", (24 : Nat)), ("vertical", (10 : Nat))]), ("fontSize", (14 : Nat)),
    ("fontWeight", .str "medium"), ("textAlign", .str "center")])]

/-- テーマに定義する名前。正規等価な 2 つ（NFC と NFD の「が」）は同じオブジェクトに入れると読む側でまとまるので、NFC だけを定義する。 -/
def definedNames : List String := ["primary", "large", "ghost", "主", "が", "❤️", "a.b", " "]
/-- 参照に使う名前（定義に無い名前・大文字小文字違い・NFD・異体字セレクタなし・空を含む）。 -/
def refNames : List String := definedNames ++ ["missing", "Primary", "が", "❤", ""]

def types : List String := ["button", "text", "badge", "image", "column"]

/-- 面の見た目と文字のキーを多めに選ぶ。 -/
def hotKeys : List String := ["background", "border", "material", "typography", "fontSize", "fontWeight", "color", "padding", "cornerRadius"]

def genValue : Gen Json := do
  match ← below 7 with
  | 0 => return .null
  | 1 => return Json.num (← below 40 : Nat)
  | 2 => return .str (← pick ["#000000", "#FFFFFF00", "@color/brand", "thin", "bold", "@typography/headline", "中央", "🛒"])
  | 3 => return Json.mkObj [("color", .str "#000000"), ("width", (← below 4 : Nat))]
  | 4 => return .bool (← chance 2)
  | 5 => return Json.arr #[(1 : Nat), (2 : Nat)]
  | _ => return Json.num (← below 400 : Nat)

def genStyleKey : Gen String := do
  if ← chance 2 then pick hotKeys else pick styleKeys

def genStyle : Gen Props := do
  let n ← below 5
  let mut p : Props := []
  for _ in [0:n] do
    let k ← genStyleKey
    if (p.find? (·.1 == k)).isNone then p := p ++ [(k, ← genValue)]
  return p

def genTheme : Gen (Json × Theme) := do
  let mut styles : List (String × Props) := []
  for name in definedNames do
    if ← chance 2 then styles := styles ++ [(name, ← genStyle)]
  let mut defaults : List (String × List String) := []
  let mut defaultsJson : List (String × Json) := []
  for type in types do
    match ← below 6 with
    | 0 =>
      -- 定義した名前の配列（空のこともある）
      let k ← below 3
      let mut names : List String := []
      for _ in [0:k] do
        if !styles.isEmpty then names := names ++ [(← pick styles).1]
      defaults := defaults ++ [(type, names)]
      defaultsJson := defaultsJson ++ [(type, Json.arr (names.map (fun n => Json.str ("@style/" ++ n))).toArray)]
    | 1 =>
      if !styles.isEmpty then
        let n := (← pick styles).1
        defaults := defaults ++ [(type, [n])]
        defaultsJson := defaultsJson ++ [(type, .str ("@style/" ++ n))]
    | 2 =>
      -- null はキーが無いのと同じ
      defaultsJson := defaultsJson ++ [(type, .null)]
    | _ => pure ()
  let stylesJson := Json.mkObj (styles.map fun (n, p) => (n, Json.mkObj p))
  let json := Json.mkObj ([("styles", stylesJson)] ++ (if defaultsJson.isEmpty then [] else [("defaults", Json.mkObj defaultsJson)]))
  -- 読んだテーマは null の値を捨てる（模型の Theme.style も null を見ない）
  return (json, { styles, defaults })

def genRef : Gen Json := do
  return .str ("@style/" ++ (← pick refNames))

def genStyleProp : Gen Json := do
  match ← below 10 with
  | 0 | 1 | 2 => genRef
  | 3 | 4 | 5 =>
    let n ← below 5
    let mut xs : Array Json := #[]
    for _ in [0:n] do
      xs := xs.push (← if ← chance 5 then pure Json.null else genRef)
    return .arr xs
  | 6 =>
    -- 参照でない配列（@style/ で始まらない値が混じる）・空の配列・null だけ
    return .arr (← pick [#[], #[Json.null], #[Json.str "@style/primary", Json.str "primary"], #[Json.str "@style/large", (1 : Nat)]])
  | 7 =>
    -- 32 個の境目
    let n ← pick [31, 32, 33, 40]
    let mut xs : Array Json := #[]
    for i in [0:n] do
      let name ← if i % 7 == 6 then pure "missing" else pick definedNames
      xs := xs.push (.str ("@style/" ++ name))
    return .arr xs
  | 8 => return .str (← pick ["primary", "@Style/primary", "style/primary", "＠style/primary", "@color/brand"])
  | _ => genValue

def genProps : Gen Props := do
  let mut p : Props := []
  if ← chance 2 then p := p ++ [("style", ← genStyleProp)]
  let n ← below 4
  for _ in [0:n] do
    let k ← if ← chance 4 then pick ["title", "disabled", "text"] else genStyleKey
    if (p.find? (·.1 == k)).isNone then p := p ++ [(k, ← genValue)]
  -- props の中の順もでたらめにする（style が後ろに来る形）
  if ← chance 3 then p := p.reverse
  return p

def genCase (i : Nat) : Gen Json := do
  let (themeJson, theme) ← genTheme
  let type ← pick types
  let props ← genProps
  let (ios, issues) := expand standardIOS props type "props" (some theme)
  let (android, issues2) := expand standardAndroid props type "props" (some theme)
  -- 報告は組み込みの既定に依らない
  let _ := issues2
  return Json.mkObj [("name", .str s!"random {i}"), ("theme", themeJson), ("type", .str type), ("props", Json.mkObj props),
    ("expectIOS", Json.mkObj ios), ("expectAndroid", Json.mkObj android),
    ("issues", Json.arr (issues.map (fun at_ => Json.str ("invalidProp@" ++ at_))).toArray)]

def main (args : List String) : IO Unit := do
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut st : UInt64 := seed.toUInt64 * 0x9E3779B97F4A7C15 + 1
  for i in [0:count] do
    let (c, st') := (genCase i).run st
    st := st'
    IO.println c.compress
