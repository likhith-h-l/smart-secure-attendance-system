"""
Student Routes
Handles student-specific endpoints.
"""

from flask import Blueprint, jsonify, request, g, current_app
import math
import os
from datetime import datetime
from werkzeug.utils import secure_filename
from models import db, User, Student, Attendance, Subject, Class, AttendanceChangeRequest, StudentNotifRead
from routes.auth import token_required, require_student_ownership
from flask_login import login_required

student_bp = Blueprint('students', __name__)


@student_bp.route('/', methods=['GET'])
@token_required
@require_student_ownership()
def get_all_students():
    """Get a list of all students (with their USN)."""
    from sqlalchemy import func
    students = Student.query.order_by(
        func.substr(Student.usn, 1, 7),
        func.cast(func.substr(Student.usn, 8), db.Integer)
    ).all()
    return jsonify([s.to_dict() for s in students]), 200


@student_bp.route('/<string:student_id>', methods=['GET'])
@token_required
@require_student_ownership()
def get_student(student_id):
    """Get details of a specific student by students.id."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404
    return jsonify(student.to_dict()), 200


@student_bp.route('/<string:student_id>/attendance', methods=['GET'])
@token_required
@require_student_ownership()
def get_student_attendance(student_id):
    """Get all attendance records for a specific student."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    records = Attendance.query.filter_by(student_id=student_id).order_by(Attendance.date.desc()).all()
    
    present_records = []
    absent_records = []
    
    for r in records:
        # Present list: genuinely present OR approved-proof absent records
        if r.status == 'present' or r.proof_status == 'approved':
            present_records.append(r.to_dict())

        # Absent list: every absent record (including approved ones so
        # students can see the "Approved" badge there too)
        if r.status == 'absent':
            absent_records.append(r.to_dict())
            
    return jsonify({
        'student': student.to_dict(),
        'attendance': {
            'present': present_records,
            'absent': absent_records
        }
    }), 200


@student_bp.route('/<string:student_id>/summary', methods=['GET'])
@token_required
@require_student_ownership()
def get_student_summary(student_id):
    """Get attendance summary (percentage) for a student, grouped by subject."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subjects = Subject.query.filter_by(semester=student.semester).all()
    summary = []

    for subject in subjects:
        components_to_calc = []
        if subject.subject_type == 'Lab + Theory':
            components_to_calc = ['Theory', 'Lab']
        else:
            components_to_calc = [subject.subject_type or 'Theory']

        from models import db
        for comp in components_to_calc:
            if comp == 'Theory':
                base_query = Attendance.query.filter(
                    Attendance.student_id == student_id,
                    Attendance.subject_id == subject.id,
                    db.or_(Attendance.attendance_component == 'Theory', Attendance.attendance_component.is_(None))
                )
            else:
                base_query = Attendance.query.filter_by(
                    student_id=student_id, subject_id=subject.id, attendance_component=comp
                )

            total_classes = base_query.count()
            present_direct = base_query.filter_by(status='present').count()
            present_approved = base_query.filter_by(status='absent', proof_status='approved').count()
            present = present_direct + present_approved

            percentage = round((present / total_classes) * 100, 1) if total_classes > 0 else 0.0

            subj_dict = subject.to_dict()
            if subject.subject_type == 'Lab + Theory':
                subj_dict['name'] = f"{subject.name} ({comp})"
                subj_dict['subject_type'] = comp

            summary.append({
                'subject': subj_dict,
                'total_classes': total_classes,
                'classes_attended': present,
                'present': present,
                'absent': max(0, total_classes - present),
                'percentage': percentage,
                'attendance_component': comp
            })

    return jsonify({
        'student': student.to_dict(),
        'summary': summary
    }), 200


@student_bp.route('/<string:student_id>/notifications', methods=['GET'])
@token_required
@require_student_ownership()
def get_student_notifications(student_id):
    """
    Get all persistent real-time notifications for a student.
    Includes low attendance alerts, attendance marked, proof submitted/approved/rejected, and correction request updates.
    """
    user = g.current_user
    print(f"\n[DEBUG API] GET /api/students/{student_id}/notifications")
    print(f"  Current logged-in user: {user.email if user else None} (role: {user.role if user else None})")
    print(f"  Requested student_id: {student_id}")

    try:
        # Fallback resolution: support USN or user_id
        student = Student.query.get(student_id)
        if not student:
            student = Student.query.filter_by(user_id=student_id).first()

        if not student:
            print(f"[DEBUG API] Student NOT FOUND for identifier: {student_id}")
            return jsonify({'error': 'Student not found'}), 404

        print(f"[DEBUG API] Found Student profile: USN={student.usn}, user_id={student.user_id}")

        from models import Notification, Subject, Attendance, TeacherAllocation, User
        from services.notification_service import NotificationService

        # 1. Backfill shortage alerts & check subject percentages
        subjects = Subject.query.filter_by(semester=student.semester).all()
        for subject in subjects:
            total_classes = Attendance.query.filter_by(student_id=student.usn, subject_id=subject.id).count()
            if total_classes > 0:
                present_direct = Attendance.query.filter_by(student_id=student.usn, subject_id=subject.id, status='present').count()
                present_approved = Attendance.query.filter_by(student_id=student.usn, subject_id=subject.id, status='absent', proof_status='approved').count()
                present = present_direct + present_approved
                percentage = round((present / total_classes) * 100, 1)

                if percentage < 80.0:
                    NotificationService.notify_shortage_alert(student_id=student.usn, subject_id=subject.id, percentage=percentage, threshold=80.0)

        # 2. Query all active or read persistent notifications for this student
        db_notifs = Notification.query.filter(
            Notification.user_id == student.user_id,
            Notification.status.in_(['ACTIVE', 'READ'])
        ).order_by(Notification.created_at.desc()).all()

        print(f"[DEBUG API] Retrieved {len(db_notifs)} notification records for user_id={student.user_id}")

        formatted_notifications = []
        for n in db_notifs:
            n_dict = n.to_dict()
            
            # Enrich teacher name if available via attendance or subject allocation
            teacher_name = "Teacher"
            if n.attendance_id:
                att = Attendance.query.get(n.attendance_id)
                if att and att.teacher_id:
                    teacher_user = User.query.get(att.teacher_id)
                    if teacher_user:
                        teacher_name = teacher_user.name
            if teacher_name == "Teacher" and n.subject_id:
                alloc = TeacherAllocation.query.filter_by(subject_id=n.subject_id).first()
                if alloc and alloc.teacher and alloc.teacher.user:
                    teacher_name = alloc.teacher.user.name

            n_dict['teacher_name'] = teacher_name
            n_dict['student_id'] = student_id
            formatted_notifications.append(n_dict)

        # Calculate total unread count
        unread_count = sum(1 for n in formatted_notifications if not n.get('is_read'))

        res_payload = {
            'student_id': student_id,
            'unread_count': unread_count,
            'notifications': formatted_notifications
        }
        print(f"[DEBUG API] Returning JSON response with {len(formatted_notifications)} notifications (unread: {unread_count})")
        return jsonify(res_payload), 200

    except Exception as e:
        import traceback
        traceback.print_exc()
        current_app.logger.exception(e)
        return jsonify({
            'success': False,
            'error': str(e),
            'traceback': traceback.format_exc()
        }), 500


@student_bp.route('/<string:student_id>/notifications/read-all', methods=['POST'])
@token_required
@require_student_ownership()
def mark_all_student_notifications_read(student_id):
    """Mark all active unread notifications for a student as read.
    Uses a single bulk UPDATE query for efficiency — never deletes notifications.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        from models import Notification

        now = datetime.utcnow()

        Notification.query.filter(
            Notification.user_id == student.user_id,
            Notification.status == 'ACTIVE',
            Notification.is_read == False
        ).update({
            'is_read': True,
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


@student_bp.route('/notifications/<int:notification_id>/read', methods=['POST'])
@token_required
@require_student_ownership()
def mark_single_notification_read(notification_id):
    """Mark a specific notification as read."""
    from models import Notification
    n = Notification.query.get(notification_id)
    if not n:
        return jsonify({'error': 'Notification not found'}), 404

    if n.user_id != g.current_user.id:
        student = Student.query.filter_by(user_id=g.current_user.id).first()
        if not student or n.user_id != student.user_id:
            return jsonify({'error': 'Unauthorized'}), 403

    n.is_read = True
    n.status = 'READ'
    n.updated_at = datetime.utcnow()
    db.session.commit()

    return jsonify({'ok': True, 'notification': n.to_dict()}), 200


@student_bp.route('/notifications/<int:notification_id>/dismiss', methods=['POST'])
@token_required
@require_student_ownership()
def dismiss_notification(notification_id):
    """
    Dismiss an informational notification.
    """
    from models import Notification
    n = Notification.query.get(notification_id)
    if not n:
        return jsonify({'error': 'Notification not found'}), 404

    if n.user_id != g.current_user.id:
        student = Student.query.filter_by(user_id=g.current_user.id).first()
        if not student or n.user_id != student.user_id:
            return jsonify({'error': 'Unauthorized'}), 403

    n.status = 'DISMISSED'
    n.updated_at = datetime.utcnow()
    db.session.commit()

    return jsonify({'ok': True}), 200


@student_bp.route('/notifications/seen-academic', methods=['POST'])
@token_required
@require_student_ownership()
def mark_academic_notification_seen():
    """Mark a resource or assignment notification as seen/read by the student."""
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student profile not found'}), 404

    data = request.get_json() or {}
    notif_type = data.get('notif_type')
    ref_id = data.get('ref_id')

    if not notif_type or not ref_id:
        return jsonify({'error': 'notif_type and ref_id are required'}), 400

    if notif_type not in ('absent', 'approved', 'rejected', 'correction_approved', 'correction_rejected'):
        return jsonify({'error': 'Invalid notification type for proof workflow'}), 400

    try:
        # Avoid duplicates
        existing = StudentNotifRead.query.filter_by(
            student_id=student.usn,
            notif_type=notif_type,
            ref_id=ref_id
        ).first()

        if not existing:
            read_rec = StudentNotifRead(
                student_id=student.usn,
                notif_type=notif_type,
                ref_id=ref_id
            )
            db.session.add(read_rec)
            db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

    return jsonify({'ok': True}), 200


@student_bp.route('/<string:student_id>/analytics', methods=['GET'])
@token_required
@require_student_ownership()
def get_student_analytics(student_id):
    """
    Get overall attendance analytics for a student across all subjects.
    Returns total classes, present count (incl. approved absences),
    absent count, and overall percentage.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        subjects = Subject.query.filter_by(semester=student.semester).all()
        total_classes = 0
        total_present = 0

        from models import db
        for subject in subjects:
            components = []
            if subject.subject_type == 'Lab + Theory':
                components = ['Theory', 'Lab']
            else:
                components = [subject.subject_type or 'Theory']

            for comp in components:
                weight = subject.lab_weight if comp == 'Lab' else subject.theory_weight

                if comp == 'Theory':
                    base_query = Attendance.query.filter(
                        Attendance.student_id == student_id,
                        Attendance.subject_id == subject.id,
                        db.or_(Attendance.attendance_component == 'Theory', Attendance.attendance_component.is_(None))
                    )
                else:
                    base_query = Attendance.query.filter_by(
                        student_id=student_id, subject_id=subject.id, attendance_component=comp
                    )

                tc = base_query.count()
                total_classes += tc * weight

                present_direct = base_query.filter_by(status='present').count()
                present_approved = base_query.filter_by(status='absent', proof_status='approved').count()
                present = present_direct + present_approved

                total_present += present * weight

        total_absent = max(0, total_classes - total_present)
        percentage = round((total_present / total_classes) * 100, 1) if total_classes > 0 else 0

        return jsonify({
            'student': student.to_dict(),
            'analytics': {
                'total':      total_classes,
                'present':    total_present,
                'absent':     total_absent,
                'percentage': percentage,
                'status':     'good' if percentage >= 80 else 'warning'
            }
        }), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@student_bp.route('/<string:student_id>/attendance-status/<int:subject_id>', methods=['GET'])
@token_required
@require_student_ownership()
def get_attendance_status(student_id, subject_id):
    """
    Check if a student has low attendance (< 75%) for a specific subject.
    """
    user = g.current_user
    
    # Security: student can only view their own data, teachers can view all
    if user.role == 'student':
        if not user.student_profile or user.student_profile.id != student_id:
            return jsonify({'error': 'Unauthorized to view other student data'}), 403
    elif user.role != 'teacher' and user.role != 'admin':
        return jsonify({'error': 'Unauthorized access'}), 403

    attendance_component = request.args.get('attendance_component')
    from models import db

    if attendance_component == 'Theory' or not attendance_component:
        base_query = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject_id,
            db.or_(Attendance.attendance_component == 'Theory', Attendance.attendance_component.is_(None))
        )
    else:
        base_query = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject_id, attendance_component=attendance_component
        )

    total_classes = base_query.count()
    attended_direct = base_query.filter_by(status='present').count()
    attended_approved = base_query.filter_by(status='absent', proof_status='approved').count()
    present_count = attended_direct + attended_approved

    if total_classes == 0:
        return jsonify({
            "attendance_percentage": 0,
            "low_attendance": False
        }), 200

    attendance_percentage = round((present_count / total_classes) * 100, 1)
    # Convert to int if it's a whole number to match example output
    if attendance_percentage.is_integer():
        attendance_percentage = int(attendance_percentage)

    low_attendance = attendance_percentage < 75

    return jsonify({
        "attendance_percentage": attendance_percentage,
        "low_attendance": low_attendance,
        "present_classes": present_count,
        "total_classes": total_classes
    }), 200


@student_bp.route('/<string:student_id>/smart-insights/<int:subject_id>', methods=['GET'])
@token_required
@require_student_ownership()
def get_smart_insights(student_id, subject_id):
    """
    Get smart insights about attendance for a specific subject.
    """
    user = g.current_user
    
    # Security: student can only view their own data, teachers can view all
    if user.role == 'student':
        if not user.student_profile or user.student_profile.id != student_id:
            return jsonify({'error': 'Unauthorized to view other student data'}), 403
    elif user.role != 'teacher' and user.role != 'admin':
        return jsonify({'error': 'Unauthorized access'}), 403

    attendance_component = request.args.get('attendance_component')
    from models import db

    if attendance_component == 'Theory' or not attendance_component:
        base_query = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject_id,
            db.or_(Attendance.attendance_component == 'Theory', Attendance.attendance_component.is_(None))
        )
    else:
        base_query = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject_id, attendance_component=attendance_component
        )

    total_classes = base_query.count()
    attended_direct = base_query.filter_by(status='present').count()
    attended_approved = base_query.filter_by(status='absent', proof_status='approved').count()
    present_count = attended_direct + attended_approved

    if total_classes == 0:
        return jsonify({
            "attendance_percentage": 0,
            "required_classes": 0,
            "risk_level": "SAFE",
            "message": "No classes have been conducted yet."
        }), 200

    attendance_percentage = round((present_count / total_classes) * 100, 1)
    if attendance_percentage.is_integer():
        attendance_percentage = int(attendance_percentage)

    TARGET = 0.75
    
    if attendance_percentage >= 75:
        required_classes = 0
    else:
        # ceil((0.75 * total_classes - present_count) / (1 - 0.75))
        required_classes = math.ceil((TARGET * total_classes - present_count) / (1 - TARGET))

    if attendance_percentage < 60:
        risk_level = "HIGH RISK"
        message = f"Attend next {required_classes} classes to reach 75%"
    elif attendance_percentage < 75:
        risk_level = "MEDIUM RISK"
        message = f"Attend next {required_classes} classes to reach 75%"
    else:
        risk_level = "SAFE"
        message = "Your attendance is on track."

    return jsonify({
        "attendance_percentage": attendance_percentage,
        "required_classes": required_classes,
        "risk_level": risk_level,
        "message": message
    }), 200


@student_bp.route('/<string:student_id>/prediction', methods=['GET'])
@token_required
@require_student_ownership()
def get_attendance_prediction(student_id):
    """
    Predict end-semester attendance percentage and risk.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        subjects = Subject.query.filter_by(semester=student.semester).all()
        total_conducted = 0
        total_present = 0
        total_target = 0

        for subject in subjects:
            components = []
            if subject.subject_type == 'Lab + Theory':
                components = ['Theory', 'Lab']
                total_target += 30 * subject.theory_weight + 10 * subject.lab_weight
            elif subject.subject_type == 'Lab':
                components = ['Lab']
                total_target += 15 * subject.lab_weight
            else:
                components = [subject.subject_type or 'Theory']
                total_target += 30 * (subject.theory_weight or 1)

            for comp in components:
                weight = subject.lab_weight if comp == 'Lab' else subject.theory_weight

                if comp == 'Theory':
                    base_query = Attendance.query.filter(
                        Attendance.student_id == student_id,
                        Attendance.subject_id == subject.id,
                        db.or_(Attendance.attendance_component == 'Theory', Attendance.attendance_component.is_(None))
                    )
                else:
                    base_query = Attendance.query.filter_by(
                        student_id=student_id, subject_id=subject.id, attendance_component=comp
                    )

                tc = base_query.count()
                total_conducted += tc * weight

                present_direct = base_query.filter_by(status='present').count()
                present_approved = base_query.filter_by(status='absent', proof_status='approved').count()
                present = present_direct + present_approved

                total_present += present * weight

        current_pct = round((total_present / total_conducted) * 100, 1) if total_conducted > 0 else 100.0
        
        classes_remaining = max(0, total_target - total_conducted)
        
        # Simple projection: assume student maintains their current rate
        projected_pct = round(current_pct * 0.98, 1) if current_pct > 0 else 75.0
        if projected_pct > 100.0:
            projected_pct = 100.0
            
        risk = "LOW"
        if projected_pct < 75.0:
            risk = "HIGH"
        elif projected_pct < 80.0:
            risk = "MEDIUM"

        return jsonify({
            'current_attendance': current_pct,
            'predicted_end_semester': projected_pct,
            'risk': risk,
            'classes_remaining': classes_remaining
        }), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@student_bp.route('/request-correction', methods=['POST'])
@token_required
@require_student_ownership()
def request_correction():
    """Submit a correction request for an absent attendance record."""
    try:
        data = request.get_json()
        print(f"[DEBUG API] Incoming correction request: {data}")

        if not data or not data.get('attendance_id') or not data.get('reason'):
            return jsonify({'success': False, 'message': 'attendance_id and reason are required'}), 400
            
        att_id = data.get('attendance_id')
        reason = data.get('reason').strip()
        
        student = Student.query.filter_by(user_id=g.current_user.id).first()
        if not student:
            return jsonify({'success': False, 'message': 'Student not found.'}), 404
            
        attendance = Attendance.query.get(att_id)
        if not attendance:
            return jsonify({'success': False, 'message': 'Attendance record not found.'}), 404
            
        if attendance.student_usn != student.usn:
            return jsonify({'success': False, 'message': 'Unauthorized to modify this record.'}), 403

        teacher_id = attendance.teacher_id
        if not teacher_id and student and attendance.subject_id:
            from models import TeacherAllocation
            allocation = TeacherAllocation.query.filter_by(
                subject_id=attendance.subject_id,
                class_name=student.semester
            ).first()
            if allocation and allocation.teacher and allocation.teacher.user_id:
                teacher_id = allocation.teacher.user_id
                attendance.teacher_id = teacher_id

        if not teacher_id:
            return jsonify({'success': False, 'message': 'Teacher not found for this attendance record.'}), 404
            
        existing_req = AttendanceChangeRequest.query.filter_by(
            attendance_id=attendance.id,
            status='pending'
        ).first()
        if existing_req:
            return jsonify({'success': False, 'message': 'A pending correction request already exists for this record'}), 400
            
        try:
            req = AttendanceChangeRequest(
                attendance_id=attendance.id,
                requested_by=g.current_user.id,
                student_usn=student.usn,
                subject_id=attendance.subject_id,
                date=attendance.date,
                old_status=attendance.status,
                new_status='present',
                status='pending',
                reason=reason
            )
            db.session.add(req)
            db.session.flush()

            from models import Notification
            now = datetime.utcnow()
            existing_student_notifs = Notification.query.filter(
                Notification.user_id == g.current_user.id,
                db.or_(
                    Notification.attendance_id == attendance.id,
                    db.and_(Notification.reference_type == 'Attendance', Notification.reference_id == attendance.id)
                ),
                Notification.status.in_(['ACTIVE', 'READ'])
            ).all()
            for sn in existing_student_notifs:
                sn.status = 'DISMISSED'
                sn.action_status = 'COMPLETED'
                sn.is_read = True
                sn.updated_at = now

            db.session.commit()

            # Dispatch real-time teacher notification in corrections category
            try:
                from services.notification_service import NotificationService
                from models import Subject
                subj_rec = Subject.query.get(attendance.subject_id) if attendance.subject_id else None
                NotificationService.notify_teacher_correction_request(
                    teacher_user_id=teacher_id,
                    student_record=student,
                    subject_record=subj_rec,
                    request_record=req
                )
            except Exception as notif_err:
                print(f"[Notification Error] Failed to dispatch teacher notification: {notif_err}")
            
            return jsonify({
                'success': True,
                'message': 'Correction request submitted successfully for HOD/Teacher approval',
                'request': req.to_dict(),
                'attendance_id': attendance.id,
                'status': 'pending'
            }), 201

        except Exception as e:
            db.session.rollback()
            return jsonify({
                'success': False,
                'message': f"Database commit error: {str(e)}"
            }), 500

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500


@student_bp.route('/<string:student_id>/attendance-trends', methods=['GET'])
@token_required
@require_student_ownership()
def get_student_attendance_trends(student_id):
    """Retrieve monthly average attendance trends for a specific student."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404
        
    try:
        trends = {}
        # Get all attendance records for this student
        records = Attendance.query.filter_by(student_id=student_id).all()
        
        # Group by month name
        monthly_data = {}
        for r in records:
            if not r.date:
                continue
            m_name = r.date.strftime('%b') # 'Jan', 'Feb', etc.
            if m_name not in monthly_data:
                monthly_data[m_name] = {'total': 0, 'present': 0}
            
            # Weigh classes
            weight = 3 if r.subject and getattr(r.subject, 'subject_type', '').lower() == 'lab' else 1
            monthly_data[m_name]['total'] += weight
            if r.status == 'present' or r.proof_status == 'approved':
                monthly_data[m_name]['present'] += weight
                
        # Fill in months with actual calculation or 0.0
        months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']
        for m_name in months:
            if m_name in monthly_data and monthly_data[m_name]['total'] > 0:
                trends[m_name] = round((monthly_data[m_name]['present'] / monthly_data[m_name]['total']) * 100, 1)
            else:
                trends[m_name] = 0.0
                
        return jsonify(trends), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@student_bp.route('/notification-preferences', methods=['GET'])
@student_bp.route('/preferences', methods=['GET'])
@token_required
def get_student_preferences():
    """Retrieve notification preferences for the logged-in student."""
    try:
        from models import StudentNotificationPreference
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        return jsonify({
            'ok': True,
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@student_bp.route('/notification-preferences', methods=['PATCH', 'POST', 'PUT'])
@student_bp.route('/preferences', methods=['PATCH', 'POST', 'PUT'])
@token_required
def update_student_preferences():
    """Update notification preferences for the logged-in student."""
    try:
        from models import StudentNotificationPreference
        data = request.get_json() or {}
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
        
        allowed_fields = [
            'attendance', 'proof_requests', 'attendance_corrections',
            'attendance_shortage', 'announcements', 'system'
        ]
        
        for field in allowed_fields:
            if field in data:
                val = data[field]
                if isinstance(val, str):
                    val = val.lower() in ('true', '1', 'yes', 'on')
                setattr(pref, field, bool(val))
                
        pref.updated_at = datetime.utcnow()
        db.session.commit()
        
        return jsonify({
            'ok': True,
            'message': 'Notification preferences saved successfully',
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@student_bp.route('/notification-preferences/reset', methods=['POST'])
@student_bp.route('/preferences/reset', methods=['POST'])
@token_required
def reset_student_preferences():
    """Reset all category preferences to ON for the student."""
    try:
        from models import StudentNotificationPreference
        pref = StudentNotificationPreference.get_or_create(g.current_user.id)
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
            'preferences': pref.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

