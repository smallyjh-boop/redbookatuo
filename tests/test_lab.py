from lab.mock_wda import MockWDAServer
from lab.script_engine import ScriptEngine
from lab.wda_client import WDAClient, WDAError
import pytest


def test_client_against_mock():
    with MockWDAServer() as srv:
        c = WDAClient(srv.url)
        assert c.status()["ready"] is True
        sid = c.start_session("com.example.demo")
        assert sid in srv.device.sessions
        c.launch_app("com.example.other")
        assert srv.device.foreground == "com.example.other"
        assert c.screenshot().startswith(b"\x89PNG")
        c.tap(10, 20)
        c.swipe(0, 0, 0, 100, 0.2)
        kinds = [g["kind"] for g in srv.device.gestures]
        assert kinds == ["tap", "swipe"]
        assert srv.device.gestures[0]["points"][0]["x"] == 10


def test_invalid_session_rejected():
    with MockWDAServer() as srv:
        c = WDAClient(srv.url)
        c.session_id = "bogus"
        with pytest.raises(WDAError):
            c.tap(1, 1)


def test_script_engine_click_text():
    with MockWDAServer() as srv:
        eng = ScriptEngine(WDAClient(srv.url))
        assert eng.find_text("关于本机") == (195.0, 242.0)
        assert eng.click_text("通用") is True
        assert eng.click_text("不存在") is False
        assert len(srv.device.gestures) == 1
