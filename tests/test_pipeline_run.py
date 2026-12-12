import os
import tempfile
import unittest

from app import create_app
from database.db import get_db
from tests.support import TEST_PASSWORD, create_account, create_employee


class PipelineRunTest(unittest.TestCase):
    def setUp(self):
        self.database = tempfile.mktemp(suffix=".db")
        self.app = create_app({"TESTING": True, "DATABASE": self.database, "SECRET_KEY": "test"})
        self.client = self.app.test_client()
        create_account(self.app, "clerk", "clerk@example.com", "payroll_clerk")
        self.employee_id = create_employee(self.app, "E-1", "Test Employee", "e1@example.com")

    def tearDown(self):
        if os.path.exists(self.database):
            os.unlink(self.database)

    def login(self):
        token = self.client.get("/api/me").get_json()["csrf_token"]
        response = self.client.post("/api/login", json={
            "email": "clerk@example.com", "password": TEST_PASSWORD}, headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, 200)
        return self.client.get("/api/me").get_json()["csrf_token"]

    def test_requires_login(self):
        self.assertEqual(self.client.post("/api/pipeline/run").status_code, 401)
        self.assertEqual(self.client.get("/pipeline/index.html").status_code, 302)

    def test_page_renders_for_clerk(self):
        self.login()
        response = self.client.get("/pipeline/index.html")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Run pipeline", response.data)

    def test_run_with_records(self):
        token = self.login()
        with self.app.app_context():
            db = get_db()
            db.execute("""INSERT INTO time_records (employee_id, work_date, time_in, time_out, break_minutes)
                          VALUES (?, '2026-01-05', '08:00', '17:00', 60)""", (self.employee_id,))
            db.commit()
        data = self.client.post("/api/pipeline/run", headers={"X-CSRF-Token": token}).get_json()
        names = [s["stage_name"] for s in data["stages"]]
        self.assertEqual(names, ["Acquire", "Validate", "Clean", "Store", "Process"])
        self.assertEqual(data["status"], "Completed")
        self.assertEqual(data["stages"][-1]["status"], "Skipped")  # no verified rate set
        self.assertEqual(len(data["workflow"]), 3)

    def test_run_without_records_fails_at_acquire(self):
        token = self.login()
        data = self.client.post("/api/pipeline/run", headers={"X-CSRF-Token": token}).get_json()
        self.assertEqual(data["status"], "Failed")
        self.assertEqual(data["stages"][0]["status"], "Failed")
        self.assertEqual(len(data["stages"]), 1)


if __name__ == "__main__":
    unittest.main()
