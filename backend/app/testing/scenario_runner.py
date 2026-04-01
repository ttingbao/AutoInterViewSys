from __future__ import annotations

import json
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile

from backend.app.core.config import get_settings
from backend.app.models.schemas import CandidateProfile, RunE2EFlowRequest, RunResult
from backend.app.testing.debug_collector import DebugCollector


class ScenarioRunner:
    def __init__(self) -> None:
        self.settings = get_settings()
        self.repo_root = Path(__file__).resolve().parents[3]
        self.script_path = self.repo_root / "scripts" / "run-e2e-flow.mjs"

    def run(self, request: RunE2EFlowRequest) -> RunResult:
        collector = DebugCollector()
        collector.add_step("FastAPI received a run_e2e_flow request.")

        payload = {
            "frontend_url": request.frontend_url or self.settings.frontend_url,
            "candidate": (
                request.candidate.model_dump()
                if request.candidate
                else CandidateProfile(
                    username="e2e_user_2026",
                    name="Test Candidate",
                    major="Software Engineering",
                    age=21,
                    student_id="20260001",
                    gender="other",
                    education_level="undergraduate",
                ).model_dump()
            ),
            "answers": request.answers,
            "artifact_dir": self.settings.artifact_dir,
        }

        with NamedTemporaryFile(mode="w", suffix=".json", delete=False, encoding="utf-8") as temp_file:
            temp_file.write(json.dumps(payload, ensure_ascii=False))
            temp_file_path = Path(temp_file.name)

        command = ["node", str(self.script_path), str(temp_file_path)]
        collector.add_step(f"ScenarioRunner invoked Playwright script: {' '.join(command)}")

        try:
            completed = subprocess.run(
                command,
                cwd=self.repo_root,
                text=True,
                encoding="utf-8",
                capture_output=True,
                timeout=180,
                check=False,
            )
            collector.stdout = completed.stdout
            collector.stderr = completed.stderr
            collector.add_step(f"Playwright process exit code: {completed.returncode}")

            if not completed.stdout.strip():
                return RunResult(
                    success=False,
                    summary="Playwright did not return a JSON result.",
                    debug=collector.finalize(),
                )

            raw_result = json.loads(completed.stdout)
            collector.add_step("Playwright JSON result parsed successfully.")
            collector.add_console(raw_result.get("debug", {}).get("console", []))
            collector.add_page_errors(raw_result.get("debug", {}).get("page_errors", []))
            collector.add_network_failures(raw_result.get("debug", {}).get("network_failures", []))
            collector.add_artifacts(raw_result.get("debug", {}).get("artifact_paths", []))

            return RunResult(
                success=bool(raw_result.get("success")),
                summary=raw_result.get("summary", "E2E flow executed."),
                debug=collector.finalize(),
            )
        except subprocess.TimeoutExpired as exc:
            collector.stderr = f"ScenarioRunner timeout: {exc}"
            collector.add_step("Playwright scenario timed out.")
            return RunResult(
                success=False,
                summary="E2E scenario timed out.",
                debug=collector.finalize(),
            )
        except json.JSONDecodeError as exc:
            collector.stderr = f"JSON decode error: {exc}"
            collector.add_step("Playwright output could not be parsed as JSON.")
            return RunResult(
                success=False,
                summary="Failed to parse E2E result.",
                debug=collector.finalize(),
            )
        finally:
            temp_file_path.unlink(missing_ok=True)


scenario_runner = ScenarioRunner()
