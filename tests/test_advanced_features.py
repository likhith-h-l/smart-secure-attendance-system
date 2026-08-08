import pytest
from app import create_app, seed_demo_data
from database import db
from models import PasswordOTP
from sqlalchemy.pool import StaticPool

@pytest.fixture(scope='module')
def app_and_client():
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
        yield app, app.test_client()
        db.session.remove()
        db.drop_all()

def test_otp_flow(app_and_client):
    app, client = app_and_client
    # Request OTP
    payload = {"email": "admin@school.com"}
    response = client.post("/api/auth/forgot-password", json=payload)
    assert response.status_code == 200
    
    # Securely set known hash for testing via test DB context
    with app.app_context():
        otp_entry = PasswordOTP.query.filter_by(email="admin@school.com").order_by(PasswordOTP.id.desc()).first()
        assert otp_entry is not None
        from werkzeug.security import generate_password_hash
        otp_entry.otp_code = generate_password_hash("123456")
        db.session.commit()
    
    # Reset Password using OTP
    reset_payload = {
        "email": "admin@school.com",
        "otp": "123456",
        "new_password": "admin_new_password"
    }
    reset_response = client.post("/api/auth/reset-password-otp", json=reset_payload)
    assert reset_response.status_code == 200

    # Restore old password
    with app.app_context():
        from datetime import datetime, timedelta
        otp_entry2 = PasswordOTP(
            email="admin@school.com",
            otp_code=generate_password_hash("654321"),
            expires_at=datetime.utcnow() + timedelta(minutes=5),
            is_used=False
        )
        db.session.add(otp_entry2)
        db.session.commit()
        
    restore_response = client.post("/api/auth/reset-password-otp", json={
        "email": "admin@school.com",
        "otp": "654321",
        "new_password": "admin123"
    })
    assert restore_response.status_code == 200

def test_analytics_and_predictions(app_and_client):
    app, client = app_and_client
    # Login as admin to get token
    login_payload = {"email": "admin@school.com", "password": "admin123"}
    login_res = client.post("/api/auth/login", json=login_payload)
    assert login_res.status_code == 200
    token = login_res.json.get("token")
    headers = {"Authorization": f"Bearer {token}"}

    # HOD Analytics
    analytics_res = client.get("/api/admin/analytics", headers=headers)
    assert analytics_res.status_code == 200

    # Attendance Trends
    trends_res = client.get("/api/admin/attendance-trends", headers=headers)
    assert trends_res.status_code == 200

    # Login as student to get student prediction
    student_login = {"email": "4al22ic001", "password": "student123"}
    st_res = client.post("/api/auth/login", json=student_login)
    assert st_res.status_code == 200
    st_token = st_res.json.get("token")
    st_headers = {"Authorization": f"Bearer {st_token}"}
    
    pred_res = client.get("/api/students/4al22ic001/prediction", headers=st_headers)
    assert pred_res.status_code == 200

