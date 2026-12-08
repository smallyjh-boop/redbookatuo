from detection.features import extract
from detection.scorer import score_session
from detection.simulate import bot_session, human_session
from lab.demo import run_scripted


def test_human_sessions_not_flagged():
    for seed in range(20):
        assert score_session(human_session(seed))["verdict"] == "likely_human"


def test_plain_bot_flagged():
    assert score_session(bot_session(0))["verdict"] == "likely_automation"


def test_jittered_bot_still_flagged():
    # 只对坐标和间隔加随机,触摸半径/滑动轨迹仍暴露合成特征
    res = score_session(bot_session(0, coord_jitter=8, interval_jitter=0.5))
    assert res["verdict"] in ("likely_automation", "suspicious")
    assert res["contributions"]["radius_std"] == 1.0
    assert res["contributions"]["swipe_straightness"] == 1.0


def test_end_to_end_mock_wda_flagged():
    assert score_session(run_scripted(rounds=4, interval=0.01))["verdict"] == "likely_automation"


def test_features_handle_empty():
    assert all(v is None for v in extract([]).values())
    assert score_session([])["score"] == 0.0
