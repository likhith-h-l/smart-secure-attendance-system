"""
Attendance Management System - Database Models
Defines all SQLAlchemy ORM models for the application.

Tables: Users, Students, Teachers, Subjects, Attendance, Classes
"""

from database import db
from sqlalchemy.orm import synonym
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime, date, timedelta
import json


# ═══════════════════════════════════════════════════════════════════
# 1. Users Table
# ═══════════════════════════════════════════════════════════════════
class User(db.Model):
    """
    Base user table for authentication.
    Both students and teachers have a row here.
    The 'role' column decides which profile table to look at.
    """
    __tablename__ = 'users'

    id            = db.Column(db.Integer, primary_key=True)
    name          = db.Column(db.String(100), nullable=False)
    email         = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    role          = db.Column(db.String(20), nullable=False, default='student')  # 'student' or 'teacher'
    must_change_password = db.Column(db.Boolean, default=True, nullable=False)
    created_at    = db.Column(db.DateTime, default=datetime.utcnow)
    last_login_at = db.Column(db.DateTime, nullable=True)
    last_active_at = db.Column(db.DateTime, nullable=True)
    last_ip       = db.Column(db.String(60), nullable=True)

    # ── Relationships to profile tables ───────────────────────────
    student_profile = db.relationship('Student', backref='user', uselist=False, cascade='all, delete-orphan')
    teacher_profile = db.relationship('Teacher', backref='user', uselist=False, cascade='all, delete-orphan')

    # ── Password helpers ──────────────────────────────────────────
    def set_password(self, password):
        """Hash and store the password."""
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        """Verify the password against the stored hash."""
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        """Convert the user object to a dictionary."""
        is_online = False
        if self.last_active_at:
            from datetime import timedelta
            is_online = (datetime.utcnow() - self.last_active_at) < timedelta(minutes=15)

        data = {
            'id': self.id,
            'name': self.name,
            'email': self.email,
            'role': self.role,
            'must_change_password': self.must_change_password,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'last_login_at': self.last_login_at.strftime('%Y-%m-%d %H:%M:%S') if self.last_login_at else None,
            'last_active_at': self.last_active_at.strftime('%Y-%m-%d %H:%M:%S') if self.last_active_at else None,
            'is_online': is_online
        }
        # Attach profile-specific fields
        if self.role == 'student' and self.student_profile:
            data['student_id'] = self.student_profile.usn
            data['usn'] = self.student_profile.usn
        elif self.role == 'teacher' and self.teacher_profile:
            data['teacher_id'] = self.teacher_profile.id
            data['subject'] = self.teacher_profile.subject
            data['designation'] = self.teacher_profile.designation
            data['phone'] = self.teacher_profile.phone
        return data


# ═══════════════════════════════════════════════════════════════════
# 2. Students Table
# ═══════════════════════════════════════════════════════════════════
class Student(db.Model):
    """
    Student profile linked to a User.
    Stores the University Seat Number (USN) as primary key.
    """
    __tablename__ = 'students'

    usn              = db.Column(db.String(20), primary_key=True)
    user_id          = db.Column(db.Integer, db.ForeignKey('users.id'), unique=True, nullable=False)
    mobile_no        = db.Column(db.String(15), nullable=True)
    parent_mobile_no = db.Column(db.String(15), nullable=True)
    parent_email     = db.Column(db.String(120), nullable=True)
    mentor_email     = db.Column(db.String(120), nullable=True)
    semester         = db.Column(db.String(20), nullable=True, default='')
    section          = db.Column(db.String(20), nullable=True, default='')

    # ── Relationships ─────────────────────────────────────────────
    attendances = db.relationship('Attendance', backref='student', lazy='dynamic', cascade='all, delete-orphan')

    @property
    def id(self):
        return self.usn

    def to_dict(self):
        return {
            'id': self.usn, # For frontend compatibility where ID was expected
            'usn': self.usn,
            'user_id': self.user_id,
            'name': self.user.name if self.user else None,
            'email': self.user.email if self.user else None,
            'mobile_no': self.mobile_no,
            'parent_mobile_no': self.parent_mobile_no,
            'parent_email': self.parent_email,
            'mentor_email': self.mentor_email,
            'semester': self.semester,
            'section': self.section
        }


# ═══════════════════════════════════════════════════════════════════
# 3. Teachers Table
# ═══════════════════════════════════════════════════════════════════
class Teacher(db.Model):
    """
    Teacher profile linked to a User.
    Stores the subject the teacher handles.
    """
    __tablename__ = 'teachers'

    id          = db.Column(db.Integer, primary_key=True)
    user_id     = db.Column(db.Integer, db.ForeignKey('users.id'), unique=True, nullable=False)
    subject     = db.Column(db.String(100), nullable=False)
    phone       = db.Column(db.String(15), nullable=True)
    designation = db.Column(db.String(50), nullable=True)

    def to_dict(self, include_allocations=True):
        data = {
            'id': self.id,
            'user_id': self.user_id,
            'subject': self.subject,
            'department': self.subject,
            'phone': self.phone,
            'designation': self.designation or 'Assistant Professor',
            'name': self.user.name if self.user else None,
            'email': self.user.email if self.user else None
        }
        if include_allocations:
            data['allocations'] = [a.to_dict() for a in self.allocations]
        return data


# ═══════════════════════════════════════════════════════════════════
# 3b. Teacher Timetables Table
# ═══════════════════════════════════════════════════════════════════
class TeacherTimetable(db.Model):
    """
    Stores a timetable image for each teacher.
    One active timetable per teacher (enforced by unique constraint on teacher_id).
    """
    __tablename__ = 'teacher_timetables'

    id          = db.Column(db.Integer, primary_key=True)
    teacher_id  = db.Column(db.Integer, db.ForeignKey('teachers.id', ondelete='CASCADE'), unique=True, nullable=False)
    image_path  = db.Column(db.String(500), nullable=False)   # e.g. '/uploads/timetables/5_abc123.png'
    filename    = db.Column(db.String(255), nullable=True)     # original filename
    created_at  = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at  = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    teacher = db.relationship('Teacher', backref=db.backref('timetable', uselist=False, cascade='all, delete-orphan'))

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_id': self.teacher_id,
            'image_path': self.image_path,
            'filename': self.filename,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# 4. Subjects Table
# ═══════════════════════════════════════════════════════════════════
class Subject(db.Model):
    """Represents a course / subject."""
    __tablename__ = 'subjects'
    __table_args__ = (
        db.UniqueConstraint('name', 'semester', name='uq_subject_sem'),
    )

    id   = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    subject_type = db.Column(db.String(20), nullable=True, default='Theory')
    semester = db.Column(db.String(20), nullable=True, default='')
    theory_weight = db.Column(db.Integer, default=1, nullable=False)
    lab_weight = db.Column(db.Integer, default=3, nullable=False)

    # ── Relationships ─────────────────────────────────────────────
    attendances = db.relationship('Attendance', backref='subject', lazy='dynamic')
    classes     = db.relationship('Class', backref='subject', uselist=False, cascade='all, delete-orphan')

    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'subject_type': self.subject_type,
            'semester': self.semester,
            'theory_weight': self.theory_weight,
            'lab_weight': self.lab_weight,
            'total_classes': self.classes.total_classes if self.classes else 0
        }


# ═══════════════════════════════════════════════════════════════════
# 5. Attendance Table
# ═══════════════════════════════════════════════════════════════════
class Attendance(db.Model):
    """
    Records attendance for a student in a subject on a given date.
    Optionally stores a file path for proof (e.g. uploaded image).
    """
    __tablename__ = 'attendance'

    id   = db.Column(db.Integer, primary_key=True)
    student_usn  = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False, index=True)
    student_id   = synonym('student_usn')
    subject_id   = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False, index=True)
    schedule_id  = db.Column(db.Integer, db.ForeignKey('teacher_schedules.id'), nullable=True)
    date         = db.Column(db.Date, nullable=False, default=date.today, index=True)
    status       = db.Column(db.String(10), nullable=False, default='absent', index=True)  # 'present' or 'absent'
    proof_file   = db.Column(db.String(255), nullable=True)  # Optional file path for proof
    proof_status = db.Column(db.String(10), nullable=True, index=True)   # 'pending', 'approved', or 'rejected'
    student_notif_seen = db.Column(db.Boolean, default=False)
    created_at   = db.Column(db.DateTime, default=datetime.utcnow, index=True)

    # Phase 1: Multiple Lectures & Extra Classes Support
    attendance_type = db.Column(db.String(20), nullable=False, default='REGULAR')
    start_time   = db.Column(db.String(20), nullable=True)
    end_time     = db.Column(db.String(20), nullable=True)
    
    # New Architecture Fields
    teacher_id   = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    period_id    = db.Column(db.Integer, nullable=True)
    period_name  = db.Column(db.String(50), nullable=True)
    updated_at   = db.Column(db.DateTime, nullable=True, onupdate=datetime.utcnow)
    additional_reason = db.Column(db.String(255), nullable=True)
    attendance_component = db.Column(db.String(20), nullable=True)
    
    # Rejection Details
    rejection_comment = db.Column(db.String(500), nullable=True)
    rejected_by       = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    rejected_at       = db.Column(db.DateTime, nullable=True)

    # Proof Tracking
    proof_uploaded_at = db.Column(db.DateTime, nullable=True)
    approved_by       = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    approved_at       = db.Column(db.DateTime, nullable=True)

    teacher = db.relationship('User', foreign_keys=[teacher_id])

    def to_dict(self):
        # Default proof_status to 'pending' when a file exists but status was never set
        effective_proof_status = self.proof_status
        if self.proof_file and not effective_proof_status:
            effective_proof_status = 'pending'

        # Fetch the latest correction request status
        from models import AttendanceChangeRequest, TeacherSchedule
        latest_req = AttendanceChangeRequest.query.filter_by(attendance_id=self.id).order_by(AttendanceChangeRequest.created_at.desc()).first()
        correction_status = latest_req.status if latest_req else None
        
        start_time = self.start_time
        end_time = self.end_time
        
        # Teacher ID and Name Resolution
        actual_teacher_id = self.teacher_id
        actual_teacher_name = None
        
        if self.teacher and self.teacher.name:
            t_name = self.teacher.name.strip()
            if t_name.lower() != "system admin":
                actual_teacher_name = t_name
            
        # Fallback for legacy records created before teacher_id bug was fixed
        if not actual_teacher_name and self.student and self.subject_id:
            from models import TeacherAllocation
            allocation = TeacherAllocation.query.filter_by(
                subject_id=self.subject_id,
                class_name=self.student.semester
            ).first()
            if allocation and allocation.teacher and allocation.teacher.user:
                t_name = allocation.teacher.user.name.strip()
                if t_name.lower() != "system admin":
                    actual_teacher_id = allocation.teacher.user.id
                    actual_teacher_name = t_name

        if not actual_teacher_name:
            actual_teacher_name = "Unknown Faculty"

        return {
            'id': self.id,
            'student_id': self.student_usn,
            'student_name': self.student.user.name if self.student and self.student.user else None,
            'student_usn': self.student_usn,
            'semester': self.student.semester if self.student else None,
            'section': self.student.section if self.student else None,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'subject_type': self.subject.subject_type if self.subject else None,
            'date': self.date.isoformat() if self.date else None,
            'status': self.status,
            'proof_file': self.proof_file,
            'proof_status': effective_proof_status,
            'rejection_comment': self.rejection_comment,
            'proof_uploaded_at': self.proof_uploaded_at.isoformat() if self.proof_uploaded_at else None,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'correction_status': correction_status,
            'start_time': start_time,
            'end_time': end_time,
            'period_id': self.period_id,
            'period_name': self.period_name,
            'attendance_type': self.attendance_type,
            'attendance_component': self.attendance_component,
            'additional_reason': self.additional_reason,
            'teacher_id': actual_teacher_id,
            'teacher_name': actual_teacher_name,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# 6. Classes Table
# ═══════════════════════════════════════════════════════════════════
class Class(db.Model):
    """Tracks total number of classes conducted per subject."""
    __tablename__ = 'classes'

    id            = db.Column(db.Integer, primary_key=True)
    subject_id    = db.Column(db.Integer, db.ForeignKey('subjects.id'), unique=True, nullable=False)
    total_classes = db.Column(db.Integer, nullable=False, default=0)

    def to_dict(self):
        return {
            'id': self.id,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'total_classes': self.total_classes
        }


# ═══════════════════════════════════════════════════════════════════
# 7. Teacher Shortage Warnings
# ═══════════════════════════════════════════════════════════════════
class TeacherShortageWarning(db.Model):
    """Tracks which teachers have seen which student's attendance shortage warning."""
    __tablename__ = 'teacher_shortage_warnings'

    id = db.Column(db.Integer, primary_key=True)
    teacher_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    student_usn = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    student_id = synonym('student_usn')
    is_viewed = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    last_viewed_at = db.Column(db.DateTime, nullable=True)


# ═══════════════════════════════════════════════════════════════════
# 8. Teacher Notification Read Receipts (proof / approved / rejected)
# ═══════════════════════════════════════════════════════════════════
class TeacherNotifRead(db.Model):
    """Tracks which proof-type notifications a teacher has marked as read."""
    __tablename__ = 'teacher_notif_reads'

    id = db.Column(db.Integer, primary_key=True)
    teacher_id   = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    # The attendance record this notification references
    attendance_id = db.Column(db.Integer, db.ForeignKey('attendance.id'), nullable=False)
    notif_type   = db.Column(db.String(20), nullable=False)  # 'proof' | 'approved' | 'rejected'
    read_at      = db.Column(db.DateTime, default=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint('teacher_id', 'attendance_id', 'notif_type', name='uq_teacher_notif_read'),
    )


# ═══════════════════════════════════════════════════════════════════
# 8b. Student Academic Notification Read Receipts
# ═══════════════════════════════════════════════════════════════════
class StudentNotifRead(db.Model):
    """Tracks which resource/assignment notifications a student has marked as read."""
    __tablename__ = 'student_notif_reads'

    id         = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    notif_type = db.Column(db.String(20), nullable=False)  # 'resource'
    ref_id     = db.Column(db.Integer, nullable=False)
    read_at    = db.Column(db.DateTime, default=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint('student_id', 'notif_type', 'ref_id', name='uq_student_notif_read'),
    )

    def to_dict(self):
        return {
            'id': self.id,
            'student_id': self.student_id,
            'notif_type': self.notif_type,
            'ref_id': self.ref_id,
            'read_at': self.read_at.isoformat() if self.read_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# 8c. Admin Notification Read Receipts
# ═══════════════════════════════════════════════════════════════════
class AdminNotifRead(db.Model):
    """Tracks which alerts and notifications an admin has marked as read."""
    __tablename__ = 'admin_notif_reads'

    id         = db.Column(db.Integer, primary_key=True)
    admin_id   = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    notif_type = db.Column(db.String(50), nullable=False)  # 'shortage', 'exceed_classes', 'proof', 'correction', 'all'
    ref_id     = db.Column(db.String(100), nullable=False) # student USN/ID, teacher ID, attendance ID, or 'ALL'
    read_at    = db.Column(db.DateTime, default=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint('admin_id', 'notif_type', 'ref_id', name='uq_admin_notif_read'),
    )

    def to_dict(self):
        return {
            'id': self.id,
            'admin_id': self.admin_id,
            'notif_type': self.notif_type,
            'ref_id': self.ref_id,
            'read_at': self.read_at.isoformat() if self.read_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# 9. Teacher Allocations Mapping Table
# ═══════════════════════════════════════════════════════════════════
class TeacherAllocation(db.Model):
    """Represents a mapping of subjects and labs to classes/semesters for teachers."""
    __tablename__ = 'teacher_allocations'

    id         = db.Column(db.Integer, primary_key=True)
    teacher_id = db.Column(db.Integer, db.ForeignKey('teachers.id', ondelete='CASCADE'), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='CASCADE'), nullable=False)
    class_name = db.Column(db.String(100), nullable=True) # Now nullable, kept for future use

    __table_args__ = (
        db.UniqueConstraint('teacher_id', 'subject_id', name='uq_teacher_subject'),
    )

    teacher = db.relationship('Teacher', backref=db.backref('allocations', lazy=True, cascade='all, delete-orphan'))
    subject = db.relationship('Subject', backref=db.backref('allocations', lazy=True))

    def to_dict(self):
        semester_val = self.subject.semester if (self.subject and self.subject.semester) else (self.class_name or 'General')
        class_name_val = self.class_name or (self.subject.semester if self.subject else '')
        subj_type = self.subject.subject_type if self.subject else 'Theory'
        dept_val = self.teacher.subject if (self.teacher and self.teacher.subject) else 'Computer Science & Engineering (ICB)'
        credits_val = 3 if subj_type != 'Lab' else 2
        if self.subject and hasattr(self.subject, 'theory_weight') and self.subject.theory_weight:
            credits_val = self.subject.theory_weight if subj_type != 'Lab' else (self.subject.lab_weight if hasattr(self.subject, 'lab_weight') and self.subject.lab_weight else 2)

        return {
            'id': self.id,
            'teacher_id': self.teacher_id,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'department': dept_val,
            'semester': semester_val,
            'class_name': class_name_val,
            'subject_type': subj_type,
            'section': 'ICB',
            'credits': credits_val
        }


# ═══════════════════════════════════════════════════════════════════
# 10. Import History Table
# ═══════════════════════════════════════════════════════════════════
class ImportHistory(db.Model):
    """Tracks bulk imports performed by administrators."""
    __tablename__ = 'import_history'

    id = db.Column(db.Integer, primary_key=True)
    import_type = db.Column(db.String(50), nullable=False, default='Teacher')
    filename = db.Column(db.String(255), nullable=False)
    mode = db.Column(db.String(50), nullable=False)  # 'merge' or 'replace'
    total_rows = db.Column(db.Integer, default=0)
    new_records = db.Column(db.Integer, default=0)
    updated_records = db.Column(db.Integer, default=0)
    skipped = db.Column(db.Integer, default=0)
    failed = db.Column(db.Integer, default=0)
    imported_by = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    status = db.Column(db.String(50), nullable=False, default='Success')
    duration_seconds = db.Column(db.Float, default=0.0)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    imported_by_user = db.relationship('User', foreign_keys=[imported_by])

    def to_dict(self):
        return {
            'id': self.id,
            'import_type': self.import_type,
            'filename': self.filename,
            'mode': self.mode,
            'total_rows': self.total_rows,
            'new_records': self.new_records,
            'updated_records': self.updated_records,
            'skipped': self.skipped,
            'failed': self.failed,
            'imported_by': self.imported_by_user.name if self.imported_by_user else None,
            'status': self.status,
            'duration_seconds': round(self.duration_seconds, 2) if self.duration_seconds else 0.0,
            'created_at': self.created_at.isoformat() if self.created_at else None
        }





class AttendanceAuditLog(db.Model):
    __tablename__ = 'attendance_audit_logs'

    id          = db.Column(db.Integer, primary_key=True)
    teacher_id  = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    student_usn = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    subject_id  = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False)
    old_status  = db.Column(db.String(10), nullable=False)
    new_status  = db.Column(db.String(10), nullable=False)
    timestamp   = db.Column(db.DateTime, default=datetime.utcnow)

    # Relationships
    teacher = db.relationship('User', foreign_keys=[teacher_id])
    student = db.relationship('Student', foreign_keys=[student_usn])
    subject = db.relationship('Subject', foreign_keys=[subject_id])

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_name': self.teacher.name if self.teacher else 'Unknown',
            'student_name': self.student.user.name if self.student and self.student.user else 'Unknown',
            'student_usn': self.student_usn,
            'subject_name': self.subject.name if self.subject else 'Unknown',
            'old_status': self.old_status,
            'new_status': self.new_status,
            'timestamp': self.timestamp.isoformat() if self.timestamp else None
        }


class AttendanceChangeRequest(db.Model):
    __tablename__ = 'attendance_change_requests'

    id            = db.Column(db.Integer, primary_key=True)
    attendance_id = db.Column(db.Integer, db.ForeignKey('attendance.id', ondelete='CASCADE'), nullable=True, index=True)
    requested_by  = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False, index=True)
    student_usn   = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False, index=True)
    subject_id    = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False, index=True)
    date          = db.Column(db.Date, nullable=False, index=True)
    old_status    = db.Column(db.String(10), nullable=True)
    new_status    = db.Column(db.String(10), nullable=False)
    status          = db.Column(db.String(20), default='pending', index=True)
    reason          = db.Column(db.String(255), nullable=True)
    teacher_comment = db.Column(db.String(500), nullable=True)
    created_at      = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    reviewed_by     = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    reviewed_at     = db.Column(db.DateTime, nullable=True)
    student_notif_seen = db.Column(db.Boolean, default=False)

    teacher = db.relationship('User', foreign_keys=[requested_by])
    reviewer = db.relationship('User', foreign_keys=[reviewed_by])
    student = db.relationship('Student', foreign_keys=[student_usn])
    subject = db.relationship('Subject', foreign_keys=[subject_id])
    attendance = db.relationship('Attendance', foreign_keys=[attendance_id])

    def to_dict(self):
        att_comp = self.attendance.attendance_component if self.attendance else None
        subj_name = self.subject.name if self.subject else 'Unknown'
        if att_comp:
            subj_name = f"{subj_name} ({att_comp})"
            
        return {
            'id': self.id,
            'attendance_id': self.attendance_id,
            'requested_by_name': self.teacher.name if self.teacher else 'Unknown',
            'student_name': self.student.user.name if self.student and self.student.user else 'Unknown',
            'student_usn': self.student_usn,
            'semester': self.student.semester if self.student else 'Unknown',
            'subject_name': subj_name,
            'date': self.date.isoformat() if self.date else None,
            'period_name': self.attendance.period_name if self.attendance and self.attendance.period_name else 'N/A',
            'start_time': self.attendance.start_time if self.attendance else None,
            'end_time': self.attendance.end_time if self.attendance else None,
            'old_status': self.old_status,
            'new_status': self.new_status,
            'status': self.status,
            'reason': self.reason,
            'teacher_comment': self.teacher_comment,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'reviewed_by_name': self.reviewer.name if self.reviewer else 'Unknown',
            'reviewed_at': self.reviewed_at.isoformat() if self.reviewed_at else None,
            'student_notif_seen': self.student_notif_seen,
            'proof_file': self.attendance.proof_file if self.attendance else None,
            'proof_attached': bool(self.attendance.proof_file) if self.attendance else False
        }


class PasswordOTP(db.Model):
    __tablename__ = 'password_otps'

    id              = db.Column(db.Integer, primary_key=True)
    email           = db.Column(db.String(120), nullable=False)
    otp_code        = db.Column(db.String(255), nullable=False)
    expires_at      = db.Column(db.DateTime, nullable=False)
    is_used         = db.Column(db.Boolean, default=False)
    failed_attempts = db.Column(db.Integer, default=0)
    created_at      = db.Column(db.DateTime, default=datetime.utcnow)


# ═══════════════════════════════════════════════════════════════════
# System Settings (key-value store for configurable thresholds/email)
# ═══════════════════════════════════════════════════════════════════
class SystemSettings(db.Model):
    """
    Key-value configuration store.
    Keys: shortage_threshold, warning_threshold, mail_enabled, etc.
    """
    __tablename__ = 'system_settings'

    id         = db.Column(db.Integer, primary_key=True)
    key        = db.Column(db.String(100), unique=True, nullable=False)
    value      = db.Column(db.String(500), nullable=False)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    @staticmethod
    def get(key, default=None):
        """Fetch a setting value by key; returns default if not found."""
        row = SystemSettings.query.filter_by(key=key).first()
        return row.value if row else default

    @staticmethod
    def set(key, value):
        """Upsert a setting."""
        row = SystemSettings.query.filter_by(key=key).first()
        if row:
            row.value = str(value)
            row.updated_at = datetime.utcnow()
        else:
            row = SystemSettings(key=key, value=str(value))
            db.session.add(row)
        db.session.commit()

    def to_dict(self):
        return {'key': self.key, 'value': self.value}


# ═══════════════════════════════════════════════════════════════════
# Email Log (tracks sent emails to avoid duplicates)
# ═══════════════════════════════════════════════════════════════════
class EmailLog(db.Model):
    """Records every email attempt so we don't spam duplicates."""
    __tablename__ = 'email_logs'

    id          = db.Column(db.Integer, primary_key=True)
    to_email    = db.Column(db.String(120), nullable=False)
    subject     = db.Column(db.String(255), nullable=False)
    email_type  = db.Column(db.String(50), nullable=False)  # 'shortage'|'proof_approved'|'proof_rejected'|'monthly_report'
    reference   = db.Column(db.String(100), nullable=True)  # e.g. "{student_usn}_{subject_id}_{date}"
    status      = db.Column(db.String(20), default='sent')  # 'sent'|'failed'|'skipped'
    sent_at     = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id': self.id,
            'to_email': self.to_email,
            'subject': self.subject,
            'email_type': self.email_type,
            'reference': self.reference,
            'status': self.status,
            'sent_at': self.sent_at.isoformat() if self.sent_at else None
        }

# ═══════════════════════════════════════════════════════════════════
# Admin Audit Log (tracks sensitive actions like password resets)
# ═══════════════════════════════════════════════════════════════════
class AdminAuditLog(db.Model):
    """Records administrative actions for auditing purposes."""
    __tablename__ = 'admin_audit_logs'

    id          = db.Column(db.Integer, primary_key=True)
    admin_id    = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    action      = db.Column(db.String(100), nullable=False)  # e.g., 'Reset Password'
    target_type = db.Column(db.String(50), nullable=False)   # e.g., 'Teacher' or 'Student'
    target_name = db.Column(db.String(100), nullable=False)  # e.g., 'Ramaprasad'
    ip_address  = db.Column(db.String(50), nullable=True)
    timestamp   = db.Column(db.DateTime, default=datetime.utcnow)
    
    admin       = db.relationship('User', foreign_keys=[admin_id])

    def to_dict(self):
        return {
            'id': self.id,
            'admin_name': self.admin.name if self.admin else 'Unknown',
            'action': self.action,
            'target_type': self.target_type,
            'target_name': self.target_name,
            'ip_address': self.ip_address,
            'timestamp': self.timestamp.isoformat() if self.timestamp else None
        }

# ═══════════════════════════════════════════════════════════════════
# 10. Teacher Timetable Schedule Table
# ═══════════════════════════════════════════════════════════════════
class TeacherSchedule(db.Model):
    """Represents a scheduled class slot for a teacher and subject."""
    __tablename__ = 'teacher_schedules'

    id          = db.Column(db.Integer, primary_key=True)
    teacher_id  = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    subject_id  = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='CASCADE'), nullable=False)
    class_name  = db.Column(db.String(100), nullable=False)
    day_of_week = db.Column(db.String(20), nullable=False)  # 'Monday', 'Tuesday', etc.
    start_time  = db.Column(db.String(20), nullable=False)   # e.g., '08:45 AM'
    end_time    = db.Column(db.String(20), nullable=False)   # e.g., '09:45 AM'
    room        = db.Column(db.String(50), nullable=True)    # e.g., 'Room A-201'

    teacher = db.relationship('User', foreign_keys=[teacher_id])
    subject = db.relationship('Subject', foreign_keys=[subject_id])

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_id': self.teacher_id,
            'teacher_name': self.teacher.name if self.teacher else 'Unknown',
            'teacher_email': self.teacher.email if self.teacher else 'Unknown',
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else 'Unknown',
            'class_name': self.class_name,
            'day_of_week': self.day_of_week,
            'start_time': self.start_time,
            'end_time': self.end_time,
            'room': self.room
        }


# ═══════════════════════════════════════════════════════════════════
# ═══════════════════════════════════════════════════════════════════
# New System: Task-Based Notifications
# ═══════════════════════════════════════════════════════════════════
class NotificationType:
    ABSENT_MARKED = "ABSENT_MARKED"
    PROOF_SUBMITTED = "PROOF_SUBMITTED"
    PROOF_APPROVED = "PROOF_APPROVED"
    PROOF_REJECTED = "PROOF_REJECTED"
    CORRECTION_REQUEST = "CORRECTION_REQUEST"
    CORRECTION_APPROVED = "CORRECTION_APPROVED"
    CORRECTION_REJECTED = "CORRECTION_REJECTED"
    ATTENDANCE_SHORTAGE = "ATTENDANCE_SHORTAGE"
    ADMIN_BROADCAST = "ADMIN_BROADCAST"
    GENERAL = "GENERAL"

class NotificationPriority:
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class Notification(db.Model):
    """Persistent, action-based notifications serving as a task queue."""
    __tablename__ = 'notifications'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    
    title = db.Column(db.String(255), nullable=False)
    message = db.Column(db.String(1000), nullable=False)
    type = db.Column(db.String(50), nullable=False) # NotificationType
    category = db.Column(db.String(50), nullable=True, default='attendance') # 'attendance', 'proofs', 'corrections', 'alerts'
    role = db.Column(db.String(30), nullable=True) # 'student', 'teacher', 'admin'
    
    reference_type = db.Column(db.String(50), nullable=True) # e.g. 'Attendance', 'CorrectionRequest', 'Subject'
    reference_id = db.Column(db.Integer, nullable=True)
    
    subject_id = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='SET NULL'), nullable=True)
    attendance_id = db.Column(db.Integer, nullable=True)
    proof_request_id = db.Column(db.Integer, nullable=True)
    
    priority = db.Column(db.String(20), default='NORMAL') # 'LOW', 'NORMAL', 'HIGH', 'CRITICAL'
    requires_action = db.Column(db.Boolean, default=False)
    is_read = db.Column(db.Boolean, default=False)
    read_at = db.Column(db.DateTime, nullable=True)
    
    status = db.Column(db.String(20), default='ACTIVE') # 'ACTIVE', 'READ', 'DISMISSED', 'DELETED'
    action_status = db.Column(db.String(20), default='PENDING') # 'PENDING', 'COMPLETED'
    
    action_url = db.Column(db.String(500), nullable=True)
    action_text = db.Column(db.String(100), nullable=True)
    icon = db.Column(db.String(50), default='general')
    opened_from = db.Column(db.String(50), nullable=True)
    created_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    expires_at = db.Column(db.DateTime, nullable=True)
    
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        db.Index('idx_notif_user_status', 'user_id', 'status'),
        db.Index('idx_notif_user_is_read', 'user_id', 'is_read'),
        db.Index('idx_notif_type', 'type'),
        db.Index('idx_notif_created_at', 'created_at'),
    )

    user = db.relationship('User', foreign_keys=[user_id])
    subject = db.relationship('Subject', foreign_keys=[subject_id])

    def to_dict(self):
        subj_name = None
        if self.subject:
            subj_name = self.subject.name
        elif self.subject_id:
            from models import Subject
            subj = Subject.query.get(self.subject_id)
            if subj:
                subj_name = subj.name

        cat = self.category
        if not cat:
            if 'proof' in self.type.lower():
                cat = 'proofs'
            elif 'correction' in self.type.lower():
                cat = 'corrections'
            elif 'shortage' in self.type.lower() or 'warning' in self.type.lower():
                cat = 'alerts'
            else:
                cat = 'attendance'

        return {
            'id': self.id,
            'notification_id': self.id,
            'user_id': self.user_id,
            'role': self.role or (self.user.role if self.user else None),
            'title': self.title,
            'message': self.message,
            'type': self.type,
            'category': cat,
            'reference_type': self.reference_type,
            'reference_id': self.reference_id,
            'related_id': self.reference_id or self.attendance_id or self.proof_request_id or 1,
            'subject_id': self.subject_id,
            'subject_name': subj_name or self.title,
            'attendance_id': self.attendance_id or (self.reference_id if self.reference_type == 'Attendance' else None),
            'proof_request_id': self.proof_request_id,
            'priority': self.priority,
            'requires_action': self.requires_action,
            'is_read': bool(self.is_read or self.status == 'READ'),
            'read': bool(self.is_read or self.status == 'READ'),
            'status': self.status,
            'action_status': self.action_status,
            'action_url': self.action_url,
            'action_text': self.action_text,
            'icon': self.icon,
            'opened_from': self.opened_from,
            'created_by': self.created_by,
            'expires_at': self.expires_at.isoformat() if self.expires_at else None,
            'created_at': self.created_at.strftime('%Y-%m-%d %H:%M:%S') if self.created_at else None,
            'date': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.strftime('%Y-%m-%d %H:%M:%S') if self.updated_at else None,
            'read_at': self.read_at.strftime('%Y-%m-%d %H:%M:%S') if self.read_at else None
        }

# ═══════════════════════════════════════════════════════════════════
# Student Notification Preference Table
# ═══════════════════════════════════════════════════════════════════
class StudentNotificationPreference(db.Model):
    """Granular notification category toggles and anti-spam state per student."""
    __tablename__ = 'student_notification_preferences'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, unique=True, index=True)
    
    enabled = db.Column(db.Boolean, default=True, nullable=False)
    attendance = db.Column(db.Boolean, default=True, nullable=False)
    proof_requests = db.Column(db.Boolean, default=True, nullable=False)
    attendance_corrections = db.Column(db.Boolean, default=True, nullable=False)
    attendance_shortage = db.Column(db.Boolean, default=True, nullable=False)
    announcements = db.Column(db.Boolean, default=True, nullable=False)
    system = db.Column(db.Boolean, default=True, nullable=False)
    
    last_shortage_percentage = db.Column(db.Float, nullable=True) # Used for 5% drop anti-spam check
    last_shortage_notified_at = db.Column(db.DateTime, nullable=True)
    
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = db.relationship('User', foreign_keys=[user_id])

    def to_dict(self):
        is_enabled = bool(self.enabled) if hasattr(self, 'enabled') and self.enabled is not None else True
        return {
            'enabled': is_enabled,
            'notifications_enabled': is_enabled,
            'attendance': bool(self.attendance),
            'proof_requests': bool(self.proof_requests),
            'attendance_corrections': bool(self.attendance_corrections),
            'attendance_shortage': bool(self.attendance_shortage),
            'announcements': bool(self.announcements),
            'system': bool(self.system),
            'last_shortage_percentage': self.last_shortage_percentage
        }

    @staticmethod
    def get_or_create(user_id):
        pref = StudentNotificationPreference.query.filter_by(user_id=user_id).first()
        if not pref:
            pref = StudentNotificationPreference(
                user_id=user_id,
                enabled=True,
                attendance=True,
                proof_requests=True,
                attendance_corrections=True,
                attendance_shortage=True,
                announcements=True,
                system=True
            )
            db.session.add(pref)
            try:
                db.session.commit()
            except Exception:
                db.session.rollback()
                pref = StudentNotificationPreference.query.filter_by(user_id=user_id).first()
        return pref

# 14. System Audit Log Table
# ═══════════════════════════════════════════════════════════════════
class SystemAuditLog(db.Model):
    """
    Enterprise audit trail recording administrative and critical actions:
    Logins, Logouts, Attendance mark, Modifications, Approvals, Rejections,
    Creation of teachers/students, Calendar operations, Settings changes.
    """
    __tablename__ = 'system_audit_logs'

    id         = db.Column(db.Integer, primary_key=True)
    action     = db.Column(db.String(100), nullable=False)
    user_id    = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    user_name  = db.Column(db.String(100), nullable=True)
    role       = db.Column(db.String(30), nullable=True)
    ip_address = db.Column(db.String(60), nullable=True)
    user_agent = db.Column(db.String(255), nullable=True)
    details    = db.Column(db.Text, nullable=True)
    old_val    = db.Column(db.Text, nullable=True)
    new_val    = db.Column(db.Text, nullable=True)
    timestamp  = db.Column(db.DateTime, default=datetime.utcnow)

    # Relationship
    user = db.relationship('User', foreign_keys=[user_id])

    def to_dict(self):
        return {
            'id': self.id,
            'action': self.action,
            'user_id': self.user_id,
            'user_name': self.user_name or (self.user.name if self.user else 'System'),
            'role': self.role or (self.user.role if self.user else 'System'),
            'ip_address': self.ip_address or '127.0.0.1',
            'user_agent': self.user_agent or 'Browser',
            'details': self.details or '',
            'old_val': self.old_val,
            'new_val': self.new_val,
            'timestamp': self.timestamp.strftime('%Y-%m-%d %H:%M:%S') if self.timestamp else None,
            'date': self.timestamp.isoformat() if self.timestamp else None
        }


# ═══════════════════════════════════════════════════════════════════
# 15. Database Backup Log Table
# ═══════════════════════════════════════════════════════════════════
class DatabaseBackupLog(db.Model):
    """Tracks manual and automated database backups for backup & restore manager."""
    __tablename__ = 'database_backup_logs'

    id              = db.Column(db.Integer, primary_key=True)
    filename        = db.Column(db.String(255), nullable=False)
    file_path       = db.Column(db.String(500), nullable=False)
    file_size_bytes = db.Column(db.BigInteger, default=0)
    created_by      = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    backup_type     = db.Column(db.String(50), default='Manual')
    status          = db.Column(db.String(30), default='Success')
    created_at      = db.Column(db.DateTime, default=datetime.utcnow)

    creator = db.relationship('User', foreign_keys=[created_by])

    def to_dict(self):
        size_kb = round(self.file_size_bytes / 1024, 1) if self.file_size_bytes else 0
        size_mb = round(self.file_size_bytes / (1024 * 1024), 2) if self.file_size_bytes else 0
        size_display = f"{size_mb} MB" if size_mb >= 1.0 else f"{size_kb} KB"
        return {
            'id': self.id,
            'filename': self.filename,
            'file_size_bytes': self.file_size_bytes,
            'file_size_display': size_display,
            'backup_type': self.backup_type,
            'status': self.status,
            'created_by': self.created_by,
            'creator_name': self.creator.name if self.creator else 'System',
            'created_at': self.created_at.strftime('%Y-%m-%d %H:%M:%S') if self.created_at else None
        }



# ═══════════════════════════════════════════════════════════════════
# 16. Teacher Calendar
# ═══════════════════════════════════════════════════════════════════

class TeacherCalendar(db.Model):
    """Stores the path to the academic calendar image uploaded by a teacher."""
    __tablename__ = 'teacher_calendars'
    
    id         = db.Column(db.Integer, primary_key=True)
    teacher_id = db.Column(db.Integer, db.ForeignKey('teachers.id', ondelete='CASCADE'), nullable=False, unique=True)
    image_path = db.Column(db.String(500), nullable=False)
    filename   = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    teacher = db.relationship('Teacher', backref=db.backref('calendar', uselist=False))

    def to_dict(self):
        return {
            'id': self.id,
            'image_path': self.image_path,
            'filename': self.filename,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }

# ═══════════════════════════════════════════════════════════════════
# 17. Global Academic Calendar (Admin-managed, single record)
# ═══════════════════════════════════════════════════════════════════

class AcademicCalendar(db.Model):
    """
    Stores the path to the global academic calendar image managed by admins.
    At most ONE record should exist in this table at any time.
    """
    __tablename__ = 'academic_calendars'

    id         = db.Column(db.Integer, primary_key=True)
    image_path = db.Column(db.String(500), nullable=False)
    filename   = db.Column(db.String(255), nullable=True)
    uploaded_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self):
        return {
            'id': self.id,
            'image_path': self.image_path,
            'filename': self.filename,
            'uploaded_at': self.uploaded_at.isoformat() if self.uploaded_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# Helper: Initialize / Reset Database
# ═══════════════════════════════════════════════════════════════════

def init_db(app):
    """Create all tables and run automatic column migrations if needed."""
    with app.app_context():
        db.create_all()
        try:
            from sqlalchemy import inspect, text
            inspector = inspect(db.engine)

            # Notifications migrations
            notif_cols = [c['name'] for c in inspector.get_columns('notifications')]
            with db.engine.connect() as conn:
                if 'category' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN category VARCHAR(50) DEFAULT 'attendance'"))
                if 'subject_id' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN subject_id INTEGER"))
                if 'attendance_id' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN attendance_id INTEGER"))
                if 'proof_request_id' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN proof_request_id INTEGER"))
                if 'is_read' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN is_read BOOLEAN DEFAULT 0"))
                if 'read_at' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN read_at DATETIME"))
                if 'priority' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN priority VARCHAR(20) DEFAULT 'NORMAL'"))
                if 'action_text' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN action_text VARCHAR(100)"))
                if 'icon' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN icon VARCHAR(50) DEFAULT 'general'"))
                if 'opened_from' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN opened_from VARCHAR(50)"))
                if 'created_by' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN created_by INTEGER"))
                if 'expires_at' not in notif_cols:
                    conn.execute(text("ALTER TABLE notifications ADD COLUMN expires_at DATETIME"))

                # Users migrations
                user_cols = [c['name'] for c in inspector.get_columns('users')]
                if 'last_login_at' not in user_cols:
                    conn.execute(text("ALTER TABLE users ADD COLUMN last_login_at DATETIME"))
                if 'last_active_at' not in user_cols:
                    conn.execute(text("ALTER TABLE users ADD COLUMN last_active_at DATETIME"))
                if 'last_ip' not in user_cols:
                    conn.execute(text("ALTER TABLE users ADD COLUMN last_ip VARCHAR(60)"))

                existing_tables = inspector.get_table_names()

                # Password OTP migrations
                if 'password_otps' in existing_tables:
                    otp_cols = [c['name'] for c in inspector.get_columns('password_otps')]
                    if 'failed_attempts' not in otp_cols:
                        conn.execute(text("ALTER TABLE password_otps ADD COLUMN failed_attempts INTEGER DEFAULT 0"))
                        print("[Migration] Added 'failed_attempts' to password_otps")

                # ── Teacher Timetables migrations ──
                existing_tables = inspector.get_table_names()
                if 'teacher_timetables' in existing_tables:
                    tt_cols = [c['name'] for c in inspector.get_columns('teacher_timetables')]
                    if 'created_at' not in tt_cols:
                        conn.execute(text("ALTER TABLE teacher_timetables ADD COLUMN created_at DATETIME"))
                        print("[Migration] Added 'created_at' to teacher_timetables")
                    if 'updated_at' not in tt_cols:
                        conn.execute(text("ALTER TABLE teacher_timetables ADD COLUMN updated_at DATETIME"))
                        print("[Migration] Added 'updated_at' to teacher_timetables")
                    if 'filename' not in tt_cols:
                        conn.execute(text("ALTER TABLE teacher_timetables ADD COLUMN filename VARCHAR(255)"))
                        print("[Migration] Added 'filename' to teacher_timetables")

                # ── Teacher Calendars migrations ──
                # db.create_all() will create the table if it doesn't exist.
                # If it already exists, ensure all columns are present.
                if 'teacher_calendars' in existing_tables:
                    tc_cols = [c['name'] for c in inspector.get_columns('teacher_calendars')]
                    if 'created_at' not in tc_cols:
                        conn.execute(text("ALTER TABLE teacher_calendars ADD COLUMN created_at DATETIME"))
                        print("[Migration] Added 'created_at' to teacher_calendars")
                    if 'updated_at' not in tc_cols:
                        conn.execute(text("ALTER TABLE teacher_calendars ADD COLUMN updated_at DATETIME"))
                        print("[Migration] Added 'updated_at' to teacher_calendars")
                    if 'filename' not in tc_cols:
                        conn.execute(text("ALTER TABLE teacher_calendars ADD COLUMN filename VARCHAR(255)"))
                        print("[Migration] Added 'filename' to teacher_calendars")

                conn.commit()
        except Exception as e:
            print(f"[Migration Notice] {e}")

        print("[OK] Database tables created successfully!")

