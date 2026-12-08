# EduPredict database guide

Relationship: **users → students → predictions**, plus a separate **model_metrics** table.

## Option A – SQLite (default, nothing to install)
Just run `python app.py` in `backend/`. A file `backend/instance/edupredict.db` is created automatically, with the demo
login and 30 demo students on the very first start. Delete that file to start fresh. Older database files are upgraded
automatically (missing columns are added).

## Option B – PostgreSQL
1. Install PostgreSQL and create the database:
   `createdb -U postgres edupredict`
2. (Optional) create tables manually: `psql -U postgres -d edupredict -f database/schema.sql`
   – or skip this, the app creates them on start.
3. Install the PostgreSQL driver: `pip install -r requirements-postgres.txt`
4. Point the app at it, then start the backend:
   - Windows PowerShell: `$env:DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/edupredict"`
   - Linux/macOS: `export DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/edupredict"`
   - then `cd backend && python app.py`

## Hand-over SQL file: `edupredict_full.sql`
One file that creates all tables and loads the data. Run it in PostgreSQL:
`psql -U postgres -d edupredict -f database/edupredict_full.sql`
(it drops and recreates the EduPredict tables, so it is a fresh start).

It contains:
| Table | Rows | What |
|---|---|---|
| training_data | 6,606 | the full cleaned dataset the model was trained and tested on |
| students | 30 | demo students (fictional names) |
| predictions | 30 | real outputs of the trained model for those students |
| model_metrics | 1 | MAE, RMSE, R² of the saved model |
| users | 0 | empty – accounts are created by Register (the app adds the demo login on start) |
| contact_messages | 0 | messages from the Contact page |

Regenerate it after retraining: `python database/export_sql.py`.
Checked: loaded into a test database, 6,606 rows identical to `ml/dataset.csv`, every prediction linked to its student.

## Demo data
Added automatically on the first start. To add more: `cd backend && python seed_db.py 30`
(fictional names, values from the dataset, demo login `demo@edupredict.local / demo1234`).

## Tables
| Table | Purpose |
|---|---|
| users | login accounts (password stored as hash) and role |
| students | the 5 model inputs + roll no, name, class, subject |
| training_data | the cleaned dataset used to train and test the model |
| predictions | each saved prediction: score, confidence, risk, grade, model version, subject, the 5 inputs used, who made it, time |
| contact_messages | messages sent from the Contact page |
| model_metrics | MAE / RMSE / R² of each trained model version |

## Viva line
"We store students, predictions and model metrics in a relational database instead of browser storage, with
validation on every field and cascade delete so removing a student also removes their prediction history."
