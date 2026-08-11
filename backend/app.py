"""
Attendance Management System - Flask Application
Main entry point for the backend server.

For local dev:   python app.py
For production:  gunicorn "app:create_app()"
"""

from flask import Flask, jsonify, send_from_directory, session, redirect
from flask_cors import CORS
from database import db
from config import Config
from routes.auth import auth_bp
from routes.student import student_bp
from routes.teacher import teacher_bp
from routes.attendance import attendance_bp
from routes.admin import admin_bp
from routes.notifications import notifications_bp
from routes.reports import reports_bp
from routes.timetable import timetable_bp
from routes.proof_requests import proof_requests_bp, proofs_bp, corrections_bp
import os


def create_app(config_override=None):
    """Application factory — used by both direct run and gunicorn."""
    base_dir = os.path.abspath(os.path.dirname(__file__))
    frontend_dir = os.path.abspath(os.path.join(base_dir, '..', 'frontend'))
    app = Flask(__name__, static_folder=frontend_dir, static_url_path='/static')

    # Load configurations from Config class
    app.config.from_object(Config)
    if config_override:
        app.config.update(config_override)

    # Ensure database directory exists if it's SQLite
    db_uri = app.config['SQLALCHEMY_DATABASE_URI']
    if db_uri.startswith('sqlite:///'):
        db_path = db_uri.replace('sqlite:///', '')
        if db_path != ':memory:':
            db_dir = os.path.dirname(db_path)
            if db_dir:
                os.makedirs(db_dir, exist_ok=True)

    # Ensure upload folder exists
    os.makedirs(app.config['UPLOAD_FOLDER'], mode=0o755, exist_ok=True)

    # ── CORS ──────────────────────────────────────────────────────
    allowed_origins = os.environ.get('ALLOWED_ORIGINS', '*')
    CORS(app, origins=allowed_origins)

    # ── Initialize Extensions ─────────────────────────────────────
    db.init_app(app)

    # ── Register Blueprints ───────────────────────────────────────
    app.register_blueprint(auth_bp,             url_prefix='/api/auth')
    app.register_blueprint(student_bp,          url_prefix='/api/students')
    app.register_blueprint(teacher_bp,          url_prefix='/api/teachers')
    app.register_blueprint(attendance_bp,       url_prefix='/api/attendance')
    app.register_blueprint(admin_bp,            url_prefix='/api/admin')
    app.register_blueprint(notifications_bp,     url_prefix='/api/notifications')
    app.register_blueprint(reports_bp,           url_prefix='/api/reports')
    app.register_blueprint(timetable_bp,         url_prefix='/api/timetable')
    app.register_blueprint(proof_requests_bp,    url_prefix='/api/proof-requests')
    app.register_blueprint(proofs_bp,            url_prefix='/api/proofs')
    app.register_blueprint(corrections_bp,       url_prefix='/api/corrections')

    @app.route('/api/config/periods', methods=['GET'])
    def get_periods_config():
        from config import Config
        return jsonify(Config.COLLEGE_PERIODS), 200

    @app.route('/api/academic-calendar', methods=['GET'])
    def get_public_academic_calendar():
        """Public read-only endpoint: returns the global academic calendar image URL."""
        from models import AcademicCalendar
        try:
            cal = AcademicCalendar.query.first()
            if not cal:
                return jsonify({'calendar': None}), 200
            return jsonify({'calendar': cal.to_dict()}), 200
        except Exception:
            return jsonify({'calendar': None}), 200

    # ── Serve Uploaded Files ──────────────────────────────────────
    @app.route('/uploads/<path:filename>')
    def uploaded_file(filename):
        from flask import request, jsonify
        from routes.auth import verify_token
        from models import Attendance, Student, Teacher, TeacherAllocation, TeacherTimetable



        token = request.args.get('token')
        if not token:
            auth_header = request.headers.get('Authorization', '')
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ', 1)[1]
                
        if not token:
            return jsonify({'error': 'Unauthorized, token required'}), 401
            
        user_id, role = verify_token(token)
        if not user_id:
            return jsonify({'error': 'Unauthorized, invalid or expired token'}), 401

        # ── Timetable files: teacher can access their own timetable ──
        if filename.startswith('timetables/'):
            if role == 'admin':
                pass  # Admin can view any timetable
            elif role == 'teacher':
                teacher = Teacher.query.filter_by(user_id=user_id).first()
                if not teacher:
                    return jsonify({'error': 'Unauthorized'}), 403
                timetable = TeacherTimetable.query.filter_by(teacher_id=teacher.id).first()
                if not timetable or os.path.basename(timetable.image_path) != os.path.basename(filename):
                    return jsonify({'error': 'Unauthorized to view this timetable'}), 403
            else:
                return jsonify({'error': 'Unauthorized'}), 403
        # ── Calendar files: teacher can access their own calendar ──
        elif filename.startswith('calendars/'):
            from models import TeacherCalendar
            if role == 'admin':
                pass  # Admin can view any calendar
            elif role == 'teacher':
                teacher = Teacher.query.filter_by(user_id=user_id).first()
                if not teacher:
                    return jsonify({'error': 'Unauthorized'}), 403
                calendar = TeacherCalendar.query.filter_by(teacher_id=teacher.id).first()
                if not calendar or os.path.basename(calendar.image_path) != os.path.basename(filename):
                    return jsonify({'error': 'Unauthorized to view this calendar'}), 403
            else:
                return jsonify({'error': 'Unauthorized'}), 403
        # ── Proof/attendance files: existing authorization logic ──
        elif role != 'admin':
            file_url_path = '/uploads/' + filename
            
            # Check attendance record linked to this proof
            attendance = Attendance.query.filter_by(proof_file=file_url_path).first()
            if not attendance:
                return jsonify({'error': 'File not found or unauthorized'}), 404
                    
            if role == 'student':
                student = Student.query.filter_by(user_id=user_id).first()
                if not student or attendance.student_id != student.id:
                    return jsonify({'error': 'Unauthorized to view this proof'}), 403
            elif role == 'teacher':
                teacher = Teacher.query.filter_by(user_id=user_id).first()
                if not teacher:
                    return jsonify({'error': 'Unauthorized'}), 403
                
                # Check if teacher is assigned to this subject and class
                student = attendance.student
                if not student:
                    return jsonify({'error': 'Unauthorized'}), 403
                    
                is_authorized = TeacherAllocation.query.filter_by(
                    teacher_id=teacher.id, 
                    subject_id=attendance.subject_id,
                    class_name=student.semester
                ).first() is not None
                
                if not is_authorized:
                    return jsonify({'error': 'Unauthorized to view this proof'}), 403

        # Explicitly set correct MIME types for supported proofs and resources
        ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else ''
        mime_map = {
            'pdf': 'application/pdf',
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'png': 'image/png',
            'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'doc': 'application/msword',
            'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'ppt': 'application/vnd.ms-powerpoint',
            'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'xls': 'application/vnd.ms-excel',
            'zip': 'application/zip'
        }
        mime_type = mime_map.get(ext, 'application/octet-stream')
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename, mimetype=mime_type)

    # ── Serve Frontend (SPA catch-all) ────────────────────────────
    @app.route('/')
    def serve_frontend_index():
        return send_from_directory(os.path.join(app.static_folder, 'html'), 'login.html')

    @app.route('/<path:path>')
    def serve_frontend_static(path):
        dashboards = {
            'student_dashboard.html': 'student',
            'teacher_dashboard.html': 'teacher',
            'admin_dashboard.html': 'admin',
            'login.html': None,
            'forgot_password.html': None,
            'reset_password.html': None
        }
        
        if path in dashboards:
            role = dashboards[path]
            if role:
                if 'user_role' not in session or session['user_role'] != role:
                    return redirect('/')
            return send_from_directory(os.path.join(app.static_folder, 'html'), path)

        if path.endswith('.html') and os.path.exists(os.path.join(app.static_folder, 'html', path)):
            return send_from_directory(os.path.join(app.static_folder, 'html'), path)

        full_path = os.path.join(app.static_folder, path)
        if os.path.exists(full_path) and os.path.isfile(full_path):
            return send_from_directory(app.static_folder, path)
        return send_from_directory(os.path.join(app.static_folder, 'html'), 'login.html')

    # ── Global Error Handlers (always return JSON) ────────────────
    @app.errorhandler(404)
    def not_found(e):
        return jsonify({'error': 'Route not found'}), 404

    @app.errorhandler(500)
    def server_error(e):
        return jsonify({'error': 'Internal server error'}), 500

    # ── Validate Production Configuration ─────────────────────────
    Config.validate_production_config()

    # ── Database Setup ────────────────────────────────────────────
    with app.app_context():
<<<<<<< HEAD
        _migrate_db()
        db.create_all()
        
        # Log startup info
        dialect = db.engine.dialect.name
        print(f"[*] Database dialect: {dialect}")
        
        # Seed demo data if explicitly enabled
        seed_demo = os.environ.get('SEED_DEMO_DATA', '').lower() == 'true'
        print(f"[*] Demo data seeding enabled: {seed_demo}")
        
        if seed_demo:
            seed_demo_data()
=======
        try:
            _migrate_db()
            db.create_all()
            # Seed demo data ONLY if database is empty
            if app.config.get('ENV') == 'development' and not app.config.get('TESTING'):
                from models import User
                if User.query.first() is None:
                    seed_demo_data()
        except Exception as e:
            print(f"[DB INIT] Database initialization notice: {e}")
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)

    return app


def _migrate_db():
    """Run any one-off schema migrations safely."""
    try:
        from sqlalchemy import text, inspect
        inspector = inspect(db.engine)
<<<<<<< HEAD
        
        # Determine the appropriate datetime type based on dialect
        dt_type = 'TIMESTAMP' if db.engine.dialect.name == 'postgresql' else 'DATETIME'
        
=======
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
        with db.engine.connect() as conn:
            # ── Users table migrations ───────────────────────────────
            if inspector.has_table('users'):
                user_cols = [col['name'] for col in inspector.get_columns('users')]
                if 'last_login_at' not in user_cols:
                    conn.execute(text(f'ALTER TABLE users ADD COLUMN last_login_at {dt_type}'))
                if 'last_active_at' not in user_cols:
                    conn.execute(text(f'ALTER TABLE users ADD COLUMN last_active_at {dt_type}'))
                if 'last_ip' not in user_cols:
                    conn.execute(text('ALTER TABLE users ADD COLUMN last_ip VARCHAR(50)'))
                conn.commit()

<<<<<<< HEAD
            # ── Attendance table migrations ──────────────────────────
=======
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('attendance'):
                columns = [col['name'] for col in inspector.get_columns('attendance')]
                if 'proof_status' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN proof_status VARCHAR(10)'))
                    conn.commit()
                    print('[OK] Migrated: added proof_status column')
                if 'student_notif_seen' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN student_notif_seen BOOLEAN DEFAULT 0'))
                    conn.commit()
                    print('[OK] Migrated: added student_notif_seen column')
                if 'rejection_comment' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN rejection_comment VARCHAR(500)'))
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN rejected_by INTEGER REFERENCES users(id)'))
<<<<<<< HEAD
                    conn.execute(text(f'ALTER TABLE attendance ADD COLUMN rejected_at {dt_type}'))
                    conn.commit()
                    print('[OK] Migrated: added rejection fields')
                if 'proof_uploaded_at' not in columns:
                    conn.execute(text(f'ALTER TABLE attendance ADD COLUMN proof_uploaded_at {dt_type}'))
=======
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN rejected_at DATETIME'))
                    conn.commit()
                    print('[OK] Migrated: added rejection fields')
                if 'proof_uploaded_at' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN proof_uploaded_at DATETIME'))
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
                    print('[OK] Migrated: added proof_uploaded_at column')
                
                # --- New columns for Architecture Update ---
                if 'attendance_type' not in columns:
                    conn.execute(text("ALTER TABLE attendance ADD COLUMN attendance_type VARCHAR(20) DEFAULT 'Regular'"))
                    print('[OK] Migrated: added attendance_type column to attendance')
                if 'start_time' not in columns:
                    conn.execute(text("ALTER TABLE attendance ADD COLUMN start_time VARCHAR(20)"))
                    print('[OK] Migrated: added start_time column to attendance')
                if 'end_time' not in columns:
                    conn.execute(text("ALTER TABLE attendance ADD COLUMN end_time VARCHAR(20)"))
                    print('[OK] Migrated: added end_time column to attendance')
                if 'teacher_id' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN teacher_id INTEGER REFERENCES users(id)'))
                    print('[OK] Migrated: added teacher_id column to attendance')
                if 'period_id' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN period_id INTEGER'))
                    print('[OK] Migrated: added period_id column to attendance')
                if 'period_name' not in columns:
                    conn.execute(text("ALTER TABLE attendance ADD COLUMN period_name VARCHAR(50)"))
                    print('[OK] Migrated: added period_name column to attendance')
                if 'updated_at' not in columns:
<<<<<<< HEAD
                    conn.execute(text(f'ALTER TABLE attendance ADD COLUMN updated_at {dt_type}'))
=======
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN updated_at DATETIME'))
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
                    print('[OK] Migrated: added updated_at column to attendance')
                if 'additional_reason' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN additional_reason VARCHAR(255)'))
                    conn.commit()
                    print('[OK] Migrated: added additional_reason column to attendance')
                if 'attendance_component' not in columns:
                    conn.execute(text('ALTER TABLE attendance ADD COLUMN attendance_component VARCHAR(20)'))
                    conn.commit()
                    print('[OK] Migrated: added attendance_component column to attendance')

<<<<<<< HEAD
            # ── Students table migrations ──────────────────────────────
=======
            # ── Students: add semester, section, parent_email, and mentor_email columns ──────────────
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('students'):
                student_cols = [col['name'] for col in inspector.get_columns('students')]
                if 'semester' not in student_cols:
                    conn.execute(text("ALTER TABLE students ADD COLUMN semester VARCHAR(20) DEFAULT ''"))
                    conn.commit()
                    print('[OK] Migrated: added semester column to students')
                if 'section' not in student_cols:
                    conn.execute(text("ALTER TABLE students ADD COLUMN section VARCHAR(20) DEFAULT ''"))
                    conn.commit()
                    print('[OK] Migrated: added section column to students')
                if 'parent_email' not in student_cols:
                    conn.execute(text("ALTER TABLE students ADD COLUMN parent_email VARCHAR(120) NULL"))
                    conn.commit()
                    print('[OK] Migrated: added parent_email column to students')
                if 'mentor_email' not in student_cols:
                    conn.execute(text("ALTER TABLE students ADD COLUMN mentor_email VARCHAR(120) NULL"))
                    conn.commit()
                    print('[OK] Migrated: added mentor_email column to students')

<<<<<<< HEAD
            # ── Subjects table migrations ──────────────────────────────
=======
            # ── Subjects: add subject_type and semester columns ─────────
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('subjects'):
                subject_cols = [col['name'] for col in inspector.get_columns('subjects')]
                if 'subject_type' not in subject_cols:
                    conn.execute(text("ALTER TABLE subjects ADD COLUMN subject_type VARCHAR(20) DEFAULT 'Theory'"))
                    conn.commit()
                    print('[OK] Migrated: added subject_type column to subjects')
                if 'semester' not in subject_cols:
                    conn.execute(text("ALTER TABLE subjects ADD COLUMN semester VARCHAR(20) DEFAULT ''"))
                    conn.commit()
                    print('[OK] Migrated: added semester column to subjects')
                if 'theory_weight' not in subject_cols:
                    conn.execute(text("ALTER TABLE subjects ADD COLUMN theory_weight INTEGER DEFAULT 1"))
                    conn.commit()
                    print('[OK] Migrated: added theory_weight column to subjects')
                if 'lab_weight' not in subject_cols:
                    conn.execute(text("ALTER TABLE subjects ADD COLUMN lab_weight INTEGER DEFAULT 3"))
                    conn.commit()
                    print('[OK] Migrated: added lab_weight column to subjects')

<<<<<<< HEAD
            # ── Teacher Shortage Warnings ─────────────────────────────
=======
            # Check teacher_shortage_warnings table
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('teacher_shortage_warnings'):
                columns = [col['name'] for col in inspector.get_columns('teacher_shortage_warnings')]
                if 'last_viewed_at' not in columns:
                    conn.execute(text(f'ALTER TABLE teacher_shortage_warnings ADD COLUMN last_viewed_at {dt_type}'))
                    conn.commit()
                    print('[OK] Migrated: added last_viewed_at column')

<<<<<<< HEAD
            # ── Attendance Change Requests ────────────────────────────
=======
            # Check attendance_change_requests table for teacher_comment
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('attendance_change_requests'):
                columns = [col['name'] for col in inspector.get_columns('attendance_change_requests')]
                if 'teacher_comment' not in columns:
                    conn.execute(text('ALTER TABLE attendance_change_requests ADD COLUMN teacher_comment VARCHAR(500)'))
                    conn.commit()
                    print('[OK] Migrated: added teacher_comment column to attendance_change_requests')

<<<<<<< HEAD
            # ── Notifications ──────────────────────────────────────────
=======
            # Check notifications table for missing columns
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('notifications'):
                notification_cols = [col['name'] for col in inspector.get_columns('notifications')]
                if 'category' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN category VARCHAR(50) DEFAULT 'attendance'"))
                    print('[OK] Migrated: added category column to notifications')
                if 'subject_id' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN subject_id INTEGER"))
                    print('[OK] Migrated: added subject_id column to notifications')
                if 'attendance_id' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN attendance_id INTEGER"))
                    print('[OK] Migrated: added attendance_id column to notifications')
                if 'proof_request_id' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN proof_request_id INTEGER"))
                    print('[OK] Migrated: added proof_request_id column to notifications')
                if 'is_read' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN is_read BOOLEAN DEFAULT 0"))
                    print('[OK] Migrated: added is_read column to notifications')
                if 'read_at' not in notification_cols:
                    conn.execute(text(f"ALTER TABLE notifications ADD COLUMN read_at {dt_type}"))
                    print('[OK] Migrated: added read_at column to notifications')
                if 'role' not in notification_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN role VARCHAR(30)"))
                    print('[OK] Migrated: added role column to notifications')
                conn.commit()

<<<<<<< HEAD
            # ── Student Notification Preferences ───────────────────────
=======
            # Auto-migrate student_notification_preferences columns
>>>>>>> 8421031 (Deploy latest Smart Secure Attendance System)
            if inspector.has_table('student_notification_preferences'):
                pref_cols = [col['name'] for col in inspector.get_columns('student_notification_preferences')]
                if 'enabled' not in pref_cols:
                    conn.execute(text("ALTER TABLE student_notification_preferences ADD COLUMN enabled BOOLEAN DEFAULT 1"))
                    print('[OK] Migrated: added enabled column to student_notification_preferences')
                conn.commit()

            # Safe cleanup: Drop user_notification_preferences table if it exists
            conn.execute(text("DROP TABLE IF EXISTS user_notification_preferences"))
            conn.commit()
            
            # ── teacher_timetables migration ──
            if inspector.has_table('teacher_timetables'):
                cols = [col['name'] for col in inspector.get_columns('teacher_timetables')]
                if 'created_at' not in cols:
                    conn.execute(text(f"ALTER TABLE teacher_timetables ADD COLUMN created_at {dt_type} DEFAULT CURRENT_TIMESTAMP"))
                if 'updated_at' not in cols:
                    conn.execute(text(f"ALTER TABLE teacher_timetables ADD COLUMN updated_at {dt_type} DEFAULT CURRENT_TIMESTAMP"))
                conn.commit()

            # ── teacher_calendars migration ──
            if inspector.has_table('teacher_calendars'):
                cols = [col['name'] for col in inspector.get_columns('teacher_calendars')]
                if 'created_at' not in cols:
                    conn.execute(text(f"ALTER TABLE teacher_calendars ADD COLUMN created_at {dt_type} DEFAULT CURRENT_TIMESTAMP"))
                if 'updated_at' not in cols:
                    conn.execute(text(f"ALTER TABLE teacher_calendars ADD COLUMN updated_at {dt_type} DEFAULT CURRENT_TIMESTAMP"))
                conn.commit()

            # ── password_otps table migration ──
            if inspector.has_table('password_otps'):
                cols = [col['name'] for col in inspector.get_columns('password_otps')]
                if 'failed_attempts' not in cols:
                    conn.execute(text("ALTER TABLE password_otps ADD COLUMN failed_attempts INTEGER DEFAULT 0"))
                    conn.commit()
                    print('[OK] Migrated: added failed_attempts column to password_otps')




        # ── Back-fill: set proof_status = 'pending' for rows with proof_file but NULL proof_status ──
        from models import Attendance
        fixed = Attendance.query.filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status.is_(None)
        ).all()
        if fixed:
            for rec in fixed:
                rec.proof_status = 'pending'
            db.session.commit()
            print(f'[OK] Back-filled proof_status=pending on {len(fixed)} record(s)')

        # ── Back-fill attendance_component ──
        unfilled = Attendance.query.filter(Attendance.attendance_component.is_(None)).all()
        if unfilled:
            for rec in unfilled:
                if rec.subject:
                    if rec.subject.subject_type == 'Lab':
                        rec.attendance_component = 'Lab'
                    else:
                        rec.attendance_component = 'Theory'
                else:
                    rec.attendance_component = 'Theory'
            db.session.commit()
            print(f'[OK] Back-filled attendance_component on {len(unfilled)} record(s)')
    except Exception as e:
        print(f'[INFO] Migration check skipped: {e}')


def _seed_multi_teachers():
    """Seed multi-teacher accounts safely and non-destructively."""
    from models import User, Teacher
    teachers_to_seed = [
        {
            'name': 'Teacher One (Theory)',
            'email': 'teacher1@school.com',
            'subject': 'Theory'
        },
        {
            'name': 'Teacher Two (Lab)',
            'email': 'teacher2@school.com',
            'subject': 'Lab'
        },
        {
            'name': 'Teacher Three (Lab + Theory)',
            'email': 'teacher3@school.com',
            'subject': 'Lab + Theory'
        }
    ]
    for t_info in teachers_to_seed:
        u = User.query.filter_by(email=t_info['email']).first()
        if not u:
            u = User(name=t_info['name'], email=t_info['email'], role='teacher', must_change_password=False)
            u.set_password('teacher123')
            db.session.add(u)
            db.session.flush()
            
            t = Teacher(user_id=u.id, subject=t_info['subject'])
            db.session.add(t)
            print(f"[OK] Seeded teacher: {t_info['email']}")
        else:
            u.must_change_password = False
            # Check if Teacher profile exists for this user
            t = Teacher.query.filter_by(user_id=u.id).first()
            if not t:
                t = Teacher(user_id=u.id, subject=t_info['subject'])
                db.session.add(t)
                print(f"[OK] Restored missing teacher profile for: {t_info['email']}")
    db.session.commit()


def seed_demo_data():
    """Insert demo data safely and non-destructively."""
    from models import User

    # 1. CLEAN SEED STRUCTURE: Single, valid Python conditional structure for base admin seeding
    admin_exists = User.query.filter_by(email='admin@school.com').first() is not None
    if not admin_exists:
        # ── Base accounts ────────────────────────────────────────────────
        admin_user = User(name='System Admin', email='admin@school.com', role='admin', must_change_password=False)
        admin_user.set_password('admin123')
        db.session.add(admin_user)
        db.session.commit()
        print('[OK] Base admin account seeded.')

    # 3. FINAL VALID TEACHER STRUCTURE ONLY: Seed the multi-teachers safely and non-destructively
    try:
        _seed_multi_teachers()
    except Exception as e:
        print(f'[WARN] Multi-teacher seed skipped (non-critical): {e}')

    # 4. Seed academic structure
    try:
        _seed_academic_structure()
    except Exception as e:
        print(f'[WARN] Academic structure seed skipped (non-critical): {e}')

    # 5. Seed teacher allocations
    try:
        _seed_teacher_allocations()
    except Exception as e:
        print(f'[WARN] Teacher allocations seed skipped (non-critical): {e}')

    # 6. Seed teacher schedules
    try:
        _seed_teacher_schedules()
    except Exception as e:
        print(f'[WARN] Teacher schedules seed skipped (non-critical): {e}')


def _seed_teacher_allocations():
    """Seed teacher subject/class allocations systematically across teachers."""
    from models import Teacher, Subject, TeacherAllocation

    teachers = Teacher.query.all()
    subjects = Subject.query.all()

    if not teachers or not subjects:
        return

    # Check if allocations already exist
    existing_count = TeacherAllocation.query.count()
    if existing_count > 0:
        print(f'[INFO] Teacher allocations already present ({existing_count} records).')
        return

    teacher_theory = next((t for t in teachers if t.user and t.user.email == 'teacher1@school.com'), None)
    if not teacher_theory:
        teacher_theory = next((t for t in teachers if 'theory' in (t.subject or '').lower() and 'lab' not in (t.subject or '').lower()), teachers[0])

    teacher_lab = next((t for t in teachers if t.user and t.user.email == 'teacher2@school.com'), None)
    if not teacher_lab:
        teacher_lab = next((t for t in teachers if (t.subject or '').lower() == 'lab'), teachers[min(1, len(teachers)-1)])

    teacher_both = next((t for t in teachers if t.user and t.user.email == 'teacher3@school.com'), None)
    if not teacher_both:
        teacher_both = next((t for t in teachers if 'lab' in (t.subject or '').lower() and 'theory' in (t.subject or '').lower()), teachers[-1])

    allocated_count = 0
    for s in subjects:
        if s.subject_type == 'Theory':
            target_teacher = teacher_theory
        elif s.subject_type == 'Lab':
            target_teacher = teacher_lab
        elif s.subject_type == 'Lab + Theory':
            target_teacher = teacher_both
        else:
            target_teacher = teacher_theory

        existing = TeacherAllocation.query.filter_by(teacher_id=target_teacher.id, subject_id=s.id).first()
        if not existing:
            alloc = TeacherAllocation(
                teacher_id=target_teacher.id,
                subject_id=s.id,
                class_name=s.semester or '4th Sem CSE(ICB)'
            )
            db.session.add(alloc)
            allocated_count += 1

    if allocated_count > 0:
        db.session.commit()
        print(f'[OK] Teacher allocations seeded ({allocated_count} allocations created).')




def _seed_academic_structure():
    """Seed 8 semesters with exactly 30 demo students each + 3 subjects each. Safe to call multiple times."""
    from models import User, Student, Subject, Class
    from sqlalchemy import text

    FIRST_NAMES = [
        'Aditya', 'Bhavana', 'Chetan', 'Deepika', 'Eshan',
        'Farida', 'Ganesh', 'Harini', 'Ishaan', 'Jyothi',
        'Kiran', 'Lakshmi', 'Manoj', 'Nandini', 'Om',
        'Priyanka', 'Qasim', 'Rohit', 'Shruti', 'Tarun',
        'Uma', 'Vani', 'Wasim', 'Xena', 'Yash',
        'Zara', 'Aryan', 'Bhoomika', 'Chirag', 'Diya'
    ]
    SURNAMES = [
        'Kumar', 'Reddy', 'Patil', 'Sharma', 'Verma',
        'Begum', 'Nair', 'Pillai', 'Gupta', 'Rao'
    ]
    student_list = []

    # ── Semester/subject definitions ─────────────────────────────────
    SEMESTERS = [
        {
            'label': '1st Sem CSE(ICB)',
            'prefix': '1S',
            'usn_prefix': '4al25ic',
            'start_usn': 1,
            'subjects': [
                ('Physics',             'Theory'),
                ('C Programming',       'Lab + Theory'),
                ('Basic Electronics',   'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '2nd Sem CSE(ICB)',
            'prefix': '2S',
            'usn_prefix': '4al24ic',
            'start_usn': 1,
            'subjects': [
                ('Chemistry',           'Theory'),
                ('Data Structures',     'Lab + Theory'),
                ('Python Lab',          'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '3rd Sem CSE(ICB)',
            'prefix': '3S',
            'usn_prefix': '4al23ic',
            'start_usn': 1,
            'subjects': [
                ('Analog Circuits',     'Theory'),
                ('Digital Logic Lab',   'Lab'),
                ('Algorithms',          'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '4th Sem CSE(ICB)',
            'prefix': '4S',
            'usn_prefix': '4al22ic',
            'start_usn': 1,
            'subjects': [
                ('DBMS',              'Theory'),
                ('Java Lab',          'Lab'),
                ('Operating Systems', 'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '5th Sem CSE(ICB)',
            'prefix': '5S',
            'usn_prefix': '4al21ic',
            'start_usn': 1,
            'subjects': [
                ('Computer Networks', 'Theory'),
                ('Microcontrollers',  'Lab'),
                ('Machine Learning',  'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '6th Sem CSE(ICB)',
            'prefix': '6S',
            'usn_prefix': '4al20ic',
            'start_usn': 1,
            'subjects': [
                ('Cloud Computing',      'Theory'),
                ('CN Lab',               'Lab'),
                ('Artificial Intelligence', 'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '7th Sem CSE(ICB)',
            'prefix': '7S',
            'usn_prefix': '4al19ic',
            'start_usn': 1,
            'subjects': [
                ('Cyber Security',      'Theory'),
                ('Project Phase 1',     'Lab'),
                ('Web Tech Lab',        'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '8th Sem CSE(ICB)',
            'prefix': '8S',
            'usn_prefix': '4al18ic',
            'start_usn': 1,
            'subjects': [
                ('DevOps',              'Theory'),
                ('Project Lab',         'Lab'),
                ('Seminar',             'Theory'),
            ],
            'students': student_list,
        },
    ]

    any_changes = False

    for sem_idx, sem in enumerate(SEMESTERS):
        semester_label = sem['label']

        # ── Subjects for this semester ───────────────────────────────
        for (subj_name, subj_type) in sem['subjects']:
            existing = Subject.query.filter_by(name=subj_name).first()
            if not existing:
                new_subj = Subject(name=subj_name, subject_type=subj_type, semester=semester_label)
                db.session.add(new_subj)
                db.session.flush()
                db.session.add(Class(subject_id=new_subj.id, total_classes=0))
                any_changes = True
            else:
                # Patch semester/subject_type safely
                if existing.subject_type != subj_type or existing.semester != semester_label:
                    existing.subject_type = subj_type
                    existing.semester = semester_label
                    any_changes = True

        # ── Students for this semester ───────────────────────────────
        existing_usns = {s.usn for s in Student.query.all()}
        existing_emails = {u.email for u in User.query.all()}
        from werkzeug.security import generate_password_hash
        default_student_hash = generate_password_hash('student123')
        usn_counter = sem['start_usn']

        student_names = []
        for i in range(30):
            k = sem_idx * 30 + i
            first = FIRST_NAMES[k // 10]
            last = SURNAMES[k % 10]
            student_names.append(f"{first} {last}")

        for i, student_name in enumerate(student_names):
            usn = f"{sem['usn_prefix']}{str(usn_counter + i).zfill(3)}"
            
            # Use unique email logic based on USN to avoid collisions across resets
            safe_email_name = student_name.lower().replace(' ', '.')
            email = f"{sem['prefix'].lower()}.{safe_email_name}@college.edu"

            if usn in existing_usns:
                # Patch semester/section
                stud = Student.query.filter_by(usn=usn).first()
                if stud and (stud.semester != semester_label or stud.section != 'ICB'):
                    stud.semester = semester_label
                    stud.section = 'ICB'
                    any_changes = True
                if stud and stud.user:
                    stud.user.must_change_password = False
                continue

            # Ensure unique email across the DB
            suffix = 0
            base_email = email
            while email in existing_emails:
                suffix += 1
                email = base_email.replace('@', f'{suffix}@')
            existing_emails.add(email)

            u = User(name=student_name, email=email, role='student', must_change_password=False, password_hash=default_student_hash)
            db.session.add(u)
            db.session.flush()

            db.session.add(Student(user_id=u.id, usn=usn, semester=semester_label, section='ICB'))
            any_changes = True

    if any_changes:
        db.session.commit()
        print('[OK] Academic structure seeded (6 semesters, students & subjects).')
    else:
        print('[INFO] Academic structure already present, patching metadata only.')


def _seed_teacher_schedules():
    """Seed schedule slots for each weekday for demo purposes."""
    from models import User, Subject, TeacherSchedule

    # Define the schedule templates
    schedule_data = []
    
    # Add the requested schedule for teacher1 on all weekdays so it always shows "today"
    # 9:00 - 9:50 | Operating Systems | CSE-A | Room 201
    # 10:00 - 10:50 | Computer Networks | CSE-A | Room 201
    # 11:10 - 12:00 | Python Lab | CSE-A | Lab 3
    # 1:30 - 2:20 | Cyber Security | CSE-B | Room 305
    # 2:30 - 3:20 | Database Systems | CSE-B | Room 305
    
    for day in ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']:
        schedule_data.extend([
            (day, 'teacher1@school.com', 'Operating Systems', '09:00 AM', '09:50 AM', 'Room 201', 'CSE-A'),
            (day, 'teacher1@school.com', 'Computer Networks', '10:00 AM', '10:50 AM', 'Room 201', 'CSE-A'),
            (day, 'teacher1@school.com', 'Python Lab', '11:10 AM', '12:00 PM', 'Lab 3', 'CSE-A'),
            (day, 'teacher1@school.com', 'Cyber Security', '01:30 PM', '02:20 PM', 'Room 305', 'CSE-B'),
            (day, 'teacher1@school.com', 'DBMS', '02:30 PM', '03:20 PM', 'Room 305', 'CSE-B') # Note: using 'DBMS' as subject name as 'Database Systems' might not exist
        ])

    any_changes = False
    for day, t_email, subj_name, start, end, room, class_name in schedule_data:
        teacher_user = User.query.filter_by(email=t_email).first()
        subj = Subject.query.filter_by(name=subj_name).first()
        if teacher_user and subj:
            existing = TeacherSchedule.query.filter_by(
                teacher_id=teacher_user.id,
                subject_id=subj.id,
                day_of_week=day,
                start_time=start
            ).first()
            if not existing:
                slot = TeacherSchedule(
                    teacher_id=teacher_user.id,
                    subject_id=subj.id,
                    class_name=class_name,
                    day_of_week=day,
                    start_time=start,
                    end_time=end,
                    room=room
                )
                db.session.add(slot)
                any_changes = True

    if any_changes:
        db.session.commit()
        print('[OK] Teacher schedules seeded.')
    else:
        print('[INFO] Teacher schedules already seeded.')


# ── Local dev entry point ────────────────────────────────────────
if __name__ == '__main__':
    app = create_app()
    port = int(os.environ.get('PORT', 5000))
    print(f'[*] Attendance System running at http://127.0.0.1:{port}')
    app.run(debug=True, use_reloader=False, host='0.0.0.0', port=port)
