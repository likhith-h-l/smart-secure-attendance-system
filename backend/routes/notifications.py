from flask import Blueprint, request, jsonify, g
from functools import wraps
from datetime import datetime, timedelta
from database import db
from models import (
    User, Student, Teacher, Subject, Attendance, TeacherShortageWarning, 
    TeacherNotifRead, StudentNotifRead, AttendanceChangeRequest, Class, 
    SystemSettings, Notification, StudentNotificationPreference,
    NotificationType, NotificationPriority
)
from routes.auth import token_required, require_role
from services.email_service import send_email
from services.notification_service import emit_notification

notifications_bp = Blueprint('notifications', __name__)

# Helpers for teacher shortage calculations (copied from original teacher routes)
def _attendance_weight(subject_obj):
    if subject_obj.subject_type == 'Theory':
        return 1
    elif subject_obj.subject_type == 'Lab':
        return 1.5
    elif subject_obj.subject_type == 'Lab + Theory':
        return 2
    return 1

def send_shortage_email(student, percent, subject_name):
    from services.email_service import send_email
    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    
    if student.user and student.user.email:
        body = f"Dear {student.user.name},<br>Your attendance in {subject_name} is {percent}%, which is below the threshold of {threshold}%. Please attend classes regularly.<br>Best regards,<br>Academic Office"
        send_email(student.user.email, "Attendance Shortage Warning", body)
        
    if student.parent_email:
        body = f"Dear Parent,<br>This is to inform you that your child, {student.user.name}, has an attendance of {percent}% in {subject_name}, which is below the threshold of {threshold}%.<br>Best regards,<br>Academic Office"
        send_email(student.parent_email, "Attendance Shortage Notification (Parent)", body)

    if student.mentor_email:
        body = f"Dear Mentor,<br>Your mentee, {student.user.name}, has an attendance of {percent}% in {subject_name}.<br>Best regards,<br>Academic Office"
        send_email(student.mentor_email, "Attendance Shortage Notification (Mentor)", body)


# ═══════════════════════════════════════════════════════════════════
# Unified Standard REST Notifications API
# ═══════════════════════════════════════════════════════════════════

@notifications_bp.route('', methods=['GET'])
@token_required
def get_user_notifications():
    """Retrieve paginated notifications for current user. Newest first. Excludes deleted/expired."""
    try:
        page = int(request.args.get('page', 1))
        per_page = int(request.args.get('per_page', 30))
        category = request.args.get('category')
        
        now = datetime.utcnow()
        query = Notification.query.filter(
            Notification.user_id == g.current_user.id,
            Notification.status.notin_(['DELETED', 'DISMISSED']),
            Notification.action_status != 'COMPLETED',
            db.or_(Notification.expires_at.is_(None), Notification.expires_at > now)
        )
        
        if category:
            query = query.filter_by(category=category)
            
        # Get unread count from the same active dataset
        unread_count = Notification.query.filter(
            Notification.user_id == g.current_user.id,
            Notification.status == 'ACTIVE',
            Notification.action_status != 'COMPLETED',
            Notification.is_read == False,
            db.or_(Notification.expires_at.is_(None), Notification.expires_at > now)
        ).count()
        
        pagination = query.order_by(Notification.created_at.desc()).paginate(
            page=page, per_page=per_page, error_out=False
        )
        
        return jsonify({
            'notifications': [n.to_dict() for n in pagination.items],
            'total': pagination.total,
            'page': page,
            'per_page': per_page,
            'unread_count': unread_count
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/unread-count', methods=['GET'])
@token_required
def get_unread_count():
    """Get active, unexpired unread count for current user."""
    try:
        now = datetime.utcnow()
        unread_count = Notification.query.filter(
            Notification.user_id == g.current_user.id,
            Notification.status == 'ACTIVE',
            Notification.action_status != 'COMPLETED',
            Notification.is_read == False,
            db.or_(Notification.expires_at.is_(None), Notification.expires_at > now)
        ).count()
        return jsonify({'unread_count': unread_count}), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/<int:notif_id>/read', methods=['PATCH', 'POST'])
@token_required
def mark_read(notif_id):
    """Mark a notification as read (authenticated owner checks)."""
    try:
        notif = Notification.query.get(notif_id)
        if not notif or notif.status == 'DELETED':
            return jsonify({'error': 'Notification not found'}), 404
            
        if notif.user_id != g.current_user.id:
            return jsonify({'error': 'Unauthorized'}), 403
            
        notif.is_read = True
        notif.status = 'READ'
        notif.read_at = datetime.utcnow()
        notif.updated_at = datetime.utcnow()
        
        # If it's a correction notification (e.g. rejected/approved info) or purely informational, viewing/acknowledging dismisses it
        if notif.category == 'corrections' or (notif.type and ('CORRECTION' in str(notif.type) or 'APPROVED' in str(notif.type))):
            notif.status = 'DISMISSED'
            notif.action_status = 'COMPLETED'

        db.session.commit()
        
        return jsonify({'ok': True, 'notification': notif.to_dict()}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/<int:notif_id>/dismiss', methods=['POST', 'PATCH'])
@token_required
def dismiss_notification(notif_id):
    """Explicitly dismiss a notification so it never appears again."""
    try:
        notif = Notification.query.get(notif_id)
        if not notif or notif.status == 'DELETED':
            return jsonify({'error': 'Notification not found'}), 404
            
        if notif.user_id != g.current_user.id:
            return jsonify({'error': 'Unauthorized'}), 403
            
        notif.status = 'DISMISSED'
        notif.action_status = 'COMPLETED'
        notif.is_read = True
        notif.updated_at = datetime.utcnow()
        db.session.commit()
        
        return jsonify({'ok': True, 'message': 'Notification dismissed successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/read-all', methods=['PATCH', 'POST'])
@token_required
def mark_all_read():
    """Mark all active notifications for current user as read."""
    try:
        now = datetime.utcnow()
        Notification.query.filter(
            Notification.user_id == g.current_user.id,
            Notification.status == 'ACTIVE',
            Notification.is_read == False
        ).update({
            'is_read': True,
            'status': 'READ',
            'read_at': now,
            'updated_at': now
        }, synchronize_session=False)
        db.session.commit()
        return jsonify({'ok': True, 'message': 'All notifications marked as read'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/<int:notif_id>', methods=['GET'])
@token_required
def get_single_notification(notif_id):
    """Retrieve details for a single notification."""
    try:
        notif = Notification.query.get(notif_id)
        if not notif or notif.status == 'DELETED':
            return jsonify({'error': 'Notification not found'}), 404
        if notif.user_id != g.current_user.id:
            return jsonify({'error': 'Unauthorized'}), 403
        return jsonify(notif.to_dict()), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/<int:notif_id>', methods=['DELETE'])
@token_required
def delete_notification(notif_id):
    """Soft delete/dismiss notification (status = 'DELETED')."""
    try:
        notif = Notification.query.get(notif_id)
        if not notif or notif.status == 'DELETED':
            return jsonify({'error': 'Notification not found'}), 404
            
        if notif.user_id != g.current_user.id:
            return jsonify({'error': 'Unauthorized'}), 403
            
        notif.status = 'DELETED'
        notif.updated_at = datetime.utcnow()
        db.session.commit()
        return jsonify({'ok': True, 'message': 'Notification deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500



# ═══════════════════════════════════════════════════════════════════
# Admin Broadcast API
# ═══════════════════════════════════════════════════════════════════

@notifications_bp.route('/broadcast', methods=['POST'])
@token_required
@require_role('admin')
def admin_broadcast():
    """Admin broadcast utility to send notifications to target groups in transactional bulk."""
    try:
        data = request.get_json() or {}
        title = data.get('title', '').strip()
        message = data.get('message', '').strip()
        target_role = data.get('target_role', 'all').strip().lower() # 'all', 'student', 'teacher'
        semester = data.get('semester') # Filter for students only (e.g. 5)
        expiry_days = data.get('expiry_days', 30)

        if not title or not message:
            return jsonify({'error': 'Title and message are required'}), 400

        # Build list of recipient user IDs
        users_query = User.query
        if target_role == 'student':
            users_query = users_query.filter_by(role='student')
            if semester:
                users_query = users_query.join(Student, Student.user_id == User.id).filter(Student.semester == str(semester))
        elif target_role == 'teacher':
            users_query = users_query.filter_by(role='teacher')
        else:
            # Broadcast to all students and teachers
            users_query = users_query.filter(User.role.in_(['student', 'teacher']))

        recipients = users_query.all()
        if not recipients:
            return jsonify({'message': 'No matching recipient users found'}), 200

        expires_at = None
        if expiry_days:
            expires_at = datetime.utcnow() + timedelta(days=int(expiry_days))

        notifications_to_add = []
        for r in recipients:
            notif = Notification(
                user_id=r.id,
                title=title,
                message=message,
                type=NotificationType.ADMIN_BROADCAST,
                category='alerts',
                priority=NotificationPriority.NORMAL,
                requires_action=False,
                status='ACTIVE',
                action_status='COMPLETED',
                icon='admin',
                created_by=g.current_user.id,
                expires_at=expires_at,
                created_at=datetime.utcnow(),
                updated_at=datetime.utcnow()
            )
            notifications_to_add.append(notif)

        # Batch insert
        db.session.add_all(notifications_to_add)
        db.session.commit()

        # Emit socket updates
        for n in notifications_to_add:
            emit_notification(n.user_id, n.to_dict())

        return jsonify({
            'ok': True,
            'message': f'Broadcast successfully delivered to {len(notifications_to_add)} users.'
        }), 201
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


# ═══════════════════════════════════════════════════════════════════
# Backward-Compatible Legacy Endpoints
# ═══════════════════════════════════════════════════════════════════

@notifications_bp.route('/teacher', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_notifications():
    """Legacy teacher endpoint returning proof review alerts and low-attendance warnings."""
    try:
        notifications = []
        teacher_prof = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher_prof:
            return jsonify({'notifications': []}), 200
            
        from models import TeacherAllocation
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher_prof.id).all()
        
        # 1. Pending proof uploads
        pending = Attendance.query.filter(
            db.or_(Attendance.proof_file.isnot(None), Attendance.proof_file != ''),
            Attendance.proof_status == "pending"
        ).all()
        
        # Filter by allocations
        allowed_pending = []
        for p in pending:
            student = Student.query.get(p.student_id)
            if student:
                for alloc in allocs:
                    if alloc.subject_id == p.subject_id and alloc.class_name == student.semester:
                        allowed_pending.append((p, student))
                        break
        
        for p, student in allowed_pending:
            if not student or not student.user:
                continue

            already_read = TeacherNotifRead.query.filter_by(
                teacher_id=g.current_user.id,
                attendance_id=p.id,
                notif_type='proof'
            ).first()
            is_read = bool(already_read)
            if is_read:
                continue

            subject_obj = Subject.query.get(p.subject_id)
            subject_name = subject_obj.name if subject_obj else 'Unknown Subject'

            notifications.append({
                "type": "proof",
                "attendance_id": p.id,
                "message": f"{student.user.name} uploaded attendance proof for {subject_name}.",
                "student_id": student.id,
                "student_name": student.user.name,
                "usn": student.usn,
                "subject": subject_name,
                "date": str(p.date),
                "upload_time": p.proof_uploaded_at.strftime("%b %d, %Y %I:%M %p") if getattr(p, 'proof_uploaded_at', None) else "Unknown time",
                "redirect_url": f"/teacher_dashboard.html?open_proof={p.id}#section-home",
                "read": is_read
            })

        # 1c. Pending student correction requests
        pending_corrs = AttendanceChangeRequest.query.filter_by(status='pending').all()
        allowed_corrs = []
        for c in pending_corrs:
            student = Student.query.filter_by(usn=c.student_usn).first()
            if student:
                for alloc in allocs:
                    if alloc.subject_id == c.subject_id and alloc.class_name == student.semester:
                        allowed_corrs.append((c, student))
                        break
                        
        for c, student in allowed_corrs:
            if not student or not student.user:
                continue
            already_read = TeacherNotifRead.query.filter_by(
                teacher_id=g.current_user.id,
                attendance_id=c.attendance_id,
                notif_type='correction'
            ).first()
            if already_read:
                continue
                        
            subj_obj = Subject.query.get(c.subject_id)
            subj_name = subj_obj.name if subj_obj else 'Unknown Subject'
            notifications.append({
                "type": "correction",
                "attendance_id": c.attendance_id,
                "request_id": c.id,
                "message": f"{student.user.name} requested correction: '{c.reason}'",
                "student_id": student.id,
                "student_name": student.user.name,
                "usn": student.usn,
                "subject": subj_name,
                "date": str(c.date),
                "timestamp": c.created_at.strftime("%b %d, %Y %I:%M %p") if c.created_at else "Unknown time",
                "redirect_url": f"/teacher_dashboard.html?open_correction={c.id}#section-home",
                "read": False
            })

        # 2. Attendance shortage (< 75%)
        students = []
        if allocs:
            class_names = list(set([a.class_name for a in allocs]))
            students = Student.query.filter(Student.semester.in_(class_names)).all()

        for s in students:
            total_all = 0
            present_all = 0
            
            subj_ids = [a.subject_id for a in allocs if a.class_name == s.semester]
            if not subj_ids:
                continue
                
            subjects = Subject.query.filter(Subject.id.in_(subj_ids)).all()
            if not subjects:
                continue
            for subject in subjects:
                weight = _attendance_weight(subject)
                class_entry = Class.query.filter_by(subject_id=subject.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                total_all += total_classes * weight

                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subject.id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subject.id,
                    status='absent', proof_status='approved'
                ).count()
                present_all += (present_direct + present_approved) * weight

            if total_all > 0:
                percent = (present_all / total_all) * 100
                _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
                if percent < _shortage_threshold:
                    student_name = s.user.name if s.user else "Unknown"

                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()

                    if not warning:
                        warning = TeacherShortageWarning(
                            teacher_id=g.current_user.id,
                            student_id=s.id,
                            is_viewed=False
                        )
                        db.session.add(warning)
                        db.session.commit()
                        send_shortage_email(s, round(percent, 1), subject_name='All Subjects')
                    
                    if warning:
                        show_notification = True
                        if warning.is_viewed:
                            if warning.last_viewed_at:
                                days_since_viewed = (datetime.utcnow() - warning.last_viewed_at).days
                                if days_since_viewed < 7:
                                    show_notification = False
                                else:
                                    warning.is_viewed = False
                                    db.session.commit()
                            else:
                                show_notification = False
                        if show_notification:
                            notifications.append({
                                "type": "shortage",
                                "message": f"Attendance is below {_shortage_threshold:.0f}% ({round(percent, 1)}%)",
                                "student_id": s.id,
                                "student_name": student_name,
                                "usn": s.usn,
                                "subject": "All Subjects",
                                "date": None,
                                "upload_time": None,
                                "redirect_url": f"/teacher_dashboard.html?student_id={s.id}#attendance-shortage",
                                "read": warning.is_viewed
                            })
                else:
                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()
                    if warning:
                        db.session.delete(warning)
                        db.session.commit()

        unread_count = sum(1 for n in notifications if not n.get('read', False))
        return jsonify({
            "count": unread_count,
            "notifications": notifications
        })
    except Exception as e:
        print(f"[ERROR] get_teacher_notifications: {e}")
        return jsonify({"error": str(e)}), 500


@notifications_bp.route('/teacher/seen', methods=['POST'])
@token_required
@require_role('teacher')
def mark_shortage_notification_seen():
    try:
        data = request.get_json()
        student_id = data.get('student_id')
        if not student_id:
            return jsonify({'error': 'student_id is required'}), 400

        warning = TeacherShortageWarning.query.filter_by(
            teacher_id=g.current_user.id,
            student_id=student_id
        ).first()

        if warning:
            warning.is_viewed = True
            warning.last_viewed_at = datetime.utcnow()
            db.session.commit()
            return jsonify({'ok': True, 'message': 'Notification marked as read'}), 200
        return jsonify({'error': 'Warning not found'}), 404
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/teacher/read', methods=['POST'])
@token_required
@require_role('teacher')
def mark_teacher_notif_read():
    try:
        data = request.get_json()
        attendance_id = data.get('attendance_id')
        notif_type = data.get('notif_type')  # 'proof' or 'correction'
        
        if not attendance_id or not notif_type:
            return jsonify({'error': 'attendance_id and notif_type are required'}), 400

        read_record = TeacherNotifRead.query.filter_by(
            teacher_id=g.current_user.id,
            attendance_id=attendance_id,
            notif_type=notif_type
        ).first()

        if not read_record:
            read_record = TeacherNotifRead(
                teacher_id=g.current_user.id,
                attendance_id=attendance_id,
                notif_type=notif_type
            )
            db.session.add(read_record)
            db.session.commit()

        return jsonify({'ok': True}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/student/<string:student_id>', methods=['GET'])
@token_required
def get_student_notifications(student_id):
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    # Fetch active, non-expired notifications
    now = datetime.utcnow()
    notifications = Notification.query.filter(
        Notification.user_id == student.user_id,
        Notification.status == 'ACTIVE',
        db.or_(Notification.expires_at.is_(None), Notification.expires_at > now)
    ).order_by(Notification.created_at.desc()).all()

    return jsonify({
        'student_id': student_id,
        'notifications': [n.to_dict() for n in notifications]
    }), 200


@notifications_bp.route('/student/seen/<int:notification_id>', methods=['POST'])
@token_required
def mark_notification_seen(notification_id):
    notif = Notification.query.get(notification_id)
    if notif:
        notif.is_read = True
        notif.status = 'READ'
        notif.read_at = datetime.utcnow()
        db.session.commit()
        return jsonify({'ok': True, 'notification_id': notification_id}), 200
    return jsonify({'error': 'Notification not found'}), 404


@notifications_bp.route('/student/read-all', methods=['POST'])
@token_required
def mark_all_student_notifs_read():
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        now = datetime.utcnow()
        Notification.query.filter(
            Notification.user_id == student.user_id,
            Notification.status == 'ACTIVE',
            Notification.is_read == False
        ).update({
            'is_read': True,
            'status': 'READ',
            'read_at': now,
            'updated_at': now
        }, synchronize_session=False)

        db.session.commit()
        return jsonify({
            'ok': True,
            'message': 'All notifications marked as read'
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


# ═══════════════════════════════════════════════════════════════════
# Student Notification Preferences Endpoints
# ═══════════════════════════════════════════════════════════════════

@notifications_bp.route('/preferences', methods=['GET'])
@notifications_bp.route('/student/preferences', methods=['GET'])
@notifications_bp.route('/student/notification-preferences', methods=['GET'])
@token_required
def get_student_preferences():
    """Retrieve the notification preferences for the logged-in student."""
    try:
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        return jsonify({
            'ok': True,
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/preferences', methods=['PATCH', 'POST', 'PUT'])
@notifications_bp.route('/student/preferences', methods=['PATCH', 'POST', 'PUT'])
@notifications_bp.route('/student/notification-preferences', methods=['PATCH', 'POST', 'PUT'])
@token_required
def update_student_preferences():
    """Update granular category toggles or global enabled state for user."""
    try:
        data = request.get_json() or {}
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        
        allowed_fields = [
            'enabled', 'notifications_enabled',
            'attendance', 'proof_requests', 'attendance_corrections',
            'attendance_shortage', 'announcements', 'system'
        ]
        
        for field in allowed_fields:
            if field in data:
                val = data[field]
                if isinstance(val, str):
                    val = val.lower() in ('true', '1', 'yes', 'on', 'enabled')
                target_field = 'enabled' if field == 'notifications_enabled' else field
                setattr(pref, target_field, bool(val))
                
        pref.updated_at = datetime.utcnow()
        db.session.commit()
        
        return jsonify({
            'ok': True,
            'message': 'Notification preferences saved successfully',
            'enabled': bool(pref.enabled),
            'notifications_enabled': bool(pref.enabled),
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/toggle', methods=['POST', 'PATCH', 'PUT'])
@notifications_bp.route('/student/toggle', methods=['POST', 'PATCH', 'PUT'])
@token_required
def toggle_global_notifications():
    """Toggle all notifications globally ON/OFF for current user."""
    try:
        data = request.get_json() or {}
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        
        val = None
        for k in ('enabled', 'notifications_enabled', 'toggle', 'value', 'status'):
            if k in data:
                val = data[k]
                break
        
        if val is None:
            pref.enabled = not bool(pref.enabled)
        else:
            if isinstance(val, str):
                val = val.lower() in ('true', '1', 'yes', 'on', 'enabled')
            pref.enabled = bool(val)
            
        pref.updated_at = datetime.utcnow()
        db.session.commit()
        
        return jsonify({
            'ok': True,
            'enabled': bool(pref.enabled),
            'notifications_enabled': bool(pref.enabled),
            'message': f"Notifications {'enabled' if pref.enabled else 'disabled'} successfully",
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/preferences/reset', methods=['POST'])
@notifications_bp.route('/student/preferences/reset', methods=['POST'])
@notifications_bp.route('/student/notification-preferences/reset', methods=['POST'])
@token_required
def reset_student_preferences():
    """Reset all category preferences to ON (True)."""
    try:
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        pref.enabled = True
        pref.attendance = True
        pref.proof_requests = True
        pref.attendance_corrections = True
        pref.attendance_shortage = True
        pref.announcements = True
        pref.system = True
        pref.updated_at = datetime.utcnow()
        db.session.commit()
        
        return jsonify({
            'ok': True,
            'message': 'Notification preferences reset to defaults',
            'enabled': True,
            'notifications_enabled': True,
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/admin', methods=['GET'])
@token_required
@require_role('admin')
def get_admin_notifications():
    try:
        notifications = []
        # Aggregated HOD notifications:
        # 1. Low attendance shortage students
        all_students = Student.query.all()
        for s in all_students:
            total_all = 0
            present_all = 0
            subjects = Subject.query.filter_by(semester=s.semester).all()
            for subj in subjects:
                weight = _attendance_weight(subj)
                class_entry = Class.query.filter_by(subject_id=subj.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                total_all += total_classes * weight
                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj.id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj.id,
                    status='absent', proof_status='approved'
                ).count()
                present_all += (present_direct + present_approved) * weight

            if total_all > 0:
                percent = (present_all / total_all) * 100
                _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
                if percent < _shortage_threshold:
                    notifications.append({
                        "type": "shortage",
                        "message": f"Student {s.user.name} ({s.usn}) has low attendance: {percent:.1f}%",
                        "student_id": s.id,
                        "student_name": s.user.name,
                        "usn": s.usn,
                        "subject": "All",
                        "read": False,
                        "redirect_url": f"/admin_dashboard.html?student_id={s.id}#section-reports"
                    })

        # 2. Pending proofs
        pending_proofs = Attendance.query.filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status == 'pending'
        ).all()
        for p in pending_proofs:
            notifications.append({
                "type": "proof",
                "attendance_id": p.id,
                "message": f"Pending proof review: {p.student.user.name} ({p.student_usn})",
                "student_id": p.student_id,
                "student_name": p.student.user.name if p.student and p.student.user else "Unknown",
                "usn": p.student_usn,
                "read": False,
                "redirect_url": f"/admin_dashboard.html?open_proof={p.id}#section-home"
            })

        # 3. Pending corrections
        pending_corrs = AttendanceChangeRequest.query.filter_by(status='pending').all()
        for c in pending_corrs:
            notifications.append({
                "type": "correction",
                "request_id": c.id,
                "message": f"Pending correction request: {c.student.user.name} ({c.student_usn})",
                "student_id": c.student_usn,
                "student_name": c.student.user.name if c.student and c.student.user else "Unknown",
                "usn": c.student_usn,
                "read": False,
                "redirect_url": f"/admin_dashboard.html#section-requests"
            })

        return jsonify({
            'notifications': notifications,
            'count': len(notifications)
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500
