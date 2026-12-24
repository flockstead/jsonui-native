// 書き出す画面ドキュメントを sdui-json-native の JSON Schema（schema/sdui.schema.json）で検査する。
// スキーマは呼び出し側が渡す（ブラウザは Vite が取り込み、テストはファイルから読む）。

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { isObject, type Json } from "./json.ts";

export interface SchemaProblem {
  /** 問題のある場所（`/body/children/0/props` のような JSON Pointer）。 */
  path: string;
  message: string;
  /** 決まった値から選ぶ所の、使える値（式の分かれ道の検査が並べる）。 */
  allowed?: string[];
}

export type DocumentValidator = (document: Json) => SchemaProblem[];

export function createValidator(schema: Json): DocumentValidator {
  if (!isObject(schema) || typeof schema.$id !== "string") {
    return () => [{ path: "", message: "スキーマを読めない（$id が無い）" }];
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false, verbose: true });
  ajv.addSchema(schema);
  const validate = ajv.getSchema(`${schema.$id}#/$defs/document`);
  if (validate === undefined) {
    return () => [{ path: "", message: "スキーマに $defs/document が無い" }];
  }
  return (document) => {
    // ルートがノード単体の JSON は、body だけのドキュメントとして読む（仕様の 1 節）。
    const single = isObject(document) && !Object.hasOwn(document, "body") && Object.hasOwn(document, "type");
    const target = single ? { body: document } : document;
    // 検査は $ref をたどる再帰なので、入れ子の深い画面（読み込んだファイル・貼り付けた JSON）ではスタックが尽きる。
    // 投げると描く途中でエディタごと落ちるので、問題として返す。
    let valid: boolean;
    try {
      valid = validate(target) as boolean;
    } catch (error) {
      if (error instanceof RangeError) return [{ path: "", message: "入れ子が深すぎて検査できない" }];
      throw error;
    }
    if (valid) return [];
    return problemsOf(validate.errors ?? []).map((problem) => ({
      ...problem,
      // ノード単体の JSON では、包んだ body の分を場所から外す（書き出す JSON の場所で見せる）。
      path: single ? problem.path.replace(/^\/body/, "") : problem.path,
    }));
  };
}

/** アプリの骨格（仕様 18 節。スキーマの `$defs/app`）を検査する。[def] を変えると、ほかの `$defs` の形（部品の束・テーマ）を検査する。 */
export function createAppValidator(schema: Json, def: "app" | "componentLibrary" | "theme" = "app"): DocumentValidator {
  if (!isObject(schema) || typeof schema.$id !== "string") {
    return () => [{ path: "", message: "スキーマを読めない（$id が無い）" }];
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false, verbose: true });
  ajv.addSchema(schema);
  const validate = ajv.getSchema(`${schema.$id}#/$defs/${def}`);
  if (validate === undefined) {
    return () => [{ path: "", message: `スキーマに $defs/${def} が無い` }];
  }
  return (app) => {
    if (validate(app) as boolean) return [];
    return problemsOf(validate.errors ?? []);
  };
}

/** 公開の前の検査（release-gate.ts）で使うスキーマの検査の組。スキーマから作れない所（Workers）は、前もって作った関数を渡す。 */
export interface ReleaseValidators {
  document: DocumentValidator;
  app: DocumentValidator;
  componentLibrary: DocumentValidator;
  theme: DocumentValidator;
}

/** スキーマから、公開の前の検査で使う組を作る（ブラウザ・Node）。 */
export function createReleaseValidators(schema: Json): ReleaseValidators {
  return {
    document: createValidator(schema),
    app: createAppValidator(schema, "app"),
    componentLibrary: createAppValidator(schema, "componentLibrary"),
    theme: createAppValidator(schema, "theme"),
  };
}

/** 部品の束（仕様 1.6 節。スキーマの `$defs/componentLibrary`）を検査する。 */
export function createLibraryValidator(schema: Json): DocumentValidator {
  return createAppValidator(schema, "componentLibrary");
}

/** 枝を選ぶだけの誤り（その場所の値が合わなかった型・「どれかの形に合わない」）。 */
const BRANCH_KEYWORDS = new Set(["type", "anyOf", "oneOf"]);

/**
 * Ajv の誤りを、読む人が直す所の分かる問題の列にする。
 * - いくつかの形のどれか（anyOf・oneOf）の値は、形ごとの誤りが並ぶ（padding の知らないキー 1 つで、数・文字・null の型の違いと
 *   「どれにも合わない」が 10 件ほど）。その場所か下に、枝を選ぶだけでない誤り（知らないキー・範囲など）があれば、その場所と
 *   上の場所の枝を選ぶだけの誤りは外す（直す所はその誤りの方）。
 * - 知らないキーには、その形で使えるキーを添える。
 * - 同じ場所・同じ文言は 1 つにする。
 */
function problemsOf(errors: readonly ErrorObject[]): SchemaProblem[] {
  const specific = errors.filter((e) => !BRANCH_KEYWORDS.has(e.keyword)).map((e) => e.instancePath);
  const covered = (path: string): boolean => specific.some((p) => p === path || p.startsWith(`${path}/`));
  const seen = new Set<string>();
  const out: SchemaProblem[] = [];
  for (const error of errors) {
    if (BRANCH_KEYWORDS.has(error.keyword) && covered(error.instancePath)) continue;
    const params = error.params && Object.keys(error.params).length > 0 ? ` ${JSON.stringify(error.params)}` : "";
    const message = `${error.message ?? "不正"}${params}${allowedKeysNote(error)}`;
    const key = `${error.instancePath}\u0000${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const values: unknown = error.keyword === "enum" ? error.params?.allowedValues : undefined;
    const allowed = Array.isArray(values) ? values.filter((v): v is string => typeof v === "string") : undefined;
    out.push({ path: error.instancePath, message, ...(allowed === undefined ? {} : { allowed }) });
  }
  return out;
}

/** 知らないキーの誤りに、その形で使えるキー（スキーマの properties）を添える。 */
function allowedKeysNote(error: ErrorObject): string {
  if (error.keyword !== "additionalProperties") return "";
  const parent = error.parentSchema as { properties?: Record<string, unknown> } | undefined;
  const keys = parent !== undefined && isObject(parent.properties ?? null) ? Object.keys(parent.properties as Record<string, unknown>) : [];
  return keys.length > 0 ? `（使えるキー: ${keys.join("・")}）` : "";
}
