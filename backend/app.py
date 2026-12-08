"""
EduPredict - Flask API (ML model + database) that also SERVES the website.

Run:   python app.py        then open  http://127.0.0.1:5000

Public
  GET    /                         the website (frontend/index.html)
  GET    /api/health
  POST   /api/predict              predict only (add "save": true while logged in to store it)
  POST   /api/what-if              {"current": {...}, "changes": {...}}
  POST   /api/recommendations      model-based suggestions for a set of inputs
  GET    /api/model-info
  POST   /api/contact              store a message from the Contact page
  POST   /api/auth/register        {"name","email","password"} -> {"token","user"}
  POST   /api/auth/login           {"email","password"}        -> {"token","user"}

Login required  (header  Authorization: Bearer <token>)
  GET    /api/auth/me     PUT /api/auth/me     DELETE /api/auth/me
  POST   /api/auth/change-password
  GET    /api/students    POST /api/students
  GET    /api/students/<id>   PUT /api/students/<id>   DELETE /api/students/<id>
  GET    /api/students/<id>/recommendations
  GET    /api/predictions (optional ?student_id=)
  DELETE /api/predictions/<id>     DELETE /api/predictions   (clear all)
  GET    /api/analytics   (optional ?class_name=&subject=)
  GET    /api/dashboard
  GET    /api/contact

Predictions work even if the database part cannot start (e.g. a library is missing);
the other routes then answer "database not available".
"""
import sys
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

BACKEND_DIR = Path(__file__).resolve().parent
ROOT = BACKEND_DIR.parent
FRONTEND_DIR = ROOT / "frontend"
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(BACKEND_DIR))

import predict as ml  # noqa: E402

try:                                     # database part (needs Flask-SQLAlchemy + PyJWT)
    from config import Config            # noqa: E402
    from models import db                # noqa: E402
    from services import db_service as dbs  # noqa: E402
    from services import analytics_service as analytics  # noqa: E402
    from services import seed_service    # noqa: E402
    from auth import current_user, login_required, make_token  # noqa: E402
    DB_IMPORT_ERROR = None
except Exception as exc:                 # keep the ML API alive even if this fails
    Config = db = dbs = analytics = seed_service = None
    DB_IMPORT_ERROR = f"{type(exc).__name__}: {exc}"

    def current_user():
        return None

    def login_required(fn):
        return fn


def create_app(overrides=None):
    app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")
    app.json.sort_keys = False
    if Config:
        app.config.from_object(Config)
    if overrides:
        app.config.update(overrides)

    try:
        from flask_cors import CORS
        CORS(app)
    except ImportError:                  # fallback: allow the pages to call the API from anywhere
        @app.after_request
        def _cors(resp):
            resp.headers["Access-Control-Allow-Origin"] = "*"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
            resp.headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS"
            return resp

    # ---------------------------------------------------------- start-up
    app.config["DB_OK"] = False
    app.config["DB_ERROR"] = DB_IMPORT_ERROR
    if db is not None:
        try:
            db.init_app(app)
            with app.app_context():
                db.create_all()
                dbs.upgrade_schema()     # add columns that older database files lack
                try:                     # store the current model's metrics once
                    dbs.save_model_metrics(ml.get_model_info())
                except FileNotFoundError:
                    pass
                if app.config.get("AUTO_SEED") and not app.config.get("TESTING"):
                    seed_service.seed_if_empty()
            app.config["DB_OK"] = True
        except Exception as exc:
            app.config["DB_ERROR"] = f"{type(exc).__name__}: {exc}"
    if not app.config["DB_OK"]:
        print("[EduPredict] WARNING: database not available ->", app.config["DB_ERROR"])
        print("[EduPredict] Predictions still work; login, students and history need the database.")

    def db_required(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            if not app.config["DB_OK"]:
                return jsonify(error="Database not available: " + str(app.config["DB_ERROR"])), 503
            return fn(*a, **kw)
        return wrapper

    def body():
        return request.get_json(silent=True) or {}

    @app.errorhandler(404)
    def not_found(e):
        if request.path.startswith("/api/"):
            return jsonify(error="Not found"), 404
        return e

    @app.errorhandler(405)
    def bad_method(e):
        return jsonify(error="Method not allowed"), 405

    @app.errorhandler(500)
    def server_error(e):
        return jsonify(error="Internal server error. See the backend window for details."), 500

    # ------------------------------------------------------------ website
    @app.get("/")
    def home():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.get("/api/health")
    def health():
        return jsonify(status="ok", database=app.config["DB_OK"],
                       database_error=app.config["DB_ERROR"])

    # ------------------------------------------------------------ auth
    @app.post("/api/auth/register")
    @db_required
    def register():
        d = body()
        try:
            user = dbs.create_user(d.get("name"), d.get("email"), d.get("password"), d.get("role") or "Teacher")
        except ValueError as e:
            return jsonify(error=str(e)), 400
        return jsonify(token=make_token(user), user=user.to_dict()), 201

    @app.post("/api/auth/login")
    @db_required
    def login():
        d = body()
        user = dbs.authenticate(d.get("email"), d.get("password"))
        if not user:
            return jsonify(error="Wrong email or password"), 401
        return jsonify(token=make_token(user), user=user.to_dict())

    @app.get("/api/auth/me")
    @db_required
    @login_required
    def me():
        return jsonify(current_user().to_dict())

    @app.put("/api/auth/me")
    @db_required
    @login_required
    def update_me():
        try:
            return jsonify(dbs.update_user(current_user(), body()).to_dict())
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.delete("/api/auth/me")
    @db_required
    @login_required
    def delete_me():
        dbs.delete_user(current_user())
        return jsonify(deleted=True)

    @app.post("/api/auth/change-password")
    @db_required
    @login_required
    def change_password():
        d = body()
        try:
            dbs.change_password(current_user(), d.get("current_password"), d.get("new_password"))
        except ValueError as e:
            return jsonify(error=str(e)), 400
        return jsonify(changed=True)

    # ------------------------------------------------------------ ML
    @app.post("/api/predict")
    def api_predict():
        data = body()
        try:
            result = ml.predict_score(data)
        except ValueError as e:
            return jsonify(error=str(e)), 400
        except FileNotFoundError as e:
            return jsonify(error=str(e)), 500
        wants_save = data.get("save") or data.get("student_id") is not None
        if wants_save:
            if not app.config["DB_OK"]:
                return jsonify(error="Database not available: " + str(app.config["DB_ERROR"])), 503
            user = current_user()
            if user is None:
                return jsonify(error="Please log in to save predictions", auth_required=True), 401
            sid = data.get("student_id")
            if sid is None:
                try:
                    sid = dbs.upsert_student_from_prediction(data).id
                except ValueError as e:
                    return jsonify(error=str(e)), 400
            elif not dbs.get_student(sid):
                return jsonify(error="Student not found"), 404
            inputs, _ = ml.validate_input(data)
            result["prediction_id"] = dbs.save_prediction(sid, result, inputs=inputs,
                                                          subject=data.get("subject"), user_id=user.id).id
            result["student_id"] = sid
        return jsonify(result)

    @app.post("/api/what-if")
    def api_what_if():
        data = body()
        try:
            return jsonify(ml.what_if(data.get("current", {}), data.get("changes", {})))
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.post("/api/recommendations")
    def api_recommend():
        try:
            return jsonify(ml.recommend(body()))
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.get("/api/model-info")
    def api_model_info():
        try:
            info = ml.get_model_info()
            info["feature_importance"] = ml.get_feature_importance_for_chart()
            info["risk_bands"] = {"Excellent": "72 and above", "Good": "67 - 71",
                                  "Average": "63 - 66", "At Risk": "below 63"}
            return jsonify(info)
        except FileNotFoundError as e:
            return jsonify(error=str(e)), 500

    # ------------------------------------------------------- students
    @app.get("/api/students")
    @db_required
    @login_required
    def list_students():
        return jsonify(analytics.students_with_predictions(dbs.get_all_students()))

    @app.post("/api/students")
    @db_required
    @login_required
    def add_student():
        try:
            s = dbs.create_student(body(), user_id=current_user().id)
        except ValueError as e:
            return jsonify(error=str(e)), 400
        return jsonify(analytics.student_with_prediction(s)), 201

    @app.get("/api/students/<int:sid>")
    @db_required
    @login_required
    def get_one_student(sid):
        s = dbs.get_student(sid)
        return (jsonify(analytics.student_with_prediction(s)) if s
                else (jsonify(error="Student not found"), 404))

    @app.put("/api/students/<int:sid>")
    @db_required
    @login_required
    def edit_student(sid):
        try:
            s = dbs.update_student(sid, body())
        except ValueError as e:
            return jsonify(error=str(e)), 400
        return (jsonify(analytics.student_with_prediction(s)) if s
                else (jsonify(error="Student not found"), 404))

    @app.delete("/api/students/<int:sid>")
    @db_required
    @login_required
    def remove_student(sid):
        if dbs.delete_student(sid):
            return jsonify(deleted=True)
        return jsonify(error="Student not found"), 404

    @app.get("/api/students/<int:sid>/recommendations")
    @db_required
    @login_required
    def student_recommendations(sid):
        s = dbs.get_student(sid)
        if not s:
            return jsonify(error="Student not found"), 404
        try:
            return jsonify(ml.recommend({f: getattr(s, f) for f in analytics.INPUTS}))
        except ValueError as e:
            return jsonify(error="This student record is incomplete: " + str(e)), 400

    # ---------------------------------------------------- predictions
    @app.get("/api/predictions")
    @db_required
    @login_required
    def history():
        sid = request.args.get("student_id", type=int)
        return jsonify([p.to_dict() for p in dbs.get_prediction_history(sid)])

    @app.delete("/api/predictions/<int:pid>")
    @db_required
    @login_required
    def remove_prediction(pid):
        if dbs.delete_prediction(pid):
            return jsonify(deleted=True)
        return jsonify(error="Prediction not found"), 404

    @app.delete("/api/predictions")
    @db_required
    @login_required
    def clear_history():
        return jsonify(deleted=dbs.clear_predictions())

    # ----------------------------------------------- analytics / dashboard
    @app.get("/api/analytics")
    @db_required
    @login_required
    def api_analytics():
        return jsonify(analytics.build_analytics(request.args.get("class_name") or None,
                                                 request.args.get("subject") or None))

    @app.get("/api/dashboard")
    @db_required
    @login_required
    def api_dashboard():
        return jsonify(analytics.build_dashboard())

    # ------------------------------------------------------------ contact
    @app.post("/api/contact")
    @db_required
    def contact():
        try:
            return jsonify(dbs.save_contact_message(body()).to_dict()), 201
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.get("/api/contact")
    @db_required
    @login_required
    def contact_list():
        return jsonify([m.to_dict() for m in dbs.get_contact_messages()])

    return app


if __name__ == "__main__":
    application = create_app()
    print("\n  EduPredict is running.  Open  http://127.0.0.1:5000  in your browser.")
    print("  Demo login: demo@edupredict.local / demo1234   (or create your own account)\n")
    application.run(host="127.0.0.1", port=5000, debug=False)
