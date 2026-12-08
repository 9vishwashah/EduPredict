"""Demo data for the viva: one teacher login and 30 students with fictional names.
Their 5 input values are real rows sampled from ml/dataset.csv, and each gets one
prediction made by the trained model at seeding time."""
import random
from pathlib import Path

import pandas as pd

import predict as ml
from models import Student, User
from services import db_service as dbs

DEMO_EMAIL = "demo@edupredict.local"
DEMO_PASSWORD = "demo1234"
FIRST = ["Aarav", "Vivaan", "Ananya", "Diya", "Ishaan", "Kabir", "Myra", "Riya", "Sai", "Anika",
         "Arjun", "Priya", "Rohan", "Neha", "Karan", "Simran", "Aditya", "Meera", "Yash", "Tanvi"]
LAST = ["Sharma", "Verma", "Patel", "Iyer", "Reddy", "Nair", "Gupta", "Singh", "Rao", "Kulkarni"]
CLASSES = ["Semester 3 - Section A", "Semester 4 - Section B", "Semester 5 - Section A",
           "Semester 6 - Section B", "Semester 5 - Section C"]
SUBJECTS = ["Mathematics", "Physics", "Computer Science", "English", "Chemistry", "Economics"]
DATA = Path(__file__).resolve().parents[2] / "ml" / "dataset.csv"
INPUTS = ["attendance", "previous_score", "study_hours", "tutoring_sessions", "access_to_resources"]


def ensure_demo_user():
    user = User.query.filter_by(email=DEMO_EMAIL).first()
    if not user:
        user = dbs.create_user("Demo Teacher", DEMO_EMAIL, DEMO_PASSWORD, role="Teacher")
    return user


def seed(n=30, with_predictions=True):
    """Safe to run more than once: existing roll numbers are skipped.
    Returns the number of students added."""
    user = ensure_demo_user()
    rng = random.Random(42)
    rows = pd.read_csv(DATA).sample(n=n, random_state=42).to_dict("records")
    added = 0
    for i, r in enumerate(rows):
        roll = f"CS{2401 + i}"
        name, cls, subj = f"{rng.choice(FIRST)} {rng.choice(LAST)}", rng.choice(CLASSES), rng.choice(SUBJECTS)
        if dbs.get_student_by_roll(roll):
            continue
        inputs = {k: r[k] for k in INPUTS}
        st = dbs.create_student({"roll_no": roll, "name": name, "class_name": cls, "subject": subj, **inputs},
                                user_id=user.id)
        if with_predictions:
            dbs.save_prediction(st.id, ml.predict_score(inputs), inputs=inputs, subject=subj, user_id=user.id)
        added += 1
    return added


def seed_if_empty():
    if Student.query.first() is None:
        n = seed()
        print(f"[EduPredict] First start: added {n} demo students. Demo login: {DEMO_EMAIL} / {DEMO_PASSWORD}")
    else:
        ensure_demo_user()
