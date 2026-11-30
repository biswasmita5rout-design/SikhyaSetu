import atexit
import os
import shutil
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

_test_directory = Path(tempfile.mkdtemp(prefix="sikhyasetu-tests-"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_test_directory / 'test.db').as_posix()}"
os.environ.pop("SUPABASE_URL", None)
os.environ.pop("SUPABASE_JWT_SECRET", None)
os.environ.pop("AUTH_JWT_SECRET", None)
os.environ.pop("GEMINI_API_KEY", None)
atexit.register(shutil.rmtree, _test_directory, ignore_errors=True)

import jwt
import pytest
from fastapi.testclient import TestClient

from app.agent import build_lesson, build_recommendation, evaluate_answers
import app.main as main_module
from app.database import SessionLocal, init_db, normalize_database_url
from app.main import DEMO_USER_ID, _demo_sessions, app, get_current_user
from app.models import LearningEvent, QuizAttempt, SkillProgress, Student

client = TestClient(app)


@pytest.fixture(autouse=True)
def clear_dependency_overrides(monkeypatch: pytest.MonkeyPatch):
    app.dependency_overrides.clear()
    _demo_sessions.clear()
    monkeypatch.delenv("AUTH_JWT_SECRET", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "")
    init_db()
    with SessionLocal() as db:
        db.query(QuizAttempt).delete(synchronize_session=False)
        db.query(LearningEvent).delete(synchronize_session=False)
        db.query(SkillProgress).delete(synchronize_session=False)
        db.query(Student).delete(synchronize_session=False)
        db.commit()
    yield
    app.dependency_overrides.clear()
    _demo_sessions.clear()
    with SessionLocal() as db:
        db.query(QuizAttempt).delete(synchronize_session=False)
        db.query(LearningEvent).delete(synchronize_session=False)
        db.query(SkillProgress).delete(synchronize_session=False)
        db.query(Student).delete(synchronize_session=False)
        db.commit()


def use_identity(role: str = "student", sub: str | None = None, **metadata: object) -> str:
    user_id = sub or str(uuid4())
    app.dependency_overrides[get_current_user] = lambda: {
        "sub": user_id,
        "email": f"{user_id}@example.test",
        "app_metadata": {"role": role},
        **metadata,
    }
    return user_id


def create_profile(user_id: str) -> str:
    response = client.post(
        "/api/student/profile",
        json={
            "name": "Test Learner",
            "grade": 9,
            "language": "or",
            "home_language": "Kui",
            "region": "Kandhamal",
            "learning_goal": "Learn science and mathematics.",
        },
    )
    assert response.status_code == 200, response.text
    return response.json()["student_id"]


def signed_token(user_id: str, role: str = "student", **extra_claims: object) -> str:
    now = datetime.now(timezone.utc)
    claims = {
        "sub": user_id,
        "email": f"{user_id}@example.test",
        "aud": "authenticated",
        "iss": "https://example.supabase.co/auth/v1",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=10)).timestamp()),
        "app_metadata": {"role": role},
        **extra_claims,
    }
    return jwt.encode(claims, "test-only-secret-long-enough-for-sha256", algorithm="HS256")


def test_health_check(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["ai_available"] is False


def test_health_check_reports_configured_gemini(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["ai_available"] is True


def test_postgres_urls_use_the_psycopg_driver() -> None:
    assert normalize_database_url("postgres://user:pass@db.example.test/app") == (
        "postgresql+psycopg://user:pass@db.example.test/app"
    )
    assert normalize_database_url("postgresql://user:pass@db.example.test/app") == (
        "postgresql+psycopg://user:pass@db.example.test/app"
    )


@pytest.mark.parametrize("origin", [
    "http://127.0.0.1:4173",
    "http://127.0.0.1:5174",
])
def test_frontend_origins_allow_authenticated_api_preflight(origin: str) -> None:
    response = client.options(
        "/api/auth/me",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200, response.text
    assert response.headers["access-control-allow-origin"] == origin
    assert "authorization" in response.headers["access-control-allow-headers"]


def test_application_startup_completes() -> None:
    with TestClient(app) as startup_client:
        response = startup_client.get("/api/health")
    assert response.status_code == 200


def test_openapi_registers_frontend_auth_and_profile_routes() -> None:
    paths = app.openapi()["paths"]
    assert "/api/auth/me" in paths
    assert "/api/student/me" in paths
    assert "/api/student/profile" in paths


def test_student_endpoints_require_authentication() -> None:
    assert client.get("/api/student/me").status_code == 401
    assert client.get("/api/teacher/dashboard").status_code == 401


def test_local_demo_is_disabled_without_explicit_development_flags(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.setenv("DEMO_MODE", "true")
    response = client.post("/api/demo/session")
    assert response.status_code == 404

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DEMO_MODE", "true")
    response = client.post("/api/demo/session")
    assert response.status_code == 404


def test_local_credential_login_authenticates_the_configured_portal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("STUDENT_LOGIN_USER_ID", "test-student")
    monkeypatch.setenv("STUDENT_LOGIN_PASSWORD", "test-password")
    monkeypatch.setenv("TEACHER_LOGIN_USER_ID", "test-teacher")
    monkeypatch.setenv("TEACHER_LOGIN_PASSWORD", "test-password")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: True)

    student_login = client.post("/api/auth/login", json={
        "user_id": "test-student",
        "password": "test-password",
        "portal": "student",
    })
    assert student_login.status_code == 200, student_login.text
    student_headers = {"Authorization": f"Bearer {student_login.json()['access_token']}"}
    student_profile = client.get("/api/student/me", headers=student_headers)
    assert student_profile.status_code == 200, student_profile.text
    assert student_profile.json()["student_id"] == DEMO_USER_ID
    assert student_profile.json()["name"] == "Biswasmita"

    teacher_login = client.post("/api/auth/login", json={
        "user_id": "test-teacher",
        "password": "test-password",
        "portal": "teacher",
    })
    assert teacher_login.status_code == 200, teacher_login.text
    teacher_headers = {"Authorization": f"Bearer {teacher_login.json()['access_token']}"}
    assert client.get("/api/teacher/dashboard", headers=teacher_headers).status_code == 200
    assert client.get("/api/student/me", headers=teacher_headers).status_code == 403


def test_local_credential_login_rejects_bad_credentials_and_wrong_portal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("STUDENT_LOGIN_USER_ID", "test-student")
    monkeypatch.setenv("STUDENT_LOGIN_PASSWORD", "test-password")
    monkeypatch.setenv("TEACHER_LOGIN_USER_ID", "test-teacher")
    monkeypatch.setenv("TEACHER_LOGIN_PASSWORD", "test-password")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: True)

    wrong_password = client.post("/api/auth/login", json={
        "user_id": "test-student",
        "password": "wrong",
        "portal": "student",
    })
    wrong_portal = client.post("/api/auth/login", json={
        "user_id": "test-teacher",
        "password": "test-password",
        "portal": "student",
    })
    assert wrong_password.status_code == 401
    assert wrong_portal.status_code == 401


def test_production_credential_login_uses_a_stateless_signed_session(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DEMO_MODE", "false")
    monkeypatch.setenv("AUTH_JWT_SECRET", "test-only-signing-secret-at-least-32-chars")
    monkeypatch.setenv("STUDENT_LOGIN_USER_ID", "test-student")
    monkeypatch.setenv("STUDENT_LOGIN_PASSWORD", "long-test-student-password")
    monkeypatch.setenv("TEACHER_LOGIN_USER_ID", "test-teacher")
    monkeypatch.setenv("TEACHER_LOGIN_PASSWORD", "long-test-teacher-password")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: False)

    login = client.post("/api/auth/login", json={
        "user_id": "test-student",
        "password": "long-test-student-password",
        "portal": "student",
    })

    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    assert token not in _demo_sessions
    headers = {"Authorization": f"Bearer {token}"}
    identity = client.get("/api/auth/me", headers=headers)
    profile = client.get("/api/student/me", headers=headers)
    assert identity.status_code == 200, identity.text
    assert identity.json()["role"] == "student"
    assert profile.status_code == 200, profile.text
    assert profile.json()["name"] == "Biswasmita"


def test_production_credential_login_rejects_weak_configured_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("AUTH_JWT_SECRET", "test-only-signing-secret-at-least-32-chars")
    monkeypatch.setenv("STUDENT_LOGIN_USER_ID", "test-student")
    monkeypatch.setenv("STUDENT_LOGIN_PASSWORD", "short")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: False)

    response = client.post("/api/auth/login", json={
        "user_id": "test-student",
        "password": "short",
        "portal": "student",
    })

    assert response.status_code == 503
    assert "at least 12 characters" in response.json()["detail"]


def test_enabled_local_demo_uses_a_persistent_isolated_student(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: True)

    demo_login = client.post("/api/demo/session")
    assert demo_login.status_code == 200, demo_login.text
    token = demo_login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    profile = client.get("/api/student/me", headers=headers)
    assert profile.status_code == 200, profile.text
    assert profile.json()["student_id"] == DEMO_USER_ID
    assert profile.json()["name"] == "Asha (Demo)"

    update = client.post(
        "/api/student/profile",
        headers=headers,
        json={
            "name": "Asha Updated",
            "grade": 9,
            "language": "en",
            "home_language": "Odia",
            "region": "Kandhamal",
            "learning_goal": "Practise fractions and motion.",
        },
    )
    assert update.status_code == 200
    second_login = client.post("/api/demo/session")
    assert second_login.status_code == 200
    restored = client.get(
        "/api/student/me",
        headers={"Authorization": f"Bearer {second_login.json()['access_token']}"},
    )
    assert restored.status_code == 200
    assert restored.json()["name"] == "Asha Updated"
    assert client.get("/api/teacher/dashboard", headers=headers).status_code == 403

    monkeypatch.setenv("APP_ENV", "production")
    denied = client.get("/api/student/me", headers=headers)
    assert denied.status_code == 401


def test_enabled_local_teacher_demo_shows_only_its_seeded_students(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setattr("app.main.is_local_request", lambda _request: True)

    demo_login = client.post("/api/demo/session?role=teacher")
    assert demo_login.status_code == 200, demo_login.text
    payload = demo_login.json()
    assert payload["user"]["app_metadata"]["role"] == "teacher"
    headers = {"Authorization": f"Bearer {payload['access_token']}"}

    dashboard = client.get("/api/teacher/dashboard", headers=headers)
    assert dashboard.status_code == 200, dashboard.text
    report = dashboard.json()
    assert report["enrolled_students"] == 2
    assert {student["language"] for student in report["students"]} == {"en", "or"}
    assert report["active_learners"] == 2
    assert report["recent_events"]
    assert client.get("/api/student/me", headers=headers).status_code == 403

    student_demo = client.post("/api/demo/session")
    assert student_demo.status_code == 200
    student_headers = {"Authorization": f"Bearer {student_demo.json()['access_token']}"}
    assert client.get("/api/teacher/dashboard", headers=student_headers).status_code == 403


def test_supabase_token_is_verified_and_trusted_role_is_enforced(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-only-secret-long-enough-for-sha256")

    student_token = signed_token(str(uuid4()), "student")
    student_response = client.get(
        "/api/teacher/dashboard",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert student_response.status_code == 403

    forged_metadata_token = signed_token(
        str(uuid4()),
        "student",
        user_metadata={"role": "teacher"},
    )
    forged_response = client.get(
        "/api/teacher/dashboard",
        headers={"Authorization": f"Bearer {forged_metadata_token}"},
    )
    assert forged_response.status_code == 403

    teacher_token = signed_token(str(uuid4()), "teacher")
    teacher_response = client.get(
        "/api/teacher/dashboard",
        headers={"Authorization": f"Bearer {teacher_token}"},
    )
    assert teacher_response.status_code == 200
    assert teacher_response.json()["enrolled_students"] == 0
    assert teacher_response.json()["students"] == []


def test_invalid_or_expired_supabase_token_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-only-secret-long-enough-for-sha256")
    expired = signed_token(
        str(uuid4()),
        exp=int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp()),
    )
    response = client.get("/api/student/me", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("token", "expected_detail"),
    [
        (
            jwt.encode(
                {
                    "sub": str(uuid4()),
                    "aud": "authenticated",
                    "iss": "https://example.supabase.co/auth/v1",
                    "exp": int((datetime.now(timezone.utc) + timedelta(minutes=10)).timestamp()),
                },
                "a-different-test-secret-long-enough-for-sha256",
                algorithm="HS256",
            ),
            "The sign-in token signature does not match this project's configured signing key.",
        ),
        (
            signed_token(str(uuid4()), iss="https://different-project.supabase.co/auth/v1"),
            "The sign-in token was issued by a different Supabase project than the backend is configured for.",
        ),
        (
            signed_token(str(uuid4()), aud="other-service"),
            "The sign-in token has an audience the backend does not accept.",
        ),
    ],
)
def test_supabase_token_validation_reports_safe_failure_category(
    monkeypatch: pytest.MonkeyPatch,
    token: str,
    expected_detail: str,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-only-secret-long-enough-for-sha256")

    response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert response.json()["detail"] == expected_detail
    assert token not in response.text


def test_teacher_account_cannot_enter_student_portal() -> None:
    use_identity(role="teacher")
    profile_response = client.post(
        "/api/student/profile",
        json={
            "name": "Teacher",
            "grade": 9,
            "language": "en",
            "home_language": "Kui",
            "region": "Kandhamal",
            "learning_goal": "Teach students.",
        },
    )
    assert profile_response.status_code == 403
    assert client.get("/api/student/me").status_code == 403


def test_profile_updates_preserve_learning_history() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    with SessionLocal() as db:
        student = db.get(Student, student_id)
        assert student is not None
        student.coins = 42
        student.streak = 7
        progress = db.query(SkillProgress).filter(
            SkillProgress.student_id == student_id,
            SkillProgress.topic == "fractions",
        ).first()
        assert progress is not None
        progress.mastery = 68
        progress.attempts = 3
        db.commit()

    update = client.post(
        "/api/student/profile",
        json={
            "name": "Updated Learner",
            "grade": 10,
            "language": "en",
            "home_language": "Kui",
            "region": "Gajapati",
            "learning_goal": "Continue my learning.",
        },
    )
    assert update.status_code == 200
    assert update.json()["student_id"] == student_id
    profile = client.get("/api/student/me").json()
    assert profile["name"] == "Updated Learner"
    assert profile["coins"] == 42
    assert profile["streak"] == 7
    fractions = next(skill for skill in profile["skills"] if skill["topic"] == "fractions")
    assert fractions["mastery"] == 68
    assert fractions["attempts"] == 3


def test_student_language_preference_persists_and_rejects_unsupported_kui() -> None:
    user_id = use_identity()
    create_profile(user_id)
    update = client.patch("/api/student/language", json={"language": "en"})
    assert update.status_code == 200
    assert client.get("/api/student/me").json()["language"] == "en"

    unsupported = client.patch("/api/student/language", json={"language": "Kui"})
    assert unsupported.status_code == 422
    use_identity(role="teacher")
    assert client.patch("/api/student/language", json={"language": "or"}).status_code == 403


def test_students_cannot_read_another_students_records() -> None:
    first_user = use_identity()
    first_student = create_profile(first_user)
    second_user = use_identity()
    create_profile(second_user)
    assert client.get(f"/api/student/{first_student}").status_code == 404
    assert client.get(
        f"/api/learning/next/{first_student}?language=or",
    ).status_code == 404


def test_assessment_flow() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    request = {
        "attempt_id": str(uuid4()),
        "student_id": student_id,
        "topic": "fractions",
        "language": "or",
        "answers": {"0": "3/5", "1": "2/4"},
    }
    response = client.post("/api/assess/submit", json=request)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["score"] >= 0
    assert "next_recommendation" in data
    assert "summary" in data
    assert len(data["results"]) == data["total"] == 2
    assert data["results"][0]["your_answer"] == "3/5"
    assert data["results"][0]["is_correct"] is True
    assert data["results"][1]["correct_answer"] == "2/4"
    retry = client.post("/api/assess/submit", json=request)
    assert retry.status_code == 200
    assert retry.json() == data
    changed_answers = {**request, "answers": {"0": "2/5", "1": "1/8"}}
    conflicting_retry = client.post("/api/assess/submit", json=changed_answers)
    assert conflicting_retry.status_code == 409
    with SessionLocal() as db:
        student = db.get(Student, student_id)
        assert student is not None
        assert student.coins == max(5, data["score"] // 10)
        assert db.query(LearningEvent).filter(
            LearningEvent.student_id == student_id,
            LearningEvent.event_type == "assessment",
        ).count() == 1

    incorrect_attempt = client.post("/api/assess/submit", json={
        **request,
        "attempt_id": str(uuid4()),
        "answers": {"0": "2/5", "1": "1/8"},
    })
    assert incorrect_attempt.status_code == 200, incorrect_attempt.text
    incorrect_result = incorrect_attempt.json()
    assert incorrect_result["score"] == 0
    assert incorrect_result["results"][0]["is_correct"] is False
    assert incorrect_result["results"][0]["correct_answer"] == "3/5"
    assert incorrect_result["reteaching"]


def test_offline_sync_is_idempotent_and_event_ids_cannot_cross_accounts() -> None:
    first_user = use_identity()
    first_student = create_profile(first_user)
    event = {
        "event_id": str(uuid4()),
        "student_id": first_student,
        "event_type": "offline_checkpoint",
        "topic": "fractions",
        "detail": "Checkpoint saved offline.",
    }
    first_sync = client.post("/api/sync/pending", json=event)
    assert first_sync.status_code == 200
    assert first_sync.json()["duplicate"] is False

    repeated_sync = client.post("/api/sync/pending", json=event)
    assert repeated_sync.status_code == 200
    assert repeated_sync.json()["duplicate"] is True

    second_user = use_identity()
    second_student = create_profile(second_user)
    reused_event = {**event, "student_id": second_student}
    reused_by_another_account = client.post("/api/sync/pending", json=reused_event)
    assert reused_by_another_account.status_code == 409
    with SessionLocal() as db:
        assert db.query(LearningEvent).filter(
            LearningEvent.client_event_id == event["event_id"]
        ).count() == 1


def test_offline_sync_rejects_reusing_event_id_with_changed_payload() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    event = {
        "event_id": str(uuid4()),
        "student_id": student_id,
        "event_type": "offline_checkpoint",
        "topic": "fractions",
        "detail": "Checkpoint saved offline.",
    }
    assert client.post("/api/sync/pending", json=event).status_code == 200

    changed = {**event, "detail": "Different checkpoint payload."}
    response = client.post("/api/sync/pending", json=changed)
    assert response.status_code == 409


def test_offline_assessment_is_graded_and_rewarded_once_when_synced() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    event = {
        "event_id": str(uuid4()),
        "student_id": student_id,
        "event_type": "assessment_completed",
        "topic": "fractions",
        "language": "or",
        "answers": {"0": "3/5", "1": "2/4"},
    }
    first = client.post("/api/sync/pending", json=event)
    assert first.status_code == 200, first.text
    assert first.json()["assessment"]["total"] == 2
    assert first.json()["duplicate"] is False

    retry = client.post("/api/sync/pending", json=event)
    assert retry.status_code == 200
    assert retry.json()["assessment"] == first.json()["assessment"]
    assert retry.json()["duplicate"] is True

    with SessionLocal() as db:
        student = db.get(Student, student_id)
        assert student is not None
        assert student.coins == max(5, first.json()["assessment"]["score"] // 10)
        assert db.query(LearningEvent).filter(
            LearningEvent.student_id == student_id,
            LearningEvent.event_type == "assessment",
        ).count() == 1
        assert db.query(QuizAttempt).filter(
            QuizAttempt.student_id == student_id,
        ).count() == first.json()["assessment"]["total"]
        progress = db.query(SkillProgress).filter(
            SkillProgress.student_id == student_id,
            SkillProgress.topic == "fractions",
        ).one()
        assert progress.attempts == 1

    changed_answers = {**event, "answers": {"0": "different", "1": "2/4"}}
    conflict = client.post("/api/sync/pending", json=changed_answers)
    assert conflict.status_code == 409


def test_offline_assessment_sync_requires_answers() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/sync/pending",
        json={
            "event_id": str(uuid4()),
            "student_id": student_id,
            "event_type": "assessment_completed",
            "topic": "fractions",
        },
    )
    assert response.status_code == 422


@pytest.mark.parametrize("topic_id", ["fractions", "force", "cell-structure", "biodiversity", "gravitation"])
def test_supported_odia_lessons_do_not_fall_back_to_english(topic_id: str) -> None:
    response = client.get(f"/api/lesson/{topic_id}?language=or")
    assert response.status_code == 200
    lesson = response.json()
    assert any("\u0b00" <= character <= "\u0b7f" for character in lesson["title"])
    assert any("\u0b00" <= character <= "\u0b7f" for character in lesson["summary"])
    assert any("\u0b00" <= character <= "\u0b7f" for character in lesson["concept"])
    assert any("\u0b00" <= character <= "\u0b7f" for character in lesson["questions"][0]["question"])


def test_teacher_dashboard_uses_only_authenticated_student_profiles() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    teacher_id = use_identity(role="teacher")
    with SessionLocal() as db:
        student = db.get(Student, student_id)
        assert student is not None
        student.teacher_user_id = teacher_id
        db.commit()
    response = client.get("/api/teacher/dashboard")
    assert response.status_code == 200
    payload = response.json()
    assert payload["enrolled_students"] == 1
    assert payload["active_learners"] == 0
    assert "average_mastery" in payload
    assert payload["topic_performance"]


def test_teacher_only_sees_students_assigned_to_that_teacher() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    first_teacher = use_identity(role="teacher")
    with SessionLocal() as db:
        student = db.get(Student, student_id)
        assert student is not None
        student.teacher_user_id = first_teacher
        db.commit()

    second_teacher = str(uuid4())
    use_identity(role="teacher", sub=second_teacher)
    second_dashboard = client.get("/api/teacher/dashboard").json()
    assert second_dashboard["enrolled_students"] == 0

    use_identity(role="teacher", sub=first_teacher)
    first_dashboard = client.get("/api/teacher/dashboard").json()
    assert first_dashboard["enrolled_students"] == 1
    assert first_dashboard["students"][0]["student_id"] == student_id


def test_learning_agent_uses_local_curriculum_and_reports_tool_execution() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "What is gravitation?",
            "language": "en",
        },
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["source"] == "local_curriculum"
    assert "force of attraction" in payload["answer"]
    assert [tool["name"] for tool in payload["tools"]] == [
        "inspect_learner_progress",
        "search_local_curriculum",
        "retrieve_lesson_explanation",
        "select_next_learning_action",
    ]
    assert payload["decision"]["topic"] == "gravitation"
    assert "Class 9" in payload["answer"]
    assert "Example from your lesson" in payload["answer"]
    assert "Try this" in payload["answer"]


def test_learning_agent_uses_gemini_with_curriculum_context_and_preserves_practice(monkeypatch) -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    captured: dict[str, object] = {}

    def fake_answer(**kwargs: object) -> str:
        captured.update(kwargs)
        return "Gravity pulls objects toward Earth."

    monkeypatch.setattr(main_module, "gemini_is_configured", lambda: True)
    monkeypatch.setattr(main_module, "generate_gemini_answer", fake_answer)

    response = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": "What is gravitation?", "language": "en"},
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["source"] == "gemini"
    assert payload["answer"].startswith("Gravity pulls objects toward Earth.")
    assert "Try this question:" in payload["answer"]
    assert captured["grade"] == 9
    assert captured["mastery"] == 0
    assert "gravitation" in str(captured["curriculum_context"]).lower()
    assert any(tool["name"] == "generate_gemini_response" for tool in payload["tools"])


def test_learning_agent_uses_gemini_for_questions_outside_supported_curriculum(monkeypatch) -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    monkeypatch.setattr(main_module, "gemini_is_configured", lambda: True)
    monkeypatch.setattr(main_module, "generate_gemini_answer", lambda **kwargs: "A black hole is a region of space.")

    response = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": "Explain black holes", "language": "en"},
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["source"] == "gemini"
    assert payload["decision"]["action"] == "answer_general_question"
    assert payload["decision"]["topic"] is None


def test_unknown_questions_explain_when_gemini_is_not_configured(monkeypatch) -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    monkeypatch.setattr(main_module, "gemini_is_configured", lambda: False)

    response = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": "What is sand?", "language": "en"},
    )

    assert response.status_code == 200, response.text
    assert "GEMINI_API_KEY" in response.json()["answer"]


def test_learning_agent_accepts_long_answer_in_conversation_history() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "What is sand?",
            "language": "en",
            "history": [{"role": "assistant", "content": "previous answer " * 100}],
        },
    )

    assert response.status_code == 200, response.text
    assert "GEMINI_API_KEY" in response.json()["answer"]


def test_learning_agent_scores_and_persists_chat_practice_answers() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    with SessionLocal() as db:
        progress = db.query(SkillProgress).filter(
            SkillProgress.student_id == student_id,
            SkillProgress.topic == "gravitation",
        ).one()
        progress.mastery = 40
        db.commit()

    question = "What is gravitation?"
    prompt = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": question, "language": "en"},
    )
    assert prompt.status_code == 200, prompt.text
    practice_question = build_lesson("gravitation", "en")["questions"][0]
    assert practice_question["choices"][1] == practice_question["answer"]
    answer_request_id = str(uuid4())
    correct = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "request_id": answer_request_id,
            "question": "B",
            "language": "en",
            "history": [
                {"role": "user", "content": question},
                {"role": "assistant", "content": prompt.json()["answer"]},
            ],
        },
    )

    assert correct.status_code == 200, correct.text
    assert "Correct!" in correct.json()["answer"]
    assert correct.json()["decision"]["mastery"] == 64
    assert correct.json()["decision"]["action"] == "assessment"
    assert any(tool["name"] == "evaluate_student_answer" for tool in correct.json()["tools"])
    repeated = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "request_id": answer_request_id,
            "question": "B",
            "language": "en",
            "history": [
                {"role": "user", "content": question},
                {"role": "assistant", "content": prompt.json()["answer"]},
            ],
        },
    )
    assert repeated.status_code == 200
    assert repeated.json() == correct.json()
    changed_request = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "request_id": answer_request_id,
            "question": "A",
            "language": "en",
            "history": [
                {"role": "user", "content": question},
                {"role": "assistant", "content": prompt.json()["answer"]},
            ],
        },
    )
    assert changed_request.status_code == 409

    with SessionLocal() as db:
        progress = db.query(SkillProgress).filter(
            SkillProgress.student_id == student_id,
            SkillProgress.topic == "gravitation",
        ).one()
        attempt = db.query(QuizAttempt).filter(
            QuizAttempt.student_id == student_id,
            QuizAttempt.topic == "gravitation",
        ).one()
        answer_event = db.query(LearningEvent).filter(
            LearningEvent.student_id == student_id,
            LearningEvent.event_type == "agent_answer",
        ).one()
        assert (progress.mastery, progress.attempts) == (64, 1)
        assert attempt.correct is True
        assert attempt.response == "B"
        assert db.query(QuizAttempt).filter(
            QuizAttempt.student_id == student_id,
            QuizAttempt.topic == "gravitation",
        ).count() == 1
        assert answer_event.score == 100

    second_prompt = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": question, "language": "en"},
    )
    wrong_answer = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "Sound",
            "language": "en",
            "history": [
                {"role": "user", "content": question},
                {"role": "assistant", "content": second_prompt.json()["answer"]},
            ],
        },
    )

    assert wrong_answer.status_code == 200, wrong_answer.text
    assert "Not quite." in wrong_answer.json()["answer"]
    assert "Try this question:" in wrong_answer.json()["answer"]
    assert wrong_answer.json()["decision"]["mastery"] == 38
    assert wrong_answer.json()["decision"]["action"] == "practice"
    with SessionLocal() as db:
        progress = db.query(SkillProgress).filter(
            SkillProgress.student_id == student_id,
            SkillProgress.topic == "gravitation",
        ).one()
        assert (progress.mastery, progress.attempts) == (38, 2)
        assert db.query(QuizAttempt).filter(
            QuizAttempt.student_id == student_id,
            QuizAttempt.topic == "gravitation",
            QuizAttempt.correct.is_(False),
        ).count() == 1


def test_learning_agent_evaluates_odia_answer_without_repeating_topic_keyword() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    first_question = build_lesson("fractions", "or")["questions"][0]["question"]
    prompt = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": first_question, "language": "or"},
    )
    assert prompt.status_code == 200, prompt.text

    answer = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "B",
            "language": "or",
            "history": [
                {"role": "user", "content": first_question},
                {"role": "assistant", "content": prompt.json()["answer"]},
            ],
        },
    )

    assert answer.status_code == 200, answer.text
    assert "ଠିକ୍ ଉତ୍ତର!" in answer.json()["answer"]
    assert answer.json()["decision"]["topic"] == "fractions"
    assert answer.json()["decision"]["mastery"] == 40
    with SessionLocal() as db:
        attempt = db.query(QuizAttempt).filter(
            QuizAttempt.student_id == student_id,
            QuizAttempt.topic == "fractions",
        ).one()
        assert attempt.correct is True


def test_student_learning_history_persists_and_is_isolated_by_authenticated_user() -> None:
    first_user = use_identity()
    first_student = create_profile(first_user)
    first_response = client.post(
        "/api/agent/ask",
        json={"student_id": first_student, "question": "What is gravitation?", "language": "en"},
    )
    assert first_response.status_code == 200
    first_history = client.get("/api/student/history")
    assert first_history.status_code == 200
    assert first_history.json()["student_id"] == first_student
    assert len(first_history.json()["events"]) == 1

    second_user = use_identity()
    second_student = create_profile(second_user)
    second_history = client.get("/api/student/history")
    assert second_history.status_code == 200
    assert second_history.json() == {"student_id": second_student, "events": []}


def test_student_learning_history_requires_profile_and_authentication() -> None:
    assert client.get("/api/student/history").status_code == 401
    use_identity()
    assert client.get("/api/student/history").status_code == 404


def test_learning_agent_does_not_invent_unsupported_answers() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "Explain black holes",
            "language": "en",
        },
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert "GEMINI_API_KEY" in payload["answer"]
    assert payload["decision"]["action"] == "clarify_topic"
    assert payload["tools"][1]["result"]["matched_topic"] is None


def test_learning_agent_uses_bounded_conversation_context_for_follow_up() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "Can you give an example?",
            "language": "en",
            "history": [{"role": "user", "content": "What is gravitation?"}],
        },
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["decision"]["topic"] == "gravitation"
    assert "force of attraction" in payload["answer"]


def test_learning_agent_does_not_use_context_for_unrelated_unsupported_question() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "Explain black holes",
            "language": "en",
            "history": [{"role": "user", "content": "What is gravitation?"}],
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["decision"]["action"] == "clarify_topic"


def test_learning_agent_uses_odia_curriculum_and_rejects_invalid_context() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "ଭଗ୍ନାଂଶ କ’ଣ?",
            "language": "or",
        },
    )
    assert response.status_code == 200, response.text
    assert "ସରଳ ବ୍ୟାଖ୍ୟା" in response.json()["answer"]
    assert "ଭଗ୍ନାଂଶ" in response.json()["answer"]

    too_many_messages = client.post(
        "/api/agent/ask",
        json={
            "student_id": student_id,
            "question": "What is gravity?",
            "history": [{"role": "user", "content": f"Question {index}"} for index in range(9)],
        },
    )
    assert too_many_messages.status_code == 422


def test_learning_agent_rejects_empty_question() -> None:
    user_id = use_identity()
    student_id = create_profile(user_id)
    response = client.post(
        "/api/agent/ask",
        json={"student_id": student_id, "question": "   ", "language": "en"},
    )
    assert response.status_code == 422


def test_fraction_quiz_accepts_equivalent_fraction_answers() -> None:
    result = evaluate_answers("fractions", {"1": "1/2"}, "en")

    assert result["results"][1]["correct_answer"] == "2/4"
    assert result["results"][1]["is_correct"] is True
    assert result["score"] == 50


def test_recommendations_choose_reteach_practice_and_advancement_paths() -> None:
    practice = build_recommendation("gravitation", 25, "en")
    assessment = build_recommendation("gravitation", 65, "en")
    challenge = build_recommendation("gravitation", 90, "en")
    assert practice["action"] == "practice"
    assert practice["topic_id"] == "gravitation"
    assert assessment["action"] == "assessment"
    assert challenge["action"] == "challenge"
