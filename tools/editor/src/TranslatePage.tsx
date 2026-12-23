// 親（店の管理画面）のナビの「翻訳」のページ（埋め込みの ?translate=open、#1689）。エディタ（キャンバス・ツールバー）を出さず、
// 翻訳の画面だけを 1 枚のページで出す。「公開へ」は公開の窓を開く。管理 API は親から受けたトークンで呼ぶ（embed-bridge.ts）。

import { useState, type ReactElement } from "react";
import { EMBED, hostingFetch, READY_TEXT, useTellParent } from "./embed-bridge.ts";
import { createHostingClient } from "./hosting-client.ts";
import { ReleaseDialog } from "./ReleaseDialog.tsx";
import { TranslateDialog } from "./TranslateDialog.tsx";

const client = createHostingClient(hostingFetch);

export function TranslatePage(): ReactElement {
  const [releasing, setReleasing] = useState(false);
  // 親は ready を受けてから知らせ（画面の組）を送る。このページは画面の組を使わないが、親の待ちを終わらせるために送る。
  useTellParent(EMBED, READY_TEXT);
  return (
    <>
      <TranslateDialog page client={client} hasUnsaved={false} onRelease={() => setReleasing(true)} onClose={() => {}} />
      {releasing && <ReleaseDialog client={client} hasUnsaved={false} focus={{ kind: "translation" }} onClose={() => setReleasing(false)} />}
    </>
  );
}
