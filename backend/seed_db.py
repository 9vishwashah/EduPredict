"""
Fills the database with DEMO students for the viva (fictional names, input
values sampled from ml/dataset.csv) and one demo teacher login.
The backend already does this automatically on its very first start.
Safe to run more than once - existing roll numbers are skipped.

Usage:  cd backend && python seed_db.py [number_of_students]   (default 30)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import create_app                     # noqa: E402
from services import seed_service              # noqa: E402


def main(n=30):
    app = create_app({"AUTO_SEED": False})
    with app.app_context():
        added = seed_service.seed(n)
        print(f"Added {added} demo students (names are fictional).")
        print(f"Demo login: {seed_service.DEMO_EMAIL} / {seed_service.DEMO_PASSWORD}")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 30)
