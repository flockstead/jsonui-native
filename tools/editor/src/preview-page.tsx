// 画面ドキュメントをキャンバスと同じ見本の描画（ScreenPreview）で 1 枚に描くページ（#1262）。MCP サーバ（tools/mcp）が
// Chromium で開いて絵を撮る。`pnpm run build:preview` で dist-preview/preview.js（1 つのスクリプト）にまとめる。
// 描くのは window.renderSduiNative を呼んだときだけで、外へは何も送らない（画像の読み込みは開く側が止める・通す）。

import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { FRAME_HEIGHT, FRAME_WIDTH } from "./board.ts";
import { isObject, type JsonObject } from "./json.ts";
import { ComponentLibraryContext, PictureContext, ScreenPreview } from "./ScreenPreview.tsx";
import { themeColors, type Scheme } from "./theme.ts";
import type { PreviewRequest } from "./preview-api.ts";

let root: Root | null = null;

function render(request: PreviewRequest): void {
  const container = document.getElementById("root");
  if (container === null) return;
  container.style.width = `${FRAME_WIDTH}px`;
  container.style.height = `${request.height ?? FRAME_HEIGHT}px`;
  container.style.overflow = "hidden";
  const scheme = request.scheme ?? "light";
  const given = request.componentLibrary;
  const library: JsonObject = isObject(given) && isObject(given.components) ? given.components : {};
  root ??= createRoot(container);
  // 呼んだ側がすぐ撮れるよう、描き終えてから戻る。
  flushSync(() => {
    root?.render(
      <PictureContext.Provider value={true}>
        <ComponentLibraryContext.Provider value={library}>
          <ScreenPreview document={request.document} platform={request.platform ?? "ios"} canvas={{ scheme, colors: themeColors(request.theme ?? null, scheme) }} env={request.env ?? null} />
        </ComponentLibraryContext.Provider>
      </PictureContext.Provider>,
    );
  });
}

window.renderSduiNative = render;
