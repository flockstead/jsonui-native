/-
  `state` の保存と復元（Snapshot.lean）について証明した性質。

  ・保存するのは、上限のバイト数と 512 段に収まるときだけで、そのときの文字列は包んだ値の正規化した JSON
  ・包むと 1 段深くなるので、深さ 512 の `state`（`setState` が通す深さ）は保存しない。511 段までは（大きさが収まれば）保存する
  ・戻すのはいつもオブジェクト。戻さない 2 通り（報告する／報告しない）は形だけで決まり、報告しないのは形が正しく `initial` だけが違うとき
  ・形を先に確かめる：報告するかどうかは、今の文書の初めの `state` によらない
  ・大きすぎる文字列は読まずに報告する
-/
import JsonUISnapshotModel.Snapshot

namespace JsonUISnapshotModel

theorem depth_wrap (i s : V) : depth (wrap i s) = max (depth i) (depth s) + 1 := by
  simp [wrap, depth, depthF]

/-- 保存するのは、上限のバイト数と 512 段に収まるときだけ。そのときの文字列は包んだ値の正規化した JSON。 -/
theorem encode_some_iff (m : Nat) (i s : V) (t : String) :
    encode m i s = some t ↔
      t = render (wrap i s) ∧ (render (wrap i s)).utf8ByteSize ≤ m ∧ depth (wrap i s) ≤ maxDepth := by
  unfold encode
  by_cases h1 : (render (wrap i s)).utf8ByteSize > m
  · simp only [h1, if_true]; constructor
    · intro h; cases h
    · intro ⟨_, h, _⟩; omega
  · by_cases h2 : depth (wrap i s) > maxDepth
    · simp only [h1, h2, if_true, if_false]; constructor
      · intro h; cases h
      · intro ⟨_, _, h⟩; omega
    · simp only [h1, h2, if_false, Option.some.injEq]; constructor
      · intro h; exact ⟨h.symm, by omega, by omega⟩
      · intro ⟨h, _, _⟩; exact h.symm

/-- 深さ 512 の `state`（`setState` が通す深さ）は、包むと 513 段になるので保存しない。 -/
theorem encode_deep_state (m : Nat) (i s : V) (h : maxDepth ≤ depth s) : encode m i s = none := by
  unfold encode
  have : depth (wrap i s) > maxDepth := by rw [depth_wrap]; omega
  simp only
  by_cases h1 : (render (wrap i s)).utf8ByteSize > m
  · rw [if_pos h1]
  · rw [if_neg h1, if_pos this]

/-- 511 段までの `state` と初めの値は、大きさが収まれば保存する。 -/
theorem encode_shallow (m : Nat) (i s : V) (hi : depth i < maxDepth) (hs : depth s < maxDepth)
    (hb : (render (wrap i s)).utf8ByteSize ≤ m) : encode m i s = some (render (wrap i s)) := by
  rw [encode_some_iff]
  refine ⟨rfl, hb, ?_⟩
  rw [depth_wrap]; unfold maxDepth at *; omega

/-- 大きすぎる文字列は読まずに報告する。 -/
theorem decode_too_large (parse : String → Option V) (m : Nat) (t : String) (i : V) (h : t.utf8ByteSize > m) :
    decode parse m t i = .invalid := by
  unfold decode; rw [if_pos h]

/-- 形が正しい：大きさが収まり、読めて、512 段に収まり、オブジェクトで、`initial` があり、`state` がオブジェクト。 -/
def wellShaped (parse : String → Option V) (m : Nat) (t : String) : Prop :=
  t.utf8ByteSize ≤ m ∧ ∃ fields si ss, parse t = some (.obj fields) ∧ depth (.obj fields) ≤ maxDepth ∧
    find "initial" fields = some si ∧ find "state" fields = some (.obj ss)

/-- 戻すのはいつもオブジェクトで、そのとき形は正しく、保存した `initial` は今の初めの値と同じ。 -/
theorem decode_restored (parse : String → Option V) (m : Nat) (t : String) (i v : V)
    (h : decode parse m t i = .restored v) :
    wellShaped parse m t ∧ ∃ fields si ss, parse t = some (.obj fields) ∧ find "initial" fields = some si ∧
      same si i = true ∧ find "state" fields = some (.obj ss) ∧ v = .obj ss := by
  unfold decode at h
  split at h
  · cases h
  · next hb =>
    split at h
    · cases h
    · next saved hp =>
      split at h
      · cases h
      · next hd =>
        split at h
        · next fields =>
          split at h
          · next si ss hi hs =>
            split at h
            · next he =>
              cases h
              exact ⟨⟨by omega, fields, si, ss, hp, by omega, hi, hs⟩, fields, si, ss, hp, hi, he, hs, rfl⟩
            · cases h
          · cases h
        · cases h

/-- 報告せずに戻さないのは、形が正しく、保存した `initial` だけが今の初めの値と違うとき。 -/
theorem decode_ignored (parse : String → Option V) (m : Nat) (t : String) (i : V)
    (h : decode parse m t i = .ignored) :
    wellShaped parse m t ∧ ∃ fields si, parse t = some (.obj fields) ∧ find "initial" fields = some si ∧
      same si i = false := by
  unfold decode at h
  split at h
  · cases h
  · next hb =>
    split at h
    · cases h
    · next saved hp =>
      split at h
      · cases h
      · next hd =>
        split at h
        · next fields =>
          split at h
          · next si ss hi hs =>
            split at h
            · cases h
            · next he =>
              exact ⟨⟨by omega, fields, si, ss, hp, by omega, hi, hs⟩, fields, si, hp, hi, by simpa using he⟩
          · cases h
        · cases h

/-- 形が正しければ、報告しない（戻すか、`initial` が違って戻さないか）。 -/
theorem decode_wellShaped (parse : String → Option V) (m : Nat) (t : String) (i : V) (h : wellShaped parse m t) :
    decode parse m t i ≠ .invalid := by
  obtain ⟨hb, fields, si, ss, hp, hd, hi, hs⟩ := h
  unfold decode
  rw [if_neg (by omega), hp]
  simp only
  rw [if_neg (by omega)]
  simp only [hi, hs]
  split <;> intro h <;> cases h

/-- 形を先に確かめる：報告するかどうかは、今の文書の初めの `state` によらない。 -/
theorem decode_invalid_indep (parse : String → Option V) (m : Nat) (t : String) (i j : V) :
    decode parse m t i = .invalid ↔ decode parse m t j = .invalid := by
  have key : ∀ x, decode parse m t x = .invalid ↔ ¬ wellShaped parse m t := by
    intro x
    constructor
    · intro h hw; exact decode_wellShaped parse m t x hw h
    · intro hn
      cases hd : decode parse m t x with
      | invalid => rfl
      | ignored => exact absurd (decode_ignored parse m t x hd).1 hn
      | restored v => exact absurd (decode_restored parse m t x v hd).1 hn
  rw [key i, key j]

end JsonUISnapshotModel
