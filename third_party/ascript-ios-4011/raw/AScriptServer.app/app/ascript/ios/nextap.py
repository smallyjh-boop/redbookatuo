"""NexTap gantry API for iOS.

Coordinates are physical screen pixels, matching ``ascript.android.nextap``.
The native helper owns CoreBluetooth and returns JSON so this module remains
usable from the embedded Python runtime without a second BLE implementation.
"""

import json
import math
import random
import threading

from rubicon.objc import ObjCClass


_lock_state = threading.local()
_motion_gate = threading.RLock()


def _helper():
    return ObjCClass("ASNextapHelper").sharedInstance()


def _decode(value):
    try:
        return json.loads(str(value))
    except Exception as exc:
        return {"ok": False, "message": "invalid nextap response: %s" % exc}


def _request(action, **parameters):
    try:
        payload = json.dumps({"action": action, "parameters": parameters}, allow_nan=False)
    except (ValueError, TypeError) as exc:
        return {"ok": False, "message": "invalid nextap parameters: %s" % exc}
    result = _decode(_helper().requestJSON_(payload))
    if not result.get("ok"):
        print("[NexTap] %s" % result.get("message", "unknown error"))
    return result


def connect(hardware_name=None):
    """Connect by BLE name, or reconnect the last controller when omitted."""
    return _request("connect", name="" if hardware_name is None else str(hardware_name))


def statue():
    """Return connection, calibration and live machine state."""
    return _request("status")


def status():
    """Correctly-spelled alias of statue()."""
    return statue()


def acquire_lock(timeout=10, lease=30):
    """Wait for the controller-wide motion lock and return its token."""
    _motion_gate.acquire()
    try:
        timeout_ms = int(float(timeout) * 1000)
        lease_ms = int(float(lease) * 1000)
        result = _request("acquire_lock", timeout=timeout_ms, lease=lease_ms)
        if result.get("ok"):
            token = result.get("data", {}).get("token") or result.get("token")
            if token is None:
                raise RuntimeError("NexTap returned no lock token")
            _lock_state.token = str(token)
            return str(token)
        raise RuntimeError(result.get("message", "failed to acquire NexTap lock"))
    except Exception:
        _motion_gate.release()
        raise


def release_lock(token=None):
    """Release a lock acquired by acquire_lock; repeated release is harmless."""
    active = str(token if token is not None else getattr(_lock_state, "token", ""))
    if not active:
        return {"ok": True, "message": "NexTap lock is already released"}
    owned_here = getattr(_lock_state, "token", "") == active
    try:
        return _request("release_lock", token=active)
    finally:
        if owned_here:
            _lock_state.token = ""
            _motion_gate.release()


class _NexTapLock:
    def __init__(self, timeout, lease):
        self.timeout = timeout
        self.lease = lease
        self.token = ""

    def __enter__(self):
        self.token = acquire_lock(self.timeout, self.lease)
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        result = release_lock(self.token)
        self.token = ""
        if not result.get("ok") and exc_type is None:
            raise RuntimeError(result.get("message", "failed to release NexTap lock"))
        return False


def lock(timeout=10, lease=30):
    """Context manager for an exclusive multi-call motion sequence."""
    return _NexTapLock(timeout, lease)


def move(x, y, duration_ms=0):
    """Move to absolute screen pixel coordinates in approximately duration_ms."""
    with _motion_gate:
        return _request("move", x=float(x), y=float(y), duration=int(duration_ms))


def down(duration_ms=20):
    """Press contact + 2 mm, targeting duration_ms total contact, then retract."""
    with _motion_gate:
        return _request("down", duration=int(duration_ms))


def up():
    """Raise the touch head and release the machine lock."""
    with _motion_gate:
        return _request("up")


def click(x, y, dur=20, count=1, interval=150):
    """Atomically click one point without repeating XY backlash movement.

    For count > 1, interval is the target start-to-start interval in ms.
    """
    count = int(count)
    with _motion_gate:
        if count == 1:
            return _request("click", x=float(x), y=float(y), duration=int(dur), count=1)
        return _request("click", x=float(x), y=float(y), duration=int(dur),
                        count=count, interval=int(interval))


def double_click(x, y, dur=20, interval=150):
    """Atomically double-click one point; XY is positioned only once."""
    return click(x, y, dur=dur, count=2, interval=interval)


def _random_control_points(x, y, x1, y1, groups):
    dx, dy = x1 - x, y1 - y
    distance = math.hypot(dx, dy)
    if distance < 1.0:
        return []
    if groups <= 0:
        groups = min(8, max(1, int(math.ceil(distance / 100.0))))
    if groups > 8:
        raise ValueError("control_points supports at most 8 point groups")
    deviation = max(5.0, min(distance / 15.0, 40.0))
    points = []
    for index in range(groups):
        fraction = float(index + 1) / float(groups + 1)
        points.extend((x + fraction * dx + random.uniform(-deviation, deviation),
                       y + fraction * dy + random.uniform(-deviation, deviation)))
    return points


def _resolve_interpolator(interpolator):
    if interpolator is None:
        return 0, 1.0
    factor = 1.0
    if isinstance(interpolator, (tuple, list)):
        if len(interpolator) != 2:
            raise ValueError("interpolator tuple must be (name, factor)")
        name, factor = interpolator
    elif isinstance(interpolator, str):
        value = interpolator.split(":", 1)
        name = value[0]
        if len(value) == 2:
            factor = float(value[1])
    else:
        try:
            name = str(interpolator.getClass().getSimpleName())
            normalized = name.replace("Interpolator", "").replace("_", "").lower()
            midpoint = float(interpolator.getInterpolation(0.5))
            if normalized == "accelerate":
                factor = math.log(midpoint) / (2.0 * math.log(0.5))
            elif normalized == "decelerate":
                factor = math.log(1.0 - midpoint) / (2.0 * math.log(0.5))
        except Exception as exc:
            raise ValueError("unsupported interpolator: %s" % exc)
    normalized = str(name).replace("Interpolator", "").replace("_", "").replace("-", "").lower()
    profiles = {"linear": 0, "accelerate": 1, "decelerate": 2, "acceleratedecelerate": 3}
    if normalized not in profiles:
        raise ValueError("unsupported interpolator: %s" % name)
    factor = float(factor)
    if not math.isfinite(factor) or factor < 0.1 or factor > 5.0:
        raise ValueError("interpolator factor must be between 0.1 and 5.0")
    return profiles[normalized], factor


def slide(x, y, x1, y1, dur=300, interpolator=None, control_points=None):
    """Run one atomic straight or Bezier slide on the gantry.

    dur is the requested XY gesture time (50..5000 ms). interpolator accepts
    a profile name, ``("accelerate", factor)``, or a supported Android object.
    control_points uses the same format as android.action.slide:
    [c1x, c1y, c2x, c2y, ...], or an integer number of random point groups.
    """
    x, y, x1, y1 = map(float, (x, y, x1, y1))
    easing, easing_factor = _resolve_interpolator(interpolator)
    if type(control_points) is int:
        control_points = _random_control_points(x, y, x1, y1, control_points)
    elif control_points is None:
        control_points = []
    else:
        control_points = [float(value) for value in control_points]
    if len(control_points) % 2:
        raise ValueError("control_points must contain x,y pairs")
    if len(control_points) > 16:
        raise ValueError("control_points supports at most 8 point groups")
    with _motion_gate:
        return _request("slide", x=x, y=y, x1=x1, y1=y1, duration=int(dur),
                        easing=easing, factor=easing_factor, points=control_points)


__all__ = [
    "connect", "statue", "status", "acquire_lock", "release_lock", "lock",
    "move", "down", "up", "click", "double_click", "slide",
]
