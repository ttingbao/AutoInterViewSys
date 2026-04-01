from __future__ import annotations

import json
from typing import Any

import pymysql
from pymysql.cursors import DictCursor

from backend.app.core.config import get_settings
from backend.app.models.schemas import CandidateProfile, InterviewSession, QuestionAdminResponse, QuestionConfig


def _server_connection() -> pymysql.Connection:
    settings = get_settings()
    return pymysql.connect(
        host=settings.mysql_host,
        port=settings.mysql_port,
        user=settings.mysql_user,
        password=settings.mysql_password,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=True,
    )


def _database_connection() -> pymysql.Connection:
    settings = get_settings()
    return pymysql.connect(
        host=settings.mysql_host,
        port=settings.mysql_port,
        user=settings.mysql_user,
        password=settings.mysql_password,
        database=settings.mysql_database,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=True,
    )


def initialize_database() -> None:
    settings = get_settings()
    with _server_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"CREATE DATABASE IF NOT EXISTS `{settings.mysql_database}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )

    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS interview_questions (
                    id INT PRIMARY KEY AUTO_INCREMENT,
                    project_name VARCHAR(120) NOT NULL,
                    question_order INT NOT NULL,
                    question_content TEXT NOT NULL,
                    question_type VARCHAR(20) NOT NULL,
                    followup_count INT NOT NULL DEFAULT 0,
                    question_focus VARCHAR(255) NOT NULL DEFAULT '',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_project_question_order (project_name, question_order)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                """
            )
            _ensure_interview_records_clean_table(cursor)
            cursor.execute("DROP TABLE IF EXISTS interview_record_sessions")
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS admin_users (
                    id INT PRIMARY KEY AUTO_INCREMENT,
                    username VARCHAR(64) NOT NULL UNIQUE,
                    password VARCHAR(128) NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS interview_users (
                    id INT PRIMARY KEY AUTO_INCREMENT,
                    username VARCHAR(64) NOT NULL UNIQUE,
                    password VARCHAR(128) NOT NULL,
                    name VARCHAR(30) NOT NULL,
                    major VARCHAR(50) NOT NULL,
                    age INT NOT NULL,
                    gender VARCHAR(20) NOT NULL,
                    education_level VARCHAR(20) NOT NULL DEFAULT 'undergraduate',
                    student_id VARCHAR(20) NOT NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS interview_session_states (
                    id INT PRIMARY KEY AUTO_INCREMENT,
                    username VARCHAR(64) NOT NULL,
                    project_name VARCHAR(120) NOT NULL,
                    session_id VARCHAR(64) NOT NULL,
                    completed TINYINT(1) NOT NULL DEFAULT 0,
                    session_json LONGTEXT NOT NULL,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_user_project (username, project_name)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                """
            )
            _ensure_admin_seed(cursor)


def _ensure_interview_records_clean_table(cursor: DictCursor) -> None:
    cursor.execute("SHOW TABLES LIKE 'interview_records'")
    exists = cursor.fetchone() is not None
    expected = {
        "id",
        "username",
        "project_name",
        "latest_session_id",
        "completed",
        "current_question_index",
        "total_questions",
        "created_at",
        "updated_at",
    }

    if exists:
        cursor.execute("SHOW COLUMNS FROM interview_records")
        existing = {str(row["Field"]) for row in cursor.fetchall()}
        if existing != expected:
            cursor.execute("DROP TABLE interview_records")

    cursor.execute(
        f"""
        CREATE TABLE IF NOT EXISTS interview_records (
            id INT PRIMARY KEY AUTO_INCREMENT,
            username VARCHAR(64) NOT NULL,
            project_name VARCHAR(120) NOT NULL,
            latest_session_id VARCHAR(64) NOT NULL,
            completed TINYINT(1) NOT NULL DEFAULT 0,
            current_question_index INT NOT NULL DEFAULT 0,
            total_questions INT NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uk_user_project_record (username, project_name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """
    )

    cursor.execute("SHOW TABLES LIKE 'interview_record_items'")
    detail_exists = cursor.fetchone() is not None
    detail_expected = {
        "id",
        "record_id",
        "question_order",
        "question_type",
        "question_content",
        "answer",
        "followup_prompts_json",
        "followup_answers_json",
        "is_completed",
        "updated_at",
    }
    if detail_exists:
        cursor.execute("SHOW COLUMNS FROM interview_record_items")
        existing_detail = {str(row["Field"]) for row in cursor.fetchall()}
        if existing_detail != detail_expected:
            cursor.execute("DROP TABLE interview_record_items")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS interview_record_items (
            id INT PRIMARY KEY AUTO_INCREMENT,
            record_id INT NOT NULL,
            question_order INT NOT NULL,
            question_type VARCHAR(20) NOT NULL,
            question_content LONGTEXT NOT NULL,
            answer LONGTEXT NOT NULL,
            followup_prompts_json LONGTEXT NOT NULL,
            followup_answers_json LONGTEXT NOT NULL,
            is_completed TINYINT(1) NOT NULL DEFAULT 0,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uk_record_question (record_id, question_order),
            KEY idx_record_id (record_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """
    )


def _ensure_admin_seed(cursor: DictCursor) -> None:
    cursor.execute("SELECT COUNT(*) AS total FROM admin_users WHERE username = %s", ("admin",))
    row = cursor.fetchone()
    if row and row["total"] > 0:
        return
    cursor.execute(
        "INSERT INTO admin_users (username, password) VALUES (%s, %s)",
        ("admin", "123456"),
    )


def ensure_seed_questions(project_name: str) -> None:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT COUNT(*) AS total FROM interview_questions WHERE project_name = %s",
                (project_name,),
            )
            row = cursor.fetchone()
            if row and row["total"] > 0:
                return

            seed_rows: list[tuple[Any, ...]] = [
                (
                    project_name,
                    1,
                    "请先做一个简短的自我介绍，并说明你为什么选择当前专业。",
                    "direct",
                    0,
                    "表达结构与专业动机",
                ),
                (
                    project_name,
                    2,
                    "请介绍一个你亲自参与并最有代表性的项目，说明项目背景、你的角色以及最终结果。",
                    "probe",
                    3,
                    "项目负责度、执行深度与结果意识",
                ),
                (
                    project_name,
                    3,
                    "如果让你总结一个最能代表你的优势，你会选择什么？为什么？",
                    "direct",
                    0,
                    "优势表达与匹配度",
                ),
                (
                    project_name,
                    4,
                    "请回忆一次你在高压或不确定环境下解决问题的经历，你当时是如何判断和推进的？",
                    "probe",
                    3,
                    "压力处理、判断能力与复盘深度",
                ),
            ]
            cursor.executemany(
                """
                INSERT INTO interview_questions (
                    project_name, question_order, question_content, question_type, followup_count, question_focus
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                seed_rows,
            )


def ensure_demo_project_questions() -> None:
    demo_project_name = "新生破冰访谈（示例）"
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT COUNT(*) AS total FROM interview_questions WHERE project_name = %s",
                (demo_project_name,),
            )
            row = cursor.fetchone()
            if row and row["total"] > 0:
                return

            seed_rows: list[tuple[Any, ...]] = [
                (
                    demo_project_name,
                    1,
                    "你叫什么名字？",
                    "direct",
                    0,
                    "基础身份信息",
                ),
                (
                    demo_project_name,
                    2,
                    "你来自哪里？",
                    "direct",
                    0,
                    "背景信息",
                ),
                (
                    demo_project_name,
                    3,
                    "你喜欢什么？",
                    "probe",
                    2,
                    "兴趣偏好与动机",
                ),
            ]
            cursor.executemany(
                """
                INSERT INTO interview_questions (
                    project_name, question_order, question_content, question_type, followup_count, question_focus
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                seed_rows,
            )


def list_interview_projects() -> list[str]:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT DISTINCT project_name
                FROM interview_questions
                ORDER BY project_name ASC
                """
            )
            rows = cursor.fetchall()
    return [str(row["project_name"]) for row in rows]


def load_questions(project_name: str) -> list[QuestionConfig]:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT id, project_name, question_order, question_content,
                       question_type, question_focus, followup_count
                FROM interview_questions
                WHERE project_name = %s
                ORDER BY question_order ASC, id ASC
                """,
                (project_name,),
            )
            rows = cursor.fetchall()

    return [
        QuestionConfig(
            id=int(row["id"]),
            project_name=str(row["project_name"]),
            order=int(row["question_order"]),
            type=str(row["question_type"]),
            prompt=str(row["question_content"]),
            focus=str(row["question_focus"]),
            followup_count=int(row["followup_count"]),
        )
        for row in rows
    ]


def load_all_questions(project_name: str | None = None) -> list[QuestionAdminResponse]:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            if project_name:
                cursor.execute(
                    """
                    SELECT id, project_name, question_order, question_content,
                           question_type, followup_count, question_focus
                    FROM interview_questions
                    WHERE project_name = %s
                    ORDER BY project_name ASC, question_order ASC, id ASC
                    """,
                    (project_name,),
                )
            else:
                cursor.execute(
                    """
                    SELECT id, project_name, question_order, question_content,
                           question_type, followup_count, question_focus
                    FROM interview_questions
                    ORDER BY project_name ASC, question_order ASC, id ASC
                    """
                )
            rows = cursor.fetchall()

    return [
        QuestionAdminResponse(
            id=int(row["id"]),
            project_name=str(row["project_name"]),
            question_order=int(row["question_order"]),
            question_content=str(row["question_content"]),
            question_type=str(row["question_type"]),
            followup_count=int(row["followup_count"]),
            question_focus=str(row["question_focus"]),
        )
        for row in rows
    ]


def create_question(
    *,
    project_name: str,
    question_order: int,
    question_content: str,
    question_type: str,
    followup_count: int,
    question_focus: str,
) -> int:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO interview_questions (
                    project_name, question_order, question_content, question_type, followup_count, question_focus
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (project_name, question_order, question_content, question_type, followup_count, question_focus),
            )
            return int(cursor.lastrowid)


def create_or_update_question(
    *,
    project_name: str,
    question_order: int,
    question_content: str,
    question_type: str,
    followup_count: int,
    question_focus: str,
) -> int:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO interview_questions (
                    project_name, question_order, question_content, question_type, followup_count, question_focus
                ) VALUES (%s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    question_content = VALUES(question_content),
                    question_type = VALUES(question_type),
                    followup_count = VALUES(followup_count),
                    question_focus = VALUES(question_focus)
                """,
                (project_name, question_order, question_content, question_type, followup_count, question_focus),
            )
            return int(cursor.lastrowid or 0)


def update_question(
    question_id: int,
    *,
    project_name: str | None = None,
    question_order: int | None = None,
    question_content: str | None = None,
    question_type: str | None = None,
    followup_count: int | None = None,
    question_focus: str | None = None,
) -> bool:
    updates: list[str] = []
    values: list[Any] = []
    if project_name is not None:
        updates.append("project_name = %s")
        values.append(project_name)
    if question_order is not None:
        updates.append("question_order = %s")
        values.append(question_order)
    if question_content is not None:
        updates.append("question_content = %s")
        values.append(question_content)
    if question_type is not None:
        updates.append("question_type = %s")
        values.append(question_type)
    if followup_count is not None:
        updates.append("followup_count = %s")
        values.append(followup_count)
    if question_focus is not None:
        updates.append("question_focus = %s")
        values.append(question_focus)
    if not updates:
        return False

    values.append(question_id)
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"UPDATE interview_questions SET {', '.join(updates)} WHERE id = %s",
                tuple(values),
            )
            return cursor.rowcount > 0


def delete_question(question_id: int) -> bool:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM interview_questions WHERE id = %s", (question_id,))
            return cursor.rowcount > 0


def save_interview_record(
    *,
    session: InterviewSession,
    questions: list[QuestionConfig],
) -> None:
    answered_count = 0

    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO interview_records (
                    username, project_name, latest_session_id, completed, current_question_index, total_questions
                ) VALUES (%s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    latest_session_id = VALUES(latest_session_id),
                    completed = VALUES(completed),
                    current_question_index = VALUES(current_question_index),
                    total_questions = VALUES(total_questions)
                """,
                (
                    session.candidate.username,
                    session.project_name,
                    session.session_id,
                    1 if session.completed else 0,
                    session.current_question_index + 1,
                    len(questions),
                ),
            )
            cursor.execute(
                "SELECT id FROM interview_records WHERE username = %s AND project_name = %s LIMIT 1",
                (session.candidate.username, session.project_name),
            )
            row = cursor.fetchone()
            if row is None:
                raise RuntimeError("interview_records upsert后未找到主记录")
            record_id = int(row["id"])

            cursor.execute("DELETE FROM interview_record_items WHERE record_id = %s", (record_id,))
            for question in questions:
                runtime = session.question_runtime.get(question.id)
                main_answer = (runtime.main_answer or "").strip() if runtime else ""
                followup_prompts = list(runtime.followup_prompts) if runtime else []
                followup_answers = list(runtime.followup_answers) if runtime else []
                is_done = 1 if main_answer else 0
                if is_done:
                    answered_count += 1
                cursor.execute(
                    """
                    INSERT INTO interview_record_items (
                        record_id, question_order, question_type, question_content, answer,
                        followup_prompts_json, followup_answers_json, is_completed
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        record_id,
                        question.order,
                        question.type,
                        question.prompt,
                        main_answer,
                        json.dumps(followup_prompts, ensure_ascii=False),
                        json.dumps(followup_answers, ensure_ascii=False),
                        is_done,
                    ),
                )
            print(
                f"[db][interview_records][upsert] username={session.candidate.username} "
                f"project={session.project_name} completed={session.completed} answered={answered_count}",
                flush=True,
            )


def load_latest_completed_record(username: str, project_name: str) -> dict[str, Any] | None:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT id, latest_session_id, completed, current_question_index
                FROM interview_records
                WHERE username = %s AND project_name = %s AND completed = 1
                LIMIT 1
                """,
                (username, project_name),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            record_id = int(row["id"])
            cursor.execute(
                """
                SELECT question_order, question_content, answer, followup_prompts_json, followup_answers_json, is_completed
                FROM interview_record_items
                WHERE record_id = %s
                ORDER BY question_order ASC
                """,
                (record_id,),
            )
            item_rows = cursor.fetchall()
            questions: list[dict[str, Any]] = []
            for item in item_rows:
                try:
                    prompts = json.loads(str(item.get("followup_prompts_json") or "[]"))
                    if not isinstance(prompts, list):
                        prompts = []
                except Exception:
                    prompts = []
                try:
                    answers = json.loads(str(item.get("followup_answers_json") or "[]"))
                    if not isinstance(answers, list):
                        answers = []
                except Exception:
                    answers = []
                questions.append(
                    {
                        "question_order": int(item.get("question_order") or 0),
                        "question_content": str(item.get("question_content") or ""),
                        "answer": str(item.get("answer") or ""),
                        "followup_prompts": [str(v) for v in prompts],
                        "followup_answers": [str(v) for v in answers],
                        "is_completed": bool(int(item.get("is_completed") or 0)),
                    }
                )
            return {
                "session_id": str(row.get("latest_session_id", "") or ""),
                "project_name": project_name,
                "completed": bool(int(row.get("completed", 0) or 0)),
                "current_question_index": int(row.get("current_question_index", 0) or 0),
                "total_answered_questions": sum(1 for q in questions if (q.get("answer") or "").strip()),
                "questions": questions,
            }


def create_interview_user(*, candidate: CandidateProfile, password: str) -> bool:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM interview_users WHERE username=%s LIMIT 1", (candidate.username,))
            if cursor.fetchone() is not None:
                return False
            cursor.execute(
                """
                INSERT INTO interview_users (username, password, name, major, age, gender, education_level, student_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    candidate.username,
                    password,
                    candidate.name,
                    candidate.major,
                    candidate.age,
                    candidate.gender,
                    candidate.education_level,
                    candidate.student_id,
                ),
            )
    return True


def authenticate_interview_user(username: str, password: str) -> CandidateProfile | None:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT username, name, major, age, gender, education_level, student_id
                FROM interview_users
                WHERE username=%s AND password=%s
                LIMIT 1
                """,
                (username, password),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            return CandidateProfile(
                username=str(row["username"]),
                name=str(row["name"]),
                major=str(row["major"]),
                age=int(row["age"]),
                gender=str(row["gender"]),
                education_level=str(row["education_level"]),
                student_id=str(row["student_id"]),
            )


def load_active_session_state(username: str, project_name: str) -> InterviewSession | None:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT session_json
                FROM interview_session_states
                WHERE username=%s AND project_name=%s AND completed=0
                LIMIT 1
                """,
                (username, project_name),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            payload = json.loads(str(row["session_json"]))
            return InterviewSession.model_validate(payload)


def save_session_state(*, username: str, project_name: str, session: InterviewSession) -> None:
    session_json = json.dumps(session.model_dump(mode="json"), ensure_ascii=False)
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO interview_session_states (username, project_name, session_id, completed, session_json)
                VALUES (%s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    session_id = VALUES(session_id),
                    completed = VALUES(completed),
                    session_json = VALUES(session_json)
                """,
                (username, project_name, session.session_id, 1 if session.completed else 0, session_json),
            )


def clear_session_state(username: str, project_name: str) -> None:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "DELETE FROM interview_session_states WHERE username=%s AND project_name=%s",
                (username, project_name),
            )


def verify_admin_user(username: str, password: str) -> bool:
    with _database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT id FROM admin_users WHERE username = %s AND password = %s LIMIT 1",
                (username, password),
            )
            row = cursor.fetchone()
            return row is not None
