"""Loopback-only, zero-runtime-dependency FuckPilot protocol client."""

import json
import math
import re
import socket
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
import weakref
from typing import Any, Callable, Dict, Mapping, Optional, Sequence

ADAPTER_PROTOCOL = "fuckpilot.adapter.v1"
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
_ADAPTER_ID = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
_MAX_RESPONSE_BYTES = 2 * 1024 * 1024


class FuckPilotError(Exception):
    """A structured daemon, transport, validation, or protocol error."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "sdk_error",
        status: int = 0,
        details: Optional[Mapping[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.details = dict(details) if details is not None else None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        return None


def _base_url(value: str) -> str:
    try:
        parsed = urllib.parse.urlsplit(str(value))
        _ = parsed.port
    except ValueError as exc:
        raise FuckPilotError("base_url must be a valid URL", code="invalid_base_url") from exc
    if parsed.scheme != "http" or parsed.hostname not in _LOOPBACK_HOSTS:
        raise FuckPilotError(
            "The v1 SDK only connects to a loopback FuckPilot daemon over HTTP",
            code="invalid_base_url",
        )
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise FuckPilotError(
            "base_url must not contain credentials, a query, or a fragment",
            code="invalid_base_url",
        )
    path = parsed.path.rstrip("/")
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, path, "", ""))


def _json_response(response: Any, status: int) -> Dict[str, Any]:
    raw = response.read(_MAX_RESPONSE_BYTES + 1)
    if len(raw) > _MAX_RESPONSE_BYTES:
        raise FuckPilotError("The daemon response exceeded 2 MiB", code="response_too_large", status=status)
    if not raw:
        return {}
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise FuckPilotError("The daemon returned a non-JSON response", code="invalid_response", status=status) from exc
    if not isinstance(data, dict):
        raise FuckPilotError("The daemon returned a non-object JSON response", code="invalid_response", status=status)
    return data


class FeedbackLoop:
    """Background feedback-loop handle. stop() only stops polling, not the daemon session."""

    def __init__(self, stop_event: threading.Event) -> None:
        self._stop_event = stop_event
        self._thread: Optional[threading.Thread] = None
        self.outcome: Optional[Dict[str, Any]] = None
        self.error: Optional[BaseException] = None

    def _start(self, target: Callable[[], Dict[str, Any]]) -> "FeedbackLoop":
        def runner() -> None:
            try:
                self.outcome = target()
            except BaseException as exc:  # Retained and re-raised by join().
                self.error = exc

        self._thread = threading.Thread(target=runner, name="fuckpilot-feedback", daemon=True)
        self._thread.start()
        return self

    @property
    def done(self) -> bool:
        return self._thread is not None and not self._thread.is_alive()

    def stop(self) -> None:
        self._stop_event.set()

    def join(self, timeout: Optional[float] = None) -> Optional[Dict[str, Any]]:
        if self._thread is not None:
            self._thread.join(timeout)
        if self.done and self.error is not None:
            raise self.error
        return self.outcome


class FuckPilotClient:
    """Synchronous protocol client with an optional background automatic feedback loop."""

    __slots__ = ("_base_url", "adapter", "session_id", "agent_name", "timeout", "__token", "_opener", "_loops")

    def __init__(
        self,
        *,
        token: str,
        base_url: str = "http://127.0.0.1:2333",
        adapter: Optional[str] = None,
        session_id: Optional[str] = None,
        agent_name: Optional[str] = None,
        timeout: float = 30.0,
        opener: Optional[Any] = None,
    ) -> None:
        if not isinstance(token, str) or not token.strip():
            raise FuckPilotError("A local daemon token is required", code="token_required")
        try:
            timeout_value = float(timeout)
        except (TypeError, ValueError) as exc:
            raise FuckPilotError("timeout must be a positive number", code="invalid_timeout") from exc
        if not math.isfinite(timeout_value) or timeout_value <= 0:
            raise FuckPilotError("timeout must be a positive number", code="invalid_timeout")
        self._base_url = _base_url(base_url)
        self._loops: weakref.WeakSet[FeedbackLoop] = weakref.WeakSet()
        self.__token = token
        self.adapter = adapter
        self.session_id = session_id
        self.agent_name = agent_name
        self.timeout = timeout_value
        self._opener = opener or urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())

    @property
    def base_url(self) -> str:
        return self._base_url

    def __enter__(self) -> "FuckPilotClient":
        return self

    def __exit__(self, exc_type: Any, exc: Any, traceback: Any) -> None:
        """Stop local pollers without changing the daemon's session state."""
        loops = list(self._loops)
        for loop in loops:
            loop.stop()
        for loop in loops:
            if loop._thread is not None and loop._thread is not threading.current_thread():
                loop._thread.join(self.timeout)

    def __repr__(self) -> str:
        return "FuckPilotClient(base_url={!r}, adapter={!r}, session_id={!r})".format(
            self.base_url, self.adapter, self.session_id
        )

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Mapping[str, Any]] = None,
        *,
        timeout: Optional[float] = None,
    ) -> Dict[str, Any]:
        raw = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = urllib.request.Request(
            self.base_url + path,
            data=raw,
            method=method,
            headers={
                "Accept": "application/json",
                "Content-Type": "application/json",
                "x-fuckpilot-token": self.__token,
            },
        )
        timeout_value = self.timeout if timeout is None else float(timeout)
        try:
            with self._opener.open(request, timeout=timeout_value) as response:
                data = _json_response(response, int(getattr(response, "status", 200)))
                if data.get("schema") != ADAPTER_PROTOCOL or data.get("ok") is not True:
                    raise FuckPilotError("Unexpected daemon response", code="invalid_response")
                return data
        except urllib.error.HTTPError as exc:
            try:
                data = _json_response(exc, exc.code)
            except FuckPilotError:
                data = {}
            raise FuckPilotError(
                str(data.get("error") or "FuckPilot daemon returned HTTP {}".format(exc.code)),
                code=str(data.get("code") or "http_error"),
                status=exc.code,
                details=data,
            ) from None
        except (socket.timeout, TimeoutError) as exc:
            raise FuckPilotError(
                "The daemon did not respond within {} seconds".format(timeout_value),
                code="timeout",
            ) from exc
        except urllib.error.URLError as exc:
            if isinstance(exc.reason, (socket.timeout, TimeoutError)):
                raise FuckPilotError(
                    "The daemon did not respond within {} seconds".format(timeout_value),
                    code="timeout",
                ) from exc
            raise FuckPilotError(
                "Cannot reach the FuckPilot daemon: {}".format(exc.reason),
                code="network_error",
            ) from exc

    def _session(
        self,
        *,
        adapter: Optional[str] = None,
        session_id: Optional[str] = None,
        envelope: Optional[Mapping[str, Any]] = None,
    ) -> Dict[str, str]:
        data = envelope or {}
        adapter_value = adapter if adapter is not None else data.get("adapter", self.adapter)
        session_value = session_id if session_id is not None else data.get("sessionId", self.session_id)
        if not isinstance(adapter_value, str) or not _ADAPTER_ID.fullmatch(adapter_value):
            raise FuckPilotError("A valid adapter ID is required", code="invalid_adapter")
        if not isinstance(session_value, str) or not session_value.strip() or len(session_value) > 120:
            raise FuckPilotError("A valid session_id is required", code="invalid_session")
        return {"schema": ADAPTER_PROTOCOL, "adapter": adapter_value, "sessionId": session_value}

    def protocol(self) -> Dict[str, Any]:
        return self._request("GET", "/api/v1/protocol")

    def submit_turn(
        self,
        envelope: Optional[Mapping[str, Any]] = None,
        *,
        adapter: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        body = dict(envelope or {})
        if body.get("schema", ADAPTER_PROTOCOL) != ADAPTER_PROTOCOL:
            raise FuckPilotError("Unsupported protocol version", code="unsupported_protocol_version")
        body.update(self._session(adapter=adapter, session_id=session_id, envelope=body))
        body["turnId"] = body.get("turnId") or str(uuid.uuid4())
        body["delivery"] = body.get("delivery") or "queue"
        if self.agent_name is not None and "agentName" not in body:
            body["agentName"] = self.agent_name
        return self._request("POST", "/api/v1/turns", body)

    def poll_feedback(self, *, adapter: Optional[str] = None, session_id: Optional[str] = None) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/feedback/poll", self._session(adapter=adapter, session_id=session_id))

    def acknowledge(
        self,
        feedback_ids: Sequence[str],
        *,
        delivered: bool = True,
        via: str = "python-sdk",
        error: str = "",
        adapter: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        body: Dict[str, Any] = self._session(adapter=adapter, session_id=session_id)
        body.update({"feedbackIds": list(feedback_ids), "delivered": delivered, "via": via, "error": error})
        return self._request("POST", "/api/v1/feedback/ack", body)

    def get_session_status(self, *, adapter: Optional[str] = None, session_id: Optional[str] = None) -> Dict[str, Any]:
        query = urllib.parse.urlencode(self._session(adapter=adapter, session_id=session_id))
        return self._request("GET", "/api/v1/session?" + query)

    def stop_session(self, *, adapter: Optional[str] = None, session_id: Optional[str] = None) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/session/stop", self._session(adapter=adapter, session_id=session_id))

    def resume_session(self, *, adapter: Optional[str] = None, session_id: Optional[str] = None) -> Dict[str, Any]:
        return self._request("POST", "/api/v1/session/resume", self._session(adapter=adapter, session_id=session_id))

    def run_feedback_loop(
        self,
        deliver: Callable[[str, Mapping[str, Any]], bool],
        *,
        stop_event: Optional[threading.Event] = None,
        poll_interval: float = 1.0,
        via: str = "python-sdk",
        on_error: Optional[Callable[[BaseException, Mapping[str, Any]], Any]] = None,
        adapter: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Deliver queued feedback as user-role host input and ACK only after callback success."""
        if not callable(deliver):
            raise FuckPilotError("run_feedback_loop requires a deliver callback", code="deliver_required")
        identity = self._session(adapter=adapter, session_id=session_id)
        interval = min(60.0, max(0.05, float(poll_interval)))
        stopped = stop_event or threading.Event()
        delivered_count = 0
        failures = 0
        awaiting_ack = None
        while not stopped.is_set():
            result = self.poll_feedback(adapter=identity["adapter"], session_id=identity["sessionId"])
            if result.get("stopped"):
                return {"reason": "session_stopped", "delivered": delivered_count}
            items = result.get("items") or []
            if items:
                # The host can stop the session inside deliver(). Discard stale batches.
                item = items[0]
                if stopped.is_set():
                    break
                try:
                    if awaiting_ack != item["id"]:
                        if deliver(str(item["text"]), item) is not True:
                            if self.get_session_status(adapter=identity["adapter"], session_id=identity["sessionId"]).get("stopped"):
                                return {"reason": "session_stopped", "delivered": delivered_count}
                            raise FuckPilotError("Host did not confirm delivery", code="delivery_unconfirmed")
                        awaiting_ack = item["id"]
                    ack = self.acknowledge(
                        [str(item["id"])],
                        delivered=True,
                        via=via,
                        adapter=identity["adapter"],
                        session_id=identity["sessionId"],
                    )
                    if item["id"] not in ack.get("acknowledged", []):
                        if self.get_session_status(adapter=identity["adapter"], session_id=identity["sessionId"]).get("stopped"):
                            return {"reason": "session_stopped", "delivered": delivered_count}
                        raise FuckPilotError("Feedback acknowledgement missing", code="ack_missing")
                    awaiting_ack = None
                    failures = 0
                    delivered_count += 1
                    if len(items) > 1:
                        continue
                except Exception as exc:
                    if stopped.is_set():
                        return {"reason": "aborted", "delivered": delivered_count}
                    if on_error is None:
                        raise
                    on_error(exc, item)
                    failures += 1
                    if getattr(exc, "code", None) in ("delivery_unconfirmed", "ack_missing") or failures >= 3:
                        return {"reason": "delivery_paused", "delivered": delivered_count}
            stopped.wait(interval)
        return {"reason": "aborted", "delivered": delivered_count}

    def start_feedback_loop(
        self,
        deliver: Callable[[str, Mapping[str, Any]], bool],
        **options: Any,
    ) -> FeedbackLoop:
        """Start run_feedback_loop in a daemon thread and return a stoppable handle."""
        stop_event = options.pop("stop_event", None) or threading.Event()
        identity = self._session(adapter=options.get("adapter"), session_id=options.get("session_id"))
        options.update(adapter=identity["adapter"], session_id=identity["sessionId"])
        handle = FeedbackLoop(stop_event)
        self._loops.add(handle)
        return handle._start(lambda: self.run_feedback_loop(deliver, stop_event=stop_event, **options))


def create_client(**options: Any) -> FuckPilotClient:
    return FuckPilotClient(**options)
