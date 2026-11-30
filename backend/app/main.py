import json
import logging
import os
import secrets
from hmac import compare_digest
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from time import time
from typing import Any, Literal
from urllib.error import URLError

import jwt
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientError
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.agent import build_lesson, build_recommendation, evaluate_agent_answer, evaluate_answers, find_topic_for_question, format_agent_explanation, format_follow_up_question, load_curriculum, next_topic_for_student
from app.config import DATA_PATH
from app.database import SessionLocal, init_db
from app.gemini import GeminiProviderError, generate_gemini_answer, gemini_is_configured
from app.sarvam import SarvamProviderError, sarvam_is_configured, synthesize_sarvam
from app.models import LearningEvent, SkillProgress, Student, QuizAttempt
from app.schemas import AgentAskRequest, AssessRequest, CredentialLoginRequest, NotesRequest, SpeechRequest, StudentCreate, StudentLanguageUpdate, SyncRequest

app = FastAPI(title="SikhyaSetu AI", version="1.0.0")
logger = logging.getLogger(__name__)
bearer_scheme = HTTPBearer(auto_error=False)
DEMO_USER_ID = "local-demo-student"
DEMO_TEACHER_USER_ID = "local-demo-teacher"
DEMO_SESSION_TTL_SECONDS = 12 * 60 * 60
CREDENTIAL_TOKEN_ISSUER = "sikhyasetu"
CREDENTIAL_TOKEN_AUDIENCE = "sikhyasetu-users"
PRODUCTION_PASSWORD_MIN_LENGTH = 12
_demo_sessions: dict[str, tuple[float, dict[str, Any]]] = {}

allowed_origins = {
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
}
allowed_origins.update(
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
)
vercel_url = os.getenv("VERCEL_URL", "").strip()
if vercel_url:
    allowed_origins.add(vercel_url if "://" in vercel_url else f"https://{vercel_url}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(allowed_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@lru_cache(maxsize=4)
def _get_jwks_client(url: str) -> PyJWKClient:
    return PyJWKClient(url, cache_keys=True, timeout=5)


def local_demo_enabled() -> bool:
    return (
        os.getenv("APP_ENV", "production").lower() == "development"
        and os.getenv("DEMO_MODE", "false").lower() == "true"
    )


def is_local_request(request: Request) -> bool:
    client_host = request.client.host if request.client else ""
    return client_host in {"127.0.0.1", "::1", "localhost"}


def _credential_token_claims(token: str) -> dict[str, Any] | None:
    try:
        unverified_claims = jwt.decode(
            token,
            algorithms=["HS256"],
            options={"verify_signature": False, "verify_exp": False},
        )
    except jwt.InvalidTokenError:
        return None
    if unverified_claims.get("iss") != CREDENTIAL_TOKEN_ISSUER:
        return None

    secret = os.getenv("AUTH_JWT_SECRET", "").strip()
    if len(secret.encode("utf-8")) < 32:
        raise HTTPException(status_code=503, detail="Production credential sign-in is not configured.")
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience=CREDENTIAL_TOKEN_AUDIENCE,
            issuer=CREDENTIAL_TOKEN_ISSUER,
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=401, detail="Your sign-in session has expired.") from exc
    except jwt.InvalidTokenError as exc:
        logger.warning("Credential JWT validation failed: %s", type(exc).__name__)
        raise HTTPException(status_code=401, detail="The sign-in token is invalid.") from exc

    app_metadata = claims.get("app_metadata")
    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise HTTPException(status_code=401, detail="The sign-in token has no user identity.")
    if not isinstance(app_metadata, dict) or app_metadata.get("role") not in {"student", "teacher"}:
        raise HTTPException(status_code=401, detail="The sign-in token has an invalid portal role.")
    return claims


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Sign in is required.", headers={"WWW-Authenticate": "Bearer"})

    token = credentials.credentials
    demo_session = _demo_sessions.get(token)
    if demo_session is not None:
        expires_at, claims = demo_session
        if expires_at <= time():
            _demo_sessions.pop(token, None)
        elif local_demo_enabled() and is_local_request(request):
            return claims
        else:
            raise HTTPException(status_code=401, detail="Local demo access is not enabled for this request.")

    credential_claims = _credential_token_claims(token)
    if credential_claims is not None:
        return credential_claims

    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    if not supabase_url:
        raise HTTPException(status_code=503, detail="Supabase authentication is not configured on the server.")

    issuer = f"{supabase_url}/auth/v1"
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") == "HS256":
            jwt_secret = os.getenv("SUPABASE_JWT_SECRET", "")
            if not jwt_secret:
                raise HTTPException(status_code=503, detail="Configure an asymmetric Supabase signing key or SUPABASE_JWT_SECRET.")
            claims = jwt.decode(token, jwt_secret, algorithms=["HS256"], audience="authenticated", issuer=issuer)
        else:
            signing_key = _get_jwks_client(f"{supabase_url}/auth/v1/.well-known/jwks.json").get_signing_key_from_jwt(token)
            claims = jwt.decode(token, signing_key.key, algorithms=["ES256", "RS256"], audience="authenticated", issuer=issuer)
    except HTTPException:
        raise
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=401, detail="Your sign-in session has expired.") from exc
    except jwt.InvalidSignatureError as exc:
        logger.warning("Supabase JWT validation failed: invalid signature")
        raise HTTPException(
            status_code=401,
            detail="The sign-in token signature does not match this project's configured signing key.",
        ) from exc
    except jwt.InvalidIssuerError as exc:
        logger.warning("Supabase JWT validation failed: issuer mismatch")
        raise HTTPException(
            status_code=401,
            detail="The sign-in token was issued by a different Supabase project than the backend is configured for.",
        ) from exc
    except jwt.InvalidAudienceError as exc:
        logger.warning("Supabase JWT validation failed: audience mismatch")
        raise HTTPException(
            status_code=401,
            detail="The sign-in token has an audience the backend does not accept.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        logger.warning("Supabase JWT validation failed: %s", type(exc).__name__)
        raise HTTPException(status_code=401, detail="The sign-in token is invalid.") from exc
    except (PyJWKClientError, URLError, TimeoutError) as exc:
        raise HTTPException(status_code=503, detail="Supabase signing keys could not be reached.") from exc

    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise HTTPException(status_code=401, detail="The sign-in token has no user identity.")
    if claims.get("email_verified") is False:
        raise HTTPException(status_code=401, detail="Verify your email before continuing.")
    return claims


def require_teacher(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    app_metadata = current_user.get("app_metadata")
    if not isinstance(app_metadata, dict) or app_metadata.get("role") != "teacher":
        raise HTTPException(status_code=403, detail="This account is not authorized for the teacher portal.")
    return current_user


def require_student(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    app_metadata = current_user.get("app_metadata")
    role = app_metadata.get("role") if isinstance(app_metadata, dict) else None
    if role not in (None, "student"):
        raise HTTPException(status_code=403, detail="Teacher accounts cannot access the student portal.")
    return current_user


def get_owned_student(student_id: str, current_user: dict[str, Any], db: Session) -> Student:
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.auth_user_id == current_user["sub"],
    ).first()
    if student is None:
        raise HTTPException(status_code=404, detail="Student profile not found.")
    return student


@app.on_event("startup")
def startup_event() -> None:
    init_db()
    seed_default_student()


def seed_default_student() -> None:
    if os.getenv("SEED_DEMO_DATA", "false").lower() != "true":
        return
    db = SessionLocal()
    try:
        student = db.query(Student).filter(Student.id == "sunita").first()
        is_new_student = student is None
        if is_new_student:
            student = Student(
                id="sunita",
                name="Sunita",
                grade=9,
                language="or",
                home_language="Kui",
                region="Kandhamal",
                learning_goal="Understand core mathematics and science concepts with confidence and clarity.",
                coins=120,
                streak=5,
            )
            db.add(student)
            db.commit()

        for topic in load_curriculum():
            exists = db.query(SkillProgress).filter(
                SkillProgress.student_id == "sunita",
                SkillProgress.topic == topic["id"],
            ).first()
            if exists is None:
                db.add(SkillProgress(
                    student_id="sunita",
                    topic=topic["id"],
                    skill_name=topic["skill"],
                    mastery=35 if topic["id"] == "fractions" else (0 if topic["id"] == "gravitation" else 48),
                    attempts=1 if topic["id"] == "fractions" else 0,
                ))
        db.commit()

        if is_new_student:
            db.add(LearningEvent(student_id="sunita", event_type="profile_created", topic="overview", score=0, detail="Student profile created."))
            db.commit()
    finally:
        db.close()


def ensure_local_demo_profile(db: Session, display_name: str | None = None) -> Student:
    student = db.query(Student).filter(Student.id == DEMO_USER_ID).first()
    if student is not None and student.auth_user_id != DEMO_USER_ID:
        raise HTTPException(status_code=503, detail="The reserved local demo profile ID is already in use.")
    if student is None:
        student = Student(
            id=DEMO_USER_ID,
            auth_user_id=DEMO_USER_ID,
            name=display_name or "Asha (Demo)",
            grade=9,
            language="or",
            home_language="Odia",
            region="Kandhamal",
            learning_goal="Understand Class 9 mathematics and science with confidence.",
            coins=0,
            streak=1,
        )
        db.add(student)
        db.flush()
        db.add(LearningEvent(
            student_id=student.id,
            event_type="profile_created",
            topic="overview",
            score=0,
            detail="Isolated local demonstration profile created.",
        ))
    elif display_name and student.name != display_name:
        student.name = display_name
    for topic in load_curriculum():
        exists = db.query(SkillProgress).filter(
            SkillProgress.student_id == DEMO_USER_ID,
            SkillProgress.topic == topic["id"],
        ).first()
        if exists is None:
            db.add(SkillProgress(
                student_id=DEMO_USER_ID,
                topic=topic["id"],
                skill_name=topic["skill"],
                mastery=0,
            ))
    db.commit()
    db.refresh(student)
    return student


def ensure_local_teacher_demo_data(db: Session) -> None:
    demo_students = (
        {
            "id": "local-teacher-demo-learner-1",
            "auth_user_id": "local-teacher-demo-auth-1",
            "name": "Asha (Odia demo)",
            "language": "or",
            "home_language": "Odia",
            "topic_mastery": {"fractions": 38, "force": 71, "cell-structure": 57, "biodiversity": 64, "gravitation": 42},
            "event_topic": "fractions",
            "event_score": 72,
        },
        {
            "id": "local-teacher-demo-learner-2",
            "auth_user_id": "local-teacher-demo-auth-2",
            "name": "Rahul (English demo)",
            "language": "en",
            "home_language": "English",
            "topic_mastery": {"fractions": 68, "force": 44, "cell-structure": 76, "biodiversity": 59, "gravitation": 51},
            "event_topic": "force",
            "event_score": 58,
        },
    )
    topics = {topic["id"]: topic for topic in load_curriculum()}
    for demo in demo_students:
        student = db.query(Student).filter(Student.id == demo["id"]).first()
        if student is not None:
            if student.teacher_user_id != DEMO_TEACHER_USER_ID or student.auth_user_id != demo["auth_user_id"]:
                raise HTTPException(status_code=503, detail="A reserved local teacher demo profile ID is already in use.")
        else:
            student = Student(
                id=demo["id"],
                auth_user_id=demo["auth_user_id"],
                teacher_user_id=DEMO_TEACHER_USER_ID,
                name=demo["name"],
                grade=9,
                language=demo["language"],
                home_language=demo["home_language"],
                region="Kandhamal",
                learning_goal="Practise Class 9 mathematics and science in the selected learning language.",
                coins=45,
                streak=3,
            )
            db.add(student)
            db.flush()
            db.add(LearningEvent(
                student_id=student.id,
                event_type="assessment_completed",
                topic=demo["event_topic"],
                score=demo["event_score"],
                detail="Example activity for the isolated local teacher demo.",
            ))

        for topic_id, mastery in demo["topic_mastery"].items():
            progress = db.query(SkillProgress).filter(
                SkillProgress.student_id == student.id,
                SkillProgress.topic == topic_id,
            ).first()
            if progress is None:
                topic = topics[topic_id]
                db.add(SkillProgress(
                    student_id=student.id,
                    topic=topic_id,
                    skill_name=topic["skill"],
                    mastery=mastery,
                    attempts=1,
                ))
    db.commit()


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "SikhyaSetu AI",
        "ai_available": gemini_is_configured(),
    }


@app.post("/api/speech/synthesize")
def synthesize_speech(
    payload: SpeechRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    if payload.language != "or":
        raise HTTPException(status_code=422, detail="Sarvam speech is currently enabled for Odia only.")
    if not sarvam_is_configured():
        raise HTTPException(status_code=503, detail="Sarvam speech is not configured on the server.")
    try:
        audio = synthesize_sarvam(payload.text, payload.language)
    except SarvamProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"audio_base64": audio, "mime_type": "audio/wav"}


@app.post("/api/demo/session")
def create_local_demo_session(
    request: Request,
    role: Literal["student", "teacher"] = "student",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not local_demo_enabled() or not is_local_request(request):
        raise HTTPException(status_code=404, detail="Local demonstration access is unavailable.")

    user_id = DEMO_USER_ID
    if role == "teacher":
        ensure_local_teacher_demo_data(db)
        user_id = DEMO_TEACHER_USER_ID
    else:
        ensure_local_demo_profile(db)
    token = secrets.token_urlsafe(32)
    expires_at = time() + DEMO_SESSION_TTL_SECONDS
    claims = {
        "sub": user_id,
        "email": "demo@localhost",
        "app_metadata": {"role": role},
        "demo": True,
    }
    _demo_sessions[token] = (expires_at, claims)
    return {
        "access_token": token,
        "expires_at": expires_at,
        "user": {"id": user_id, "email": "demo@localhost", "app_metadata": {"role": role}},
    }


@app.post("/api/auth/login")
def login_with_credentials(
    payload: CredentialLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    local_login = local_demo_enabled() and is_local_request(request)

    role_settings = {
        "student": (os.getenv("STUDENT_LOGIN_USER_ID", ""), os.getenv("STUDENT_LOGIN_PASSWORD", "")),
        "teacher": (os.getenv("TEACHER_LOGIN_USER_ID", ""), os.getenv("TEACHER_LOGIN_PASSWORD", "")),
    }
    configured_user_id, configured_password = role_settings[payload.portal]
    if not configured_user_id or not configured_password:
        raise HTTPException(status_code=503, detail="Credential sign-in is not configured on the server.")

    auth_secret = ""
    if not local_login:
        auth_secret = os.getenv("AUTH_JWT_SECRET", "").strip()
        if len(auth_secret.encode("utf-8")) < 32:
            raise HTTPException(
                status_code=503,
                detail="Production credential sign-in requires an AUTH_JWT_SECRET with at least 32 characters.",
            )
        if len(configured_password) < PRODUCTION_PASSWORD_MIN_LENGTH:
            raise HTTPException(
                status_code=503,
                detail=f"Production account passwords must be at least {PRODUCTION_PASSWORD_MIN_LENGTH} characters.",
            )

    if not (
        compare_digest(payload.user_id.encode("utf-8"), configured_user_id.encode("utf-8"))
        and compare_digest(payload.password.encode("utf-8"), configured_password.encode("utf-8"))
    ):
        raise HTTPException(status_code=401, detail="The user ID or password is incorrect.")

    user_id = DEMO_USER_ID
    if payload.portal == "teacher":
        ensure_local_teacher_demo_data(db)
        user_id = DEMO_TEACHER_USER_ID
    else:
        ensure_local_demo_profile(db, "Biswasmita")

    expires_at = int(time()) + DEMO_SESSION_TTL_SECONDS
    claims = {
        "sub": user_id,
        "email": f"{payload.user_id}@localhost",
        "app_metadata": {"role": payload.portal},
    }
    if local_login:
        token = secrets.token_urlsafe(32)
        claims["demo"] = True
        _demo_sessions[token] = (expires_at, claims)
    else:
        now = int(time())
        claims.update({
            "iss": CREDENTIAL_TOKEN_ISSUER,
            "aud": CREDENTIAL_TOKEN_AUDIENCE,
            "iat": now,
            "exp": expires_at,
        })
        token = jwt.encode(claims, auth_secret, algorithm="HS256")
    return {
        "access_token": token,
        "expires_at": expires_at,
        "user": {"id": user_id, "email": claims["email"], "app_metadata": claims["app_metadata"]},
    }


@app.get("/api/auth/me")
def auth_identity(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    app_metadata = current_user.get("app_metadata")
    role = "teacher" if isinstance(app_metadata, dict) and app_metadata.get("role") == "teacher" else "student"
    return {
        "user_id": current_user["sub"],
        "email": current_user.get("email", ""),
        "role": role,
    }


def student_profile_response(student: Student, db: Session) -> dict[str, Any]:
    progress = db.query(SkillProgress).filter(
        SkillProgress.student_id == student.id
    ).order_by(SkillProgress.mastery).all()
    return {
        "student_id": student.id,
        "name": student.name,
        "grade": student.grade,
        "language": student.language,
        "home_language": student.home_language,
        "region": student.region,
        "learning_goal": student.learning_goal,
        "coins": student.coins,
        "streak": student.streak,
        "skills": [
            {
                "topic": item.topic,
                "skill_name": item.skill_name,
                "mastery": item.mastery,
                "attempts": item.attempts,
                "last_practiced": item.last_practiced.isoformat() if item.last_practiced else None,
            }
            for item in progress
        ],
    }


@app.get("/api/student/me")
def get_my_student(
    current_user: dict[str, Any] = Depends(require_student),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    student = db.query(Student).filter(Student.auth_user_id == current_user["sub"]).first()
    if student is None:
        raise HTTPException(status_code=404, detail="Student profile not found.")
    return student_profile_response(student, db)


@app.get("/api/student/history")
def get_my_learning_history(
    current_user: dict[str, Any] = Depends(require_student),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    student = db.query(Student).filter(Student.auth_user_id == current_user["sub"]).first()
    if student is None:
        raise HTTPException(status_code=404, detail="Student profile not found.")
    events = db.query(LearningEvent).filter(
        LearningEvent.student_id == student.id
    ).order_by(LearningEvent.created_at.desc(), LearningEvent.id.desc()).limit(50).all()
    return {
        "student_id": student.id,
        "events": [
            {
                "event_type": event.event_type,
                "topic": event.topic,
                "score": event.score,
                "created_at": event.created_at.isoformat(),
            }
            for event in events
        ],
    }


@app.patch("/api/student/language")
def update_student_language(
    payload: StudentLanguageUpdate,
    current_user: dict[str, Any] = Depends(require_student),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    student = db.query(Student).filter(Student.auth_user_id == current_user["sub"]).first()
    if student is None:
        raise HTTPException(status_code=404, detail="Student profile not found.")
    student.language = payload.language
    db.commit()
    return {"student_id": student.id, "language": student.language}


@app.post("/api/student/profile")
def save_student_profile(
    payload: StudentCreate,
    current_user: dict[str, Any] = Depends(require_student),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user_id = current_user["sub"]
    student = db.query(Student).filter(Student.auth_user_id == user_id).first()
    if student is None:
        if len(user_id) > 58:
            raise HTTPException(status_code=400, detail="The authenticated user ID is too long to create a profile.")
        student = Student(id=f"auth-{user_id}", auth_user_id=user_id)
        db.add(student)
    student.name = payload.name.strip()
    student.grade = payload.grade
    student.language = payload.language
    student.home_language = payload.home_language.strip()
    student.region = payload.region.strip()
    student.learning_goal = payload.learning_goal.strip()

    for topic in load_curriculum():
        exists = db.query(SkillProgress).filter(
            SkillProgress.student_id == student.id,
            SkillProgress.topic == topic["id"],
        ).first()
        if exists is None:
            db.add(SkillProgress(
                student_id=student.id,
                topic=topic["id"],
                skill_name=topic["skill"],
                mastery=0,
            ))
    db.commit()
    db.refresh(student)
    return {"student_id": student.id, "name": student.name, "language": student.language, "grade": student.grade}


@app.get("/api/student/{student_id}")
def get_student(
    student_id: str,
    current_user: dict[str, Any] = Depends(require_student),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    student = get_owned_student(student_id, current_user, db)
    return student_profile_response(student, db)


@app.get("/api/learning/next/{student_id}")
def next_learning(
    student_id: str,
    language: Literal["en", "or"] = "or",
    topic: str | None = None,
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_student),
) -> dict[str, Any]:
    get_owned_student(student_id, current_user, db)

    progress = db.query(SkillProgress).filter(SkillProgress.student_id == student_id).all()
    progress_map = {item.topic: item.mastery for item in progress}
    fallback = load_curriculum()[0]["id"]
    topic_id = topic or next_topic_for_student(progress_map, fallback)
    if topic_id not in {item["id"] for item in load_curriculum()}:
        raise HTTPException(status_code=404, detail="Learning topic not found")
    mastery = progress_map.get(topic_id, 35)
    recommendation = build_recommendation(topic_id, mastery, language)
    lesson = build_lesson(topic_id, language)
    return {
        "student_id": student_id,
        "topic": topic_id,
        "title": recommendation["topic"],
        "language": language,
        "mastery": mastery,
        "action": recommendation["action"],
        "reason": recommendation["reason"],
        "summary": recommendation["summary"],
        "lesson": lesson,
    }


@app.get("/api/lesson/{topic_id}")
def get_lesson(topic_id: str, language: Literal["en", "or"] = "or") -> dict[str, Any]:
    try:
        lesson = build_lesson(topic_id, language)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return lesson


def get_existing_agent_response(
    db: Session,
    student_id: str,
    request_id: str,
    request_payload: dict[str, Any],
) -> dict[str, Any] | None:
    event = db.query(LearningEvent).filter(LearningEvent.client_event_id == request_id).first()
    if event is None:
        return None
    if event.student_id != student_id or event.event_type not in {"agent_question", "agent_answer"}:
        raise HTTPException(status_code=409, detail="This learning request ID has already been used.")
    try:
        saved = json.loads(event.detail or "")
        if saved.get("idempotency_request") != request_payload:
            raise HTTPException(status_code=409, detail="This learning request ID was already used for different request data.")
        return saved["idempotency_response"]
    except HTTPException:
        raise
    except (json.JSONDecodeError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(status_code=500, detail="The saved learning response could not be recovered.") from exc


@app.post("/api/agent/ask")
def ask_learning_agent(
    payload: AgentAskRequest,
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_student),
) -> dict[str, Any]:
    student = get_owned_student(payload.student_id, current_user, db)

    request_id = str(payload.request_id) if payload.request_id else None
    request_payload = {
        "question": payload.question,
        "language": payload.language,
        "history": [{"role": message.role, "content": message.content} for message in payload.history],
    }
    if request_id:
        saved_response = get_existing_agent_response(db, student.id, request_id, request_payload)
        if saved_response is not None:
            return saved_response

    learner_progress = db.query(SkillProgress).filter(
        SkillProgress.student_id == payload.student_id
    ).order_by(SkillProgress.mastery).all()
    progress_map = {item.topic: item.mastery for item in learner_progress}
    history = [{"role": message.role, "content": message.content} for message in payload.history]

    target = find_topic_for_question(payload.question, history, payload.language)
    agent_event: LearningEvent | None = None
    is_agent_answer = False
    tools: list[dict[str, Any]] = [
        {
            "name": "inspect_learner_progress",
            "status": "completed",
            "result": {
                "student": student.name,
                "grade": student.grade,
                "learning_goal": student.learning_goal,
                "preferred_language": student.language,
                "weakest_topic": learner_progress[0].topic if learner_progress else None,
                "weakest_mastery": learner_progress[0].mastery if learner_progress else None,
            },
        },
        {
            "name": "search_local_curriculum",
            "status": "completed",
            "result": {
                "matched_topic": target["id"] if target else None,
                "query": payload.question,
            },
        },
    ]

    if target is None:
        if not gemini_is_configured() and payload.language == "or":
            response_text = (
                "ଏହି ପ୍ରଶ୍ନର ଉତ୍ତର ପାଇଁ ସାଧାରଣ AI ସେବା ସଜାଯାଇନାହିଁ। "
                "ବ୍ୟାକଏଣ୍ଡର backend/.env ରେ GEMINI_API_KEY ଯୋଡ଼ି ସର୍ଭର୍ ପୁଣି ଚାଲୁ କରନ୍ତୁ। "
                "ଏହା ପର୍ଯ୍ୟନ୍ତ ଭଗ୍ନାଂଶ, ବଳ ଓ ଗତି, କୋଷ, ଜୀବବିବିଧତା, କିମ୍ବା ମାଧ୍ୟାକର୍ଷଣ ବିଷୟରେ ପଚାରନ୍ତୁ।"
            )
        elif not gemini_is_configured():
            response_text = (
                "General AI answers are not enabled because the Gemini key is missing. "
                "Add GEMINI_API_KEY to backend/.env and restart the backend. "
                "Until then, ask about fractions, force and motion, cells, biodiversity, or gravitation."
            )
        elif payload.language == "or":
            response_text = (
                "ଏହି ପ୍ରଶ୍ନ ପାଇଁ ମୋ ପାଖରେ ଏଯାବତ୍ ପାଠ୍ୟ ବିଷୟବସ୍ତୁ ନାହିଁ। "
                "ଭଗ୍ନାଂଶ, ବଳ ଓ ଗତି, କୋଷ, ଜୀବବିବିଧତା, କିମ୍ବା ମାଧ୍ୟାକର୍ଷଣ ବିଷୟରେ ପଚାରନ୍ତୁ।"
            )
        else:
            response_text = (
                "I couldn't find a matching explanation in my local lesson library yet. "
                "Try asking about fractions, force and motion, cells, biodiversity, or gravitation."
            )
        decision: dict[str, Any] = {
            "action": "clarify_topic",
            "reason": (
                "ସମର୍ଥିତ ପାଠରେ ଏହି ପ୍ରଶ୍ନର ଉତ୍ତର ମିଳିଲା ନାହିଁ; ତେଣୁ ଅନୁମାନ କରି ଉତ୍ତର ଦିଆଯାଇନାହିଁ।"
                if payload.language == "or"
                else "No supported curriculum topic matched the question, so I did not invent an explanation."
            ),
            "topic": None,
        }
        tools.append({"name": "select_next_learning_action", "status": "completed", "result": decision})
        topic_id = "unmatched"

    else:
        lesson = build_lesson(target["id"], payload.language)
        mastery = progress_map.get(target["id"], 0)
        recommendation = build_recommendation(target["id"], mastery, payload.language)
        topic_id = target["id"]

        # ── Step 1: Check if student is answering a practice question from context ──
        # Look for the last assistant message that contained a follow-up question
        answer_evaluation: dict[str, Any] = {"is_answer": False}
        answered_question: dict[str, Any] | None = None
        if history:
            # Determine which practice question index was last asked
            last_assistant = next(
                (m["content"] for m in reversed(history) if m.get("role") == "assistant"),
                "",
            )
            practice = lesson["questions"]
            q_index = next(
                (idx for idx, q in enumerate(practice) if q["question"] in last_assistant),
                None,
            )
            if q_index is not None:
                answered_question = practice[q_index]
                answer_evaluation = evaluate_agent_answer(
                    target, payload.language, payload.question, q_index
                )

        tools.append({
            "name": "retrieve_lesson_explanation",
            "status": "completed",
            "result": {
                "topic": lesson["title"],
                "language": lesson["language"],
                "explanation": lesson["concept"],
            },
        })

        if answer_evaluation.get("is_answer"):
            # ── Answering mode: evaluate + reteach or advance ──
            assert answered_question is not None
            is_agent_answer = True
            is_correct = answer_evaluation["is_correct"]
            progress = db.query(SkillProgress).filter(
                SkillProgress.student_id == student.id,
                SkillProgress.topic == target["id"],
            ).first()
            if progress is None:
                progress = SkillProgress(
                    student_id=student.id,
                    topic=target["id"],
                    skill_name=target["skill"],
                    mastery=mastery,
                )
                db.add(progress)
            progress.mastery = max(
                0,
                min(100, int(round((progress.mastery * 0.6) + (int(is_correct) * 100 * 0.4)))),
            )
            progress.attempts += 1
            progress.last_practiced = datetime.now(timezone.utc).replace(tzinfo=None)
            mastery = progress.mastery
            recommendation = build_recommendation(target["id"], mastery, payload.language)
            db.add(QuizAttempt(
                student_id=student.id,
                topic=target["id"],
                question=answered_question["question"],
                response=payload.question,
                correct=is_correct,
            ))
            agent_event = LearningEvent(
                client_event_id=request_id,
                student_id=student.id,
                event_type="agent_answer",
                topic=target["id"],
                score=100 if is_correct else 0,
            )
            db.add(agent_event)

            feedback = answer_evaluation["feedback"]
            next_q = answer_evaluation.get("next_question", "")
            if next_q:
                response_text = f"{feedback}\n\n{next_q}"
            else:
                if payload.language == "or":
                    response_text = f"{feedback}\n\nଆପଣ ଏହି ବିଷୟ ଚାଙ୍ଗ ଭାବରେ ଶେଷ କଲେ। {recommendation['reason']}"
                else:
                    response_text = f"{feedback}\n\nYou have completed this topic's practice. {recommendation['reason']}"
            tools.append({
                "name": "evaluate_student_answer",
                "status": "completed",
                "result": {
                    "is_correct": answer_evaluation["is_correct"],
                    "correct_answer": answer_evaluation["correct_answer"],
                },
            })
        else:
            # ── Teaching mode: explain concept + pose first follow-up question ──
            explanation = format_agent_explanation(target, payload.language, student.grade)
            follow_up = format_follow_up_question(target, payload.language, 0)
            if follow_up:
                response_text = f"{explanation}\n\n---\n\n{follow_up}"
            else:
                response_text = explanation

        decision = {
            "action": recommendation["action"],
            "reason": recommendation["reason"],
            "topic": target["id"],
            "mastery": mastery,
        }
        tools.append({"name": "select_next_learning_action", "status": "completed", "result": decision})

    answer_source = "local_curriculum"
    if gemini_is_configured() and not is_agent_answer:
        lesson_context = ""
        mastery = None
        if target is not None:
            lesson = target.get("language", {}).get(payload.language, {})
            lesson_context = "\n".join(
                str(value)
                for value in (
                    lesson.get("title", target.get("title", "")),
                    lesson.get("summary", target.get("summary", "")),
                    lesson.get("concept", ""),
                )
                if value
            )
            mastery = progress_map.get(target["id"], 0)
        try:
            response_text = generate_gemini_answer(
                question=payload.question,
                language=payload.language,
                grade=student.grade,
                history=history,
                curriculum_context=lesson_context,
                mastery=mastery,
            )
        except GeminiProviderError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        if target is not None:
            follow_up = format_follow_up_question(target, payload.language, 0)
            if follow_up:
                response_text = f"{response_text}\n\n---\n\n{follow_up}"
        answer_source = "gemini"
        if target is None:
            decision = {
                "action": "answer_general_question",
                "reason": (
                    "ଏହି ଉତ୍ତର Gemini ଦେଇଛି; ଏହା ଶ୍ରେଣୀ ୯ ପାଠ୍ୟକ୍ରମର ଅଂଶ ହେବା ନିଶ୍ଚିତ ନୁହେଁ।"
                    if payload.language == "or"
                    else "Gemini answered this question; it is not necessarily part of the Class 9 curriculum."
                ),
                "topic": None,
            }
        tools.append({
            "name": "generate_gemini_response",
            "status": "completed",
            "result": {"provider": "Gemini", "model": os.getenv("GEMINI_MODEL", "gemini-2.5-flash")},
        })

    response = {
        "student_id": payload.student_id,
        "question": payload.question,
        "language": payload.language,
        "answer": response_text,
        "decision": decision,
        "tools": tools,
        "source": answer_source,
    }
    if not is_agent_answer:
        agent_event = LearningEvent(
            client_event_id=request_id,
            student_id=student.id,
            event_type="agent_question",
            topic=topic_id,
            detail=payload.question[:1000],
        )
        db.add(agent_event)
    if request_id:
        agent_event.detail = json.dumps({
            "idempotency_request": request_payload,
            "idempotency_response": response,
        }, ensure_ascii=False)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if not request_id:
            raise
        saved_response = get_existing_agent_response(db, student.id, request_id, request_payload)
        if saved_response is None:
            raise
        return saved_response
    return response


def record_assessment(
    student: Student,
    topic_id: str,
    language: str,
    answers: dict[str, Any],
    attempt_id: str,
    db: Session,
) -> tuple[dict[str, Any], bool]:
    def existing_result(event: LearningEvent) -> dict[str, Any]:
        if event.student_id != student.id or event.event_type != "assessment":
            raise HTTPException(status_code=409, detail="This assessment request ID has already been used.")
        if event.topic != topic_id:
            raise HTTPException(status_code=409, detail="This assessment request ID was already used for a different topic.")
        try:
            saved = json.loads(event.detail or "")
            stored_request = saved.get("idempotency_request")
            if stored_request is not None and stored_request != {
                "topic": topic_id,
                "language": language,
                "answers": answers,
            }:
                raise HTTPException(status_code=409, detail="This assessment request ID was already used for different answers.")
            return saved["idempotency_response"]
        except HTTPException:
            raise
        except (json.JSONDecodeError, KeyError, TypeError) as exc:
            raise HTTPException(status_code=500, detail="The saved assessment result could not be recovered.") from exc

    previous_attempt = db.query(LearningEvent).filter(
        LearningEvent.client_event_id == attempt_id
    ).first()
    if previous_attempt is not None:
        return existing_result(previous_attempt), True

    if topic_id not in {topic["id"] for topic in load_curriculum()}:
        raise HTTPException(status_code=404, detail="Learning topic not found.")
    questions = build_lesson(topic_id, language)["questions"]
    expected_answer_keys = {str(index) for index in range(len(questions))}
    if set(answers) != expected_answer_keys or any(len(answer) > 256 for answer in answers.values()):
        raise HTTPException(status_code=422, detail="Provide one valid answer for each question.")
    assessment = evaluate_answers(topic_id, answers, language)
    progress = db.query(SkillProgress).filter(
        SkillProgress.student_id == student.id,
        SkillProgress.topic == topic_id,
    ).first()
    if progress is None:
        progress = SkillProgress(student_id=student.id, topic=topic_id, skill_name="practice", mastery=35)
        db.add(progress)

    old_mastery = progress.mastery
    new_mastery = max(0, min(100, int(round((old_mastery * 0.6) + (assessment["score"] * 0.4)))))
    progress.mastery = new_mastery
    progress.attempts += 1
    progress.last_practiced = datetime.now(timezone.utc).replace(tzinfo=None)

    assessment_event = LearningEvent(
        client_event_id=attempt_id,
        student_id=student.id,
        event_type="assessment",
        topic=topic_id,
        score=assessment["score"],
    )
    db.add(assessment_event)

    for index, result in enumerate(assessment["results"]):
        db.add(QuizAttempt(
            student_id=student.id,
            topic=topic_id,
            question=result["question"],
            response=result["your_answer"],
            correct=result["is_correct"],
        ))

    student.coins += max(5, assessment["score"] // 10)
    student.streak += 1

    next_topic = next_topic_for_student(
        {
            entry.topic: entry.mastery
            for entry in db.query(SkillProgress).filter(SkillProgress.student_id == student.id).all()
        },
        topic_id,
    )
    next_progress = db.query(SkillProgress).filter(
        SkillProgress.student_id == student.id,
        SkillProgress.topic == next_topic,
    ).first()
    next_recommendation = build_recommendation(
        next_topic,
        next_progress.mastery if next_progress else new_mastery,
        language,
    )

    response = {
        "student_id": student.id,
        "topic": topic_id,
        "score": assessment["score"],
        "correct": assessment["correct"],
        "total": assessment["total"],
        "previous_mastery": old_mastery,
        "new_mastery": new_mastery,
        "next_recommendation": next_recommendation,
        "summary": assessment["recommendation"],
        "results": assessment["results"],
        "reteaching": build_lesson(topic_id, language)["concept"] if assessment["score"] < 100 else "",
    }
    assessment_event.detail = json.dumps({
        "idempotency_request": {
            "topic": topic_id,
            "language": language,
            "answers": answers,
        },
        "idempotency_response": response,
    }, ensure_ascii=False)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        previous_attempt = db.query(LearningEvent).filter(
            LearningEvent.client_event_id == attempt_id
        ).first()
        if previous_attempt is None:
            raise
        return existing_result(previous_attempt), True
    return response, False


@app.post("/api/assess/submit")
def submit_assessment(
    payload: AssessRequest,
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_student),
) -> dict[str, Any]:
    student = get_owned_student(payload.student_id, current_user, db)
    response, _ = record_assessment(
        student,
        payload.topic,
        payload.language,
        payload.answers,
        str(payload.attempt_id),
        db,
    )
    return response


@app.post("/api/notes/generate")
def create_notes(
    payload: NotesRequest,
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_student),
) -> dict[str, Any]:
    get_owned_student(payload.student_id, current_user, db)
    try:
        lesson = build_lesson(payload.topic, payload.language)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if payload.language == "or":
        note_text = (
            f"# {lesson['title']}\n\n"
            f"## ମୁଖ୍ୟ ଧାରଣା\n{lesson['concept']}\n\n"
            "## ସଂକ୍ଷିପ୍ତ ପୁନରାବୃତ୍ତି\n- ନିୟମିତ ଅଭ୍ୟାସ କରନ୍ତୁ\n- ସମାଧାନ ପୂର୍ବରୁ ଧାରଣା ବୁଝନ୍ତୁ\n- ଆବଶ୍ୟକ ହେଲେ ଶିକ୍ଷକଙ୍କ ସାହାଯ୍ୟ ନିଅନ୍ତୁ\n"
        )
    else:
        note_text = (
            f"# {lesson['title']}\n\n"
            f"## Core idea\n{lesson['concept']}\n\n"
            "## Quick recap\n- Practise regularly\n- Understand the concept before solving\n- Ask a teacher for help when needed\n"
        )
    return {
        "topic": payload.topic,
        "language": payload.language,
        "title": lesson["title"],
        "content": note_text,
    }


@app.post("/api/sync/pending")
def sync_pending(
    payload: SyncRequest,
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_student),
) -> dict[str, Any]:
    student = get_owned_student(payload.student_id, current_user, db)
    if payload.topic not in {topic["id"] for topic in load_curriculum()}:
        raise HTTPException(status_code=422, detail="The learning topic is not supported.")

    event_id = str(payload.event_id)
    if payload.event_type == "assessment_completed" and payload.answers is not None:
        result, duplicate = record_assessment(
            student,
            payload.topic,
            payload.language,
            payload.answers,
            event_id,
            db,
        )
        return {
            "status": "synced",
            "student_id": student.id,
            "event_type": "assessment",
            "duplicate": duplicate,
            "assessment": result,
        }

    existing = db.query(LearningEvent).filter(LearningEvent.client_event_id == event_id).first()
    if existing is not None:
        if existing.student_id != student.id or existing.event_type != payload.event_type:
            raise HTTPException(status_code=409, detail="This sync event ID has already been used.")
        if existing.topic != payload.topic or existing.score != payload.score or existing.detail != payload.detail:
            raise HTTPException(status_code=409, detail="This sync event ID was already used for different event data.")
        return {"status": "synced", "student_id": student.id, "event_type": payload.event_type, "duplicate": True}

    db.add(LearningEvent(
        client_event_id=event_id,
        student_id=student.id,
        event_type=payload.event_type,
        topic=payload.topic,
        score=payload.score,
        detail=payload.detail,
    ))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.query(LearningEvent).filter(LearningEvent.client_event_id == event_id).first()
        if existing is None or existing.student_id != student.id or existing.event_type != payload.event_type:
            raise HTTPException(status_code=409, detail="This sync event ID has already been used.")
        if existing.topic != payload.topic or existing.score != payload.score or existing.detail != payload.detail:
            raise HTTPException(status_code=409, detail="This sync event ID was already used for different event data.")
        return {"status": "synced", "student_id": student.id, "event_type": payload.event_type, "duplicate": True}
    return {"status": "synced", "student_id": student.id, "event_type": payload.event_type, "duplicate": False}


def teacher_dashboard_data(db: Session, teacher_user_id: str) -> dict[str, Any]:
    students = db.query(Student).filter(
        Student.auth_user_id.is_not(None),
        Student.teacher_user_id == teacher_user_id,
    ).all()
    student_ids = [student.id for student in students]

    if not students:
        return {
            "enrolled_students": 0,
            "active_learners": 0,
            "average_mastery": 0,
            "topic_performance": [],
            "need_attention": [],
            "recent_events": [],
            "students": [],
        }

    progress_rows = db.query(SkillProgress).filter(SkillProgress.student_id.in_(student_ids)).all()
    recent_events = db.query(LearningEvent).filter(
        LearningEvent.student_id.in_(student_ids)
    ).order_by(LearningEvent.created_at.desc()).limit(8).all()
    skill_mastery = [item.mastery for item in progress_rows]
    average_mastery = round(sum(skill_mastery) / len(skill_mastery), 2) if skill_mastery else 0
    active_cutoff = datetime.utcnow() - timedelta(days=30)
    active_ids = {
        row[0] for row in db.query(LearningEvent.student_id).filter(
            LearningEvent.student_id.in_(student_ids),
            LearningEvent.created_at >= active_cutoff,
        ).distinct().all()
    }
    topic_performance = db.query(
        SkillProgress.topic,
        func.avg(SkillProgress.mastery),
        func.count(SkillProgress.student_id),
    ).filter(
        SkillProgress.student_id.in_(student_ids)
    ).group_by(SkillProgress.topic).order_by(SkillProgress.topic).all()
    need_attention = []
    for student in students:
        best = db.query(SkillProgress).filter(
            SkillProgress.student_id == student.id
        ).order_by(SkillProgress.mastery).first()
        if best and best.mastery < 60:
            need_attention.append({"student_id": student.id, "name": student.name, "weak_skill": best.topic, "mastery": best.mastery})

    return {
        "enrolled_students": len(students),
        "active_learners": len(active_ids),
        "average_mastery": average_mastery,
        "topic_performance": [
            {"topic": topic, "average_mastery": round(average, 2), "student_count": count}
            for topic, average, count in topic_performance
        ],
        "need_attention": need_attention,
        "recent_events": [
            {
                "student_id": item.student_id,
                "event_type": item.event_type,
                "topic": item.topic,
                "score": item.score,
                "created_at": item.created_at.isoformat(),
            }
            for item in recent_events
        ],
        "students": [
            {
                "student_id": student.id,
                "name": student.name,
                "grade": student.grade,
                "language": student.language,
                "coins": student.coins,
                "streak": student.streak,
                "skills": [
                    {
                        "topic": skill.topic,
                        "skill_name": skill.skill_name,
                        "mastery": skill.mastery,
                        "attempts": skill.attempts,
                        "last_practiced": skill.last_practiced.isoformat() if skill.last_practiced else None,
                    }
                    for skill in sorted(student.skill_progress, key=lambda item: item.topic)
                ],
            }
            for student in students
        ],
    }


@app.get("/api/teacher/dashboard")
def teacher_dashboard(
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_teacher),
) -> dict[str, Any]:
    return teacher_dashboard_data(db, current_user["sub"])


@app.get("/api/teacher/summary")
def teacher_summary(
    db: Session = Depends(get_db),
    current_user: dict[str, Any] = Depends(require_teacher),
) -> dict[str, Any]:
    dashboard = teacher_dashboard_data(db, current_user["sub"])
    return {
        "total_students": dashboard["enrolled_students"],
        "average_mastery": dashboard["average_mastery"],
        "students_ready": sum(1 for student in dashboard["students"] if student["streak"] >= 3),
    }


seed_default_student()
