// 部品を置いたときのままの文字（自分で書いた文字ではないもの）の見分け。React に触れない。

import type { Json } from "./json.ts";

/** そのまま出しても通じない、はじめの文字（「すべて見る」「続ける」のように通じるものは入れない。tree.ts・templates.ts の文字と合わせる）。 */
const PLACEHOLDERS: ReadonlySet<string> = new Set(["テキスト", "ボタン", "スイッチの名前", "見出し", "説明の文", "すべての中身", "新着の中身", "人気の中身", "ここに答えを書きます。", "WELCOME10"]);
const NUMBERED = /^(?:項目|選択肢) \d+$/;

/** 置いたときのままの文字か。 */
export const isPlaceholderText = (text: string): boolean => PLACEHOLDERS.has(text.trim()) || NUMBERED.test(text.trim());

/** 値が、置いたときのままの文字か。 */
export const isPlaceholder = (value: Json | undefined): value is string => typeof value === "string" && isPlaceholderText(value);
