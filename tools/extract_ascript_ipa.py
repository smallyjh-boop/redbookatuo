#!/usr/bin/env python3
"""把 AScript iOS 安装包(.ipa)拆解成便于审阅和交给其他工具分析的文本材料。

用法:
    python3 -I tools/extract_ascript_ipa.py <AScript.ipa> <输出目录>

只做静态提取,不执行包内任何代码。需要 unzip 不需要;依赖 llvm-objdump、strings(可选)。
输出:
    python/   明文 Python 源码与脚本资源(不含 .pyc、IDE 配置)
    web/      内置网页 IDE 的自有 HTML/JS/CSS(不含第三方前端库)
    meta/     各 bundle 的 Info.plist、描述文件、OCR 配置等(转成 JSON/文本)
    native/   原生二进制的链接库、Objective-C 类/方法、URL/接口路径等字符串
    MANIFEST.tsv  每个提取文件的 SHA-256
"""
import datetime
import hashlib
import json
import os
import plistlib
import re
import shutil
import subprocess
import sys
import zipfile

APP_PREFIX = "Payload/AScriptServer.app/"

PY_SKIP_DIRS = ("/.idea/", "/__pycache__/")
WEB_SKIP_PREFIX = "websites/static/libs/"          # monaco、jquery 等第三方前端库
TEXT_EXT = {".py", ".as", ".html", ".js", ".css", ".json", ".txt", ".md", ".svg", ".xml", ".yaml", ".yml"}
BINARY_ASSET_EXT = {".png", ".jpg", ".jpeg", ".gif", ".ico"}
MAX_ASSET = 256 * 1024


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _json_default(o):
    if isinstance(o, (datetime.date, datetime.datetime)):
        return o.isoformat()
    if isinstance(o, bytes):
        return f"<{len(o)} bytes>"
    return str(o)


def dump_json(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2, sort_keys=True, default=_json_default)


def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=300).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def decode_profile(der_bytes):
    """从 CMS 包装的 embedded.mobileprovision 中取出 plist(不校验签名)。"""
    start = der_bytes.find(b"<?xml")
    end = der_bytes.find(b"</plist>")
    if start < 0 or end < 0:
        return None
    prof = plistlib.loads(der_bytes[start:end + len(b"</plist>")])
    certs = prof.pop("DeveloperCertificates", [])
    prof["DeveloperCertificates_sha256"] = [hashlib.sha256(c).hexdigest() for c in certs]
    prof.pop("DER-Encoded-Profile", None)
    return prof


OBJC_METHOD = re.compile(r"[-+]\[[A-Za-z_][\w]* [^\]]+\]")
URLISH = re.compile(r"(https?://[^\s\"'<>]+|wss?://[^\s\"'<>]+|%@/api/[\w/]+|/api/[\w/]+)")


def analyze_binary(bin_path, out_dir, name):
    os.makedirs(out_dir, exist_ok=True)
    dylibs = run(["llvm-objdump", "--macho", "--dylibs-used", bin_path])
    with open(os.path.join(out_dir, f"{name}.dylibs.txt"), "w") as f:
        f.write(dylibs)
    strings_out = run(["strings", "-n", "6", bin_path])
    methods = sorted(set(OBJC_METHOD.findall(strings_out)))
    classes = sorted({m[2:].split(" ")[0] for m in methods})
    urls = sorted(set(URLISH.findall(strings_out)))
    with open(os.path.join(out_dir, f"{name}.objc_methods.txt"), "w") as f:
        f.write("\n".join(methods) + "\n")
    with open(os.path.join(out_dir, f"{name}.objc_classes.txt"), "w") as f:
        f.write("\n".join(classes) + "\n")
    with open(os.path.join(out_dir, f"{name}.urls_and_api_paths.txt"), "w") as f:
        f.write("\n".join(urls) + "\n")
    return {"binary": name, "sha256": sha256(bin_path), "size": os.path.getsize(bin_path),
            "objc_methods": len(methods), "objc_classes": len(classes), "urls": len(urls)}


def main(ipa, out):
    tmp = out + ".unzip-tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(out, exist_ok=True)
    summary = {"ipa": os.path.basename(ipa), "ipa_sha256": sha256(ipa), "ipa_size": os.path.getsize(ipa)}

    with zipfile.ZipFile(ipa) as z:
        names = z.namelist()
        for n in names:                         # 防目录穿越
            if n.startswith("/") or ".." in n.split("/"):
                raise SystemExit(f"可疑路径,终止: {n}")
        z.extractall(tmp)
    app = os.path.join(tmp, APP_PREFIX)

    copied = []

    def copy(rel_src, rel_dst):
        src = os.path.join(app, rel_src)
        dst = os.path.join(out, rel_dst)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
        copied.append(rel_dst)

    # python/
    for root, _, files in os.walk(os.path.join(app, "app")):
        for fn in files:
            rel = os.path.relpath(os.path.join(root, fn), app)
            if any(s in "/" + rel + "/" for s in PY_SKIP_DIRS) or fn.endswith(".pyc"):
                continue
            ext = os.path.splitext(fn)[1].lower()
            size = os.path.getsize(os.path.join(app, rel))
            if ext in TEXT_EXT or (ext in BINARY_ASSET_EXT and size <= MAX_ASSET):
                copy(rel, os.path.join("python", os.path.relpath(rel, "app")))

    # web/
    for root, _, files in os.walk(os.path.join(app, "websites")):
        for fn in files:
            rel = os.path.relpath(os.path.join(root, fn), app)
            if rel.startswith(WEB_SKIP_PREFIX):
                continue
            ext = os.path.splitext(fn)[1].lower()
            size = os.path.getsize(os.path.join(app, rel))
            if ext in TEXT_EXT or (ext in BINARY_ASSET_EXT and size <= MAX_ASSET):
                copy(rel, os.path.join("web", os.path.relpath(rel, "websites")))
    libs_dir = os.path.join(app, WEB_SKIP_PREFIX)
    if os.path.isdir(libs_dir):
        with open(os.path.join(out, "web", "_third_party_libs_omitted.txt"), "w") as f:
            f.write("以下第三方前端库未提取:\n" + "\n".join(sorted(os.listdir(libs_dir))) + "\n")

    # meta/
    meta = os.path.join(out, "meta")
    with open(os.path.join(app, "Info.plist"), "rb") as f:
        dump_json(plistlib.load(f), os.path.join(meta, "AScriptServer.Info.json"))
    if os.path.exists(os.path.join(app, "config.txt")):     # PaddleOCR 检测参数
        copy("config.txt", os.path.join("meta", "config.txt"))
    with open(os.path.join(app, "embedded.mobileprovision"), "rb") as f:
        prof = decode_profile(f.read())
    if prof:
        dump_json(prof, os.path.join(meta, "embedded.mobileprovision.json"))
        summary["signing"] = {k: prof.get(k) for k in ("TeamName", "TeamIdentifier", "AppIDName",
                                                      "ProvisionsAllDevices", "CreationDate", "ExpirationDate")}
    top = sorted(os.listdir(app))
    fw = sorted(os.listdir(os.path.join(app, "Frameworks")))
    plugins = sorted(os.listdir(os.path.join(app, "PlugIns")))
    with open(os.path.join(meta, "bundle_listing.txt"), "w") as f:
        f.write("# 主 bundle 顶层\n" + "\n".join(top) + "\n\n# Frameworks\n" + "\n".join(fw)
                + "\n\n# PlugIns\n" + "\n".join(plugins) + "\n")
    for n in ("app_packages", "python-stdlib"):
        p = os.path.join(app, n)
        if os.path.isdir(p):
            with open(os.path.join(meta, f"{n}_listing.txt"), "w") as f:
                for root, dirs, files in os.walk(p):
                    dirs.sort()
                    for fn in sorted(files):
                        f.write(os.path.relpath(os.path.join(root, fn), p) + "\n")

    # native/
    native = os.path.join(out, "native")
    summary["binaries"] = [analyze_binary(os.path.join(app, "AScriptServer"), native, "AScriptServer")]
    for pl in plugins:
        pdir = os.path.join(app, "PlugIns", pl)
        with open(os.path.join(pdir, "Info.plist"), "rb") as f:
            info = plistlib.load(f)
        dump_json(info, os.path.join(meta, "PlugIns", pl + ".Info.json"))
        exe = info.get("CFBundleExecutable")
        if exe and os.path.exists(os.path.join(pdir, exe)):
            summary["binaries"].append(analyze_binary(os.path.join(pdir, exe), native, exe))

    summary["extracted_files"] = len(copied)
    dump_json(summary, os.path.join(out, "summary.json"))

    with open(os.path.join(out, "MANIFEST.tsv"), "w") as f:
        f.write("sha256\tsize\tpath\n")
        for root, dirs, files in os.walk(out):
            dirs.sort()
            for fn in sorted(files):
                p = os.path.join(root, fn)
                rel = os.path.relpath(p, out)
                if rel in ("MANIFEST.tsv", "README.md"):
                    continue
                f.write(f"{sha256(p)}\t{os.path.getsize(p)}\t{rel}\n")

    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps(summary, ensure_ascii=False, indent=2, default=_json_default))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]))
