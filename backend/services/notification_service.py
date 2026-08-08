import os
from datetime import datetime, timedelta
from database import db
from models import (
    Notification, NotificationType, NotificationPriority, 
    Student, Subject, User, Attendance, 
    AttendanceChangeRequest, SystemSettings
)
from flask import current_app

def emit_notification(user_id, notification_dict):
    """Safely emit notification to room if SocketIO is initialized."""
    try:
        if hasattr(current_app, 'socketio') and current_app.socketio:
            current_app.socketio.emit(
                'notification',
                notification_dict,
                room=f"user_{user_id}"
            )
            print(f"[WebSocket] Emitted notification to room user_{user_id}")
    except Exception as e:
        print(f"[WebSocket Error] Could not emit socketio event: {e}")


class NotificationService:
    @staticmethod
    def create_notification(
        user_id,
        title,
        message,
        notif_type,
        category='attendance',
        subject_id=None,
        attendance_id=None,
        proof_request_id=None,
        reference_type=None,
        reference_id=None,
        requires_action=False,
        action_url=None,
        action_text=None,
        icon='general',
        priority=NotificationPriority.NORMAL,
        created_by=None,
        expiry_days=30,
        role=None
    ):
        """
        Creates a persistent notification record in the database.
        Ensures preferences are checked, standard UTC values are stored,
        and transaction safety is guaranteed.
        """
        print(f"\n[NotificationService] Creating notification for user_id={user_id}")
        try:
            # Resolve role if not provided
            if not role:
                user = User.query.get(user_id)
                if user:
                    role = user.role
            
            if not reference_id:
                reference_id = user_id or 1
            if not reference_type:
                reference_type = 'System'
            # 1. Check student notification preferences (Critical alerts bypass)
            try:
                from models import StudentNotificationPreference
                cat_map = {
                    'attendance': 'attendance',
                    'proofs': 'proof_requests',
                    'proof_requests': 'proof_requests',
                    'corrections': 'attendance_corrections',
                    'attendance_corrections': 'attendance_corrections',
                    'alerts': 'attendance_shortage',
                    'attendance_shortage': 'attendance_shortage',
                    'announcements': 'announcements',
                    'system': 'system'
                }
                pref_attr = cat_map.get(category, category)
                pref = StudentNotificationPreference.query.filter_by(user_id=user_id).first()
                if pref:
                    is_critical = (priority == NotificationPriority.CRITICAL or str(priority).upper() == 'CRITICAL')
                    # Check global notification toggle
                    if hasattr(pref, 'enabled') and pref.enabled is False and not is_critical:
                        print(f"[NotificationService] Global notifications disabled for user_id={user_id}. Suppressing notification.")
                        return None

                    if hasattr(pref, pref_attr):
                        is_enabled = getattr(pref, pref_attr)
                        if not is_enabled and not is_critical:
                            print(f"[NotificationService] Category '{pref_attr}' disabled in student preferences for user_id={user_id}. Suppressing notification.")
                            return None
            except Exception as pe:
                print(f"[NotificationService Warning] Preference check failed: {pe}")

            # 2. Check for duplicates (prevent spamming same unread event)
            if reference_type and reference_id:
                existing = Notification.query.filter_by(
                    user_id=user_id,
                    type=notif_type,
                    reference_type=reference_type,
                    reference_id=reference_id,
                    status='ACTIVE',
                    is_read=False
                ).first()
                if existing:
                    print(f"[NotificationService] Updating existing unread notification ID={existing.id}")
                    existing.title = title
                    existing.message = message
                    existing.updated_at = datetime.utcnow()
                    db.session.commit()
                    emit_notification(user_id, existing.to_dict())
                    return existing

            # 3. Calculate expires_at in UTC
            expires_at = None
            if expiry_days:
                expires_at = datetime.utcnow() + timedelta(days=expiry_days)

            # 4. Insert notification record within safe transaction block
            notif = Notification(
                user_id=user_id,
                title=title,
                message=message,
                type=notif_type,
                category=category,
                role=role,
                subject_id=subject_id,
                attendance_id=attendance_id,
                proof_request_id=proof_request_id,
                reference_type=reference_type,
                reference_id=reference_id,
                priority=priority,
                requires_action=requires_action,
                is_read=False,
                status='ACTIVE',
                action_status='PENDING' if requires_action else 'COMPLETED',
                action_url=action_url,
                action_text=action_text,
                icon=icon,
                created_by=created_by,
                expires_at=expires_at,
                created_at=datetime.utcnow(),
                updated_at=datetime.utcnow()
            )
            
            db.session.add(notif)
            db.session.commit()
            print(f"[NotificationService] Database notification saved successfully. ID={notif.id}")
            
            # Emit live socket update
            emit_notification(user_id, notif.to_dict())
            return notif

        except Exception as e:
            db.session.rollback()
            print(f"[NotificationService Error] Failed to create notification: {e}")
            return None

    @staticmethod
    def _resolve_user_id(student_id):
        """Helper to safely map student USN/ID/User reference to User ID."""
        if isinstance(student_id, int):
            return student_id
        if hasattr(student_id, 'user_id'):
            return student_id.user_id
        student = Student.query.get(str(student_id))
        if student:
            return student.user_id
        user = User.query.get(student_id)
        if user:
            return user.id
        return None

    @staticmethod
    def notify_attendance_marked(student_id, attendance_record, teacher_user=None, session_type=None, time_slot=None):
        """Triggers immediately when teacher marks a student absent. (Present students ignored)."""
        if attendance_record.status != 'absent':
            # Only notify on absent status per requirements
            return None

        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            print(f"[NotificationService Error] Could not find user_id for student_id: {student_id}")
            return None

        subject = Subject.query.get(attendance_record.subject_id) if attendance_record.subject_id else None
        subject_name = subject.name if subject else "Subject"
        date_str = attendance_record.date.strftime("%d-%b-%Y") if attendance_record.date else "Date"
        period = time_slot or attendance_record.period_name or "Scheduled Class"

        title = "Attendance Marked Absent"
        msg = f"You were marked Absent for {subject_name} on {date_str} during the {period}.\nIf this is incorrect, you may submit a correction request."

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type=NotificationType.ABSENT_MARKED,
            category='attendance',
            subject_id=attendance_record.subject_id,
            attendance_id=attendance_record.id,
            reference_type='Attendance',
            reference_id=attendance_record.id,
            requires_action=True,
            action_url=f"/student_dashboard.html?attendance_id={attendance_record.id}#records",
            action_text="Upload Proof",
            icon="absent",
            priority=NotificationPriority.HIGH,
            created_by=teacher_user.id if teacher_user else None
        )

    @staticmethod
    def notify_attendance_updated(student_id, attendance_record, teacher_user=None):
        """Triggers immediately when teacher or admin updates a student's attendance record directly."""
        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            return None

        subject = Subject.query.get(attendance_record.subject_id) if attendance_record.subject_id else None
        subject_name = subject.name if subject else "Subject"
        date_str = attendance_record.date.strftime("%d-%b-%Y") if attendance_record.date else "Date"
        status_str = (attendance_record.status or '').capitalize()

        title = "Attendance Record Updated"
        msg = f"Your attendance for {subject_name} on {date_str} has been updated to {status_str}."

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type="ATTENDANCE_UPDATED",
            category='attendance',
            subject_id=attendance_record.subject_id,
            attendance_id=attendance_record.id,
            reference_type='Attendance',
            reference_id=attendance_record.id,
            action_url=f"/student_dashboard.html?attendance_id={attendance_record.id}#records",
            action_text="View Attendance",
            icon="attendance",
            priority=NotificationPriority.NORMAL,
            created_by=teacher_user.id if teacher_user else None
        )

    @staticmethod
    def notify_proof_approved(student_id, attendance_record, teacher_user=None):
        """Triggers immediately when teacher approves proof / correction request."""
        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            return None

        subject = Subject.query.get(attendance_record.subject_id) if attendance_record.subject_id else None
        subject_name = subject.name if subject else "Subject"

        title = "Attendance Proof Approved"
        msg = f"Your attendance proof for {subject_name} has been approved.\nYour attendance has been updated successfully."

        # Mark any previous absent/proof request notification as resolved
        try:
            previous = Notification.query.filter_by(
                user_id=user_id,
                reference_type='Attendance',
                reference_id=attendance_record.id,
                status='ACTIVE'
            ).all()
            for notif in previous:
                notif.status = 'DISMISSED'
                notif.action_status = 'COMPLETED'
                notif.is_read = True
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            print(f"[NotificationService Warning] Failed resolving previous notifications: {e}")

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type=NotificationType.PROOF_APPROVED,
            category='proofs',
            subject_id=attendance_record.subject_id,
            attendance_id=attendance_record.id,
            reference_type='Attendance',
            reference_id=attendance_record.id,
            action_url=f"/student_dashboard.html?attendance_id={attendance_record.id}#records",
            action_text="View Attendance",
            icon="proof",
            priority=NotificationPriority.NORMAL,
            created_by=teacher_user.id if teacher_user else None
        )

    @staticmethod
    def notify_proof_rejected(student_id, attendance_record, reason=None, teacher_user=None):
        """Triggers immediately when teacher rejects proof with a reason."""
        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            return None

        subject = Subject.query.get(attendance_record.subject_id) if attendance_record.subject_id else None
        subject_name = subject.name if subject else "Subject"
        rejection_reason = reason or attendance_record.rejection_comment or "Reason not specified."

        title = "Attendance Proof Rejected"
        msg = f"Your attendance proof for {subject_name} has been rejected.\n\nReason:\n{rejection_reason}\n\nPlease re-upload a valid proof document."

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type=NotificationType.PROOF_REJECTED,
            category='proofs',
            subject_id=attendance_record.subject_id,
            attendance_id=attendance_record.id,
            reference_type='Attendance',
            reference_id=attendance_record.id,
            requires_action=True,
            action_url=f"/student_dashboard.html?attendance_id={attendance_record.id}#records",
            action_text="Re-upload Proof",
            icon="proof",
            priority=NotificationPriority.HIGH,
            created_by=teacher_user.id if teacher_user else None
        )

    @staticmethod
    def notify_correction_request_status(student_id, request_record, action, comment=None, teacher_user=None):
        """Event: Attendance Correction Request reviewed (approved or rejected)."""
        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            return None

        subject = Subject.query.get(request_record.subject_id) if request_record.subject_id else None
        subject_name = subject.name if subject else "Subject"

        if action == 'approved':
            title = "Attendance Correction Approved"
            msg = f"Your attendance correction request for {subject_name} has been approved.\nYour attendance has been updated successfully."
            notif_type = NotificationType.CORRECTION_APPROVED
            icon = "correction"
            priority = NotificationPriority.NORMAL
            action_text = "View Attendance"
        else:
            title = "Attendance Correction Rejected"
            rejection_reason = comment or request_record.teacher_comment or "Reason not specified."
            msg = f"Your attendance correction request for {subject_name} has been rejected.\n\nReason:\n{rejection_reason}\n\nPlease contact your teacher if you need clarification."
            notif_type = NotificationType.CORRECTION_REJECTED
            icon = "correction"
            priority = NotificationPriority.HIGH
            action_text = "View Details"

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type=notif_type,
            category='corrections',
            subject_id=request_record.subject_id,
            attendance_id=request_record.attendance_id,
            proof_request_id=request_record.id,
            reference_type='CorrectionRequest',
            reference_id=request_record.id,
            action_url="/student_dashboard.html#records",
            action_text=action_text,
            icon=icon,
            priority=priority,
            created_by=teacher_user.id if teacher_user else None
        )

    @staticmethod
    def notify_shortage_alert(student_id, subject_id, percentage, threshold=80):
        """
        Triggers shortage alert ONLY when student attendance crosses below the configured threshold (e.g. 80%).
        Frequencies: Initial drop < 80%, every 5% drop thereafter (e.g. 74%, 69%), or resolves when >= 80%.
        """
        user_id = NotificationService._resolve_user_id(student_id)
        if not user_id:
            return None

        subject = Subject.query.get(subject_id) if isinstance(subject_id, int) else subject_id
        subject_name = subject.name if subject else "Subject"
        sub_id = subject.id if subject else None

        from models import StudentNotificationPreference
        pref = StudentNotificationPreference.get_or_create(user_id)

        if percentage >= threshold:
            # Risen above the threshold! Auto-resolve/dismiss active warnings for this subject
            try:
                active_warnings = Notification.query.filter_by(
                    user_id=user_id,
                    subject_id=sub_id,
                    type=NotificationType.ATTENDANCE_SHORTAGE,
                    status='ACTIVE'
                ).all()
                for w in active_warnings:
                    w.status = 'DISMISSED'
                    w.is_read = True
                    w.updated_at = datetime.utcnow()
                
                # Reset shortage tracking on recovery
                if pref:
                    pref.last_shortage_percentage = None
                    pref.last_shortage_notified_at = None
                db.session.commit()
            except Exception as e:
                db.session.rollback()
                print(f"[NotificationService Warning] Could not resolve shortage warnings: {e}")
            return None

        # Check 5% drop condition
        last_pct = pref.last_shortage_percentage if pref else None
        if last_pct is not None:
            # Already warned: only send next warning if it dropped by >= 5% from previous warning
            if percentage > (last_pct - 5.0):
                print(f"[NotificationService] Shortage alert skipped. Current {percentage:.1f}% has not dropped 5% below last warned {last_pct:.1f}%.")
                return None

        # Update last notified percentage
        if pref:
            pref.last_shortage_percentage = percentage
            pref.last_shortage_notified_at = datetime.utcnow()
            db.session.commit()

        title = "Attendance Shortage Warning"
        msg = f"Your attendance in {subject_name} has fallen to {round(percentage, 1)}%.\n\nMinimum required attendance is {int(threshold)}%.\n\nPlease attend upcoming classes to avoid shortage."

        # Send Parent SMS Notification
        from models import Student
        student = Student.query.get(student_id)
        if student:
            try:
                from services.sms_service import send_parent_shortage_sms
                send_parent_shortage_sms(student, subject_name, percentage, threshold)
            except Exception as e:
                print(f"[NotificationService Warning] Failed to send parent SMS: {e}")

        return NotificationService.create_notification(
            user_id=user_id,
            title=title,
            message=msg,
            notif_type=NotificationType.ATTENDANCE_SHORTAGE,
            category='attendance',
            subject_id=sub_id,
            reference_type='Subject',
            reference_id=sub_id,
            action_url="/student_dashboard.html#records",
            action_text="View Subject",
            icon="warning",
            priority=NotificationPriority.CRITICAL if percentage < 75 else NotificationPriority.HIGH,
            expiry_days=90 # Alert persists longer
        )

    @staticmethod
    def notify_announcement(user_ids, title, message, created_by=None):
        """Sends broadcast announcement notification to a list of users."""
        results = []
        if isinstance(user_ids, (int, str)):
            user_ids = [user_ids]
        for uid in user_ids:
            resolved_uid = NotificationService._resolve_user_id(uid)
            if not resolved_uid:
                continue
            notif = NotificationService.create_notification(
                user_id=resolved_uid,
                title=title,
                message=message,
                notif_type=NotificationType.ADMIN_BROADCAST,
                category='alerts',
                icon='admin',
                priority=NotificationPriority.NORMAL,
                created_by=created_by
            )
            if notif:
                results.append(notif)
        return results

    @staticmethod
    def notify_system_event(user_id, title, message, icon='system', priority=NotificationPriority.NORMAL):
        """Sends account/security or system event notification to user."""
        resolved_uid = NotificationService._resolve_user_id(user_id)
        if not resolved_uid:
            return None
        return NotificationService.create_notification(
            user_id=resolved_uid,
            title=title,
            message=message,
            notif_type=NotificationType.ADMIN_BROADCAST,
            category='alerts',
            icon=icon,
            priority=priority
        )


    @staticmethod
    def notify_teacher_correction_request(teacher_user_id, student_record, subject_record, request_record):
        """Triggers immediately when a student uploads proof or submits a correction request."""
        student_name = student_record.user.name if student_record.user else "A student"
        subject_name = subject_record.name if subject_record else "Subject"

        # Detect correction vs proof type
        is_correction = hasattr(request_record, 'reason') and not getattr(request_record, 'proof_file', None)
        
        if is_correction:
            title = "New Attendance Correction Request"
            msg = f"{student_name} has submitted a correction request for {subject_name}.\n\nPlease review the request."
            notif_type = NotificationType.CORRECTION_REQUEST
            category = 'corrections'
            action_url = f"/teacher_dashboard.html?open_correction={request_record.id}#section-home"
            action_text = "Review Request"
            icon = "correction"
        else:
            title = "Attendance Proof Submitted"
            msg = f"{student_name} has uploaded attendance proof for {subject_name}.\n\nPlease review the uploaded proof."
            notif_type = NotificationType.PROOF_SUBMITTED
            category = 'proofs'
            action_url = f"/teacher_dashboard.html?open_proof={request_record.id}#section-home"
            action_text = "Review Proof"
            icon = "proof"

        return NotificationService.create_notification(
            user_id=teacher_user_id,
            title=title,
            message=msg,
            notif_type=notif_type,
            category=category,
            subject_id=subject_record.id if subject_record else None,
            reference_type='CorrectionRequest' if is_correction else 'Attendance',
            reference_id=request_record.id,
            requires_action=True,
            action_url=action_url,
            action_text=action_text,
            icon=icon,
            priority=NotificationPriority.NORMAL,
            created_by=student_record.user_id
        )

    @staticmethod
    def notify_proof_submitted(student_usn_or_id, attendance_record):
        """Triggers when student uploads proof, ensuring the assigned teacher is notified."""
        from models import Student, Subject, TeacherAllocation, Teacher, User

        student = None
        if isinstance(student_usn_or_id, str):
            student = Student.query.filter_by(usn=student_usn_or_id).first()
        if not student and isinstance(student_usn_or_id, int):
            student = Student.query.get(student_usn_or_id)
        if not student and getattr(attendance_record, 'student_usn', None):
            student = Student.query.filter_by(usn=attendance_record.student_usn).first()

        if not student:
            print(f"[NotificationService] Student not found for proof notification: {student_usn_or_id}")
            return None

        teacher_user_id = getattr(attendance_record, 'teacher_id', None)
        if teacher_user_id:
            # Check if this ID is a User ID or Teacher ID
            user = User.query.get(teacher_user_id)
            if user and user.role == 'teacher':
                teacher_user_id = user.id
            else:
                t = Teacher.query.get(teacher_user_id)
                if t and t.user_id:
                    teacher_user_id = t.user_id

        if not teacher_user_id and attendance_record.subject_id and student.semester:
            allocation = TeacherAllocation.query.filter_by(
                subject_id=attendance_record.subject_id,
                class_name=student.semester
            ).first()
            if allocation and allocation.teacher and allocation.teacher.user_id:
                teacher_user_id = allocation.teacher.user_id

        if not teacher_user_id:
            print(f"[NotificationService] No assigned teacher found for attendance record {attendance_record.id}")
            return None

        subj_rec = Subject.query.get(attendance_record.subject_id) if attendance_record.subject_id else None
        return NotificationService.notify_teacher_correction_request(
            teacher_user_id=teacher_user_id,
            student_record=student,
            subject_record=subj_rec,
            request_record=attendance_record
        )

