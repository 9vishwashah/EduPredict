"""Analytics, class-wise comparison and recommendations (Member 4).

Every number here is computed from the database (students, saved predictions)
or from the trained model; nothing is invented.
  - "Live" prediction of a student = the trained model run on the student's
    current 5 inputs right now (so every complete student record has a risk level).
  - Saved predictions = rows in the predictions table (history).
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta

import predict as ml
from models import Prediction, Student

RISK_LEVELS = ["Excellent", "Good", "Average", "At Risk"]
INPUTS = ["attendance", "previous_score", "study_hours", "tutoring_sessions", "access_to_resources"]


def _inputs(student):
    return {f: getattr(student, f) for f in INPUTS}


def live_predictions(students):
    """{student_id: prediction dict or None} using one model call for all students."""
    preds = ml.predict_many([_inputs(s) for s in students])
    return {s.id: p for s, p in zip(students, preds)}


def student_with_prediction(student, pred=None, latest_saved=None):
    d = student.to_dict()
    if pred is None:
        pred = ml.predict_many([_inputs(student)])[0]
    d["prediction"] = pred
    d["latest_saved"] = latest_saved
    return d


def students_with_predictions(students):
    live = live_predictions(students)
    latest = {}
    for p in Prediction.query.order_by(Prediction.created_at.desc()).all():
        latest.setdefault(p.student_id, {"predicted_score": p.predicted_score, "risk": p.risk_level,
                                         "created_at": p.created_at.isoformat()})
    return [student_with_prediction(s, live[s.id], latest.get(s.id)) for s in students]


def _avg(values):
    vals = [v for v in values if v is not None]
    return round(sum(vals) / len(vals), 1) if vals else None


def _group_summary(rows, key):
    """rows = list of (student, prediction). Groups by student attribute `key`."""
    groups = defaultdict(list)
    for s, p in rows:
        groups[getattr(s, key) or "Not set"].append((s, p))
    out = []
    for name in sorted(groups):
        items = groups[name]
        rated = [p for _, p in items if p]
        risk = Counter(p["risk"] for p in rated)
        out.append({
            "name": name,
            "students": len(items),
            "avg_predicted": _avg([p["predicted_score"] for p in rated]),
            "avg_attendance": _avg([s.attendance for s, _ in items]),
            "avg_study_hours": _avg([s.study_hours for s, _ in items]),
            "avg_previous_score": _avg([s.previous_score for s, _ in items]),
            "risk_counts": {lvl: risk.get(lvl, 0) for lvl in RISK_LEVELS},
            "at_risk_pct": round(100 * risk.get("At Risk", 0) / len(rated), 1) if rated else 0,
        })
    return out


def _insight_texts(by_class, by_subject, factor_by_risk, rows):
    texts = []
    # only compare real classes with at least 2 students
    ranked = [c for c in by_class if c["avg_predicted"] is not None and c["name"] != "Not set" and c["students"] >= 2]
    if len(ranked) >= 2:
        best = max(ranked, key=lambda c: c["avg_predicted"])
        worst = min(ranked, key=lambda c: c["avg_predicted"])
        texts.append({"icon": "fa-ranking-star", "tone": "primary", "title": f"{best['name']} leads",
                      "text": f"Highest average predicted score ({best['avg_predicted']}) vs. lowest in "
                              f"{worst['name']} ({worst['avg_predicted']}), a gap of "
                              f"{round(best['avg_predicted'] - worst['avg_predicted'], 1)} marks."})
    risky = [c for c in ranked if c["risk_counts"]["At Risk"]]
    if risky:
        top = max(risky, key=lambda c: c["at_risk_pct"])
        texts.append({"icon": "fa-triangle-exclamation", "tone": "danger", "title": "Where to step in first",
                      "text": f"{top['name']} has the largest share of at-risk students "
                              f"({top['risk_counts']['At Risk']} of {top['students']}, {top['at_risk_pct']}%)."})
    ar, ex = factor_by_risk.get("At Risk"), factor_by_risk.get("Excellent") or factor_by_risk.get("Good")
    if ar and ex and ar["avg_attendance"] is not None and ex["avg_attendance"] is not None:
        texts.append({"icon": "fa-calendar-check", "tone": "teal", "title": "Attendance separates the groups",
                      "text": f"At-risk students attend {ar['avg_attendance']}% on average vs. "
                              f"{ex['avg_attendance']}% for {'Excellent' if factor_by_risk.get('Excellent') else 'Good'} "
                              f"students, and study {ar['avg_study_hours']} vs. {ex['avg_study_hours']} h/week."})
    if not texts and rows:
        texts.append({"icon": "fa-circle-info", "tone": "primary", "title": "Not enough groups yet",
                      "text": "Add students to more than one class to compare classes."})
    return texts


def build_analytics(class_name=None, subject=None):
    all_students = Student.query.all()
    classes = sorted({s.class_name for s in all_students if s.class_name})
    subjects = sorted({s.subject for s in all_students if s.subject})

    students = [s for s in all_students
                if (not class_name or s.class_name == class_name)
                and (not subject or s.subject == subject)]
    live = live_predictions(students)
    rows = [(s, live[s.id]) for s in students]
    rated = [(s, p) for s, p in rows if p]

    risk_dist = Counter(p["risk"] for _, p in rated)
    factor_by_risk = {}
    for lvl in RISK_LEVELS:
        grp = [s for s, p in rated if p["risk"] == lvl]
        if grp:
            factor_by_risk[lvl] = {
                "students": len(grp),
                "avg_attendance": _avg([s.attendance for s in grp]),
                "avg_previous_score": _avg([s.previous_score for s in grp]),
                "avg_study_hours": _avg([s.study_hours for s in grp]),
                "avg_tutoring": _avg([s.tutoring_sessions for s in grp]),
                "low_access_pct": round(100 * sum(s.access_to_resources == "Low" for s in grp) / len(grp), 1),
            }

    # score distribution (histogram of live predicted scores)
    edges = [0, 60, 63, 67, 72, 76, 80, 101]
    labels = ["<60", "60-62", "63-66", "67-71", "72-75", "76-79", "80+"]
    hist = [0] * len(labels)
    for _, p in rated:
        for i in range(len(labels)):
            if edges[i] <= p["predicted_score"] < edges[i + 1]:
                hist[i] += 1
                break

    # recommendations for every at-risk / average student (lowest score first)
    needs_help = sorted([(s, p) for s, p in rated if p["risk"] in ("At Risk", "Average")],
                        key=lambda sp: sp[1]["predicted_score"])
    recs = []
    for s, p in needs_help[:25]:
        r = ml.recommend(_inputs(s))
        recs.append({"student_id": s.id, "name": s.name, "roll_no": s.roll_no, "class_name": s.class_name,
                     "subject": s.subject, "predicted_score": p["predicted_score"], "risk": p["risk"],
                     "top_action": r["recommendations"][0] if r["recommendations"] else None,
                     "combined": r["combined"]})

    by_class = _group_summary(rows, "class_name")
    by_subject = _group_summary(rows, "subject")
    return {
        "filters": {"class_name": class_name, "subject": subject, "classes": classes, "subjects": subjects},
        "summary": {
            "students": len(students),
            "rated": len(rated),
            "avg_predicted": _avg([p["predicted_score"] for _, p in rated]),
            "at_risk": risk_dist.get("At Risk", 0),
            "avg_attendance": _avg([s.attendance for s in students]),
            "avg_study_hours": _avg([s.study_hours for s in students]),
        },
        "risk_distribution": {lvl: risk_dist.get(lvl, 0) for lvl in RISK_LEVELS},
        "score_histogram": {"labels": labels, "counts": hist},
        "class_comparison": by_class,
        "subject_comparison": by_subject,
        "factor_by_risk": factor_by_risk,
        "feature_importance": ml.get_feature_importance_for_chart(),
        "dataset_insights": ml.dataset_insights(),
        "recommendations": recs,
        "insights": _insight_texts(by_class, by_subject, factor_by_risk, rows),
    }


def build_dashboard(days=14):
    students = Student.query.all()
    live = live_predictions(students)
    rated = [p for p in live.values() if p]
    risk = Counter(p["risk"] for p in rated)
    preds = Prediction.query.order_by(Prediction.created_at.desc()).all()

    today = datetime.utcnow().date()
    start = today - timedelta(days=days - 1)
    per_day = defaultdict(list)
    for p in preds:
        d = p.created_at.date()
        if d >= start:
            per_day[d].append(p.predicted_score)
    day_list = [start + timedelta(days=i) for i in range(days)]

    by_class = _group_summary([(s, live[s.id]) for s in students], "class_name")
    at_risk = sorted([(s, live[s.id]) for s in students if live[s.id] and live[s.id]["risk"] == "At Risk"],
                     key=lambda sp: sp[1]["predicted_score"])
    model = ml.get_model_info()
    return {
        "stats": {
            "students": len(students),
            "predictions_saved": len(preds),
            "predictions_today": len(per_day.get(today, [])),
            "avg_predicted": _avg([p["predicted_score"] for p in rated]),
            "at_risk": risk.get("At Risk", 0),
            "at_risk_pct": round(100 * risk.get("At Risk", 0) / len(rated), 1) if rated else 0,
        },
        "activity": {
            "labels": [d.strftime("%d %b") for d in day_list],
            "counts": [len(per_day.get(d, [])) for d in day_list],
            "avg_score": [_avg(per_day.get(d, [])) for d in day_list],
        },
        "risk_distribution": {lvl: risk.get(lvl, 0) for lvl in RISK_LEVELS},
        "class_comparison": [{"name": c["name"], "avg_predicted": c["avg_predicted"],
                              "at_risk": c["risk_counts"]["At Risk"], "students": c["students"]} for c in by_class],
        "recent_predictions": [p.to_dict() for p in preds[:6]],
        "at_risk_students": [{"id": s.id, "name": s.name, "roll_no": s.roll_no, "class_name": s.class_name,
                              "predicted_score": p["predicted_score"], "attendance": s.attendance}
                             for s, p in at_risk[:6]],
        "model": {"name": model["model_name"], "version": model["model_version"],
                  "within_3_marks": model["within_3_marks"], "mae": model["mae"]},
    }
