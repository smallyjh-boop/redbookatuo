import base64
import io
import threading
import time
import typing
from io import BytesIO
from typing import Union
from PIL import Image
from ascript.ios import system
from ascript.ios.developer.api import oc, oc_gp, utils, wda_gp
from ascript.ios.screen.color_tools import find_colors
from ascript.ios.screen.gp import GP, GpInOut
from ascript.ios.wdapy import Orientation

use_wda_gp = False

# capture() 返回格式常量
FORMAT_PIL_IMAGE = "PIL"
FORMAT_CV_MAT = "CV_MAT"


def is_cache():
    return utils.is_cache


def cache(_cache: bool, image: Image.Image = None, image_file: str = None):
    utils.is_cache = _cache
    # ★ 清掉 Python 快路整帧缓存:cache 模式下首次 capture() 会重新采一张并复用;
    #   关缓存则下次 capture() 实时采。修复"快 capture 路径无视 cache 导致 screen.cache 失效"。
    global _cached_frame
    _cached_frame = None

    if image is None and image_file is None and use_wda_gp:
        return wda_gp.screen_cache(_cache)

    oc_gp.screen_cache(_cache, GpInOut(image=image, image_file=image_file, skip_cache=True).img_inout())
    if not _cache:
        CompareColors.cache_img = None


_hid_port_cache = None
_native_size = None
_point_size = None
_cached_frame = None  # ★ screen.cache(True) 时的整帧缓存(快 capture 路径复用,避免每次 find/color 重新截图)

def _get_native_size():
    """
    获取设备 UIKit @scale 渲染像素尺寸 (和 touchesBegan 的 p.x * scale 同空间).
    注意: 不能用 UIScreen.nativeBounds —— iPhone 6/7/8 Plus 上 nativeBounds 是
    硬件面板降采样后的尺寸 (1080×1920), 比 UIKit 渲染缓冲区 (1242×2208) 小,
    会导致截图坐标和 touchesBegan / Python click 用的坐标系对不齐.
    """
    global _native_size
    if _native_size:
        return _native_size
    try:
        from rubicon.objc import ObjCClass
        UIScreen = ObjCClass("UIScreen")
        screen = UIScreen.mainScreen
        bounds = screen.bounds
        scale = float(screen.scale)
        _native_size = (int(bounds.size.width * scale), int(bounds.size.height * scale))
        return _native_size
    except Exception:
        return None

def _get_point_size():
    """获取设备屏幕点坐标尺寸（缓存）"""
    global _point_size
    if _point_size:
        return _point_size
    try:
        from rubicon.objc import ObjCClass
        UIScreen = ObjCClass("UIScreen")
        screen = UIScreen.mainScreen
        bounds = screen.bounds
        _point_size = (int(bounds.size.width), int(bounds.size.height))
        return _point_size
    except Exception:
        return None


def _hid_raw() -> Image.Image:
    """从录屏扩展获取原始帧（不缩放）"""
    global _hid_port_cache
    import requests
    ports = [_hid_port_cache] if _hid_port_cache else range(9096, 9111)
    for port in ports:
        try:
            resp = requests.get(f"http://127.0.0.1:{port}/api/hid/screenshot", timeout=2)
            if resp.status_code == 200:
                _hid_port_cache = port
                data = resp.json()
                value = data.get("value")
                if value and value != "null":
                    raw = base64.b64decode(value)
                    return Image.open(io.BytesIO(raw)).convert("RGB")
                return None
        except Exception:
            if _hid_port_cache == port:
                _hid_port_cache = None
            continue
    return None


def _ensure_native_size(img: Image.Image) -> Image.Image:
    """确保图片尺寸为物理像素，不一致则缩放"""
    if img is None:
        return None
    native = _get_native_size()
    if not native:
        return img
    nw, nh = native
    iw, ih = img.size
    # 处理横屏
    if iw > ih and nh > nw:
        nw, nh = nh, nw
    elif ih > iw and nw > nh:
        nw, nh = nh, nw
    if img.size != (nw, nh):
        img = img.resize((nw, nh), Image.LANCZOS)
    return img


def capture(rect=None, format=FORMAT_PIL_IMAGE):
    """
    截取屏幕，统一返回物理像素尺寸的图像。
    所有截图来源（录屏帧 / WDA）都在此统一尺寸。
    Python 脚本和 Web 图色工具共用此方法。

    :param rect: 裁剪区域 (x1, y1, x2, y2)，物理像素坐标
    :param format: FORMAT_PIL_IMAGE 或 FORMAT_CV_MAT
    :return: PIL.Image 或 numpy.ndarray
    """


    # 0. 缓存模式(screen.cache(True)):整帧只采一次,后续 find/color 复用同一帧
    global _cached_frame
    if utils.is_cache and _cached_frame is not None:
        image = _cached_frame
    else:
        # 1. 优先走录屏帧（本地读取，比 WDA HTTP 快得多）
        image = _hid_raw()

        # 2. 录屏不可用时，回退到 WDA
        if image is None and system.client:
            try:
                image = system.client.screenshot()
            except Exception:
                pass

        # 3. 统一缩放到物理像素尺寸
        image = _ensure_native_size(image)

        # 进入缓存模式后,首次采到的整帧存起来给后续复用
        if utils.is_cache and image is not None:
            _cached_frame = image

    # 4. 裁剪
    if image and rect:
        image = image.crop(rect)

    # 5. 格式转换
    if image and format == FORMAT_CV_MAT:
        import numpy as np
        import cv2
        mat = np.array(image)
        mat = cv2.cvtColor(mat, cv2.COLOR_RGB2BGR)
        return mat

    return image


def size() -> typing.Tuple[int, int]:
    """返回当前屏幕物理像素尺寸（与 capture() 一致，随前台 App 真实横竖屏）。
    旧实现读自己 App 的 UIScreen 且全局缓存，横屏/跨 App 时永远返回竖屏 → 错。
    现按实际截图帧返回（capture 已按真实方向归一），保证和色值/找图坐标空间一致。"""
    try:
        img = capture()
        if img is not None:
            return img.size  # (w, h)，已是真实方向
    except Exception:
        pass
    # 兜底:原 native/client（capture 不可用时）
    native = _get_native_size()
    if native:
        return native
    if system.client:
        w, h = system.client.window_size()
        scale = system.client.scale
        return int(w * scale), int(h * scale)
    return 0, 0


def ori() -> Orientation:
    """按当前屏幕实际宽高判断方向（随前台被测 App，跨 App 正确）。
    旧实现读 UIDevice/自己 App 方向，只有本 App 旋转时才对。"""
    try:
        img = capture()
        if img is not None:
            w, h = img.size
            return Orientation.LANDSCAPE if w > h else Orientation.PORTRAIT
    except Exception:
        pass
    if system.client:
        return system.client.get_orientation()
    return None


# 图片操作

def image_to_base64(image: Image.Image = None, image_file: str = None, image_format='PNG', decode: str = "utf-8"):
    """
    将Pillow的Image对象转换为Base64编码的字符串

    :param image: Pillow的Image对象
    :param image_format: 图片格式，默认为'PNG'
    :param image_file: 图片文件
    :param decode: base64 编码格式
    :return: 图片的Base64编码字符串
    """

    if image is None and image_file is None:
        image = capture()

    if image_file:
        with Image.open(image_file) as img:
            image = img

    buffered = BytesIO()
    # 将Image对象保存到字节流中
    image.save(buffered, format=image_format)
    # 获取字节流的二进制数据
    image_byte_arr = buffered.getvalue()
    # 对二进制数据进行Base64编码
    base64_str = base64.b64encode(image_byte_arr)
    # 将字节类型的Base64编码转换为UTF-8字符串
    return base64_str.decode(decode)


def image_read(file_path: str):
    return Image.open(file_path)


def image_save(image: Image.Image, path: str):
    image.save(path)


def image_crop(image: Image.Image, rect: tuple):
    return image.crop(rect)


def image_pixel(image: Image.Image, x: int, y: int):
    return image.getpixel((x, y))


def image_rotate(image: Image.Image, angle: int, expand: bool = True):
    return image.rotate(angle, expand=expand)


def image_compress(image: Image.Image, quality=50, _format='PNG'):
    output = io.BytesIO()
    image.save(output, format=_format, quality=quality)  # 设置JPEG质量为50%
    # 从BytesIO对象加载压缩后的图像
    compressed_image = Image.open(output)
    # 此时compressed_img是一个新的Image对象，包含了压缩后的图像数据
    # 注意：由于我们是从BytesIO对象加载的，所以原始指针在Image.open()后需要重置到开头
    output.seek(0)
    return compressed_image


class FindColors(GP):
    name = "多点找色"
    ui_path = "/static/gpui/find_colors/"

    def __init__(self, colors: str, rect: list = None, space: int = 5, ori: int = 2, diff: list = (5, 5, 5), num=-1,
                 image: Image.Image = None, image_file=None):
        self.colors = colors
        self.rect = rect
        self.space = space
        self.ori = ori
        self.diff = diff
        self.num = num
        self.image = image
        self.image_file = image_file
        self.gp = GpInOut(image=image, image_file=image_file, rect=rect)

    def thread_run(self, inout):
        inout.data = oc_gp.find_colors(inout.img_inout(), self.colors, self.space, self.ori, self.diff, self.num)

    def run(self, inout: GpInOut) -> GpInOut:
        inout.data = None
        inout.rect = self.rect

        if self.image is None and self.image_file is None and use_wda_gp:
            inout.data = wda_gp.find_colors(inout.img_inout(), self.colors, self.space, self.ori, self.diff, self.num)
            return inout

        # ★ 快路:ori=2(默认)且非文件 → 统一走 capture() 快截图(录屏帧 ~62ms)+ Python 向量化找色(~29ms),
        #   彻底绕开原生 ASFindColorHelp 的慢内部截图+慢扫描(后台降频下 ~1s)。后台实测 ~90ms。
        #   口径与 CompareColors 一致(同 color_tools 2 通道)。出异常或 ori≠2/文件 → 回退原生。
        if self.image_file is None and self.ori == 2:
            try:
                # ★ 统一成 PIL RGB:_ensure_pil 把 cv2 BGR→RGB(否则 color_tools 按 RGB 比色会通道错位→找不到);
                #   capture() 本身已是 PIL RGB。这修了"传 cv2 图脚本找不到、但网页能找到"的通道 bug。
                img = _ensure_pil(self.image) if self.image is not None else capture()
                inout.data = color_tools.find_colors(self.colors, rect=self.rect, space=self.space,
                                                     ori=2, diff=self.diff, num=self.num, image=img)
                return inout
            except Exception as e:
                print("[FindColors] 快路异常,回退原生:", e)

        # 原生兜底(ori≠2 / image_file / 快路异常)
        threading.Thread(target=self.thread_run, args=(inout,)).start()
        while inout.data is None:
            time.sleep(0.001)
        return inout

    def _run_find(self):
        self.num = 1
        res = self.run(self.gp).data
        if res and len(res) > 0:
            return res[0]
        return None

    def _run_find_all(self):
        self.num = -1
        return self.run(self.gp).data

    @staticmethod
    def find(colors: str, rect: list = None, space: int = 5, ori: int = 2, diff: float = 0.98,
             image=None, mode: int = 0, until: int = 0):
        _diff = _diff_from_float(diff)
        fc = FindColors(colors, rect=rect, space=space, ori=ori, diff=_diff, num=1, image=image)
        return fc._run_find()

    @staticmethod
    def find_all(colors: str, rect: list = None, space: int = 5, ori: int = 2, diff: float = 0.98,
                 image=None, p_max_num: int = 999999, mode: int = 0, until: int = 0):
        _diff = _diff_from_float(diff)
        fc = FindColors(colors, rect=rect, space=space, ori=ori, diff=_diff, num=p_max_num, image=image)
        return fc._run_find_all()

    @staticmethod
    def find_color(color: str, rect: list = None, diff: float = 0.98, mode: int = 0, image=None):
        return FindColors.find(color, rect=rect, diff=diff, mode=mode, image=image)

    @staticmethod
    def find_all_color(color: str, rect: list = None, diff: float = 0.98, mode: int = 0, max_num: int = 999999, image=None):
        return FindColors.find_all(color, rect=rect, diff=diff, p_max_num=max_num, mode=mode, image=image)


def _ensure_pil(img):
    """将 numpy array (cv2) 转为 PIL RGB Image；PIL Image 原样返回（灰度自动转 RGB）；None 返回 None"""
    if img is None:
        return None
    if isinstance(img, Image.Image):
        if img.mode != 'RGB':
            return img.convert('RGB')
        return img
    import numpy as np
    if isinstance(img, np.ndarray):
        import cv2 as _cv2
        if len(img.shape) == 2:
            rgb = _cv2.cvtColor(img, _cv2.COLOR_GRAY2RGB)
        else:
            rgb = _cv2.cvtColor(img, _cv2.COLOR_BGR2RGB)
        return Image.fromarray(rgb)
    return img


def _diff_from_float(diff):
    """将 0.0~1.0 的相似度转成 (r,g,b) 容差元组"""
    if isinstance(diff, (list, tuple)):
        return diff
    d = int(round((1.0 - diff) * 255))
    return (d, d, d)


class CompareColors(GP):
    name = "多点比色"
    ui_path = "/static/gpui/compare_colors/"
    cache_img = None

    def __init__(self, colors: str, diff: tuple = (5, 5, 5), image: Image.Image = None, image_file=None):
        self.colors = colors
        self.diff = diff
        self.image = image
        self.image_file = image_file
        self.gp = GpInOut(image=self.image, image_file=self.image_file)
        self.cache_img = None

    def run(self, gp_inout: GpInOut) -> GpInOut:
        img_inout = gp_inout.img_inout()
        if img_inout.image is None and img_inout.image_file is None:
            if CompareColors.cache_img is None:
                CompareColors.cache_img = capture()
            a_image = CompareColors.cache_img
        else:
            if img_inout.image_file and not img_inout.image_file.startswith("http"):
                a_image = image_read(gp_inout.image_file)
            elif img_inout.image is not None:
                a_image = img_inout.image
            else:
                a_image = capture()

        colors = color_tools.ana_colors(self.colors)
        for color in colors:
            color2 = a_image.getpixel((color.x, color.y))
            if not color_tools.compare_color_n(color2, color.rgb, self.diff if color.diff is None else color.diff):
                gp_inout.data = False
                return gp_inout
        gp_inout.data = True
        return gp_inout

    def _run_compare(self):
        return self.run(self.gp).data

    @staticmethod
    def compare(colors: str, diff: float = 0.9, bitmap=None, mode: int = 0,
                until: int = 0, sim: float = 1.0, image=None):
        img = _ensure_pil(bitmap if bitmap is not None else image)
        _diff = _diff_from_float(diff)
        cc = CompareColors(colors, diff=_diff, image=img)
        return cc._run_compare()

    @staticmethod
    def compare_multi(colors_list: list, diff: float = 0.9, mode: int = 0, sim: float = 1.0, image=None):
        _diff = _diff_from_float(diff)
        img = _ensure_pil(image)
        for i, colors in enumerate(colors_list):
            cc = CompareColors(colors, diff=_diff, image=img)
            if cc._run_compare():
                return i
        return -1


class CountingColor(GP):
    name = "颜色数量"
    ui_path = "/static/gpui/colors_num/"

    def __init__(self, colors: str, rect: tuple = None, diff: tuple = (5, 5, 5), image: Image.Image = None,
                 image_file=None):
        self.colors = colors
        self.diff = diff
        self.rect = rect
        self.gp = GpInOut(image=image, image_file=image_file, rect=rect)

    def thread_run(self, inout: GpInOut):
        inout.data = oc_gp.counting_color(inout.img_inout(), colors=self.colors, diff=self.diff)

    def run(self, inout: GpInOut) -> GpInOut:
        inout.rect = self.rect
        inout.data = None

        if inout.image is None and inout.image_file is None and use_wda_gp:
            inout.data = wda_gp.counting_color(inout.img_inout(), self.colors, self.diff)
            return inout

        # ★ 正确语义 Python 版:原生 counting_color 是坏的(无视颜色、行为诡异),改为
        #   numpy 数"匹配指定颜色的像素数"(3 通道按 diff,多色并集)。capture() 统一截图 + _ensure_pil(BGR→RGB)。
        if inout.image_file is None:
            try:
                img = _ensure_pil(inout.image) if inout.image is not None else capture()
                inout.data = color_tools.count_colors(self.colors, rect=self.rect, diff=self.diff, image=img)
                return inout
            except Exception as e:
                print("[CountingColor] Python 计数异常,回退原生:", e)

        threading.Thread(target=self.thread_run, args=(inout,)).start()
        while inout.data is None:
            time.sleep(0.01)
        return inout

    def find(self):
        return self.run(self.gp).data

    @staticmethod
    def count(colors: str, rect: list = None, sim: float = 1, bitmap=None, image=None):
        """统计颜色数量（对齐 Android Colors.count）"""
        _diff = _diff_from_float(sim)
        img = _ensure_pil(bitmap if bitmap is not None else image)
        cc = CountingColor(colors, rect=rect, diff=_diff, image=img)
        return cc.find()


# Android 兼容别名
Colors = CountingColor


class FindImages(GP):
    name = "找图"
    ui_path = "/static/gpui/find_images/"
    M_TEMPLATE = 0
    M_SIFT = 1
    M_MIX = 2

    @property
    def gp_inout(self):
        return self.gp

    def __init__(self, part_image: Union[str, list], rect: tuple = None, confidence=0.9, rgb: bool = True,
                 mode=M_TEMPLATE, num=0,
                 image: Image.Image = None, image_file: str = None):
        self.part_image = part_image
        self.rect = rect
        self.confidence = confidence
        self.mode = mode
        self.num = num
        self.rgb = rgb

        self.gp = GpInOut(image=image, image_file=image_file, rect=rect)

    def thread_run(self, inout):
        if self.mode == FindImages.M_TEMPLATE or self.mode == FindImages.M_MIX:
            inout.data = oc_gp.find_all_template(inout.img_inout(), self.part_image, threshold=self.confidence,
                                                 rgb=self.rgb,
                                                 max_res=self.num)

        if self.mode == FindImages.M_SIFT or self.mode == FindImages.M_MIX:
            if inout.data is None or len(inout.data) < 1:
                inout.data = oc_gp.find_sift(inout.img_inout(), self.part_image, threshold=self.confidence,
                                             rgb=self.rgb, max_res=self.num)

    def run(self, inout: GpInOut) -> GpInOut:
        if type(self.part_image) is str:
            self.part_image = [self.part_image]
        # 展开 ~/ 路径
        self.part_image = [FindImages._resolve_part_img(p) if isinstance(p, str) else p for p in self.part_image]

        inout.rect = self.rect

        inout.data = None
        threading.Thread(target=self.thread_run, args=(inout,)).start()
        while inout.data is None:
            time.sleep(0.01)

        return inout

    def find(self):
        data = self.find_template()
        if data is None or len(data) < 1:
            data = self.find_sift()

        return data

    def find_all(self):
        data = self.find_all_template()
        if data is None or len(data) < 1:
            data = self.find_all_sift()

        return data

    def find_template(self):
        self.num = 1
        self.mode = FindImages.M_TEMPLATE
        data = self.run(self.gp).data
        if data and len(data) > 0:
            data = data[0]

        return data

    def find_all_template(self):
        self.num = -1
        self.mode = FindImages.M_TEMPLATE
        return self.run(self.gp).data

    def find_sift(self):
        self.num = 1
        self.mode = FindImages.M_SIFT
        data = self.run(self.gp).data
        if data and len(data) > 0:
            data = data[0]

        return data

    def find_all_sift(self):
        self.num = -1
        self.mode = FindImages.M_SIFT
        return self.run(self.gp).data

    @staticmethod
    def _to_cv(img):
        """将 PIL Image 或 numpy array 统一转成 cv2 BGR ndarray"""
        if img is None:
            return None
        if not isinstance(img, Image.Image):
            return img
        import cv2 as _cv2
        import numpy as _np
        return _cv2.cvtColor(_np.array(img.convert("RGB")), _cv2.COLOR_RGB2BGR)

    @staticmethod
    def _resolve_part_img(part_img):
        """展开小图路径中的 ~/ 前缀"""
        from ascript.ios.developer.api import utils
        if isinstance(part_img, str):
            return utils.path_home_filter(part_img)
        if isinstance(part_img, list):
            return [utils.path_home_filter(p) if isinstance(p, str) else p for p in part_img]
        return part_img

    @staticmethod
    def _get_source(rect, source_img, image):
        """获取源图 (cv2 BGR)"""
        img = source_img if source_img is not None else image
        if img is not None:
            return FindImages._to_cv(img)
        src = capture(rect=rect, format=FORMAT_CV_MAT) if rect else capture(format=FORMAT_CV_MAT)
        return src

    @staticmethod
    def find(part_img: str, rect: list = None, confidence: float = 0.9, rgb: bool = False,
             source_img=None, ori: int = 2, scale_range: list = None, image=None,
             method: str = "template", fast: bool = True):
        """找图（单个），支持透明PNG、多尺度
        :param method: "template"=模板匹配（默认）
        :param fast: True=Coarse-to-Fine 加速
        """
        res = FindImages.find_all_template(part_img, rect=rect, confidence=confidence, rgb=rgb,
                                           maxcnt=1, source_img=source_img, ori=ori,
                                           scale_range=scale_range, image=image, fast=fast)
        if res and len(res) > 0:
            return res[0]
        return None

    @staticmethod
    def find_all(part_img: str, rect: list = None, confidence: float = 0.9, rgb: bool = False,
                 source_img=None, maxcnt=0, ori: int = 2, scale_range: list = None, image=None,
                 method: str = "template", fast: bool = True):
        """找图（所有），支持透明PNG、多尺度"""
        return FindImages.find_all_template(part_img, rect=rect, confidence=confidence, rgb=rgb,
                                            maxcnt=maxcnt, source_img=source_img, ori=ori,
                                            scale_range=scale_range, image=image, fast=fast)

    @staticmethod
    def find_template(part_img, rect: list = None, confidence: float = 0.9,
                      rgb: bool = False, source_img=None, ori: int = 2,
                      scale_range: list = None, image=None, fast: bool = True):
        """模板匹配（单个）"""
        res = FindImages.find_all_template(part_img, rect=rect, confidence=confidence, rgb=rgb,
                                           maxcnt=1, source_img=source_img, ori=ori,
                                           scale_range=scale_range, image=image, fast=fast)
        if res and len(res) > 0:
            return res[0]
        return None

    @staticmethod
    def find_all_template(part_img, rect: list = None, confidence: float = 0.9,
                          rgb: bool = False, maxcnt: int = 0, source_img=None,
                          ori: int = 2, scale_range: list = None, image=None, fast: bool = True):
        """模板匹配（所有），支持透明PNG、多尺度、Coarse-to-Fine 加速
        :param scale_range: 多尺度匹配范围，如 [0.5, 2.0]。None=单尺度。
        :param fast: True=Coarse-to-Fine 加速
        """
        from ascript.ios.screen import ascv
        try:
            src = FindImages._get_source(rect, source_img, image)
            if src is None:
                return None
            part = FindImages._resolve_part_img(part_img)
            if isinstance(part, str):
                part = [part]
            return ascv.find_all_template(src, part, rect=rect, threshold=confidence, rgb=rgb,
                                         maxcnt=maxcnt, ori=ori, scale_range=scale_range, fast=fast)
        except Exception as e:
            print(str(e))
            return None

    @staticmethod
    def find_sift(part_img: str, rect: list = None, confidence: float = 0.9,
                  rgb: bool = False, source_img=None, ori: int = 2,
                  scale_range: list = None, fast: bool = True):
        """SIFT 已移除，自动降级为模板匹配"""
        return FindImages.find_template(part_img, rect=rect, confidence=confidence, rgb=rgb,
                                        source_img=source_img, ori=ori, scale_range=scale_range, fast=fast)

    @staticmethod
    def find_all_sift(part_img: str, rect: list = None, confidence: float = 0.9,
                      rgb: bool = False, source_img=None, maxcnt=0, ori: int = 2,
                      scale_range: list = None, fast: bool = True):
        """SIFT 已移除，自动降级为模板匹配"""
        return FindImages.find_all_template(part_img, rect=rect, confidence=confidence, rgb=rgb,
                                            maxcnt=maxcnt, source_img=source_img, ori=ori,
                                            scale_range=scale_range, fast=fast)


class Ocr(GP):
    Tess_ENG = "eng"
    Tess_CHI = "chi"
    Tess_NUM = "num"
    RIL_AUTO = -1
    RIL_BLOCK = 0
    RIL_PARA = 1
    RIL_TEXTLINE = 2
    RIL_WORD = 3
    RIL_SYMBOL = 4
    lock = threading.Lock()
    name = "文字识别"
    ui_path = "/static/gpui/ocr/"

    MODE_MLK = 1
    MODE_PADDLE_V2 = 2
    MODE_PADDLE_V3 = 3
    MODE_TESS = 4
    MODE_VISION = 5
    MODE_PADDLE_V5 = 6

    _default_mode = MODE_PADDLE_V5

    @staticmethod
    def set_engine(engine):
        """设置全局默认 OCR 引擎。
        :param engine: "paddle"/"paddleocr" | "vision" | "mlkit" | int 常量
        """
        if isinstance(engine, str):
            engine = engine.lower()
        if engine in ("paddle", "paddleocr"):
            Ocr._default_mode = Ocr.MODE_PADDLE_V5
        elif engine == "vision":
            Ocr._default_mode = Ocr.MODE_VISION
        elif engine == "mlkit":
            Ocr._default_mode = Ocr.MODE_MLK
        elif isinstance(engine, int):
            Ocr._default_mode = engine

    @staticmethod
    def _resolve_mode(mode):
        return mode if mode is not None else Ocr._default_mode

    @staticmethod
    def _get_wda_screenshot_url():
        try:
            if system.client and hasattr(system.client, '_wda_url'):
                return system.client._wda_url.rstrip("/") + "/screenshot"
        except Exception:
            pass
        return None

    @staticmethod
    def _binarize(img, thresh):
        """二值化:0 表示关闭,1-255 按阈值切黑白。失败则原样返回。"""
        try:
            import numpy as np, cv2
            arr = np.array(img.convert("L"))
            _, bw = cv2.threshold(arr, int(thresh), 255, cv2.THRESH_BINARY)
            return Image.fromarray(bw).convert("RGB")
        except Exception as _e:
            return img

    def __init__(self, mode=None, rect=None, pattern: str = None, confidence: float = 0.1,
                 max_side_len: int = 1200, image: Image.Image = None, image_file: str = None,
                 binary: int = -1):
        self.mode = Ocr._resolve_mode(mode)
        self.rect = rect
        self.pattern = pattern
        self.confidence = confidence
        self.max_side_len = max_side_len

        if image is not None or image_file is not None:
            if image is not None and binary is not None and binary > 0:
                image = Ocr._binarize(image, binary)   # ★ binary 生效(传入图片)
            self.gp = GpInOut(image=image, image_file=image_file, rect=rect)
        else:
            img = capture()
            if img is not None and binary is not None and binary > 0:
                img = Ocr._binarize(img, binary)        # ★ binary 生效(截屏)
            if img:
                self.gp = GpInOut(image=img, rect=rect, skip_cache=True)
            else:
                self.gp = GpInOut(rect=rect)

    def thread_run(self, inout: GpInOut):
        inout.data = oc_gp.ocr(self.mode, inout.img_inout(), threshold=self.confidence, pattern=self.pattern)

    def run(self, inout: GpInOut) -> GpInOut:
        inout.rect = self.rect
        inout.data = None
        threading.Thread(target=self.thread_run, args=(inout,)).start()
        while inout.data is None:
            time.sleep(0.01)
        return inout

    def _run_ocr(self):
        return self.run(self.gp).data

    @staticmethod
    def _ocr_by_mode(mode, rect=None, pattern=None, binary=-1, confidence=0.1, image=None):
        mode = Ocr._resolve_mode(mode)
        if mode == Ocr.MODE_VISION:
            return Ocr.vision(rect=rect, pattern=pattern, confidence=confidence, image=image)
        elif mode == Ocr.MODE_MLK:
            return Ocr.mlkitocr_v2(rect=rect, pattern=pattern, binary=binary, image=image)
        else:
            return Ocr.paddleocr(rect=rect, pattern=pattern, confidence=confidence, binary=binary, image=image)

    @staticmethod
    def paddleocr(rect: list = None, pattern: str = None, confidence: float = 0.1,
                  max_side_len: int = 1200, precision: int = 16, bitmap=None,
                  file: str = None, binary: int = -1, language: str = "chinese", image=None):
        """PaddleOCR V5 — 高精度离线 OCR"""
        img = bitmap if bitmap is not None else image
        o = Ocr(mode=Ocr.MODE_PADDLE_V5, rect=rect, pattern=pattern, confidence=confidence,
                image=img, image_file=file, binary=binary)   # ★ 传入 binary
        return o._run_ocr()

    @staticmethod
    def mlkitocr_v2(rect: list = None, pattern: str = None, confidence: float = 0.5,
                    bitmap=None, binary: int = -1, image=None):
        img = bitmap if bitmap is not None else image
        o = Ocr(mode=Ocr.MODE_MLK, rect=rect, pattern=pattern, confidence=confidence, image=img, binary=binary)
        return o._run_ocr()

    @staticmethod
    def vision(rect: list = None, pattern: str = None, confidence: float = 0.1,
               bitmap=None, file: str = None, image=None, binary: int = -1):
        """Apple Vision OCR — iOS 原生，iOS 16+ 支持中文"""
        img = bitmap if bitmap is not None else image
        o = Ocr(mode=Ocr.MODE_VISION, rect=rect, pattern=pattern, confidence=confidence,
                image=img, image_file=file, binary=binary)   # ★ 传入 binary
        return o._run_ocr()

    @staticmethod
    def find(text: str, rect: list = None, mode: int = None, binary: int = -1,
             confidence: float = 0.1, image=None):
        results = Ocr._ocr_by_mode(mode, rect=rect, pattern=text, binary=binary,
                                   confidence=confidence, image=image)
        if results and len(results) > 0:
            return results[0]
        return None

    @staticmethod
    def find_all(text: str = None, rect: list = None, mode: int = None,
                 binary: int = -1, confidence: float = 0.1, image=None):
        return Ocr._ocr_by_mode(mode, rect=rect, pattern=text, binary=binary,
                                confidence=confidence, image=image)

    @staticmethod
    def exists(text: str, rect: list = None, mode: int = None, binary: int = -1,
               confidence: float = 0.1, image=None):
        return Ocr.find(text, rect=rect, mode=mode, binary=binary,
                        confidence=confidence, image=image) is not None

    @staticmethod
    def click(text: str, rect: list = None, mode: int = None, binary: int = -1,
              confidence: float = 0.1, timeout: float = 0, image=None):
        from ascript.ios import action
        result = Ocr.find(text, rect=rect, mode=mode, binary=binary,
                          confidence=confidence, image=image)
        if result and "center_x" in result and "center_y" in result:
            action.click(int(result["center_x"]), int(result["center_y"]))
            return True
        return False

    @staticmethod
    def wait(text: str, timeout: float = 10, rect: list = None, mode: int = None,
             binary: int = -1, confidence: float = 0.1, image=None):
        import time as _time
        end = _time.time() + timeout
        while _time.time() < end:
            result = Ocr.find(text, rect=rect, mode=mode, binary=binary,
                              confidence=confidence, image=image)
            if result:
                return result
            _time.sleep(0.5)
            image = None  # 后续重试用实时截图
        return None

    @staticmethod
    def wait_click(text: str, timeout: float = 10, rect: list = None, mode: int = None,
                   binary: int = -1, confidence: float = 0.1, image=None):
        result = Ocr.wait(text, timeout=timeout, rect=rect, mode=mode, binary=binary,
                          confidence=confidence)
        if result and "center_x" in result and "center_y" in result:
            from ascript.ios import action
            action.click(int(result["center_x"]), int(result["center_y"]))
            return True
        return False


    @staticmethod
    def matrix(font_lib: str, rect: list = None, region=0.9, image=None):
        """点阵字库识别（代理到 OcrX.matrix）"""
        from ascript.ios.screen.gp_tasks import OcrX
        return OcrX.matrix(font_lib, rect=rect, region=region, image=image)


class TomatoOCR(Ocr):
    is_init = False
    last_license = None

    @staticmethod
    def find_all(license: str,
                 model_path: str,
                 mode="dev",
                 rec_type="ch-3.0",
                 box_type="rect",
                 ratio=1.9,
                 scale_ratio=1.0,
                 threshold=0.3,
                 return_type="json",
                 binary=0,
                 run_mode="slow",
                 ocr_type=3,
                 bitmap=None,
                 file=None,
                 capture=[],
                 text="",
                 texts="",
                 remark="",
                 http_interval_time: int = 28800):

        result = {}

        if TomatoOCR.last_license != license:
            TomatoOCR.is_init = False

        if not TomatoOCR.is_init:
            result = oc_gp.ocr_tomato_init(modelPath=model_path, mode=mode, httpIntervalTime=http_interval_time,
                                           license=license)
            if 'status' in result and result['status'] == 'success':
                TomatoOCR.is_init = True
                TomatoOCR.last_license = license
            else:
                print(result)
                return None

        # 截图模式：优先 HID 录屏帧，其次 WDA URL 直传 OC
        use_capture = (bitmap is None and file is None)
        if use_capture:
            hid_img = _ensure_native_size(_hid_raw())
            if hid_img:
                inout = GpInOut(image=hid_img, rect=capture, skip_cache=True)
            else:
                wda_url = Ocr._get_wda_screenshot_url()
                if wda_url:
                    inout = GpInOut(image_file=wda_url, rect=capture, skip_cache=True)
                else:
                    inout = GpInOut(rect=capture)
        else:
            inout = GpInOut(image=bitmap, image_file=file, rect=capture)

        def detect_run():
            inout.data = oc_gp.ocr_tomato_detect(mode, inout.img_inout(), recType=rec_type,
                                                 detBoxType=box_type, detUnclipRatio=ratio,
                                                 detScaleRatio=scale_ratio,
                                                 recScoreThreshold=threshold, returnType=return_type,
                                                 binaryThresh=binary, runMode=run_mode, type=ocr_type,
                                                 pattern=None)

        inout.data = None
        threading.Thread(target=detect_run).start()
        while inout.data is None:
            time.sleep(0.01)

        if text:
            result_holder = [None]

            def detect_find_tap_point():
                result_holder[0] = oc_gp.ocr_tomato_find_tap_point(text)

            threading.Thread(target=detect_find_tap_point).start()
            while result_holder[0] is None:
                time.sleep(0.01)
            return result_holder[0]

        if texts:
            result_holder = [None]

            def detect_find_tap_points():
                result_holder[0] = oc_gp.ocr_tomato_find_tap_points(texts)

            threading.Thread(target=detect_find_tap_points).start()
            while result_holder[0] is None:
                time.sleep(0.01)
            return result_holder[0]

        return inout.data



class TomatoOcr(TomatoOCR):
    pass



class CodeScanner(GP):
    name = "条码识别"
    ui_path = "/static/gpui/codescanner/"

    def __init__(self, rect: list = None, image: Image.Image = None, image_file: str = None):
        self.rect = rect
        self.image = image
        self.image_file = image_file
        self.gp = GpInOut(image=image, image_file=image_file)

    def run(self, gp_inout: GpInOut) -> GpInOut:
        image = gp_inout.image
        if gp_inout.image_file:
            if gp_inout.image_file.startswith("http:"):
                image = capture()
            else:
                image = image_read(gp_inout.image_file)

        if image is None:
            image = capture()

        data = oc_gp.code_scanner(image=image, rect=self.rect)
        gp_inout.data = data
        return gp_inout

    def _run_scan(self):
        return self.run(self.gp).data

    @staticmethod
    def scan(rect: list = None, bitmap=None, image=None):
        """扫描条码/二维码（对齐 Android API）
        :return: [{"format":"QR","type":"qrcode","value":"...","rect":[x,y,r,b]}]
        """
        img = bitmap if bitmap is not None else image
        cs = CodeScanner(rect=rect, image=img)
        return cs._run_scan()


# 从 gp_tasks 导出，方便用户直接 from ascript.ios.screen import Canny
from ascript.ios.screen.gp_tasks import Canny, OcrX


def gp_list():
    """统一使用 gp_tasks.gp_list()"""
    from ascript.ios.screen.gp_tasks import gp_list as _gp_list
    return _gp_list()
