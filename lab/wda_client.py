"""最小 WebDriverAgent HTTP 客户端:复刻自动化工具与设备之间的通信层。

只使用标准库;接口路径与开源 WebDriverAgent 一致,可指向 mock_wda 或自有测试真机。
"""
import base64
import json
import urllib.request


class WDAError(RuntimeError):
    pass


class WDAClient:
    def __init__(self, base_url="http://127.0.0.1:8100", timeout=10.0):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.session_id = None

    def _request(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            self.base_url + path, data=data, method=method,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            payload = json.loads(resp.read() or b"{}")
        if isinstance(payload.get("value"), dict) and payload["value"].get("error"):
            raise WDAError(payload["value"]["error"])
        return payload

    def _sid(self):
        if not self.session_id:
            self.start_session()
        return self.session_id

    # --- 设备 / 会话 ---
    def status(self):
        return self._request("GET", "/status")["value"]

    def start_session(self, bundle_id=None):
        caps = {"alwaysMatch": {"bundleId": bundle_id} if bundle_id else {}}
        resp = self._request("POST", "/session", {"capabilities": caps})
        self.session_id = resp.get("sessionId") or resp["value"]["sessionId"]
        return self.session_id

    def launch_app(self, bundle_id):
        return self._request("POST", f"/session/{self._sid()}/wda/apps/launch", {"bundleId": bundle_id})

    def home(self):
        return self._request("POST", "/wda/homescreen")

    # --- 感知 ---
    def screenshot(self):
        return base64.b64decode(self._request("GET", "/screenshot")["value"])

    def source(self):
        return self._request("GET", "/source?format=json")["value"]

    # --- 动作 ---
    def tap(self, x, y):
        return self._request("POST", f"/session/{self._sid()}/wda/tap/0", {"x": x, "y": y})

    def swipe(self, from_x, from_y, to_x, to_y, duration=0.3):
        return self._request(
            "POST", f"/session/{self._sid()}/wda/dragfromtoforduration",
            {"fromX": from_x, "fromY": from_y, "toX": to_x, "toY": to_y, "duration": duration},
        )
