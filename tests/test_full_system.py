import os
import sys
import pytest
from datetime import date, datetime, timedelta

# Ensure backend directory is in path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app import create_app, seed_demo_data
from database import db
from models import User, Student, Teacher, Subject, TeacherAllocation, Attendance, AttendanceChangeRequest, Notification


@pytest.fixture(scope='module')
def test_app():
    test_db_path = os.path.abspath(os.path.join(os.path.dirname(__file__), 'test_full_system.db'))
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


def get_auth_token(client, email, password):
    resp = client.post('/api/auth/login', json={'email': email, 'password': password})
    data = resp.get_json()
    assert resp.status_code == 200, f"Login failed for {email}: {data}"
    return data['token'], data['user']


def test_auth_flows(client, test_app):
    # Test Admin login
    admin_token, admin_user = get_auth_token(client, 'admin@school.com', 'admin123')
    assert admin_user['role'] == 'admin'

    # Test Teacher login
    teacher_token, teacher_user = get_auth_token(client, 'teacher1@school.com', 'teacher123')
    assert teacher_user['role'] == 'teacher'

    # Test Student login with USN
    student_token, student_user = get_auth_token(client, '1AB22CS001', 'student123')
    assert student_user['role'] == 'student'

    # Test Invalid password
    resp = client.post('/api/auth/login', json={'email': 'admin@school.com', 'password': 'wrongpassword'})
    assert resp.status_code == 401


def test_admin_endpoints(client, test_app):
    admin_token, _ = get_auth_token(client, 'admin@school.com', 'admin123')
    headers = {'Authorization': f'Bearer {admin_token}'}

    # 1. Get subjects
    resp = client.get('/api/admin/subjects', headers=headers)
    assert resp.status_code == 200
    subjects = resp.get_json()
    assert len(subjects) > 0

    # 2. Get teachers
    resp = client.get('/api/admin/teachers', headers=headers)
    assert resp.status_code == 200
    teachers = resp.get_json()
    assert len(teachers) > 0

    # 3. Get students
    resp = client.get('/api/admin/students', headers=headers)
    assert resp.status_code == 200
    students = resp.get_json()
    assert len(students) > 0

    # 4. Get stats / analytics
    resp = client.get('/api/admin/analytics', headers=headers)
    assert resp.status_code == 200
    stats = resp.get_json()
    assert 'total_students' in stats
    assert 'total_teachers' in stats


def test_teacher_attendance_marking_and_student_sync(client, test_app):
    teacher_token, teacher_user = get_auth_token(client, 'teacher1@school.com', 'teacher123')
    headers = {'Authorization': f'Bearer {teacher_token}'}

    # 1. Get allocations
    resp = client.get('/api/teachers/allocations', headers=headers)
    assert resp.status_code == 200
    allocations = resp.get_json()
    assert len(allocations) > 0
    alloc = allocations[0]
    subject_id = alloc['subject_id']
    semester = alloc.get('class_name') or alloc.get('semester')

    # 2. Get students with attendance
    today_str = date.today().isoformat()
    resp = client.get(
        f'/api/teachers/students-with-attendance?subject_id={subject_id}&semester={semester}&date={today_str}&start_time=09:00&end_time=10:00&attendance_component=Theory',
        headers=headers
    )
    assert resp.status_code == 200
    students = resp.get_json()
    assert len(students) > 0

    # 3. Mark attendance: Mark first student absent, rest present
    student_records = []
    for idx, s in enumerate(students):
        status = 'absent' if idx == 0 else 'present'
        student_records.append({'student_id': s['id'], 'status': status})

    payload = {
        'subject_id': subject_id,
        'semester': semester,
        'date': today_str,
        'start_time': '09:00',
        'end_time': '10:00',
        'attendance_component': 'Theory',
        'students': student_records
    }
    resp = client.post('/api/attendance/mark-attendance', json=payload, headers=headers)
    assert resp.status_code in [200, 201]
    data = resp.get_json()
    assert 'records' in data

    # 4. Check Student Dashboard for that absent student
    absent_student_usn = students[0]['usn']
    s_token, s_user = get_auth_token(client, absent_student_usn, 'student123')
    s_headers = {'Authorization': f'Bearer {s_token}'}

    # Get student attendance
    resp = client.get(f'/api/students/{s_user["student_id"]}/attendance', headers=s_headers)
    assert resp.status_code == 200
    att_data = resp.get_json()
    assert len(att_data['attendance']['absent']) >= 1

    # Find the newly created absent record
    absent_record = next(r for r in att_data['attendance']['absent'] if r['date'] == today_str and r['subject_id'] == subject_id)
    att_id = absent_record['id']

    # 5. Student submits a correction request
    corr_payload = {
        'attendance_id': att_id,
        'reason': 'I was present in the front row'
    }
    resp = client.post('/api/students/request-correction', json=corr_payload, headers=s_headers)
    assert resp.status_code in [200, 201]
    assert resp.get_json().get('success') is True

    # 6. Teacher reviews correction request
    resp = client.get('/api/teachers/correction-requests', headers=headers)
    assert resp.status_code == 200
    requests = resp.get_json()
    our_req = next((r for r in requests if r['attendance_id'] == att_id), None)
    assert our_req is not None

    # Approve the correction request
    resp = client.post(
        f'/api/teachers/correction-requests/{our_req["id"]}/review',
        json={'action': 'approve', 'comment': 'Verified, attendance corrected.'},
        headers=headers
    )
    assert resp.status_code == 200

    # 7. Verify Attendance is now Present for student
    with test_app.app_context():
        updated_att = Attendance.query.get(att_id)
        assert updated_att.status == 'present'


def test_student_analytics_and_insights(client, test_app):
    s_token, s_user = get_auth_token(client, '1AB22CS001', 'student123')
    s_headers = {'Authorization': f'Bearer {s_token}'}
    student_id = s_user['student_id']

    # 1. Summary
    resp = client.get(f'/api/students/{student_id}/summary', headers=s_headers)
    assert resp.status_code == 200
    summary = resp.get_json()
    assert 'summary' in summary

    # 2. Analytics
    resp = client.get(f'/api/students/{student_id}/analytics', headers=s_headers)
    assert resp.status_code == 200
    analytics = resp.get_json()
    assert 'analytics' in analytics
    assert 'percentage' in analytics['analytics']

    # 3. Prediction
    resp = client.get(f'/api/students/{student_id}/prediction', headers=s_headers)
    assert resp.status_code == 200
    pred = resp.get_json()
    assert 'predicted_end_semester' in pred

    # 4. Notifications
    resp = client.get(f'/api/students/{student_id}/notifications', headers=s_headers)
    assert resp.status_code == 200
    notifs = resp.get_json()
    assert 'notifications' in notifs
