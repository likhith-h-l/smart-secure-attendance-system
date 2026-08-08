import os
import sys
import re

# Add the backend directory to Python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app import create_app
from database import db
from models import Student

def migrate_usns():
    app = create_app()
    with app.app_context():
        # Disable foreign key checks for this transaction to allow primary key updates
        try:
            if db.engine.dialect.name == 'sqlite':
                db.session.execute(db.text("PRAGMA foreign_keys=OFF;"))
        except Exception:
            pass # PRAGMA might not be supported if it's not SQLite, but it's safe to try
        
        students = Student.query.all()
        
        pattern = re.compile(r'^1AB(\d{2})CS(\d{3})$', re.IGNORECASE)
        
        total_checked = len(students)
        total_converted = 0
        unchanged = 0
        conflicts = 0
        
        updates = []
        
        for student in students:
            match = pattern.match(student.usn)
            if match:
                year = match.group(1)
                seq = match.group(2)
                new_usn = f"4al{year}ic{seq}"
                
                # Check for conflicts
                if Student.query.filter_by(usn=new_usn).first():
                    print(f"CONFLICT: Cannot convert {student.usn} to {new_usn} because it already exists.")
                    conflicts += 1
                    continue
                
                updates.append((student.usn, new_usn))
            else:
                unchanged += 1
        
        if conflicts > 0:
            print("Migration stopped safely due to conflicts. No data was modified.")
            return
            
        try:
            for old_usn, new_usn in updates:
                # Update Students table
                db.session.execute(
                    db.text("UPDATE students SET usn = :new_usn WHERE usn = :old_usn"),
                    {"new_usn": new_usn, "old_usn": old_usn}
                )
                
                # Update Attendance
                try:
                    db.session.execute(
                        db.text("UPDATE attendance SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                        {"new_usn": new_usn, "old_usn": old_usn}
                    )
                except Exception:
                    pass
                
                # Update AttendanceAuditLog
                try:
                    db.session.execute(
                        db.text("UPDATE attendance_audit_log SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                        {"new_usn": new_usn, "old_usn": old_usn}
                    )
                except Exception:
                    pass
                
                # Update AttendanceChangeRequest
                try:
                    db.session.execute(
                        db.text("UPDATE attendance_change_requests SET student_usn = :new_usn WHERE student_usn = :old_usn"),
                        {"new_usn": new_usn, "old_usn": old_usn}
                    )
                except Exception:
                    pass
                
                # Update StudentNotifRead
                try:
                    db.session.execute(
                        db.text("UPDATE student_notif_reads SET student_id = :new_usn WHERE student_id = :old_usn"),
                        {"new_usn": new_usn, "old_usn": old_usn}
                    )
                except Exception:
                    pass
                
                total_converted += 1
                
            db.session.commit()
            print("Migration successful.")
        except Exception as e:
            db.session.rollback()
            print(f"Migration failed with error: {e}")
            return
        finally:
            if db.engine.dialect.name == 'sqlite':
                try:
                    db.session.execute(db.text("PRAGMA foreign_keys=ON;"))
                except Exception:
                    pass
            
        print("\n--- MIGRATION SUMMARY ---")
        print(f"Total students checked: {total_checked}")
        print(f"Total USNs converted: {total_converted}")
        print(f"Unchanged records: {unchanged}")
        print(f"Conflicts/Errors: {conflicts}")

if __name__ == '__main__':
    migrate_usns()
