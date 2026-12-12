import os
import tempfile
import unittest

from app import create_app
from database.db import get_db
from tests.support import TEST_PASSWORD, create_account


class RateSetActivationTest(unittest.TestCase):
    def setUp(self):
        self.database = tempfile.mktemp(suffix=".db")
        self.app = create_app({"TESTING": True, "DATABASE": self.database, "SECRET_KEY": "test"})
        self.client = self.app.test_client()
        create_account(self.app, "clerk", "clerk@example.com", "payroll_clerk")
        token = self.client.get("/api/me").get_json()["csrf_token"]
        self.client.post("/api/login", json={"email": "clerk@example.com", "password": TEST_PASSWORD},
                         headers={"X-CSRF-Token": token})
        self.headers = {"X-CSRF-Token": self.client.get("/api/me").get_json()["csrf_token"]}

    def tearDown(self):
        if os.path.exists(self.database):
            os.unlink(self.database)

    def create(self, name, start, end=None):
        return self.client.post("/api/payroll-config", headers=self.headers, json={
            "name": name, "effective_from": start, "effective_to": end,
            "overtime_multiplier": "1.25", "overtime_threshold": "8",
            "deductions": [{"code": "TAX", "name": "Tax", "method": "percent", "value": "5"}],
        })

    def test_new_rate_set_is_active_and_verified(self):
        response = self.create("Rates 2026", "2026-01-01")
        self.assertEqual(response.status_code, 201)
        rate_set = response.get_json()["rate_set"]
        self.assertEqual((rate_set["status"], rate_set["verified"]), ("Active", 1))
        self.assertIsNotNone(rate_set["verified_by"])
        with self.app.app_context():
            db = get_db()
            self.assertEqual(db.execute("SELECT verified FROM overtime_rules").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT verified FROM deduction_rules").fetchone()[0], 1)

    def test_overlap_is_still_blocked(self):
        self.create("A", "2026-01-01", "2026-06-30")
        self.assertEqual(self.create("B", "2026-06-01", "2026-12-31").status_code, 409)

    def test_later_rate_set_does_not_deactivate_earlier_one(self):
        self.create("A", "2026-01-01", "2026-06-30")
        self.create("B", "2026-07-01")
        sets = self.client.get("/api/payroll-config").get_json()["rate_sets"]
        self.assertEqual(sorted(item["status"] for item in sets), ["Active", "Active"])


if __name__ == "__main__":
    unittest.main()
