import json, asyncio
import os
import sys
import time
from typing import Any, Dict, Callable
import warnings
warnings.filterwarnings("ignore")
import traceback

class Protocol:
    """Serialize/deserialize and validate protocol messages."""
    @staticmethod
    def encode(msg: Dict[str, Any]) -> str:
        return json.dumps(msg)

    @staticmethod
    def decode(line: str) -> Dict[str, Any]:
        return json.loads(line)

def take_standard_streams():
    """
    Returns private copies of the standard input and output, for the messages with the editor. What is printed from now on, by
    this process or by the ones that it starts, goes to the standard error, and they can not read the messages.
    """
    protocol_input = os.fdopen(os.dup(0), "r", encoding="utf-8")
    protocol_output = os.fdopen(os.dup(1), "w", encoding="utf-8")
    sys.stdout.flush()
    os.dup2(2, 1)
    null_input = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null_input, 0)
    os.close(null_input)
    # The editor reads UTF-8, that is not the default encoding in Windows. Without line_buffering, what is printed would not
    # be seen until there is a lot of it
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    sys.stderr.reconfigure(encoding="utf-8")
    return protocol_input, protocol_output

class RPCServer:
    def __init__(self, before_request: Callable[(), None] | None = None):
        self._handlers: Dict[str, Callable] = {}
        self._tasks: Dict[int, asyncio.Task] = {}
        self._next_id = 1
        self._heartbeat_interval = 10
        self.before_request = before_request
        self._input = sys.stdin
        self._output = sys.stdout

    def register_method(self, name: str, func: Callable):
        """Decorate or register a method name → coroutine."""
        self._handlers[name] = func

    async def _read_loop(self):
        loop = asyncio.get_event_loop()
        while True:
            line = await loop.run_in_executor(None, self._input.readline)
            if not line:
                break
            msg = Protocol.decode(line.strip())
            await self._dispatch(msg)

    async def _dispatch(self, msg: Dict[str, Any]):
        typ = msg.get("type")
        if typ == "request":
            await self._handle_request(msg)
        elif typ == "cancel":
            self._handle_cancel(msg["id"])
        elif typ == "heartbeat" and msg.get("subtype") == "ping":
            self._send({"type":"heartbeat","subtype":"pong","timestamp":msg["timestamp"]})
        # … handle other message types …

    async def _handle_request(self, msg):
        req_id = msg["id"]
        try:
            if self.before_request != None:
                self.before_request()
        except Exception as e:
            # on any other error, send an error response
            self._send({"type": "error", "id": req_id, "error": traceback.format_exc()})
            return

        method = msg["method"]
        params = msg.get("params", {})
        coro = self._handlers[method](**params)

        # wrap in a Task so we can cancel
        task = asyncio.create_task(self._run_and_respond(req_id, coro))
        self._tasks[req_id] = task

    async def _run_and_respond(self, req_id: int, coro):
        try:
            result = await coro
            # send final success response
            self._send({"type": "response", "id": req_id, "result": result})
        except asyncio.CancelledError:
            # on cancellation, send a cancelled result
            self._send({"type": "response", "id": req_id, "result": {"status": "cancelled"}})
        except (Exception, SystemExit):
            # on any other error, send an error response. The scripts of the user can call sys.exit()
            self._send({"type": "error", "id": req_id, "error": traceback.format_exc()})
        finally:
            self._tasks.pop(req_id, None)

    def _handle_cancel(self, req_id: int):
        task = self._tasks.get(req_id)
        if task and not task.done():
            task.cancel()

    def _send(self, msg: Dict[str, Any]):
        self._output.write(Protocol.encode(msg) + "\n")
        self._output.flush()

    def warn(self, message: str):
        """Shows a warning in the log of the editor."""
        self._send({"type": "log", "message": message})

    async def start(self):
        self._input, self._output = take_standard_streams()
        # start heartbeat pings
        asyncio.create_task(self._heartbeat())
        # start reading incoming
        await self._read_loop()

    async def _heartbeat(self):
        while True:
            await asyncio.sleep(self._heartbeat_interval)
            self._send({
                "type": "heartbeat",
                "subtype": "ping",
                "timestamp": int(time.time())
            })
    
    def send_notification(self, event: str, data: dict):
        """
        Send a notification message to the frontend.
        """
        self._send({
            "type": "notification",
            "event": event,
            "data": data
        })
