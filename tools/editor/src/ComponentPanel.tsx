// 右の詳細の、画面の部品（仕様 1.6 節の components）の欄。
// - 部品の使い方を選んだとき: 部品の名前と、使う側が渡す引数（args）の欄。中身は部品の定義を直す（使う所すべてに効く）。
// - ふつうのノードを選んだとき: 「部品にする」（Figma の「コンポーネントを作成」）。
// 木の操作は components.ts（React に触らない）。

import { expressionNote } from "./expression-words.ts";
import { PickButton } from "./PickButton.tsx";
import { useContext, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { COMPONENT_PURPLE, componentName, componentsOf, declaredArgs, makeComponent, setComponentArgs, uniqueComponentName } from "./components.ts";
import { argLabels, argPickKind } from "./arg-labels.ts";
import { argField, switchOn, switchValue, type ArgFieldKind } from "./arg-fields.ts";
import { ColorBox, Select, Switch } from "./PanelFields.tsx";
import { isColor } from "./panel.ts";
import { screenChoices, type ScreenChoice } from "./tap-choices.ts";
import { routeArgsOf } from "./board.ts";
import { callerLocals } from "./caller-locals.ts";
import { componentViewArgs } from "./component-edit.ts";
import { detachComponent } from "./component-detach.ts";
import { ComponentLibraryInfoContext } from "./component-library-load.ts";
import { componentLabel } from "./component-labels.ts";
import { formatFieldValue, parseFieldInput } from "./field-value.ts";
import { copyObject, put, type Json, type JsonObject } from "./json.ts";
import { periodOf } from "./period.ts";
import { PeriodFields } from "./PeriodFields.tsx";
import { rootOf, updateAt, withRoot, type Path } from "./tree.ts";
import { useDraftText } from "./draft-text.ts";
import { sameField } from "./field-value.ts";

const muted: CSSProperties = { color: "#888" };
const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 10, gridTemplateColumns: "minmax(0, 1fr)" };
const title: CSSProperties = { fontWeight: 600, display: "flex", alignItems: "center", gap: 6 };

/** 部品の名前に使える文字（スキーマは名前を縛らないが、エディタで作る名前は英数字・_・- にそろえる）。 */
const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

const TEXT_FIELD: ArgFieldKind = { kind: "text" };
const NO_DOCS: ReadonlyMap<string, Json | null> = new Map();

interface Props {
  screen: string;
  document: JsonObject;
  path: Path;
  node: JsonObject & { type: string };
  onChange(screen: string, document: Json, group?: string): void;
}

/** 部品の使い方の欄の、中身を直す画面を開く口（App が渡す）。 */
interface UseProps extends Props {
  /** 開いている画面（行き先の引数に、呼び名で出す）。 */
  docs?: ReadonlyMap<string, Json | null>;
  onEditComponent?: (screen: string, name: string, library?: string) => void;
}

/** 部品の使い方を選んだときの欄。 */
export function ComponentUseInspector({ screen, document, path, node, docs = NO_DOCS, onChange, onEditComponent }: UseProps): ReactElement {
  const name = componentName(node.type) ?? "";
  const libraries = useContext(ComponentLibraryInfoContext);
  // 画面の components に無ければ、配信の部品の束から引く（仕様 1.6 節。画面の部品が先）。
  const local = componentsOf(document)[name];
  const library = local === undefined ? libraries.owners.get(name) : undefined;
  const definition = local ?? (library === undefined ? undefined : libraries.table[name]);
  const declared = declaredArgs(definition);
  const given: JsonObject = node.args !== null && typeof node.args === "object" && !Array.isArray(node.args) ? node.args : {};
  const keys = Object.keys(declared);
  // 行き先として使う引数（入口のバナーの route など）は、画面の名前から選べるようにする。
  const routeArgs = new Set(routeArgsOf(definition));
  const labels = argLabels(keys, routeArgs);
  const screens = routeArgs.size === 0 ? [] : screenChoices(docs);
  // 選ぶ形の欄でなく、文字で書く（式・まだ無い画面の名前などを書く人のため。選び直すと戻る）。
  const [written, setWritten] = useState(false);
  // 解除できなかった理由（選び直すと消える）。
  const [detachError, setDetachError] = useState<string | null>(null);
  const detach = () => {
    const result = detachComponent(document, path, library === undefined ? {} : libraries.table);
    if (!result.ok) return setDetachError(result.error);
    setDetachError(null);
    onChange(screen, result.value.document, `${screen} ${JSON.stringify(path)} detach`);
  };
  // 公開期間（visible の先頭の env.now の条件。period.ts）。入口のバナーなどに付けて、期間の外は出さない。
  const period = periodOf(node.visible);
  const setVisible = (visible: Json | undefined) => {
    const found = rootOf(document);
    const root = found === null ? null : updateAt(found.node, path, (n) => {
      const copy = copyObject(n);
      if (visible === undefined) delete copy.visible;
      else put(copy, "visible", visible);
      return copy;
    });
    if (found !== null && root !== null) onChange(screen, withRoot(document, found.form, root), `${screen} ${JSON.stringify(path)} visible`);
  };
  const write = (key: string, value: Json | undefined) => {
    // 1 つ直すとき、ほかの引数（欄に出ない slot なども）はそのまま残す。
    const next: JsonObject = {};
    for (const k of [...Object.keys(given), ...keys]) {
      if (Object.hasOwn(next, k)) continue;
      const v = k === key ? value : given[k];
      if (v !== undefined) put(next, k, v);
    }
    const changed = setComponentArgs(document, path, next, library === undefined ? {} : libraries.table);
    if (changed !== null) onChange(screen, changed, `${screen} ${JSON.stringify(path)} args ${key}`);
  };
  return (
    <div style={section}>
      <div style={title}>
        <span style={{ color: COMPONENT_PURPLE }}>◆</span>
        <span style={{ color: COMPONENT_PURPLE }}>{componentLabel(name)}</span>
        <span style={{ flex: 1 }} />
        <span style={{ ...muted, fontWeight: 400, whiteSpace: "nowrap" }}>{library === undefined ? "コンポーネント" : "店の共通"}</span>
      </div>
      {definition !== undefined && onEditComponent !== undefined && (
        <button
          type="button"
          title={library === undefined ? "コンポーネントの中身をキャンバスで直す（この画面で使う所すべてに効く）" : `コンポーネントの中身をキャンバスで直す（束「${library}」の下書きに保存し、束を使う画面すべてに効く）`}
          onClick={() => onEditComponent(screen, name, library)}
        >
          <span style={{ color: COMPONENT_PURPLE }}>◆</span> 中身を直す
        </button>
      )}
      {definition !== undefined && (
        <button type="button" title="この使う所だけを、引数を埋めた中身に置き換える（コンポーネントの定義と、ほかの使う所はそのまま）" onClick={detach}>
          コンポーネントを解除
        </button>
      )}
      {detachError !== null && <span style={{ color: "#b00" }}>{detachError}</span>}
      {period !== null && <PeriodFields period={period} onChange={setVisible} />}
      {library !== undefined && <span style={muted}>店の共通のコンポーネントです。下の欄は、この画面のここだけに効きます。</span>}
      {definition === undefined ? (
        <span style={{ color: "#b00" }}>この画面にも、店の共通のコンポーネントにも「{name}」がありません。</span>
      ) : keys.length === 0 ? (
        <span style={muted}>ここで変えられる所はありません。「中身を直す」で直すと、使う所すべてに効きます。</span>
      ) : (
        <>
          {keys.map((key) => (
            <ArgField
              key={`${JSON.stringify(path)} ${key}`}
              name={key}
              label={labels.get(key) ?? key}
              value={given[key]}
              fallback={declared[key]}
              field={written ? TEXT_FIELD : argField(key, { fallback: declared[key], value: given[key], definition, route: routeArgs.has(key) })}
              screens={screens}
              onChange={(value) => write(key, value)}
            />
          ))}
          <span style={muted} title={`\${item.name} のような式は、使う側（一覧の行なら項目）で評価する。`}>
            空にすると、もとの値に戻る。
          </span>
          <button type="button" aria-pressed={written} title="式や、まだ作っていない画面の名前を書くとき" onClick={() => setWritten(!written)} style={{ justifySelf: "start", border: 0, background: "none", padding: 0, color: "#555", textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>
            {written ? "選ぶ欄に戻す" : "文字で書く欄にする（開発者向け）"}
          </button>
        </>
      )}
    </div>
  );
}

/** 引数 1 つの欄。色・行き先・選択肢・はい/いいえは選ぶ形、ほかは文字の欄（arg-fields.ts）。 */
function ArgField({
  name,
  label,
  value,
  fallback,
  field,
  screens,
  onChange,
}: {
  name: string;
  /** 欄の呼び名（argLabels）。 */
  label: string;
  value: Json | undefined;
  fallback: Json | undefined;
  field: ArgFieldKind;
  /** 行き先の画面の候補。 */
  screens: readonly ScreenChoice[];
  onChange(value: Json | undefined): void;
}): ReactElement {
  switch (field.kind) {
    case "switch":
      return <Switch label={label} title={name} checked={switchOn(value, fallback)} onChange={(on) => onChange(switchValue(on, fallback))} />;
    case "color":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <span title={name}>{label}</span>
          <ColorBox label={label} value={value} placeholder={typeof fallback === "string" && fallback !== "" ? fallback : "標準"} onChange={(color) => onChange(color)} />
          {typeof value === "string" && value !== "" && !isColor(value) && <span style={{ fontSize: 12, color: "#8a5a00" }}>「{value}」は色として読めないので、アプリでは出ません。選び直してください</span>}
          {expressionNote(value) !== null && <span style={{ fontSize: 11, color: "#888" }}>{expressionNote(value)}</span>}
        </div>
      );
    case "choice":
      return <ChoiceField name={name} label={label} value={value} options={field.options} unsetLabel={unsetLabel(fallback, field.options, "おまかせ")} onChange={onChange} />;
    case "screen": {
      const options = screens.map((screen) => [screen.name, screen.label] as const);
      const route = value ?? fallback;
      const missing = screens.length > 0 && typeof route === "string" && route !== "" && !options.some(([screen]) => screen === route);
      return (
        <ChoiceField name={name} label={label} value={value === "" ? undefined : value} options={options} unsetLabel={unsetLabel(fallback, options, "まだ選んでいません")} onChange={onChange}>
          {missing && <span style={{ fontSize: 12, color: "#8a5a00" }}>この名前の画面は無い（押しても移れない）</span>}
        </ChoiceField>
      );
    }
    case "text":
      return <TextArgField name={name} label={label} value={value} fallback={fallback} onChange={onChange} />;
  }
}

/** 書かないときの選択肢の文字（既定値があれば、その呼び名を添える）。 */
function unsetLabel(fallback: Json | undefined, options: ReadonlyArray<readonly [string, string]>, empty: string): string {
  if (typeof fallback !== "string" || fallback === "") return empty;
  return `もとの値（${options.find(([value]) => value === fallback)?.[1] ?? fallback}）`;
}

/** 選択肢から選ぶ引数の欄。 */
function ChoiceField({ name, label, value, options, unsetLabel, onChange, children }: { name: string; label: string; value: Json | undefined; options: ReadonlyArray<readonly [string, string]>; unsetLabel: string; onChange(value: Json | undefined): void; children?: ReactNode }): ReactElement {
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <span title={name}>{label}</span>
      <Select label={label} value={value} options={options} unsetLabel={unsetLabel} onChange={onChange} />
      {children}
    </div>
  );
}

function TextArgField({ name, label, value, fallback, onChange }: { name: string; label: string; value: Json | undefined; fallback: Json | undefined; onChange(value: Json | undefined): void }): ReactElement {
  // 打っている途中の文字は手元に持つ（"8" と 8 のように、読み直すと書き方が変わる値で欄が飛ばないように）。
  // 外で変わった値（矢印の付け替え・取り消しなど）は欄に写す。打っている途中の書き方の違いでは写さない。
  const [text, setText] = useDraftText(value, formatFieldValue, sameField);
  return (
    <label style={{ display: "grid", gap: 4 }}>
      <span title={name}>
        {label}
      </span>
      <input
        value={text}
        placeholder={fallback === "" ? "" : formatFieldValue(fallback ?? undefined)}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parseFieldInput(event.target.value));
        }}
      />
      {expressionNote(value) !== null && <span style={{ fontSize: 11, color: "#888" }}>{expressionNote(value)}</span>}
      <PickButton
        kind={argPickKind(name)}
        onPick={(picked) => {
          setText(picked);
          onChange(picked);
        }}
      />
    </label>
  );
}

/** ふつうのノードを選んだときの「部品にする」。 */
export function MakeComponentSection({ screen, document, path, node, onChange }: Props): ReactElement | null {
  const [naming, setNaming] = useState<string | null>(null);
  const found = rootOf(document);
  if (found === null || found.form !== "document" || path.length === 0 || componentName(node.type) !== null) return null;
  const locals = callerLocals(node);
  const taken = naming !== null && Object.hasOwn(componentsOf(document), naming);
  const valid = naming !== null && NAME_PATTERN.test(naming) && !taken;
  const create = () => {
    if (naming === null || !valid) return;
    const result = makeComponent(document, path, naming, { outerArgs: componentViewArgs(document) !== undefined });
    if (result === null) return;
    setNaming(null);
    onChange(screen, result.document);
  };
  const suggestion = typeof node.id === "string" && NAME_PATTERN.test(node.id) ? node.id : node.type;
  return (
    <div style={section}>
      {naming === null ? (
        <button type="button" title="選んだ部品を、この画面の中で名前で使い回せるコンポーネントにする（Figma の「コンポーネントを作成」）" onClick={() => setNaming(uniqueComponentName(document, suggestion))}>
          <span style={{ color: COMPONENT_PURPLE }}>◆</span> コンポーネントにする
        </button>
      ) : (
        <form
          style={{ display: "grid", gap: 6 }}
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <input
            autoFocus
            aria-label="コンポーネントの名前"
            value={naming}
            onChange={(event) => setNaming(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") setNaming(null);
            }}
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button type="submit" disabled={!valid}>
              作る
            </button>
            <button type="button" onClick={() => setNaming(null)}>
              やめる
            </button>
          </div>
          <span style={taken ? { color: "#b00" } : muted}>{taken ? "その名前のコンポーネントはもうある。" : "名前は英字で始め、英数字・_・- で書く（例: menuRow）。"}</span>
        </form>
      )}
      {locals.length > 0 && <span style={muted}>一覧の項目（{locals.join("・")}）は、同じ名前の引数でコンポーネントに渡す（中では {locals.map((name) => `args.${name}`).join("・")} で読む）。</span>}
    </div>
  );
}

/** 部品の中身を直している間、キャンバスの上に出す帯（どの部品を直しているかと、画面に戻るボタン）。 */
export function EditingComponentBar({ editing, onExit }: { editing: { screen: string; name: string; library?: string }; onExit(): void }): ReactElement {
  return (
    <div
      role="region"
      aria-label="コンポーネントの中身を直している"
      style={{ position: "absolute", left: "50%", top: 12, transform: "translateX(-50%)", zIndex: 10, display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, background: "#fff", border: `1px solid ${COMPONENT_PURPLE}`, boxShadow: "0 2px 8px rgba(0,0,0,0.12)", whiteSpace: "nowrap" }}
    >
      <span style={{ color: COMPONENT_PURPLE }}>◆ {componentLabel(editing.name)}</span>
      <span style={muted}>
        {editing.library === undefined ? `の中身を直しています（${editing.screen} で使う所すべてに効く）` : `の中身を直しています（店の共通のコンポーネント。使う画面すべてに効く）`}
      </span>
      <button type="button" onClick={onExit}>
        画面に戻る
      </button>
    </div>
  );
}
