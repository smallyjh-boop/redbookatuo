"""
GP (图色工具) API - Android 兼容层
为 screen.html 图色工具提供后端 API 支持
"""
import json
import os
import re
import traceback
from ascript.ios.developer.api import dao, utils
from ascript.ios.system import R

_RE_FILE2BITMAP = re.compile(r'Screen\.file2Bitmap\((.+?)\)')


def _gp_plug_dir():
    """GP 插件本地目录"""
    d = os.path.join(R.home, "ascript", "gp_plugins")
    os.makedirs(d, exist_ok=True)
    return d


def _screen_cache_dir():
    """截图缓存目录"""
    d = os.path.join(R.home, "ascript", "screen")
    os.makedirs(d, exist_ok=True)
    return d


def _ok(data=None):
    return dao.api_result_for_oc(data=dao.api_result_json(code=1, data=data))


def _err(msg="error"):
    return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg=str(msg)))


def _normalize_eval_image_path(code, image_path, real_path):
    """Keep GP eval snippets compatible with project-relative ~/ image paths."""
    if not image_path or not real_path or image_path == real_path:
        return code
    return code.replace(image_path, real_path)


def api_gp_strack(args):
    """执行 GP 任务（单步执行）"""
    try:
        from ascript.ios.developer.api import api_screen
        data_str = args.get("data", "{}")
        image_path = args.get("image", "")
        if not image_path:
            image_path = args.get("path", "")
        result = api_screen.api_screen_gp({
            "strack": data_str,
            "image": image_path,
            "gp": args.get("gp", "gp_temp")
        })
        return result
    except Exception as e:
        traceback.print_exc()
        return _err(traceback.format_exc())


def api_gp_eval(args):
    """通用 Python 代码执行器 — 用于图色工具测试和图片增强"""
    try:
        code = args.get("code", "")
        image_path = args.get("image", "")

        if not code:
            return _err("缺少 code 参数")

        # iOS 适配：将 Android import 路径替换为 iOS
        code = code.replace("ascript.android.", "ascript.ios.")
        # 移除 Android Java 层 import（iOS 不需要）
        code = code.replace("from airscript.screen import Screen\n", "")
        code = code.replace("from airscript.screen import Screen", "")
        # 把 Screen.file2Bitmap(path) 替换为 PIL Image.open(path)
        code = _RE_FILE2BITMAP.sub(
            r'__import__("PIL").Image.open(\1).convert("RGB")',
            code
        )

        # 解析图片路径
        real_path = ""
        if image_path:
            real_path = utils.path_home_filter(image_path)
            code = _normalize_eval_image_path(code, image_path, real_path)

        # 准备执行环境（用同一个 dict 作为 globals 和 locals，避免作用域问题）
        import cv2
        import numpy as np
        from PIL import Image as _PILImage
        exec_env = {
            "__builtins__": __builtins__,
            "cv2": cv2,
            "np": np,
            "Image": _PILImage,
            "image_path": real_path or image_path,
            "_image_path": real_path or image_path,
            "_result": None,
        }

        # 如果有图片且代码中引用了 img 变量，预加载
        if real_path and os.path.exists(real_path) and "img" in code:
            exec_env["img"] = cv2.imread(real_path)

        # 执行代码
        exec(code, exec_env)

        # 优先返回 _result（找图/找色/OCR 测试结果）
        # 前端 JS 会对 data 做 JSON.parse，所以 _result 字符串需要原样保留
        if exec_env.get("_result") is not None:
            return _ok(exec_env["_result"])

        # 否则检查 img 变量是否被修改（图片增强场景）
        if "img" in exec_env and exec_env["img"] is not None and real_path:
            out_path = real_path.rsplit(".", 1)[0] + ".enhance.png"
            cv2.imwrite(out_path, exec_env["img"])
            rel_path = image_path.rsplit(".", 1)[0] + ".enhance.png"
            return _ok(rel_path)

        return _ok(None)
    except Exception as e:
        traceback.print_exc()
        return _err(str(e))


def api_gp_orient_diag(args):
    """Return iOS orientation callback/cache diagnostics for noxctest click debugging."""
    try:
        from rubicon.objc import ObjCClass, SEL
        UIApplication = ObjCClass("UIApplication")
        UIDevice = ObjCClass("UIDevice")
        ND = ObjCClass("NodeDispatcher")

        data = {
            "nodeDispatcherHasOrientationDiagnostic": False,
            "deviceOrientation": int(UIDevice.currentDevice.orientation),
        }
        try:
            data["statusBarOrientation"] = int(UIApplication.sharedApplication.statusBarOrientation)
        except Exception as e:
            data["statusBarOrientation"] = "ERR:" + str(e)

        if bool(ND.respondsToSelector_(SEL("orientationDiagnostic"))):
            data["nodeDispatcherHasOrientationDiagnostic"] = True
            diag = ND.orientationDiagnostic()
            for key in diag.allKeys():
                data[str(key)] = diag.objectForKey_(key)
        return _ok(json.dumps(data, ensure_ascii=False, default=str))
    except Exception as e:
        traceback.print_exc()
        return _err(str(e))


def api_gp_plug_list(args):
    """获取本地 GP 插件列表"""
    try:
        from ascript.ios.screen.gp_tasks import gp_list
        plugins = gp_list()
        return _ok(plugins)
    except Exception as e:
        traceback.print_exc()
        return _err(str(e))


def api_gp_plug_line_list(args):
    """获取已下载的云端插件列表"""
    return _ok([])


def api_gp_plug_download(args):
    """下载云端插件"""
    return _err("iOS 暂不支持云端插件下载")


def api_gp_plug_remove(args):
    """删除插件"""
    return _err("iOS 暂不支持删除内置插件")


def api_gp_create(args):
    """创建 GP 资源"""
    return _ok({})


def api_gp_image_clear(args):
    """清空截图缓存"""
    try:
        cache_dir = _screen_cache_dir()
        count = 0
        for f in os.listdir(cache_dir):
            fp = os.path.join(cache_dir, f)
            if os.path.isfile(fp) and f.lower().endswith(('.png', '.jpg', '.jpeg')):
                os.remove(fp)
                count += 1
        return _ok({"deleted": count})
    except Exception as e:
        return _err(str(e))


def api_gp_test(args):
    """调试工程插件"""
    try:
        name = args.get("name", "")
        if not name:
            return _err("缺少插件路径")
        return _ok({})
    except Exception as e:
        return _err(str(e))


def api_gp_test_remove(args):
    """删除调试模块"""
    return _ok({})


def api_gp_img_wipe(args):
    """擦除图片区域"""
    try:
        image_path = args.get("image", "")
        rect = args.get("rect", "")

        if not image_path or not rect:
            return _err("缺少 image 或 rect 参数")

        real_path = utils.path_home_filter(image_path)
        if not os.path.exists(real_path):
            return _err("图片不存在")

        import cv2
        img = cv2.imread(real_path)
        if img is None:
            return _err("无法读取图片")

        parts = [int(x) for x in rect.split(",")]
        if len(parts) >= 4:
            x, y, x1, y1 = parts[:4]
            img[y:y1, x:x1] = (255, 255, 255)

        cv2.imwrite(real_path, img)
        return _ok(image_path)
    except Exception as e:
        traceback.print_exc()
        return _err(str(e))
