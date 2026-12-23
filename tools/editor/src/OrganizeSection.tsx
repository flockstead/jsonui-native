// 右の欄（画面・店の共通のコンポーネントを選んだとき）のタグ・アーカイブと、左の欄のレイヤーの上のタグの絞り込み（#999・#1726）。
// 情報は organize-state.ts の Context、判定は organize.ts。前は左の欄の「整理」のタブにまとめていたが、どう使うかが分かりにくいので、
// ふだん触るレイヤーと右の欄に移した。

import { useState, type CSSProperties, type ReactElement } from "react";
import { useOrganizeContext } from "./organize-state.ts";
import { addTag, bulkArchivePatches, copyName, entryKey, MAX_TAGS_PER_ENTRY, normalizeTag, renameTagPatches, tagCounts, type MetaPatch, type OrganizeItem } from "./organize.ts";

const muted: CSSProperties = { color: "#888" };
const chip: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 2, padding: "1px 6px", borderRadius: 10, fontSize: 11, background: "#f0f0f0", color: "#333", border: "1px solid transparent" };
/** 今あるタグの補完（右の欄・左の欄の両方の欄から指す。作業画面に 1 つだけ置く）。 */
export const TAG_LIST_ID = "organize-tags";

/** 今あるタグの補完の候補。作業画面に 1 つだけ置く。 */
export function TagSuggestions(): ReactElement | null {
  const organize = useOrganizeContext();
  if (organize === null) return null;
  return (
    <datalist id={TAG_LIST_ID}>
      {tagCounts(organize.items).map(({ tag }) => (
        <option key={tag} value={tag} />
      ))}
    </datalist>
  );
}

/** 右の欄の「タグ・アーカイブ」。画面か、直している店の共通のコンポーネントの札。 */
export function OrganizeSection({ kind, name, takenNames }: { kind: OrganizeItem["kind"]; name: string; takenNames: ReadonlySet<string> }): ReactElement | null {
  const organize = useOrganizeContext();
  if (organize === null) return null;
  const item = organize.item(kind, name);
  return (
    <div style={{ padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 6 }}>
      <div style={{ fontWeight: 600 }}>{kind === "library" ? "このコンポーネントの集まりのタグ・アーカイブ" : "タグ・アーカイブ"}</div>
      <span style={{ ...muted, fontSize: 11 }}>
        {kind === "library" ? "店の共通のコンポーネントの集まり" : "画面"}を探しやすくする印です。お客さんの見るアプリは変わりません。{kind === "screen" && "付けたタグは、左のレイヤーの上で絞り込みに使えます。"}
      </span>
      {!organize.ready ? (
        <span style={{ ...muted, fontSize: 12 }}>{organize.problem ?? "読み込み中…"}</span>
      ) : (
        <>
          <Editor key={`${kind} ${name}`} item={item} warnings={() => organize.warnings(item)} onSave={(patch) => organize.save({ [entryKey({ kind, name })]: patch })} />
          {kind === "screen" && item.meta.archivedAt !== null && <CopyForm key={name} suggest={copyName(name, takenNames)} run={(to) => organize.duplicate(item, to)} />}
          {organize.problem && (
            <span role="alert" style={{ color: "#b00", fontSize: 12 }}>
              {organize.problem}
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** レイヤーの上の絞り込み：名前・タグで探す、タグを押して絞る。1 つのタグで絞っているときは、名前の変更とまとめてのアーカイブ。 */
export function LayerFilter({ query, tags, onQuery, onTags }: { query: string; tags: readonly string[]; onQuery(query: string): void; onTags(tags: string[]): void }): ReactElement | null {
  const organize = useOrganizeContext();
  if (organize === null || !organize.ready) return null;
  const counts = tagCounts(organize.items.filter((i) => i.kind === "screen"));
  const toggle = (tag: string) => onTags(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
  const only = tags.length === 1 ? tags[0] : undefined;
  return (
    <div style={{ display: "grid", gap: 6, marginBottom: 6, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <input type="search" aria-label="画面を名前・タグで探す" placeholder="画面を名前・タグで探す" value={query} onChange={(e) => onQuery(e.target.value)} />
      {counts.length > 0 ? (
        <div role="group" aria-label="タグで絞り込む（いくつも選ぶと全部を持つものだけ）" style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
          {counts.map(({ tag, count }) => {
            const on = tags.includes(tag);
            return (
              <button key={tag} type="button" aria-pressed={on} onClick={() => toggle(tag)} style={{ ...chip, cursor: "pointer", background: on ? "#0d99ff" : chip.background, color: on ? "#fff" : chip.color }}>
                {tag}
                <span style={{ opacity: 0.7 }}>{count}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <span style={{ ...muted, fontSize: 11 }}>画面を選ぶと、右の欄でタグ（例：セール・冬）を付けられます。付けたタグはここに並び、押すと絞り込めます。</span>
      )}
      {only !== undefined && <TagTools key={only} tag={only} onRenamed={(to) => onTags([to])} />}
    </div>
  );
}

/** 1 つのタグで絞っているとき：タグの名前を変える・付いている画面をまとめてアーカイブする・戻す。 */
function TagTools({ tag, onRenamed }: { tag: string; onRenamed(to: string): void }): ReactElement | null {
  const organize = useOrganizeContext();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string[] | null>(null);
  if (organize === null) return null;
  const tagged = organize.items.filter((item) => item.kind === "screen" && item.meta.tags.includes(tag));
  const live = tagged.filter((item) => item.meta.archivedAt === null);
  const archive = (force: boolean) => {
    const found = live.flatMap((item) => organize.warnings(item).map((text) => `${item.name}: ${text}`));
    if (!force && found.length > 0) return setConfirming(found);
    setConfirming(null);
    void organize.save(bulkArchivePatches(live, true)).then((ok) => ok && setNote(`${live.length} 件をアーカイブした`));
  };
  if (renaming !== null) {
    return (
      <form
        aria-label="タグの名前を変える"
        onSubmit={(event) => {
          event.preventDefault();
          const to = normalizeTag(renaming);
          if (to === null) return setNote("タグは 1〜40 文字で、改行などを含まない");
          void organize.save(renameTagPatches(organize.items, tag, to)).then((ok) => {
            if (!ok) return;
            setRenaming(null);
            setNote(null);
            onRenamed(to);
          });
        }}
        style={{ display: "grid", gap: 4, fontSize: 12 }}
      >
        <span>「{tag}」の付いたものを全部書き換えます。もうある名前にすると 1 つにまとまります。</span>
        <div style={{ display: "flex", gap: 4 }}>
          <input aria-label="新しいタグの名前" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} style={{ width: 120 }} />
          <button type="submit" disabled={renaming.trim() === "" || renaming.normalize("NFC").trim() === tag}>
            変える
          </button>
          <button type="button" onClick={() => (setRenaming(null), setNote(null))}>
            やめる
          </button>
        </div>
        {note && <span style={{ color: "#b00" }}>{note}</span>}
      </form>
    );
  }
  return (
    <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        <button type="button" onClick={() => (setRenaming(tag), setNote(null))} style={{ fontSize: 12 }}>
          タグの名前を変える
        </button>
        {live.length > 0 && (
          <button type="button" onClick={() => archive(false)} style={{ fontSize: 12 }}>
            「{tag}」の {live.length} 件をアーカイブ
          </button>
        )}
        {live.length < tagged.length && (
          <button type="button" onClick={() => void organize.save(bulkArchivePatches(tagged, false)).then((ok) => ok && setNote("アーカイブから戻した"))} style={{ fontSize: 12 }}>
            アーカイブから戻す
          </button>
        )}
      </div>
      {confirming !== null && (
        <div role="group" aria-label="アーカイブの確かめ" style={{ border: "1px solid #e8c48a", background: "#fff8eb", borderRadius: 6, padding: 8, display: "grid", gap: 6 }}>
          {confirming.map((text) => (
            <span key={text} role="alert">
              {text}
            </span>
          ))}
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => archive(true)}>
              それでもアーカイブする
            </button>
            <button type="button" onClick={() => setConfirming(null)}>
              やめる
            </button>
          </div>
        </div>
      )}
      {note && <span style={{ color: "#555" }}>{note}</span>}
    </div>
  );
}

/** レイヤーの画面の行に出すタグ。 */
export function TagChips({ tags }: { tags: readonly string[] }): ReactElement | null {
  if (tags.length === 0) return null;
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 2 }}>
      {tags.map((tag) => (
        <span key={tag} style={{ ...chip, padding: "0 5px", fontSize: 10 }}>
          {tag}
        </span>
      ))}
    </span>
  );
}

function Editor({ item, warnings, onSave }: { item: OrganizeItem; warnings(): string[]; onSave(patch: MetaPatch): Promise<boolean> }): ReactElement {
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  // 断られたら日時の欄を今の値に戻す（欄は打った値を持つので、作り直す）。
  const [resets, setResets] = useState(0);
  const run = async (patch: MetaPatch) => {
    setBusy(true);
    if (!(await onSave(patch))) setResets((n) => n + 1);
    setBusy(false);
  };
  const add = () => {
    const tag = normalizeTag(draft);
    if (tag === null) {
      setNote("タグは 1〜40 文字で、改行などを含まない");
      return;
    }
    const next = addTag(item.meta.tags, tag);
    if (next === null) {
      setNote(`タグは ${MAX_TAGS_PER_ENTRY} 個まで`);
      return;
    }
    setNote(null);
    setDraft("");
    void run({ tags: next });
  };
  const archived = item.meta.archivedAt !== null;
  const archive = () => {
    const found = warnings();
    if (found.length > 0) setConfirming(found);
    else void run({ archived: true });
  };
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div role="group" aria-label="タグ" style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
        <span style={{ ...muted, fontSize: 12 }}>タグ</span>
        {item.meta.tags.map((tag) => (
          <span key={tag} style={chip}>
            {tag}
            <button type="button" aria-label={`タグ ${tag} を外す`} disabled={busy} onClick={() => void run({ tags: item.meta.tags.filter((t) => t !== tag) })} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", color: "#666" }}>
              ×
            </button>
          </span>
        ))}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
          style={{ display: "inline-flex", gap: 4 }}
        >
          <input aria-label="タグを付ける" list={TAG_LIST_ID} placeholder="例：セール" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ width: 110 }} />
          <button type="submit" disabled={busy || draft.trim() === ""}>
            タグを付ける
          </button>
        </form>
      </div>
      {note && <span style={{ color: "#b00", fontSize: 12 }}>{note}</span>}
      {archived ? (
        <button type="button" disabled={busy} onClick={() => void run({ archived: false })} style={{ justifySelf: "start" }}>
          アーカイブから戻す
        </button>
      ) : confirming === null ? (
        <div style={{ display: "grid", gap: 2, justifyItems: "start" }}>
          <button type="button" disabled={busy} onClick={archive}>
            アーカイブする
          </button>
          <span style={{ ...muted, fontSize: 11 }}>{item.kind === "library" ? "使い終わったコンポーネントの印にします。消えず、画面からも外れません。" : "使い終わった画面をしまいます。消えずに、キャンバスとレイヤーに出なくなるだけです。"}</span>
        </div>
      ) : (
        <div role="group" aria-label="アーカイブの確かめ" style={{ border: "1px solid #e8c48a", background: "#fff8eb", borderRadius: 6, padding: 8, display: "grid", gap: 6 }}>
          {confirming.map((text) => (
            <span key={text} role="alert" style={{ fontSize: 12 }}>
              {text}
            </span>
          ))}
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" disabled={busy} onClick={() => (setConfirming(null), void run({ archived: true }))}>
              それでもアーカイブする
            </button>
            <button type="button" onClick={() => setConfirming(null)}>
              やめる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** アーカイブした画面を、別の名前で写して使い回す。 */
function CopyForm({ suggest, run }: { suggest: string; run(name: string): Promise<string | null> }): ReactElement {
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (name === null) {
    return (
      <button type="button" onClick={() => setName(suggest)} style={{ justifySelf: "start" }}>
        複製して使う
      </button>
    );
  }
  return (
    <form
      aria-label="複製して使う"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void run(name.trim()).then((issue) => {
          setBusy(false);
          setProblem(issue);
          if (issue === null) setName(null);
        });
      }}
      style={{ display: "grid", gap: 4 }}
    >
      <input aria-label="複製する画面の名前" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      <div style={{ display: "flex", gap: 4 }}>
        <button type="submit" disabled={busy || name.trim() === ""}>
          {busy ? "複製中…" : "複製する"}
        </button>
        <button type="button" disabled={busy} onClick={() => (setName(null), setProblem(null))}>
          やめる
        </button>
      </div>
      <span style={{ ...muted, fontSize: 11 }}>中身とタグを写します。新しい画面は下書きです（アプリに出すのは「まとめて公開」で）。</span>
      {problem && <span style={{ color: "#b00", fontSize: 12 }}>{problem}</span>}
    </form>
  );
}
