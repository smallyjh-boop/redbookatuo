import json, os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "collector-ios", "analysis"))
import load_sessions


def _mk_session(label, kind):
    # 造一个最简会话:3 个手势
    g = []
    if kind == "bot":
        for i in range(3):
            g.append({"touchId": f"g{i}", "samples": [
                {"t": i*1.0, "x": 195.0, "y": 142.0, "force": 0.0, "majorRadius": 1.0, "type": 0, "phase": 0},
                {"t": i*1.0+0.05, "x": 195.0, "y": 142.0, "force": 0.0, "majorRadius": 1.0, "type": 0, "phase": 3},
            ]})
    else:
        for i in range(3):
            g.append({"touchId": f"g{i}", "samples": [
                {"t": i*1.3, "x": 190.0+i, "y": 140.0+i, "force": 0.0, "majorRadius": 18.0+i, "type": 0, "phase": 0},
                {"t": i*1.3+0.09, "x": 191.0+i, "y": 141.0+i, "force": 0.0, "majorRadius": 22.0-i, "type": 0, "phase": 3},
            ]})
    return {"label": label, "gestures": g, "environment": [
        {"assistiveTouchOn": kind == "bot", "isRecording": False, "vpnActive": False,
         "port8100Open": kind == "bot", "port9096Open": False, "deviceStationary": kind == "bot"}]}


def test_bridge_converts_and_scores():
    bot = load_sessions.to_detection_gestures(_mk_session("agent-wda", "bot"))
    human = load_sessions.to_detection_gestures(_mk_session("human", "human"))
    assert all(x["kind"] == "tap" for x in bot)
    from detection.scorer import score_session
    assert score_session(bot)["score"] > score_session(human)["score"]


def test_env_summary_ratio():
    es = load_sessions.env_summary(_mk_session("agent-wda", "bot"))
    assert es["assistiveTouchOn"] == 1.0 and es["port8100Open"] == 1.0
