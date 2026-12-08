"""Run from the EduPredict folder:  python tests/test_api.py
Uses a temporary in-memory database, so your real data is untouched."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from app import create_app  # noqa: E402

app = create_app({"SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:", "TESTING": True, "AUTO_SEED": False})
c = app.test_client()
passed = 0


def check(label, cond):
    global passed
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        sys.exit(1)
    passed += 1


student = {"roll_no": "CS2431", "name": "Priya Mehta", "class_name": "Sem 5 - A",
           "subject": "Physics", "attendance": 82, "previous_score": 70,
           "study_hours": 10, "tutoring_sessions": 2, "access_to_resources": "Medium"}
features = {k: student[k] for k in ["attendance", "previous_score", "study_hours",
                                    "tutoring_sessions", "access_to_resources"]}

# ---------------------------------------------------------------- health / website
check("health ok + database on", c.get("/api/health").get_json()["database"] is True)
check("website served at /", c.get("/").status_code == 200)
check("login page served", c.get("/login.html").status_code == 200)
check("unknown api route -> json 404", c.get("/api/nope").get_json()["error"] == "Not found")

# ---------------------------------------------------------------- auth
check("students need login", c.get("/api/students").status_code == 401)
r = c.post("/api/auth/register", json={"name": "Asha Rao", "email": "Asha@Example.com", "password": "secret1"})
check("register", r.status_code == 201 and "token" in r.get_json())
check("email stored lower-case", r.get_json()["user"]["email"] == "asha@example.com")
check("duplicate email rejected", c.post("/api/auth/register", json={"name": "X", "email": "asha@example.com", "password": "secret1"}).status_code == 400)
check("short password rejected", c.post("/api/auth/register", json={"name": "X", "email": "x@y.com", "password": "123"}).status_code == 400)
check("bad email rejected", c.post("/api/auth/register", json={"name": "X", "email": "nope", "password": "secret1"}).status_code == 400)
check("wrong password -> 401", c.post("/api/auth/login", json={"email": "asha@example.com", "password": "bad"}).status_code == 401)
r = c.post("/api/auth/login", json={"email": "asha@example.com", "password": "secret1"})
check("login", r.status_code == 200)
H = {"Authorization": "Bearer " + r.get_json()["token"]}
check("bad token -> 401", c.get("/api/auth/me", headers={"Authorization": "Bearer abc"}).status_code == 401)
check("me", c.get("/api/auth/me", headers=H).get_json()["name"] == "Asha Rao")
check("update profile", c.put("/api/auth/me", headers=H, json={"name": "Asha R.", "role": "HOD"}).get_json()["role"] == "HOD")
check("change password: wrong current", c.post("/api/auth/change-password", headers=H, json={"current_password": "x", "new_password": "newpass1"}).status_code == 400)
check("change password", c.post("/api/auth/change-password", headers=H, json={"current_password": "secret1", "new_password": "newpass1"}).status_code == 200)
check("login with new password", c.post("/api/auth/login", json={"email": "asha@example.com", "password": "newpass1"}).status_code == 200)

# ---------------------------------------------------------------- students
r = c.post("/api/students", json=student, headers=H)
check("create student", r.status_code == 201)
check("new student has a live prediction", r.get_json()["prediction"]["risk"] in ("Excellent", "Good", "Average", "At Risk"))
sid = r.get_json()["id"]
check("duplicate roll_no rejected", c.post("/api/students", json=student, headers=H).status_code == 400)
check("list students", len(c.get("/api/students", headers=H).get_json()) == 1)
check("bad attendance rejected", c.put(f"/api/students/{sid}", headers=H, json={"attendance": 150}).status_code == 400)
check("bad access level rejected", c.put(f"/api/students/{sid}", headers=H, json={"access_to_resources": "Huge"}).status_code == 400)
check("get one student", c.get(f"/api/students/{sid}", headers=H).get_json()["tutoring_sessions"] == 2)
check("update student", c.put(f"/api/students/{sid}", headers=H, json={"attendance": 90}).get_json()["attendance"] == 90)
rec = c.get(f"/api/students/{sid}/recommendations", headers=H).get_json()
check("student recommendations", "recommendations" in rec and all(x["gain"] > 0 for x in rec["recommendations"]))

# ---------------------------------------------------------------- predict
r = c.post("/api/predict", json={**features, "student_id": sid}, headers=H)
check("predict + save", r.status_code == 200 and "prediction_id" in r.get_json())
check("save needs login", c.post("/api/predict", json={**features, "student_id": sid}).status_code == 401)
check("predict without saving (public)", "prediction_id" not in c.post("/api/predict", json=features).get_json())
check("bad input -> 400", c.post("/api/predict", json={**features, "attendance": 150}).status_code == 400)
check("missing field -> 400", c.post("/api/predict", json={"attendance": 80}).status_code == 400)
check("unknown student -> 404", c.post("/api/predict", json={**features, "student_id": 999}, headers=H).status_code == 404)
hist = c.get("/api/predictions", headers=H).get_json()
check("history has 1 row", len(hist) == 1)
check("history stores the inputs used", hist[0]["inputs"]["attendance"] == 82 and hist[0]["subject"] == "Physics")
w = c.post("/api/what-if", json={"current": features, "changes": {"attendance": 98}}).get_json()
check("what-if: more attendance raises score", w["score_change"] > 0)
check("what-if bad input -> 400", c.post("/api/what-if", json={"current": {}, "changes": {}}).status_code == 400)
check("recommendations (public)", "combined" in c.post("/api/recommendations", json=features).get_json())
mi = c.get("/api/model-info").get_json()
check("model-info works", "rmse" in mi and len(mi["feature_importance"]["labels"]) == 5)

# ---------------------------------------------------------------- analytics / dashboard
c.post("/api/students", headers=H, json={**student, "roll_no": "CS2432", "class_name": "Sem 6 - B",
                                         "attendance": 60, "study_hours": 5, "access_to_resources": "Low"})
a = c.get("/api/analytics", headers=H).get_json()
check("analytics: class comparison", len(a["class_comparison"]) == 2)
check("analytics: risk distribution totals", sum(a["risk_distribution"].values()) == 2)
check("analytics: dataset insights", a["dataset_insights"]["records"] == 6606)
check("analytics: recommendations for weak student", any(r["roll_no"] == "CS2432" for r in a["recommendations"]))
check("analytics: class filter", c.get("/api/analytics?class_name=Sem 6 - B", headers=H).get_json()["summary"]["students"] == 1)
d = c.get("/api/dashboard", headers=H).get_json()
check("dashboard stats", d["stats"]["students"] == 2 and d["stats"]["predictions_saved"] == 1)
check("dashboard activity has 14 days", len(d["activity"]["labels"]) == 14 and d["activity"]["counts"][-1] == 1)
check("analytics needs login", c.get("/api/analytics").status_code == 401)

# ---------------------------------------------------------------- delete / cascade
check("delete student", c.delete(f"/api/students/{sid}", headers=H).status_code == 200)
check("history cascades on delete", len(c.get("/api/predictions", headers=H).get_json()) == 0)
r = c.post("/api/predict", headers=H, json={**features, "save": True, "roll_no": "EE101", "name": "Test Student", "subject": "Physics"})
check("predict with save creates student + prediction", r.status_code == 200 and "prediction_id" in r.get_json())
check("save without roll_no -> 400", c.post("/api/predict", headers=H, json={**features, "save": True}).status_code == 400)
pid = c.get("/api/predictions", headers=H).get_json()[0]["id"]
check("delete one prediction", c.delete(f"/api/predictions/{pid}", headers=H).status_code == 200)
c.post("/api/predict", headers=H, json={**features, "save": True, "roll_no": "EE101", "name": "Test Student"})
check("clear all predictions", c.delete("/api/predictions", headers=H).get_json()["deleted"] >= 1)

# ---------------------------------------------------------------- contact
check("contact message saved", c.post("/api/contact", json={"name": "A", "email": "a@b.com", "subject": "Hi", "message": "Hello there team"}).status_code == 201)
check("contact validation", c.post("/api/contact", json={"name": "A", "email": "bad", "subject": "Hi", "message": "Hello there team"}).status_code == 400)
check("contact list (login)", len(c.get("/api/contact", headers=H).get_json()) == 1)

# ---------------------------------------------------------------- seed + delete account
with app.app_context():
    from services import seed_service
    added = seed_service.seed(10)
check("demo seed adds students", added == 10)
check("demo login works", c.post("/api/auth/login", json={"email": "demo@edupredict.local", "password": "demo1234"}).status_code == 200)
check("delete account", c.delete("/api/auth/me", headers=H).status_code == 200)
check("deleted account cannot log in", c.post("/api/auth/login", json={"email": "asha@example.com", "password": "newpass1"}).status_code == 401)
check("students kept after account delete", len(c.get("/api/students", headers={"Authorization": "Bearer " + c.post("/api/auth/login", json={"email": "demo@edupredict.local", "password": "demo1234"}).get_json()["token"]}).get_json()) == 12)

print(f"\nAll {passed} tests passed.")
