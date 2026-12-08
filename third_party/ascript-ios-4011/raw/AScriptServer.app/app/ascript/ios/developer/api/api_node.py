import json
import os
import sys
import time

from ascript.ios.developer.api import dao
from ascript.ios.node import Selector, Node
from ascript.ios.system import client

current_dir = os.path.dirname(os.path.realpath(sys.argv[0]))


def api_node_dump_config(args):
    ex_attrs = None
    if "ex_attrs" in args:
        ex_attrs = args['ex_attrs']

    other_filter = 1
    if "other_filter" in args:
        other_filter = args['other_filter']

    timeout = 60
    if "timeout" in args:
        timeout = args['timeout']

    data = client.souce_config(ex_attrs, other_filter, timeout)

    return dao.api_result_for_oc(data=dao.api_result_json(data=True))


def api_get_node_dump_config(args):
    data = client.get_souce_config()
    print(data, type(data))
    return dao.api_result_for_oc(data=dao.api_result_json(data=data))


def api_node_dump(args):
    try:
        # ★ 多模式:mode=smart(默认)/point/full;point 需 x/y
        mode = args.get('mode') or 'smart'
        x = float(args.get('x') or 0)
        y = float(args.get('y') or 0)
        step = float(args.get('step') or 0)

        if 'selector' in args:
            selector = args["selector"]
            return dao.api_result_for_oc(data=dao.api_result_json(data=api_selector(client, selector, mode, step, x, y)))

        depth = 0
        if 'depth' in args and len(args['depth']) > 0:
            depth = int(args['depth'])

        # HTTP point queries use physical pixels, like Selector.POINT.
        # The lower-level source API expects UIKit points.
        scale = float(client.scale or 1) if mode == 'point' else 1
        source_options = {}
        if 'max_children' in args:
            source_options['max_children'] = max(0, int(args['max_children']))
        xml_info = client.source(depth, mode, x / scale, y / scale, step, **source_options)
        return dao.api_result_for_oc(200, mimetype="application/xml", data=xml_info)
    except Exception as e:
        print("错误" + str(e))
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg=str(e)))


import xml.etree.ElementTree as _ET

# 缓存上次全树 dump 的屏幕尺寸(points),供测试/筛选画框换算用(与 rect 同单位)
_g_view_dims = (428, 926)

# Android vtree-v2 前端契约:把 iOS source XML 转成 {data:{config, views:[树]}}。
# rect 用 points(与 widthPixels 同单位,JS 比例自洽,免 scale)。子节点字段名 childs。
def _node_to_view(el):
    a = el.attrib
    def _num(k):
        try:
            return float(a.get(k, 0) or 0)
        except Exception:
            return 0.0
    x, y, w, h = _num('x'), _num('y'), _num('width'), _num('height')
    return {
        "type": el.tag,
        "text": a.get('label') or a.get('value') or '',
        "desc": a.get('name') or '',
        "name": a.get('name') or '',
        "label": a.get('label') or '',
        "value": a.get('value') or '',
        "title": a.get('title') or '',
        "placeholderValue": a.get('placeholderValue') or '',
        "enabled": a.get('enabled') == 'true',
        "selected": a.get('selected') == 'true',
        "focused": a.get('focused') == 'true',
        "visible": a.get('visible') == 'true',
        "index": int(float(a.get('index', 0) or 0)),
        "id": a.get('private_uuid') or '',
        "traits": int(float(a.get('traits', 0) or 0)),   # AX traits 位掩码
        "childCount": len(list(el)),   # 直接子节点数
        "x": x, "y": y, "width": w, "height": h,
        "rect": {"left": x, "top": y, "right": x + w, "bottom": y + h},
        "childs": [_node_to_view(c) for c in list(el)],
    }


def _view_config(mode, root_w, root_h):
    try:
        ai = client.app_current()
        app_name, pkg = ai.name, ai.bundle_id
    except Exception:
        app_name, pkg = '-', '-'
    mode_int = {'smart': 0, 'point': 1, 'full': 2, 'visible': 3}.get(mode, 0)
    try:
        sc = client.scale or 1
    except Exception:
        sc = 1
    return {
        "appName": app_name, "currentPage": "-", "packageName": pkg,
        "mode": mode_int, "modes": [0, 1, 2, 3],   # 1=点模式 tab 也启用
        "scale": sc,   # ★ pt→px:前端点查找等坐标显示用 px = pt × scale
        "display": {"widthPixels": root_w, "heightPixels": root_h,
                    "noncompatWidthPixels": root_w, "noncompatHeightPixels": root_h},
    }


# 富 find 结果(elements_to_dict 一条)→ Android view 节点(flat,childs 空)
def _el_to_view(e):
    xx = e.get('x') or 0; yy = e.get('y') or 0
    ww = e.get('width') or 0; hh = e.get('height') or 0
    return {
        "type": e.get('type') or 'XCUIElementTypeAny',
        "text": e.get('label') or e.get('value') or '',
        "desc": e.get('name') or '',
        "name": e.get('name'), "label": e.get('label'), "value": e.get('value'),
        "title": e.get('title'), "enabled": e.get('enabled'),
        "selected": e.get('selected'), "focused": e.get('focused'), "visible": e.get('visible'),
        "index": e.get('index') or 0, "id": e.get('id'),
        "traits": e.get('traits') or 0,   # AX traits 位掩码
        "childCount": e.get('childCount') or 0,   # 直接子节点数
        "x": xx, "y": yy, "width": ww, "height": hh,
        "rect": {"left": xx, "top": yy, "right": xx + ww, "bottom": yy + hh},
        "childs": [],
    }


# ===== 屏幕范围过滤:剔除完全离屏的废控件(如微信列表未回收的离屏 cell,bounds 可达 y≈9万) =====
def _clip_rect_for(client, root_view):
    """裁剪用屏幕矩形 (left, top, right, bottom),含横竖屏。
    优先用 root 自己的 frame(简单模式 root=Application=真实屏幕,自动含转向);
    root 退化(0 尺寸,如复杂模式合成根)→ 回退问设备 window_size(=UIScreen.bounds,转向正确)。
    拿不到可靠尺寸返回 None(=不裁剪,避免误删整棵树)。"""
    r = root_view.get('rect') or {}
    w = (r.get('right', 0) or 0) - (r.get('left', 0) or 0)
    h = (r.get('bottom', 0) or 0) - (r.get('top', 0) or 0)
    if w > 0 and h > 0:
        return (r.get('left', 0), r.get('top', 0), r.get('right', 0), r.get('bottom', 0))
    try:
        sw, sh = client.window_size(node=True)
        if sw and sh:
            return (0.0, 0.0, float(sw), float(sh))
    except Exception as e:
        print("clip window_size err:" + str(e))
    return None


def _rect_on_screen(rect, clip):
    # 与屏幕矩形相交即视为"在屏幕范围内"(含部分露出的)
    return ((rect.get('right', 0) or 0) > clip[0] and (rect.get('left', 0) or 0) < clip[2]
            and (rect.get('bottom', 0) or 0) > clip[1] and (rect.get('top', 0) or 0) < clip[3])


def _prune_offscreen(view, clip):
    """递归剔除完全不在屏幕范围内的节点。
    保留规则:自己在屏内 OR 任一后代在屏内(留住"自己离屏但含屏内子节点"的容器)。"""
    kids = []
    for c in (view.get('childs') or []):
        pc = _prune_offscreen(c, clip)
        if pc is not None:
            kids.append(pc)
    view['childs'] = kids
    if kids or _rect_on_screen(view.get('rect') or {}, clip):
        return view
    return None


def _count_nodes(view):
    if not view:
        return 0
    return 1 + sum(_count_nodes(c) for c in (view.get('childs') or []))


def _display_dims():
    """Return the current display bounds in UIKit points."""
    width, height = client.window_size(node=True)
    if not width or not height:
        raise ValueError("empty display bounds")
    return int(round(width)), int(round(height))


def _scale_view_geometry(view, factor):
    for key in ('x', 'y', 'width', 'height'):
        view[key] = float(view.get(key, 0) or 0) / factor
    rect = view.get('rect') or {}
    view['rect'] = {
        'left': float(rect.get('left', 0) or 0) / factor,
        'top': float(rect.get('top', 0) or 0) / factor,
        'right': float(rect.get('right', 0) or 0) / factor,
        'bottom': float(rect.get('bottom', 0) or 0) / factor,
    }
    for child in (view.get('childs') or []):
        _scale_view_geometry(child, factor)


def _normalize_native_pixel_windows(root_view, screen_w, screen_h):
    """Convert SpringBoard native-pixel window subtrees to UIKit points."""
    try:
        scale = float(client.scale or 1)
    except Exception:
        scale = 1.0
    if scale <= 1:
        return

    expected_w = screen_w * scale
    expected_h = screen_h * scale

    def visit(view):
        rect = view.get('rect') or {}
        width = float(rect.get('right', 0) or 0) - float(rect.get('left', 0) or 0)
        height = float(rect.get('bottom', 0) or 0) - float(rect.get('top', 0) or 0)
        if (view.get('type') == 'XCUIElementTypeWindow'
                and abs(width - expected_w) <= 1
                and abs(height - expected_h) <= 1):
            _scale_view_geometry(view, scale)
            return
        for child in (view.get('childs') or []):
            visit(child)

    visit(root_view)


def _normalize_stale_application_root(root_view, screen_w, screen_h):
    if root_view.get('type') != 'XCUIElementTypeApplication':
        return
    rect = root_view.get('rect') or {}
    root_w = float(rect.get('right', 0) or 0) - float(rect.get('left', 0) or 0)
    root_h = float(rect.get('bottom', 0) or 0) - float(rect.get('top', 0) or 0)
    if int(round(root_w)) == screen_w and int(round(root_h)) == screen_h:
        return
    root_view['x'] = 0.0
    root_view['y'] = 0.0
    root_view['width'] = float(screen_w)
    root_view['height'] = float(screen_h)
    root_view['rect'] = {
        'left': 0.0, 'top': 0.0,
        'right': float(screen_w), 'bottom': float(screen_h),
    }


# Android vtree-v2 前端用的 dump 端点:返回 {data:{config, views}}。
# 无 selector → 全树;有 selector → 跑富 find(同脚本 Selector,mode 对齐)→ 命中节点 flat views。
def api_view_dump(args):
    try:
        m = args.get('mode')
        mode_map = {'0': 'smart', '1': 'point', '2': 'full', '3': 'visible',
                    'smart': 'smart', 'point': 'point', 'full': 'full', 'visible': 'visible', None: 'smart'}
        mode = mode_map.get(m, 'smart')
        x = float(args.get('x') or 0)
        y = float(args.get('y') or 0)
        step = float(args.get('step') or 0)   # 可见模式:网格探测步长(px),0=用 native 默认
        # 高级选项(简单/复杂模式整树快照参数):0/空=不限(INT_MAX)
        max_depth = int(float(args.get('maxDepth') or 0))
        max_array_count = int(float(args.get('maxArrayCount') or 0))
        max_children = int(float(args.get('maxChildren') or 0))
        selector = (args.get('selector') or '').strip()

        if selector:
            # 测试/筛选:走和脚本完全一样的 Selector(mode).find,零偏差(可见模式带步长 step;点模式带 x/y)
            _t = time.time()
            els = api_selector(client, selector, mode, step, x, y)
            cost = round(time.time() - _t, 3)   # ★ 只计检索调用耗时(= 脚本 find 耗时),不含前端/解析
            views = [_el_to_view(e) for e in (els or []) if e]
            # ★ 画框尺寸必须和 rect 同单位(points)。复用上次全树的屏幕尺寸,别用 window_size(单位不定→框偏)
            w, h = _g_view_dims
            data = {"config": _view_config(mode, w, h), "views": views, "cost": cost}
            return dao.api_result_for_oc(data=dao.api_result_json(data=data))

        # ★ 点模式:直取 (x,y px) 处控件 → 单节点(零 dump)。点 tab 点击截图走这条。
        if mode == 'point':
            sc = 1
            try:
                sc = client.scale or 1
            except Exception:
                pass
            _t = time.time()
            data_at = client.element_at_point(int(x / sc), int(y / sc)) if (x or y) else None
            cost = round(time.time() - _t, 3)   # ★ 点查检索耗时(= Node.at 耗时)
            views = []
            if data_at:
                d = dict(data_at)
                d['id'] = d.get('ELEMENT')   # _el_to_view 用 id 作节点 id
                views = [_el_to_view(d)]
            w, h = _g_view_dims
            data = {"config": _view_config(mode, w, h), "views": views, "cost": cost}
            return dao.api_result_for_oc(data=dao.api_result_json(data=data))

        # 全量树
        _t = time.time()
        xml_str = client.source(max_depth, mode, x, y, step, max_array_count, max_children)
        cost = round(time.time() - _t, 3)   # ★ 只计 source() 检索耗时(= 脚本 dump 耗时),不含 ET 解析/node_to_view/裁剪
        root = _ET.fromstring(xml_str)
        views = [_node_to_view(root)]
        rootW, rootH = _display_dims()
        _normalize_native_pixel_windows(views[0], rootW, rootH)
        _normalize_stale_application_root(views[0], rootW, rootH)
        globals()['_g_view_dims'] = (rootW, rootH)   # 缓存屏幕尺寸供测试/筛选画框用

        # ★ 2026-06-25 临时注释:屏幕范围过滤(剔除完全离屏的废控件)。用户要测原始未裁剪整树。
        #   原逻辑:含横竖屏;拿不到屏幕尺寸则不裁剪。如需恢复直接取消注释。
        # clip = _clip_rect_for(client, views[0])
        # if clip:
        #     _before = _count_nodes(views[0])
        #     _pruned = _prune_offscreen(views[0], clip)
        #     if _pruned is not None:   # 防御:全被裁掉(异常)就保留原树,不返回空
        #         views = [_pruned]
        #     print("view_dump 屏幕过滤: %d->%d clip=%s" % (_before, _count_nodes(views[0]), clip))

        data = {"config": _view_config(mode, rootW, rootH), "views": views, "cost": cost}
        return dao.api_result_for_oc(data=dao.api_result_json(data=data))
    except Exception as e:
        import traceback
        print("view_dump err:" + traceback.format_exc()[-400:])
        # 出错(如选择器写法问题)→ 返回空 views(非 null),页面显示"0 命中"而非误导的"模式不可用"
        w, h = _g_view_dims
        empty = {
            "config": {"appName": "-", "currentPage": "-", "packageName": "-",
                       "mode": 0, "modes": [0, 1, 2, 3],
                       "display": {"widthPixels": w, "heightPixels": h,
                                   "noncompatWidthPixels": w, "noncompatHeightPixels": h}},
            "views": [],
        }
        return dao.api_result_for_oc(data=dao.api_result_json(data=empty))


def api_node_package(args):
    info = client.app_current()
    dict_info = {
        "name": info.name,
        "bundle_id": info.bundle_id,
        "pid": info.pid
    }
    return dao.api_result_for_oc(data=dao.api_result_json(data=dict_info))


def api_node_attr(args):
    node_id = args["node_id"]
    return dao.api_result_for_oc(data=dao.api_result_json(data=element_to_dict(Node(client, node_id))))


def api_node_error(args):
    i = 0 / 0
    return dao.api_result_for_oc(data=dao.api_result_json(data=True))


def api_selector(client, selector: str, mode: str = "smart", step: float = 0, x: float = 0, y: float = 0):
    # print(selector)
    sel = json.loads(selector)
    # ★ 页面测试 = 脚本同款 Selector(mode).find_with_dict,零偏差;结果带富属性+坐标
    #   显式 子项=30(深度=0=不限),与脚本默认一致:大列表(微信)测试选择器也秒回。
    #   可见模式带网格步长 step;点模式 Selector(Selector.POINT, xy=(px,px)) 直查该点控件(可叠属性校验)。
    xy = (x, y) if mode == 'point' else None
    # maxDepth/maxChildren:前端 adv 框传来则用,否则默认(深度不限 0、子项 30)
    depth = int(sel.get("depth") or 0)
    children = int(sel.get("children", 30))   # 没传=默认30;传了就用(含 0=不限,不能用 or 否则 0→30)
    wait = int(sel.get("wait") or 0)   # 等待查找(ms),0=不等待;测试也按它轮询
    res = Selector(maxChildren=children, maxDepth=depth, step=step).mode(mode, xy).find_with_dict(
        client, sel["sel"], sel["find"], timeout=(wait or None))
    return elements_to_dict(res)


def elements_to_dict(element):
    # ★ 富结果:从 Element 预填的 _attrs 直接带属性+坐标(页面秒显+画框,不再 /api/node/attr)
    res = []
    nid = 0
    for node in element:
        if node:
            a = getattr(node, '_attrs', {}) or {}
            res.append({
                "id": node._id,
                "tag": node._id,
                "nodeId": nid,
                "type": a.get("type"),
                "name": a.get("name"),
                "label": a.get("label"),
                "value": a.get("value"),
                "title": a.get("title"),
                "enabled": a.get("enabled"),
                "selected": a.get("selected"),
                "focused": a.get("focused"),
                "visible": a.get("visible"),
                "x": a.get("x"),
                "y": a.get("y"),
                "width": a.get("width"),
                "height": a.get("height"),
                "index": a.get("index"),
                "traits": a.get("traits"),   # AX traits 位掩码
                "childCount": a.get("childCount"),   # 直接子节点数
            })
        nid = nid + 1

    return res


def element_to_dict(element: Node):
    bounds = element.bounds
    return {
        "id": element.id,
        "type": element.className,
        "tag": element.id,
        "value": element.value,
        "label": element.label,
        "name": element.name,
        "displayed": element.displayed,
        "visible": element.visible,
        "enabled": element.enabled,
        "index": element.index,
        "accessible": element.accessible,
        "x": bounds.left,
        "y": bounds.top,
        "width": bounds.right - bounds.left,
        "height": bounds.bottom - bounds.top,
        "scale": element.scale(),
        "nodeId": 0
    }
