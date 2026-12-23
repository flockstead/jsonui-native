// プラグインの本体（Figma の中で動く）。選択を figma-tree.ts の素のデータに写し、convert.ts で変換して画面に出す。
// ネットワークには出ない（manifest.json の networkAccess も none）。

import { convert } from "./convert.ts";
import type { FigmaBoundLengths, FigmaNode, FigmaPaint } from "./figma-tree.ts";

const STORAGE_KEY = "jsonui.components";

/** 画面（ui.html）から来るメッセージ。 */
type UIMessage =
  | { type: "convert"; components: Record<string, string>; screen: boolean }
  | { type: "close" };

figma.showUI(__html__, { width: 480, height: 640, themeColors: true });

void (async () => {
  const saved: unknown = await figma.clientStorage.getAsync(STORAGE_KEY);
  figma.ui.postMessage({ type: "init", components: isStringMap(saved) ? saved : {} });
})();

figma.ui.onmessage = async (message: UIMessage) => {
  if (message.type === "close") {
    figma.closePlugin();
    return;
  }
  if (message.type !== "convert") return;
  const components = isStringMap(message.components) ? message.components : {};
  await figma.clientStorage.setAsync(STORAGE_KEY, components);
  const selection = figma.currentPage.selection;
  const first = selection[0];
  if (selection.length !== 1 || first === undefined) {
    figma.ui.postMessage({ type: "error", message: "レイヤーを 1 つだけ選んでください" });
    return;
  }
  try {
    const tree = await toTree(first);
    const result = convert(tree, { components, screen: message.screen });
    figma.ui.postMessage({ type: "result", json: JSON.stringify(result.document, null, 2), warnings: result.warnings });
  } catch (error) {
    figma.ui.postMessage({ type: "error", message: `変換できませんでした: ${String(error)}` });
  }
};

/** 対応表の形（type は空でない文字列）。 */
function isStringMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string" && v !== "")
  );
}

/** figma.mixed を null に、無いものを undefined にする。 */
function plain<T>(value: T | PluginAPI["mixed"] | undefined): T | null | undefined {
  return value === figma.mixed ? null : (value as T | undefined);
}

/** 下線・取り消し線の形・色・太さ・位置が既定（実線・文字色・自動）でないか。混ざっていれば既定でないとみなす（#536）。 */
function customDecoration(node: TextNode): boolean {
  const { textDecorationStyle: style, textDecorationOffset: offset, textDecorationThickness: thickness, textDecorationColor: color } = node;
  if (style === figma.mixed || offset === figma.mixed || thickness === figma.mixed || color === figma.mixed) return true;
  if (style !== null && style !== "SOLID") return true;
  if (offset !== null && offset.unit !== "AUTO") return true;
  if (thickness !== null && thickness.unit !== "AUTO") return true;
  return color !== null && color.value !== "AUTO";
}

function read<K extends string>(node: SceneNode, key: K): unknown {
  return key in node ? (node as unknown as Record<K, unknown>)[key] : undefined;
}

async function variableName(alias: VariableAlias | undefined): Promise<string | undefined> {
  if (alias === undefined) return undefined;
  const variable = await figma.variables.getVariableByIdAsync(alias.id);
  return variable?.name;
}

async function styleName(id: unknown): Promise<string | null | undefined> {
  if (id === figma.mixed) return null;
  if (typeof id !== "string" || id === "") return undefined;
  const style = await figma.getStyleByIdAsync(id);
  return style?.name;
}

async function paints(value: unknown, styleId: unknown): Promise<FigmaPaint[] | null | undefined> {
  if (value === figma.mixed) return null;
  if (!Array.isArray(value)) return undefined;
  const style = await styleName(styleId);
  const out: FigmaPaint[] = [];
  for (const paint of value as Paint[]) {
    if (paint.type === "SOLID") {
      out.push({
        type: "SOLID",
        color: { r: paint.color.r, g: paint.color.g, b: paint.color.b },
        opacity: paint.opacity,
        visible: paint.visible,
        variable: await variableName(paint.boundVariables?.color),
        // 塗りのスタイルは塗り全体に付くので、1 枚のときだけ使う。
        style: value.length === 1 ? style : undefined,
      });
    } else {
      out.push({ type: paint.type, visible: paint.visible });
    }
  }
  return out;
}

async function bound(node: SceneNode): Promise<FigmaBoundLengths | undefined> {
  const vars = read(node, "boundVariables") as Record<string, VariableAlias | VariableAlias[] | undefined> | undefined;
  if (vars === undefined) return undefined;
  const out: FigmaBoundLengths = {};
  const keys = ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "itemSpacing", "counterAxisSpacing", "strokeWeight"] as const;
  for (const key of keys) {
    const alias = vars[key];
    if (alias !== undefined && !Array.isArray(alias)) {
      const name = await variableName(alias);
      if (name !== undefined) out[key] = name;
    }
  }
  // 角丸は角ごとに結び付く。4 つとも同じ Variable のときだけトークンにする。
  const corners = ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"].map((k) => vars[k]);
  const firstCorner = corners[0];
  if (firstCorner !== undefined && !Array.isArray(firstCorner)) {
    const same = corners.every((c) => c !== undefined && !Array.isArray(c) && c.id === firstCorner.id);
    const name = same ? await variableName(firstCorner) : undefined;
    if (name !== undefined) out.cornerRadius = name;
  }
  return out;
}

async function component(node: SceneNode): Promise<FigmaNode["component"]> {
  if (node.type !== "INSTANCE") return undefined;
  const main = await node.getMainComponentAsync();
  if (main === null) return null;
  const name = main.parent?.type === "COMPONENT_SET" ? main.parent.name : main.name;
  const properties: Record<string, string | boolean> = {};
  for (const [key, property] of Object.entries(node.componentProperties)) {
    // INSTANCE_SWAP の値はノードの ID、SLOT は中身なので、プロパティとしては書き出さない。
    const type: string = property.type;
    if (type === "INSTANCE_SWAP" || type === "SLOT") continue;
    properties[key] = property.value;
  }
  return { name, properties };
}

/** Figma のノードを素のデータに写す。 */
async function toTree(node: SceneNode): Promise<FigmaNode> {
  const out: FigmaNode = {
    type: node.type,
    name: node.name,
    visible: node.visible,
    width: node.width,
    height: node.height,
  };
  const assign = <K extends keyof FigmaNode>(key: K, value: FigmaNode[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  assign("opacity", read(node, "opacity") as number | undefined);
  assign("rotation", read(node, "rotation") as number | undefined);
  const effects = read(node, "effects");
  if (Array.isArray(effects)) out.effects = (effects as Effect[]).filter((e) => e.visible).length;
  assign("layoutMode", read(node, "layoutMode") as FigmaNode["layoutMode"]);
  assign("layoutWrap", read(node, "layoutWrap") as FigmaNode["layoutWrap"]);
  for (const key of ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "itemSpacing", "counterAxisSpacing"] as const) {
    assign(key, read(node, key) as number | undefined);
  }
  assign("primaryAxisAlignItems", read(node, "primaryAxisAlignItems") as FigmaNode["primaryAxisAlignItems"]);
  assign("counterAxisAlignItems", read(node, "counterAxisAlignItems") as FigmaNode["counterAxisAlignItems"]);
  assign("layoutSizingHorizontal", read(node, "layoutSizingHorizontal") as FigmaNode["layoutSizingHorizontal"]);
  assign("layoutSizingVertical", read(node, "layoutSizingVertical") as FigmaNode["layoutSizingVertical"]);
  assign("layoutPositioning", read(node, "layoutPositioning") as FigmaNode["layoutPositioning"]);
  assign("overflowDirection", read(node, "overflowDirection") as FigmaNode["overflowDirection"]);
  assign("fills", await paints(read(node, "fills"), read(node, "fillStyleId")));
  assign("strokes", await paints(read(node, "strokes"), read(node, "strokeStyleId")));
  assign("strokeWeight", plain(read(node, "strokeWeight") as number | undefined));
  assign("cornerRadius", plain(read(node, "cornerRadius") as number | undefined));
  assign("bound", await bound(node));

  if (node.type === "TEXT") {
    out.characters = node.characters;
    out.fontSize = plain(node.fontSize);
    out.fontWeight = plain(node.fontWeight);
    out.textAlignHorizontal = node.textAlignHorizontal;
    out.textStyle = await styleName(node.textStyleId);
    if (node.textTruncation === "ENDING") out.maxLines = node.maxLines;
    out.textCase = plain(node.textCase);
    out.textDecoration = plain(node.textDecoration);
    out.textDecorationCustom = customDecoration(node);
  }
  try {
    assign("component", await component(node));
  } catch {
    // エラーのあるコンポーネントセットなどで読めないときは、対応表に無いものとして中身を展開する（変換全体は止めない）。
    out.component = null;
  }

  // INSTANCE の子も写す（対応表に無いコンポーネントは中身を展開する）。
  if ("children" in node) {
    out.children = await Promise.all(node.children.map(toTree));
  }
  return out;
}
