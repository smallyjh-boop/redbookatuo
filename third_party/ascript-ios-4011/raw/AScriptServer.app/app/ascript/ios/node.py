from ascript.ios.wdapy._base import BaseClient
from ascript.ios.wdapy._node import Selector as wda_selector, Element
from ascript.ios import system
from ascript.ios.wdapy import _proto
import xml.etree.ElementTree as _ET
import re as _re
import time as _time


class _Sel:
    ATTR = 0
    SHIP = 1
    ACTION = 2
    NODE = 4

    def __init__(self, mode: int, key: str, value: object, match: int = -1):
        self.mode = mode
        self.key = key
        self.value = value
        self.match = match

    def _make(self):
        xp = ""
        if self.mode == _Sel.ATTR:
            if self.match == Selector.MODE_CONTAINS:
                xp = f'[contains(@{self.key},"{self.value}")]'
            elif self.match == Selector.MODE_GREATER:
                xp = f'[@{self.key}>"{self.value}"]'
            elif self.match == Selector.MODE_LESS:
                xp = f'[@{self.key}<"{self.value}"]'
            else:
                xp = f'[@{self.key}="{self.value}"]'
        elif self.mode == _Sel.SHIP:
            if self.key == "parent":
                if self.value == 0:
                    xp = "/ancestor::*"
                else:
                    for i in range(self.value):
                        xp = xp + '/..'
            elif self.key == "child":
                print(self.value)
                if self.value == 0:
                    xp = xp + '/*'
                elif self.value < 0:
                    xp = f'/*[last() + {self.value + 1}]'
                elif self.value > 0:
                    xp = f'/*[{self.value}]'
            elif self.key == "brother":
                if self.value == 0:
                    xp = f"/../*"
                elif self.value >= 1:
                    xp = f"/../*[{self.value}]"
                elif self.value <= -1:
                    xp = f"/../*[last() + {self.value + 1}]"
                elif 0 < self.value < 1:
                    formatted_str = "{:.1f}".format(self.value)
                    integer_part, decimal_part = formatted_str.split('.')
                    xp = f"/preceding-sibling::*{decimal_part}"
                    pass
                elif -1 < self.value < 0:
                    formatted_str = "{:.1f}".format(self.value)
                    integer_part, decimal_part = formatted_str.split('.')
                    xp = f"/following-sibling::*{decimal_part}"
                    pass

        # print("xp")

        return xp


def _coerce_bool(v):
    """把 visible/enabled/selected/focused/accessible 等布尔条件入参统一成 bool。
    ★ 关键修复:页面测试 UI 经 find_with_dict 传的是【字符串】("True"/"False"),
      旧 `if value:` 对非空字符串恒为真 → "False" 也被当 True → 永远生成 ="true" →
      对 visible=False 的元素无论点 True/False 都匹配不到。
    规则:"false"/"0"/"no"/"none"/"" 当 False(忽略大小写),其余按 bool()。"""
    if isinstance(v, str):
        return v.strip().lower() not in ("false", "0", "no", "none", "")
    return bool(v)


class Selector:
    MODE_EQUAL = 0  # 相同
    MODE_CONTAINS = 1
    MODE_MATCHES = 2
    MODE_GREATER = 3  # 大于
    MODE_LESS = 4  # 小于
    MODE_TRAIT = 5  # AX traits 位包含:(控件traits & 期望位) == 期望位

    # AX traits 名→位(UIAccessibilityTraits 标准位值);.trait("button") 用
    _TRAIT_BITS = {
        'button': 1, 'link': 2, 'image': 4, 'selected': 8, 'playssound': 16,
        'keyboardkey': 32, 'statictext': 64, 'summary': 128, 'disabled': 256,
        'notenabled': 256, 'updatesfreq': 512, 'mediasession': 1024,
        'adjustable': 2048, 'directinteraction': 4096, 'pageturn': 8192, 'header': 65536,
    }

    MODE_CLICK_ACCESS = 0
    MODE_CLICK_XY = 1

    MODE_SCROLL_VISIBLE = "visible"
    MODE_SCROLL_LEFT = "left"
    MODE_SCROLL_RIGHT = "right"
    MODE_SCROLL_UP = "up"
    MODE_SCROLL_DOWN = "down"

    # ★ 检索模式常量(构造参数 Selector(mode=...) 用)
    SIMPLE = 0    # 简单 = deviceElement 焦点窗口(自动跨进程,日常,快)
    POINT = 1     # 点探测 = 指定坐标 xy 所在窗口(精准浮层),需 xy=(x,y)
    COMPLEX = 2   # 复杂 = 网格多窗口合并(浮层+跨进程全要,慢)
    VISIBLE = 3   # 可见 = 屏幕网格打点只取可见控件(大列表如微信秒回,扁平无关系)
    _MODE_STR = {0: "smart", 1: "point", 2: "full", 3: "visible"}

    def __init__(self, mode=SIMPLE, xy=None, maxDepth=0, maxChildren=30, step=0):
        self.selector = {}
        self.click_action = None
        self.scroll_action = None
        self.set_text_action = None
        self.clear_text_action = None
        self._xpath = None
        self.package_name = None
        self.package_name_match = None
        self.sel = []
        # mode 可传常量(int SIMPLE/POINT/COMPLEX)或字符串;统一成内部字符串 smart/point/full
        self._mode = Selector._MODE_STR.get(mode, mode) if isinstance(mode, int) else (mode or "smart")
        self._xy = xy   # POINT(点模式)坐标 (x, y),px。Selector(Selector.POINT, xy=(x,y)) = 直取该点控件
        # ★ 整树快照上限(透传到 native fetchSnapshot):maxDepth、maxChildren。
        #   默认 maxChildren=30 让大列表(微信)find 秒回;maxDepth=0=不限。0=不限。可覆盖:Selector(maxChildren=0) 取全部子节点。
        #   注意:maxChildren=30 时匹配不到"某节点第 31 个及以后的直接子节点"。
        self._max_depth = maxDepth
        self._max_children = maxChildren
        # ★ 可见模式(VISIBLE)网格探测步长(px),0=用 native 默认(40)。仅 mode=visible 生效。
        self._step = step

    def find_with_dict(self, client, kv: list, max_nums: int = 99999, timeout=None):
        self.selector = {}
        print(kv)
        for sel in kv:
            method = getattr(self, sel['key'], None)
            v = sel["params"]
            if method is not None and callable(method):
                if isinstance(v, list):
                    method(*v)
                else:
                    method(v)

        if max_nums > 1:
            return self.find_all(client, timeout=timeout)[:max_nums]
        else:
            return [self.find(client, timeout=timeout)]

    # ★ 等控件出现:轮询每次的 sleep(秒)
    _WAIT_POLL = 0.3

    def find(self, client=system.client, timeout=None):
        """找一个。timeout=等控件出现的最长**毫秒**数(轮询直到命中);None/0=不等待,单次检索(老行为)。
        没找到返回 None。"""
        if timeout and timeout > 0:
            deadline = _time.time() + timeout / 1000.0   # ms→s
            while True:
                elements = self.find_work(client=client, num=1)
                if elements and len(elements) > 0 and elements[0]:
                    self.append_action([elements[0]])
                    return elements[0]
                if _time.time() >= deadline:
                    return None
                _time.sleep(Selector._WAIT_POLL)
        elements = self.find_work(client=client, num=1)
        if elements and len(elements) > 0:
            self.append_action([elements[0]])
            return elements[0]

    def find_all(self, client=system.client, timeout=None):
        """找全部。timeout=等控件出现的最长**毫秒**数(轮询到至少一个就返回当时全部);None/0=不等待。"""
        if timeout and timeout > 0:
            deadline = _time.time() + timeout / 1000.0   # ms→s
            while True:
                elements = self.find_work(client)
                if elements and len(elements) > 0:
                    self.append_action(elements)
                    return elements
                if _time.time() >= deadline:
                    return elements or []
                _time.sleep(Selector._WAIT_POLL)
        elements = self.find_work(client)
        self.append_action(elements)
        return elements

    def find_work(self, client=system.client, num: int = -1):

        # ★ 点模式 Selector(Selector.POINT, xy=(px,px)):直查该点控件(px→pt),零 dump。
        #   若同时带属性条件(.name/.label/.type 等)→ 当校验过滤:命中的点控件还要满足条件才返回。
        if self._mode == "point" and self._xy:
            sc = client.scale or 1
            data = client.element_at_point(int(self._xy[0] / sc), int(self._xy[1] / sc))
            if not data:
                return []
            if self.sel and not self._at_attr_match(data):
                return []
            return [Element(client, data.get("ELEMENT"), attrs=data)]

        if self.package_name:
            if self.package_name_match == Selector.MODE_EQUAL:
                if client.app_current().bundle_id != self.package_name:
                    return None
            else:
                if self.package_name not in client.app_current().bundle_id:
                    return None

        if self._xpath:
            return wda_selector(client, xpath=self._xpath, mode=self._mode, xy=self._xy,
                                max_depth=self._max_depth, max_children=self._max_children, step=self._step).find_all(num=num)

        if len(self.sel) < 1:
            if num == 1:
                return wda_selector(client, xpath="(//*)[1]", mode=self._mode, xy=self._xy,
                                    max_depth=self._max_depth, max_children=self._max_children, step=self._step).find_all(num=num)
            else:
                return wda_selector(client, xpath="//*", mode=self._mode, xy=self._xy,
                                    max_depth=self._max_depth, max_children=self._max_children, step=self._step).find_all(num=num)

        # ★ 混合:含关系/正则/traits 位/数值比较(大于小于)/childCount → Python 树匹配
        #   (native 匹配器只支持 equals/contains,做不了关系轴/正则/位运算/数值比较/子项计数);纯 equals/contains → 仍走 native。
        if any(s.mode == _Sel.SHIP
               or getattr(s, 'match', -1) in (Selector.MODE_MATCHES, Selector.MODE_TRAIT,
                                              Selector.MODE_GREATER, Selector.MODE_LESS)
               or getattr(s, 'key', '') == 'childCount'
               for s in self.sel):
            return self._python_match(client, num)

        return wda_selector(client, xpath=self._make_xpath(), mode=self._mode, xy=self._xy,
                            max_depth=self._max_depth, max_children=self._max_children, step=self._step).find_all(num=num)
        # self._make_xpath()
        # return []

    def _python_match(self, client, num):
        """含关系(child/brother/parent)的选择器:在 source XML 树上做属性过滤 + 关系导航。
        与 native 同源(同一棵 source(mode) 树),仅关系轴 native 不支持,这里用 Python 走。
        结果 Element 预填属性(同富 find),不再逐属性请求。"""
        try:
            xy = self._xy or (0, 0)
            # 关系匹配同源:同样套用 深度/子项 上限(子项=50 让大列表树小、关系匹配也快);可见模式带步长
            xml = client.source(self._max_depth, self._mode, xy[0], xy[1], self._step, 0, self._max_children)
            root = _ET.fromstring(xml)
        except Exception as e:
            print("python_match err:" + str(e))
            return []
        pmap = {c: p for p in root.iter() for c in p}
        nodes = None
        for s in self.sel:
            if s.mode == _Sel.SHIP:
                if nodes is None:
                    nodes = list(root.iter())
                nodes = _ios_navigate(nodes, s, pmap)
            else:   # ATTR / NODE → 属性过滤
                if nodes is None:
                    nodes = [e for e in root.iter() if _ios_attr_match(e, s)]
                else:
                    nodes = [e for e in nodes if _ios_attr_match(e, s)]
        nodes = nodes or []
        # 去重保序
        seen = set()
        uniq = []
        for n in nodes:
            if id(n) not in seen:
                seen.add(id(n))
                uniq.append(n)
        nodes = uniq
        if num == 1:
            nodes = nodes[:1]
        elif num and num > 1:
            nodes = nodes[:num]
        res = []
        for n in nodes:
            a = _ios_node_attrs(n)
            res.append(Element(client, a.get('ELEMENT'), attrs=a))
        return res

    def _at_attr_match(self, attrs):
        """at 点查找的属性校验:对单个点控件的 attrs dict 逐条验证 self.sel(关系条件跳过)。
        全满足返 True。支持 精确/包含(MODE_CONTAINS)/正则(MODE_MATCHES)。"""
        for s in self.sel:
            if s.mode == _Sel.SHIP:
                continue  # 关系条件(child/parent/brother)对单点元素不适用,跳过
            av = attrs.get(s.key)
            if av is not None and s.key in ('visible', 'enabled', 'selected', 'focused', 'accessible'):
                # Native hit-test JSON contains bools; selector conditions use XML strings.
                av = 'true' if _coerce_bool(av) else 'false'
            else:
                av = '' if av is None else str(av)
            val = str(s.value)
            m = getattr(s, 'match', Selector.MODE_EQUAL)
            if m == Selector.MODE_CONTAINS:
                if val not in av:
                    return False
            elif m == Selector.MODE_MATCHES:
                try:
                    if _re.search(val, av) is None:
                        return False
                except Exception:
                    return False
            elif m == Selector.MODE_TRAIT:
                try:
                    if (int(float(av or 0)) & int(s.value)) != int(s.value):
                        return False
                except Exception:
                    return False
            else:
                if av != val:
                    return False
        return True

    def _make_xpath(self):
        xpath = ""
        for sel in self.sel:
            if xpath == "" and sel.mode == _Sel.ATTR:
                xpath = "//*"
            xpath = xpath + sel._make()
        # print("xpath组合:", xpath)
        return xpath

    def append_action(self, elements):
        # 逐个动作 best-effort:某动作出错(如 scroll 在不可滚元素)不影响其它动作和查找结果返回
        for element in elements:
            if element is None:
                continue
            if self.click_action == Selector.MODE_CLICK_XY or self.click_action == Selector.MODE_CLICK_ACCESS:
                try:
                    element.tap()   # 坐标点控件中心(合成触摸)
                except Exception as e:
                    print("action tap err:" + str(e))

            if self.scroll_action:
                try:
                    element.scroll(self.scroll_action["mode"], self.scroll_action["distance"])
                except Exception as e:
                    print("action scroll err:" + str(e))

            if self.clear_text_action:
                try:
                    element.clear_text()
                except Exception as e:
                    print("action clear err:" + str(e))

            if self.set_text_action is not None:
                try:
                    if self.set_text_action == "":
                        element.clear_text()
                    else:
                        element.set_text(self.set_text_action)
                except Exception as e:
                    print("action input err:" + str(e))

    @staticmethod
    def xml():
        return system.client.source()

    def node(self, value, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.NODE, key="value", value=value, match=mode))
        return self

    def value(self, value, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="value", value=value, match=mode))
        return self

    def name(self, value: str, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="name", value=value, match=mode))
        return self

    def label(self, value: str, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="label", value=value, match=mode))
        return self

    def type(self, value, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="type", value=value, match=mode))
        return self

    def trait(self, value):
        """按 AX 特征位匹配:控件 traits 含该位即命中(包含语义)。
        value 可传名字("button"/"link"/"image"/"selected"/"staticText"/"header"/"disabled"/"adjustable"...)
        或位数字(1/2/4/...)。多位则要求全部包含。"""
        if value is None:
            return self
        if isinstance(value, str):
            bit = Selector._TRAIT_BITS.get(value.strip().lower())
            if bit is None:
                try:
                    bit = int(value)
                except Exception:
                    return self
        else:
            try:
                bit = int(value)
            except Exception:
                return self
        if bit <= 0:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="traits", value=bit, match=Selector.MODE_TRAIT))
        return self

    def childCount(self, value, mode=MODE_EQUAL):
        """按直接子节点数匹配。mode 默认相等;可用 MODE_GREATER/MODE_LESS。
        如 .childCount(0)=叶子节点、.childCount(0, MODE_GREATER)=有子节点的容器。"""
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="childCount", value=value, match=mode))
        return self

    def title(self, value: str, mode=MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="title", value=value, match=mode))
        return self

    def selected(self, value: bool):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="selected", value=("true" if _coerce_bool(value) else "false")))
        return self

    def focused(self, value: bool):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="focused", value=("true" if _coerce_bool(value) else "false")))
        return self

    def visible(self, value: bool):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="visible", value=("true" if _coerce_bool(value) else "false")))
        return self

    def enabled(self, value: bool):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="enabled", value=("true" if _coerce_bool(value) else "false")))
        return self

    def accessible(self, value: bool):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="accessible", value=("true" if _coerce_bool(value) else "false")))
        return self

    def index(self, value: int, mode: int = MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="index", value=value, match=mode))
        return self

    def x(self, value: int, mode: int = MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="x", value=value, match=mode))
        return self

    def y(self, value: int, mode: int = MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="y", value=value, match=mode))
        return self

    def width(self, value: int, mode: int = MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="width", value=value, match=mode))
        return self

    def height(self, value: int, mode: int = MODE_EQUAL):
        if value is None:
            return self
        self.sel.append(_Sel(mode=_Sel.ATTR, key="height", value=value, match=mode))
        return self

    def child(self, value: float = 0):
        if value is None:
            return self
        try:
            value = float(value)   # 页面/字符串入参 → 数字,避免 _make 里 str 比 int 崩
        except (ValueError, TypeError):
            value = 0
        self.sel.append(_Sel(mode=_Sel.SHIP, key="child", value=value))
        return self

    def parent(self, value: int = 1):
        # ★ 无参/空 → 爸爸(1 层);0 → 所有父辈;n → 上 n 层(1=爸爸,2=爷爷)
        if value is None:
            return self
        try:
            value = int(float(value))
        except (ValueError, TypeError):
            value = 1
        self.sel.append(_Sel(mode=_Sel.SHIP, key="parent", value=value))
        return self

    def brother(self, value: float = 0):
        if value is None:
            return self
        try:
            value = float(value)
        except (ValueError, TypeError):
            value = 0
        self.sel.append(_Sel(mode=_Sel.SHIP, key="brother", value=value))
        return self

    def xpath(self, value: str):
        if value is None:
            return self
        self._xpath = value
        return self

    def predicate(self, value: str):
        self.selector["predicate"] = value
        return self

    def click(self, mode=MODE_CLICK_XY):
        # 页面传空 "" → 默认坐标点(MODE_CLICK_XY);否则 append_action 判断 click_action==1 不成立 → 不触发 tap
        if mode is None or mode == "":
            mode = Selector.MODE_CLICK_XY
        self.click_action = mode
        return self

    def scroll(self, mode=MODE_SCROLL_VISIBLE, distance: float = 1.0):
        if mode is None or mode == "":
            mode = Selector.MODE_SCROLL_VISIBLE
        try:
            distance = float(distance)
        except (ValueError, TypeError):
            distance = 1.0
        self.scroll_action = {"mode": mode, "distance": distance}
        return self

    def input(self, value):
        if value is None:
            return self
        self.set_text_action = value
        return self

    def clear_text(self, *args):
        self.clear_text_action = 1
        return self

    def package(self, value, mode=MODE_EQUAL):
        self.package_name = value
        self.package_name_match = mode
        return self

    # 检索模式常量(链式 .mode() 用)
    def mode(self, m, xy=None):
        """设检索模式(也可用构造参数 Selector(mode=..., xy=...))。链式。
        m:Selector.SIMPLE/COMPLEX/POINT(int)或 "smart"/"full"/"point";POINT 需 xy=(x,y)。"""
        if m is not None:
            self._mode = Selector._MODE_STR.get(m, m) if isinstance(m, int) else m
        if xy is not None:
            self._xy = xy
        return self

    def xy(self, x, y=None):
        """点探测:以 (x,y) 所在窗口为根 dump 再 find,**自动切 POINT 模式**(xy 只在 point 模式有意义)。链式。
        用法:Selector().xy(100,200).name("xxx").find() 或 Selector().xy((100,200)).find()。"""
        if y is None and isinstance(x, (tuple, list)) and len(x) >= 2:
            x, y = x[0], x[1]
        self._xy = (x, y)
        self._mode = "point"
        return self


class Node(Element):
    # http://127.0.0.1:58817/session/A93BC308-3B79-42D0-B13C-240DA9D3D953/element/BF000000-0000-0000-2000-000000000000/attribute/rect
    def __init__(self, session: BaseClient, id: str):
        super().__init__(session, id)

    @staticmethod
    def at(x, y, client=None):
        """★ 直查:返回屏幕 (x,y) 处最深可点控件的 Element(已预填属性,可直接 .tap()/.text 等)。
        零 dump、零撒点——给坐标直接拿那个控件,不经"先 dump 再筛"。该点无控件返回 None。
        坐标单位 px(与 action.tap/click 一致),内部 / scale 转 pt 再查。用法:Node.at(100, 200).tap()。"""
        client = client or system.client
        sc = client.scale or 1
        data = client.element_at_point(int(x / sc), int(y / sc))
        if not data:
            return None
        return Element(client, data.get("ELEMENT"), attrs=data)


# ===== Python 树匹配 helper(含关系的选择器走这里;纯属性仍走 native)=====
def _ios_node_attrs(e):
    a = e.attrib
    def _n(k):
        try:
            return float(a.get(k, 0) or 0)
        except Exception:
            return 0.0
    return {
        'type': a.get('type') or e.tag,
        'name': a.get('name'), 'label': a.get('label'), 'value': a.get('value'),
        'title': a.get('title'),
        'enabled': a.get('enabled') == 'true', 'selected': a.get('selected') == 'true',
        'focused': a.get('focused') == 'true', 'visible': a.get('visible') == 'true',
        'x': _n('x'), 'y': _n('y'), 'width': _n('width'), 'height': _n('height'),
        'index': int(_n('index')),
        'ELEMENT': a.get('private_uuid') or '',
    }


def _ios_attr_match(e, s):
    key = s.key
    if key == 'childCount':
        av = str(len(list(e)))   # 直接子节点数(从树上现数)
    else:
        av = e.attrib.get(key)
        if av is None and key == 'type':
            av = e.tag
        av = av or ''
    val = s.value
    m = getattr(s, 'match', Selector.MODE_EQUAL)
    if m == Selector.MODE_CONTAINS:
        return str(val) in av
    if m == Selector.MODE_MATCHES:
        try:
            return _re.search(str(val), av) is not None
        except Exception:
            return False
    if m == Selector.MODE_GREATER:
        try:
            return float(av) > float(val)
        except Exception:
            return False
    if m == Selector.MODE_LESS:
        try:
            return float(av) < float(val)
        except Exception:
            return False
    if m == Selector.MODE_TRAIT:
        try:
            return (int(float(av or 0)) & int(val)) == int(val)
        except Exception:
            return False
    return av == str(val)


def _ios_navigate(nodes, s, pmap):
    # 语义按文档:
    #  child : 0=全部子;n(>0)=第n个(1基);负=倒数,-1=倒数第二 → 0基 index=count-1+v
    #  parent: 0=所有父辈;n=上n层(1=爸爸,2=爷爷)
    #  brother: 0=所有兄弟【含本身】;n(>0)=第n个(1=大哥);-1=老小(最后);
    #           0.1=最近的哥(前驱),-0.1=最近的弟(后继)
    out = []
    key = s.key
    v = s.value
    for n in nodes:
        if key == 'child':
            kids = list(n)
            cnt = len(kids)
            if v == 0:
                out += kids
            elif v >= 1:
                iv = int(v)
                if 1 <= iv <= cnt:
                    out.append(kids[iv - 1])
            else:  # 负:-1=倒数第二
                idx = cnt - 1 + int(v)
                if 0 <= idx < cnt:
                    out.append(kids[idx])
        elif key == 'parent':
            iv = int(v)
            if iv == 0:
                p = pmap.get(n)
                while p is not None:
                    out.append(p)
                    p = pmap.get(p)
            else:
                cur = n
                for _ in range(iv):
                    cur = pmap.get(cur)
                    if cur is None:
                        break
                if cur is not None:
                    out.append(cur)
        elif key == 'brother':
            p = pmap.get(n)
            if p is None:
                continue
            sibs = list(p)
            cnt = len(sibs)
            try:
                idx = sibs.index(n)
            except ValueError:
                idx = -1
            if v == 0:
                out += sibs                 # 含本身
            elif v >= 1:
                iv = int(v)
                if 1 <= iv <= cnt:
                    out.append(sibs[iv - 1])
            elif v <= -1:
                j = cnt + int(v)            # -1=老小(最后)
                if 0 <= j < cnt:
                    out.append(sibs[j])
            elif idx >= 0:                  # 小数:前驱/后继
                dec = int(round(abs(v) * 10))
                j = idx - dec if v > 0 else idx + dec
                if 0 <= j < cnt:
                    out.append(sibs[j])
    return out
