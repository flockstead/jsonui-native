/-
  `version` の読み方（仕様 1 節・17 節・18 節・2.2 節の部品の束）の模型と、証明した性質。

  画面ドキュメント・アプリの骨格・部品の束の 3 つが同じ読み方をする：
  ・無ければ読める版（今は 1）。報告しない
  ・1〜1,000,000 の整数なら、その版。読める版より新しければ `unsupportedVersion` を報告し、読める範囲で読む
  ・それ以外（小数・0 以下・1,000,000 より大きい・文字列・真偽・配列・オブジェクト）は `invalidVersion` を報告して読める版
  ・`null` は、画面と部品の束では読めない値（`invalidVersion`）、アプリの骨格では書かないのと同じ（報告しない）

  数は 10 進の仮数と指数（`1.0`・`1e6`・`-0` を区別して持てる）で持ち、値で判定する。
  実装は倍精度の数で読むので、倍精度で丸まる書き方（`1.0000000000000001`）は模型の外。
-/

namespace JsonUIVersionModel

/-- 10 進の数 `mantissa × 10^exponent`（指数は負も持てる）。 -/
structure Dec where
  mantissa : Int
  exponent : Int
  deriving Repr, DecidableEq

/-- 読む値。 -/
inductive Val where
  | null
  | bool (b : Bool)
  | num (d : Dec)
  | str (s : String)
  | arr
  | obj
  deriving Repr, DecidableEq

/-- 整数ならその値。 -/
def Dec.toInt? (d : Dec) : Option Int :=
  if d.exponent ≥ 0 then some (d.mantissa * 10 ^ d.exponent.toNat)
  else
    let p : Int := 10 ^ (-d.exponent).toNat
    if d.mantissa % p == 0 then some (d.mantissa / p) else none

inductive Kind | screen | app | library
  deriving Repr, DecidableEq

inductive Issue | invalidVersion | unsupportedVersion
  deriving Repr, DecidableEq

def supportedVersion : Nat := 1
def maxVersion : Nat := 1000000

/-- 1〜1,000,000 の整数なら、その版。 -/
def asVersion? : Val → Option Nat
  | .num d => match d.toInt? with
    | some n => if 1 ≤ n ∧ n ≤ maxVersion then some n.toNat else none
    | none => none
  | _ => none

/-- `version` を読む。値と、報告（無ければ `none`）。 -/
def readVersion (k : Kind) : Option Val → Nat × Option Issue
  | none => (supportedVersion, none)
  | some v =>
    if k == .app && v == .null then (supportedVersion, none) else
    match asVersion? v with
    | some n => (n, if n > supportedVersion then some .unsupportedVersion else none)
    | none => (supportedVersion, some .invalidVersion)

/-! ## 証明した性質 -/

theorem asVersion_range (v : Val) (n : Nat) (h : asVersion? v = some n) : 1 ≤ n ∧ n ≤ maxVersion := by
  unfold asVersion? at h
  split at h
  · split at h
    · next m _ =>
      split at h
      · next hr => cases h; omega
      · cases h
    · cases h
  · cases h

/-- 読んだ版はいつも 1〜1,000,000（読めない値でも、読める版で描き続ける）。 -/
theorem readVersion_range (k : Kind) (v : Option Val) : 1 ≤ (readVersion k v).1 ∧ (readVersion k v).1 ≤ maxVersion := by
  unfold readVersion
  split
  · simp [supportedVersion, maxVersion]
  · split
    · simp [supportedVersion, maxVersion]
    · split
      · next n h => exact asVersion_range _ _ h
      · simp [supportedVersion, maxVersion]

/-- 無ければ読める版で、報告しない。 -/
theorem readVersion_missing (k : Kind) : readVersion k none = (supportedVersion, none) := rfl

/-- `invalidVersion` を報告するのは、1〜1,000,000 の整数でない値のときだけで、そのとき読める版で読む。 -/
theorem readVersion_invalid (k : Kind) (v : Option Val) (h : (readVersion k v).2 = some .invalidVersion) :
    (readVersion k v).1 = supportedVersion ∧ ∃ x, v = some x ∧ asVersion? x = none ∧ ¬ (k = .app ∧ x = .null) := by
  unfold readVersion at h ⊢
  split at h
  · cases h
  · next x =>
    split at h
    · cases h
    · next hn =>
      split at h
      · next n hv => split at h <;> cases h
      · next hv =>
        refine ⟨?_, x, rfl, hv, ?_⟩
        · rw [if_neg hn]
        · intro ⟨h1, h2⟩; exact hn (by simp [h1, h2])

/-- `unsupportedVersion` を報告するのは、読める版より新しい 1,000,000 までの整数のときだけで、そのとき書いてある版で読む。 -/
theorem readVersion_unsupported (k : Kind) (v : Option Val) (h : (readVersion k v).2 = some .unsupportedVersion) :
    ∃ x n, v = some x ∧ asVersion? x = some n ∧ supportedVersion < n ∧ (readVersion k v).1 = n := by
  unfold readVersion at h ⊢
  split at h
  · cases h
  · next x =>
    split at h
    · cases h
    · next hn =>
      split at h
      · next n hv =>
        split at h
        · next hg => exact ⟨x, n, rfl, hv, hg, by rw [if_neg hn]⟩
        · cases h
      · cases h

/-- 報告しないなら、書いてある版で読む（無い・アプリの `null` は読める版）。 -/
theorem readVersion_quiet (k : Kind) (x : Val) (h : (readVersion k (some x)).2 = none) :
    (k = .app ∧ x = .null ∧ (readVersion k (some x)).1 = supportedVersion) ∨
      ∃ n, asVersion? x = some n ∧ n ≤ supportedVersion ∧ (readVersion k (some x)).1 = n := by
  simp only [readVersion] at h ⊢
  by_cases hn : (k == .app && x == .null) = true
  · left
    simp at hn
    exact ⟨hn.1, hn.2, by simp [hn.1, hn.2]⟩
  · rw [if_neg hn] at h ⊢
    right
    split at h
    · next n hv =>
      split at h
      · cases h
      · next hg => exact ⟨n, hv, by omega, by simp⟩
    · cases h

/-- 3 つの読み方の違いは `null` だけ：`null` でない値は、画面・アプリの骨格・部品の束で同じに読む。 -/
theorem readVersion_same_kinds (k k' : Kind) (v : Option Val) (h : v ≠ some .null) :
    readVersion k v = readVersion k' v := by
  unfold readVersion
  cases v with
  | none => rfl
  | some x =>
    have hx : x ≠ .null := fun e => h (by rw [e])
    have : (x == .null) = false := by simpa using hx
    simp [this]

/-- `null` は画面と部品の束では読めない値、アプリの骨格では書かないのと同じ。 -/
theorem readVersion_null (k : Kind) :
    readVersion k (some .null) = if k = .app then (supportedVersion, none) else (supportedVersion, some .invalidVersion) := by
  cases k <;> rfl

/-- `1.0`・`1e0`・`10e-1` は同じ版 1（値で判定する）。`-0` と `0` はどちらも読めない。 -/
example : asVersion? (.num ⟨10, -1⟩) = some 1 ∧ asVersion? (.num ⟨1, 0⟩) = some 1 ∧ asVersion? (.num ⟨0, 0⟩) = none := by
  decide

/-- 1,000,000 は読め、1,000,001 と `1e7` は読めない（新しい版としては扱わない）。 -/
example : asVersion? (.num ⟨1, 6⟩) = some 1000000 ∧ asVersion? (.num ⟨1000001, 0⟩) = none ∧ asVersion? (.num ⟨1, 7⟩) = none := by
  decide

end JsonUIVersionModel
