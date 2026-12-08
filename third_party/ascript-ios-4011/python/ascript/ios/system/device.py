from ascript.ios import system
from ascript.ios.developer.api import oc


def get_device_id():
    # 走OC桥接（Keychain+AppGroup持久化，不依赖WDA）
    try:
        return oc.getDeviceId() or ""
    except Exception:
        return ""


def get_device_name():
    try:
        if system.client:
            return system.client.info.name
    except Exception:
        pass
    return ""


def get_device_model():
    try:
        if system.client:
            return system.client.info.model
    except Exception:
        pass
    return ""


def _get_native_info():
    """
    通过 UIScreen 获取设备 @scale 渲染像素尺寸.
    用 bounds*scale 而不是 nativeBounds —— 后者在 iPhone 6/7/8 Plus 上会返回
    硬件降采样尺寸 (1080×1920), 比 UIKit 渲染空间 (1242×2208) 小, 导致
    截图坐标和 touchesBegan / click() 空间错位.
    """
    try:
        from rubicon.objc import ObjCClass
        UIScreen = ObjCClass("UIScreen")
        screen = UIScreen.mainScreen
        bounds = screen.bounds
        scale = int(screen.scale)
        pw = int(bounds.size.width * scale)
        ph = int(bounds.size.height * scale)
        return pw, ph, scale
    except Exception:
        return 0, 0, 2


def get_screen_size():
    """返回设备原生像素尺寸（截图会缩放到此尺寸，坐标统一基于此）"""
    pw, ph, _ = _get_native_info()
    if pw > 0:
        return pw, ph
    try:
        if system.client:
            w, h = system.client.window_size()
            scale = system.client.scale
            return int(w * scale), int(h * scale)
    except Exception:
        pass
    return 0, 0


def get_screen_scale():
    _, _, scale = _get_native_info()
    if scale > 0:
        return scale
    try:
        if system.client:
            return system.client.scale
    except Exception:
        pass
    return 2


def get_screen_size_logical():
    """返回屏幕逻辑点尺寸"""
    pw, ph, scale = _get_native_info()
    if pw > 0 and scale > 0:
        return pw // scale, ph // scale
    try:
        if system.client:
            return system.client.window_size()
    except Exception:
        pass
    return 0, 0


def get_orientation():
    try:
        if system.client:
            return system.client.get_orientation()
    except Exception:
        pass
    return None


def get_battery_info():
    try:
        if system.client:
            return system.client.battery_info()
    except Exception:
        pass
    return None


# duration 毫秒单位
# intensity 0~1 强度，小数
def vibrate(duration, intensity=0.5):
    oc.vibrate(duration, intensity)
