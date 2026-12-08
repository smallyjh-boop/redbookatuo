import sys

from ascript.ios.developer.api import api_file, utils, api_module, api_node, dao, api_screen, data, api_code, \
    api_2_android, api_tool, api_label, api_gp, api_status
from ascript.ios.system import R
import traceback


def config(path_home):
    # R.home = path_home
    utils.init(path_home)


http_proxy = {
    # file
    "/api/file/get": api_file.api_file_get,
    "/api/file/copy": api_file.api_file_copy,
    "/api/file/get/image": api_file.api_file_get_image,
    "/api/file/save": api_file.api_file_save,
    "/api/file/create": api_file.api_file_create,
    "/api/file/remove": api_file.api_file_remove,
    "/api/file/rename": api_file.api_file_rename,
    "/api/file/image/crop": api_file.api_file_image_crop,
    "/api/files": api_file.api_files,
    "/api/file/export": api_file.api_dir_export_zip,
    # module
    "/api/module/list": api_module.api_module_list,
    "/api/module/rname": api_module.api_module_rname,
    "/api/module/remove": api_module.api_module_remove,
    "/api/module/create": api_module.api_module_create,
    "/api/module/files": api_module.api_module_files,
    "/api/module/export": api_module.api_module_export,
    "/api/module/run": api_module.api_module_run,
    "/api/module/stop": api_module.api_module_stop,
    "/api/module/runline": api_module.api_module_run_line,
    # node
    "/api/node/dump": api_node.api_node_dump,
    "/api/tool/view/dump": api_node.api_view_dump,   # ★ vtree-v2 前端用:返回 {data:{config,views}}
    "/api/node/dumpconfig": api_node.api_node_dump_config,
    "/api/node/get/dumpconfig": api_node.api_get_node_dump_config,
    "/api/node/attr": api_node.api_node_attr,
    "/api/node/error": api_node.api_node_error,
    "/api/node/package": api_node.api_node_package,
    # code
    "/api/code/smart": api_code.code_smart,
    # screen
    "/api/screen/capture": api_screen.api_screen_capture,
    "/api/screen/capture/list": api_screen.api_screen_capture_list,
    "/api/screen/gplist": api_screen.api_screen_gplist,
    "/api/screen/gp": api_screen.api_screen_gp,
    "/api/screen/size": api_screen.api_screen_size,
    "/api/screen/debug": api_screen.api_screen_debug,
    # tools
    "/api/tool/config/get": api_tool.get_config,
    "/api/tool/config/save": api_tool.save_config,
    # label
    "/api/label/add": api_label.label_add,
    "/api/label/get/img/label": api_label.get_img_label,
    "/api/label/get/label/names": api_label.get_label_names,
    "/api/label/export/cnp": api_label.export_cnp,
    "/api/label/export/yolo/zip": api_label.export_yolo_zip,
    # YOLO Tool API (for label.html)
    "/api/tool/yolo/img/add/label": api_label.yolo_img_add_label,
    "/api/tool/yolo/img/del/label": api_label.yolo_img_del_label,
    "/api/tool/yolo/img/labels": api_label.yolo_img_labels,
    "/api/tool/yolo/tags": api_label.yolo_tags,
    "/api/tool/yolo/clean/tags": api_label.yolo_clean_tags,
    "/api/tool/yolo/export": api_label.yolo_export,
    "/api/tool/yolo/import": api_label.yolo_import,
    "/api/tool/yolo/detect": api_label.yolo_detect,
    "/api/tool/yolo/del/tag": api_label.yolo_del_tag,
    "/api/tool/yolo/rename/tag": api_label.yolo_rename_tag,
    "/api/tool/yolo/capture": api_label.yolo_capture,
    # Android 兼容路由（screen.html 使用）
    "/api/file/getpicture": api_file.api_file_get_image,
    "/api/file/dir": api_file.api_files,
    "/api/gp/image/crop": api_file.api_file_image_crop,
    "/api/tool/screen/capturelist": api_screen.api_screen_capture_list,
    # GP 图色工具
    "/api/gp/strack": api_gp.api_gp_strack,
    "/api/gp/eval": api_gp.api_gp_eval,
    "/api/gp/plug/list": api_gp.api_gp_plug_list,
    "/api/gp/plug/line/list": api_gp.api_gp_plug_line_list,
    "/api/gp/plug": api_gp.api_gp_plug_download,
    "/api/gp/plug/remove": api_gp.api_gp_plug_remove,
    "/api/gp/create": api_gp.api_gp_create,
    "/api/gp/image/clear": api_gp.api_gp_image_clear,
    "/api/gp/test": api_gp.api_gp_test,
    "/api/gp/test/remove": api_gp.api_gp_test_remove,
    "/api/gp/img/wipe": api_gp.api_gp_img_wipe,
    # 设备状态
    "/api/status": api_status.api_status,
}

http_proxy_pycharm = {
    "/api/model/create": api_module.api_module_create,
    "/api/model/get": api_module.api_module_files,
    "/api/file/inputstream/get": api_file.api_file_get,
    "/api/model/getlist": api_module.api_module_list,
    "/api/model/rename": api_module.api_module_rname,
    "/api/model/remove": api_module.api_module_remove,
    "/api/model/run": api_module.api_module_run,
    "/api/model/stop": api_module.api_module_stop,
    "/api/file/dir": api_file.api_files,
    "/api/model/export": api_module.api_module_export,
    "/api/model/exportplug": api_module.api_module_export
}


def on_req(url: str, args={}):
    try:
        if url in http_proxy:
            return http_proxy[url](args)

        if url in http_proxy_pycharm:
            return http_proxy_pycharm[url](args)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return dao.api_result_for_oc(data=dao.api_result_json(code=-1, msg=str(e)))

    return None


# for watch-jm-file

class ImportWatcher(object):
    _loaded = set()

    @classmethod
    def find_module(cls, name, path=None, target=None):
        if name not in cls._loaded:
            cls._loaded.add(name)
            if data.line_id is not None:
                data.eout(name, data.line_id)


sys.meta_path.insert(0, ImportWatcher)
