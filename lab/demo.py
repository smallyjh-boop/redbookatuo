"""端到端演示:mock 设备 + 脚本引擎 + 检测打分。"""
from detection.scorer import score_session
from detection.simulate import human_session
from lab.mock_wda import MockWDAServer
from lab.script_engine import ScriptEngine
from lab.wda_client import WDAClient


def run_scripted(rounds=8, interval=0.05):
    with MockWDAServer() as srv:
        eng = ScriptEngine(WDAClient(srv.url))
        eng.client.start_session("com.example.demo")
        for _ in range(rounds):
            eng.click_text("通用")
            eng.sleep(interval)
            eng.swipe(195, 600, 195, 200, 0.3)
            eng.sleep(interval)
        return list(srv.device.gestures)


def main():
    scripted = score_session(run_scripted())
    human = score_session(human_session(seed=1))
    for name, res in (("脚本(经 mock WDA)", scripted), ("模拟真人", human)):
        print(f"{name}: score={res['score']:.2f} verdict={res['verdict']}")
        for k, v in res["features"].items():
            print(f"    {k:22s} {v:.4f}" if v is not None else f"    {k:22s} n/a")


if __name__ == "__main__":
    main()
