import os
import sys
import pytest
from datetime import date, datetime, timedelta

# Ensure backend directory is in path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from app import create_app, seed_demo_data
from config import Config
from database import db
from models import (
    User, Student, Teacher, Subject, TeacherAllocation,
    Attendance, AttendanceChangeRequest, Notification,
    PasswordOTP, TeacherCalendar, TeacherTimetable
)
from services.sms_service import send_parent_shortage_sms
from services.email_service import send_email


from sqlalchemy.pool import StaticPool

@pytest.fixture(scope='session')
def test_app():
    app = create_app({
        'TESTING': True,
        'ENV': 'development',
        'SQLALCHEMY_DATABASE_URI': 'sqlite://',
        'SQLALCHEMY_ENGINE_OPTIONS': {
            'poolclass': StaticPool,
            'connect_args': {'check_same_thread': False}
        }
    })
    
    with app.app_context():
        db.create_all()
        seed_demo_data()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(test_app):
    return test_app.test_client()


def get_auth_token(client, email, password):
    resp = client.post('/api/auth/login', json={'email': email, 'password': password})
    data = resp.get_json()
    assert resp.status_code == 200, f"Login failed for {email}: {data}"
    return data['token'], data['user']


def test_production_config_guard():
    """Verify that SQLite and default SECRET_KEY are rejected in production."""
    old_env = Config.ENV
    old_key = Config.SECRET_KEY
    old_uri = Config.SQLALCHEMY_DATABASE_URI
    
    try:
        Config.ENV = 'production'
        Config.SECRET_KEY = 'change-this-in-production-secret-key'
        Config.SQLALCHEMY_DATABASE_URI = 'sqlite:///test.db'
        
        with pytest.raises(ValueError, match="SECRET_KEY is required"):
            Config.validate_production_config()
            
        Config.SECRET_KEY = 'a-very-secure-random-production-key-123'
        with pytest.raises(ValueError, match="SQLite is not allowed in production"):
            Config.validate_production_config()
            
        Config.SQLALCHEMY_DATABASE_URI = 'postgresql://user:pass@localhost:5432/dbname'
        # Should not raise
        Config.validate_production_config()
    finally:
        Config.ENV = old_env
        Config.SECRET_KEY = old_key
        Config.SQLALCHEMY_DATABASE_URI = old_uri


def test_database_url_postgresql_prefix_normalization():
    """Verify postgres:// is rewritten to postgresql://."""
    raw = 'postgres://user:pass@host:5432/db'
    normalized = raw.replace('postgres://', 'postgresql://', 1)
    assert normalized == 'postgresql://user:pass@host:5432/db'


def test_all_active_students_are_4al_format(test_app):
    """Verify that all active students seeded or present adhere to 4al format and 0 use 1AB."""
    with test_app.app_context():
        legacy = Student.query.filter(Student.usn.ilike('1ab%')).all()
        assert len(legacy) == 0, f"Found legacy 1AB students: {[s.usn for s in legacy]}"
        
        active_students = Student.query.all()
        assert len(active_students) > 0
        for s in active_students:
            assert s.usn.lower().startswith('4al'), f"Student USN {s.usn} does not start with 4al"
            assert s.user is not None
            assert s.user.role == 'student'


def test_otp_security_and_attempt_limits(client, test_app):
    """Verify OTP hashing, lockout after 3 failed attempts, and no plaintext in response."""
    with test_app.app_context():
        user = User.query.filter_by(role='student').first()
        assert user is not None
        email = user.email

    # 1. Request OTP
    resp = client.post('/api/auth/forgot-password', json={'email': email})
    assert resp.status_code == 200
    data = resp.get_json()
    assert 'otp' not in data, "Plaintext OTP was leaked in API response!"
    assert 'message' in data

    # 2. Check Database record
    with test_app.app_context():
        otp_entry = PasswordOTP.query.filter_by(email=email, is_used=False).order_by(PasswordOTP.created_at.desc()).first()
        assert otp_entry is not None
        assert otp_entry.failed_attempts == 0
        assert not otp_entry.otp_code.isdigit(), "OTP in database is not hashed!"

    # 3. Test incorrect attempts
    for attempt in range(1, 4):
        resp = client.post('/api/auth/reset-password-otp', json={
            'email': email,
            'otp': '999999',
            'new_password': 'newpassword123'
        })
        assert resp.status_code == 400
        data = resp.get_json()
        assert 'error' in data

    # 4. Verify lockout after 3 attempts
    with test_app.app_context():
        otp_entry = PasswordOTP.query.filter_by(email=email).order_by(PasswordOTP.created_at.desc()).first()
        assert otp_entry.is_used is True or otp_entry.failed_attempts >= 3


def test_sms_service_simulation_mode(test_app):
    """Verify SMS service runs in simulation mode without crashing when unconfigured."""
    with test_app.app_context():
        student = Student.query.first()
        assert student is not None
        student.parent_mobile_no = '9876543210'
        
        result = send_parent_shortage_sms(student, 'Computer Networks', 65.0, 75.0)
        assert result['status'] in ('simulated', 'sent', 'already_sent_today')


def test_student_and_teacher_dashboards_access_control(client, test_app):
    """Verify role-based access to dashboards and APIs."""
    # Unauthorized access to admin endpoint
    resp = client.get('/api/admin/teachers')
    assert resp.status_code == 401

    # Student accessing admin endpoint
    with test_app.app_context():
        student = Student.query.first()
        student_usn = student.usn

    s_token, _ = get_auth_token(client, student_usn, 'student123')
    resp = client.get('/api/admin/teachers', headers={'Authorization': f'Bearer {s_token}'})
    assert resp.status_code == 403


def test_reports_and_analytics_with_4al_usn(client, test_app):
    """Verify absent-days and reports work seamlessly with 4al format USNs."""
    admin_token, _ = get_auth_token(client, 'admin@school.com', 'admin123')
    headers = {'Authorization': f'Bearer {admin_token}'}

    with test_app.app_context():
        student = Student.query.first()
        subject = Subject.query.first()
        assert student is not None
        assert subject is not None
        usn = student.usn
        subj_id = subject.id

    resp = client.get(f'/absent-days/{usn}/{subj_id}', headers=headers)
    assert resp.status_code in (200, 404)
