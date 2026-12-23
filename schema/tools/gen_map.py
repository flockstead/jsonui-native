"""地図（map）のテスト表を作る。

- schema/samples/components/map.json: props の解釈（表の形は components/basic.json と同じ）。
- schema/samples/map/camera.json: Web メルカトルの縮尺と、ピンを枠のどこに置くか（仕様 13 節「地図」。JsonUIMapCamera）。
  値は浮動小数の計算なので、テストは 1e-6 の差まで同じとみなす。

    python3 schema/tools/gen_map.py
"""
import json
import math
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "samples")
NFD_GA = "が"
RED = "#EA4335FF"

# ---- props の解釈 ----

cases = []


def pin(index, lat, lon, item, title="Pin", tint=RED):
    return {"index": index, "latitude": lat, "longitude": lon, "title": title, "tint": tint, "item": item}


def expect(latitude=0, longitude=0, zoom=14, pins=(), interactive=True, alt="Map"):
    return {"component": "map", "latitude": latitude, "longitude": longitude, "zoom": zoom, "pins": list(pins),
            "interactive": interactive, "alt": alt}


def case(name, props, issues=(), **kw):
    cases.append({"name": f"map: {name}", "type": "map", "props": props, "expect": expect(**kw),
                  "issues": [f"invalidProp@props.{i}" for i in issues]})


case("defaults", {})
case("center, zoom, interactive and alt", {"latitude": 35.6812, "longitude": 139.7671, "zoom": 15.5, "interactive": False, "alt": "集合場所"},
     latitude=35.6812, longitude=139.7671, zoom=15.5, interactive=False, alt="集合場所")
case("null is unset", {"latitude": None, "longitude": None, "zoom": None, "pins": None, "interactive": None, "alt": None})
case("latitude and longitude at the edges", {"latitude": -90, "longitude": 180}, latitude=-90, longitude=180)
case("latitude out of range is reported and 0", {"latitude": 90.0001, "longitude": -180.0001}, issues=["latitude", "longitude"])
case("latitude and longitude that are not numbers are reported", {"latitude": "35.6", "longitude": True}, issues=["latitude", "longitude"])
case("-0 is 0", {"latitude": -0.0, "longitude": -0.0, "zoom": -0.0}, zoom=0)
case("zoom at the edges", {"zoom": 20}, zoom=20)
case("zoom below 0 is reported and clamped", {"zoom": -1}, issues=["zoom"], zoom=0)
case("zoom above 20 is reported and clamped", {"zoom": 20.5}, issues=["zoom"], zoom=20)
case("zoom that is not a number is reported and 14", {"zoom": "15"}, issues=["zoom"])
case("alt keeps Japanese, emoji, NFD and variation selectors", {"alt": f"{NFD_GA}❤️🍎"}, alt=f"{NFD_GA}❤️🍎")
case("alt that is not a string is reported", {"alt": 1}, issues=["alt"])
case("an empty alt is the default", {"alt": ""})
P_EMPTY = {"latitude": 1, "longitude": 1, "title": ""}
case("a pin with an empty title is the default", {"pins": [P_EMPTY]}, pins=[pin(0, 1, 1, P_EMPTY)])
P_TOKEN = {"latitude": 1, "longitude": 1, "tint": "@color/none"}
case("a pin tint token not in the theme is reported", {"pins": [P_TOKEN]}, issues=["pins.0.tint"], pins=[pin(0, 1, 1, P_TOKEN)])
P_EDGE = {"latitude": -90, "longitude": 180}
P_EDGE2 = {"latitude": 90, "longitude": -180}
P_NEG0 = {"latitude": -0.0, "longitude": -0.0}
case("pins at the edges and -0", {"pins": [P_EDGE, P_EDGE2, P_NEG0]},
     pins=[pin(0, -90, 180, P_EDGE), pin(1, 90, -180, P_EDGE2), pin(2, 0, 0, P_NEG0)])
case("pin elements that are numbers or bools are reported", {"pins": [1, True]}, issues=["pins.0", "pins.1"])
case("pins that is a string is reported", {"pins": "x"}, issues=["pins"])
case("interactive 1 is not true", {"interactive": 1}, issues=["interactive"])
case("interactive that is not a bool is reported", {"interactive": "no"}, issues=["interactive"])

P0 = {"latitude": 35.0, "longitude": 135.0}
P1 = {"latitude": -33.8688, "longitude": 151.2093, "title": "シドニー", "tint": "#1a73e8", "id": 7}
case("pins with defaults and with title, tint and extra keys", {"pins": [P0, P1]},
     pins=[pin(0, 35.0, 135.0, P0), pin(1, -33.8688, 151.2093, P1, title="シドニー", tint="#1A73E8FF")])
P2 = {"latitude": 0, "longitude": 0, "title": NFD_GA + "❤️"}
case("pin titles keep NFD and variation selectors", {"pins": [P2]}, pins=[pin(0, 0, 0, P2, title=NFD_GA + "❤️")])
BAD = [{"latitude": 1, "longitude": 2}, {"latitude": 91, "longitude": 0}, {"longitude": 0}, "x", None, [1, 2],
       {"latitude": "1", "longitude": 0}, {"latitude": 3, "longitude": 4}]
case("pins that cannot be read are reported and skipped; indexes are not packed", {"pins": BAD},
     issues=["pins.1", "pins.2", "pins.3", "pins.4", "pins.5", "pins.6"],
     pins=[pin(0, 1, 2, BAD[0]), pin(7, 3, 4, BAD[7])])
P3 = {"latitude": 1, "longitude": 1, "title": 5, "tint": "red"}
case("a pin with a bad title or tint is reported and uses the default", {"pins": [P3]}, issues=["pins.0.title", "pins.0.tint"],
     pins=[pin(0, 1, 1, P3)])
P4 = {"latitude": 1, "longitude": 1, "title": None, "tint": None}
case("a pin with null title and tint uses the default", {"pins": [P4]}, pins=[pin(0, 1, 1, P4)])
case("pins that is not an array is reported", {"pins": {"latitude": 1, "longitude": 1}}, issues=["pins"])
case("an empty pins array", {"pins": []})


def many(n):
    return [{"latitude": (i % 180) - 89, "longitude": (i % 360) - 179} for i in range(n)]


def pins_of(lst):
    return [pin(i, p["latitude"], p["longitude"], p) for i, p in enumerate(lst)]


case("499 pins (cap-1)", {"pins": many(499)}, pins=pins_of(many(499)))
case("500 pins (cap)", {"pins": many(500)}, pins=pins_of(many(500)))
M501 = many(500) + ["bad"]
case("501 pins (cap+1) are reported once and the last is not read", {"pins": M501}, issues=["pins"], pins=pins_of(many(500)))
M501B = many(501)
M501B[3] = "bad"
case("501 pins with a bad one: the cap is reported first, then the element", {"pins": M501B}, issues=["pins", "pins.3"],
     pins=[pin(i, q["latitude"], q["longitude"], q) for i, q in enumerate(M501B[:500]) if q != "bad"])

components = {
    "description": "map（地図とピン。仕様 13 節「地図」）の props の解釈。表の形は basic.json と同じ。pins は読めた要素だけで、index は配列の中の番号、"
                   "tint は #RRGGBBAA、item は JSON に書いた要素のまま。issues は invalidProp の場所（props の下）",
    "cases": cases,
}

# ---- 縮尺と置き方 ----

MAX_LAT = 85.05112878


def world(zoom):
    return 256 * 2 ** zoom


def project(lat, lon, zoom):
    size = world(zoom)
    lon = min(max(lon, -180), 180)
    phi = math.radians(min(max(lat, -MAX_LAT), MAX_LAT))
    return ((lon + 180) / 360 * size, (1 - math.log(math.tan(phi) + 1 / math.cos(phi)) / math.pi) / 2 * size)


def point(lat, lon, clat, clon, zoom, w, h):
    size = world(zoom)
    px, py = project(lat, lon, zoom)
    cx, cy = project(clat, clon, zoom)
    dx = px - cx
    if dx > size / 2:
        dx -= size
    elif dx < -size / 2:
        dx += size
    return [w / 2 + dx, h / 2 + (py - cy)]


def contains(p, w, h):
    return 0 <= p[0] <= w and 0 <= p[1] <= h


def lon_span(zoom, w):
    return min(max(w, 0) * 360 / world(zoom), 360)


def lat_span(lat, zoom, h):
    size = world(zoom)
    _, cy = project(lat, 0, zoom)

    def lat_at(y):
        n = math.pi * (1 - 2 * min(max(y, 0), size) / size)
        return math.degrees(math.atan(math.sinh(n)))

    half = max(h, 0) / 2
    return lat_at(cy - half) - lat_at(cy + half)


camera = []


def cam_point(name, lat, lon, clat, clon, zoom, w, h):
    p = point(lat, lon, clat, clon, zoom, w, h)
    camera.append({"name": name, "fn": "point", "coordinate": [lat, lon], "center": [clat, clon], "zoom": zoom, "size": [w, h],
                   "expect": {"point": p, "contains": contains(p, w, h)}})


cam_point("the center is the middle of the frame", 35.6812, 139.7671, 35.6812, 139.7671, 15, 390, 240)
cam_point("east is to the right", 35.6812, 139.7771, 35.6812, 139.7671, 15, 390, 240)
cam_point("north is up", 35.6912, 139.7671, 35.6812, 139.7671, 15, 390, 240)
cam_point("a pin outside the frame is not contained", 35.7, 139.9, 35.6812, 139.7671, 15, 390, 240)
cam_point("zoom 0: the whole world is 256 wide", 0, 180, 0, 0, 0, 256, 256)
cam_point("a pin across 180 degrees is placed on the near side", 0, -179.9, 0, 179.9, 10, 300, 300)
cam_point("a pin across -180 degrees is placed on the near side", 0, 179.9, 0, -179.9, 10, 300, 300)
cam_point("latitudes past the Mercator limit are clamped", 89.9, 0, 85.05112878, 0, 3, 200, 200)
cam_point("the south limit is clamped too", -90, 0, -85.05112878, 0, 3, 200, 200)
cam_point("on the edge of the frame is contained", 0, 0, 0, 0, 4, 0, 0)
cam_point("exactly half the world east is not wrapped", 0, 180, 0, 0, 0, 256, 256)
cam_point("exactly half the world west is not wrapped", 0, -180, 0, 0, 0, 256, 256)
cam_point("fractional zoom", 51.5007, -0.1246, 51.5014, -0.1419, 13.5, 360, 200)


def cam_span(name, lat, zoom, w, h):
    camera.append({"name": name, "fn": "span", "latitude": lat, "zoom": zoom, "size": [w, h],
                   "expect": {"longitude": lon_span(zoom, w), "latitude": lat_span(lat, zoom, h)}})


cam_span("spans at zoom 14 near Tokyo", 35.6812, 14, 390, 240)
cam_span("spans at the equator", 0, 2, 512, 512)
cam_span("the longitude span stops at 360", 0, 0, 1024, 100)
cam_span("an empty frame has no span", 10, 10, 0, 0)
cam_span("a negative size is treated as 0", 10, 10, -5, -5)
cam_span("the latitude span stops at the Mercator limit", 80, 1, 100, 2000)

camera_doc = {
    "description": "地図の縮尺（Web メルカトル。zoom の段で世界の一辺は 256 × 2^zoom）と、ピンを大きさ size（[幅, 高さ]）の枠のどこに置くか（仕様 13 節「地図」。"
                   "JsonUIMapCamera）。point は左上を 0 にした [x, y]、contains は枠の中（両端を含む）か。span は枠に見える経度・緯度の幅（度）。"
                   "浮動小数の計算なので 1e-6 の差まで同じとみなす",
    "cases": camera,
}


def write(path, doc):
    path = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")


write("components/map.json", components)
write("map/camera.json", camera_doc)
print(f"{len(cases)} props cases and {len(camera)} camera cases written")
