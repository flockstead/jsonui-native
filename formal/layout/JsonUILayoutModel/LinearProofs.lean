/-
  残りを分け合う決まり（Linear.lean）について証明すること。
  - 分け合う子があり、固定の長さが入るなら、子の長さと間隔の合計は枠の長さちょうど（`lengths_fill_limit`）
  - 分け合う子の長さは 0 以上（`share_nonneg`）
  - Compose の px の配り方は、合計がちょうど残りになり（`composeShares_sum`）、どの子も等分との差が 1 px 未満
    （`composeShares_close`）。SwiftUI は等分を小数のまま渡すので、両 OS の差は子ごとに 1 px 未満
-/
import JsonUILayoutModel.Linear

namespace JsonUILayoutModel.Linear

/-- 長さの合計は、固定の長さの合計 + 分け合う子の数 × 1 つ分。 -/
theorem sum_lengths (cs : List Child) (s : Rat) :
    (cs.map (lenOf s)).sum = (fixedSum cs : Rat) + (stretchCount cs : Rat) * s := by
  induction cs with
  | nil => simp [fixedSum, stretchCount]; rw [Rat.zero_add]
  | cons c cs ih =>
    have hf : fixedSum (c :: cs) = c.fixedLen + fixedSum cs := by simp [fixedSum]
    rw [List.map_cons, List.sum_cons, ih, hf]
    cases c with
    | fixed l =>
      have hk : stretchCount (Child.fixed l :: cs) = stretchCount cs := by simp [stretchCount, Child.stretches]
      rw [hk]; simp only [lenOf, Child.fixedLen]; push_cast; rw [Rat.add_assoc]
    | fill =>
      have hk : stretchCount (Child.fill :: cs) = stretchCount cs + 1 := by
        unfold stretchCount; rw [List.filter_cons_of_pos rfl]; rfl
      rw [hk]; simp only [lenOf, Child.fixedLen, Nat.zero_add]; push_cast
      rw [Rat.add_mul, Rat.one_mul, Rat.add_comm s, Rat.add_assoc]
    | spacer =>
      have hk : stretchCount (Child.spacer :: cs) = stretchCount cs + 1 := by
        unfold stretchCount; rw [List.filter_cons_of_pos rfl]; rfl
      rw [hk]; simp only [lenOf, Child.fixedLen, Nat.zero_add]; push_cast
      rw [Rat.add_mul, Rat.one_mul, Rat.add_comm s, Rat.add_assoc]

/-- 分け合う子があり、固定の長さと間隔が枠に入るなら、子の長さの合計は間隔を除いた長さちょうど
  （並びの末尾が枠の末尾に来る。残りを分け合う子の取り分で、空きもはみ出しも出ない）。 -/
theorem lengths_fill_limit (limit spacing : Nat) (cs : List Child)
    (hk : stretchCount cs > 0) (hfit : fixedSum cs + spacing * (cs.length - 1) ≤ limit) :
    (lengths limit spacing cs).sum = (available limit spacing cs : Rat) := by
  unfold lengths
  rw [sum_lengths]
  have hk' : (stretchCount cs : Rat) ≠ 0 := by
    have : stretchCount cs ≠ 0 := by omega
    exact_mod_cast this
  have hle : fixedSum cs ≤ available limit spacing cs := by unfold available; omega
  simp only [share, show stretchCount cs ≠ 0 by omega, if_false]
  rw [Rat.mul_comm, Rat.div_mul_cancel hk']
  exact_mod_cast (show fixedSum cs + (available limit spacing cs - fixedSum cs) = available limit spacing cs by omega)

/-- 分け合う子の長さは 0 以上（固定の長さが入りきらなければ 0）。 -/
theorem share_nonneg (limit spacing : Nat) (cs : List Child) : 0 ≤ share limit spacing cs := by
  unfold share
  split
  · exact Rat.le_refl
  · have := @Rat.divInt_nonneg _ _ (Int.natCast_nonneg (available limit spacing cs - fixedSum cs))
      (Int.natCast_nonneg (stretchCount cs))
    rw [Rat.divInt_eq_div] at this
    exact_mod_cast this

/-! ## Compose の px の配り方 -/

/-- 丸めた 1 つ分と差の範囲：`-k ≤ 2 × 差 < k`。 -/
theorem remainder_bounds (r k : Nat) (hk : k > 0) :
    -(k : Int) ≤ 2 * remainder r k ∧ 2 * remainder r k < k := by
  have h := Nat.div_add_mod (2 * r + k) (2 * k)
  have hm := Nat.mod_lt (2 * r + k) (show 2 * k > 0 by omega)
  unfold remainder roundedUnit
  generalize (2 * r + k) / (2 * k) = e at *
  generalize (2 * r + k) % (2 * k) = m at *
  have : 2 * k * e = 2 * (e * k) := by rw [Nat.mul_comm e k, Nat.mul_assoc]
  rw [this] at h
  rw [Int.ofNat_mul_ofNat]
  generalize e * k = ek at *
  constructor <;> omega

theorem adjust_sum (e rem : Int) : ∀ n : Nat,
    ((List.range n).map (adjust e rem)).sum =
      n * e + (if rem > 0 then min rem n else if rem < 0 then -(min (-rem) n) else 0)
  | 0 => by simp; split <;> (try split) <;> omega
  | n + 1 => by
    rw [List.range_succ, List.map_append, List.sum_append, adjust_sum e rem n]
    simp only [List.map_cons, List.map_nil, List.sum_cons, List.sum_nil, adjust]
    generalize hne : (n : Int) * e = ne
    have : ((n + 1 : Nat) : Int) * e = ne + e := by push_cast; rw [Int.add_mul, Int.one_mul, hne]
    rw [this]
    split <;> split <;> (try split) <;> (try split) <;> push_cast at * <;> omega

/-- Compose の配り方は、合計がちょうど残り `r` になる（並びの末尾が枠の末尾に来る）。 -/
theorem composeShares_sum (r k : Nat) (hk : k > 0) : (composeShares r k).sum = r := by
  have hb := remainder_bounds r k hk
  unfold composeShares
  rw [adjust_sum]
  have hr : (remainder r k) = (r : Int) - (roundedUnit r k : Int) * k := rfl
  generalize remainder r k = rem at *
  have : (k : Int) * (roundedUnit r k : Int) = (roundedUnit r k : Int) * k := Int.mul_comm _ _
  rw [this]
  generalize (roundedUnit r k : Int) * k = ek at *
  split <;> (try split) <;> omega

/-- Compose の配り方で、どの子の長さも等分 `r / k` との差が 1 px 未満（`k` 倍して整数で書く）。 -/
theorem composeShares_close (r k : Nat) (hk : k > 0) (v : Int) (hv : v ∈ composeShares r k) :
    (k : Int) * v - r < k ∧ (r : Int) - k * v < k := by
  have hb := remainder_bounds r k hk
  unfold composeShares at hv
  obtain ⟨i, _, rfl⟩ := List.mem_map.1 hv
  have hr : (remainder r k) = (r : Int) - (roundedUnit r k : Int) * k := rfl
  unfold adjust
  generalize remainder r k = rem at *
  have hc : (roundedUnit r k : Int) * k = k * (roundedUnit r k : Int) := Int.mul_comm _ _
  rw [hc] at hr
  generalize (roundedUnit r k : Int) = e at *
  split
  · rw [Int.mul_add, Int.mul_one]; generalize (k : Int) * e = ke at *; omega
  · split
    · rw [Int.mul_sub, Int.mul_one]; generalize (k : Int) * e = ke at *; omega
    · generalize (k : Int) * e = ke at *; omega

end JsonUILayoutModel.Linear
