"""System pipeline: runs over the time records already inside the system."""
from datetime import datetime

from pipeline.base_stage import PipelineStage
from pipeline.clean import CleanStage
from pipeline.process_payroll import ProcessPayrollStage
from pipeline.run import PipelineRunner


def _valid_time(value):
    try:
        datetime.strptime(value, "%H:%M")
        return True
    except (TypeError, ValueError):
        return False


class AcquireRecordsStage(PipelineStage):
    def __init__(self):
        super().__init__("Acquire")

    def execute(self, context):
        rows = context["db"].execute(
            """SELECT tr.id, tr.employee_id, tr.work_date, tr.time_in, tr.time_out,
                      tr.break_minutes, e.employee_number, e.status AS employee_status
               FROM time_records tr JOIN employees e ON e.id = tr.employee_id
               ORDER BY tr.work_date, tr.id"""
        ).fetchall()
        if not rows:
            raise ValueError("No time records in the system. Import a CSV or add a record first.")
        context["rows"] = [dict(r) for r in rows]
        context["received"] = context["processed"] = len(rows)
        context["detail"] = f"Read {len(rows)} time record(s) from the database."
        return {"received": len(rows)}


class ValidateRecordsStage(PipelineStage):
    def __init__(self):
        super().__init__("Validate")

    def execute(self, context):
        valid, problems = [], []
        for row in context["rows"]:
            reasons = []
            if row["employee_status"] != "Active":
                reasons.append("employee inactive")
            try:
                datetime.strptime(row["work_date"], "%Y-%m-%d")
            except (TypeError, ValueError):
                reasons.append("bad date")
            if not (_valid_time(row["time_in"]) and _valid_time(row["time_out"])):
                reasons.append("bad time")
            else:
                elapsed = (datetime.strptime(row["time_out"], "%H:%M")
                           - datetime.strptime(row["time_in"], "%H:%M")).total_seconds() / 60
                if elapsed <= 0:
                    reasons.append("clock-out not after clock-in")
                elif int(row["break_minutes"]) >= elapsed:
                    reasons.append("break longer than shift")
            if reasons:
                problems.append(f"{row['employee_number']} {row['work_date']}: {', '.join(reasons)}")
            else:
                valid.append(row)
        context["rows"] = valid
        context["processed"] = len(valid)
        context["errors"] = len(problems)
        context["detail"] = (f"{len(valid)} of {context['received']} record(s) passed the checks; "
                             f"{len(problems)} flagged.")
        return {"errors": problems[:5]}


class CleanRecordsStage(CleanStage):
    def execute(self, context):
        result = super().execute(context)
        for original, cleaned in zip(context["rows"], context["cleaned"]):
            cleaned["employee_id"] = original["employee_id"]
        context["detail"] = f"Trimmed and normalised {context['processed']} record(s)."
        return result


class StoreRecordsStage(PipelineStage):
    def __init__(self):
        super().__init__("Store")

    def execute(self, context):
        db = context["db"]
        ids = [int(r["id"]) for r in context["cleaned"]]
        found = 0
        for i in range(0, len(ids), 500):
            chunk = ids[i:i + 500]
            marks = ",".join("?" * len(chunk))
            found += db.execute(
                f"SELECT COUNT(*) FROM time_records WHERE id IN ({marks})", chunk
            ).fetchone()[0]
        context["processed"] = found
        context["detail"] = f"Confirmed {found} clean record(s) are stored; run log is saved."
        return {"stored": found}


def build_system_pipeline():
    return PipelineRunner([
        AcquireRecordsStage(),
        ValidateRecordsStage(),
        CleanRecordsStage(),
        StoreRecordsStage(),
        ProcessPayrollStage(),
    ])
