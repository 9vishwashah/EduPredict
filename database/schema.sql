-- EduPredict - PostgreSQL schema (same structure as backend/models.py)
-- Usage:  psql -U postgres -d edupredict -f database/schema.sql
-- (The Flask app also creates these tables automatically via db.create_all().)

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role          VARCHAR(30)  NOT NULL DEFAULT 'teacher',
    created_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS students (
    id                  SERIAL PRIMARY KEY,
    user_id             INTEGER REFERENCES users(id),
    roll_no             VARCHAR(30)  NOT NULL UNIQUE,
    name                VARCHAR(100) NOT NULL,
    class_name          VARCHAR(60),
    subject             VARCHAR(60),
    attendance          DOUBLE PRECISION CHECK (attendance BETWEEN 0 AND 100),
    previous_score      DOUBLE PRECISION CHECK (previous_score BETWEEN 0 AND 100),
    study_hours         DOUBLE PRECISION CHECK (study_hours BETWEEN 0 AND 80),
    tutoring_sessions   DOUBLE PRECISION CHECK (tutoring_sessions BETWEEN 0 AND 30),
    access_to_resources VARCHAR(10) CHECK (access_to_resources IN ('Low','Medium','High')),
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS predictions (
    id              SERIAL PRIMARY KEY,
    student_id      INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    predicted_score DOUBLE PRECISION NOT NULL,
    confidence      DOUBLE PRECISION,
    risk_level      VARCHAR(30),
    grade           VARCHAR(5),
    model_version   VARCHAR(80),
    -- the subject and the 5 inputs used for this prediction
    subject             VARCHAR(60),
    attendance          DOUBLE PRECISION,
    previous_score      DOUBLE PRECISION,
    study_hours         DOUBLE PRECISION,
    tutoring_sessions   DOUBLE PRECISION,
    access_to_resources VARCHAR(10),
    created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS model_metrics (
    id            SERIAL PRIMARY KEY,
    model_name    VARCHAR(60) NOT NULL,
    model_version VARCHAR(80),
    accuracy      DOUBLE PRECISION,   -- unused for regression; kept per project spec
    mae           DOUBLE PRECISION,
    rmse          DOUBLE PRECISION,
    r2_score      DOUBLE PRECISION,
    trained_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS training_data (
    id                  SERIAL PRIMARY KEY,
    attendance          DOUBLE PRECISION NOT NULL CHECK (attendance BETWEEN 0 AND 100),
    previous_score      DOUBLE PRECISION NOT NULL CHECK (previous_score BETWEEN 0 AND 100),
    study_hours         DOUBLE PRECISION NOT NULL CHECK (study_hours BETWEEN 0 AND 80),
    tutoring_sessions   DOUBLE PRECISION NOT NULL CHECK (tutoring_sessions BETWEEN 0 AND 30),
    access_to_resources VARCHAR(10) NOT NULL CHECK (access_to_resources IN ('Low','Medium','High')),
    final_exam_score    DOUBLE PRECISION NOT NULL CHECK (final_exam_score BETWEEN 0 AND 100)
);

CREATE TABLE IF NOT EXISTS contact_messages (
    id         SERIAL PRIMARY KEY,
    name       VARCHAR(100) NOT NULL,
    email      VARCHAR(120) NOT NULL,
    subject    VARCHAR(120) NOT NULL,
    message    TEXT         NOT NULL,
    created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_predictions_student ON predictions(student_id);
CREATE INDEX IF NOT EXISTS idx_predictions_created ON predictions(created_at);
