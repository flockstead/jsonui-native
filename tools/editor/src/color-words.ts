// テーマの色の名前（bg・ink など、店や開発する人が付けた英語の名前）に、運営の人が分かる役目の呼び名を添える。React に触れない。

/** よく使う色の名前と、その役目の呼び名。 */
const WORDS: Readonly<Record<string, string>> = {
  bg: "背景",
  background: "背景",
  surface: "カードなどの地",
  card: "カードの地",
  ink: "文字",
  text: "文字",
  onInk: "濃い地の上の文字",
  onPrimary: "メインの色の上の文字",
  onAccent: "強調の色の上の文字",
  sub: "控えめな文字",
  muted: "控えめな文字",
  line: "区切りの線",
  border: "枠の線",
  divider: "区切りの線",
  primary: "メインの色",
  secondary: "サブの色",
  accent: "強調の色",
  brand: "店の色",
  sale: "セールの色",
  price: "値段の色",
  ok: "できた・成功の色",
  success: "できた・成功の色",
  warning: "注意の色",
  danger: "危ない・エラーの色",
  error: "エラーの色",
  link: "リンクの色",
  night: "夜の色",
  snow: "雪の色",
};

/** 色の名前の役目の呼び名（知らない名前は null）。 */
export function colorWord(name: string): string | null {
  return Object.hasOwn(WORDS, name) ? (WORDS[name] as string) : null;
}

/** 色を選ぶ所に出す名前（「背景（bg）」。知らない名前はそのまま）。 */
export function colorLabel(name: string): string {
  const word = colorWord(name);
  return word === null ? name : `${word}（${name}）`;
}
