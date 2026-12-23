/-
  式の値（仕様 5 節）。JSON の値と同じ 6 種類。
  文字列は Lean の `String`（Unicode のスカラー値＝コードポイントの並び）で持つ。
  数値は IEEE 754 の倍精度（`Float`）。
-/
namespace JsonUIModel

inductive Value where
  | null
  | bool (b : Bool)
  | num (x : Float)
  | str (s : String)
  | arr (xs : List Value)
  | obj (kvs : List (String × Value))
  deriving Inhabited

namespace Num

/-- IEEE 754 の NaN か（指数が全部 1 で仮数が 0 でない）。ビットで書く（証明で扱えるように）。 -/
def isNaN (x : Float) : Bool :=
  let b := x.toBits
  (b &&& 0x7FF0000000000000) == 0x7FF0000000000000 && (b &&& 0x000FFFFFFFFFFFFF) != 0

/-- 0 か -0 か。 -/
def isZero (x : Float) : Bool := (x.toBits &&& 0x7FFFFFFFFFFFFFFF) == 0

/--
  数値の `==`（仕様 5.3「数値は整数・小数を区別しない」）。IEEE 754 の等しさをビットで書いたもの：
  NaN はどれとも等しくなく、0 と -0 は等しく、ほかはビットが同じときだけ等しい。
-/
def eq (x y : Float) : Bool :=
  !isNaN x && !isNaN y && (x.toBits == y.toBits || (isZero x && isZero y))

def isFinite (x : Float) : Bool := x.isFinite

/-- C の `fmod`（割られる数の符号。仕様 5.3 の `%`）。Lean の `Float` には無いので C の関数を呼ぶ。 -/
@[extern "fmod"] opaque fmod : Float → Float → Float

/-- 整数の値か（有限で、小数部が無い）。 -/
def isInteger (x : Float) : Bool := x.isFinite && x.floor == x

end Num

/-- UTF-16 のコード単位の並び（仕様 5.3 の `<` は UTF-16 のコード単位の順）。 -/
def utf16 (s : String) : List Nat :=
  s.toList.flatMap fun c =>
    let n := c.toNat
    if n < 0x10000 then [n]
    else
      let m := n - 0x10000
      [0xD800 + m / 0x400, 0xDC00 + m % 0x400]

/-- コード単位の並びの辞書式の `<`。 -/
def lexLt : List Nat → List Nat → Bool
  | [], [] => false
  | [], _ :: _ => true
  | _ :: _, [] => false
  | a :: as, b :: bs => if a < b then true else if b < a then false else lexLt as bs

mutual
/-- 式の `==`（仕様 5.3）。型が違えば等しくない。配列・オブジェクトは中身で比べる。文字列は正規化しない。 -/
def Value.eq : Value → Value → Bool
  | .null, .null => true
  | .bool a, .bool b => a == b
  | .num a, .num b => Num.eq a b
  | .str a, .str b => a == b
  | .arr xs, .arr ys => Value.eqList xs ys
  | .obj xs, .obj ys => xs.length == ys.length && Value.eqFields xs ys
  | _, _ => false

def Value.eqList : List Value → List Value → Bool
  | [], [] => true
  | a :: as, b :: bs => a.eq b && Value.eqList as bs
  | _, _ => false

/-- 左のどのキーも右にあり、値が等しい（キーは重ならない前提。数が同じなのは呼ぶ側で見る）。 -/
def Value.eqFields : List (String × Value) → List (String × Value) → Bool
  | [], _ => true
  | (k, v) :: rest, ys =>
    (match ys.find? (fun p => p.1 == k) with
     | some (_, w) => v.eq w
     | none => false) && Value.eqFields rest ys
end

/-- 真偽（仕様 5.3）：`null` と `false` だけが偽。 -/
def Value.truthy : Value → Bool
  | .null => false
  | .bool b => b
  | _ => true

def Value.isNull : Value → Bool
  | .null => true
  | _ => false

end JsonUIModel
