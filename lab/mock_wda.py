"""模拟 WDA 服务端。

收到 tap / drag 请求后,按照 XCTest 合成事件的典型方式生成触摸轨迹并记录:
固定按压时长、常量触摸半径、直线匀速滑动。记录结果供 detection 模块分析。
"""
import base64
import json
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# 一个通用的演示界面(类似系统设置页),不涉及任何真实 App。
DEMO_TREE = {
    "type": "XCUIElementTypeApplication", "label": "DemoApp",
    "rect": {"x": 0, "y": 0, "width": 390, "height": 844},
    "children": [
        {"type": "XCUIElementTypeButton", "label": "通用", "rect": {"x": 16, "y": 120, "width": 358, "height": 44}, "children": []},
        {"type": "XCUIElementTypeButton", "label": "显示与亮度", "rect": {"x": 16, "y": 170, "width": 358, "height": 44}, "children": []},
        {"type": "XCUIElementTypeButton", "label": "关于本机", "rect": {"x": 16, "y": 220, "width": 358, "height": 44}, "children": []},
    ],
}

# 1x1 透明 PNG
_PNG = base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)).decode()

TAP_DURATION = 0.05      # 合成点击的固定按压时长(秒)
SAMPLE_INTERVAL = 1 / 60  # 滑动采样间隔
SYNTH_RADIUS = 1.0       # 合成触摸的常量半径(真机数值需实测)


def synth_tap(t0, x, y):
    return {"kind": "tap", "points": [
        {"t": t0, "x": x, "y": y, "force": 0.0, "radius": SYNTH_RADIUS},
        {"t": t0 + TAP_DURATION, "x": x, "y": y, "force": 0.0, "radius": SYNTH_RADIUS},
    ]}


def synth_swipe(t0, x0, y0, x1, y1, duration):
    n = max(2, int(duration / SAMPLE_INTERVAL) + 1)
    pts = []
    for i in range(n):
        f = i / (n - 1)
        pts.append({"t": t0 + f * duration, "x": x0 + (x1 - x0) * f, "y": y0 + (y1 - y0) * f,
                    "force": 0.0, "radius": SYNTH_RADIUS})
    return {"kind": "swipe", "points": pts}


class MockDevice:
    def __init__(self):
        self.gestures = []
        self.sessions = set()
        self.foreground = "com.example.demo"
        self.lock = threading.Lock()

    def record(self, gesture):
        with self.lock:
            self.gestures.append(gesture)


def _make_handler(device):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, value, extra=None):
            body = {"value": value, "sessionId": None, **(extra or {})}
            raw = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _error(self, msg):
            self._send({"error": msg})

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}")

        def _session_ok(self, parts):
            return len(parts) > 1 and parts[1] in device.sessions

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/status":
                self._send({"ready": True, "build": {"productBundleIdentifier": "mock.wda"}})
            elif path == "/screenshot":
                self._send(_PNG)
            elif path == "/source":
                self._send(DEMO_TREE)
            else:
                self._error(f"unknown command {path}")

        def do_POST(self):
            path = self.path.split("?")[0]
            parts = path.strip("/").split("/")
            body = self._body()
            now = time.monotonic()
            if path == "/session":
                sid = uuid.uuid4().hex
                device.sessions.add(sid)
                self._send({"sessionId": sid}, {"sessionId": sid})
            elif path == "/wda/homescreen":
                device.foreground = "com.apple.springboard"
                self._send(None)
            elif not self._session_ok(parts):
                self._error("invalid session id")
            elif path.endswith("/wda/tap/0"):
                device.record(synth_tap(now, float(body["x"]), float(body["y"])))
                self._send(None)
            elif path.endswith("/wda/dragfromtoforduration"):
                device.record(synth_swipe(now, float(body["fromX"]), float(body["fromY"]),
                                          float(body["toX"]), float(body["toY"]),
                                          float(body.get("duration", 0.3))))
                self._send(None)
            elif path.endswith("/wda/apps/launch"):
                device.foreground = body["bundleId"]
                self._send(None)
            else:
                self._error(f"unknown command {path}")

    return Handler


class MockWDAServer:
    """用法:with MockWDAServer() as srv: WDAClient(srv.url) ..."""

    def __init__(self, host="127.0.0.1", port=0):
        self.device = MockDevice()
        self.httpd = ThreadingHTTPServer((host, port), _make_handler(self.device))
        self.url = f"http://{host}:{self.httpd.server_address[1]}"
        self._thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()
