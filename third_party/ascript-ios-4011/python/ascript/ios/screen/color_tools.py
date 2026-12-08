import json
import time
import numpy as np
from PIL import Image
from ascript.ios.screen.gp import Point


class ColorPoint:
    def __init__(self, x, y, rgb=None, diff=None):
        self.x = x
        self.y = y
        self.rgb = rgb
        self.diff = diff

    def __repr__(self):
        return json.dumps({
            "x": self.x,
            "y": self.y,
            "rgb": self.rgb,
        })

    def __sub__(self, other):
        self.x = self.x - other.x
        self.y = self.y - other.y
        return self


def hex_to_rgb(hex_color):
    hex_color = hex_color.lstrip('#')
    length = len(hex_color)
    if length != 6:
        raise ValueError("Invalid hex color code '{}'".format(hex_color))
    r = int(hex_color[:2], 16)
    g = int(hex_color[2:4], 16)
    b = int(hex_color[4:], 16)
    return [r, g, b]


def ana_colors_r(colors_str: str):
    # 拆分颜色
    colors = []
    index = 0
    for color_str in colors_str.split('|'):
        # 将 RGB 颜色值转换为整数数组
        c_s = color_str.split(',')

        color = c_s[2]
        diff = None
        if '-' in color:
            color, diff = color.split('-')
            if diff:
                diff = hex_to_rgb(diff)

        if index == 0:
            colors.append(ColorPoint(int(c_s[0]), int(c_s[1]), hex_to_rgb(color), diff))
        else:
            colors.append(ColorPoint(int(c_s[0]), int(c_s[1]), hex_to_rgb(color), diff) - colors[0])

        index = index + 1

    return colors


def ana_colors(colors_str: str):
    # 拆分颜色
    colors = []
    index = 0
    for color_str in colors_str.split('|'):
        # 将 RGB 颜色值转换为整数数组
        c_s = color_str.split(',')

        color = c_s[2]
        diff = None
        if '-' in color:
            color, diff = color.split('-')
            if diff:
                diff = hex_to_rgb(diff)

        colors.append(ColorPoint(int(c_s[0]), int(c_s[1]), hex_to_rgb(color), diff))

        index = index + 1

    return colors


def ana_single_scolors(colors_str: str):
    colors = []
    index = 0
    for color_str in colors_str.split('|'):
        # 将 RGB 颜色值转换为整数数组
        color = color_str
        diff = None
        if '-' in color:
            color, diff = color.split('-')
            if diff:
                diff = hex_to_rgb(diff)

        colors.append(ColorPoint(0, 0, hex_to_rgb(color), diff))

        index = index + 1

    return colors


def compare_color(color1, color2, diff):
    for i in range(2):
        if abs(color1[i].astype(np.int32) - color2[i]) > diff[i]:
            return False
    return True


def compare_color_n(color1, color2, diff):
    for i in range(2):
        if abs(color1[i] - color2[i]) > diff[i]:
            return False
    return True


def check_color(colors, y, x, h, w, diff, image: np.ndarray):
    color = colors[0]
    if compare_color(image[y, x], color.rgb, diff if color.diff is None else color.diff):
        for i in range(1, len(colors)):
            color = colors[i]
            ny = color.y + y
            nx = color.x + x
            if nx < 0 or ny < 0 or nx >= w or ny >= h:
                return False
            if not compare_color(image[ny, nx], color.rgb, diff if color.diff is None else color.diff):
                return False
        return True
    return False


def check_space(y, x, space_blocks):
    for block in space_blocks:
        if block[0] < y < block[1] and block[2] < x < block[3]:
            return False

    return True


# ★ 2D 掩码平移:out[y,x] = mask[y+oy, x+ox],越界处置 False(等价 check_color 的边界判定)
def _shift_mask(mask, oy, ox):
    H, W = mask.shape
    out = np.zeros_like(mask)
    dy0 = max(0, -oy); dy1 = min(H, H - oy)
    dx0 = max(0, -ox); dx1 = min(W, W - ox)
    if dy0 < dy1 and dx0 < dx1:
        out[dy0:dy1, dx0:dx1] = mask[dy0 + oy:dy1 + oy, dx0 + ox:dx1 + ox]
    return out


# ★ 多点找色 ori=2 的向量化版(等价原逐像素双层循环,快几十~几百倍)。
#   逻辑完全不变:锚点+各偏移点 2 通道(R/G)比较、每点 diff、边界、space 去重、num、ori=2 行优先顺序。
def _find_colors_vec_o2(colors, rect, space, diff, num, image, rows, cols):
    R = image[:, :, 0].astype(np.int32)
    G = image[:, :, 1].astype(np.int32)
    def cmask(cp):
        d = cp.diff if cp.diff is not None else diff
        return (np.abs(R - cp.rgb[0]) <= d[0]) & (np.abs(G - cp.rgb[1]) <= d[1])
    match = cmask(colors[0])                       # 锚点(偏移 0,0)
    for i in range(1, len(colors)):
        cp = colors[i]
        match &= _shift_mask(cmask(cp), cp.y, cp.x)  # 偏移点:cp.y/cp.x 已是相对锚点的偏移
        if not match.any():
            return []
    # 锚点必须落在 rect 内(偏移点只要在图内即可,_shift_mask 已处理)
    y0, y1 = max(0, rect[1]), min(rows, rect[3])
    x0, x1 = max(0, rect[0]), min(cols, rect[2])
    rm = np.zeros((rows, cols), dtype=bool)
    rm[y0:y1, x0:x1] = True
    match &= rm
    ys, xs = np.where(match)                        # 行优先(y升→x升)= ori=2 扫描顺序
    points = []
    blocks = []
    for y, x in zip(ys.tolist(), xs.tolist()):
        skip = False
        for b in blocks:
            if b[0] < y < b[1] and b[2] < x < b[3]:
                skip = True; break
        if skip:
            continue
        points.append(Point(int(x), int(y)))
        if num != -1 and len(points) >= num:
            return points
        blocks.append((y - space, y + space, x - space, x + space))
    return points


def find_colors(colors: str, rect: tuple = None, space: int = 5, ori: int = 2, diff: list = (5, 5, 5), num=-1,
                image: Image.Image = None):
    colors = ana_colors_r(colors)

    image = np.array(image)
    rows, cols, _ = image.shape
    if ori == 1:
        pass
    points = []
    points_block = []

    if rect is None:
        rect = [0, 0, cols, rows]

    # ★ ori=2(默认)走向量化快路;出错则回退原逐像素循环(零风险)
    if ori == 2:
        try:
            return _find_colors_vec_o2(colors, rect, space, diff, num, image, rows, cols)
        except Exception as _e:
            print("[find_colors] 向量化回退原循环:", _e)

    print("start", time.time())

    # 这里是根据不通的方向遍历图片 ,默认是2

    if ori == 1:
        for x in range(rect[0], rect[2]):
            for y in range(rect[1], rect[3]):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 2:
        # 双层循环,遍历图像的没一个像素
        for y in range(rect[1], rect[3]):
            for x in range(rect[0], rect[2]):
                # 检测当前 坐标 是否 在已存在点的范围之内. 如果存在放弃. 如果不存在继续
                # 检测 颜色当前点颜色规则是否符合.
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 3:
        for y in range(rect[1], rect[3]):
            for x in range(rect[2] - 1, rect[0], -1):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 4:
        for x in range(rect[2] - 1, rect[0], -1):
            for y in range(rect[1], rect[3]):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 5:
        for x in range(rect[2] - 1, rect[0], -1):
            for y in range(rect[3] - 1, rect[1], -1):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 6:
        for y in range(rect[3] - 1, rect[1], -1):
            for x in range(rect[2] - 1, rect[0], -1):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    elif ori == 7:
        for y in range(rect[3] - 1, rect[1], -1):
            for x in range(rect[0], rect[2]):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))

    elif ori == 8:
        for x in range(rect[0], rect[2]):
            for y in range(rect[3] - 1, rect[1], -1):
                if check_space(y, x, points_block) and check_color(colors, y, x, rows, cols, diff, image):
                    points.append(Point(x, y))
                    if num != -1 and len(points) >= num:
                        return points
                    points_block.append((y - space, y + space, x - space, x + space))
    # if ori == 2:

    print("end", time.time())

    return points


def count_colors(colors_str: str, rect: tuple = None, diff: list = (5, 5, 5), image=None):
    """★ 数图中匹配指定颜色的像素数(正确语义,替原生坏实现)。
    rect 内、3 通道按 diff 容差;多色 `c1|c2` 取并集(每像素只算一次)。
    兼容两种格式:`#RRGGBB[-差]`(计数常用,无坐标)和 `x,y,#RRGGBB[-差]`(取最后一段当颜色,坐标忽略)。
    image 须为 RGB(PIL 或 RGB np)。numpy 向量化,快。"""
    # 兼容解析:每段按 '|' 分,颜色取逗号分隔的最后一段(故 "#c" 和 "x,y,#c" 都行)
    specs = []
    for part in colors_str.split('|'):
        col = part.split(',')[-1].strip()
        d = None
        if '-' in col:
            col, dd = col.split('-', 1)
            d = hex_to_rgb(dd) if dd else None
        specs.append((hex_to_rgb(col), d))
    image = np.array(image)
    rows, cols = image.shape[0], image.shape[1]
    if rect is None:
        rect = [0, 0, cols, rows]
    x0, y0 = max(0, int(rect[0])), max(0, int(rect[1]))
    x1, y1 = min(cols, int(rect[2])), min(rows, int(rect[3]))
    if x0 >= x1 or y0 >= y1:
        return 0
    sub = image[y0:y1, x0:x1]
    R = sub[:, :, 0].astype(np.int32)
    G = sub[:, :, 1].astype(np.int32)
    B = sub[:, :, 2].astype(np.int32)
    total = None
    for rgb, d in specs:
        dd = d if d is not None else diff
        m = (np.abs(R - rgb[0]) <= dd[0]) & (np.abs(G - rgb[1]) <= dd[1]) & (np.abs(B - rgb[2]) <= dd[2])
        total = m if total is None else (total | m)
    return int(total.sum()) if total is not None else 0
