import sys
import os
import unittest
from datetime import date, datetime

# Add parent directory of tests to sys.path to resolve imports correctly
backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app import create_app
from database import db
from models import (
    User, Student, Teacher, Subject, Attendance, Notification, 
    NotificationType, NotificationPriority, 
    AttendanceChangeRequest
)
from services.notification_service import NotificationService

class TestNotificationERPSystem(unittest.TestCase):
    def setUp(self):
        # Configure app for test database
        self.app = create_app({
            'TESTING': True,
            'SQLALCHEMY_DATABASE_URI': 'sqlite:///:memory:',
            'SQLALCHEMY_TRACK_MODIFICATIONS': False,
            'UPLOAD_FOLDER': os.path.join(backend_dir, 'test_uploads')
        })
        self.ctx = self.app.app_context()
        self.ctx.push()
        db.create_all()

        # Seed data
        self.student_user = User(name="Test Student", email="student@test.com", role="student", password_hash="hash")
        self.teacher_user = User(name="Test Teacher", email="teacher@test.com", role="teacher", password_hash="hash")
        self.admin_user = User(name="Test Admin", email="admin@test.com", role="admin", password_hash="hash")
        db.session.add_all([self.student_user, self.teacher_user, self.admin_user])
        db.session.commit()

        self.student = Student(usn="4al20ic001", user_id=self.student_user.id, semester="5")
        self.teacher = Teacher(user_id=self.teacher_user.id, subject="Operating Systems")
        db.session.add_all([self.student, self.teacher])
        db.session.commit()

        self.subject = Subject(name="Operating Systems", subject_type="Theory", semester="5")
        db.session.add(self.subject)
        db.session.commit()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    def test_absent_attendance_marking_triggers(self):
        # 1. Mark Absent - should create notification
        att_absent = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='absent',
            teacher_id=self.teacher_user.id,
            attendance_component='Theory'
        )
        db.session.add(att_absent)
        db.session.flush()

        NotificationService.notify_attendance_marked(
            student_id=self.student.usn,
            attendance_record=att_absent,
            teacher_user=self.teacher_user
        )
        db.session.commit()

        notif = Notification.query.filter_by(
            user_id=self.student_user.id, 
            type=NotificationType.ABSENT_MARKED
        ).first()
        
        self.assertIsNotNone(notif)
        self.assertEqual(notif.category, 'attendance')
        self.assertEqual(notif.priority, NotificationPriority.HIGH)
        self.assertIn("Operating Systems", notif.message)
        self.assertIn("Absent", notif.message)

        # 2. Mark Present - should not create any notification
        att_present = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='present',
            teacher_id=self.teacher_user.id,
            attendance_component='Theory'
        )
        db.session.add(att_present)
        db.session.flush()

        NotificationService.notify_attendance_marked(
            student_id=self.student.usn,
            attendance_record=att_present,
            teacher_user=self.teacher_user
        )
        db.session.commit()

        # Count of absent notifications should remain 1
        notif_count = Notification.query.filter_by(
            user_id=self.student_user.id, 
            type=NotificationType.ABSENT_MARKED
        ).count()
        self.assertEqual(notif_count, 1)

    def test_proof_submission_approval_rejection_triggers(self):
        att = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='absent',
            teacher_id=self.teacher_user.id
        )
        db.session.add(att)
        db.session.flush()

        # 1. Student submits proof -> Teacher notified
        NotificationService.notify_teacher_correction_request(
            teacher_user_id=self.teacher_user.id,
            student_record=self.student,
            subject_record=self.subject,
            request_record=att
        )
        db.session.commit()

        teacher_notif = Notification.query.filter_by(
            user_id=self.teacher_user.id,
            type=NotificationType.PROOF_SUBMITTED
        ).first()
        self.assertIsNotNone(teacher_notif)
        self.assertEqual(teacher_notif.category, 'proofs')
        self.assertEqual(teacher_notif.priority, NotificationPriority.NORMAL)
        self.assertIn("Test Student", teacher_notif.message)

        # 2. Teacher approves proof -> Student notified
        NotificationService.notify_proof_approved(
            student_id=self.student.usn,
            attendance_record=att,
            teacher_user=self.teacher_user
        )
        db.session.commit()

        student_notif = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.PROOF_APPROVED
        ).first()
        self.assertIsNotNone(student_notif)
        self.assertEqual(student_notif.category, 'proofs')
        self.assertIn("approved", student_notif.message)

        # 3. Teacher rejects proof with reason -> Student notified with reason
        rejection_reason = "Improper medical certificate format."
        NotificationService.notify_proof_rejected(
            student_id=self.student.usn,
            attendance_record=att,
            reason=rejection_reason,
            teacher_user=self.teacher_user
        )
        db.session.commit()

        student_rej_notif = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.PROOF_REJECTED
        ).first()
        self.assertIsNotNone(student_rej_notif)
        self.assertEqual(student_rej_notif.category, 'proofs')
        self.assertEqual(student_rej_notif.priority, NotificationPriority.HIGH)
        self.assertIn(rejection_reason, student_rej_notif.message)

    def test_threshold_crossing_attendance_shortage_warnings(self):
        # 1. Drops below 80% - alert triggers
        percentage = 74.5
        NotificationService.notify_shortage_alert(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            percentage=percentage,
            threshold=80
        )
        db.session.commit()

        alert = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ATTENDANCE_SHORTAGE,
            status='ACTIVE'
        ).first()
        self.assertIsNotNone(alert)
        self.assertEqual(alert.priority, NotificationPriority.CRITICAL)
        self.assertIn("fallen to 74.5%", alert.message)

        # 2. Remains below 80% - duplicate alert is prevented
        NotificationService.notify_shortage_alert(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            percentage=73.0,
            threshold=80
        )
        db.session.commit()

        alerts_count = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ATTENDANCE_SHORTAGE,
            status='ACTIVE'
        ).count()
        self.assertEqual(alerts_count, 1)

        # 3. Rises above 80% - warning is resolved / marked read
        NotificationService.notify_shortage_alert(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            percentage=82.0,
            threshold=80
        )
        db.session.commit()

        resolved_alert = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ATTENDANCE_SHORTAGE
        ).first()
        self.assertEqual(resolved_alert.status, 'DISMISSED')
        self.assertTrue(resolved_alert.is_read)

    def test_notification_unconditional_delivery(self):
        # Trigger attendance alert - should always be created and delivered
        att = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='absent',
            teacher_id=self.teacher_user.id
        )
        db.session.add(att)
        db.session.flush()

        NotificationService.notify_attendance_marked(
            student_id=self.student.usn,
            attendance_record=att,
            teacher_user=self.teacher_user
        )
        db.session.commit()

        notif = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ABSENT_MARKED
        ).first()
        self.assertIsNotNone(notif)
        self.assertIn("marked absent", notif.message.lower())

    def test_admin_broadcast_batch_insert(self):
        # Broadcast setup
        title = "Exam Schedule Published"
        message = "Semester exams start on 20th August."
        
        # Test endpoint / logic directly through Service or mock DB insert
        # Create helper logic
        expires_at = datetime.utcnow()
        notifs = [
            Notification(
                user_id=self.student_user.id,
                title=title,
                message=message,
                type=NotificationType.ADMIN_BROADCAST,
                category='alerts',
                status='ACTIVE'
            )
        ]
        db.session.add_all(notifs)
        db.session.commit()

        notif = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ADMIN_BROADCAST
        ).first()
        self.assertIsNotNone(notif)
        self.assertEqual(notif.title, title)
        self.assertEqual(notif.message, message)


if __name__ == '__main__':
    unittest.main()
