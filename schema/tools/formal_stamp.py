"""Lean の模型（formal/）と、模型が期待値を決めた表（schema/samples）の組を印で結ぶ。

    python3 schema/tools/formal_stamp.py --check   # 模型か表が印と違えば止まる（CI の Schema のジョブ）
    python3 schema/tools/formal_stamp.py --write   # 模型を回して表を作り直したあとに、印を書き直す

CI は Lean を回さない（両実装は模型が書き出した表を読む）。そのため模型（仕様の書き直し）を変えて表を作り直し忘れると、
古い表のまま緑になる。逆に、表を手で直すと、模型が決めた期待値でなくなる。どちらも印 formal/stamps.json と比べて止める。

- 模型の印：formal/<模型>/ の Git が追うファイル（README.md を除く）の、パスと中身の sha256。
- 表の印：その模型が書き出す表（下の TABLES。CLAUDE.md のコマンドの行と同じ組）の中身の sha256。

印を書き直すのは、模型を回して表を作り直したあと（中身が同じなら表は変わらないまま印だけ進む）。
証明だけを足した変更でも模型の印は変わるので、表を作り直して同じになることを確かめてから書き直す。
"""
import hashlib
import json
import os
import subprocess
import sys

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(TOOLS, "..", ".."))
STAMPS = os.path.join(ROOT, "formal", "stamps.json")

# 模型 → その模型が書き出す表（schema/samples からのパス）。CLAUDE.md の「コマンド」の formal の行と同じ。
TABLES = {
    "actions": ["actions/run-model-random.json"],
    "calendar": ["calendar/model-random.json"],
    "components": ["parse/components-model-random.json"],
    "datasource": ["data/model-random.json", "stream/append-model-random.json", "datascope/scope-model-random.json"],
    "events": ["events/gate-model-random.json", "events/expire-model-random.json"],
    "expression": ["expressions/model-random.json", "screen/reads-model-random.json"],
    "inputs": ["inputs/fields-model-random.json", "components/picker-model-random.json", "inputs/picker-model-random.json"],
    "layout": [
        "layout/flow-model-random.json",
        "layout/sizing.json",
        "layout/keep-position.json",
        "layout/linear-model-random.json",
    ],
    "links": ["app/links-model-random.json"],
    "lists": ["components/list-keys-model-random.json"],
    "markdown": ["components/markdown-model-random.json", "components/markdown-inline-model-random.json"],
    "navigation": ["navigation-stack/model-random.json", "app/tabs-model-random.json"],
    "pages": ["inputs/pager-model-random.json", "swipe/deck-model-random.json"],
    "screen": ["screen/load-model-random.json"],
    "scroll": ["layout/scroll-spy-model-random.json", "lists/end-reached-model-random.json"],
    "slider": ["inputs/slider-model-random.json"],
    "snapshot": ["state/snapshot-model-random.json"],
    "state": ["actions/setstate-model-random.json"],
    "styles": ["theme/styles-model-random.json"],
    "version": ["version/model-random.json"],
}


def model_files(model):
    """formal/<模型>/ の Git が追うファイル（README.md を除く）を、パスの順に返す。"""
    out = subprocess.run(
        ["git", "ls-files", "-z", "--", f"formal/{model}"], cwd=ROOT, check=True, capture_output=True
    ).stdout.decode("utf-8")
    files = sorted(p for p in out.split("\0") if p and os.path.basename(p) != "README.md")
    if not files:
        sys.exit(f"formal/{model}: Git が追うファイルが無い")
    return files


def model_hash(model):
    h = hashlib.sha256()
    for path in model_files(model):
        with open(os.path.join(ROOT, path), "rb") as f:
            data = f.read()
        h.update(path.encode("utf-8") + b"\0" + str(len(data)).encode("ascii") + b"\0" + data)
    return h.hexdigest()


def table_hash(table):
    with open(os.path.join(ROOT, "schema", "samples", table), "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def current():
    return {m: {"model": model_hash(m), "tables": {t: table_hash(t) for t in TABLES[m]}} for m in sorted(TABLES)}


def check():
    models = sorted(d for d in os.listdir(os.path.join(ROOT, "formal")) if os.path.isdir(os.path.join(ROOT, "formal", d)))
    missing = [m for m in models if m not in TABLES]
    if missing:
        sys.exit(f"formal/{missing[0]}: 書き出す表が formal_stamp.py の TABLES に無い（足してから --write）")
    with open(STAMPS, encoding="utf-8") as f:
        stamps = json.load(f)
    now = current()
    errors = []
    for model, cur in now.items():
        old = stamps.get(model)
        if old is None:
            errors.append(f"formal/{model}: 印が無い")
            continue
        if old["model"] != cur["model"]:
            errors.append(
                f"formal/{model}: 模型が印と違う。模型を回して表（{', '.join(TABLES[model])}）を作り直したか確かめてから、印を書き直す"
            )
        for table, digest in cur["tables"].items():
            if old["tables"].get(table) != digest:
                errors.append(f"schema/samples/{table}: 表が印と違う（formal/{model} の模型が書き出す表）。手で直さず模型を回して作り直し、印を書き直す")
    for model in stamps:
        if model not in now:
            errors.append(f"formal/stamps.json: {model} は模型が無い（印を書き直す）")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        print("直し方: CLAUDE.md の「コマンド」の formal の行で表を作り直し、python3 schema/tools/formal_stamp.py --write", file=sys.stderr)
        sys.exit(1)
    print(f"formal: {len(now)} 個の模型と {sum(len(t) for t in TABLES.values())} 個の表が印と合う")


def write():
    with open(STAMPS, "w", encoding="utf-8") as f:
        json.dump(current(), f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"wrote {os.path.relpath(STAMPS, ROOT)}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        check()
    elif sys.argv[1:] == ["--write"]:
        write()
    else:
        sys.exit(__doc__)
