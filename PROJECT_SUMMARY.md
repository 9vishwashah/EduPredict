# EduPredict – Project summary (all members)

## 1. Dataset
- Source: Kaggle "Student Performance Factors" (lainguyn123). **Synthetic data** – state this in the report.
- Cleaned to `ml/dataset.csv`: 6,606 rows, 6 columns, no missing values (1 impossible score of 101 removed).
- Inputs: attendance, previous_score, study_hours (per week), tutoring_sessions (per month), access_to_resources (Low/Medium/High).
- Target: final_exam_score.
- Why not the college files from sir: they were result sheets with only exam marks (no attendance or study hours),
  and the May 2020 sheet used a formula, not a real exam. Internal marks did not predict exam marks (R² ≈ 0).
- Reproduce: `ml/prepare_dataset.py`. Details: `ml/dataset_dictionary.md`, `ml/dataset_cleaning_report.txt`.

## 2. Machine learning (Member 3)
- Two models compared: Linear Regression and Random Forest. 80% train / 20% test, plus 5-fold cross-validation.
- Winner (lowest error): **Linear Regression**.

| Measure | Test set (20%) | 5-fold check |
|---|---|---|
| Within 3 marks of the real score | 97.7% | 97.2% |
| Average error (MAE) | 1.11 marks | 1.19 marks |
| R² (variation explained) | 0.711 | 0.629 |

- Compare with always guessing the class average: only 62% of guesses within 3 marks.
- A 97% R² is not possible: about 30% of the score is random noise in this synthetic data.
- Importance of each input (permutation importance): attendance 54.5%, weekly study hours 32.3%, previous score 4.8%,
  access to resources 4.6%, tutoring sessions 3.8%.
- `predict_score()` returns score, risk level, grade, confidence. `what_if()` compares before/after changes.
- Risk levels (tuned to this dataset's score range): At Risk < 63, Average 63–66, Good 67–71, Excellent 72+.
  (The old cutoffs below 40 would never trigger – no student scores below 55.)
- Confidence is a heuristic (not a statistical guarantee).

## 3. Database (Member 2)
- Tables: users, students, predictions, model_metrics, training_data (User → Students → Predictions).
- Validation on every student field, duplicate roll-number check, cascade delete of history.
- API: students CRUD, prediction history (list/delete/clear), save prediction from the predict page, model metrics saved at startup.
- SQLite by default; PostgreSQL via `DATABASE_URL` (see `database/README.md`, `database/schema.sql`).
- `backend/seed_db.py` adds demo students (fictional names).
- **Hand-over file `database/edupredict_full.sql`**: creates all tables and loads training_data (6,606 rows), 30 demo students,
  30 model predictions and the model metrics. Regenerate with `python database/export_sql.py`.

## 4. Login (Member 1)
- Register / log in with email + password; passwords stored as hashes (Werkzeug), login kept as a JWT (PyJWT, 24 h).
- All app pages and data routes require login; predicting without saving stays public (used by the home page).
- Profile edit, change password (checks the current one), delete account, log out.
- Demo login created on first start: demo@edupredict.local / demo1234.

## 5. Analytics, class-wise comparison and recommendations (Member 4)
- `/api/analytics` (filter by class and subject): summary, risk distribution, class-wise comparison
  (average predicted / previous score, attendance, study hours, risk counts, % at risk), subject comparison,
  predicted-score spread, average inputs per risk level, feature importance, averages from the training data,
  and auto-written insights. All numbers come from the database and the model.
- Recommendations engine (`ml/predict.py: recommend`): for each changeable factor (attendance, weekly study hours,
  tutoring, access to resources) it re-runs the trained model with a realistic improvement and ranks the actions by
  expected gain, plus the score with all changes together. Previous exam score is never suggested (it is in the past).
- Every At Risk / Average student gets a recommendation on the Analytics page (CSV export) and in their Students details.

## 6. Dashboard, what-if and testing (Member 5)
- Dashboard: real stats, 14-day prediction activity, risk distribution, class-wise averages, recent predictions,
  students needing attention, quick actions (including a CSV student report). The old demo numbers are gone.
- What-if panel on the Predict page: sliders for attendance, study hours, tutoring and access call `/api/what-if`.
- Tests: `tests/test_api.py` (61 checks: login, students, predictions, analytics, dashboard, contact, seeding,
  account deletion) and `tests/test_frontend.js` (8 checks on the website script). Both pass. All pages were also
  checked in a browser (desktop, phone width, light and dark mode) with no console errors.

## 7. Bugs fixed in the final round
- The website showed invented numbers and features (fake trends, "assignments"/"participation" factors,
  "frontend-only / no data leaves your browser" texts, fake logout and password change). All replaced with real data.
- Prediction history showed the student's *current* subject instead of the one predicted; predictions now store their
  subject and all 5 inputs.
- Student names were inserted into pages without escaping (a name like `<img onerror=…>` would run code). Fixed.
- Dark mode made the sidebar light-on-light (unreadable); wide tables stretched pages sideways; the phone-size top bar
  overflowed. Fixed.
- The 9 pages each carried a full copy of the CSS and JavaScript (~90 KB each, already out of sync). Now one shared
  `style.css` + `app.js`; pages are ~6 KB.
- The old database file format is upgraded automatically (missing columns are added on start).
- Students saved from the Predict page had no class; the form now asks for it.

## 8. Verified
- Backend + database: `python tests/test_api.py` – all 61 checks pass (Python 3.13, Flask 3.1, scikit-learn 1.9).
- Website script: `node tests/test_frontend.js` – all 8 checks pass.
- SQL hand-over file loads with 6,606 training rows, 30 students and 30 linked predictions.
