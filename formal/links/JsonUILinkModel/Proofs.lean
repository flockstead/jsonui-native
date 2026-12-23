import JsonUILinkModel.Links

/-!
URL の対応表の性質の証明。
-/
namespace JsonUILinkModel

/-! ## パターンに当てる -/

/-- 当たれば、パターンの区切りの数とパスの区切りの数は同じ（区切りを 1 つ多く・少なく書いた URL には当たらない）。 -/
theorem capture_length : ∀ ps path vs, capture ps path = some vs → ps.length = path.length
  | [], [], _, _ => rfl
  | .lit t :: ps, part :: rest, vs, h => by
    simp only [capture] at h
    split at h
    · simp [capture_length ps rest vs h]
    · simp at h
  | .cap n :: ps, part :: rest, vs, h => by
    simp only [capture, Option.map_eq_some_iff] at h
    obtain ⟨vs', h1, -⟩ := h
    simp [capture_length ps rest vs' h1]
  | [], _ :: _, _, h => by simp [capture] at h
  | _ :: _, [], _, h => by cases ‹Segment› <;> simp [capture] at h

/-- パターンの取る区切りに好きな値を入れたパスは、そのパターンに当たり、入れた値が取れる。 -/
theorem capture_instance : ∀ (ps : List Segment) (f : Bytes → Bytes),
    capture ps (ps.map (fun s => match s with | .lit t => t | .cap n => f n)) =
      some (ps.filterMap (fun s => match s with | .lit _ => none | .cap n => some (n, f n)))
  | [], _ => rfl
  | .lit t :: ps, f => by simp [capture, capture_instance ps f]
  | .cap n :: ps, f => by simp [capture, capture_instance ps f]

/-! ## パスの値とクエリの値 -/

theorem lookup_append (vs : Values) (k k' v : Bytes) :
    lookup (vs ++ [(k', v)]) k = (lookup vs k).orElse (fun _ => if k' = k then some v else none) := by
  unfold lookup
  rw [List.find?_append]
  cases hf : List.find? (fun x => decide (x.1 = k)) vs <;> by_cases e : k' = k <;> simp [e]

/--
同じ名前の値は、パスで取った値が先、クエリの中では先に書いた値（後のものは読まない）。
-/
theorem lookup_addQuery : ∀ (q : List (Bytes × Bytes)) (vs : Values) (k : Bytes),
    lookup (addQuery vs q) k = (lookup vs k).orElse (fun _ => lookup q k)
  | [], vs, k => by simp only [addQuery]; cases lookup vs k <;> rfl
  | (k', v) :: rest, vs, k => by
    simp only [addQuery]
    split
    · rename_i hk
      rw [lookup_addQuery rest vs k]
      by_cases e : k' = k
      · subst e
        obtain ⟨w, hw⟩ := Option.isSome_iff_exists.mp hk
        simp [hw]
      · cases lookup vs k <;> simp [lookup, List.find?, e]
    · rename_i hk
      rw [lookup_addQuery rest _ k, lookup_append]
      by_cases e : k' = k
      · subst e
        simp only [Option.isSome_iff_exists, not_exists] at hk
        have : lookup vs k' = none := by
          cases h : lookup vs k' with
          | none => rfl
          | some w => exact absurd h (hk w)
        simp [this, lookup, List.find?]
      · cases lookup vs k <;> simp [lookup, List.find?, e]

/-! ## どの対応が当たるか -/

theorem go_spec (path : List Bytes) (query : List (Bytes × Bytes)) (canOpen : String → Bool) :
    ∀ (links : List Link) (i k : Nat) (vs : Values),
    firstMatch path query canOpen links i = some (k, vs) →
    i ≤ k ∧ (∀ j, i ≤ j → j < k → ∀ l, links[j - i]? = some l → capture l.segments path = none) ∧
    ∃ l vs0, links[k - i]? = some l ∧ capture l.segments path = some vs0 ∧ canOpen l.route = true ∧
      vs = addQuery vs0 query
  | [], _, _, _, h => by simp [firstMatch] at h
  | l :: rest, i, k, vs, h => by
    simp only [firstMatch] at h
    split at h
    · rename_i hc
      obtain ⟨h1, h2, l', vs0, h3, h4, h5, h6⟩ := go_spec path query canOpen rest (i + 1) k vs h
      refine ⟨by omega, ?_, l', vs0, ?_, h4, h5, h6⟩
      · intro j hij hjk l'' hl''
        by_cases e : j = i
        · subst e; simp at hl''; subst hl''; exact hc
        · have : j - i = (j - (i + 1)) + 1 := by omega
          rw [this] at hl''
          exact h2 j (by omega) hjk l'' (by simpa using hl'')
      · have : k - i = (k - (i + 1)) + 1 := by omega
        rw [this]; simpa using h3
    · rename_i vs0 hc
      split at h
      · rename_i ho
        simp only [Option.some.injEq, Prod.mk.injEq] at h
        obtain ⟨rfl, rfl⟩ := h
        refine ⟨Nat.le_refl _, fun j h1 h2 => by omega, l, vs0, by simp, hc, ho, rfl⟩
      · simp at h

/--
当たった対応は、URL のパスに当たる最初の対応で、その `route` は開ける。値は、その対応で取った値にクエリの値を足したもの。
-/
theorem match_first {links : List Link} {url : Bytes} {canOpen : String → Bool} {k : Nat} {vs : Values}
    (h : matchLinks links url canOpen = some (k, vs)) :
    ∃ path query, request url = some (path, query) ∧
      (∀ j < k, ∀ l, links[j]? = some l → capture l.segments path = none) ∧
      ∃ l vs0, links[k]? = some l ∧ capture l.segments path = some vs0 ∧ canOpen l.route = true ∧
        vs = addQuery vs0 query := by
  simp only [matchLinks] at h
  split at h
  · simp at h
  · rename_i path query hr
    obtain ⟨-, h2, l, vs0, h3, h4, h5, h6⟩ := go_spec path query canOpen links 0 k vs h
    exact ⟨path, query, hr, fun j hj l' hl' => h2 j (Nat.zero_le _) hj l' (by simpa using hl'),
      l, vs0, by simpa using h3, h4, h5, h6⟩

theorem go_refused (path : List Bytes) (query : List (Bytes × Bytes)) (canOpen : String → Bool) :
    ∀ (links : List Link) (i : Nat) (k : Nat) (l : Link) (vs0 : Values),
    (∀ j < k, ∀ l' : Link, links[j]? = some l' → capture l'.segments path = none) →
    links[k]? = some l → capture l.segments path = some vs0 → canOpen l.route = false →
    firstMatch path query canOpen links i = none
  | [], _, _, _, _, _, hl, _, _ => by simp at hl
  | l' :: rest, i, 0, l, vs0, _, hl, hc, ho => by
    simp at hl; subst hl
    simp [firstMatch, hc, ho]
  | l' :: rest, i, k + 1, l, vs0, hb, hl, hc, ho => by
    have h0 := hb 0 (by omega) l' rfl
    simp only [firstMatch, h0]
    exact go_refused path query canOpen rest (i + 1) k l vs0
      (fun j hj l'' hl'' => hb (j + 1) (by omega) l'' (by simpa using hl'')) (by simpa using hl) hc ho

/--
URL に最初に当たった対応の `route` を開けなければ、後ろの対応に当たっても開かない（`nil`。アプリが決める）。
-/
theorem refused_stops {links : List Link} {url : Bytes} {canOpen : String → Bool} {path : List Bytes}
    {query : List (Bytes × Bytes)} {k : Nat} {l : Link} {vs0 : Values}
    (hr : request url = some (path, query))
    (hb : ∀ j < k, ∀ l' : Link, links[j]? = some l' → capture l'.segments path = none)
    (hl : links[k]? = some l) (hc : capture l.segments path = some vs0) (ho : canOpen l.route = false) :
    matchLinks links url canOpen = none := by
  simp only [matchLinks, hr]
  exact go_refused path query canOpen links 0 k l vs0 hb hl hc ho

/-! ## パスの読み方 -/

/-- 空の区切り（続く `/`・末尾の `/`）は数えない。 -/
theorem decodeAll_filter : ∀ l : List Bytes, decodeAll l = decodeAll (l.filter (fun r => !r.isEmpty))
  | [] => rfl
  | raw :: rest => by
    by_cases h : raw.isEmpty
    · simp [decodeAll, h, decodeAll_filter rest]
    · simp only [decodeAll, h, List.filter_cons, Bool.not_false, if_true]
      rw [decodeAll_filter rest]

/-- `%` を含まないバイト列は、パーセントエンコードを解いても変わらない（パスの区切り。`+` もそのまま）。 -/
theorem unescape_plain : ∀ bs : Bytes, percent ∉ bs → unescape false bs = some bs
  | [], _ => rfl
  | b :: rest, h => by
    simp only [List.mem_cons, not_or] at h
    unfold unescape
    rw [if_neg (Ne.symm h.1), unescape_plain rest h.2]
    rfl

end JsonUILinkModel
