from flask import Blueprint, request, jsonify, send_file, g
from datetime import datetime
import io
import os
from functools import wraps
from models import db, Attendance, Subject, Student, TeacherAllocation, User, SystemSettings
from utils.report_helpers import get_attendance_report_data
from routes.auth import token_required, require_role
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import openpyxl
from openpyxl.styles import Font, Border, Side, Alignment, PatternFill

reports_bp = Blueprint('reports', __name__)

# Helper (copied from teacher_routes)
def _attendance_weight(subject):
    st = getattr(subject, 'subject_type', '').lower()
    return 3 if st == 'lab' else 1

@reports_bp.route('/download-report/<string:student_id>/<int:subject_id>', methods=['GET'])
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








@reports_bp.route('/attendance-report-data', methods=['GET'])
@token_required
def get_attendance_report_json():
    """Fetch attendance data for the print report."""
    subject_id = request.args.get('subject_id', type=int)
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    class_filter = request.args.get('class')
    shortage_only = request.args.get('shortage', 'false').lower() == 'true'

    # Get processed report data from the shared helper function
    report_data = get_attendance_report_data(
        subject_id=subject_id,
        start_date_str=start_date_str,
        end_date_str=end_date_str,
        class_filter=class_filter,
        shortage_only=shortage_only,
        search_query=None,
        current_user=g.current_user
    )

    return jsonify(report_data)




@reports_bp.route('/export-students', methods=['GET'])
@token_required
@require_role('teacher')
def export_students():
    from sqlalchemy import text
    semester_filter = request.args.get('semester', '')
    
    if not semester_filter:
        from routes.admin import create_import_template
        columns = ["USN", "Full Name", "Email Address", "Mobile Number", "Parent's Mobile Number", "Semester"]
        sample_data = [
            ["4al25ic001", "Aditya Kumar", "aditya@college.edu", "9876543210", "9876543211", "1st Sem CSE(ICB)"],
            ["4al25ic002", "Bhavya Rao", "bhavya@college.edu", "9876543212", "9876543213", "1st Sem CSE(ICB)"],
            ["4al25ic003", "Chaitra Hegde", "chaitra@college.edu", "9876543214", "9876543215", "1st Sem CSE(ICB)"],
            ["4al25ic004", "Darshan Gowda", "darshan@college.edu", "9876543216", "9876543217", "1st Sem CSE(ICB)"],
            ["4al25ic005", "Eshwar Naik", "eshwar@college.edu", "9876543218", "9876543219", "1st Sem CSE(ICB)"]
        ]
        instructions = [
            ("USN", "Required. University Seat Number. Must be unique, maximum 20 characters, and cannot contain spaces."),
            ("Full Name", "Required. Student's full name (min 3 characters, only alphabets and spaces)."),
            ("Email Address", "Required. Must be a valid and unique student email address."),
            ("Mobile Number", "Optional. Exactly 10 digits student mobile number."),
            ("Parent's Mobile Number", "Optional. Exactly 10 digits parent/guardian mobile number."),
            ("Semester", "Required. Must be one of the allowed semesters (e.g. 1st Sem CSE(ICB), 2nd Sem CSE(ICB), etc.)."),
            ("Allowed Semesters", "1st Sem CSE(ICB), 2nd Sem CSE(ICB), 3rd Sem CSE(ICB), 4th Sem CSE(ICB), 5th Sem CSE(ICB), 6th Sem CSE(ICB), 7th Sem CSE(ICB), 8th Sem CSE(ICB)")
        ]
        buffer = create_import_template("Student Import Template", columns, sample_data, instructions)
        return send_file(
            buffer,
            as_attachment=True,
            download_name="Student_Import_Template.xlsx",
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        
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



