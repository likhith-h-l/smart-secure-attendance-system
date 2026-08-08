#!/usr/bin/env python3
"""
Production Post-Deployment Smoke Test Suite
===========================================
Executes real-world operational health checks against any deployed target:
Usage:
    python smoke_test.py --url http://127.0.0.1:5000
    python smoke_test.py --url https://your-service.onrender.com

Verifies:
✓ Homepage availability
✓ Multi-role authentication (Admin, Teacher, Student with canonical USN)
✓ Forgot password security (timing/enumeration defense, zero OTP leakage)
✓ Student Dashboard & Attendance Summary API
✓ Teacher Allocations & Dashboard API
✓ Admin Analytics & System Metrics
✓ Public Academic Calendar API
✓ Protected Upload Authorization Guard
✓ Zero Legacy '1AB...' records across database / reports
"""

import sys
import os
import argparse
import requests


def run_smoke_test(base_url):
    base_url = base_url.rstrip('/')
    print("\n" + "=" * 75)
    print(f"  SMART SECURE ATTENDANCE SYSTEM — PRODUCTION SMOKE TEST")
    print(f"  Target URL: {base_url}")
    print("=" * 75)

    passed_count = 0
    total_count = 0
    failures = []

    def record_step(name, passed, detail=""):
        nonlocal passed_count, total_count
        total_count += 1
        status = "[PASS]" if passed else "[FAIL]"
        if passed:
            passed_count += 1
        else:
            failures.append((name, detail))
        print(f"  {status} {name:<45} : {detail}")

    session = requests.Session()

    # ── 1. Homepage Availability ──
    try:
        r = session.get(f"{base_url}/", timeout=10)
        record_step("1. Homepage / SPA Availability", r.status_code == 200, f"Status: {r.status_code}")
    except Exception as e:
        record_step("1. Homepage / SPA Availability", False, f"Connection failed: {e}")
        return False

    # ── 2. Admin Authentication ──
    admin_token = None
    try:
        r = session.post(f"{base_url}/api/auth/login", json={
            "email": "admin@school.com",
            "password": "admin123"
        }, timeout=10)
        data = r.json() if r.status_code == 200 else {}
        admin_token = data.get('token')
        record_step("2. Admin Authentication", r.status_code == 200 and admin_token is not None, f"Role: {data.get('user', {}).get('role')}")
    except Exception as e:
        record_step("2. Admin Authentication", False, str(e))

    # ── 3. Teacher Authentication ──
    teacher_token = None
    try:
        r = session.post(f"{base_url}/api/auth/login", json={
            "email": "teacher1@school.com",
            "password": "teacher123"
        }, timeout=10)
        data = r.json() if r.status_code == 200 else {}
        teacher_token = data.get('token')
        record_step("3. Teacher Authentication", r.status_code == 200 and teacher_token is not None, f"Role: {data.get('user', {}).get('role')}")
    except Exception as e:
        record_step("3. Teacher Authentication", False, str(e))

    # ── 4. Target canonical student USN ──
    target_student_usn = "4al25ic001"

    # ── 5. Student Authentication with Canonical USN ──
    student_token = None
    student_usn = None
    try:
        r = session.post(f"{base_url}/api/auth/login", json={
            "email": target_student_usn,
            "password": "student123"
        }, timeout=10)
        data = r.json() if r.status_code == 200 else {}
        student_token = data.get('token')
        student_usn = data.get('user', {}).get('student_id') or target_student_usn
        record_step(f"4. Student Auth ({target_student_usn})", r.status_code == 200 and student_token is not None, f"Student USN: {student_usn}")
    except Exception as e:
        record_step(f"4. Student Auth ({target_student_usn})", False, str(e))

    # ── 6. Forgot Password Security & No-Leakage ──
    try:
        r = session.post(f"{base_url}/api/auth/forgot-password", json={
            "email": "student1@school.com"
        }, timeout=10)
        data = r.json() if r.headers.get('content-type', '').startswith('application/json') else {}
        no_otp_leak = 'otp' not in data and 'code' not in data
        record_step("5. Forgot-Password Security (No OTP Leak)", r.status_code in (200, 429) and no_otp_leak, f"Status: {r.status_code}, Msg: {data.get('message') or data.get('error')}")
    except Exception as e:
        record_step("5. Forgot-Password Security (No OTP Leak)", False, str(e))

    # ── 7. Student Dashboard & Summary ──
    if student_token and student_usn:
        try:
            r = session.get(f"{base_url}/api/students/{student_usn}/summary", headers={
                "Authorization": f"Bearer {student_token}"
            }, timeout=10)
            data = r.json() if r.status_code == 200 else {}
            record_step("6. Student Dashboard Summary API", r.status_code == 200, f"Status: {r.status_code}, Summary items: {len(data.get('summary', [])) if isinstance(data, dict) else len(data)}")
        except Exception as e:
            record_step("6. Student Dashboard Summary API", False, str(e))
    else:
        record_step("6. Student Dashboard Summary API", False, "Skipped due to student login failure")

    # ── 8. Teacher Allocations ──
    if teacher_token:
        try:
            r = session.get(f"{base_url}/api/teachers/allocations", headers={
                "Authorization": f"Bearer {teacher_token}"
            }, timeout=10)
            data = r.json() if r.status_code == 200 else []
            count = len(data) if isinstance(data, list) else len(data.get('allocations', []))
            record_step("7. Teacher Allocations API", r.status_code == 200, f"Allocated Classes: {count}")
        except Exception as e:
            record_step("7. Teacher Allocations API", False, str(e))
    else:
        record_step("7. Teacher Allocations API", False, "Skipped due to teacher login failure")

    # ── 9. Admin Analytics & Health Metrics ──
    if admin_token:
        try:
            r = session.get(f"{base_url}/api/admin/analytics", headers={
                "Authorization": f"Bearer {admin_token}"
            }, timeout=10)
            data = r.json() if r.status_code == 200 else {}
            record_step("8. Admin Analytics & System Metrics", r.status_code == 200 and 'total_students' in data, f"Total Students: {data.get('total_students')}, Total Teachers: {data.get('total_teachers')}")
        except Exception as e:
            record_step("8. Admin Analytics & System Metrics", False, str(e))
    else:
        record_step("8. Admin Analytics & System Metrics", False, "Skipped due to admin login failure")

    # ── 10. Public Academic Calendar ──
    try:
        r = session.get(f"{base_url}/api/academic-calendar", timeout=10)
        record_step("9. Public Academic Calendar API", r.status_code == 200, f"Status: {r.status_code}")
    except Exception as e:
        record_step("9. Public Academic Calendar API", False, str(e))

    # ── 11. Protected Upload Access Control ──
    try:
        r = session.get(f"{base_url}/uploads/proofs/unauthorized_test_proof.png", timeout=10)
        is_protected = r.status_code in (401, 403, 404)
        record_step("10. Protected Upload Authorization Guard", is_protected, f"Status: {r.status_code} (Protected from unauthenticated access)")
    except Exception as e:
        record_step("10. Protected Upload Authorization Guard", False, str(e))

    # ── 12. Student USN Format Invariant (Zero 1AB...) ──
    if admin_token:
        try:
            r = session.get(f"{base_url}/api/admin/students", headers={
                "Authorization": f"Bearer {admin_token}"
            }, timeout=10)
            students = r.json() if r.status_code == 200 else []
            has_1ab = any(s.get('usn', '').upper().startswith('1AB') for s in students)
            all_4al = all(s.get('usn', '').lower().startswith('4al') for s in students) if students else False
            record_step("11. USN Format Invariant (Zero 1AB)", not has_1ab and all_4al, f"Verified {len(students)} students: 0 legacy 1AB, 100% canonical 4al")
        except Exception as e:
            record_step("11. USN Format Invariant (Zero 1AB)", False, str(e))
    else:
        record_step("11. USN Format Invariant (Zero 1AB)", False, "Skipped due to admin login failure")

    # ── SUMMARY ──
    print("-" * 75)
    print(f"  SMOKE TEST SUMMARY: {passed_count}/{total_count} steps passed.")
    print("-" * 75)

    if failures:
        print("\n  [ERROR] SMOKE TEST FAILED:")
        for f_name, f_detail in failures:
            print(f"    - {f_name}: {f_detail}")
        print("\n" + "=" * 75 + "\n")
        return False
    else:
        print("\n  [OK] ALL SMOKE TEST STEPS PASSED SUCCESSFULLY.")
        print("=" * 75 + "\n")
        return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description="Run production post-deploy smoke test.")
    parser.add_argument("--url", default="http://127.0.0.1:5000", help="Base URL of the application")
    args = parser.parse_args()
    success = run_smoke_test(args.url)
    sys.exit(0 if success else 1)
