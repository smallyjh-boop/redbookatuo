"""从触摸事件轨迹中提取自动化特征。

输入格式(与 App 端采集上报的数据结构对应):
    gestures = [{"kind": "tap"|"swipe",
                 "points": [{"t": 秒, "x": pt, "y": pt, "force": float, "radius": float}, ...]}, ...]
"""
import math
from statistics import mean, pstdev


def _cv(values):
    values = list(values)
    if len(values) < 2:
        return None
    m = mean(values)
    return pstdev(values) / m if m > 0 else 0.0


def coord_repeat_ratio(gestures, grid=0.5):
    taps = [g["points"][0] for g in gestures if g["kind"] == "tap"]
    if len(taps) < 2:
        return None
    keys = [(round(p["x"] / grid), round(p["y"] / grid)) for p in taps]
    counts = {}
    for k in keys:
        counts[k] = counts.get(k, 0) + 1
    return sum(1 for k in keys if counts[k] > 1) / len(keys)


def interval_cv(gestures):
    starts = sorted(g["points"][0]["t"] for g in gestures)
    return _cv(b - a for a, b in zip(starts, starts[1:]))


def tap_duration_cv(gestures):
    return _cv(g["points"][-1]["t"] - g["points"][0]["t"] for g in gestures if g["kind"] == "tap")


def radius_std(gestures):
    radii = [p["radius"] for g in gestures for p in g["points"]]
    return pstdev(radii) if len(radii) >= 2 else None


def _path_len(pts):
    return sum(math.dist((a["x"], a["y"]), (b["x"], b["y"])) for a, b in zip(pts, pts[1:]))


def swipe_straightness(gestures):
    vals = []
    for g in gestures:
        if g["kind"] != "swipe" or len(g["points"]) < 3:
            continue
        pts = g["points"]
        length = _path_len(pts)
        if length > 0:
            vals.append(math.dist((pts[0]["x"], pts[0]["y"]), (pts[-1]["x"], pts[-1]["y"])) / length)
    return mean(vals) if vals else None


def swipe_speed_cv(gestures):
    vals = []
    for g in gestures:
        pts = g["points"]
        if g["kind"] != "swipe" or len(pts) < 4:
            continue
        speeds = [math.dist((a["x"], a["y"]), (b["x"], b["y"])) / (b["t"] - a["t"])
                  for a, b in zip(pts, pts[1:]) if b["t"] > a["t"]]
        cv = _cv(speeds)
        if cv is not None:
            vals.append(cv)
    return mean(vals) if vals else None


FEATURES = {
    "coord_repeat_ratio": coord_repeat_ratio,
    "interval_cv": interval_cv,
    "tap_duration_cv": tap_duration_cv,
    "radius_std": radius_std,
    "swipe_straightness": swipe_straightness,
    "swipe_speed_cv": swipe_speed_cv,
}


def extract(gestures):
    return {name: fn(gestures) for name, fn in FEATURES.items()}
