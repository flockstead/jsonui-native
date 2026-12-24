/-
  `column` / `row` の中で子の大きさをどう決めるかの判定（仕様 13 節。実装はコアの `SduiMainAxisSizing`）の模型。
  ・stretches：ほかの子を測った残りを分け合うか（主軸の `fill`・`spacer` など）
  ・hugsCrossAxis：交わる向きの `scroll` が中身の大きさを取るか
  ・followsCrossAxis：交わる向きをほかの子に合わせるか
  部品の種類・幅と高さの指定・aspectRatio・並べる向き・主軸の上限の有無の組み合わせは有限なので、
  差分テストの表は全部の組み合わせを書き出す（でたらめに選ばない）。
-/

namespace SduiLayoutModel

inductive Axis | vertical | horizontal
  deriving DecidableEq, Repr

/-- 幅・高さの指定。 -/
inductive Size | none | fixed | fill
  deriving DecidableEq, Repr

/-- 判定が見分ける部品の種類。`nonEmpty` は項目が 1 つ以上あるか。 -/
inductive Kind
  | spacer
  | scroll (axis : Axis)
  | list (nonEmpty : Bool)
  | grid (nonEmpty : Bool)
  | pager (nonEmpty : Bool)
  | swipeCards (nonEmpty : Bool)
  | marquee
  /-- 横に広がるもの（divider・markdown・textField・toggle・picker・datePicker・calendar・slider）。 -/
  | wide
  | progress (bar : Bool)
  | skeleton (circle : Bool)
  /-- それ以外（text・image・column・row など）。 -/
  | other
  deriving DecidableEq, Repr

structure Style where
  width : Size := .none
  height : Size := .none
  aspectRatio : Bool := false
  /-- 上限（`maxWidth`・`maxHeight`）を書いたか。下限は判定に効かないので持たない。 -/
  maxWidth : Bool := false
  maxHeight : Bool := false
  deriving DecidableEq, Repr

def Style.main (s : Style) : Axis → Size
  | .horizontal => s.width
  | .vertical => s.height

def Style.cross (s : Style) : Axis → Size
  | .horizontal => s.height
  | .vertical => s.width

/-- `column` の中の `height` の無い `pager` に `aspectRatio` があるか（高さは幅と比で決まる。仕様 14.3 節）。 -/
def ratioSizesPager (k : Kind) (s : Style) (axis : Axis) : Bool :=
  match k with
  | .pager _ => axis == .vertical && s.height == .none && s.aspectRatio
  | _ => false

/-- 交わる向きに上限があるか。 -/
def Style.crossMax (s : Style) : Axis → Bool
  | .horizontal => s.maxHeight
  | .vertical => s.maxWidth

def stretches (k : Kind) (s : Style) (axis : Axis) (unbounded emptyFills : Bool) : Bool :=
  let main := s.main axis
  if main == .fixed then false else
  if ratioSizesPager k s axis then false else
  let fill := main == .fill
  let horizontal := axis == .horizontal
  let emptyShares := !unbounded && (fill || (main == .none && emptyFills))
  match k with
  | .spacer => true
  | .scroll a => !unbounded && (a == axis || fill)
  | .list ne => !unbounded && (ne || emptyShares)
  | .grid ne => !unbounded && (ne || emptyShares)
  | .pager ne => ne || emptyShares
  | .swipeCards ne => ne
  | .marquee => !unbounded && (horizontal || fill)
  | .wide => horizontal || fill
  | .progress bar => if bar then horizontal || fill else fill
  | .skeleton circle => if circle then fill else horizontal || fill
  | .other => fill

def hugsCrossAxis (k : Kind) (s : Style) (axis : Axis) : Bool :=
  match k with
  | .scroll a => a != axis && s.main axis == .none
  | _ => false

def followsCrossAxis (k : Kind) (s : Style) (axis : Axis) : Bool :=
  if s.aspectRatio || s.crossMax axis then false else
  match s.cross axis with
  | .fill => true
  | .fixed => false
  | .none => match k with
    | .list ne | .grid ne | .pager ne | .swipeCards ne => ne
    | .scroll _ => true
    | _ => false

/-! ## 証明した性質 -/

/-- 主軸に固定の長さがあれば、残りを分け合わない。 -/
theorem fixed_never_stretches (k : Kind) (s : Style) (axis : Axis) (u e : Bool) (h : s.main axis = .fixed) :
    stretches k s axis u e = false := by
  simp [stretches, h]

/-- 交わる向きの `scroll` が中身の大きさを取るときは、残りを分け合わない（2 つの判定が食い違わない）。 -/
theorem hugs_not_stretches (k : Kind) (s : Style) (axis : Axis) (u e : Bool) (h : hugsCrossAxis k s axis = true) :
    stretches k s axis u e = false := by
  cases k <;> simp [hugsCrossAxis] at h
  next a =>
    obtain ⟨ha, hm⟩ := h
    simp [stretches, ratioSizesPager, hm, ha]

/-- 主軸に上限が無ければ、`scroll`・`list`・`grid`・`marquee` は分け合わない（上限の無い向きで 0 にならない）。 -/
theorem unbounded_hugs (k : Kind) (s : Style) (axis : Axis) (e : Bool)
    (hk : (∃ a, k = .scroll a) ∨ (∃ n, k = .list n) ∨ (∃ n, k = .grid n) ∨ k = .marquee) :
    stretches k s axis true e = false := by
  rcases hk with ⟨a, rfl⟩ | ⟨n, rfl⟩ | ⟨n, rfl⟩ | rfl <;> simp [stretches, ratioSizesPager] <;> split <;> simp

/-- `aspectRatio` があれば、交わる向きをほかの子に合わせない（比で決まる）。 -/
theorem aspect_never_follows (k : Kind) (s : Style) (axis : Axis) (h : s.aspectRatio = true) :
    followsCrossAxis k s axis = false := by
  simp [followsCrossAxis, h]

/-- 交わる向きに上限があれば、ほかの子に合わせない（上限までの自分の大きさを取る）。 -/
theorem cross_max_never_follows (k : Kind) (s : Style) (axis : Axis) (h : s.crossMax axis = true) :
    followsCrossAxis k s axis = false := by
  simp [followsCrossAxis, h]

/-- 上限は、残りを分け合うかの判定を変えない（分けた長さと上限の小さい方にするだけ）。 -/
theorem max_keeps_stretches (k : Kind) (s : Style) (axis : Axis) (u e w h : Bool) :
    stretches k { s with maxWidth := w, maxHeight := h } axis u e = stretches k s axis u e := by
  cases axis <;> rfl

/-- `column` の中の `height` の無い `pager` は、`aspectRatio` があれば残りを分け合わない（高さは幅と比で決まる）。 -/
theorem ratio_pager_not_stretches (n : Bool) (s : Style) (u e : Bool) (hh : s.height = .none) (ha : s.aspectRatio = true) :
    stretches (.pager n) s .vertical u e = false := by
  simp [stretches, ratioSizesPager, Style.main, hh, ha]

/-- `spacer` は、主軸に固定の長さが無ければいつも分け合う。 -/
theorem spacer_stretches (s : Style) (axis : Axis) (u e : Bool) (h : s.main axis ≠ .fixed) :
    stretches .spacer s axis u e = true := by
  simp [stretches, ratioSizesPager, h]

/-- 主軸の `fill` は、上限のある並びで残りを分け合う（仕様 13 節の表の `width` / `height`）。
  ただし、空の `swipeCards`（仕様 13.x で分け合わないと決めている）を除く。
  前は `column` の中の `height: fill` の入力欄・`divider`・バーの `progress` がこの定理の反例だった（直した）。 -/
theorem fill_stretches (k : Kind) (s : Style) (axis : Axis) (e : Bool) (h : s.main axis = .fill)
    (hk : k ≠ .swipeCards false) :
    stretches k s axis false e = true := by
  cases axis <;> cases k <;> simp_all [stretches, ratioSizesPager, Style.main] <;> (try split) <;> simp_all

end SduiLayoutModel
