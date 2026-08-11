"""
Attendance Routes
Handles marking and retrieving attendance records.
"""

from flask import Blueprint, request, jsonify, g, current_app
from models import db, Student, Teacher, Attendance, Subject, Class
from routes.auth import token_required, require_role
from datetime import date, datetime
import os
import uuid
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from services import email_service
from werkzeug.utils import secure_filename

attendance_bp = Blueprint('attendance', __name__)

# Valid status values
VALID_STATUSES = ('present', 'absent')


# ═════════════════════════════════════════════════════════════════
# POST /mark-attendance  (protected — teacher only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/mark-attendance', methods=['POST'])
@token_required
@require_role('teacher')
def mark_attendance():
    user = g.current_user
    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    print(f"\n[DEBUG] Incoming request: POST /api/attendance/mark-attendance")
    print(f"[DEBUG] Current logged-in user: {user.email if user else None} (role: {user.role if user else None})")
    print(f"[DEBUG] Incoming request data: {data}")

    try:
        res = _process_mark_attendance(user, data)
        return res
    except Exception as e:
        import traceback
        traceback.print_exc()
        current_app.logger.exception(e)
        db.session.rollback()
        print(f"[DEBUG] Transaction rolled back due to exception: {e}")
        return jsonify({
            "success": False,
            "error": str(e),
            "traceback": traceback.format_exc()
        }), 500


# ═════════════════════════════════════════════════════════════════
# Legacy endpoint — kept for backward compatibility with frontend
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/mark', methods=['POST'])
@token_required
@require_role('teacher')
def mark_attendance_legacy():
    """
    Legacy endpoint: POST /api/attendance/mark
    Accepts the old format and internally calls the same logic.
    """
    user = g.current_user

    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    print(f"\n[DEBUG] Incoming legacy request: POST /api/attendance/mark")
    print(f"[DEBUG] Current logged-in user: {user.email if user else None} (role: {user.role if user else None})")
    print(f"[DEBUG] Incoming request data: {data}")

    # Map old field names → new field names
    new_data = {
        'subject_id': data.get('subject_id'),
        'start_time': data.get('start_time'),
        'end_time': data.get('end_time'),
        'class_name': data.get('class_name'),
        'date': data.get('date', date.today().isoformat()),
        'students': data.get('students') or data.get('records', [])
    }

    # Inject the remapped data back into the request context
    # and reuse the same validation logic
    try:
        res = _process_mark_attendance(user, new_data)
        return res
    except Exception as e:
        import traceback
        traceback.print_exc()
        current_app.logger.exception(e)
        db.session.rollback()
        print(f"[DEBUG] Transaction rolled back due to exception: {e}")
        return jsonify({
            "success": False,
            "error": str(e),
            "traceback": traceback.format_exc()
        }), 500


def _process_mark_attendance(user, data):
    """Shared logic used by both /mark-attendance and /mark endpoints."""
    # 6. Print request data, user
    print(f"[DEBUG] Incoming request data: {data}")
    print(f"[DEBUG] Current logged-in user: {user.email if user else None}")

    # Data extraction
    allocation_id = data.get('allocation_id')
    subject_id = data.get('subject_id') # Fallback if allocation_id not provided
    date_str = data.get('date')
    attendance_type = data.get('attendance_type', 'Regular')
    attendance_component = data.get('attendance_component')
    additional_reason = data.get('additional_reason')
    semester = data.get('semester')
    students_list = data.get('students')

    print(f"[DEBUG] Extracted fields:")
    print(f"  allocation_id: {allocation_id}")
    print(f"  subject_id: {subject_id}")
    print(f"  date_str: {date_str}")
    print(f"  attendance_type: {attendance_type}")
    print(f"  attendance_component: {attendance_component}")
    print(f"  additional_reason: {additional_reason}")
    if students_list:
        print(f"  Student IDs received: {[entry.get('student_id') for entry in students_list if entry]}")
        print(f"  Attendance values: {[{entry.get('student_id'): entry.get('status')} for entry in students_list if entry]}")
    else:
        print(f"  students_list is missing or empty")

    if not students_list or not isinstance(students_list, list):
        return jsonify({'error': 'Missing or invalid field: students'}), 400

    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date() if date_str else date.today()
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    if attendance_date > date.today():
        return jsonify({'error': 'Cannot mark attendance for a future date'}), 400

    from models import TeacherAllocation, Teacher, db
    
    # 7. Verify SELECT operations
    teacher_query = Teacher.query.filter_by(user_id=user.id)
    print(f"[DEBUG] SQL QUERY executed:\n{teacher_query}")
    teacher = teacher_query.first()
    if not teacher:
        print(f"[DEBUG] WARNING: Teacher not found for user_id={user.id}")
        return jsonify({'error': 'Only teachers can mark attendance.'}), 403
    print(f"[DEBUG] Teacher profile loaded: id={teacher.id}, subject={teacher.subject}")

    # Teacher Allocation Check
    allocation = None
    if allocation_id:
        # Get using filter_by to print the SQL query
        allocation_query = TeacherAllocation.query.filter_by(id=allocation_id)
        print(f"[DEBUG] SQL QUERY executed:\n{allocation_query}")
        allocation = allocation_query.first()
        if allocation:
            subject_id = allocation.subject_id
    elif subject_id and semester:
        allocation_query = TeacherAllocation.query.filter_by(
            teacher_id=teacher.id, subject_id=subject_id, class_name=semester
        )
        print(f"[DEBUG] SQL QUERY executed:\n{allocation_query}")
        allocation = allocation_query.first()

    if not allocation or allocation.teacher_id != teacher.id:
        print(f"[DEBUG] WARNING: Unauthorized teacher allocation. allocation={allocation.to_dict() if allocation else None}")
        return jsonify({'error': 'You are not authorized to teach this subject to this class.'}), 403

    subject_query = Subject.query.filter_by(id=subject_id)
    print(f"[DEBUG] SQL QUERY executed:\n{subject_query}")
    subject = subject_query.first()
    if not subject:
        print(f"[DEBUG] WARNING: Subject not found with id={subject_id}")
        return jsonify({'error': f'Subject with id {subject_id} not found'}), 404

    # Resolve and validate component type
    if not attendance_component:
        if subject.subject_type == 'Lab + Theory':
            attendance_component = 'Theory'
        else:
            attendance_component = subject.subject_type or 'Theory'

    if attendance_component not in ['Theory', 'Lab', 'Tutorial', 'Seminar', 'Workshop', 'Project']:
        return jsonify({'error': f'Invalid attendance component type: {attendance_component}'}), 400

    req_start_time = data.get('start_time')
    req_end_time = data.get('end_time')

    if not req_start_time or not req_end_time:
        return jsonify({'error': 'Start Time and End Time are required.'}), 400

    def parse_time(t_str):
        for fmt in ("%I:%M %p", "%H:%M"):
            try:
                return datetime.strptime(t_str, fmt).time()
            except ValueError:
                pass
        return None

    s_time_obj = parse_time(req_start_time)
    e_time_obj = parse_time(req_end_time)

    if not s_time_obj or not e_time_obj:
        return jsonify({'error': 'Invalid time format.'}), 400

    if s_time_obj >= e_time_obj:
        return jsonify({'error': 'End Time must be after Start Time.'}), 400

    start_time = req_start_time
    end_time = req_end_time

    # Overlap validation for the same teacher on the same date
    teacher_sessions_query = Attendance.query.filter_by(teacher_id=teacher.id, date=attendance_date)
    print(f"[DEBUG] SQL QUERY executed:\n{teacher_sessions_query}")
    teacher_sessions = teacher_sessions_query.all()
    
    # We only check for overlaps if it's a completely new session (not an update to this specific session)
    for s in teacher_sessions:
        if s.subject_id == subject_id and s.start_time == start_time and s.end_time == end_time:
            continue # Same session, skip overlap check
        
        if s.start_time and s.end_time:
            s_s_obj = parse_time(s.start_time)
            s_e_obj = parse_time(s.end_time)
            if s_s_obj and s_e_obj:
                # overlap condition: max(start1, start2) < min(end1, end2)
                if max(s_time_obj, s_s_obj) < min(e_time_obj, s_e_obj):
                    return jsonify({'error': f'Overlapping session found: {s.subject.name if s.subject else "Another subject"} from {s.start_time} to {s.end_time}'}), 400

    saved_records = []
    is_update = False
    
    # Check if this exact session (date, start_time, end_time, component) already has records
    existing_sample_query = Attendance.query.filter_by(
        subject_id=subject_id, date=attendance_date, start_time=start_time, end_time=end_time, attendance_component=attendance_component
    )
    print(f"[DEBUG] SQL QUERY executed:\n{existing_sample_query}")
    existing_sample = existing_sample_query.first()
    if existing_sample:
        is_update = True
        print(f"[DEBUG] Session update detected (existing attendance records found).")

    for entry in students_list:
        sid = entry.get('student_id')
        status = entry.get('status', 'absent').strip().lower()

        if sid is None or status not in VALID_STATUSES:
            print(f"[DEBUG] Skipping entry: invalid sid ({sid}) or status ({status})")
            continue

        student_query = Student.query.filter_by(usn=sid)
        print(f"[DEBUG] SQL QUERY executed:\n{student_query}")
        student = student_query.first()
        if not student:
            print(f"[DEBUG] WARNING: Student not found with USN/ID {sid}. Skipping.")
            continue

        # Check existing record for this specific student in this session
        existing_query = Attendance.query.filter_by(
            student_id=sid, 
            subject_id=subject_id, 
            date=attendance_date, 
            start_time=start_time,
            end_time=end_time,
            attendance_component=attendance_component
        )
        print(f"[DEBUG] SQL QUERY executed:\n{existing_query}")
        existing = existing_query.first()

        if existing:
            # Teacher cannot modify another teacher's attendance
            if existing.teacher_id != teacher.id and user.role != 'admin':
                print(f"[DEBUG] Skipping student {sid}: existing record belongs to teacher_id={existing.teacher_id}, current user is user_id={user.id}")
                continue

            if existing.status != status:
                # Attendance change detected
                days_diff = (date.today() - attendance_date).days
                if days_diff > 7 and user.role != 'admin':
                    return jsonify({'error': f'Attendance for {attendance_date} is frozen. Edits older than 7 days must be requested through HOD.'}), 403
                
                if user.role == 'admin':
                    from models import AttendanceAuditLog
                    audit = AttendanceAuditLog(
                        teacher_id=user.id,
                        student_usn=sid,
                        subject_id=subject_id,
                        old_status=existing.status,
                        new_status=status
                    )
                    print(f"[DEBUG] DB INSERT: Adding AttendanceAuditLog for student={sid}")
                    db.session.add(audit)
                    
                    print(f"[DEBUG] DB UPDATE: Changing status of Attendance ID={existing.id} from {existing.status} to {status}")
                    existing.status = status
                    if entry.get('proof_file'):
                        existing.proof_file = entry['proof_file']
                    existing.updated_at = datetime.utcnow()
                    saved_records.append(existing)
                    
                    try:
                        from services.notification_service import NotificationService
                        NotificationService.notify_attendance_updated(existing.student_id, existing, user)
                    except Exception as e:
                        print(f"[Notification Error] notify_attendance_updated failed: {e}")
                else:
                    from models import AttendanceChangeRequest
                    req = AttendanceChangeRequest(
                        attendance_id=existing.id,
                        requested_by=user.id,
                        student_usn=sid,
                        subject_id=subject_id,
                        date=attendance_date,
                        old_status=existing.status,
                        new_status=status,
                        status='pending',
                        reason='Attendance edit request by teacher'
                    )
                    print(f"[DEBUG] DB INSERT: Adding AttendanceChangeRequest for student={sid}")
                    db.session.add(req)
            else:
                if entry.get('proof_file'):
                    print(f"[DEBUG] DB UPDATE: Updating proof file for student={sid}")
                    existing.proof_file = entry['proof_file']
                saved_records.append(existing)
        else:
            # Initial marking
            new_att = Attendance(
                student_id=sid,
                subject_id=subject_id,
                date=attendance_date,
                status=status,
                teacher_id=user.id,  # Use the user's ID for correct User relation mapping
                start_time=start_time,
                end_time=end_time,
                attendance_type=attendance_type,
                attendance_component=attendance_component,
                additional_reason=additional_reason,
                schedule_id=allocation.id if allocation else None
            )
            print(f"[DEBUG] DB INSERT: Creating Attendance record for student={sid}, status={status}")
            db.session.add(new_att)
            saved_records.append(new_att)

    # Update total classes only for new dates
    if not is_update:
        class_entry_query = Class.query.filter_by(subject_id=subject_id)
        print(f"[DEBUG] SQL QUERY executed:\n{class_entry_query}")
        class_entry = class_entry_query.first()
        if class_entry:
            print(f"[DEBUG] DB UPDATE: Incrementing total_classes for subject_id={subject_id}")
            class_entry.total_classes += 1
        else:
            print(f"[DEBUG] DB INSERT: Creating Class entry for subject_id={subject_id} with total_classes=1")
            db.session.add(Class(subject_id=subject_id, total_classes=1))

    print(f"[DEBUG] DB FLUSH: flushing session changes...")
    db.session.flush() # Ensure all saved_records have IDs
    print(f"[DEBUG] DB FLUSH: Success. Record IDs generated.")

    from services.notification_service import NotificationService
    # Fix: use parsed time objects s_time_obj and e_time_obj instead of string start_time and end_time
    time_str = f"{s_time_obj.strftime('%I:%M %p')} - {e_time_obj.strftime('%I:%M %p')}" if (s_time_obj and e_time_obj) else None

    for r in saved_records:
        try:
            print(f"[DEBUG] Creating notification for student_id={r.student_id}")
            NotificationService.notify_attendance_marked(
                student_id=r.student_id,
                attendance_record=r,
                teacher_user=g.current_user,
                session_type=attendance_component,
                time_slot=time_str
            )
            
            # Check for shortage warning below 80%
            total_classes = Attendance.query.filter_by(student_id=r.student_id, subject_id=r.subject_id).count()
            if total_classes > 0:
                present_direct = Attendance.query.filter_by(
                    student_id=r.student_id, subject_id=r.subject_id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=r.student_id, subject_id=r.subject_id,
                    status='absent', proof_status='approved'
                ).count()
                percentage = ((present_direct + present_approved) / total_classes) * 100
                NotificationService.notify_shortage_alert(
                    student_id=r.student_id,
                    subject_id=r.subject_id,
                    percentage=percentage,
                    threshold=80
                )
        except Exception as notif_err:
            print(f"[Notification Error] Gracefully caught notification exception for student {r.student_id}: {notif_err}")

    print(f"[DEBUG] DB COMMIT: Committing transaction...")
    db.session.commit()
    print(f"[DEBUG] DB COMMIT: Success!")

    return jsonify({
        'message': 'Attendance marked successfully',
        'records': [r.to_dict() for r in saved_records]
    }), 201


# ═════════════════════════════════════════════════════════════════
# GET /subject/<id>  — View attendance by subject
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/subject/<int:subject_id>', methods=['GET'])
def get_attendance_by_subject(subject_id):
    """Get all attendance records for a subject, optionally filtered by date."""
    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    query = Attendance.query.filter_by(subject_id=subject_id)

    # Optional component filter
    attendance_component = request.args.get('attendance_component')
    if attendance_component:
        query = query.filter_by(attendance_component=attendance_component)

    # Optional date range filter
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')

    if start_date_str:
        try:
            start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
            query = query.filter(Attendance.date >= start_date)
        except ValueError:
            pass

    if end_date_str:
        try:
            end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
            query = query.filter(Attendance.date <= end_date)
        except ValueError:
            pass

    # Legacy support if just "date" is passed
    date_str = request.args.get('date')
    if date_str and not start_date_str and not end_date_str:
        try:
            filter_date = datetime.strptime(date_str, '%Y-%m-%d').date()
            query = query.filter_by(date=filter_date)
        except ValueError:
            pass

    records = query.order_by(Attendance.date.desc()).all()

    return jsonify({
        'subject': subject.to_dict(),
        'attendance': [r.to_dict() for r in records]
    }), 200


# ═════════════════════════════════════════════════════════════════
# GET /today  — View today's attendance
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/today', methods=['GET'])
def get_today_attendance():
    """Get all attendance records for today."""
    today = date.today()
    records = Attendance.query.filter_by(date=today).all()
    return jsonify({
        'date': today.isoformat(),
        'records': [r.to_dict() for r in records]
    }), 200


# ═════════════════════════════════════════════════════════════════
# GET /attendance-percentage/<student_id>/<subject_id>
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/attendance-percentage/<string:student_id>/<int:subject_id>', methods=['GET'])
def get_attendance_percentage(student_id, subject_id):
    """
    Calculate the attendance percentage for a specific student in a specific subject.
    Returns a warning if the percentage is below 80%.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    # Get total classes conducted for this subject
    class_entry = Class.query.filter_by(subject_id=subject_id).first()
    total_classes = class_entry.total_classes if class_entry else 0

    # Get total classes attended by the student for this subject
    # Count genuinely present + approved absences as effective present
    attended_direct = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='present'
    ).count()
    attended_approved = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='absent',
        proof_status='approved'
    ).count()
    attended_classes = attended_direct + attended_approved

    # Calculate percentage
    if total_classes == 0:
        percentage = 0.0
    else:
        percentage = round((attended_classes / total_classes) * 100, 2)

    response = {
        'student_id': student_id,
        'subject_id': subject_id,
        'total_classes': total_classes,
        'attended_classes': attended_classes,
        'percentage': percentage
    }

    if percentage < 80.0:
        response['warning'] = 'Attendance is below 80%'

    return jsonify(response), 200


# ═════════════════════════════════════════════════════════════════
# GET /absent-days/<student_id>/<subject_id>
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/absent-days/<string:student_id>/<int:subject_id>', methods=['GET'])
def get_absent_days(student_id, subject_id):
    """
    Get a list of dates where a student was absent for a specific subject.
    Dates are sorted from most recent to oldest.
    Both teachers and students can access this.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    # Query for absent records, sorted by date descending (most recent first)
    absent_records = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='absent'
    ).order_by(Attendance.date.desc()).all()

    # Extract just the dates
    absent_dates = [record.date.isoformat() for record in absent_records]

    return jsonify({
        'student_id': student_id,
        'subject_id': subject_id,
        'absent_count': len(absent_dates),
        'absent_dates': absent_dates
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /upload-proof (Student only)
# ═════════════════════════════════════════════════════════════════

ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'pdf'}

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

@attendance_bp.route('/upload-proof', methods=['POST'])
@token_required
@require_role('student')
def upload_proof():
    """
    Upload a medical certificate or proof for an absent day.
    """
    user = g.current_user

    if 'file' not in request.files:
        return jsonify({'error': 'No file part in the request'}), 400
        
    file = request.files.get('file')
    if not file or file.filename == '':
        return jsonify({'error': 'No file uploaded'}), 400

    subject_id = request.form.get('subject_id')
    date_str = request.form.get('date')
    attendance_id = request.form.get('attendance_id')

    if not subject_id or not date_str:
        return jsonify({'error': 'Missing subject_id or date in form data'}), 400

    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'error': 'Invalid date format'}), 400

    if not allowed_file(file.filename):
        return jsonify({'error': 'Only JPG, PNG images or PDF files are allowed'}), 400
        
    # File size validation (Max 10MB)
    file_content = file.read()
    file_size = len(file_content)
    file.seek(0) # Reset file pointer after reading

    if file_size > 10 * 1024 * 1024:
        return jsonify({'error': 'File size must be less than 10MB'}), 400

    student = user.student_profile
    
    # Check if attendance record exists
    if attendance_id:
        record = Attendance.query.filter_by(
            id=attendance_id,
            student_id=student.id
        ).first()
    else:
        record = Attendance.query.filter_by(
            student_id=student.id,
            subject_id=subject_id,
            date=attendance_date
        ).first()

    if not record:
        # If no record exists, create one as absent by default
        record = Attendance(
            student_id=student.id,
            subject_id=subject_id,
            date=attendance_date,
            status='absent'
        )
        db.session.add(record)

    # Prevent overwriting an already approved "present" attendance
    if record.status == 'present':
        return jsonify({'error': 'Cannot upload proof for a day you are marked present'}), 400
        
    # Prevent duplicate uploads if currently pending
    if record.proof_status == 'pending' or record.proof_status == 'Pending':
        return jsonify({'error': 'A proof has already been submitted and is pending review'}), 400

    secure_name = secure_filename(file.filename)
    unique_name = str(uuid.uuid4()) + "_" + secure_name
    
    filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], unique_name)
    file.save(filepath)
    os.chmod(filepath, 0o644)  # Secure read permissions for static serving

    record.proof_file = f"/uploads/{unique_name}"
    record.proof_status = 'pending'
    record.proof_uploaded_at = datetime.utcnow()

    from models import Notification, Subject
    
    # 1. Dismiss any existing 'proof_required' or similar notifications for this student
    try:
        now = datetime.utcnow()
        existing_notifs = Notification.query.filter(
            Notification.user_id == student.user_id,
            db.or_(
                Notification.attendance_id == record.id,
                db.and_(Notification.reference_type == 'Attendance', Notification.reference_id == record.id)
            ),
            Notification.status.in_(['ACTIVE', 'READ'])
        ).all()
        for n in existing_notifs:
            n.status = 'DISMISSED'
            n.action_status = 'COMPLETED'
            n.is_read = True
            n.updated_at = now
    except Exception as e:
        print(f"[Notification Error] Failed to dismiss old notifications: {e}")

    # 2. Trigger teacher notification
    from services.notification_service import NotificationService
    try:
        NotificationService.notify_proof_submitted(student.usn, record)
    except Exception as e:
        print(f"[Notification Error] Failed to notify teacher of submission: {e}")

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': 'Database error while saving proof'}), 500

    print("=== UPLOAD DEBUG ===")
    print("Attendance ID:", record.id)
    print("Teacher ID:", record.teacher_id)
    print("Student ID:", record.student_id)
    print("Proof Status:", record.proof_status)
    print("Proof File:", record.proof_file)
    print("====================")

    return jsonify({
        'message': 'Proof uploaded successfully',
        'proof_file': record.proof_file,
        'proof_status': record.proof_status
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /update-attendance (Teacher only)
# ═════════════════════════════════════════════════════════════════

VALID_ACTIONS = ('approved', 'rejected')

@attendance_bp.route('/update-attendance', methods=['POST'])
@token_required
@require_role('teacher')
def update_attendance():
    """
    Teacher can approve or reject a student's proof.

    Request JSON:
        {"attendance_id": 1, "action": "approved"}
        or
        {"attendance_id": 1, "action": "rejected"}

    On "approved":
        - status → "present"
        - proof_status → "approved"

    On "rejected":
        - status stays "absent"
        - proof_status → "rejected"
    """

    data = request.get_json()
    attendance_id = data.get('attendance_id')
    action = data.get('action', '').strip().lower()

    if not attendance_id:
        return jsonify({'error': 'Missing attendance_id'}), 400

    if action not in VALID_ACTIONS:
        return jsonify({'error': 'Invalid action. Must be "approved" or "rejected"'}), 400

    record = Attendance.query.get(attendance_id)
    if not record:
        return jsonify({'error': 'Attendance record not found'}), 404
        
    if record.proof_status == action:
        return jsonify({'error': f'This proof has already been {action}.'}), 400

    if action == 'approved':
        record.status = 'present'
        record.proof_status = 'approved'
        record.approved_at = datetime.utcnow()
        record.approved_by = g.current_user.id
        record.student_notif_seen = False
        # Clear rejection fields just in case it was rejected before
        record.rejection_comment = None
        record.rejected_by = None
        record.rejected_at = None
        message = 'Proof approved — record marked as present'
    else:
        reason = data.get('reason', '').strip()
        if not reason:
            return jsonify({'error': 'Reason for rejection is required'}), 400
            
        record.status = 'absent'
        record.proof_status = 'rejected'
        record.rejection_comment = reason
        record.rejected_by = g.current_user.id
        record.rejected_at = datetime.utcnow()
        record.student_notif_seen = False
        message = 'Proof rejected — attendance remains absent'

    from models import Notification
    
    # Dismiss teacher's proof_review or similar active notifications safely
    try:
        now = datetime.utcnow()
        teacher_notifs = Notification.query.filter(
            db.or_(
                Notification.attendance_id == record.id,
                db.and_(Notification.reference_type.in_(['Attendance', 'attendance', 'proof', 'proof_review', 'Proof']), Notification.reference_id == record.id),
                db.and_(Notification.type.in_(['PROOF_SUBMITTED', 'proof_review', 'proof']), Notification.reference_id == record.id)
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
                emit_notification(n.user_id, n.to_dict())
            except Exception as e:
                print(f"[Socket Error] Failed to emit read update: {e}")
    except Exception as e:
        print(f"[Notification Error] Failed to dismiss teacher notifications: {e}")

    # Create rich notification for student using NotificationService safely
    from services.notification_service import NotificationService
    try:
        if action == 'approved':
            NotificationService.notify_proof_approved(record.student_id, record, g.current_user)
        elif action == 'rejected':
            NotificationService.notify_proof_rejected(record.student_id, record, reason, g.current_user)
    except Exception as e:
        print(f"[Notification Error] Failed to notify student: {e}")

    # Recalculate student shortage status to auto-resolve warnings if attendance rises >= 80%
    try:
        total_classes = Attendance.query.filter_by(student_id=record.student_id, subject_id=record.subject_id).count()
        if total_classes > 0:
            present_direct = Attendance.query.filter_by(
                student_id=record.student_id, subject_id=record.subject_id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=record.student_id, subject_id=record.subject_id,
                status='absent', proof_status='approved'
            ).count()
            percentage = ((present_direct + present_approved) / total_classes) * 100
            NotificationService.notify_shortage_alert(
                student_id=record.student_id,
                subject_id=record.subject_id,
                percentage=percentage,
                threshold=80
            )
    except Exception as e:
        print(f"[Notification Error] Failed to update shortage status: {e}")

    db.session.commit()

    # ── Trigger proof decision email to student ──────────────────
    try:
        student = Student.query.get(record.student_id)
        subject = Subject.query.get(record.subject_id)
        if student and subject:
            remarks = record.rejection_comment if action == 'rejected' else None
            email_service.send_proof_decision(
                student=student,
                subject_name=subject.name,
                absence_date=record.date,
                status=action,
                remarks=remarks
            )
    except Exception as email_err:
        print(f"[Email] Non-fatal: could not send proof decision email: {email_err}")


    return jsonify({
        'message': message,
        'record': record.to_dict()
    }), 200

# ═════════════════════════════════════════════════════════════════
# GET /<int:attendance_id>  (protected — authenticated only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/<int:attendance_id>', methods=['GET'])
@token_required
def get_attendance_by_id(attendance_id):
    """Get a single attendance record by ID."""
    record = Attendance.query.get_or_404(attendance_id)
    # Check permissions: Students can view their own proofs, teachers and admins can view any.
    if g.current_user.role == 'student':
        student = Student.query.filter_by(user_id=g.current_user.id).first()
        if not student or student.usn != record.student_usn:
            return jsonify({'error': 'Unauthorized'}), 403
    return jsonify(record.to_dict()), 200

# ═════════════════════════════════════════════════════════════════

# GET /global-stats  (protected — teacher/admin only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/global-stats', methods=['GET'])
@token_required
def get_global_stats():
    """
    Get top-level analytics for the dashboard:
    Total Students, Present Today, Absent Today, Average Attendance, Highest %, Lowest %
    """
    user = g.current_user
    if user.role not in ['teacher', 'admin']:
        return jsonify({'error': 'Unauthorized'}), 403

    total_students = Student.query.count()
    
    today = date.today()
    present_today = Attendance.query.filter_by(date=today, status='present').count()
    absent_today = Attendance.query.filter_by(date=today, status='absent').count()
    
    # Calculate percentages per student to find average, highest, and lowest
    students = Student.query.all()
    percentages = []
    
    for student in students:
        records = Attendance.query.filter_by(student_id=student.id).all()
        if not records:
            continue
        total = len(records)
        present = sum(1 for r in records if r.status == 'present')
        percentages.append(round((present / total) * 100))
        
    avg_attendance = round(sum(percentages) / len(percentages)) if percentages else 0
    highest_attendance = max(percentages) if percentages else 0
    lowest_attendance = min(percentages) if percentages else 0

    # ── Weekly Absentees (Last 7 Days) ──────────────────────────
    from datetime import timedelta
    weekly_dates = []
    weekly_counts = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        date_str = d.strftime('%d %b')
        count = Attendance.query.filter_by(date=d, status='absent').count()
        weekly_dates.append(date_str)
        weekly_counts.append(count)

    # ── Monthly Absentees (Last 6 Months) ───────────────────────
    import calendar
    monthly_labels = []
    monthly_counts = []
    current_year = today.year
    current_month = today.month
    
    for i in range(5, -1, -1):
        m = current_month - i
        y = current_year
        if m <= 0:
            m += 12
            y -= 1
        
        d_temp = date(y, m, 1)
        month_label = d_temp.strftime('%b')
        
        _, last_day = calendar.monthrange(y, m)
        start_d = date(y, m, 1)
        end_d = date(y, m, last_day)
        
        count = Attendance.query.filter(
            Attendance.date >= start_d,
            Attendance.date <= end_d,
            Attendance.status == 'absent'
        ).count()
        
        monthly_labels.append(month_label)
        monthly_counts.append(count)

    return jsonify({
        'total_students': total_students,
        'present_today': present_today,
        'absent_today': absent_today,
        'average_attendance': avg_attendance,
        'highest_attendance': highest_attendance,
        'lowest_attendance': lowest_attendance,
        'weekly_absentees': {
            'labels': weekly_dates,
            'data': weekly_counts
        },
        'monthly_absentees': {
            'labels': monthly_labels,
            'data': monthly_counts
        }
    }), 200
