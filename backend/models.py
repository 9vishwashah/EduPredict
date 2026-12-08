"""SQLAlchemy models: User -> Students -> Predictions, plus ModelMetric."""
from datetime import datetime

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(30), nullable=False, default="teacher")
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    students = db.relationship("Student", backref="owner", lazy=True)

    def to_dict(self):
        return {"id": self.id, "name": self.name, "email": self.email,
                "role": self.role, "created_at": self.created_at.isoformat()}


class Student(db.Model):
    __tablename__ = "students"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)
    roll_no = db.Column(db.String(30), unique=True, nullable=False)
    name = db.Column(db.String(100), nullable=False)
    class_name = db.Column(db.String(60))
    subject = db.Column(db.String(60))
    attendance = db.Column(db.Float)
    previous_score = db.Column(db.Float)
    study_hours = db.Column(db.Float)
    tutoring_sessions = db.Column(db.Float)          # per month
    access_to_resources = db.Column(db.String(10))   # Low / Medium / High
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    predictions = db.relationship("Prediction", backref="student", lazy=True,
                                  cascade="all, delete-orphan")

    FIELDS = ["roll_no", "name", "class_name", "subject", "attendance",
              "previous_score", "study_hours", "tutoring_sessions",
              "access_to_resources"]

    def to_dict(self):
        d = {f: getattr(self, f) for f in self.FIELDS}
        d["id"] = self.id
        d["created_at"] = self.created_at.isoformat()
        return d


class Prediction(db.Model):
    __tablename__ = "predictions"
    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.id"), nullable=False)
    predicted_score = db.Column(db.Float, nullable=False)
    confidence = db.Column(db.Float)
    risk_level = db.Column(db.String(30))
    grade = db.Column(db.String(5))
    model_version = db.Column(db.String(80))
    # what was predicted: the subject and the 5 inputs at the time of prediction
    subject = db.Column(db.String(60))
    attendance = db.Column(db.Float)
    previous_score = db.Column(db.Float)
    study_hours = db.Column(db.Float)
    tutoring_sessions = db.Column(db.Float)
    access_to_resources = db.Column(db.String(10))
    created_by = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    INPUTS = ["attendance", "previous_score", "study_hours", "tutoring_sessions", "access_to_resources"]

    def to_dict(self):
        st = self.student
        return {"id": self.id, "student_id": self.student_id,
                "student_name": st.name if st else None,
                "roll_no": st.roll_no if st else None,
                "class_name": st.class_name if st else None,
                "subject": self.subject or (st.subject if st else None),
                "inputs": {f: getattr(self, f) for f in self.INPUTS},
                "predicted_score": self.predicted_score,
                "confidence": self.confidence, "risk": self.risk_level,
                "grade": self.grade, "model_version": self.model_version,
                "created_at": self.created_at.isoformat()}


class ModelMetric(db.Model):
    __tablename__ = "model_metrics"
    id = db.Column(db.Integer, primary_key=True)
    model_name = db.Column(db.String(60), nullable=False)
    model_version = db.Column(db.String(80))
    accuracy = db.Column(db.Float)          # not used for regression; kept per project spec
    mae = db.Column(db.Float)
    rmse = db.Column(db.Float)
    r2_score = db.Column(db.Float)
    trained_at = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {"id": self.id, "model_name": self.model_name,
                "model_version": self.model_version, "mae": self.mae,
                "rmse": self.rmse, "r2_score": self.r2_score,
                "trained_at": self.trained_at.isoformat()}


class ContactMessage(db.Model):
    """Messages sent from the Contact page."""
    __tablename__ = "contact_messages"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), nullable=False)
    subject = db.Column(db.String(120), nullable=False)
    message = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {"id": self.id, "name": self.name, "email": self.email, "subject": self.subject,
                "message": self.message, "created_at": self.created_at.isoformat()}


class TrainingRecord(db.Model):
    """The cleaned dataset used to train the model (one row = one student record)."""
    __tablename__ = "training_data"
    id = db.Column(db.Integer, primary_key=True)
    attendance = db.Column(db.Float, nullable=False)
    previous_score = db.Column(db.Float, nullable=False)
    study_hours = db.Column(db.Float, nullable=False)
    tutoring_sessions = db.Column(db.Float, nullable=False)
    access_to_resources = db.Column(db.String(10), nullable=False)
    final_exam_score = db.Column(db.Float, nullable=False)
