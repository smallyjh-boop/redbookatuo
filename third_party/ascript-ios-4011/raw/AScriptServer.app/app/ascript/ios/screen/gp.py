import json
import sys
from abc import ABC, abstractmethod
from typing import Any
import importlib

from PIL import Image


class Point:
    def __init__(self, x: int, y: int):
        self.x = x
        self.y = y

    def __repr__(self):
        return json.dumps({"x": self.x, "y": self.y})


class Result:
    def __init__(self, image=None, offset_x: int = 0, offset_y: int = 0, data=None):
        self.image = image
        self.offset_x = offset_x
        self.offset_y = offset_y
        self.data = data


class GPTask(ABC):
    name = "插件名称"
    ui_path = "插件UI地址"

    @abstractmethod
    def run(self, cv_image, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        pass


class GPStack:
    def __init__(self, cv_image=None):
        super().__init__()
        self.gp_dao = []
        self.image = cv_image
        self.offset_x = 0
        self.offset_y = 0
        if self.image is None:
            from ascript.ios.screen import capture, FORMAT_CV_MAT
            self.image = capture(format=FORMAT_CV_MAT)

    def add(self, dao):
        self.gp_dao.append(dao)

    @staticmethod
    def change_img_channal(cv_image):
        import cv2
        dims = len(cv_image.shape)
        if dims == 2:
            cv_image = cv2.cvtColor(cv_image, cv2.COLOR_GRAY2BGR)
        return cv_image

    def run(self) -> Result:
        result = Result(self.image, 0, 0, None)
        for dao in self.gp_dao:
            result.image = GPStack.change_img_channal(result.image)
            result = dao.run(result.image, result.offset_x, result.offset_y, result.data)
        return result


class GpInOut:
    """兼容旧接口"""
    def __init__(self, image: Image.Image = None, offset_x: int = 0, offset_y: int = 0, data: Any = None,
                 image_file: str = None, rect=None, skip_cache: bool = False, **kwargs):
        self.image = image
        self.image_file = image_file
        self.offset_x = offset_x
        self.offset_y = offset_y
        self.data = data
        self.rect = rect
        self.skip_cache = skip_cache

        if image is None and image_file is None:
            from ascript.ios.screen import capture as _capture
            self.image = _capture()

    def img_inout(self):
        from ascript.ios.developer.api.dao import ImgInout
        from ascript.ios.developer.api import utils
        if not self.skip_cache and utils.is_cache:
            return ImgInout(rect=self.rect)
        # ★ 统一截图入口:没传图/文件时,主动走快 capture()(录屏帧 ~62ms),
        #   让原生工具(CountingColor / FindImages.run / Ocr 等)拿到快截图,
        #   不再让原生自己内部慢截图(daemon 现场截,后台 ~1s)。原生算法不变=结果不变。
        #   capture 失败 → img 仍 None,原生走自己的兜底,不会坏。
        img = self.image
        if img is None and self.image_file is None:
            try:
                from ascript.ios.screen import capture
                img = capture()
            except Exception as _e:
                img = None
        return ImgInout(image=img, image_file=self.image_file, rect=self.rect)

    def __repr__(self):
        return json.dumps({"data": self.data}, cls=PointEncoder)


class GP(ABC):
    name = ""
    ui_path = ""

    @abstractmethod
    def run(self, gp_inout: GpInOut) -> GpInOut:
        pass


def load_or_reload_module(module_name_str):
    try:
        module = sys.modules[module_name_str]
        module = importlib.reload(module)
    except KeyError:
        module = importlib.import_module(module_name_str)
    return module


# ============================================================
# 旧 GP 管线代码生成（api_screen.py 等依赖）
# ============================================================

def _gptask_params(data):
    if data and "params" in data:
        return data["params"]
    return ""


def _create_gpcode_with_dict(gp_item, headers, body):
    jobid = gp_item["id"]
    jobdata = gp_item.get("data")
    module_name, class_name = jobid.rsplit('.', 1)
    module = importlib.import_module(module_name)
    gp_class = getattr(module, class_name)
    if gp_class:
        headers.append("from {} import {}".format(module_name, class_name))
        body.append("  strack.append({}({}))".format(class_name, _gptask_params(jobdata)))


def loadfrom_json(json_str, c_img, gp_name, gp_dir):
    import os
    job_data = json.loads(json_str)
    headers = [
        "from PIL import Image",
        "from ascript.ios.system import R",
        "from ascript.ios.screen import GpInOut, capture",
    ]
    body = [
        "def gp(image):",
        "  strack = []",
    ]

    for gp_item in job_data:
        _create_gpcode_with_dict(gp_item, headers, body)

    body.append("  inout = GpInOut(image_file=image,skip_cache=True)")
    body.append("  for gp in strack:")
    body.append("      inout = gp.run(inout)")
    body.append("  return inout")

    final_code = '\n'.join(str(item) for item in headers + body)

    init_py_file = os.path.join(gp_dir, "__init__.py")
    if not os.path.exists(os.path.dirname(init_py_file)):
        os.makedirs(os.path.dirname(init_py_file))
    with open(init_py_file, 'w', encoding='utf-8') as file:
        file.write(final_code)

    module_name = os.path.basename(gp_dir)
    if module_name in sys.modules:
        module = importlib.reload(sys.modules[module_name])
    else:
        module = importlib.import_module(module_name)
    gp_result = module.gp(c_img)

    img_path = gp_result.image_file

    res = {"image": img_path, "offset_x": gp_result.offset_x, "offset_y": gp_result.offset_y, "data": gp_result.data}
    return json.dumps(res, cls=PointEncoder)


class PointEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Point):
            return {'x': obj.x, 'y': obj.y}
        return json.JSONEncoder.default(self, obj)
