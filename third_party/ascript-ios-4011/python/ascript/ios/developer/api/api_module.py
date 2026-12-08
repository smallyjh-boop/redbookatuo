import json
import os
import shutil
import sys
import time
from datetime import datetime
from . import dao, file_utils, line_helper, oc
from .dao import api_result_for_oc
from ascript.ios.developer.api import utils,log_utils
# from ascript.ios.system import R
import importlib
import threading

current_dir = os.path.dirname(os.path.realpath(sys.argv[0]))
developer_dir = os.path.dirname(os.path.dirname(__file__))
run_process = None


def _get_latest_mtime(folder):
    """获取文件夹内所有文件中最新的修改时间"""
    latest = os.path.getmtime(folder)
    for root, dirs, files in os.walk(folder):
        for f in files:
            try:
                t = os.path.getmtime(os.path.join(root, f))
                if t > latest:
                    latest = t
            except OSError:
                pass
    return latest


def api_module_list(args):
    modules = []
    if not os.path.exists(utils.module_space):
        return api_result_for_oc(data=dao.api_result_json(data=modules))
    for m in os.listdir(utils.module_space):
        if m.startswith("."):
            continue
        m_path = os.path.join(utils.module_space, m)
        if not os.path.isdir(m_path):
            continue
        try:
            m_mime = _get_latest_mtime(m_path)
            m_format_mime = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(m_mime))
            m_length = file_utils.convert_bytes(file_utils.get_folder_size(m_path))
        except Exception:
            m_mime = 0
            m_format_mime = ""
            m_length = "0"
        ico_path = os.path.join(m_path, "res/img/logo.png")
        m_dir = {
            "name": m,
            "path": m_path,
            "lastModified": m_mime,
            "lastModified_format": m_format_mime,
            "length_format": m_length,
            "ico": ico_path
        }
        modules.append(m_dir)

    return api_result_for_oc(data=dao.api_result_json(data=modules))


def api_module_rname(args):
    src_dir = os.path.join(utils.module_space, args["name"])
    new_dir = os.path.join(utils.module_space, args["rename"])
    os.rename(src_dir, new_dir)
    return dao.api_result_for_oc()


def api_module_remove(args):
    src_dir = os.path.join(utils.module_space, args["name"])
    shutil.rmtree(src_dir)
    return dao.api_result_for_oc()


def api_module_create(args):
    module_name = args["name"]
    module_dir = os.path.join(utils.module_space, args["name"])

    # spec = importlib.util.find_spec(module_name)

    if is_package_installed(module_name):
        return dao.api_result_for_oc(
            data=dao.api_result_json(code=-1, msg="该名称为内部标准库,不可用.\n请换个名称继续创建."))

    # if not importlib.util.find_spec(module_name):
    #     return dao.api_result_for_oc(
    #         dao.api_result_json(code=-1, msg="该名称为内部标准库,不可用.\n请换个名称继续创建."))

    if not os.path.exists(module_dir):
        os.makedirs(module_dir)
    # 创建 目录结构
    _init_file_ = os.path.join(module_dir, "__init__.py")
    with open(_init_file_, "w") as f:
        f.write('# 导入系统资源模\n')
        f.write('from ascript.ios.system import R,device\n')
        f.write('# 导入动作模块\n')
        f.write('from ascript.ios.action import click,slide,home\n')
        f.write('# 导入节点检索模块\n')
        f.write('from ascript.ios.node import Selector,Node\n')
        f.write('# 导入图色检索模块\n')
        f.write('from ascript.ios import screen\n')
        f.write('\n')
        f.write('print("Hello AS")')

    # 创建 res/ui 和 res/img/ 并拷贝logo
    img_dir = os.path.join(module_dir, "res/img/")
    if not os.path.exists(img_dir):
        os.makedirs(img_dir)
    ui_dir = os.path.join(module_dir, "res/ui/")
    if not os.path.exists(ui_dir):
        os.makedirs(ui_dir)
    logo_img = os.path.join(img_dir, "logo.png")

    src_img = os.path.join(developer_dir, "assets/templates/static/img/ico/ico_testing.png")
    # print("路径", src_img, logo_img)
    shutil.copy(src_img, logo_img)

    return dao.api_result_for_oc()


def is_package_installed(package_name):
    """
    检查指定的包是否已安装。

    :param package_name: 要检查的包名（字符串）
    :return: 如果包已安装，则返回True；否则返回False。
    """
    try:
        __import__(package_name)
        return True
    except ModuleNotFoundError:
        return False


def api_module_files(args):
    module_dir = os.path.join(utils.module_space, args["name"])
    if not os.path.exists(module_dir):
        return dao.api_result_for_oc(data=dao.api_result_json(code=0,msg="工程不存在"))

    return dao.api_result_for_oc(data=dao.api_result_json(data=file_utils.get_module_files({}, module_dir)))


def api_module_export(args):
    name = args["name"]
    module_dir = os.path.join(utils.module_space, name)

    files = []
    for root, dirs, file_names in os.walk(utils.cache):
        for file_name in file_names:
            if file_name.endswith('.ias'):
                files.append(os.path.join(root, file_name))

    export_path = os.path.join(utils.cache, f"{name}_{len(files)}.ias")
    utils.zip_folder_contents(module_dir, export_path)
    return dao.api_result_for_oc(mimetype="application/zip", data=export_path)


def run_main(**args):
    utils.r_name = args['name']
    utils.r_root = os.path.join(utils.module_space, utils.r_name)
    # R.name = utils.r_name
    # R.root = utils.r_root
    if utils.module_space in sys.path:
        sys.path.remove(utils.module_space)
    sys.path.insert(0, utils.module_space)

    # 工程可能刚由 AI 同步器原子替换。强制丢弃目录扫描缓存，避免同名工程
    # 在首次导入失败后，即使文件已经落盘仍被 FileFinder 判定为不存在。
    importlib.invalidate_caches()
    sys.path_importer_cache.pop(utils.module_space, None)

    module_name = args['name']
    entry_file = os.path.join(utils.r_root, '__init__.py')
    if not os.path.isfile(entry_file):
        raise ModuleNotFoundError(f"工程入口文件不存在: {entry_file}")
    # 清掉本项目根下所有已加载模块(含命名空间子包),强制每次运行重新执行每个 .py。
    # 单一汇总点 utils.reset_project_modules,与 run_line 共用。修复 from .a import b 二次运行不重载。
    utils.reset_project_modules(utils.r_root)
    utils.apply_cloud_run_params(args)
    module = importlib.import_module(module_name)


def api_module_stop(args=None):
    # ★ 先取消在飞的跨App逐字输入(它在 ObjC 后台队列跑,stop_thread 杀不到 → 不取消会继续打字)
    try:
        oc.cancel_input()
    except Exception as e:
        print("stop cancel_input err:" + str(e))

    for thread in run_threads:
        if thread.is_alive():
            utils.stop_thread(thread)
        else:
            run_threads.remove(thread)

    run_threads.clear()

    for thread in threading.enumerate():
        if thread.ident not in utils.threads and thread.ident != threading.get_ident() and thread not in run_threads:
            if thread.is_alive():
                utils.stop_thread(thread)

    clear_modules()
    clear_ui()
    # 释放缓存
    utils.is_cache = False

    # ★ 2026-06-24 跑停累积清理:clear_modules/reset_project_modules 只清项目自身模块,
    #   不覆盖 ascript.* 框架级全局。下面这些 dict/list 里的回调闭包会把上一轮用户模块的
    #   __globals__ 整张对象图钉在内存(sys.modules 清了也回收不掉)。多次跑停 → 堆持续增长,
    #   把进程拖重,最终让那一次主线程 AX init 超过 10s scene-update watchdog(客户闪退根因之一)。
    _clear_run_globals()

    time.sleep(0.5)


    return dao.api_result_for_oc(data=dao.api_result_json())


def clear_ui():
    for ui in utils.ui_instance.values():
        ui.close()

    utils.ui_instance = {}


def _clear_run_globals():
    """清理"跑停几次"会累积、且 clear_modules/reset_project_modules 不覆盖的框架级全局。
       这些条目多为回调闭包,会连带上一轮用户模块的整张对象图一起存活,造成慢性堆增长。
       停止时脚本已被终止,丢弃这些待回调/缓存是安全的。"""
    # ① 音频回调池:media_audio_complete 完成时也不删(只增不减),未播完就停的回调闭包更会长留
    try:
        utils.audio_pool.clear()
    except Exception as e:
        print("clear audio_pool err:" + str(e))
    # ② 上一轮注册的控制回调(system 设的 control_tunner 闭包),停止不清会一直钉着上轮模块图
    utils.control_tunner = None
    utils.clear_cloud_run_params()
    # ③ 框架持久线程的"排除集":只保留仍存活的 ident(就地改,保持其他模块对同一 list 的引用同步);
    #    非 int 条目(历史遗留的线程对象)原样保留,不改变既有排除语义
    try:
        alive = {t.ident for t in threading.enumerate()}
        utils.threads[:] = [x for x in utils.threads if (not isinstance(x, int)) or (x in alive)]
    except Exception as e:
        print("trim utils.threads err:" + str(e))
    # ④ screen.cache(True) 残留的整帧位图(多 MB):停止只关了 is_cache,没清这张缓存
    try:
        from ascript.ios import screen
        screen._cached_frame = None
        cc = getattr(screen, "CompareColors", None)
        if cc is not None:
            cc.cache_img = None
    except Exception as e:
        print("clear screen cache err:" + str(e))


def clear_modules():
    list_pre_del = []
    # sys.modules = run_ms

    for name, module in sys.modules.items():
        try:
            # 尝试获取模块的__file__属性
            file_path = module.__file__
            # print(file_path)
            # 对于某些类型的模块（如C扩展），__file__可能是一个被编译后的文件，
            # 你可能想要获取其源代码文件（如果可用的话），但这通常需要额外的逻辑
            # print(f"{name}: {file_path}")
            if file_path.startswith(utils.module_space) or file_path.startswith(utils.module_line):
                # print(name, file_path)
                list_pre_del.append(name)
        except AttributeError:
            # 如果模块没有__file__属性，则打印一条消息
            pass

    # list_pre_del.sort(key=lambda x: len(x))
    # print(list_pre_del)

    for name in list_pre_del:
        del sys.modules[name]


def _run_with_lifecycle(target, args):
    try:
        target(**args)
    finally:
        # 4007 compatibility: WebWindow callbacks outlive the entry thread.
        # Keep these runs active until the existing explicit stop path cleans
        # up their UI; returning from __init__.py is not a UI session ending.
        if not utils.ui_instance:
            oc.on_run_state_changed(False, args)


run_threads = []


def api_module_run(args):
    # if len(run_threads) > 0:
    #     print("检测到已有小程序运行,正在尝试停止")
    #     api_module_stop()
    #     time.sleep(0.1)
    # run_module_name[0] = args['name']

    file_name = datetime.now().strftime('%Y-%m-%d %H:%M:%S') + "-" + args['name'] + '.txt'
    log_file = os.path.join(utils.log_space, file_name)
    log_utils.init_logging(log_file)

    # api_module_stop()
    run_thread = threading.Thread(target=_run_with_lifecycle, args=(run_main, args), daemon=True)
    run_thread.start()
    t_args = {"online": False, "args": args}
    run_thread.name = json.dumps(t_args)
    run_threads.append(run_thread)
    oc.on_run_state_changed(True, t_args)

    return dao.api_result_for_oc(data=dao.api_result_json())


def api_module_run_line(args):
    # if len(run_threads) > 0:
    #     print("检测到已有小程序运行,正在尝试停止")
    #     api_module_stop()
    #     time.sleep(0.1)

    # run_module_name[0] = f"line{args['id']}"
    file_name = datetime.now().strftime('%Y-%m-%d %H:%M:%S') + "-" + str(args['id']) + '.txt'
    log_file = os.path.join(utils.log_space, file_name)
    log_utils.init_logging(log_file)
    run_thread = threading.Thread(target=_run_with_lifecycle, args=(line_helper.run_line, args), daemon=True)
    run_thread.start()
    t_args = {"online": True, "args": args}
    run_thread.name = json.dumps(t_args)
    run_threads.append(run_thread)
    oc.on_run_state_changed(True, t_args)

    return dao.api_result_for_oc(data=dao.api_result_json())


def run_info():
    if len(run_threads) > 0:
        for thread in run_threads:
            if thread.is_alive():
                return thread.name
    return None
