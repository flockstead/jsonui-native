/-
  `calendar`（仕様 13.1 節）の、`bind` の値の読み方・押せる日・押したときに書く値・升目の印・升目の並び・出す月の模型と、証明した性質。
  Swift・Kotlin の `JsonUIComponent.Calendar`（`selection`・`isSelectable`・`select`・`mark`・`weeks`・`openingMonth`・`month`）と同じ判定。

  曜日は、0001-01-01（月曜）から数えた日の通し番号で決める（実装は Sakamoto の式。別の数え方で突き合わせる）。
-/
namespace JsonUICalendarModel

abbrev Text := List Nat

structure Date where
  year : Nat
  month : Nat
  day : Nat
  deriving Repr, DecidableEq, Inhabited

def Date.key (d : Date) : Nat := (d.year * 13 + d.month) * 32 + d.day

instance : LT Date := ⟨fun a b => a.key < b.key⟩
instance : LE Date := ⟨fun a b => a.key ≤ b.key⟩
instance (a b : Date) : Decidable (a < b) := inferInstanceAs (Decidable (a.key < b.key))
instance (a b : Date) : Decidable (a ≤ b) := inferInstanceAs (Decidable (a.key ≤ b.key))

def leap (y : Nat) : Bool := (y % 4 == 0 && y % 100 != 0) || y % 400 == 0

def days (y m : Nat) : Nat :=
  if m == 2 then (if leap y then 29 else 28)
  else if m == 4 || m == 6 || m == 9 || m == 11 then 30 else 31

def Date.valid (d : Date) : Bool :=
  1 ≤ d.year && d.year ≤ 9999 && 1 ≤ d.month && d.month ≤ 12 && 1 ≤ d.day && d.day ≤ days d.year d.month

def digit? (c : Nat) : Option Nat := if 0x30 ≤ c ∧ c ≤ 0x39 then some (c - 0x30) else none

def number? (cs : List Nat) : Option Nat := cs.foldlM (fun n c => (digit? c).map (n * 10 + ·)) 0

/-- `"YYYY-MM-DD"` を読む（コードポイントの列）。 -/
def parse (s : Text) : Option Date :=
  if s.length = 10 ∧ s[4]? = some 0x2D ∧ s[7]? = some 0x2D then
    match number? (s.take 4), number? ((s.drop 5).take 2), number? (s.drop 8) with
    | some y, some m, some d => let date : Date := ⟨y, m, d⟩; if date.valid then some date else none
    | _, _, _ => none
  else none

def pad (w n : Nat) : List Nat :=
  let ds := (Nat.toDigits 10 n).map Char.toNat
  List.replicate (w - ds.length) 0x30 ++ ds

def Date.text (d : Date) : Text := pad 4 d.year ++ [0x2D] ++ pad 2 d.month ++ [0x2D] ++ pad 2 d.day

/-! ## 曜日と升目 -/

/-- その年の前までの日の数。 -/
def daysBeforeYear (y : Nat) : Nat := 365 * (y - 1) + (y - 1) / 4 - (y - 1) / 100 + (y - 1) / 400

def daysBeforeMonth (y m : Nat) : Nat := ((List.range (m - 1)).map (fun i => days y (i + 1))).sum

/-- 0001-01-01 を 1 とする通し番号。 -/
def Date.ordinal (d : Date) : Nat := daysBeforeYear d.year + daysBeforeMonth d.year d.month + d.day

/-- 曜日（0 が日曜）。0001-01-01 は月曜。 -/
def Date.weekday (d : Date) : Nat := d.ordinal % 7

/-- 月の升目：週ごとに 7 つ（`weekStart` の曜日から。0 が日曜、1 が月曜）、月の外の升は `none`。 -/
def weeks (weekStart y m : Nat) : List (List (Option Nat)) :=
  let blanks := ((⟨y, m, 1⟩ : Date).weekday + 7 - weekStart) % 7
  let cells : List (Option Nat) := List.replicate blanks none ++ (List.range (days y m)).map (fun i => some (i + 1))
  let cells := cells ++ List.replicate ((7 - cells.length % 7) % 7) none
  (List.range (cells.length / 7)).map (fun w => (cells.drop (w * 7)).take 7)

/-! ## 月を送る -/

structure Month where
  year : Nat
  month : Nat
  deriving Repr, DecidableEq, Inhabited

def Month.index (m : Month) : Int := (m.year : Int) * 12 + m.month - 1

def Month.ofIndex (i : Int) : Option Month :=
  if i < 12 ∨ i > 9999 * 12 + 11 then none else some ⟨(i / 12).toNat, (i % 12).toNat + 1⟩

/-! ## calendar -/

structure Calendar where
  range : Bool
  lo : Option Date
  hi : Option Date
  disabledDates : List Date
  disabled : Bool
  today : Option Date

/-- `props` の `min`・`max`：`max` が `min` より前なら `max` を使わない。 -/
def Calendar.make (range : Bool) (lo hi : Option Date) (dd : List Date) (disabled : Bool) (today : Option Date) : Calendar :=
  let hi := match lo, hi with
    | some l, some h => if h < l then none else some h
    | _, h => h
  ⟨range, lo, hi, dd, disabled, today⟩

def Calendar.firstMonth (c : Calendar) : Month := match c.lo with | some d => ⟨d.year, d.month⟩ | none => ⟨1, 1⟩
def Calendar.lastMonth (c : Calendar) : Month := match c.hi with | some d => ⟨d.year, d.month⟩ | none => ⟨9999, 12⟩

/-- `delta` か月送った月。0001-01〜9999-12 と `min` の月〜`max` の月の外なら `none`。 -/
def Calendar.move (c : Calendar) (m : Month) (delta : Int) : Option Month :=
  match Month.ofIndex (m.index + delta) with
  | some n => if n.index < c.firstMonth.index ∨ n.index > c.lastMonth.index then none else some n
  | none => none

/-- 押せる日。 -/
def Calendar.selectable (c : Calendar) (d : Date) : Bool :=
  !c.disabled && (match c.lo with | some l => !(d < l) | none => true) &&
    (match c.hi with | some h => !(h < d) | none => true) && !(c.disabledDates.contains d)

/-- `bind` の値のうち、オブジェクトの `start`・`end` の値。 -/
inductive Field where
  | missing
  | null
  | str (t : Text)
  | other
  deriving DecidableEq, Repr

/-- `bind` の値。 -/
inductive Cur where
  | null
  | str (t : Text)
  /-- `{"start": …, "end": …}`（`extra` はほかのキーもあるか）。 -/
  | obj (start finish : Field) (extra : Bool)
  | other
  deriving DecidableEq, Repr

/-- 選んでいる日：始まりと終わり（範囲で始まりだけなら終わりは `none`。1 日なら両方同じ）。 -/
structure Selection where
  start : Date
  finish : Option Date
  deriving DecidableEq, Repr

/-- `bind` の値から選んでいる日と、報告の数。 -/
def Calendar.selection (c : Calendar) : Cur → Option Selection × Nat
  | .null => (none, 0)
  | .str t =>
    if c.range then (none, 1)
    else match parse t with
      | some d => (some ⟨d, some d⟩, 0)
      | none => (none, 1)
  | .obj s f _ =>
    if !c.range then (none, 1)
    else match s with
      | .str ts =>
        match parse ts with
        | some st =>
          match f with
          | .missing | .null => (some ⟨st, none⟩, 0)
          | .str te =>
            match parse te with
            | some en => if en < st then (some ⟨en, some st⟩, 1) else (some ⟨st, some en⟩, 0)
            | none => (some ⟨st, none⟩, 1)
          | .other => (some ⟨st, none⟩, 1)
        | none => (none, 1)
      | _ => (none, 1)
  | .other => (none, 1)

/-- 書く値。 -/
inductive Out where
  | single (d : Date)
  | range (start : Date) (finish : Option Date)
  deriving DecidableEq, Repr

/-- 書く値を JSON にした形（今の値と同じかを比べるため）。 -/
def Out.toCur : Out → Cur
  | .single d => .str d.text
  | .range s f => .obj (.str s.text) (match f with | some e => .str e.text | none => .null) false

/-- 始まり `s` と押した日 `d` の間（両端を除く）に選べない日があるか。 -/
def blocked (dd : List Date) (s d : Date) : Bool := dd.any (fun x => s < x && x < d)

/-- 押したときに書く値（`none` なら書かない）。 -/
def Calendar.nextOut (c : Calendar) (d : Date) (cur : Cur) : Out :=
  if c.range then
    match (c.selection cur).1 with
    | some ⟨s, none⟩ => if s ≤ d && !blocked c.disabledDates s d then .range s (some d) else .range d none
    | _ => .range d none
  else .single d

def Calendar.select (c : Calendar) (d : Date) (cur : Cur) : Option Out :=
  if !c.selectable d then none
  else if (c.nextOut d cur).toCur = cur then none else some (c.nextOut d cur)

inductive Mark where
  | unselected | single | start | finish | middle
  deriving DecidableEq, Repr

def mark (d : Date) : Option Selection → Mark
  | none => .unselected
  | some ⟨s, f⟩ =>
    match f with
    | none => if d = s then .single else .unselected
    | some e =>
      if e = s then (if d = s then .single else .unselected)
      else if d = s then .start
      else if d = e then .finish
      else if s < d && d < e then .middle
      else .unselected

/-- 初めに出す月：選んでいる日（範囲なら始まり）、`today`、端末の今日の順に見て、送れる月に収める。 -/
def Calendar.openingMonth (c : Calendar) (sel : Option Selection) (deviceToday : Option Date) : Month :=
  let day := match sel with
    | some s => some s.start
    | none => match c.today with | some t => some t | none => deviceToday
  match day with
  | none => c.firstMonth
  | some d =>
    let m : Month := ⟨d.year, d.month⟩
    if m.index < c.firstMonth.index then c.firstMonth
    else if m.index > c.lastMonth.index then c.lastMonth
    else m

end JsonUICalendarModel

namespace JsonUICalendarModel

/-! ## 証明した性質 -/

theorem select_some (c : Calendar) (d : Date) (cur : Cur) (o : Out) (h : c.select d cur = some o) :
    c.selectable d = true ∧ o = c.nextOut d cur ∧ o.toCur ≠ cur := by
  unfold Calendar.select at h
  split at h
  · cases h
  · next hs =>
    split at h
    · cases h
    · next hn => cases h; exact ⟨by simpa using hs, rfl, hn⟩

/-- 書くのは押せる日を押したときだけ（`disabled`・範囲の外・選べない日は書かない）。 -/
theorem select_selectable (c : Calendar) (d : Date) (cur : Cur) (o : Out) (h : c.select d cur = some o) : c.selectable d = true :=
  (select_some c d cur o h).1

/-- 書くのは今の値と違う値だけ（同じ日を押し直しても `onChange` を動かさない）。 -/
theorem select_changes (c : Calendar) (d : Date) (cur : Cur) (o : Out) (h : c.select d cur = some o) : o.toCur ≠ cur :=
  (select_some c d cur o h).2.2

/-- 範囲を書くとき、終わりは押した日で、始まり ≤ 終わり、間（両端を除く）に選べない日は無い。 -/
theorem select_range (c : Calendar) (d : Date) (cur : Cur) (s e : Date) (h : c.select d cur = some (.range s (some e))) :
    e = d ∧ s ≤ e ∧ blocked c.disabledDates s e = false := by
  have h := (select_some c d cur _ h).2.1
  unfold Calendar.nextOut at h
  split at h
  · split at h
    · split at h
      · next hc =>
        injection h with h1 h2; cases h1; injection h2 with h2; cases h2
        simp only [Bool.and_eq_true, Bool.not_eq_true', decide_eq_true_eq] at hc
        exact ⟨rfl, hc.1, hc.2⟩
      · injection h with _ h2; cases h2
    · injection h with _ h2; cases h2
  · cases h

/-- 始まりが押せる日なら、押して書いた範囲の日はどれも押せる日（範囲に選べない日・範囲の外の日が入らない）。 -/
theorem select_range_selectable (c : Calendar) (d : Date) (cur : Cur) (s e : Date)
    (h : c.select d cur = some (.range s (some e))) (hs : c.selectable s = true) (x : Date) (h1 : s < x) (h2 : x < e) :
    c.selectable x = true := by
  obtain ⟨hed, _, hb⟩ := select_range c d cur s e h
  have he := select_selectable c d cur _ h
  rw [← hed] at he
  have h1' : s.key < x.key := h1
  have h2' : x.key < e.key := h2
  unfold Calendar.selectable at *
  simp only [Bool.and_eq_true, Bool.not_eq_true'] at he hs ⊢
  obtain ⟨⟨⟨hd, hl⟩, hh⟩, _⟩ := he
  obtain ⟨⟨⟨_, hl'⟩, _⟩, _⟩ := hs
  refine ⟨⟨⟨hd, ?_⟩, ?_⟩, ?_⟩
  · revert hl'
    cases c.lo with
    | none => simp
    | some l =>
      simp only [Bool.not_eq_true', decide_eq_false_iff_not]
      intro h3 h4
      exact h3 (show s.key < l.key by have : x.key < l.key := h4; omega)
  · revert hh
    cases c.hi with
    | none => simp
    | some hi =>
      simp only [Bool.not_eq_true', decide_eq_false_iff_not]
      intro h3 h4
      exact h3 (show hi.key < e.key by have : hi.key < x.key := h4; omega)
  · unfold blocked at hb
    cases hm : c.disabledDates.contains x
    · rfl
    · exfalso
      have hx : x ∈ c.disabledDates := by simpa using hm
      have : (c.disabledDates.any (fun y => decide (s < y) && decide (y < e))) = true := by
        rw [List.any_eq_true]
        exact ⟨x, hx, by simp [h1, h2]⟩
      rw [this] at hb; cases hb

/-! ### 曜日：通し番号は 1 日ごとに 1 つ進む（月・年の変わり目も） -/

theorem daysBeforeMonth_succ (y m : Nat) (hm : 1 ≤ m) : daysBeforeMonth y (m + 1) = daysBeforeMonth y m + days y m := by
  unfold daysBeforeMonth
  obtain ⟨k, rfl⟩ : ∃ k, m = k + 1 := ⟨m - 1, by omega⟩
  simp [List.range_succ, List.sum_append]

theorem ordinal_next_day (y m d : Nat) : (⟨y, m, d + 1⟩ : Date).ordinal = (⟨y, m, d⟩ : Date).ordinal + 1 := by
  simp [Date.ordinal]; omega

theorem ordinal_next_month (y m : Nat) (hm : 1 ≤ m) : (⟨y, m + 1, 1⟩ : Date).ordinal = (⟨y, m, days y m⟩ : Date).ordinal + 1 := by
  simp only [Date.ordinal, daysBeforeMonth_succ y m hm]; omega

theorem year_length (y : Nat) : daysBeforeMonth y 12 + days y 12 = if leap y then 366 else 365 := by
  cases h : leap y <;> simp [daysBeforeMonth, days, List.range_succ, h]

theorem dby (a : Nat) (leapy : Bool) (hl : leapy = true ↔ (((a+1) % 4 = 0 ∧ (a+1) % 100 ≠ 0) ∨ (a+1) % 400 = 0)) :
    365 * (a + 1) + (a + 1) / 4 - (a + 1) / 100 + (a + 1) / 400 = 365 * a + a / 4 - a / 100 + a / 400 + (if leapy then 366 else 365) := by
  have h4 : a / 100 ≤ a / 4 := Nat.div_le_div_left (by decide) (by decide)
  rw [Nat.succ_div (b := 4), Nat.succ_div (b := 100), Nat.succ_div (b := 400)]
  simp only [Nat.dvd_iff_mod_eq_zero] at *
  split <;> split <;> split <;> split <;> simp_all <;> omega

theorem daysBeforeYear_succ (y : Nat) (hy : 1 ≤ y) :
    daysBeforeYear (y + 1) = daysBeforeYear y + (if leap y then 366 else 365) := by
  obtain ⟨a, rfl⟩ : ∃ a, y = a + 1 := ⟨y - 1, by omega⟩
  have hl : leap (a + 1) = true ↔ (((a+1) % 4 = 0 ∧ (a+1) % 100 ≠ 0) ∨ (a+1) % 400 = 0) := by simp [leap]
  unfold daysBeforeYear
  simp only [Nat.add_sub_cancel]
  exact dby a _ hl

theorem ordinal_next_year (y : Nat) (hy : 1 ≤ y) : (⟨y + 1, 1, 1⟩ : Date).ordinal = (⟨y, 12, 31⟩ : Date).ordinal + 1 := by
  have hl := year_length y
  have h31 : days y 12 = 31 := by simp [days]
  have h0 : daysBeforeMonth (y + 1) 1 = 0 := by simp [daysBeforeMonth]
  have hs := daysBeforeYear_succ y hy
  simp only [Date.ordinal, h0]
  rw [hs]
  split at hl <;> split <;> simp_all <;> omega

/-- 0001-01-01 は月曜（Sakamoto の式と同じ起点）。 -/
theorem first_day_monday : (⟨1, 1, 1⟩ : Date).weekday = 1 := by decide

/-- 次の日の曜日は 1 つ先（月の中・月の変わり目・年の変わり目）。 -/
theorem weekday_next (y m d : Nat) (hm : 1 ≤ m) (hy : 1 ≤ y) :
    (⟨y, m, d + 1⟩ : Date).weekday = ((⟨y, m, d⟩ : Date).weekday + 1) % 7 ∧
    (⟨y, m + 1, 1⟩ : Date).weekday = ((⟨y, m, days y m⟩ : Date).weekday + 1) % 7 ∧
    (⟨y + 1, 1, 1⟩ : Date).weekday = ((⟨y, 12, 31⟩ : Date).weekday + 1) % 7 := by
  simp only [Date.weekday, ordinal_next_day, ordinal_next_month y m hm, ordinal_next_year y hy]
  omega

/-! ### 升目 -/

def rows (l : List (Option Nat)) (k : Nat) : List (List (Option Nat)) := (List.range k).map (fun w => (l.drop (w * 7)).take 7)

theorem rows_flatten (l : List (Option Nat)) (k : Nat) : (rows l k).flatten = l.take (k * 7) := by
  induction k with
  | zero => simp [rows]
  | succ k ih =>
    simp only [rows, List.range_succ, List.map_append, List.map_cons, List.map_nil, List.flatten_append,
      List.flatten_cons, List.flatten_nil, List.append_nil] at *
    rw [ih, Nat.succ_mul, List.take_add]

/-- 升目を週の順に並べ直すと、空けた升・1 日〜月末・埋めの升そのもの（どの日も 1 回ずつ、順に並ぶ）。どの週も 7 つ。 -/
theorem weeks_cells (ws y m : Nat) :
    let blanks := ((⟨y, m, 1⟩ : Date).weekday + 7 - ws) % 7
    let cells : List (Option Nat) := List.replicate blanks none ++ (List.range (days y m)).map (fun i => some (i + 1))
    let cells := cells ++ List.replicate ((7 - cells.length % 7) % 7) none
    (weeks ws y m).flatten = cells ∧ (∀ w ∈ weeks ws y m, w.length = 7) ∧ blanks < 7 := by
  intro blanks cells0 cells
  have hlen : cells.length % 7 = 0 := by
    simp only [cells, List.length_append, List.length_replicate]; omega
  refine ⟨?_, ?_, Nat.mod_lt _ (by decide)⟩
  · have := rows_flatten cells (cells.length / 7)
    unfold rows at this
    show ((List.range (cells.length / 7)).map (fun w => (cells.drop (w * 7)).take 7)).flatten = cells
    rw [this, Nat.div_mul_cancel (Nat.dvd_of_mod_eq_zero hlen), List.take_length]
  · intro w hw
    show w.length = 7
    have hw' : w ∈ (List.range (cells.length / 7)).map (fun w => (cells.drop (w * 7)).take 7) := hw
    rw [List.mem_map] at hw'
    obtain ⟨i, hi, rfl⟩ := hw'
    rw [List.mem_range] at hi
    simp only [List.length_take, List.length_drop]
    omega

/-! ### 月を送る -/

theorem ofIndex_index (i : Int) (m : Month) (h : Month.ofIndex i = some m) : m.index = i := by
  unfold Month.ofIndex at h
  split at h
  · cases h
  · cases h
    unfold Month.index
    simp only
    omega

/-- 送った月を逆に送ると元の月に戻る（行き来で月がずれない）。 -/
theorem move_back (c : Calendar) (m n : Month) (delta : Int) (h : c.move m delta = some n)
    (hm : 12 ≤ m.index ∧ m.index ≤ 9999 * 12 + 11 ∧ c.firstMonth.index ≤ m.index ∧ m.index ≤ c.lastMonth.index)
    (hvalid : 1 ≤ m.month ∧ m.month ≤ 12) :
    c.move n (-delta) = some m := by
  unfold Calendar.move at h ⊢
  split at h
  · next n' hn =>
    split at h
    · cases h
    · cases h
      have hi := ofIndex_index _ _ hn
      rw [hi]
      have : Month.ofIndex (m.index + delta + -delta) = some m := by
        rw [show m.index + delta + -delta = m.index by omega]
        unfold Month.ofIndex
        rw [if_neg (by omega)]
        congr 1
        unfold Month.index
        obtain ⟨y, mo⟩ := m
        simp only at hvalid ⊢
        congr 1 <;> omega
      rw [this]
      simp only
      rw [if_neg (by omega)]
  · cases h

/-- 初めに出す月は、送れる月の中（`min` の月 ≤ `max` の月なら）。 -/
theorem opening_in_range (c : Calendar) (sel : Option Selection) (t : Option Date) (h : c.firstMonth.index ≤ c.lastMonth.index) :
    c.firstMonth.index ≤ (c.openingMonth sel t).index ∧ (c.openingMonth sel t).index ≤ c.lastMonth.index := by
  unfold Calendar.openingMonth
  dsimp only
  split
  · exact ⟨Int.le_refl _, h⟩
  · split
    · exact ⟨Int.le_refl _, h⟩
    · split
      · exact ⟨h, Int.le_refl _⟩
      · constructor <;> omega

end JsonUICalendarModel
