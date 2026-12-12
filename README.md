# PSU Part-Time Staff Payroll System

A Flask and SQLite application for managing part-time employee records, time entries, payroll configuration, approvals, and payslips.

## Roles

- **HR / Payroll Clerk:** manages employee accounts, imports time records, configures and verifies payroll rules, creates payroll periods, calculates and approves payroll, and generates reports and payslips.
- **Employee:** views their own profile, time records, and approved payslips.

## Setup

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
flask --app app create-admin
python app.py
```

The database schema is created automatically and starts empty. `create-admin` securely prompts for the initial HR / Payroll Clerk email and password. Passwords are hidden while typing; there are no bundled accounts or passwords. HR / Payroll Clerks create employee accounts from the employee-management page. Open `http://127.0.0.1:5000` to sign in with any active account; employees are sent to their personal portal and HR / Payroll Clerks to the payroll workspace. Existing databases are migrated on startup: legacy Office Head accounts become HR / Payroll Clerk accounts, and payroll, employee, and audit history is retained.

Set `SECRET_KEY` and `DATABASE_PATH` for deployment. Use persistent storage for the SQLite database and set `SESSION_COOKIE_SECURE=1` when serving over HTTPS. Never commit credentials or the database file.

## Payroll rule configuration

Payroll cannot be calculated until an HR / Payroll Clerk verifies an active rate set that covers the entire pay period, including its overtime and deduction rules. The project includes no preconfigured statutory or overtime values. Enter only rates and calculation rules authorized by your organization; confirm applicable requirements with qualified payroll and legal personnel before using this system for actual payroll.

## Main capabilities

- Password-hashed email sign-in, role-based access, and CSRF protection
- Employee profile and account management
- Employee self-service portal with employee-scoped records and pay statements
- CSV time-record validation, import, and history
- Effective-dated payroll periods and rate sets
- Payroll calculation, submission, review, and approval workflow
- Approved payslip PDF and payroll register export
- Audit and processing-pipeline records
- Pipeline page: run the processing pipeline from inside the system and see the stage diagram

## API

Mutating API requests require an `X-CSRF-Token` obtained from `GET /api/me`.

| Method | URL | Purpose |
|---|---|---|
| POST | `/api/login` | Authenticate with email and password |
| POST | `/api/logout` | End the current session |
| GET | `/api/me` | Return the current session and CSRF token |
| GET/POST | `/api/employees` | List or create employees; creation requires an initial password |
| GET/PUT | `/api/employees/<id>` | Read or update an employee |
| PATCH | `/api/employees/<id>/status` | Activate or deactivate an employee |
| GET | `/api/time-records` | List time records visible to the current user |
| POST | `/api/time-records/import` | Validate and import a CSV timesheet |
| GET | `/api/time-records/imports` | View time-record import history |
| GET/POST | `/api/payroll-periods` | List or create payroll periods |
| GET/POST | `/api/payroll-config` | List or create payroll rate sets |
| POST | `/api/payroll-config/<id>/verify` | HR / Payroll Clerk verifies a rate set |
| GET/POST | `/api/payroll-runs` | List or calculate payroll runs |
| GET | `/api/payroll-runs/<id>` | Inspect a payroll run |
| POST | `/api/payroll-runs/<id>/submit` | Submit a draft run for review |
| POST | `/api/payroll-runs/<id>/approve` | Approve a submitted run |
| POST | `/api/payroll-runs/<id>/reject` | Reject a submitted run |
| POST | `/api/payroll-runs/<id>/reverse` | Reverse an approved run |
| GET | `/api/payslips` | List approved payslips accessible to the current user |
| GET | `/api/payslips/<id>` | Read an authorized payslip and its deductions |
| GET | `/api/payslips/<id>/pdf` | Download an authorized payslip |
| GET | `/api/reports/payroll-register?run_id=<id>` | Export an authorized payroll register |

## Testing

```powershell
python -m unittest discover -s tests -v
```

## Processing pipeline

CSV import processing validates employee numbers, dates, times, breaks, and duplicate records, then stores accepted entries, rejected-row details, and pipeline stage logs. See [docs/pipeline.md](docs/pipeline.md) for the processing stages.
