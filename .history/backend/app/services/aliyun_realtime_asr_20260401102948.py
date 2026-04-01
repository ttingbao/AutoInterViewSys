from __future__ import annotations

import asyncio
import json
import uuid
from dataclasses import dataclass
from urllib.parse import quote_plus

from aliyunsdkcore.client import AcsClient
from aliyunsdkcore.request import CommonRequest
from fastapi import WebSocket
from websockets.client import connect as ws_connect

from backend.app.core.config import get_settings


@dataclass
class AliyunNlsEvent:
    type: str
    text: str = ""
    detail: str = ""


class AliyunRealtimeAsrService:
    def __init__(self) -> None:
        self._settings = get_settings()
        self._token_cache: tuple[str, int] | None = None

    async def run_proxy(self, client_ws: WebSocket) -> None:
        settings = self._settings
        if not settings.aliyun_access_key_id or not settings.aliyun_access_key_secret or not settings.aliyun_nls_appkey:
            await client_ws.send_json({"type": "error", "detail": "阿里云ASR配置不完整，请检查 .env"})
            return

        token = self._get_token()
        # Aliyun NLS requires token authentication at WebSocket handshake stage.
        upstream_url = f"wss://{settings.aliyun_nls_gateway_host}/ws/v1?token={quote_plus(token)}"
        task_id = str(uuid.uuid4())
        message_id = str(uuid.uuid4().hex)

        async with ws_connect(
            upstream_url,
            extra_headers={"X-NLS-Token": token},
            ping_interval=20,
            ping_timeout=20,
            max_size=8 * 1024 * 1024,
        ) as upstream:
            await upstream.send(
                json.dumps(
                    {
                        "header": {
                            "appkey": settings.aliyun_nls_appkey,
                            "token": token,
                            "message_id": message_id,
                            "task_id": task_id,
                            "namespace": "SpeechTranscriber",
                            "name": "StartTranscription",
                        },
                        "payload": {
                            "format": "pcm",
                            "sample_rate": 16000,
                            "enable_intermediate_result": True,
                            "enable_punctuation_prediction": settings.aliyun_nls_enable_punctuation,
                            "enable_inverse_text_normalization": settings.aliyun_nls_enable_itn,
                        },
                    },
                    ensure_ascii=False,
                )
            )
            await client_ws.send_json({"type": "ready"})

            stop_sent = asyncio.Event()

            async def upstream_reader() -> None:
                try:
                    async for raw in upstream:
                        try:
                            payload = json.loads(raw)
                            print(f"[aliyun-asr] recv: {payload}", flush=True)
                        except Exception:
                            continue
                        header = payload.get("header", {})
                        name = str(header.get("name", ""))
                        data = payload.get("payload", {})
                        text = str(data.get("result", "") or "")

                        if name == "TranscriptionResultChanged":
                            await client_ws.send_json({"type": "partial", "text": text})
                        elif name == "SentenceEnd":
                            await client_ws.send_json({"type": "partial", "text": text})
                        elif name in {"TranscriptionCompleted", "TaskFailed"}:
                            if name == "TaskFailed":
                                await client_ws.send_json({"type": "error", "detail": str(payload)})
                            await client_ws.send_json({"type": "final", "text": text})
                            break
                except Exception as exc:
                    await client_ws.send_json({"type": "error", "detail": f"上游连接异常: {exc}"})
                finally:
                    stop_sent.set()

            async def client_reader() -> None:
                try:
                    while True:
                        msg = await client_ws.receive()
                        chunk = msg.get("bytes")
                        text = msg.get("text")
                        if chunk is not None:
                            await upstream.send(chunk)
                            continue
                        if text:
                            try:
                                payload = json.loads(text)
                            except Exception:
                                continue
                            if payload.get("action") == "stop":
                                await upstream.send(
                                    json.dumps(
                                        {
                                            "header": {
                                                "appkey": settings.aliyun_nls_appkey,
                                                "token": token,
                                                "message_id": str(uuid.uuid4().hex),
                                                "task_id": task_id,
                                                "namespace": "SpeechTranscriber",
                                                "name": "StopTranscription",
                                            },
                                            "payload": {},
                                        },
                                        ensure_ascii=False,
                                    )
                                )
                                break
                except Exception:
                    pass

            reader_task = asyncio.create_task(upstream_reader())
            writer_task = asyncio.create_task(client_reader())

            await writer_task
            try:
                await asyncio.wait_for(stop_sent.wait(), timeout=8)
            except asyncio.TimeoutError:
                await client_ws.send_json({"type": "error", "detail": "停止后等待最终结果超时"})
            finally:
                reader_task.cancel()

    def _get_token(self) -> str:
        client = AcsClient(
            self._settings.aliyun_access_key_id,
            self._settings.aliyun_access_key_secret,
            self._settings.aliyun_nls_region,
        )
        request = CommonRequest()
        request.set_method("POST")
        request.set_domain(f"nls-meta.{self._settings.aliyun_nls_region}.aliyuncs.com")
        request.set_version("2019-02-28")
        request.set_action_name("CreateToken")
        response = client.do_action_with_exception(request)
        payload = json.loads(response)
        token = payload.get("Token", {}).get("Id", "")
        if not token:
            raise RuntimeError(f"获取阿里云Token失败: {payload}")
        print(f"[aliyun-asr] token acquired, expire={payload.get('Token', {}).get('ExpireTime')}", flush=True)
        return str(token)


aliyun_realtime_asr_service = AliyunRealtimeAsrService()
