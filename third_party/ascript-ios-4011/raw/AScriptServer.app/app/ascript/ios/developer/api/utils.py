
import builtins
import json
import zipfile
import inspect
import ctypes
import os
import shutil
import sys
# from cgitb import handler
# from logging.handlers import RotatingFileHandler
from ascript.ios import system

home_dir, module_space = "", ""
module_line = ""
label_space = ""

label_yolo_space = ""
cache = ""
data_space = ""
log_space = ""
screen_shot_dir = ""
gp_home_dir = ""
threads = []
ui_instance = {}
control_tunner = None
r_name = ""
r_root = ""
assets_space = ""
is_cache = False
audio_pool = {}
_cloud_param_missing = object()
_cloud_param_backups = {}


# client = AppiumClient()


def init(path_home):
    global home_dir, module_space, cache, data_space, screen_shot_dir, gp_home_dir, module_line, log_space, label_space,label_yolo_space,assets_space
    home_dir = path_home
    module_space = os.path.join(home_dir, 'modules')
    module_line = os.path.join(home_dir, 'mline')
    data_space = os.path.join(home_dir, 'data')
    assets_space = os.path.join(home_dir, 'assets')
    label_space = os.path.join(home_dir, "label")
    label_yolo_space = os.path.join(home_dir, "label_yolo")
    cache = os.path.join(data_space, "cache")
    screen_shot_dir = os.path.join(data_space, 'screenshot')
    gp_home_dir = os.path.join(data_space, 'gp')
    log_space = os.path.join(data_space, "log")

    if not os.path.exists(screen_shot_dir):
        os.makedirs(screen_shot_dir)

    if not os.path.exists(gp_home_dir):
        os.makedirs(gp_home_dir)
    sys.path.append(gp_home_dir)

    if not os.path.exists(log_space):
        os.makedirs(log_space)

    if not os.path.exists(module_space):
        os.makedirs(module_space)

    if not os.path.exists(label_space):
        os.makedirs(label_space)

    if not os.path.exists(label_yolo_space):
        os.makedirs(label_yolo_space)

    if not os.path.exists(module_line):
        os.makedirs(module_line)

    if not os.path.exists(assets_space):
        os.makedirs(assets_space)

    if not os.path.exists(cache):
        os.makedirs(cache)
    else:
        # 删除文件夹及其内容
        shutil.rmtree(cache, ignore_errors=True)
        # 重新创建文件夹
        os.makedirs(cache, exist_ok=True)


def path_home_filter(path):
    if path.startswith("~/"):
        path = os.path.join(home_dir, path.replace("~/", ""))
    elif path.startswith("/~/"):
        path = os.path.join(home_dir, path.replace("/~/", ""))

    return path


def zip_folder_contents(folder_path, output_zip_path):
    folder_path = os.path.normpath(folder_path)

    with zipfile.ZipFile(output_zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for root, dirs, files in os.walk(folder_path):
            for file in files:
                # 构造文件的完整路径
                file_path = os.path.join(root, file)
                # 计算arcname，即zip文件中文件的相对路径（不包括顶级目录）
                arcname = os.path.relpath(file_path, folder_path)
                # 写入zip文件
                zipf.write(file_path, arcname)


def unzip_file(zip_path, extract_to):
    """
    解压zip文件到指定目录

    :param zip_path: zip文件的路径
    :param extract_to: 解压到的目标目录路径
    """
    # 确保目标目录存在
    if not os.path.exists(extract_to):
        os.makedirs(extract_to)

        # 使用zipfile模块打开zip文件
    with zipfile.ZipFile(zip_path, 'r') as zip_ref:
        # 解压所有文件到指定目录
        zip_ref.extractall(extract_to)


def _async_raise(tid, exctype):
    """raises the exception, performs cleanup if needed"""
    tid = ctypes.c_long(tid)
    if not inspect.isclass(exctype):
        exctype = type(exctype)
    res = ctypes.pythonapi.PyThreadState_SetAsyncExc(tid, ctypes.py_object(exctype))
    if res == 0:
        pass
        # raise ValueError("invalid thread id")
    elif res != 1:
        # """if it returns a number greater than one, you're in trouble,
        # and you should call it again with exc=NULL to revert the effect"""
        ctypes.pythonapi.PyThreadState_SetAsyncExc(tid, None)
        raise SystemError("PyThreadState_SetAsyncExc failed")


def stop_thread(thread):
    _async_raise(thread.ident, SystemExit)


def clear_cloud_run_params():
    """恢复上一轮云控启动参数写入的 builtins,避免污染后续脚本。"""
    global _cloud_param_backups
    for key, old_value in list(_cloud_param_backups.items()):
        try:
            if old_value is _cloud_param_missing:
                if hasattr(builtins, key):
                    delattr(builtins, key)
            else:
                setattr(builtins, key, old_value)
        except Exception as e:
            print("clear cloud param err:%s=%s" % (key, e))
    _cloud_param_backups = {}


def _parse_cloud_run_param(raw_param):
    if raw_param is None:
        return {}
    if isinstance(raw_param, dict):
        return raw_param
    if isinstance(raw_param, bytes):
        raw_param = raw_param.decode("utf-8", "ignore")
    if not isinstance(raw_param, str):
        return {}
    raw_param = raw_param.strip()
    if not raw_param:
        return {}
    value = json.loads(raw_param)
    return value if isinstance(value, dict) else {}


def apply_cloud_run_params(args):
    """把云控 app_run.param 注入 builtins,兼容 Android 携参启动。"""
    clear_cloud_run_params()
    if not isinstance(args, dict):
        return {}
    try:
        params = _parse_cloud_run_param(args.get("param"))
    except Exception as e:
        print("cloud param parse err:" + str(e))
        return {}
    for key, value in params.items():
        if not isinstance(key, str):
            key = str(key)
        if not key:
            continue
        try:
            _cloud_param_backups[key] = getattr(builtins, key) if hasattr(builtins, key) else _cloud_param_missing
            setattr(builtins, key, value)
        except Exception as e:
            print("inject cloud param err:%s=%s" % (key, e))
    if params:
        print("cloud param injected:" + ",".join(sorted(str(k) for k in params.keys())))
    return params


# logger = logging.getLogger()
# logger.setLevel(logging.DEBUG)
# logger_switch = False
#
#
# def init_logging(log_file=None):
#     # logger_switch =
#     if not logger_switch:
#         return
#
#     for handler in logger.handlers:
#         logger.removeHandler(handler)
#
#     handler = RotatingFileHandler(log_file, maxBytes=1024 * 1024, backupCount=10)  # 例如，设置最大1MB，保留5个备份
#     handler.setLevel(logging.DEBUG)
#     formatter = logging.Formatter('%(asctime)s - %(levelname)s - %(message)s')
#     handler.setFormatter(formatter)
#     # handler.mode = 'a'
#     # if handler in logger.handlers:
#     #     logger.removeHandler(handler)
#     logger.addHandler(handler)
#
#
# def recode_loger(msg, t):
#     if logger and logger_switch and logger.hasHandlers():
#         if t == 'i':
#             logger.info(msg.rstrip())
#         else:
#             logger.error(msg.rstrip())


def get_device_id():
    try:
        from ascript.ios.developer.api import oc
        device_id = oc.getDeviceId()
        if device_id:
            return device_id
    except Exception:
        pass
    try:
        if system.client:
            return system.client.info.uuid
    except Exception:
        pass
    return ""


def reset_project_modules(root):
    """清掉 root(项目根)目录下所有已加载模块,保证每次运行全量重跑每个 .py。

    判定按【文件归属】而非名字:
      - 常规模块:__file__ 落在 root 下;
      - 命名空间包(子目录无 __init__.py):__file__ 为 None,靠 __path__ 落在 root 下判定。
        ★ 必须连命名空间包一起清 —— 否则它残留的子模块属性(如 a 上的 .b)会让
          `from a import b` 命中旧对象,b.py 永不重跑(2026-06-05 真机 DIAG 实锤的根因)。
    按 realpath 比对:名字无关(兼容 pkg.a.b / a.b / b 任意命名)、免疫 /var↔/private/var 符号链接;
    且严格限定在 root 内:绝不碰 ascript.*/numpy/stdlib(项目名叫 json/ascript 也安全)。
    返回被清的模块名列表。统一供 run_main / run_line 调用(单一汇总点)。
    """
    try:
        root = os.path.realpath(root)
    except Exception:
        return []
    sep = root + os.sep
    top = os.path.basename(root.rstrip(os.sep))   # 顶层模块名,用于清 None 失败标记
    top_pref = top + "."
    victims = []
    for name, mod in list(sys.modules.items()):
        if mod is None:
            # 失败/进行中标记(sys.modules[name]=None):无对象可判文件,
            # 按顶层名匹配清掉,确保上次导入报错、这次修好后能重新导入。
            if name == top or name.startswith(top_pref):
                victims.append(name)
            continue
        belongs = False
        f = getattr(mod, "__file__", None)
        if f:
            try:
                belongs = os.path.realpath(f).startswith(sep)
            except Exception:
                belongs = False
        if not belongs:  # 命名空间包没有 __file__,看 __path__
            # ★ 必须把 __path__ 的【迭代/求值】整体 try 起来:命名空间包(如 yy_v2.xxx)的父模块
            #   上一轮已被清,再迭代它的 _NamespacePath 会触发重算 _get_parent_path → KeyError(父名)。
            #   原来 `(... or [])` 的真值判断和 for 迭代都没被 try 包住 → 第二次运行直接崩。
            #   求值失败时退回按【项目名前缀】判定,保证残留子模块照样被清掉。
            pth = getattr(mod, "__path__", None)
            paths = []
            if pth is not None:
                try:
                    paths = list(pth)
                except Exception:
                    if name == top or name.startswith(top_pref):
                        belongs = True
            for p in paths:
                try:
                    rp = os.path.realpath(p)
                except Exception:
                    continue
                if rp == root or rp.startswith(sep):
                    belongs = True
                    break
        if belongs:
            victims.append(name)
    for name in victims:
        sys.modules.pop(name, None)
    try:
        from ascript.ios.developer.api import ImportWatcher
        # ★ _loaded 按【顶层名前缀】清(还原 line_helper 原行为),不只清 victims:
        #   line 模式每次重新下载并加密 .pyc,靠 ImportWatcher.find_module 未命中 _loaded 才会
        #   重新触发解密(data.eout)。若某子模块名残留在 _loaded 里(如上次运行中途导入失败、
        #   已不在 sys.modules)又不在 victims,find_module 不再触发 → 新加密 .pyc 不解密 →
        #   下次导入读到密文报错。按 top 前缀清可覆盖这些残留。run_main 非 line 模式
        #   (data.line_id 为 None),清它无副作用;line 模式 top=lineN 不会误伤框架。
        for name in list(ImportWatcher._loaded):
            if name == top or name.startswith(top_pref) or name in victims:
                ImportWatcher._loaded.discard(name)
    except Exception:
        pass
    return victims

