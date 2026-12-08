"""
点阵字库识别引擎 (Python 版，对齐 Android AiPictrueUtils)

核心流程：
1. 读取字库文件，解析每个字模（字符+颜色+二值化矩阵）
2. 按颜色分组，相同颜色只二值化一次
3. 滑窗匹配：字模在二值化源图上滑动，统计前景像素命中率
4. NMS 去重（非极大值抑制）
5. 按行分组排序，拼接文字
"""

import re
import numpy as np
from PIL import Image

# Base-76 编码字符集（和 Android MathUtils 一致）
RADIX_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!@}{[])(*?><~`$^"
RADIX_BASE = len(RADIX_CHARS)


def _decode_radix(encoded, width):
    """Base-76 解码为二进制字符串，补齐到 width 位"""
    val = 0
    for ch in encoded:
        idx = RADIX_CHARS.find(ch)
        if idx < 0:
            idx = 0
        val = val * RADIX_BASE + idx
    bits = bin(val)[2:]
    return bits.zfill(width)


def _parse_color(color_str):
    """解析颜色字符串 '#RRGGBB-#RRGGBB' 为 (r,g,b) 和 (tr,tg,tb) 容差"""
    m = re.match(r'#([0-9a-fA-F]{6})-#([0-9a-fA-F]{6})', color_str)
    if not m:
        # 尝试不带容差的格式
        m2 = re.match(r'#([0-9a-fA-F]{6})', color_str)
        if m2:
            fg = m2.group(1)
            r, g, b = int(fg[0:2], 16), int(fg[2:4], 16), int(fg[4:6], 16)
            return (r, g, b), (5, 5, 5)
        return None, None
    fg = m.group(1)
    tl = m.group(2)
    r, g, b = int(fg[0:2], 16), int(fg[2:4], 16), int(fg[4:6], 16)
    tr, tg, tb = int(tl[0:2], 16), int(tl[2:4], 16), int(tl[4:6], 16)
    return (r, g, b), (tr, tg, tb)


class Fontx:
    """单个字模"""
    __slots__ = ('name', 'color_key', 'fg_color', 'tolerance', 'width', 'height', 'fg_count', 'rows')

    def __init__(self, line):
        parts = line.strip().split('|')
        if len(parts) != 5:
            raise ValueError("invalid font line")
        self.name = parts[0]
        self.color_key = parts[1]
        self.height = int(parts[2])
        self.width = int(parts[3])
        enc_rows = parts[4].split('&')

        # 解码每行为 numpy 数组
        self.rows = np.zeros((self.height, self.width), dtype=np.uint8)
        self.fg_count = 0
        for y in range(min(self.height, len(enc_rows))):
            bits = _decode_radix(enc_rows[y], self.width)
            for x in range(min(self.width, len(bits))):
                if bits[x] == '1':
                    self.rows[y, x] = 1
                    self.fg_count += 1

        self.fg_color, self.tolerance = _parse_color(self.color_key)


def read_fonts(lib_path):
    """读取字库文件"""
    fonts = []
    try:
        with open(lib_path, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    fonts.append(Fontx(line))
                except Exception:
                    pass
    except Exception:
        pass
    return fonts


def _binarize(img_arr, fg_color, tolerance):
    """二值化：匹配前景色的像素为1，其他为0。返回 (matrix, fg_count)，不裁剪。"""
    r, g, b = fg_color
    tr, tg, tb = tolerance
    dr = np.abs(img_arr[:, :, 0].astype(np.int16) - r) <= tr
    dg = np.abs(img_arr[:, :, 1].astype(np.int16) - g) <= tg
    db = np.abs(img_arr[:, :, 2].astype(np.int16) - b) <= tb
    matrix = (dr * dg * db).astype(np.uint8)
    fg_count = int(matrix.sum())
    if fg_count == 0:
        return None, 0
    return matrix, fg_count


def _sliding_window_match(source, fonts, threshold):
    """滑窗匹配：用 cv2.filter2D 卷积加速，一次卷积算出所有位置的匹配分数"""
    import cv2
    src_h, src_w = source.shape
    source_f = source.astype(np.float32)
    results = []

    for font in fonts:
        pat_w = font.width
        pat_h = font.height
        if pat_w == 0 or pat_h == 0:
            continue
        if pat_w > src_w or pat_h > src_h:
            continue

        fg_count = font.fg_count
        if fg_count == 0:
            continue

        # 用字模作为卷积核，卷积结果就是每个位置的前景像素命中数
        kernel = font.rows.astype(np.float32)
        # filter2D 做的是相关（不是卷积），anchor 在中心
        # 用 matchTemplate 更合适——TM_CCORR 就是点积
        match_map = cv2.matchTemplate(source_f, kernel, cv2.TM_CCORR)
        # match_map[y, x] = sum(source[y:y+h, x:x+w] * kernel)
        # 即前景像素命中数

        # 找所有超过阈值的位置
        sim_map = match_map / fg_count
        locs = np.where(sim_map >= threshold)

        for y, x in zip(locs[0], locs[1]):
            results.append({
                'x': int(x), 'y': int(y),
                'w': pat_w, 'h': pat_h,
                'sim': float(sim_map[y, x]),
                'text': font.name
            })

    return results


def _nms_filter(results, iou_threshold=0.3):
    """NMS 去重。同相似度下按面积降序，保证大字先保留再抑制嵌在里面的小字。"""
    if len(results) <= 1:
        return results

    # 按相似度降序；同分时按面积降序（如"四"先于"一"）
    results.sort(key=lambda r: (r['sim'], r['w'] * r['h']), reverse=True)
    kept = []
    suppressed = [False] * len(results)

    for i in range(len(results)):
        if suppressed[i]:
            continue
        kept.append(results[i])
        ri = results[i]
        ax1, ay1 = ri['x'], ri['y']
        ax2, ay2 = ax1 + ri['w'], ay1 + ri['h']
        area_a = ri['w'] * ri['h']

        for j in range(i + 1, len(results)):
            if suppressed[j]:
                continue
            rj = results[j]
            bx1, by1 = rj['x'], rj['y']
            bx2, by2 = bx1 + rj['w'], by1 + rj['h']

            ix1 = max(ax1, bx1)
            iy1 = max(ay1, by1)
            ix2 = min(ax2, bx2)
            iy2 = min(ay2, by2)

            if ix1 < ix2 and iy1 < iy2:
                intersection = (ix2 - ix1) * (iy2 - iy1)
                area_b = rj['w'] * rj['h']
                iou = intersection / (area_a + area_b - intersection)
                if iou > iou_threshold:
                    suppressed[j] = True
                    continue
                # 小字被大字显著包含时抑制小字（IoU 对"小块嵌入大块"不敏感）
                if area_b < area_a:
                    containment = intersection / area_b
                    if containment >= 0.8:
                        suppressed[j] = True

    return kept


def _sort_and_concat(results):
    """按行分组排序，拼接文字"""
    if not results:
        return ""

    # 按 y 排序，相近 y 的归为同一行
    results.sort(key=lambda r: (r['y'], r['x']))

    lines = []
    current_line = [results[0]]
    for r in results[1:]:
        # 如果 y 差距超过行高的一半，认为换行了
        prev_y = current_line[0]['y']
        prev_h = current_line[0]['h']
        if abs(r['y'] - prev_y) > prev_h * 0.5:
            lines.append(current_line)
            current_line = [r]
        else:
            current_line.append(r)
    lines.append(current_line)

    text = ""
    for line in lines:
        line.sort(key=lambda r: r['x'])
        for r in line:
            text += r['text']
    return text


def ocrx(lib_path, image, offset_x=0, offset_y=0, region=90):
    """
    点阵字库识别主入口

    :param lib_path: 字库文件路径
    :param image: PIL Image 或 numpy array (RGB)
    :param offset_x: 偏移 X
    :param offset_y: 偏移 Y
    :param region: 相似度阈值 0-100
    :return: {"text": "识别文字", "fonts": [匹配结果列表]}
    """
    fonts = read_fonts(lib_path)
    if not fonts:
        return {"text": "", "fonts": []}

    if isinstance(image, Image.Image):
        img_arr = np.array(image.convert("RGB"))
    else:
        img_arr = image

    threshold = region / 100.0

    # 按颜色分组
    color_groups = {}
    for f in fonts:
        key = f.color_key
        if key not in color_groups:
            color_groups[key] = []
        color_groups[key].append(f)

    all_results = []

    # 每组颜色二值化一次，然后匹配该组所有字模
    for color_key, group_fonts in color_groups.items():
        fg_color = group_fonts[0].fg_color
        tolerance = group_fonts[0].tolerance
        if fg_color is None:
            continue

        source, fg_count = _binarize(img_arr, fg_color, tolerance)
        if source is None or fg_count == 0:
            continue

        matches = _sliding_window_match(source, group_fonts, threshold)

        for r in matches:
            r['x'] += offset_x
            r['y'] += offset_y
            all_results.append(r)

    # NMS 去重
    all_results = _nms_filter(all_results, 0.3)

    # 排序拼接
    text = _sort_and_concat(all_results)

    return {"text": text, "fonts": all_results}
