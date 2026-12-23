#!/usr/bin/env python3
"""Figma プラグインの変換が書き出すドキュメントを、JsonUI の JSON Schema にかける。

テスト（pnpm test）が書き出したすべてのドキュメントと、見本の期待値（test/samples/*.expected.json）を見る。
`pip install jsonschema` と、node_modules（pnpm install）が要る。tools/figma-plugin で `python3 scripts/check_expected.py`。
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

import jsonschema

HERE = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = json.loads((HERE.parent.parent / "schema" / "jsonui.schema.json").read_text(encoding="utf-8"))
VALIDATOR = jsonschema.Draft202012Validator({"$ref": "#/$defs/document", "$defs": SCHEMA["$defs"]})


def main() -> int:
    documents = []
    with tempfile.TemporaryDirectory() as tmp:
        dump = pathlib.Path(tmp) / "documents.json"
        env = dict(os.environ, JSONUI_FIGMA_DUMP=str(dump))
        subprocess.run(["pnpm", "--silent", "test"], cwd=HERE, env=env, check=True, stdout=subprocess.DEVNULL)
        # 1 行に 1 つ。str.splitlines() は U+2028・U+2029・U+0085 でも割るが、JSON.stringify はそれらをエスケープしないので、
        # 改行（\n）だけで割る（#538）。
        text = dump.read_text(encoding="utf-8") if dump.exists() else ""
        lines = [line for line in text.split("\n") if line]
        documents += [("pnpm test #%d" % i, json.loads(line)) for i, line in enumerate(lines)]
    for path in sorted((HERE / "test" / "samples").glob("*.expected.json")):
        documents.append((path.name, json.loads(path.read_text(encoding="utf-8"))["document"]))
    if not any(name.startswith("pnpm test") for name, _ in documents):
        print("ドキュメントが見つからない", file=sys.stderr)
        return 1
    failed = 0
    for name, document in documents:
        for error in VALIDATOR.iter_errors(document):
            failed += 1
            print(f"{name}: {'/'.join(map(str, error.absolute_path))}: {error.message}", file=sys.stderr)
    print(f"{len(documents)} 個のドキュメントを確かめた（スキーマに合わないもの {failed}）")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
