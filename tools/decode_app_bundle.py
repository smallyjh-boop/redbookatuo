#!/usr/bin/env python3
"""把解压后的 .app 目录里的二进制数据全部转成可读文本,便于搜索和交给其他工具分析。

用法:
    python3 -I tools/decode_app_bundle.py <解压后的 X.app 目录> <输出目录>

只读不执行。处理内容:
    *.plist / *.nib / *.strings / 无扩展名的 bplist → JSON(能用 plistlib 解析的)
    Mach-O(主程序、扩展、dylib)                   → 链接库、导出/导入符号、可打印字符串
    其它                                           → 记录在 inventory.tsv(路径、大小、类型、SHA-256)
"""
import datetime
import hashlib
import json
import os
import plistlib
import subprocess
import sys

MACHO_MAGIC = {b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xbe\xba\xfe\xca"}


def _default(o):
    if isinstance(o, (datetime.date, datetime.datetime)):
        return o.isoformat()
    if isinstance(o, bytes):
        return {"$bytes_len": len(o), "$hex_prefix": o[:64].hex()}
    if isinstance(o, plistlib.UID):
        return {"$UID": o.data}
    return str(o)


def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=600).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def kind_of(path, head):
    if head[:4] in MACHO_MAGIC:
        return "macho"
    if head.startswith(b"bplist") or head.lstrip().startswith(b"<?xml") and path.endswith((".plist", ".strings", ".nib")):
        return "plist"
    if head.startswith(b"NIBArchive"):
        return "nibarchive"
    return "other"


def main(app, out):
    app = os.path.abspath(app)
    out = os.path.abspath(out)
    os.makedirs(out, exist_ok=True)
    inv = []
    stats = {"plist": 0, "plist_failed": 0, "macho": 0, "nibarchive": 0, "other": 0}
    for root, dirs, files in os.walk(app):
        dirs.sort()
        for fn in sorted(files):
            p = os.path.join(root, fn)
            if os.path.islink(p):
                continue
            rel = os.path.relpath(p, app)
            with open(p, "rb") as f:
                data = f.read()
            k = kind_of(p, data[:16])
            inv.append((hashlib.sha256(data).hexdigest(), len(data), k, rel))
            if k == "plist":
                try:
                    obj = plistlib.loads(data)
                except Exception:
                    stats["plist_failed"] += 1
                    continue
                dst = os.path.join(out, "plists", rel + ".json")
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                with open(dst, "w", encoding="utf-8") as f:
                    json.dump(obj, f, ensure_ascii=False, indent=1, default=_default)
                stats["plist"] += 1
            elif k == "macho":
                base = os.path.join(out, "macho", rel)
                os.makedirs(os.path.dirname(base), exist_ok=True)
                with open(base + ".dylibs.txt", "w") as f:
                    f.write(run(["llvm-objdump", "--macho", "--dylibs-used", p]))
                with open(base + ".symbols.txt", "w") as f:
                    f.write(run(["llvm-nm", "--demangle", p]))
                with open(base + ".strings.txt", "w") as f:
                    f.write(run(["strings", "-n", "6", p]))
                stats["macho"] += 1
            else:
                stats[k] += 1
    with open(os.path.join(out, "inventory.tsv"), "w") as f:
        f.write("sha256\tsize\tkind\tpath\n")
        for row in inv:
            f.write("\t".join(map(str, row)) + "\n")
    stats["files"] = len(inv)
    with open(os.path.join(out, "stats.json"), "w") as f:
        json.dump(stats, f, indent=2)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
