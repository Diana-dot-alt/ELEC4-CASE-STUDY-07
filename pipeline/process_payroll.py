from decimal import Decimal

from pipeline.base_stage import PipelineStage
from services.deduction_service import ConfiguredDeductionRule
from services.payroll_calculator import (
    FixedPayrollRule,
    PayrollCalculator,
    PercentagePayrollRule,
)


class ProcessPayrollStage(PipelineStage):
    """Calculates a payroll preview from the cleaned time records.

    It never creates a payroll run: it only reports what a run would produce,
    and it skips itself when no verified rate set covers the open period.
    """

    def __init__(self, calculator=None):
        super().__init__("Process")
        self.calculator = calculator

    def _find_setup(self, db):
        period = db.execute(
            "SELECT * FROM payroll_periods WHERE status='Open' ORDER BY start_date DESC LIMIT 1"
        ).fetchone()
        if not period:
            return None, "No open payroll period"
        rate_set = db.execute(
            """SELECT * FROM payroll_rate_sets
               WHERE verified=1 AND status='Active' AND effective_from <= ?
                 AND (effective_to IS NULL OR effective_to >= ?)
               ORDER BY effective_from DESC LIMIT 1""",
            (period["start_date"], period["end_date"]),
        ).fetchone()
        if not rate_set:
            return None, f"No verified rate set covers {period['name']}"
        overtime = db.execute(
            "SELECT * FROM overtime_rules WHERE rate_set_id=? LIMIT 1", (rate_set["id"],)
        ).fetchone()
        rules = db.execute(
            "SELECT * FROM deduction_rules WHERE rate_set_id=?", (rate_set["id"],)
        ).fetchall()
        if not overtime or not overtime["verified"]:
            return None, "Overtime rule is not verified"
        if not rules or any(not r["verified"] for r in rules):
            return None, "Deduction rules are not all verified"
        return (period, overtime, rules), None

    def execute(self, context):
        db = context["db"]
        setup, reason = self._find_setup(db)
        if not setup:
            context["processed"] = 0
            context["detail"] = f"Payroll preview skipped. {reason}."
            return {"skipped": reason}
        period, overtime, rule_rows = setup

        deduction_rules = []
        for row in rule_rows:
            cls = PercentagePayrollRule if row["calculation_method"] == "percent" else FixedPayrollRule
            deduction_rules.append(
                ConfiguredDeductionRule(row["code"], row["name"], cls(row["value"], row["threshold"], row["cap"]))
            )
        calculator = PayrollCalculator(overtime["multiplier"], overtime["threshold_hours"], deduction_rules)
        threshold = Decimal(overtime["threshold_hours"])

        by_employee = {}
        for row in context.get("cleaned", []):
            if period["start_date"] <= row["work_date"] <= period["end_date"]:
                by_employee.setdefault(row["employee_id"], []).append(row)

        gross = deductions = net = Decimal("0")
        for employee_id, records in by_employee.items():
            employee = db.execute("SELECT * FROM employees WHERE id=?", (employee_id,)).fetchone()
            calc_records = []
            for r in records:
                start = int(r["time_in"][:2]) * 60 + int(r["time_in"][3:])
                end = int(r["time_out"][:2]) * 60 + int(r["time_out"][3:])
                hours = Decimal(end - start - int(r["break_minutes"])) / Decimal(60)
                calc_records.append({
                    "regular_hours": str(min(hours, threshold)),
                    "overtime_hours": str(max(hours - threshold, Decimal("0"))),
                })
            result = calculator.calculate_employee(employee, calc_records)
            gross += Decimal(result["gross_pay"])
            deductions += Decimal(result["total_deductions"])
            net += Decimal(result["net_pay"])

        context["processed"] = len(by_employee)
        context["preview"] = {
            "period": period["name"], "employees": len(by_employee),
            "gross": str(gross), "deductions": str(deductions), "net": str(net),
        }
        context["detail"] = (
            f"Preview for {period['name']}: {len(by_employee)} employee(s), "
            f"gross ₱{gross:,.2f}, net ₱{net:,.2f}. No payroll run was created."
        )
        return {"preview": context["preview"]}
