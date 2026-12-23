// 見本の描画のページ（preview-page.tsx）が window に出す口の型。ページを開いて絵を撮る側（tools/mcp の picture.ts）と同じ型を使う。
// React に触らない（型だけ）。

import type { Json } from "./json.ts";
import type { Platform } from "./preview-style.ts";
import type { Scheme } from "./theme.ts";

/** 描く条件。theme は骨格のテーマ（`colors` などを持つ。仕様 15 節）、componentLibrary は部品の束（`{ components }`）。 */
export interface PreviewRequest {
  document: Json;
  platform?: Platform;
  scheme?: Scheme;
  theme?: Json | null;
  componentLibrary?: Json | null;
  /** 式の `env` に入れる値（`env.now`・`env.route` など）。 */
  env?: Json | null;
  /** 枠の高さ（既定は 844。長い画面は開く側が中のスクロールを送って撮る）。 */
  height?: number;
}

declare global {
  interface Window {
    /** 描画のページを読み込んだ後だけある。描き終えてから戻る。 */
    renderSduiNative?: (request: PreviewRequest) => void;
  }
}
