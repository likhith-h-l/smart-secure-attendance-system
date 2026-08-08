#!/usr/bin/env python3
"""
Production Readiness & Data Validation Script
==============================================
Performs strict integrity checks on the database:
1. Validates ZERO active legacy '1AB...CS...' student records.
2. Validates 1:1 relationship between User (role='student') and Student.
3. Validates Foreign Key and relational integrity across Attendance, Allocations,
   Proofs, Correction Requests, and Notifications.
4. Validates required schema migrations (e.g. PasswordOTP.failed_attempts, proof_status).
5. Validates production database engine configuration (PostgreSQL required in prod).

Outputs a clear PASS / FAIL summary table and exits with code 0 on PASS, 1 on FAIL.
"""

import sys
import os
import re

# Add backend directory to sys.path
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, BASE_DIR)

from app import create_app
from database import db
from models import (
    User, Student, Teacher, Subject, TeacherAllocation,
    Attendance, AttendanceChangeRequest, Notification,
    PasswordOTP, TeacherCalendar, TeacherTimetable, StudentNotificationPreference
)
from sqlalchemy import inspect


def run_production_validation():
    app = create_app()
    with app.app_context():
        print("\n" + "=" * 70)
        print("  SMART SECURE ATTENDANCE SYSTEM — PRODUCTION VALIDATION AUDIT")
        print("=" * 70)

        checks_passed = 0
        total_checks = 0
        failures = []

        def record_result(check_name, passed, message):
            nonlocal checks_passed, total_checks
            total_checks += 1
            if passed:
                checks_passed += 1
                print(f"  [PASS] {check_name:<45} : {message}")
            else:
                failures.append((check_name, message))
                print(f"  [FAIL] {check_name:<45} : {message}")

        # ── 1. Production Database Engine Check ──
        dialect = db.engine.dialect.name
        flask_env = os.environ.get('FLASK_ENV', os.environ.get('ENV', 'development')).lower()
        if flask_env == 'production':
            is_postgres = dialect == 'postgresql'
            record_result(
                "Production Database Engine (PostgreSQL)",
                is_postgres,
                f"Dialect: {dialect} (Required: postgresql)"
            )
        else:
            record_result(
                "Database Engine Configuration",
                True,
                f"Dialect: {dialect} (Environment: {flask_env})"
            )

        # ── 2. Legacy USN Verification ──
        legacy_students = Student.query.filter(Student.usn.ilike('1ab%')).all()
        record_result(
            "Legacy 1AB...CS... USN Purge",
            len(legacy_students) == 0,
            f"Found {len(legacy_students)} legacy 1AB records (Required: 0)"
        )

        # ── 3. Student 1:1 Invariant with User ──
        all_students = Student.query.all()
        student_user_ids = [s.user_id for s in all_students]
        unique_user_ids = set(student_user_ids)
        duplicate_links = len(student_user_ids) - len(unique_user_ids)

        # Check for orphan student records
        orphan_students = [s for s in all_students if s.user is None or s.user.role != 'student']
        
        # Check for student users without student record
        student_users = User.query.filter_by(role='student').all()
        orphan_users = [u for u in student_users if not Student.query.filter_by(user_id=u.id).first()]

        record_result(
            "Student-User 1:1 Relationship",
            duplicate_links == 0 and len(orphan_students) == 0 and len(orphan_users) == 0,
            f"Active Students: {len(all_students)}, Duplicate User Links: {duplicate_links}, Orphan Students: {len(orphan_students)}, Orphan Users: {len(orphan_users)}"
        )

        # ── 4. Relational Integrity: Attendance ──
        all_attendance = Attendance.query.all()
        invalid_att_students = [a for a in all_attendance if a.student is None]
        invalid_att_subjects = [a for a in all_attendance if a.subject is None]
        record_result(
            "Attendance Relational Integrity",
            len(invalid_att_students) == 0 and len(invalid_att_subjects) == 0,
            f"Records: {len(all_attendance)}, Invalid Student Refs: {len(invalid_att_students)}, Invalid Subject Refs: {len(invalid_att_subjects)}"
        )

        # ── 5. Relational Integrity: Correction Requests ──
        all_corrections = AttendanceChangeRequest.query.all()
        invalid_corr_students = [c for c in all_corrections if c.student is None]
        invalid_corr_att = [c for c in all_corrections if c.attendance is None]
        record_result(
            "Correction Request Relational Integrity",
            len(invalid_corr_students) == 0 and len(invalid_corr_att) == 0,
            f"Requests: {len(all_corrections)}, Invalid Student: {len(invalid_corr_students)}, Invalid Attendance: {len(invalid_corr_att)}"
        )

        # ── 6. Relational Integrity: Teacher Allocations ──
        all_allocations = TeacherAllocation.query.all()
        invalid_alloc_teachers = [t for t in all_allocations if t.teacher is None]
        invalid_alloc_subjects = [t for t in all_allocations if t.subject is None]
        record_result(
            "Teacher Allocations Relational Integrity",
            len(invalid_alloc_teachers) == 0 and len(invalid_alloc_subjects) == 0,
            f"Allocations: {len(all_allocations)}, Invalid Teachers: {len(invalid_alloc_teachers)}, Invalid Subjects: {len(invalid_alloc_subjects)}"
        )

        # ── 7. Relational Integrity: Notifications ──
        all_notifications = Notification.query.all()
        invalid_notifs = [n for n in all_notifications if n.user is None]
        record_result(
            "Notification User Integrity",
            len(invalid_notifs) == 0,
            f"Notifications: {len(all_notifications)}, Orphan Notifications: {len(invalid_notifs)}"
        )

        # ── 8. Schema Migration Completeness ──
        inspector = inspect(db.engine)
        tables = inspector.get_table_names()
        
        has_otp = 'password_otps' in tables
        otp_has_failed_attempts = False
        if has_otp:
            otp_cols = [c['name'] for c in inspector.get_columns('password_otps')]
            otp_has_failed_attempts = 'failed_attempts' in otp_cols

        record_result(
            "Schema: PasswordOTP.failed_attempts Column",
            has_otp and otp_has_failed_attempts,
            f"Table exists: {has_otp}, failed_attempts column: {otp_has_failed_attempts}"
        )

        att_cols = [c['name'] for c in inspector.get_columns('attendance')] if 'attendance' in tables else []
        has_proof_status = 'proof_status' in att_cols
        has_component = 'attendance_component' in att_cols
        record_result(
            "Schema: Attendance Required Columns",
            has_proof_status and has_component,
            f"proof_status: {has_proof_status}, attendance_component: {has_component}"
        )

        # ── SUMMARY & EXIT ──
        print("-" * 70)
        print(f"  AUDIT SUMMARY: {checks_passed}/{total_checks} checks passed.")
        print("-" * 70)

        if failures:
            print("\n  [ERROR] PRODUCTION VALIDATION FAILED:")
            for f_name, f_msg in failures:
                print(f"    - {f_name}: {f_msg}")
            print("\n" + "=" * 70 + "\n")
            return False
        else:
            print("\n  [OK] ALL PRODUCTION VALIDATION AUDIT CHECKS PASSED.")
            print("=" * 70 + "\n")
            return True


if __name__ == '__main__':
    success = run_production_validation()
    sys.exit(0 if success else 1)
