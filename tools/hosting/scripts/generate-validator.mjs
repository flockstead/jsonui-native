// schema/jsonui.schema.json から、画面ドキュメントとテーマの検査関数を JS のコードとして書き出す。
// Workers は実行時のコード生成（new Function）を許さないので、Ajv の検査関数を前もって作っておく。
// 出力（src/generated/）はリポジトリに入れず、typecheck・test・dev・deploy の前に毎回作る。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, "../../../schema/jsonui.schema.json");
const outDir = join(here, "../src/generated");

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
ajv.addSchema(schema);
const ref = `${schema.$id}#/$defs/document`;
if (ajv.getSchema(ref) === undefined) throw new Error(`${ref} が無い`);
const themeRef = `${schema.$id}#/$defs/theme`;
if (ajv.getSchema(themeRef) === undefined) throw new Error(`${themeRef} が無い`);
const appRef = `${schema.$id}#/$defs/app`;
if (ajv.getSchema(appRef) === undefined) throw new Error(`${appRef} が無い`);
const libraryRef = `${schema.$id}#/$defs/componentLibrary`;
if (ajv.getSchema(libraryRef) === undefined) throw new Error(`${libraryRef} が無い`);

// Ajv は ESM の出力でも実行時の補助関数を require で読む。Node の ESM と Workers で読めるよう import に書き換える。
const generated = standaloneCode.default(ajv, { validateDocument: ref, validateTheme: themeRef, validateApp: appRef, validateComponentLibrary: libraryRef });
let imports = "";
const code = generated.replace(/require\("(ajv\/dist\/runtime\/[a-z0-9_]+)"\)\.default/g, (_, path) => {
  const name = `runtime_${path.split("/").pop()}`;
  if (!imports.includes(name)) imports += `import ${name} from "${path}.js";\n`;
  return `(${name}.default ?? ${name})`;
});
if (/\brequire\(/.test(code)) throw new Error("書き換えていない require が残っている");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "document-validator.js"), `// 自動生成（scripts/generate-validator.mjs）。手で直さない。\n${imports}${code.replace(/^"use strict";/, "")}`);
writeFileSync(
  join(outDir, "document-validator.d.ts"),
  `// 自動生成（scripts/generate-validator.mjs）。手で直さない。
export interface ValidationError {
  instancePath: string;
  message?: string;
  params?: Record<string, unknown>;
}
export declare const validateDocument: ((data: unknown) => boolean) & { errors?: ValidationError[] | null };
export declare const validateTheme: ((data: unknown) => boolean) & { errors?: ValidationError[] | null };
export declare const validateApp: ((data: unknown) => boolean) & { errors?: ValidationError[] | null };
export declare const validateComponentLibrary: ((data: unknown) => boolean) & { errors?: ValidationError[] | null };
`,
);
