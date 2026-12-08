import json
import threading
import time

from ascript.ios.developer.api import oc_gp
from ascript.ios.screen.gp import GpInOut


def _get_wda_screenshot_url():
    """获取 WDA 截图 URL"""
    try:
        from ascript.ios import system
        if system.client and hasattr(system.client, '_wda_url'):
            return system.client._wda_url.rstrip("/") + "/screenshot"
    except Exception:
        pass
    return None


def _try_hid_raw():
    """尝试 HID 录屏帧截图"""
    try:
        from ascript.ios.screen import _hid_raw
        return _hid_raw()
    except Exception:
        return None


class TomatoOCR:
    is_init = False
    last_license = None

    def __init__(self,
                 mode="",
                 rec_type="ch-3.0",
                 box_type="rect",
                 ratio=1.9,
                 scale_ratio=1.0,
                 threshold=0.3,
                 return_type="json",
                 binary=0,
                 run_mode="slow",
                 http_interval_time=86400
                 ):
        print("***  欢迎使用TomatoOCR文字识别工具，官网地址https://www.52tomato.com  ***")

        self.model_path = ""
        self.mode = mode
        self.rec_type = rec_type
        self.box_type = box_type
        self.ratio = ratio
        self.scale_ratio = scale_ratio
        self.threshold = threshold
        self.return_type = return_type
        self.binary = binary
        self.run_mode = run_mode
        self.http_interval_time = http_interval_time

    def setModelPath(self, model_path: str):
        self.model_path = model_path

    def setMode(self, mode: str = "dev"):
        self.mode = mode

    def setHttpIntervalTime(self, http_interval_time: int = 86400):
        self.http_interval_time = http_interval_time

    def setLicense(self, license: str, remark: str = ""):
        if self.model_path == "":
            return "请设置模型路径！"
        result = oc_gp.ocr_tomato_init(modelPath=self.model_path, mode=self.mode,
                                       httpIntervalTime=self.http_interval_time,
                                       license=license, remark=remark)
        return result

    def setRecType(self, rec_type: str = "ch-3.0"):
        self.rec_type = rec_type

    def setDetBoxType(self, box_type: str = "rect"):
        self.box_type = box_type

    def setDetUnclipRatio(self, ratio: float = 1.9):
        self.ratio = ratio

    def setDetScaleRatio(self, scale_ratio: float = 1.0):
        self.scale_ratio = scale_ratio

    def setRecScoreThreshold(self, threshold: float = 0.3):
        self.threshold = threshold

    def setReturnType(self, return_type: str = "json"):
        self.return_type = return_type

    def setBinaryThresh(self, binary: int = 0):
        self.binary = binary

    def setRunMode(self, run_mode: str = "slow"):
        self.run_mode = run_mode

    def ocrFile(self, file_path: str, ocr_type: int = 3):
        inout = GpInOut(image=None, image_file=file_path, rect=[])

        def detect_run():
            inout.data = oc_gp.ocr_tomato_detect(self.mode, inout.img_inout(), recType=self.rec_type,
                                                  detBoxType=self.box_type, detUnclipRatio=self.ratio,
                                                  detScaleRatio=self.scale_ratio,
                                                  recScoreThreshold=self.threshold, returnType=self.return_type,
                                                  binaryThresh=self.binary, runMode=self.run_mode, type=ocr_type,
                                                  pattern=None)

        inout.data = None
        threading.Thread(target=detect_run).start()
        while inout.data is None:
            time.sleep(0.01)
        return inout.data

    def ocrBitmap(self, bitmap=None, ocr_type: int = 3):
        inout = GpInOut(image=bitmap, image_file=None, rect=[])

        def detect_run():
            inout.data = oc_gp.ocr_tomato_detect(self.mode, inout.img_inout(), recType=self.rec_type,
                                                  detBoxType=self.box_type, detUnclipRatio=self.ratio,
                                                  detScaleRatio=self.scale_ratio,
                                                  recScoreThreshold=self.threshold, returnType=self.return_type,
                                                  binaryThresh=self.binary, runMode=self.run_mode, type=ocr_type,
                                                  pattern=None)

        inout.data = None
        threading.Thread(target=detect_run).start()
        while inout.data is None:
            time.sleep(0.01)
        return inout.data

    def ocrCapture(self, rect=[], ocr_type: int = 3):
        # 截图模式：优先 HID 录屏帧，其次 WDA URL 直传 OC
        hid_img = _try_hid_raw()
        if hid_img:
            inout = GpInOut(image=hid_img, rect=rect, skip_cache=True)
        else:
            wda_url = _get_wda_screenshot_url()
            if wda_url:
                inout = GpInOut(image_file=wda_url, rect=rect, skip_cache=True)
            else:
                inout = GpInOut(rect=rect, native_scale=False)

        def detect_run():
            inout.data = oc_gp.ocr_tomato_detect(self.mode, inout.img_inout(), recType=self.rec_type,
                                                  detBoxType=self.box_type, detUnclipRatio=self.ratio,
                                                  detScaleRatio=self.scale_ratio,
                                                  recScoreThreshold=self.threshold, returnType=self.return_type,
                                                  binaryThresh=self.binary, runMode=self.run_mode, type=ocr_type,
                                                  pattern=None)

        inout.data = None
        threading.Thread(target=detect_run).start()
        while inout.data is None:
            time.sleep(0.01)
        return inout.data

    def findTapPoint(self, text: str = ""):
        result = [None]

        def detect_find_tap_point():
            result[0] = oc_gp.ocr_tomato_find_tap_point(text)

        threading.Thread(target=detect_find_tap_point).start()
        while result[0] is None:
            time.sleep(0.01)
        return result[0]

    def findTapPoints(self, text: str = ""):
        result = [None]

        def detect_find_tap_points():
            result[0] = oc_gp.ocr_tomato_find_tap_points(text)

        threading.Thread(target=detect_find_tap_points).start()
        while result[0] is None:
            time.sleep(0.01)
        return result[0]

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

        if TomatoOCR.last_license != license:
            TomatoOCR.is_init = False

        if not TomatoOCR.is_init:
            print("***  欢迎使用TomatoOCR文字识别工具，官网地址https://www.52tomato.com  ***")
            result = oc_gp.ocr_tomato_init(modelPath=model_path, mode=mode, httpIntervalTime=http_interval_time,
                                           license=license, remark=remark)
            if isinstance(result, dict) and result.get('status') == 'success':
                TomatoOCR.is_init = True
                TomatoOCR.last_license = license
            print(result)

        # 截图模式：优先 HID 录屏帧，其次 WDA URL 直传 OC
        use_capture = (bitmap is None and file is None)
        if use_capture:
            hid_img = _try_hid_raw()
            if hid_img:
                inout = GpInOut(image=hid_img, rect=capture, skip_cache=True)
            else:
                wda_url = _get_wda_screenshot_url()
                if wda_url:
                    inout = GpInOut(image_file=wda_url, rect=capture, skip_cache=True)
                else:
                    inout = GpInOut(rect=capture, native_scale=False)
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


# 兼容小写引用
TomatoOcr = TomatoOCR
