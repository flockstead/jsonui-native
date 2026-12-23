/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-nav-model <件数> <乱数の種>
  出力（標準出力）：schema/samples/navigation-stack/ の表と同じ形の行の JSON 配列。
-/
import Lean.Data.Json
import JsonUINavModel

open Lean JsonUINavModel

/-- `back` の結果の値（表の JSON）。模型は番号の文字列として持つ。 -/
def jn (n : Nat) : Json := .num (JsonNumber.fromNat n)

def results : Array Json :=
  #[.str "東京都🗼", .null, jn 1, Json.mkObj [("id", .str "が")], .arr #[], .str ""]

def resultJson (s : String) : Json := results[s.toNat!]?.getD .null

def routes : Array String := #["a", "b", "住所を選ぶ", "❤️", "home"]

structure G where
  st : UInt64

def G.nat (g : G) (n : Nat) : Nat × G :=
  let x := g.st * 6364136223846793005 + 1442695040888963407
  ((x >>> 33).toNat % (max n 1), ⟨x⟩)

def onResultJson (n : Nat) : Json :=
  .arr ((List.replicate n (Json.mkObj [("type", .str "setState"), ("path", .str "picked"), ("value", .str "${result}")])).toArray)

def entryText (e : Entry) : String :=
  s!"{e.id} {if e.modal then "+" else ""}{e.route}" ++ (if e.params = "null" then "" else " " ++ e.params) ++
    (if e.sheet then " sheet:medium,large" else "")

def sheetLayers (s : St) : List (List Nat) :=
  s.entries.foldl (fun (acc : List (List Nat)) e =>
    if e.sheet || acc.isEmpty then acc ++ [[e.id]]
    else acc.dropLast ++ [(acc.getLast?.getD []) ++ [e.id]]) []

def natArr (l : List Nat) : Json := .arr (l.map jn).toArray

def sorted (l : List Nat) : List Nat := (l.eraseDups.toArray.qsort (· < ·)).toList

def describe (s : St) : List (String × Json) :=
  let shape : List (String × Json) :=
    if s.entries.length > 20 then
      [("count", (jn s.entries.length)), ("top", .str ((s.entries.getLast?.map entryText).getD ""))]
    else
      [("stack", .arr (s.entries.map (fun e => Json.str (entryText e))).toArray),
       ("leading", .arr ((List.range s.entries.length).map (fun i => Json.str (leading s i))).toArray),
       ("sheetLayers", .arr ((sheetLayers s).map natArr).toArray)]
  let pending : Json := match s.pending with
    | some d => Json.mkObj [("entry", (jn d.entry)), ("result", resultJson d.result), ("onResult", (jn d.len))]
    | none => .null
  shape ++ [("pending", pending), ("awaiting", natArr (sorted s.awaiting)),
    ("loses", natArr ((s.entries.map (·.id)).filter (fun i => s.lost.contains i)))]

/-- 番号を選ぶ（今の並びの番号が多め、無い番号も混ぜる）。 -/
def pickId (s : St) (g : G) : Nat × G :=
  let (k, g) := g.nat 4
  if k = 0 then g.nat (s.next + 2)
  else
    let ids := s.ids
    let (i, g) := g.nat ids.length
    (ids[i]?.getD 0, g)

/-- 出来事を 1 つ作る。表の event と、模型の出来事。 -/
def pickEvent (s : St) (g : G) : Json × Ev × G :=
  let (k, g) := g.nat 20
  let (ri, g) := g.nat routes.size
  let r := routes[ri]!
  let (vi, g) := g.nat results.size
  let v := toString vi
  match k with
  | 0 | 1 => (Json.arr #["push", .str r], .push r "null", g)
  | 2 => (Json.arr #["present", .str r], .present r "null", g)
  | 3 => (Json.arr #["navigate", .str r, .null, "sheet"], .sheet r "null", g)
  | 4 =>
    let (pi, g) := g.nat 4
    let p := #["modal", "push", "fade", "root"][pi]!
    (Json.arr #["navigate", .str r, .null, .str p], .nav r "null" p, g)
  | 5 => (Json.arr #["reset", .str r], .reset r "null", g)
  | 6 | 7 => (Json.arr #["back"], .back, g)
  | 8 | 9 => (Json.arr #["back", resultJson v], .backR v, g)
  | 10 => (Json.arr #["dismiss"], .dismiss, g)
  | 11 =>
    let (i, g) := pickId s g
    (Json.arr #["popTo", (jn i)], .popTo i, g)
  | 12 | 13 | 14 =>
    let (pi, g) := g.nat 5
    let p := #["push", "push", "modal", "sheet", "root"][pi]!
    let (n, g) := g.nat 3
    let (fk, g) := g.nat 3
    if fk = 0 then
      let (i, g) := pickId s g
      (Json.arr #["open", .str r, .str p, onResultJson n, (jn i)], .openR r p n (some i), g)
    else (Json.arr #["open", .str r, .str p, onResultJson n], .openR r p n none, g)
  | 15 | 16 =>
    let (i, g) := pickId s g
    let (wk, g) := g.nat 3
    if wk = 0 then (Json.arr #["close", (jn i)], .close i none, g)
    else (Json.arr #["close", (jn i), resultJson v], .close i (some v), g)
  | 17 | 18 =>
    -- 受け取っていない結果があれば、たいていはその画面で受け取る
    let (tk, g) := g.nat 3
    let (i, g) := match s.pending with
      | some d => if tk = 0 then pickId s g else (d.entry, g)
      | none => pickId s g
    (Json.arr #["take", (jn i)], .take i, g)
  | _ => (Json.arr #["restore"], .restore, g)

/-! ## タブ -/

def paramsPool : Array String := #["null", "{}", "{\"q\":\"\"}", "{\"id\":1}"]

def paramsJson (q : String) : Json := (Json.parse q).toOption.getD .null

def tabRoutes : Array String := #["home", "search", "me", "が"]
def tabNavRoutes : Array String := #["home", "search", "me", "が", "か\u3099", "a", "b"]

def ij (i : Int) : Json := .num (JsonNumber.fromInt i)

def tabsDescribe (t : Tabs) : List (String × Json) :=
  [("selected", jn t.selected),
   ("stacks", .arr (t.stacks.map (fun s => Json.arr (s.entries.map (fun e => Json.str (entryText e))).toArray)).toArray)]

def pickTabEvent (t : Tabs) (g : G) : Json × TEv × G :=
  let (k, g) := g.nat 12
  let n := t.roots.length
  match k with
  | 0 | 1 | 2 =>
    let (i, g) := g.nat (n + 2)
    let ix : Int := (i : Int) - 1
    (Json.arr #["select", ij ix], .select ix, g)
  | 3 | 4 | 5 | 6 =>
    let (ri, g) := g.nat tabNavRoutes.size
    let r := tabNavRoutes[ri]!
    let (qi, g) := g.nat paramsPool.size
    let q := paramsPool[qi]!
    let (pi, g) := g.nat 6
    let p := #["root", "root", "push", "modal", "sheet", "fade"][pi]!
    (Json.arr #["navigate", .str r, paramsJson q, .str p], .nav r q p, g)
  | 7 | 8 => (Json.arr #["back"], .back, g)
  | 9 => (Json.arr #["dismiss"], .dismiss, g)
  | _ =>
    let (i, g) := g.nat (n + 2)
    let ix : Int := (i : Int) - 1
    (Json.arr #["backToStart", ij ix], .backToStart ix, g)

def tabsMain (count seed : Nat) : IO Unit := do
  let mut g : G := ⟨UInt64.ofNat (seed * 2654435761 + 7)⟩
  let mut cases : Array Json := #[]
  for c in [0:count] do
    let (n, g1) := g.nat 3
    g := g1
    let mut roots : List Root := []
    for j in [0:n + 2] do
      let (qi, g2) := g.nat 2
      g := g2
      roots := roots ++ [⟨tabRoutes[j]!, #["null", "{\"q\":\"\"}"][qi]!⟩]
    let (sel, g3) := g.nat (n + 3)
    g := g3
    let mut t := Tabs.init roots sel
    let init := t
    let mut steps : Array Json := #[]
    let (m, g4) := g.nat 10
    g := g4
    for _ in [0:m + 6] do
      let (ev, e, g5) := pickTabEvent t g
      g := g5
      let next := tstep t e
      t := next.getD t
      steps := steps.push (Json.mkObj ([("event", ev), ("changed", Json.bool next.isSome)] ++ tabsDescribe t))
    let rootsJson := Json.arr (roots.map (fun r =>
      if r.params = "null" then Json.mkObj [("route", .str r.route)]
      else Json.mkObj [("route", .str r.route), ("params", paramsJson r.params)])).toArray
    cases := cases.push (Json.mkObj [("name", .str s!"model random {c}"), ("roots", rootsJson), ("selected", jn sel),
      ("initial", Json.mkObj (tabsDescribe init)), ("steps", .arr steps)])
  IO.println (Json.arr cases).compress

def main (args : List String) : IO Unit := do
  if args.head? = some "tabs" then
    tabsMain ((args.getD 1 "100").toNat!) ((args.getD 2 "1").toNat!)
    return
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut g : G := ⟨UInt64.ofNat (seed * 2654435761 + 1)⟩
  let mut cases : Array Json := #[]
  for c in [0:count] do
    let mut s := St.init "home"
    let mut steps : Array Json := #[]
    let (n, g1) := g.nat 15
    g := g1
    for _ in [0:n + 6] do
      let (big, g2) := g.nat 40
      g := g2
      if big = 0 && s.entries.length < maxEntries then
        -- 上限まで積む（どれも開ける）
        let times := maxEntries - s.entries.length
        let mut s' := s
        for _ in [0:times] do
          s' := (append s' "a" "null" false false).getD s'
        s := s'
        steps := steps.push (Json.mkObj ([("event", Json.arr #["push", "a"]), ("repeat", (jn times)),
          ("changed", Json.bool true)] ++ describe s))
      else
        let (ft, g4) := g.nat 2
        g := g4
        let (ev, e, g3) := match s.pending with
          -- 結果が届いたら、半分はすぐ受け取る（受け取る画面は pickEvent と同じく、たいていは届いた画面）
          | some d => if ft = 0 then (Json.arr #["take", jn d.entry], Ev.take d.entry, g) else pickEvent s g
          | none => pickEvent s g
        g := g3
        let next := step s e
        s := next.getD s
        steps := steps.push (Json.mkObj ([("event", ev), ("changed", Json.bool next.isSome)] ++ describe s))
    cases := cases.push (Json.mkObj [("name", .str s!"model random {c}"), ("root", .str "home"),
      ("initial", Json.mkObj (describe (St.init "home"))), ("steps", .arr steps)])
  IO.println (Json.arr cases).compress
