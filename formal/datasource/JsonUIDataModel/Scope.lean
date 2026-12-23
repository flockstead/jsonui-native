/-
  ノードに書いた `data` の見える範囲（仕様 11.1 節、両方のコアの `JsonUIDataScope`）の模型と証明。

  実装は 2 つの別の道で同じ答えを出す必要がある。
  - `target(name)`：名前からデータソースを引く（`reload`・`async` の `source` が使う）。内側から段を見て、完全一致なら
    その段、正規等価で綴りの違う名前があれば隠されている（`nil`）、どの段にも無ければ画面。
  - `overlay`：式から見える `data` を作る。画面の `data` に外側から段を重ね、各名前で正規等価なキーを外してから入れる。
  この 2 つが食い違うと、`${data.x}` で見える値と `reload` が取り直すデータソースが別のものになる。
  模型では名前を番号にし、正規等価は「同じ代表に写す」関数 `nf` で表す（NFC と NFD、KELVIN SIGN と `K` など）。
-/
namespace JsonUIDataModel.Scope

abbrev Name := Nat

/-- 1 つのノードの `data`。 -/
structure Layer where
  owner : Nat
  names : List Name
  deriving Repr

/-- 名前が指すもの。`hidden` は内側の正規等価な名前に隠されている。 -/
inductive Target where
  | screen
  | node (owner : Nat)
  | hidden
  deriving DecidableEq, Repr

section
variable (nf : Name → Name)

/-- 1 つの段で `n` を引く（完全一致ならその段、正規等価なら隠す、無ければ外側へ）。 -/
def layerTarget (l : Layer) (n : Name) (outer : Target) : Target :=
  if n ∈ l.names then .node l.owner
  else if l.names.any (fun m => nf m == nf n) then .hidden
  else outer

/-- `target(name)`：外側から順の段 `layers` で、内側から引く。 -/
def target (ls : List Layer) (n : Name) : Target :=
  ls.foldl (fun t l => layerTarget nf l n t) .screen

/-- 段を 1 つ重ねる（各名前で正規等価なキーを外してから入れる）。 -/
def putName {V : Type} (val : Nat → Name → V) (owner : Nat) (fields : List (Name × V)) (n : Name) : List (Name × V) :=
  fields.filter (fun p => nf p.1 != nf n) ++ [(n, val owner n)]

def applyLayer {V : Type} (val : Nat → Name → V) (fields : List (Name × V)) (l : Layer) : List (Name × V) :=
  l.names.foldl (putName nf val l.owner) fields

/-- `overlay`：画面の `data` に外側から段を重ねた、式から見える `data`。 -/
def overlay {V : Type} (val : Nat → Name → V) (screen : List (Name × V)) (layers : List Layer) : List (Name × V) :=
  layers.foldl (applyLayer nf val) screen

end

/-- キーで引く（完全一致。式の `data.x`・`data['x']`）。 -/
def lookup {V : Type} (fields : List (Name × V)) (n : Name) : Option V :=
  (fields.find? (fun p => p.1 == n)).map (·.2)

/-! ## 証明 -/

section
variable (nf : Name → Name)

theorem lookup_append_single {V : Type} (fs : List (Name × V)) (k : Name) (v : V) (n : Name) :
    lookup (fs ++ [(k, v)]) n = match lookup fs n with | some x => some x | none => if k = n then some v else none := by
  unfold lookup
  rw [List.find?_append]
  cases h : fs.find? (fun p => p.1 == n) with
  | some p => simp
  | none => by_cases hk : k = n <;> simp [hk]

theorem lookup_cons_eq {V : Type} (p : Name × V) (ps : List (Name × V)) (h : p.1 = n) :
    lookup (p :: ps) n = some p.2 := by
  simp [lookup, List.find?_cons, h]

theorem lookup_cons_ne {V : Type} (p : Name × V) (ps : List (Name × V)) (h : p.1 ≠ n) :
    lookup (p :: ps) n = lookup ps n := by
  unfold lookup
  rw [List.find?_cons_of_neg (by simpa using h)]

theorem lookup_filter_keep {V : Type} (fs : List (Name × V)) (m n : Name) (h : nf n ≠ nf m) :
    lookup (fs.filter (fun p => nf p.1 != nf m)) n = lookup fs n := by
  induction fs with
  | nil => rfl
  | cons p ps ih =>
    by_cases hp : nf p.1 = nf m
    · have hne : p.1 ≠ n := by intro e; subst e; exact h hp
      rw [List.filter_cons_of_neg (by simp [hp]), lookup_cons_ne p ps hne, ih]
    · rw [List.filter_cons_of_pos (by simp [hp])]
      by_cases hpn : p.1 = n
      · rw [lookup_cons_eq p _ hpn, lookup_cons_eq p _ hpn]
      · rw [lookup_cons_ne p _ hpn, lookup_cons_ne p _ hpn, ih]

theorem lookup_filter_drop {V : Type} (fs : List (Name × V)) (m n : Name) (h : nf n = nf m) :
    lookup (fs.filter (fun p => nf p.1 != nf m)) n = none := by
  induction fs with
  | nil => rfl
  | cons p ps ih =>
    by_cases hp : nf p.1 = nf m
    · rw [List.filter_cons_of_neg (by simp [hp]), ih]
    · have hne : p.1 ≠ n := by intro e; subst e; exact hp h
      rw [List.filter_cons_of_pos (by simp [hp]), lookup_cons_ne p _ hne, ih]

/-- 1 つの段を重ねた後の引き方：段にあればその値、正規等価な名前があれば無し、どちらでもなければ前のまま。
  段の中の名前は互いに正規等価でない（`data` は正規等価なキーを 2 つ持たない。仕様 7 節）。 -/
theorem lookup_applyLayer {V : Type} (val : Nat → Name → V) (owner : Nat) :
    ∀ (names : List Name) (fs : List (Name × V)) (n : Name),
      (names.map nf).Nodup →
      lookup (names.foldl (putName nf val owner) fs) n =
        if n ∈ names then some (val owner n)
        else if names.any (fun m => nf m == nf n) then none
        else lookup fs n
  | [], fs, n, _ => by simp
  | m :: ms, fs, n, hnd => by
    have hnd' : (ms.map nf).Nodup := (List.nodup_cons.1 (by simpa using hnd)).2
    have hm : nf m ∉ ms.map nf := (List.nodup_cons.1 (by simpa using hnd)).1
    simp only [List.foldl_cons]
    rw [lookup_applyLayer val owner ms _ n hnd']
    unfold putName
    by_cases hin : n ∈ ms
    · have : n ∈ m :: ms := List.mem_cons_of_mem _ hin
      simp [hin, this]
    · by_cases hany : ms.any (fun k => nf k == nf n) = true
      · have : (m :: ms).any (fun k => nf k == nf n) = true := by simp at hany ⊢; exact Or.inr hany
        by_cases hmn : n = m
        · subst hmn
          exfalso; apply hm
          simp at hany; obtain ⟨k, hk, he⟩ := hany
          exact List.mem_map.2 ⟨k, hk, he⟩
        · have : n ∉ m :: ms := by simp [hmn, hin]
          simp [hin, hany, *]
      · simp only [hin, if_false, hany, Bool.false_eq_true]
        rw [lookup_append_single]
        by_cases hmn : m = n
        · subst hmn
          have hdrop := lookup_filter_drop nf fs m m rfl
          simp [hdrop]
        · by_cases heq : nf n = nf m
          · have hdrop := lookup_filter_drop nf fs m n heq
            have : n ∉ m :: ms := by simp [Ne.symm hmn, hin]
            simp [hdrop, hmn, this, heq]
          · have hkeep := lookup_filter_keep nf fs m n heq
            have : n ∉ m :: ms := by simp [Ne.symm hmn, hin]
            have h2 : ¬ ((m :: ms).any (fun k => nf k == nf n) = true) := by
              simp at hany ⊢
              exact ⟨fun e => heq e.symm, hany⟩
            rw [hkeep]
            simp only [this, if_false, h2, Bool.false_eq_true]
            cases lookup fs n <;> simp [hmn]

/-- 各段の名前は互いに正規等価でない。 -/
def WellFormed (layers : List Layer) : Prop := ∀ l ∈ layers, (l.names.map nf).Nodup

/-- 式から見える `data` の値と、名前の指すもの（`t`）が合っている。 -/
def Agrees {V : Type} (val : Nat → Name → V) (screen fs : List (Name × V)) (t : Name → Target) : Prop :=
  ∀ n, lookup fs n = match t n with
    | .screen => lookup screen n
    | .node o => some (val o n)
    | .hidden => none

theorem agrees_layer {V : Type} (val : Nat → Name → V) (screen fs : List (Name × V)) (t : Name → Target)
    (l : Layer) (hl : (l.names.map nf).Nodup) (h : Agrees val screen fs t) :
    Agrees val screen (applyLayer nf val fs l) (fun n => layerTarget nf l n (t n)) := by
  intro n
  unfold applyLayer
  rw [lookup_applyLayer nf val l.owner l.names fs n hl, h n]
  unfold layerTarget
  by_cases hin : n ∈ l.names
  · simp [hin]
  · by_cases hany : l.names.any (fun m => nf m == nf n) = true
    · simp [hin, hany]
    · simp only [hin, if_false, hany, Bool.false_eq_true]

theorem agrees_foldl {V : Type} (val : Nat → Name → V) (screen : List (Name × V)) :
    ∀ (ls : List Layer) (fs : List (Name × V)) (t : Name → Target), WellFormed nf ls →
      Agrees val screen fs t →
      Agrees val screen (ls.foldl (applyLayer nf val) fs) (fun n => ls.foldl (fun t' l => layerTarget nf l n t') (t n))
  | [], fs, t, _, h => h
  | l :: ls, fs, t, hwf, h => by
    simp only [List.foldl_cons]
    exact agrees_foldl val screen ls _ (fun n => layerTarget nf l n (t n))
      (fun x hx => hwf x (List.mem_cons_of_mem _ hx))
      (agrees_layer nf val screen fs t l (hwf l (List.mem_cons_self ..)) h)

/-- 2 つの道が食い違わない：`target` が指すものと、式から見える `data` の値が合う。
  ノードのデータソースならその値、隠されていれば無し、画面なら画面の `data` の値。 -/
theorem overlay_matches_target {V : Type} (val : Nat → Name → V) (screen : List (Name × V))
    (layers : List Layer) (hwf : WellFormed nf layers) (n : Name) :
    lookup (overlay nf val screen layers) n =
      match target nf layers n with
      | .screen => lookup screen n
      | .node o => some (val o n)
      | .hidden => none :=
  agrees_foldl nf val screen layers screen (fun _ => .screen) hwf (fun _ => rfl) n

end

end JsonUIDataModel.Scope
