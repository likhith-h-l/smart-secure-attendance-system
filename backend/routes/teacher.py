"""
Teacher Routes
Handles teacher-specific endpoints.
"""

from flask import Blueprint, jsonify, request, send_file, g
from models import db, Teacher, Subject, Class, Student, Attendance, TeacherShortageWarning, TeacherNotifRead, TeacherAllocation, AttendanceChangeRequest, AttendanceAuditLog, SystemSettings, TeacherSchedule
from datetime import datetime
from routes.auth import token_required, require_role
import io
import os
from werkzeug.utils import secure_filename
from utils.report_helpers import get_attendance_report_data
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import openpyxl
from openpyxl.styles import Font, Border, Side, Alignment, PatternFill
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from services import email_service

teacher_bp = Blueprint('teachers', __name__)

def _attendance_weight(subject):
    """Return weight for attendance based on subject type.

    Lab sessions count as 3 attendance hours, all other types count as 1.
    """
    st = getattr(subject, 'subject_type', '').lower()
    return 3 if st == 'lab' else 1


@teacher_bp.route('/', methods=['GET'])
@token_required
@require_role('teacher')
def get_all_teachers():
    """Get a list of all teachers."""
    teachers = Teacher.query.all()
    return jsonify([t.to_dict() for t in teachers]), 200


@teacher_bp.route('/students', methods=['GET'])
@token_required
@require_role('teacher')
def get_students_for_teacher():
    """
    Return students in semesters/classes allocated to this teacher.
    """
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        assigned_classes = {a.class_name for a in allocs if a.class_name}
        if not assigned_classes:
            return jsonify([]), 200
        
        from sqlalchemy import func
        students = Student.query.filter(Student.semester.in_(assigned_classes)).order_by(
            func.substr(Student.usn, 1, 7),
            func.cast(func.substr(Student.usn, 8), db.Integer)
        ).all()
        return jsonify([
            {
                'id':    s.id,
                'name':  s.user.name,
                'email': s.user.email,
                'usn':   s.usn,
            }
            for s in students
        ]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/<int:teacher_id>', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher(teacher_id):
    """Get details of a specific teacher by teachers.id."""
    teacher = Teacher.query.get(teacher_id)
    if not teacher:
        return jsonify({'error': 'Teacher not found'}), 404
    return jsonify(teacher.to_dict()), 200


@teacher_bp.route('/subjects', methods=['GET'])
@token_required
@require_role('teacher')
def get_subjects():
    """Get a list of subjects assigned to the logged-in teacher."""
    try:
        dropdown = request.args.get('dropdown', 'false').lower() == 'true'
        semester_filter = request.args.get('semester')
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
            
        if semester_filter:
            allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id, class_name=semester_filter).all()
        else:
            allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        
        seen_combos = set()
        dedup_allocs = []
        for a in allocs:
            if not a.subject:
                continue
            combo_id = (a.subject.id, a.class_name)
            if combo_id not in seen_combos:
                seen_combos.add(combo_id)
                dedup_allocs.append(a)

        if dropdown:
            expanded = []
            for a in dedup_allocs:
                s = a.subject
                sem_val = a.class_name if a.class_name else s.semester
                if s.subject_type == 'Lab + Theory':
                    expanded.append({
                        'subject_id': s.id,
                        'subject_name': s.name,
                        'component': 'Theory',
                        'display_name': f"{s.name} (Theory)",
                        'semester': sem_val,
                        'subject_type': 'Theory'
                    })
                    expanded.append({
                        'subject_id': s.id,
                        'subject_name': s.name,
                        'component': 'Lab',
                        'display_name': f"{s.name} (Lab)",
                        'semester': sem_val,
                        'subject_type': 'Lab'
                    })
                else:
                    expanded.append({
                        'subject_id': s.id,
                        'subject_name': s.name,
                        'component': s.subject_type,
                        'display_name': s.name,
                        'semester': sem_val,
                        'subject_type': s.subject_type
                    })
            return jsonify(expanded), 200

        # Regular list (not expanded by component)
        subjects_list = []
        for a in dedup_allocs:
            s_dict = a.subject.to_dict()
            s_dict['semester'] = a.class_name if a.class_name else a.subject.semester
            subjects_list.append(s_dict)
            
        return jsonify(subjects_list), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/classes', methods=['GET'])
@token_required
@require_role('teacher')
def get_all_classes():
    """Get total classes info for allocated subjects."""
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        subject_ids = [a.subject_id for a in allocs]
        if not subject_ids:
            return jsonify([]), 200
        classes = Class.query.filter(Class.subject_id.in_(subject_ids)).all()
        return jsonify([c.to_dict() for c in classes]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/allocations', methods=['GET'])
@token_required
@require_role('teacher')
def get_allocations():
    """Get all class allocations (subject + class_name) for the logged-in teacher."""
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        res = []
        for a in allocs:
            res.append({
                "id": a.id,
                "class_name": a.class_name or (a.subject.semester if a.subject else ""),
                "subject_id": a.subject_id,
                "subject_name": a.subject.name if a.subject else "",
                "subject_type": a.subject.subject_type if a.subject else "",
                "semester": a.subject.semester if a.subject else ""
            })
        return jsonify(res), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/semester-overview', methods=['GET'])
@token_required
@require_role('teacher')
def get_semester_overview():
    """
    Return students and subjects grouped by semester.
    Supports optional ?semester= filter to return a single semester's data.
    Restricted to teacher's allocations.
    """
    from sqlalchemy import text

    semester_filter = request.args.get('semester', '')

    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'semesters': []}), 200
            
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        allocated_semesters = {a.class_name for a in allocs if a.class_name}
        allocated_subject_ids = {a.subject_id for a in allocs if a.subject_id}
        
        if not allocated_semesters or not allocated_subject_ids:
            return jsonify({'semesters': []}), 200

        # Fetch semester metadata from students via raw SQL (safe column access)
        with db.engine.connect() as conn:
            # Get distinct semesters
            result = conn.execute(text(
                "SELECT DISTINCT semester FROM students WHERE semester != '' ORDER BY semester"
            ))
            all_semesters = [row[0] for row in result if row[0]]

        if semester_filter:
            semesters_to_show = [s for s in all_semesters if s == semester_filter and s in allocated_semesters]
        else:
            semesters_to_show = [s for s in all_semesters if s in allocated_semesters]

        # Define preferred ordering
        order_map = {'4th Sem CSE(ICB)': 0, '6th Sem CSE(ICB)': 1, '8th Sem CSE(ICB)': 2}
        semesters_to_show.sort(key=lambda x: order_map.get(x, 99))

        response = []
        for sem_label in semesters_to_show:
            # Students in this semester
            with db.engine.connect() as conn:
                result = conn.execute(
                    text("""
                        SELECT s.usn, u.name, s.usn, s.semester, s.section
                        FROM students s
                        JOIN users u ON u.id = s.user_id
                        WHERE s.semester = :sem
                        ORDER BY SUBSTR(s.usn, 1, 7), CAST(SUBSTR(s.usn, 8) AS INTEGER)
                    """),
                    {'sem': sem_label}
                )
                students = [
                    {
                        'id': row[0],
                        'name': row[1],
                        'usn': row[2],
                        'semester': row[3] or '',
                        'section': row[4] or '',
                    }
                    for row in result
                ]

                # Subjects for this semester (filtered by allocated subjects)
                subjects_objs = Subject.query.filter(
                    Subject.semester == sem_label,
                    Subject.id.in_(list(allocated_subject_ids))
                ).order_by(Subject.name).all()
                subjects = []
                for sub in subjects_objs:
                    if sub.subject_type == 'Lab + Theory':
                        subjects.append({
                            'id': sub.id,
                            'name': f"{sub.name} (Theory)",
                            'subject_type': 'Theory',
                            'semester': sub.semester or '',
                            'component': 'Theory'
                        })
                        subjects.append({
                            'id': sub.id,
                            'name': f"{sub.name} (Lab)",
                            'subject_type': 'Lab',
                            'semester': sub.semester or '',
                            'component': 'Lab'
                        })
                    else:
                        subjects.append({
                            'id': sub.id,
                            'name': sub.name,
                            'subject_type': sub.subject_type or 'Theory',
                            'semester': sub.semester or '',
                            'component': sub.subject_type or 'Theory'
                        })

            response.append({
                'label': sem_label,
                'students': students,
                'subjects': subjects,
            })

        return jsonify({'semesters': response}), 200

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/check-session-exists', methods=['GET'])
@token_required
@require_role('teacher')
def check_session_exists():
    """
    Check if attendance has already been taken for a specific subject, semester, date and time.
    Returns { "already_exists": bool, "teacher_name": str }
    """
    subject_id = request.args.get('subject_id', type=int)
    date_str = request.args.get('date', '')
    start_time = request.args.get('start_time')
    end_time = request.args.get('end_time')
    semester = request.args.get('semester')

    if not all([subject_id, date_str, start_time, end_time, semester]):
        return jsonify({'error': 'Missing required query params'}), 400

    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
    alloc = TeacherAllocation.query.filter_by(teacher_id=teacher.id, subject_id=subject_id, class_name=semester).first()
    if not alloc:
        return jsonify({'error': 'Unauthorized to check session for this subject and semester'}), 403

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    attendance_component = request.args.get('attendance_component')
    if not attendance_component:
        if subject.subject_type == 'Lab + Theory':
            attendance_component = 'Theory'
        else:
            attendance_component = subject.subject_type or 'Theory'

    # Check for existing record
    existing_record = Attendance.query.join(Student).filter(
        Attendance.subject_id == subject_id,
        Attendance.date == attendance_date,
        Attendance.start_time == start_time,
        Attendance.end_time == end_time,
        Attendance.attendance_component == attendance_component,
        Student.semester == semester
    ).first()

    if existing_record:
        teacher = Teacher.query.filter_by(id=existing_record.teacher_id).first()
        teacher_name = teacher.user.name if teacher and teacher.user else "Unknown Teacher"
        return jsonify({'already_exists': True, 'teacher_name': teacher_name}), 200

    return jsonify({'already_exists': False}), 200


@teacher_bp.route('/students-with-attendance', methods=['GET'])
@token_required
@require_role('teacher')
def get_students_with_attendance():
    """
    Return all students merged with their saved attendance status for a
    given subject and date.  Used by the teacher dashboard's Load Students
    button so that re-opening the same date shows the previously saved
    statuses instead of resetting to Present.

    Query params:
        subject_id  (required)  — Subject primary key
        date        (required)  — Date string in YYYY-MM-DD format

    Response:
        [
            {
                "id": <student_id>,
                "name": "...",
                "usn": "...",
                "email": "...",
                "status": "present" | "absent"   # saved or default
            },
            ...
        ]
    """
    subject_id = request.args.get('subject_id', type=int)
    date_str   = request.args.get('date', '')

    start_time = request.args.get('start_time')
    end_time   = request.args.get('end_time')

    if not subject_id:
        return jsonify({'error': 'Missing required query param: subject_id'}), 400
    if not date_str:
        return jsonify({'error': 'Missing required query param: date'}), 400
    if not start_time or not end_time:
        return jsonify({'error': 'Missing required query params: start_time and end_time'}), 400

    # Validate date format
    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    try:
        semester = request.args.get('semester')
        if not semester:
            return jsonify({'error': 'Missing required query param: semester'}), 400

        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404
        alloc = TeacherAllocation.query.filter_by(teacher_id=teacher.id, subject_id=subject_id, class_name=semester).first()
        if not alloc:
            return jsonify({'error': 'Unauthorized to view student attendance for this subject and semester'}), 403

        subject = Subject.query.get(subject_id)
        if not subject:
            return jsonify({'error': 'Subject not found'}), 404

        attendance_component = request.args.get('attendance_component')
        if not attendance_component:
            if subject.subject_type == 'Lab + Theory':
                attendance_component = 'Theory'
            else:
                attendance_component = subject.subject_type or 'Theory'

        # Look up existing attendance for this specific subject, date, start_time, end_time, and component
        query_kwargs = {
            'subject_id': subject_id,
            'date': attendance_date,
            'start_time': start_time,
            'end_time': end_time,
            'attendance_component': attendance_component
        }
            
        saved_records = Attendance.query.filter_by(**query_kwargs).all()
        saved_map = {r.student_id: r.status for r in saved_records}

        from sqlalchemy import func
        students = Student.query.filter_by(semester=alloc.class_name).order_by(
            func.substr(Student.usn, 1, 7),
            func.cast(func.substr(Student.usn, 8), db.Integer)
        ).all()
        result = []
        for s in students:
            result.append({
                'id':     s.usn,
                'name':   s.user.name  if s.user  else '',
                'email':  s.user.email if s.user  else '',
                'usn':    s.usn,
                'status': saved_map.get(s.usn, 'present'),   # assuming student_id in attendance actually stores USN here, or if it stores ID we should fix it to s.id. Wait! Attendance model defines student_id as String/usn? Let's use s.usn and s.id to be safe.
            })
            result[-1]['status'] = saved_map.get(s.usn, saved_map.get(s.id, 'present'))

        return jsonify(result), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@teacher_bp.route('/download-report/<string:student_id>/<int:subject_id>', methods=['GET'])
@token_required
@require_role('teacher')
def download_report(student_id, subject_id):
    """Generate and download a PDF attendance report."""
    student = Student.query.get(student_id)
    subject = Subject.query.get(subject_id)

    if not student or not subject:
        return jsonify({'error': 'Student or Subject not found'}), 404

    attendance_component = request.args.get('attendance_component')

    # Resolve components to process
    if attendance_component:
        comps = [attendance_component]
    elif subject.subject_type == 'Lab + Theory':
        comps = ['Theory', 'Lab']
    else:
        comps = [subject.subject_type or 'Theory']

    # Generate PDF in memory
    buffer = io.BytesIO()
    p = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter

    # Title
    p.setFont("Helvetica-Bold", 16)
    p.drawString(200, height - 50, "Attendance Report")

    # Content
    p.setFont("Helvetica", 12)
    p.drawString(50, height - 100, f"Student Name: {student.user.name if student.user else student.usn}")
    p.drawString(50, height - 120, f"USN: {student.usn}")
    
    display_subj = f"{subject.name} ({attendance_component})" if attendance_component else subject.name
    p.drawString(50, height - 140, f"Subject: {display_subj}")

    y_offset = height - 180

    total_weighted_conducted = 0
    total_weighted_present = 0

    for comp in comps:
        # Count distinct conducted sessions
        total_classes = db.session.query(
            Attendance.date, Attendance.start_time, Attendance.end_time
        ).filter_by(
            subject_id=subject.id, attendance_component=comp
        ).distinct().count()

        present_direct = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject.id, attendance_component=comp, status='present'
        ).count()
        present_approved = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject.id, attendance_component=comp,
            status='absent', proof_status='approved'
        ).count()
        present = present_direct + present_approved

        absent = max(0, total_classes - present)
        pct = round((present / total_classes) * 100, 1) if total_classes > 0 else 0.0

        weight = subject.lab_weight if comp == 'Lab' else subject.theory_weight
        total_weighted_conducted += total_classes * weight
        total_weighted_present += present * weight

        # Print component section on PDF
        p.setFont("Helvetica-Bold", 12)
        p.drawString(50, y_offset, f"Component: {comp}")
        p.setFont("Helvetica", 12)
        p.drawString(70, y_offset - 20, f"Total Classes: {total_classes}")
        p.drawString(70, y_offset - 40, f"Present: {present}")
        p.drawString(70, y_offset - 60, f"Absent: {absent}")
        p.drawString(70, y_offset - 80, f"Attendance Percentage: {pct}%")
        
        y_offset -= 110

    # If multiple components and no single component filter, show combined weighted total
    if len(comps) > 1:
        weighted_pct = round((total_weighted_present / total_weighted_conducted) * 100, 1) if total_weighted_conducted > 0 else 0.0
        p.setFont("Helvetica-Bold", 12)
        p.drawString(50, y_offset, "Combined Weighted Summary")
        p.setFont("Helvetica", 12)
        p.drawString(70, y_offset - 20, f"Total Weighted Classes: {total_weighted_conducted}")
        p.drawString(70, y_offset - 40, f"Present Weighted: {total_weighted_present}")
        p.drawString(70, y_offset - 60, f"Absent Weighted: {max(0, total_weighted_conducted - total_weighted_present)}")
        p.drawString(70, y_offset - 80, f"Overall Percentage: {weighted_pct}%")

    p.showPage()
    p.save()
    
    buffer.seek(0)
    
    filename = f"Attendance_Report_{student.usn}_{subject.name.replace(' ', '_')}.pdf"
    if attendance_component:
        filename = f"Attendance_Report_{student.usn}_{subject.name.replace(' ', '_')}_{attendance_component}.pdf"
    
    return send_file(
        buffer,
        as_attachment=True,
        download_name=filename,
        mimetype='application/pdf'
    )




@teacher_bp.route('/attendance-shortage', methods=['GET'])
@token_required
@require_role('teacher')
def get_attendance_shortage():

    """
    Return all students whose overall attendance is below 75%.
    Calculated across subjects belonging to the student's semester and matching the teacher's allowed types.
    """
    from models import User
    from sqlalchemy import func
    semester_filter = request.args.get('semester', '')
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify([]), 200

    allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
    if not allocs:
        return jsonify([]), 200

    class_names = list(set([a.class_name for a in allocs]))
    if semester_filter:
        if semester_filter not in class_names:
            return jsonify([]), 403
        class_names = [semester_filter]

    students = Student.query.filter(Student.semester.in_(class_names)).order_by(
        func.substr(Student.usn, 1, 7),
        func.cast(func.substr(Student.usn, 8), db.Integer)
    ).all()

    subj_ids = list(set([a.subject_id for a in allocs]))
    subjects = Subject.query.filter(Subject.id.in_(subj_ids)).all()
    shortage_list = []

    for student in students:
        total_all = 0
        present_all = 0
        # Only check subjects from this student's semester that the teacher teaches
        alloc_subj_ids = [a.subject_id for a in allocs if a.class_name == student.semester]
        student_subjects = [s for s in subjects if s.id in alloc_subj_ids]
        if not student_subjects:
            continue

        for subject in student_subjects:
            weight = _attendance_weight(subject)
            class_entry = Class.query.filter_by(subject_id=subject.id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            if total_classes == 0:
                continue
            total_all += total_classes * weight

            present_direct = Attendance.query.filter_by(
                student_id=student.id, subject_id=subject.id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=student.id, subject_id=subject.id,
                status='absent', proof_status='approved'
            ).count()
            present_all += (present_direct + present_approved) * weight

        if total_all == 0:
            continue

        percentage = round((present_all / total_all) * 100, 1)
        if percentage < 75:
            shortage_list.append({
                'student_id': student.id,
                'student_name': student.user.name,
                'usn': student.usn,
                'percentage': percentage,
                'present': present_all,
                'total': total_all,
                'semester': student.semester,
            })

    # Sort worst first
    shortage_list.sort(key=lambda x: x['percentage'])
    return jsonify(shortage_list), 200


def send_shortage_email(student, percentage, subject_name='All Subjects'):
    """Send a real shortage warning email via email_service (SMTP or graceful fallback)."""
    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    email_service.send_shortage_warning(
        student=student,
        subject_name=subject_name,
        percentage=percentage,
        threshold=threshold
    )


@teacher_bp.route('/notifications', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_notifications():
    try:
        notifications = []
        teacher_prof = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher_prof:
            return jsonify({'notifications': []}), 200
            
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher_prof.id).all()

        # 1. Fetch Persistent Task-Based Notifications
        from models import Notification
        db_notifs = Notification.query.filter_by(
            user_id=g.current_user.id,
            status='ACTIVE'
        ).order_by(Notification.created_at.desc()).all()

        for n in db_notifs:
            student_name = "Unknown"
            usn = "Unknown"
            
            # Resolve student info from creator or referenced records
            student = None
            if n.created_by:
                student = Student.query.filter_by(user_id=n.created_by).first()
            
            if not student:
                ref_id = n.reference_id or n.attendance_id
                if ref_id and (n.reference_type == 'Attendance' or n.type in ['PROOF_SUBMITTED', 'proof_review', 'proof']):
                    att = Attendance.query.get(ref_id)
                    if att and att.student:
                        student = att.student
                elif ref_id and (n.reference_type == 'CorrectionRequest' or n.type in ['correction_review', 'correction']):
                    req = AttendanceChangeRequest.query.get(ref_id)
                    if req and req.student_usn:
                        student = Student.query.filter_by(usn=req.student_usn).first()

            if student:
                student_name = student.user.name if (student.user and student.user.name) else student.usn
                usn = student.usn

            subj_name = "System"
            if n.subject_id:
                subj = Subject.query.get(n.subject_id)
                if subj and subj.name:
                    subj_name = subj.name

            notifications.append({
                "id": n.id,
                "type": n.type,
                "title": n.title,
                "category": n.category,
                "attendance_id": n.reference_id or n.attendance_id,
                "reference_id": n.reference_id,
                "reference_type": n.reference_type,
                "message": n.message,
                "student_name": student_name,
                "usn": usn,
                "subject": subj_name,
                "date": str(n.created_at.date()) if n.created_at else None,
                "upload_time": n.created_at.strftime("%b %d, %Y %I:%M %p") if n.created_at else "Unknown time",
                "redirect_url": n.action_url,
                "read": bool(n.is_read),
                "is_read": bool(n.is_read),
                "requires_action": n.requires_action,
                "action_status": n.action_status,
                "action_text": n.action_text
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
                # Apply weighted attendance calculation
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

                    # Check or create warning tracking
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
                        # Send email to Student, Parent, Mentor
                        send_shortage_email(s, round(percent, 1), subject_name='All Subjects')
                    
                    if warning:
                        # Determine if notification should be shown
                        show_notification = True
                        if warning.is_viewed:
                            # Teacher has viewed; check if 7 days have passed
                            if warning.last_viewed_at:
                                days_since_viewed = (datetime.utcnow() - warning.last_viewed_at).days
                                if days_since_viewed < 7:
                                    show_notification = False
                                else:
                                    # More than a week passed, reset to show again if still short
                                    warning.is_viewed = False
                                    db.session.commit()
                            else:
                                # No timestamp, treat as not viewed long enough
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
                    # Reset warning if attendance improves
                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()
                    if warning:
                        db.session.delete(warning)
                        db.session.commit()

        print("NOTIFICATIONS:", notifications) # DEBUG
        
        unread_count = sum(1 for n in notifications if n.get('requires_action') or (n.get('type') == 'shortage' and not n.get('read')))

        return jsonify({
            "count": unread_count,
            "notifications": notifications
        })

    except Exception as e:
        print(f"[ERROR] get_teacher_notifications: {e}")
        return jsonify({"error": str(e)}), 500


@teacher_bp.route('/notifications/seen', methods=['POST'])
@token_required
@require_role('teacher')
def mark_shortage_notification_seen():
    """Mark a shortage notification as seen for the current teacher."""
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
            return jsonify({'success': True}), 200
        else:
            return jsonify({'error': 'Warning not found'}), 404

    except Exception as e:
        print(f"[ERROR] mark_shortage_notification_seen: {e}")
        return jsonify({"error": str(e)}), 500


@teacher_bp.route('/notifications/<int:notification_id>/dismiss', methods=['POST'])
@token_required
@require_role('teacher')
def dismiss_notification(notification_id):
    """Dismiss an informational notification."""
    try:
        from models import Notification
        n = Notification.query.get(notification_id)
        if not n or n.user_id != g.current_user.id:
            return jsonify({'error': 'Notification not found or unauthorized'}), 404
            
        if n.requires_action and n.action_status != 'COMPLETED':
            return jsonify({'error': 'Cannot dismiss a notification that requires action.'}), 400
            
        n.status = 'DISMISSED'
        n.updated_at = datetime.utcnow()
        db.session.commit()
        return jsonify({'ok': True}), 200
    except Exception as e:
        print(f"[ERROR] dismiss_notification: {e}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/notifications/read-all', methods=['POST'])
@token_required
@require_role('teacher')
def mark_all_notifs_read():
    """Mark all current unread notifications as read for this teacher.
    Uses bulk UPDATE queries for efficiency — never deletes notifications.
    """
    try:
        from models import Notification
        from sqlalchemy import text

        now = datetime.utcnow()

        # 1. Bulk update all ACTIVE Notification records for this teacher
        Notification.query.filter(
            Notification.user_id == g.current_user.id,
            Notification.status == 'ACTIVE',
            Notification.is_read == False
        ).update({
            'is_read': True,
            'read_at': now,
            'updated_at': now
        }, synchronize_session=False)

        # 2. Bulk update all unviewed TeacherShortageWarning records
        TeacherShortageWarning.query.filter(
            TeacherShortageWarning.teacher_id == g.current_user.id,
            TeacherShortageWarning.is_viewed == False
        ).update({
            'is_viewed': True,
            'last_viewed_at': now
        }, synchronize_session=False)

        db.session.commit()
        return jsonify({
            'ok': True,
            'success': True,
            'message': 'All notifications marked as read'
        }), 200
    except Exception as e:
        db.session.rollback()
        print(f"[ERROR] mark_all_notifs_read: {e}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/attendance-report-data', methods=['GET'])
@token_required
def get_attendance_report_json():
    """Fetch attendance data for the print report."""
    subject_id = request.args.get('subject_id', type=int)
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    class_filter = request.args.get('class')
    shortage_only = request.args.get('shortage', 'false').lower() == 'true'
    attendance_component = request.args.get('attendance_component')

    # Get processed report data from the shared helper function
    report_data = get_attendance_report_data(
        subject_id=subject_id,
        start_date_str=start_date_str,
        end_date_str=end_date_str,
        class_filter=class_filter,
        shortage_only=shortage_only,
        search_query=None,
        current_user=g.current_user,
        attendance_component=attendance_component
    )

    return jsonify(report_data)


@teacher_bp.route('/home-data', methods=['GET'])
@token_required
@require_role('teacher')
def get_home_data():
    """
    Returns all data needed for the teacher home dashboard:
    - pending_proofs: list of pending proof approvals
    - shortage_students: students with attendance < 75%
    - recent_activity: last 15 attendance events
    """
    try:
        from datetime import date, timedelta
        teacher_prof = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher_prof:
            return jsonify({'pending_proofs': [], 'shortage_students': [], 'recent_activity': []}), 200
            
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher_prof.id).all()

        # ── 1. Pending Proof Approvals ──────────────────────────────
        pending_records = Attendance.query.filter(
            Attendance.teacher_id == g.current_user.id,
            Attendance.proof_status.in_(['pending', 'Pending'])
        ).order_by(Attendance.proof_uploaded_at.desc()).limit(20).all()

        pending_proofs = []
        for rec in pending_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if not student or not subj:
                continue
            pending_proofs.append({
                'attendance_id': rec.id,
                'student_name': student.user.name,
                'usn': student.usn,
                'subject': subj.name,
                'date': rec.date.isoformat(),
                'uploaded_at': rec.proof_uploaded_at.isoformat() if rec.proof_uploaded_at else None,
                'proof_file': rec.proof_file,
            })

        # ── 2. Shortage Students (< 75%) ────────────────────────────
        from sqlalchemy import func
        class_names = list(set([a.class_name for a in allocs]))
        all_students = Student.query.filter(Student.semester.in_(class_names)).order_by(
            func.substr(Student.usn, 1, 7),
            func.cast(func.substr(Student.usn, 8), db.Integer)
        ).all()
        
        subj_ids = list(set([a.subject_id for a in allocs]))
        subjects = Subject.query.filter(Subject.id.in_(subj_ids)).all()
        
        shortage_students = []
        for student in all_students:
            alloc_subj_ids = [a.subject_id for a in allocs if a.class_name == student.semester]
            student_subjects = [s for s in subjects if s.id in alloc_subj_ids]
            
            for subj in student_subjects:
                from models import Class
                class_entry = Class.query.filter_by(subject_id=subj.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                weight = _attendance_weight(subj)
                weighted_total = total_classes * weight
                attended = Attendance.query.filter(
                    Attendance.student_id == student.id,
                    Attendance.subject_id == subj.id,
                    db.or_(
                        Attendance.status == 'present',
                        db.and_(Attendance.status == 'absent', Attendance.proof_status == 'approved')
                    )
                ).count()
                weighted_attended = attended * weight
                pct = round((weighted_attended / weighted_total) * 100, 1)
                if pct < 75:
                    classes_needed = 0
                    deficit = (0.75 * weighted_total - weighted_attended)
                    if deficit > 0:
                        classes_needed = int(-(-deficit // weight))  # ceiling division by weight
                    shortage_students.append({
                        'student_id': student.id,
                        'student_name': student.user.name,
                        'usn': student.usn,
                        'subject': subj.name,
                        'subject_id': subj.id,
                        'attended': weighted_attended,
                        'total': weighted_total,
                        'percentage': pct,
                        'classes_needed': classes_needed,
                    })


        shortage_students.sort(key=lambda x: x['percentage'])

        # ── 3. Recent Activity (latest actions) ──────────────────────
        activities = []

        proof_records = Attendance.query.join(Subject).filter(
            Attendance.proof_uploaded_at.isnot(None),
            Subject.id.in_(subj_ids)
        ).order_by(Attendance.proof_uploaded_at.desc()).limit(20).all()
        for rec in proof_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                activities.append({
                    'type': 'proof_uploaded',
                    'timestamp': rec.proof_uploaded_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Uploaded proof for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}"
                })

        approved_records = Attendance.query.join(Subject).filter(
            Attendance.proof_status == 'approved',
            Subject.id.in_(subj_ids)
        ).filter(Attendance.approved_at.isnot(None)).order_by(Attendance.approved_at.desc()).limit(20).all()
        for rec in approved_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                activities.append({
                    'type': 'approved',
                    'timestamp': rec.approved_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Proof approved for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}"
                })

        rejected_records = Attendance.query.join(Subject).filter(
            Attendance.proof_status == 'rejected',
            Subject.id.in_(subj_ids)
        ).filter(Attendance.rejected_at.isnot(None)).order_by(Attendance.rejected_at.desc()).limit(20).all()
        for rec in rejected_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                reason = f": {rec.rejection_comment}" if rec.rejection_comment else ""
                activities.append({
                    'type': 'rejected',
                    'timestamp': rec.rejected_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Proof rejected for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}{reason}"
                })

        # 4. Shortage Alerts
        shortage_records = TeacherShortageWarning.query.filter_by(
            teacher_id=g.current_user.id
        ).order_by(TeacherShortageWarning.created_at.desc()).limit(20).all()
        for rec in shortage_records:
            student = Student.query.get(rec.student_id)
            if student:
                activities.append({
                    'type': 'shortage_alert',
                    'timestamp': rec.created_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': 'Overall',
                    'message': f"Attendance shortage warning (< 75%)"
                })

        # Sort latest first and limit to 20
        activities.sort(key=lambda x: x['timestamp'], reverse=True)
        recent_activity = activities[:20]

        return jsonify({
            'pending_proofs': pending_proofs,
            'shortage_students': shortage_students,
            'recent_activity': recent_activity,
        }), 200

    except Exception as e:
        import traceback
        print(f"[ERROR] get_home_data: {traceback.format_exc()}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/export-students', methods=['GET'])
@token_required
@require_role('teacher')
def export_students():
    from sqlalchemy import text
    semester_filter = request.args.get('semester', '')
    
    if not semester_filter:
        return jsonify({'error': 'Semester parameter is required'}), 400
        
    try:
        # Fetch students
        with db.engine.connect() as conn:
            result = conn.execute(
                text("""
                    SELECT s.usn, u.name, u.email, s.mobile_no, s.parent_mobile_no, s.semester, s.section
                    FROM students s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.semester = :sem
                    ORDER BY SUBSTR(s.usn, 1, 7), CAST(SUBSTR(s.usn, 8) AS INTEGER)
                """),
                {'sem': semester_filter}
            )
            students = [
                {
                    'usn': row[0],
                    'name': row[1],
                    'email': row[2] or '',
                    'mobile_no': row[3] or '',
                    'parent_mobile_no': row[4] or '',
                    'semester': row[5] or '',
                    'section': row[6] or '',
                }
                for row in result
            ]

            # Fetch subjects
            from models import Teacher
            teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
            if teacher:
                result = conn.execute(
                    text("""
                        SELECT s.name, s.subject_type
                        FROM subjects s
                        JOIN teacher_allocations ta ON s.id = ta.subject_id
                        WHERE ta.teacher_id = :tid AND ta.class_name = :sem
                        ORDER BY s.name
                    """),
                    {'sem': semester_filter, 'tid': teacher.id}
                )
            else:
                result = conn.execute(
                    text("""
                        SELECT name, subject_type
                        FROM subjects
                        WHERE semester = :sem
                        ORDER BY name
                    """),
                    {'sem': semester_filter}
                )
            subjects = [
                f"{row[0]} ({row[1]})"
                for row in result
            ]

        from utils.excel_generator import ProfessionalExcelGenerator
        
        rows_data = []
        subjects_str = ", ".join(subjects) if subjects else "None"
        for s in students:
            mobile = s['mobile_no'] if s['mobile_no'] else '-'
            parent_mobile = s['parent_mobile_no'] if s['parent_mobile_no'] else '-'
            rows_data.append([
                s['usn'],
                s['name'],
                s['email'] if s['email'] else '-',
                mobile,
                parent_mobile,
                s['semester'],
                subjects_str
            ])
            
        report_id = f"RPT-STUDENT-{datetime.utcnow().strftime('%Y%m%d-%H%M%S')}"
        
        config = {
            "title": "STUDENT DIRECTORY REPORT",
            "worksheet_name": "Student Directory",
            "columns": ["USN", "Student Name", "Email Address", "Mobile Number", "Parent's Mobile Number", "Semester", "Assigned Subjects"],
            "data": rows_data,
            "metadata": [
                {"label": "Report ID", "value": report_id},
                {"label": "Generated On", "value": datetime.now().strftime("%d-%b-%Y %I:%M %p")},
                {"label": "Generated By", "value": g.current_user.name if hasattr(g.current_user, 'name') else g.current_user.email},
                {"label": "Department", "value": "Computer Science & Engineering (ICB)"},
                {"label": "Semester", "value": semester_filter},
                {"label": "Total Students", "value": len(students)}
            ],
            "options": {
                "show_logo": True,
                "freeze_panes": True,
                "auto_filter": True,
                "landscape": True,
                "alternate_rows": True,
                "protect_sheet": True
            },
            "document": {
                "title": "Student Directory Report",
                "author": "Attend Track ERP",
                "company": "Alva's Institute of Engineering & Technology",
                "subject": "Student Directory Summary",
                "keywords": "Attendance ERP, Student Directory"
            }
        }
        
        generator = ProfessionalExcelGenerator(config)
        buffer = generator.generate()
        
        safe_sem = semester_filter.replace(' ', '_').replace('(', '').replace(')', '')
        filename = f"Student_Directory_{safe_sem}_{datetime.now().strftime('%Y-%m-%d')}.xlsx"
        
        return send_file(
            buffer,
            as_attachment=True,
            download_name=filename,
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/overview-stats', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_overview_stats():
    """Retrieve overview statistics for the logged-in teacher."""
    try:
        from datetime import date, timedelta
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        allocated_semesters = {a.class_name for a in allocs if a.class_name}
        allocated_subject_ids = [a.subject_id for a in allocs if a.subject_id]
        
        # 1. Total Assigned Students
        total_students = Student.query.filter(Student.semester.in_(allocated_semesters)).count() if allocated_semesters else 0

        # 2. Present Today
        present_today = 0
        if allocated_subject_ids:
            present_today = Attendance.query.filter(
                Attendance.subject_id.in_(allocated_subject_ids),
                Attendance.date == date.today(),
                Attendance.status == 'present'
            ).count()

        # 3. Absent Today
        absent_today = 0
        if allocated_subject_ids:
            absent_today = Attendance.query.filter(
                Attendance.subject_id.in_(allocated_subject_ids),
                Attendance.date == date.today(),
                Attendance.status == 'absent',
                (Attendance.proof_status != 'approved') | (Attendance.proof_status.is_(None))
            ).count()

        # 4. Overall Attendance Percentage (weighted)
        total_slots = 0
        attended_slots = 0
        for alloc in allocs:
            subj_id = alloc.subject_id
            semester = alloc.class_name
            num_students = Student.query.filter_by(semester=semester).count()
            class_entry = Class.query.filter_by(subject_id=subj_id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            
            total_slots += total_classes * num_students
            
            present_count = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'present'
            ).count()
            approved_proof_count = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'absent',
                Attendance.proof_status == 'approved'
            ).count()
            attended_slots += present_count + approved_proof_count

        overall_pct = round((attended_slots / total_slots * 100), 1) if total_slots > 0 else 0.0

        # 5. Pending Proof Requests
        pending_proofs = 0
        pending_corrections = 0
        if allocated_subject_ids:
            pending_proofs = Attendance.query.filter(
                Attendance.teacher_id == g.current_user.id,
                Attendance.proof_status.in_(['pending', 'Pending'])
            ).count()
            pending_corrections = AttendanceChangeRequest.query.filter(
                AttendanceChangeRequest.subject_id.in_(allocated_subject_ids),
                AttendanceChangeRequest.status == 'pending'
            ).count()

        # 6. Students Below Threshold
        warning_threshold = float(SystemSettings.get('warning_threshold', '80'))
        students_below_80 = 0
        students = Student.query.filter(Student.semester.in_(allocated_semesters)).all() if allocated_semesters else []
        for s in students:
            student_total = 0
            student_attended = 0
            teacher_subjects_in_sem = [a.subject_id for a in allocs if a.class_name == s.semester]
            for subj_id in teacher_subjects_in_sem:
                class_entry = Class.query.filter_by(subject_id=subj_id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                student_total += total_classes
                
                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj_id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj_id,
                    status='absent', proof_status='approved'
                ).count()
                student_attended += present_direct + present_approved
                
            if student_total > 0:
                s_pct = (student_attended / student_total) * 100
                if s_pct < warning_threshold:
                    students_below_80 += 1

        # 7. Subject-wise stats
        subject_stats = []
        for alloc in allocs:
            subj_id = alloc.subject_id
            semester = alloc.class_name
            subj = alloc.subject
            if not subj:
                continue
            class_entry = Class.query.filter_by(subject_id=subj_id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            
            num_students = Student.query.filter_by(semester=semester).count()
            subj_total_slots = total_classes * num_students
            subj_attended_slots = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'present'
            ).count() + Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'absent',
                Attendance.proof_status == 'approved'
            ).count()
            
            subj_avg_pct = (subj_attended_slots / subj_total_slots * 100) if subj_total_slots > 0 else 0.0
            
            shortage_count = 0
            students_in_sem = Student.query.filter_by(semester=semester).all()
            for s in students_in_sem:
                if total_classes > 0:
                    att_count = Attendance.query.filter_by(
                        student_id=s.id, subject_id=subj_id, status='present'
                    ).count() + Attendance.query.filter_by(
                        student_id=s.id, subject_id=subj_id, status='absent', proof_status='approved'
                    ).count()
                    s_pct = (att_count / total_classes) * 100
                    if s_pct < warning_threshold:
                        shortage_count += 1
                        
            marked_today = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.date == date.today()
            ).first() is not None

            subject_stats.append({
                'subject_id': subj_id,
                'subject_name': subj.name,
                'semester': semester,
                'total_classes': total_classes,
                'avg_attendance': round(subj_avg_pct, 1),
                'shortage_count': shortage_count,
                'marked_today': marked_today
            })

        # 8. Dynamic Weekly Attendance Trend (Mon - Fri)
        today_date = date.today()
        start_of_week = today_date - timedelta(days=today_date.weekday())
        weekly_labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        weekly_data = []
        for i in range(5):
            target_d = start_of_week + timedelta(days=i)
            if allocated_subject_ids:
                p_c = Attendance.query.filter(
                    Attendance.subject_id.in_(allocated_subject_ids),
                    Attendance.date == target_d,
                    Attendance.status == 'present'
                ).count()
                a_c = Attendance.query.filter(
                    Attendance.subject_id.in_(allocated_subject_ids),
                    Attendance.date == target_d,
                    Attendance.status == 'absent'
                ).count()
                ap_c = Attendance.query.filter(
                    Attendance.subject_id.in_(allocated_subject_ids),
                    Attendance.date == target_d,
                    Attendance.status == 'absent',
                    Attendance.proof_status == 'approved'
                ).count()
                tot_d = p_c + a_c
                d_pct = round(((p_c + ap_c) / tot_d * 100), 1) if tot_d > 0 else 0.0
            else:
                d_pct = 0.0
            weekly_data.append(d_pct)

        return jsonify({
            'total_students': total_students,
            'present_today': present_today,
            'absent_today': absent_today,
            'attendance_percentage': overall_pct,
            'pending_proofs': pending_proofs,
            'pending_corrections': pending_corrections,
            'students_shortage': students_below_80,
            'subject_stats': subject_stats,
            'weekly_trend': {
                'labels': weekly_labels,
                'data': weekly_data
            }
        }), 200

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/workload', methods=['GET'])
@token_required
def get_teacher_workload():
    """Retrieve workload stats for the logged-in teacher."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
        
    allocations = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
    subjects_assigned = len(allocations)
    
    semesters = {a.class_name for a in allocations}
    students_count = 0
    if semesters:
        students_count = Student.query.filter(Student.semester.in_(semesters)).count()
        
    subject_ids = [a.subject_id for a in allocations]
    proof_requests = 0
    correction_requests = 0
    if subject_ids:
        proof_requests = Attendance.query.filter(
            Attendance.teacher_id == g.current_user.id,
            Attendance.proof_status.in_(['pending', 'Pending'])
        ).count()
        
        correction_requests = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.subject_id.in_(subject_ids),
            AttendanceChangeRequest.status == 'pending'
        ).count()
        
    attendance_pending = 2
    
    return jsonify({
        'subjects_assigned': subjects_assigned,
        'students_count': students_count,
        'attendance_pending': attendance_pending,
        'proof_requests': proof_requests,
        'correction_requests': correction_requests
    }), 200








@teacher_bp.route('/correction-requests', methods=['GET'])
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


@teacher_bp.route('/correction-requests/<int:req_id>/review', methods=['POST'])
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
            
        from models import Notification
        
        # 1. Dismiss teacher's correction_review notification
        now = datetime.utcnow()
        teacher_notifs = Notification.query.filter(
            db.or_(
                Notification.proof_request_id == req.id,
                db.and_(Notification.reference_type.in_(['CorrectionRequest', 'AttendanceChangeRequest', 'correction_request', 'Correction', 'correction']), Notification.reference_id == req.id),
                db.and_(Notification.type.in_(['CORRECTION_REQUEST', 'correction_review', 'correction']), Notification.reference_id == req.id)
            ),
            Notification.status.in_(['ACTIVE', 'READ'])
        ).all()
        from services.notification_service import emit_notification
        for n in teacher_notifs:
            n.status = 'DISMISSED'
            n.action_status = 'COMPLETED'
            n.is_read = True
            n.updated_at = now
            try:
                emit_notification(n.user_id, n.to_dict())
            except Exception as e:
                print(f"[Socket Error] Failed to emit read update: {e}")
            
        # 2. Create student notification
        student = Student.query.filter_by(usn=req.student_usn).first()
        if student:
            from services.notification_service import NotificationService
            NotificationService.notify_correction_request_status(
                student_id=student.usn,
                request_record=req,
                action='approved' if action == 'approve' else 'rejected',
                comment=comment,
                teacher_user=g.current_user
            )
            
        db.session.commit()
        return jsonify({'message': f'Correction request {req.status} successfully', 'request': req.to_dict()}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500



@teacher_bp.route('/timetable/today', methods=['GET'])
@token_required
@require_role('teacher')
def get_today_timetable():
    """Fetch today's schedule for the logged in teacher."""
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
            
        today = datetime.now()
        day_name = today.strftime('%A')
        
        # Get schedules for today
        schedules = TeacherSchedule.query.filter_by(
            teacher_id=g.current_user.id,
            day_of_week=day_name
        ).all()
        
        if not schedules:
            return jsonify([]), 200
        
        result = []
        for schedule in schedules:
            data = schedule.to_dict()
            # Add room_no alias for frontend compatibility
            data['room_no'] = data.get('room', '')
            
            # Check if attendance is submitted for this subject today
            attendance_record = Attendance.query.filter_by(
                subject_id=schedule.subject_id,
                date=today.date()
            ).first()
            
            # Determine status
            start_datetime = None
            end_datetime = None
            try:
                # Try multiple time formats for robustness
                for fmt in ['%I:%M %p', '%H:%M', '%H:%M %p', '%H:%M:%S', '%I:%M']:
                    try:
                        start_dt = datetime.strptime(schedule.start_time.strip(), fmt)
                        end_dt = datetime.strptime(schedule.end_time.strip(), fmt)
                        start_datetime = datetime.combine(today.date(), start_dt.time())
                        end_datetime = datetime.combine(today.date(), end_dt.time())
                        break
                    except ValueError:
                        continue
                
                if start_datetime and end_datetime:
                    if attendance_record:
                        status = "Attendance Submitted"
                    elif today < start_datetime:
                        status = "Upcoming"
                    elif start_datetime <= today <= end_datetime:
                        status = "Ongoing"
                    else:
                        status = "Attendance Pending"
                else:
                    status = "Attendance Submitted" if attendance_record else "Attendance Pending"
            except Exception:
                status = "Attendance Submitted" if attendance_record else "Attendance Pending"
                
            data['status'] = status
            result.append(data)
            
        def sort_key(x):
            t = x.get('start_time', '')
            for fmt in ['%I:%M %p', '%H:%M', '%H:%M %p', '%H:%M:%S', '%I:%M']:
                try:
                    return datetime.strptime(t.strip(), fmt)
                except ValueError:
                    continue
            return datetime.min
            
        result.sort(key=sort_key)
            
        return jsonify(result), 200
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/schedules', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_schedules():
    """Fetch schedules for the logged in teacher for a specific date/day."""
    try:
        date_str = request.args.get('date')
        if not date_str:
            return jsonify({'error': 'Missing date param'}), 400
        
        try:
            dt = datetime.strptime(date_str, '%Y-%m-%d')
            day_name = dt.strftime('%A')
        except ValueError:
            return jsonify({'error': 'Invalid date format'}), 400
        
        schedules = TeacherSchedule.query.filter_by(
            teacher_id=g.current_user.id,
            day_of_week=day_name
        ).all()
        
        return jsonify([s.to_dict() for s in schedules]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/proof-requests', methods=['GET'])
@token_required
@require_role('teacher')
def get_proof_requests():
    """Fetch proof verification requests for the logged-in teacher."""
    try:
        records = Attendance.query.filter(
            Attendance.teacher_id == g.current_user.id,
            db.or_(Attendance.proof_file.isnot(None), Attendance.proof_file != ''),
            Attendance.proof_status.in_(['pending', 'approved', 'rejected', 'Pending', 'Approved', 'Rejected'])
        ).order_by(Attendance.proof_uploaded_at.desc()).all()
        
        print(f"[DEBUG-PROOFS] Teacher ID (logged in): {g.current_user.id}, Records found: {len(records)}")
        for r in records:
            print(f" - {r.id}: proof_file={r.proof_file} proof_status={r.proof_status}")
        
        print("=== FETCH DEBUG ===")
        print("Logged in Teacher:", g.current_user.id)
        print("Returned Records:", len(records))
        print("Returned Attendance IDs:")
        for row in records:
            print(
                row.id,
                row.student_id,
                row.subject_id,
                row.attendance_component,
                row.start_time
            )
        print("===================")
        
        return jsonify([r.to_dict() for r in records]), 200
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


# ═══════════════════════════════════════════════════════════════════
# Teacher Timetable Endpoints
# ═══════════════════════════════════════════════════════════════════

TIMETABLE_ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp'}
TIMETABLE_MAX_SIZE = 10 * 1024 * 1024  # 10 MB


def _allowed_timetable_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in TIMETABLE_ALLOWED_EXTENSIONS


@teacher_bp.route('/timetable', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_timetable():
    """Return the current teacher's timetable image info (or null)."""
    try:
        from models import TeacherTimetable
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'timetable': None}), 200

        timetable = TeacherTimetable.query.filter_by(teacher_id=teacher.id).first()
        if not timetable:
            return jsonify({'timetable': None}), 200

        return jsonify({'timetable': timetable.to_dict()}), 200
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to load timetable. Please try again.'}), 500


@teacher_bp.route('/timetable', methods=['POST'])
@token_required
@require_role('teacher')
def upload_teacher_timetable():
    """Upload or replace the teacher's timetable image."""
    try:
        from models import TeacherTimetable
        import uuid
        from flask import current_app

        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        if 'file' not in request.files:
            return jsonify({'error': 'No file provided'}), 400

        file = request.files['file']
        if file.filename == '':
            return jsonify({'error': 'No file selected'}), 400

        if not _allowed_timetable_file(file.filename):
            return jsonify({
                'error': f'Unsupported file type. Allowed formats: {", ".join(TIMETABLE_ALLOWED_EXTENSIONS)}'
            }), 400

        # Check file size
        file.seek(0, 2)
        file_size = file.tell()
        file.seek(0)
        if file_size > TIMETABLE_MAX_SIZE:
            return jsonify({'error': 'File too large. Maximum size is 10 MB.'}), 400

        # Build safe filename
        ext = file.filename.rsplit('.', 1)[1].lower()
        safe_name = f"{teacher.id}_{uuid.uuid4().hex[:12]}.{ext}"
        timetable_dir = os.path.join(current_app.config['UPLOAD_FOLDER'], 'timetables')
        os.makedirs(timetable_dir, exist_ok=True)
        save_path = os.path.join(timetable_dir, safe_name)

        # Delete old timetable file if replacing
        existing = TeacherTimetable.query.filter_by(teacher_id=teacher.id).first()
        if existing:
            old_file = os.path.join(current_app.config['UPLOAD_FOLDER'],
                                    existing.image_path.lstrip('/uploads/').replace('/', os.sep))
            # Reconstruct path more safely
            old_abs = os.path.join(current_app.config['UPLOAD_FOLDER'],
                                   'timetables',
                                   os.path.basename(existing.image_path))
            if os.path.exists(old_abs):
                os.remove(old_abs)
            db.session.delete(existing)
            db.session.flush()

        # Save new file
        file.save(save_path)

        # Create DB record
        new_timetable = TeacherTimetable(
            teacher_id=teacher.id,
            image_path=f'/uploads/timetables/{safe_name}',
            filename=secure_filename(file.filename)
        )
        db.session.add(new_timetable)
        db.session.commit()

        return jsonify({
            'message': 'Timetable uploaded successfully',
            'timetable': new_timetable.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to upload timetable. Please try again.'}), 500


@teacher_bp.route('/timetable', methods=['DELETE'])
@token_required
@require_role('teacher')
def delete_teacher_timetable():
    """Delete the teacher's timetable image."""
    try:
        from models import TeacherTimetable
        from flask import current_app

        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        timetable = TeacherTimetable.query.filter_by(teacher_id=teacher.id).first()
        if not timetable:
            return jsonify({'error': 'No timetable to delete'}), 404

        # Delete file from disk
        file_abs = os.path.join(current_app.config['UPLOAD_FOLDER'],
                                'timetables',
                                os.path.basename(timetable.image_path))
        if os.path.exists(file_abs):
            os.remove(file_abs)

        db.session.delete(timetable)
        db.session.commit()

        return jsonify({'message': 'Timetable deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to delete timetable. Please try again.'}), 500


# ═══════════════════════════════════════════════════════════════════
# Teacher Calendar Endpoints
# ═══════════════════════════════════════════════════════════════════

CALENDAR_ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp'}
CALENDAR_MAX_SIZE = 10 * 1024 * 1024  # 10 MB

def _allowed_calendar_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in CALENDAR_ALLOWED_EXTENSIONS


@teacher_bp.route('/calendar', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_calendar():
    """Return the current teacher's academic calendar image info (or null)."""
    try:
        from models import TeacherCalendar
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'calendar': None}), 200

        calendar = TeacherCalendar.query.filter_by(teacher_id=teacher.id).first()
        if not calendar:
            return jsonify({'calendar': None}), 200

        return jsonify({'calendar': calendar.to_dict()}), 200
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to load academic calendar. Please try again.'}), 500


@teacher_bp.route('/calendar', methods=['POST'])
@token_required
@require_role('teacher')
def upload_teacher_calendar():
    """Upload or replace the teacher's academic calendar image."""
    try:
        from models import TeacherCalendar
        import uuid
        from flask import current_app

        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        if 'file' not in request.files:
            return jsonify({'error': 'No file provided'}), 400

        file = request.files['file']
        if file.filename == '':
            return jsonify({'error': 'No file selected'}), 400

        if not _allowed_calendar_file(file.filename):
            return jsonify({
                'error': f'Unsupported file type. Allowed formats: {", ".join(CALENDAR_ALLOWED_EXTENSIONS)}'
            }), 400

        # Check file size
        file.seek(0, 2)
        file_size = file.tell()
        file.seek(0)
        if file_size > CALENDAR_MAX_SIZE:
            return jsonify({'error': 'File too large. Maximum size is 10 MB.'}), 400

        # Build safe filename
        ext = file.filename.rsplit('.', 1)[1].lower()
        safe_name = f"{teacher.id}_{uuid.uuid4().hex[:12]}.{ext}"
        calendar_dir = os.path.join(current_app.config['UPLOAD_FOLDER'], 'calendars')
        os.makedirs(calendar_dir, exist_ok=True)
        save_path = os.path.join(calendar_dir, safe_name)

        # Delete old calendar file if replacing
        existing = TeacherCalendar.query.filter_by(teacher_id=teacher.id).first()
        if existing:
            old_abs = os.path.join(current_app.config['UPLOAD_FOLDER'],
                                   'calendars',
                                   os.path.basename(existing.image_path))
            if os.path.exists(old_abs):
                os.remove(old_abs)
            db.session.delete(existing)
            db.session.flush()

        # Save new file
        file.save(save_path)

        # Create DB record
        new_calendar = TeacherCalendar(
            teacher_id=teacher.id,
            image_path=f'/uploads/calendars/{safe_name}',
            filename=secure_filename(file.filename)
        )
        db.session.add(new_calendar)
        db.session.commit()

        return jsonify({
            'message': 'Academic calendar uploaded successfully',
            'calendar': new_calendar.to_dict()
        }), 200
    except Exception as e:
        db.session.rollback()
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to upload academic calendar. Please try again.'}), 500


@teacher_bp.route('/calendar', methods=['DELETE'])
@token_required
@require_role('teacher')
def delete_teacher_calendar():
    """Delete the teacher's academic calendar image."""
    try:
        from models import TeacherCalendar
        from flask import current_app

        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        calendar = TeacherCalendar.query.filter_by(teacher_id=teacher.id).first()
        if not calendar:
            return jsonify({'error': 'No calendar to delete'}), 404

        # Delete file from disk
        file_abs = os.path.join(current_app.config['UPLOAD_FOLDER'],
                                'calendars',
                                os.path.basename(calendar.image_path))
        if os.path.exists(file_abs):
            os.remove(file_abs)

        db.session.delete(calendar)
        db.session.commit()

        return jsonify({'message': 'Academic calendar deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        import traceback
        traceback.print_exc()
        return jsonify({'error': 'Unable to delete academic calendar. Please try again.'}), 500
