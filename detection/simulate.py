"""生成用于测试/演示的触摸轨迹。仅为统计上的近似,不能替代真机采集数据。"""
import math
import random


def _human_tap(rng, t0, tx, ty):
    x, y = rng.gauss(tx, 6), rng.gauss(ty, 6)
    dur = rng.lognormvariate(math.log(0.09), 0.35)
    n = max(2, int(dur * 60))
    base_r = rng.gauss(20, 3)
    pts = [{"t": t0 + dur * i / (n - 1), "x": x + rng.gauss(0, 0.4), "y": y + rng.gauss(0, 0.4),
            "force": 0.0, "radius": max(5.0, base_r + rng.gauss(0, 1.5))} for i in range(n)]
    return {"kind": "tap", "points": pts}


def _human_swipe(rng, t0, x0, y0, x1, y1):
    dur = rng.uniform(0.18, 0.4)
    n = max(4, int(dur * 120))
    bend = rng.gauss(0, 25)                     # 拇指弧线
    mx, my = (x0 + x1) / 2 + bend, (y0 + y1) / 2
    base_r = rng.gauss(22, 3)
    pts = []
    for i in range(n):
        u = i / (n - 1)
        f = (1 - math.cos(math.pi * u)) / 2      # 先加速后减速
        x = (1 - f) ** 2 * x0 + 2 * (1 - f) * f * mx + f ** 2 * x1
        y = (1 - f) ** 2 * y0 + 2 * (1 - f) * f * my + f ** 2 * y1
        pts.append({"t": t0 + dur * u, "x": x + rng.gauss(0, 1.0), "y": y + rng.gauss(0, 1.0),
                    "force": 0.0, "radius": max(5.0, base_r + rng.gauss(0, 2))})
    return {"kind": "swipe", "points": pts}


def human_session(seed=0, rounds=10):
    rng = random.Random(seed)
    t, out = 0.0, []
    for _ in range(rounds):
        out.append(_human_tap(rng, t, 195, 142))
        t += rng.lognormvariate(math.log(1.2), 0.6)
        out.append(_human_swipe(rng, t, rng.gauss(195, 15), rng.gauss(600, 20),
                                rng.gauss(200, 15), rng.gauss(200, 20)))
        t += rng.lognormvariate(math.log(2.0), 0.7)
    return out


def bot_session(seed=0, rounds=10, coord_jitter=0.0, interval_jitter=0.0):
    """模拟 WDA 合成事件的脚本会话;可加坐标/间隔抖动,模拟常见的"随机化"绕过手段。"""
    from lab.mock_wda import synth_swipe, synth_tap
    rng = random.Random(seed)
    t, out = 0.0, []
    for _ in range(rounds):
        out.append(synth_tap(t, 195 + rng.uniform(-coord_jitter, coord_jitter),
                             142 + rng.uniform(-coord_jitter, coord_jitter)))
        t += 1.0 + rng.uniform(-interval_jitter, interval_jitter)
        out.append(synth_swipe(t, 195, 600, 195, 200, 0.3))
        t += 2.0 + rng.uniform(-interval_jitter, interval_jitter)
    return out
