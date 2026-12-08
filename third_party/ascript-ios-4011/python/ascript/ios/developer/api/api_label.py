import mimetypes
import os

from ascript.ios.developer.api import label_utils, dao, utils
from ascript.ios.developer.api.dao import api_result_for_oc


def label_add(args):
    label = args["label"]
    label_utils.add_label(label)
    return dao.api_result_for_oc(data=dao.api_result_json())


def get_img_label(args):
    label_dir_name = args["name"]
    label_img_name = args["iname"]
    res = label_utils.get_img_lables(label_dir_name, label_img_name)
    return dao.api_result_for_oc(data=dao.api_result_json(data=res))


def get_label_names(args):
    label_dir_name = args["name"]
    res = label_utils.get_label_names(label_dir_name)
    return dao.api_result_for_oc(data=dao.api_result_json(data=res))

    # get_label_names


def export_cnp(args):
    label_dir_name = args["name"]
    file_path = label_utils.export_cnp(label_dir_name)
    # mine_type, _ = mimetypes.guess_type(file_path)
    # if not mine_type:
    #     mine_type = "application/octet-stream"

    return api_result_for_oc(mimetype="application/zip", data=file_path)


def export_yolo_zip(args):
    label_dir_name = args["name"]
    file_path = label_utils.excport_yolo_zip(label_dir_name)
    return api_result_for_oc(mimetype="application/zip", data=file_path)


# ==================== YOLO Tool API (for label.html) ====================

def yolo_img_add_label(args):
    """添加标注"""
    label = args.get("label", "")
    label_utils.add_label(label)
    return dao.api_result_for_oc(data=dao.api_result_json())


def yolo_img_del_label(args):
    """删除标注"""
    import os
    name = args.get("name", "")
    iname = args.get("iname", "")
    line = int(args.get("line", -1))
    if not name or not iname or line < 0:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing params"))

    label_root_dir = os.path.join(utils.label_space, name)
    label_dir = os.path.join(label_root_dir, "labels")
    label_file = os.path.join(label_dir, iname.split('.')[0] + ".txt")

    if not os.path.exists(label_file):
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="label file not found"))

    with open(label_file, 'r', encoding='utf-8') as f:
        lines = [l for l in f.readlines() if l.strip()]

    if 0 <= line < len(lines):
        lines.pop(line)
        with open(label_file, 'w', encoding='utf-8') as f:
            f.write(''.join(lines))

    return dao.api_result_for_oc(data=dao.api_result_json())


def yolo_img_labels(args):
    """获取图片标注"""
    name = args.get("name", "")
    iname = args.get("iname", "")
    res = label_utils.get_img_lables(name, iname)
    return dao.api_result_for_oc(data=dao.api_result_json(data=res))


def yolo_tags(args):
    """获取所有标签"""
    name = args.get("name", "")
    res = label_utils.get_label_names(name)
    return dao.api_result_for_oc(data=dao.api_result_json(data=res))


def yolo_clean_tags(args):
    """清理未使用的标签"""
    import os
    name = args.get("name", "")
    if not name:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing name"))

    label_root_dir = os.path.join(utils.label_space, name)
    label_dir = os.path.join(label_root_dir, "labels")
    tag_names = label_utils.get_label_names(name)

    # 扫描所有标注文件中使用的标签索引
    used_indices = set()
    if os.path.exists(label_dir):
        for fname in os.listdir(label_dir):
            if fname.endswith('.txt'):
                fpath = os.path.join(label_dir, fname)
                with open(fpath, 'r') as f:
                    for line in f:
                        parts = line.strip().split()
                        if parts:
                            try:
                                used_indices.add(int(parts[0]))
                            except ValueError:
                                pass

    # 保留使用的标签，重建映射
    new_names = [tag_names[i] for i in sorted(used_indices) if i < len(tag_names)]

    # 重写标签文件
    import json as _json
    tag_file = os.path.join(label_root_dir, "tag.txt")
    content = "nc: {}\r\nnames: {}".format(len(new_names), _json.dumps(new_names))
    with open(tag_file, 'w', encoding='utf-8') as f:
        f.write(content)

    # 重建标注文件中的索引映射
    old_to_new = {}
    for new_idx, old_idx in enumerate(sorted(used_indices)):
        if old_idx < len(tag_names):
            old_to_new[old_idx] = new_idx

    if os.path.exists(label_dir):
        for fname in os.listdir(label_dir):
            if fname.endswith('.txt'):
                fpath = os.path.join(label_dir, fname)
                with open(fpath, 'r') as f:
                    lines = f.readlines()
                new_lines = []
                for line in lines:
                    parts = line.strip().split()
                    if parts:
                        try:
                            old_idx = int(parts[0])
                            if old_idx in old_to_new:
                                parts[0] = str(old_to_new[old_idx])
                                new_lines.append(' '.join(parts) + '\n')
                        except ValueError:
                            new_lines.append(line)
                with open(fpath, 'w') as f:
                    f.writelines(new_lines)

    return dao.api_result_for_oc(data=dao.api_result_json(data=new_names))


def yolo_export(args):
    """导出 YOLO 数据集"""
    name = args.get("name", "")
    export_type = args.get("type", "")
    if export_type == "zip":
        file_path = label_utils.excport_yolo_zip(name)
        return api_result_for_oc(mimetype="application/zip", data=file_path)
    else:
        file_path = label_utils.export_cnp(name)
        return api_result_for_oc(mimetype="application/zip", data=file_path)


def yolo_import(args):
    """导入 YOLO 数据集 — 对齐 Android LabelUtils.importDataset"""
    import os, shutil, json as _json
    import traceback
    try:
        return _yolo_import_inner(args)
    except Exception as e:
        traceback.print_exc()
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="import error: " + str(e)))

def _yolo_import_inner(args):
    import os, shutil, json as _json
    from ascript.ios.developer.api import utils, dao
    name = args.get("name", "")
    if not name:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing name"))

    module_dir = utils.path_home_filter("~/label/" + name)
    if not os.path.exists(module_dir):
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="dir not found"))

    # 处理 datasets/ 嵌套：如果 images/ 不在根目录，从子目录提升
    images_dir = os.path.join(module_dir, "images")
    labels_dir = os.path.join(module_dir, "labels")

    if not os.path.exists(images_dir):
        # 扫描子目录找 images/
        for sub in os.listdir(module_dir):
            sub_path = os.path.join(module_dir, sub)
            if not os.path.isdir(sub_path):
                continue
            sub_images = os.path.join(sub_path, "images")
            if os.path.exists(sub_images):
                # 把 sub_path 下的所有内容提升到 module_dir
                for item in os.listdir(sub_path):
                    src = os.path.join(sub_path, item)
                    dst = os.path.join(module_dir, item)
                    if not os.path.exists(dst):
                        shutil.move(src, dst)
                    elif os.path.isdir(src) and os.path.isdir(dst):
                        for f in os.listdir(src):
                            shutil.move(os.path.join(src, f), os.path.join(dst, f))
                shutil.rmtree(sub_path, ignore_errors=True)
                break

    images_dir = os.path.join(module_dir, "images")
    labels_dir = os.path.join(module_dir, "labels")

    def flatten_sub_dirs(parent_dir):
        """将子目录（train/val 等）里的文件全部移到父目录，然后删除空子目录"""
        if not os.path.exists(parent_dir):
            return
        for sub_name in os.listdir(parent_dir):
            sub_path = os.path.join(parent_dir, sub_name)
            if os.path.isdir(sub_path):
                for fname in os.listdir(sub_path):
                    src = os.path.join(sub_path, fname)
                    dst = os.path.join(parent_dir, fname)
                    if os.path.exists(dst):
                        base, ext = os.path.splitext(fname)
                        idx = 1
                        while os.path.exists(dst):
                            dst = os.path.join(parent_dir, "{}_{}{}" .format(base, idx, ext))
                            idx += 1
                    shutil.move(src, dst)
                shutil.rmtree(sub_path, ignore_errors=True)

    # 1. 合并 images/train/ 和 images/val/ 到 images/
    flatten_sub_dirs(images_dir)

    # 2. 合并 labels/train/ 和 labels/val/ 到 labels/
    flatten_sub_dirs(labels_dir)

    # 3. 从 data.yaml 生成 tag.txt
    yaml_file = os.path.join(module_dir, "data.yaml")
    if os.path.exists(yaml_file):
        try:
            from ascript.ios.screen.yolov11 import _parse_yaml_labels
            label_map = _parse_yaml_labels(yaml_file)
            if label_map:
                names = [label_map.get(i, str(i)) for i in range(max(label_map.keys()) + 1)]
                content = "nc: {}\r\nnames: {}".format(len(names), _json.dumps(names))
                tag_file = os.path.join(module_dir, "tag.txt")
                with open(tag_file, 'w', encoding='utf-8') as f:
                    f.write(content)
            os.remove(yaml_file)
        except Exception as e:
            print("[yolo_import] yaml parse error:", e)

    return dao.api_result_for_oc(data=dao.api_result_json())


def yolo_del_tag(args):
    """删除指定索引的标签"""
    import os, json as _json
    name = args.get("name", "")
    index = int(args.get("index", -1))
    if not name or index < 0:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing params"))

    tag_names = label_utils.get_label_names(name)
    if index >= len(tag_names):
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="index out of range"))

    tag_names.pop(index)

    # 重写标签文件
    label_root_dir = os.path.join(utils.label_space, name)
    tag_file = os.path.join(label_root_dir, "tag.txt")
    content = "nc: {}\r\nnames: {}".format(len(tag_names), _json.dumps(tag_names))
    with open(tag_file, 'w', encoding='utf-8') as f:
        f.write(content)

    # 更新标注文件中的索引
    label_dir = os.path.join(label_root_dir, "labels")
    if os.path.exists(label_dir):
        for fname in os.listdir(label_dir):
            if not fname.endswith('.txt'):
                continue
            fpath = os.path.join(label_dir, fname)
            with open(fpath, 'r') as f:
                lines = f.readlines()
            new_lines = []
            for line in lines:
                parts = line.strip().split()
                if parts:
                    try:
                        old_idx = int(parts[0])
                        if old_idx == index:
                            continue  # 删除该标签的标注
                        elif old_idx > index:
                            parts[0] = str(old_idx - 1)
                        new_lines.append(' '.join(parts) + '\n')
                    except ValueError:
                        new_lines.append(line)
            with open(fpath, 'w') as f:
                f.writelines(new_lines)

    return dao.api_result_for_oc(data=dao.api_result_json(data=tag_names))


def yolo_rename_tag(args):
    """重命名标签"""
    import json as _json
    name = args.get("name", "")
    index = int(args.get("index", -1))
    new_name = args.get("rename", "")
    if not name or index < 0 or not new_name:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing params"))

    tag_names = label_utils.get_label_names(name)
    if index >= len(tag_names):
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="index out of range"))

    tag_names[index] = new_name
    import os
    label_root_dir = os.path.join(utils.label_space, name)
    tag_file = os.path.join(label_root_dir, "tag.txt")
    content = "nc: {}\r\nnames: {}".format(len(tag_names), _json.dumps(tag_names))
    with open(tag_file, 'w', encoding='utf-8') as f:
        f.write(content)

    return dao.api_result_for_oc(data=dao.api_result_json(data=tag_names))


_yolo_model_loaded = False

def yolo_detect(args):
    """YOLO 检测 — 支持自动加载模型"""
    try:
        return _yolo_detect_inner(args)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="detect error: " + str(e)))

def _yolo_detect_inner(args):
    import os
    global _yolo_model_loaded
    from ascript.ios.developer.api import oc_gp, utils

    param_path = args.get("param", "")
    bin_path = args.get("bin", "")
    yaml_path = args.get("yaml", "")
    image_path = args.get("image", "")
    target_size = int(args.get("size", 640))
    threshold = float(args.get("threshold", 0.4))
    nms = float(args.get("nms", 0.5))

    # 路径展开
    if param_path:
        param_path = utils.path_home_filter(param_path)
    if bin_path:
        bin_path = utils.path_home_filter(bin_path)
    if yaml_path:
        yaml_path = utils.path_home_filter(yaml_path)
    if image_path:
        image_path = utils.path_home_filter(image_path)

    # 加载模型（如果传了 param/bin 且未加载）
    if param_path and bin_path and not _yolo_model_loaded:
        if not os.path.exists(param_path) or not os.path.exists(bin_path):
            return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="模型文件不存在，请重新上传"))
        ok = oc_gp.yolov11_load(param_path, bin_path, False)
        if ok:
            _yolo_model_loaded = True
        else:
            return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="model load failed"))

    if not image_path:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing image"))

    # 读取标签
    tags = []
    if yaml_path and os.path.exists(yaml_path):
        from ascript.ios.screen.yolov11 import _parse_yaml_labels
        label_map = _parse_yaml_labels(yaml_path)
        tags = [label_map.get(i, str(i)) for i in range(max(label_map.keys()) + 1)] if label_map else []

    results = oc_gp.yolov11_detect(image_path, target_size, threshold, nms)

    # 附加标签名
    for r in results:
        cid = r.get("class_id", -1)
        r["tag"] = tags[cid] if 0 <= cid < len(tags) else None

    return dao.api_result_for_oc(data=dao.api_result_json(data=results))


def yolo_capture(args):
    """截图并保存到标注集目录"""
    try:
        path = args.get("path", "")
        if not path:
            return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="missing path"))

        path = utils.path_home_filter(path)
        dir_path = os.path.dirname(path)
        if not os.path.exists(dir_path):
            os.makedirs(dir_path)

        from ascript.ios.screen import capture
        image = capture()
        if image:
            image.save(path, format='JPEG')
            return dao.api_result_for_oc(data=dao.api_result_json(data=path))
        else:
            return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg="capture failed"))
    except Exception as e:
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg=str(e)))
