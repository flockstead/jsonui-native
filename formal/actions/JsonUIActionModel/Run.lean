/-
  アクション列の実行（仕様 9 節）の模型。

  見るのは「どの順に実行し、どこで止まるか」だけ。値の評価は扱わず、アクションは次の 3 種類に絞る。
  - `custom`：アプリのハンドラに渡す。返事は名前で決める（ok は handled、ng は failed、nh は notHandled）。
    渡したことは calls に残る（表の calls と同じ文字列）。
  - `cond`：`if`。条件は書いた真偽値そのもの。
  - `call`：`actions` の名前を呼ぶ。無い名前は `unknownAction` を報告して続ける。

  決まり（仕様 9 節）:
  - 列は先頭から順に実行し、失敗したらそこで止まる。
  - `finally` は列が成功しても失敗しても実行し、`finally` の失敗も列の失敗になる。
  - `custom` が failed なら `onFailure` を実行して、その結果によらず失敗。handled なら `onSuccess` の結果がそのまま。
    notHandled は `actionNotHandled` を報告して続ける。
  - 1 回の実行で実行するアクションは 1000 個まで。1001 個目で `actionLimit` を 1 回だけ報告し、
    以降は `finally` も含めて何も実行しない。
  - `call` の入れ子は 32 段まで。33 段目の `call` で `actionLimit`、失敗。
  - 取り消されたら（画面が閉じたなど）、続くアクションも `finally` も実行しない。

  再帰は燃料 `fuel` で止める（足りなくなったら `fuelOut` を立てる。表を作るときは立っていないことを確かめる）。
-/
namespace JsonUIActionModel

/-- アプリのハンドラの返事。 -/
inductive Reply | ok | ng | nh
  /-- 返事を待っている間に取り消された（画面が閉じたなど）。表には出さない（取り消しは両実装で API が違う）。 -/
  | cancel
  deriving Repr, BEq, DecidableEq, Inhabited

/-- 列の書き方。場所（報告の位置）の付け方が変わる。
    `single` は 1 つだけ書いたもの、`array` は配列、`doFin doOne finOne` は `{"do", "finally"}`（それぞれ 1 つだけ書いたかどうか）。 -/
inductive Form | single | array | doFin (doOne finOne : Bool)
  deriving Repr, BEq, DecidableEq, Inhabited

mutual
inductive Act where
  | custom (id : Nat) (r : Reply) (onS onF : AList)
  | cond (c : Bool) (t e : AList)
  | call (name : Nat)
inductive AList where
  | mk (form : Form) (steps : List Act) (fin : List Act)
end

instance : Inhabited AList := ⟨.mk .array [] []⟩
instance : Inhabited Act := ⟨.call 0⟩

def AList.empty : AList := .mk .array [] []

def maxActions : Nat := 1000
def maxCallDepth : Nat := 32

def replyName : Reply → String
  | .ok => "ok" | .ng => "ng" | .nh => "nh" | .cancel => "cancel"

def customName (id : Nat) (r : Reply) : String := replyName r ++ toString id

/-- 表の calls の形。 -/
def callLine (id : Nat) (r : Reply) : String :=
  "custom {\"name\":\"" ++ customName id r ++ "\",\"params\":{}}"

/-- `actions` の名前。`names` 個より後ろは無い名前。 -/
def actionName (n : Nat) : String := if n < 4 then "a" ++ toString n else "zz"

/-- 列の i 番目の場所。 -/
def stepLoc (form : Form) (loc : String) (i : Nat) : String :=
  match form with
  | .single => loc
  | .array => loc ++ "." ++ toString i
  | .doFin true _ => loc ++ ".do"
  | .doFin false _ => loc ++ ".do." ++ toString i

/-- `finally` の i 番目の場所。 -/
def finLoc (form : Form) (loc : String) (i : Nat) : String :=
  match form with
  | .doFin _ true => loc ++ ".finally"
  | _ => loc ++ ".finally." ++ toString i

inductive Outcome | completed | failed | cancelled
  deriving Repr, BEq, DecidableEq, Inhabited

structure St where
  count : Nat := 0
  exhausted : Bool := false
  calls : List String := []
  issues : List String := []
  /-- 入った `call` の深さの最大（証明で使う）。 -/
  maxDepth : Nat := 0
  fuelOut : Bool := false
  deriving Repr, BEq, Inhabited

def St.report (s : St) (kind loc : String) : St := { s with issues := s.issues ++ [kind ++ "@" ++ loc] }

/-- `actions` の表。 -/
abbrev Defs := List (Nat × AList)

def Defs.find (d : Defs) (n : Nat) : Option AList := (d.find? (·.1 == n)).map (·.2)

mutual
def execList (env : Defs) : Nat → AList → String → Nat → St → Outcome × St
  | 0, _, _, _, s => (.failed, { s with fuelOut := true })
  | f + 1, .mk form steps fin, loc, d, s =>
    let r1 := execSteps env f steps (stepLoc form loc) 0 d s
    if fin.isEmpty then r1 else
    if r1.1 == .cancelled then r1 else
    let r2 := execSteps env f fin (finLoc form loc) 0 d r1.2
    (if r2.1 == .completed then r1.1 else r2.1, r2.2)

def execSteps (env : Defs) : Nat → List Act → (Nat → String) → Nat → Nat → St → Outcome × St
  | 0, _, _, _, _, s => (.failed, { s with fuelOut := true })
  | _ + 1, [], _, _, _, s => (.completed, s)
  | f + 1, a :: rest, lf, i, d, s =>
    if s.exhausted then (.failed, s) else
    if maxActions < s.count + 1 then
      (.failed, ({ s with count := s.count + 1, exhausted := true }).report "actionLimit" (lf i))
    else
      let r := perform env f a (lf i) d { s with count := s.count + 1 }
      if r.1 == .completed then execSteps env f rest lf (i + 1) d r.2 else r

def perform (env : Defs) : Nat → Act → String → Nat → St → Outcome × St
  | 0, _, _, _, s => (.failed, { s with fuelOut := true })
  | f + 1, .custom id r onS onF, loc, d, s =>
    let s := { s with calls := s.calls ++ [callLine id r] }
    match r with
    | .ok => execList env f onS (loc ++ ".onSuccess") d s
    | .ng =>
      let r := execList env f onF (loc ++ ".onFailure") d s
      (if r.1 == .cancelled then .cancelled else .failed, r.2)
    | .nh => (.completed, s.report "actionNotHandled" loc)
    | .cancel => (.cancelled, s)
  | f + 1, .cond c t e, loc, d, s =>
    if c then execList env f t (loc ++ ".then") d s else execList env f e (loc ++ ".else") d s
  | f + 1, .call n, loc, d, s =>
    match env.find n with
    | none => (.completed, s.report "unknownAction" loc)
    | some l =>
      if d < maxCallDepth then
        execList env f l ("actions." ++ actionName n) (d + 1) { s with maxDepth := max s.maxDepth (d + 1) }
      else (.failed, s.report "actionLimit" loc)
end

/-- 場所 `run` の列を 1 回実行する。 -/
def run (env : Defs) (fuel : Nat) (l : AList) : Outcome × St := execList env fuel l "run" 0 {}

end JsonUIActionModel
