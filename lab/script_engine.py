"""仿 AScript 风格的脚本 API,演示"脚本层 → WDA"的映射关系。"""
import time


def iter_nodes(node):
    yield node
    for child in node.get("children", []):
        yield from iter_nodes(child)


class ScriptEngine:
    def __init__(self, client):
        self.client = client

    def click(self, x, y):
        self.client.tap(x, y)

    def swipe(self, x0, y0, x1, y1, duration=0.3):
        self.client.swipe(x0, y0, x1, y1, duration)

    def sleep(self, seconds):
        time.sleep(seconds)

    def find_text(self, text):
        """在控件树中查找 label/name/value 包含 text 的元素,返回其中心坐标或 None。"""
        for node in iter_nodes(self.client.source()):
            values = (node.get("label"), node.get("name"), node.get("value"))
            if any(v and text in str(v) for v in values):
                r = node["rect"]
                return r["x"] + r["width"] / 2, r["y"] + r["height"] / 2
        return None

    def click_text(self, text):
        pos = self.find_text(text)
        if pos is None:
            return False
        self.click(*pos)
        return True
