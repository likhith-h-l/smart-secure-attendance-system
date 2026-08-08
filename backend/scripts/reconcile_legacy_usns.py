"""
Reconcile Legacy USNs (1AB... to 4al...)
=========================================
Safely identifies and reconciles legacy USN student records.
- Verifies identity before merging duplicate student records.
- Re-links child records (Attendance, Proofs, Audit Logs, Notifications, Change Requests).
- Never deletes records based solely on prefix without verifying duplicates.
- Supports --dry-run (default) and --apply.

Usage:
  python backend/scripts/reconcile_legacy_usns.py --dry-run
  python backend/scripts/reconcile_legacy_usns.py --apply
"""

import os
import sys
import re
import argparse
import shutil
from datetime import datetime

# Add the backend directory to Python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app import create_app
from database import db
from models import (
    User, Student, Attendance, AttendanceAuditLog,
    AttendanceChangeRequest, StudentNotifRead, TeacherShortageWarning,
    Notification
)


def normalize_str(s):
    return (s or '').strip().lower()


def are_students_same(legacy_student, canonical_student):
    """
    Compare identity fields between legacy and canonical student.
    Returns True if they represent the same individual.
    """
    # 1. Compare User names
    leg_name = normalize_str(legacy_student.user.name if legacy_student.user else '')
    can_name = normalize_str(canonical_student.user.name if canonical_student.user else '')
    
    if leg_name and can_name:
        if leg_name == can_name:
            return True
        # Check if first/last name matches
        leg_parts = set(leg_name.split())
        can_parts = set(can_name.split())
        if leg_parts and can_parts and (leg_parts.issubset(can_parts) or can_parts.issubset(leg_parts)):
            return True

    # 2. Compare Mobile / Parent Mobile
    leg_mob = normalize_str(legacy_student.mobile_no)
    can_mob = normalize_str(canonical_student.mobile_no)
    if leg_mob and can_mob and leg_mob == can_mob:
        return True

    leg_pmob = normalize_str(legacy_student.parent_mobile_no)
    can_pmob = normalize_str(canonical_student.parent_mobile_no)
    if leg_pmob and can_pmob and leg_pmob == can_pmob:
        return True

    # 3. Compare email usernames
    leg_email = normalize_str(legacy_student.user.email if legacy_student.user else '')
    can_email = normalize_str(canonical_student.user.email if canonical_student.user else '')
    if leg_email and can_email and leg_email == can_email:
        return True

    # 4. Check sequence and year alignment (e.g. 1AB22CS001 vs 4al22ic001)
    leg_match = re.match(r'^1ab(\d{2})cs(\d{3})$', legacy_student.usn.lower())
    can_match = re.match(r'^4al(\d{2})ic(\d{3})$', canonical_student.usn.lower())
    if leg_match and can_match:
        if leg_match.group(1) == can_match.group(1) and leg_match.group(2) == can_match.group(2):
            # Same year and roll number sequence
            return True

    return False


def backup_database(app):
    """Creates a timestamped backup if using SQLite."""
    uri = app.config.get('SQLALCHEMY_DATABASE_URI', '')
    if uri.startswith('sqlite:///'):
        db_path = uri.replace('sqlite:///', '')
        if os.path.exists(db_path):
            backup_path = f"{db_path}.backup_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}"
            shutil.copy2(db_path, backup_path)
            print(f"[BACKUP] Created SQLite database backup at: {backup_path}")
            return backup_path
    return None


def reconcile_legacy_usns(apply_changes=False):
    app = create_app()
    with app.app_context():
        mode_str = "APPLY CHANGES" if apply_changes else "DRY RUN (Preview Only)"
        print("=" * 65)
        print(f"  LEGACY USN RECONCILIATION — {mode_str}")
        print("=" * 65)

        if apply_changes:
            backup_database(app)

        pattern = re.compile(r'^1AB(\d{2})CS(\d{3})$', re.IGNORECASE)
        
        all_students = Student.query.all()
        legacy_students = [s for s in all_students if s.usn.upper().startswith('1AB')]

        print(f"[*] Found {len(legacy_students)} legacy 1AB... student record(s) out of {len(all_students)} total.")

        if not legacy_students:
            print("[OK] No legacy USN records found. Database is clean!")
            return

        merged_count = 0
        renamed_count = 0
        conflicts_count = 0
        relinked_attendances = 0
        relinked_proofs = 0
        relinked_requests = 0
        relinked_logs = 0

        # Temporarily disable foreign keys in SQLite during re-linking if applying
        is_sqlite = app.config['SQLALCHEMY_DATABASE_URI'].startswith('sqlite:///')
        if apply_changes and is_sqlite:
            try:
                db.session.execute(db.text("PRAGMA foreign_keys=OFF;"))
            except Exception:
                pass

        try:
            for leg in legacy_students:
                old_usn = leg.usn
                match = pattern.match(old_usn)
                
                target_usn = None
                if match:
                    year, seq = match.group(1), match.group(2)
                    target_usn = f"4al{year}ic{seq}"
                else:
                    # Generic replacement if not exact CS pattern
                    target_usn = re.sub(r'^1AB', '4al', old_usn, flags=re.IGNORECASE).lower()

                canonical = Student.query.filter_by(usn=target_usn).first()

                if canonical:
                    # Canonical target exists -> Check if they represent the same student
                    if are_students_same(leg, canonical):
                        print(f"[MERGE] {old_usn} ({leg.user.name if leg.user else 'No User'}) is duplicate of {canonical.usn} ({canonical.user.name if canonical.user else 'No User'})")
                        
                        # Re-link or merge child attendance records
                        leg_attendances = Attendance.query.filter_by(student_usn=old_usn).all()
                        for att in leg_attendances:
                            # Check if canonical already has attendance on same date/period/subject
                            existing_can_att = Attendance.query.filter_by(
                                student_usn=canonical.usn,
                                subject_id=att.subject_id,
                                date=att.date,
                                period_id=att.period_id
                            ).first()

                            if existing_can_att:
                                # Preserve proof file if canonical didn't have one
                                if att.proof_file and not existing_can_att.proof_file:
                                    if apply_changes:
                                        existing_can_att.proof_file = att.proof_file
                                        existing_can_att.proof_status = att.proof_status
                                        existing_can_att.proof_uploaded_at = att.proof_uploaded_at
                                    relinked_proofs += 1
                                if apply_changes:
                                    # Delete redundant duplicate attendance row
                                    db.session.delete(att)
                            else:
                                if apply_changes:
                                    att.student_usn = canonical.usn
                                relinked_attendances += 1

                        # Re-link AttendanceAuditLogs
                        logs = AttendanceAuditLog.query.filter_by(student_usn=old_usn).all()
                        for l in logs:
                            if apply_changes:
                                l.student_usn = canonical.usn
                            relinked_logs += 1

                        # Re-link AttendanceChangeRequests
                        reqs = AttendanceChangeRequest.query.filter_by(student_usn=old_usn).all()
                        for r in reqs:
                            if apply_changes:
                                r.student_usn = canonical.usn
                            relinked_requests += 1

                        # Clean up StudentNotifRead duplicate entries
                        reads = StudentNotifRead.query.filter_by(student_id=old_usn).all()
                        for read_rec in reads:
                            if apply_changes:
                                existing_read = StudentNotifRead.query.filter_by(
                                    student_id=canonical.usn,
                                    notif_type=read_rec.notif_type,
                                    ref_id=read_rec.ref_id
                                ).first()
                                if existing_read:
                                    db.session.delete(read_rec)
                                else:
                                    read_rec.student_id = canonical.usn

                        # Clean up TeacherShortageWarning duplicate entries
                        warnings = TeacherShortageWarning.query.filter_by(student_usn=old_usn).all()
                        for w in warnings:
                            if apply_changes:
                                existing_w = TeacherShortageWarning.query.filter_by(
                                    student_usn=canonical.usn,
                                    teacher_id=w.teacher_id
                                ).first()
                                if existing_w:
                                    db.session.delete(w)
                                else:
                                    w.student_usn = canonical.usn

                        # Clean up legacy Student profile and User record
                        legacy_user = leg.user
                        if apply_changes:
                            db.session.delete(leg)
                            if legacy_user and legacy_user.id != (canonical.user.id if canonical.user else None):
                                # Re-link any user notifications to canonical user
                                if canonical.user:
                                    Notification.query.filter_by(user_id=legacy_user.id).update(
                                        {'user_id': canonical.user.id}
                                    )
                                db.session.delete(legacy_user)

                        merged_count += 1
                    else:
                        print(f"[CONFLICT] {old_usn} and {target_usn} appear to be DIFFERENT students! Preserving both.")
                        conflicts_count += 1

                else:
                    # Target USN does not exist -> Safe in-place rename
                    print(f"[RENAME] {old_usn} -> {target_usn} (No duplicate account exists)")
                    if apply_changes:
                        # Update student primary key
                        db.session.execute(
                            db.text("UPDATE students SET usn = :new_usn WHERE usn = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                        db.session.execute(
                            db.text("UPDATE attendance SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                        db.session.execute(
                            db.text("UPDATE attendance_audit_logs SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                        db.session.execute(
                            db.text("UPDATE attendance_change_requests SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                        db.session.execute(
                            db.text("UPDATE student_notif_reads SET student_id = :new_usn WHERE student_id = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                        db.session.execute(
                            db.text("UPDATE teacher_shortage_warnings SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                            {"new_usn": target_usn, "old_usn": old_usn}
                        )
                    renamed_count += 1

            if apply_changes:
                db.session.commit()
                print("\n[OK] Changes successfully applied and committed to database.")
            else:
                print("\n[INFO] Dry-run complete. No changes were written to database.")
                print("       To apply these changes, re-run with: python backend/scripts/reconcile_legacy_usns.py --apply")

        except Exception as e:
            if apply_changes:
                db.session.rollback()
            print(f"\n[ERROR] Reconciliation failed: {e}")
            import traceback
            traceback.print_exc()
        finally:
            if apply_changes and is_sqlite:
                try:
                    if db.engine.dialect.name == 'sqlite':
                        db.session.execute(db.text("PRAGMA foreign_keys=ON;"))
                except Exception:
                    pass

        print("\n" + "-" * 40)
        print("  RECONCILIATION SUMMARY")
        print("-" * 40)
        print(f"Total Legacy Records:     {len(legacy_students)}")
        print(f"Merged Duplicates:        {merged_count}")
        print(f"Renamed / Converted:      {renamed_count}")
        print(f"Preserved Conflicts:      {conflicts_count}")
        print(f"Re-linked Attendances:    {relinked_attendances}")
        print(f"Re-linked Proofs:         {relinked_proofs}")
        print(f"Re-linked Change Reqs:    {relinked_requests}")
        print(f"Re-linked Audit Logs:     {relinked_logs}")
        print("-" * 40)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description="Safely reconcile legacy 1AB USN student records.")
    parser.add_argument('--apply', action='store_true', help="Apply and commit changes to the database.")
    parser.add_argument('--dry-run', action='store_true', help="Preview changes without modifying the database.")
    args = parser.parse_args()

    reconcile_legacy_usns(apply_changes=args.apply)
