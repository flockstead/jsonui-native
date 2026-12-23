// 画面を選んだときの右パネルの「テスト」。画面のユニットテスト（docs/spec/screen-tests.md）を書いて、その場で回す（#1067）。
// 回すのは両実装と同じ判定の TS の実行器（screen-test.ts）で、結果は jsonui-test.jar と同じになる。
// 配信につないでいれば、書いたテストは配信（D1）の札 `_tests.<画面名>` に、少し待って自動で保存する（#1159。画面と同じく
// If-Match で、ほかの人の保存を上書きしない）。まとめて公開（リリース）で画面と一緒に公開・戻す。つないでいなければ、
// このブラウザに画面ごとに残す。つないでいても、送るまでの控えをこのブラウザに書く（閉じる・別の画面に移る・送れないときに
// 消さない。次に開いたとき、配信と違う控えがあれば控えを出して送る。前にこのブラウザに残したテストもこれで配信へ移る）。
// どちらでも jar が読むファイルの形で写せる（リポジトリに置いて CI で回す）。

import { useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { useLoad } from "./load.ts";
import { createHostingClient } from "./hosting-client.ts";
import { hostingFetch } from "./embed-bridge.ts";
import type { Json } from "./json.ts";
import { ComponentLibraryContext } from "./ScreenPreview.tsx";
import { describeResult, readTests, runTests, testFile, testFileValue, testsText } from "./screen-test-source.ts";
import { useBeforeUnload } from "./window-events.ts";

const client = createHostingClient(hostingFetch);
/** 打つのが止まってから保存するまでの時間（画面・テーマと同じ）。 */
const SAVE_DELAY_MS = 600;

const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 1fr)" };
const muted: CSSProperties = { color: "#888", fontSize: 12 };
const editor: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  fieldSizing: "content",
  minBlockSize: "6lh",
  maxBlockSize: "24lh",
  font: "12px ui-monospace, SFMono-Regular, Menlo, monospace",
} as CSSProperties;

const STORAGE_PREFIX = "jsonui-editor.screen-tests.";

const EXAMPLE = `[
  {
    "name": "押すと数が増える",
    "steps": [
      { "tap": "plus" },
      { "expect": { "state": { "qty": 2 } } }
    ]
  }
]`;

function stored(screen: string): string {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + screen) ?? "";
  } catch {
    return "";
  }
}

function store(screen: string, text: string): void {
  try {
    if (text.trim() === "") window.localStorage.removeItem(STORAGE_PREFIX + screen);
    else window.localStorage.setItem(STORAGE_PREFIX + screen, text);
  } catch {
    // 残せなくても、書いている間は回せる。
  }
}

type Outcome = { kind: "error"; message: string } | { kind: "results"; items: ReturnType<typeof describeResult>[] };

/**
 * 配信の上のテストの様子。`local` はつないでいない（このブラウザに残す）、`absent` はまだ無い、`saved` は保存済み
 * （`text` は保存した中身を欄に書く形にしたもの、`hash` は保存した下書き）、`conflict` はほかで保存された、`failed` は読めない。
 */
type Remote =
  | { kind: "local" }
  | { kind: "loading" }
  | { kind: "absent" }
  | { kind: "saved"; hash: string; text: string }
  | { kind: "conflict" }
  | { kind: "failed"; message: string };

/** 欄の中身を保存する本文（読めなければ null）。 */
function fileOf(screen: string, text: string): Json | null {
  const read = readTests(text);
  return read.ok ? testFileValue(screen, read.value) : null;
}

export function ScreenTestPanel({ screen, document, hosted }: { screen: string; document: Json; hosted: boolean }): ReactElement {
  const id = useId();
  const library = useContext(ComponentLibraryContext);
  const [text, setText] = useState(() => (hosted ? "" : stored(screen)));
  const [remote, setRemote] = useState<Remote>(hosted ? { kind: "loading" } : { kind: "local" });
  const [saving, setSaving] = useState<string | null>(null);
  /** 保存できなかった中身と理由（同じ中身は送り直さない。変えたらもう一度送る）。 */
  const [saveError, setSaveError] = useState<{ text: string; message: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [copied, setCopied] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 欄が消えたら「コピーしました」を消す時計を止める（片づけだけの effect。#1730）。
  useEffect(() => () => clearTimeout(timer.current), []);

  // 配信からテストを読む（画面ごと。読み込み直すときも）。
  useLoad((signal) => {
    if (!hosted) {
      setRemote({ kind: "local" });
      return;
    }
    setRemote({ kind: "loading" });
    void client.getScreenTests(screen).then((got) => {
      if (signal.aborted) return;
      setSaveError(null);
      if (got.ok) {
        const loaded = testsText(got.value.draft);
        if (loaded === null || got.value.draftHash === null) {
          setText(stored(screen));
          return setRemote({ kind: "failed", message: "配信のテストの形が違う" });
        }
        const buffer = stored(screen);
        setText(buffer !== "" ? buffer : loaded);
        setRemote({ kind: "saved", hash: got.value.draftHash, text: loaded });
      } else if (got.status === 404) {
        // まだ無い。このブラウザに残したテストがあれば、それを配信へ移す（下の自動保存が送る）。
        setText(stored(screen));
        setRemote({ kind: "absent" });
      } else {
        setText(stored(screen));
        setRemote({ kind: "failed", message: got.message });
      }
    });
  }, [screen, hosted, reload]);

  // 打つのが止まったら、読めるテストだけを保存する。保存の最中に変えた分は、保存が終わってから送る。
  const save = useRef<(() => Promise<void>) | null>(null);
  save.current = async () => {
    if (saving !== null || (remote.kind !== "absent" && remote.kind !== "saved")) return;
    const base = remote.kind === "saved" ? remote : null;
    if (base !== null ? text === base.text : text.trim() === "") return;
    if (saveError?.text === text) return;
    const file = fileOf(screen, text);
    if (file === null) return;
    setSaving(text);
    const result = await client.saveScreenTests(screen, file, base?.hash);
    setSaving(null);
    if (result.ok) {
      setSaveError(null);
      setRemote({ kind: "saved", hash: result.value.draftHash, text });
      // 控えは、送った中身と同じときだけ消す（送っている間に打った分は残す）。
      if (stored(screen) === text) store(screen, "");
    } else if (result.status === 412) {
      setRemote({ kind: "conflict" });
    } else {
      setSaveError({ text, message: result.message });
    }
  };
  // 打ち終えて少し待ってから送る。待つ時計は外の仕組みなので effect のままにする（#1730）：打つたびに時計を掛け直し、欄が消えたら止める。
  useEffect(() => {
    if (remote.kind !== "absent" && remote.kind !== "saved") return;
    const pending = setTimeout(() => void save.current?.(), SAVE_DELAY_MS);
    return () => clearTimeout(pending);
  }, [text, remote, saving, saveError]);
  // 別の画面に移る（欄が消える）ときは、待たずに送る（送れなくても控えが残り、次に開いたときに出す）。
  useEffect(() => () => void save.current?.(), []);
  // 送っていないテストがあるうちにページを閉じようとしたら止める（画面の自動保存と同じ）。
  const unsent = (remote.kind === "saved" && text !== remote.text) || (remote.kind === "absent" && text.trim() !== "");
  useBeforeUnload(() => true, unsent);

  const run = async () => {
    const read = readTests(text);
    if (!read.ok) return setOutcome({ kind: "error", message: read.error });
    if (read.value.length === 0) return setOutcome({ kind: "error", message: "テストがまだ無い" });
    const ran = await runTests(document, read.value, { components: library });
    setOutcome(ran.ok ? { kind: "results", items: ran.value.map(describeResult) } : { kind: "error", message: ran.error });
  };

  const copy = async () => {
    const read = readTests(text);
    if (!read.ok) return setOutcome({ kind: "error", message: read.error });
    clearTimeout(timer.current);
    setCopied("");
    try {
      await navigator.clipboard.writeText(testFile(screen, read.value));
      setCopied("写した");
    } catch {
      setCopied("写せなかった");
    }
    timer.current = setTimeout(() => setCopied(""), 2000);
  };

  const passed = outcome?.kind === "results" ? outcome.items.filter((r) => r.passed).length : 0;
  return (
    <div style={section}>
      <b>テスト</b>
      <span style={muted}>
        ノードを id で指して、押す・入れる・確かめるを書く（書き方は docs/spec/screen-tests.md）。結果は jsonui-test.jar と同じ。
        {remote.kind === "local" || remote.kind === "failed" ? "テストはこのブラウザに画面ごとに残る。" : "テストは配信に保存し、まとめて公開で画面と一緒に公開する。"}
      </span>
      <SaveState remote={remote} dirty={unsent} readable={fileOf(screen, text) !== null} saving={saving !== null} error={saveError?.text === text ? saveError.message : null} onReload={() => {
          store(screen, "");
          setReload((n) => n + 1);
        }} />
      <label htmlFor={`${id}-tests`} style={muted}>
        テスト（JSON の配列）
      </label>
      <textarea
        id={`${id}-tests`}
        value={text}
        placeholder={EXAMPLE}
        spellCheck={false}
        disabled={remote.kind === "loading"}
        onChange={(event) => {
          setText(event.target.value);
          store(screen, event.target.value);
        }}
        style={editor}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" onClick={() => void run()}>
          回す
        </button>
        <button type="button" onClick={() => void copy()} aria-label="jsonui-test.jar が読むファイルの形で写す">
          ファイルの形で写す
        </button>
        <span role="status" style={muted}>
          {copied}
        </span>
      </div>
      {outcome?.kind === "error" && <span style={{ color: "#b3261e" }}>{outcome.message}</span>}
      {outcome?.kind === "results" && (
        <div role="status" style={{ display: "grid", gap: 4 }}>
          <span style={{ color: passed === outcome.items.length ? "#1b7f3a" : "#b3261e" }}>
            {outcome.items.length} 件中 {passed} 件通った
          </span>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
            {outcome.items.map((r, i) => (
              <li key={i} style={{ color: r.passed ? "#1b7f3a" : "#b3261e" }}>
                {r.passed ? "✓" : "✗"} {r.title}
                {r.lines.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 16, color: "#555" }}>
                    {r.lines.map((line, j) => (
                      <li key={j}>{line}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 配信への保存の様子（1 行）。 */
function SaveState({ remote, dirty, readable, saving, error, onReload }: { remote: Remote; dirty: boolean; readable: boolean; saving: boolean; error: string | null; onReload(): void }): ReactElement | null {
  if (remote.kind === "local") return null;
  const warn = { color: "#b3261e", fontSize: 12 };
  if (remote.kind === "loading") return <span style={muted}>配信からテストを読んでいます…</span>;
  if (remote.kind === "failed") return <span style={warn}>配信のテストを読めない（{remote.message}）。このブラウザに残す。</span>;
  if (remote.kind === "conflict") {
    return (
      <span style={warn}>
        ほかで保存されたので保存を止めた。{" "}
        <button type="button" onClick={onReload}>
          読み込み直す
        </button>
        （ここで書いた分は消える）
      </span>
    );
  }
  if (saving) return <span style={muted}>保存中…</span>;
  if (error !== null) return <span style={warn}>保存できない（{error}）。直すともう一度送る。</span>;
  if (dirty && !readable) return <span style={warn}>JSON が読めないので保存していない</span>;
  if (dirty) return <span style={muted}>保存待ち</span>;
  return <span style={muted}>{remote.kind === "absent" ? "まだテストは無い" : "配信に保存済み"}</span>;
}
