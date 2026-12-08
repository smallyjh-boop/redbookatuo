import json
import importlib
import random
import numpy as np
import cv2
from ascript.ios.screen.gp import GPTask, Result


class Crop(GPTask):
    name = "图片裁剪"
    ui_path = "/static/gpui/crop/"

    def __init__(self, left: int, top: int, right: int, bottom: int):
        self.left = left
        self.top = top
        self.right = right
        self.bottom = bottom

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        start_x, start_y = self.left, self.top
        width, height = self.right - self.left, self.bottom - self.top
        if self.right < self.left or self.bottom < self.top:
            raise ValueError("尺寸异常")
        cropped_image = cv_image[start_y:start_y + height, start_x:start_x + width]
        return Result(cropped_image, self.left + offset_x, self.top + offset_y, data)


class GrayImage(GPTask):
    name = "灰度图"
    ui_path = "/static/gpui/grayimage/"

    def __init__(self):
        pass

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        if len(cv_image.shape) == 3 and cv_image.shape[2] == 3:
            gray_img = cv2.cvtColor(cv_image, cv2.COLOR_BGR2GRAY)
        else:
            raise Exception("颜色通道错误")
        return Result(gray_img, offset_x, offset_y, data)


class Threshold(GPTask):
    name = "二值化"
    ui_path = "/static/gpui/threshold/"

    def __init__(self, threshold: int, inv: bool = False):
        self.threshold = threshold
        self.inv = inv

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        if len(cv_image.shape) != 2:
            cv_image = cv2.cvtColor(cv_image, cv2.COLOR_BGR2GRAY)
        method = cv2.THRESH_BINARY_INV if self.inv else cv2.THRESH_BINARY
        ret, thresholded_image = cv2.threshold(cv_image, self.threshold, 255, method)
        return Result(thresholded_image, offset_x, offset_y, data)


class Erode(GPTask):
    name = "腐蚀"
    ui_path = "/static/gpui/erode/"

    def __init__(self, kernel_size: int = 5, iterations: int = 1):
        self.kernel = np.ones((kernel_size, kernel_size), np.uint8)
        self.iterations = iterations

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        erode_img = cv2.erode(cv_image, self.kernel, iterations=self.iterations)
        return Result(erode_img, offset_x, offset_y, data)


class Dilate(GPTask):
    name = "膨胀"
    ui_path = "/static/gpui/dilate/"

    def __init__(self, kernel_size: int = 5, iterations: int = 1):
        self.kernel = np.ones((kernel_size, kernel_size), np.uint8)
        self.iterations = iterations

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        dilate_img = cv2.dilate(cv_image, self.kernel, iterations=self.iterations)
        return Result(dilate_img, offset_x, offset_y, data)


class MorphClose(GPTask):
    name = "闭运算"
    ui_path = "/static/gpui/morphclose/"

    def __init__(self, kernel_size: int = 5, iterations: int = 1):
        self.kernel = np.ones((kernel_size, kernel_size), np.uint8)
        self.iterations = iterations

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        closing = cv2.morphologyEx(cv_image, cv2.MORPH_CLOSE, self.kernel, iterations=self.iterations)
        return Result(closing, offset_x, offset_y, data)


class MorphOpen(GPTask):
    name = "开运算"
    ui_path = "/static/gpui/morphopen/"

    def __init__(self, kernel_size: int = 5, iterations: int = 1):
        self.kernel = np.ones((kernel_size, kernel_size), np.uint8)
        self.iterations = iterations

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        opening = cv2.morphologyEx(cv_image, cv2.MORPH_OPEN, self.kernel, iterations=self.iterations)
        return Result(opening, offset_x, offset_y, data)


class GaussianBlur(GPTask):
    name = "高斯模糊"
    ui_path = "/static/gpui/gaussianblur/"

    def __init__(self, ksize: int = 5, sigmaX: int = 0):
        self.kernel = (ksize, ksize)
        self.sigmaX = sigmaX

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        blurred_image = cv2.GaussianBlur(cv_image, self.kernel, self.sigmaX)
        return Result(blurred_image, offset_x, offset_y, data)


class Resize(GPTask):
    name = "缩放"
    ui_path = ""

    def __init__(self, width: int = 0, height: int = 0, scale: float = 0):
        self.width = width
        self.height = height
        self.scale = scale

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        h, w = cv_image.shape[:2]
        if self.scale > 0:
            new_w = int(w * self.scale)
            new_h = int(h * self.scale)
        elif self.width > 0 and self.height > 0:
            new_w, new_h = self.width, self.height
        elif self.width > 0:
            new_w = self.width
            new_h = int(h * new_w / w)
        elif self.height > 0:
            new_h = self.height
            new_w = int(w * new_h / h)
        else:
            return Result(cv_image, offset_x, offset_y, data)
        interp = cv2.INTER_AREA if new_w < w else cv2.INTER_LINEAR
        resized = cv2.resize(cv_image, (new_w, new_h), interpolation=interp)
        return Result(resized, offset_x, offset_y, data)


class Rotate(GPTask):
    name = "旋转"
    ui_path = ""

    def __init__(self, angle: float = 90, expand: bool = True):
        self.angle = angle
        self.expand = expand

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        h, w = cv_image.shape[:2]
        cx, cy = w // 2, h // 2
        M = cv2.getRotationMatrix2D((cx, cy), self.angle, 1.0)
        if self.expand:
            cos = abs(M[0, 0])
            sin = abs(M[0, 1])
            new_w = int(h * sin + w * cos)
            new_h = int(h * cos + w * sin)
            M[0, 2] += (new_w - w) / 2
            M[1, 2] += (new_h - h) / 2
        else:
            new_w, new_h = w, h
        rotated = cv2.warpAffine(cv_image, M, (new_w, new_h))
        return Result(rotated, offset_x, offset_y, data)


class Canny(GPTask):
    name = "边缘检测"
    ui_path = "/static/gpui/canny/"

    RETR_TREE = cv2.RETR_TREE
    RETR_LIST = cv2.RETR_LIST
    RETR_EXTERNAL = cv2.RETR_EXTERNAL

    DRAW_NONE = 0
    DRAW_ALL = 1
    DRAW_RECT = 2
    DRAW_RECT_FILL = 3

    def __init__(self, low_threshold: int = 50, high_threshold: int = 150,
                 algo: str = "canny", blur: int = 3,
                 mode: int = None, draw: int = None,
                 area_range: list = None, width_range: list = None, height_range: list = None,
                 left_range: list = None, top_range: list = None,
                 approx: float = 0, detect_shape: bool = False, desc: bool = False,
                 sobel_ksize: int = 3, sobel_dir: str = "xy",
                 block_size: int = 11, c_val: int = 2):
        if mode is None:
            mode = cv2.RETR_EXTERNAL
        if draw is None:
            draw = Canny.DRAW_ALL
        self.low_t = low_threshold
        self.high_t = high_threshold
        self.algo = algo
        self.blur = blur
        self.mode = mode
        self.draw = draw
        self.area_range = area_range or [0, 0]
        self.width_range = width_range
        self.height_range = height_range
        self.left_range = left_range
        self.top_range = top_range
        self.approx = approx
        self.detect_shape = detect_shape
        self.desc = desc
        self.sobel_ksize = sobel_ksize
        self.sobel_dir = sobel_dir
        self.block_size = block_size if block_size % 2 == 1 else block_size + 1
        self.c_val = c_val

    @staticmethod
    def _in_range(v, v_range, max_v):
        if not v_range:
            return True
        lo = v_range[0] if len(v_range) > 0 else 0
        hi = v_range[1] if len(v_range) > 1 and v_range[1] > 0 else max_v
        return lo <= v <= hi

    @staticmethod
    def _classify_shape(approx_pts, w, h, area, perimeter):
        if approx_pts == 3:
            return "triangle"
        elif approx_pts == 4:
            ar = float(w) / h if h > 0 else 0
            return "square" if 0.85 <= ar <= 1.15 else "rectangle"
        elif approx_pts == 5:
            return "pentagon"
        elif approx_pts == 6:
            return "hexagon"
        elif approx_pts > 6:
            circularity = 4 * 3.14159 * area / (perimeter * perimeter) if perimeter > 0 else 0
            return "circle" if circularity > 0.7 else "polygon"
        return ""

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        img_h, img_w = cv_image.shape[:2]
        gray = cv2.cvtColor(cv_image, cv2.COLOR_BGR2GRAY) if len(cv_image.shape) == 3 else cv_image

        if self.blur > 0:
            k = self.blur if self.blur % 2 == 1 else self.blur + 1
            gray = cv2.GaussianBlur(gray, (k, k), 0)

        if self.algo == "sobel":
            if self.sobel_dir == "x":
                edges = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=self.sobel_ksize))
            elif self.sobel_dir == "y":
                edges = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=self.sobel_ksize))
            else:
                sx = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=self.sobel_ksize))
                sy = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=self.sobel_ksize))
                edges = cv2.addWeighted(sx, 0.5, sy, 0.5, 0)
            _, edges = cv2.threshold(edges, 50, 255, cv2.THRESH_BINARY)
        elif self.algo == "laplacian":
            edges = cv2.convertScaleAbs(cv2.Laplacian(gray, cv2.CV_64F))
            _, edges = cv2.threshold(edges, 30, 255, cv2.THRESH_BINARY)
        elif self.algo == "adaptive":
            edges = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                          cv2.THRESH_BINARY_INV, self.block_size, self.c_val)
        else:
            edges = cv2.Canny(gray, self.low_t, self.high_t)

        contours, _ = cv2.findContours(edges, self.mode, cv2.CHAIN_APPROX_SIMPLE)

        results = []
        for cnt in contours:
            area = cv2.contourArea(cnt)
            perimeter = cv2.arcLength(cnt, True)
            x, y, w, h = cv2.boundingRect(cnt)

            if not Canny._in_range(area, self.area_range, img_w * img_h):
                continue
            if not Canny._in_range(w, self.width_range, img_w):
                continue
            if not Canny._in_range(h, self.height_range, img_h):
                continue
            if not Canny._in_range(x, self.left_range, img_w):
                continue
            if not Canny._in_range(y, self.top_range, img_h):
                continue

            approx_pts = len(cnt)
            if self.approx > 0 and perimeter > 0:
                eps = self.approx * perimeter
                ap = cv2.approxPolyDP(cnt, eps, True)
                approx_pts = len(ap)

            shape = ""
            if self.detect_shape and approx_pts > 0:
                shape = Canny._classify_shape(approx_pts, w, h, area, perimeter)

            M = cv2.moments(cnt)
            cx = int(M["m10"] / M["m00"]) if M["m00"] > 0 else x + w // 2
            cy = int(M["m01"] / M["m00"]) if M["m00"] > 0 else y + h // 2

            color = (random.randint(0, 255), random.randint(0, 255), random.randint(0, 255))
            if self.draw == Canny.DRAW_ALL:
                cv2.drawContours(cv_image, [cnt], -1, color=color, thickness=2)
            elif self.draw == Canny.DRAW_RECT:
                cv2.rectangle(cv_image, (x, y), (x + w, y + h), color, 2)
            elif self.draw == Canny.DRAW_RECT_FILL:
                cv2.rectangle(cv_image, (x, y), (x + w, y + h), (255, 255, 255), -1)

            if self.desc:
                txt = "{} {}x{}".format(shape, w, h) if shape else "{}x{}".format(w, h)
                cv2.putText(cv_image, txt, (x, y - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4, color, 1, cv2.LINE_AA)

            results.append({
                "x": x, "y": y, "w": w, "h": h,
                "area": int(area), "perimeter": round(perimeter, 1),
                "cx": cx, "cy": cy,
                "vertices": approx_pts,
                "shape": shape,
                "aspect": round(float(w) / h, 2) if h > 0 else 0
            })

        results.sort(key=lambda r: (r["y"], r["x"]))
        return Result(cv_image, offset_x, offset_y, results)

    @staticmethod
    def detect(low_threshold=50, high_threshold=150, image=None, **kwargs):
        """静态方法：边缘检测（自动截图）"""
        from ascript.ios.screen import capture, FORMAT_CV_MAT
        if image is not None:
            if hasattr(image, 'shape'):
                cv_img = image
            else:
                cv_img = np.array(image.convert("RGB"))
                cv_img = cv2.cvtColor(cv_img, cv2.COLOR_RGB2BGR)
        else:
            cv_img = capture(format=FORMAT_CV_MAT)
        if cv_img is None:
            return []
        c = Canny(low_threshold, high_threshold, **kwargs)
        result = c.run(cv_img)
        return result.data


class OcrX(GPTask):
    """点阵字库 — 基于模板匹配的字符级 OCR"""
    name = "点阵字库"
    ui_path = "/static/gpui/ocr_x/"

    def __init__(self, fontlib: str = None, make_font_colors: str = None, rect: list = None,
                 save_font_code: dict = None, test_fontlib: dict = None):
        self.fontlib = fontlib
        self.make_font_colors = make_font_colors
        self.rect = rect
        self.save_font_code = save_font_code
        self.test_fontlib = test_fontlib

    @staticmethod
    def append_to_lib(lib_path, content):
        try:
            with open(lib_path, 'r') as f:
                existing = f.read()
            if existing == '':
                with open(lib_path, 'w') as f:
                    f.write(content)
            else:
                with open(lib_path, 'a') as f:
                    f.write('\n' + content)
        except FileNotFoundError:
            with open(lib_path, 'w') as f:
                f.write(content)

    def run(self, cv_image: np.ndarray, offset_x: int = 0, offset_y: int = 0, data=None) -> Result:
        import os
        from ascript.ios.developer.api import utils

        if self.rect:
            x, y, r, b = self.rect
            offset_x = x
            offset_y = y
            cv_image = cv_image[y:b, x:r]

        if self.save_font_code:
            model = self.save_font_code["model"]
            font_lib = self.save_font_code["font_lib_name"]
            font_code = self.save_font_code["font_code"]
            lib_file = os.path.join(utils.module_space, model, "res", font_lib)
            OcrX.append_to_lib(lib_file, font_code)
            data = {"save_font_code": True}

        return Result(cv_image, offset_x, offset_y, data)

    @staticmethod
    def _matrix_run(font_lib, rect, region, image):
        from ascript.ios.screen import capture, FORMAT_PIL_IMAGE
        from ascript.ios.screen.fontx import ocrx
        if image is None:
            image = capture(format=FORMAT_PIL_IMAGE)
        if image is None:
            return None, 0, 0
        ox, oy = 0, 0
        if rect:
            ox, oy = rect[0], rect[1]
            image = image.crop(tuple(rect))
        return ocrx(font_lib, image, region=int(region * 100)), ox, oy

    @staticmethod
    def matrix(font_lib: str, rect: list = None, region=0.9, image=None):
        """点阵字库识别（仅文本），快速路径
        :return: 识别文本字符串，未识别到返回 None
        如需字符坐标，使用 OcrX.matrix_detail
        """
        result, _, _ = OcrX._matrix_run(font_lib, rect, region, image)
        if result and result.get("text"):
            return result["text"]
        return None

    @staticmethod
    def matrix_detail(font_lib: str, rect: list = None, region=0.9, image=None):
        """点阵字库识别（含字符坐标）
        :return: {"result": "识别文字", "chars": [{"text":"A","x":10,"y":5,"w":8,"h":12}, ...]}
        """
        result, ox, oy = OcrX._matrix_run(font_lib, rect, region, image)
        if result and result.get("text"):
            chars = []
            for f in result.get("fonts", []):
                chars.append({
                    "text": f["text"],
                    "x": f["x"] + ox,
                    "y": f["y"] + oy,
                    "w": f["w"],
                    "h": f["h"],
                })
            return {"result": result["text"], "chars": chars}
        return None


# ============================================================
# 工具列表
# ============================================================

def gp_list():
    """返回所有图色工具列表，供 /api/gp/plug/list 使用"""
    gp_s_list = [
        "ascript.ios.screen.FindColors",
        "ascript.ios.screen.CompareColors",
        "ascript.ios.screen.CountingColor",
        "ascript.ios.screen.FindImages",
        "ascript.ios.screen.Ocr",
        "ascript.ios.screen.gp_tasks.OcrX",
        "ascript.ios.screen.gp_tasks.Canny",
        "ascript.ios.screen.CodeScanner",
    ]

    class_list = []
    for gp_s in gp_s_list:
        module_name, class_name = gp_s.rsplit('.', 1)
        try:
            module = importlib.import_module(module_name)
            gp_class = getattr(module, class_name)
            dao = {
                "name": gp_class.name,
                "ui_path": gp_class.ui_path,
                "id": gp_s,
                "class_name": class_name,
                "type": "图色工具",
                "nv": class_name.lower() + ":1.0",
            }
            class_list.append(dao)
        except Exception as e:
            print("[gp_list] 加载失败: {} -> {}".format(gp_s, e))

    return class_list


def gp_list_json():
    return json.dumps(gp_list())
