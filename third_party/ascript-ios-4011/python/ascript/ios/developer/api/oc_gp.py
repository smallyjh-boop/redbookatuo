import json
import os.path
import io
import re

from PIL.Image import Image
from typing import List, Union
from rubicon.objc import ObjCClass
import ctypes
from rubicon.objc import api
from ascript.ios.developer.api.dao import ImgInout
from ascript.ios.screen.gp import Point


def image_to_ocdata(image):
    import numpy as np
    if isinstance(image, np.ndarray):
        import cv2
        from PIL import Image as _PILImage
        if len(image.shape) == 2:
            image = _PILImage.fromarray(image)
        else:
            image = _PILImage.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    image_byte_array = io.BytesIO()
    image.save(image_byte_array, format='PNG')
    image_byte_array = image_byte_array.getvalue()

    def convert_byte_array_to_nsdata(byte_array):
        buffer = (ctypes.c_ubyte * len(byte_array))(*byte_array)
        return ObjCClass('NSData').dataWithBytes_length_(buffer, len(byte_array))

    # 大图data
    large_byte_array = image_byte_array
    largeOCData = convert_byte_array_to_nsdata(large_byte_array)
    return largeOCData


def screen_cache(cache: bool, img_inout: ImgInout):
    PythonBridge = ObjCClass("PythonBridge")
    if cache:
        if img_inout.image_file:
            result = PythonBridge.startPyImgCache_filePath_fileData_(True, img_inout.image_file, None)
            # print(f"result: {result}")
        elif img_inout.image is not None:
            largeOCData = image_to_ocdata(img_inout.image)
            result = PythonBridge.startPyImgCache_filePath_fileData_(True, None, largeOCData)
    else:
        # print("释放缓存")
        result = PythonBridge.startPyImgCache_filePath_fileData_(False, None, None)


def find_all_template(img_inout: ImgInout, image_search: List[str], threshold=0.5, rgb: bool = False, max_res=-1):
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])
    ASOpencvUtils = ObjCClass("ASOpencvUtils")
    if img_inout.image_file:
        result = ASOpencvUtils.processSmallImgLocationInLargeImgFile_smallByteArray_rect_rgb_threshold_maxCount_(
            img_inout.image_file, image_search, rect_params, rgb, threshold, max_res)
    elif img_inout.image is not None:
        largeOCData = image_to_ocdata(img_inout.image)
        result = ASOpencvUtils.processSmallImageLocationInLargeImage_smallByteArray_rect_threshold_maxCount_(
            largeOCData, image_search, rect_params, threshold, max_res)

    else:
        result = ASOpencvUtils.processSmallImgLocationInLargeImgFile_smallByteArray_rect_rgb_threshold_maxCount_(None,
                                                                                                                 image_search,
                                                                                                                 rect_params,
                                                                                                                 rgb,
                                                                                                                 threshold,
                                                                                                                 max_res)
    res = []
    for r in result:
        r = api.py_from_ns(r)
        x = r['x']
        y = r['y']
        w = r['w']
        h = r['h']
        c = r['confidence']
        center_x = x + w / 2
        center_y = y + h / 2
        if c >= threshold:
            res.append({
                "result": (center_x, center_y),
                "rect": (x, y, x + w, y + h),
                "center_x": center_x,
                "center_y": center_y,
                "confidence": c
            })

    return res


def find_sift(img_inout: ImgInout, image_search: List[str], threshold=0.5, rgb: bool = False,
              max_res: int = 0):
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])

    ASOpencvUtils = ObjCClass("ASOpencvUtils")
    if img_inout.image_file:
        result = ASOpencvUtils.findSiftWithImgFile_imageSearch_threshold_rect_rgb_maxcnt_(img_inout.image_file,
                                                                                          image_search, threshold,
                                                                                          rect_params, rgb, max_res)
    elif img_inout.image is not None:
        largeOCData = image_to_ocdata(img_inout.image)
        result = ASOpencvUtils.findSiftWithImageSource_imageSearch_threshold_rect_rgb_maxcnt_(largeOCData, image_search,
                                                                                              threshold, rect_params,
                                                                                              rgb, max_res)
    else:
        result = ASOpencvUtils.findSiftWithImgFile_imageSearch_threshold_rect_rgb_maxcnt_(None,
                                                                                          image_search, threshold,
                                                                                          rect_params, rgb, max_res)

    res = []
    for r in result:
        r = api.py_from_ns(r)
        x = r['x']
        y = r['y']
        w = r['w']
        h = r['h']
        c = r['confidence']
        center_x = x + w / 2
        center_y = y + h / 2
        if c >= threshold:
            res.append({
                "result": (center_x, center_y),
                "rect": (x, y, x + w, y + h),
                "center_x": center_x,
                "center_y": center_y,
                "confidence": c
            })

    return res


def _ocr_results_to_list(result, threshold=0.2, pattern=None):
    """将 OC 层返回的 OCR 结果统一转成 Python dict 列表"""
    res = []
    for r in result:
        r = api.py_from_ns(r)
        x = r['x']
        y = r['y']
        w = r['w']
        h = r['h']
        txt = r['txt']
        c = r['confidence']
        center_x = x + w / 2
        center_y = y + h / 2
        match = True
        if pattern:
            if not re.search(pattern, txt):
                match = False
        if c >= threshold and match:
            res.append({
                "result": (center_x, center_y),
                "rect": (x, y, x + w, y + h),
                "center_x": center_x,
                "center_y": center_y,
                "confidence": c,
                "text": txt
            })
    return res


# MODE 常量（和 screen/__init__.py 的 Ocr 类对齐）
_MODE_MLK = 1
_MODE_PADDLE = 3
_MODE_VISION = 5
_MODE_PADDLE_V5 = 6


def ocr(mode: int, img_inout: ImgInout, threshold=0.2, pattern=None):
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])
    ASOcrUtils = ObjCClass("ASOcrUtils")

    if mode == _MODE_VISION:
        # Apple Vision OCR
        if img_inout.image_file:
            result = ASOcrUtils.ocrVisionWithPath_rect_(img_inout.image_file, rect_params)
        elif img_inout.image is not None:
            largeOCData = image_to_ocdata(img_inout.image)
            result = ASOcrUtils.ocrVisionWithData_rect_(largeOCData, rect_params)
        else:
            result = ASOcrUtils.ocrVisionWithPath_rect_(None, rect_params)
    else:
        # PaddleOCR v5 (ncnn) — 所有 Paddle 模式统一走 V5
        ASOcrV5Bridge = ObjCClass("ASOcrV5Bridge")
        if img_inout.image_file:
            result = ASOcrV5Bridge.ocrWithPath_rect_(img_inout.image_file, rect_params)
        elif img_inout.image is not None:
            largeOCData = image_to_ocdata(img_inout.image)
            result = ASOcrV5Bridge.ocrWithData_rect_(largeOCData, rect_params)
        else:
            result = ASOcrV5Bridge.ocrWithPath_rect_(None, rect_params)

    return _ocr_results_to_list(result, threshold, pattern)

def ocr_tomato_init(modelPath = '', mode='', httpIntervalTime=0, license='', remark=''):
    ASOcrUtils = ObjCClass("ASOcrUtils")
    result = ASOcrUtils.iniTomatoOCRModelPath_mode_httpIntervalTime_license_remark_(modelPath, mode, httpIntervalTime, license, remark)
    return json.loads(api.py_from_ns(result))

def ocr_tomato_detect(mode: str, img_inout: ImgInout, recType='', detBoxType='', detUnclipRatio=1.9, detScaleRatio=1.0, recScoreThreshold=0.2,  returnType='json', binaryThresh=0, runMode='slow', type=3, pattern=None):
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])
    ASOcrUtils = ObjCClass("ASOcrUtils")
    if img_inout.image_file:
        result = ASOcrUtils.ocrTomatoUtilsWithPPath_rect_recType_detBoxType_detUnclipRatio_detScaleRatio_recScoreThreshold_returnType_binaryThresh_runMode_type_(img_inout.image_file, rect_params, recType, detBoxType, detUnclipRatio, detScaleRatio, recScoreThreshold, returnType, binaryThresh, runMode, type)
    elif img_inout.image is not None:
        largeOCData = image_to_ocdata(img_inout.image)
        result = ASOcrUtils.ocrTomatoUtilsWithPP_rect_recType_detBoxType_detUnclipRatio_detScaleRatio_recScoreThreshold_returnType_binaryThresh_runMode_type_(largeOCData, rect_params, recType, detBoxType, detUnclipRatio, detScaleRatio, recScoreThreshold, returnType, binaryThresh, runMode, type)
    else:
        result = ASOcrUtils.ocrTomatoUtilsWithPPath_rect_recType_detBoxType_detUnclipRatio_detScaleRatio_recScoreThreshold_returnType_binaryThresh_runMode_type_(None, rect_params, recType, detBoxType, detUnclipRatio, detScaleRatio, recScoreThreshold, returnType, binaryThresh, runMode, type)

    return _ocr_results_to_list(result, threshold=0, pattern=pattern)

def ocr_tomato_find_tap_point(keyowrd: str):
    ASOcrUtils = ObjCClass("ASOcrUtils")
    result = ASOcrUtils.ocrTomatoFindTapPoint_(keyowrd)
    r = api.py_from_ns(result)
    if r is None or r == "":
        return None
    return json.loads(r)

def ocr_tomato_find_tap_points(keyowrd: str):
    ASOcrUtils = ObjCClass("ASOcrUtils")
    result = ASOcrUtils.ocrTomatoFindTapPoints_(keyowrd)
    r = api.py_from_ns(result)
    if r is None or r == "":
        return None
    return json.loads(r)

def code_scanner(image: Image = None, image_file: str = None, rect=None, offset_x=0, offset_y=0):
    """条码/二维码识别（Apple Vision）"""
    rect_params = ""
    if rect:
        rect_params = ','.join([str(num) for num in rect])

    ASOcrUtils = ObjCClass("ASOcrUtils")
    if image_file:
        result = ASOcrUtils.barcodeScanWithPath_rect_(image_file, rect_params)
    elif image is not None:
        largeOCData = image_to_ocdata(image)
        result = ASOcrUtils.barcodeScanWithData_rect_(largeOCData, rect_params)
    else:
        return []

    res = []
    for r in result:
        r = api.py_from_ns(r)
        x = r['x'] + offset_x
        y = r['y'] + offset_y
        w = r['w']
        h = r['h']
        txt = r['txt']
        btype = r['type']
        bformat = r['format']
        center_x = x + w / 2
        center_y = y + h / 2
        res.append({
            "result": (center_x, center_y),
            "rect": [x, y, x + w, y + h],
            "center_x": center_x,
            "center_y": center_y,
            "value": txt,
            "type": btype,
            "format": bformat
        })
    return res

def find_colors(img_inout: ImgInout, colors, space, ori, diff, num):
    """
        colors: 颜色特征 案例 "801,726,#0968A9|850,682,#FFFFFF|893,726,#FFFFFF"
        space: 最终结果颜色点间隔
        ori: 找色方向
        diff: rgb 三个颜色的每个通道最大绝对值色差.
        num: 最大结果数量
    """

    # 范围参数
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])

    diff = (diff[0] << 16) | (diff[1] << 8) | diff[2]
    ASFindColorHelp = ObjCClass("ASFindColorHelp")
    # 图片参数
    if img_inout.image_file:
        result = ASFindColorHelp.findColor_filePath_colors_diff_ori_space_rect_(num, img_inout.image_file, colors, diff,
                                                                                ori, space, rect_params)
    elif img_inout.image is not None:
        largeOCData = image_to_ocdata(img_inout.image)
        result = ASFindColorHelp.findColor_fileData_colors_diff_ori_space_rect_(num, largeOCData, colors, diff, ori,
                                                                                space, rect_params)
    else:
        result = ASFindColorHelp.findColor_filePath_colors_diff_ori_space_rect_(num, None, colors, diff,
                                                                                ori, space, rect_params)

    res = []

    for r in result:
        ri = api.py_from_ns(r)
        del r
        x = ri['x']
        y = ri['y']
        res.append(Point(x, y))

    del result
    return res


def counting_color(img_inout: ImgInout, colors, diff):
    rect_params = ""
    if img_inout.rect:
        rect_params = ','.join([str(num) for num in img_inout.rect])

    diff = (diff[0] << 16) | (diff[1] << 8) | diff[2]

    result = 0
    ASFindColorHelp = ObjCClass("ASFindColorHelp")
    if img_inout.image_file:
        result = ASFindColorHelp.countingColorWithPath_colors_rect_diff_(img_inout.image_file, colors, rect_params,
                                                                         diff)
    elif img_inout.image is not None:
        largeOCData = image_to_ocdata(img_inout.image)
        result = ASFindColorHelp.countingColorWithData_colors_rect_diff_(largeOCData, colors, rect_params, diff)
    else:
        result = ASFindColorHelp.countingColorWithPath_colors_rect_diff_(None, colors, rect_params,
                                                                         diff)
    return result


def yolov8_load(param_path: str, bin_path: str, nc: int, use_gpu: bool = False):
    """旧 v8 接口，转发到 v11"""
    return yolov11_load(param_path, bin_path, use_gpu)


def yolov8_detect(img: Union[Image, str], target_size: int = 640, threshold=0.4, nms_threshold=0.5, rect: str = None):
    """旧 v8 接口，转发到 v11"""
    return yolov11_detect(img, target_size, threshold, nms_threshold, rect)


def yolov8_free():
    """旧 v8 接口，转发到 v11"""
    return yolov11_free()


# ==================== YOLOv11 (ncnn) ====================

def yolov11_load(param_path: str, bin_path: str, use_gpu: bool = False):
    ASYolov11Bridge = ObjCClass("ASYolov11Bridge")
    return bool(ASYolov11Bridge.loadModel_bin_useGpu_(param_path, bin_path, use_gpu))


def yolov11_detect(img: Union[Image, str], target_size: int = 640, threshold=0.4, nms_threshold=0.5, rect=None):
    ASYolov11Bridge = ObjCClass("ASYolov11Bridge")

    # 裁剪处理
    offset_x, offset_y = 0, 0
    if rect and isinstance(img, Image):
        if isinstance(rect, (list, tuple)) and len(rect) >= 4:
            img = img.crop((rect[0], rect[1], rect[2], rect[3]))
            offset_x, offset_y = rect[0], rect[1]

    if isinstance(img, Image):
        largeOCData = image_to_ocdata(img)
        result = ASYolov11Bridge.detect_targetSize_scoreThreshold_nmsThreshold_(
            largeOCData, target_size, threshold, nms_threshold)
    elif isinstance(img, str):
        result = ASYolov11Bridge.detectPath_targetSize_scoreThreshold_nmsThreshold_(
            img, target_size, threshold, nms_threshold)
    else:
        return []

    res = []
    for r in result:
        r = api.py_from_ns(r)
        rect_arr = list(r['rect'])
        # 加上裁剪偏移
        rect_arr[0] = int(rect_arr[0]) + offset_x
        rect_arr[1] = int(rect_arr[1]) + offset_y
        rect_arr[2] = int(rect_arr[2]) + offset_x
        rect_arr[3] = int(rect_arr[3]) + offset_y
        res.append({
            "class_id": int(r['class_id']),
            "confidence": float(r['confidence']),
            "rect": rect_arr
        })
    return res


def yolov11_free():
    ASYolov11Bridge = ObjCClass("ASYolov11Bridge")
    ASYolov11Bridge.freeModel()


def yolov11_nc():
    ASYolov11Bridge = ObjCClass("ASYolov11Bridge")
    return int(ASYolov11Bridge.getClassCount())
