/-
  差分テストの表を作る実行ファイル。
  使い方: jsonui-action-model <件数> <乱数の種>
  でたらめなアクション列（custom・if・call と、配列・1 つだけ・do / finally の書き方）と actions の表を作り、
  模型（Run.lean）で実行して、共有のテスト表 schema/samples/actions/run.json と同じ形の行を JSON で出す。
  custom の名前で返事を決める（ok は handled、ng は failed、nh はハンドラに無い＝notHandled）。
  call は自分や互いを呼べるので、入れ子の上限（32 段）とアクションの数の上限（1000 個）にもよく届く。
-/
import Lean.Data.Json
import JsonUIActionModel

open Lean JsonUIActionModel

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

mutual
partial def genAct (depth : Nat) : Gen Act := do
  let k ← below 10
  if k < 5 then
    let r ← pick [Reply.ok, .ok, .ok, .ng, .ng, .nh, .nh]
    let id ← below 50
    let onS ← if depth > 0 ∧ (← below 3) == 0 then genList (depth - 1) false else pure AList.empty
    let onF ← if depth > 0 ∧ (← below 3) == 0 then genList (depth - 1) false else pure AList.empty
    return .custom id r onS onF
  else if k < 7 then
    let c ← pick [true, false]
    let t ← if depth > 0 then genList (depth - 1) false else pure AList.empty
    let e ← if depth > 0 ∧ (← below 2) == 0 then genList (depth - 1) false else pure AList.empty
    return .cond c t e
  else
    return .call (← below 5)

partial def genSteps (depth n : Nat) : Gen (List Act) := do
  let mut xs := []
  for _ in [0:n] do
    xs := xs ++ [← genAct depth]
  return xs

/-- 列を作る。`nonEmpty` なら本体を 1 つ以上にする（actions の表の値と run）。 -/
partial def genList (depth : Nat) (nonEmpty : Bool) : Gen AList := do
  match ← below 4 with
  | 0 => return .mk .single [← genAct depth] []
  | 1 =>
    let doOne ← pick [true, false]
    let finOne ← pick [true, false]
    let steps ← if doOne then genSteps depth 1 else genSteps depth (← below 4)
    let fin ← if finOne then genSteps depth 1 else genSteps depth (1 + (← below 2))
    return .mk (.doFin doOne finOne) steps fin
  | _ =>
    let n ← below 5
    let n := if nonEmpty ∧ n == 0 then 1 else n
    return .mk .array (← genSteps depth n) []
end

def isEmptyList : AList → Bool
  | .mk _ [] [] => true
  | _ => false

mutual
partial def actJson : Act → Json
  | .custom id r onS onF =>
    let base := [("type", Json.str "custom"), ("name", Json.str (customName id r))]
    let s := if isEmptyList onS then [] else [("onSuccess", listJson onS)]
    let f := if isEmptyList onF then [] else [("onFailure", listJson onF)]
    Json.mkObj (base ++ s ++ f)
  | .cond c t e =>
    let base := [("type", Json.str "if"), ("condition", Json.bool c)]
    let a := if isEmptyList t then [] else [("then", listJson t)]
    let b := if isEmptyList e then [] else [("else", listJson e)]
    Json.mkObj (base ++ a ++ b)
  | .call n => Json.mkObj [("type", "call"), ("name", Json.str (actionName n))]

partial def listJson : AList → Json
  | .mk .single (a :: _) _ => actJson a
  | .mk (.doFin doOne finOne) steps fin =>
    let part (one : Bool) (xs : List Act) : Json :=
      if one then (match xs with | a :: _ => actJson a | [] => Json.arr #[]) else Json.arr (xs.map actJson).toArray
    Json.mkObj [("do", part doOne steps), ("finally", part finOne fin)]
  | .mk _ steps _ => Json.arr (steps.map actJson).toArray
end

mutual
partial def actNames : Act → List (Nat × Reply)
  | .custom id r onS onF => (id, r) :: (listNames onS ++ listNames onF)
  | .cond _ t e => listNames t ++ listNames e
  | .call _ => []
partial def listNames : AList → List (Nat × Reply)
  | .mk _ steps fin => (steps ++ fin).flatMap actNames
end

def genCase (i : Nat) : Gen (Option Json) := do
  let nDefs ← below 5
  let mut defs : Defs := []
  for n in [0:nDefs] do
    -- ときどき、自分を 2 回呼ぶ表を置く（入れ子とアクションの数の上限に届かせる）
    if (← below 6) == 0 then
      let a ← genAct 0
      defs := defs ++ [(n, .mk .array [a, .call n, .call n] [])]
    else
      defs := defs ++ [(n, ← genList 2 true)]
  let run ← genList 3 true
  let fuel := 100000
  let (o, s) := JsonUIActionModel.run defs fuel run
  if s.fuelOut then return none
  let names := (listNames run ++ defs.flatMap (fun d => listNames d.2)).eraseDups
  let handler := names.filterMap fun (id, r) =>
    match r with
    | .ok => some ("custom:" ++ customName id r, Json.mkObj [("handled", Json.null)])
    | .ng => some ("custom:" ++ customName id r, Json.mkObj [("failed", "ng")])
    | .nh | .cancel => none
  let actions := defs.map fun (n, l) => (actionName n, listJson l)
  let expect := Json.mkObj [
    ("outcome", Json.str (if o == .completed then "completed" else "failed")),
    ("state", Json.mkObj []),
    ("calls", Json.arr (s.calls.map Json.str).toArray),
    ("issues", Json.arr (s.issues.map Json.str).toArray)]
  let fields := [("name", Json.str s!"model run {i}")] ++
    (if actions.isEmpty then [] else [("actions", Json.mkObj actions)]) ++
    [("run", listJson run)] ++
    (if handler.isEmpty then [] else [("handler", Json.mkObj handler)]) ++
    [("expect", expect)]
  return some (Json.mkObj fields)

def main (args : List String) : IO UInt32 := do
  let count := (args.getD 0 "100").toNat!
  let seed := (args.getD 1 "1").toNat!
  let mut st : UInt64 := UInt64.ofNat (seed * 2654435761 + 1)
  let mut out : Array Json := #[]
  let mut i := 0
  while out.size < count do
    let (c, st') := (genCase i).run st
    st := st'
    i := i + 1
    if let some j := c then out := out.push j
  IO.println (Json.arr out).compress
  return 0
