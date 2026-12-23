import JsonUIStateModel.Write

/-!
setState の書き込みの性質の証明。
-/
namespace JsonUIStateModel

variable (canon : String → String)

/-! ## 書いた値は、書き込みと同じ引き方で読み戻せる -/

theorem getC_mk : ∀ p w, getC canon (mk p w) p = some w
  | [], _ => rfl
  | k :: p, w => by simp [mk, getC, findC, getC_mk p w]

mutual
  theorem set_getC : ∀ s p w s', set canon s p w = some s' → getC canon s' p = some w
    | _, [], w, s', h => by simp [set] at h; subst h; rfl
    | .obj fs, k :: p, w, s', h => by
      simp only [set, Option.map_eq_some_iff] at h
      obtain ⟨fs', h1, rfl⟩ := h
      simpa [getC] using setF_findC fs k p w fs' h1
    | .null, k :: p, w, s', h => by
      simp [set] at h; subst h; exact getC_mk canon _ _
    | .arr xs, k :: p, w, s', h => by
      simp only [set] at h
      split at h
      · rename_i i hi
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨xs', h1, rfl⟩ := h
        simpa [getC, hi] using setL_nth xs i p w xs' h1
      · simp at h
    | .bool _, _ :: _, _, _, h => by simp [set] at h
    | .num _, _ :: _, _, _, h => by simp [set] at h
    | .str _, _ :: _, _, _, h => by simp [set] at h
  theorem setF_findC : ∀ fs k p w fs', setF canon fs k p w = some fs' →
      (findC canon fs' k).bind (getC canon · p) = some w
    | .nil, k, p, w, fs', h => by
      simp [setF] at h; subst h; simp [findC, getC_mk]
    | .cons k' v r, k, p, w, fs', h => by
      simp only [setF] at h
      split at h
      · rename_i hk
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨v', h1, rfl⟩ := h
        simpa [findC, hk] using set_getC v p w v' h1
      · rename_i hk
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨r', h1, rfl⟩ := h
        simpa [findC, hk] using setF_findC r k p w r' h1
  theorem setL_nth : ∀ xs i p w xs', setL canon xs i p w = some xs' →
      (nth xs' i).bind (getC canon · p) = some w
    | .nil, _, _, _, _, h => by simp [setL] at h
    | .cons v r, 0, p, w, xs', h => by
      simp only [setL, Option.map_eq_some_iff] at h
      obtain ⟨v', h1, rfl⟩ := h
      simpa [nth] using set_getC v p w v' h1
    | .cons v r, n + 1, p, w, xs', h => by
      simp only [setL, Option.map_eq_some_iff] at h
      obtain ⟨r', h1, rfl⟩ := h
      simpa [nth] using setL_nth r n p w r' h1
end

/-! ## 正規等価なキーがあれば、その綴りのまま書く -/

def keysF : FList → List String
  | .nil => []
  | .cons k _ r => k :: keysF r

theorem findC_congr {a b : String} (h : canon a = canon b) : ∀ fs, findC canon fs a = findC canon fs b
  | .nil => rfl
  | .cons k v r => by simp [findC, h, findC_congr h r]

/-- 正規等価なキーがすでにあれば、書いてもキーの綴りの並びは変わらない（NFD のパスで NFC のキーに書く）。 -/
theorem setF_keeps_keys : ∀ fs k p w fs', findC canon fs k ≠ none →
    setF canon fs k p w = some fs' → keysF fs' = keysF fs
  | .nil, _, _, _, _, h, _ => by simp [findC] at h
  | .cons k' v r, k, p, w, fs', h, hs => by
    simp only [setF] at hs
    split at hs
    · simp only [Option.map_eq_some_iff] at hs
      obtain ⟨v', -, rfl⟩ := hs
      rfl
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨r', h1, rfl⟩ := hs
      simp only [findC, hk, if_false] at h
      simp [keysF, setF_keeps_keys r k p w r' h h1]

/-- 正規等価なキーが無ければ、書いたキーの綴りで末尾に足す。 -/
theorem setF_appends : ∀ fs k p w fs', findC canon fs k = none →
    setF canon fs k p w = some fs' → keysF fs' = keysF fs ++ [k]
  | .nil, k, p, w, fs', _, hs => by simp [setF] at hs; subst hs; rfl
  | .cons k' v r, k, p, w, fs', h, hs => by
    simp only [findC] at h
    split at h
    · simp at h
    · rename_i hk
      simp only [setF, hk, if_false, Option.map_eq_some_iff] at hs
      obtain ⟨r', h1, rfl⟩ := hs
      simp [keysF, setF_appends r k p w r' h h1]

/-! ## 書いても正規等価なキーを 2 つ持たない -/

/-- 書いたキーと正規等価でないキーの引き方は変わらない。 -/
theorem setF_findC_other : ∀ fs k p w fs' j, canon j ≠ canon k →
    setF canon fs k p w = some fs' → findC canon fs' j = findC canon fs j
  | .nil, k, p, w, fs', j, hj, hs => by
    simp [setF] at hs; subst hs
    simp [findC, Ne.symm hj]
  | .cons k' v r, k, p, w, fs', j, hj, hs => by
    simp only [setF] at hs
    split at hs
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨v', -, rfl⟩ := hs
      have : canon k' ≠ canon j := fun e => hj (e.symm.trans hk)
      simp [findC, this]
    · simp only [Option.map_eq_some_iff] at hs
      obtain ⟨r', h1, rfl⟩ := hs
      simp [findC, setF_findC_other r k p w r' j hj h1]

theorem wf_mk {w : V} (hw : wf canon w) : ∀ p, wf canon (mk p w)
  | [] => hw
  | k :: p => by simp [mk, wf, wfF, findC, wf_mk hw p]

mutual
  theorem set_wf : ∀ s p w s', wf canon s → wf canon w → set canon s p w = some s' → wf canon s'
    | _, [], w, s', _, hw, h => by simp [set] at h; subst h; exact hw
    | .obj fs, k :: p, w, s', hs, hw, h => by
      simp only [set, Option.map_eq_some_iff] at h
      obtain ⟨fs', h1, rfl⟩ := h
      exact setF_wf fs k p w fs' hs hw h1
    | .null, k :: p, w, s', _, hw, h => by
      simp [set] at h; subst h; exact wf_mk canon hw _
    | .arr xs, k :: p, w, s', hs, hw, h => by
      simp only [set] at h
      split at h
      · simp only [Option.map_eq_some_iff] at h
        obtain ⟨xs', h1, rfl⟩ := h
        exact setL_wf xs _ p w xs' hs hw h1
      · simp at h
    | .bool _, _ :: _, _, _, _, _, h => by simp [set] at h
    | .num _, _ :: _, _, _, _, _, h => by simp [set] at h
    | .str _, _ :: _, _, _, _, _, h => by simp [set] at h
  theorem setF_wf : ∀ fs k p w fs', wfF canon fs → wf canon w →
      setF canon fs k p w = some fs' → wfF canon fs'
    | .nil, k, p, w, fs', _, hw, h => by
      simp [setF] at h; subst h
      exact ⟨rfl, wf_mk canon hw p, trivial⟩
    | .cons k' v r, k, p, w, fs', hs, hw, h => by
      obtain ⟨hn, hv, hr⟩ := hs
      simp only [setF] at h
      split at h
      · simp only [Option.map_eq_some_iff] at h
        obtain ⟨v', h1, rfl⟩ := h
        exact ⟨hn, set_wf v p w v' hv hw h1, hr⟩
      · rename_i hk
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨r', h1, rfl⟩ := h
        exact ⟨(setF_findC_other canon r k p w r' k' hk h1).trans hn, hv, setF_wf r k p w r' hr hw h1⟩
  theorem setL_wf : ∀ xs i p w xs', wfL canon xs → wf canon w →
      setL canon xs i p w = some xs' → wfL canon xs'
    | .nil, _, _, _, _, _, _, h => by simp [setL] at h
    | .cons v r, 0, p, w, xs', hs, hw, h => by
      simp only [setL, Option.map_eq_some_iff] at h
      obtain ⟨v', h1, rfl⟩ := h
      exact ⟨set_wf v p w v' hs.1 hw h1, hs.2⟩
    | .cons v r, n + 1, p, w, xs', hs, hw, h => by
      simp only [setL, Option.map_eq_some_iff] at h
      obtain ⟨r', h1, rfl⟩ := h
      exact ⟨hs.1, setL_wf r n p w r' hs.2 hw h1⟩
end

/-! ## 別の場所の値は変わらない -/

/--
2 つのパスが分かれる：どこかで、それまでの区切りが同じ場所を指し、その区切りで別の場所を指す
（正規等価でないキーで、添字としても別）。
-/
inductive Div : List String → List String → Prop
  | here {a b p q} : canon a ≠ canon b → (∀ n, index a = some n → index b ≠ some n) →
      Div (a :: p) (b :: q)
  | step {a b p q} : canon a = canon b → index a = index b → Div p q → Div (a :: p) (b :: q)

theorem getC_mk_div {w : V} : ∀ {p q}, Div canon p q → getC canon (mk p w) q = none
  | _, _, .here (a := a) (b := b) hc _ => by simp [mk, getC, findC, hc]
  | _, _, .step (a := a) (b := b) (p := p) hc _ hd => by
    simp [mk, getC, findC, hc, getC_mk_div hd]

theorem setF_findC_same : ∀ fs a p w fs' b, canon a = canon b → setF canon fs a p w = some fs' →
    (findC canon fs b = none ∧ findC canon fs' b = some (mk p w)) ∨
    (∃ v v', findC canon fs b = some v ∧ set canon v p w = some v' ∧ findC canon fs' b = some v')
  | .nil, a, p, w, fs', b, hab, hs => by
    simp [setF] at hs; subst hs
    left; simp [findC, hab]
  | .cons k v r, a, p, w, fs', b, hab, hs => by
    simp only [setF] at hs
    split at hs
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨v', h1, rfl⟩ := hs
      right; exact ⟨v, v', by simp [findC, hk ▸ hab], h1, by simp [findC, hk ▸ hab]⟩
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨r', h1, rfl⟩ := hs
      have : ¬ canon k = canon b := fun e => hk (e.trans hab.symm)
      simpa [findC, this] using setF_findC_same r a p w r' b hab h1

theorem setL_nth_same : ∀ xs i p w xs', setL canon xs i p w = some xs' →
    ∃ v v', nth xs i = some v ∧ set canon v p w = some v' ∧ nth xs' i = some v'
  | .nil, _, _, _, _, h => by simp [setL] at h
  | .cons v r, 0, p, w, xs', h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨v', h1, rfl⟩ := h
    exact ⟨v, v', rfl, h1, rfl⟩
  | .cons v r, n + 1, p, w, xs', h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨r', h1, rfl⟩ := h
    simpa [nth] using setL_nth_same r n p w r' h1

theorem setL_nth_other : ∀ xs i p w xs' n, n ≠ i → setL canon xs i p w = some xs' →
    nth xs' n = nth xs n
  | .nil, _, _, _, _, _, _, h => by simp [setL] at h
  | .cons v r, 0, p, w, xs', n, hn, h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨v', -, rfl⟩ := h
    cases n with
    | zero => exact absurd rfl hn
    | succ n => rfl
  | .cons v r, i + 1, p, w, xs', n, hn, h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨r', h1, rfl⟩ := h
    cases n with
    | zero => rfl
    | succ n => exact setL_nth_other r i p w r' n (fun e => hn (by omega)) h1

/-- 書いたパスと分かれるパスの値（書き込みと同じ引き方）は変わらない。 -/
theorem set_other : ∀ p s w s' q, Div canon p q → set canon s p w = some s' →
    getC canon s' q = getC canon s q
  | [], _, _, _, _, hd, _ => by cases hd
  | a :: p, s, w, s', q, hd, h => by
    match s, hd with
    | .obj fs, .here (b := b) (q := q) hc _ =>
      simp only [set, Option.map_eq_some_iff] at h
      obtain ⟨fs', h1, rfl⟩ := h
      simp [getC, setF_findC_other canon fs a p w fs' b (Ne.symm hc) h1]
    | .obj fs, .step (b := b) (q := q) hc _ hd' =>
      simp only [set, Option.map_eq_some_iff] at h
      obtain ⟨fs', h1, rfl⟩ := h
      rcases setF_findC_same canon fs a p w fs' b hc h1 with ⟨e1, e2⟩ | ⟨v, v', e1, e2, e3⟩
      · simp [getC, e1, e2, getC_mk_div canon hd']
      · simp [getC, e1, e3, set_other p v w v' q hd' e2]
    | .null, hd =>
      simp [set] at h; subst h
      cases hd with
      | here hc hi => rw [getC_mk_div canon (.here hc hi)]; rfl
      | step hc hi hd' => rw [getC_mk_div canon (.step hc hi hd')]; rfl
    | .arr xs, .here (b := b) (q := q) _ hi =>
      simp only [set] at h
      split at h
      · rename_i i hai
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨xs', h1, rfl⟩ := h
        cases hb : index b with
        | none => simp [getC, hb]
        | some n =>
          have : n ≠ i := fun e => hi i hai (e ▸ hb)
          simp [getC, hb, setL_nth_other canon xs i p w xs' n this h1]
      · simp at h
    | .arr xs, .step (b := b) (q := q) _ hi hd' =>
      simp only [set] at h
      split at h
      · rename_i i hai
        simp only [Option.map_eq_some_iff] at h
        obtain ⟨xs', h1, rfl⟩ := h
        obtain ⟨v, v', e1, e2, e3⟩ := setL_nth_same canon xs i p w xs' h1
        simp [getC, ← hi, hai, e1, e3, set_other p v w v' q hd' e2]
      · simp at h
    | .bool _, _ => simp [set] at h
    | .num _, _ => simp [set] at h
    | .str _, _ => simp [set] at h

/-! ## すでにある値を小さい値で置き換えると、state 全体も大きくならない -/

theorem Sz.le_def {a b : Sz} : a ≤ b ↔ a.d ≤ b.d ∧ a.c ≤ b.c ∧ a.s ≤ b.s := Iff.rfl

theorem Sz.le_refl (a : Sz) : a ≤ a := ⟨Nat.le_refl _, Nat.le_refl _, Nat.le_refl _⟩

theorem findE_canon : ∀ r a v j, findE r a = some v → canon a = canon j → findC canon r j ≠ none
  | .nil, _, _, _, h, _ => by simp [findE] at h
  | .cons k u r, a, v, j, h, hj => by
    simp only [findE] at h
    split at h
    · rename_i hk; subst hk; simp [findC, hj]
    · simp only [findC]; split
      · simp
      · exact findE_canon r a v j h hj

theorem findE_wf : ∀ fs a v, wfF canon fs → findE fs a = some v → wf canon v
  | .nil, _, _, _, h => by simp [findE] at h
  | .cons k u r, a, v, hw, h => by
    simp only [findE] at h
    split at h
    · simp at h; subst h; exact hw.2.1
    · exact findE_wf r a v hw.2.2 h

theorem nth_wf : ∀ xs i v, wfL canon xs → nth xs i = some v → wf canon v
  | .nil, _, _, _, h => by simp [nth] at h
  | .cons u r, 0, v, hw, h => by simp [nth] at h; subst h; exact hw.1
  | .cons u r, n + 1, v, hw, h => nth_wf r n v hw.2 h

/-- 正規等価なキーを 2 つ持たなければ、書き込みが見るフィールドは完全一致で引いたフィールドと同じ。 -/
theorem setF_exact : ∀ fs a v p w fs', wfF canon fs → findE fs a = some v →
    setF canon fs a p w = some fs' →
    ∃ v', set canon v p w = some v' ∧ (size v' ≤ size v → sizeF fs' ≤ sizeF fs)
  | .nil, _, _, _, _, _, _, h, _ => by simp [findE] at h
  | .cons k u r, a, v, p, w, fs', hw, he, hs => by
    obtain ⟨hn, -, hr⟩ := hw
    simp only [setF] at hs
    split at hs
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨u', h1, rfl⟩ := hs
      have hka : k = a := by
        cases Classical.em (k = a) with
        | inl e => exact e
        | inr hne =>
          simp only [findE, hne, if_false] at he
          exact (findE_canon canon r a v k he hk.symm hn).elim
      subst hka
      simp only [findE, if_true, Option.some.injEq] at he
      subst he
      refine ⟨u', h1, fun hle => ?_⟩
      obtain ⟨h1, h2, h3⟩ := hle
      simp only [sizeF, Sz.le_def]
      omega
    · rename_i hk
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨r', h1, rfl⟩ := hs
      have hka : k ≠ a := fun e => hk (e ▸ rfl)
      simp only [findE, hka, if_false] at he
      obtain ⟨v', h2, h3⟩ := setF_exact r a v p w r' hr he h1
      refine ⟨v', h2, fun hle => ?_⟩
      obtain ⟨e1, e2, e3⟩ := h3 hle
      simp only [sizeF, Sz.le_def]
      omega

theorem setL_size : ∀ xs i p w xs', setL canon xs i p w = some xs' →
    ∃ v v', nth xs i = some v ∧ set canon v p w = some v' ∧ (size v' ≤ size v → sizeL xs' ≤ sizeL xs)
  | .nil, _, _, _, _, h => by simp [setL] at h
  | .cons v r, 0, p, w, xs', h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨v', h1, rfl⟩ := h
    refine ⟨v, v', rfl, h1, fun hle => ?_⟩
    obtain ⟨e1, e2, e3⟩ := hle
    simp only [sizeL, Sz.le_def]
    omega
  | .cons v r, n + 1, p, w, xs', h => by
    simp only [setL, Option.map_eq_some_iff] at h
    obtain ⟨r', h1, rfl⟩ := h
    obtain ⟨u, u', e1, e2, e3⟩ := setL_size r n p w r' h1
    refine ⟨u, u', e1, e2, fun hle => ?_⟩
    obtain ⟨f1, f2, f3⟩ := e3 hle
    simp only [sizeL, Sz.le_def]
    omega

/--
すでにあるパス（完全一致で引ける）の値を、深さ・値の数・文字列の長さのどれも大きくない値で置き換えると、
state 全体の深さ・値の数・文字列の長さも大きくならない（正規等価なキーを 2 つ持たない state で）。
-/
theorem set_shrinks : ∀ p s w s' o, wf canon s → get s p = some o →
    set canon s p w = some s' → size w ≤ size o → size s' ≤ size s
  | [], s, w, s', o, _, hg, hs, hle => by
    simp [get] at hg; simp [set] at hs; subst hg; subst hs; exact hle
  | a :: p, .obj fs, w, s', o, hw, hg, hs, hle => by
    simp only [get, Option.bind_eq_some_iff] at hg
    obtain ⟨v, e1, e2⟩ := hg
    simp only [set, Option.map_eq_some_iff] at hs
    obtain ⟨fs', h1, rfl⟩ := hs
    obtain ⟨v', h2, h3⟩ := setF_exact canon fs a v p w fs' hw e1 h1
    obtain ⟨f1, f2, f3⟩ := h3 (set_shrinks p v w v' o (findE_wf canon fs a v hw e1) e2 h2 hle)
    simp only [size, Sz.le_def]
    omega
  | a :: p, .arr xs, w, s', o, hw, hg, hs, hle => by
    simp only [set] at hs
    split at hs
    · rename_i i hi
      simp only [Option.map_eq_some_iff] at hs
      obtain ⟨xs', h1, rfl⟩ := hs
      obtain ⟨v, v', e1, e2, e3⟩ := setL_size canon xs i p w xs' h1
      simp only [get, hi, Option.bind_some, e1] at hg
      obtain ⟨f1, f2, f3⟩ := e3 (set_shrinks p v w v' o (nth_wf canon xs i v hw e1) hg e2 hle)
      simp only [size, Sz.le_def]
      omega
    · simp at hs
  | _ :: _, .null, _, _, _, _, hg, _, _ => by simp [get] at hg
  | _ :: _, .bool _, _, _, _, _, hg, _, _ => by simp [get] at hg
  | _ :: _, .num _, _, _, _, _, hg, _, _ => by simp [get] at hg
  | _ :: _, .str _, _, _, _, _, hg, _, _ => by simp [get] at hg

/-! ## 書いた後の state の上限 -/

/-- 失敗した書き込みは state を変えない（`run` は前の state のまま止まる）。 -/
theorem run_stops (L : Limits) (s : V) (p : List String) (w : V) (rest : List (List String × V))
    (h : write canon L s p w = none) : run canon L s ((p, w) :: rest) = (s, some 0) := by
  simp [run, h]

/-- 上限に収まった state は、書いた後も上限に収まる。 -/
theorem write_fits (L : Limits) (cur next : V) (p : List String) (w : V)
    (hc : fits L cur) (h : write canon L cur p w = some next) : fits L next := by
  simp only [write] at h
  split at h
  · simp at h
  · split at h
    · simp at h
    · split at h
      · simp at h; subst h; assumption
      · split at h
        · rename_i hb; simp [hc] at hb
        · simp at h

/-- 区切りが 256 を超えるパスには書かない。 -/
theorem write_segments (L : Limits) (cur : V) (p : List String) (w : V) (hp : p.length > maxSegments) :
    write canon L cur p w = none := by
  simp [write, hp]

/-- 上限を超えた state でも、まだ無いパス（完全一致で引けない）への書き込みで上限の外の state は作らない。 -/
theorem write_new_path (L : Limits) (cur next : V) (p : List String) (w : V)
    (hg : get cur p = none) (h : write canon L cur p w = some next) : fits L next := by
  simp only [write] at h
  split at h
  · simp at h
  · split at h
    · simp at h
    · split at h
      · simp at h; subst h; assumption
      · split at h
        · rename_i hb; simp [hg, allowsShrinking] at hb
        · simp at h

/--
上限を超えた state で、上限に収まる前の値を置き換える書き込みは、書いた後の state が上限に収まるか、
state 全体の深さ・値の数・文字列の長さのどれも増やさない。
-/
theorem write_over_limit (L : Limits) (cur next o : V) (p : List String) (w : V)
    (hw : wf canon cur) (hg : get cur p = some o) (ho : fits L o)
    (h : write canon L cur p w = some next) : fits L next ∨ size next ≤ size cur := by
  simp only [write] at h
  split at h
  · simp at h
  · split at h
    · simp at h
    · rename_i s' hs
      split at h
      · simp at h; subst h; left; assumption
      · split at h
        · rename_i hb
          simp at h; subst h
          simp [hg, allowsShrinking, ho] at hb
          exact Or.inr (set_shrinks canon p cur w s' o hw hg hs hb.2.2)
        · simp at h

/--
仕様 9 節の「どれもそれより大きくない値で置き換える書き込みだけを通す」は、前の値が上限に収まるときだけ。
前の値そのものが上限を超えていれば、比べずに通すので、state 全体の値の数が増えることがある
（前の値は深さだけが上限を超え、書く値は上限に収まるが値の数は多い）。
-/
theorem over_limit_can_grow : ∃ (L : Limits) (cur next : V) (p : List String) (w : V),
    ¬ fits L cur ∧ write id L cur p w = some next ∧ (size cur).c < (size next).c := by
  refine ⟨⟨1, 100, 100⟩,
    .obj (.cons "d" (.arr (.cons (.arr .nil) .nil)) .nil),
    .obj (.cons "d" (.arr (.cons (.num 1) (.cons (.num 2) (.cons (.num 3) .nil)))) .nil),
    ["d"], .arr (.cons (.num 1) (.cons (.num 2) (.cons (.num 3) .nil))), ?_, ?_, ?_⟩
  · decide
  · rfl
  · decide
end JsonUIStateModel
