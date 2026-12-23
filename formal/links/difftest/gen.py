"""URL の対応表と URL をでたらめに作る（模型の実行ファイルの入力）。

使い方: python3 difftest/gen.py <件数> <乱数の種> > in.json

対応は読める形だけ（読めない対応の報告は app/links.json が見る）。URL は対応のパターンに値を入れて作り、
スキーム（https・大文字の HTTP・独自のスキーム・パスだけ）、続く `/`・末尾の `/`、パーセントエンコード（大文字・小文字の 16 進、
`%2F`、壊れた `%G1`、UTF-8 として読めない `%E3%81`）、クエリ（同じ名前・`+`・名前の無い組）、`#` からの部分、大文字小文字の違いを混ぜる。
"""
import json
import random
import sys

LINKS = [
    ("/items/{id}", "item", {"id": "{id}"}),
    ("/items/{id}/reviews", "reviews", {"id": "{id}", "sort": "{sort}"}),
    ("/news", "news", None),
    ("/caf%C3%A9", "cafe", {"title": "café {q}!"}),
    ("/u/{user}/{tab}", "user", {"user": "{user}", "tabs": ["{tab}", "{none}"]}),
    ("/が/{x}", "ga", "{x}"),
    ("/search", "search", {"q": "{q}", "page": "{page}", "raw": "{q}{page}", "odd": "{1x}"}),
    ("/{any}", "any", {"any": "{any}"}),
    ("//shop//{id}/", "shop", {"id": "{id}"}),
]
PRESENTATIONS = [None, None, "push", "modal", "sheet", "root"]
VALUES = ["42", "a b", "が", "❤️", "x+y", "a/b", "100%", "K", "01", "Items"]
PREFIXES = ["https://example.com", "HTTP://example.com", "myapp:/", "", "https://example.com:8080", "my-app.v2:/", "1app://"]


def encode(s, r):
    """値をパスに書く。いくつかの文字はパーセントエンコードする（`/` はいつも）。"""
    out = []
    for ch in s:
        b = ch.encode("utf-8")
        if ch == "/" or ch == "%" or ch == "?" or ch == "#" or len(b) > 1 and r.random() < 0.7 or r.random() < 0.1:
            out.append("".join(("%%%02X" if r.random() < 0.7 else "%%%02x") % x for x in b))
        else:
            out.append(ch)
    return "".join(out)


def instance(pattern, r):
    parts = []
    for seg in pattern.split("/"):
        if seg.startswith("{") and seg.endswith("}"):
            parts.append(encode(r.choice(VALUES), r))
        else:
            parts.append(seg)
    path = "/".join(parts)
    k = r.randrange(10)
    if k == 0:
        path = path.replace("/", "//", 1)
    elif k == 1:
        path += "/"
    elif k == 2:
        path = path.upper()
    elif k == 3:
        path = path.replace("items", "item")
    elif k == 4:
        path += "/extra"
    elif k == 5:
        path = path + "%G1"
    elif k == 6:
        path = path + "/%E3%81"
    return path


def query(r):
    if r.random() < 0.4:
        return ""
    pairs = []
    for _ in range(r.randrange(1, 4)):
        k = r.choice(["q", "page", "id", "sort", "tab", "", "x"])
        v = r.choice(VALUES + ["", "a+b"])
        mode = r.randrange(5)
        if mode == 0:
            pairs.append(k)
        elif mode == 1:
            pairs.append("")
        else:
            pairs.append(k + "=" + encode(v, r).replace("%20", "+"))
    return "?" + "&".join(pairs)


def url(links, r):
    pattern = r.choice(links)["pattern"] if r.random() < 0.85 else r.choice(["/nothing", "/", "", "/items", "/items/1/2/3"])
    path = instance(pattern, r)
    prefix = r.choice(PREFIXES)
    if prefix.endswith(":/") and path.startswith("/"):
        u = prefix + path  # myapp:// + host
    elif prefix == "":
        u = path
    else:
        u = prefix + path
    u += query(r)
    if r.random() < 0.15:
        u += "#frag?q=1"
    return u


def main():
    count, seed = int(sys.argv[1]), int(sys.argv[2])
    r = random.Random(seed)
    cases = []
    for _ in range(count):
        chosen = r.sample(LINKS, r.randrange(1, 5))
        links = []
        for pattern, route, params in chosen:
            link = {"pattern": pattern, "route": route}
            if params is not None:
                link["params"] = params
            p = r.choice(PRESENTATIONS)
            if p is not None:
                link["presentation"] = p
            links.append(link)
        case = {"links": links, "urls": [url(links, r) for _ in range(r.randrange(6, 11))]}
        if r.random() < 0.3:
            case["canOpen"] = r.sample([l["route"] for l in links], r.randrange(0, len(links) + 1))
        cases.append(case)
    print(json.dumps({"cases": cases}, ensure_ascii=False))


if __name__ == "__main__":
    main()
