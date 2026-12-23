/-
  模型について証明した性質。`lake build` が通れば、ここの定理はすべて Lean が確かめている。
  （`native_decide` を使う定理は、Lean のコンパイラで計算した結果を信じる。Float の計算が C の関数なので）
-/
import JsonUIModel.Template

namespace JsonUIModel

/-! ## 1. 比べる演算子は必ず真偽値を返す（仕様 5.3） -/

theorem compare_returns_bool (op : BinOp) (l r : Value)
    (h : op = .eq ∨ op = .ne ∨ op = .lt ∨ op = .le ∨ op = .gt ∨ op = .ge) :
    ∃ b, binValue op l r = .bool b := by
  rcases h with h | h | h | h | h | h <;> subst h <;> simp only [binValue] <;>
    first
    | exact ⟨_, rfl⟩
    | (cases l <;> cases r <;> exact ⟨_, rfl⟩)

/-! ## 2. 数値の `==` -/

/-- 数値の `==` は左右を入れ替えても同じ。 -/
theorem num_eq_symm (x y : Float) : Num.eq x y = Num.eq y x := by
  unfold Num.eq
  cases Num.isNaN x <;> cases Num.isNaN y <;> simp only [Bool.not_true, Bool.not_false, Bool.true_and,
    Bool.false_and]
  rw [Bool.and_comm (Num.isZero y)]
  have e : (x.toBits == y.toBits) = (y.toBits == x.toBits) := by
    cases h1 : (x.toBits == y.toBits) <;> cases h2 : (y.toBits == x.toBits) <;>
      simp only [beq_iff_eq, beq_eq_false_iff_ne] at h1 h2 <;>
      first | rfl | exact absurd h1.symm h2 | exact absurd h2.symm h1
  rw [e]

/-- NaN でない数は自分と等しい。 -/
theorem num_eq_refl (x : Float) (h : Num.isNaN x = false) : Num.eq x x = true := by
  simp [Num.eq, h]

/-- 0 と -0 は等しい（仕様 2.2・5.3）。 -/
theorem zero_eq_negzero : Num.eq 0 (-0) = true := by native_decide

/-- NaN は自分とも等しくない（仕様 5.3 は `<` などの NaN だけを決めていて、`==` は書いていない）。 -/
theorem nan_ne_nan : Num.eq (0 / 0) (0 / 0) = false := by native_decide

/-! ## 3. 短絡評価（仕様 5.3：`&&`・`||`・`??`・`?:`） -/

/--
  `l && r` は、`l` が偽なら `r` を評価せずに `false` になる（`r` が何であっても、訪れた数も報告も同じ）。
  `l` を評価した後の状態が `st'` なら、全体の後の状態も `st'`（`r` の分の数え上げが無い）。
-/
theorem and_short_circuit (scope : List (String × Value)) (l r : Expr) (st st' : EvalState) (v : Value)
    (hs : st.steps + 1 ≤ maxSteps)
    (hl : (eval scope l).run.run { st with steps := st.steps + 1 } = (.ok v, st'))
    (hf : v.truthy = false) :
    (eval scope (.and l r)).run.run st = (.ok (.bool false), st') := by
  have hs' : ¬ maxSteps < st.steps + 1 := Nat.not_lt.mpr hs
  simp only [StateT.run, ExceptT.run] at hl
  simp only [eval, tick, StateT.run, ExceptT.run, bind, ExceptT.bind, ExceptT.bindCont, ExceptT.mk, get, getThe,
    MonadStateOf.get, liftM, monadLift, MonadLift.monadLift, ExceptT.lift, StateT.get, set, MonadStateOf.set,
    StateT.set, StateT.bind, StateT.map, Functor.map, pure, StateT.pure, ExceptT.pure, throw, throwThe,
    MonadExceptOf.throw, Id.run]
  simp [hs', StateT.map, StateT.set, StateT.bind, ExceptT.bindCont, StateT.pure, pure]
  dsimp only [bind, StateT.bind, ExceptT.bindCont, StateT.pure, pure]
  rw [hl]
  simp [hf, StateT.pure, pure]

/-- `l ?? r` は、`l` が `null` でなければ `l` の値。 -/
theorem coalesce_left (a b : Value) (h : a.isNull = false) :
    (if a.isNull then b else a) = a := by simp [h]

/-- `??` は結合的（値の段で）：`(a ?? b) ?? c` と `a ?? (b ?? c)` は同じ値。 -/
theorem coalesce_assoc (a b c : Value) :
    (if (if a.isNull then b else a).isNull then c else (if a.isNull then b else a)) =
    (if a.isNull then (if b.isNull then c else b) else a) := by
  cases a <;> cases b <;> simp [Value.isNull]

/-! ## 4. 配列の関数（仕様 5.4） -/

/-- `append` は要素を 1 つ増やす。 -/
theorem append_length (xs : List Value) (x : Value) :
    callBuiltin "append" [.arr xs, x] = some (.arr (xs ++ [x])) := by
  simp [callBuiltin, asArray]

/-- `move` は要素の数を変えない。 -/
theorem move_length (xs : List Value) (f t : Int) : (moveList xs f t).length = xs.length := by
  unfold moveList
  dsimp only
  split
  · rfl
  · rename_i h
    simp only [Bool.or_eq_true, decide_eq_true_eq, not_or, Int.not_lt, Int.not_le] at h
    obtain ⟨⟨⟨hf0, hfn⟩, ht0⟩, htn⟩ := h
    have hf : f.toNat < xs.length := by omega
    have ht : t.toNat ≤ (xs.eraseIdx f.toNat).length := by
      rw [List.length_eraseIdx_of_lt hf]; omega
    rw [List.length_insertIdx_of_le_length ht, List.length_eraseIdx_of_lt hf]
    omega

/-- `slice` は元より長くならない。 -/
theorem slice_length_le (xs : List Value) (f t : Int) : (sliceList xs f t).length ≤ xs.length := by
  have key : ∀ (p : Prop) [Decidable p] (k a : Nat),
      (if p then ([] : List Value) else (xs.drop a).take k).length ≤ xs.length := by
    intro p _ k a; split <;> simp; omega
  unfold sliceList
  exact key _ _ _

/-- `toggle` で入れた値は含まれ、含まれていた値は消える。ただし `x` が自分と等しい（`x == x`）ときだけ。 -/
theorem toggle_flips (xs : List Value) (x : Value) (hx : x.eq x = true) :
    ∃ ys, callBuiltin "toggle" [.arr xs, x] = some (.arr ys) ∧ containsEq ys x = !containsEq xs x := by
  refine ⟨if containsEq xs x then xs.filter (!·.eq x) else xs ++ [x], ?_, ?_⟩
  · simp [callBuiltin, asArray]
  · by_cases h : containsEq xs x = true
    · rw [if_pos h, h]
      simp [containsEq, List.any_filter]
    · rw [if_neg h]
      simp only [Bool.not_eq_true] at h
      rw [h]
      simp [containsEq, List.any_append, hx]

/-- 反例：NaN（アプリの値から入りうる）を `toggle` すると、消えずに 2 つになる。 -/
theorem toggle_nan_duplicates :
    (match callBuiltin "toggle" [.arr [.num (0 / 0)], .num (0 / 0)] with
     | some (.arr ys) => ys.length
     | _ => 0) = 2 := by
  native_decide

/-! ## 5. 埋め込み（仕様 3・4 節） -/

/-- `-0` の埋め込みは `0`。 -/
theorem embed_negzero : embedText (.num (-0)) = "0" := by native_decide

/-- `$${` は `${` という文字そのもの（式として読まない）。 -/
theorem escape_dollar : embedText (resolveTemplate [] "$${a}").1 = "${a}" := by native_decide

end JsonUIModel
