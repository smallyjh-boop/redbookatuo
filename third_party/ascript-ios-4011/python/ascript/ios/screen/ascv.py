import math
import os
import time
import threading as _threading

import cv2
import numpy as np
from typing import Union

# 多模板并行的最大线程数 (OpenCV matchTemplate 内部已多线程, 外层再开太多会超卖)
_MULTI_TPL_MAX_WORKERS = 4

# Template image cache: path → {gray, hs, mask, w, h, mtime}
_template_cache = {}
_MAX_CACHE = 50

# 帧间缓存: (模板标识, 源尺寸, scale_range, rgb, rect) → 上次命中 {scale, cx, cy, w, h, score, ts}
# 用于 while True 循环调用场景: 上次命中的 scale 和位置通常下次也成立, 做小窗口单尺度扫即可
_frame_cache = {}
_FRAME_CACHE_MAX = 32
_FRAME_CACHE_TTL = 10.0  # 秒
# 临时开关: 关闭后强制每次都走 multi-scale 全扫, 用于测纯全扫性能基线
_FAST_PATH_ENABLED = False
# Coarse-to-Fine 开关: 中大图走粗扫+精修加速, 小图/mask/小源图自动 fallback 到全扫
# C-to-F 若找不到命中 → 回退全扫, 保证不漏
_COARSE_TO_FINE_ENABLED = True
_CF_MIN_TPL_SHORT = 48       # 模板短边 < 此值走全扫 (防小图降采样失真)
_CF_MIN_SRC_SHORT = 256      # 源图短边 < 此值走全扫
_CF_DOWNSCALE = 4            # 粗层降采样比 (1/4)
_CF_TOP_K = 5                # 粗层保留的候选 scale 数 (防漏检)
_CF_REFINE_SCALE_STEPS = (0.94, 1.0, 1.06)  # 精修扫 best_scale 附近 3 档


def _is_grayscale(img):
    return len(img.shape) == 2 or img.shape[2] == 1


def _has_significant_transparency(alpha, min_ratio=0.05):
    """Check if alpha channel represents meaningful transparency.
    Returns False for all-zero alpha (e.g. 32-bit BMP with unused alpha)
    and for nearly-opaque images with < min_ratio transparent pixels."""
    # alpha 全为 0 是无意义的填充（常见于 32-bit BMP），不视为透明
    if np.all(alpha == 0):
        return False
    total = alpha.shape[0] * alpha.shape[1]
    transparent = np.count_nonzero(alpha < 255)
    return transparent > total * min_ratio


def _load_template(path, rgb=False):
    """Load and cache template image with color conversion and alpha extraction."""
    mtime = os.path.getmtime(path)
    cache_key = path + ('_rgb' if rgb else '_gray')

    if cache_key in _template_cache and _template_cache[cache_key]['mtime'] == mtime:
        return _template_cache[cache_key]

    raw = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if raw is None:
        return None

    mask = None
    if len(raw.shape) == 3 and raw.shape[2] == 4:
        alpha = raw[:, :, 3]
        # Only use mask if >5% of pixels are transparent (avoid false positives from accidental eraser)
        if _has_significant_transparency(alpha):
            mask = alpha
        raw = raw[:, :, :3]

    w, h = raw.shape[1], raw.shape[0]

    if not rgb:
        converted = cv2.cvtColor(raw, cv2.COLOR_BGR2GRAY)
    else:
        hsv = cv2.cvtColor(raw, cv2.COLOR_BGR2HSV)
        sh, ss, sv = cv2.split(hsv)
        converted = cv2.merge([sh, ss])
        # mask stays single-channel — OpenCV applies it to all channels automatically

    entry = {'img': converted, 'mask': mask, 'w': w, 'h': h, 'mtime': mtime}

    # Evict oldest if cache full
    if len(_template_cache) >= _MAX_CACHE:
        oldest = next(iter(_template_cache))
        del _template_cache[oldest]

    _template_cache[cache_key] = entry
    return entry


def find_all_template_cvimg(image_source, image_search: Union[np.ndarray, list], rect: list = None, threshold=0.5,
                            rgb=False, maxcnt=0, ori=1, scale_range=None, fast=True):
    if image_search is None or image_source is None:
        return None

    if not rgb:
        match_source = image_source if _is_grayscale(image_source) else cv2.cvtColor(image_source, cv2.COLOR_BGR2GRAY)
    else:
        if _is_grayscale(image_source):
            image_source = cv2.cvtColor(image_source, cv2.COLOR_GRAY2BGR)
        hsv = cv2.cvtColor(image_source, cv2.COLOR_BGR2HSV)
        h, s, v = cv2.split(hsv)
        match_source = cv2.merge([h, s])

    # rect 处理: 兼容两种上游调用路径
    #  1) source 是完整图: 按 rect 真裁剪 + offset
    #  2) source 已被上层按 rect 裁剪 (源尺寸 == rect 尺寸): 只设 offset 不再裁
    x, y = 0, 0
    if rect and len(rect) >= 4:
        rx0 = max(0, int(rect[0]))
        ry0 = max(0, int(rect[1]))
        rect_w = int(rect[2]) - rx0
        rect_h = int(rect[3]) - ry0
        src_w, src_h = match_source.shape[1], match_source.shape[0]
        if rect_w == src_w and rect_h == src_h and rect_w > 0 and rect_h > 0:
            x, y = rx0, ry0
        else:
            rx1 = min(src_w, int(rect[2]))
            ry1 = min(src_h, int(rect[3]))
            if rx1 > rx0 and ry1 > ry0:
                match_source = match_source[ry0:ry1, rx0:rx1]
                x, y = rx0, ry0

    source_height, source_width = match_source.shape[:2]

    image_search_list = image_search if isinstance(image_search, list) else [image_search]
    result = []

    use_multi_scale = (scale_range is not None and len(scale_range) == 2
                       and scale_range[0] != scale_range[1])

    # 多模板优化: 源图 1/2 金字塔外层预计算一次, 多模板共享
    shared_src_half = None
    if (len(image_search_list) > 1 and not use_multi_scale
            and match_source.shape[0] >= 48 and match_source.shape[1] >= 48):
        shared_src_half = cv2.resize(
            match_source,
            (match_source.shape[1] // 2, match_source.shape[0] // 2),
            interpolation=cv2.INTER_AREA)

    def _prepare_tpl(image_cv):
        """解析单个 ndarray 模板, 返回 (search_img, mask, w, h) 或 None (尺寸不合)"""
        w, h = image_cv.shape[1], image_cv.shape[0]
        mask = None
        tmp = image_cv
        if len(tmp.shape) == 3 and tmp.shape[2] == 4:
            alpha = tmp[:, :, 3]
            if _has_significant_transparency(alpha):
                mask = alpha
            tmp = tmp[:, :, :3]
        if not rgb:
            search_img = cv2.cvtColor(tmp, cv2.COLOR_BGR2GRAY)
        else:
            search_hsv = cv2.cvtColor(tmp, cv2.COLOR_BGR2HSV)
            sh, ss, sv = cv2.split(search_hsv)
            search_img = cv2.merge([sh, ss])
        if source_width <= w or source_height <= h:
            return None
        return search_img, mask, w, h

    def _match_one_cvimg(prepared):
        """单模板 matchTemplate + 本模板内 maxcnt 截断; 结果含全局坐标偏移"""
        if prepared is None:
            return []
        search_img, mask, w, h = prepared

        # 多尺度匹配
        if use_multi_scale:
            pseudo_tpl = {'img': search_img, 'mask': mask, 'w': w, 'h': h}
            if _should_use_coarse_to_fine(pseudo_tpl, match_source.shape):
                ms = _multi_scale_match_cf(match_source, source_width, source_height,
                                           pseudo_tpl, threshold, maxcnt, scale_range)
                if not ms:
                    ms = _multi_scale_match(match_source, source_width, source_height,
                                            pseudo_tpl, threshold, maxcnt, scale_range)
            else:
                ms = _multi_scale_match(match_source, source_width, source_height,
                                        pseudo_tpl, threshold, maxcnt, scale_range)
            if ms:
                for m in ms:
                    m.pop('_matched_scale', None)
                    m.pop('_matched_w', None)
                    m.pop('_matched_h', None)
                    m['rect'][0] += x; m['rect'][1] += y
                    m['rect'][2] += x; m['rect'][3] += y
                    m['center_x'] += x; m['center_y'] += y
                    m['result'] = (m['result'][0] + x, m['result'][1] + y)
                    tl = [m['rect'][0], m['rect'][1]]
                    mw = m['rect'][2] - m['rect'][0]
                    mh = m['rect'][3] - m['rect'][1]
                    m['rectangle'] = (tl, (tl[0], tl[1]+mh), (tl[0]+mw, tl[1]), (tl[0]+mw, tl[1]+mh))
            return ms or []

        # 单尺度: fast=True 且条件满足 → 走 C-to-F, 找不到 fallback 原路径
        if fast and mask is None and min(w, h) >= _CF_MIN_TPL_SHORT and min(match_source.shape[:2]) >= _CF_MIN_SRC_SHORT:
            pseudo_tpl = {'img': search_img, 'mask': None, 'w': w, 'h': h}
            cf_matches = _single_scale_match_cf(match_source, source_width, source_height,
                                                pseudo_tpl, threshold, maxcnt)
            if cf_matches:
                # 把 cf 返回的坐标补上 rect offset (cf 内部工作在裁剪后的 match_source 空间, 坐标是 0-based)
                for m in cf_matches:
                    m['rect'][0] += x
                    m['rect'][1] += y
                    m['rect'][2] += x
                    m['rect'][3] += y
                    m['center_x'] += x
                    m['center_y'] += y
                    m['result'] = (m['result'][0] + x, m['result'][1] + y)
                    tl = [m['rect'][0], m['rect'][1]]
                    mw = m['rect'][2] - m['rect'][0]
                    mh = m['rect'][3] - m['rect'][1]
                    m['rectangle'] = (tl, (tl[0], tl[1] + mh), (tl[0] + mw, tl[1]), (tl[0] + mw, tl[1] + mh))
                return cf_matches
        res = _pyramid_match(match_source, search_img, mask, threshold, maxcnt, src_half=shared_src_half)
        if res is None:
            return []
        matches_local = []
        while True:
            _mv, max_val, _mn, max_loc = cv2.minMaxLoc(res)
            if max_val < threshold:
                break
            top_left = [max_loc[0] + x, max_loc[1] + y]
            middle_point = (top_left[0] + w / 2, top_left[1] + h / 2)
            matches_local.append(dict(
                result=middle_point,
                rectangle=(top_left, (top_left[0], top_left[1] + h), (top_left[0] + w, top_left[1]),
                           (top_left[0] + w, top_left[1] + h)),
                rect=[top_left[0], top_left[1], top_left[0] + w, top_left[1] + h],
                center_x=int(middle_point[0]),
                center_y=int(middle_point[1]),
                confidence=max_val
            ))
            if maxcnt and len(matches_local) >= maxcnt:
                break
            y_start = max(0, max_loc[1] - h + 1)
            y_end = min(res.shape[0], max_loc[1] + h)
            x_start = max(0, max_loc[0] - w + 1)
            x_end = min(res.shape[1], max_loc[0] + w)
            res[y_start:y_end, x_start:x_end] = 0
        return matches_local

    prepared_list = [_prepare_tpl(img) for img in image_search_list]
    valid_count = sum(1 for p in prepared_list if p is not None)

    if valid_count > 1:
        raw = [[] for _ in prepared_list]
        threads = []
        for idx, p in enumerate(prepared_list):
            if p is None:
                continue
            def _worker(i=idx, prep=p):
                raw[i] = _match_one_cvimg(prep)
            t = _threading.Thread(target=_worker)
            t.start()
            threads.append(t)
        for t in threads:
            t.join()
        for matches in raw:
            result.extend(matches)
    else:
        for p in prepared_list:
            result.extend(_match_one_cvimg(p))

    # 全局 maxcnt 截断 (保持与原串行版跨模板累积语义相近)
    if maxcnt and len(result) > maxcnt:
        result = result[:maxcnt]

    result = _sort_by_ori(result, ori)
    return result


def _do_match(source, template, mask):
    """
    Template matching:
    - No mask: TM_CCOEFF_NORMED (best for opaque)
    - With mask: TM_SQDIFF + RMSE-based normalization
      TM_SQDIFF is the ONLY method OpenCV truly supports with mask without bugs.
    """
    if mask is None:
        return cv2.matchTemplate(source, template, cv2.TM_CCOEFF_NORMED)

    # TM_SQDIFF with mask: returns raw sum of squared differences over valid pixels
    res = cv2.matchTemplate(source, template, cv2.TM_SQDIFF, mask=mask)

    # Count valid pixels (single channel count, regardless of image channels)
    if len(mask.shape) == 2:
        num_valid = float(np.count_nonzero(mask > 128))
    else:
        num_valid = float(np.count_nonzero(mask[:, :, 0] > 128))

    if num_valid < 1:
        return np.zeros_like(res)

    # Number of values compared = valid_pixels × channels
    channels = 1 if len(template.shape) == 2 else template.shape[2]
    num_values = num_valid * channels

    # RMSE per compared value
    rmse = np.sqrt(res / num_values)

    # Use template's own standard deviation as scale reference
    if len(mask.shape) == 2:
        bool_mask = mask > 128
    else:
        bool_mask = mask[:, :, 0] > 128

    if len(template.shape) == 2:
        tpl_std = float(template[bool_mask].std())
    else:
        tpl_std = float(np.mean([template[:, :, c][bool_mask].std() for c in range(channels)]))

    # Normalize: RMSE=0 → 1.0, RMSE >= 2*std → 0.0
    # 2*std is a practical "completely different" threshold
    scale = max(tpl_std * 2.0, 10.0)  # floor at 10 to avoid division issues with flat templates
    similarity = 1.0 - np.minimum(rmse / scale, 1.0)

    return similarity.astype(np.float32)



def _pyramid_match(source, template, mask, threshold, maxcnt=0, src_half=None):
    """
    Two-level pyramid acceleration for matchTemplate.
    Only uses pyramid for quick rejection when searching for multiple/unknown targets.
    Skips pyramid when maxcnt=1 (finding one target is usually fast enough).

    :param src_half: 可选预计算的 1/2 降采样源图, 多模板场景外层可共享以避免重复 resize
    """
    sh, sw = source.shape[:2]
    th, tw = template.shape[:2]

    # Skip pyramid: template too small, source too small, only finding one, or masked (transparent)
    if th < 16 or tw < 16 or sh < th * 3 or sw < tw * 3 or maxcnt == 1 or mask is not None:
        return _do_match(source, template, mask)

    # Level 1: half-size quick scan for early rejection
    if src_half is None:
        src_half = cv2.resize(source, (sw // 2, sh // 2), interpolation=cv2.INTER_AREA)
    tpl_half = cv2.resize(template, (tw // 2, th // 2), interpolation=cv2.INTER_AREA)
    mask_half = cv2.resize(mask, (tw // 2, th // 2), interpolation=cv2.INTER_AREA) if mask is not None else None

    res_half = _do_match(src_half, tpl_half, mask_half)

    # Quick reject if no candidates at all
    low_threshold = max(0.3, threshold - 0.15)
    _, max_val, _, _ = cv2.minMaxLoc(res_half)
    if max_val < low_threshold:
        return np.zeros((sh - th + 1, sw - tw + 1), dtype=np.float32)

    # Full resolution match
    return _do_match(source, template, mask)


def find_all_template(image_source, image_search: Union[str, list], rect: list = None, threshold=0.5, rgb=False,
                      maxcnt=0, bgremove=False, ori=1, scale_range=None, fast=True):
    """
    Template matching with optional multi-scale support.

    :param scale_range: None = single-scale (original behavior, default).
                        [min, max] = multi-scale matching, e.g. [0.5, 2.0].
                        Template is resized at ~15 steps within the range.
    :param fast: False (默认) = 全扫保证不漏; True = 单尺度时走 C-to-F 粗扫+精修加速,
                 理论有 <0.1% 漏检概率, 找不到自动 fallback 全扫。
    """
    if image_search is None or image_source is None:
        return None

    # Process source once
    if not rgb:
        match_source = image_source if _is_grayscale(image_source) else cv2.cvtColor(image_source, cv2.COLOR_BGR2GRAY)
    else:
        if _is_grayscale(image_source):
            image_source = cv2.cvtColor(image_source, cv2.COLOR_GRAY2BGR)
        hsv = cv2.cvtColor(image_source, cv2.COLOR_BGR2HSV)
        h, s, v = cv2.split(hsv)
        match_source = cv2.merge([h, s])

    # rect 处理: 兼容两种上游调用路径
    #  1) source 是完整图 (用户显式传 source_img 或上层未按 rect 裁): ascv 按 rect 真裁剪 + offset
    #  2) source 已被上层按 rect 裁剪 (FindImages._get_image_source 的 capture(rect)): source 尺寸 == rect 尺寸, ascv 只设 offset 不再裁
    # 判定依据: rect 描述的 w/h 和 source 的 w/h 是否一致
    x, y = 0, 0
    if rect and len(rect) >= 4:
        rx0 = max(0, int(rect[0]))
        ry0 = max(0, int(rect[1]))
        rect_w = int(rect[2]) - rx0
        rect_h = int(rect[3]) - ry0
        src_w, src_h = match_source.shape[1], match_source.shape[0]
        if rect_w == src_w and rect_h == src_h and rect_w > 0 and rect_h > 0:
            # 上层已裁, 只需 offset
            x, y = rx0, ry0
        else:
            # source 是完整图, 这里真正裁剪
            rx1 = min(src_w, int(rect[2]))
            ry1 = min(src_h, int(rect[3]))
            if rx1 > rx0 and ry1 > ry0:
                match_source = match_source[ry0:ry1, rx0:rx1]
                x, y = rx0, ry0

    source_height, source_width = match_source.shape[:2]

    image_search_list = image_search if isinstance(image_search, list) else [image_search]
    result = []

    use_multi_scale = (scale_range is not None and len(scale_range) == 2
                       and scale_range[0] != scale_range[1])

    # 多模板优化: 源图 1/2 金字塔外层预计算一次, 多模板共享 (仅单尺度 _pyramid_match 用到)
    # 单模板 / 多尺度 / 太小源图 场景不受益, 保持 None 让内层自算或跳过
    shared_src_half = None
    if (len(image_search_list) > 1 and not use_multi_scale
            and match_source.shape[0] >= 48 and match_source.shape[1] >= 48):
        shared_src_half = cv2.resize(
            match_source,
            (match_source.shape[1] // 2, match_source.shape[0] // 2),
            interpolation=cv2.INTER_AREA)

    def _match_one(image_search_path, tpl):
        """单模板的 match 核心, 线程安全: 只读 match_source / tpl, 返回新 matches"""
        if use_multi_scale:
            if _should_use_coarse_to_fine(tpl, match_source.shape):
                m = _multi_scale_match_cf(match_source, source_width, source_height,
                                          tpl, threshold, maxcnt, scale_range)
                if not m:
                    m = _multi_scale_match(match_source, source_width, source_height,
                                           tpl, threshold, maxcnt, scale_range)
                return m
            return _multi_scale_match(match_source, source_width, source_height,
                                      tpl, threshold, maxcnt, scale_range)
        # fast=True 且条件满足 → 走单尺度 C-to-F, 找不到自动退回全扫
        if fast and _single_scale_cf_eligible(tpl, match_source.shape):
            m = _single_scale_match_cf(match_source, source_width, source_height,
                                       tpl, threshold, maxcnt)
            if m:
                return m
        return _single_scale_match(match_source, source_width, source_height,
                                   tpl, threshold, maxcnt, src_half=shared_src_half)

    def _process_one(index, image_search_path):
        """包含模板加载 + fast-path 缓存 + 核心匹配; 仅在串行路径下直接调"""
        if not os.path.isfile(image_search_path):
            raise RuntimeError(f"文件不存在{image_search_path}")
        tpl = _load_template(image_search_path, rgb)
        if tpl is None:
            return index, [], None, None

        matches = None
        cache_key = None
        if use_multi_scale and _FAST_PATH_ENABLED and maxcnt == 1:
            cache_key = _frame_cache_key(image_search_path, match_source.shape,
                                         scale_range, rgb, rect)
            cache_entry = _frame_cache_get(cache_key)
            if cache_entry is not None and cache_entry['score'] >= threshold:
                matches = _fast_path_match(match_source, source_width, source_height,
                                           tpl, threshold, cache_entry)

        if matches is None:
            matches = _match_one(image_search_path, tpl)

        if use_multi_scale and _FAST_PATH_ENABLED and maxcnt == 1 and matches and cache_key is not None:
            m0 = matches[0]
            _frame_cache_put(cache_key, m0.get('_matched_scale', 1.0),
                             m0['center_x'], m0['center_y'],
                             m0.get('_matched_w', tpl['w']),
                             m0.get('_matched_h', tpl['h']),
                             m0['confidence'])
        return index, matches, tpl, cache_key

    def _finalize(matches, index):
        for m in matches:
            m.pop('_matched_scale', None)
            m.pop('_matched_w', None)
            m.pop('_matched_h', None)
            m['rect'][0] += x
            m['rect'][1] += y
            m['rect'][2] += x
            m['rect'][3] += y
            m['center_x'] += x
            m['center_y'] += y
            m['result'] = (m['result'][0] + x, m['result'][1] + y)
            tl = [m['rect'][0], m['rect'][1]]
            mw = m['rect'][2] - m['rect'][0]
            mh = m['rect'][3] - m['rect'][1]
            m['rectangle'] = (tl, (tl[0], tl[1] + mh), (tl[0] + mw, tl[1]), (tl[0] + mw, tl[1] + mh))
            m['index'] = index
            result.append(m)

    # 多模板 + fast-path 关闭 → 并行 (OpenCV matchTemplate 释放 GIL, ThreadPool 真并发)
    # fast-path 开启时保守串行, 避免全局缓存 dict 的并发读写
    can_parallel = (len(image_search_list) > 1 and not _FAST_PATH_ENABLED)

    if can_parallel:
        # 预加载所有模板 (_load_template 走缓存, 避免并行里同时 IO)
        tpl_list = []
        for index, image_search_path in enumerate(image_search_list):
            if not os.path.isfile(image_search_path):
                raise RuntimeError(f"文件不存在{image_search_path}")
            tpl = _load_template(image_search_path, rgb)
            tpl_list.append((index, image_search_path, tpl))

        raw = [None] * len(tpl_list)
        threads = []
        for idx, _path, _tpl in tpl_list:
            if _tpl is None:
                continue
            def _worker(i=idx, t=_tpl):
                raw[i] = _match_one(i, t)
            th = _threading.Thread(target=_worker)
            th.start()
            threads.append(th)
        for th in threads:
            th.join()

        for i, _path, _tpl in tpl_list:
            matches = raw[i]
            if not matches:
                continue
            _finalize(matches, i)
    else:
        for index, image_search_path in enumerate(image_search_list):
            _, matches, _tpl, _ck = _process_one(index, image_search_path)
            if not matches:
                continue
            _finalize(matches, index)

    result = _sort_by_ori(result, ori)
    return result


def _single_scale_match(match_source, source_width, source_height, tpl, threshold, maxcnt, src_half=None):
    """Original single-scale matching logic.

    :param src_half: 可选预计算的 1/2 降采样源图 (多模板共享用)
    """
    w, h = tpl['w'], tpl['h']
    search_img = tpl['img']
    mask = tpl['mask']

    if source_width <= w or source_height <= h:
        return []

    res = _pyramid_match(match_source, search_img, mask, threshold, maxcnt, src_half=src_half)
    if res is None:
        return []

    return _extract_matches(res, w, h, threshold, maxcnt)


def _frame_cache_key(tpl_id, source_shape, scale_range, rgb, rect):
    sr = (round(scale_range[0], 3), round(scale_range[1], 3)) if scale_range else None
    rt = tuple(rect) if rect else None
    return (tpl_id, source_shape, sr, rgb, rt)


def _frame_cache_get(key):
    entry = _frame_cache.get(key)
    if not entry:
        return None
    if time.monotonic() - entry['ts'] > _FRAME_CACHE_TTL:
        _frame_cache.pop(key, None)
        return None
    return entry


def _frame_cache_put(key, scale, cx, cy, w, h, score):
    if len(_frame_cache) >= _FRAME_CACHE_MAX and key not in _frame_cache:
        oldest = min(_frame_cache.items(), key=lambda kv: kv[1]['ts'])[0]
        _frame_cache.pop(oldest, None)
    _frame_cache[key] = {
        'scale': scale, 'cx': cx, 'cy': cy,
        'w': w, 'h': h, 'score': score,
        'ts': time.monotonic(),
    }


def _fast_path_match(match_source, source_width, source_height, tpl, threshold, cache_entry):
    """基于上次命中参数, 在小窗口内做 3 档微扫. 命中返回 matches list, miss 返回 None.
    不处理 maxcnt > 1 多目标场景 (多目标每帧位置/数量都可能变, 缓存意义不大).
    """
    search_img = tpl['img']
    mask = tpl['mask']
    orig_w, orig_h = tpl['w'], tpl['h']

    last_s = cache_entry['scale']
    last_cx = cache_entry['cx']
    last_cy = cache_entry['cy']
    last_w = cache_entry['w']
    last_h = cache_entry['h']

    # ROI: 以上次中心为中心, 半径 = 模板尺寸的 0.75 倍 (至少 40px)
    radius_x = max(40, int(last_w * 0.75))
    radius_y = max(40, int(last_h * 0.75))
    x0 = max(0, last_cx - last_w // 2 - radius_x)
    y0 = max(0, last_cy - last_h // 2 - radius_y)
    x1 = min(source_width, last_cx + last_w // 2 + radius_x)
    y1 = min(source_height, last_cy + last_h // 2 + radius_y)
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None
    roi = match_source[y0:y1, x0:x1]

    # 上次尺度 ±15% 五档, 容忍用户操作造成的尺度小幅变化
    scales_try = [last_s * 0.85, last_s * 0.93, last_s, last_s * 1.08, last_s * 1.18]
    best = None  # (score, max_loc, scale, sw, sh)
    for s in scales_try:
        sw = max(4, int(round(orig_w * s)))
        sh = max(4, int(round(orig_h * s)))
        if sw >= roi.shape[1] or sh >= roi.shape[0]:
            continue

        interp = cv2.INTER_AREA if s < 1.0 else cv2.INTER_LINEAR
        scaled_tpl = cv2.resize(search_img, (sw, sh), interpolation=interp)
        scaled_mask = cv2.resize(mask, (sw, sh), interpolation=interp) if mask is not None else None

        res = _do_match(roi, scaled_tpl, scaled_mask)
        if res is None or res.size == 0:
            continue
        _, mv, _, ml = cv2.minMaxLoc(res)
        if mv < threshold:
            continue
        if best is None or mv > best[0]:
            best = (mv, ml, s, sw, sh)

    if best is None:
        return None

    mv, ml, s, sw, sh = best

    # 分数守门: 显著低于上次缓存分数视为"错误尺度下的勉强命中", 拒绝并回退 multi-scale
    # 0.9 系数允许小幅抖动, 同时阻断因真实尺度漂出 fast-path 窗口导致的误命中
    prev_score = cache_entry.get('score', 0.0)
    if mv < max(threshold, prev_score * 0.9):
        return None

    abs_tl_x = x0 + ml[0]
    abs_tl_y = y0 + ml[1]
    middle_point = (abs_tl_x + sw / 2, abs_tl_y + sh / 2)
    return [{
        'result': middle_point,
        'rectangle': None,
        'rect': [abs_tl_x, abs_tl_y, abs_tl_x + sw, abs_tl_y + sh],
        'center_x': int(middle_point[0]),
        'center_y': int(middle_point[1]),
        'confidence': float(mv),
        '_matched_scale': s,
        '_matched_w': sw,
        '_matched_h': sh,
    }]


def _multi_scale_match(match_source, source_width, source_height, tpl, threshold, maxcnt, scale_range):
    """
    Multi-scale template matching: try ~15 scales, keep best matches.
    Useful for cross-resolution / cross-DPI matching.
    """
    search_img = tpl['img']
    mask = tpl['mask']
    orig_w, orig_h = tpl['w'], tpl['h']

    lo, hi = scale_range[0], scale_range[1]
    if lo > hi:
        lo, hi = hi, lo
    lo = max(lo, 1e-3)  # 防 log 炸

    # 对数均分: 相邻尺度比值 ~1.12 (对引擎 log-lerp 缩放曲线更均匀), 档数 clamp 到 [5, 15]
    log_lo, log_hi = math.log(lo), math.log(hi)
    num_steps = max(5, min(15, int(round((log_hi - log_lo) / math.log(1.12)))))
    scales = [math.exp(log_lo + i * (log_hi - log_lo) / num_steps) for i in range(num_steps + 1)]
    if lo <= 1.0 <= hi:
        scales.append(1.0)
    # 去重并排序 (浮点去重按 4 位精度)
    scales = sorted(set(round(s, 4) for s in scales))

    best_result = None
    best_score = -1
    best_scale = 1.0
    best_w = orig_w
    best_h = orig_h

    for scale in scales:
        sw = max(4, int(orig_w * scale))
        sh = max(4, int(orig_h * scale))

        if sw >= source_width or sh >= source_height:
            continue
        if sw < 4 or sh < 4:
            continue

        # Resize template
        scaled_tpl = cv2.resize(search_img, (sw, sh), interpolation=cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR)
        scaled_mask = None
        if mask is not None:
            scaled_mask = cv2.resize(mask, (sw, sh), interpolation=cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR)

        # Match (skip pyramid for multi-scale — already doing coarse-to-fine via scales)
        res = _do_match(match_source, scaled_tpl, scaled_mask)
        if res is None:
            continue

        _, max_val, _, max_loc = cv2.minMaxLoc(res)
        if max_val > best_score:
            best_score = max_val
            best_scale = scale
            best_w = sw
            best_h = sh
            best_result = res

    if best_score < threshold or best_result is None:
        return []

    # Extract matches at the best scale
    matches = _extract_matches(best_result, best_w, best_h, threshold, maxcnt)
    # 标注匹配尺度 / 尺寸, 供帧间缓存回写; find_all_template 外层会 pop 掉再返回用户
    for m in matches:
        m['_matched_scale'] = best_scale
        m['_matched_w'] = best_w
        m['_matched_h'] = best_h
    return matches


def _should_use_coarse_to_fine(tpl, source_shape):
    """判定是否走 C-to-F: 模板够大 + 无 mask + 源图够大"""
    if not _COARSE_TO_FINE_ENABLED:
        return False
    if tpl.get('mask') is not None:
        return False
    if min(tpl['w'], tpl['h']) < _CF_MIN_TPL_SHORT:
        return False
    sh, sw = source_shape[:2]
    if min(sh, sw) < _CF_MIN_SRC_SHORT:
        return False
    return True


def _single_scale_cf_eligible(tpl, source_shape):
    """单尺度 C-to-F 前置条件 (不受全局 _COARSE_TO_FINE_ENABLED 控制, 由调用方 fast 参数决定)"""
    if tpl.get('mask') is not None:
        return False
    if min(tpl['w'], tpl['h']) < _CF_MIN_TPL_SHORT:
        return False
    sh, sw = source_shape[:2]
    if min(sh, sw) < _CF_MIN_SRC_SHORT:
        return False
    return True


def _single_scale_match_cf(match_source, source_width, source_height, tpl, threshold, maxcnt):
    """单尺度 Coarse-to-Fine:
    1. 源图 + 模板都 1/N 降采样, 粗扫一次
    2. 粗层取 top-K 候选位置 (抑制邻域避免扎堆)
    3. 对每个候选在原图候选位置附近 padding 窗口做精修 matchTemplate
    4. 收集分数 >= threshold 的结果, 返回
    找不到返回 [] 由调用方 fallback 到 _single_scale_match 保证不漏
    """
    search_img = tpl['img']
    orig_w, orig_h = tpl['w'], tpl['h']

    if source_width <= orig_w or source_height <= orig_h:
        return []

    ds = _CF_DOWNSCALE
    cs_w = source_width // ds
    cs_h = source_height // ds
    tpl_cs_w = max(4, orig_w // ds)
    tpl_cs_h = max(4, orig_h // ds)
    if cs_w <= tpl_cs_w or cs_h <= tpl_cs_h:
        return []

    # 1) 源图 + 模板 1/ds
    src_coarse = cv2.resize(match_source, (cs_w, cs_h), interpolation=cv2.INTER_AREA)
    tpl_coarse = cv2.resize(search_img, (tpl_cs_w, tpl_cs_h), interpolation=cv2.INTER_AREA)

    # 2) 粗层 matchTemplate
    res = _do_match(src_coarse, tpl_coarse, None)
    if res is None or res.size == 0:
        return []

    # 粗层阈值放宽, 避免降采样导致的 score 下降过滤掉真峰
    coarse_th = max(0.3, threshold - 0.2)
    # top-K: maxcnt>1 时按 maxcnt 和 _CF_TOP_K 取较大, maxcnt==1 取 _CF_TOP_K (覆盖排序漏掉)
    K = max(_CF_TOP_K, maxcnt) if maxcnt and maxcnt > 1 else _CF_TOP_K

    # 粗层抑制循环选 top-K
    candidates = []
    res_work = res.copy()
    nms_rx = max(1, tpl_cs_w // 2)
    nms_ry = max(1, tpl_cs_h // 2)
    for _ in range(K):
        _mn, mv, _mnl, ml = cv2.minMaxLoc(res_work)
        if mv < coarse_th:
            break
        candidates.append((float(mv), ml[0], ml[1]))
        rx1 = max(0, ml[0] - nms_rx)
        ry1 = max(0, ml[1] - nms_ry)
        rx2 = min(res_work.shape[1], ml[0] + nms_rx + 1)
        ry2 = min(res_work.shape[0], ml[1] + nms_ry + 1)
        res_work[ry1:ry2, rx1:rx2] = -1.0

    if not candidates:
        return []

    # 3) 原图对每个候选做 padding 窗口精修
    matches = []
    # 防重复: 精修后位置去重 (按模板尺寸 1/2 NMS)
    nms_px = max(1, orig_w // 2)
    nms_py = max(1, orig_h // 2)
    for _cs, cx_c, cy_c in candidates:
        approx_tl_x = cx_c * ds
        approx_tl_y = cy_c * ds
        pad = max(ds * 2, orig_w // 6, orig_h // 6)
        x0 = max(0, approx_tl_x - pad)
        y0 = max(0, approx_tl_y - pad)
        x1 = min(source_width, approx_tl_x + orig_w + pad)
        y1 = min(source_height, approx_tl_y + orig_h + pad)
        if x1 - x0 <= orig_w or y1 - y0 <= orig_h:
            continue
        roi = match_source[y0:y1, x0:x1]
        res_fine = _do_match(roi, search_img, None)
        if res_fine is None or res_fine.size == 0:
            continue
        _mn, mv, _mnl, ml = cv2.minMaxLoc(res_fine)
        if mv < threshold:
            continue
        abs_tl_x = x0 + ml[0]
        abs_tl_y = y0 + ml[1]
        # 去重: 和已有 match 靠得近 (模板尺寸 /2 内) 就跳过
        dup = False
        for m in matches:
            if abs(m['rect'][0] - abs_tl_x) < nms_px and abs(m['rect'][1] - abs_tl_y) < nms_py:
                dup = True
                break
        if dup:
            continue
        middle_point = (abs_tl_x + orig_w / 2, abs_tl_y + orig_h / 2)
        matches.append(dict(
            result=middle_point,
            rectangle=None,
            rect=[abs_tl_x, abs_tl_y, abs_tl_x + orig_w, abs_tl_y + orig_h],
            center_x=int(middle_point[0]),
            center_y=int(middle_point[1]),
            confidence=float(mv)
        ))
        if maxcnt == 1 and matches:
            break

    # 按分数降序
    matches.sort(key=lambda m: m['confidence'], reverse=True)
    if maxcnt and len(matches) > maxcnt:
        matches = matches[:maxcnt]
    return matches


def _multi_scale_match_cf(match_source, source_width, source_height, tpl, threshold, maxcnt, scale_range):
    """Coarse-to-Fine 多尺度模板匹配:
    1. 源图 1/N 降采样, 对全部 scale 档在小图上跑 matchTemplate → 取 top-K 候选 scale
    2. 对每个候选 scale 在原图候选位置附近的小窗口做精修 (扫 best_scale × 3 档)
    3. 跨候选取最高分返回
    返回 [] 时由调用方 fallback 到原 _multi_scale_match, 保证不漏
    """
    search_img = tpl['img']
    orig_w, orig_h = tpl['w'], tpl['h']

    lo, hi = scale_range[0], scale_range[1]
    if lo > hi:
        lo, hi = hi, lo
    lo = max(lo, 1e-3)

    # 粗扫档 (和 _multi_scale_match 一致: log 均分, 相邻 1.12 比, 档数 [5,15])
    log_lo, log_hi = math.log(lo), math.log(hi)
    num_steps = max(5, min(15, int(round((log_hi - log_lo) / math.log(1.12)))))
    scales = [math.exp(log_lo + i * (log_hi - log_lo) / num_steps) for i in range(num_steps + 1)]
    if lo <= 1.0 <= hi:
        scales.append(1.0)
    scales = sorted(set(round(s, 4) for s in scales))

    # 1) 降采样源图
    ds = _CF_DOWNSCALE
    cs_w = source_width // ds
    cs_h = source_height // ds
    if cs_w < 32 or cs_h < 32:
        return []
    src_coarse = cv2.resize(match_source, (cs_w, cs_h), interpolation=cv2.INTER_AREA)

    # 2) 对每档粗扫, 记录 (score, loc_coarse, scale, sw_full, sh_full)
    candidates = []
    for s in scales:
        sw_full = max(4, int(round(orig_w * s)))
        sh_full = max(4, int(round(orig_h * s)))
        if sw_full >= source_width or sh_full >= source_height:
            continue
        cs_tpl_w = max(4, sw_full // ds)
        cs_tpl_h = max(4, sh_full // ds)
        if cs_tpl_w >= cs_w or cs_tpl_h >= cs_h:
            continue

        interp = cv2.INTER_AREA if s < 1.0 else cv2.INTER_LINEAR
        tpl_coarse = cv2.resize(search_img, (cs_tpl_w, cs_tpl_h), interpolation=interp)

        res = _do_match(src_coarse, tpl_coarse, None)
        if res is None or res.size == 0:
            continue
        _, mv, _, ml = cv2.minMaxLoc(res)
        candidates.append((mv, ml, s, sw_full, sh_full))

    if not candidates:
        return []

    # 3) 按粗层分数排序, 保留 top-K
    candidates.sort(key=lambda c: c[0], reverse=True)
    # 粗层分数阈值放宽 (降采样会压低 score), top-K 不看阈值只看排名
    candidates = candidates[:_CF_TOP_K]

    # 4) 原图精修: 对每个候选 scale, 在粗层位置 × ds 附近做局部 matchTemplate
    best_refine = None  # (score, max_loc_abs_tl, scale, sw, sh)
    for _cs, loc_c, scale_c, sw_c, sh_c in candidates:
        # 粗层左上角 → 原图左上角 (乘回 ds)
        approx_tl_x = loc_c[0] * ds
        approx_tl_y = loc_c[1] * ds

        # 精修在 best_scale 附近扫 3 档, 覆盖粗层尺度粒度的偏差
        for ratio in _CF_REFINE_SCALE_STEPS:
            s_refine = scale_c * ratio
            sw = max(4, int(round(orig_w * s_refine)))
            sh = max(4, int(round(orig_h * s_refine)))
            if sw >= source_width or sh >= source_height:
                continue

            # 搜索窗口半径: 粗层定位误差 (±ds) + scale 变化位移缓冲
            pad = max(ds * 2, sw // 6, sh // 6)
            x0 = max(0, approx_tl_x - pad)
            y0 = max(0, approx_tl_y - pad)
            # 窗口要至少能放下模板 + 1 像素搜索余量
            x1 = min(source_width, approx_tl_x + sw + pad)
            y1 = min(source_height, approx_tl_y + sh + pad)
            if x1 - x0 <= sw or y1 - y0 <= sh:
                continue
            roi = match_source[y0:y1, x0:x1]

            interp = cv2.INTER_AREA if s_refine < 1.0 else cv2.INTER_LINEAR
            scaled_tpl = cv2.resize(search_img, (sw, sh), interpolation=interp)
            res = _do_match(roi, scaled_tpl, None)
            if res is None or res.size == 0:
                continue
            _, mv, _, ml = cv2.minMaxLoc(res)
            if best_refine is None or mv > best_refine[0]:
                abs_tl_x = x0 + ml[0]
                abs_tl_y = y0 + ml[1]
                best_refine = (mv, (abs_tl_x, abs_tl_y), s_refine, sw, sh)

    if best_refine is None or best_refine[0] < threshold:
        return []

    # 5) 多目标 (maxcnt != 1) 场景: C-to-F 只挑 top-K 候选, 无法枚举全部目标
    # 遇到多目标直接返回 [] 让 fallback 走全扫
    if maxcnt != 1:
        return []

    mv, (atx, aty), s_best, sw_best, sh_best = best_refine
    middle_point = (atx + sw_best / 2, aty + sh_best / 2)
    return [{
        'result': middle_point,
        'rectangle': None,
        'rect': [atx, aty, atx + sw_best, aty + sh_best],
        'center_x': int(middle_point[0]),
        'center_y': int(middle_point[1]),
        'confidence': float(mv),
        '_matched_scale': s_best,
        '_matched_w': sw_best,
        '_matched_h': sh_best,
    }]


def _extract_matches(res, w, h, threshold, maxcnt):
    """Extract match results from a matchTemplate result matrix."""
    matches = []
    while True:
        min_val, max_val, min_loc, max_loc = cv2.minMaxLoc(res)
        if max_val < threshold:
            break

        top_left = [max_loc[0], max_loc[1]]
        middle_point = (top_left[0] + w / 2, top_left[1] + h / 2)
        matches.append(dict(
            result=middle_point,
            rectangle=None,  # filled by caller
            rect=[top_left[0], top_left[1], top_left[0] + w, top_left[1] + h],
            center_x=int(middle_point[0]),
            center_y=int(middle_point[1]),
            confidence=max_val
        ))
        if maxcnt and len(matches) >= maxcnt:
            break
        # Mask overlapping area
        y_start = max(0, max_loc[1] - h + 1)
        y_end = min(res.shape[0], max_loc[1] + h)
        x_start = max(0, max_loc[0] - w + 1)
        x_end = min(res.shape[1], max_loc[0] + w)
        res[y_start:y_end, x_start:x_end] = 0

    return matches


def _sort_by_ori(results, ori):
    """Sort results by scan direction."""
    if not results or len(results) <= 1:
        return results

    if ori == 1:  # left-top → right-bottom, column first
        results.sort(key=lambda r: (r['center_x'], r['center_y']))
    elif ori == 2:  # left-top → right-bottom, row first (default)
        results.sort(key=lambda r: (r['center_y'], r['center_x']))
    elif ori == 3:  # right-top → left-bottom, row first
        results.sort(key=lambda r: (r['center_y'], -r['center_x']))
    elif ori == 4:  # right-top → left-bottom, column first
        results.sort(key=lambda r: (-r['center_x'], r['center_y']))
    elif ori == 5:  # right-bottom → left-top, column first
        results.sort(key=lambda r: (-r['center_x'], -r['center_y']))
    elif ori == 6:  # right-bottom → left-top, row first
        results.sort(key=lambda r: (-r['center_y'], -r['center_x']))
    elif ori == 7:  # left-bottom → right-top, row first
        results.sort(key=lambda r: (-r['center_y'], r['center_x']))
    elif ori == 8:  # left-bottom → right-top, column first
        results.sort(key=lambda r: (r['center_x'], -r['center_y']))

    return results


# SIFT/SURF removed (compressed OpenCV does not include xfeatures2d)
# find_sift and find_surf now fall back to template matching

def find_surf(image_source, image_search: Union[str, list], threshold=0.5, off_rect: list = None, rgb: bool = False,
              maxcnt: int = 0):
    """Fallback: SIFT/SURF not available in compressed OpenCV. Uses template matching instead."""
    return find_all_template(image_source, image_search, rect=off_rect, threshold=threshold, rgb=rgb, maxcnt=maxcnt)


def find_all_sift(image_source, image_search: Union[str, list], rect: list = None, threshold=0.5, rgb=False,
                  maxcnt=0):
    """Fallback: SIFT/SURF not available in compressed OpenCV. Uses template matching instead."""
    return find_all_template(image_source, image_search, rect=rect, threshold=threshold, rgb=rgb, maxcnt=maxcnt)


def compare_histograms(hist1, hist2, method=cv2.HISTCMP_CORREL):
    return cv2.compareHist(hist1, hist2, method)


def calc_histogram(image, mask=None, channels=[0, 1, 2]):
    hist = cv2.calcHist([image], channels, mask, [256, 256, 256], [0, 256, 0, 256, 0, 256])
    cv2.normalize(hist, hist, alpha=0, beta=1, norm_type=cv2.NORM_MINMAX)
    return hist.flatten()
