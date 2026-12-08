# EduPredict – Predictive Analytics in Education

Predicts a student's final exam score from 5 factors, flags academic risk, recommends what would help most,
and stores students and prediction history in a database. Teachers log in to use it.

## Team setup (first time on your computer)
**You need:** Python 3.10 or newer ([python.org](https://www.python.org/downloads/), tick **"Add Python to PATH"** while installing),
Git, and internet for the first start. Node.js is optional (only for `tests/test_frontend.js`).

1. Get the code: `git clone <repository-url>` then `cd EduPredict`
2. Windows: double-click **`run.bat`**. Mac/Linux: `bash run.sh`.
   (Manual: `pip install -r requirements.txt`, then `cd backend` and `python app.py`.)
3. Open **http://127.0.0.1:5000** and log in with **demo@edupredict.local / demo1234**.
4. Run the tests once and tell the team if anything fails: double-click **`run_tests.bat`**
   (or `python tests/test_api.py`).

Notes: your database (`backend/instance/`) is created on your computer and is **not** shared through Git, so every
member starts with the same 30 demo students. If your scikit-learn version differs, the model is retrained
automatically on the first start (about 20 seconds, same results). Get the latest changes with `git pull`.

## Run it
**Easiest (Windows):** double-click **`run.bat`**. It installs the libraries (first time, needs internet), starts the
backend and opens the website at **http://127.0.0.1:5000**. (Mac/Linux: `bash run.sh`.)

**Manual:**
1. `pip install -r requirements.txt`
2. `cd backend` then `python app.py`   (keep this window open)
3. Open **http://127.0.0.1:5000** in the browser. Always open the site from this address, not by double-clicking the HTML files.

**Log in** with the demo account **demo@edupredict.local / demo1234**, or click *Create an account*.
On its very first start the backend creates this demo login and 30 demo students (fictional names, input values taken
from the dataset, one model prediction each), so every page has data to show.

## Pages
| Page | What it does |
|---|---|
| Home | Project overview with a live sample prediction from the model |
| Log in / Create account | JWT login; passwords stored as hashes |
| Dashboard | Students, saved predictions, average score, at-risk count, 14-day activity, risk split, class-wise averages, students needing attention |
| Predict Performance | Predict for a new or existing student, model-ranked recommendations, **what-if simulator**, save to history |
| Analytics | Class and subject filters, class-wise comparison, risk breakdown by class, score spread, feature importance, what the training data shows, average inputs per risk level, **recommendations for every At Risk / Average student** (CSV export) |
| Students | Add / edit / delete / search / filter; live predicted score for every student; details with recommendations; CSV report |
| Model Information | Real metrics, model comparison (Linear Regression vs Random Forest), feature importance, risk levels |
| Prediction History | Every saved prediction with the inputs used at that time; filter, sort, delete, CSV export |
| Settings | Profile (saved in the database), display preferences, risk levels, change password, delete account |
| Contact | Message form (saved in the database) and FAQ |

## Folder guide
| Folder | What is inside |
|---|---|
| `frontend/` | the website: one HTML file per page, shared `assets/css/style.css` and `assets/js/app.js` |
| `backend/` | Flask API (`app.py`), login (`auth.py`), tables (`models.py`), database functions (`services/db_service.py`), analytics + recommendations (`services/analytics_service.py`), demo data (`services/seed_service.py`, `seed_db.py`) |
| `ml/` | dataset, training (`train.py`), prediction + recommendations (`predict.py`), saved model (`model.pkl`) and results (`metrics.json`) |
| `database/` | PostgreSQL schema + full SQL hand-over file + database guide |
| `tests/` | `test_api.py` (61 backend/database checks) and `test_frontend.js` (8 website-script checks) |

## Tests
Double-click **`run_tests.bat`**, or:
- `python tests/test_api.py`  (uses a temporary in-memory database; your data is untouched)
- `node tests/test_frontend.js`  (needs Node.js)

## The 5 input fields
attendance %, previous exam score %, weekly study hours, tutoring sessions per month, access to resources (Low/Medium/High).

## Risk levels (predicted score)
Excellent 72+ · Good 67–71 · Average 63–66 · At Risk below 63 (set from this dataset's score range; change in `ml/predict.py`).

## Results (for the report)
- 97.7% of test predictions within 3 marks of the real score (97.2% in 5-fold cross-validation)
- Average error (MAE) 1.11 marks; RMSE 1.95
- R² 0.71 on test data, 0.63 in 5-fold cross-validation
- Most important factors: attendance (54.5%), weekly study hours (32.3%)
- Model: Linear Regression (beat Random Forest)
- Data: Kaggle "Student Performance Factors" — **synthetic**, 6,606 rows after cleaning

## Retrain the model
`cd ml` then `python train.py` – reads `dataset.csv`, trains two models, saves the best one.
To rebuild the dataset from the raw Kaggle file: `python prepare_dataset.py`.
After retraining, restart the backend. To refresh the SQL hand-over file: `python database/export_sql.py`.

## API (all JSON)
Public: `POST /api/predict`, `POST /api/what-if`, `POST /api/recommendations`, `GET /api/model-info`, `GET /api/health`,
`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/contact`.
Login required (`Authorization: Bearer <token>`): `/api/auth/me` (GET/PUT/DELETE), `/api/auth/change-password`,
`/api/students` (+ `/<id>`, `/<id>/recommendations`), `/api/predictions`, `/api/analytics`, `/api/dashboard`, `GET /api/contact`.
Full list at the top of `backend/app.py`.

## If something goes wrong
| Problem | Fix |
|---|---|
| "Cannot reach the backend" / red banner | Backend not running. Double-click `run.bat`, wait for "EduPredict is running", then open http://127.0.0.1:5000 |
| Sent back to the login page | Your login expired (after 24 hours) or the account was deleted. Log in again |
| `python` is not recognized | Install Python from python.org and tick "Add Python to PATH" (or the script tries `py`) |
| First start takes ~20 seconds | Normal: if the saved model was built with another scikit-learn version, it is rebuilt automatically from `ml/dataset.csv` |
| Charts are empty boxes | Chart.js, fonts and icons load from the internet (CDN). Connect to the internet once |
| Start again with fresh demo data | Stop the backend, delete `backend/instance/edupredict.db`, start it again |
| Port 5000 busy | Close the other program using it (or other copies of the backend) and start again |
