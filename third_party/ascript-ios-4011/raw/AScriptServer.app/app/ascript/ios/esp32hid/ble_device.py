"""
ESP32 BLE HID 设备控制模块

通过 iOS CoreBluetooth 连接 ESP32 BLE HID 设备，发送触摸、键盘等指令。
通信协议: 通过自定义 BLE Service/Characteristic 发送命令字符串，格式为 "命令?参数"

ESP32 端自定义 Service UUID: 4fafc201-1fb5-459e-8fcc-c5c9c331914b
ESP32 端自定义 Characteristic UUID: beb5483e-36e1-4688-b7f5-ea07361b26a8
"""
import time
import json
import threading
from rubicon.objc import ObjCClass, objc_method, objc_property
from rubicon.objc.runtime import objc_id
from rubicon.objc import api as objc_api

# iOS CoreBluetooth classes
CBCentralManager = ObjCClass('CBCentralManager')
CBPeripheral = ObjCClass('CBPeripheral')
CBUUID = ObjCClass('CBUUID')
NSArray = ObjCClass('NSArray')
NSString = ObjCClass('NSString')
NSData = ObjCClass('NSData')

# ESP32 BLE UUIDs (must match ESP32 firmware)
SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
CHARACTERISTIC_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8"

# Login password (must match ESP32 firmware)
LOGIN_PASSWORD = "as_ble_hid_"

# 校准相关常量
NUM_CAL_POINTS = 5                 # 每轴采样点数, 越多越准但越慢
SAFE_MARGIN_RATIO = 0.85           # 校准采样上限占屏幕宽/高的比例, 留余量避免溢出
VALIDATION_POINTS = 3              # 验证阶段随机测试几个点
VALIDATION_TOLERANCE = 0.05        # 验证允许的相对误差 (5%)

# 校准系数表存 NSUserDefaults 的 key
CAL_TABLE_X_KEY = "kBleHidCalTableX"
CAL_TABLE_Y_KEY = "kBleHidCalTableY"
# mouseHome 后 cursor 的真实落点 (物理像素), 非 (0,0) —— iPhone 14 等圆角屏
# 会把 cursor 推到 ~(50, 50). 校准和运行时都要减掉这个 origin 才能拿到真实 F.
CAL_ORIGIN_X_KEY = "kBleHidCalOriginX"
CAL_ORIGIN_Y_KEY = "kBleHidCalOriginY"

# 鼠标模式常量: 固件自报 (getmode?), Python 根据此分发 slide 的坐标空间.
# 运行时对用户 API 完全透明 —— 用户只调 click/slide, 不需要关心模式.
MODE_REL = "rel"
MODE_ABS = "abs"


class BleDevice:
    """
    ESP32 BLE HID 设备控制类

    用法:
        from ascript.ios.esp32hid import BleDevice

        device = BleDevice()
        device.scan()                      # 扫描设备
        device.connect("AS_iOS_XXXX")      # 连接设备
        device.login()                     # 登录认证
        device.touch(500, 800)             # 点击坐标
        device.slide(100, 500, 900, 500, 500)  # 滑动
        device.disconnect()                # 断开连接
    """

    # 屏幕方向常量
    PORTRAIT = 0           # 竖屏（Home键在下）
    LANDSCAPE_LEFT = 1     # 横屏（Home键在右，设备向左转）
    LANDSCAPE_RIGHT = 2    # 横屏（Home键在左，设备向右转）
    PORTRAIT_UPSIDE = 3    # 竖屏倒置

    # 鼠标模式常量 (类属性, 方便外部 BleDevice.MODE_ABS 访问)
    MODE_REL = MODE_REL
    MODE_ABS = MODE_ABS

    def __init__(self, screen_width=0, screen_height=0):
        """
        :param screen_width: 屏幕竖屏宽度（像素或逻辑点，与你的坐标体系一致即可）
        :param screen_height: 屏幕竖屏高度
        """
        self._peripheral = None
        self._characteristic = None
        self._connected = False
        self._logged_in = False
        self._last_response = ""
        self._scan_results = []
        self._connect_event = threading.Event()
        self._write_event = threading.Event()
        self._scan_event = threading.Event()
        self._manager = None
        self._target_name = None
        self._screen_width = screen_width    # 始终存竖屏宽 (物理像素)
        self._screen_height = screen_height  # 始终存竖屏高 (物理像素)
        self._orientation = self.PORTRAIT
        self._retina_scale = 3.0
        self._offset_x = 0  # 偏移微调 (物理像素)
        self._offset_y = 0
        self._sync_lock = threading.Lock()  # sync_cursor 线程锁
        # 校准系数表: list of (delta_px, F) 按 delta 升序
        # delta_px = landing - origin (去掉圆角起点偏移后的相对位移)
        # F = delta_px / target_px (真实 iOS 加速系数, 和 target 大小无关)
        # 运行时: aim = (desired - origin) / F
        self._cal_table_x = []
        self._cal_table_y = []
        # mouseHome 后 cursor 的真实起点 (物理像素)
        self._cal_origin_x = 0.0
        self._cal_origin_y = 0.0
        # 固件模式, connect 后由 _detect_mode() 通过 getmode? 自报刷新
        self._mouse_mode = MODE_REL
        # rel 模式下记录上次光标位置 (物理像素), 坐标匹配时跳过 walk 等待
        self._last_rel_pos = None
        self._init_screen()
        self._oc_helper = None
        self._init_native_helper()
        self._load_calibration()

    def _init_native_helper(self):
        """初始化 iOS 原生 BLE 辅助类"""
        try:
            ASBleHidHelper = ObjCClass('ASBleHidHelper')
            self._oc_helper = ASBleHidHelper.sharedInstance()
        except Exception as e:
            print(f"[BleDevice] 原生辅助类未找到，请确保 ASBleHidHelper 已编译到 App 中: {e}")
            self._oc_helper = None

    # ==================== 校准系数表 (读写 + 插值) ====================

    def _load_calibration(self):
        """通过 PythonBridge (内部是 YYCache) 读校准表 + origin. 失败就留空, 运行时 F=1.0 透传."""
        try:
            PythonBridge = ObjCClass('PythonBridge')
            jx = PythonBridge.getData_(CAL_TABLE_X_KEY)
            jy = PythonBridge.getData_(CAL_TABLE_Y_KEY)
            ox = PythonBridge.getData_(CAL_ORIGIN_X_KEY)
            oy = PythonBridge.getData_(CAL_ORIGIN_Y_KEY)
            jxs = str(jx) if jx is not None else ""
            jys = str(jy) if jy is not None else ""
            oxs = str(ox) if ox is not None else ""
            oys = str(oy) if oy is not None else ""
            if jxs:
                self._cal_table_x = [(float(p[0]), float(p[1])) for p in json.loads(jxs)]
            if jys:
                self._cal_table_y = [(float(p[0]), float(p[1])) for p in json.loads(jys)]
            self._cal_origin_x = float(oxs) if oxs else 0.0
            self._cal_origin_y = float(oys) if oys else 0.0
            if self._cal_table_x or self._cal_table_y:
                print(f"[BleDevice] 加载校准表 X={len(self._cal_table_x)}点 Y={len(self._cal_table_y)}点 "
                      f"origin=({self._cal_origin_x:.0f},{self._cal_origin_y:.0f})")
        except Exception as e:
            print(f"[BleDevice] 加载校准表失败 (可能还没校准): {e}")

    @staticmethod
    def _trimmed_mean(values, trim_each_side=2):
        """去掉 trim_each_side 个最大 + trim_each_side 个最小后取均值.
        点数不足时退回到所有点的普通均值."""
        n = len(values)
        if n == 0:
            return 1.0
        if n <= 2 * trim_each_side:
            return sum(values) / n
        s = sorted(values)
        trimmed = s[trim_each_side:n - trim_each_side]
        return sum(trimmed) / len(trimmed)

    def save_calibration(self, table_x, table_y, origin_x=0.0, origin_y=0.0):
        """
        保存校准表并更新内存副本.
        入参 table_x/table_y: [(delta_px, F), ...] 原始采样点.
        实测 F 在整屏范围内是常数 ~5.83, 多点插值只会把采样噪声搬进运行时.
        所以这里对每轴做截尾均值 (去掉最大/最小各 2 个后取平均), 存成单点
        [(0.0, F_avg)], _interp_F 单点时直接返回 F.
        """
        try:
            fx_samples = [float(f) for _, f in table_x] if table_x else []
            fy_samples = [float(f) for _, f in table_y] if table_y else []
            fx = self._trimmed_mean(fx_samples) if fx_samples else 1.0
            fy = self._trimmed_mean(fy_samples) if fy_samples else 1.0
            self._cal_table_x = [(0.0, fx)] if fx_samples else []
            self._cal_table_y = [(0.0, fy)] if fy_samples else []
            self._cal_origin_x = float(origin_x)
            self._cal_origin_y = float(origin_y)
            PythonBridge = ObjCClass('PythonBridge')
            PythonBridge.saveData_value_(CAL_TABLE_X_KEY, json.dumps(self._cal_table_x))
            PythonBridge.saveData_value_(CAL_TABLE_Y_KEY, json.dumps(self._cal_table_y))
            PythonBridge.saveData_value_(CAL_ORIGIN_X_KEY, str(self._cal_origin_x))
            PythonBridge.saveData_value_(CAL_ORIGIN_Y_KEY, str(self._cal_origin_y))
            print(f"[BleDevice] 校准: F_x={fx:.4f} ({len(fx_samples)}→1) "
                  f"F_y={fy:.4f} ({len(fy_samples)}→1) "
                  f"origin=({self._cal_origin_x:.0f},{self._cal_origin_y:.0f})")
            print(f"  原始 X F 列: {[round(v, 3) for v in fx_samples]}")
            print(f"  原始 Y F 列: {[round(v, 3) for v in fy_samples]}")
            return True
        except Exception as e:
            print(f"[BleDevice] 保存校准表失败: {e}")
            return False

    def _interp_F(self, target_px, table):
        """
        在 (target_px, F) 校准表里线性插值.
        表空 -> F=1.0 (不校准, 透传).
        target 小于表最小点 -> 用最小点的 F (常数外推).
        target 大于表最大点 -> 用最大点的 F.
        target 在两点之间 -> 线性插值.
        """
        if not table:
            return 1.0
        if len(table) == 1:
            return table[0][1]
        # 表按 target 升序
        if target_px <= table[0][0]:
            return table[0][1]
        if target_px >= table[-1][0]:
            return table[-1][1]
        for i in range(len(table) - 1):
            t0, f0 = table[i]
            t1, f1 = table[i + 1]
            if t0 <= target_px <= t1:
                if t1 == t0:
                    return f0
                ratio = (target_px - t0) / (t1 - t0)
                return f0 + (f1 - f0) * ratio
        return table[-1][1]

    def _correct_target(self, target_px_x, target_px_y):
        """
        应用校准: 根据目标物理像素反推要发给 firmware 的 aim.
        减去 origin 得到相对位移 delta, 查表找 F, 再算出 aim.
        landing = origin + aim * F, 所以 aim = (target - origin) / F.
        delta 为负表示目标在 origin 左/上, 固件 mouseMoveRelative 支持负 delta,
        iOS 收到会向对应方向移动, aim 保持负值透传即可. _interp_F 在负 delta
        时用表的最小条目 F 做边界外推, 精度不如正向区间但方向正确.
        """
        delta_x = target_px_x - self._cal_origin_x
        delta_y = target_px_y - self._cal_origin_y
        fx = self._interp_F(abs(delta_x), self._cal_table_x)
        fy = self._interp_F(abs(delta_y), self._cal_table_y)
        if fx == 0:
            fx = 1.0
        if fy == 0:
            fy = 1.0
        return (delta_x / fx, delta_y / fy)

    def is_calibrated(self):
        """是否已完成过校准 (两个轴都至少有一个点)"""
        return len(self._cal_table_x) > 0 and len(self._cal_table_y) > 0

    def clear_calibration(self):
        """清除当前校准数据 (调试 / 用户手动重置)"""
        self._cal_table_x = []
        self._cal_table_y = []
        self._cal_origin_x = 0.0
        self._cal_origin_y = 0.0
        try:
            PythonBridge = ObjCClass('PythonBridge')
            PythonBridge.saveData_value_(CAL_TABLE_X_KEY, "")
            PythonBridge.saveData_value_(CAL_TABLE_Y_KEY, "")
            PythonBridge.saveData_value_(CAL_ORIGIN_X_KEY, "")
            PythonBridge.saveData_value_(CAL_ORIGIN_Y_KEY, "")
        except Exception:
            pass

    def _init_screen(self):
        """
        获取屏幕信息。
        _screen_width/height 存物理像素（对外 API 统一物理像素）。
        ESP32 端 VKCOM 常量单位是 pt，发送前除以 retina scale。
        """
        try:
            UIScreen = ObjCClass('UIScreen')
            screen = UIScreen.mainScreen
            self._retina_scale = float(screen.scale)
            bounds_width = float(screen.bounds.size.width)
            bounds_height = float(screen.bounds.size.height)

            if self._screen_width <= 0 or self._screen_height <= 0:
                self._screen_width = int(bounds_width * self._retina_scale)
                self._screen_height = int(bounds_height * self._retina_scale)

            print(f"[BleDevice] 屏幕: {self._screen_width}x{self._screen_height}px "
                  f"({bounds_width:.0f}x{bounds_height:.0f}pt, {self._retina_scale:.0f}x)")
        except Exception as e:
            print(f"[BleDevice] 获取屏幕信息失败: {e}")

    def scan(self, timeout=5.0):
        """
        扫描周围的 ESP32 BLE HID 设备

        :param timeout: 扫描超时时间（秒）
        :return: 设备名称列表
        """
        if self._oc_helper is None:
            print("[BleDevice] 原生辅助类未初始化")
            return []

        self._oc_helper.scanWithTimeout_(timeout)

        # 轮询等待，发现设备后提前返回
        deadline = time.time() + timeout + 0.5
        while time.time() < deadline:
            results = self._oc_helper.scanResults()
            if results:
                py_results = objc_api.py_from_ns(results)
                if len(py_results) > 0:
                    devices = [str(name) for name in py_results]
                    self._scan_results = devices
                    return devices
            time.sleep(0.3)

        # 超时，返回空
        self._scan_results = []
        return []

    def connect(self, device_name=None, timeout=15.0):
        """
        连接 ESP32 设备并自动登录。
        - 已有连接且名称匹配: 直接复用
        - 传入名称: 直接连接该设备（用户需已配对）
        - 不传名称: 先查系统已连接设备，再扫描 AS_ 开头的设备

        :param device_name: 设备蓝牙名称，不传则自动发现
        :param timeout: 连接超时时间（秒）
        :return: 是否连接并登录成功
        """
        if self._oc_helper is None:
            return False

        # 1. 已有连接且名称匹配 → 直接复用
        if self._oc_helper.isConnected() and self._oc_helper.isReady():
            if device_name is None or device_name == self._target_name:
                # 如果 _target_name 为空，尝试从已有设备名补上
                if not self._target_name:
                    self._target_name = device_name or self._find_device() or "unknown"
                self._connected = True
                if not self._logged_in:
                    self._auto_login()
                self._detect_mode()
                self._load_calibration()
                print(f"[BleDevice] 已连接: {self._target_name} (复用)")
                return True
            else:
                # 名称不匹配，断开旧连接
                self._oc_helper.disconnect()
                self._connected = False
                self._logged_in = False

        # 2. 确定目标设备名
        if device_name is None:
            device_name = self._find_device()
            if not device_name:
                return False

        # 3. 连接
        self._target_name = device_name
        self._connected = False
        self._logged_in = False

        ns_name = NSString.stringWithString_(device_name)
        self._oc_helper.connectToDevice_(ns_name)

        start = time.time()
        while time.time() - start < timeout:
            if self._oc_helper.isConnected() and self._oc_helper.isReady():
                self._connected = True
                time.sleep(1)
                self._auto_login()
                self._detect_mode()
                self._load_calibration()
                print(f"[BleDevice] 已连接: {device_name}")
                return True
            time.sleep(0.3)

        print(f"[BleDevice] 连接超时: {device_name}")
        return False

    def _find_device(self):
        """查找 AS_ 开头的设备: 先查系统已连接，再扫描广播"""
        # 查系统已连接设备
        try:
            CBUUID_cls = ObjCClass('CBUUID')
            hid_uuid = CBUUID_cls.UUIDWithString_("1812")
            custom_uuid = CBUUID_cls.UUIDWithString_("4fafc201-1fb5-459e-8fcc-c5c9c331914b")
            cm = self._oc_helper.centralManager
            for uuid in [hid_uuid, custom_uuid]:
                arr = cm.retrieveConnectedPeripheralsWithServices_(NSArray.arrayWithObject_(uuid))
                if arr:
                    for p in objc_api.py_from_ns(arr):
                        name = str(p.name) if p.name else ""
                        if name.startswith("AS_"):
                            return name
        except Exception:
            pass
        # 扫描广播
        devices = self.scan(timeout=3.0)
        for d in devices:
            if d.startswith("AS_"):
                return d
        return None

    def set_mode(self, mode):
        """
        切换固件模式 (rel/abs). 固件单 bin 双模式, NVS 持久化:
          - 发 setmode?<mode> 给固件
          - 固件写 NVS → ESP.restart() → 按新模式选 descriptor/MAC/蓝牙名重新广播
          - iPhone 会把它当成一个全新设备 (MAC 变了), 必须在 iPhone "设置→蓝牙"
            里把旧配对"忽略此设备"再重新配对, 否则 descriptor 缓存会导致点击无反应
          - Python 侧断开连接, 等用户重新配对后再调 connect(), connect 里的
            _detect_mode() 会以固件自报为准刷新 self._mouse_mode

        :param mode: BleDevice.MODE_REL 或 BleDevice.MODE_ABS ("rel"/"abs")
        :return: 命令是否成功发出 (不代表固件已切换完成)
        """
        if mode not in (MODE_REL, MODE_ABS):
            print(f"[BleDevice] set_mode 非法值: {mode}")
            return False
        if not self.is_connected():
            print("[BleDevice] set_mode 失败: 未连接")
            return False
        # 发命令 —— 固件收到后 500ms 内就会 restart, 可能命令还没返回就断连了
        try:
            self._send_command("setmode", f"{mode}&")
        except Exception as e:
            print(f"[BleDevice] setmode 发送异常 (预期, 固件已重启): {e}")
        # 主动断开, 避免本地持有已失效的 CoreBluetooth 连接
        self.disconnect()
        # 清 mode, 防止残留状态被当前会话误用; 下次 connect 的 _detect_mode
        # 会从固件 getmode? 重新拿到权威值
        self._mouse_mode = MODE_REL
        print("=" * 60)
        print(f"[BleDevice] 固件已请求切到 {mode} 模式, 正在重启.")
        print("  重要: 请在 iPhone 设置→蓝牙 里找到旧的 AS_iOS_* 设备, ")
        print("       点右侧 ⓘ → 忽略此设备, 然后重新配对新名字 (REL/ABS 前缀)")
        print("       不忽略旧配对会导致连上但点击无反应 (GATT 缓存)")
        print("=" * 60)
        return True

    def get_mode(self):
        """返回当前 Python 侧记录的鼠标模式."""
        return self._mouse_mode

    def _detect_mode(self):
        """查询固件当前模式 (rel/abs). 未知或查询失败默认 rel."""
        resp = self._send_command("getmode")
        if resp in (MODE_REL, MODE_ABS):
            self._mouse_mode = resp
        else:
            self._mouse_mode = MODE_REL
        print(f"[BleDevice] 固件模式: {self._mouse_mode}")

    def _auto_login(self):
        """连接后自动登录"""
        check = self._send_command("state")
        if check == "true":
            self._logged_in = True
            self._send_command("mouseclr")
            return True

        result = self._send_command("login", f"{LOGIN_PASSWORD}&")
        self._logged_in = (result == "true")
        if self._logged_in:
            self._send_command("mouseclr")
        return self._logged_in

    def disconnect(self):
        """断开与 ESP32 的连接"""
        if self._oc_helper:
            self._oc_helper.disconnect()
        self._connected = False
        self._logged_in = False

    def is_connected(self):
        """检查是否已连接"""
        if self._oc_helper:
            return bool(self._oc_helper.isConnected())
        return False

    def _send_fire(self, path, args=""):
        """
        Fire-and-forget: 只发 BLE 写, 不等响应. 用于 slide 等"发完固件自己跑"的命令,
        省掉 _send_command 里两段 time.sleep(0.3) = 600ms 的读响应开销.
        保留 50ms 最小 sleep 让 CoreBluetooth 有机会把写请求派发到 BLE 栈,
        否则 Python 主线程立刻 time.sleep 会阻塞 CB 的派发队列.
        """
        if not self.is_connected():
            return
        command = f"{path}?{args}"
        ns_command = NSString.stringWithString_(command)
        self._oc_helper.sendCommand_(ns_command)
        time.sleep(0.05)  # 50ms: 够一个 BLE connection interval 把写请求发出去

    def _send_command(self, path, args=""):
        """
        发送命令到 ESP32

        :param path: 命令名 (如 "send", "slide", "login" 等)
        :param args: 命令参数
        :return: ESP32 返回的响应字符串
        """
        if not self.is_connected():
            print("[BleDevice] 未连接设备")
            return "false"

        command = f"{path}?{args}"
        ns_command = NSString.stringWithString_(command)
        self._oc_helper.sendCommand_(ns_command)

        # 等待 BLE 写入到达 ESP32 并处理
        time.sleep(0.3)

        # 第一次读取：触发 BLE 异步读取请求
        self._oc_helper.readResponse()
        # 等待 BLE 读取回调完成
        time.sleep(0.3)

        # 第二次读取：获取已更新的缓存值
        response = self._oc_helper.readResponse()
        if response:
            resp_str = str(objc_api.py_from_ns(response))
            # ESP32 onRead 会在响应后拼接 "|drag:X"，提取实际命令结果
            if "|" in resp_str:
                resp_str = resp_str.split("|")[0]
            return resp_str
        return ""

    def login(self, password=None):
        """
        手动登录认证。通常不需要调用，connect() 会自动登录。

        :param password: 认证密码，默认使用内置密码
        :return: 是否登录成功
        """
        if self.is_connected():
            check = self._send_command("state")
            if check == "true":
                self._logged_in = True
                self._send_command("mouseclr")
                return True

        pwd = password or LOGIN_PASSWORD
        result = self._send_command("login", f"{pwd}&")
        self._logged_in = (result == "true")
        if self._logged_in:
            self._send_command("mouseclr")
        return self._logged_in

    def state(self):
        """查询设备状态，返回是否已登录并运行"""
        return self._send_command("state") == "true"

    def get_id(self):
        """获取 ESP32 芯片 ID"""
        return self._send_command("id")

    # ==================== 触摸操作 ====================

    def touch(self, x, y, duration=100):
        """
        点击指定坐标（物理像素）

        :param x: X 物理像素坐标
        :param y: Y 物理像素坐标
        :param duration: 按住时间（毫秒）
        """
        return self.slide(x, y, x, y, duration)

    def send(self, state, x, y):
        """
        发送原始 HID 鼠标报告（低层 API，不做坐标转换）

        :param state: 按钮状态
        :param x: HID delta X (-127~127)
        :param y: HID delta Y (-127~127)
        :return: 是否成功
        """
        return self._send_command("send", f"{state}&{x}&{y}") == "true"

    def slide(self, x1, y1, x2, y2, duration=300, easing_mode=0, easing_power=0,
              uptime=0, interval=30, apply_calibration=True):
        """
        从 (x1,y1) 滑动到 (x2,y2)（物理像素）

        :param x1: 起始 X 物理像素坐标
        :param y1: 起始 Y 物理像素坐标
        :param x2: 结束 X 物理像素坐标
        :param y2: 结束 Y 物理像素坐标
        :param duration: 滑动持续时间（毫秒）
        :param easing_mode: 缓动模式
        :param easing_power: 缓动力度
        :param uptime: 到达终点后额外等待时间（毫秒）
        :param interval: 报告发送间隔（毫秒，最小15）
        :param apply_calibration: True=按校准表反推坐标 (默认), False=透传 (校准流程自身用)
        :return: 是否成功
        """
        if self._mouse_mode == MODE_ABS:
            # abs 模式: 固件用 0-4095 空间, 无需校准, 直接映射
            a1x, a1y = self._px_to_abs(x1, y1)
            a2x, a2y = self._px_to_abs(x2, y2)
            args = f"{a1x}&{a1y}&{a2x}&{a2y}&{duration}&{easing_mode}&{easing_power}&{uptime}&{interval}"
            self._send_fire("slide", args)
            return True
        # rel 模式: 校准表反推 + pt 空间
        if apply_calibration:
            x1, y1 = self._correct_target(x1, y1)
            x2, y2 = self._correct_target(x2, y2)
        pt1x, pt1y = self._to_esp32(x1, y1)
        pt2x, pt2y = self._to_esp32(x2, y2)
        args = f"{pt1x}&{pt1y}&{pt2x}&{pt2y}&{duration}&{easing_mode}&{easing_power}&{uptime}&{interval}"
        self._send_fire("slide", args)
        return True

    def slide_raw(self, x1, y1, x2, y2, duration=300):
        """跳过校准, 透传. 校准流程专用."""
        return self.slide(x1, y1, x2, y2, duration, apply_calibration=False)

    def is_dragging(self):
        """检查当前是否正在拖拽中"""
        resp = self._send_command("state")
        return "|drag:1" in resp

    # ==================== 绝对像素坐标操作 ====================

    def set_screen_size(self, width, height):
        """
        设置屏幕分辨率（始终传竖屏方向的宽高）

        :param width: 竖屏时的屏幕宽度（像素或逻辑点）
        :param height: 竖屏时的屏幕高度
        """
        self._screen_width = width
        self._screen_height = height

    def set_offset(self, offset_x=0, offset_y=0):
        """
        设置点击偏移微调（单位: 物理像素）
        如果点击总是偏右 10px，就设 set_offset(-10, 0)

        :param offset_x: X 偏移（正=右移，负=左移）
        :param offset_y: Y 偏移（正=下移，负=上移）
        """
        self._offset_x = offset_x
        self._offset_y = offset_y
        print(f"[BleDevice] 偏移已设置: ({offset_x}, {offset_y})px")

    def set_orientation(self, orientation):
        """
        设置当前屏幕方向

        :param orientation: BleDevice.PORTRAIT / LANDSCAPE_LEFT / LANDSCAPE_RIGHT / PORTRAIT_UPSIDE
        """
        self._orientation = orientation

    def _px_to_abs(self, px_x, px_y):
        """物理像素 → 绝对鼠标 0-4095 空间 (abs 固件使用)."""
        if self._screen_width <= 0 or self._screen_height <= 0:
            return (0, 0)
        ax = int(round((px_x + self._offset_x) * 4095.0 / self._screen_width))
        ay = int(round((px_y + self._offset_y) * 4095.0 / self._screen_height))
        ax = max(0, min(4095, ax))
        ay = max(0, min(4095, ay))
        return (ax, ay)

    def _to_esp32(self, px_x, px_y):
        """
        物理像素 → ESP32 坐标 (pt)。
        iOS 鼠标光标坐标系跟随屏幕旋转，截图坐标也在当前方向的像素空间，
        二者天然匹配，直接除以 retina scale 即可，无需旋转。
        """
        s = self._retina_scale
        rx = px_x + self._offset_x
        ry = px_y + self._offset_y
        return (int(round(rx / s)), int(round(ry / s)))

    def _estimate_move_time(self, pt_distance):
        """估算 rel 模式鼠标移动耗时（秒）. 含 mouseHome + walk + settle.
        固件参数: g_moveStep=5, MOVE_DELAY_MS=40, mouseHome ~60ms + 200ms settle.
        走位是先 Y 后 X (Manhattan 距离), 用对角线 × 1.4 近似 Manhattan."""
        home_ms = 260     # mouseHome (30×2ms) + 200ms settle
        # 对角线 → Manhattan: ×1.4; 每 step=5 pt 花 40ms
        walk_ms = (pt_distance * 1.4) / 5.0 * 40.0
        settle_ms = 150   # mouseMoveTo 结尾的 iOS 加速度平息
        return (home_ms + walk_ms + settle_ms) / 1000.0 + 0.1  # 100ms safety

    def move_to(self, x, y):
        """
        移动光标到指定位置, 不点击.
        abs 模式: 瞬移 (~30ms)
        rel 模式: mouseHome + walk (时间取决于距离, 已在目标则跳过)

        :param x: 屏幕物理像素 X
        :param y: 屏幕物理像素 Y
        """
        if self._mouse_mode == MODE_ABS:
            ax, ay = self._px_to_abs(x, y)
            self._send_fire("moveto", f"{ax}&{ay}")
            time.sleep(0.05)
        else:
            cx, cy = self._correct_target(x, y)
            ptx, pty = self._to_esp32(cx, cy)
            self._send_fire("moveto", f"{ptx}&{pty}")
            if self._last_rel_pos == (x, y):
                time.sleep(0.05)  # 已在目标, 固件跳过
            else:
                dist = (ptx ** 2 + pty ** 2) ** 0.5
                time.sleep(self._estimate_move_time(dist))
            self._last_rel_pos = (x, y)

    def click(self, x, y, duration=100):
        """
        绝对像素坐标点击（阻塞）

        :param x: 屏幕物理像素 X
        :param y: 屏幕物理像素 Y
        :param duration: 按住时间（毫秒）
        """
        result = self.slide(x, y, x, y, duration)
        if self._mouse_mode == MODE_ABS:
            time.sleep((duration + 170) / 1000.0)
        else:
            same = (self._last_rel_pos == (x, y))
            if same:
                wait = (duration + 60) / 1000.0
                print(f"[click] 同位置, wait={wait:.3f}s")
                time.sleep(wait)
            else:
                # 用校准后的坐标算等待时间, 和 slide 发给固件的一致
                cx, cy = self._correct_target(x, y)
                ptx, pty = self._to_esp32(cx, cy)
                dist = (ptx ** 2 + pty ** 2) ** 0.5
                wait = self._estimate_move_time(dist) + duration / 1000.0
                print(f"[click] 新位置 calibrated_pt=({ptx},{pty}) dist={dist:.0f} wait={wait:.3f}s")
                time.sleep(wait)
            self._last_rel_pos = (x, y)
        return result

    def long_click(self, x, y, duration=1000):
        """
        绝对像素坐标长按（阻塞）

        :param x: 屏幕物理像素 X
        :param y: 屏幕物理像素 Y
        :param duration: 按住时间（毫秒），默认1秒
        """
        result = self.slide(x, y, x, y, duration)
        if self._mouse_mode == MODE_ABS:
            time.sleep((duration + 170) / 1000.0)
        else:
            if self._last_rel_pos == (x, y):
                time.sleep((duration + 60) / 1000.0)
            else:
                cx, cy = self._correct_target(x, y)
                ptx, pty = self._to_esp32(cx, cy)
                dist = (ptx ** 2 + pty ** 2) ** 0.5
                time.sleep(self._estimate_move_time(dist) + duration / 1000.0)
            self._last_rel_pos = (x, y)
        return result

    def swipe(self, x1, y1, x2, y2, duration=300, easing_mode=0, easing_power=0):
        """
        绝对像素坐标滑动（阻塞）

        :param x1: 起始物理像素 X
        :param y1: 起始物理像素 Y
        :param x2: 结束物理像素 X
        :param y2: 结束物理像素 Y
        :param duration: 滑动时间（毫秒）
        :param easing_mode: 缓动模式
        :param easing_power: 缓动力度
        """
        result = self.slide(x1, y1, x2, y2, duration, easing_mode, easing_power)
        if self._mouse_mode == MODE_ABS:
            time.sleep((duration + 170) / 1000.0)
        else:
            cx1, cy1 = self._correct_target(x1, y1)
            pt1x, pt1y = self._to_esp32(cx1, cy1)
            cx2, cy2 = self._correct_target(x2, y2)
            pt2x, pt2y = self._to_esp32(cx2, cy2)
            dist = ((pt1x ** 2 + pt1y ** 2) ** 0.5) + (((pt2x - pt1x) ** 2 + (pt2y - pt1y) ** 2) ** 0.5)
            time.sleep(self._estimate_move_time(dist) + duration / 1000.0)
            self._last_rel_pos = (x2, y2)
        return result

    def _current_screen_size(self):
        """获取当前方向下的屏幕宽高（物理像素），实时读取 UIScreen.bounds"""
        try:
            UIScreen = ObjCClass('UIScreen')
            bounds = UIScreen.mainScreen.bounds
            s = self._retina_scale
            return (int(float(bounds.size.width) * s),
                    int(float(bounds.size.height) * s))
        except Exception:
            return self._screen_width, self._screen_height

    def swipe_up(self, duration=300):
        """从屏幕中下方向上滑"""
        w, h = self._current_screen_size()
        return self.swipe(w // 2, h * 3 // 4, w // 2, h // 4, duration)

    def swipe_down(self, duration=300):
        """从屏幕中上方向下滑"""
        w, h = self._current_screen_size()
        return self.swipe(w // 2, h // 4, w // 2, h * 3 // 4, duration)

    def swipe_left(self, duration=300):
        """从右向左滑"""
        w, h = self._current_screen_size()
        return self.swipe(w * 3 // 4, h // 2, w // 4, h // 2, duration)

    def swipe_right(self, duration=300):
        """从左向右滑"""
        w, h = self._current_screen_size()
        return self.swipe(w // 4, h // 2, w * 3 // 4, h // 2, duration)

    # ==================== 键盘操作 ====================

    def home(self):
        """按 Home 键（返回主屏幕）"""
        return self._send_command("home") == "true"

    def back(self):
        """按返回键"""
        return self._send_command("back") == "true"

    def enter(self):
        """按回车键"""
        return self._send_command("enter") == "true"

    def recent(self):
        """打开最近应用（iOS: 双击 Home）"""
        return self._send_command("recent") == "true"

    def copy(self):
        """全选并复制 (Cmd+A, Cmd+C)"""
        return self._send_command("copy") == "true"

    def paste(self):
        """粘贴 (Cmd+V)"""
        return self._send_command("paste") == "true"

    def clear(self):
        """全选并删除"""
        return self._send_command("clear") == "true"

    def print_text(self, text):
        """
        逐字符输入文本（通过 HID 键盘模拟打字）

        :param text: 要输入的文本（仅支持 ASCII 字符）
        :return: 是否成功
        """
        return self._send_command("print", f"{text}&") == "true"

    def keyboard_write(self, text):
        """
        键盘写入文本

        :param text: 要输入的文本
        :return: 是否成功
        """
        return self._send_command("keyboardwrite", f"{text}&") == "true"

    def keyboard_press(self, text):
        """
        键盘按下（不释放）

        :param text: 要按下的按键字符
        :return: 是否成功
        """
        return self._send_command("keyboardpress", f"{text}&") == "true"

    def keyboard_release_all(self):
        """释放所有按键"""
        return self._send_command("keyboardreleaseAll") == "true"

    def key(self, modifier_hex, key_hex):
        """
        发送组合键

        :param modifier_hex: 修饰键 HID 码（16进制字符串，如 "E0" 表示左Ctrl），"0" 表示无修饰键
        :param key_hex: 按键 HID 码（16进制字符串）
        :return: 是否成功
        """
        return self._send_command("key", f"{modifier_hex}&{key_hex}&")

    # ==================== 设备管理 ====================

    def set_name(self, new_name):
        """
        设置 ESP32 蓝牙名称（设置后会自动重启）

        :param new_name: 新的蓝牙名称（最长30字符）
        """
        return self._send_command("setname", f"{new_name}&")

    def reset_name(self):
        """恢复默认蓝牙名称（设备会自动重启）"""
        return self._send_command("resetname")

    def restart(self):
        """重启 ESP32 设备"""
        self._send_command("restart")
        self._connected = False
        self._logged_in = False

    # ==================== 坐标转换工具 ====================

    def sync_cursor(self, timeout=15.0):
        """
        重置光标坐标系：断开连接、重启 ESP32、重新连接登录。
        横竖屏切换后如果点击位置不对（X 只能走一半），调用此方法修复。
        耗时约 3-5 秒。

        注意：录屏扩展会自动检测方向变化并触发同步（ObjC 层处理），
        一般不需要手动调用。仅在自动同步未生效时手动使用。

        :param timeout: 重连超时时间（秒）
        :return: 是否成功
        """
        if not self._sync_lock.acquire(blocking=False):
            return False
        try:
            name = self._target_name
            if self._oc_helper and self._oc_helper.isConnected():
                self._send_command("restart")
                self._oc_helper.disconnect()
            self._connected = False
            self._logged_in = False
            time.sleep(3)
            return self.connect(device_name=name, timeout=timeout)
        finally:
            self._sync_lock.release()
