"""启发式自动化风险评分。阈值为示例值,必须用自有真机 + 真人样本标定后再使用。"""
from detection.features import extract


def _clamp(v):
    return max(0.0, min(1.0, v))


# 特征 -> (权重, 将特征值映射为 0~1 可疑度的函数)
RULES = {
    "coord_repeat_ratio": (1.0, lambda v: _clamp(v)),
    "interval_cv":        (1.0, lambda v: _clamp((0.5 - v) / 0.5)),
    "tap_duration_cv":    (1.0, lambda v: _clamp((0.3 - v) / 0.3)),
    "radius_std":         (1.5, lambda v: _clamp((1.0 - v) / 1.0)),
    "swipe_straightness": (1.0, lambda v: _clamp((v - 0.97) / 0.03)),
    "swipe_speed_cv":     (1.0, lambda v: _clamp((0.4 - v) / 0.4)),
}

THRESHOLD_AUTOMATION = 0.7
THRESHOLD_SUSPICIOUS = 0.4


def score_session(gestures):
    features = extract(gestures)
    total = weight = 0.0
    contributions = {}
    for name, (w, fn) in RULES.items():
        v = features.get(name)
        if v is None:
            continue
        s = fn(v)
        contributions[name] = s
        total += w * s
        weight += w
    score = total / weight if weight else 0.0
    if score >= THRESHOLD_AUTOMATION:
        verdict = "likely_automation"
    elif score >= THRESHOLD_SUSPICIOUS:
        verdict = "suspicious"
    else:
        verdict = "likely_human"
    return {"score": score, "verdict": verdict, "features": features, "contributions": contributions}
