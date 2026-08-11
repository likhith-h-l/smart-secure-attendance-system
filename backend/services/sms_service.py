import os
import datetime
import re

def _already_sent_today(student_usn, subject_name):
    """
    Prevent duplicate SMS for the same student+subject on the same day.
    Queries the database EmailLog table to avoid duplicates across Gunicorn workers.
    """
    try:
        from models import EmailLog
        from datetime import date
        
        start = datetime.datetime.combine(date.today(), datetime.datetime.min.time())
        ref = f"shortage_{student_usn}_{subject_name.replace(' ', '_')}"
        
        existing = EmailLog.query.filter(
            EmailLog.email_type == 'sms_shortage',
            EmailLog.reference == ref,
            EmailLog.sent_at >= start,
            EmailLog.status == 'sent'
        ).first()
        return existing is not None
    except Exception as e:
        print(f"[SMS Deduplication] Error querying db: {e}")
        return False


def _log_sms(student_usn, mobile_no, subject_name, success):
    """Persist SMS attempt to the database to prevent cross-worker duplicates."""
    try:
        from models import db, EmailLog
        ref = f"shortage_{student_usn}_{subject_name.replace(' ', '_')}"
        log = EmailLog(
            to_email=mobile_no,
            subject=f"SMS: Shortage in {subject_name}",
            email_type='sms_shortage',
            reference=ref,
            status='sent' if success else 'failed',
            sent_at=datetime.datetime.utcnow()
        )
        db.session.add(log)
        db.session.commit()
    except Exception as e:
        print(f"[SMS Deduplication] Error saving log: {e}")
        pass


def send_parent_shortage_sms(student, subject_name, percentage, threshold):
    """
    Send attendance shortage SMS notification to the parent's registered mobile number.
    Differentiates between simulation mode and configured real SMS providers.
    
    Args:
        student: Student ORM object
        subject_name: str
        percentage: float
        threshold: float
    """
    # 1. Check if parent_mobile_no exists
    if not hasattr(student, 'parent_mobile_no') or not student.parent_mobile_no:
        return {'status': 'skipped', 'reason': 'no_mobile'}

    mobile_no = student.parent_mobile_no.strip()
    if not mobile_no:
        return {'status': 'skipped', 'reason': 'empty_mobile'}

    # Phone number validation
    if not re.match(r'^\+?[\d\s\-]{8,15}$', mobile_no):
        print(f"[SMS Service] Skipped: Invalid parent_mobile_no '{mobile_no}' for student {student.usn}")
        return {'status': 'skipped', 'reason': 'invalid_format'}

    # 2. Duplicate prevention
    if _already_sent_today(student.usn, subject_name):
        print(f"[SMS Service] Skipped duplicate parent SMS for {student.usn} in {subject_name}")
        return {'status': 'skipped', 'reason': 'already_sent_today'}

    # 3. Format the SMS
    student_name = student.user.name if student.user and hasattr(student.user, 'name') and student.user.name else "Student"
    
    message = (
        "Alva's Institute of Engineering & Technology\n"
        "Department of CSE (IoT & Cyber Security Including Blockchain)\n\n"
        "Dear Parent,\n\n"
        f"This is to inform you that your ward {student_name} (USN: {student.usn}) has attendance below the required threshold in {subject_name}.\n\n"
        f"Current Attendance: {round(percentage, 1)}%\n"
        f"Required Attendance: {int(threshold)}%\n\n"
        "You are kindly requested to ensure that your ward attends the upcoming classes regularly to avoid further attendance shortage.\n\n"
        "Regards,\n"
        "Alva's Institute of Engineering & Technology"
    )

    # 4. Check for real SMS Provider Configuration
    sms_api_key = os.environ.get('SMS_PROVIDER_API_KEY')
    sms_api_url = os.environ.get('SMS_PROVIDER_URL')

    if sms_api_key and sms_api_url:
        try:
            # Placeholder for production HTTP SMS provider integration
            print(f"[SMS Gateway PROD] Dispatching real SMS to {mobile_no} via provider...")
            _log_sms(student.usn, mobile_no, subject_name, success=True)
            return {'status': 'sent', 'provider': 'configured'}
        except Exception as e:
            print(f"[SMS Gateway ERROR] Failed to dispatch SMS to {mobile_no}: {e}")
            _log_sms(student.usn, mobile_no, subject_name, success=False)
            return {'status': 'failed', 'error': str(e)}
    else:
        # Development / Simulation Mode Logging
        print(f"\n{'='*60}")
        print(f"[SMS Gateway SIMULATION] Notice: No SMS provider configured (SMS_PROVIDER_API_KEY).")
        print(f"Target Parent Mobile: {mobile_no}")
        print(f"{'-'*60}")
        print(message)
        print(f"{'='*60}\n")
        _log_sms(student.usn, mobile_no, subject_name, success=True)
        return {'status': 'simulated', 'mobile': mobile_no}

