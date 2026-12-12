from flask import Blueprint, jsonify

from database.db import get_db
from pipeline.system_run import build_system_pipeline
from routes.auth_routes import audit, csrf_required, login_required, role_required


pipeline_bp = Blueprint("pipeline", __name__, url_prefix="/api/pipeline")

PIPELINE_TYPE = "SYSTEM_PAYROLL_PIPELINE"


def workflow_overview(db):
    """Status of the manual stages that come after the automated pipeline."""
    runs = {r["status"]: r["n"] for r in db.execute(
        "SELECT status, COUNT(*) n FROM payroll_runs GROUP BY status")}
    payslips = db.execute(
        """SELECT COUNT(*) FROM payroll_items pi JOIN payroll_runs pr ON pr.id = pi.payroll_run_id
           WHERE pr.status = 'Approved'""").fetchone()[0]
    payouts = db.execute("SELECT COUNT(*) FROM payslip_payouts").fetchone()[0]
    return [
        {"name": "Review & approval", "note": f"{runs.get('Submitted', 0)} awaiting review, "
                                              f"{runs.get('Approved', 0)} approved"},
        {"name": "Payslips", "note": f"{payslips} approved payslip(s)"},
        {"name": "Payout", "note": f"{payouts} payout(s) created"},
    ]


@pipeline_bp.post("/run")
@login_required
@role_required("payroll_clerk")
@csrf_required
def run_pipeline():
    db = get_db()
    run_id = db.execute(
        "INSERT INTO pipeline_runs (pipeline_type, status) VALUES (?, 'Running')", (PIPELINE_TYPE,)
    ).lastrowid
    db.commit()

    context = {"db": db, "received": 0, "processed": 0, "errors": 0}
    stages = build_system_pipeline().run(context)

    for stage in stages:
        db.execute(
            """INSERT INTO pipeline_stage_logs
               (pipeline_run_id, stage_name, status, records_received, records_processed,
                error_count, duration_ms, error_messages)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (run_id, stage["stage_name"], stage["status"], stage["records_received"],
             stage["records_processed"], stage["error_count"], stage["duration_ms"],
             stage["error_messages"]),
        )
    failed = any(s["status"] == "Failed" for s in stages)
    status = "Failed" if failed else "Completed"
    db.execute(
        """UPDATE pipeline_runs SET status=?, records_received=?, records_processed=?,
           error_count=?, completed_at=CURRENT_TIMESTAMP WHERE id=?""",
        (status, context.get("received", 0), stages[-1]["records_processed"],
         context.get("errors", 0), run_id),
    )
    db.commit()
    audit(db, "pipeline_run", "pipeline_run", run_id, status)
    return jsonify({
        "success": True,
        "pipeline_run_id": run_id,
        "status": status,
        "stages": stages,
        "preview": context.get("preview"),
        "workflow": workflow_overview(db),
    }), 201
