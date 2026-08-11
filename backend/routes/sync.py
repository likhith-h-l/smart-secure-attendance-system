from flask import Blueprint, jsonify, g
from routes.auth import token_required
from models import Notification, Student, Teacher, Attendance, Subject, Class, SystemSettings, TeacherShortageWarning
from database import db
from datetime import datetime

sync_bp = Blueprint('sync', __name__)

def _attendance_weight(subject_obj):
    if subject_obj.subject_type == 'Theory':
        return 1
    elif subject_obj.subject_type == 'Lab':
        return 1.5
    elif subject_obj.subject_type == 'Lab + Theory':
        return 2
    return 1

@sync_bp.route('', methods=['GET'])
@token_required
def unified_sync():
    """
    Unified polling endpoint for frontend.
    Returns:
      - unread_count (for badge)
      - additional role-specific data (e.g. latest attendance percentage for student)
    """
    try:
        now = datetime.utcnow()
        user = g.current_user

        # 1. Get standard unread notification count
        unread_count = Notification.query.filter(
            Notification.user_id == user.id,
            Notification.status == 'ACTIVE',
            Notification.action_status != 'COMPLETED',
            Notification.is_read == False,
            db.or_(Notification.expires_at.is_(None), Notification.expires_at > now)
        ).count()

        data = {
            'unread_count': unread_count,
            'role': user.role
        }

        # 2. Add role-specific sync data
        if user.role == 'student':
            student = Student.query.filter_by(user_id=user.id).first()
            if student:
                # Calculate quick attendance percentage
                total_all = 0
                present_all = 0
                subjects = Subject.query.filter_by(semester=student.semester).all()
                for subj in subjects:
                    weight = _attendance_weight(subj)
                    class_entry = Class.query.filter_by(subject_id=subj.id).first()
                    total_classes = class_entry.total_classes if class_entry else 0
                    if total_classes == 0:
                        continue
                    total_all += total_classes * weight

                    present_direct = Attendance.query.filter_by(
                        student_id=student.id, subject_id=subj.id, status='present'
                    ).count()
                    present_approved = Attendance.query.filter_by(
                        student_id=student.id, subject_id=subj.id,
                        status='absent', proof_status='approved'
                    ).count()
                    present_all += (present_direct + present_approved) * weight

                overall_percent = (present_all / total_all * 100) if total_all > 0 else 100
                _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
                data['attendance_percentage'] = round(overall_percent, 1)
                data['has_shortage'] = overall_percent < _shortage_threshold

        elif user.role == 'teacher':
            # Teachers also have legacy notification counts (e.g. pending proofs, shortage warnings)
            teacher = Teacher.query.filter_by(user_id=user.id).first()
            if teacher:
                legacy_unread = TeacherShortageWarning.query.filter_by(
                    teacher_id=user.id, is_viewed=False
                ).count()
                data['legacy_unread_count'] = legacy_unread
                data['total_unread'] = unread_count + legacy_unread

        return jsonify(data), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500
