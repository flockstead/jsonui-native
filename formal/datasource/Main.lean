/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-data-model <件数> <乱数の種>（足し方だけの表は jsonui-data-model append <件数> <乱数の種>）
  でたらめなデータソースの宣言と出来事の列を作り、模型（State.lean）で各段の指示・published・refreshDelay・page を決め、
  `schema/samples/data/` の表と同じ形の JSON を標準出力に出す（整形は difftest/table.py）。
  出来事の番号は、今の取得・続きの取得・古い番号・まだ無い番号から選ぶ（取り消した古い取得の結果も混ぜる）。
-/
import Lean.Data.Json
import JsonUIDataModel

open Lean JsonUIDataModel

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

/-- 重み付きで選ぶ。 -/
def weighted {α} [Inhabited α] (xs : List (Nat × α)) : Gen α := do
  let total := xs.foldl (· + ·.1) 0
  let mut r ← below total
  for (w, x) in xs do
    if r < w then return x
    r := r - w
  return default

/-! ## 値の材料（日本語・絵文字・結合文字・異体字セレクタを混ぜる） -/

def parseJ (s : String) : Json := (Json.parse s).toOption.getD .null

def itemPool : List Json :=
  ["1", "\"りんご🍎\"", "{\"id\":\"か\\u3099\"}", "{\"id\":\"❤️\"}", "null", "[]", "{\"id\":\"ＡＢＣ\"}"].map parseJ

def plainPool : List Json :=
  ["null", "\"まだ\"", "{\"name\":\"りんご🍎\"}", "[1,2]", "0", "true", "{\"items\":[]}", "\"\""].map parseJ

def incomingPool : List Json :=
  ["[1,2]", "[\"ログ\"]", "\"あ\"", "\"か\\u3099\"", "\"👍🏽\"", "\"❤️\"", "\"\\u3099x\"", "\"\"", "{\"t\":\"🍎\"}",
   "1", "true", "null", "[]", "\"日本語の文\""].map parseJ

def appendInitialPool : List Json := ["null", "[]", "\"\"", "[\"x\"]", "\"こんにちは\"", "{\"a\":1}"].map parseJ

def errPool : List Err :=
  [{ message := "offline" }, { message := "見つかりません", data := parseJ "{\"code\":404}" },
   { message := "", data := parseJ "[\"❤️\"]" }]

def pathText (p : Path) : String := ".".intercalate p

/-! ## 宣言 -/

def genPaging : Gen Paging := do
  let items ← pick [["items"], ([] : Path), ["data", "edges"]]
  let cursor ← pick [none, some ["next"], some ["info", "cursor"]]
  let hasMore ← pick [none, some ["more"], some ["info", "more"]]
  let direction := if ← chance 30 then Direction.prepend else .append
  return { items, cursor, hasMore, direction }

def genSource : Gen Source := do
  let load := if ← chance 80 then Load.onAppear else .manual
  let refreshInterval ← if ← chance 40 then some <$> pick [5, 30, 7, 86400] else pure none
  let kind ← weighted [(40, 0), (35, 1), (25, 2)]
  if kind == 1 then
    let p ← genPaging
    let initial ← if ← chance 50 then pure Json.null else pure (set (.obj ∅) p.items (.arr #[]))
    return { load, refreshInterval, paging := some p, initial }
  else if kind == 2 then
    return { load, refreshInterval, mode := .append, limit := ← pick [1, 2, 3, 5, 1000],
             initial := ← pick appendInitialPool }
  else
    return { load, refreshInterval, initial := ← pick plainPool }

def sourceJson (src : Source) : Json := Id.run do
  let mut kvs : List (String × Json) := []
  kvs := kvs ++ [("load", .str (if src.load == .onAppear then "onAppear" else "manual"))]
  if let some p := src.paging then
    let mut pk : List (String × Json) := [("items", .str (pathText p.items))]
    if let some c := p.cursor then pk := pk ++ [("cursor", .str (pathText c))]
    if let some h := p.hasMore then pk := pk ++ [("hasMore", .str (pathText h))]
    if p.direction == .prepend then pk := pk ++ [("direction", .str "prepend")]
    kvs := kvs ++ [("paging", Json.mkObj pk)]
  if let some i := src.refreshInterval then kvs := kvs ++ [("refreshInterval", toJson i)]
  if src.mode == .append then kvs := kvs ++ [("mode", .str "append"), ("limit", toJson src.limit)]
  if src.initial != .null then kvs := kvs ++ [("initial", src.initial)]
  return Json.mkObj kvs

/-! ## 出来事 -/

/-- 1 ページ分の応答。たまに項目が配列でない・無いものを混ぜる。 -/
def genPage (p : Paging) (serial : Nat) : Gen Json := do
  let n ← below 4
  let mut items : Array Json := #[]
  for _ in [0:n] do items := items.push (← pick itemPool)
  let shape ← weighted [(85, 0), (8, 1), (7, 2)]
  let itemsValue : Option Json := if shape == 0 then some (.arr items) else if shape == 1 then some (.str "x") else none
  if p.items.isEmpty then
    return itemsValue.getD (.obj ∅)
  let mut page : Json := .obj ∅
  if let some v := itemsValue then page := set page p.items v
  if let some c := p.cursor then
    page := set page c (← pick [Json.str s!"c{serial}", .null])
  if let some h := p.hasMore then
    if let some v ← pick [some (Json.bool true), some (.bool true), some (.bool false), some (.str "yes"), some (toJson (1 : Nat)), none] then
      page := set page h v
  return page

/-- 続きがある 1 ページ分の応答（項目 2 つ・カーソル・hasMore が true）。 -/
def goodPage (p : Paging) (serial : Nat) : Json := Id.run do
  let items := Json.arr #[parseJ "\"りんご🍎\"", parseJ "{\"id\":\"か\\u3099\"}"]
  if p.items.isEmpty then return items
  let mut page := set (.obj ∅) p.items items
  if let some c := p.cursor then page := set page c (.str s!"c{serial}")
  if let some h := p.hasMore then page := set page h (.bool true)
  return page

def genValue (src : Source) (serial : Nat) : Gen Json := do
  match src.paging with
  | some p => genPage p serial
  | none => if src.mode == .append then pick incomingPool else pick plainPool

def genID (s : St) : Gen Nat := do
  -- 続きの取得が走っていれば、その結果を多めに出す（続きのページの分岐を通すため）
  let moreW := if s.moreInFlight.isSome then 60 else 0
  let choices : List (Nat × Option Nat) :=
    [(55, s.inFlight), (moreW, s.moreInFlight), (12, some (← below (s.lastID + 1))), (8, some (s.lastID + 1))]
  match ← weighted choices with
  | some id => return if id == 0 then 1 else id
  | none => return max 1 s.lastID

def genEvent (src : Source) (s : St) (serial : Nat) : Gen Event := do
  -- 続きを読める状態なら loadMore を多めに出す
  let pagingW := if src.paging.isSome then (if s.hasMore src && s.status == .success then 40 else 12) else 2
  let refreshW := if src.refreshInterval.isSome then 8 else 2
  let receivedW := if src.mode == .append then 16 else 5
  -- 続きの取得が走っていれば、その結果（成功・失敗）を多めに出す
  let succeededW := if s.moreInFlight.isSome then 45 else 14
  let kind ← weighted [(12, 0), (5, 1), (8, 2), (7, 3), (5, 4), (pagingW, 5), (refreshW, 6), (succeededW, 7), (receivedW, 8),
    (6, 9), (7, 10)]
  match kind with
  | 0 => return .start false
  | 1 => return .start true
  | 2 => return .stop
  | 3 => return .reload
  | 4 => return .changed
  | 5 => return .loadMore
  | 6 => return .refresh
  | 7 => return .succeeded (← genID s) (← genValue src serial)
  | 8 => return .received (← genID s) (← genValue src serial)
  | 9 => return .finished (← genID s)
  | _ => return .failed (← genID s) (← pick errPool)

def eventJson : Event → Json
  | .start false => "start"
  | .start true => "startChanged"
  | .stop => "stop"
  | .loadMore => "loadMore"
  | .reload => "reload"
  | .refresh => "refresh"
  | .changed => "changed"
  | .succeeded id v => Json.mkObj [("succeeded", toJson id), ("value", v)]
  | .received id v => Json.mkObj [("received", toJson id), ("value", v)]
  | .finished id => Json.mkObj [("finished", toJson id)]
  | .failed id e => Json.mkObj [("failed", toJson id), ("message", .str e.message), ("data", e.data)]

def effectText : Effect → String
  | .fetch id => s!"fetch {id}"
  | .cancel id => s!"cancel {id}"

def genCase (i : Nat) : Gen Json := do
  let src ← genSource
  let len := 6 + (← below 25)
  let mut s := St.init src
  let mut steps : Array Json := #[]
  for k in [0:len] do
    -- ページ送りのときは、半分の件で「表示 → 続きのある 1 ページ目」から始める（続きのページの分岐を通すため）
    let primed := src.paging.isSome && i % 2 == 0
    let e ← if primed && k == 0 then pure (Event.start false)
      else if primed && k == 1 then pure (Event.succeeded s.lastID (goodPage (src.paging.getD { items := [] }) (i * 100 + k)))
      else genEvent src s (i * 100 + k)
    let (s', effects) := step src s e
    s := s'
    let mut kv : List (String × Json) :=
      [("event", eventJson e), ("effects", .arr (effects.map (Json.str ∘ effectText)).toArray),
       ("published", s.published src), ("refreshDelay", match s.refreshDelay src with
          | some d => toJson d
          | none => .null)]
    let fetched := effects.filterMap fun | .fetch id => some id | _ => none
    if let some id := fetched.getLast? then kv := kv ++ [("page", s.page src id)]
    steps := steps.push (Json.mkObj kv)
  return Json.mkObj [("name", .str s!"model {i}"), ("source", sourceJson src),
    ("initial", (St.init src).published src), ("steps", .arr steps)]

/-! ## 足し方だけの表（`schema/samples/stream/append-model-random.json`） -/

/-- 結合文字・異体字セレクタ・ZWJ・肌の色・国旗の半分と、それぞれの範囲のすぐ外を多めに混ぜた文字の材料（コードポイント）。 -/
def charPool : List Nat :=
  [0x3042, 0x304B, 0x3099, 0x309A, 0x65, 0x301, 0x300, 0x36F, 0x2764, 0xFE0F, 0xFE0E, 0x1F44D, 0x1F3FD,
   0x200D, 0x1F468, 0x1F469, 0x1F1EF, 0x1F1F5, 0x61, 0xFF3A, 0xE0100, 0xE01EF, 0x6F22, 0x20, 0x1F3FB, 0x1F3FF, 0x1F400,
   0x2FF, 0x370, 0x3098, 0x309B, 0xFDFF, 0xFE10, 0x200C, 0x200E, 0xE01F0]

def genText : Gen String := do
  let n ← weighted [(1, 0), (3, 1), (4, 3), (4, 6), (2, 12)]
  let mut out := ""
  for _ in [0:n] do
    out := out.push (Char.ofNat (← pick charPool))
  return out

def genLeaf : Gen Json := do
  match ← weighted [(3, 0), (5, 1), (1, 3), (1, 4), (1, 5)] with
  | 0 => return .null
  | 1 => return .str (← genText)
  | 3 => return toJson (← below 100)
  | 4 => return .bool (← chance 50)
  | _ => return Json.mkObj [("t", .str (← genText))]

/-- 値（1 段目だけ配列にもなる。配列の中は配列にしない）。 -/
def genAppendValue : Gen Json := do
  if (← below 3) == 0 then
    let n ← weighted [(1, 0), (3, 1), (3, 3), (2, 7)]
    let mut a := #[]
    for _ in [0:n] do a := a.push (← genLeaf)
    return .arr a
  genLeaf

def genAppendCase (i : Nat) : Gen Json := do
  let current ← genAppendValue
  let incoming ← genAppendValue
  let limit ← weighted [(4, (← below 4) + 1), (4, (← below 12) + 1), (1, 10000)]
  let problem := incoming == .null || (joined current incoming).isNone
  return Json.mkObj [("name", .str s!"model {i}"), ("current", current), ("incoming", incoming),
    ("limit", toJson limit), ("expected", streamAppend limit current incoming), ("problem", .bool problem)]

/-! ## ノードの data の見える範囲の表（Scope.lean） -/

/-- 名前の番号から正規等価の代表へ（番号と綴りは difftest/scope.py の NAMES と同じ順）。
  0 K・1 KELVIN SIGN（0 と等価）・2 é（NFC）・3 e + U+0301（2 と等価）・4 が（NFC）・5 か + U+3099（4 と等価）・
  6 全角ｋ・7 k・8 ❤・9 ❤️・10 cart・11 Cart -/
def scopeNf : Nat → Nat
  | 1 => 0
  | 3 => 2
  | 5 => 4
  | n => n

def scopeNames : List Nat := List.range 12

/-- 互いに正規等価でない名前をでたらめに選ぶ。 -/
def pickNames (maxCount : Nat) : Gen (List Nat) := do
  let mut out : List Nat := []
  for _ in [0:(← below (maxCount + 1))] do
    let n ← pick scopeNames
    if out.all (fun m => scopeNf m != scopeNf n) then out := out ++ [n]
  return out

def targetJson : Scope.Target → Json
  | .screen => .str "screen"
  | .node o => toJson o
  | .hidden => .str "hidden"

def genScope : Gen Json := do
  let screen ← pickNames 4
  let depth ← below 4
  let mut layers : List Scope.Layer := []
  for o in [0:depth] do
    layers := layers ++ [{ owner := o, names := (← pickNames 3) }]
  -- 値は「持ち主 × 100 + 名前」（画面は持ち主 99）。読んだかどうかは difftest/scope.py が決める
  let screenFields := screen.map fun n => (n, 9900 + n)
  let fields := Scope.overlay scopeNf (fun o n => o * 100 + n) screenFields layers
  let per := scopeNames.map fun n =>
    Json.mkObj [("name", toJson n), ("target", targetJson (Scope.target scopeNf layers n)),
      ("value", match Scope.lookup fields n with | some v => toJson v | none => .null)]
  return Json.mkObj [("screen", toJson screen),
    ("layers", .arr (layers.map fun l => Json.mkObj [("owner", toJson l.owner), ("names", toJson l.names)]).toArray),
    ("names", .arr per.toArray), ("dataKeys", toJson (fields.map (·.1)))]

def main (args : List String) : IO UInt32 := do
  if let ["append", countText, seedText] := args then
    let gen : Gen (Array Json) := do
      let mut cases := #[]
      for i in [0:countText.toNat!] do cases := cases.push (← genAppendCase i)
      return cases
    let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
    IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
    return 0
  if let ["scope", countText, seedText] := args then
    let gen : Gen (Array Json) := do
      let mut cases := #[]
      for _ in [0:countText.toNat!] do cases := cases.push (← genScope)
      return cases
    let (cases, _) := gen.run (UInt64.ofNat seedText.toNat! ||| 1)
    IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
    return 0
  let [countText, seedText] := args | IO.eprintln "usage: jsonui-data-model <count> <seed> | append <count> <seed> | scope <count> <seed>"; return 2
  let count := countText.toNat!
  let seed := seedText.toNat!
  let gen : Gen (Array Json) := do
    let mut cases := #[]
    for i in [0:count] do cases := cases.push (← genCase i)
    return cases
  let (cases, _) := gen.run (UInt64.ofNat seed ||| 1)
  IO.println (Json.compress (Json.mkObj [("cases", .arr cases)]))
  return 0
