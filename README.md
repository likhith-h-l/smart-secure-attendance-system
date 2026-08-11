# Smart Secure Attendance System

A full-stack attendance management system built for **Alva's Institute of Engineering & Technology**, Department of CSE (IoT & Cyber Security Including Blockchain).

## Features

- **Role-based dashboards** — Admin, Teacher, and Student views
- **Real-time attendance** — Teachers mark attendance per period; students see live updates
- **Proof submission & review** — Students upload absence proofs; teachers approve or reject
- **Attendance correction requests** — Students request corrections with audit trails
- **Shortage alerts** — Email and SMS notifications when attendance drops below threshold
- **Analytics & predictions** — Subject-wise trends, weekly patterns, and at-risk predictions
- **Academic calendar & timetable** — Managed by admin, viewable across all roles
- **OTP-based password reset** — Secure forgot-password flow with hashed OTPs and rate limiting
- **Excel & PDF reports** — Downloadable attendance reports for admin and teachers

## Tech Stack

| Layer     | Technology                          |
|-----------|-------------------------------------|
| Backend   | Python, Flask, SQLAlchemy           |
| Frontend  | HTML, CSS, JavaScript (Vanilla)     |
| Database  | SQLite (dev) / PostgreSQL (prod)    |
| Auth      | Session tokens, Werkzeug hashing    |
| Deploy    | Render (Gunicorn + Persistent Disk) |

## Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/SmartSecureAttendanceSystem.git
cd SmartSecureAttendanceSystem

# 2. Create a virtual environment
python -m venv .venv
source .venv/bin/activate   # On Windows: .venv\Scripts\activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Configure environment
cp .env.example .env
# Edit .env with your settings

# 5. Run the application
python run.py
```

The application will start at `http://127.0.0.1:5000`.

## Project Structure

```
SmartSecureAttendanceSystem/
├── backend/
│   ├── app.py                  # Flask app factory & seeding
│   ├── config.py               # Configuration (env-var driven)
│   ├── models.py               # SQLAlchemy models
│   ├── routes/                 # API route blueprints
│   ├── services/               # Email, SMS, notification services
│   ├── utils/                  # Helpers, validators, report generators
│   ├── scripts/                # Reconciliation, validation, smoke test
│   ├── database/               # SQLite DB (dev only, gitignored)
│   └── uploads/                # User uploads (gitignored)
├── frontend/
│   ├── html/                   # Dashboard & auth pages
│   ├── css/                    # Stylesheets
│   ├── js/                     # Client-side JavaScript
│   └── assets/                 # Images & static files
├── tests/                      # Automated test suite (pytest)
├── docs/                       # API, schema, and setup documentation
├── render.yaml                 # Render deployment configuration
├── requirements.txt            # Python dependencies
├── .env.example                # Template for environment variables
└── README.md
```

## Environment Variables

Copy `.env.example` to `.env` and configure. Key variables:

| Variable            | Required | Description                              |
|---------------------|----------|------------------------------------------|
| `SECRET_KEY`        | Prod     | Flask session signing key                |
| `DATABASE_URL`      | Prod     | PostgreSQL connection string             |
| `FLASK_ENV`         | Yes      | `development` or `production`            |
| `MAIL_SERVER`       | Optional | SMTP server for email notifications      |
| `MAIL_USERNAME`     | Optional | SMTP username                            |
| `MAIL_PASSWORD`     | Optional | SMTP password                            |
| `SMS_PROVIDER_API_KEY` | Optional | SMS gateway API key                   |
| `SMS_PROVIDER_URL`  | Optional | SMS gateway endpoint URL                 |
| `UPLOAD_FOLDER`     | Optional | File upload directory path               |

## Testing

```bash
# Run all tests
python -m pytest tests/ -v

# Run production smoke test (requires running server)
python smoke_test.py --url http://127.0.0.1:5000

# Run production data validation
python validate_production_data.py
```

## Deployment

This project is configured for deployment on [Render](https://render.com):

1. Create a **PostgreSQL Database** on Render
2. Create a **Web Service** pointing to this repository
3. Set environment variables in Render dashboard (see `.env.example`)
4. Render uses `render.yaml` for build/start configuration automatically

## Default Credentials & Test Accounts

| Role | Username / Email | Password | Details |
| :--- | :--- | :--- | :--- |
| **System Admin** | `admin@school.com` | `admin123` | Full administrator portal access |
| **Teacher** | `teacher1@school.com` | `teacher123` | Attendance marking & student analytics |
| **Student** | `4al25ic001` | `student123` | Student dashboard & personal records |

> 📖 **Full Credentials Directory:** For the complete list of all 243 students across Semesters 1 to 8, see [STUDENT_CREDENTIALS.md](STUDENT_CREDENTIALS.md).

## License

See [LICENSE](LICENSE) for details.

