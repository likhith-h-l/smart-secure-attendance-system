import pytest
from app import create_app, seed_demo_data
from database import db
from sqlalchemy.pool import StaticPool

@pytest.fixture(scope='module')
def client():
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
        yield app.test_client()
        db.session.remove()
        db.drop_all()

def test_workload_and_student_trends(client):
    # Login as admin
    login_res = client.post("/api/auth/login", json={"email": "admin@school.com", "password": "admin123"})
    assert login_res.status_code == 200
    token = login_res.json.get("token")
    headers = {"Authorization": f"Bearer {token}"}
    
    # Login as teacher1
    t_res = client.post("/api/auth/login", json={"email": "teacher1@school.com", "password": "teacher123"})
    assert t_res.status_code == 200
    t_token = t_res.json.get("token")
    t_headers = {"Authorization": f"Bearer {t_token}"}
    
    # Get teacher workload
    workload_res = client.get("/api/teachers/workload", headers=t_headers)
    assert workload_res.status_code == 200
    
    # Get student attendance trends
    trend_res = client.get("/api/students/4al22ic001/attendance-trends", headers=headers)
    assert trend_res.status_code == 200

