from datetime import date
from decimal import Decimal, InvalidOperation

from flask import Blueprint, jsonify, request, session

from database.db import get_db
from routes.auth_routes import csrf_required, login_required, role_required
from services.holiday_api_service import HolidayApiService


api_bp = Blueprint("api", __name__, url_prefix="/api")


@api_bp.get("/dashboard")
@login_required
@role_required("payroll_clerk")
def dashboard():
    db = get_db()
    total_employees = db.execute("SELECT COUNT(*) FROM employees").fetchone()[0]
    pending = db.execute("SELECT COUNT(*) FROM payroll_runs WHERE status='Submitted'").fetchone()[0]
    approved = db.execute("SELECT COUNT(*) FROM payroll_runs WHERE status='Approved'").fetchone()[0]
    totals = db.execute(
        "SELECT COALESCE(SUM(total_gross),'0'), COALESCE(SUM(total_deductions),'0'), COALESCE(SUM(total_net),'0') FROM payroll_runs"
    ).fetchone()
    approved_gross = db.execute(
        "SELECT COALESCE(SUM(total_gross),'0') FROM payroll_runs WHERE status='Approved'"
    ).fetchone()[0]
    return jsonify({
        "success": True,
        "dashboard": {
            "total_employees": total_employees,
            "pending_approvals": pending,
            "approved_runs": approved,
            "total_gross": totals[0],
            "total_deductions": totals[1],
            "total_net": totals[2],
            "approved_gross": approved_gross,
        },
    })


@api_bp.get("/payroll-config")
@login_required
@role_required("payroll_clerk")
def get_config():
    db = get_db()
    sets = db.execute("SELECT * FROM payroll_rate_sets ORDER BY effective_from DESC").fetchall()
    rate_sets = []
    for row in sets:
        rate_set = dict(row)
        rate_set["overtime_rules"] = [
            dict(rule) for rule in db.execute(
                "SELECT * FROM overtime_rules WHERE rate_set_id=? ORDER BY id",
                (row["id"],),
            ).fetchall()
        ]
        rate_set["deduction_rules"] = [
            dict(rule) for rule in db.execute(
                "SELECT * FROM deduction_rules WHERE rate_set_id=? ORDER BY id",
                (row["id"],),
            ).fetchall()
        ]
        rate_sets.append(rate_set)
    return jsonify({"success": True, "rate_sets": rate_sets})


@api_bp.post("/payroll-config")
@login_required
@role_required("payroll_clerk")
@csrf_required
def create_config():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    effective_from = str(data.get("effective_from", "")).strip()
    effective_to = data.get("effective_to") or None
    multiplier = str(data.get("overtime_multiplier", "")).strip()
    overtime_threshold = str(data.get("overtime_threshold", "")).strip()
    deductions = data.get("deductions")
    try:
        start = date.fromisoformat(effective_from)
        end = date.fromisoformat(effective_to) if effective_to else None
        overtime_value = Decimal(multiplier)
        threshold_value = Decimal(overtime_threshold)
    except (TypeError, ValueError, InvalidOperation):
        return jsonify({"success": False, "error": "Provide valid dates, overtime multiplier, and overtime threshold"}), 400
    if not name or not isinstance(deductions, list) or not deductions:
        return jsonify({"success": False, "error": "A name and at least one deduction rule are required"}), 400
    if end and end < start:
        return jsonify({"success": False, "error": "effective_to must not be earlier than effective_from"}), 400
    if not overtime_value.is_finite() or overtime_value <= 0 or not threshold_value.is_finite() or threshold_value < 0:
        return jsonify({"success": False, "error": "Overtime multiplier must be positive and threshold cannot be negative"}), 400

    validated_deductions = []
    seen_codes = set()
    for deduction in deductions:
        if not isinstance(deduction, dict):
            return jsonify({"success": False, "error": "Each deduction rule must be an object"}), 400
        code = str(deduction.get("code", "")).strip().upper()
        rule_name = str(deduction.get("name", "")).strip()
        method = str(deduction.get("method", "")).strip().lower()
        try:
            value = Decimal(str(deduction.get("value", "")))
            threshold = Decimal(str(deduction.get("threshold", "0")))
            cap = None if deduction.get("cap") in (None, "") else Decimal(str(deduction["cap"]))
        except (ValueError, InvalidOperation):
            return jsonify({"success": False, "error": f"{code or 'Deduction'} has an invalid numeric value"}), 400
        if not code or not rule_name or method not in {"percent", "fixed"}:
            return jsonify({"success": False, "error": "Each deduction needs a unique code, name, and supported method"}), 400
        if code in seen_codes:
            return jsonify({"success": False, "error": f"Duplicate deduction code: {code}"}), 400
        seen_codes.add(code)
        if not value.is_finite() or value < 0 or not threshold.is_finite() or threshold < 0:
            return jsonify({"success": False, "error": f"{code} values and threshold must be non-negative"}), 400
        if method == "percent" and value > 100:
            return jsonify({"success": False, "error": f"{code} percentage cannot exceed 100"}), 400
        if cap is not None and (not cap.is_finite() or cap < 0):
            return jsonify({"success": False, "error": f"{code} cap must be non-negative"}), 400
        validated_deductions.append(
            (code, rule_name, method, str(value), str(threshold), str(cap) if cap is not None else None)
        )

    db = get_db()
    effective_end = end.isoformat() if end else "9999-12-31"
    overlap = db.execute(
        """SELECT 1 FROM payroll_rate_sets
           WHERE effective_from <= ? AND COALESCE(effective_to, '9999-12-31') >= ?
             AND status != 'Archived'""",
        (effective_end, start.isoformat()),
    ).fetchone()
    if overlap:
        return jsonify({"success": False, "error": "The effective date range overlaps an existing rate set"}), 409
    with db:
        cursor = db.execute(
            """INSERT INTO payroll_rate_sets
               (name, effective_from, effective_to, status, verified, verified_by, verified_at)
               VALUES (?, ?, ?, 'Active', 1, ?, CURRENT_TIMESTAMP)""",
            (name, start.isoformat(), end.isoformat() if end else None, session["user_id"]),
        )
        rate_set_id = cursor.lastrowid
        db.execute(
            """INSERT INTO overtime_rules
               (rate_set_id, name, multiplier, threshold_hours, verified)
               VALUES (?, 'Overtime', ?, ?, 1)""",
            (rate_set_id, str(overtime_value), str(threshold_value)),
        )
        db.executemany(
            """INSERT INTO deduction_rules
               (rate_set_id, code, name, calculation_method, value, threshold, cap, verified)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1)""",
            [(rate_set_id, *rule) for rule in validated_deductions],
        )
    row = db.execute("SELECT * FROM payroll_rate_sets WHERE id=?", (rate_set_id,)).fetchone()
    return jsonify({"success": True, "rate_set": dict(row)}), 201


@api_bp.post("/payroll-config/<int:rate_set_id>/verify")
@login_required
@role_required("payroll_clerk")
@csrf_required
def verify_config(rate_set_id):
    db = get_db()
    rate_set = db.execute("SELECT * FROM payroll_rate_sets WHERE id=?", (rate_set_id,)).fetchone()
    if not rate_set:
        return jsonify({"success": False, "error": "Rate set not found"}), 404
    overtime = db.execute("SELECT id FROM overtime_rules WHERE rate_set_id=?", (rate_set_id,)).fetchall()
    deductions = db.execute("SELECT id FROM deduction_rules WHERE rate_set_id=?", (rate_set_id,)).fetchall()
    if not overtime or not deductions:
        return jsonify({"success": False, "error": "Overtime and deduction rules are required before verification"}), 409

    with db:
        db.execute(
            "UPDATE payroll_rate_sets SET status='Archived' WHERE status='Active' AND id != ?",
            (rate_set_id,),
        )
        db.execute(
            """UPDATE payroll_rate_sets
               SET status='Active', verified=1, verified_by=?, verified_at=CURRENT_TIMESTAMP
               WHERE id=?""",
            (session["user_id"], rate_set_id),
        )
        db.execute("UPDATE overtime_rules SET verified=1 WHERE rate_set_id=?", (rate_set_id,))
        db.execute("UPDATE deduction_rules SET verified=1 WHERE rate_set_id=?", (rate_set_id,))
    updated = db.execute("SELECT * FROM payroll_rate_sets WHERE id=?", (rate_set_id,)).fetchone()
    return jsonify({"success": True, "rate_set": dict(updated)})


@api_bp.get("/payroll-periods")
@login_required
@role_required("payroll_clerk")
def list_payroll_periods():
    rows = get_db().execute(
        "SELECT * FROM payroll_periods ORDER BY start_date DESC"
    ).fetchall()
    return jsonify({"success": True, "payroll_periods": [dict(row) for row in rows]})


@api_bp.post("/payroll-periods")
@login_required
@role_required("payroll_clerk")
@csrf_required
def create_payroll_period():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    try:
        start = date.fromisoformat(str(data.get("start_date", "")))
        end = date.fromisoformat(str(data.get("end_date", "")))
    except ValueError:
        return jsonify({"success": False, "error": "Valid start_date and end_date are required"}), 400
    if not name or end < start:
        return jsonify({"success": False, "error": "Provide a name and a valid date range"}), 400
    db = get_db()
    overlap = db.execute(
        "SELECT 1 FROM payroll_periods WHERE start_date <= ? AND end_date >= ?",
        (end.isoformat(), start.isoformat()),
    ).fetchone()
    if overlap:
        return jsonify({"success": False, "error": "Payroll periods cannot overlap"}), 409
    cursor = db.execute(
        "INSERT INTO payroll_periods (name, start_date, end_date) VALUES (?, ?, ?)",
        (name, start.isoformat(), end.isoformat()),
    )
    db.commit()
    period = db.execute("SELECT * FROM payroll_periods WHERE id=?", (cursor.lastrowid,)).fetchone()
    return jsonify({"success": True, "payroll_period": dict(period)}), 201


@api_bp.get("/pipeline/runs")
@login_required
@role_required("payroll_clerk")
def pipeline_runs():
    db = get_db()
    runs = db.execute("SELECT * FROM pipeline_runs ORDER BY id DESC").fetchall()
    return jsonify({"success": True, "pipeline_runs": [dict(row) for row in runs]})


@api_bp.get("/pipeline/runs/<int:run_id>")
@login_required
@role_required("payroll_clerk")
def pipeline_run(run_id):
    db = get_db()
    run = db.execute("SELECT * FROM pipeline_runs WHERE id=?", (run_id,)).fetchone()
    if not run:
        return jsonify({"success": False, "error": "Pipeline run not found"}), 404
    stages = db.execute(
        "SELECT * FROM pipeline_stage_logs WHERE pipeline_run_id=? ORDER BY id",
        (run_id,),
    ).fetchall()
    return jsonify({"success": True, "pipeline_run": dict(run), "stages": [dict(row) for row in stages]})


@api_bp.get("/holidays/<int:year>")
@login_required
def holidays(year):
    service = HolidayApiService()
    result = service.get_holidays(year)
    if isinstance(result, dict) and "error" in result:
        db = get_db()
        db.execute(
            "INSERT INTO audit_logs (user_id, action, entity_type, details) VALUES (?, 'external_api_failure', 'holiday_api', ?)",
            (request_user_id(), str(result["error"])),
        )
        db.commit()
        return jsonify({"success": False, "error": "Holiday API unavailable", "fallback": []}), 503
    return jsonify({"success": True, "country": "PH", "year": year, "holidays": result})


def request_user_id():
    from flask import session
    return session.get("user_id")