from flask import Blueprint, request, jsonify, g
from datetime import datetime
from database import db
from models import User, Student, Teacher, Attendance, AttendanceChangeRequest, AttendanceAuditLog, TeacherAllocation
from routes.auth import token_required, require_role

proof_requests_bp = Blueprint('proof_requests', __name__)
proofs_bp = Blueprint('proofs', __name__)
corrections_bp = Blueprint('corrections', __name__)

@proofs_bp.route('/<int:proof_id>', methods=['GET'])
@token_required
def get_proof_by_id(proof_id):
    """Retrieve details for a specific attendance proof by ID."""
    from models import Attendance, Student, Subject
    record = Attendance.query.get(proof_id)
    if not record:
        return jsonify({'error': 'Proof not found'}), 404
        
    student = Student.query.filter_by(id=record.student_id).first() or Student.query.filter_by(usn=record.student_id).first()
    student_name = student.user.name if student and student.user else 'Unknown'
    usn = student.usn if student else 'Unknown'
    subject = record.subject.name if record.subject else 'Unknown'
    
    return jsonify({
        'id': record.id,
        'student_name': student_name,
        'usn': usn,
        'subject': subject,
        'date': record.date.isoformat() if record.date else None,
        'status': record.status,
        'proof_file': record.proof_file,
        'reason': record.additional_reason or ''
    }), 200

@corrections_bp.route('/<int:corr_id>', methods=['GET'])
@token_required
def get_correction_by_id(corr_id):
    """Retrieve details for a specific correction request by ID."""
    from models import AttendanceChangeRequest, Student, Subject
    req = AttendanceChangeRequest.query.get(corr_id)
    if not req:
        return jsonify({'error': 'Correction request not found'}), 404
        
    student = Student.query.filter_by(usn=req.student_usn).first()
    student_name = student.user.name if student and student.user else 'Unknown'
    subject = req.subject.name if req.subject else 'Unknown'
    
    return jsonify({
        'id': req.id,
        'attendance_id': req.attendance_id,
        'student_name': student_name,
        'usn': req.student_usn,
        'subject': subject,
        'date': req.date.isoformat() if req.date else None,
        'status': req.status,
        'reason': req.reason,
        'old_status': req.old_status,
        'new_status': req.new_status
    }), 200

@proof_requests_bp.route('/request-correction', methods=['POST'])
@token_required
def request_correction():
    """Submit a correction request for an absent attendance record."""
    data = request.get_json()
    if not data or not data.get('attendance_id') or not data.get('reason'):
        return jsonify({'error': 'attendance_id and reason are required'}), 400
        
    att_id = data.get('attendance_id')
    reason = data.get('reason').strip()
    
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student profile not found'}), 404
        
    attendance = Attendance.query.get(att_id)
    if not attendance or attendance.student_usn != student.usn:
        return jsonify({'error': 'Attendance record not found or unauthorized'}), 404
        
    existing_req = AttendanceChangeRequest.query.filter_by(
        attendance_id=attendance.id,
        status='pending'
    ).first()
    if existing_req:
        return jsonify({'error': 'A pending correction request already exists for this record'}), 400
        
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

    # Dismiss any active attendance notification for this record
    try:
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
    except Exception as e:
        print(f"[Notification Error] Failed to dismiss student notification: {e}")

    db.session.commit()
    
    # Safely notify the allocated teacher(s)
    try:
        from models import TeacherAllocation, Teacher, Subject
        # Find teachers allocated to this student's class and subject
        allocs = TeacherAllocation.query.filter_by(subject_id=attendance.subject_id, class_name=student.semester).all()
        for alloc in allocs:
            teacher_prof = Teacher.query.get(alloc.teacher_id)
            if teacher_prof and teacher_prof.user_id:
                from services.notification_service import NotificationService
                subj_rec = Subject.query.get(attendance.subject_id)
                NotificationService.notify_teacher_correction_request(teacher_prof.user_id, student, subj_rec, req)
    except Exception as e:
        print(f"[Notification Error] Failed to notify teacher of correction request: {e}")
        
    return jsonify({'message': 'Correction request submitted successfully for HOD/Teacher approval'}), 201


@proof_requests_bp.route('/correction-requests', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_correction_requests():
    """Retrieve all student correction requests for the teacher's subjects."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
    allocations = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
    subject_ids = [a.subject_id for a in allocations]
    if not subject_ids:
        return jsonify([]), 200
    requests = AttendanceChangeRequest.query.filter(
        AttendanceChangeRequest.subject_id.in_(subject_ids)
    ).order_by(AttendanceChangeRequest.created_at.desc()).all()
    return jsonify([r.to_dict() for r in requests]), 200


@proof_requests_bp.route('/correction-requests/<int:req_id>/review', methods=['POST'])
@token_required
@require_role('teacher')
def review_correction_request(req_id):
    """Approve or reject a student correction request with an optional teacher comment."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
    
    data = request.get_json() or {}
    action = data.get('action', '').strip().lower() # 'approve' | 'reject'
    comment = data.get('comment', '').strip()
    
    if action not in ('approve', 'reject'):
        return jsonify({'error': 'Action must be "approve" or "reject"'}), 400
        
    req = AttendanceChangeRequest.query.get(req_id)
    if not req:
        return jsonify({'error': 'Request not found'}), 404
        
    # Verify teacher owns this subject
    alloc = TeacherAllocation.query.filter_by(teacher_id=teacher.id, subject_id=req.subject_id).first()
    if not alloc:
        return jsonify({'error': 'Unauthorized to review requests for this subject'}), 403
        
    if req.status != 'pending':
        return jsonify({'error': 'Request has already been processed'}), 400
        
    try:
        req.status = 'approved' if action == 'approve' else 'rejected'
        req.reviewed_by = g.current_user.id
        req.reviewed_at = datetime.utcnow()
        req.teacher_comment = comment if comment else None
        
        if action == 'approve':
            record = req.attendance
            old_status = record.status if record else 'None'
            
            if not record:
                # If no record exists, create a new one
                record = Attendance(
                    student_id=Student.query.filter_by(usn=req.student_usn).first().usn,
                    subject_id=req.subject_id,
                    date=req.date,
                    status=req.new_status
                )
                db.session.add(record)
            else:
                record.status = req.new_status
                
            # Log to audit logs
            audit = AttendanceAuditLog(
                teacher_id=g.current_user.id,
                student_usn=req.student_usn,
                subject_id=req.subject_id,
                old_status=old_status,
                new_status=req.new_status
            )
            db.session.add(audit)
            
        # Dismiss teacher's active correction notification for this request safely
        try:
            from models import Notification
            now = datetime.utcnow()
            teacher_notifs = Notification.query.filter(
                Notification.user_id == g.current_user.id,
                db.or_(
                    Notification.proof_request_id == req.id,
                    db.and_(Notification.reference_type.in_(['CorrectionRequest', 'AttendanceChangeRequest']), Notification.reference_id == req.id)
                ),
                Notification.status.in_(['ACTIVE', 'READ'])
            ).all()
            from services.notification_service import emit_notification
            for n in teacher_notifs:
                n.is_read = True
                n.status = 'DISMISSED'
                n.action_status = 'COMPLETED'
                n.updated_at = now
                try:
                    emit_notification(g.current_user.id, n.to_dict())
                except Exception as e:
                    print(f"[Socket Error] Failed to emit read update: {e}")
        except Exception as e:
            print(f"[Notification Error] Failed to dismiss teacher notifications: {e}")

        # Notify student of decision safely
        from services.notification_service import NotificationService
        try:
            NotificationService.notify_correction_request_status(
                student_id=req.student_usn,
                request_record=req,
                action=action,
                comment=comment,
                teacher_user=g.current_user
            )
        except Exception as e:
            print(f"[Notification Error] Failed to notify student: {e}")

        # Update shortage status warning state for student safely
        try:
            student_obj = Student.query.filter_by(usn=req.student_usn).first()
            if student_obj:
                total_classes = Attendance.query.filter_by(student_id=student_obj.id, subject_id=req.subject_id).count()
                if total_classes > 0:
                    present_direct = Attendance.query.filter_by(
                        student_id=student_obj.id, subject_id=req.subject_id, status='present'
                    ).count()
                    present_approved = Attendance.query.filter_by(
                        student_id=student_obj.id, subject_id=req.subject_id,
                        status='absent', proof_status='approved'
                    ).count()
                    percentage = ((present_direct + present_approved) / total_classes) * 100
                    NotificationService.notify_shortage_alert(
                        student_id=student_obj.id,
                        subject_id=req.subject_id,
                        percentage=percentage,
                        threshold=80
                    )
        except Exception as e:
            print(f"[Notification Error] Failed to update shortage status: {e}")

        db.session.commit()
        return jsonify({'message': f'Correction request {req.status} successfully', 'request': req.to_dict()}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@proof_requests_bp.route('/change-requests', methods=['GET'])
@token_required
@require_role('admin')
def list_change_requests():
    """List all reviewed (approved/rejected) attendance change requests."""
    try:
        reqs = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.status.in_(['approved', 'rejected'])
        ).order_by(AttendanceChangeRequest.reviewed_at.desc()).all()
        return jsonify([r.to_dict() for r in reqs]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@proof_requests_bp.route('/change-requests/<int:req_id>/review', methods=['POST'])
@token_required
@require_role('admin')
def review_change_request(req_id):
    """Approve or reject a pending change request."""
    data = request.get_json()
    action = data.get('action', '').strip().lower() # 'approve' | 'reject'
    if action not in ('approve', 'reject'):
        return jsonify({'error': 'Action must be "approve" or "reject"'}), 400

    req = AttendanceChangeRequest.query.get(req_id)
    if not req:
        return jsonify({'error': 'Request not found'}), 404

    if req.status != 'pending':
        return jsonify({'error': 'Request has already been processed'}), 400

    try:
        req.status = 'approved' if action == 'approve' else 'rejected'
        req.reviewed_by = g.current_user.id
        req.reviewed_at = datetime.utcnow()

        if action == 'approve':
            record = req.attendance
            old_status = record.status if record else 'None'
            
            if not record:
                # If no record exists, create a new one
                record = Attendance(
                    student_usn=req.student_usn,
                    subject_id=req.subject_id,
                    date=req.date,
                    status=req.new_status
                )
                db.session.add(record)
            else:
                record.status = req.new_status
            
            # Log to audit logs
            audit = AttendanceAuditLog(
                teacher_id=req.requested_by,
                student_usn=req.student_usn,
                subject_id=req.subject_id,
                old_status=old_status,
                new_status=req.new_status
            )
            db.session.add(audit)

        db.session.commit()
        return jsonify({'message': f'Change request {req.status} successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500
