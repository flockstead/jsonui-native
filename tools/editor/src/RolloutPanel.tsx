// 公開の欄の「試す版」（段階的な公開。tools/hosting の README の「段階的な公開」）。保存済みの下書きを、条件に合う一部の端末にだけ配信し、
// 全員に広げる・条件を変える・止める。判定と文言は rollout-form.ts、通信は hosting-client.ts。

import { useState, type FormEvent, type ReactElement } from "react";
import { ROLLOUT_PLATFORMS, type HostingClient, type HostingRollout, type RolloutPlatform } from "./hosting-client.ts";
import { APP_VERSION_PATTERN, describeRollout, PLATFORM_LABELS, readRolloutForm, rolloutFormValues, type RolloutFormValues } from "./rollout-form.ts";

type Run = (label: string, action: () => Promise<{ ok: true } | { ok: false; message: string }>) => Promise<void>;

/**
 * `rollout` は今の試す版、`published` は公開中の版、`savedHash` は保存済みの下書き。公開中の版が無い画面では出さない
 * （試す版は、公開中の版と比べて一部に出すもの）。操作は親の `run`（実行中の表示と取り直し）で回す。
 */
export function RolloutPanel(props: {
  client: HostingClient;
  screen: string;
  rollout: HostingRollout | null;
  published: string | null;
  savedHash: string | null;
  busy: boolean;
  run: Run;
}): ReactElement | null {
  const { client, screen, rollout, published, savedHash, busy, run } = props;
  const [editing, setEditing] = useState<RolloutFormValues | null>(null);
  if (published === null) return null;
  const short = (hash: string) => hash.slice(0, 8);
  // 新しく試せるのは、公開中と違う保存済みの下書き。試している間は、その版の条件を変える。
  const target = rollout?.hash ?? (savedHash !== null && savedHash !== published ? savedHash : null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editing === null || target === null) return;
    const read = readRolloutForm(editing);
    if (!read.ok) return;
    setEditing(null);
    void run(rollout === null ? "試す版の配信" : "条件の変更", () => client.setRollout(screen, target, read.rule));
  };
  const togglePlatform = (platform: RolloutPlatform, on: boolean) =>
    setEditing((values) =>
      values === null ? null : { ...values, platforms: on ? [...values.platforms, platform] : values.platforms.filter((p) => p !== platform) },
    );

  return (
    <div style={{ display: "grid", gap: 6 }}>
      {rollout !== null ? (
        <span style={{ color: "#555" }}>
          試す版 {short(rollout.hash)}：{describeRollout(rollout)}
          {savedHash !== null && savedHash !== rollout.hash && savedHash !== published ? "（下書きはその後変わっている）" : ""}
        </span>
      ) : null}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {rollout !== null && (
          <>
            <button type="button" disabled={busy} onClick={() => void run("全員への公開", () => client.publish(screen, rollout.hash))}>
              試す版を全員に広げる
            </button>
            <button type="button" disabled={busy || editing !== null} onClick={() => setEditing(rolloutFormValues(rollout))}>
              条件を変える
            </button>
            <button type="button" disabled={busy} onClick={() => void run("試す版の停止", () => client.stopRollout(screen))}>
              止める
            </button>
          </>
        )}
        {rollout === null && (
          <button
            type="button"
            disabled={busy || target === null || editing !== null}
            title={target === null ? "公開中と違う下書きを保存すると試せる" : undefined}
            onClick={() => setEditing(rolloutFormValues(null))}
          >
            下書きを一部に試す…
          </button>
        )}
      </div>
      {editing !== null && target !== null && (
        <form className="rollout-form" onSubmit={submit} style={{ display: "grid", gap: 6, padding: 8, border: "1px solid #ddd", borderRadius: 6 }}>
          <span style={{ color: "#555" }}>{short(target)} を、条件に合う端末にだけ配信する（ほかの端末には公開中の版）</span>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            割合
            <input
              type="number"
              required
              min={1}
              max={100}
              step={1}
              inputMode="numeric"
              value={editing.percent}
              onChange={(event) => setEditing({ ...editing, percent: event.target.value })}
              style={{ width: 72 }}
            />
            %
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            アプリの版
            <input
              type="text"
              pattern={APP_VERSION_PATTERN}
              placeholder="例 2.0（空なら全部）"
              value={editing.minAppVersion}
              onChange={(event) => setEditing({ ...editing, minAppVersion: event.target.value })}
              style={{ width: 120, minWidth: 0 }}
            />
            以上
          </label>
          <fieldset style={{ display: "flex", gap: 10, border: "none", margin: 0, padding: 0 }}>
            <legend style={{ padding: 0, marginBottom: 4 }}>OS</legend>
            {ROLLOUT_PLATFORMS.map((platform) => (
              <label key={platform} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <input type="checkbox" checked={editing.platforms.includes(platform)} onChange={(event) => togglePlatform(platform, event.target.checked)} />
                {PLATFORM_LABELS[platform]}
              </label>
            ))}
          </fieldset>
          <span style={{ color: "#777" }}>
            割り振りはアプリが送る ID で決まり、同じ端末はいつも同じ側になります。版・OS を送らないアプリには、条件を付けた試す版は届きません。
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="submit" disabled={busy || !readRolloutForm(editing).ok}>
              {rollout === null ? "配信する" : "条件を変える"}
            </button>
            <button type="button" onClick={() => setEditing(null)}>
              やめる
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
