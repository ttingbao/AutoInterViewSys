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
        task_id = uuid.uuid4().hex
        message_id = uuid.uuid4().hex
        print(f"[aliyun-asr] ws start task={task_id}", flush=True)

        async with ws_connect(
            upstream_url,
            extra_headers={"X-NLS-Token": token},
            ping_interval=20,
            ping_timeout=20,
            max_size=8 * 1024 * 1024,
        ) as upstream:
            start_payload = {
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
            }
            print(f"[aliyun-asr] send StartTranscription task={task_id} payload={start_payload}", flush=True)
            await upstream.send(
                json.dumps(
                    start_payload,
                    ensure_ascii=False,
                )
            )
            stop_sent = asyncio.Event()
            audio_chunks = 0
            audio_bytes = 0
            cumulative_text = ""
            started = asyncio.Event()
            pending_chunks: list[bytes] = []
            print(f"[aliyun-asr] waiting transcription started task={task_id}", flush=True)

            async def upstream_reader() -> None:
                nonlocal cumulative_text
                try:
                    async for raw in upstream:
                        try:
                            payload = json.loads(raw)
                            print(f"[aliyun-asr] recv task={task_id}: {payload}", flush=True)
                        except Exception:
                            print(f"[aliyun-asr] recv non-json task={task_id}", flush=True)
                            continue
                        header = payload.get("header", {})
                        name = str(header.get("name", ""))
                        data = payload.get("payload", {})
                        text = str(data.get("result", "") or "")
                        print(f"[aliyun-asr] event task={task_id} name={name} text_len={len(text)}", flush=True)

                        if name == "TranscriptionStarted":
                            started.set()
                            await client_ws.send_json({"type": "ready"})
                            print(f"[aliyun-asr] client ready task={task_id}", flush=True)
                            if pending_chunks:
                                print(
                                    f"[aliyun-asr] flush pending chunks task={task_id} count={len(pending_chunks)}",
                                    flush=True,
                                )
                                for buffered in pending_chunks:
                                    await upstream.send(buffered)
                                pending_chunks.clear()
                        elif name == "TranscriptionResultChanged":
                            merged = self._merge_cumulative_text(cumulative_text, text)
                            await client_ws.send_json({"type": "partial", "text": merged})
                        elif name == "SentenceEnd":
                            cumulative_text = self._merge_cumulative_text(cumulative_text, text)
                            await client_ws.send_json({"type": "partial", "text": cumulative_text})
                        elif name in {"TranscriptionCompleted", "TaskFailed"}:
                            if name == "TaskFailed":
                                detail = str(payload)
                                print(f"[aliyun-asr] task failed task={task_id} detail={detail}", flush=True)
                                await client_ws.send_json({"type": "error", "detail": detail})
                            else:
                                final_text = self._merge_cumulative_text(cumulative_text, text)
                                print(
                                    f"[aliyun-asr] task completed task={task_id} final_text_len={len(final_text)}",
                                    flush=True,
                                )
                                await client_ws.send_json({"type": "final", "text": final_text})
                            break
                except Exception as exc:
                    print(f"[aliyun-asr] upstream exception task={task_id}: {exc}", flush=True)
                    await client_ws.send_json({"type": "error", "detail": f"上游连接异常: {exc}"})
                finally:
                    stop_sent.set()

            async def client_reader() -> None:
                nonlocal audio_chunks, audio_bytes
                try:
                    while True:
                        msg = await client_ws.receive()
                        chunk = msg.get("bytes")
                        text = msg.get("text")
                        if chunk is not None:
                            audio_chunks += 1
                            audio_bytes += len(chunk)
                            if audio_chunks % 50 == 0:
                                print(
                                    f"[aliyun-asr] audio streaming task={task_id} chunks={audio_chunks} bytes={audio_bytes}",
                                    flush=True,
                                )
                            if started.is_set():
                                await upstream.send(chunk)
                            else:
                                pending_chunks.append(chunk)
                            continue
                        if text:
                            try:
                                payload = json.loads(text)
                            except Exception:
                                continue
                            if payload.get("action") == "stop":
                                stop_payload = {
                                    "header": {
                                        "appkey": settings.aliyun_nls_appkey,
                                        "token": token,
                                        "message_id": str(uuid.uuid4().hex),
                                        "task_id": task_id,
                                        "namespace": "SpeechTranscriber",
                                        "name": "StopTranscription",
                                    },
                                    "payload": {},
                                }
                                print(
                                    f"[aliyun-asr] send StopTranscription task={task_id} chunks={audio_chunks} bytes={audio_bytes}",
                                    flush=True,
                                )
                                await upstream.send(
                                    json.dumps(
                                        stop_payload,
                                        ensure_ascii=False,
                                    )
                                )
                                break
                except Exception as exc:
                    print(f"[aliyun-asr] client_reader exception task={task_id}: {exc}", flush=True)

            reader_task = asyncio.create_task(upstream_reader())
            writer_task = asyncio.create_task(client_reader())

            await writer_task
            try:
                await asyncio.wait_for(stop_sent.wait(), timeout=8)
            except asyncio.TimeoutError:
                print(f"[aliyun-asr] wait final timeout task={task_id}", flush=True)
                await client_ws.send_json({"type": "error", "detail": "停止后等待最终结果超时"})
            finally:
                reader_task.cancel()
                print(
                    f"[aliyun-asr] ws close task={task_id} chunks={audio_chunks} bytes={audio_bytes}",
                    flush=True,
                )

    @staticmethod
    def _merge_cumulative_text(cumulative_text: str, new_text: str) -> str:
        left = cumulative_text.strip()
        right = (new_text or "").strip()
        if not right:
            return left
        if not left:
            return right
        if right.startswith(left):
            return right
        if left.endswith(right):
            return left
        return f"{left}{right}"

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
