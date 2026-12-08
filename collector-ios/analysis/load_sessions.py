"""把 ASCollector 导出的会话 JSON 转成 detection/ 能吃的手势格式,并打分。

用法:
    python3 collector-ios/analysis/load_sessions.py <会话JSON目录>

每个会话文件 -> detection.scorer.score_session 的输入:
    [{"kind": "tap"|"swipe", "points": [{"t","x","y","force","radius"}, ...]}, ...]
判 tap/swipe 的依据:手势首末点位移是否超过阈值(像素)。
注意:真实检测应同时用 environment 里的环境信号(本脚本一并打印),这里只演示触摸特征打分。
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
from detection.scorer import score_session

SWIPE_MIN_PX = 20.0


def to_detection_gestures(session):
    out = []
    for g in session.get("gestures", []):
        pts = [{"t": s["t"], "x": s["x"], "y": s["y"],
                "force": s.get("force", 0.0), "radius": s.get("majorRadius", 0.0)}
               for s in g.get("samples", [])]
        if len(pts) < 1:
            continue
        disp = math.dist((pts[0]["x"], pts[0]["y"]), (pts[-1]["x"], pts[-1]["y"])) if len(pts) > 1 else 0.0
        out.append({"kind": "swipe" if disp >= SWIPE_MIN_PX else "tap", "points": pts})
    return out


def env_summary(session):
    env = session.get("environment", [])
    if not env:
        return {}
    def ratio(k):
        vals = [e.get(k) for e in env if k in e]
        return sum(1 for v in vals if v) / len(vals) if vals else None
    return {k: ratio(k) for k in ("assistiveTouchOn", "isRecording", "vpnActive",
                                  "port8100Open", "port9096Open", "deviceStationary")}


def main(folder):
    files = sorted(f for f in os.listdir(folder) if f.endswith(".json"))
    if not files:
        print("目录里没有 .json 会话文件")
        return
    for fn in files:
        with open(os.path.join(folder, fn), encoding="utf-8") as f:
            session = json.load(f)
        gestures = to_detection_gestures(session)
        res = score_session(gestures)
        print(f"\n== {fn}  label={session.get('label')}  手势={len(gestures)}")
        print(f"   触摸打分: score={res['score']:.2f} verdict={res['verdict']}")
        for k, v in res["features"].items():
            print(f"       {k:22s} {v:.4f}" if v is not None else f"       {k:22s} n/a")
        es = env_summary(session)
        if es:
            print("   环境信号出现比例:", {k: (round(v, 2) if v is not None else None) for k, v in es.items()})


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
