/-
  画面の中で使い回す部品（仕様 1.6 節。`components` と部品の束）を読むときの展開の模型。

  ・定義の中身は、定義の場所に 1 回だけ確かめる（使う所の名前と引数だけを見て、中の部品は展開しない）
  ・画面の `body` を読むとき、使う所に部品の中身を展開する。中身の中の報告は捨てる（定義の場所に出したので）
  ・展開の上限：循環（展開している途中の部品をまた使う。画面の部品と束の部品は名前が同じでも別）・入れ子 8 段・
    1 つの画面で展開 1000 回・展開して作るノード 10000 個・展開したあとの木の深さ 512 段。超えたら読み飛ばし、
    ノードの数と深さは最初に読み飛ばしたノードの場所に 1 回だけ報告する
  ・束の部品の中で使う部品は束の中だけから探す。画面の部品の中・画面では、画面の `components` を先に、無ければ束を探す
  ・数える順は、ノードの子 → スロット（キーの UTF-16 の順）の深さ優先

  ノードは種類・子・スロット・（部品を使うなら）書いた引数の名前だけを持つ。id・props・イベントなどは模型の外。
  再帰は残りの手数（`fuel`）で止める（実行ファイルは十分に大きな値で回す。上限があるので実際には尽きない）。
-/

namespace JsonUIComponentsModel

/-- 読むノード。`type` が `@component/名前` なら部品を使うノードで、`given` は書いた引数の名前。 -/
inductive N where
  | node (type : String) (children : List N) (slots : List (String × N)) (given : List String)
  deriving Repr, Inhabited

/-- 読んだノード（展開したあと）。`comp` は部品を展開したノードの部品の名前。 -/
inductive O where
  | mk (type : String) (comp : Option String) (children : List O) (slots : List (String × O))
  deriving Repr, Inhabited

structure Def where
  args : List String
  body : Option N
  deriving Repr, Inhabited

def maxNesting : Nat := 8
def maxExpansions : Nat := 1000
def maxExpandedNodes : Nat := 10000
def maxTreeDepth : Nat := 512

def prefix_ : String := "@component/"

/-- `@component/名前` なら名前。 -/
def compName? (t : String) : Option String :=
  if t.startsWith prefix_ then some (t.drop prefix_.length).toString else none

/-- UTF-16 のコード単位。 -/
def utf16 (c : Char) : List Nat :=
  let n := c.toNat
  if n < 0x10000 then [n] else [0xD800 + (n - 0x10000) / 0x400, 0xDC00 + (n - 0x10000) % 0x400]

def lexLe : List Nat → List Nat → Bool
  | [], _ => true
  | _ :: _, [] => false
  | a :: as, b :: bs => if a < b then true else if b < a then false else lexLe as bs

def utf16Le (a b : String) : Bool := lexLe (a.toList.flatMap utf16) (b.toList.flatMap utf16)

/-- 展開の途中の状態。 -/
structure St where
  /-- 画面の部品 -/
  screen : List (String × Def) := []
  /-- 束の部品 -/
  library : List (String × Def) := []
  /-- 定義の中身を確かめているところ（中の部品は展開しない） -/
  checking : Bool := false
  /-- 展開している部品（外側から順）。名前と、束の部品か -/
  stack : List (String × Bool) := []
  expansions : Nat := 0
  expandedNodes : Nat := 0
  depth : Nat := 0
  reportedDepth : Bool := false
  /-- 報告（展開の中では捨てる） -/
  issues : List String := []
  /-- 展開そのものの報告（循環・深さ・回数・ノードの数・木の深さ） -/
  expansionIssues : List String := []
  deriving Inhabited

abbrev M := StateM St

def lookup (k : String) : List (String × Def) → Option Def
  | [] => none
  | (k', d) :: rest => if k == k' then some d else lookup k rest

/-- 部品の定義と、それが束の部品か。束の部品の中では束だけから、ほかでは画面を先に探す。 -/
def definition (s : St) (name : String) : Option (Def × Bool) :=
  if (s.stack.getLast?.map (·.2)).getD false then (lookup name s.library).map (·, true)
  else match lookup name s.screen with
    | some d => some (d, false)
    | none => (lookup name s.library).map (·, true)

/-- 展開すると止まらない・大きくなりすぎるか（循環・入れ子・回数の順に見る）。 -/
def expansionLimit (s : St) (name : String) (lib : Bool) : Bool :=
  s.stack.contains (name, lib) || s.stack.length ≥ maxNesting || s.expansions ≥ maxExpansions

def report (quiet : Bool) (at_ : String) : M Unit :=
  modify fun s => if quiet then s else { s with issues := s.issues ++ [at_] }

def reportExpansion (at_ : String) : M Unit :=
  modify fun s => { s with expansionIssues := s.expansionIssues ++ [at_] }

/-- 深さ `d` のノードを読んでよいか。展開の中で 512 段を超えたら、最初の 1 回だけ報告して `false`。 -/
def allowsDepth (d : Nat) (at_ : String) : M Bool := do
  let s ← get
  if s.stack.isEmpty || s.checking || d ≤ maxTreeDepth then return true
  if !s.reportedDepth then
    modify fun s => { s with reportedDepth := true, expansionIssues := s.expansionIssues ++ [at_] }
  return false

/-- 展開の中で作るノードを 1 つ数える。10000 個を超えたら、最初の 1 回だけ報告して `false`。 -/
def countNode (at_ : String) : M Bool := do
  let s ← get
  if s.stack.isEmpty || s.checking then return true
  modify fun s => { s with expandedNodes := s.expandedNodes + 1 }
  let n := s.expandedNodes + 1
  if n ≤ maxExpandedNodes then return true
  if n == maxExpandedNodes + 1 then reportExpansion at_
  return false

/-- 展開を始めた状態（回数を数え、展開している部品に積む）。上限に掛かるなら変えない。 -/
def pushed (name : String) (lib : Bool) (s : St) : St :=
  if expansionLimit s name lib then s else { s with expansions := s.expansions + 1, stack := s.stack ++ [(name, lib)] }

/-- 上限に掛からなければ部品の展開を始めて `true`。掛かれば何もせず `false`。 -/
def tryPush (name : String) (lib : Bool) : M Bool := do
  let s ← get
  if expansionLimit s name lib then return false
  modify (pushed name lib)
  return true

def pop : M Unit :=
  modify fun s => { s with stack := s.stack.dropLast }

def enter : M Unit := modify fun s => { s with depth := s.depth + 1 }
def leave : M Unit := modify fun s => { s with depth := s.depth - 1 }

def sortSlots (xs : List (String × N)) : List (String × N) := xs.mergeSort fun a b => utf16Le a.1 b.1

/-- ノードを読む。`quiet` は展開の中（報告を捨てる）。読めなければ `none`（親は読み飛ばす）。 -/
def parse : Nat → Bool → String → N → M (Option O)
  | 0, _, _, _ => return none
  | fuel + 1, quiet, loc, .node type children slots given =>
    match compName? type with
    | some name => do
      let s ← get
      match definition s name with
      | none => report quiet (loc ++ ".type"); return none
      | some (d, lib) =>
        for k in given do
          if !d.args.contains k then report quiet (loc ++ ".args." ++ k)
        if s.checking then return some (.mk type (some name) [] [])
        match d.body with
        | none => return none
        | some body =>
          if !(← tryPush name lib) then
            reportExpansion (loc ++ ".type"); return none
          let r ← parse fuel true loc body
          pop
          return r.map fun | .mk t _ cs ss => .mk t (some name) cs ss
    | none => do
      if !(← allowsDepth ((← get).depth + 1) loc) then return none
      if !(← countNode loc) then return none
      enter
      let mut outs : List O := []
      let mut i := 0
      for c in children do
        if let some o ← parse fuel quiet (loc ++ ".children." ++ toString i) c then outs := outs ++ [o]
        i := i + 1
      let mut outSlots : List (String × O) := []
      for (k, v) in sortSlots slots do
        if let some o ← parse fuel quiet (loc ++ "." ++ k) v then outSlots := outSlots ++ [(k, o)]
      leave
      if type == "list" && !(outSlots.any (·.1 == "template")) then report quiet (loc ++ ".template")
      return some (.mk type none outs outSlots)

def bigFuel : Nat := 100000

/-- 定義を読む：中身のルートが部品なら報告して中身なし、無ければ報告して中身なし。 -/
def readDef (name : String) (args : List String) (body : Option N) : M Def := do
  let at_ := "components." ++ name ++ ".body"
  match body with
  | none => report false at_; return { args, body := none }
  | some b@(.node t _ _ _) =>
    if (compName? t).isSome then report false (at_ ++ ".type"); return { args, body := none }
    return { args, body := some b }

/-- 各定義の中身を 1 回だけ確かめる（名前は UTF-16 の順）。 -/
def checkBodies (names : List String) : M Unit := do
  modify fun s => { s with checking := true }
  for name in names do
    match lookup name (← get).screen with
    | some { body := some b, .. } => let _ ← parse bigFuel false ("components." ++ name ++ ".body") b
    | _ => pure ()
  modify fun s => { s with checking := false }

/-- `components` を読む。返すのは定義の表（束の部品を `library` に渡して読む）。 -/
def readComponents (defs : List (String × List String × Option N)) (library : List (String × Def)) : M Unit := do
  modify fun s => { s with library := library }
  let names := (defs.map (·.1)).mergeSort utf16Le
  let mut table : List (String × Def) := []
  for name in names do
    match defs.find? (·.1 == name) with
    | some (_, args, body) => table := table ++ [(name, ← readDef name args body)]
    | none => pure ()
  modify fun s => { s with screen := table }
  checkBodies names

/-- 部品の束を読む：定義の表と報告。 -/
def readLibrary (defs : List (String × List String × Option N)) : List (String × Def) × List String :=
  let (_, s) := (readComponents defs []).run {}
  (s.screen, s.issues)

/-- 画面を読む：展開した `body`（読めなければ `none`）と、報告（ふつうの報告 + 展開そのものの報告）。 -/
def readScreen (defs : List (String × List String × Option N)) (library : List (String × Def)) (body : N) :
    Option O × List String :=
  let m : M (Option O) := do
    readComponents defs library
    parse bigFuel false "body" body
  let (r, s) := m.run {}
  (r, s.issues ++ s.expansionIssues)

/-- `JsonUIDocument.outline()` のノードの行（`<場所> <type>[ component=<名前>]`、子 → スロットの順）。 -/
partial def outline (loc : String) : O → List String
  | .mk t comp cs ss =>
    [loc ++ " " ++ t ++ (match comp with | some n => " component=" ++ n | none => "")] ++
      (cs.zipIdx.flatMap fun (c, i) => outline (loc ++ ".children." ++ toString i) c) ++
      (ss.flatMap fun (k, o) => outline (loc ++ "." ++ k) o)

end JsonUIComponentsModel
