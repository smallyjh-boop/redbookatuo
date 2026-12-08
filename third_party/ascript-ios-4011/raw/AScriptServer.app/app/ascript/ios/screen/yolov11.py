"""
YOLO 目标检测 — 支持 YOLOv8/v11 (ncnn)
对齐 Android API
"""
import json
import threading
import time
from typing import Union

from PIL.Image import Image
from ascript.ios.developer.api import oc_gp


_labels = {}


def load(param_path: str, bin_path: str, yaml_path: str = None, nc: int = 0, use_gpu: bool = False):
    """加载模型
    :param param_path: .param 文件路径
    :param bin_path: .bin 文件路径
    :param yaml_path: data.yaml 路径（可选，用于读取类别名称）
    :param nc: 类别数（0=自动检测）
    :param use_gpu: 是否使用 GPU
    """
    global _labels
    free()
    result = oc_gp.yolov11_load(param_path, bin_path, use_gpu)

    # 读取 yaml 标签
    _labels = {}
    if yaml_path:
        try:
            _labels = _parse_yaml_labels(yaml_path)
        except Exception:
            pass

    return result


def detect(img: Union[Image, str] = None, target_size: int = 640,
           threshold=0.4, nms_threshold=0.5, rect=None):
    """检测目标
    :return: [{"class_id":0, "confidence":0.95, "rect":[x1,y1,x2,y2], "tag":"label"}]
    """
    if img is None:
        from ascript.ios.screen import capture
        img = capture()

    res = [None]

    def _run():
        res[0] = oc_gp.yolov11_detect(img, target_size, threshold, nms_threshold, rect)

    t = threading.Thread(target=_run)
    t.start()
    t.join(timeout=30)

    results = res[0] or []

    # 附加标签名
    for r in results:
        cid = r.get("class_id", -1)
        r["tag"] = _labels.get(cid, None)

    return results


def free():
    """释放模型"""
    global _labels
    _labels = {}
    oc_gp.yolov11_free()


def nc():
    """获取模型类别数"""
    return oc_gp.yolov11_nc()


def _parse_yaml_labels(yaml_path):
    """解析 data.yaml 中的 names 字段"""
    labels = {}
    try:
        with open(yaml_path, 'r', encoding='utf-8') as f:
            content = f.read()

        # 简单解析 names 字段（不依赖 pyyaml）
        import re
        # 格式 1: names: ['a', 'b', 'c']
        m = re.search(r"names\s*:\s*\[(.+?)\]", content)
        if m:
            items = re.findall(r"['\"](.+?)['\"]", m.group(1))
            for i, name in enumerate(items):
                labels[i] = name
            return labels

        # 格式 2: names:\n  0: a\n  1: b
        in_names = False
        for line in content.split('\n'):
            stripped = line.strip()
            if stripped.startswith('names'):
                in_names = True
                continue
            if in_names:
                m2 = re.match(r'(\d+)\s*:\s*(.+)', stripped)
                if m2:
                    labels[int(m2.group(1))] = m2.group(2).strip().strip("'\"")
                elif stripped and not stripped.startswith('#') and not stripped.startswith('-'):
                    break
    except Exception:
        pass
    return labels
