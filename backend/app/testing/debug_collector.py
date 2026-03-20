from __future__ import annotations

from datetime import datetime

from backend.app.models.schemas import DebugInfo


class DebugCollector:
    def __init__(self) -> None:
        self.started_at = datetime.utcnow()
        self.steps: list[str] = []
        self.console: list[str] = []
        self.page_errors: list[str] = []
        self.network_failures: list[str] = []
        self.stdout: str | None = None
        self.stderr: str | None = None
        self.artifact_paths: list[str] = []

    def add_step(self, message: str) -> None:
        self.steps.append(message)

    def add_console(self, messages: list[str]) -> None:
        self.console.extend(messages)

    def add_page_errors(self, messages: list[str]) -> None:
        self.page_errors.extend(messages)

    def add_network_failures(self, messages: list[str]) -> None:
        self.network_failures.extend(messages)

    def add_artifacts(self, paths: list[str]) -> None:
        self.artifact_paths.extend(paths)

    def finalize(self) -> DebugInfo:
        finished_at = datetime.utcnow()
        duration_ms = int((finished_at - self.started_at).total_seconds() * 1000)
        return DebugInfo(
            started_at=self.started_at,
            finished_at=finished_at,
            duration_ms=duration_ms,
            steps=self.steps,
            console=self.console,
            page_errors=self.page_errors,
            network_failures=self.network_failures,
            stdout=self.stdout,
            stderr=self.stderr,
            artifact_paths=self.artifact_paths,
        )
