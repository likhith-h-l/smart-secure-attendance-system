import sys
import os
import unittest
from datetime import date, datetime

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app import create_app
from database import db
from models import (
    User, Student, Teacher, Subject, Attendance, Notification, 
    NotificationType, NotificationPriority, 
    StudentNotificationPreference
)
from services.notification_service import NotificationService
from routes.auth import generate_token

class TestStudentNotificationPreferences(unittest.TestCase):
    def setUp(self):
        self.app = create_app({
            'TESTING': True,
            'SQLALCHEMY_DATABASE_URI': 'sqlite:///:memory:',
            'SQLALCHEMY_TRACK_MODIFICATIONS': False,
            'SECRET_KEY': 'testsecret'
        })
        self.ctx = self.app.app_context()
        self.ctx.push()
        db.create_all()

        self.client = self.app.test_client()

        # Seed student and teacher
        self.student_user = User(name="Aditya Kumar", email="aditya@test.com", role="student", password_hash="hash", must_change_password=False)
        self.teacher_user = User(name="Prof. Sharma", email="sharma@test.com", role="teacher", password_hash="hash", must_change_password=False)
        db.session.add_all([self.student_user, self.teacher_user])
        db.session.commit()

        self.student = Student(usn="4al20ic001", user_id=self.student_user.id, semester="5")
        self.teacher = Teacher(user_id=self.teacher_user.id, subject="Data Structures")
        self.subject = Subject(name="Data Structures", subject_type="Theory", semester="5")
        db.session.add_all([self.student, self.teacher, self.subject])
        db.session.commit()

        self.student_token = generate_token(self.student_user.id, self.student_user.role)
        self.headers = {'Authorization': f'Bearer {self.student_token}'}

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    def test_default_preferences_creation(self):
        pref = StudentNotificationPreference.get_or_create(self.student_user.id)
        self.assertIsNotNone(pref)
        self.assertTrue(pref.attendance)
        self.assertTrue(pref.proof_requests)
        self.assertTrue(pref.attendance_corrections)
        self.assertTrue(pref.attendance_shortage)
        self.assertTrue(pref.announcements)
        self.assertTrue(pref.system)

    def test_get_preferences_api(self):
        res = self.client.get('/api/notifications/preferences', headers=self.headers)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data['ok'])
        self.assertTrue(data['preferences']['attendance'])
        self.assertTrue(data['preferences']['proof_requests'])

    def test_update_preferences_api(self):
        payload = {
            'attendance': False,
            'announcements': False
        }
        res = self.client.patch('/api/notifications/preferences', json=payload, headers=self.headers)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data['ok'])
        self.assertFalse(data['preferences']['attendance'])
        self.assertFalse(data['preferences']['announcements'])
        self.assertTrue(data['preferences']['proof_requests'])

        # Verify persisted in DB
        pref = StudentNotificationPreference.query.filter_by(user_id=self.student_user.id).first()
        self.assertFalse(pref.attendance)
        self.assertFalse(pref.announcements)

    def test_reset_preferences_api(self):
        # Disable some
        pref = StudentNotificationPreference.get_or_create(self.student_user.id)
        pref.attendance = False
        pref.proof_requests = False
        db.session.commit()

        res = self.client.post('/api/notifications/preferences/reset', headers=self.headers)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data['ok'])
        self.assertTrue(data['preferences']['attendance'])
        self.assertTrue(data['preferences']['proof_requests'])

    def test_toggle_blocks_normal_notifications_when_disabled(self):
        pref = StudentNotificationPreference.get_or_create(self.student_user.id)
        pref.attendance = False
        db.session.commit()

        # Regular absent notification should be skipped
        att = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='absent'
        )
        db.session.add(att)
        db.session.commit()

        notif = NotificationService.notify_attendance_marked(self.student.usn, att)
        self.assertIsNone(notif)

        count = Notification.query.filter_by(user_id=self.student_user.id).count()
        self.assertEqual(count, 0)

    def test_critical_notifications_bypass_toggle(self):
        pref = StudentNotificationPreference.get_or_create(self.student_user.id)
        pref.attendance_shortage = False # student tried to mute shortage warnings
        db.session.commit()

        # Severe shortage (70%) is CRITICAL priority and must bypass the toggle
        notif = NotificationService.notify_shortage_alert(self.student.usn, self.subject.id, 70.0, threshold=80)
        self.assertIsNotNone(notif)
        self.assertEqual(notif.priority, NotificationPriority.CRITICAL)

        count = Notification.query.filter_by(user_id=self.student_user.id, type=NotificationType.ATTENDANCE_SHORTAGE).count()
        self.assertEqual(count, 1)

    def test_shortage_alert_frequency_rules(self):
        # 1. First alert below 80% (e.g. 78%)
        notif1 = NotificationService.notify_shortage_alert(self.student.usn, self.subject.id, 78.0, threshold=80)
        self.assertIsNotNone(notif1)

        # 2. Minor drop to 76% (not >= 5% drop from 78%) -> should skip
        notif2 = NotificationService.notify_shortage_alert(self.student.usn, self.subject.id, 76.0, threshold=80)
        self.assertIsNone(notif2)

        # 3. Drop to 72% (which is 6% drop from 78%) -> should trigger
        notif3 = NotificationService.notify_shortage_alert(self.student.usn, self.subject.id, 72.0, threshold=80)
        self.assertIsNotNone(notif3)

        # 4. Improves back to 82% -> auto-dismiss active warnings
        res = NotificationService.notify_shortage_alert(self.student.usn, self.subject.id, 82.0, threshold=80)
        self.assertIsNone(res)

        active_notifs = Notification.query.filter_by(
            user_id=self.student_user.id,
            type=NotificationType.ATTENDANCE_SHORTAGE,
            status='ACTIVE'
        ).count()
        self.assertEqual(active_notifs, 0)

    def test_global_toggle_api(self):
        # 1. Turn OFF via /toggle
        res = self.client.patch('/api/notifications/toggle', json={'enabled': False}, headers=self.headers)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data['ok'])
        self.assertFalse(data['enabled'])
        self.assertFalse(data['preferences']['enabled'])

        # Verify DB
        pref = StudentNotificationPreference.query.filter_by(user_id=self.student_user.id).first()
        self.assertFalse(pref.enabled)

        # 2. Verify creation blocked
        att = Attendance(
            student_id=self.student.usn,
            subject_id=self.subject.id,
            date=date.today(),
            status='absent'
        )
        db.session.add(att)
        db.session.commit()
        notif = NotificationService.notify_attendance_marked(self.student.usn, att)
        self.assertIsNone(notif)

        # 3. Turn ON via /toggle
        res2 = self.client.patch('/api/notifications/toggle', json={'enabled': True}, headers=self.headers)
        self.assertEqual(res2.status_code, 200)
        data2 = res2.get_json()
        self.assertTrue(data2['ok'])
        self.assertTrue(data2['enabled'])

        # 4. Verify creation allowed
        notif2 = NotificationService.notify_attendance_marked(self.student.usn, att)
        self.assertIsNotNone(notif2)

if __name__ == '__main__':
    unittest.main()
