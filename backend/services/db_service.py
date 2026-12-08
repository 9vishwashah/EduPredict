"""CRUD helpers (Member 2). All functions return model objects or None."""
import re

from sqlalchemy import inspect, text
from werkzeug.security import check_password_hash, generate_password_hash

from models import db, User, Student, Prediction, ModelMetric, ContactMessage


# ------------------------------------------------------- schema upgrade
def upgrade_schema():
    """db.create_all() never adds columns to a table that already exists. If the
    database file was made by an older version, add the missing columns here so
    old data keeps working (SQLite and PostgreSQL)."""
    insp = inspect(db.engine)
    for table in db.metadata.sorted_tables:
        if not insp.has_table(table.name):
            continue
        have = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name not in have:
                coltype = col.type.compile(dialect=db.engine.dialect)
                with db.engine.begin() as conn:
                    conn.execute(text(f'ALTER TABLE {table.name} ADD COLUMN {col.name} {coltype}'))


# ------------------------------------------------------------ validation
NUMERIC_RANGES = {"attendance": (0, 100), "previous_score": (0, 100),
                  "study_hours": (0, 80), "tutoring_sessions": (0, 30)}
ACCESS_LEVELS = ("Low", "Medium", "High")


def validate_student_data(data, require_all=False):
    """Returns a cleaned dict of the student fields present in `data`.
    Raises ValueError with a readable message for the first problem found."""
    clean = {}
    for f, (lo, hi) in NUMERIC_RANGES.items():
        if f not in data or data[f] in (None, ""):
            if require_all:
                raise ValueError(f"{f} is required")
            continue
        try:
            v = float(data[f])
        except (TypeError, ValueError):
            raise ValueError(f"{f} must be a number")
        if not lo <= v <= hi:
            raise ValueError(f"{f} must be between {lo} and {hi}")
        clean[f] = v
    if "access_to_resources" in data and data["access_to_resources"] not in (None, ""):
        level = str(data["access_to_resources"]).strip().capitalize()
        if level not in ACCESS_LEVELS:
            raise ValueError("access_to_resources must be Low, Medium or High")
        clean["access_to_resources"] = level
    elif require_all:
        raise ValueError("access_to_resources is required")
    for f in ("roll_no", "name", "class_name", "subject"):
        if f in data and data[f] is not None:
            clean[f] = str(data[f]).strip()
    return clean


# ------------------------------------------------------------------ users
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 6


def _check_password_rules(password):
    if len(password or "") < MIN_PASSWORD:
        raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")


def create_user(name, email, password, role="teacher"):
    name = (name or "").strip()
    email = (email or "").strip().lower()
    if not name:
        raise ValueError("Name is required")
    if not EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address")
    _check_password_rules(password)
    if User.query.filter_by(email=email).first():
        raise ValueError("Email already registered")
    user = User(name=name, email=email, role=(role or "teacher").strip() or "teacher",
                password_hash=generate_password_hash(password))
    db.session.add(user)
    db.session.commit()
    return user


def authenticate(email, password):
    """Returns the user if email + password match, else None."""
    user = User.query.filter_by(email=(email or "").strip().lower()).first()
    if user and check_password_hash(user.password_hash, password or ""):
        return user
    return None


def get_user(user_id):
    return db.session.get(User, user_id)


def update_user(user, data):
    if "name" in data:
        name = str(data["name"] or "").strip()
        if not name:
            raise ValueError("Name cannot be empty")
        user.name = name
    if "role" in data and str(data["role"] or "").strip():
        user.role = str(data["role"]).strip()[:30]
    if "email" in data:
        email = str(data["email"] or "").strip().lower()
        if not EMAIL_RE.match(email):
            raise ValueError("Enter a valid email address")
        other = User.query.filter_by(email=email).first()
        if other and other.id != user.id:
            raise ValueError("Email already registered")
        user.email = email
    db.session.commit()
    return user


def change_password(user, current, new):
    if not check_password_hash(user.password_hash, current or ""):
        raise ValueError("Current password is incorrect")
    _check_password_rules(new)
    user.password_hash = generate_password_hash(new)
    db.session.commit()


def delete_user(user):
    """Deletes the login only. Students and predictions are shared class data and stay."""
    Student.query.filter_by(user_id=user.id).update({"user_id": None})
    Prediction.query.filter_by(created_by=user.id).update({"created_by": None})
    db.session.delete(user)
    db.session.commit()


# ---------------------------------------------------------------- contact
def save_contact_message(data):
    clean = {}
    for f, limit in (("name", 100), ("email", 120), ("subject", 120), ("message", 5000)):
        v = str(data.get(f) or "").strip()
        if not v:
            raise ValueError(f"{f} is required")
        clean[f] = v[:limit]
    if not EMAIL_RE.match(clean["email"]):
        raise ValueError("Enter a valid email address")
    if len(clean["message"]) < 10:
        raise ValueError("Message should be at least 10 characters")
    msg = ContactMessage(**clean)
    db.session.add(msg)
    db.session.commit()
    return msg


def get_contact_messages():
    return ContactMessage.query.order_by(ContactMessage.created_at.desc()).all()


# --------------------------------------------------------------- students
def create_student(data, user_id=None):
    for f in ("roll_no", "name"):
        if not str(data.get(f) or "").strip():
            raise ValueError(f"{f} is required")
    clean = validate_student_data(data)
    if Student.query.filter_by(roll_no=clean["roll_no"]).first():
        raise ValueError("A student with this roll number already exists")
    student = Student(user_id=user_id,
                      **{f: clean.get(f) for f in Student.FIELDS})
    db.session.add(student)
    db.session.commit()
    return student


def upsert_student_from_prediction(data):
    """Find a student by roll_no (create if missing) and refresh their latest
    input values. Used when the predict page saves a result to history."""
    roll = (data.get("roll_no") or "").strip()
    if not roll:
        raise ValueError("roll_no is required to save a prediction")
    student = Student.query.filter_by(roll_no=roll).first()
    clean = validate_student_data(data)
    values = {f: clean[f] for f in Student.FIELDS if f in clean and f != "roll_no"}
    if student is None:
        if not data.get("name"):
            raise ValueError("name is required for a new student")
        student = Student(roll_no=roll, **values)
        db.session.add(student)
    else:
        for f, v in values.items():
            setattr(student, f, v)
    db.session.commit()
    return student


def get_student(student_id):
    return db.session.get(Student, student_id)


def get_all_students():
    return Student.query.order_by(Student.created_at.desc()).all()


def update_student(student_id, data):
    student = get_student(student_id)
    if not student:
        return None
    clean = validate_student_data(data)
    if "roll_no" in clean and clean["roll_no"] != student.roll_no and \
            Student.query.filter_by(roll_no=clean["roll_no"]).first():
        raise ValueError("A student with this roll number already exists")
    for f in Student.FIELDS:
        if f in clean:
            setattr(student, f, clean[f])
    db.session.commit()
    return student


def delete_student(student_id):
    student = get_student(student_id)
    if not student:
        return False
    db.session.delete(student)
    db.session.commit()
    return True


# ------------------------------------------------------------ predictions
def save_prediction(student_id, result, inputs=None, subject=None, user_id=None):
    """result = dict returned by ml.predict.predict_score(); inputs = the 5 model
    inputs used, stored with the prediction so history shows what was predicted."""
    inputs = inputs or {}
    if not subject:
        st = get_student(student_id)
        subject = st.subject if st else None
    pred = Prediction(student_id=student_id,
                      predicted_score=result["predicted_score"],
                      confidence=result.get("confidence"),
                      risk_level=result.get("risk"),
                      grade=result.get("grade"),
                      model_version=result.get("model_version"),
                      subject=(str(subject).strip() or None) if subject else None,
                      created_by=user_id,
                      **{f: inputs.get(f) for f in Prediction.INPUTS})
    db.session.add(pred)
    db.session.commit()
    return pred


def get_student_by_roll(roll_no):
    return Student.query.filter_by(roll_no=roll_no).first()


def get_prediction_history(student_id=None):
    q = Prediction.query
    if student_id is not None:
        q = q.filter_by(student_id=student_id)
    return q.order_by(Prediction.created_at.desc()).all()


def delete_prediction(prediction_id):
    pred = db.session.get(Prediction, prediction_id)
    if not pred:
        return False
    db.session.delete(pred)
    db.session.commit()
    return True


def clear_predictions():
    n = Prediction.query.delete()
    db.session.commit()
    return n


# ---------------------------------------------------------- model metrics
def save_model_metrics(info):
    """info = dict from ml.predict.get_model_info(). Skips if this version
    is already stored."""
    if ModelMetric.query.filter_by(model_version=info["model_version"]).first():
        return None
    m = ModelMetric(model_name=info["model_name"],
                    model_version=info["model_version"],
                    mae=info["mae"], rmse=info["rmse"], r2_score=info["r2_score"])
    db.session.add(m)
    db.session.commit()
    return m


def get_latest_model_metrics():
    return ModelMetric.query.order_by(ModelMetric.trained_at.desc()).first()
