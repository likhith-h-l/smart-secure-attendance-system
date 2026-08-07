// attendance.js
// Attendance marking controllers

function openProofModal(encodedData) {
    const modal = document.getElementById('proof-modal');
    if (!modal) return;
    
    let r;
    if (encodedData && typeof encodedData === 'object') {
        r = encodedData;
    } else {
        try {
            r = JSON.parse(decodeURIComponent(atob(encodedData)));
        } catch(e) {
            console.error("Failed to parse proof data", e);
            return;
        }
    }
    
    const token = getToken();
    const url = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
    
    const body = document.getElementById('proof-modal-body');
    const downloadBtn = document.getElementById('proof-modal-download');
    const fullscreenBtn = document.getElementById('proof-modal-fullscreen');
    
    if (downloadBtn) downloadBtn.href = url;
    if (fullscreenBtn) fullscreenBtn.href = url;
    
    // Populate Metadata
    const elStudent = document.getElementById('proof-modal-student');
    const elUsn = document.getElementById('proof-modal-usn');
    const elDate = document.getElementById('proof-modal-date');
    const elUploaded = document.getElementById('proof-modal-uploaded');
    const elStatusContainer = document.getElementById('proof-modal-status-container');
    const actionTeacher = document.getElementById('proof-modal-teacher-actions');
    
    if (elStudent) elStudent.textContent = r.student_name || 'You';
    if (elUsn) elUsn.textContent = r.student_usn || '';
    if (elDate) {
        elDate.textContent = r.date ? new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '';
    }
    
    const uploadTime = r.proof_uploaded_at ? new Date(r.proof_uploaded_at).toLocaleString() : 'Unknown';
    if (elUploaded) elUploaded.textContent = uploadTime;
    
    // Status Badge
    if (elStatusContainer) {
        const status = (r.proof_status || 'pending').toLowerCase();
        if (status === 'approved') {
            elStatusContainer.innerHTML = `<span class="badge-approved" style="font-size: 0.85rem;">Approved</span>`;
        } else if (status === 'rejected') {
            elStatusContainer.innerHTML = `<span class="badge-rejected" style="font-size: 0.85rem;">Rejected</span>`;
        } else {
            elStatusContainer.innerHTML = `<span class="badge-pending" style="font-size: 0.85rem;">Pending Review</span>`;
        }
    }
    
    // Actions - Only show if teacher/admin
    if (actionTeacher) {
        const role = localStorage.getItem('role') || 'student';
        const status = (r.proof_status || 'pending').toLowerCase();
        if ((role === 'teacher' || role === 'admin') && status === 'pending') {
            actionTeacher.style.display = 'flex';
            const approveBtn = document.getElementById('proof-modal-approve-btn');
            const rejectBtn = document.getElementById('proof-modal-reject-btn');
            
            if (approveBtn) approveBtn.onclick = () => { closeProofModal(); updateAttendance(r.id, 'approved'); _lastTeacherNotifJson = null; initTeacherDashboard(); };
            if (rejectBtn) rejectBtn.onclick = () => { closeProofModal(); openRejectionModal(r.id); _lastTeacherNotifJson = null; initTeacherDashboard(); };
        } else {
            actionTeacher.style.display = 'none';
        }
    }
    
    const lowerUrl = url.toLowerCase();
    const isPdf = lowerUrl.endsWith('.pdf');
    const isImage = lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.png');
    
    // Initial loading state
    const spinnerHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--text-muted); height:100%;">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-modal 1s linear infinite; margin-bottom:12px;">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle>
                <path d="M12 2v4"></path>
            </svg>
            <p style="margin:0;">Loading proof...</p>
        </div>
    `;
    
    const errorHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--accent-red); height:100%; text-align:center; padding: 20px;">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:12px;">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <h4 style="margin:0 0 8px 0;">Proof file not found.</h4>
            <p style="margin:0 0 16px 0; color:var(--text-muted); font-size:0.9rem;">The file may have been moved, deleted, or is temporarily unavailable.</p>
            <button class="btn btn-outline" onclick="openProofModal('${encodedData}')">Retry Loading</button>
        </div>
    `;

    body.innerHTML = spinnerHtml;
    
    if (!document.getElementById('spinner-style-modal')) {
        const style = document.createElement('style');
        style.id = 'spinner-style-modal';
        style.innerHTML = `@keyframes spin-modal { 100% { transform: rotate(360deg); } }`;
        document.head.appendChild(style);
    }

    if (isImage) {
        const img = new Image();
        img.onload = () => {
            body.innerHTML = '';
            img.style.maxWidth = '100%';
            img.style.maxHeight = '100%';
            img.style.objectFit = 'contain';
            img.style.borderRadius = '4px';
            body.appendChild(img);
        };
        img.onerror = () => {
            body.innerHTML = errorHtml;
        };
        img.src = url;
    } else if (isPdf) {
        fetch(url, { method: 'HEAD' })
            .then(res => {
                if (res.ok) {
                    body.innerHTML = `<iframe src="${url}" style="width:100%; height:100%; border:none;"></iframe>`;
                } else {
                    body.innerHTML = errorHtml;
                }
            })
            .catch(() => {
                body.innerHTML = errorHtml;
            });
    } else {
        body.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%;">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom: 12px; opacity: 0.5;">
                    <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>
                    <polyline points="13 2 13 9 20 9"></polyline>
                </svg>
                <p>Preview not available. Please download the file.</p>
            </div>
        `;
    }
    
    modal.style.display = 'flex';
}

function closeProofModal() {
    const modal = document.getElementById('proof-modal');
    if (modal) {
        modal.style.display = 'none';
        const body = document.getElementById('proof-modal-body');
        if (body) body.innerHTML = ''; // Clear iframe/img to stop loading
    }
}

async function uploadProof(event, subjectId, dateStr, attendanceId = null) {
    event.preventDefault();
    const form = event.target;
    const fileInput = form.querySelector('input[type="file"]');
    const file = fileInput.files[0];
    const btn = form.querySelector('button');

    if (!file) return;

    // Client-side validation
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
        alert('Only JPG, PNG, or PDF allowed');
        return;
    }

    if (file.type === 'application/pdf') {
        if (file.size > 10 * 1024 * 1024) {
            alert('PDF must be under 10MB');
            return;
        }
    } else {
        if (file.size > 2 * 1024 * 1024) {
            alert('Image must be under 2MB');
            return;
        }
    }

    btn.disabled = true;
    btn.textContent = 'Uploading...';

    const formData = new FormData();
    formData.append('subject_id', subjectId);
    formData.append('date', dateStr);
    if (attendanceId) {
        formData.append('attendance_id', attendanceId);
    }
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/attendance/upload-proof`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Upload failed');
        
        alert('Proof uploaded successfully!');
        _lastTeacherNotifJson = null; // Invalidate teacher cache
        initStudentDashboard(); // Refresh
    } catch (error) {
        alert(error.message);
        btn.disabled = false;
        btn.textContent = 'Upload Proof';
    }
}

async function loadStudentsForAttendance() {
    const semSelect = document.getElementById('semester-select');
    const subSelect = document.getElementById('subject-select');
    
    const semesterVal = semSelect ? semSelect.value : null;
    const subjectId = subSelect ? subSelect.value : null;

    const dateVal = document.getElementById('attendance-date').value;
    if (!semesterVal) { alert('Please select a semester'); return; }
    if (!subjectId) { alert('Please select a subject'); return; }
    if (!dateVal) { alert('Please select a date'); return; }
    
    const startTimeVal = document.getElementById('start-time').value;
    const endTimeVal = document.getElementById('end-time').value;

    if (!startTimeVal) { alert('Please select a start time'); return; }
    if (!endTimeVal) { alert('Please select an end time'); return; }
    if (startTimeVal >= endTimeVal) { alert('End Time must be after Start Time'); return; }

    const container = document.getElementById('attendance-form-container');
    const list = document.getElementById('student-attendance-list');
    const successEl = document.getElementById('mark-success');

    // Show loading state
    list.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Loading students...</div>';
    successEl.style.display = 'none';
    container.style.display = 'block';

    // ── Single call: returns students pre-merged with their saved status ──
    // If attendance was already saved for this subject+date, each student
    // gets their real status back.  Otherwise defaults to "present".
    let studentsWithStatus;
    try {
        const selectedOption = subSelect.options[subSelect.selectedIndex];
        const componentVal = selectedOption ? selectedOption.dataset.component : '';
        
        let checkUrl = `/teachers/check-session-exists?subject_id=${subjectId}&semester=${encodeURIComponent(semesterVal)}&date=${dateVal}&start_time=${startTimeVal}&end_time=${endTimeVal}`;
        if (componentVal) checkUrl += `&attendance_component=${componentVal}`;
        
        const checkData = await apiRequest(checkUrl);
        if (checkData.already_exists) {
            const proceed = await new Promise(resolve => {
                const modalHtml = `
                <div id="duplicate-session-modal" style="position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); display: flex; justify-content: center; align-items: center; z-index: 10000;">
                    <div style="background: white; padding: 24px; border-radius: 8px; width: 400px; max-width: 90%; box-shadow: 0 10px 25px rgba(0,0,0,0.2);">
                        <h3 style="margin-top: 0; color: #1f2937;">Attendance Already Exists</h3>
                        <p style="color: #4b5563; margin-bottom: 20px;">Attendance for this session was already marked by <strong>${checkData.teacher_name}</strong>.</p>
                        <div style="display: flex; flex-direction: column; gap: 10px;">
                            <button id="dup-btn-edit" class="btn btn-primary" style="width: 100%;">Continue Editing</button>
                            <button id="dup-btn-cancel" class="btn btn-outline" style="width: 100%;">Cancel</button>
                        </div>
                    </div>
                </div>`;
                document.body.insertAdjacentHTML('beforeend', modalHtml);
                
                document.getElementById('dup-btn-edit').onclick = () => {
                    document.getElementById('duplicate-session-modal').remove();
                    resolve(true);
                };
                document.getElementById('dup-btn-cancel').onclick = () => {
                    document.getElementById('duplicate-session-modal').remove();
                    resolve(false);
                };
            });
            if (!proceed) {
                list.innerHTML = '';
                container.style.display = 'none';
                return;
            }
        }

        let url = `/teachers/students-with-attendance?subject_id=${subjectId}&semester=${encodeURIComponent(semesterVal)}&date=${dateVal}&start_time=${startTimeVal}&end_time=${endTimeVal}`;
        if (componentVal) {
            url += `&attendance_component=${componentVal}`;
        }
        studentsWithStatus = await apiRequest(url);
    } catch (e) {
        list.innerHTML = `<div style="padding:20px;color:var(--accent-red)">
            Failed to load students: ${e.message}
        </div>`;
        console.error('loadStudentsForAttendance error:', e);
        return;
    }

    // Also refresh the global studentsList so submitAttendance stays in sync
    studentsList = studentsWithStatus;

    list.innerHTML = studentsWithStatus.map(s => {
        const status = s.status || 'present';
        const presentActive = status === 'present' ? 'present-active' : '';
        const absentActive  = status === 'absent'  ? 'absent-active'  : '';

        return `
        <div class="student-attendance-item" data-student-id="${s.id}">
            <div class="student-info">
                <div class="avatar">${s.name.charAt(0)}</div>
                <span>${s.name} <small style="color:var(--text-muted)">${s.usn}</small></span>
            </div>
            <div class="toggle-group">
                <button class="toggle-btn ${presentActive}" onclick="toggleStatus(this, '${s.id}', 'present')">Present</button>
                <button class="toggle-btn ${absentActive}"  onclick="toggleStatus(this, '${s.id}', 'absent')">Absent</button>
            </div>
        </div>
        `;
    }).join('');
}

function markAll(status) {
    const items = document.querySelectorAll('.student-attendance-item');
    items.forEach(item => {
        const buttons = item.querySelectorAll('.toggle-btn');
        buttons.forEach(b => b.className = 'toggle-btn');
        if (status === 'present') {
            buttons[0].classList.add('present-active');
        } else {
            buttons[1].classList.add('absent-active');
        }
    });
}

async function submitAttendance() {
    const semSelect = document.getElementById('semester-select');
    const subSelect = document.getElementById('subject-select');
    
    const semesterVal = semSelect ? semSelect.value : null;
    const subjectId = subSelect ? subSelect.value : null;

    const dateVal = document.getElementById('attendance-date').value;
    if (!semesterVal) { alert('Please select a semester'); return; }
    if (!subjectId) { alert('Please select a subject'); return; }
    if (!dateVal) { alert('Please select a date'); return; }

    const startTimeVal = document.getElementById('start-time').value;
    const endTimeVal = document.getElementById('end-time').value;
    if (!startTimeVal || !endTimeVal) { alert('Start and End time are required'); return; }
    if (startTimeVal >= endTimeVal) { alert('End Time must be after Start Time'); return; }

    const records = [];
    document.querySelectorAll('.student-attendance-item').forEach(item => {
        const studentId = item.dataset.studentId;
        const presentBtn = item.querySelector('.toggle-btn:first-child');
        const status = presentBtn.classList.contains('present-active') ? 'present' : 'absent';
        records.push({ student_id: studentId, status });
    });

    if (records.length === 0) { alert('No students to mark'); return; }

    const submitBtn = document.getElementById('submit-attendance-btn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Submitting…';

    try {
        const selectedOption = subSelect.options[subSelect.selectedIndex];
        const componentVal = selectedOption ? selectedOption.dataset.component : '';

        const payload = {
            subject_id: parseInt(subjectId),
            semester: semesterVal,
            date: dateVal,
            start_time: startTimeVal,
            end_time: endTimeVal,
            students: records
        };
        if (componentVal) {
            payload.attendance_component = componentVal;
        }

        const data = await apiRequest('/attendance/mark-attendance', 'POST', payload);

        // Show success
        document.getElementById('attendance-form-container').style.display = 'none';
        const successEl = document.getElementById('mark-success');
        successEl.style.display = 'flex';
        document.getElementById('success-details').textContent =
            `${data.records.length} records saved for ${dateVal}`;
    } catch (error) {
        alert('Error: ' + error.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Submit Attendance';
    }
}

async function updateAttendanceStatus(attendanceId, action) {
    if (action === 'rejected') {
        currentRejectionAttendanceId = attendanceId;
        document.getElementById('rejection-reason').value = '';
        document.getElementById('rejection-modal').style.display = 'flex';
        return;
    }

    if (!confirm(`Are you sure you want to approve this proof?`)) return;

    try {
        const data = await apiRequest('/attendance/update-attendance', 'POST', {
            attendance_id: attendanceId,
            action: action
        });
        const toastMsg = action === 'approved' ? 'Proof approved successfully.' : 'Proof rejected successfully.';
        if (typeof showToast === 'function') {
            showToast(toastMsg, 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(toastMsg, 'success');
        } else {
            alert(toastMsg);
        }
        if (typeof removeNotification === 'function') {
            removeNotification({ attendance_id: attendanceId, id: attendanceId });
        }
        _lastTeacherNotifJson = null;
        if (typeof filterRecords === 'function') filterRecords(); // Refresh the list
        if (typeof loadHomeData === 'function') loadHomeData(); // Refresh dashboard
    } catch (error) {
        if (typeof showToast === 'function') {
            showToast(error.message || 'Error updating attendance', 'error');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(error.message || 'Error updating attendance', 'error');
        } else {
            alert('Error updating attendance: ' + error.message);
        }
    }
}

function printAttendance() {
    const tbody = document.getElementById('view-records-tbody');
    if (!tbody || tbody.innerHTML.includes('No records found') || tbody.innerHTML.includes('Select a subject')) {
        alert('No records to print.');
        return;
    }
    
    // Get filters
    const subjectId = document.getElementById('view-subject').value;
    const startVal = document.getElementById('view-start-date') ? document.getElementById('view-start-date').value : document.getElementById('view-date')?.value;
    const endVal = document.getElementById('view-end-date') ? document.getElementById('view-end-date').value : '';
    const classVal = document.getElementById('view-class') ? document.getElementById('view-class').value : '';
    const componentVal = document.getElementById('view-component') ? document.getElementById('view-component').value : '';
    const user = getCurrentUser();
    const isValAdmin = user && user.role === 'admin';
    
    let url = isValAdmin 
        ? `${API_BASE}/admin/attendance-report-data?`
        : `${API_BASE}/teachers/attendance-report-data?`;
        
    if (subjectId) url += `subject_id=${subjectId}&`;
    if (startVal) url += `start_date=${startVal}&`;
    if (endVal) url += `end_date=${endVal}&`;
    if (componentVal) url += `attendance_component=${encodeURIComponent(componentVal)}&`;
    if (classVal) {
        if (isValAdmin) {
            url += `semester=${encodeURIComponent(classVal)}&`;
        } else {
            url += `class=${encodeURIComponent(classVal)}&`;
        }
    }

    const token = getToken();
    
    // Disable print button temporarily if we have one
    const printBtn = document.querySelector('button[onclick="printAttendance()"]');
    const originalText = printBtn ? printBtn.innerHTML : '';
    if (printBtn) printBtn.innerHTML = 'Loading...';

    fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => {
            if (printBtn) printBtn.innerHTML = originalText;
            
            if (data.error) {
                alert('Error loading print data: ' + data.error);
                return;
            }

            // Populate Print Header
            document.getElementById('print-heading').textContent = `Attendance List (${data.date_range})`;
            document.getElementById('print-sub-details').textContent = `Subject: ${data.subject_text}  |  Class: ${data.class_text}`;
            document.getElementById('print-generated-info').textContent = `Generated: ${data.generated_time}`;

            // Set columns
            const printContainer = document.getElementById('print-container');
            if (printContainer) {
                const thead = printContainer.querySelector('thead');
                if (thead) {
                    thead.innerHTML = `
                        <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">USN</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Student Name</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">From Date</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">To Date</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Total Classes</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attended Classes</th>
                            <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attendance Percentage</th>
                        </tr>
                    `;
                }
            }

            const printTbody = document.getElementById('print-table-tbody');
            printTbody.innerHTML = '';

            data.students.forEach(student => {
                const tr = document.createElement('tr');
                const lowAttendance = parseFloat(student.percentage) < 80.0;
                if (lowAttendance) {
                    tr.style.backgroundColor = '#fee2e2';
                    tr.style.color = '#991b1b';
                }
                const cellStyle = lowAttendance ? 'background-color: #fee2e2; color: #991b1b;' : '';
                
                tr.innerHTML = `
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.usn}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; ${cellStyle}">${student.name}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.from_date}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.to_date}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.total_classes}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.attended_classes}</td>
                    <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-weight: 600; ${cellStyle}">${student.percentage}%</td>
                `;
                printTbody.appendChild(tr);
            });

            const card2 = document.getElementById('print-stat-attended');
            if (card2 && card2.parentElement) {
                card2.parentElement.style.display = 'block';
            }
            document.getElementById('print-stat-total').textContent = data.total_students;
            document.getElementById('print-stat-attended').textContent = data.total_classes_avg;
            document.getElementById('print-stat-percentage').textContent = \`\${data.average_attendance}%\`;

            window.print();
        })
        .catch(err => {
            if (printBtn) printBtn.innerHTML = originalText;
            alert('Error generating print report: ' + err.message);
        });
}

function openApproveProofs() {
    // Scroll to notifications or open the dropdown
    const bellBtn = document.getElementById('teacher-notif-bell-btn');
    if (bellBtn) {
        bellBtn.click();
    } else {
        alert('Check the notification bell for pending proofs.');
    }
}



function renderPendingProofs(proofs) {
    const list = document.getElementById('pending-proofs-list');
    const badge = document.getElementById('pending-count-badge');
    if (!list) return;

    if (badge) {
        badge.textContent = proofs.length;
        badge.style.background = proofs.length > 0 ? 'var(--accent-purple)' : '#94a3b8';
    }

    if (proofs.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No pending proof approvals</div>`;
        return;
    }

    list.innerHTML = proofs.map(p => {
        const mockRecord = {
            id: p.attendance_id,
            student_id: p.student_id,
            student_name: p.student_name,
            student_usn: p.usn,
            subject_name: p.subject,
            date: p.date,
            proof_file: p.proof_file,
            proof_status: 'pending',
            proof_uploaded_at: p.uploaded_at
        };
        const encodedData = btoa(encodeURIComponent(JSON.stringify(mockRecord)));
        const uploadDateStr = p.uploaded_at ? timeAgo(p.uploaded_at) : formatDate(p.date);

        return `
        <div class="proof-approval-card" id="proof-card-${p.attendance_id}">
            <div class="proof-card-info">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                    <span class="proof-card-name">${p.student_name}</span>
                    <span class="status-pill pending" style="padding: 2px 8px; font-size: 0.7rem; font-weight: 700;">Pending</span>
                </div>
                <div class="proof-card-meta">
                    <strong>Subject:</strong> ${p.subject} <br>
                    <strong>Date of Absence:</strong> ${formatDate(p.date)} <br>
                    <strong>Uploaded:</strong> ${uploadDateStr}
                </div>
                <div style="margin-top: 8px;">
                    <a href="#" class="proof-link-text" onclick="openProofModal('${encodedData}'); return false;" style="font-size: 0.85rem; font-weight: 600; color: var(--accent-purple); display: inline-flex; align-items: center; gap: 4px;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        View Document
                    </a>
                </div>
            </div>
            <div class="proof-card-actions">
                <button class="btn-approve" onclick="quickApproveProof(${p.attendance_id})">Approve</button>
                <button class="btn-reject" onclick="quickRejectProof(${p.attendance_id})">Reject</button>
            </div>
        </div>
        `;
    }).join('');
}

async function quickApproveProof(attendanceId) {
    if (!confirm('Approve this proof? The student will be marked Present.')) return;
    try {
        const token = getToken();
        const res = await fetch(`${API_BASE}/attendance/update-attendance`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance_id: attendanceId, action: 'approved' })
        });
        const data = await res.json();
        if (res.ok) {
            const card = document.getElementById(`proof-card-${attendanceId}`);
            if (card) {
                card.style.opacity = '0';
                card.style.transform = 'translateX(20px)';
                card.style.transition = 'all 0.3s ease';
            }
            removeNotificationById(attendanceId);
            _lastTeacherNotifJson = null;
            setTimeout(() => {
                loadTeacherNotifications(true);
            }, 300);
            setTimeout(() => {
                loadHomeData();
                if (typeof filterRecords === 'function') filterRecords();
            }, 300);
        } else {
            alert('Error: ' + (data.error || 'Unknown error'));
        }
    } catch (e) {
        alert('Failed to approve proof.');
    }
}

function quickRejectProof(attendanceId) {
    if (typeof openRejectionModal === 'function') {
        openRejectionModal(attendanceId);
    } else {
        const reason = prompt('Reason for rejection:');
        if (!reason) return;
        submitRejectionById(attendanceId, reason);
    }
}

function updateAttendance(attendanceId, action) {
    updateAttendanceStatus(attendanceId, action);
}

function openCorrectionRequestModal(attId, subjectName, date) {
    document.getElementById('correction-attendance-id').value = attId;
    document.getElementById('correction-details-text').innerHTML = `
        <strong>Subject:</strong> ${subjectName}<br>
        <strong>Date:</strong> ${formatDate(date)}
    `;
    document.getElementById('student-correction-modal').style.display = 'flex';
}

function closeCorrectionModal() {
    document.getElementById('student-correction-modal').style.display = 'none';
}

async function submitCorrectionRequest(event) {
    event.preventDefault();
    const attendanceId = document.getElementById('correction-attendance-id').value;
    const reason = document.getElementById('correction-reason').value;
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/students/request-correction`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ attendance_id: attendanceId, reason })
        });
        
        let data;
        try {
            data = await response.json();
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast('Server returned an unexpected error.', 'error');
            } else {
                alert('Server returned an unexpected error.');
            }
            return;
        }

        if (!response.ok || data.success === false || data.error) {
            const errorMsg = data.message || data.error || 'Failed to submit correction request';
            if (typeof showToast === 'function') {
                showToast(errorMsg, 'error');
            } else {
                alert(errorMsg);
            }
            return;
        }

        if (typeof showToast === 'function') {
            showToast('Correction request submitted successfully.', 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast('Correction request submitted successfully.', 'success');
        } else {
            alert('Correction request submitted successfully.');
        }

        // Auto remove notification instantly from UI & update badge count
        if (typeof removeNotification === 'function') {
            removeNotification({ attendance_id: attendanceId, id: attendanceId });
        }

        // Immediately update the attendance row in the Student Dashboard UI to show Pending status
        const attRows = document.querySelectorAll(`tr[data-attendance-id="${attendanceId}"]`);
        attRows.forEach(row => {
            const actionCell = row.querySelector('td:last-child');
            if (actionCell) {
                actionCell.innerHTML = `<span class="badge-pending" style="display: inline-flex; align-items: center; gap: 4px; opacity: 0.7; cursor: not-allowed;" title="Correction request pending">🟡 Pending</span>`;
            }
        });

        // Update in-memory cached structures if present
        if (typeof allAttendanceRecords !== 'undefined' && Array.isArray(allAttendanceRecords)) {
            const rec = allAttendanceRecords.find(r => String(r.id) === String(attendanceId));
            if (rec) rec.correction_status = 'pending';
        }
        if (typeof attendanceObj !== 'undefined' && attendanceObj && attendanceObj.absent) {
            const rec = attendanceObj.absent.find(r => String(r.id) === String(attendanceId));
            if (rec) rec.correction_status = 'pending';
        }

        closeCorrectionModal();
        document.getElementById('correction-form').reset();
    } catch (e) {
        if (typeof showToast === 'function') {
            showToast(e.message || 'Failed to submit correction request', 'error');
        } else {
            alert(`Unable to submit correction request.\n\nReason:\n${e.message}`);
        }
    }
}

async function loadCorrectionsPage() {
    const tbody = document.getElementById('corrections-tbody');
    if (!tbody) return;
    try {
        const requests = await apiRequest('/teachers/correction-requests');
        allTeacherCorrectionRequests = requests;
        if (requests.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No correction requests found.</td></tr>';
            return;
        }
        tbody.innerHTML = requests.map(r => {
            let rowClass = '';
            if (r.status === 'approved') {
                rowClass = 'correction-row-approved';
            } else if (r.status === 'rejected') {
                rowClass = 'correction-row-rejected';
            }
            const oldStatus = r.old_status ? r.old_status.charAt(0).toUpperCase() + r.old_status.slice(1) : 'Absent';
            const newStatus = r.new_status ? r.new_status.charAt(0).toUpperCase() + r.new_status.slice(1) : 'Present';
            const teacherComment = r.teacher_comment || '—';

            let statusHtml = '';
            if (r.status === 'pending') {
                statusHtml = `
                    <div style="display:flex; gap:6px; align-items:center;">
                        <span class="status-badge pending">Pending</span>
                        <button class="btn-approve" onclick="openTeacherCorrectionReview(${r.id}, 'approve')">Approve</button>
                        <button class="btn-reject" onclick="openTeacherCorrectionReview(${r.id}, 'reject')">Reject</button>
                    </div>`;
            } else {
                const statusDisplay = r.status.charAt(0).toUpperCase() + r.status.slice(1);
                const reviewedInfo = r.reviewed_at ?
                    `<br><small style="color:#6B7280;font-size:0.72rem;">by ${r.reviewed_by_name || 'Teacher'} on ${new Date(r.reviewed_at).toLocaleDateString()}</small>` : '';
                statusHtml = `<span class="status-badge ${r.status}">${statusDisplay}</span>${reviewedInfo}`;
            }

            return `
            <tr class="${rowClass}" data-request-id="${r.id}">
                <td>${r.student_name}</td>
                <td>${r.student_usn}</td>
                <td>${r.subject_name}</td>
                <td>${new Date(r.date).toLocaleDateString()}</td>
                <td><span style="color:#EF4444;font-weight:600;">${oldStatus}</span> <span style="color:#6B7280;">→</span> <span style="color:#22C55E;font-weight:600;">${newStatus}</span></td>
                <td class="reason-cell" onclick="this.classList.toggle('clicked-reason')" style="cursor: pointer; transition: all 0.2s;" title="Click to highlight">${r.reason || 'No comments'}</td>
                <td>${statusHtml}</td>
                <td>${teacherComment}</td>
            </tr>`;
        }).join('');
    } catch (e) {
        console.error('Failed to load correction requests:', e);
    }
}

function openTeacherCorrectionReview(reqId, action) {
    const req = allTeacherCorrectionRequests.find(r => r.id === reqId);
    let detailsHtml = '';
    
    // Helper to format "09:00:00" to "09:00 AM"
    const formatTime = (timeStr) => {
        if (!timeStr) return '';
        const [hours, minutes] = timeStr.split(':');
        let h = parseInt(hours, 10);
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return `${h < 10 ? '0'+h : h}:${minutes} ${ampm}`;
    };

    if (req) {
        let periodDisplay = req.period_name && req.period_name !== 'N/A' ? req.period_name : 'N/A';
        if (req.start_time && req.end_time) {
            const formattedTime = `${formatTime(req.start_time)} - ${formatTime(req.end_time)}`;
            if (req.period_name && req.period_name !== 'N/A') {
                periodDisplay = `${req.period_name} (${formattedTime})`;
            } else {
                periodDisplay = formattedTime;
            }
        }
        
        detailsHtml = `
            <div style="background: var(--bg-hover, #f1f5f9); padding: 16px; border-radius: 8px; margin-bottom: 16px; font-size: 0.95rem; border: 1px solid var(--border-color, #e2e8f0); color: #222;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px;">
                    <div><strong>Student Name:</strong> ${req.student_name}</div>
                    <div><strong>USN:</strong> ${req.student_usn}</div>
                    <div><strong>Semester:</strong> ${req.semester || 'N/A'}</div>
                    <div><strong>Subject:</strong> ${req.subject_name}</div>
                    <div><strong>Date:</strong> ${new Date(req.date).toLocaleDateString()}</div>
                    <div><strong>Period & Time:</strong> ${periodDisplay}</div>
                </div>
                <div style="border-top: 1px solid var(--border-color, #e2e8f0); padding-top: 12px;">
                    <strong>Reason:</strong>
                    <div style="margin-top: 4px; color: #222; font-weight: normal; white-space: pre-wrap;">${req.reason || 'No reason provided'}</div>
                </div>
            </div>
        `;
    }

    let detailsContainer = document.getElementById('teacher-correction-details');
    if (!detailsContainer) {
        detailsContainer = document.createElement('div');
        detailsContainer.id = 'teacher-correction-details';
        const form = document.getElementById('teacher-correction-comment-form');
        form.parentNode.insertBefore(detailsContainer, form);
    }
    detailsContainer.innerHTML = detailsHtml;

    document.getElementById('teacher-correction-req-id').value = reqId;
    document.getElementById('teacher-correction-action').value = action;
    document.getElementById('teacher-correction-submit-btn').textContent = action === 'approve' ? 'Approve & Comment' : 'Reject & Comment';
    document.getElementById('teacher-correction-comment-modal').style.display = 'flex';
}

function closeTeacherCorrectionCommentModal() {
    document.getElementById('teacher-correction-comment-modal').style.display = 'none';
}

async function submitTeacherCorrectionReview(event) {
    event.preventDefault();
    const reqId = document.getElementById('teacher-correction-req-id').value;
    const action = document.getElementById('teacher-correction-action').value;
    const comment = document.getElementById('teacher-correction-comment').value;
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/teachers/correction-requests/${reqId}/review`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action, comment })
        });
        const res = await response.json();
        if (!response.ok) throw new Error(res.error || 'Failed to review request');
        
        const toastMsg = action === 'approve' ? 'Correction request approved successfully.' : 'Correction request rejected successfully.';
        if (typeof showToast === 'function') {
            showToast(toastMsg, 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(toastMsg, 'success');
        } else {
            alert(toastMsg);
        }

        // Immediately remove notification from Corrections tab & update badge count
        if (typeof removeNotification === 'function') {
            removeNotification({ proof_request_id: reqId, request_id: reqId, reference_id: reqId });
        }

        closeTeacherCorrectionCommentModal();
        document.getElementById('teacher-correction-comment-form').reset();
        loadCorrectionsPage();
        loadOverviewPage();
    } catch (e) {
        if (typeof showToast === 'function') {
            showToast(e.message || 'Failed to review request', 'error');
        } else {
            alert('Review Error: ' + e.message);
        }
    }
}

async function openProofModalById(attendanceId) {
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (dropdown && dropdown.style.display !== 'none') {
        toggleAdminNotifications();
    }
    try {
        const attendance = await apiRequest(`/attendance/${attendanceId}`);
        if (attendance) {
            openProofModal(attendance);
        }
    } catch (e) {
        alert('Failed to load proof details: ' + e.message);
    }
}
