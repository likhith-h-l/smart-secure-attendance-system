import os
import sys
import pytest

# Ensure backend directory is in path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from app import create_app, seed_demo_data
from database import db


from sqlalchemy.pool import StaticPool

@pytest.fixture(scope='session')
def test_app():
    app = create_app({
        'TESTING': True,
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


def test_mark_attendance_flow(client):
    # Login teacher
    r = client.post('/api/auth/login', json={"email": "teacher1@school.com", "password": "teacher123"})
    assert r.status_code == 200
    teacher_token = r.get_json()['token']
    headers_teacher = {'Authorization': f'Bearer {teacher_token}'}

    # Fetch teacher's allocated classes/subjects
    alloc_res = client.get('/api/teachers/allocations', headers=headers_teacher)
    assert alloc_res.status_code == 200
    allocations = alloc_res.get_json()
    assert len(allocations) > 0
    alloc = allocations[0]
    subject_id = alloc['subject_id']
    semester = alloc.get('class_name') or alloc.get('semester')

    # Fetch students for this allocation
    today_str = "2026-04-25"
    s_res = client.get(
        f'/api/teachers/students-with-attendance?subject_id={subject_id}&semester={semester}&date={today_str}&start_time=09:00&end_time=10:00&attendance_component=Theory',
        headers=headers_teacher
    )
    assert s_res.status_code == 200
    students = s_res.get_json()
    assert len(students) > 0

    student_records = [{'student_id': s['id'], 'status': 'present'} for s in students[:5]]

    # Mark attendance
    r = client.post('/api/attendance/mark-attendance', headers=headers_teacher, json={
        "subject_id": subject_id,
        "semester": semester,
        "date": today_str,
        "start_time": "09:00",
        "end_time": "10:00",
        "attendance_component": "Theory",
        "students": student_records
    })
    assert r.status_code in (200, 201)
    data = r.get_json()
    assert 'Attendance marked successfully' in data.get('message', '')


def test_mark_attendance_unauthorized(client):
    # Unauthenticated attempt should fail with 401
    r = client.post('/api/attendance/mark-attendance', json={
        "subject_id": 1,
        "date": "2026-04-25",
        "students": [{"student_id": "4al25ic001", "status": "present"}]
    })
    assert r.status_code == 401
