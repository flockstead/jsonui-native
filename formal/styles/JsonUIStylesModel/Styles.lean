/-
  名前付きのスタイル（仕様 15.1 節）と組み込みの既定のスタイル（15.2 節）を、評価済みの `props` に重ねる規則の模型と、証明した性質。

  ・重ねる順は、テーマの `defaults` の `type`（キーが無ければ組み込みの既定）→ `props.style`（前から）→ ノードの `props`。後ろが勝つ
  ・ノードの値が `null` のキーは、スタイルの値を使う
  ・`props.style` を参照として読むのは、`@style/` の文字列か、`@style/` の文字列と `null` だけの配列（文字列が 1 つ以上）のときだけ。
    参照なら重ねた後の `props` から `style` を取り除く。それ以外はそのまま残して報告しない
  ・テーマに無い名前は報告して、その名前だけ読み飛ばす。配列の名前は 32 個まで（超えたら報告して残りを読み飛ばす）
  ・組み込みの既定の `fontSize`・`fontWeight` は、`props.style` かノードに `typography`・`background`・`border`・`material` があれば重ねない

  値は中身を見ない（`null` かどうかだけを見る）ので、Lean の JSON のまま持つ。
-/
import Lean.Data.Json

namespace JsonUIStylesModel

open Lean

abbrev Props := List (String × Json)

def get? (p : Props) (k : String) : Option Json := (p.find? (·.1 == k)).map (·.2)

def erase (p : Props) (k : String) : Props := p.filter (·.1 != k)

/-- キー `k` を `v` にする（前の値を消して後ろに足す。結果はオブジェクトとして比べるので、キーの順は意味を持たない）。 -/
def put (p : Props) (k : String) (v : Json) : Props := erase p k ++ [(k, v)]

def styleKeys : List String :=
  ["padding", "width", "height", "aspectRatio", "background", "cornerRadius", "border", "opacity", "shadow", "offset", "blur",
   "material", "ignoresSafeArea", "backgroundIgnoresSafeArea", "animation", "typography", "fontSize", "fontWeight", "color",
   "textAlign", "maxLines", "minimumScaleFactor", "fontFamily", "italic", "lineHeight", "letterSpacing", "textDecoration"]

def maxStyleReferences : Nat := 32

structure Theme where
  styles : List (String × Props)
  /-- `type` → 名前（`@style/` を取ったもの） -/
  defaults : List (String × List String)

/-- 名前付きのスタイル（スタイルのキーと `null` でない値だけ）。 -/
def Theme.style (t : Theme) (name : String) : Option Props :=
  ((t.styles.find? (·.1 == name)).map (·.2)).map fun s => s.filter fun (k, v) => v != .null && styleKeys.contains k

/-- 先に重ねるスタイルの列。テーマの `defaults` に `type` があればそれ（無い名前は使わない）、無ければ組み込みの既定。 -/
def defaultStyles (standard : List (String × Props)) (type : String) : Option Theme → List Props
  | some t => match t.defaults.find? (·.1 == type) with
    | some (_, names) => names.filterMap t.style
    | none => ((standard.find? (·.1 == type)).map (·.2)).toList
  | none => ((standard.find? (·.1 == type)).map (·.2)).toList

def stylePrefix : String := "@style/"

def refName? : Json → Option String
  | .str s => if s.startsWith stylePrefix then some (s.drop stylePrefix.length).toString else none
  | _ => none

/-- 配列の参照の名前と場所。`null` は飛ばし、`@style/` で始まらない値があれば参照ではない（`none`）。 -/
def collectRefs (at_ : String) : List (Json × Nat) → Option (List (String × String))
  | [] => some []
  | (x, i) :: rest => (collectRefs at_ rest).bind fun r =>
    if x == .null then some r else (refName? x).map fun n => (n, at_ ++ "." ++ toString i) :: r

/-- 名前の列を 32 個までにする。空なら参照ではない。 -/
def capRefs (names : List (String × String)) : Option (List (String × String) × Bool) :=
  if names.isEmpty then none
  else if names.length > maxStyleReferences then some (names.take maxStyleReferences, true)
  else some (names, false)

/-- `props.style` が参照なら、名前と報告の場所の列（32 個まで）と、多すぎたか。参照でなければ `none`。 -/
def styleReferences (at_ : String) : Json → Option (List (String × String) × Bool)
  | .str s => (refName? (.str s)).map fun n => ([(n, at_)], false)
  | .arr items => (collectRefs at_ items.toList.zipIdx).bind capRefs
  | _ => none

/-- ノードの `props` を重ねる 1 歩。 -/
def nodeStep (refsSome : Bool) (m : Props) (kv : String × Json) : Props :=
  if refsSome && kv.1 == "style" then m else if kv.2.isNull && (get? m kv.1).isSome then m else put m kv.1 kv.2

/-- 重ねた `props` と、報告の場所の列。 -/
def expand (standard : List (String × Props)) (props : Props) (type loc : String) (theme : Option Theme) : Props × List String :=
  let defaults := defaultStyles standard type theme
  let at_ := loc ++ ".style"
  let refs := (get? props "style").bind (styleReferences at_)
  if defaults.isEmpty && refs.isNone then (props, []) else
  let issues0 := match refs with | some (_, true) => [at_] | _ => []
  let merged0 := defaults.foldl (fun m s => s.foldl (fun m (k, v) => put m k v) m) []
  let (merged1, fromRefs, issues1) := (refs.map (·.1)).getD [] |>.foldl (fun (m, fr, is) (name, itemAt) =>
      match theme.bind (·.style name) with
      | none => (m, fr, is ++ [itemAt])
      | some s => (s.foldl (fun m (k, v) => put m k v) m, fr ++ s.map (·.1), is)) (merged0, [], [])
  let written := fun k => ((get? props k).map (· != .null)).getD false || fromRefs.contains k
  let noThemeDefault := match theme with
    | some t => (t.defaults.find? (·.1 == type)).isNone
    | none => true
  let merged2 := if noThemeDefault && (["typography", "background", "border", "material"].any written) then
      ["fontSize", "fontWeight"].foldl (fun m k => if fromRefs.contains k then m else erase m k) merged1
    else merged1
  let merged3 := props.foldl (nodeStep refs.isSome) merged2
  (merged3, issues0 ++ issues1)

/-! ## 証明した性質 -/

theorem get_erase_other (p : Props) (k k' : String) (h : k' ≠ k) : get? (erase p k) k' = get? p k' := by
  unfold erase get?
  induction p with
  | nil => rfl
  | cons x rest ih =>
    obtain ⟨a, b⟩ := x
    by_cases ha : a = k
    · subst ha
      simp only [List.filter_cons, bne_self_eq_false, Bool.false_eq_true, if_false]
      rw [ih, List.find?_cons]
      have : (a == k') = false := by simpa using fun e => h e.symm
      simp [this]
    · have : (a != k) = true := by simpa using ha
      simp only [List.filter_cons, this, if_true, List.find?_cons]
      split <;> simp_all

theorem find_erase_same (p : Props) (k : String) : (erase p k).find? (·.1 == k) = none := by
  rw [List.find?_eq_none]
  intro x hx
  simp only [erase, List.mem_filter, bne_iff_ne, ne_eq] at hx
  simpa using hx.2

theorem get_put_same (p : Props) (k : String) (v : Json) : get? (put p k v) k = some v := by
  unfold get? put
  simp [List.find?_append, find_erase_same]

theorem get_put_other (p : Props) (k k' : String) (v : Json) (h : k' ≠ k) : get? (put p k v) k' = get? p k' := by
  rw [← get_erase_other p k k' h]
  unfold get? put
  rw [List.find?_append]
  cases (erase p k).find? (·.1 == k') with
  | some _ => rfl
  | none =>
    have : (k == k') = false := by simpa using fun e => h e.symm
    simp [this]

/-- 参照でない `props.style`（`@style/` で始まらない文字列・数・空の配列など）で、`defaults` も無ければ、`props` はそのまま。 -/
theorem expand_untouched (standard : List (String × Props)) (props : Props) (type loc : String) (theme : Option Theme)
    (hd : defaultStyles standard type theme = []) (hr : (get? props "style").bind (styleReferences (loc ++ ".style")) = none) :
    expand standard props type loc theme = (props, []) := by
  unfold expand
  simp [hd, hr]

/-- `@style/` で始まらない文字列は参照ではない。 -/
theorem not_ref_plain (s : String) (h : ¬ s.startsWith stylePrefix) (at_ : String) : styleReferences at_ (.str s) = none := by
  simp [styleReferences, refName?, h]

/-- 空の配列は参照ではない。 -/
theorem not_ref_empty (at_ : String) : styleReferences at_ (.arr #[]) = none := by
  simp [styleReferences, collectRefs, capRefs]

/-- 参照の名前は 32 個まで。多すぎると報告するのは 32 個を超えたときだけで、そのときちょうど 32 個を使う。 -/
theorem capRefs_spec (names : List (String × String)) (out : List (String × String)) (b : Bool)
    (h : capRefs names = some (out, b)) :
    out.length ≤ maxStyleReferences ∧ (b = true ↔ maxStyleReferences < names.length) ∧
      (b = true → out.length = maxStyleReferences) := by
  unfold capRefs at h
  split at h
  · cases h
  · split at h
    · next hl => cases h; simp [List.length_take]; omega
    · next hl => cases h; simp; omega

theorem refs_le (at_ : String) (v : Json) (names : List (String × String)) (b : Bool)
    (h : styleReferences at_ v = some (names, b)) : names.length ≤ maxStyleReferences := by
  unfold styleReferences at h
  split at h
  · simp only [Option.map_eq_some_iff] at h
    obtain ⟨_, _, h⟩ := h; cases h; simp [maxStyleReferences]
  · simp only [Option.bind_eq_some_iff] at h
    obtain ⟨xs, _, h⟩ := h
    exact (capRefs_spec _ _ _ h).1
  · cases h

theorem nodeStep_other (r : Bool) (m : Props) (kv : String × Json) (k : String) (h : kv.1 ≠ k) :
    get? (nodeStep r m kv) k = get? m k := by
  unfold nodeStep
  split
  · rfl
  · split
    · rfl
    · exact get_put_other _ _ _ _ (Ne.symm h)

theorem nodeSteps_keep (r : Bool) (props : Props) (m : Props) (k : String) (h : k ∉ props.map (·.1)) :
    get? (props.foldl (nodeStep r) m) k = get? m k := by
  induction props generalizing m with
  | nil => rfl
  | cons x rest ih =>
    simp only [List.map_cons, List.mem_cons, not_or] at h
    simp only [List.foldl_cons]
    rw [ih _ h.2, nodeStep_other _ _ _ _ (Ne.symm h.1)]

/-- ノードに `null` でない値を書いたキーは、重ねた結果でもノードの値になる（スタイルの値より勝つ）。 -/
theorem nodeSteps_win (r : Bool) (props : Props) (m : Props) (k : String) (v : Json) (hk : k ≠ "style") (hv : v ≠ .null)
    (hnodup : (props.map (·.1)).Nodup) (hp : (k, v) ∈ props) :
    get? (props.foldl (nodeStep r) m) k = some v := by
  induction props generalizing m with
  | nil => simp at hp
  | cons x rest ih =>
    simp only [List.map_cons, List.nodup_cons] at hnodup
    simp only [List.foldl_cons]
    rcases List.mem_cons.mp hp with h | h
    · subst h
      rw [nodeSteps_keep _ _ _ _ hnodup.1]
      unfold nodeStep
      have h1 : (r && (k == "style")) = false := by simp [hk]
      have h2 : v.isNull = false := by cases v <;> simp_all [Json.isNull]
      simp only [h1, h2, Bool.false_and, Bool.false_eq_true, if_false]
      exact get_put_same _ _ _
    · exact ih _ hnodup.2 h

end JsonUIStylesModel
