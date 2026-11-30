from typing import Any

from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import DATABASE_URL, IS_VERCEL_DEPLOYMENT


class Base(DeclarativeBase):
    pass


def normalize_database_url(database_url: str) -> str:
    if database_url.startswith("postgres://"):
        return database_url.replace("postgres://", "postgresql+psycopg://", 1)
    if database_url.startswith("postgresql://"):
        return database_url.replace("postgresql://", "postgresql+psycopg://", 1)
    return database_url


database_url = normalize_database_url(DATABASE_URL)
engine_options: dict[str, Any] = {"pool_pre_ping": True}
if database_url.startswith("sqlite:"):
    engine_options["connect_args"] = {"check_same_thread": False}
elif IS_VERCEL_DEPLOYMENT:
    engine_options["poolclass"] = NullPool

engine = create_engine(database_url, **engine_options)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    student_columns = {column["name"] for column in inspect(engine).get_columns("students")}
    if "auth_user_id" not in student_columns:
        with engine.begin() as connection:
            connection.exec_driver_sql("ALTER TABLE students ADD COLUMN auth_user_id VARCHAR(128)")
    if "teacher_user_id" not in student_columns:
        with engine.begin() as connection:
            connection.exec_driver_sql("ALTER TABLE students ADD COLUMN teacher_user_id VARCHAR(128)")
    if "client_event_id" not in {column["name"] for column in inspect(engine).get_columns("learning_events")}:
        with engine.begin() as connection:
            connection.exec_driver_sql("ALTER TABLE learning_events ADD COLUMN client_event_id VARCHAR(36)")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_students_auth_user_id "
            "ON students (auth_user_id)"
        )
        connection.exec_driver_sql(
            "CREATE INDEX IF NOT EXISTS ix_students_teacher_user_id "
            "ON students (teacher_user_id)"
        )
        connection.exec_driver_sql(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_learning_events_client_event_id "
            "ON learning_events (client_event_id)"
        )
