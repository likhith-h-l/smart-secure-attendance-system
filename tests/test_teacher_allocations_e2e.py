import os
import sys
import json
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import create_app, seed_demo_data
from models import db, User, Teacher, Subject, TeacherAllocation


def run_all():
    app = create_app()
    with app.app_context():
        seed_demo_data()
        client = app.test_client()
        test_teacher_allocations_end_to_end(client)
        print("\n=======================================================")
        print("ALL TEACHER ALLOCATION E2E AUDIT TESTS PASSED 100%!")
        print("=======================================================")


@pytest.fixture
def client():
    test_db_path = os.path.abspath(os.path.join(os.path.dirname(__file__), 'test_teacher_alloc.db'))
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
        yield app.test_client()
        db.session.remove()
        db.drop_all()
    if os.path.exists(test_db_path):
        try:
            os.remove(test_db_path)
        except Exception:
            pass


def test_teacher_allocations_end_to_end(client):
    # 1. Verify DB Seeding
    count = TeacherAllocation.query.count()
    assert count > 0, f"Expected allocations in DB, got {count}"
    print(f"\n[TEST] Initial TeacherAllocation count: {count}")

    teachers = Teacher.query.all()
    assert len(teachers) >= 3
    for t in teachers:
        assert len(t.allocations) > 0, f"Teacher {t.user.name} has no allocations"
        print(f"[TEACHER] {t.user.name} -> {len(t.allocations)} allocations")

    # 2. Test Admin Login & GET /api/admin/teachers
    login_res = client.post('/api/auth/login', json={'email': 'admin@school.com', 'password': 'admin123'})
    assert login_res.status_code == 200
    admin_token = login_res.get_json()['token']
    headers = {'Authorization': f'Bearer {admin_token}'}

    get_res = client.get('/api/admin/teachers', headers=headers)
    assert get_res.status_code == 200
    teachers_data = get_res.get_json()
    assert len(teachers_data) >= 3

    for td in teachers_data:
        assert 'allocations' in td
        assert len(td['allocations']) > 0
        first_alloc = td['allocations'][0]
        assert 'subject_id' in first_alloc
        assert 'subject_name' in first_alloc
        assert 'semester' in first_alloc
        assert 'class_name' in first_alloc
        assert 'subject_type' in first_alloc
        assert 'department' in first_alloc
        assert 'credits' in first_alloc

    # 3. Test POST /api/admin/teachers (Create new teacher with allocations)
    s1 = Subject.query.first()
    s2 = Subject.query.filter(Subject.id != s1.id).first()
    post_payload = {
        'name': 'Audit Test Teacher',
        'email': 'auditteacher@school.com',
        'department': 'Computer Science',
        'allocations': [
            {'subject_id': s1.id, 'class_name': s1.semester},
            {'subject_id': s2.id, 'class_name': s2.semester}
        ]
    }
    post_res = client.post('/api/admin/teachers', json=post_payload, headers=headers)
    assert post_res.status_code == 201
    created_teacher = post_res.get_json()['teacher']
    t_id = created_teacher['id']
    assert len(created_teacher['allocations']) == 2

    # 4. Test PUT /api/admin/teachers/<id> (Update allocations)
    put_payload = {
        'name': 'Audit Test Teacher Renamed',
        'email': 'auditteacher@school.com',
        'allocations': [
            {'subject_id': s1.id, 'class_name': s1.semester}
        ]
    }
    put_res = client.put(f'/api/admin/teachers/{t_id}', json=put_payload, headers=headers)
    assert put_res.status_code == 200
    updated_teacher = put_res.get_json()['teacher']
    assert len(updated_teacher['allocations']) == 1
    assert updated_teacher['name'] == 'Audit Test Teacher Renamed'

    # 5. Test DELETE /api/admin/teachers/<id>
    del_res = client.delete(f'/api/admin/teachers/{t_id}', headers=headers)
    assert del_res.status_code == 200
    assert TeacherAllocation.query.filter_by(teacher_id=t_id).count() == 0
    assert Teacher.query.get(t_id) is None

    # 6. Test Teacher Logins & GET /api/teachers/subjects
    for email in ['teacher1@school.com', 'teacher2@school.com', 'teacher3@school.com']:
        t_login = client.post('/api/auth/login', json={'email': email, 'password': 'teacher123'})
        assert t_login.status_code == 200
        t_token = t_login.get_json()['token']
        t_headers = {'Authorization': f'Bearer {t_token}'}
        t_subj_res = client.get('/api/teachers/subjects?dropdown=true', headers=t_headers)
        subjs = t_subj_res.get_json()
        assert len(subjs) > 0
        print(f"[Teacher API: {email}] Subjects returned for attendance dropdown: {len(subjs)}")


if __name__ == '__main__':
    run_all()
