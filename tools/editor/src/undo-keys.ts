// 入力欄にいるときの ⌘Z・⇧⌘Z を、欄（ブラウザの取り消し）に任せるか、エディタの取り消しにするかを決める。React に触らない。
//
// 決まり:
// - 文字を打たない欄（選ぶ欄・色・チェック・つまみ・日時）は、ブラウザに取り消しが無いので、いつもエディタの取り消し。
// - 文字を打つ欄は、その欄で打った文字があるうちはブラウザの取り消し（打った順に戻る）。打っていない・Enter で決めた・
//   打つ前の文字まで戻った後は、エディタの取り消し（欄に入ったままでも、前の変更を戻せるように）。

/** 欄の要るところだけ（Node のテストでも作れるように）。 */
export interface UndoField {
  readonly tagName: string;
  readonly type?: string;
  readonly value?: string;
  readonly isContentEditable?: boolean;
}

/** 文字を打つ INPUT の種類（ほかの種類はブラウザの取り消しが効かない）。 */
const TEXT_INPUTS: ReadonlySet<string> = new Set(["text", "search", "url", "tel", "email", "password", "number"]);

/** ブラウザの取り消しが効く、文字を打つ欄か。 */
export function hasOwnUndo(field: UndoField): boolean {
  if (field.isContentEditable === true || field.tagName === "TEXTAREA") return true;
  return field.tagName === "INPUT" && TEXT_INPUTS.has(field.type ?? "text");
}

/** 文字の欄で「打った文字がまだあるか」を覚える。欄が文字を変える直前・欄を出た・Enter で決めたときに知らせる。 */
export class TypedField {
  private started: { field: UndoField; value: string } | null = null;

  /** 欄の文字が変わる直前（beforeinput）。その欄で初めてなら、打つ前の文字を覚える。 */
  beforeInput(field: UndoField): void {
    if (!hasOwnUndo(field) || this.started?.field === field) return;
    this.started = { field, value: field.value ?? "" };
  }

  /** 欄を出た・Enter で決めた・エディタの取り消しで値が変わる。次に打つところから数え直す。 */
  settle(): void {
    this.started = null;
  }

  /** この欄での ⌘Z をブラウザに任せるか。false ならエディタの取り消しをする。 */
  keepsUndo(field: UndoField): boolean {
    if (!hasOwnUndo(field)) return false;
    // contenteditable は value が無く、打つ前に戻ったかを見分けられないので、いつも任せる。
    if (field.isContentEditable === true) return true;
    return this.started?.field === field && this.started.value !== (field.value ?? "");
  }
}
