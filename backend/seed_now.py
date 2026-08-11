import sys
import os

from app import create_app, _seed_academic_structure
from models import db, User, Student, Attendance, StudentNotifRead, TeacherShortageWarning, AttendanceChangeRequest, AttendanceAuditLog

app = create_app()
with app.app_context():
    print("[*] Starting database reset for students...")
    try:
        StudentNotifRead.query.delete()
        TeacherShortageWarning.query.delete()
        AttendanceChangeRequest.query.delete()
        AttendanceAuditLog.query.delete()
        Attendance.query.delete()
        Student.query.delete()
        User.query.filter_by(role='student').delete()
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        print(e)
    
    _seed_academic_structure()
    print("Done")
