from datetime import datetime, date
from sqlalchemy import func
from database import db
from models import Subject, Attendance, Student, SystemSettings


def _attendance_weight(subject):
    st = getattr(subject, 'subject_type', '').lower()
    return 3 if st == 'lab' else 1

def get_attendance_report_data(subject_id, start_date_str, end_date_str, class_filter, shortage_only, search_query, current_user, attendance_component=None):
    """
    Unified function to gather attendance report data for Excel Export and Print functionality.
    Returns a dictionary of data to be serialized to JSON or written to Excel.
    """
    # Date parsing
    start_date = None
    end_date = None

    if start_date_str:
        try:
            start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        except ValueError:
            pass
    if end_date_str:
        try:
            end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
        except ValueError:
            pass

    # Determine subjects to process
    if subject_id:
        subjects_to_process = Subject.query.filter_by(id=subject_id).all()
    else:
        # If no subject is passed, process all subjects for the class if class_filter is present
        subjects_query = Subject.query
        if class_filter and class_filter != 'All Classes':
            subjects_query = subjects_query.filter(Subject.semester == class_filter)
        subjects_to_process = subjects_query.all()
        
    subject_ids = [s.id for s in subjects_to_process]

    # Filter students
    student_query = Student.query
    if class_filter and class_filter != 'All Classes':
        student_query = student_query.filter_by(semester=class_filter)
    
    students = student_query.all()
    
    # Filter out legacy 1AB...CS... USNs from the report generation path
    students = [s for s in students if not s.usn.lower().startswith('1ab')]
    
    if search_query:
        search_query = search_query.lower()
        students = [s for s in students if search_query in s.usn.lower() or (s.user and search_query in s.user.name.lower())]

    # Date detection if missing
    if not start_date or not end_date:
        date_query = Attendance.query
        if subject_ids:
            date_query = date_query.filter(Attendance.subject_id.in_(subject_ids))
        all_dates = [r.date for r in date_query.all() if r.date]
        if all_dates:
            if not start_date:
                start_date = min(all_dates)
            if not end_date:
                end_date = max(all_dates)
        else:
            today = date.today()
            if not start_date:
                start_date = today
            if not end_date:
                end_date = today

    threshold = float(SystemSettings.get('shortage_threshold', '75'))

    # Format Date Range
    from_date_str = start_date.strftime('%d/%m/%Y')
    to_date_str = end_date.strftime('%d/%m/%Y')
    
    # Calculate total classes conducted per subject/component
    subject_classes = {}
    for subj in subjects_to_process:
        if attendance_component:
            comps = [attendance_component]
        elif subj.subject_type == 'Lab + Theory':
            comps = ['Theory', 'Lab']
        else:
            comps = [subj.subject_type or 'Theory']

        total_sessions = 0
        for comp in comps:
            sessions = db.session.query(
                Attendance.date,
                Attendance.schedule_id,
                Attendance.period_id,
                Attendance.start_time
            ).filter(
                Attendance.subject_id == subj.id,
                Attendance.date >= start_date,
                Attendance.date <= end_date,
                Attendance.attendance_component == comp
            ).distinct().all()
            
            weight = subj.lab_weight if comp == 'Lab' else subj.theory_weight
            total_sessions += len(sessions) * weight
            
        subject_classes[subj.id] = total_sessions
        
    # Process students
    included_students = []
    
    global_total_conducted = 0
    global_total_attended = 0
    
    for s in students:
        total_conducted = 0
        attended_count = 0

        for sub in subjects_to_process:
            if not subject_id and sub.semester != s.semester:
                continue
                
            conducted_weighted = subject_classes.get(sub.id, 0)
            total_conducted += conducted_weighted

            if attendance_component:
                comps = [attendance_component]
            elif sub.subject_type == 'Lab + Theory':
                comps = ['Theory', 'Lab']
            else:
                comps = [sub.subject_type or 'Theory']

            for comp in comps:
                weight = sub.lab_weight if comp == 'Lab' else sub.theory_weight
                
                attended_records = Attendance.query.filter_by(student_usn=s.usn, subject_id=sub.id, attendance_component=comp)\
                    .filter(Attendance.date >= start_date)\
                    .filter(Attendance.date <= end_date)\
                    .filter(
                        db.or_(
                            Attendance.status == 'present',
                            db.and_(Attendance.status == 'absent', Attendance.proof_status == 'approved')
                        )
                    ).all()
                
                attended_sessions = set()
                for r in attended_records:
                    session_key = (r.date, r.schedule_id, r.period_id, r.start_time)
                    attended_sessions.add(session_key)
                    
                attended_count += len(attended_sessions) * weight

        if total_conducted == 0:
            continue

        pct = round((attended_count / total_conducted) * 100, 1)
        pct = min(pct, 100.0)

        if shortage_only and pct >= threshold:
            continue
            
            
        global_total_conducted += total_conducted
        global_total_attended += attended_count

        included_students.append({
            'usn': s.usn,
            'name': s.user.name if s.user else s.usn,
            'from_date': from_date_str,
            'to_date': to_date_str,
            'total_classes': total_conducted,
            'attended_classes': attended_count,
            'percentage': pct,
            'status': "Shortage" if pct < threshold else "On Track"
        })

    # Sort students by USN
    included_students.sort(key=lambda x: x['usn'])

    date_range_str = from_date_str if start_date == end_date else f"{from_date_str} - {to_date_str}"
    
    subject_text = subjects_to_process[0].name if subject_id and subjects_to_process else "All Subjects"
    if attendance_component and subject_id:
        subject_text = f"{subject_text} ({attendance_component})"
        
    class_text = class_filter if (class_filter and class_filter != 'All Classes') else "All Classes"
    
    avg_pct = 0
    if len(included_students) > 0:
        avg_pct = round(sum(s['percentage'] for s in included_students) / len(included_students), 1)
        avg_pct = min(avg_pct, 100.0)

    # Calculate highest and lowest attendance
    highest_pct = max((s['percentage'] for s in included_students), default=0)
    lowest_pct = min((s['percentage'] for s in included_students), default=0)
    
    # Calculate Total Classes Conducted (Max of total_classes among all students)
    total_unique_sessions = max((s['total_classes'] for s in included_students), default=0)
    
    # Count students below 75%
    below_75_count = sum(1 for s in included_students if s['percentage'] < 75)

    # Generated by name
    generated_by_name = ''
    if current_user and hasattr(current_user, 'name'):
        generated_by_name = current_user.name
    elif current_user and hasattr(current_user, 'email'):
        generated_by_name = current_user.email

    # Faculty name (Allocated Teacher)
    faculty_name = 'Not Assigned'
    if subject_id:
        from models import TeacherAllocation
        alloc_query = TeacherAllocation.query.filter_by(subject_id=subject_id)
        if class_filter and class_filter != 'All Classes':
            alloc_query = alloc_query.filter_by(class_name=class_filter)
        allocations = alloc_query.all()
        
        if allocations:
            matched_names = set()
            for alloc in allocations:
                if alloc.teacher and alloc.teacher.user:
                    name = alloc.teacher.user.name
                    if attendance_component and attendance_component != 'All':
                        # Try to filter by component if provided
                        is_match = False
                        t_subj = alloc.teacher.subject or ""
                        t_email = alloc.teacher.user.email or ""
                        if attendance_component.lower() in t_subj.lower():
                            is_match = True
                        elif attendance_component.lower() in t_email.lower():
                            is_match = True
                            
                        if is_match:
                            matched_names.add(name)
                    else:
                        matched_names.add(name)
                        
            if not matched_names:
                # Fallback: if component filtering resulted in 0 matches, include all allocated teachers
                for alloc in allocations:
                    if alloc.teacher and alloc.teacher.user:
                        matched_names.add(alloc.teacher.user.name)
                        
            if matched_names:
                # Format multiple names cleanly (e.g. "Mr. Ravi Kumar, Mrs. Smith")
                faculty_name = ", ".join(sorted(list(matched_names)))
    else:
        faculty_name = "Multiple Teachers"

    # 5. Validate with Database - Print to backend log
    print("--- ATTENDANCE REPORT VALIDATION LOG ---")
    for s in included_students:
        print(f"Student: {s['usn']} | Present: {s['attended_classes']} | Absent: {s['total_classes'] - s['attended_classes']} | Total: {s['total_classes']} | Percentage: {s['percentage']}%")
    print("----------------------------------------")

    return {
        'subject_text': subject_text,
        'class_text': class_text,
        'date_range': date_range_str,
        'generated_time': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'total_students': len(included_students),
        'total_classes_avg': total_unique_sessions,
        'average_attendance': avg_pct,
        'highest_attendance': highest_pct,
        'lowest_attendance': lowest_pct,
        'below_75_count': below_75_count,
        'teacher_name': faculty_name,
        'generated_by_name': generated_by_name,
        'students': included_students
    }
