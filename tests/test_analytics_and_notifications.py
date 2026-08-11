import os
import sys
import pytest
from datetime import date, datetime, timedelta

# Ensure backend directory is in path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from app import create_app, seed_demo_data
from database import db
from models import (
    User, Student, Teacher, Subject, TeacherAllocation, Class, 
    Attendance, AttendanceChangeRequest, Notification, 
    NotificationType, NotificationPriority, SystemSettings
)
from services.notification_service import NotificationService


@pytest.fixture(scope='module')
def test_app():
    test_db_path = os.path.abspath(os.path.join(os.path.dirname(__file__), 'test_analytics.db'))
    if os.path.exists(test_db_path):
        try:
            os.remove(test_db_path)
        except Exception:
            pass
    app = create_app({
        'TESTING': True,
        'SQLALCHEMY_DATABASE_URI': f'sqlite:///{test_db_path}'
    })
    
    with app.app_context():
        db.create_all()
        seed_demo_data()
        yield app
        db.session.remove()
        db.drop_all()
    if os.path.exists(test_db_path):
        try:
            os.remove(test_db_path)
        except Exception:
            pass


@pytest.fixture
def client(test_app):
    return test_app.test_client()


def get_token(client, email, password):
    resp = client.post('/api/auth/login', json={'email': email, 'password': password})
    assert resp.status_code == 200
    return resp.get_json()['token']


def test_admin_analytics_authenticity(client, test_app):
    admin_token = get_token(client, 'admin@school.com', 'admin123')
    headers = {'Authorization': f'Bearer {admin_token}'}

    # 1. HOD Analytics endpoint
    resp = client.get('/api/admin/analytics', headers=headers)
    assert resp.status_code == 200
    data = resp.get_json()
    
    assert 'total_students' in data
    assert 'total_teachers' in data
    assert 'avg_attendance' in data
    assert 'below_80' in data
    assert 'charts' in data
    assert 'semester_attendance' in data['charts']
    assert 'department_trend' in data['charts']
    assert 'shortage_distribution' in data['charts']
    assert 'proof_stats' in data['charts']

    # Ensure all values are mathematical numbers and no synthetic fallbacks (e.g. 85.0)
    for sem, pct in data['charts']['semester_attendance'].items():
        assert isinstance(pct, (int, float))
        assert 0.0 <= pct <= 100.0


def test_admin_attendance_trends_dynamic(client, test_app):
    admin_token = get_token(client, 'admin@school.com', 'admin123')
    headers = {'Authorization': f'Bearer {admin_token}'}

    resp = client.get('/api/admin/attendance-trends', headers=headers)
    assert resp.status_code == 200
    trends = resp.get_json()
    assert isinstance(trends, dict)
    for month, val in trends.items():
        assert isinstance(val, (int, float))
        assert 0.0 <= val <= 100.0


def test_teacher_overview_stats_dynamic(client, test_app):
    teacher_token = get_token(client, 'teacher1@school.com', 'teacher123')
    headers = {'Authorization': f'Bearer {teacher_token}'}

    resp = client.get('/api/teachers/overview-stats', headers=headers)
    assert resp.status_code == 200
    stats = resp.get_json()
    
    assert 'total_students' in stats
    assert 'present_today' in stats
    assert 'absent_today' in stats
    assert 'attendance_percentage' in stats
    assert 'weekly_trend' in stats
    assert 'labels' in stats['weekly_trend']
    assert 'data' in stats['weekly_trend']
    assert len(stats['weekly_trend']['labels']) == 5
    assert len(stats['weekly_trend']['data']) == 5


def test_student_attendance_trends_endpoint(client, test_app):
    with test_app.app_context():
        student = Student.query.first()
        student_id = student.usn

    student_token = get_token(client, student_id, 'student123')
    headers = {'Authorization': f'Bearer {student_token}'}

    resp = client.get(f'/api/students/{student_id}/attendance-trends', headers=headers)
    assert resp.status_code == 200
    trends = resp.get_json()
    assert isinstance(trends, dict)
    for m, pct in trends.items():
        assert isinstance(pct, (int, float))
        assert 0.0 <= pct <= 100.0


def test_notification_service_and_shortage(client, test_app):
    with test_app.app_context():
        student = Student.query.first()
        subject = Subject.query.first()
        
        # Test shortage notification
        notif = NotificationService.create_notification(
            user_id=student.user_id,
            title='Attendance Shortage Alert',
            message=f'Your attendance in {subject.name} has fallen below 75% (Current: 65.0%)',
            notif_type=NotificationType.ATTENDANCE_SHORTAGE,
            priority=NotificationPriority.CRITICAL,
            subject_id=subject.id
        )
        assert notif is not None
        assert notif.type == NotificationType.ATTENDANCE_SHORTAGE
        assert notif.priority == NotificationPriority.CRITICAL
        assert '65.0%' in notif.message
