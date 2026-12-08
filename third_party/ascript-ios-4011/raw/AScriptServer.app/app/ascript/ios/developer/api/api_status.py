"""
/api/status — 设备状态信息接口，对齐 Android
供 AI / 远程管理端 查看手机当前状态
"""
import os
import platform

from ascript.ios.developer.api.dao import api_result_for_oc, api_result_json


def automation_status(run_mode_val, bridge):
    """Read readiness only; do not bootstrap or activate during a status request."""
    if run_mode_val == 1:
        return {"id": 1, "code": "hid", "name": "HID 模式"}, {
            "backend": "hid", "ready": None, "requires_external_wda": False,
            "ui_tree": False, "native_input": False, "input_channel": "external",
        }
    try:
        ready = bool(bridge.isNodeReady())
    except Exception:
        ready = None
    return {"id": run_mode_val, "code": "agent", "name": "Agent 模式"}, {
        "backend": "agent", "ready": ready, "requires_external_wda": False,
        "ui_tree": ready, "native_input": ready, "input_channel": "agent",
        "query_modes": ["smart", "point", "full", "visible"],
        "activation_required": not ready if ready is not None else None,
        "activation_guide": "https://www.ascript.cn/docs/ios/download/wda-mode/",
    }


def api_status(args):
    try:
        from rubicon.objc import ObjCClass
        from rubicon.objc import api as objc_api

        UIDevice = ObjCClass("UIDevice")
        UIScreen = ObjCClass("UIScreen")
        NSProcessInfo = ObjCClass("NSProcessInfo")
        NSLocale = ObjCClass("NSLocale")
        NSTimeZone = ObjCClass("NSTimeZone")
        NSBundle = ObjCClass("NSBundle")
        PythonBridge = ObjCClass("PythonBridge")
        NSUserDefaults = ObjCClass("NSUserDefaults")

        device = UIDevice.currentDevice
        screen = UIScreen.mainScreen
        process_info = NSProcessInfo.processInfo
        bundle = NSBundle.mainBundle

        scale = float(screen.scale)
        bounds_w = float(screen.bounds.size.width)
        bounds_h = float(screen.bounds.size.height)

        # device
        device_info = {
            "brand": "Apple",
            "manufacturer": "Apple",
            "model": str(device.model or ""),
            "full_name": str(device.name or ""),
            "product": str(device.systemName or ""),
            "abi": "arm64",
        }

        # system
        system_info = {
            "ios_version": str(device.systemVersion or ""),
            "os_name": "iOS",
            # NSLocale.currentLocale 是 class method 不是 property,Rubicon 需 () 调
            "language": str(NSLocale.currentLocale().languageCode() or ""),
            "timezone": str(NSTimeZone.localTimeZone().name or ""),
        }

        # screen
        screen_info = {
            "width_px": int(bounds_w * scale),
            "height_px": int(bounds_h * scale),
            "density_dpi": int(scale * 160),
            "scale": int(scale),
            "orientation": "portrait" if bounds_h > bounds_w else "landscape",
        }

        # battery
        device.setBatteryMonitoringEnabled_(True)
        battery_level = float(device.batteryLevel)
        battery_state = int(device.batteryState)
        # UIDeviceBatteryState: 0=Unknown, 1=Unplugged, 2=Charging, 3=Full
        battery_info = {
            "level": int(battery_level * 100) if battery_level >= 0 else -1,
            "is_charging": battery_state in (2, 3),
        }

        # network
        network_info = _get_network_info()

        # storage
        storage_info = _get_storage_info()

        # memory
        phys = int(process_info.physicalMemory)
        memory_info = {
            "total_bytes": phys,
            "free_bytes": _get_free_memory(),
        }

        # permissions
        permissions_info = _get_permissions()

        # app
        app_version = str(bundle.objectForInfoDictionaryKey_("CFBundleShortVersionString") or "")
        app_build = str(bundle.objectForInfoDictionaryKey_("CFBundleVersion") or "")
        app_bundle_id = str(bundle.bundleIdentifier or "")
        app_info = {
            "version": app_version,
            "build": app_build,
            "package": app_bundle_id,
        }

        # python
        python_info = {
            "version": platform.python_version(),
            "packages": _get_installed_packages(),
        }

        # run_mode
        run_mode_val = int(NSUserDefaults.standardUserDefaults.integerForKey_("kASRunModeKey"))
        run_mode_info, automation_info = automation_status(run_mode_val, PythonBridge)

        # runtime
        mgr = PythonBridge.manager()
        run_state = int(mgr.runState)
        run_name = str(mgr.runProgramName or "") if run_state == 1 else ""
        is_line = bool(mgr.isLine) if run_state == 1 else False
        app_id = str(mgr.appId or "") if run_state == 1 and is_line else ""
        runtime_info = {
            "is_script_running": run_state == 1,
            "current_script": {
                "id": int(app_id) if app_id.isdigit() else 0,
                "name": run_name,
                "is_online": is_line,
            } if run_state == 1 else None,
        }

        result = {
            "device": device_info,
            "system": system_info,
            "screen": screen_info,
            "battery": battery_info,
            "network": network_info,
            "storage": storage_info,
            "memory": memory_info,
            "permissions": permissions_info,
            "app": app_info,
            "python": python_info,
            "run_mode": run_mode_info,
            "automation": automation_info,
            "runtime": runtime_info,
        }

        return api_result_for_oc(data=api_result_json(data=result))

    except Exception as e:
        import traceback
        traceback.print_exc()
        return api_result_for_oc(data=api_result_json(code=-1, msg=str(e)))


def _get_network_info():
    import socket
    ip = ""
    net_type = "unknown"
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        net_type = "wifi"
    except Exception:
        pass
    return {"type": net_type, "ip": ip}


def _get_storage_info():
    try:
        stat = os.statvfs("/var")
        total = stat.f_blocks * stat.f_frsize
        free = stat.f_bavail * stat.f_frsize
        return {"total_bytes": total, "free_bytes": free}
    except Exception:
        return {"total_bytes": 0, "free_bytes": 0}


def _get_free_memory():
    try:
        import ctypes
        libc = ctypes.CDLL(None)

        class vm_statistics64(ctypes.Structure):
            _fields_ = [
                ("free_count", ctypes.c_uint32),
                ("active_count", ctypes.c_uint32),
                ("inactive_count", ctypes.c_uint32),
                ("wire_count", ctypes.c_uint32),
            ]

        host = libc.mach_host_self()
        stats = vm_statistics64()
        count = ctypes.c_uint32(ctypes.sizeof(stats) // 4)
        libc.host_statistics64(host, 4, ctypes.byref(stats), ctypes.byref(count))
        page_size = 16384  # iOS arm64 page size
        return int(stats.free_count + stats.inactive_count) * page_size
    except Exception:
        return 0


def _get_permissions():
    perms = {}
    try:
        from rubicon.objc import ObjCClass
        # 录屏
        try:
            RPScreenRecorder = ObjCClass("RPScreenRecorder")
            perms["screen_record"] = {
                "title": "录屏",
                "granted": bool(RPScreenRecorder.sharedRecorder.isAvailable),
            }
        except Exception:
            pass
        # 蓝牙
        try:
            CBManager = ObjCClass("CBCentralManager")
            perms["bluetooth"] = {
                "title": "蓝牙",
                "granted": True,
            }
        except Exception:
            pass
    except Exception:
        pass
    return perms


def _get_installed_packages():
    packages = {}
    try:
        import importlib.metadata
        for d in importlib.metadata.distributions():
            name = d.metadata.get('Name')
            if name:
                packages[name] = d.version
    except Exception:
        pass
    return packages
