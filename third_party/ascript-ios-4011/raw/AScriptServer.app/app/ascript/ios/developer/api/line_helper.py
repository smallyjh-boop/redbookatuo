import importlib
import os.path
import shutil
import sys

import requests
from ascript.ios.developer.api import utils, data

key = None


def download(url, filename):
    try:
        # 发送GET请求
        response = requests.get(url, stream=True)
        response.raise_for_status()  # 如果请求返回不成功的状态码，则抛出HTTPError异常
        # 打开一个文件用于写入
        with open(filename, 'wb') as file:
            for chunk in response.iter_content(chunk_size=8192):
                # 如果chunk为空，则结束循环
                if chunk:
                    file.write(chunk)

        print(f'文件已保存到 {filename}')
    except requests.RequestException as e:
        print(f'下载文件时发生错误: {e}')


def run_line(**args):
    app_id = args['id']
    file_path = args['filePath']
    file_md5 = args['fileMd5']

    data.line_id = app_id
    download_file = os.path.join(utils.cache, "download.as")
    # 用 md5 做 cache buster，避免 CDN 返回旧文件
    dl_url = file_path
    if file_md5:
        sep = '&' if '?' in dl_url else '?'
        dl_url = dl_url + sep + 'v=' + file_md5
    download(dl_url, download_file)

    module_name = f"line{app_id}"

    utils.r_name = module_name
    utils.r_root = os.path.join(utils.module_line, utils.r_name)

    line_file = os.path.join(utils.module_line, module_name)
    if os.path.exists(line_file):
        shutil.rmtree(line_file)
    utils.unzip_file(download_file, line_file)

    if utils.module_line not in sys.path:
        sys.path.append(utils.module_line)

    # 清除旧的模块缓存(含命名空间子包 + 失败标记 None + ImportWatcher 记录),确保重新加载/解密。
    # 单一汇总点 utils.reset_project_modules,与 run_main 共用(按文件归属 root,名字无关)。
    utils.reset_project_modules(utils.r_root)
    utils.apply_cloud_run_params(args)

    module = importlib.import_module(module_name)
