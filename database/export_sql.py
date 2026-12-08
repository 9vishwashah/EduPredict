"""
Builds database/edupredict_full.sql  (tables + data) for hand-over / PostgreSQL.
Contents: training_data (all cleaned dataset rows), 30 demo students (fictional names),
their predictions (real model outputs), and the model_metrics row.

Usage:  python database/export_sql.py
"""
import json, random, sys
from datetime import datetime, timedelta
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ml"))
import predict as ml                                  # noqa: E402

FIRST = ["Aarav","Vivaan","Ananya","Diya","Ishaan","Kabir","Myra","Riya","Sai","Anika",
         "Arjun","Priya","Rohan","Neha","Karan","Simran","Aditya","Meera","Yash","Tanvi"]
LAST = ["Sharma","Verma","Patel","Iyer","Reddy","Nair","Gupta","Singh","Rao","Kulkarni"]
CLASSES = ["Semester 3 - Section A","Semester 4 - Section B","Semester 5 - Section A",
           "Semester 6 - Section B","Semester 5 - Section C"]
SUBJECTS = ["Mathematics","Physics","Computer Science","English","Chemistry","Economics"]
N_DEMO = 30


def q(v):                                              # SQL literal
    return "'" + str(v).replace("'", "''") + "'"


def batches(rows, n=500):
    for i in range(0, len(rows), n):
        yield rows[i:i + n]


def main():
    data = pd.read_csv(ROOT / "ml" / "dataset.csv")
    schema = (ROOT / "database" / "schema.sql").read_text()
    out = []
    out.append("-- EduPredict - full database script (PostgreSQL): tables + data\n"
               "-- Run:  psql -U postgres -d edupredict -f database/edupredict_full.sql\n"
               "-- WARNING: drops and recreates the EduPredict tables (fresh start).\n"
               "-- Data source: Kaggle 'Student Performance Factors' (SYNTHETIC), cleaned to 6,606 rows.\n"
               "-- Demo students have fictional names. The demo login (demo@edupredict.local / demo1234)\n"
               "-- is created automatically the first time the backend starts.\n")
    out.append("DROP TABLE IF EXISTS contact_messages CASCADE;\n"
               "DROP TABLE IF EXISTS predictions CASCADE;\nDROP TABLE IF EXISTS students CASCADE;\n"
               "DROP TABLE IF EXISTS model_metrics CASCADE;\nDROP TABLE IF EXISTS training_data CASCADE;\n"
               "DROP TABLE IF EXISTS users CASCADE;\n")
    out.append(schema)

    # training_data
    out.append("\n-- ===== training_data: %d rows =====" % len(data))
    cols = ["attendance","previous_score","study_hours","tutoring_sessions","access_to_resources","final_exam_score"]
    rows = [f"({r.attendance:g}, {r.previous_score:g}, {r.study_hours:g}, {r.tutoring_sessions:g}, "
            f"{q(r.access_to_resources)}, {r.final_exam_score:g})" for r in data.itertuples()]
    for b in batches(rows):
        out.append(f"INSERT INTO training_data ({', '.join(cols)}) VALUES\n" + ",\n".join(b) + ";")

    # demo students + predictions
    rng = random.Random(42)
    sample = data.sample(n=N_DEMO, random_state=42).reset_index(drop=True)
    stu, pred = [], []
    start = datetime(2026, 10, 1, 9, 0)
    for i, r in sample.iterrows():
        roll = f"CS{2401 + i}"
        name, cls, subj = rng.choice(FIRST) + " " + rng.choice(LAST), rng.choice(CLASSES), rng.choice(SUBJECTS)
        inputs = (f"{r.attendance:g}, {r.previous_score:g}, {r.study_hours:g}, "
                  f"{r.tutoring_sessions:g}, {q(r.access_to_resources)}")
        stu.append(f"({q(roll)}, {q(name)}, {q(cls)}, {q(subj)}, {inputs})")
        res = ml.predict_score({k: r[k] for k in ["attendance","previous_score","study_hours",
                                                  "tutoring_sessions","access_to_resources"]})
        ts = (start + timedelta(hours=i * 14 + rng.randint(0, 5))).strftime("%Y-%m-%d %H:%M:%S")
        pred.append(f"((SELECT id FROM students WHERE roll_no = {q(roll)}), {res['predicted_score']}, "
                    f"{res['confidence']}, {q(res['risk'])}, {q(res['grade'])}, {q(res['model_version'])}, "
                    f"{q(subj)}, {inputs}, {q(ts)})")
    out.append("\n-- ===== demo students (fictional names) =====")
    out.append("INSERT INTO students (roll_no, name, class_name, subject, attendance, previous_score, study_hours, "
               "tutoring_sessions, access_to_resources) VALUES\n" + ",\n".join(stu) + ";")
    out.append("\n-- ===== predictions made by the trained model for the demo students =====")
    out.append("INSERT INTO predictions (student_id, predicted_score, confidence, risk_level, grade, model_version, "
               "subject, attendance, previous_score, study_hours, tutoring_sessions, access_to_resources, created_at) VALUES\n"
               + ",\n".join(pred) + ";")

    # model metrics
    info = ml.get_model_info()
    out.append("\n-- ===== model_metrics =====")
    out.append("INSERT INTO model_metrics (model_name, model_version, mae, rmse, r2_score, trained_at) VALUES\n"
               f"({q(info['model_name'])}, {q(info['model_version'])}, {info['mae']:.4f}, {info['rmse']:.4f}, "
               f"{info['r2_score']:.4f}, {q(info['trained_at'].replace('T',' '))});")

    out.append("\n-- Quick checks:\n-- SELECT COUNT(*) FROM training_data;   -- 6606\n-- SELECT COUNT(*) FROM students;        -- 30\n"
               "-- SELECT COUNT(*) FROM predictions;     -- 30")
    (ROOT / "database" / "edupredict_full.sql").write_text("\n".join(out) + "\n")
    print("written database/edupredict_full.sql")


if __name__ == "__main__":
    main()
