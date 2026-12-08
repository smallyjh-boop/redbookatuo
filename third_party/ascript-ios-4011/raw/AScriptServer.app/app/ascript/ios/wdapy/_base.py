#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""Created on Tue Sep 14 2021 15:26:27 by codeskyblue
"""
import traceback
from http.client import HTTPConnection, HTTPSConnection
import logging
import typing

import json
from retry import retry
from urllib.parse import urlparse
from ._proto import *
from ._types import Recover, StatusInfo
from .exceptions import *

logger = logging.getLogger(__name__)


class HTTPResponseWrapper:
    def __init__(self, content: bytes, status_code: int):
        self.content = content
        self.status_code = status_code
        self._parsed = None

    def json(self):
        if self._parsed is None:
            self._parsed = json.loads(self.content)
        return self._parsed

    @property
    def text(self) -> str:
        return self.content.decode("utf-8")

    def getcode(self) -> int:
        return self.status_code


def http_create(url: str) -> typing.Union[HTTPConnection, HTTPSConnection]:
    u = urlparse(url)
    if u.scheme == "http":
        return HTTPConnection(u.netloc)
    elif u.scheme == "https":
        return HTTPSConnection(u.netloc)
    else:
        raise ValueError(f"unknown scheme: {u.scheme}")


_fb_dispatcher = None
_fb_dispatcher_kind = None  # 'node' | 'fb'


_node_dispatcher = None
_fb_full_dispatcher = None
_testflight_node_only = None


def _is_testflight_node_only() -> bool:
    global _testflight_node_only
    if _testflight_node_only is not None:
        return _testflight_node_only
    try:
        from rubicon.objc import ObjCClass
        info = ObjCClass("NSBundle").mainBundle.infoDictionary
        flag = info.objectForKey_("ASTestFlightNodeOnly")
        _testflight_node_only = bool(flag and flag.boolValue)
    except Exception:
        _testflight_node_only = False
    return _testflight_node_only

def _dispatch_in_process(verb: str, urlpath: str, payload: dict) -> typing.Tuple[bytes, int]:
    """经 Rubicon 直调进程内分发器,取代 HTTP。"""
    global _node_dispatcher, _fb_full_dispatcher
    from rubicon.objc import ObjCClass, api
    from rubicon.objc.runtime import autoreleasepool
    body = json.dumps(payload) if payload else ""

    # ★ 2026-06-24 修内存泄漏(实测 Selector.xml 每次漏 ~一棵树→1 小时 jetsam):
    #   handleVerb 返回的 NSDictionary{body:大XML} 是 autorelease 对象,但 Python/rubicon 调用线程
    #   没有会排空的 autorelease pool(非 Cocoa runloop 线程)→ 每次返回的 ObjC 对象(source ~94KB)
    #   永久卡在不排空的 pool 里累积。这里显式包一层 autoreleasepool,退出即 objc_autoreleasePoolPop 释放;
    #   返回值是纯 Python(py_from_ns 已深拷贝),不受 pool 排空影响。修所有端点,不止 source。
    with autoreleasepool():
        # ★ V34:每次都先试 node,因为它内部会按 wdaBootstrapFinished 自己决定是否处理或返 nil
        if _node_dispatcher is None:
            try:
                _node_dispatcher = ObjCClass("NodeDispatcher")
            except Exception:
                _node_dispatcher = False  # 标记不可用,避免反复 try
        if _node_dispatcher:
            try:
                res = _node_dispatcher.handleVerb_path_body_(verb, urlpath, body)
                if res is not None:
                    res = api.py_from_ns(res)
                    return res["body"].encode("utf-8"), res["status"]
            except Exception as e:
                if _is_testflight_node_only():
                    raise RequestError(f"local command layer failed: {e}")
                pass  # node 异常 → 走 FB

        if _is_testflight_node_only():
            diag = ""
            try:
                bridge = ObjCClass("PythonBridge")
                diag_obj = bridge.wdaDiagnosticReport()
                if diag_obj:
                    diag = str(diag_obj)
            except Exception:
                pass
            if diag:
                raise RequestError(
                    "local command layer not ready; diagnostic:\n" + diag
                )
            raise RequestError("local command layer not ready")

        # Fallback for legacy in-process command layer.
        if _fb_full_dispatcher is None:
            try:
                _fb_full_dispatcher = ObjCClass("FB" + "InProcess" + "Dispatcher")
            except Exception:
                _fb_full_dispatcher = False
        if not _fb_full_dispatcher:
            diag = ""
            try:
                bridge = ObjCClass("PythonBridge")
                diag_obj = bridge.wdaDiagnosticReport()
                if diag_obj:
                    diag = str(diag_obj)
            except Exception:
                pass
            if diag:
                raise RequestError(
                    "automation command layer not ready; diagnostic:\n" + diag
                )
            raise RequestError("local command layer unavailable")
        res = _fb_full_dispatcher.handleVerb_path_body_(verb, urlpath, body)
        if res is None:
            raise RequestError("in-process dispatch returned nil from FB")
        res = api.py_from_ns(res)
        return res["body"].encode("utf-8"), res["status"]


class BaseClient:
    def __init__(self, wda_url: str):
        self._wda_url = wda_url.rstrip("/") + "/"

        self._session_id: str = None
        self._recover: Recover = None
        self._conn: typing.Union[HTTPConnection, HTTPSConnection, None] = None

        self.__request_timeout = DEFAULT_HTTP_TIMEOUT

    @property
    def request_timeout(self) -> float:
        return self.__request_timeout

    @request_timeout.setter
    def request_timeout(self, timeout: float):
        self.__request_timeout = timeout

    def status(self) -> StatusInfo:
        data = self.request(GET, "/status")
        if data is None:
            return None
        return StatusInfo.value_of(data)

    def session(self,
                bundle_id: str = None,
                arguments: list = None,
                environment: dict = None) -> str:
        """ create session and return session id """
        capabilities = {}
        if bundle_id:
            always_match = {
                "bundleId": bundle_id,
                "arguments": arguments or [],
                "environment": environment or {},
                "shouldWaitForQuiescence": False,
            }
            capabilities['alwaysMatch'] = always_match
        payload = {
            "capabilities": capabilities,
            "desiredCapabilities": capabilities.get('alwaysMatch',
                                                    {}),  # 兼容旧版的wda
        }
        data = self.request(POST, "/session", payload)

        if data is None:
            return None

        # update cached session_id
        self._session_id = data['sessionId']
        return self._session_id

    def set_recover_handler(self, recover: Recover):
        self._recover = recover

    def _get_valid_session_id(self) -> str:
        if self._session_id:
            return self._session_id

        status = self.status()
        old_session_id = None
        if status:
            old_session_id = status.session_id
        if old_session_id:
            self._session_id = old_session_id
        else:
            self._session_id = self.session()
        return self._session_id

    def session_request(self, method: RequestMethod, urlpath: str, payload: dict = None) -> dict:
        """ request with session_id """
        session_id = self._get_valid_session_id()
        # print("session_id:",session_id)
        session_urlpath = f"/session/{session_id}/" + urlpath.lstrip("/")
        try:
            try:
                res = self.request(method, session_urlpath, payload)
                if res is None:
                    session_id = self._session_id = self.session()
                    session_urlpath = f"/session/{session_id}/" + urlpath.lstrip("/")
                    res = self.request(method, session_urlpath, payload)

                return res
            except WDASessionDoesNotExist:
                print("错误", WDASessionDoesNotExist)
                # In some condition, session_id exist in /status, but not working
                # The bellow code fix that case
                logger.info("session %r does not exist, generate new one", session_id)
                session_id = self._session_id = self.session()
                session_urlpath = f"/session/{session_id}/" + urlpath.lstrip("/")
                return self.request(method, session_urlpath, payload)
        except Exception as e:
            traceback.print_exc()
            print("Exception", e)
            logger.info("request: %s %s %s", method, urlpath, payload)
            return None

    def request(self, method: RequestMethod, urlpath: str, payload: dict = None) -> dict:
        """
        Raises:
            RequestError, WDASessionDoesNotExist
        """
        full_url = self._wda_url.rstrip("/") + "/" + urlpath.lstrip("/")
        payload_debug = payload or ""
        # logger.debug("$ %s", f"curl -X{method} --max-time {self.request_timeout:d} {full_url} -d {payload_debug!r}")

        try:
            resp = self._request_http(method, full_url, payload)
        except Exception as e:
            logger.info("request: %s %s %s %s", method, urlpath, payload, str(e))
            return None

        if resp is None:
            return None

        value = resp.json().get("value")
        if value and isinstance(value, dict) and value.get("error"):
            raise ApiError(resp.status_code, value["error"], value.get("message"))

        return resp.json()

    # @retry(RequestError, tries=2, delay=0.2, jitter=0.1, logger=logging)
    def _get_conn(self, url: str) -> typing.Union[HTTPConnection, HTTPSConnection]:
        """复用 HTTP 连接，断开时自动重建"""
        if self._conn is not None and self._conn.sock is not None:
            return self._conn
        self._conn = http_create(url)
        return self._conn

    def _request_http(self, method: RequestMethod, url: str, payload: dict, **kwargs) -> HTTPResponseWrapper:
        """
        Raises:
            RequestError, WDAFatalError
            WDASessionDoesNotExist
        """
        logger.info("request: %s %s %s", method, url, payload)
        try:
            u = urlparse(url)
            urlpath = url[len(u.scheme) + len(u.netloc) + 3:]
            content, status = _dispatch_in_process(method.value, urlpath, payload)
            resp = HTTPResponseWrapper(content, status)

            if status == 200:
                return resp
            elif "Session does not exist" in resp.text:
                logger.info("_request_http: %s %s %s %s", method, url, payload, resp.text)
                raise WDASessionDoesNotExist(resp.text)
            else:
                logger.info("_request_http: %s %s %s %s", method, url, payload, resp.text)
                raise RequestError(f"response code: {status}", resp.text)
        except Exception as err:
            if self._recover:
                if not self._recover.recover():
                    # print(WDAFatalError("recover failed"))
                    logger.info("_request_http: %s %s %s %s", method, url, payload, "ecover failed")
                    raise WDAFatalError("recover failed")
            logger.info("_request_http: %s %s %s %s", method, url, payload, str(err))
