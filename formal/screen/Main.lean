/-
  差分テストの表を作る実行ファイル。
  使い方:
    jsonui-screen-model load <件数> <乱数の種>   … screen/load.json と同じ形の cases
  ドキュメントは番号 n を {"version": 1, "body": {"type": "text", "props": {"text": "画面 n"}}} に、
  失敗は番号 e を文言（日本語・絵文字を含む）と data に写して書く。
-/
import Lean.Data.Json
import JsonUIScreenModel

open Lean JsonUIScreenModel

instance : Inhabited Event := ⟨.start⟩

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

def chance (n : Nat) : Gen Bool := do return (← below n) == 0

def docJson (n : Nat) : Json :=
  let text := if n % 3 == 0 then s!"画面 {n}🍎" else if n % 3 == 1 then s!"が面 {n}" else s!"page {n} ❤️"
  Json.mkObj [("version", 1), ("body", Json.mkObj [("type", "text"), ("props", Json.mkObj [("text", .str text)])])]

def errMessage (e : Nat) : String :=
  match e % 4 with
  | 0 => "圏外です"
  | 1 => "サーバの誤り"
  | 2 => s!"timeout {e} ⏱️"
  | _ => ""

def errData (e : Nat) : Json :=
  if e % 2 == 0 then .null else Json.mkObj [("code", .num (JsonNumber.fromInt (-(Int.ofNat e) - 1000)))]

def optJson {α} (f : α → Json) : Option α → Json
  | some a => f a
  | none => .null

def phaseJson : Phase → Json
  | .idle => "idle" | .loading => "loading" | .ready => "ready" | .failed => "failed"

def sourceJson : Source → Json
  | .cache => "cache" | .network => "network" | .fallback => "fallback"

def published (s : State) : Json :=
  Json.mkObj [
    ("phase", phaseJson s.phase),
    ("source", optJson sourceJson s.source),
    ("document", optJson docJson s.document),
    ("refreshing", .bool s.refreshing),
    ("error", optJson (fun e => Json.mkObj [("message", .str (errMessage e)), ("data", errData e)]) s.error)]

def effectJson : Effect → Json
  | .readCache => "readCache"
  | .fetch i => .str s!"fetch {i}"
  | .cancel i => .str s!"cancel {i}"
  | .writeCache _ => "writeCache"

def eventJson : Event → Json
  | .start => "start" | .stop => "stop" | .refresh => "refresh"
  | .cacheLoaded none => Json.mkObj [("cacheLoaded", .null)]
  | .cacheLoaded (some c) => Json.mkObj [("cacheLoaded", Json.mkObj [("document", docJson c.doc), ("age", .num (JsonNumber.fromInt c.age))])]
  | .succeeded i d => Json.mkObj [("succeeded", .num i), ("document", docJson d)]
  | .failed i e => Json.mkObj [("failed", .num i), ("message", .str (errMessage e)), ("data", errData e)]

def eventName : Event → String
  | .start => "start" | .stop => "stop" | .refresh => "refresh"
  | .cacheLoaded none => "miss" | .cacheLoaded (some _) => "cache"
  | .succeeded i _ => s!"ok{i}" | .failed i _ => s!"ng{i}"

/-- 今の状態から、起こりやすい出来事に寄せて 1 つ選ぶ。古い番号の結果（遅れて終わった取得）も混ぜる。 -/
def genEvent (s : State) (counter : Nat) (maxAge : Option Int) : Gen Event := do
  let r ← below 20
  -- 結果の番号：進んでいる取得か、それより前（遅れて終わった古い取得）か、まだ無い番号
  let resultId : Gen Nat := do
    match s.inFlight with
    | some i => if ← chance 3 then return (← below (s.lastId + 2)) else return i
    | none => return (← below (s.lastId + 2))
  if s.readingCache && r < 8 then
    if ← chance 3 then return .cacheLoaded none
    let m := maxAge.getD 60
    let age : Int ← pick [-1, 0, 1, m - 1, m, m + 1, 30]
    return .cacheLoaded (some { doc := 100 + counter, age })
  if r < 3 then return .start
  if r < 5 then return .stop
  if r < 8 then return .refresh
  -- 進んでいる取得が無いときの結果は半分だけ（残りは取得を始めるきっかけに回す）
  if r < 19 && s.inFlight.isNone && (← chance 2) then return (← pick [.start, .refresh, .refresh])
  if r < 15 then return .succeeded (← resultId) counter
  if r < 19 then return .failed (← resultId) counter
  -- 読んでいないときのキャッシュの到着（遅れて届いた読み込み）
  return .cacheLoaded (some { doc := 200 + counter, age := 0 })

def genCase (idx : Nat) : Gen Json := do
  let maxAge : Option Int ← pick [none, some 0, some 60, some 60, some (-5), some 1]
  let fallback : Option Nat ← pick [none, none, some 900]
  let mut s : State := { maxAge, fallback }
  let initial := published s
  let n := (← below 10) + 3
  let mut steps : Array Json := #[]
  let mut tags : Array String := #[]
  let mut cache : Option Nat := none
  -- 最初はたいてい start から
  for k in [0:n] do
    let e ← if k == 0 && (← below 5) != 0 then pure Event.start else genEvent s (k + 1) maxAge
    let (s', fx) := s.step e
    cache := cacheAfter cache fx
    s := s'
    tags := tags.push (eventName e)
    steps := steps.push (Json.mkObj [
      ("event", eventJson e),
      ("effects", Json.arr (fx.map effectJson).toArray),
      ("published", published s)])
  return Json.mkObj [
    ("name", .str s!"model {idx}: {" ".intercalate tags.toList}"),
    ("maxAge", optJson (fun m => .num (JsonNumber.fromInt m)) maxAge),
    ("fallback", optJson docJson fallback),
    ("initial", initial),
    ("steps", Json.arr steps),
    ("cache", optJson docJson cache)]

def main (args : List String) : IO Unit := do
  match args with
  | ["load", n, seed] =>
    let gen : Gen (Array Json) := do
      let mut out := #[]
      for i in [0:n.toNat!] do out := out.push (← genCase i)
      return out
    let (cases, _) := gen.run (seed.toNat!.toUInt64 * 2654435761 + 1)
    IO.println (Json.arr cases).compress
  | _ => IO.eprintln "usage: jsonui-screen-model load <count> <seed>"
