"""Sinov uchun soxta serverlar: Claude Messages API (SSE oqimi) va Telegram Bot API (o'z server rejimi)."""
from __future__ import annotations

import asyncio
import json
import shutil
from pathlib import Path

from aiohttp import web


class FakeClaude:
    """Ssenariy bo'yicha javob beradi: N-chi assistent navbati = scenario[N]. So'rov tuzilishini ham tekshiradi."""

    def __init__(self, scenario: list[list[dict]]):
        self.scenario = scenario
        self.requests: list[dict] = []
        self.errors: list[str] = []
        self.reject_once: str | None = None  # masalan "fallbacks" — bir marta 400 qaytaradi
        self.alt: tuple[str, list[list[dict]]] | None = None  # (birinchi xabardagi belgi, boshqa ssenariy)

    def _check(self, body: dict) -> None:
        msgs = body.get("messages", [])
        if not isinstance(body.get("system"), list) or len(body["system"]) != 2:
            self.errors.append("system 2 blokdan iborat bo'lishi kerak")
        if body["system"][0].get("cache_control", {}).get("type") != "ephemeral":
            self.errors.append("birinchi system blokda cache_control yo'q")
        if not msgs or msgs[0]["role"] != "user":
            self.errors.append("birinchi xabar user emas")
        pending: set[str] = set()
        for i, m in enumerate(msgs):
            if i and m["role"] == msgs[i - 1]["role"]:
                self.errors.append(f"ketma-ket bir xil rol: {i}")
            blocks = m["content"] if isinstance(m["content"], list) else []
            if m["role"] == "assistant":
                if pending:
                    self.errors.append(f"javobsiz tool_use: {pending}")
                pending = {b["id"] for b in blocks if b.get("type") == "tool_use"}
                for b in blocks:
                    if b.get("type") == "thinking" and not b.get("signature"):
                        self.errors.append("thinking bloki imzosiz qaytdi")
            else:
                got = {b["tool_use_id"] for b in blocks if b.get("type") == "tool_result"}
                if got != pending:
                    self.errors.append(f"tool_result mos emas: kutilgan {pending}, kelgan {got}")
                pending = set()
        names = [t.get("name") for t in body.get("tools", [])]
        for need in ("bash", "str_replace_based_edit_tool", "view_images", "deliver"):
            if need not in names:
                self.errors.append(f"asbob yo'q: {need}")

    async def handle(self, req: web.Request) -> web.StreamResponse:
        body = await req.json()
        self.requests.append(body)
        if self.reject_once and self.reject_once in body:
            which, self.reject_once = self.reject_once, None
            return web.json_response({"type": "error", "error": {"type": "invalid_request_error", "message": f"{which}: Extra inputs are not permitted"}}, status=400)
        self._check(body)
        n = sum(1 for m in body["messages"] if m["role"] == "assistant")
        scenario = self.scenario
        if self.alt and self.alt[0] in json.dumps(body["messages"][0], ensure_ascii=False):
            scenario = self.alt[1]
        blocks = scenario[n] if n < len(scenario) else [{"type": "text", "text": "(ssenariy tugadi)"}]
        resp = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await resp.prepare(req)

        async def ev(name: str, data: dict) -> None:
            await resp.write(f"event: {name}\ndata: {json.dumps(data)}\n\n".encode())

        await ev("message_start", {"type": "message_start", "message": {
            "id": f"msg_{len(self.requests)}", "type": "message", "role": "assistant", "model": body["model"], "content": [],
            "stop_reason": None, "stop_sequence": None,
            "usage": {"input_tokens": 1200, "output_tokens": 1, "cache_read_input_tokens": 30000, "cache_creation_input_tokens": 0}}})
        for i, b in enumerate(blocks):
            if b["type"] == "text":
                await ev("content_block_start", {"type": "content_block_start", "index": i, "content_block": {"type": "text", "text": ""}})
                await ev("content_block_delta", {"type": "content_block_delta", "index": i, "delta": {"type": "text_delta", "text": b["text"]}})
            elif b["type"] == "thinking":
                await ev("content_block_start", {"type": "content_block_start", "index": i, "content_block": {"type": "thinking", "thinking": "", "signature": ""}})
                await ev("content_block_delta", {"type": "content_block_delta", "index": i, "delta": {"type": "signature_delta", "signature": "imzo-123"}})
            else:
                await ev("content_block_start", {"type": "content_block_start", "index": i,
                                                 "content_block": {"type": "tool_use", "id": f"toolu_{len(self.requests)}_{i}", "name": b["name"], "input": {}}})
                raw = json.dumps(b["input"], ensure_ascii=False)
                half = len(raw) // 2
                for part in (raw[:half], raw[half:]):
                    await ev("content_block_delta", {"type": "content_block_delta", "index": i, "delta": {"type": "input_json_delta", "partial_json": part}})
            await ev("content_block_stop", {"type": "content_block_stop", "index": i})
        stop = "tool_use" if any(b["type"] == "tool_use" for b in blocks) else "end_turn"
        await ev("message_delta", {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 300}})
        await ev("message_stop", {"type": "message_stop"})
        await resp.write_eof()
        return resp

    def app(self) -> web.Application:
        app = web.Application()
        app.router.add_post("/v1/messages", self.handle)
        return app


class FakeTelegram:
    """Bot API'ning kerakli qismi. getFile mutlaq yo'l qaytaradi (o'z server rejimidagidek)."""

    def __init__(self, root: Path):
        self.root = root
        self.updates: asyncio.Queue[dict] = asyncio.Queue()
        self.sent: list[dict] = []       # sendMessage / editMessageText
        self.files_out: list[dict] = []  # bot yuborgan fayllar
        self.files_in: dict[str, Path] = {}
        self._uid = 100
        self._mid = 500

    # --- sinov tomoni
    def push_text(self, chat: int, text: str) -> None:
        self._uid += 1
        self._mid += 1
        self.updates.put_nowait({"update_id": self._uid, "message": {"message_id": self._mid, "chat": {"id": chat, "type": "private"}, "from": {"id": chat}, "text": text}})

    def push_file(self, chat: int, path: Path, kind: str = "document", caption: str | None = None) -> None:
        self._uid += 1
        self._mid += 1
        fid = f"file{self._uid}"
        self.files_in[fid] = path
        msg = {"message_id": self._mid, "chat": {"id": chat, "type": "private"}, "from": {"id": chat},
               kind: {"file_id": fid, "file_name": path.name, "file_size": path.stat().st_size}}
        if caption:
            msg["caption"] = caption
        self.updates.put_nowait({"update_id": self._uid, "message": msg})

    def push_callback(self, chat: int, data: str) -> None:
        self._uid += 1
        self.updates.put_nowait({"update_id": self._uid, "callback_query": {"id": str(self._uid), "from": {"id": chat}, "data": data,
                                                                               "message": {"message_id": 1, "chat": {"id": chat, "type": "private"}}}})

    def texts(self) -> list[str]:
        return [m["text"] for m in self.sent]

    # --- server tomoni
    async def handle(self, req: web.Request) -> web.Response:
        method = req.match_info["method"]
        if req.content_type.startswith("multipart/"):
            reader = await req.multipart()
            fields: dict = {}
            saved = None
            async for part in reader:
                if part.filename:
                    saved = self.root / "yuborilgan" / part.filename
                    saved.parent.mkdir(parents=True, exist_ok=True)
                    with open(saved, "wb") as fh:
                        while chunk := await part.read_chunk(1 << 20):
                            fh.write(chunk)
                else:
                    fields[part.name] = (await part.read()).decode()
            self.files_out.append({"method": method, "path": saved, **fields})
            self._mid += 1
            return web.json_response({"ok": True, "result": {"message_id": self._mid}})
        p = await req.json() if req.can_read_body else {}
        if method == "getUpdates":
            out = []
            try:
                out.append(await asyncio.wait_for(self.updates.get(), timeout=0.4))
                while not self.updates.empty():
                    out.append(self.updates.get_nowait())
            except asyncio.TimeoutError:
                pass
            return web.json_response({"ok": True, "result": out})
        if method == "getMe":
            return web.json_response({"ok": True, "result": {"id": 1, "username": "montajor_test_bot"}})
        if method == "getFile":
            src = self.files_in[p["file_id"]]
            local = self.root / "tgapi" / src.name
            local.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, local)
            return web.json_response({"ok": True, "result": {"file_id": p["file_id"], "file_path": str(local.resolve())}})
        if method in ("sendMessage", "editMessageText"):
            self._mid += 1
            self.sent.append({"method": method, **p})
            return web.json_response({"ok": True, "result": {"message_id": self._mid}})
        return web.json_response({"ok": True, "result": True})

    def app(self) -> web.Application:
        app = web.Application(client_max_size=4 * 1024**3)
        app.router.add_route("*", "/bot{token}/{method}", self.handle)
        return app


async def serve(app: web.Application) -> tuple[web.AppRunner, str]:
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]
    return runner, f"http://127.0.0.1:{port}"
