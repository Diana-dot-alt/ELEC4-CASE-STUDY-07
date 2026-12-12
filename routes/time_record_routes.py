import csv
import io
import json
import re
import time
from datetime import datetime
from pathlib import Path
from flask import Blueprint, jsonify, request, session
from werkzeug.utils import secure_filename

from database.db import get_db
from routes.auth_routes import audit, csrf_required, login_required, role_required


time_record_bp = Blueprint("time_records", __name__, url_prefix="/api/time-records")
REQUIRED_COLUMNS = {"employee_no", "work_date", "time_in", "time_out", "break_minutes"}


def normalize_date(value):
    """Accept year-first dates such as 2026/10/1 (Excel's style) and return YYYY-MM-DD.

    Day-first dates like 01/10/2026 are ambiguous, so they are left alone and rejected.
    """
    match = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", value)
    return f"{match[1]}-{int(match[2]):02d}-{int(match[3]):02d}" if match else value


def normalize_time(value):
    """Accept 8:00 or 08:00:00 and return HH:MM."""
    match = re.fullmatch(r"(\d{1,2}):(\d{2})(?::00)?", value)
    return f"{int(match[1]):02d}:{match[2]}" if match else value


def valid_time(value):
    try:
        datetime.strptime(value, "%H:%M")
        return True
    except ValueError:
        return False


@time_record_bp.get("")
@login_required
def list_time_records():
    db = get_db()
    if session["role"] == "employee":
        rows = db.execute(
            """SELECT tr.*, e.employee_number, e.full_name
               FROM time_records tr JOIN employees e ON e.id=tr.employee_id
               WHERE tr.employee_id=?
               ORDER BY tr.work_date DESC, tr.id DESC LIMIT 500""",
            (session["employee_id"],),
        ).fetchall()
    elif session["role"] == "payroll_clerk":
        rows = db.execute(
            """SELECT tr.*, e.employee_number, e.full_name
               FROM time_records tr
               JOIN employees e ON e.id = tr.employee_id
               ORDER BY tr.work_date DESC, tr.id DESC"""
        ).fetchall()
    else:
        return jsonify({"success": False, "error": "You do not have permission to view time records"}), 403
    return jsonify({"success": True, "time_records": [dict(row) for row in rows]})


@time_record_bp.post("/import")
@login_required
@role_required("payroll_clerk")
@csrf_required
def import_time_records():
    uploaded = request.files.get("file")
    if not uploaded:
        return jsonify({"success": False, "error": "A CSV file is required"}), 400
    filename = secure_filename(uploaded.filename or "")
    if not filename.lower().endswith(".csv"):
        return jsonify({"success": False, "error": "Only CSV files are accepted"}), 400
    if uploaded.content_length and uploaded.content_length > 2 * 1024 * 1024:
        return jsonify({"success": False, "error": "CSV file exceeds 2 MB"}), 400

    text = uploaded.read().decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    missing = sorted(REQUIRED_COLUMNS - set(reader.fieldnames or []))
    if missing:
        return jsonify({
            "success": False,
            "error": f"Missing required columns: {', '.join(missing)}",
        }), 400

    db = get_db()
    cursor = db.execute(
        "INSERT INTO csv_imports (original_filename, uploaded_by, status) VALUES (?, ?, 'Running')",
        (filename, request_user_id()),
    )
    import_id = cursor.lastrowid
    pipeline_id = db.execute(
        "INSERT INTO pipeline_runs (pipeline_type, status) VALUES ('CSV_TIME_RECORD_IMPORT', 'Running')"
    ).lastrowid
    raw_dir = Path("data/raw")
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / filename).write_text(text, encoding="utf-8")

    accepted = []
    rejected = []
    seen = set(
        (row["employee_id"], row["work_date"], row["time_in"], row["time_out"])
        for row in db.execute("SELECT employee_id, work_date, time_in, time_out FROM time_records")
    )
    started = time.perf_counter()
    for row_number, row in enumerate(reader, start=2):
        reasons = []
        employee_no = (row.get("employee_no") or "").strip()
        work_date = normalize_date((row.get("work_date") or "").strip())
        time_in = normalize_time((row.get("time_in") or "").strip())
        time_out = normalize_time((row.get("time_out") or "").strip())
        break_text = (row.get("break_minutes") or "").strip()
        employee = db.execute(
            "SELECT * FROM employees WHERE employee_number = ? COLLATE NOCASE",
            (employee_no,),
        ).fetchone()
        if not employee:
            reasons.append("Employee number was not found")
        elif employee["status"] != "Active":
            reasons.append("Employee is inactive")
        try:
            datetime.strptime(work_date, "%Y-%m-%d")
        except ValueError:
            reasons.append("Work date must use YYYY-MM-DD (example: 2026-10-01)")
        if not valid_time(time_in) or not valid_time(time_out):
            reasons.append("Time values must use 24-hour HH:MM")
        try:
            break_minutes = int(break_text)
            if break_minutes < 0:
                raise ValueError
        except ValueError:
            break_minutes = 0
            reasons.append("Break minutes must be a whole non-negative number")
        if valid_time(time_in) and valid_time(time_out):
            start_dt = datetime.strptime(time_in, "%H:%M")
            end_dt = datetime.strptime(time_out, "%H:%M")
            elapsed = int((end_dt - start_dt).total_seconds() / 60)
            if elapsed <= 0:
                reasons.append("Clock-out must be later than clock-in")
            elif break_minutes >= elapsed:
                reasons.append("Break minutes must be less than shift duration")
        key = (employee["id"], work_date, time_in, time_out) if employee else None
        if key and key in seen:
            reasons.append("Duplicate employee/date/time record")

        if reasons:
            rejected.append({"row": row_number, "reason": "; ".join(reasons), "data": row})
            db.execute(
                "INSERT INTO import_errors (import_id, row_number, row_data, error_message) VALUES (?, ?, ?, ?)",
                (import_id, row_number, json.dumps(row), "; ".join(reasons)),
            )
        elif employee:
            elapsed = int((datetime.strptime(time_out, "%H:%M") - datetime.strptime(time_in, "%H:%M")).total_seconds() / 60)
            net_minutes = elapsed - break_minutes
            regular = min(net_minutes, 480) / 60
            overtime = max(net_minutes - 480, 0) / 60
            db.execute(
                """INSERT INTO time_records
                   (employee_id, work_date, time_in, time_out, break_minutes, regular_hours, overtime_hours)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (employee["id"], work_date, time_in, time_out, break_minutes,
                 str(round(regular, 2)), str(round(overtime, 2))),
            )
            seen.add(key)
            accepted.append({"row": row_number, "employee_no": employee_no, "work_date": work_date})

    duration = int((time.perf_counter() - started) * 1000)
    db.execute(
        "UPDATE csv_imports SET accepted_rows=?, rejected_rows=?, status='Completed' WHERE id=?",
        (len(accepted), len(rejected), import_id),
    )
    db.execute(
        "UPDATE pipeline_runs SET status='Completed', records_received=?, records_processed=?, error_count=?, completed_at=CURRENT_TIMESTAMP WHERE id=?",
        (len(accepted) + len(rejected), len(accepted), len(rejected), pipeline_id),
    )
    db.execute(
        "INSERT INTO pipeline_stage_logs (pipeline_run_id, stage_name, status, records_received, records_processed, error_count, duration_ms) VALUES (?, 'Validate', 'Completed', ?, ?, ?, ?)",
        (pipeline_id, len(accepted) + len(rejected), len(accepted), len(rejected), duration),
    )
    db.commit()
    audit(db, "csv_imported", "csv_import", import_id,
          f"{len(accepted)} accepted, {len(rejected)} rejected")
    return jsonify({
        "success": True,
        "import_id": import_id,
        "pipeline_run_id": pipeline_id,
        "accepted": accepted,
        "rejected": rejected,
    }), 201


@time_record_bp.get("/imports")
@login_required
@role_required("payroll_clerk")
def list_imports():
    db = get_db()
    rows = db.execute("SELECT * FROM csv_imports ORDER BY id DESC").fetchall()
    return jsonify({"success": True, "imports": [dict(row) for row in rows]})


def request_user_id():
    from flask import session
    return session.get("user_id")


# psu-fixes-v1: manual single time-record entry
@time_record_bp.post("")
@login_required
@role_required("payroll_clerk")
@csrf_required
def create_time_record():
    data = request.get_json(silent=True) or {}
    db = get_db()
    employee = db.execute("SELECT * FROM employees WHERE id = ?", (data.get("employee_id"),)).fetchone()
    work_date = str(data.get("work_date", "")).strip()
    time_in = str(data.get("time_in", "")).strip()
    time_out = str(data.get("time_out", "")).strip()
    try:
        break_minutes = int(data.get("break_minutes", 0))
        if break_minutes < 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Break minutes must be a whole non-negative number"}), 400
    if not employee:
        return jsonify({"success": False, "error": "Employee not found"}), 404
    if employee["status"] != "Active":
        return jsonify({"success": False, "error": "Employee is inactive"}), 409
    try:
        datetime.strptime(work_date, "%Y-%m-%d")
    except ValueError:
        return jsonify({"success": False, "error": "Work date must use YYYY-MM-DD"}), 400
    if not valid_time(time_in) or not valid_time(time_out):
        return jsonify({"success": False, "error": "Time values must use 24-hour HH:MM"}), 400
    elapsed = int((datetime.strptime(time_out, "%H:%M") - datetime.strptime(time_in, "%H:%M")).total_seconds() / 60)
    if elapsed <= 0:
        return jsonify({"success": False, "error": "Clock-out must be later than clock-in"}), 400
    if break_minutes >= elapsed:
        return jsonify({"success": False, "error": "Break minutes must be less than shift duration"}), 400
    if db.execute(
        "SELECT 1 FROM time_records WHERE employee_id=? AND work_date=? AND time_in=? AND time_out=?",
        (employee["id"], work_date, time_in, time_out),
    ).fetchone():
        return jsonify({"success": False, "error": "Duplicate employee/date/time record"}), 409
    net = elapsed - break_minutes
    cursor = db.execute(
        """INSERT INTO time_records
           (employee_id, work_date, time_in, time_out, break_minutes, regular_hours, overtime_hours)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (employee["id"], work_date, time_in, time_out, break_minutes,
         str(round(min(net, 480) / 60, 2)), str(round(max(net - 480, 0) / 60, 2))),
    )
    db.commit()
    audit(db, "time_record_created", "time_record", cursor.lastrowid, f"{employee['employee_number']} {work_date}")
    return jsonify({"success": True, "id": cursor.lastrowid}), 201