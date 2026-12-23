/-
  一覧の端に届いたときの呼び出し（`onEndReached`・`onStartReached`。仕様 14.1 節。`JsonUIEndReachedGate`）の模型。
-/
namespace JsonUIScrollModel

inductive Edge where
  | finish  -- 末尾（`onEndReached`）
  | start   -- 先頭（`onStartReached`）
  deriving Repr, BEq, DecidableEq, Inhabited

def maxThreshold : Nat := 100

/-- 1〜100 に収めた閾値。 -/
def clampThreshold (t : Int) : Nat := (max 1 (min t maxThreshold)).toNat

structure Gate where
  threshold : Nat
  edge : Edge
  /-- 描かれている項目（見る端ほど大きくなる添字）。 -/
  visible : List Int := []
  firedCount : Option Int := none
  previousFiredCount : Option Int := none
  lastCount : Int := 0
  pending : Bool := false
  deriving Repr

def Gate.new (threshold : Int) (edge : Edge) : Gate := { threshold := clampThreshold threshold, edge }

/-- 見る端ほど大きくなる添字。 -/
def Gate.key (g : Gate) (index count : Int) : Int :=
  if g.edge == .finish then index else count - 1 - index

def Gate.zoneStart (g : Gate) (count : Int) : Int := max 0 (count - g.threshold)

/-- 端の範囲に、描かれている項目があるか。 -/
def Gate.zoneVisible (g : Gate) (count : Int) : Bool :=
  g.visible.any (fun k => decide (g.zoneStart count ≤ k) && decide (k < count))

/-- 添字 `index` の項目が描かれた。列を実行するなら `true`。 -/
def Gate.appeared (g : Gate) (index count : Int) : Gate × Bool :=
  let slot := g.key index count
  let zv := g.zoneVisible count
  let g1 := { g with visible := if g.visible.contains slot then g.visible else slot :: g.visible, lastCount := count }
  if count ≤ 0 || slot < g.zoneStart count || slot ≥ count then (g1, false)
  else if g.firedCount == some count && zv then (g1, false)
  else ({ g1 with previousFiredCount := g.firedCount, firedCount := some count }, true)

/-- 最後に `true` を返した実行を、イベントのゲートが捨てた。 -/
def Gate.dropped (g : Gate) : Gate := { g with firedCount := g.previousFiredCount, pending := true }

/-- 列が終わった。捨てた実行があり、端の範囲がまだ描かれていれば実行する。 -/
def Gate.idle (g : Gate) : Gate × Bool :=
  if !g.pending then (g, false)
  else
    let g1 := { g with pending := false }
    if g.lastCount ≤ 0 || !g.zoneVisible g.lastCount then (g1, false)
    else ({ g1 with previousFiredCount := g.firedCount, firedCount := some g.lastCount }, true)

/-- 添字 `index` の項目が消えた（`count` は省けば最後に伝えられた数）。 -/
def Gate.disappeared (g : Gate) (index : Int) (count : Option Int) : Gate :=
  let k := g.key index (count.getD g.lastCount)
  { g with visible := g.visible.filter (· != k) }

end JsonUIScrollModel
