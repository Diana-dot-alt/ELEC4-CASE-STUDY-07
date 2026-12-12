import os
import re

import click
from flask import Flask, jsonify, redirect, render_template, request, session
from werkzeug.security import generate_password_hash

from config import Config
from database.db import close_db, get_db, init_db
from routes.auth_routes import auth_bp
from routes.employee_routes import employee_bp
from routes.payroll_routes import payroll_bp
from routes.payout_routes import payout_bp
from routes.payslip_routes import payslip_bp
from routes.pipeline_routes import pipeline_bp
from routes.report_routes import report_bp
from routes.time_record_routes import time_record_bp
from routes.api_routes import api_bp


def create_app(test_config=None):
    app = Flask(__name__, template_folder="templates", static_folder="static")
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    app.secret_key = app.config["SECRET_KEY"]
    app.teardown_appcontext(close_db)

    init_db(app)

    @app.before_request
    def ensure_csrf_token():
        from flask import session
        if "csrf_token" not in session:
            import secrets
            session["csrf_token"] = secrets.token_hex(32)

    @app.after_request
    def no_store(response):
        if response.mimetype == "text/html" or request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    app.register_blueprint(auth_bp)
    app.register_blueprint(employee_bp)
    app.register_blueprint(time_record_bp)
    app.register_blueprint(payroll_bp)
    app.register_blueprint(payslip_bp)
    app.register_blueprint(payout_bp)
    app.register_blueprint(report_bp)
    app.register_blueprint(api_bp)
    app.register_blueprint(pipeline_bp)

    @app.cli.command("create-admin")
    def create_admin():
        """Create the first HR / Payroll Clerk account for system administration."""
        db = get_db()
        if db.execute("SELECT COUNT(*) FROM users WHERE role='payroll_clerk'").fetchone()[0]:
            raise click.ClickException(
                "An HR / Payroll Clerk account already exists. Ask an existing administrator to create accounts."
            )
        email = click.prompt("Administrator email").strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise click.ClickException("Enter a valid email address.")
        password = click.prompt("Password", hide_input=True, confirmation_prompt=True)
        if len(password) < 12 or len(password) > 128:
            raise click.ClickException("Password must contain 12 to 128 characters.")
        db.execute(
            """INSERT INTO users (username, email, password_hash, role)
               VALUES (?, ?, ?, 'payroll_clerk')""",
            (email, email, generate_password_hash(password)),
        )
        db.commit()
        click.echo("HR / Payroll Clerk account created.")

    def require_page_role(*roles):
        if not session.get("user_id"):
            return redirect("/")
        user = get_db().execute(
            "SELECT role, is_active FROM users WHERE id = ?",
            (session["user_id"],),
        ).fetchone()
        if not user or not user["is_active"]:
            session.clear()
            return redirect("/")
        if roles and user["role"] not in roles:
            target = "/portal/index.html" if user["role"] == "employee" else "/dashboard.html"
            return redirect(target)
        return None

    def render_employee_portal(section):
        denied = require_page_role("employee")
        if denied:
            return denied
        return render_template("portal/index.html", active_section=section)

    @app.get("/")
    def login_page():
        return render_template("login.html", admin_login=False)

    @app.get("/admin")
    def admin_login_page():
        if session.get("user_id"):
            if session.get("role") == "payroll_clerk":
                return redirect("/employees/index.html")
            return redirect("/dashboard.html")
        return render_template("login.html", admin_login=True)

    @app.get("/dashboard.html")
    def dashboard_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("dashboard.html")

    @app.get("/employees/index.html")
    def employees_page():
        if not session.get("user_id"):
            return redirect("/admin?next=/employees/index.html")
        user = get_db().execute(
            "SELECT role, is_active FROM users WHERE id = ?",
            (session["user_id"],),
        ).fetchone()
        if not user or not user["is_active"]:
            session.clear()
            return redirect("/admin?next=/employees/index.html")
        if user["role"] != "payroll_clerk":
            return redirect("/dashboard.html")
        return render_template("employees/index.html")

    @app.get("/time_records/index.html")
    def time_records_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("time_records/index.html")

    @app.get("/rates/index.html")
    def rates_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("rates/index.html")

    @app.get("/payroll/index.html")
    def payroll_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("payroll/index.html")

    @app.get("/payroll/review.html")
    def review_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("payroll/review.html")

    @app.get("/payroll/payslips.html")
    def payslips_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("payroll/payslips.html")

    @app.get("/reports/index.html")
    def reports_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("reports/index.html")

    @app.get("/pipeline/index.html")
    def pipeline_page():
        denied = require_page_role("payroll_clerk")
        if denied:
            return denied
        return render_template("pipeline/index.html")

    @app.get("/portal/index.html")
    def portal_page():
        return render_employee_portal("overview")

    @app.get("/portal/time-records.html")
    def portal_time_records_page():
        return render_employee_portal("time-records")

    @app.get("/portal/payslips.html")
    def portal_payslips_page():
        return render_employee_portal("payslips")

    @app.get("/portal/profile.html")
    def portal_profile_page():
        return render_employee_portal("profile")

    @app.errorhandler(404)
    def not_found(error):
        if os.environ.get("FLASK_ENV") == "development":
            return jsonify({"success": False, "error": "Resource not found"}), 404
        return jsonify({"success": False, "error": "Resource not found"}), 404

    @app.errorhandler(500)
    def internal_error(error):
        return jsonify({"success": False, "error": "Internal server error"}), 500

    return app


app = create_app()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=app.config["DEBUG"])