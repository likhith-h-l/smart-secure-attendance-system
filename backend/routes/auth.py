"""
Authentication Routes
Handles login, registration, and token-based session management.

Token System:
  - On successful login, a signed token is generated using itsdangerous.
  - The token contains the user_id AND role, and expires after 24 hours.
  - Protected routes use @token_required to verify the token.
  - Role-specific routes additionally use @require_role('teacher'/'student').
  - Frontend sends the token in the Authorization header: "Bearer <token>"
"""

from flask import Blueprint, request, jsonify, g, current_app, session
from functools import wraps
from datetime import datetime
from models import db, User, Student, Teacher, SystemAuditLog
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from sqlalchemy import func

auth_bp = Blueprint('auth', __name__)

# ── Token Helpers ────────────────────────────────────────────────

TOKEN_MAX_AGE = 86400  # 24 hours in seconds


def generate_token(user_id, role):
    """Create a signed token containing the user_id and role."""
    serializer = URLSafeTimedSerializer(current_app.config['SECRET_KEY'])
    return serializer.dumps({'user_id': user_id, 'role': role}, salt='login-token')


def verify_token(token):
    """
    Verify a token and return (user_id, role).
    Returns (None, None) if the token is invalid or expired.
    """
    serializer = URLSafeTimedSerializer(current_app.config['SECRET_KEY'])
    try:
        data = serializer.loads(token, salt='login-token', max_age=TOKEN_MAX_AGE)
        return data.get('user_id'), data.get('role')
    except (BadSignature, SignatureExpired):
        return None, None


def token_required(f):
    """
    Decorator to protect routes. Reads token from Authorization header or query param.
    Populates g.current_user and g.token_role.
    Returns 401 if missing/invalid.
    """
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get('Authorization', '')
        token = None
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ', 1)[1]
        else:
            token = request.args.get('token')
            if not token and 'token' in session:
                token = session['token']

        user_id = None
        role = None

        if token:
            user_id, role = verify_token(token)

        if user_id is None and 'user_id' in session:
            user_id = session.get('user_id')
            role = session.get('user_role')

        if user_id is None:
            return jsonify({'error': 'Unauthorized'}), 401

        user = User.query.get(user_id)
        if user is None:
            return jsonify({'error': 'Unauthorized'}), 401

        # Keep active status alive
        now = datetime.utcnow()
        if not user.last_active_at or (now - user.last_active_at).total_seconds() > 60:
            try:
                user.last_active_at = now
                db.session.commit()
            except Exception:
                db.session.rollback()

        if user.must_change_password and request.endpoint not in ['auth.change_password', 'auth.logout', 'auth.me']:
            return jsonify({'error': 'Password change required', 'must_change_password': True}), 403

        g.current_user = user
        g.token_role = role
        return f(*args, **kwargs)

    return decorated


login_required = token_required


def require_role(role):
    """
    Decorator to enforce a specific role on a route.
    Must be stacked AFTER @token_required.
    """
    def decorator(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not hasattr(g, 'current_user') or (g.current_user.role != role and g.current_user.role != 'admin'):
                return jsonify({'error': 'Forbidden'}), 403
            return f(*args, **kwargs)
        return decorated
    return decorator


role_required = require_role


def require_student_ownership():
    """
    Decorator to enforce that the logged-in student can only access their own student_id.
    Must be stacked AFTER @token_required.
    """
    def decorator(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not hasattr(g, 'current_user'):
                return jsonify({'error': 'Unauthorized'}), 401
                
            if g.current_user.role == 'admin':
                return f(*args, **kwargs)
                
            if g.current_user.role != 'student':
                return jsonify({'error': 'Forbidden'}), 403
                
            student_id = kwargs.get('student_id')
            if student_id:
                from models import Student
                student = Student.query.filter_by(user_id=g.current_user.id).first()
                if not student or student.usn != student_id:
                    return jsonify({'error': 'Forbidden: Access denied to other student records'}), 403
            return f(*args, **kwargs)
        return decorated
    return decorator


# ═════════════════════════════════════════════════════════════════
# POST /login
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/login', methods=['POST'])
def login():
    """
    Login an existing user.

    Request JSON:
        {
            "email": "teacher1@school.com",
            "password": "teacher123"
        }

    Response JSON (200):
        {
            "message": "Login successful",
            "token": "<signed_token>",
            "user": {
                "id": 1,
                "role": "teacher",
                "name": "Ms. Sharma",
                ...
            }
        }

    Errors:
        400 - Missing email or password
        401 - Invalid credentials
    """
    data = request.get_json()

    # ── Validate input ────────────────────────────────────────────
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    email = data.get('email', '').strip()
    password = data.get('password', '')

    if not email or not password:
        return jsonify({'error': 'Email and password are required'}), 400

    # ── Find user by email or USN ─────────────────────────────────
    user = User.query.filter(
        (func.lower(User.email) == email.lower()) |
        (User.id.in_(db.session.query(Student.user_id).filter(func.lower(Student.usn) == email.lower())))
    ).first()

    if user is None or not user.check_password(password):
        return jsonify({'error': 'Invalid email/USN or password'}), 401

    # ── Update login tracking & Audit Log ─────────────────────────
    now = datetime.utcnow()
    ip_addr = request.headers.get('X-Forwarded-For', request.remote_addr)
    user_agent = request.headers.get('User-Agent', '')[:200]
    user.last_login_at = now
    user.last_active_at = now
    user.last_ip = ip_addr

    try:
        audit = SystemAuditLog(
            action='USER_LOGIN',
            user_id=user.id,
            user_name=user.name,
            role=user.role,
            ip_address=ip_addr,
            user_agent=user_agent,
            details=f"User {user.name} ({user.role}) logged in successfully.",
            timestamp=now
        )
        db.session.add(audit)
        db.session.commit()
    except Exception as e:
        print(f"[Audit Log Error on Login] {e}")
        db.session.rollback()

    # ── Generate token (includes role) ────────────────────────────
    token = generate_token(user.id, user.role)

    # ── Set session variables ─────────────────────────────────────
    session['user_id'] = user.id
    session['user_name'] = user.name
    session['user_role'] = user.role

    return jsonify({
        'message': 'Login successful',
        'token': token,
        'user': user.to_dict()
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /register
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/register', methods=['POST'])
def register():
    """
    Register a new user (student or teacher).

    Request JSON:
        {
            "name": "John",
            "email": "john@school.com",
            "password": "pass123",
            "role": "student",
            "usn": "4al22ic006"        // required if role=student
            "subject": "Mathematics"   // required if role=teacher
        }

    Response JSON (201):
        {
            "message": "User registered successfully",
            "token": "<signed_token>",
            "user": { ... }
        }
    """
    data = request.get_json()

    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    # ── Validate required fields ──────────────────────────────────
    required = ['name', 'email', 'password', 'role']
    for field in required:
        if not data.get(field, '').strip():
            return jsonify({'error': f'Missing field: {field}'}), 400

    if data['role'] not in ('student', 'teacher'):
        return jsonify({'error': 'Role must be "student" or "teacher"'}), 400

    # ── Check if email already exists ─────────────────────────────
    if User.query.filter_by(email=data['email'].strip()).first():
        return jsonify({'error': 'Email already exists'}), 400

    # ── Create user ───────────────────────────────────────────────
    user = User(
        name=data['name'].strip(),
        email=data['email'].strip(),
        role=data['role']
    )
    user.set_password(data['password'])
    db.session.add(user)
    db.session.flush()  # Get user.id before creating profile

    # ── Create role-specific profile ──────────────────────────────
    if data['role'] == 'student':
        usn = data.get('usn', '').strip()
        if not usn:
            db.session.rollback()
            return jsonify({'error': 'USN is required for students'}), 400
        if Student.query.filter_by(usn=usn).first():
            db.session.rollback()
            return jsonify({'error': 'USN already exists'}), 400
        db.session.add(Student(user_id=user.id, usn=usn))

    elif data['role'] == 'teacher':
        subject = data.get('subject', '').strip()
        if not subject:
            db.session.rollback()
            return jsonify({'error': 'Subject is required for teachers'}), 400
        db.session.add(Teacher(user_id=user.id, subject=subject))

    db.session.commit()

    # ── Auto-login after registration (token includes role) ───────
    token = generate_token(user.id, user.role)

    return jsonify({
        'message': 'User registered successfully',
        'token': token,
        'user': user.to_dict()
    }), 201


# ═════════════════════════════════════════════════════════════════
# GET /me  (protected — requires token)
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/me', methods=['GET'])
@token_required
def get_current_user():
    """
    Get the currently logged-in user's details using their token.
    """
    return jsonify({'user': g.current_user.to_dict()}), 200


# ═════════════════════════════════════════════════════════════════
# POST /reset-password
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/reset-password', methods=['POST'])
def reset_password():
    """
    Reset a user's password using matching profile verification details.
    """
    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    username = data.get('username', '').strip()
    role = data.get('role', '').strip()
    verification_detail = data.get('verification_detail', '').strip()
    new_password = data.get('new_password', '')

    if not username or not role or not verification_detail or not new_password:
        return jsonify({'error': 'All fields are required'}), 400

    if role not in ('student', 'teacher'):
        return jsonify({'error': 'Invalid role for password reset'}), 400

    # Find user by email or USN
    user = User.query.filter(
        (User.email == username) |
        (User.id.in_(db.session.query(Student.user_id).filter(Student.usn == username)))
    ).first()

    if user is None:
        return jsonify({'error': 'User matching the provided Email or USN was not found'}), 404

    if user.role != role:
        return jsonify({'error': 'The provided role does not match this account'}), 400

    # Verification Logic
    if role == 'student':
        student = Student.query.filter_by(user_id=user.id).first()
        if not student:
            return jsonify({'error': 'Student profile not found'}), 404
        
        mob = (student.mobile_no or '').strip()
        pmob = (student.parent_mobile_no or '').strip()
        detail = verification_detail.strip()
        
        if not mob and not pmob:
            return jsonify({'error': 'No registered mobile number exists for this profile. Contact HOD/Admin.'}), 400
            
        if detail != mob and detail != pmob:
            return jsonify({'error': 'Verification detail does not match registered mobile number'}), 400

    elif role == 'teacher':
        if user.name.strip().lower() != verification_detail.lower():
            return jsonify({'error': 'Verification detail does not match registered full name'}), 400

    # Reset Password
    user.set_password(new_password)
    db.session.commit()

    return jsonify({'message': 'Password has been reset successfully'}), 200


# ═════════════════════════════════════════════════════════════════
# OTP Password Reset Routes
# ═════════════════════════════════════════════════════════════════
import secrets
from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash, check_password_hash
from models import PasswordOTP
from services.email_service import send_email

@auth_bp.route('/forgot-password', methods=['POST'])
def forgot_password():
    data = request.get_json()
    if not data or not data.get('email'):
        return jsonify({'error': 'Email is required'}), 400
    
    email = data.get('email').strip()
    
    # Generic success message to prevent account enumeration
    generic_success_response = jsonify({
        'message': 'If an account exists with this email, an OTP has been sent.'
    }), 200

    user = User.query.filter_by(email=email).first()
    if not user:
        return generic_success_response
        
    # Cooldown check: 1 minute
    last_otp = PasswordOTP.query.filter_by(email=email).order_by(PasswordOTP.created_at.desc()).first()
    if last_otp and last_otp.created_at > datetime.utcnow() - timedelta(minutes=1):
        return jsonify({'error': 'Please wait 1 minute before requesting another OTP.'}), 429

    # Generate 6-digit secure OTP and hash it
    plaintext_otp = f"{secrets.randbelow(900000) + 100000}"
    hashed_otp = generate_password_hash(plaintext_otp)
    expires_at = datetime.utcnow() + timedelta(minutes=5)
    
    # Save hashed OTP to database
    otp_entry = PasswordOTP(
        email=email,
        otp_code=hashed_otp,
        expires_at=expires_at,
        is_used=False,
        failed_attempts=0
    )
    db.session.add(otp_entry)
    db.session.commit()
    
    # Send email
    subject = "Password Reset OTP - Smart Secure Attendance System"
    body = f"""<p>Dear Student,</p>
<p>Your One-Time Password (OTP) for resetting your password is:</p>
<h2>{plaintext_otp}</h2>
<p>This OTP is valid for 5 minutes.</p>
<p>If you did not request a password reset, please ignore this email.</p>
<p>Regards,<br>Smart Secure Attendance System<br>Alva's Institute of Engineering & Technology</p>"""
    
    success = send_email(email, subject, body)
    if not success:
        return jsonify({'error': 'Failed to send OTP email. Please try again later.'}), 500
    
    return generic_success_response


@auth_bp.route('/reset-password-otp', methods=['POST'])
def reset_password_otp():
    data = request.get_json()
    if not data or not data.get('email') or not data.get('otp') or not data.get('new_password'):
        return jsonify({'error': 'Email, OTP, and new password are required'}), 400
        
    email = data.get('email').strip()
    otp_code = data.get('otp').strip()
    new_password = data.get('new_password')
    
    otp_entry = PasswordOTP.query.filter_by(
        email=email,
        is_used=False
    ).order_by(PasswordOTP.created_at.desc()).first()
    
    if not otp_entry:
        return jsonify({'error': 'No active OTP found. Please request a new one.'}), 400
        
    if otp_entry.expires_at < datetime.utcnow():
        return jsonify({'error': 'OTP has expired. Please request a new one.'}), 400
        
    if otp_entry.failed_attempts >= 3:
        otp_entry.is_used = True
        db.session.commit()
        return jsonify({'error': 'Maximum attempts exceeded. Please request a new OTP.'}), 400
        
    if not check_password_hash(otp_entry.otp_code, otp_code):
        otp_entry.failed_attempts += 1
        if otp_entry.failed_attempts >= 3:
            otp_entry.is_used = True
            db.session.commit()
            return jsonify({'error': 'Maximum attempts exceeded. OTP invalidated.'}), 400
        db.session.commit()
        return jsonify({'error': f'Incorrect OTP. {3 - otp_entry.failed_attempts} attempts remaining.'}), 400
        
    user = User.query.filter_by(email=email).first()
    if not user:
        return jsonify({'error': 'User not found'}), 404
        
    # Mark OTP as used and reset password
    otp_entry.is_used = True
    otp_entry.failed_attempts = 0
    user.set_password(new_password)
    
    # Invalidate all other older OTPs for this email just in case
    old_otps = PasswordOTP.query.filter_by(email=email, is_used=False).all()
    for old in old_otps:
        old.is_used = True
        
    db.session.commit()
    
    return jsonify({'message': 'Password has been reset successfully'}), 200


# ═════════════════════════════════════════════════════════════════
# POST /logout
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/logout', methods=['POST'])
def logout():
    """
    Logout the user by clearing their session.
    """
    session.clear()
    return jsonify({'message': 'Logout successful (handled mostly on frontend)'}), 200

# ═════════════════════════════════════════════════════════════════
# POST /change-password
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/change-password', methods=['POST'])
@token_required
def change_password():
    """
    Allows a user (especially one with a temporary password) to change their password.
    """
    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    current_password = data.get('current_password', '')
    new_password = data.get('new_password', '')
    
    if not current_password or not new_password:
        return jsonify({'error': 'Current and new passwords are required'}), 400
        
    user = g.current_user
    
    if not user.check_password(current_password):
        return jsonify({'error': 'Invalid current password'}), 401
        
    # Validation logic (minimum 8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special)
    import re
    if len(new_password) < 8:
        return jsonify({'error': 'Password must be at least 8 characters long'}), 400
    if not re.search(r'[A-Z]', new_password):
        return jsonify({'error': 'Password must contain at least one uppercase letter'}), 400
    if not re.search(r'[a-z]', new_password):
        return jsonify({'error': 'Password must contain at least one lowercase letter'}), 400
    if not re.search(r'[0-9]', new_password):
        return jsonify({'error': 'Password must contain at least one number'}), 400
    if not re.search(r'[!@#$%^&*(),.?":{}|<>]', new_password):
        return jsonify({'error': 'Password must contain at least one special character'}), 400

    user.set_password(new_password)
    user.must_change_password = False
    
    db.session.commit()
    
    # Generate a fresh token (so they don't have to log in again immediately)
    token = generate_token(user.id, user.role)
    
    return jsonify({
        'message': 'Password changed successfully',
        'token': token,
        'user': user.to_dict()
    }), 200
