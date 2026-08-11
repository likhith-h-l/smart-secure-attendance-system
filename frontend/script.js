/**
 * Attendance Management System — Frontend JavaScript
 * Handles API communication, login, and dashboard interactions.
 */

// ── Configuration ───────────────────────────────────────────────
const API_BASE = localStorage.getItem('BACKEND_URL') || (
    (window.location.port && window.location.port !== '5000') 
        ? 'http://localhost:5000/api' 
        : window.location.origin + '/api'
);

window.configureBackendUrl = function() {
    const current = localStorage.getItem('BACKEND_URL') || API_BASE;
    const val = prompt(
        "Configure Backend API URL:\n\n" +
        "Enter the full URL to the backend API (including /api)\n" +
        "Example: https://attendance-system.onrender.com/api\n\n" +
        "Leave empty and click OK to reset to default relative path.",
        current
    );
    if (val !== null) {
        const trimmed = val.trim();
        if (trimmed === "") {
            localStorage.removeItem('BACKEND_URL');
            alert("Reset to default relative API path.");
        } else {
            localStorage.setItem('BACKEND_URL', trimmed);
            alert("Backend URL configured to: " + trimmed);
        }
        window.location.reload();
    }
};

let _lastAdminNotifJson = null;

// ── Proof Modal Logic ───────────────────────────────────────────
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
    
    const elStudent = document.getElementById('proof-modal-student');
    const elUsn = document.getElementById('proof-modal-usn');
    const elCourseInfo = document.getElementById('proof-modal-course-info');
    const elDate = document.getElementById('proof-modal-date');
    const elPeriod = document.getElementById('proof-modal-period');
    const elAttStatus = document.getElementById('proof-modal-att-status');
    const elRemark = document.getElementById('proof-modal-remark');
    const elStatusContainer = document.getElementById('proof-modal-status-container');
    const actionTeacher = document.getElementById('proof-modal-teacher-actions');
    
    if (elStudent) elStudent.textContent = r.student_name || 'You';
    if (elUsn) elUsn.textContent = r.student_usn || '';
    if (elCourseInfo) elCourseInfo.textContent = `${r.subject_name || '-'} (Sem ${r.semester || '-'})`;
    if (elDate) {
        elDate.textContent = r.date ? new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '';
    }
    if (elPeriod) elPeriod.textContent = `Period: ${r.period_name || '-'}`;
    if (elAttStatus) {
        elAttStatus.textContent = `Marked: ${r.status || '-'}`;
        elAttStatus.className = `status-text ${r.status || ''}`;
    }
    if (elRemark) elRemark.textContent = r.additional_reason ? `"${r.additional_reason}"` : 'No remark provided';
    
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
        
        if (role === 'teacher' || role === 'admin') {
            actionTeacher.style.display = 'flex';
            const approveBtn = document.getElementById('proof-modal-approve-btn');
            const rejectBtn = document.getElementById('proof-modal-reject-btn');
            
            if (approveBtn && rejectBtn) {
                // Reset styling classes and disabled state
                approveBtn.className = 'btn btn-proof-approve';
                rejectBtn.className = 'btn btn-proof-reject';
                approveBtn.disabled = false;
                rejectBtn.disabled = false;
                
                // Set default handlers
                approveBtn.onclick = null;
                rejectBtn.onclick = null;

                if (status === 'pending') {
                    approveBtn.innerHTML = '✅ Approve';
                    rejectBtn.innerHTML = '❌ Reject';
                    
                    approveBtn.onclick = async () => { 
                        // Loading state
                        approveBtn.disabled = true;
                        rejectBtn.disabled = true;
                        approveBtn.innerHTML = 'Processing...';
                        rejectBtn.innerHTML = 'Processing...';
                        approveBtn.className = 'btn btn-proof-disabled';
                        rejectBtn.className = 'btn btn-proof-disabled';
                        
                        // Execute action
                        try {
                            await updateAttendance(r.id, 'approved'); 
                            _lastTeacherNotifJson = null; 
                            initTeacherDashboard();
                        } finally {
                            closeProofModal(); 
                        }
                    };
                    
                    rejectBtn.onclick = () => { 
                        // For reject, it opens another modal immediately
                        approveBtn.disabled = true;
                        rejectBtn.disabled = true;
                        approveBtn.innerHTML = 'Processing...';
                        rejectBtn.innerHTML = 'Processing...';
                        approveBtn.className = 'btn btn-proof-disabled';
                        rejectBtn.className = 'btn btn-proof-disabled';
                        
                        closeProofModal(); 
                        openRejectionModal(r.id); 
                        _lastTeacherNotifJson = null; 
                        initTeacherDashboard(); 
                    };
                } else if (status === 'approved') {
                    approveBtn.innerHTML = '✓ Approved';
                    approveBtn.disabled = true;
                    // Green disabled
                    
                    rejectBtn.innerHTML = 'Reject';
                    rejectBtn.className = 'btn btn-proof-disabled';
                    rejectBtn.disabled = true;
                } else if (status === 'rejected') {
                    approveBtn.innerHTML = 'Approve';
                    approveBtn.className = 'btn btn-proof-disabled';
                    approveBtn.disabled = true;
                    
                    rejectBtn.innerHTML = '✕ Rejected';
                    rejectBtn.disabled = true;
                    // Red disabled
                }
            }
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

// Global escape key listener for modals
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeProofModal();
        if (typeof closeRejectionModal === 'function') closeRejectionModal();
    }
});

// ── Utility Functions ───────────────────────────────────────────

/** Make an API request and return JSON response. */
async function apiRequest(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
    };

    // Attach auth token if available
    const token = getToken();
    if (token) {
        options.headers['Authorization'] = `Bearer ${token}`;
    }

    if (body) options.body = JSON.stringify(body);

    // Step 1: network fetch — catch connection-refused / CORS errors
    let response;
    try {
        response = await fetch(`${API_BASE}${endpoint}`, options);
    } catch (networkErr) {
        console.error('Network error on', endpoint, networkErr);
        throw new Error('Cannot reach the server. Is the Flask backend running?');
    }

    // Step 2: read body as text first so we never call .json() on an HTML page
    const rawText = await response.text();
    let data;
    try {
        data = JSON.parse(rawText);
    } catch (_) {
        // Server returned HTML (Flask error page / catch-all index.html)
        console.error(
            `Non-JSON response [HTTP ${response.status}] from ${method} ${endpoint}:`,
            rawText.substring(0, 400)
        );
        let customMsg = `Server returned a non-JSON response [HTTP ${response.status}]. Check the Flask console for Python errors.`;
        if (response.status === 404 && !window.location.origin.includes('localhost') && !window.location.origin.includes('127.0.0.1')) {
            customMsg = `API Endpoint not found (HTTP 404). Since you are hosted on Netlify, please click "Configure API Endpoint" at the bottom of the page to connect your backend API URL.`;
        }
        throw new Error(customMsg);
    }

    // Step 3: handle HTTP errors that came back as valid JSON
    if (!response.ok) {
        if (response.status === 401 && !endpoint.includes('/login')) {
            logout();
            return;
        }
        if (response.status === 403 && data.must_change_password) {
            window.location.href = 'change_password.html';
            return;
        }
        throw new Error(data.error || `Request failed [HTTP ${response.status}]`);
    }

    return data;
}


/** Get current user from localStorage. */
function getCurrentUser() {
    const user = localStorage.getItem('currentUser');
    return user ? JSON.parse(user) : null;
}

/** Save user to localStorage. */
function saveCurrentUser(user) {
    localStorage.setItem('currentUser', JSON.stringify(user));
}

/** Save auth token to localStorage. */
function saveToken(token) {
    localStorage.setItem('token', token);
}

/** Get auth token from localStorage. */
function getToken() {
    return localStorage.getItem('token');
}

/** Format a date string nicely. */
function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Format date string as DD/MM/YYYY. */
function formatDateDMY(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
}

function format12HourTime(timeStr) {
    if (!timeStr) return '';
    try {
        let [hours, minutes] = timeStr.split(':');
        hours = parseInt(hours, 10);
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12; 
        return `${hours}:${minutes} ${ampm}`;
    } catch(e) {
        return timeStr;
    }
}

function formatDateTime(isoStr) {
    if (!isoStr) return '—';
    try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        return d.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch(e) {
        return isoStr;
    }
}

/** Get today's date as YYYY-MM-DD. */
function getTodayStr() {
    return new Date().toISOString().split('T')[0];
}

// ════════════════════════════════════════════════════════════════
// LOGIN PAGE
// ════════════════════════════════════════════════════════════════

let selectedRole = 'student';

/** Toggle password visibility */
function togglePasswordVisibility(inputId, button) {
    const input = document.getElementById(inputId);
    const icon = button.querySelector('svg');
    if (input.type === 'password') {
        input.type = 'text';
        icon.innerHTML = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>';
    } else {
        input.type = 'password';
        icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
    }
}

/** Switch between student and teacher role tabs. */
function switchRole(role) {
    selectedRole = role;
    document.querySelectorAll('.role-card').forEach(tab => tab.classList.remove('active'));
    const activeTab = document.querySelector(`.role-card[data-role="${role}"]`);
    if (activeTab) activeTab.classList.add('active');

    const label = document.getElementById('username-label');
    const input = document.getElementById('username');
    if (label && input) {
        if (role === 'student') {
            label.textContent = 'Email or USN';
            input.placeholder = 'Enter your email or USN';
        } else {
            label.textContent = 'Email';
            input.placeholder = 'Enter your email';
        }
    }

    const demoCreds = document.getElementById('demo-creds');
    if (demoCreds) {
        if (role === 'teacher') {
            demoCreds.textContent = 'teacher1@school.com / teacher123';
        } else if (role === 'admin') {
            demoCreds.textContent = 'admin@school.com / admin123';
        } else {
            demoCreds.textContent = '4al22ic001 / student123';
        }
    }
}
window.switchRole = switchRole;

/** Handle login form submission. */
async function handleLogin(event) {
    event.preventDefault();
    const errorEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');

    const email = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
        errorEl.textContent = 'Please fill in all fields';
        errorEl.style.display = 'block';
        return;
    }

    btn.innerHTML = '<span>Signing in…</span>';
    btn.disabled = true;
    errorEl.style.display = 'none';

    try {
        const data = await apiRequest('/auth/login', 'POST', { email, password });
        const user = data.user;



        saveCurrentUser(user);
        saveToken(data.token);  // Store the auth token
        localStorage.setItem("role", user.role); // Optional (better method) from instructions

        // Redirect to appropriate dashboard
        if (user.role === 'admin') {
            window.location.href = 'admin_dashboard.html';
        } else if (user.role === 'teacher') {
            window.location.href = 'teacher_dashboard.html';
        } else {
            window.location.href = 'student_dashboard.html';
        }
    } catch (error) {
        errorEl.textContent = error.message;
        errorEl.style.display = 'block';
        btn.innerHTML = '<span>Sign In</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
        btn.disabled = false;
    }
}
window.handleLogin = handleLogin;

// ════════════════════════════════════════════════════════════════
// DASHBOARD SHARED
// ════════════════════════════════════════════════════════════════

/** Toggle sidebar on mobile/tablet with overlay backdrop and body scroll lock. */
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) {
        const isOpen = sidebar.classList.toggle('open');
        if (overlay) {
            overlay.classList.toggle('active', isOpen);
        }
        if (window.innerWidth <= 1024) {
            document.body.style.overflow = isOpen ? 'hidden' : '';
        }
    }
}

/** Close sidebar (used by overlay click, swipe, and nav item click on mobile/tablet). */
function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
    document.body.style.overflow = '';
}

/** Initialize mobile/tablet responsive interaction enhancements. */
document.addEventListener('DOMContentLoaded', function() {
    // Auto-close sidebar when a nav item is clicked on mobile/tablet
    document.querySelectorAll('.nav-item').forEach(function(item) {
        item.addEventListener('click', function() {
            if (window.innerWidth <= 1024) {
                closeSidebar();
            }
        });
    });

    // Close sidebar when clicking backdrop overlay
    const overlay = document.getElementById('sidebar-overlay');
    if (overlay) {
        overlay.addEventListener('click', closeSidebar);
    }

    // Touch swipe gestures for mobile sidebar drawer
    let touchStartX = 0;
    let touchStartY = 0;

    document.addEventListener('touchstart', function(e) {
        if (e.touches && e.touches.length === 1) {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }
    }, { passive: true });

    document.addEventListener('touchend', function(e) {
        if (!e.changedTouches || e.changedTouches.length === 0) return;
        const touchEndX = e.changedTouches[0].clientX;
        const touchEndY = e.changedTouches[0].clientY;
        const deltaX = touchEndX - touchStartX;
        const deltaY = touchEndY - touchStartY;

        // Horizontal swipe gesture check (only when horizontal movement > vertical movement)
        if (Math.abs(deltaX) > 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
            const sidebar = document.getElementById('sidebar');
            const isOpen = sidebar && sidebar.classList.contains('open');

            // Swipe right from left screen edge (< 40px) opens sidebar
            if (!isOpen && touchStartX < 40 && deltaX > 60 && window.innerWidth <= 1024) {
                toggleSidebar();
            }
            // Swipe left anywhere closes open sidebar
            else if (isOpen && deltaX < -60 && window.innerWidth <= 1024) {
                closeSidebar();
            }
        }
    }, { passive: true });

    // Handle screen resize across tablet / desktop breakpoints
    let resizeTimer;
    window.addEventListener('resize', function() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function() {
            if (window.innerWidth > 1024) {
                const sidebar = document.getElementById('sidebar');
                const overlay = document.getElementById('sidebar-overlay');
                if (sidebar) sidebar.classList.remove('open');
                if (overlay) overlay.classList.remove('active');
                document.body.style.overflow = '';
            }
            // Resize any active charts
            if (window.Chart) {
                Object.values(Chart.instances || {}).forEach(function(instance) {
                    if (instance && typeof instance.resize === 'function') {
                        instance.resize();
                    }
                });
            }
        }, 150);
    });
});

/** Show a specific content section. */
function showSection(name) {
    if (window.innerWidth <= 1024) {
        closeSidebar();
    }
    document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.page-section').forEach(s => s.style.display = 'none');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

    if (name === 'shortage') {
        const user = getCurrentUser();
        const sectionId = (user && user.role === 'admin') ? 'section-shortage' : 'attendance-shortage-page';
        const section = document.getElementById(sectionId);
        if (section) {
            section.style.display = '';
            section.classList.add('active');
        }
        const navItem = document.getElementById('nav-shortage');
        if (navItem) navItem.classList.add('active');
    } else {
        const section = document.getElementById(`section-${name}`);
        if (section) {
            section.classList.add('active');
            section.style.display = ''; // Reset inline display if it was hidden
        }
        const navItem = document.getElementById(`nav-${name}`);
        if (navItem) navItem.classList.add('active');
    }

    const dashboardName = document.body.dataset.dashboard || 'Dashboard';
    const config = window.PAGE_CONFIG || {};
    const titleText = (config[dashboardName] && config[dashboardName][name]) ? config[dashboardName][name] : (name.charAt(0).toUpperCase() + name.slice(1));

    const title = document.getElementById('page-title');
    if (title) {
        title.textContent = titleText;
        title.style.display = '';
    }

    document.title = `${titleText} - ${dashboardName}`;

    // Load data dynamically for certain sections
    if (name === 'shortage') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminShortageList === 'function') loadAdminShortageList();
        } else {
            if (typeof loadShortageCards === 'function') loadShortageCards();
        }
    } else if (name === 'settings') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminSettings === 'function') loadAdminSettings();
        }
    } else if (name === 'faculty-analytics') {
        if (typeof loadFacultyAnalyticsSection === 'function') loadFacultyAnalyticsSection();
    } else if (name === 'system-health') {
        if (typeof loadSystemHealth === 'function') loadSystemHealth();
        if (typeof loadSystemAuditLogs === 'function') loadSystemAuditLogs();
    } else if (name === 'mark') {
        if (typeof loadTeacherDashboardDropdowns === 'function') loadTeacherDashboardDropdowns();
    } else if (name === 'students') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminStudents === 'function') loadAdminStudents();
        } else {
            if (typeof loadStudentList === 'function') loadStudentList();
        }
    } else if (name === 'proofs') {
        if (typeof loadProofRequests === 'function') loadProofRequests();
    } else if (name === 'teachers') {
        if (typeof loadAdminTeachers === 'function') loadAdminTeachers();
    } else if (name === 'subjects') {
        if (typeof loadAdminSubjects === 'function') loadAdminSubjects();
    } else if (name === 'dashboard' || name === 'home') {
        if (typeof loadHomeData === 'function') loadHomeData();
        if (typeof loadTeacherTimetable === 'function' && document.body.dataset.dashboard === 'Teacher Dashboard') loadTeacherTimetable();
    } else if (name === 'change-requests') {
        if (typeof loadChangeRequests === 'function') loadChangeRequests();
    } else if (name === 'resources') {
        if (typeof loadResourcesPage === 'function') loadResourcesPage();
    } else if (name === 'corrections') {
        if (typeof loadCorrectionsPage === 'function') loadCorrectionsPage();
    } else if (name === 'overview') {
        if (typeof loadOverviewPage === 'function') loadOverviewPage();
    }
}

/** Logout the current user. */
async function logout() {
    try {
        await apiRequest('/auth/logout', 'POST');
    } catch (e) {
        console.error('Logout API call failed:', e);
    }
    localStorage.removeItem('currentUser');
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    window.location.href = 'index.html';
}

/** Set current date display. */
function setDateDisplay() {
    const el = document.getElementById('current-date');
    if (el) {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const now = new Date();
        const dayName = days[now.getDay()];
        const dayNum = now.getDate();
        const monthName = months[now.getMonth()];
        const year = now.getFullYear();
        el.textContent = `${dayName}, ${dayNum} ${monthName} ${year}`;
    }
}

// ════════════════════════════════════════════════════════════════
// STUDENT DASHBOARD
// ════════════════════════════════════════════════════════════════

window.initStudentDashboard = initStudentDashboard;
window.initTeacherDashboard = initTeacherDashboard;
window.initAdminDashboard = initAdminDashboard;

/** Initialize the student dashboard. */
async function initStudentDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'student') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('student-name').textContent = user.name;
    document.getElementById('student-avatar').textContent = user.name.charAt(0);
    setDateDisplay();

    try {
        // Fetch notifications → bell dropdown + warning banners
        loadNotifications(user.student_id);

        // Fetch overall analytics (ring chart + status banner)
        try {
            const analyticsData = await apiRequest(`/students/${user.student_id}/analytics`);
            renderAnalyticsBanner(analyticsData.analytics);
        } catch (e) {
            console.error('Failed to load analytics:', e);
        }

        // Fetch attendance summary
        const summaryData = await apiRequest(`/students/${user.student_id}/summary`);
        window.studentSummary = summaryData.summary;
        renderStudentStats(summaryData.summary);
        renderSubjectCards(summaryData.summary);
        renderAttendanceChart(summaryData.summary);   // ← bar chart

        // --- NEW FEATURE: Low Attendance Warnings ---
        try {
            await checkLowAttendance(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load low attendance warnings:', e);
        }

        // --- NEW FEATURE: Smart Insights ---
        try {
            await fetchAndRenderSmartInsights(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load smart insights:', e);
        }

        // Fetch attendance records
        const recordsData = await apiRequest(`/students/${user.student_id}/attendance`);
        renderStudentRecords(recordsData.attendance);

        // Handle redirects from student notifications to highlight the related record
        await handleStudentDashboardRedirect();

        // Fetch AI Prediction
        try {
            const predData = await apiRequest(`/students/${user.student_id}/prediction`);
            const curPct = predData.current_attendance;
            const projPct = predData.predicted_end_semester;
            const risk = predData.risk;

            document.getElementById('student-current-pct').textContent = curPct + '%';
            document.getElementById('student-projected-pct').textContent = projPct + '%';
            document.getElementById('student-risk-value').textContent = risk;
            if (document.getElementById('student-classes-remaining')) {
                document.getElementById('student-classes-remaining').textContent = predData.classes_remaining !== undefined ? predData.classes_remaining : '30';
            }

            const riskCard = document.getElementById('student-risk-card');
            const riskIcon = document.getElementById('student-risk-icon');
            if (riskCard && riskIcon) {
                if (risk === 'HIGH') {
                    riskCard.style.borderColor = '#ef4444';
                    riskIcon.style.color = '#ef4444';
                    riskIcon.style.background = '#fee2e2';
                } else if (risk === 'MEDIUM') {
                    riskCard.style.borderColor = '#f59e0b';
                    riskIcon.style.color = '#f59e0b';
                    riskIcon.style.background = '#fffbeb';
                } else {
                    riskCard.style.borderColor = '#10b981';
                    riskIcon.style.color = '#10b981';
                    riskIcon.style.background = '#ecfdf5';
                }
            }
        } catch (e) {
            console.error('Failed to load AI prediction:', e);
        }

        try {
            await renderStudentTrendChart(user.student_id);
        } catch (e) {
            console.error('Failed to load student trend chart:', e);
        }


    } catch (error) {
        console.error('Failed to load student data:', error);
    }
}

/** Check and display low attendance warnings using the new endpoint */
async function checkLowAttendance(studentId, summary) {
    const container = document.getElementById('low-attendance-warnings');
    if (!container) return;

    let html = '';
    
    // Loop through each subject from summary
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/attendance-status/${subjectId}`);
            if (data.low_attendance) {
                html += `
                <div style="background-color: #fee2e2; border-left: 5px solid #EC2938; color: #000000; padding: 15px; margin-bottom: 15px; border-radius: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); border: 1px solid #dc2626;">
                    <div style="font-weight: bold; font-size: 1.1rem; margin-bottom: 5px;">
                        ⚠️ ${subjectName}: Your attendance is below 75%. Please improve.
                    </div>
                    <div style="font-size: 0.95rem; color: #000000;">
                        Attendance: <strong>${data.attendance_percentage}%</strong> 
                        (Present: ${data.present_classes} / Total: ${data.total_classes})
                    </div>
                </div>`;
            }
        } catch (e) {
            console.error(`Error fetching status for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

/** Fetch and render smart insights for all subjects */
async function fetchAndRenderSmartInsights(studentId, summary) {
    const container = document.getElementById('smart-insights-container');
    if (!container) return;

    let html = '';
    
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/smart-insights/${subjectId}`);
            
            let colorHex, bgColor, icon;
            if (data.risk_level === 'HIGH RISK') {
                colorHex = '#EC2938'; bgColor = 'rgba(236, 41, 56, 0.1)'; icon = '⚠️';
            } else if (data.risk_level === 'MEDIUM RISK') {
                colorHex = '#f59e0b'; bgColor = 'rgba(245, 158, 11, 0.1)'; icon = '⚡';
            } else {
                colorHex = '#10b981'; bgColor = 'rgba(16, 185, 129, 0.1)'; icon = '✅';
            }
            
            html += `
                <div class="glass-card" style="border-left: 4px solid ${colorHex}; padding: 1rem; display: flex; flex-direction: column; gap: 0.5rem; background: ${bgColor}">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <strong style="font-size: 1.1rem; color: #000000;">${icon} ${subjectName}</strong>
                        <span style="color: #000000; font-weight: bold; font-size: 0.85rem; padding: 2px 8px; border-radius: 12px; background: rgba(0,0,0,0.08); border: 1px solid rgba(0,0,0,0.15); letter-spacing: 0.5px;">${data.risk_level}</span>
                    </div>
                    <div style="display: flex; gap: 1.5rem; color: #000000; font-size: 0.95rem;">
                        <span>Attendance: <strong style="color: #000000;">${data.attendance_percentage}%</strong></span>
                        <span>Required Classes: <strong style="color: #000000;">${data.required_classes}</strong></span>
                    </div>
                    <div style="color: #000000; font-size: 0.95rem; margin-top: 0.25rem;">
                        "${data.message}"
                    </div>
                </div>
            `;
        } catch (e) {
            console.error(`Failed to load smart insights for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

/** Toggle the notification bell dropdown and clear badge on open. */
function toggleNotifDropdown(event) {
    if (typeof window.toggleNotifDropdown === 'function' && window.toggleNotifDropdown !== toggleNotifDropdown) {
        return window.toggleNotifDropdown(event);
    }
    const dropdown = document.getElementById('notif-dropdown');
    if (!dropdown) return;

    const isVisible = dropdown.style.display !== 'none' && dropdown.style.display !== '';

    if (isVisible) {
        dropdown.style.display = 'none';
    } else {
        dropdown.style.display = 'block';
        clearNotifBadge();
        if (typeof window.loadNotifications === 'function') {
            window.loadNotifications();
        }
    }
}

/** Hide the notification badge and mark notifications as seen this session. */
// Helper for notification navigation with robust waiting logic
async function navigateToRecord({
    loadingFn,
    containerSelector,
    getRowFn,
    fallbackFn,
    markReadFn,
    targetId,
    notification,
    suppressAlert = false
}) {
    if (typeof loadingFn === 'function') {
        try {
            await loadingFn();
        } catch (e) {
            console.error("Loading function failed:", e);
        }
    }

    const hasRenderableContent = (container) => {
        if (!container) return false;

        const text = (container.textContent || '').trim();
        if (!text) return false;
        if (/loading/i.test(text)) return false;
        if (container.classList.contains('notif-empty') || container.classList.contains('home-loading')) return false;

        if (container.tagName === 'TBODY' || container.tagName === 'TABLE') {
            const rows = Array.from(container.querySelectorAll('tr')).filter(tr => {
                const trText = (tr.textContent || '').trim();
                return trText && !/loading/i.test(trText) && !tr.classList.contains('empty-cell');
            });
            return rows.length > 0;
        }

        const children = Array.from(container.children).filter(el => {
            const elText = (el.textContent || '').trim();
            return elText && !/loading/i.test(elText) && !el.classList.contains('home-loading') && !el.classList.contains('notif-empty');
        });

        return children.length > 0;
    };

    const startTime = Date.now();
    let targetElement = null;

    while (Date.now() - startTime < 5000) {
        const container = document.querySelector(containerSelector);
        if (container && hasRenderableContent(container)) {
            targetElement = getRowFn();
            if (targetElement) {
                break;
            }
        }
        await new Promise(r => setTimeout(r, 50));
    }

    const container = document.querySelector(containerSelector);
    let numberOfRows = 0;
    if (container) {
        numberOfRows = container.querySelectorAll('tr, .shortage-card, .proof-card, .notification-card').length;
    }

    if (!targetElement && typeof fallbackFn === 'function') {
        try {
            targetElement = await fallbackFn();
        } catch (e) {
            console.error("Fallback failed:", e);
        }
    }

    if (targetElement && targetElement !== true) {
        scrollToElementAndHighlight(targetElement, { offset: 100, duration: 3000 });

        if (typeof markReadFn === 'function') {
            await markReadFn();
        }
        return true;
    } else if (targetElement === true) {
        if (typeof markReadFn === 'function') {
            await markReadFn();
        }
        return true;
    } else {
        if (!suppressAlert) {
            alert("The related record could not be found.");
        }
        return false;
    }
}



function clearNotifBadge() {
    const badge = document.getElementById('notif-badge');
    if (badge) {
        badge.style.display = 'none';
        badge.textContent = '0';
    }
    // Persist across re-renders within this session
    sessionStorage.setItem('notif_seen', 'true');
}

// Close dropdown when clicking outside
document.addEventListener('click', (e) => {
    const wrap = document.getElementById('notif-bell-wrap');
    const dropdown = document.getElementById('notif-dropdown');
    if (wrap && dropdown && !wrap.contains(e.target)) {
        dropdown.style.display = 'none';
    }
    const tWrap  = document.getElementById('teacher-notif-bell-wrap');
    const tPanel = document.getElementById('teacher-notif-dropdown');
    if (tWrap && tPanel && !tWrap.contains(e.target)) {
        tPanel.style.display = 'none';
    }
});


/** Load notifications into student notification center */
async function loadNotifications(studentId) {
    if (typeof window.loadNotifications === 'function' && window.loadNotifications !== loadNotifications) {
        return window.loadNotifications(studentId);
    }
}

/** Render the animated ring-chart analytics banner. */
function renderAnalyticsBanner(analytics) {
    // Intentionally empty. Overall attendance percentage section was removed per requirements.
}

/** Render student stats cards. */
function renderStudentStats(summary) {
    if (!summary || summary.length === 0) return;

    let overallConducted = 0;
    let overallAttended = 0;
    let overallMissed = 0;

    summary.forEach(s => {
        const conducted = s.total_classes || 0;
        const attended = s.present || 0;
        const missed = Math.max(0, conducted - attended);

        overallConducted += conducted;
        overallAttended += attended;
        overallMissed += missed;
    });

    const overallPct = overallConducted > 0 ? Math.round((overallAttended / overallConducted) * 100) : 100;

    // Populate Cards
    const elConducted = document.getElementById('student-total-conducted');
    if (elConducted) elConducted.textContent = overallConducted;

    const elAttended = document.getElementById('student-total-attended');
    if (elAttended) elAttended.textContent = overallAttended;

    const elMissed = document.getElementById('student-total-missed');
    if (elMissed) elMissed.textContent = overallMissed;

    const elOverallPct = document.getElementById('student-overall-pct');
    if (elOverallPct) elOverallPct.textContent = overallPct + '%';

    // Populate Progress Circle
    const progressPath = document.getElementById('overall-progress-circle-path');
    const progressText = document.getElementById('overall-progress-circle-text');
    if (progressPath && progressText) {
        progressPath.setAttribute('stroke-dasharray', `${overallPct}, 100`);
        progressText.textContent = overallPct + '%';
    }

    // Toggle Shortage Alert Card (< 75%)
    const shortageAlert = document.getElementById('shortage-alert-card');
    if (shortageAlert) {
        if (overallPct < 75) {
            shortageAlert.style.display = 'flex';
        } else {
            shortageAlert.style.display = 'none';
        }
    }

    // Populate alert warning badge / banner
    const alertBanner = document.getElementById('student-shortage-alert-banner');
    if (alertBanner) {
        if (overallPct < 80) {
            alertBanner.innerHTML = `
                <div class="glass-card warning-banner" style="background: rgba(239, 68, 68, 0.1); border: 1px solid var(--accent-red); border-left: 5px solid var(--accent-red); padding: 16px 20px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 16px;">
                    <div style="background: rgba(239, 68, 68, 0.2); color: var(--accent-red); width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div>
                        <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #991B1B;">Critical Attendance Alert</h4>
                        <p style="margin: 4px 0 0; font-size: 0.85rem; color: #7F1D1D;">Your overall attendance is <strong>${overallPct}%</strong>, which is below the mandatory 80% threshold. Please upload proofs for your absences or contact your teacher immediately.</p>
                    </div>
                </div>
            `;
            alertBanner.style.display = 'block';
        } else {
            alertBanner.style.display = 'none';
            alertBanner.innerHTML = '';
        }
    }
}

/** Render subject-wise attendance cards. */
function renderSubjectCards(summary) {
    const container = document.getElementById('subject-cards');
    if (summary.length === 0) {
        container.innerHTML = '<div class="empty-state glass-card"><p>No attendance data available yet.</p></div>';
        return;
    }
    
    container.innerHTML = summary.map(s => {
        const pct = s.percentage;
        const TARGET = 0.75;
        let requiredClasses = 0;
        let message = "Your attendance is on track.";
        let riskLevel = "SAFE";
        let statusColor = "#059669"; // Soft green
        let bgColor = "#ecfdf5"; // Light green background
        
        if (s.total_classes === 0) {
            message = "No classes have been conducted yet.";
            riskLevel = "PENDING";
            statusColor = "#94a3b8"; 
            bgColor = "#f8fafc";
        } else if (pct < 75) {
            requiredClasses = Math.ceil((TARGET * s.total_classes - s.present) / (1 - TARGET));
            message = `Attend next ${requiredClasses} classes to reach 75%`;
            if (pct < 60) {
                riskLevel = "HIGH RISK";
                statusColor = "#EC2938"; 
                bgColor = "#fef2f2"; // Light red background
            } else {
                riskLevel = "WARNING";
                statusColor = "#d97706"; // Soft orange
                bgColor = "#fffbeb"; // Soft yellow/orange background
            }
        }
        
        const reqHtml = requiredClasses > 0 ? 
            `<span style="color: var(--text-muted); margin-left: 6px;">&bull; Req: ${requiredClasses}</span>` : '';
            
        return `
        <div class="subject-card glass-card" style="display: flex; flex-direction: column; gap: 12px; padding: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <h4 style="margin: 0; font-size: 1.1rem; color: var(--text-color); font-weight: 700;">${s.subject.name}</h4>
                    <div style="font-size: 0.85rem; color: var(--text-muted); margin-top: 4px;">
                        <span style="font-weight: 600; color: #000000;">${pct}%</span> ${reqHtml}
                    </div>
                </div>
                <span style="font-size: 0.7rem; font-weight: 700; padding: 4px 8px; border-radius: 6px; background: ${bgColor}; color: #000000; border: 1px solid ${statusColor}33; letter-spacing: 0.5px;">${riskLevel}</span>
            </div>
            
            <div style="font-size: 0.85rem; color: var(--text-secondary);">
                ${message}
            </div>
            
            <div style="height: 4px; background: var(--border-color); border-radius: 2px; position: relative; overflow: hidden; margin-top: 4px;">
                <div class="modern-progress-fill" style="width: 0%; height: 100%; border-radius: 2px; background: ${statusColor}; transition: width 1s cubic-bezier(0.22, 1, 0.36, 1);" data-target="${pct}"></div>
            </div>
        </div>`;
    }).join('');

    // Trigger smooth loading animations for the progress bars
    setTimeout(() => {
        const fills = container.querySelectorAll('.modern-progress-fill');
        fills.forEach(fill => {
            fill.style.width = fill.getAttribute('data-target') + '%';
        });
    }, 50);

    // Populate Subject-wise Attendance Breakdown Table
    const tbody = document.getElementById('student-subject-breakdown-tbody');
    if (tbody) {
        if (summary.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No attendance data available yet.</td></tr>';
        } else {
            let html = summary.map(s => {
                const statusText = s.percentage < 80 ? 'Shortage' : 'On Track';
                const statusColor = s.percentage < 80 ? '#EF4444' : '#10B981';
                const statusBg = s.percentage < 80 ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)';
                const statusBorder = s.percentage < 80 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)';
                return `
                <tr>
                    <td style="font-weight: 600; color: #2563EB;">${s.subject.name}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.total_classes}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.present}</td>
                    <td style="text-align: center; font-weight: 700; color: ${s.percentage < 80 ? '#EF4444' : '#10B981'};">${s.percentage}%</td>
                    <td style="text-align: center;">
                        <span style="font-size: 0.8rem; font-weight: 700; padding: 4px 10px; border-radius: 6px; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusBorder};">${statusText}</span>
                    </td>
                </tr>
                `;
            }).join('');
            
            tbody.innerHTML = html;
        }
    }
}

// ── Attendance Bar Chart (Chart.js) ────────────────────────────────────────

let _attendanceChart = null;  // keep reference to destroy on re-render

/** Render a Present vs Absent bar chart for all subjects using Chart.js. */
let _studentVisibleBarChart = null;
function renderAttendanceChart(summary) {
    const card = document.getElementById('analytics-chart-card');
    const canvas = document.getElementById('attendance-bar-chart');
    const visibleCanvas = document.getElementById('student-visible-bar-chart');
    if (!canvas) return;

    const labels  = summary.map(s => s.subject.name);
    const present = summary.map(s => s.present);
    const absent  = summary.map(s => s.absent);

    // Destroy previous instance to avoid "Canvas already in use" error
    if (_attendanceChart) { _attendanceChart.destroy(); _attendanceChart = null; }

    const chartConfig = {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Present',
                    data: present,
                    backgroundColor: 'rgba(16, 185, 129, 0.75)',   // green
                    borderColor:     'rgba(16, 185, 129, 1)',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                },
                {
                    label: 'Absent',
                    data: absent,
                    backgroundColor: 'rgba(236, 41, 56, 0.75)',    // red
                    borderColor:     '#EC2938',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 13 },
                        padding: 20,
                        usePointStyle: true,
                        pointStyle: 'rectRounded',
                    }
                }
            }
        }
    };

    _attendanceChart = new Chart(canvas, chartConfig);
    
    if (visibleCanvas) {
        if (_studentVisibleBarChart) { _studentVisibleBarChart.destroy(); }
        _studentVisibleBarChart = new Chart(visibleCanvas, chartConfig);
    }
}

/** Render attendance records table. */
function renderStudentRecords(attendanceObj) {
    const formatSubject = (r) => {
        if (typeof formatSubjectDisplay === 'function') {
            return formatSubjectDisplay(r);
        }
        let comp = r.attendance_component;
        if (!comp) {
            comp = (r.subject_type && r.subject_type.toLowerCase() === 'lab') ? 'Lab' : 'Theory';
        }
        return `${r.subject_name} (${comp})`;
    };

    const formatTeacher = (r) => {
        if (!r.teacher_name) return '-';
        return r.teacher_name.replace(/\s*\((Lab \+ Theory|Theory|Lab)\)\s*/gi, '').trim();
    };

    const presentTbody = document.getElementById('present-records-tbody');
    const absentTbody = document.getElementById('absent-records-tbody');
    const recentActivityTbody = document.getElementById('student-recent-activity-tbody');
    
    // --- Render Recent Activity ---
    if (recentActivityTbody) {
        let allRecords = [];
        if (attendanceObj.present) { allRecords = allRecords.concat(attendanceObj.present); }
        if (attendanceObj.absent) { allRecords = allRecords.concat(attendanceObj.absent); }
        allRecords.sort((a, b) => new Date(b.date) - new Date(a.date));
        const top5 = allRecords.slice(0, 5);
        if (top5.length === 0) {
            recentActivityTbody.innerHTML = '<tr><td colspan="3" style="text-align: center; color: #6B7280; padding: 16px 0;">No recent activity</td></tr>';
        } else {
            recentActivityTbody.innerHTML = top5.map(r => {
                const isPresent = r.status === 'present' || r.proof_status === 'approved';
                const badgeClass = isPresent ? 'present' : 'absent';
                const displayStatus = isPresent ? 'Present' : 'Absent';
                return `
                <tr>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; color: #475569; font-weight: 500;">${formatDate(r.date)}</td>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; color: #2563EB; font-weight: 600;">${formatSubject(r)}</td>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; text-align: center;">
                        <span class="status-badge ${badgeClass}" style="padding: 3px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600;">${displayStatus}</span>
                    </td>
                </tr>
                `;
            }).join('');
        }
    }
    
    // --- Render Present Records ---
    if (!attendanceObj.present || attendanceObj.present.length === 0) {
        presentTbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No present records found</td></tr>';
    } else {
        presentTbody.innerHTML = attendanceObj.present.map(r => {
            // Approved-absence records have status='absent' in the DB but
            // are shown here as 'Present' because proof was accepted.
            const displayStatus = r.proof_status === 'approved' ? 'present' : r.status;
            const timeSlot = (r.start_time && r.end_time) ? `${format12HourTime(r.start_time)} - ${format12HourTime(r.end_time)}` : 'Not Available';
            return `
            <tr>
                <td>${formatDate(r.date)}</td>
                <td>${formatSubject(r)}</td>
                <td>${formatTeacher(r)}</td>
                <td>${r.semester || '-'}</td>
                <td style="text-align: center;">
                    <div style="font-weight: 500; white-space: nowrap;">${timeSlot}</div>
                </td>
                <td><span class="status-badge present">${displayStatus}</span></td>
            </tr>
            `;
        }).join('');
    }

    // --- Render Absent Records ---
    if (!attendanceObj.absent || attendanceObj.absent.length === 0) {
        absentTbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No absent records found</td></tr>';
    } else {
        const currentUser = getCurrentUser();
        const isStudent = currentUser && currentUser.role === 'student';

        absentTbody.innerHTML = attendanceObj.absent.map(r => {
            // ── Proof Upload column ─────────────────────────────
            let proofUploadHtml = '—';
            if (!r.proof_file) {
                if (isStudent) {
                    // No proof uploaded yet — show upload form for students
                    proofUploadHtml = `
                        <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}', ${r.id})" style="display: flex; flex-direction: column; gap: 4px;">
                            <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                            <button type="submit" class="btn-upload">Upload Proof</button>
                        </form>
                    `;
                } else {
                    proofUploadHtml = '<span style="color: #9CA3AF; font-size: 0.85rem;">Not Uploaded</span>';
                }
            } else if (r.proof_status === 'rejected') {
                if (isStudent) {
                    // Proof was rejected — allow re-upload for students
                    proofUploadHtml = `
                        <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}', ${r.id})" style="display: flex; flex-direction: column; gap: 4px;">
                            <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                            <button type="submit" class="btn-upload">Re-upload</button>
                        </form>
                    `;
                } else {
                    proofUploadHtml = '<span style="color: #EF4444; font-size: 0.85rem;">Rejected</span>';
                }
            } else {
                // Proof uploaded and pending/approved
                const token = getToken();
                const fullProofUrl = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
                const encodedData = btoa(encodeURIComponent(JSON.stringify(r)));
                const isPdf = r.proof_file.toLowerCase().endsWith('.pdf');
                
                if (!isPdf) {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-img-container">
                                <img src="${fullProofUrl}" class="proof-thumb-img" />
                            </div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                } else {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-pdf-container">PDF</div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                }
            }

            // ── Proof Status column ─────────────────────────────
            let proofStatusHtml = '—';
            if (r.proof_status === "approved") {
                proofStatusHtml = `<span class="badge-approved">Approved</span>`;
            } else if (r.proof_status === "rejected") {
                proofStatusHtml = `<span class="badge-rejected">Rejected ❌</span>`;
            } else if (r.proof_status === "pending") {
                proofStatusHtml = `<span class="badge-pending">Pending</span>`;
            }

            // ── Remarks & Decision Date columns ────────────────
            let teacherRemarks = '—';
            let decisionDate = '—';
            if (r.proof_status === 'approved') {
                teacherRemarks = 'Proof approved';
                decisionDate = r.approved_at ? formatDateTime(r.approved_at) : '—';
            } else if (r.proof_status === 'rejected') {
                teacherRemarks = r.rejection_comment || '—';
                decisionDate = r.rejected_at ? formatDateTime(r.rejected_at) : '—';
            }

            const timeSlot = (r.start_time && r.end_time) ? `${format12HourTime(r.start_time)} - ${format12HourTime(r.end_time)}` : 'Not Available';

            return `
                <tr class="attendance-row" data-attendance-id="${r.id}" data-subject="${r.subject_name}" data-date="${r.date}">
                    <td>${formatDate(r.date)}</td>
                    <td>${formatSubject(r)}</td>
                    <td>${formatTeacher(r)}</td>
                    <td>${r.semester || '-'}</td>
                    <td style="text-align: center;">
                        <div style="font-weight: 500; white-space: nowrap;">${timeSlot}</div>
                    </td>
                    <td>${proofUploadHtml}</td>
                    <td>${proofStatusHtml}</td>
                    <td style="text-align: center; vertical-align: middle;">
                        ${
                            r.correction_status === 'pending'
                                ? `<span class="badge-pending" style="display: inline-flex; align-items: center; gap: 4px; opacity: 0.7; cursor: not-allowed;" title="Correction request pending">🟡 Pending</span>`
                            : r.correction_status === 'approved'
                                ? `<span class="badge-approved" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction approved">🟢 Approved</span>`
                            : r.correction_status === 'rejected'
                                ? `<div style="display: flex; flex-direction: column; gap: 6px; align-items: center;">
                                     <span class="badge-rejected" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction rejected">🔴 Rejected</span>
                                     <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
                                   </div>`
                            : `<button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>`
                        }
                    </td>
                </tr>
            `;
        }).join('');
    }

    // Default to 'present' view when records are loaded
    toggleRecordsView('present');
}

/** Toggle visibility of present and absent records */
function toggleRecordsView(viewType) {
    const layout = document.getElementById('records-layout');
    if (!layout) return;

    // Reset layout classes and buttons
    layout.classList.remove('show-present', 'show-absent');
    document.querySelectorAll('.view-toggles .btn').forEach(btn => btn.classList.remove('active'));

    // Apply selected view class
    if (viewType === 'present') {
        layout.classList.add('show-present');
        document.getElementById('btn-view-present').classList.add('active');
    } else if (viewType === 'absent') {
        layout.classList.add('show-absent');
        document.getElementById('btn-view-absent').classList.add('active');
    }
}

/** Insert an attendance row into the records table (if missing) and highlight it. */
function insertOrHighlightAttendanceRecord(r) {
    try {
        const existing = document.querySelector(`tr[data-attendance-id="${r.id}"]`);
        if (existing) {
            scrollToElementAndHighlight(existing, { offset: 100, duration: 3000 });
            return;
        }

        const isPresent = (r.status === 'present' || r.proof_status === 'approved');
        const tbody = isPresent ? document.getElementById('present-records-tbody') : document.getElementById('absent-records-tbody');
        if (!tbody) return;

        const proofStatusHtml = r.proof_status === 'approved' ? `<span class="badge-approved">Approved</span>`
            : (r.proof_status === 'rejected' ? `<span class="badge-rejected">Rejected ❌</span>`
            : (r.proof_status === 'pending' ? `<span class="badge-pending">Pending</span>` : '—'));

        const safeSubject = (r.subject_name || '').replace(/'/g, "\\'");

        const tr = document.createElement('tr');
        tr.className = 'attendance-row';
        tr.setAttribute('data-attendance-id', r.id);
        tr.setAttribute('data-subject', r.subject_name || '');
        tr.setAttribute('data-date', r.date || '');

        const correctionActionHtml = r.correction_status === 'pending'
            ? `<span class="badge-pending" style="display: inline-flex; align-items: center; gap: 4px; opacity: 0.7; cursor: not-allowed;" title="Correction request pending">🟡 Pending</span>`
            : (r.correction_status === 'approved'
                ? `<span class="badge-approved" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction approved">🟢 Approved</span>`
                : (r.correction_status === 'rejected'
                    ? `<div style="display: flex; flex-direction: column; gap: 6px; align-items: center;">
                         <span class="badge-rejected" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction rejected">🔴 Rejected</span>
                         <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${safeSubject}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
                       </div>`
                    : `<button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${safeSubject}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>`));

        if (isPresent) {
            tr.innerHTML = `
                <td>${formatDate(r.date)}</td>
                <td>${r.subject_name || ''}</td>
                <td>—</td>
                <td>—</td>
                <td>—</td>
                <td><span class="status-badge present">Present</span></td>
            `;
        } else {
            tr.innerHTML = `
                <td>${formatDate(r.date)}</td>
                <td>${r.subject_name || ''}</td>
                <td>—</td>
                <td>—</td>
                <td>—</td>
                <td>—</td>
                <td>${proofStatusHtml}</td>
                <td>—</td>
                <td style="text-align: center;">—</td>
                <td style="text-align: center; vertical-align: middle;">
                    ${correctionActionHtml}
                </td>
            `;
        }

        // Insert at top for visibility
        tbody.insertBefore(tr, tbody.firstChild);
        // Use smart scroll + highlight so nested scroll containers are handled
        scrollToElementAndHighlight(tr, { offset: 90, duration: 3000 });
    } catch (e) {
        console.error('Failed to insert/highlight attendance record:', e);
    }
}

/** Scroll an element to a visible position (center) and add a temporary highlight. */
function scrollToElementAndHighlight(el, options = {}) {
    try {
        if (!el) return false;
        
        console.log("[Notification Nav] Matched Element:", el);
        console.log("[Notification Nav] Target Record ID:", el.dataset.attendanceId || el.dataset.studentId || el.dataset.usn || el.dataset.requestId || "unknown");

        el.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest'
        });

        setTimeout(() => {
            console.log("[Notification Nav] Highlight Started for 3000ms");
            clearExistingNotificationHighlights();
            applyNotificationBlink(el, 3000);
        }, 300);
        
        return true;
    } catch (e) {
        console.error("Scroll and highlight failed:", e);
        return false;
    }
}

function clearExistingNotificationHighlights() {
    const existing = document.querySelectorAll('.notif-blink-target');
    existing.forEach(e => e.classList.remove('notif-blink-target'));
}

function applyNotificationBlink(el, duration = 3000) {
    if (!el) return;
    el.classList.add('notif-blink-target');
    if (el.tagName === 'TR') {
        el.querySelectorAll('td').forEach(td => td.classList.add('notif-blink-target'));
    }

    setTimeout(() => {
        el.classList.remove('notif-blink-target');
        if (el.tagName === 'TR') {
            el.querySelectorAll('td').forEach(td => td.classList.remove('notif-blink-target'));
        }
    }, duration);
}

/** Handle proof upload form submission. */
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
        
        if (typeof showToast === 'function') {
            showToast('Proof submitted successfully.', 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast('Proof submitted successfully.', 'success');
        } else {
            alert('Proof submitted successfully.');
        }

        // Auto remove notification from UI & decrease badge count immediately
        if (typeof removeNotification === 'function') {
            removeNotification(attendanceId || (data && data.attendance_id) || { attendance_id: attendanceId });
        }

        // Update the current row immediately
        const tdUpload = form.closest('td');
        if (tdUpload) {
            const tdStatus = tdUpload.nextElementSibling;
            
            const fullProofUrl = `${API_BASE.replace('/api', '')}${data.proof_file}${token ? '?token=' + token : ''}`;
            const isPdf = data.proof_file.toLowerCase().endsWith('.pdf');
            
            let newUploadHtml = '';
            if (isPdf) {
                newUploadHtml = `
                    <div class="proof-thumbnail-wrap" onclick="window.open('${fullProofUrl}', '_blank')" title="Click to view">
                        <div class="proof-thumb-pdf-container">PDF</div>
                        <span class="proof-link-text">View File</span>
                    </div>
                `;
            } else {
                newUploadHtml = `
                    <div class="proof-thumbnail-wrap" onclick="window.open('${fullProofUrl}', '_blank')" title="Click to view">
                        <div class="proof-thumb-img-container">
                            <img src="${fullProofUrl}" class="proof-thumb-img" />
                        </div>
                        <span class="proof-link-text">View File</span>
                    </div>
                `;
            }
            tdUpload.innerHTML = newUploadHtml;

            if (tdStatus) {
                tdStatus.innerHTML = `<span class="badge-pending">Pending</span>`;
            }
        }
        
        _lastTeacherNotifJson = null; // Invalidate teacher cache

    } catch (error) {
        if (typeof showToast === 'function') {
            showToast(error.message || 'Upload failed', 'error');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(error.message || 'Upload failed', 'error');
        } else {
            alert(error.message);
        }
        btn.disabled = false;
        btn.textContent = 'Upload Proof';
    }
}

// ════════════════════════════════════════════════════════════════
// TEACHER DASHBOARD
// ════════════════════════════════════════════════════════════════

let studentsList = [];

/** Initialize the teacher dashboard. */
async function initTeacherDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'teacher') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('teacher-name').textContent = user.name;
    document.getElementById('teacher-avatar').textContent = user.name.charAt(0);
    setDateDisplay();

    // Load teacher notifications immediately, then poll every 5 s
    loadTeacherNotifications();
    startTeacherNotifPolling();

    // Set default date to today
    const dateInput = document.getElementById('attendance-date');
    if (dateInput) dateInput.value = getTodayStr();

    try {
        // Load subjects into dropdowns
        const subjects = await apiRequest('/teachers/subjects');
        populateSubjectDropdowns(subjects);

        // Hide unallocated semester buttons
        const allocatedSemesters = Array.from(new Set(subjects.map(s => s.semester).filter(Boolean)));
        document.querySelectorAll('.student-sem-btn').forEach(btn => {
            btn.style.display = 'none';
        });
        document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
            btn.style.display = 'none';
        });
            for (let i = 1; i <= 8; i++) {
                let label = '';
                if (i === 1) label = '1st Sem CSE(ICB)';
                else if (i === 2) label = '2nd Sem CSE(ICB)';
                else if (i === 3) label = '3rd Sem CSE(ICB)';
                else label = `${i}th Sem CSE(ICB)`;

                const isAllocated = allocatedSemesters.includes(label);
                const studentBtn = document.getElementById(`student-sem-btn-${i}`);
                const shortageBtn = document.getElementById(`shortage-sem-btn-${i}`);
                if (studentBtn) studentBtn.style.display = isAllocated ? 'flex' : 'none';
                if (shortageBtn) shortageBtn.style.display = isAllocated ? 'flex' : 'none';
            }

        // Set student-subject-filter options
        const filterDropdown = document.getElementById('student-subject-filter');
        if (filterDropdown) {
            filterDropdown.innerHTML = '<option value="">Select Subject</option>' + 
                subjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
            
            if (!filterDropdown.dataset.listenerAttached) {
                filterDropdown.addEventListener('change', () => {
                    loadStudentList();
                });
                filterDropdown.dataset.listenerAttached = 'true';
            }
        }

        // Default to first allocated semester
        if (allocatedSemesters.length > 0) {
            _currentStudentSemester = allocatedSemesters[0];
            // Auto-select the semester in the class dropdown so subjects appear immediately
            const classSelect = document.getElementById('class-select');
            if (classSelect) {
                classSelect.value = allocatedSemesters[0];
                // Re-filter subject dropdown now that the correct semester is selected
                filterSubjectDropdown('class-select', 'subject-select');
            }
        }

        // Load students list
        await loadStudentList();

        // Handle redirects from teacher notifications to open the pending proof view.
        await handleTeacherDashboardRedirect();
        
        // Load Overview Stats
        await loadOverviewPage();

        // Auto trigger records load on initialization so table is not empty
        filterRecords(true);
    } catch (error) {
        console.error('Failed to load teacher data:', error);
    }
}

// ─── Teacher Notification Bell ───────────────────────────────────────────────

/**
 * Fetch pending proof submissions from the backend and update the
 * teacher notification bell badge + dropdown list.
 */
let _lastTeacherNotifJson = null;
let _currentTeacherNotifs = [];  // cache for Mark All // To prevent flickering

let _activeNotifFilter = 'proof';
function filterTeacherNotifs(filterType) {
    _activeNotifFilter = filterType;
    
    const btnProof = document.getElementById('btn-notif-proof');
    const btnCorrection = document.getElementById('btn-notif-correction');
    const btnShortage = document.getElementById('btn-notif-shortage');
    if (btnProof) btnProof.classList.toggle('active', filterType === 'proof');
    if (btnCorrection) btnCorrection.classList.toggle('active', filterType === 'correction');
    if (btnShortage) btnShortage.classList.toggle('active', filterType === 'shortage');

    const list = document.getElementById('teacher-notif-list');
    if (!list) return;

    let visibleCount = 0;
    const items = list.querySelectorAll('.notification-item');
    items.forEach(item => {
        const type = item.dataset.type || '';
        
        const isProofType = ['proof', 'proof_uploaded', 'proof_pending', 'proof_approved', 'proof_rejected', 'proof_review', 'approved', 'rejected'].includes(type.toLowerCase());
        const isCorrectionType = ['correction', 'correction_request', 'correction_approved', 'correction_rejected', 'correction_review'].includes(type.toLowerCase());
        const isShortageType = ['shortage', 'attendance_shortage', 'low_attendance', 'critical_shortage', 'warning'].includes(type.toLowerCase());
        
        let show = false;
        if (filterType === 'proof' && isProofType) show = true;
        if (filterType === 'correction' && isCorrectionType) show = true;
        if (filterType === 'shortage' && isShortageType) show = true;

        if (show) {
            item.style.setProperty('display', 'flex', 'important');
            visibleCount++;
        } else {
            item.style.setProperty('display', 'none', 'important');
        }
    });

    // Remove any existing empty messages (both static from HTML and dynamic)
    const existingEmpties = list.querySelectorAll('.notif-empty, .dynamic-empty-msg');
    existingEmpties.forEach(el => el.remove());

    if (visibleCount === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'notif-empty dynamic-empty-msg';
        emptyMsg.style.padding = '24px 20px';
        emptyMsg.style.textAlign = 'center';
        emptyMsg.style.color = '#6B7280';
        emptyMsg.style.display = 'flex';
        emptyMsg.style.flexDirection = 'column';
        emptyMsg.style.alignItems = 'center';
        emptyMsg.style.gap = '8px';
        
        const iconMap = { proof: '📄', correction: '📝', shortage: '⚠️' };
        const msgMap  = { proof: 'No proof notifications.', correction: 'No correction requests.', shortage: 'No attendance shortage alerts.' };
        emptyMsg.innerHTML = `<div style="font-size: 1.5rem; opacity: 0.5;">${iconMap[filterType] || '🔔'}</div><div>${msgMap[filterType] || 'No notifications.'}</div>`;
        list.appendChild(emptyMsg);
    }
}
window.filterTeacherNotifs = filterTeacherNotifs;

async function loadTeacherNotifications(force = false) {
    try {
        const panel = document.getElementById('teacher-notif-dropdown');
        // Invalidate cache if forced
        if (force) {
            _lastTeacherNotifJson = null;
        }
        // Task 4: Pause auto-refresh while the notification dropdown is open, unless forced.
        if (!force && panel && panel.style.display !== 'none') {
            return;
        }

        // Task 1: Replace raw fetch with apiRequest utility
        const data = await apiRequest('/teachers/notifications');
        if (!data) return;

        // Task 3: Only re-render if notification data changed
        const currentJson = JSON.stringify(data);
        _currentTeacherNotifs = data.notifications || [];  // update cache
        if (!force && currentJson === _lastTeacherNotifJson) {
            return;
        }
        _lastTeacherNotifJson = currentJson;

        console.log("NOTIFICATIONS UPDATED:", data);

        const badge = document.getElementById('teacher-notif-badge');
        const list  = document.getElementById('teacher-notif-list');

        // ── Badge ──
        if (badge) {
            badge.innerText = data.count || 0;
            if (data.count > 0) {
                // Task 6: Added safety checks
                const panelOpen = panel && panel.style.display !== 'none';
                badge.style.display = panelOpen ? 'none' : 'flex';
            } else {
                badge.style.display = 'none';
            }
        }

        let proofUnread = 0;
        let correctionUnread = 0;
        let shortageUnread = 0;
        if (data.notifications) {
            data.notifications.forEach(n => {
                if (n.requires_action || (!n.read && !n.is_read)) {
                    const type = (n.type || '').toLowerCase();
                    const cat = (n.category || '').toLowerCase();
                    if (['proof', 'proof_review', 'proof_uploaded', 'proof_pending', 'proof_approved', 'proof_rejected', 'proof_submitted', 'approved', 'rejected'].includes(type) || cat === 'proofs') {
                        if (n.reference_type === 'CorrectionRequest' || cat === 'corrections' || type.includes('correction')) {
                            correctionUnread++;
                        } else {
                            proofUnread++;
                        }
                    } else if (['correction', 'correction_review', 'correction_request', 'correction_approved', 'correction_rejected'].includes(type) || cat === 'corrections') {
                        correctionUnread++;
                    } else if (['shortage', 'attendance_shortage', 'low_attendance', 'critical_shortage', 'warning'].includes(type) || cat === 'alerts') {
                        shortageUnread++;
                    }
                }
            });
        }
        
        const badgeProof = document.getElementById('badge-proof');
        if (badgeProof) {
            badgeProof.innerText = proofUnread;
            badgeProof.style.display = proofUnread > 0 ? 'flex' : 'none';
        }
        
        const badgeCorrection = document.getElementById('badge-correction');
        if (badgeCorrection) {
            badgeCorrection.innerText = correctionUnread;
            badgeCorrection.style.display = correctionUnread > 0 ? 'flex' : 'none';
        }

        const badgeShortage = document.getElementById('badge-shortage');
        if (badgeShortage) {
            badgeShortage.innerText = shortageUnread;
            badgeShortage.style.display = shortageUnread > 0 ? 'flex' : 'none';
        }

        // ── Dropdown list ──
        if (!list) return;
        
        // Task 3: Prevent full DOM re-render by clearing only if necessary (handled by _lastTeacherNotifJson check above)
        list.innerHTML = "";

        if (!data.notifications || data.notifications.length === 0) {
            list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            return;
        }

        // Category config map
        const NOTIF_CONFIG = {
            PROOF_SUBMITTED:     { icon: "📄", label: "Proof Review",        clickable: true },
            PROOF_APPROVED:      { icon: "✅", label: "Proof Approved",      clickable: true },
            PROOF_REJECTED:      { icon: "❌", label: "Proof Rejected",      clickable: true },
            ATTENDANCE_SHORTAGE: { icon: "⚠️", label: "Attendance Shortage",  clickable: true },
            ABSENT_MARKED:       { icon: "🔴", label: "Absent Marked",       clickable: true },
            ADMIN_BROADCAST:     { icon: "📢", label: "Admin Announcement",  clickable: true },
            GENERAL:             { icon: "🔔", label: "Notification",        clickable: false },
            proof:               { icon: "📄", label: "Proof Upload",       clickable: true },
            proof_review:        { icon: "📄", label: "Proof Review",       clickable: true },
            shortage:            { icon: "⚠️", label: "Attendance Shortage",clickable: true },
            correction:          { icon: "📝", label: "Correction Request", clickable: true },
            correction_review:   { icon: "📝", label: "Correction Request", clickable: true },
            approved:            { icon: "✅", label: "Proof Approved",     clickable: true },
            rejected:            { icon: "❌", label: "Proof Rejected",     clickable: true },
        };

        data.notifications.forEach(notification => {
            const isRead = !!(notification.read || notification.is_read);
            const bgClass = !isRead ? 'unread-notif' : 'read-notif';
            const item = document.createElement("div");
            item.className = `notification-item ${bgClass}`;
            item.dataset.type = notification.type;
            if (notification.attendance_id) {
                item.dataset.attendanceId = notification.attendance_id;
            }
            const cfg = NOTIF_CONFIG[notification.type] || NOTIF_CONFIG[(notification.type || '').toUpperCase()] || { icon: "🔔", label: "Notification", clickable: false };
            const initials = notification.student_name ? notification.student_name.substring(0, 2).toUpperCase() : "??";
            const isProofType = ['proof', 'proof_review', 'approved', 'rejected', 'proof_submitted', 'proof_approved', 'proof_rejected'].includes((notification.type || '').toLowerCase());
            const timeLabel = isProofType
                ? (notification.upload_time || notification.date || "Just now")
                : (notification.date || notification.upload_time || "Just now");

            item.innerHTML = `
                <div class="notification-card">
                    <div class="notification-avatar">
                        ${initials}
                        <div class="notification-icon-badge">${cfg.icon}</div>
                    </div>
                    <div class="notification-content">
                        <div class="notification-title">
                            ${notification.student_name}
                            <span class="notification-time">${timeLabel}</span>
                        </div>
                        <div class="notification-message">
                            ${notification.message || ""}
                        </div>
                        <div class="notification-status-wrap">
                            <span class="notification-status">${cfg.icon} ${cfg.label}</span>
                            ${(!isRead && !notification.requires_action) ? `<button class="notif-mark-read-btn" title="Dismiss">✓ Dismiss</button>` : (!isRead ? `<span class="notification-status" style="opacity:0.8; color:#f59e0b;">Action Required</span>` : `<span class="notification-status" style="opacity:0.6;">Dismissed</span>`)}
                        </div>
                    </div>
                </div>
            `;
            item.style.cursor = "pointer";

            // ── Mark as Read button (stops propagation) ──
            const markReadBtn = item.querySelector('.notif-mark-read-btn');
            if (markReadBtn) {
                markReadBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await markSingleNotifRead(item, notification);
                });
            }

            // ── Card click ──
            item.addEventListener("click", async () => {
                const notifPanel = document.getElementById('teacher-notif-dropdown');
                if (notifPanel) notifPanel.style.display = 'none';

                const targetId = notification.attendance_id || notification.request_id || notification.student_id || notification.usn;
                const nType = (notification.type || '').toUpperCase();
                
                if (nType === "PROOF_SUBMITTED" && notification.reference_type === "CorrectionRequest") {
                    showSection('corrections');
                    await navigateToRecord({
                        loadingFn: loadCorrectionsPage,
                        containerSelector: '#corrections-tbody',
                        getRowFn: () => document.querySelector(`#corrections-tbody tr[data-request-id="${notification.reference_id || notification.request_id}"]`) ||
                                        Array.from(document.querySelectorAll('#corrections-tbody tr')).find(r => r.textContent.includes(notification.student_name || '')),
                        fallbackFn: null,
                        markReadFn: (!notification.requires_action ? async () => {
                            await markSingleNotifRead(item, notification);
                        } : null),
                        targetId,
                        notification
                    });
                } else if (nType === "PROOF_SUBMITTED" || notification.type === "proof" || notification.type === "proof_review") {
                    showSection('home');
                    await navigateToRecord({
                        loadingFn: loadHomeData,
                        containerSelector: '#pending-proofs-list',
                        getRowFn: () => document.getElementById(`proof-card-${notification.attendance_id}`),
                        fallbackFn: async () => {
                            if (typeof openProofModalById === 'function') {
                                openProofModalById(notification.attendance_id);
                                return document.getElementById('proof-modal') || true;
                            } else if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('home');
                                openProofModal(rec);
                                return document.getElementById('proof-modal') || true;
                            }
                            return null;
                        },
                        markReadFn: (!notification.requires_action ? async () => {
                            await markSingleNotifRead(item, notification);
                        } : null),
                        targetId,
                        notification
                    });
                } else if (notification.type === "correction" || notification.type === "correction_review") {
                    showSection('corrections');
                    await navigateToRecord({
                        loadingFn: loadCorrectionsPage,
                        containerSelector: '#corrections-tbody',
                        getRowFn: () => document.querySelector(`#corrections-tbody tr[data-request-id="${notification.request_id}"]`) ||
                                        Array.from(document.querySelectorAll('#corrections-tbody tr')).find(r => r.textContent.includes(notification.student_name || '')),
                        fallbackFn: async () => {
                            if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('view');
                                toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                                insertOrHighlightAttendanceRecord(rec);
                                return document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`) ||
                                       document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                            }
                            return null;
                        },
                        markReadFn: (!notification.requires_action ? async () => {
                            await markSingleNotifRead(item, notification);
                        } : null),
                        targetId,
                        notification
                    });
                } else if (nType === "ATTENDANCE_SHORTAGE" || notification.type === "shortage") {
                    showSection('shortage');
                    await navigateToRecord({
                        loadingFn: async () => {
                            await selectShortageSemester('');
                        },
                        containerSelector: '#shortage-cards',
                        getRowFn: () => document.querySelector(`.shortage-card[data-student-id="${notification.student_id}"]`) ||
                                        document.querySelector(`.shortage-card[data-student-id="${notification.usn}"]`) ||
                                        Array.from(document.querySelectorAll('.shortage-card')).find(c => {
                                            return c.textContent.includes(notification.student_name || '') ||
                                                   (notification.usn && c.textContent.includes(notification.usn));
                                        }),
                        fallbackFn: null,
                        markReadFn: (!notification.requires_action ? async () => {
                            await markSingleNotifRead(item, notification);
                        } : null),
                        targetId,
                        notification
                    });
                } else if (nType === "PROOF_APPROVED" || nType === "PROOF_REJECTED" || notification.type === "approved" || notification.type === "rejected") {
                    showSection('view');
                    await navigateToRecord({
                        loadingFn: null,
                        containerSelector: '#view-records-tbody',
                        getRowFn: () => (notification.attendance_id
                            ? document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`)
                            : null) ||
                            (notification.date
                                ? document.querySelector(`#view-records-tbody tr[data-date="${notification.date}"]`)
                                : null),
                        fallbackFn: async () => {
                            if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('view');
                                toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                                insertOrHighlightAttendanceRecord(rec);
                                return document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`) ||
                                       document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                            }
                            return null;
                        },
                        markReadFn: (!notification.requires_action ? async () => {
                            await markSingleNotifRead(item, notification);
                        } : null),
                        targetId,
                        notification
                    });
                } else {
                    alert("The related record could not be found.");
                }
            });

            list.appendChild(item);
        });
        if (typeof filterTeacherNotifs === 'function') {
            filterTeacherNotifs(_activeNotifFilter);
        }
    } catch (e) {
        console.error("Notification error:", e);
    }
}

async function markSingleNotifRead(itemEl, notification) {
    try {
        if (notification.type === 'shortage') {
            await apiRequest('/teachers/notifications/seen', 'POST', { student_id: notification.student_id });
        } else if (notification.id) {
            await apiRequest(`/teachers/notifications/${notification.id}/dismiss`, 'POST', {});
        }
    } catch (e) {
        console.error('markSingleNotifRead error:', e);
    }
    
    // Animate item slide-out / fade-out
    itemEl.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
    itemEl.style.opacity = '0';
    itemEl.style.transform = 'translateX(50px)';
    
    setTimeout(() => {
        itemEl.remove();
        
        // Re-apply the active category filter to show correct empty state
        if (typeof filterTeacherNotifs === 'function' && typeof _activeNotifFilter !== 'undefined') {
            filterTeacherNotifs(_activeNotifFilter);
        } else {
            // Fallback: check if list is globally empty
            const list = document.getElementById('teacher-notif-list');
            if (list && list.querySelectorAll('.notification-item').length === 0) {
                list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            }
        }
    }, 350);

    // Update badges
    const badge = document.getElementById('teacher-notif-badge');
    if (badge) {
        const next = Math.max(0, parseInt(badge.innerText || '0', 10) - 1);
        badge.innerText = next;
        badge.style.display = next > 0 ? 'flex' : 'none';
    }

    if (notification.type === 'shortage') {
        const b = document.getElementById('badge-shortage');
        if (b) {
            const n = Math.max(0, parseInt(b.innerText || '0', 10) - 1);
            b.innerText = n;
            b.style.display = n > 0 ? 'flex' : 'none';
        }
    } else if (['proof', 'proof_review', 'approved', 'rejected'].includes(notification.type)) {
        const b = document.getElementById('badge-proof');
        if (b) {
            const n = Math.max(0, parseInt(b.innerText || '0', 10) - 1);
            b.innerText = n;
            b.style.display = n > 0 ? 'flex' : 'none';
        }
    } else if (['correction', 'correction_review'].includes(notification.type)) {
        const b = document.getElementById('badge-correction');
        if (b) {
            const n = Math.max(0, parseInt(b.innerText || '0', 10) - 1);
            b.innerText = n;
            b.style.display = n > 0 ? 'flex' : 'none';
        }
    }
    
    // Also remove from cached notifications
    _currentTeacherNotifs = _currentTeacherNotifs.filter(n => {
        if (notification.id && n.id === notification.id) return false;
        if (notification.attendance_id && n.attendance_id === notification.attendance_id) return false;
        if (notification.type === 'shortage' && n.type === 'shortage' && n.student_id === notification.student_id) return false;
        return true;
    });
    _lastTeacherNotifJson = null;
}

function removeNotificationById(attendanceId) {
    if (!attendanceId) return;
    
    const items = document.querySelectorAll(`[data-attendance-id="${attendanceId}"]`);
    items.forEach(item => {
        item.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
        item.style.opacity = '0';
        item.style.transform = 'translateX(50px)';
        setTimeout(() => {
            item.remove();
            const list = document.getElementById('teacher-notif-list');
            if (list && list.querySelectorAll('.notification-item').length === 0) {
                list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            }
        }, 350);
    });

    const badge = document.getElementById('teacher-notif-badge');
    if (badge && badge.style.display !== 'none') {
        const remaining = document.querySelectorAll('#teacher-notif-list .notification-item').length - items.length;
        const next = Math.max(0, remaining);
        badge.innerText = next;
        badge.style.display = next > 0 ? 'flex' : 'none';
    }
}
window.removeNotificationById = removeNotificationById;

/**
 * Mark all visible notifications as read with staggered cascades.
 */
async function markAllNotifsRead() {
    if (!_currentTeacherNotifs.length) return;
    try {
        const result = await apiRequest('/teachers/notifications/read-all', 'POST', {});
        if (!result || !result.success) {
            throw new Error(result?.error || 'Unknown error');
        }
    } catch (e) {
        console.error('markAllNotifsRead error:', e);
        // Show error toast — do NOT change UI on failure
        if (typeof showToast === 'function') {
            showToast('Failed to mark notifications as read. Please try again.', 'error');
        } else {
            alert('Failed to mark notifications as read. Please try again.');
        }
        return;
    }

    // Success — update UI
    const list = document.getElementById('teacher-notif-list');
    if (list) {
        const items = Array.from(list.querySelectorAll('.notification-item'));
        items.forEach((el, index) => {
            el.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
            el.style.transitionDelay = `${index * 40}ms`;
            el.style.opacity = '0';
            el.style.transform = 'translateX(50px)';
        });
        
        setTimeout(() => {
            list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
        }, 350 + (items.length * 40));
    }

    // Reset main badge
    const badge = document.getElementById('teacher-notif-badge');
    if (badge) { badge.innerText = '0'; badge.style.display = 'none'; }

    // Reset category filter badges
    const badgeProof = document.getElementById('badge-proof');
    if (badgeProof) { badgeProof.innerText = '0'; badgeProof.style.display = 'none'; }
    const badgeCorrection = document.getElementById('badge-correction');
    if (badgeCorrection) { badgeCorrection.innerText = '0'; badgeCorrection.style.display = 'none'; }
    const badgeShortage = document.getElementById('badge-shortage');
    if (badgeShortage) { badgeShortage.innerText = '0'; badgeShortage.style.display = 'none'; }

    _currentTeacherNotifs = [];
    _lastTeacherNotifJson = null;
}


/**
 * Toggle the teacher notification dropdown open/closed.
 * Clears the badge when opening.
 */
function toggleTeacherNotifications() {
    const panel = document.getElementById('teacher-notif-dropdown');
    if (!panel) return;
    const isOpen = panel.style.display !== 'none';
    if (isOpen) {
        panel.style.display = 'none';
    } else {
        panel.style.display = 'block';
        // Hide badge while panel is open; it re-appears on next poll if still pending
        const badge = document.getElementById('teacher-notif-badge');
        if (badge) badge.style.display = 'none';
    }
}

/** Handle teacher dashboard query params from notification redirects. */
async function handleTeacherDashboardRedirect() {
    const params = new URLSearchParams(window.location.search);
    const openProofId = params.get('open_proof');
    
    if (openProofId) {
        window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        showSection('home');
        await openProofModalById(openProofId);
        return;
    }
    
    const studentId = params.get('student_id');
    const date = params.get('date');
    if (!studentId || !date) {
        return;
    }

    const viewStartDate = document.getElementById('view-start-date');
    const viewEndDate = document.getElementById('view-end-date');
    const viewDate = document.getElementById('view-date'); // fallback
    const viewSubject = document.getElementById('view-subject');
    
    if (viewStartDate && viewEndDate) {
        viewStartDate.value = date;
        viewEndDate.value = date;
    } else if (viewDate) {
        viewDate.value = date;
    }
    
    if (viewSubject) viewSubject.value = '';

    showSection('view');
    await filterRecords(true);

    const row = document.querySelector(
        `#view-records-tbody tr[data-student-id="${studentId}"][data-date="${date}"]`
    );
    if (row) {
        scrollToElementAndHighlight(row, { offset: 100, duration: 2000 });
        row.classList.add('blink-orange');
        setTimeout(() => row.classList.remove('blink-orange'), 2000);
        
        // Auto click the proof thumbnail to instantly open the proof modal
        const proofThumb = row.querySelector('.proof-thumbnail-wrap, .proof-link-text');
        if (proofThumb) {
            proofThumb.click();
        }
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

// Teacher notification panel close is handled globally above

/** Handle student dashboard query params from notification redirects. */
async function handleStudentDashboardRedirect() {
    const params = new URLSearchParams(window.location.search);
    const attendanceId = params.get('attendance_id');
    const proofStatus = params.get('proof_status');

    if (!attendanceId) {
        return;
    }

    // Switch to records view
    showSection('records');
    
    if (proofStatus === 'approved') {
        toggleRecordsView('present');
    } else {
        // Both 'rejected' and 'absent' (no proof_status) go to absent tab
        toggleRecordsView('absent');
    }

    const row = document.querySelector(`tr[data-attendance-id="${attendanceId}"]`);
    if (row) {
        scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
        let blinkClass;
        if (proofStatus === 'approved') {
            blinkClass = 'blink-green';
        } else if (proofStatus === 'rejected') {
            blinkClass = 'blink-red';
        } else {
            blinkClass = 'blink-amber';
        }
        row.classList.add(blinkClass);
        setTimeout(() => row.classList.remove(blinkClass), 3000);
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

let allTeacherSubjects = [];

function getTeacherAllowedSubjectTypes() {
    const user = getCurrentUser();
    if (!user || !user.email) return ['Theory', 'Lab', 'Lab + Theory'];
    const email = user.email.toLowerCase();
    if (email === 'teacher1@school.com') {
        return ['Theory'];
    } else if (email === 'teacher2@school.com') {
        return ['Lab'];
    } else if (email === 'teacher3@school.com') {
        return ['Lab + Theory'];
    }
    return ['Theory', 'Lab', 'Lab + Theory'];
}

function filterSubjectDropdown(semesterSelectId, subjectSelectId) {
    const semSelect = document.getElementById(semesterSelectId);
    const subSelect = document.getElementById(subjectSelectId);
    if (!semSelect || !subSelect) return;

    const selectedSemester = semSelect.value;
    const defaultOpt = subSelect.options[0];
    
    subSelect.innerHTML = '';
    if (defaultOpt) {
        if (defaultOpt.textContent === 'All Subjects') {
            defaultOpt.textContent = 'Select Subject';
        }
        subSelect.appendChild(defaultOpt);
    } else {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Select Subject';
        subSelect.appendChild(opt);
    }

    const filtered = allTeacherSubjects.filter(sub => {
        // Subjects already come from TeacherAllocation (API-filtered), so only filter by semester
        return (!selectedSemester || selectedSemester === 'All Classes') ? true : sub.semester === selectedSemester;
    });

    filtered.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        subSelect.appendChild(opt);
    });

    // Auto-select the first matching subject when a specific semester is chosen
    if (selectedSemester && selectedSemester !== 'All Classes' && filtered.length > 0) {
        subSelect.value = filtered[0].id;
    } else {
        subSelect.value = '';
    }

    if (subjectSelectId === 'view-subject') {
        updateComponentDropdown(subSelect.value, 'view-subject');
    }

    if (subjectSelectId === 'subject-select' && typeof fetchTimeSlots === 'function') {
        fetchTimeSlots();
    }
}

function updateComponentDropdown(subjectId, source) {
    let compSelectId = 'view-component';
    let compGroup;
    let compSelect = document.getElementById(compSelectId);
    
    if (source === 'view-subject' || source === 'view-class') {
        compSelectId = 'view-component';
        compSelect = document.getElementById(compSelectId);
    }
    
    if (!compSelect) return;
    compGroup = compSelect.closest('.form-group');
    if (!compGroup) return;

    if (!subjectId) {
        compGroup.style.display = 'block';
        compSelect.innerHTML = '<option value="">All</option><option value="Theory">Theory</option><option value="Lab">Lab</option>';
        return;
    }

    const subj = allTeacherSubjects.find(s => s.id == subjectId);
    if (!subj) {
        compGroup.style.display = 'block';
        compSelect.innerHTML = '<option value="">All</option><option value="Theory">Theory</option><option value="Lab">Lab</option>';
        return;
    }

    const type = subj.subject_type || 'Theory';
    
    if (type === 'Theory') {
        compGroup.style.display = 'none';
        compSelect.innerHTML = '<option value="Theory">Theory</option>';
        compSelect.value = 'Theory';
    } else if (type === 'Lab') {
        compGroup.style.display = 'none';
        compSelect.innerHTML = '<option value="Lab">Lab</option>';
        compSelect.value = 'Lab';
    } else {
        compGroup.style.display = 'block';
        const previousValue = compSelect.value;
        compSelect.innerHTML = '<option value="">All</option><option value="Theory">Theory</option><option value="Lab">Lab</option>';
        if (previousValue === 'Theory' || previousValue === 'Lab') {
            compSelect.value = previousValue;
        } else {
            compSelect.value = '';
        }
    }
}

let _isSyncingSemester = false;
function syncAllSemesterViews(semesterLabel, source) {
    if (_isSyncingSemester) return;
    _isSyncingSemester = true;

    try {
        const classSelect = document.getElementById('class-select');
        const viewClass = document.getElementById('view-class');

        // 1. Sync Class dropdown in Attendance
        if (classSelect && source !== 'class-select') {
            classSelect.value = semesterLabel || 'All Classes';
            filterSubjectDropdown('class-select', 'subject-select');
        }

        // 2. Sync Class dropdown in View Records
        if (viewClass && source !== 'view-class') {
            viewClass.value = semesterLabel || 'All Classes';
            filterSubjectDropdown('view-class', 'view-subject');
        }

        const specificSem = (semesterLabel && semesterLabel !== 'All Classes') ? semesterLabel : '4th Sem CSE(ICB)';

        // 3. Sync Student List
        if (source !== 'student-list' && _currentStudentSemester !== specificSem) {
            _currentStudentSemester = specificSem;
            const studentsSec = document.getElementById('section-students');
            if (studentsSec && studentsSec.classList.contains('active')) {
                loadStudentList();
            }
        }

        // 4. Sync Shortage Filtering
        const shortageSem = (semesterLabel && semesterLabel !== 'All Classes') ? semesterLabel : '';
        if (source !== 'shortage' && _currentShortageSemester !== shortageSem) {
            _currentShortageSemester = shortageSem;
            const shortageSec = document.getElementById('attendance-shortage-page');
            if (shortageSec && shortageSec.classList.contains('active')) {
                loadShortageCards();
            }
        }

        // 5. Update View Records semester button styling
        const semMatch = semesterLabel ? semesterLabel.match(/\d+/) : null;
        const semKey = (semesterLabel && semesterLabel !== 'All Classes' && semMatch) ? semMatch[0] : null;
        document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('sem-btn-')) {
                if (semKey && btn.id === `sem-btn-${semKey}`) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 6. Update student-sem-btn styling to match synced state
        document.querySelectorAll('.student-sem-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('student-sem-btn-')) {
                const btnKey = btn.id.replace('student-sem-btn-', '');
                if (semKey && btnKey === semKey) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 7. Update shortage-sem-btn styling to match synced state
        document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('shortage-sem-btn-')) {
                const btnKey = btn.id.replace('shortage-sem-btn-', '');
                const expectedKey = semKey || 'all';
                if (btnKey === expectedKey) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 8. Update roster panel in View Records
        _activeSemester = semesterLabel && semesterLabel !== 'All Classes' ? semesterLabel : null;
        const rosterPanel = document.getElementById('semester-roster-panel');
        if (rosterPanel) {
            if (_activeSemester) {
                rosterPanel.style.display = 'block';
                const rosterLoading = document.getElementById('semester-roster-loading');
                const rosterContent = document.getElementById('semester-roster-content');
                if (rosterLoading && rosterContent) {
                    rosterLoading.style.display = 'block';
                    rosterContent.innerHTML = '';
                    apiRequest(`/teachers/semester-overview?semester=${encodeURIComponent(_activeSemester)}`)
                        .then(data => {
                            const semesters = data.semesters || [];
                            if (semesters.length > 0 && rosterLoading && rosterContent) {
                                const sem = semesters[0];
                                const allowedTypes = getTeacherAllowedSubjectTypes();
                                const filteredSubjects = sem.subjects.filter(sub => allowedTypes.includes(sub.subject_type));
                                const typeColors = {
                                    'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
                                    'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
                                    'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
                                };
                                const subjectBadges = filteredSubjects.map(sub => {
                                    const tc = typeColors[sub.subject_type] || typeColors['Theory'];
                                    return `
                                        <span style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px;
                                                     border-radius: 20px; font-size: 0.78rem; font-weight: 600;
                                                     background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33;">
                                            ${sub.name}
                                            <span style="font-size: 0.68rem; opacity: 0.8;">(${sub.subject_type})</span>
                                        </span>`;
                                }).join('');
                                rosterLoading.style.display = 'none';
                                rosterContent.innerHTML = `
                                    <div style="margin-bottom: 14px;">
                                        <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                                            Subjects (${filteredSubjects.length})
                                        </div>
                                        <div style="display: flex; flex-wrap: wrap; gap: 7px;">${subjectBadges}</div>
                                    </div>
                                `;
                            }
                        }).catch(err => {
                            if (rosterLoading && rosterContent) {
                                rosterLoading.style.display = 'none';
                                rosterContent.innerHTML = `<div style="color: var(--accent-red); font-size: 0.88rem;">Error: ${err.message}</div>`;
                            }
                        });
                }
            } else {
                rosterPanel.style.display = 'none';
            }
        }
    } finally {
        _isSyncingSemester = false;
    }
}

/** Populate subject dropdowns. */
function populateSubjectDropdowns(subjects) {
    allTeacherSubjects = subjects;
    
    // Initial filtering based on currently selected class
    filterSubjectDropdown('class-select', 'subject-select');
    filterSubjectDropdown('view-class', 'view-subject');
    
    // Add change event listeners to dynamically filter subjects when semester/class changes
    const classSelect = document.getElementById('class-select');
    if (classSelect && !classSelect.dataset.listenerAttached) {
        classSelect.addEventListener('change', () => {
            filterSubjectDropdown('class-select', 'subject-select');
            syncAllSemesterViews(classSelect.value, 'class-select');
        });
        classSelect.dataset.listenerAttached = 'true';
    }
    
    const viewClass = document.getElementById('view-class');
    if (viewClass && !viewClass.dataset.listenerAttached) {
        viewClass.addEventListener('change', () => {
            filterSubjectDropdown('view-class', 'view-subject');
            syncAllSemesterViews(viewClass.value, 'view-class');
            filterRecords(true); // Auto trigger filter when class changes
        });
        viewClass.dataset.listenerAttached = 'true';
    }

    const viewSubject = document.getElementById('view-subject');
    if (viewSubject && !viewSubject.dataset.listenerAttached) {
        viewSubject.addEventListener('change', () => {
            updateComponentDropdown(viewSubject.value, 'view-subject');
            filterRecords(true); // Auto trigger filter when subject changes
        });
        viewSubject.dataset.listenerAttached = 'true';
    }
}

window.fetchTimeSlots = function() {
    // With input type="time", we don't need to populate options.
    // The browser provides a time picker natively.
};

window.updateEndTimeSlot = function() {
    // Optional: Auto-fill end time to 1 hour after start time if desired.
    // For manual entry, we can just leave it blank or let the user type it.
};

window.teacherAllocations = [];
window.collegePeriods = [];

window.loadTeacherDashboardDropdowns = async function() {
    // Prevent redundant fetching if already loaded
    if (window.teacherAllocations.length === 0) {
        try {
            const allocs = await apiRequest('/teachers/allocations');
            window.teacherAllocations = allocs || [];
            
            // Also load expanded subjects for marking dropdown
            const expandedSubjects = await apiRequest('/teachers/subjects?dropdown=true');
            window.teacherSubjectsExpanded = expandedSubjects || [];
        } catch (e) {
            console.error('Error loading allocations', e);
        }
    }
    
    if (window.populateSemesterDropdown) window.populateSemesterDropdown();
};

window.populateSemesterDropdown = function() {
    const semSelect = document.getElementById('semester-select');
    if (!semSelect) return;
    
    // Extract unique semesters/classes
    const sems = [...new Set(window.teacherAllocations.map(a => a.class_name))];
    
    // Retain previous value if any
    const prevVal = semSelect.value;
    semSelect.innerHTML = '<option value="">Select Semester</option>' + 
        sems.map(s => `<option value="${s}">${s}</option>`).join('');
    
    if (prevVal && sems.includes(prevVal)) {
        semSelect.value = prevVal;
    } else if (sems.length === 1) {
        semSelect.value = sems[0];
    }
    
    if (typeof window.handleSemesterChange === 'function') window.handleSemesterChange();
};

window.handleSemesterChange = function() {
    const semSelect = document.getElementById('semester-select');
    const subSelect = document.getElementById('subject-select');
    
    if (subSelect) subSelect.innerHTML = '<option value="">Select Subject</option>';
    
    if (semSelect && semSelect.value && subSelect) {
        // Unique subjects assigned to this teacher for the selected semester from expanded list
        const filtered = (window.teacherSubjectsExpanded || []).filter(s => s.semester === semSelect.value);
        filtered.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.subject_id;
            opt.dataset.component = s.component;
            opt.textContent = s.display_name;
            subSelect.appendChild(opt);
        });
        
        // Auto-select if only one subject is available
        if (filtered.length === 1) {
            subSelect.value = filtered[0].subject_id;
            if (typeof window.fetchTimeSlots === 'function') {
                window.fetchTimeSlots();
            }
        }
    }
    const container = document.getElementById('attendance-form-container');
    if (container) container.style.display = 'none';
};

window.populatePeriodDropdown = function() {
    // Period dropdown removed – no-op stub
};

window.handlePeriodChange = function() {
    // Period dropdown removed – no-op stub
};

function convertTo24h(time12) {
    if (!time12) return '';
    const [time, modifier] = time12.split(' ');
    let [hours, minutes] = time.split(':');
    if (hours === '12') hours = '00';
    if (modifier === 'PM') hours = parseInt(hours, 10) + 12;
    return `${hours.toString().padStart(2, '0')}:${minutes}`;
}

window.clearFilters = function() {
    const semSelect = document.getElementById('semester-select');
    const subSelect = document.getElementById('subject-select');
    
    if (semSelect) semSelect.value = '';
    if (subSelect) {
        subSelect.innerHTML = '<option value="">Select Subject</option>';
        subSelect.disabled = false;
    }
    
    const dateInput = document.getElementById('attendance-date');
    if (dateInput) dateInput.value = typeof getTodayStr === 'function' ? getTodayStr() : '';

    const startTime = document.getElementById('start-time');
    const endTime = document.getElementById('end-time');
    if (startTime) startTime.value = '';
    if (endTime) endTime.value = '';
    
    const container = document.getElementById('attendance-form-container');
    if (container) container.style.display = 'none';
};

function formatTime12h(time24) {
    if (!time24) return '';
    if (time24.includes(' AM') || time24.includes(' PM')) return time24;
    const [h, m] = time24.split(':');
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const hoursStr = hours < 10 ? '0' + hours : hours;
    return `${hoursStr}:${m} ${ampm}`;
}

/** Load students for marking attendance. */
async function loadStudentsForAttendance() {
    const semSelect = document.getElementById('semester-select');
    const classSelect = document.getElementById('class-select');
    const semesterVal = semSelect ? semSelect.value : (classSelect ? classSelect.value : '');
    const subjectSelect = document.getElementById('subject-select');
    const subjectId = subjectSelect.value;
    const selectedOption = subjectSelect.options[subjectSelect.selectedIndex];
    const componentVal = selectedOption ? selectedOption.dataset.component : '';
    const dateVal = document.getElementById('attendance-date').value;
    const startSelect = document.getElementById('start-time');
    const endSelect = document.getElementById('end-time');
    const startTime = startSelect ? startSelect.value : '';
    const endTime = endSelect ? endSelect.value : '';

    if (!semesterVal) { alert('Please select a semester'); return; }
    if (!subjectId) { alert('Please select a subject'); return; }
    if (!dateVal) { alert('Please select a date'); return; }
    if (!startTime || !endTime) { alert('Please select Start Time and End Time'); return; }
    if (startTime >= endTime) { alert('End Time must be after Start Time'); return; }

    const container = document.getElementById('attendance-form-container');
    const list = document.getElementById('student-attendance-list');
    const successEl = document.getElementById('mark-success');

    // Show loading state
    const btn = document.getElementById('load-students-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    btn.style.opacity = '0.7';

    list.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Loading students...</div>';
    successEl.style.display = 'none';
    container.style.display = 'block';

    // ── Single call: returns students pre-merged with their saved status ──
    let studentsWithStatus;
    try {
        let url = `/teachers/students-with-attendance?subject_id=${subjectId}&semester=${encodeURIComponent(semesterVal)}&date=${dateVal}&start_time=${startTime}&end_time=${endTime}`;
        if (componentVal) {
            url += `&attendance_component=${encodeURIComponent(componentVal)}`;
        }
        studentsWithStatus = await apiRequest(url);
    } catch (e) {
        list.innerHTML = `<div style="padding:20px;color:var(--accent-red)">
            Failed to load students: ${e.message}
        </div>`;
        console.error('loadStudentsForAttendance error:', e);
        btn.disabled = false;
        btn.innerHTML = originalText;
        btn.style.opacity = '1';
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

    // Restore button state
    btn.disabled = false;
    btn.innerHTML = originalText;
    btn.style.opacity = '1';
}

/** Toggle present/absent for a student. */
function toggleStatus(btn, studentId, status) {
    const item = btn.closest('.student-attendance-item');
    const buttons = item.querySelectorAll('.toggle-btn');
    buttons.forEach(b => b.className = 'toggle-btn');
    btn.classList.add(status === 'present' ? 'present-active' : 'absent-active');
}

/** Mark all students as present or absent. */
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

/** Submit attendance to the backend. */
async function submitAttendance() {
    const user = getCurrentUser();
    const subjectSelect = document.getElementById('subject-select');
    const subjectId = subjectSelect.value;
    const selectedOption = subjectSelect.options[subjectSelect.selectedIndex];
    const attendanceComponent = selectedOption ? selectedOption.dataset.component : '';
    const dateVal = document.getElementById('attendance-date').value;
    const startSelect = document.getElementById('start-time');
    const endSelect = document.getElementById('end-time');
    const startTime = startSelect ? startSelect.value : '';
    const endTime = endSelect ? endSelect.value : '';
    const semSelect = document.getElementById('semester-select');
    const classSelect = document.getElementById('class-select');
    const className = semSelect ? semSelect.value : (classSelect ? classSelect.value : '');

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
        const data = await apiRequest('/attendance/mark-attendance', 'POST', {
            subject_id: parseInt(subjectId),
            attendance_component: attendanceComponent,
            date: dateVal,
            start_time: startTime,
            end_time: endTime,
            semester: className,
            students: records
        });

        // Show success
        document.getElementById('attendance-form-container').style.display = 'none';
        const successEl = document.getElementById('mark-success');
        successEl.style.display = 'flex';
        document.getElementById('success-details').textContent =
            `${data.records.length} records saved for ${dateVal}`;
            
        // Refresh timetable to reflect updated status
        if (typeof loadTodayTimetable === 'function') {
            loadTodayTimetable();
        }
    } catch (error) {
        alert('Error: ' + error.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Submit Attendance';
    }
}

/** Filter and view attendance records.
 * @param {boolean} [silent=false] - If true, skip the "select a subject" alert
 *   and fetch all records for the given date instead (used by notification redirect).
 */
async function filterRecords(silent = false) {
    const subjectId = document.getElementById('view-subject').value;
    const startVal = document.getElementById('view-start-date') ? document.getElementById('view-start-date').value : document.getElementById('view-date')?.value;
    const endVal = document.getElementById('view-end-date') ? document.getElementById('view-end-date').value : '';
    const component = document.getElementById('view-component') ? document.getElementById('view-component').value : '';
    const tbody = document.getElementById('view-records-tbody');

    if (!subjectId) {
        if (!silent) { alert('Please select a subject'); }
        if (!startVal && !endVal) return;
    }

    try {
        let records = [];

        if (subjectId) {
            let url = `/attendance/subject/${subjectId}?`;
            if (startVal) url += `start_date=${startVal}&`;
            if (endVal) url += `end_date=${endVal}&`;
            if (component) url += `attendance_component=${component}&`;
            const data = await apiRequest(url);
            records = data.attendance;
        } else if (silent && startVal) {
            // Redirect path with no subject: aggregate all subjects for the date
            const subjectSelect = document.getElementById('view-subject');
            const subjectOptions = subjectSelect
                ? Array.from(subjectSelect.options).filter(o => o.value)
                : [];
            for (const opt of subjectOptions) {
                try {
                    let url = `/attendance/subject/${opt.value}?`;
                    if (startVal) url += `start_date=${startVal}&`;
                    if (endVal) url += `end_date=${endVal}&`;
                    if (component) url += `attendance_component=${component}&`;
                    const data = await apiRequest(url);
                    records = records.concat(data.attendance || []);
                } catch (_) { /* skip failed subjects */ }
            }
        }

        if (records.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No records found for the selected filters</td></tr>';
            return;
        }

        tbody.innerHTML = records.map(r => {
            return `
            <tr data-student-id="${r.student_id}" data-usn="${r.student_usn || ''}" data-student-name="${r.student_name || ''}" data-subject="${r.subject_name}" data-date="${r.date}">
                <td>${r.student_name || '-'}</td>
                <td>${r.student_usn || '-'}</td>
                <td>${r.subject_name || '-'}</td>
                <td>${r.semester || '-'}</td>
                <td>
                    <div style="font-weight: 500;">${r.start_time && r.end_time ? format12HourTime(r.start_time) + ' – ' + format12HourTime(r.end_time) : '—'}</div>
                </td>
                <td>${formatDate(r.date)}</td>
                <td><span class="status-badge ${r.status}">${r.status}</span></td>
            </tr>
            `;
        }).join('');
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">Error: ${error.message}</td></tr>`;
    }
}

// ════════════════════════════════════════════════════════════════
// SEMESTER FILTER — VIEW RECORDS
// ════════════════════════════════════════════════════════════════

let _activeSemester = null;

/**
 * Load and display the semester roster panel when a semester toggle is clicked.
 * Shows students belonging to that semester + their subject list.
 */
async function loadSemesterOverview(semesterLabel) {
    const rosterPanel   = document.getElementById('semester-roster-panel');
    const rosterLoading = document.getElementById('semester-roster-loading');
    const rosterContent = document.getElementById('semester-roster-content');

    if (!rosterPanel) return;

    // If same semester clicked again → collapse/toggle off
    if (_activeSemester === semesterLabel) {
        clearSemesterFilter();
        return;
    }

    _activeSemester = semesterLabel;

    // Highlight active toggle button
    document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    const semMatch = semesterLabel ? semesterLabel.match(/\d+/) : null;
    const semKey = semMatch ? semMatch[0] : null;
    const activeBtn = semKey ? document.getElementById(`sem-btn-${semKey}`) : null;
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    // Sync with view-class dropdown
    const viewClass = document.getElementById('view-class');
    if (viewClass) {
        viewClass.value = semesterLabel;
        filterSubjectDropdown('view-class', 'view-subject');
    }
    syncAllSemesterViews(semesterLabel, 'view-overview');

    // Show roster panel with loading state
    rosterPanel.style.display  = 'block';
    rosterLoading.style.display = 'block';
    rosterContent.innerHTML    = '';

    try {
        const enc = encodeURIComponent(semesterLabel);
        const data = await apiRequest(`/teachers/semester-overview?semester=${enc}`);
        const semesters = data.semesters || [];

        if (semesters.length === 0) {
            rosterLoading.style.display = 'none';
            rosterContent.innerHTML = `
                <div style="color: var(--text-muted); font-size: 0.9rem; text-align: center; padding: 12px;">
                    No data found for <strong>${semesterLabel}</strong>.<br>
                    <small>Subjects will appear here once seeded.</small>
                </div>`;
            return;
        }

        const sem = semesters[0];
        const allowedTypes = getTeacherAllowedSubjectTypes();
        const filteredSubjects = sem.subjects.filter(sub => allowedTypes.includes(sub.subject_type));

        // Subject chips
        const subjectBadges = filteredSubjects.map(sub => {
            const typeColors = {
                'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
                'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
                'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
            };
            const tc = typeColors[sub.subject_type] || typeColors['Theory'];
            return `
                <span style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px;
                             border-radius: 20px; font-size: 0.78rem; font-weight: 600;
                             background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33;">
                    ${sub.name}
                    <span style="font-size: 0.68rem; opacity: 0.8;">(${sub.subject_type})</span>
                </span>`;
        }).join('');

        rosterLoading.style.display = 'none';
        rosterContent.innerHTML = `
            <!-- Subjects -->
            <div style="margin-bottom: 14px;">
                <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                    Subjects (${filteredSubjects.length})
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 7px;">${subjectBadges}</div>
            </div>
        `;

    } catch (err) {
        rosterLoading.style.display = 'none';
        rosterContent.innerHTML = `<div style="color: var(--accent-red); font-size: 0.88rem;">Error loading semester data: ${err.message}</div>`;
        console.error('loadSemesterOverview error:', err);
    }
}

/** Clear the active semester filter and collapse the roster panel. */
function clearSemesterFilter() {
    _activeSemester = null;
    const rosterPanel = document.getElementById('semester-roster-panel');
    if (rosterPanel) rosterPanel.style.display = 'none';
    document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    const viewClass = document.getElementById('view-class');
    if (viewClass) {
        viewClass.value = 'All Classes';
        filterSubjectDropdown('view-class', 'view-subject');
    }
    syncAllSemesterViews('All Classes', 'view-overview');
}

window.loadSemesterOverview = loadSemesterOverview;
window.clearSemesterFilter  = clearSemesterFilter;


let currentRejectionAttendanceId = null;

/** Approve or Reject a proof (Update Attendance Status) */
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

function openRejectionModal(attendanceId) {
    currentRejectionAttendanceId = attendanceId;
    const reasonInput = document.getElementById('rejection-reason');
    const charCounter = document.getElementById('rejection-char-counter');
    const errorMsg = document.getElementById('rejection-error-msg');
    const submitBtn = document.getElementById('btn-submit-rejection');
    const submitText = document.getElementById('rejection-submit-text');

    if (reasonInput) {
        reasonInput.value = '';
        reasonInput.classList.remove('has-error');
    }
    if (charCounter) charCounter.textContent = '0 / 300 characters';
    if (errorMsg) errorMsg.style.display = 'none';
    
    document.querySelectorAll('.rejection-chip').forEach(chip => chip.classList.remove('active'));

    if (submitBtn) submitBtn.disabled = true;
    if (submitText) submitText.textContent = 'Reject Proof';

    const modal = document.getElementById('rejection-modal');
    if (modal) {
        modal.style.display = 'flex';
        void modal.offsetWidth;
        modal.classList.add('active');
        if (reasonInput) setTimeout(() => reasonInput.focus(), 100);
    }
}

function closeRejectionModal() {
    const modal = document.getElementById('rejection-modal');
    if (modal) {
        modal.classList.remove('active');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 200);
    }
    currentRejectionAttendanceId = null;
}

function handleRejectionInput() {
    const reasonInput = document.getElementById('rejection-reason');
    const charCounter = document.getElementById('rejection-char-counter');
    const errorMsg = document.getElementById('rejection-error-msg');
    const submitBtn = document.getElementById('btn-submit-rejection');
    if (!reasonInput) return;

    const val = reasonInput.value;
    const len = val.length;

    if (charCounter) charCounter.textContent = `${len} / 300 characters`;

    const trimmed = val.trim();
    if (trimmed.length > 0) {
        reasonInput.classList.remove('has-error');
        if (errorMsg) errorMsg.style.display = 'none';
        if (submitBtn) submitBtn.disabled = false;
    } else {
        if (submitBtn) submitBtn.disabled = true;
    }

    document.querySelectorAll('.rejection-chip').forEach(chip => {
        const chipText = chip.textContent.replace(/^[^\s]+\s*/, '').trim();
        if (trimmed.toLowerCase() === chipText.toLowerCase()) {
            chip.classList.add('active');
        } else {
            chip.classList.remove('active');
        }
    });
}

function selectQuickReason(btn, reasonText) {
    const reasonInput = document.getElementById('rejection-reason');
    if (reasonInput) {
        reasonInput.value = reasonText;
        handleRejectionInput();
        reasonInput.focus();
    }

    document.querySelectorAll('.rejection-chip').forEach(chip => chip.classList.remove('active'));
    if (btn) btn.classList.add('active');
}

function setRejectionReason(reason) {
    selectQuickReason(null, reason);
}

function handleRejectionBackdropClick(event) {
    if (event.target && event.target.id === 'rejection-modal') {
        closeRejectionModal();
    }
}

async function submitRejection() {
    const reasonInput = document.getElementById('rejection-reason');
    const errorMsg = document.getElementById('rejection-error-msg');
    const submitBtn = document.getElementById('btn-submit-rejection');
    const submitText = document.getElementById('rejection-submit-text');

    const reason = reasonInput ? reasonInput.value.trim() : '';
    if (!reason) {
        if (reasonInput) reasonInput.classList.add('has-error');
        if (errorMsg) errorMsg.style.display = 'flex';
        if (submitBtn) submitBtn.disabled = true;
        return;
    }
    
    if (!currentRejectionAttendanceId) return;

    if (submitBtn) submitBtn.disabled = true;
    if (submitText) submitText.textContent = 'Rejecting...';

    try {
        const data = await apiRequest('/attendance/update-attendance', 'POST', {
            attendance_id: currentRejectionAttendanceId,
            action: 'rejected',
            reason: reason
        });
        const attendanceId = currentRejectionAttendanceId;
        if (typeof showToast === 'function') {
            showToast('Proof rejected successfully.', 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast('Proof rejected successfully.', 'success');
        } else {
            alert('Proof rejected successfully.');
        }
        if (typeof removeNotification === 'function') {
            removeNotification({ attendance_id: attendanceId, id: attendanceId });
        }
        _lastTeacherNotifJson = null;
        closeRejectionModal();
        if (typeof filterRecords === 'function') filterRecords(); // Refresh the list
        if (typeof loadHomeData === 'function') loadHomeData(); // Refresh dashboard
    } catch (error) {
        if (typeof showToast === 'function') {
            showToast(error.message || 'Error rejecting proof', 'error');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(error.message || 'Error rejecting proof', 'error');
        } else {
            alert('Error rejecting proof: ' + error.message);
        }
    } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (submitText) submitText.textContent = 'Reject Proof';
    }
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const rejModal = document.getElementById('rejection-modal');
        if (rejModal && (rejModal.style.display === 'flex' || rejModal.classList.contains('active'))) {
            closeRejectionModal();
        }
    }
});


/** Print the attendance records table - summarized */
async function fetchAndPrintReport(isShortage = false) {
    try {
        const subjectId = document.getElementById('view-subject') ? document.getElementById('view-subject').value : '';
        const startVal = document.getElementById('view-start-date') ? document.getElementById('view-start-date').value : '';
        const endVal = document.getElementById('view-end-date') ? document.getElementById('view-end-date').value : '';
        
        // For shortage, we might use _currentShortageSemester
        let classVal = document.getElementById('view-class') ? document.getElementById('view-class').value : '';
        if (isShortage && typeof _currentShortageSemester !== 'undefined') {
            classVal = _currentShortageSemester;
        }

        const user = getCurrentUser();
        const isValAdmin = user && user.role === 'admin';
        const component = document.getElementById('view-component') ? document.getElementById('view-component').value : '';
        
        let url = isValAdmin 
            ? `${API_BASE}/admin/attendance-report-data?`
            : `${API_BASE}/teachers/attendance-report-data?`;
            
        if (subjectId) url += `subject_id=${subjectId}&`;
        if (startVal) url += `start_date=${startVal}&`;
        if (endVal) url += `end_date=${endVal}&`;
        if (component) url += `attendance_component=${component}&`;
        if (classVal) {
            if (isValAdmin) {
                url += `semester=${encodeURIComponent(classVal)}&`;
            } else {
                url += `class=${encodeURIComponent(classVal)}&`;
            }
        }
        if (isShortage) {
            url += `shortage=true&`;
        }

        const token = getToken();
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) throw new Error('Failed to fetch report data');
        const data = await response.json();
        
        if (!data.students || data.students.length === 0) {
            alert('No records found for the selected criteria.');
            return;
        }

        // Setup Header Information
        const dateRangeStr = data.date_range;
        const subjectSelect = document.getElementById('view-subject');
        let subjectText = subjectSelect && subjectSelect.selectedIndex > -1 ? subjectSelect.options[subjectSelect.selectedIndex].text : "All Subjects";
        if (isShortage && (!subjectText || subjectText === "All Subjects")) {
            subjectText = "All Subjects"; 
        }
        
        // Generate Report Number
        const now = new Date();
        const reportNo = `ATR-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
        if(document.getElementById('print-report-number')) document.getElementById('print-report-number').textContent = reportNo;
        
        if(document.getElementById('print-semester')) document.getElementById('print-semester').textContent = classVal || 'All Semesters';
        if(document.getElementById('print-section')) document.getElementById('print-section').textContent = classVal || 'All Sections';
        let displaySubject = subjectText;
        if (isValAdmin && data.subject_text) {
            displaySubject = data.subject_text;
        } else if (!isValAdmin && subjectText !== "All Subjects") {
            const subj = allTeacherSubjects.find(s => s.id == subjectId);
            const subjType = subj ? (subj.subject_type || 'Theory') : 'Theory';
            
            if (subjType === 'Theory') {
                displaySubject = `${subjectText} (Theory)`;
            } else if (subjType === 'Lab') {
                displaySubject = `${subjectText} (Lab)`;
            } else {
                if (component === "Theory") {
                    displaySubject = `${subjectText} (Theory)`;
                } else if (component === "Lab") {
                    displaySubject = `${subjectText} (Lab)`;
                } else {
                    displaySubject = `${subjectText} (Theory + Lab)`;
                }
            }
        }
        if(document.getElementById('print-subject')) document.getElementById('print-subject').textContent = displaySubject;
        if(document.getElementById('print-faculty')) document.getElementById('print-faculty').textContent = data.teacher_name || 'Not Assigned';
        if(document.getElementById('print-date-range')) document.getElementById('print-date-range').textContent = dateRangeStr;
        if(document.getElementById('print-generated-by')) document.getElementById('print-generated-by').textContent = data.generated_by_name || (user ? user.name : 'System');

        const genDay = String(now.getDate()).padStart(2, '0');
        const genMonth = String(now.getMonth() + 1).padStart(2, '0');
        const genYear = now.getFullYear();
        const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        if(document.getElementById('print-generated-on')) document.getElementById('print-generated-on').textContent = `${genDay}/${genMonth}/${genYear} ${genTimeStr}`;

        // Ensure table thead is correct for standard reports
        const printContainer = document.getElementById('print-container');
        if (printContainer) {
            const thead = printContainer.querySelector('thead');
            if (thead) {
                thead.innerHTML = `
                    <tr>
                        <th style="width:6%;">Sl. No.</th>
                        <th style="width:14%;">USN</th>
                        <th style="text-align:left; width:26%;">Student Name</th>
                        <th style="width:10%;">Present</th>
                        <th style="width:10%;">Absent</th>
                        <th style="width:12%;">Total Classes</th>
                        <th style="width:12%;">Attendance %</th>
                        <th style="width:10%;">Status</th>
                    </tr>
                `;
            }
        }

        // Table Body
        const printTbody = document.getElementById('print-table-tbody');
        if (printTbody) {
            printTbody.innerHTML = '';
            
            let index = 1;
            data.students.forEach(student => {
                const tr = document.createElement('tr');
                const isLow = parseFloat(student.percentage) < 75.0;
                const statusHtml = isLow ? `<span class="print-status-shortage">Shortage</span>` : `<span class="print-status-eligible">Eligible</span>`;
                const absentClasses = parseInt(student.total_classes) - parseInt(student.attended_classes);
                
                tr.innerHTML = `
                    <td>${index++}</td>
                    <td>${student.usn}</td>
                    <td>${student.name}</td>
                    <td>${student.attended_classes}</td>
                    <td>${absentClasses}</td>
                    <td>${student.total_classes}</td>
                    <td style="font-weight:600;">${student.percentage}%</td>
                    <td>${statusHtml}</td>
                `;
                printTbody.appendChild(tr);
            });
        }

        // Metrics (Dynamic Calculation)
        let highestAtt = 0;
        let lowestAtt = 100;
        let below75Count = 0;
        let sumAtt = 0;
        let maxTotalClasses = 0;

        if (data.students && data.students.length > 0) {
            data.students.forEach(student => {
                let p = parseFloat(student.percentage);
                if (p > highestAtt) highestAtt = p;
                if (p < lowestAtt) lowestAtt = p;
                if (p < 75.0) below75Count++;
                sumAtt += p;
                
                let tc = parseInt(student.total_classes);
                if (tc > maxTotalClasses) maxTotalClasses = tc;
            });
            
            // Fix lowest if array had 0 elements somehow
            if (lowestAtt === 100 && data.students.length > 0 && highestAtt < 100) {
                // If all were less than 100, the lowest should be the min. The loop handles it correctly unless all are 100. 
            }
            // Actually the loop `if (p < lowestAtt) lowestAtt = p` works perfectly as long as initial lowestAtt is 100.
            
            let avgAtt = (sumAtt / data.students.length).toFixed(1);
            if (avgAtt.endsWith('.0')) avgAtt = avgAtt.slice(0, -2);
            
            // Format highest/lowest
            let hStr = highestAtt.toString();
            let lStr = lowestAtt.toString();

            if(document.getElementById('print-stat-total')) document.getElementById('print-stat-total').textContent = data.students.length;
            if(document.getElementById('print-stat-attended')) document.getElementById('print-stat-attended').textContent = maxTotalClasses;
            if(document.getElementById('print-stat-percentage')) document.getElementById('print-stat-percentage').textContent = `${avgAtt}%`;
            if(document.getElementById('print-stat-highest')) document.getElementById('print-stat-highest').textContent = `${hStr}%`;
            if(document.getElementById('print-stat-lowest')) document.getElementById('print-stat-lowest').textContent = `${lStr}%`;
            if(document.getElementById('print-stat-below75')) document.getElementById('print-stat-below75').textContent = below75Count;


        }

        window.print();
    } catch (error) {
        console.error("Print Error:", error);
        alert('Error preparing print report: ' + error.message);
    }
}

function printAttendance() {
    fetchAndPrintReport(false);
}

/** Print the attendance shortage report */
function printShortageReport() {
    fetchAndPrintReport(true);
}

/** Print the admin attendance shortage report */
async function printAdminShortageReport() {
    try {
        const response = await apiRequest('/admin/notifications');
        const shortageAlerts = (response.notifications || []).filter(n => n.type === 'shortage');
        
        let filteredAlerts = shortageAlerts;
        const semVal = window._currentAdminShortageSemester || 'All Semesters';
        if (window._currentAdminShortageSemester && window._currentAdminShortageSemester !== 'All Semesters') {
            filteredAlerts = shortageAlerts.filter(n => n.semester && n.semester.trim() === window._currentAdminShortageSemester.trim());
        }

        if (filteredAlerts.length === 0) {
            alert('No shortage records to print.');
            return;
        }

        const shortage_threshold = parseFloat(document.getElementById('settings-shortage-threshold')?.value || 75);
        const user = getCurrentUser();

        // Generate Report Number
        const now = new Date();
        const reportNo = `ATR-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
        if(document.getElementById('print-report-number')) document.getElementById('print-report-number').textContent = reportNo;
        
        if(document.getElementById('print-semester')) document.getElementById('print-semester').textContent = semVal;
        if(document.getElementById('print-section')) document.getElementById('print-section').textContent = 'All Sections';
        if(document.getElementById('print-subject')) document.getElementById('print-subject').textContent = 'Multiple Subjects';
        if(document.getElementById('print-faculty')) document.getElementById('print-faculty').textContent = 'All Faculty';
        if(document.getElementById('print-date-range')) document.getElementById('print-date-range').textContent = 'Current Academic Year';
        if(document.getElementById('print-generated-by')) document.getElementById('print-generated-by').textContent = user ? user.name : 'Administrator';

        const genDay = String(now.getDate()).padStart(2, '0');
        const genMonth = String(now.getMonth() + 1).padStart(2, '0');
        const genYear = now.getFullYear();
        const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        if(document.getElementById('print-generated-on')) document.getElementById('print-generated-on').textContent = `${genDay}/${genMonth}/${genYear} ${genTimeStr}`;
        
        const printContainer = document.getElementById('print-container');
        if (printContainer) {
            const thead = printContainer.querySelector('thead');
            if (thead) {
                thead.innerHTML = `
                    <tr>
                        <th style="width:6%;">Sl. No.</th>
                        <th style="width:14%;">USN</th>
                        <th style="text-align:left; width:22%;">Student Name</th>
                        <th style="width:14%;">Semester</th>
                        <th style="text-align:left; width:18%;">Subject</th>
                        <th style="width:14%;">Attendance %</th>
                        <th style="width:12%;">Status</th>
                    </tr>
                `;
            }
        }

        const printTbody = document.getElementById('print-table-tbody');
        printTbody.innerHTML = '';
        
        let totalStudents = 0;
        let grandPercentageSum = 0;
        let highestAtt = 0;
        let lowestAtt = 100;
        let below75Count = 0;
        let index = 1;
        
        filteredAlerts.forEach(n => {
            totalStudents++;
            let p = parseFloat(n.percentage);
            grandPercentageSum += p;
            
            if (p > highestAtt) highestAtt = p;
            if (p < lowestAtt) lowestAtt = p;
            if (p < 75.0) below75Count++;
            
            const isShortage = p < shortage_threshold;
            const statusHtml = isShortage ? `<span class="print-status-shortage">Critical</span>` : `<span class="print-status-shortage">Warning</span>`;
            
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${index++}</td>
                <td>${n.usn}</td>
                <td style="text-align:left;">${n.student_name}</td>
                <td>${n.semester || '—'}</td>
                <td style="text-align:left;">${n.subject || '—'}</td>
                <td style="font-weight:600;">${n.percentage}%</td>
                <td>${statusHtml}</td>
            `;
            printTbody.appendChild(tr);
        });
        
        let averagePct = totalStudents > 0 ? (grandPercentageSum / totalStudents).toFixed(1) : "0.0";
        if (averagePct.endsWith('.0')) averagePct = averagePct.slice(0, -2);
        
        let hStr = totalStudents > 0 ? highestAtt.toString() : '0';
        let lStr = totalStudents > 0 ? lowestAtt.toString() : '0';
        
        if(document.getElementById('print-stat-total')) document.getElementById('print-stat-total').textContent = totalStudents;
        if(document.getElementById('print-stat-attended')) document.getElementById('print-stat-attended').textContent = '-';
        if(document.getElementById('print-stat-percentage')) document.getElementById('print-stat-percentage').textContent = `${averagePct}%`;
        if(document.getElementById('print-stat-highest')) document.getElementById('print-stat-highest').textContent = `${hStr}%`;
        if(document.getElementById('print-stat-lowest')) document.getElementById('print-stat-lowest').textContent = `${lStr}%`;
        if(document.getElementById('print-stat-below75')) document.getElementById('print-stat-below75').textContent = below75Count;
        


        window.print();
        
        // Restore display of the second card after printing
        if (card2 && card2.parentElement) {
            setTimeout(() => {
                card2.parentElement.style.display = 'block';
            }, 1000);
        }
    } catch (error) {
        alert('Error preparing admin shortage report: ' + error.message);
    }
}
window.printAdminShortageReport = printAdminShortageReport;

/** Set quick date ranges for filters */
function setQuickDateRange(rangeType) {
    const startDateInput = document.getElementById('view-start-date');
    const endDateInput = document.getElementById('view-end-date');
    if (!startDateInput || !endDateInput) return;

    const today = new Date();
    let start = new Date();
    let end = new Date(today);

    switch(rangeType) {
        case 'today':
            start = today;
            end = today;
            break;
        case 'this_week':
            // start is Monday of this week
            const dayOfWeek = today.getDay();
            const diff = today.getDate() - dayOfWeek + (dayOfWeek == 0 ? -6 : 1);
            start = new Date(today.setDate(diff));
            end = new Date(); // up to today
            break;
        case 'last_week':
            // start is previous Monday, end is previous Sunday
            const currDay = today.getDay();
            const currDiff = today.getDate() - currDay + (currDay == 0 ? -6 : 1);
            const thisMonday = new Date(today.setDate(currDiff));
            start = new Date(thisMonday);
            start.setDate(thisMonday.getDate() - 7);
            end = new Date(thisMonday);
            end.setDate(thisMonday.getDate() - 1);
            break;
        case 'last_2_weeks':
            start = new Date();
            start.setDate(today.getDate() - 14);
            end = new Date();
            break;
        case 'this_month':
            start = new Date(today.getFullYear(), today.getMonth(), 1);
            end = new Date();
            break;
        case 'last_month':
            start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            end = new Date(today.getFullYear(), today.getMonth(), 0);
            break;
    }

    // Format to YYYY-MM-DD
    const formatDateObj = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    startDateInput.value = formatDateObj(start);
    endDateInput.value = formatDateObj(end);
    
    // Auto trigger filter
    filterRecords();
}

/** Render students table. */
function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found</td></tr>';
        return;
    }
    tbody.innerHTML = students.map(s => `
        <tr data-student-id="${s.id}">
            <td>${s.id}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.usn}</td>
        </tr>
    `).join('');
}


let _currentStudentSemester = '4th Sem CSE(ICB)';
let _currentShortageSemester = '';

async function selectStudentSemester(semester) {
    _currentStudentSemester = semester;
    await loadStudentList();
    syncAllSemesterViews(semester, 'student-list');
}

async function selectShortageSemester(semester) {
    _currentShortageSemester = semester;
    await loadShortageCards();
    syncAllSemesterViews(semester || 'All Classes', 'shortage');
}

async function loadStudentList() {
    const tbody = document.getElementById('student-directory-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Loading student directory...</td></tr>';

    // Highlight active toggle buttons for student list
    document.querySelectorAll('.student-sem-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });

    const semNum = _currentStudentSemester.match(/\d+/);
    let activeBtnId = semNum ? `student-sem-btn-${semNum[0]}` : 'student-sem-btn-4';

    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    try {
        const enc = encodeURIComponent(_currentStudentSemester);
        const data = await apiRequest(`/teachers/semester-overview?semester=${enc}`);
        const semesters = data.semesters || [];

        if (semesters.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students or subjects found for this semester</td></tr>';
            return;
        }

        const sem = semesters[0];
        
        // Render subjects badges
        const typeColors = {
            'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
            'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
            'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
        };

        const allowedTypes = getTeacherAllowedSubjectTypes();
        const subjectFilter = document.getElementById('student-subject-filter');
        const selectedSubjectId = subjectFilter ? subjectFilter.value : '';

        const filteredSubjects = sem.subjects.filter(sub => {
            if (!allowedTypes.includes(sub.subject_type)) return false;
            if (selectedSubjectId && sub.id.toString() !== selectedSubjectId.toString()) return false;
            return true;
        });

        if (selectedSubjectId && filteredSubjects.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found for this subject in the current semester</td></tr>';
            return;
        }

        const subjectBadgesHtml = filteredSubjects.map(sub => {
            const tc = typeColors[sub.subject_type] || typeColors['Theory'];
            return `<span class="badge" style="display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33; margin-right: 4px; margin-bottom: 4px;">${sub.name}</span>`;
        }).join('');

        if (sem.students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found in this semester</td></tr>';
            return;
        }

        tbody.innerHTML = sem.students.map(s => `
            <tr>
                <td style="text-align: center; font-weight: 600;">${s.usn}</td>
                <td>${s.name}</td>
                <td style="text-align: center;">${s.semester}</td>
                <td>${subjectBadgesHtml || '<span style="color: var(--text-muted); font-style: italic;">None</span>'}</td>
            </tr>
        `).join('');

        // Dynamically update the student subject filter option matching current semester
        const teacherSubjects = await apiRequest('/teachers/subjects');
        if (subjectFilter) {
            const currentSemSubjects = teacherSubjects.filter(s => s.semester === _currentStudentSemester);
            const prevVal = subjectFilter.value;
            subjectFilter.innerHTML = '<option value="">Select Subject</option>' + 
                currentSemSubjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
            if (currentSemSubjects.some(s => s.id.toString() === prevVal)) {
                subjectFilter.value = prevVal;
            } else {
                subjectFilter.value = '';
            }
        }

    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color: var(--accent-red);">Error loading student list: ${e.message}</td></tr>`;
        console.error('loadStudentList error:', e);
    }
}


/** Load and render attendance shortage cards. */
async function loadShortageCards() {
    const container = document.getElementById('shortage-cards');
    if (!container) return;
    container.innerHTML = '<div style="padding:1.5rem; color:var(--text-muted); text-align:center;">Loading…</div>';

    // Highlight shortage active button
    document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    
    let activeBtnId = 'shortage-sem-btn-all';
    if (_currentShortageSemester) {
        const semNum = _currentShortageSemester.match(/\d+/);
        if (semNum) activeBtnId = `shortage-sem-btn-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    try {
        let url = '/teachers/attendance-shortage';
        if (_currentShortageSemester) {
            url += `?semester=${encodeURIComponent(_currentShortageSemester)}`;
        }
        const list = await apiRequest(url);

        if (list.length === 0) {
            container.innerHTML = `
                <div class="glass-card" style="padding:2rem; text-align:center; color:var(--text-muted);">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="1.5" style="margin-bottom:0.5rem;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                    <p>All students are above 75% attendance 🎉</p>
                </div>`;
            return;
        }

        container.innerHTML = list.map(s => {
            let borderColor, bgColor, badgeColor, badgeText;
            if (s.percentage < 60) {
                borderColor = '#EC2938'; bgColor = 'rgba(236,41,56,0.08)';
                badgeColor  = '#EC2938'; badgeText = '🔴 Critical';
            } else {
                borderColor = '#f59e0b'; bgColor = 'rgba(245,158,11,0.08)';
                badgeColor  = '#f59e0b'; badgeText = '🟡 Shortage';
            }
            return `
            <div class="shortage-card glass-card" onclick="highlightStudent('${s.student_id}', '${_currentShortageSemester}')" data-student-id="${s.student_id}" style="border-left:4px solid ${borderColor}; background:${bgColor}; padding:1.1rem 1.4rem; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.75rem; cursor:pointer; transition:transform 0.2s;">
                <div style="display:flex; align-items:center; gap:0.9rem;">
                    <div class="avatar" style="background:${borderColor}22; color:#000000; font-weight:700; font-size:1rem; width:40px; height:40px; flex-shrink:0;">${s.student_name.charAt(0)}</div>
                    <div>
                        <div class="shortage-student-name">${s.student_name}</div>
                        <div class="shortage-student-info">${s.usn} &nbsp;•&nbsp; ${s.present} / ${s.total} classes</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:0.75rem;">
                    <span style="font-size:1.5rem; font-weight:800; color:#000000;">${s.percentage}%</span>
                    <span style="font-size:0.78rem; font-weight:600; color:#000000; background:${borderColor}22; border:1px solid ${borderColor}55; padding:3px 10px; border-radius:20px; white-space:nowrap;">${badgeText}</span>
                </div>
            </div>`;
        }).join('');
    } catch (e) {
        container.innerHTML = `<div style="padding:1.5rem; color:var(--accent-red);">Error: ${e.message}</div>`;
        console.error('loadShortageCards error:', e);
    }
}

// Implement student jump & highlight logic
window.highlightStudent = async function(studentId, sem) {
    // Attempt to sync semester if we know it
    if (sem && _currentStudentSemester !== sem) {
        if (typeof selectStudentSemester === 'function') {
            await selectStudentSemester(sem);
        }
    }
    
    // Navigate to the Students section (which acts as the main directory/attendance table)
    showSection('students');
    
    // Give DOM time to update
    setTimeout(() => {
        // Find matching student record using Student ID
        let row = document.querySelector(`#student-directory-tbody tr[data-student-id="${studentId}"]`);
        
        // Fallbacks for other tables just in case they are currently active instead
        if (!row) row = document.querySelector(`#view-records-tbody tr[data-student-id="${studentId}"]`);
        if (!row) row = document.querySelector(`.student-attendance-item[data-student-id="${studentId}"]`);

        if (row) {
            // Scroll to that student's row and highlight
            scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
            
            // Highlight/blink that row
            row.classList.add('highlight-blink-effect');
            
            // Remove the highlight exactly 3 seconds later
            setTimeout(() => {
                row.classList.remove('highlight-blink-effect');
            }, 3000);
        } else {
            console.warn("Student row could not be found. Please ensure the correct semester is loaded.");
        }
    }, 150);
};
// ════════════════════════════════════════════════════════════════
// PAGE INITIALIZATION
// ════════════════════════════════════════════════════════════════


function syncSidebarLabels() {
    const dashboardName = document.body.dataset.dashboard;
    if (!dashboardName || !window.PAGE_CONFIG || !window.PAGE_CONFIG[dashboardName]) return;
    
    const config = window.PAGE_CONFIG[dashboardName];
    document.querySelectorAll('.sidebar .nav-item').forEach(item => {
        if (!item.id || !item.id.startsWith('nav-')) return;
        const pageKey = item.id.replace('nav-', '');
        const span = item.querySelector('span');
        if (span && config[pageKey]) {
            span.textContent = config[pageKey];
        }
    });
}

function initializeCurrentDashboard() {
    const path = window.location.pathname;

    document.querySelectorAll("[data-page]").forEach(item => {
        item.addEventListener("click", () => {
            const page = item.dataset.page;
            
            document.querySelectorAll(".content-section").forEach(s => s.classList.remove('active'));
            document.querySelectorAll(".page-section").forEach(section => {
                section.style.display = "none";
            });
            
            const target = document.getElementById(`${page}-page`);
            if (target) target.style.display = "block";
            
            document.querySelectorAll(".nav-item").forEach(nav => {
                nav.classList.remove("active");
            });
            item.classList.add("active");

            if (page === 'attendance-shortage') {
                const title = document.getElementById('page-title');
                if (title) title.textContent = 'Attendance Shortage';
                if (typeof loadShortageCards === 'function') loadShortageCards();
            }
        });
    });

    try {
        if (document.getElementById('admin-teacher-performance') || document.getElementById('admin-overview-students') || path.includes('admin_dashboard')) {
            initAdminDashboard();
        } else if (document.getElementById('teacher-classes') || path.includes('teacher_dashboard')) {
            if (typeof loadTeacherNotifications === 'function') loadTeacherNotifications();
            if (typeof startTeacherNotifPolling === 'function') startTeacherNotifPolling();
            initTeacherDashboard();
        } else if (document.getElementById('student-home-classes') || path.includes('student_dashboard')) {
            initStudentDashboard();
        }
    } catch (e) {
        console.error("Dashboard initialization error:", e);
    }

    try {
        syncSidebarLabels();
        const activeNavItem = document.querySelector('.sidebar .nav-item.active');
        const activeSection = activeNavItem ? activeNavItem.id.replace('nav-', '') : 'dashboard';
        if (typeof loadAdminNotifications === 'function') loadAdminNotifications();
        if (typeof startAdminNotifPolling === 'function') startAdminNotifPolling();
        showSection(activeSection);
    } catch (e) {
        console.error("Dashboard sync error:", e);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeCurrentDashboard);
} else {
    initializeCurrentDashboard();
}

/** Initialize the admin dashboard. */
async function initAdminDashboard() {
    const user = getCurrentUser() || { role: 'admin', name: 'Admin' };
    if (!user || (user.role && user.role !== 'admin')) {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    const nameEl = document.getElementById('teacher-name');
    const avatarEl = document.getElementById('teacher-avatar');
    if (nameEl) nameEl.textContent = user.name || 'Admin';
    if (avatarEl) avatarEl.textContent = (user.name ? user.name.charAt(0).toUpperCase() : 'A');
    if (typeof setDateDisplay === 'function') setDateDisplay();

    // Set default date to today
    const dateInput = document.getElementById('attendance-date');
    if (dateInput) dateInput.value = getTodayStr();

    // 1. Instantly render initial charts & load Global Stats
    try {
        if (typeof renderAdminCharts === 'function') renderAdminCharts({});
        if (typeof loadGlobalStats === 'function') loadGlobalStats('-admin');
    } catch (e) { console.error('Stats/charts init error:', e); }

    // 2. Instantly load Teacher Performance Overview
    try {
        if (typeof loadAdminTeacherPerformance === 'function') loadAdminTeacherPerformance();
    } catch (e) { console.error('Teacher performance init error:', e); }

    // 3. Notifications & Settings polling
    try {
        if (typeof loadTeacherNotifications === 'function') loadTeacherNotifications();
        if (typeof startTeacherNotifPolling === 'function') startTeacherNotifPolling();
    } catch (e) { console.error('Teacher notif init error:', e); }

    try {
        if (typeof loadAdminNotifications === 'function') loadAdminNotifications();
        if (typeof startAdminNotifPolling === 'function') startAdminNotifPolling();
    } catch (e) { console.error('Admin notif init error:', e); }

    try {
        if (typeof loadAdminSettings === 'function') loadAdminSettings();
    } catch (e) { console.error('Admin settings init error:', e); }

    // 5. Subjects dropdown
    try {
        apiRequest('/admin/subjects').then(subjects => {
            if (typeof populateSubjectDropdowns === 'function') populateSubjectDropdowns(subjects);
        }).catch(e => console.warn('Subjects load error:', e));
    } catch (e) { console.error('Subjects init error:', e); }

    // 6. Admin students list
    try {
        if (typeof loadAdminStudents === 'function') loadAdminStudents();
    } catch (e) { console.error('Admin students init error:', e); }

    // 7. Shortage list
    try {
        if (typeof loadAdminShortageList === 'function') loadAdminShortageList();
    } catch (e) { console.error('Shortage list init error:', e); }

    // 8. Filter records
    try {
        if (typeof filterRecords === 'function') filterRecords(true);
    } catch (e) { console.error('Filter records init error:', e); }

    // 9. Global search & ERP validation
    try {
        if (typeof setupGlobalSearch === 'function') setupGlobalSearch();
        if (typeof bindERPFormsValidation === 'function') bindERPFormsValidation();
    } catch (e) { console.error('Setup helpers init error:', e); }

    // 10. Admin Academic Calendar (reuses existing MediaManager)
    try {
        if (window.MediaManager && document.getElementById('admin-calendar-media-wrapper')) {
            new window.MediaManager({
                containerId: 'admin-calendar-media-wrapper',
                apiEndpoint: '/admin/academic-calendar',
                title: 'Academic Calendar'
            });
        }
    } catch (e) { console.error('Admin calendar init error:', e); }
}

/** Fetch and render global dashboard stats */
let _weeklyAbsenteesChart = null;
let _monthlyAbsenteesChart = null;

function renderWeeklyAbsenteesChart(weekly) {
    const canvas = document.getElementById('weekly-absentees-chart');
    if (!canvas || !weekly || !weekly.data || !weekly.labels) return;

    if (_weeklyAbsenteesChart) {
        _weeklyAbsenteesChart.destroy();
        _weeklyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark
        '#4C1D95', // Violet dark
        '#6D28D9', // Violet medium-dark
        '#7C3AED', // Violet medium
        '#8B5CF6', // Violet
        '#A78BFA', // Violet light
        '#C4B5FD'  // Violet ultra-light
    ];

    const totalAbsentees = weekly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? weekly.data : [1];
    const labelsToRender = hasData ? weekly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _weeklyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

function renderMonthlyAbsenteesChart(monthly) {
    const canvas = document.getElementById('monthly-absentees-chart');
    if (!canvas || !monthly || !monthly.data || !monthly.labels) return;

    if (_monthlyAbsenteesChart) {
        _monthlyAbsenteesChart.destroy();
        _monthlyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark purple
        '#EC2938', // Muted Red
        '#10B981', // Emerald green
        '#F59E0B', // Amber
        '#06B6D4', // Cyan
        '#E11D48'  // Rose
    ];

    const totalAbsentees = monthly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? monthly.data : [1];
    const labelsToRender = hasData ? monthly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _monthlyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

let _deptTrendChart = null;
let _subjectPerformanceChart = null;
let _shortageDistChart = null;
let _proofStatsChart = null;

let _adminSemChart = null;
let _adminMonthlyChart = null;
let _adminDeptChart = null;
function renderAdminCharts(chartsData) {
    if (typeof Chart === 'undefined') return;
    chartsData = chartsData || {};
    
    const semCtx = document.getElementById('admin-sem-attendance-chart');
    const monthlyCtx = document.getElementById('admin-monthly-trend-chart');
    const deptCtx = document.getElementById('admin-dept-attendance-chart');

    if (semCtx) {
        const semLabels = Object.keys(chartsData.semester_attendance || {});
        const semValues = Object.values(chartsData.semester_attendance || {});
        const labels = semLabels.length > 0 ? semLabels : ['SEM 1', 'SEM 2', 'SEM 3', 'SEM 4', 'SEM 5', 'SEM 6', 'SEM 7', 'SEM 8'];
        const values = semValues.length > 0 ? semValues : [0, 0, 0, 0, 0, 0, 0, 0];

        if (_adminSemChart) { _adminSemChart.destroy(); }
        _adminSemChart = new Chart(semCtx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Attendance %',
                    data: values,
                    backgroundColor: 'rgba(59, 130, 246, 0.75)',
                    borderColor: '#3B82F6',
                    borderWidth: 1.5,
                    borderRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }

    if (monthlyCtx) {
        const monthlyLabels = Object.keys(chartsData.department_trend || {});
        const monthlyValues = Object.values(chartsData.department_trend || {});
        const labels = monthlyLabels.length > 0 ? monthlyLabels : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
        const values = monthlyValues.length > 0 ? monthlyValues : [0, 0, 0, 0, 0, 0];
        
        if (_adminMonthlyChart) { _adminMonthlyChart.destroy(); }
        _adminMonthlyChart = new Chart(monthlyCtx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Attendance %',
                    data: values,
                    borderColor: '#10B981',
                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                    fill: true,
                    tension: 0.3,
                    borderWidth: 3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }

    if (deptCtx) {
        const deptLabels = Object.keys(chartsData.department_breakdown || {});
        const deptValues = Object.values(chartsData.department_breakdown || {});
        const labels = deptLabels.length > 0 ? deptLabels : ['CSE', 'ECE', 'ISE', 'ME', 'CE'];
        const values = deptValues.length > 0 ? deptValues : [0, 0, 0, 0, 0];

        if (_adminDeptChart) { _adminDeptChart.destroy(); }
        _adminDeptChart = new Chart(deptCtx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Attendance %',
                    data: values,
                    backgroundColor: 'rgba(124, 58, 237, 0.75)',
                    borderColor: '#7C3AED',
                    borderWidth: 1.5,
                    borderRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }
}

async function loadGlobalStats(suffix) {
    try {
        let stats;
        if (suffix === '-admin') {
            renderAdminCharts({});
            stats = await apiRequest('/admin/analytics');
            if (!stats) return;
            
            const el1 = document.getElementById('admin-overview-students');
            if (el1) el1.textContent = stats.total_students !== undefined ? stats.total_students : 0;
            
            const el2 = document.getElementById('admin-overview-teachers');
            if (el2) el2.textContent = stats.total_teachers !== undefined ? stats.total_teachers : 0;
            
            const el3 = document.getElementById('admin-overview-shortage');
            if (el3) el3.textContent = stats.below_80 !== undefined ? stats.below_80 : 0;
            
            const el4 = document.getElementById('admin-overview-proofs');
            if (el4) el4.textContent = stats.pending_proofs !== undefined ? stats.pending_proofs : 0;
            
            const el5 = document.getElementById('admin-overview-corrections');
            if (el5) el5.textContent = stats.pending_corrections !== undefined ? stats.pending_corrections : 0;
            
            const el6 = document.getElementById('admin-overview-avg-pct');
            if (el6) el6.textContent = (stats.avg_attendance !== undefined ? stats.avg_attendance : 0) + '%';
            
            renderAdminCharts(stats.charts || {});
            
            if (typeof loadFacultyAnalyticsSection === 'function') loadFacultyAnalyticsSection();
            
        } else {
            stats = await apiRequest('/attendance/global-stats');
            
            const el1 = document.getElementById('stat-total-students' + suffix);
            if (el1) el1.textContent = stats.total_students;
            
            const el2 = document.getElementById('stat-present-today' + suffix);
            if (el2) el2.textContent = stats.present_today;
            
            const el3 = document.getElementById('stat-absent-today' + suffix);
            if (el3) el3.textContent = stats.absent_today;
            
            const el4 = document.getElementById('stat-average-attendance' + suffix);
            if (el4) el4.textContent = stats.average_attendance + '%';
            
            const el5 = document.getElementById('stat-highest-attendance' + suffix);
            if (el5) el5.textContent = stats.highest_attendance + '%';
            
            const el6 = document.getElementById('stat-lowest-attendance' + suffix);
            if (el6) el6.textContent = stats.lowest_attendance + '%';
        }
    } catch (error) {
        console.error('Failed to load global stats:', error);
    }
}

// Cleanup complete

// Cleanup complete

function openPage(pageId) {
    // hide all sections
    document.querySelectorAll(".page-section, .content-section").forEach(page => {
        page.style.display = "none";
    });

    // show selected page
    const target = document.getElementById(pageId);
    if(target) {
        target.style.display = "block";
    }
}


// Auto-refresh Dashboard every 30 seconds if visible
setInterval(() => {
    const section = document.getElementById('section-dashboard');
    if (section && section.classList.contains('active')) {
        loadHomeData();
    }
}, 30000);

// Quick Action Functions
function openApproveProofs() {
    // Scroll to notifications or open the dropdown
    const bellBtn = document.getElementById('teacher-notif-bell-btn');
    if (bellBtn) {
        bellBtn.click();
    } else {
        alert('Check the notification bell for pending proofs.');
    }
}

function exportAttendance() {
    if (typeof downloadExcel === 'function') {
        // Switch to view records section first to ensure filters are available
        showSection('view');
        setTimeout(() => {
            downloadExcel();
        }, 100);
    } else {
        alert('Export function not available.');
    }
}

function sendWarningMessage() {
    // For MVP, just a simple alert or redirect to shortage view
    showSection('shortage');
    setTimeout(() => {
        alert('Select a student from the shortage list to send a warning message.');
    }, 300);
}


// ═══════════════════════════════════════════════════
//  HOME SECTION — load practical data
// ═══════════════════════════════════════════════════

async function loadHomeData() {
    try {
        const token = getToken();
        if (!token) return;

        const res = await fetch(`${API_BASE}/teachers/home-data`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();

        if (data.error) {
            console.error('Home data error:', data.error);
            return;
        }

        renderPendingProofs(data.pending_proofs || []);
        renderHomeShortage(data.shortage_students || []);
        renderRecentActivity(data.recent_activity || []);

    } catch (e) {
        console.error('loadHomeData failed:', e);
    }
}

// ── Pending Proof Approvals ────────────────────────
// ── Pending Proof Approvals ────────────────────────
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

async function submitRejectionById(attendanceId, reason) {
    try {
        const token = getToken();
        const res = await fetch(`${API_BASE}/attendance/update-attendance`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance_id: attendanceId, action: 'rejected', reason: reason })
        });
        const data = await res.json();
        if (res.ok) {
            const card = document.getElementById(`proof-card-${attendanceId}`);
            if (card) {
                card.style.opacity = '0';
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
        alert('Failed to reject proof.');
    }
}

function updatePendingBadge() {
    const remaining = document.querySelectorAll('[id^="proof-card-"]').length;
    const badge = document.getElementById('pending-count-badge');
    if (badge) {
        badge.textContent = remaining;
        badge.style.background = remaining > 0 ? 'var(--accent-purple)' : '#94a3b8';
    }
}

// ── Home Shortage ──────────────────────────────────
function renderHomeShortage(students) {
    const list = document.getElementById('home-shortage-list');
    if (!list) return;

    if (students.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No students with shortage</div>`;
        return;
    }

    // Show top 8 critical first
    const displayed = students.slice(0, 8);
    list.innerHTML = displayed.map(s => {
        let progress = parseFloat(s.percentage) || 0;
        progress = Math.max(0, Math.min(100, progress));
        const cls = progress < 60 ? 'critical' : 'warning';
        const strokeColor = progress < 60 ? '#EF4444' : '#F59E0B';
        const initials = s.student_name.substring(0, 2).toUpperCase();
        
        return `
            <div class="shortage-card-row">
                <div class="shortage-avatar-container">
                    <div class="shortage-avatar">${initials}</div>
                </div>
                <div class="shortage-row-info">
                    <div class="shortage-row-name" title="${s.student_name}">${s.student_name}</div>
                    <div class="shortage-row-meta" title="${s.subject}">${s.subject} &bull; ${s.attended}/${s.total} classes</div>
                </div>
                <div class="shortage-progress-container">
                    <div class="shortage-progress-text ${cls}">${progress.toFixed(progress % 1 === 0 ? 0 : 1)}%</div>
                    <div class="shortage-progress-bar-bg">
                        <div class="shortage-progress-bar-fill" style="width: ${progress}%; background-color: ${strokeColor};"></div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

// ── Recent Activity ────────────────────────────────
// ── Recent Activity ────────────────────────────────
function renderRecentActivity(records) {
    const list = document.getElementById('activity-feed-list');
    if (!list) return;

    if (records.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No recent activities</div>`;
        return;
    }

    const typeConfig = {
        'proof_uploaded': { icon: '📤', cls: 'upload' },
        'approved': { icon: '✅', cls: 'approval' },
        'rejected': { icon: '❌', cls: 'rejection' },
        'shortage_alert': { icon: '⚠️', cls: 'shortage' }
    };

    list.innerHTML = records.map(r => {
        const conf = typeConfig[r.type] || { icon: '🔔', cls: 'student' };
        const timeStr = r.timestamp ? timeAgo(r.timestamp) : 'Just now';
        
        return `
            <div class="activity-item">
                <div class="activity-icon ${conf.cls}">${conf.icon}</div>
                <div class="activity-content">
                    <div class="activity-message">
                        <strong>${r.student_name} (${r.usn})</strong>: ${r.message}
                    </div>
                    <div class="activity-time">${timeStr}</div>
                </div>
            </div>
        `;
    }).join('');
}

// ── Helpers ────────────────────────────────────────
function capitalize(s) {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}



function timeAgo(dateParam) {
    if (!dateParam) return '—';
    const date = typeof dateParam === 'object' ? dateParam : new Date(dateParam);
    const today = new Date();
    const seconds = Math.round((today - date) / 1000);
    const minutes = Math.round(seconds / 60);
    const hours = Math.round(minutes / 60);
    const days = Math.round(hours / 24);

    if (seconds < 60) {
        return 'Just now';
    } else if (minutes < 60) {
        return `${minutes}m ago`;
    } else if (hours < 24) {
        return `${hours}h ago`;
    } else if (days < 7) {
        return `${days}d ago`;
    } else {
        return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }
}

if (typeof openRejectionModal === 'function') window.openRejectionModal = openRejectionModal;
if (typeof selectQuickReason === 'function') window.selectQuickReason = selectQuickReason;
if (typeof handleRejectionInput === 'function') window.handleRejectionInput = handleRejectionInput;
if (typeof handleRejectionBackdropClick === 'function') window.handleRejectionBackdropClick = handleRejectionBackdropClick;

function updateAttendance(attendanceId, action) {
    updateAttendanceStatus(attendanceId, action);
}
window.updateAttendance = updateAttendance;

// Wrappers removed, function logic implemented directly in declarations

// --- Expose Inline Handlers to Global Scope (ES Module Fix) ---
if (typeof handleLogin === 'function') window.handleLogin = handleLogin;
if (typeof switchRole === 'function') window.switchRole = switchRole;
if (typeof showSection === 'function') window.showSection = showSection;
if (typeof logout === 'function') window.logout = logout;
if (typeof toggleSidebar === 'function') window.toggleSidebar = toggleSidebar;
if (typeof closeSidebar === 'function') window.closeSidebar = closeSidebar;
if (typeof toggleNotifDropdown === 'function') window.toggleNotifDropdown = toggleNotifDropdown;
if (typeof toggleRecordsView === 'function') window.toggleRecordsView = toggleRecordsView;
if (typeof closeProofModal === 'function') window.closeProofModal = closeProofModal;
if (typeof toggleTeacherNotifications === 'function') window.toggleTeacherNotifications = toggleTeacherNotifications;
if (typeof markAllNotifsRead === 'function') window.markAllNotifsRead = markAllNotifsRead;
if (typeof exportAttendance === 'function') window.exportAttendance = exportAttendance;
if (typeof loadStudentsForAttendance === 'function') window.loadStudentsForAttendance = loadStudentsForAttendance;
if (typeof markAll === 'function') window.markAll = markAll;
if (typeof submitAttendance === 'function') window.submitAttendance = submitAttendance;
if (typeof setQuickDateRange === 'function') window.setQuickDateRange = setQuickDateRange;
if (typeof filterRecords === 'function') window.filterRecords = filterRecords;

if (typeof printAttendance === 'function') window.printAttendance = printAttendance;

if (typeof printShortageReport === 'function') window.printShortageReport = printShortageReport;
if (typeof setRejectionReason === 'function') window.setRejectionReason = setRejectionReason;
if (typeof closeRejectionModal === 'function') window.closeRejectionModal = closeRejectionModal;
if (typeof submitRejection === 'function') window.submitRejection = submitRejection;
if (typeof showTab === 'function') window.showTab = showTab;
if (typeof loadUsers === 'function') window.loadUsers = loadUsers;
if (typeof openAddUserModal === 'function') window.openAddUserModal = openAddUserModal;
if (typeof closeAddUserModal === 'function') window.closeAddUserModal = closeAddUserModal;
if (typeof deleteUser === 'function') window.deleteUser = deleteUser;
if (typeof handleAddUser === 'function') window.handleAddUser = handleAddUser;
if (typeof loadStudentList === 'function') window.loadStudentList = loadStudentList;
if (typeof selectStudentSemester === 'function') window.selectStudentSemester = selectStudentSemester;
if (typeof selectShortageSemester === 'function') window.selectShortageSemester = selectShortageSemester;

// ════════════════════════════════════════════════════════════════
// TEACHER MANAGEMENT (HOD / ADMIN CONTROLS)
// ════════════════════════════════════════════════════════════════

let availableClasses = [
    '1st Sem CSE(ICB)',
    '2nd Sem CSE(ICB)',
    '3rd Sem CSE(ICB)',
    '4th Sem CSE(ICB)',
    '5th Sem CSE(ICB)',
    '6th Sem CSE(ICB)',
    '7th Sem CSE(ICB)',
    '8th Sem CSE(ICB)'
];

let allAdminTeachersList = [];

async function loadAdminTeachers() {
    const tbody = document.getElementById('teachers-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Loading teachers list...</td></tr>';

    try {
        const teachers = await apiRequest('/admin/teachers');
        allAdminTeachersList = teachers;
        if (teachers.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No teachers found</td></tr>';
            return;
        }

        tbody.innerHTML = teachers.map(t => {
            const allocBadges = t.allocations && t.allocations.length > 0 
                ? t.allocations.map(a => {
                    const type = (a.subject_type || '').toLowerCase();
                    let colorStyle = 'background: rgba(99,102,241,0.12); color: #4338CA; border: 1px solid rgba(99,102,241,0.2);';
                    if (type === 'lab') {
                        colorStyle = 'background: rgba(16,185,129,0.12); color: #065F46; border: 1px solid rgba(16,185,129,0.2);';
                    } else if (type === 'lab + theory' || type === 'theory + lab' || type === 'both') {
                        colorStyle = 'background: rgba(245,158,11,0.12); color: #92400E; border: 1px solid rgba(245,158,11,0.2);';
                    }
                    const semLabel = a.class_name || a.semester || '';
                    const displayLabel = semLabel ? `${a.subject_name} (${semLabel})` : a.subject_name;
                    return `<span class="badge" style="display: inline-block; padding: 3px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; ${colorStyle} margin-right: 4px; margin-bottom: 4px;">${displayLabel}</span>`;
                }).join('')
                : '<span style="color: var(--text-muted); font-style: italic;">No Subject Assigned</span>';

            return `
                <tr>
                    <td style="font-weight: 600;">${t.name}</td>
                    <td>${t.email}</td>
                    <td><div style="display: flex; flex-wrap: wrap;">${allocBadges}</div></td>
                    <td style="white-space: nowrap;">
                        <button class="btn btn-outline btn-sm" onclick="openTeacherModal(${t.id})" style="margin-right: 8px;">Edit</button>
                        <button class="btn btn-outline btn-sm" style="color: #D97706; border-color: rgba(217,119,6,0.2); font-weight: 600; margin-right: 8px;" onclick="resetUserPassword(${t.user_id}, '${t.name.replace(/'/g, "\\'")}', 'teacher')">Reset Pwd</button>
                        <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteTeacher(${t.id})">Delete</button>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color: var(--accent-red);">Error loading teachers: ${error.message}</td></tr>`;
        console.error('loadAdminTeachers error:', error);
    }
}

async function openTeacherModal(teacherId = null) {
    const modal = document.getElementById('teacher-modal');
    const titleEl = document.getElementById('teacher-modal-title');
    const idInput = document.getElementById('teacher-edit-id');
    const nameInput = document.getElementById('teacher-name-input');
    const emailInput = document.getElementById('teacher-email-input');
    const allocsContainer = document.getElementById('teacher-allocations-list');

    if (!modal) return;

    // Reset fields
    idInput.value = teacherId || '';
    nameInput.value = '';
    emailInput.value = '';
    allocsContainer.innerHTML = '';

    // Reset validation and counters
    UIService.clearAllValidationErrors('teacher-modal');
    UIService.updateCharCounter(nameInput, 'teacher-name-counter', 100);
    UIService.hideLoading('teacher-modal');
    window.teacherFormDirty = false;

    // Ensure all subjects are loaded for allocation
    try {
        allTeacherSubjects = await apiRequest('/admin/subjects') || [];
    } catch (error) {
        console.error('Failed to load subjects for allocation:', error);
    }

    if (teacherId) {
        titleEl.textContent = 'Edit Teacher';
        try {
            const teachers = await apiRequest('/admin/teachers');
            const teacher = teachers.find(t => t.id === teacherId);
            if (teacher) {
                nameInput.value = teacher.name;
                emailInput.value = teacher.email;
                
                UIService.updateCharCounter(nameInput, 'teacher-name-counter', 100);

                if (teacher.allocations && teacher.allocations.length > 0) {
                    teacher.allocations.forEach(a => {
                        addTeacherAllocationRow(a.class_name || a.semester, a.subject_id);
                    });
                }
            }
        } catch (error) {
            alert('Failed to load teacher details: ' + error.message);
        }
    } else {
        titleEl.textContent = 'Add Teacher';
        addTeacherAllocationRow();
    }

    modal.style.display = 'flex';
    setTimeout(() => { nameInput.focus(); }, 100);
}

function closeTeacherModal() {
    UIService.confirmCloseModal(window.teacherFormDirty, () => {
        const modal = document.getElementById('teacher-modal');
        if (modal) modal.style.display = 'none';
        window.teacherFormDirty = false;
    });
}

function addTeacherAllocationRow(selectedClass = '', selectedSubjectId = '') {
    const container = document.getElementById('teacher-allocations-list');
    if (!container) return;

    const rowId = 'alloc-row-' + Date.now() + Math.random().toString(36).substr(2, 5);

    const rowDiv = document.createElement('div');
    rowDiv.id = rowId;
    rowDiv.className = 'allocation-row';
    rowDiv.style.display = 'flex';
    rowDiv.style.gap = '10px';
    rowDiv.style.marginBottom = '8px';

    const classSelect = document.createElement('select');
    classSelect.className = 'form-select';
    classSelect.style.flex = '1';
    classSelect.style.color = '#000000';
    classSelect.innerHTML = `<option value="">Select Class</option>` + 
        availableClasses.map(c => `<option value="${c}" ${c === selectedClass ? 'selected' : ''}>${c}</option>`).join('');

    const subjectSelect = document.createElement('select');
    subjectSelect.className = 'form-select';
    subjectSelect.style.flex = '1.2';
    subjectSelect.style.color = '#000000';
    subjectSelect.innerHTML = `<option value="">Select Subject/Lab</option>`;

    const updateSubjects = () => {
        const selectedVal = classSelect.value;
        const previousVal = subjectSelect.value;
        subjectSelect.innerHTML = `<option value="">Select Subject/Lab</option>`;

        let filtered = allTeacherSubjects;
        if (selectedVal) {
            filtered = allTeacherSubjects.filter(sub => sub.semester === selectedVal);
        }

        filtered.forEach(sub => {
            const opt = document.createElement('option');
            opt.value = sub.id;
            opt.textContent = selectedVal ? `${sub.name} (${sub.subject_type})` : `${sub.name} (${sub.subject_type}) - ${sub.semester}`;
            
            const matchesSelectedId = selectedSubjectId && sub.id === parseInt(selectedSubjectId);
            const matchesPreviousVal = previousVal && sub.id === parseInt(previousVal);
            if (matchesSelectedId || matchesPreviousVal) {
                opt.selected = true;
            }
            subjectSelect.appendChild(opt);
        });
    };

    const handleSubjectChange = () => {
        const selectedSubId = parseInt(subjectSelect.value);
        if (!selectedSubId) return;

        const subject = allTeacherSubjects.find(sub => sub.id === selectedSubId);
        if (subject && subject.semester && classSelect.value !== subject.semester) {
            classSelect.value = subject.semester;
            updateSubjects();
        }
    };

    classSelect.addEventListener('change', updateSubjects);
    subjectSelect.addEventListener('change', handleSubjectChange);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-outline';
    deleteBtn.style.padding = '8px 12px';
    deleteBtn.style.color = '#000000';
    deleteBtn.style.borderColor = 'rgba(236,41,56,0.2)';
    deleteBtn.innerHTML = '&times;';
    deleteBtn.onclick = () => {
        rowDiv.remove();
    };

    rowDiv.appendChild(classSelect);
    rowDiv.appendChild(subjectSelect);
    rowDiv.appendChild(deleteBtn);
    container.appendChild(rowDiv);

    // Always run updateSubjects initially so the Subject dropdown is populated
    updateSubjects();
}

async function saveTeacher() {
    const id = document.getElementById('teacher-edit-id').value;
    const name = document.getElementById('teacher-name-input').value;
    const email = document.getElementById('teacher-email-input').value;
    const allocsContainer = document.getElementById('teacher-allocations-list');

    // Format
    const formattedName = Formatter.formatName(name);
    const formattedEmail = Formatter.formatEmail(email);

    document.getElementById('teacher-name-input').value = formattedName;
    document.getElementById('teacher-email-input').value = formattedEmail;

    // Validate Core Fields
    const errors = ValidationEngine.validateTeacher(id, formattedName, formattedEmail);

    // Validate Allocations
    const allocations = [];
    const rows = allocsContainer.querySelectorAll('.allocation-row');
    let hasInvalidAlloc = false;

    rows.forEach(row => {
        const selects = row.querySelectorAll('select');
        const class_name = selects[0].value;
        const subject_id = selects[1].value;

        if (class_name && subject_id) {
            allocations.push({
                class_name: class_name,
                subject_id: parseInt(subject_id)
            });
        } else if (class_name || subject_id) {
            hasInvalidAlloc = true;
        }
    });

    UIService.clearAllValidationErrors('teacher-modal');

    // Handle Core Errors
    if (Object.keys(errors).length > 0) {
        for (const key in errors) {
            UIService.showError(document.getElementById(key), errors[key]);
        }
        UIService.focusFirstInvalid('teacher-modal');
        return;
    }

    // Handle Allocation Errors
    if (hasInvalidAlloc) {
        UIService.showToast(MessageBundle.teacher_allocation_invalid, 'warning');
        return;
    }

    // Double-submit protection & loading state
    const btn = document.getElementById('teacher-save-btn');
    btn.disabled = true;
    const originalText = btn.textContent;
    btn.textContent = 'Saving...';
    UIService.showLoading('teacher-modal');

    const payload = {
        name: formattedName,
        email: formattedEmail,
        allocations: allocations
    };

    try {
        let result;
        if (id) {
            result = await apiRequest(`/admin/teachers/${id}`, 'PUT', payload);
            UIService.hideLoading('teacher-modal');
            UIService.showToast(MessageBundle.update_teacher_success, 'success');
            window.teacherFormDirty = false;
            
            const modal = document.getElementById('teacher-modal');
            if (modal) modal.style.display = 'none';
            loadAdminTeachers();
        } else {
            result = await apiRequest('/admin/teachers', 'POST', payload);
            UIService.hideLoading('teacher-modal');
            UIService.showToast(MessageBundle.save_teacher_success, 'success');
            window.teacherFormDirty = false;
            
            const modal = document.getElementById('teacher-modal');
            if (modal) modal.style.display = 'none';
            loadAdminTeachers();
            showCredentialsModal(result.username, result.password);
        }
    } catch (error) {
        UIService.hideLoading('teacher-modal');
        UIService.showToast(ErrorMapper.map(error), 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = originalText;
    }
}

async function deleteTeacher(teacherId) {
    if (!confirm('Are you sure you want to delete this teacher? This will remove all their classroom allocations permanently.')) {
        return;
    }

    try {
        await apiRequest(`/admin/teachers/${teacherId}`, 'DELETE');
        alert('Teacher deleted successfully.');
        loadAdminTeachers();
    } catch (error) {
        alert('Failed to delete teacher: ' + error.message);
    }
}

function showCredentialsModal(username, password) {
    const modal = document.getElementById('credentials-modal');
    const uEl = document.getElementById('cred-username');
    const pEl = document.getElementById('cred-password');

    if (modal && uEl && pEl) {
        uEl.textContent = username;
        pEl.textContent = password;
        modal.style.display = 'flex';
    }
}

function closeCredentialsModal() {
    const modal = document.getElementById('credentials-modal');
    if (modal) modal.style.display = 'none';
}

function copyCreds(elementId) {
    const text = document.getElementById(elementId)?.textContent;
    if (text) {
        navigator.clipboard.writeText(text)
            .then(() => {
                alert('Copied to clipboard!');
            })
            .catch(err => {
                console.error('Failed to copy: ', err);
            });
    }
}

// Window exposes for globals
window.loadAdminTeachers = loadAdminTeachers;
window.openTeacherModal = openTeacherModal;
window.closeTeacherModal = closeTeacherModal;
window.addTeacherAllocationRow = addTeacherAllocationRow;
window.saveTeacher = saveTeacher;
window.deleteTeacher = deleteTeacher;
window.showCredentialsModal = showCredentialsModal;
window.closeCredentialsModal = closeCredentialsModal;
window.copyCreds = copyCreds;

// ════════════════════════════════════════════════════════════════
// STUDENT directory MANAGEMENT (ADMIN CONTROLS)
// ════════════════════════════════════════════════════════════════

let allAdminStudentsList = [];
let _currentAdminStudentSemester = 'All Semesters';
let _currentAdminShortageSemester = 'All Semesters';

async function loadAdminStudents() {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Loading students...</td></tr>';
    
    try {
        const url = _currentAdminStudentSemester && _currentAdminStudentSemester !== 'All Semesters'
            ? `/admin/students?semester=${encodeURIComponent(_currentAdminStudentSemester)}`
            : '/admin/students';
        const students = await apiRequest(url);
        allAdminStudentsList = students;
        renderStudentsTable(students);
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell" style="color:var(--accent-red);">Error: ${e.message}</td></tr>`;
    }
}

function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No students found</td></tr>';
        return;
    }
    
    tbody.innerHTML = students.map(s => `
        <tr data-student-usn="${s.usn}">
            <td style="font-weight: 600;">${s.usn}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.parent_mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.semester || 'Unallocated'}</td>
            <td style="white-space: nowrap;">
                <button class="btn btn-outline btn-sm" onclick="openStudentModal('${s.usn}')" style="margin-right: 8px;">Edit</button>
                <button class="btn btn-outline btn-sm" style="color: #D97706; border-color: rgba(217,119,6,0.2); font-weight: 600; margin-right: 8px;" onclick="resetUserPassword(${s.user_id}, '${(s.name || '').replace(/'/g, "\\'")}', 'student')">Reset Pwd</button>
                <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteStudent('${s.usn}')">Delete</button>
            </td>
        </tr>
    `).join('');
}

function searchStudents() {
    const query = document.getElementById('student-search-input').value.toLowerCase().trim();
    if (!query) {
        renderStudentsTable(allAdminStudentsList);
        return;
    }
    
    const filtered = allAdminStudentsList.filter(s => 
        s.usn.toLowerCase().includes(query) || 
        (s.name && s.name.toLowerCase().includes(query)) ||
        (s.email && s.email.toLowerCase().includes(query))
    );
    renderStudentsTable(filtered);
}

async function openStudentModal(studentUsn = null) {
    const modal = document.getElementById('student-modal');
    const titleEl = document.getElementById('student-modal-title');
    const usnInput = document.getElementById('student-usn-input');
    const nameInput = document.getElementById('student-name-input');
    const emailInput = document.getElementById('student-email-input');
    const mobileInput = document.getElementById('student-mobile-input');
    const parentMobileInput = document.getElementById('student-parent-mobile-input');
    const semesterInput = document.getElementById('student-semester-input');

    if (!modal) return;

    usnInput.value = '';
    usnInput.disabled = false;
    nameInput.value = '';
    emailInput.value = '';
    mobileInput.value = '';
    parentMobileInput.value = '';
    semesterInput.value = '';

    // Reset validation and counters
    UIService.clearAllValidationErrors('student-modal');
    UIService.updateCharCounter(usnInput, 'student-usn-counter', 20);
    UIService.updateCharCounter(nameInput, 'student-name-counter', 100);
    UIService.updateCharCounter(mobileInput, 'student-mobile-counter', 10);
    UIService.updateCharCounter(parentMobileInput, 'student-parent-mobile-counter', 10);
    UIService.hideLoading('student-modal');
    
    // Reset dirty flag
    window.studentFormDirty = false;

    if (studentUsn) {
        titleEl.textContent = 'Edit Student';
        usnInput.value = studentUsn;
        usnInput.disabled = true;

        const student = allAdminStudentsList.find(s => s.usn === studentUsn);
        if (student) {
            nameInput.value = student.name || '';
            emailInput.value = student.email || '';
            mobileInput.value = student.mobile_no || '';
            parentMobileInput.value = student.parent_mobile_no || '';
            semesterInput.value = student.semester || '';
            
            UIService.updateCharCounter(nameInput, 'student-name-counter', 100);
            UIService.updateCharCounter(mobileInput, 'student-mobile-counter', 10);
            UIService.updateCharCounter(parentMobileInput, 'student-parent-mobile-counter', 10);
        }
    } else {
        titleEl.textContent = 'Add Student';
    }

    modal.style.display = 'flex';
    setTimeout(() => {
        if (studentUsn) {
            nameInput.focus();
        } else {
            usnInput.focus();
        }
    }, 100);
}

function closeStudentModal() {
    UIService.confirmCloseModal(window.studentFormDirty, () => {
        const modal = document.getElementById('student-modal');
        if (modal) modal.style.display = 'none';
        window.studentFormDirty = false;
    });
}

async function saveStudent() {
    const usn = document.getElementById('student-usn-input').value;
    const name = document.getElementById('student-name-input').value;
    const email = document.getElementById('student-email-input').value;
    const mobile_no = document.getElementById('student-mobile-input').value;
    const parent_mobile_no = document.getElementById('student-parent-mobile-input').value;
    const semester = document.getElementById('student-semester-input').value;
    const isEdit = document.getElementById('student-usn-input').disabled;

    // Apply Formatters
    const formattedUsn = Formatter.formatUSN(usn);
    const formattedName = Formatter.formatName(name);
    const formattedEmail = Formatter.formatEmail(email);
    const formattedMobile = mobile_no.trim();
    const formattedParentMobile = parent_mobile_no.trim();

    // Set formatted values back in inputs
    document.getElementById('student-usn-input').value = formattedUsn;
    document.getElementById('student-name-input').value = formattedName;
    document.getElementById('student-email-input').value = formattedEmail;

    // Validate
    const errors = ValidationEngine.validateStudent(
        formattedUsn,
        formattedName,
        formattedEmail,
        formattedMobile,
        formattedParentMobile,
        semester,
        isEdit
    );

    UIService.clearAllValidationErrors('student-modal');

    if (Object.keys(errors).length > 0) {
        for (const key in errors) {
            UIService.showError(document.getElementById(key), errors[key]);
        }
        UIService.focusFirstInvalid('student-modal');
        return;
    }

    // Double-submit protection & loading state
    const btn = document.getElementById('student-save-btn');
    btn.disabled = true;
    const originalText = btn.textContent;
    btn.textContent = 'Saving...';
    UIService.showLoading('student-modal');

    const payload = {
        usn: formattedUsn,
        name: formattedName,
        email: formattedEmail,
        mobile_no: formattedMobile,
        parent_mobile_no: formattedParentMobile,
        semester: semester
    };

    try {
        if (isEdit) {
            await apiRequest(`/admin/students/${formattedUsn}`, 'PUT', payload);
            UIService.hideLoading('student-modal');
            UIService.showToast(MessageBundle.update_student_success, 'success');
            window.studentFormDirty = false;
            
            // Clean up and close
            const modal = document.getElementById('student-modal');
            if (modal) modal.style.display = 'none';
            loadAdminStudents();
        } else {
            const result = await apiRequest('/admin/students', 'POST', payload);
            UIService.hideLoading('student-modal');
            UIService.showToast(MessageBundle.save_student_success, 'success');
            window.studentFormDirty = false;
            
            const modal = document.getElementById('student-modal');
            if (modal) modal.style.display = 'none';
            loadAdminStudents();
            showCredentialsModal(result.username, result.password);
        }
    } catch (e) {
        UIService.hideLoading('student-modal');
        UIService.showToast(ErrorMapper.map(e), 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = originalText;
    }
}

async function deleteStudent(usn) {
    if (!confirm(`Are you sure you want to delete student ${usn}? All their attendance records will be deleted permanently.`)) {
        return;
    }

    try {
        await apiRequest(`/admin/students/${usn}`, 'DELETE');
        alert('Student deleted successfully.');
        loadAdminStudents();
    } catch (e) {
        alert('Failed to delete student: ' + e.message);
    }
}

window.loadAdminStudents = loadAdminStudents;
window.renderStudentsTable = renderStudentsTable;
window.searchStudents = searchStudents;
window.openStudentModal = openStudentModal;
window.closeStudentModal = closeStudentModal;
window.saveStudent = saveStudent;
window.deleteStudent = deleteStudent;
/** Generic function to download Excel files from backend endpoints */
async function downloadExcelFromEndpoint(url, defaultFilename) {
    const token = getToken();
    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) throw new Error('Download failed');
        
        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        
        let filename = defaultFilename;
        const disposition = response.headers.get('content-disposition');
        if (disposition && disposition.indexOf('attachment') !== -1) {
            const filenameRegex = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/;
            const matches = filenameRegex.exec(disposition);
            if (matches != null && matches[1]) { 
                filename = matches[1].replace(/['"]/g, '');
            }
        }
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
        alert('Error downloading file: ' + error.message);
    }
}

async function exportStudentDirectory() {
    const sem = _currentStudentSemester || '4th_Sem_CSE_ICB';
    const url = `${API_BASE}/teachers/export-students?semester=${encodeURIComponent(sem)}`;
    const filename = `Student_Directory_${sem.replace(/\s+/g, '_')}.xlsx`;
    await downloadExcelFromEndpoint(url, filename);
}

async function downloadTeacherTemplate() {
    const url = `${API_BASE}/admin/download-teacher-template`;
    await downloadExcelFromEndpoint(url, 'Teacher_Import_Template.xlsx');
}

let currentImportPreviewData = [];
let currentImportFilename = '';

async function uploadBulkTeachers(event) {
    const file = event.target.files[0];
    if (!file) return;

    const allowedExtensions = ['xls', 'xlsx'];
    const fileExt = file.name.split('.').pop().toLowerCase();
    if (!allowedExtensions.includes(fileExt)) {
        alert('Invalid file format. Only Excel files (.xls, .xlsx) are allowed.');
        event.target.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-teachers/preview`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        
        if (!response.ok) throw new Error(data.error || 'Preview failed');

        currentImportPreviewData = data.preview_data;
        currentImportFilename = data.filename;
        
        const tbody = document.getElementById('import-preview-tbody');
        tbody.innerHTML = currentImportPreviewData.map(row => {
            let statusBadge = '';
            if (row.status_code === 1) statusBadge = '<span class="badge" style="background: #D1FAE5; color: #065F46; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🟢 Ready</span>';
            else if (row.status_code === 2) statusBadge = '<span class="badge" style="background: #FEF3C7; color: #92400E; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🟡 Update</span>';
            else statusBadge = '<span class="badge" style="background: #FEE2E2; color: #991B1B; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🔴 Failed</span>';
            
            const subjectsHtml = row.valid_subjects.map(s => s.name).join(', ') || '-';
            
            return `
                <tr>
                    <td style="vertical-align: middle;">${statusBadge}</td>
                    <td style="vertical-align: middle; font-weight: 600;">${row.name}</td>
                    <td style="vertical-align: middle;">${row.email}</td>
                    <td style="vertical-align: middle; font-size: 0.85rem; color: #374151;">${subjectsHtml}</td>
                    <td style="vertical-align: middle; color: ${row.status_code === 3 ? '#991B1B' : '#4B5563'}; font-size: 0.85rem; max-width: 250px;">${row.message.replace(/\n/g, '<br>')}</td>
                </tr>
            `;
        }).join('');
        
        const confirmBtn = document.getElementById('confirm-import-btn');
        const validCount = currentImportPreviewData.filter(r => r.status_code === 1 || r.status_code === 2).length;
        if (validCount === 0) {
            confirmBtn.disabled = true;
            confirmBtn.style.opacity = '0.5';
        } else {
            confirmBtn.disabled = false;
            confirmBtn.style.opacity = '1';
        }
        
        document.getElementById('import-teachers-modal').style.display = 'flex';
    } catch (e) {
        alert('Error: ' + e.message);
    } finally {
        event.target.value = '';
    }
}

function closeImportModal() {
    document.getElementById('import-teachers-modal').style.display = 'none';
}

async function confirmImport() {
    const confirmBtn = document.getElementById('confirm-import-btn');
    confirmBtn.disabled = true;
    confirmBtn.innerText = 'Importing...';
    
    try {
        const mode = document.querySelector('input[name="import-mode"]:checked').value;
        const token = getToken();
        
        const payload = {
            filename: currentImportFilename,
            mode: mode,
            preview_data: currentImportPreviewData
        };
        
        const response = await fetch(`${API_BASE}/admin/import-teachers/confirm`, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import failed');
        
        if (data.credentials_excel) {
            const link = document.createElement("a");
            link.href = "data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64," + data.credentials_excel;
            link.download = data.credentials_filename || "Teacher_Credentials.xlsx";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
        
        alert('Import successful! Credentials have been downloaded if applicable.');
        closeImportModal();
        loadAdminTeachers();
    } catch (e) {
        alert('Error confirming import: ' + e.message);
    } finally {
        confirmBtn.disabled = false;
        confirmBtn.innerText = 'Confirm Import';
    }
}

function openTeacherSubjectsModal(allocsJson) {
    let allocs = [];
    if (typeof allocsJson === 'string') {
        allocs = JSON.parse(allocsJson);
    } else {
        allocs = allocsJson;
    }
    
    const list = document.getElementById('teacher-subjects-list');
    list.innerHTML = allocs.map(a => `
        <div style="padding: 12px; background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 8px;">
            <div style="font-weight: 600; color: #111827; font-size: 1rem;">${a.subject_name}</div>
            <div style="color: #6B7280; font-size: 0.85rem; margin-top: 4px;">Semester: ${a.class_name || a.semester || 'N/A'}</div>
            <div style="color: #6B7280; font-size: 0.85rem;">Type: ${a.subject_type || 'N/A'}</div>
        </div>
    `).join('');
    
    document.getElementById('teacher-subjects-modal').style.display = 'flex';
}

function closeTeacherSubjectsModal() {
    document.getElementById('teacher-subjects-modal').style.display = 'none';
}

async function printTeachersList() {
    const token = getToken();
    try {
        const response = await fetch(`${API_BASE}/admin/teachers`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const teachers = await response.json();
        if (teachers.error) throw new Error(teachers.error);

        // Fetch Logo as Base64 to ensure it renders in the print window
        let base64Logo = '';
        try {
            const logoRes = await fetch('../assets/images/alvas-logo.png');
            const blob = await logoRes.blob();
            base64Logo = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        } catch (e) {
            console.warn('Failed to load logo as base64', e);
            // Fallback for relative path if fetch fails
            base64Logo = '../assets/images/alvas-logo.png';
        }

        const printWindow = window.open('', '_blank');
        const d = new Date();
        const dateStr = d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-US');

        let rows = '';
        teachers.forEach((t, i) => {
            let subjectsHtml = '';
            const assignments = t.assigned_subjects || t.subjects;
            
            if (assignments && assignments.length > 0) {
                subjectsHtml = assignments.map(s => 
                    `<div style="margin-bottom: 6px; line-height: 1.4;">&bull; ${s.subject || 'Unknown'} (${s.semester || 'Unknown'} ${s.class || ''})</div>`
                ).join('');
            } else {
                subjectsHtml = '<span style="color: #6b7280; font-style: italic;">No Subjects Assigned</span>';
            }

            rows += `<tr>
                <td style="text-align:center; vertical-align:top;">${i+1}</td>
                <td style="font-weight:600; vertical-align:top;">${t.teacher_name || t.name || '-'}</td>
                <td style="vertical-align:top;">${t.email || '-'}</td>
                <td style="text-align:center; vertical-align:top;">${t.teacher_type || '-'}</td>
                <td style="vertical-align:top;">${subjectsHtml}</td>
            </tr>`;
        });

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Teacher Directory Report</title>
                <style>
                    body { 
                        font-family: Calibri, 'Segoe UI', Tahoma, sans-serif; 
                        padding: 20px; 
                        color: #1f2937; 
                        margin: 0;
                    }
                    .print-header-row {
                        display: flex; 
                        align-items: center; 
                        justify-content: flex-start; 
                        margin-bottom: 5px;
                    }
                    .print-logo-container {
                        flex: 0 0 80px; 
                        text-align: left;
                    }
                    .print-logo-container img {
                        width: 75px; 
                        height: auto;
                    }
                    .print-college-info {
                        flex: 1; 
                        text-align: center; 
                        font-family: 'Times New Roman', Times, serif; 
                        line-height: 1.2;
                    }
                    .print-divider {
                        border-top: 2.5px solid #AF2636; 
                        margin-bottom: 10px;
                    }
                    .print-dept-header {
                        text-align: center;
                        margin-bottom: 15px;
                    }
                    .print-dept-name {
                        font-size: 11pt; 
                        margin-bottom: 3px; 
                        font-weight: bold;
                    }
                    .print-report-title { 
                        font-size: 12pt; 
                        font-weight: bold; 
                        color: #1f2937; 
                        text-transform: uppercase; 
                        letter-spacing: 1px;
                        text-decoration: underline;
                    }
                    .meta-info { 
                        display: flex; 
                        justify-content: space-between; 
                        font-size: 11px; 
                        margin-bottom: 15px; 
                        color: #4b5563; 
                    }
                    table { 
                        width: 100%; 
                        border-collapse: collapse; 
                        font-size: 11px; 
                    }
                    th, td { 
                        border: 1px solid #9ca3af; 
                        padding: 10px 8px; 
                        text-align: left; 
                    }
                    th { 
                        background-color: #1e3a8a; 
                        font-weight: bold; 
                        color: #ffffff; 
                        font-size: 12px;
                    }
                    tr:nth-child(even) { background-color: #f3f4f6; }
                    tr { page-break-inside: avoid; }
                    
                    /* Footer for pagination */
                    @page { 
                        size: A4 portrait; 
                        margin: 15mm; 
                        @bottom-right {
                            content: "Page " counter(page) " of " counter(pages);
                            font-family: Calibri, sans-serif;
                            font-size: 10px;
                            color: #6b7280;
                        }
                    }
                    
                    @media print {
                        body { padding: 0; }
                        thead { display: table-header-group; }
                        tfoot { display: table-footer-group; }
                    }
                </style>
            </head>
            <body onload="window.print()">
                <div class="print-header-row">
                    <div class="print-logo-container">
                        <img src="${base64Logo}" alt="AIET Logo" onerror="this.style.display='none'">
                    </div>
                    <div class="print-college-info">
                        <div style="color: #AF2636; font-size: 15pt; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">ALVA'S INSTITUTE OF ENGINEERING &amp; TECHNOLOGY</div>
                        <div style="color: #2F74B4; font-size: 9pt; font-weight: bold; margin-bottom: 1px;">(A Unit of Alva's Education Foundation, Moodbidri)</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">Shobhavana Campus, Mijar-574225, Moodbidri &ndash; 574225, Mangalore, D.K.</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">An Autonomous Institution, Affiliated to VTU, Belagavi, Approved by AICTE, New Delhi</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 0px;">Accredited by NAAC with A+ Grade &amp; NBA (CSE &amp; ECE)</div>
                    </div>
                </div>
                
                <div class="print-divider"></div>

                <div class="print-dept-header">
                    <div class="print-dept-name">DEPARTMENT OF COMPUTER SCIENCE &amp; ENGINEERING (ICB)</div>
                    <div class="print-report-title">TEACHER DIRECTORY REPORT</div>
                </div>
                <div class="meta-info">
                    <div><strong>Generated On:</strong> ${dateStr}</div>
                    <div><strong>Generated By:</strong> Admin</div>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th style="width: 50px; text-align: center;">Sl. No.</th>
                            <th style="width: 25%;">Teacher Name</th>
                            <th style="width: 20%;">Email</th>
                            <th style="width: 10%; text-align: center;">Teacher Type</th>
                            <th style="width: 45%;">Assigned Subjects & Classes</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.length > 0 ? rows : '<tr><td colspan="5" style="text-align:center;">No teachers found</td></tr>'}
                    </tbody>
                </table>
            </body>
            </html>
        `;
        printWindow.document.write(html);
        printWindow.document.close();
    } catch (e) {
        alert('Error preparing print report: ' + e.message);
    }
}

async function exportAdminStudentsList() {
    const query = document.getElementById('student-search-input')?.value?.trim() || '';
    const url = `${API_BASE}/admin/export-students?search=${encodeURIComponent(query)}`;
    await downloadExcelFromEndpoint(url, 'Students_List.xlsx');
}

async function exportAdminTeachersList() {
    const url = `${API_BASE}/admin/export-teachers`;
    await downloadExcelFromEndpoint(url, 'Teacher_Directory.xlsx');
}

async function exportAdminSubjectsList() {
    const url = `${API_BASE}/admin/export-subjects`;
    await downloadExcelFromEndpoint(url, 'Subject_Directory.xlsx');
}

let allAdminSubjectsList = [];
let _currentSubjectSemester = 'All Semesters';

async function loadAdminSubjects() {
    const tbody = document.getElementById('subjects-tbody');
    if (!tbody) return;

    tbody.innerHTML = `
        <tr><td colspan="4" class="empty-cell">
            <div style="display:flex; justify-content:center; align-items:center; gap:8px;">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-modal 1s linear infinite;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2v4"></path></svg>
                Loading subjects...
            </div>
        </td></tr>
    `;

    try {
        const url = `/admin/subjects?semester=${encodeURIComponent(_currentSubjectSemester)}`;
        const subjects = await apiRequest(url);
        allAdminSubjectsList = subjects;
        renderSubjectsTable(subjects);
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color:var(--accent-red);">Failed to load subjects: ${e.message}</td></tr>`;
    }
}

function renderSubjectsTable(subjects) {
    const tbody = document.getElementById('subjects-tbody');
    if (!tbody) return;

    if (subjects.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell">No subjects found for the selected semester.</td></tr>`;
        return;
    }

    tbody.innerHTML = subjects.map(sub => `
        <tr>
            <td style="font-weight: 500; color: var(--text-color);">${sub.name}</td>
            <td><span class="badge-${sub.subject_type.toLowerCase().includes('lab') ? 'pending' : 'approved'}">${sub.subject_type}</span></td>
            <td>${sub.semester || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td style="white-space: nowrap;">
                <button class="btn btn-outline btn-sm" onclick="openSubjectModal(${sub.id})" style="margin-right: 8px;">Edit</button>
                <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteSubject(${sub.id})">Delete</button>
            </td>
        </tr>
    `).join('');
}

function selectSubjectSemester(semester) {
    _currentSubjectSemester = semester;
    
    // Update active tab button style specifically under section-subjects
    document.querySelectorAll('#section-subjects .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });
    
    let activeBtnId = 'btn-subject-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-subject-sem-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');
    
    loadAdminSubjects();
}

function selectStudentSemesterTab(semester) {
    _currentAdminStudentSemester = semester;
    
    // Update active tab button style specifically under all-students-view
    document.querySelectorAll('#all-students-view .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });
    
    let activeBtnId = 'btn-student-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-student-sem-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');
    
    loadAdminStudents();
}

async function openSubjectModal(subjectId = null) {
    const modal = document.getElementById('subject-modal');
    const titleEl = document.getElementById('subject-modal-title');
    const editIdInput = document.getElementById('subject-edit-id');
    const nameInput = document.getElementById('subject-name-input');
    const typeInput = document.getElementById('subject-type-input');
    const semesterInput = document.getElementById('subject-semester-input');

    if (!modal) return;

    editIdInput.value = '';
    nameInput.value = '';
    typeInput.value = 'Theory';
    semesterInput.value = '';

    // Reset validation and counters
    UIService.clearAllValidationErrors('subject-modal');
    UIService.updateCharCounter(nameInput, 'subject-name-counter', 100);
    UIService.hideLoading('subject-modal');
    window.subjectFormDirty = false;

    if (subjectId) {
        titleEl.textContent = 'Edit Subject';
        editIdInput.value = subjectId;

        const sub = allAdminSubjectsList.find(s => s.id === subjectId);
        if (sub) {
            nameInput.value = sub.name || '';
            typeInput.value = sub.subject_type || 'Theory';
            semesterInput.value = sub.semester || '';
            
            UIService.updateCharCounter(nameInput, 'subject-name-counter', 100);
        }
    } else {
        titleEl.textContent = 'Add Subject';
    }

    modal.style.display = 'flex';
    setTimeout(() => { nameInput.focus(); }, 100);
}

function closeSubjectModal() {
    UIService.confirmCloseModal(window.subjectFormDirty, () => {
        const modal = document.getElementById('subject-modal');
        if (modal) modal.style.display = 'none';
        window.subjectFormDirty = false;
    });
}

async function saveSubject() {
    const editId = document.getElementById('subject-edit-id').value;
    const name = document.getElementById('subject-name-input').value;
    const subject_type = document.getElementById('subject-type-input').value;
    const semester = document.getElementById('subject-semester-input').value;

    // Format
    const formattedName = Formatter.formatSubject(name);
    document.getElementById('subject-name-input').value = formattedName;

    // Validate
    const errors = ValidationEngine.validateSubject(editId, formattedName, subject_type, semester);

    UIService.clearAllValidationErrors('subject-modal');

    if (Object.keys(errors).length > 0) {
        for (const key in errors) {
            UIService.showError(document.getElementById(key), errors[key]);
        }
        UIService.focusFirstInvalid('subject-modal');
        return;
    }

    // Double-submit protection & loading state
    const btn = document.getElementById('subject-save-btn');
    btn.disabled = true;
    const originalText = btn.textContent;
    btn.textContent = 'Saving...';
    UIService.showLoading('subject-modal');

    const payload = { name: formattedName, subject_type, semester };

    try {
        if (editId) {
            await apiRequest(`/admin/subjects/${editId}`, 'PUT', payload);
            UIService.hideLoading('subject-modal');
            UIService.showToast(MessageBundle.update_subject_success, 'success');
            window.subjectFormDirty = false;
            
            const modal = document.getElementById('subject-modal');
            if (modal) modal.style.display = 'none';
        } else {
            await apiRequest('/admin/subjects', 'POST', payload);
            UIService.hideLoading('subject-modal');
            UIService.showToast(MessageBundle.save_subject_success, 'success');
            window.subjectFormDirty = false;
            
            const modal = document.getElementById('subject-modal');
            if (modal) modal.style.display = 'none';
        }
        loadAdminSubjects();
    } catch (e) {
        UIService.hideLoading('subject-modal');
        UIService.showToast(ErrorMapper.map(e), 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = originalText;
    }
}

async function deleteSubject(subjectId) {
    const sub = allAdminSubjectsList.find(s => s.id === subjectId);
    const subName = sub ? sub.name : 'this subject';
    
    if (!confirm(`Are you sure you want to delete "${subName}"? All its classes and attendance records will be deleted permanently.`)) {
        return;
    }

    try {
        await apiRequest(`/admin/subjects/${subjectId}`, 'DELETE');
        alert('Subject deleted successfully.');
        loadAdminSubjects();
    } catch (e) {
        alert('Failed to delete subject: ' + e.message);
    }
}

async function downloadStudentTemplate() {
    const url = `${API_BASE}/admin/download-student-template`;
    await downloadExcelFromEndpoint(url, 'Student_Import_Template.xlsx');
}

async function printStudentsList() {
    const token = getToken();
    try {
        const url = _currentAdminStudentSemester && _currentAdminStudentSemester !== 'All Semesters'
            ? `${API_BASE}/admin/students?semester=${encodeURIComponent(_currentAdminStudentSemester)}`
            : `${API_BASE}/admin/students`;
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const students = await response.json();
        if (students.error) throw new Error(students.error);

        let base64Logo = '';
        try {
            const logoRes = await fetch('../assets/images/alvas-logo.png');
            const blob = await logoRes.blob();
            base64Logo = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        } catch (e) {
            console.warn('Failed to load logo as base64', e);
            base64Logo = '../assets/images/alvas-logo.png';
        }

        const printWindow = window.open('', '_blank');
        const d = new Date();
        const dateStr = d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-US');

        let rows = '';
        students.forEach((s, i) => {
            rows += `<tr>
                <td style="text-align:center; vertical-align:top;">${i+1}</td>
                <td style="font-weight:600; vertical-align:top;">${s.usn}</td>
                <td style="font-weight:600; vertical-align:top;">${s.name || '-'}</td>
                <td style="vertical-align:top;">${s.email || '-'}</td>
                <td style="text-align:center; vertical-align:top;">${s.mobile_no || '-'}</td>
                <td style="text-align:center; vertical-align:top;">${s.parent_mobile_no || '-'}</td>
                <td style="text-align:center; vertical-align:top;">${s.semester || '-'}</td>
            </tr>`;
        });

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Student Directory Report</title>
                <style>
                    body { 
                        font-family: Calibri, 'Segoe UI', Tahoma, sans-serif; 
                        padding: 20px; 
                        color: #1f2937; 
                        margin: 0;
                    }
                    .print-header-row {
                        display: flex; 
                        align-items: center; 
                        justify-content: flex-start; 
                        margin-bottom: 5px;
                    }
                    .print-logo-container {
                        flex: 0 0 80px; 
                        text-align: left;
                    }
                    .print-logo-container img {
                        width: 75px; 
                        height: auto;
                    }
                    .print-college-info {
                        flex: 1; 
                        text-align: center; 
                        font-family: 'Times New Roman', Times, serif; 
                        line-height: 1.2;
                    }
                    .print-divider {
                        border-top: 2.5px solid #AF2636; 
                        margin-bottom: 10px;
                    }
                    .print-dept-header {
                        text-align: center;
                        margin-bottom: 15px;
                    }
                    .print-dept-name {
                        font-size: 11pt; 
                        margin-bottom: 3px; 
                        font-weight: bold;
                    }
                    .print-report-title { 
                        font-size: 12pt; 
                        font-weight: bold; 
                        color: #1f2937; 
                        text-transform: uppercase; 
                        letter-spacing: 1px;
                        text-decoration: underline;
                    }
                    .meta-info { 
                        display: flex; 
                        justify-content: space-between; 
                        font-size: 11px; 
                        margin-bottom: 15px; 
                        color: #4b5563; 
                    }
                    table { 
                        width: 100%; 
                        border-collapse: collapse; 
                        font-size: 11px; 
                    }
                    th, td { 
                        border: 1px solid #9ca3af; 
                        padding: 10px 8px; 
                        text-align: left; 
                    }
                    th { 
                        background-color: #1e3a8a; 
                        font-weight: bold; 
                        color: #ffffff; 
                        font-size: 12px;
                    }
                    tr:nth-child(even) { background-color: #f3f4f6; }
                    tr { page-break-inside: avoid; }
                    
                    @page { 
                        size: A4 portrait; 
                        margin: 15mm; 
                    }
                    
                    @media print {
                        body { padding: 0; }
                        thead { display: table-header-group; }
                        tfoot { display: table-footer-group; }
                    }
                </style>
            </head>
            <body onload="window.print()">
                <div class="print-header-row">
                    <div class="print-logo-container">
                        <img src="${base64Logo}" alt="AIET Logo" onerror="this.style.display='none'">
                    </div>
                    <div class="print-college-info">
                        <div style="color: #AF2636; font-size: 15pt; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">ALVA'S INSTITUTE OF ENGINEERING &amp; TECHNOLOGY</div>
                        <div style="color: #2F74B4; font-size: 9pt; font-weight: bold; margin-bottom: 1px;">(A Unit of Alva's Education Foundation, Moodbidri)</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">Shobhavana Campus, Mijar-574225, Moodbidri &ndash; 574225, Mangalore, D.K.</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">An Autonomous Institution, Affiliated to VTU, Belagavi, Approved by AICTE, New Delhi</div>
                        <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 0px;">Accredited by NAAC with A+ Grade &amp; NBA (CSE &amp; ECE)</div>
                    </div>
                </div>
                
                <div class="print-divider"></div>
 
                <div class="print-dept-header">
                    <div class="print-dept-name">DEPARTMENT OF COMPUTER SCIENCE &amp; ENGINEERING (ICB)</div>
                    <div class="print-report-title">STUDENT DIRECTORY REPORT</div>
                </div>
                <div class="meta-info">
                    <div><strong>Generated On:</strong> ${dateStr}</div>
                    <div><strong>Generated By:</strong> Admin</div>
                    <div><strong>Semester:</strong> ${(_currentAdminStudentSemester || 'All Semesters')}</div>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th style="width: 50px; text-align: center;">Sl. No.</th>
                            <th>USN</th>
                            <th>Student Name</th>
                            <th>Email</th>
                            <th>Mobile</th>
                            <th>Parent Mobile</th>
                            <th>Semester</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.length > 0 ? rows : '<tr><td colspan="7" style="text-align:center;">No students found</td></tr>'}
                    </tbody>
                </table>
            </body>
            </html>
        `;
        printWindow.document.write(html);
        printWindow.document.close();
    } catch (e) {
        alert('Error preparing print report: ' + e.message);
    }
}

async function printSubjectsList() {
    const subjects = allAdminSubjectsList;
    if (!subjects || subjects.length === 0) {
        alert('No subjects loaded to print.');
        return;
    }

    let base64Logo = '';
    try {
        const logoRes = await fetch('../assets/images/alvas-logo.png');
        const blob = await logoRes.blob();
        base64Logo = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch (e) {
        console.warn('Failed to load logo as base64', e);
        base64Logo = '../assets/images/alvas-logo.png';
    }

    const printWindow = window.open('', '_blank');
    const d = new Date();
    const dateStr = d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-US');

    let rows = '';
    subjects.forEach((s, i) => {
        rows += `<tr>
            <td style="text-align:center;">${i+1}</td>
            <td>${s.name || '-'}</td>
            <td style="text-align:center;">${s.subject_type || '-'}</td>
            <td style="text-align:center;">${s.semester || '-'}</td>
        </tr>`;
    });

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>Subject Directory Report</title>
            <style>
                body { 
                    font-family: Calibri, 'Segoe UI', Tahoma, sans-serif; 
                    padding: 20px; 
                    color: #1f2937; 
                    margin: 0;
                }
                .print-header-row {
                    display: flex; 
                    align-items: center; 
                    justify-content: flex-start; 
                    margin-bottom: 5px;
                }
                .print-logo-container {
                    flex: 0 0 80px; 
                    text-align: left;
                }
                .print-logo-container img {
                    width: 75px; 
                    height: auto;
                }
                .print-college-info {
                    flex: 1; 
                    text-align: center; 
                    font-family: 'Times New Roman', Times, serif; 
                    line-height: 1.2;
                }
                .print-divider {
                    border-top: 2.5px solid #AF2636; 
                    margin-bottom: 10px;
                }
                .print-dept-header {
                    text-align: center;
                    margin-bottom: 15px;
                }
                .print-dept-name {
                    font-size: 11pt; 
                    margin-bottom: 3px; 
                    font-weight: bold;
                }
                .print-report-title { 
                    font-size: 12pt; 
                    font-weight: bold; 
                    color: #1f2937; 
                    text-transform: uppercase; 
                    letter-spacing: 1px;
                    text-decoration: underline;
                }
                .meta-info { 
                    display: flex; 
                    justify-content: space-between; 
                    font-size: 11px; 
                    margin-bottom: 15px; 
                    color: #4b5563; 
                }
                table { 
                    width: 100%; 
                    border-collapse: collapse; 
                    font-size: 11px; 
                }
                th, td { 
                    border: 1px solid #9ca3af; 
                    padding: 10px 8px; 
                    text-align: left; 
                }
                th { 
                    background-color: #1e3a8a; 
                    font-weight: bold; 
                    color: #ffffff; 
                    font-size: 12px;
                }
                tr:nth-child(even) { background-color: #f3f4f6; }
                tr { page-break-inside: avoid; }
                
                @page { 
                    size: A4 portrait; 
                    margin: 15mm; 
                }
                
                @media print {
                    body { padding: 0; }
                    thead { display: table-header-group; }
                    tfoot { display: table-footer-group; }
                }
            </style>
        </head>
        <body onload="window.print()">
            <div class="print-header-row">
                <div class="print-logo-container">
                    <img src="${base64Logo}" alt="AIET Logo" onerror="this.style.display='none'">
                </div>
                <div class="print-college-info">
                    <div style="color: #AF2636; font-size: 15pt; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">ALVA'S INSTITUTE OF ENGINEERING &amp; TECHNOLOGY</div>
                    <div style="color: #2F74B4; font-size: 9pt; font-weight: bold; margin-bottom: 1px;">(A Unit of Alva's Education Foundation, Moodbidri)</div>
                    <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">Shobhavana Campus, Mijar-574225, Moodbidri &ndash; 574225, Mangalore, D.K.</div>
                    <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 1px;">An Autonomous Institution, Affiliated to VTU, Belagavi, Approved by AICTE, New Delhi</div>
                    <div style="color: #2F74B4; font-size: 8pt; font-weight: bold; margin-bottom: 0px;">Accredited by NAAC with A+ Grade &amp; NBA (CSE &amp; ECE)</div>
                </div>
            </div>
            
            <div class="print-divider"></div>
 
            <div class="print-dept-header">
                <div class="print-dept-name">DEPARTMENT OF COMPUTER SCIENCE &amp; ENGINEERING (ICB)</div>
                <div class="print-report-title">SUBJECT DIRECTORY REPORT</div>
            </div>
            <div class="meta-info">
                <div><strong>Generated On:</strong> ${dateStr}</div>
                <div><strong>Generated By:</strong> Admin</div>
                <div><strong>Semester Filter:</strong> ${(_currentSubjectSemester || 'All Semesters')}</div>
            </div>
            <table>
                <thead>
                    <tr>
                        <th style="width: 50px; text-align: center;">Sl. No.</th>
                        <th>Subject Name</th>
                        <th style="text-align:center;">Type</th>
                        <th style="text-align:center;">Semester</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.length > 0 ? rows : '<tr><td colspan="4" style="text-align:center;">No subjects found</td></tr>'}
                </tbody>
            </table>
        </body>
        </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
}

window.loadAdminSubjects = loadAdminSubjects;
window.renderSubjectsTable = renderSubjectsTable;
window.selectSubjectSemester = selectSubjectSemester;
window.selectStudentSemesterTab = selectStudentSemesterTab;
window.filterTeacherNotifs = filterTeacherNotifs;
window.openSubjectModal = openSubjectModal;
window.closeSubjectModal = closeSubjectModal;
window.saveSubject = saveSubject;
window.deleteSubject = deleteSubject;
window.downloadStudentTemplate = downloadStudentTemplate;
window.printStudentsList = printStudentsList;
window.printSubjectsList = printSubjectsList;

// ── Missing bindings for inline onclick handlers ────────────────
window.openProofModal = openProofModal;
window.quickApproveProof = quickApproveProof;
window.quickRejectProof = quickRejectProof;
window.toggleStatus = toggleStatus;
window.updateAttendanceStatus = updateAttendanceStatus;
window.exportStudentDirectory = exportStudentDirectory;
window.downloadTeacherTemplate = downloadTeacherTemplate;
window.uploadBulkTeachers = uploadBulkTeachers;
window.printTeachersList = printTeachersList;
window.exportAdminStudentsList = exportAdminStudentsList;
window.exportAdminTeachersList = exportAdminTeachersList;
window.exportAdminSubjectsList = exportAdminSubjectsList;


// ── Password Reset Views and Handling ──────────────────────────

function showResetView(e) {
    if (e) e.preventDefault();
    document.getElementById('login-form').style.display = 'none';
    const roleTabs = document.querySelector('.role-tabs');
    if (roleTabs) roleTabs.style.display = 'none';
    const demoCreds = document.querySelector('.demo-credentials');
    if (demoCreds) demoCreds.style.display = 'none';
    
    document.getElementById('reset-form').style.display = 'block';
    
    // Clear old errors and fields
    const resetErr = document.getElementById('reset-error');
    if (resetErr) resetErr.style.display = 'none';
    const resetSucc = document.getElementById('reset-success');
    if (resetSucc) resetSucc.style.display = 'none';
    
    document.getElementById('reset-username').value = '';
    document.getElementById('reset-verification').value = '';
    document.getElementById('reset-new-password').value = '';
    document.getElementById('reset-confirm-password').value = '';
    
    updateResetPlaceholder();
}

function showLoginView(e) {
    if (e) e.preventDefault();
    document.getElementById('reset-form').style.display = 'none';
    
    document.getElementById('login-form').style.display = 'block';
    const roleTabs = document.querySelector('.role-tabs');
    if (roleTabs) roleTabs.style.display = 'flex';
    const demoCreds = document.querySelector('.demo-credentials');
    if (demoCreds) demoCreds.style.display = 'block';
    
    const loginErr = document.getElementById('login-error');
    if (loginErr) loginErr.style.display = 'none';
}

function updateResetPlaceholder() {
    const role = document.getElementById('reset-role').value;
    const label = document.getElementById('reset-verification-label');
    const input = document.getElementById('reset-verification');
    
    if (!label || !input) return;
    
    if (role === 'student') {
        label.textContent = 'Verification Detail (Registered Mobile)';
        input.placeholder = 'Enter registered student mobile or parent mobile';
    } else {
        label.textContent = 'Verification Detail (Registered Full Name)';
        input.placeholder = 'Enter your registered full name (case-insensitive)';
    }
}

async function handlePasswordReset(e) {
    if (e) e.preventDefault();
    
    const email = document.getElementById('reset-email').value.trim();
    const otp = document.getElementById('reset-otp').value.trim();
    const newPassword = document.getElementById('reset-new-password').value;
    const confirmPassword = document.getElementById('reset-confirm-password').value;
    
    const errorEl = document.getElementById('reset-error');
    const successEl = document.getElementById('reset-success');
    
    if (errorEl) errorEl.style.display = 'none';
    if (successEl) successEl.style.display = 'none';
    
    if (!email || !otp || !newPassword || !confirmPassword) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = 'All fields are required.';
        }
        return;
    }
    
    if (newPassword !== confirmPassword) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = 'Passwords do not match.';
        }
        return;
    }
    
    try {
        const data = await apiRequest('/auth/reset-password-otp', 'POST', {
            email: email,
            otp: otp,
            new_password: newPassword
        });
        
        if (successEl) {
            successEl.style.display = 'block';
            successEl.textContent = 'Password reset successfully! Redirecting to Login...';
        }
        
        setTimeout(() => {
            showLoginView();
        }, 2000);
        
    } catch (err) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = err.message;
        }
    }
}

async function requestOTP() {
    const email = document.getElementById('reset-email').value.trim();
    if (!email) {
        alert('Please enter your registered email address first.');
        return;
    }
    const btn = document.getElementById('send-otp-btn');
    btn.disabled = true;
    btn.textContent = 'Sending...';

    try {
        const data = await apiRequest('/auth/forgot-password', 'POST', { email });
        alert(data.message + (data.otp_code ? `\n(Dev OTP: ${data.otp_code})` : ''));
        btn.textContent = 'Resend OTP';
    } catch (e) {
        alert('Error: ' + e.message);
        btn.textContent = 'Send OTP';
    } finally {
        btn.disabled = false;
    }
}

async function renderMonthlyTrendsChart() {
    const canvas = document.getElementById('monthly-trends-chart');
    if (!canvas) return;

    try {
        const trends = await apiRequest('/admin/attendance-trends');
        const labels = Object.keys(trends);
        const data = Object.values(trends);

        new Chart(canvas, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Average Attendance %',
                    data: data,
                    borderColor: '#6366f1',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 100,
                        ticks: { color: '#000000' }
                    },
                    x: {
                        ticks: { color: '#000000' }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
    } catch (e) {
        console.error('Failed to load attendance trends chart:', e);
    }
}

async function uploadBulkStudents(event) {
    const file = event.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-students`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import failed');
        if (data.credentials_excel) {
            const link = document.createElement("a");
            link.href = "data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64," + data.credentials_excel;
            link.download = data.credentials_filename || "Student_Credentials.xlsx";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
        
        alert(data.message || 'Students imported successfully! Credentials have been downloaded if applicable.');
        loadAdminStudents();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}

let currentSubjectImportPreviewData = [];
let currentSubjectImportFilename = '';



function downloadSubjectTemplate() {
    const token = getToken();
    window.location.href = `${API_BASE}/admin/download-subject-template?token=${token}`;
}

function closeSubjectImportPreviewModal() {
    document.getElementById('import-subjects-preview-modal').style.display = 'none';
    currentSubjectImportPreviewData = [];
    currentSubjectImportFilename = '';
}

function closeSubjectImportSummaryModal() {
    document.getElementById('import-subjects-summary-modal').style.display = 'none';
}

async function uploadBulkSubjects(event) {
    const file = event.target.files[0];
    if (!file) return;

    const allowedExtensions = ['xls', 'xlsx'];
    const fileExt = file.name.split('.').pop().toLowerCase();
    if (!allowedExtensions.includes(fileExt)) {
        alert('Invalid file format. Only Excel files (.xls, .xlsx) are allowed.');
        event.target.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-subjects/preview`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        
        if (!response.ok) throw new Error(data.error || 'Preview failed');

        currentSubjectImportPreviewData = data.preview_data;
        currentSubjectImportFilename = data.filename;
        
        let total = currentSubjectImportPreviewData.length;
        let newCount = 0, existingCount = 0, duplicateCount = 0, failedCount = 0;
        
        currentSubjectImportPreviewData.forEach(r => {
            if (r.status_code === 1) newCount++;
            else if (r.status_code === 2) existingCount++;
            else if (r.status_code === 3) { existingCount++; duplicateCount++; }
            else if (r.status_code === 4) failedCount++;
        });
        
        document.getElementById('subj-preview-total').textContent = total;
        document.getElementById('subj-preview-new').textContent = newCount;
        document.getElementById('subj-preview-existing').textContent = existingCount;
        document.getElementById('subj-preview-duplicate').textContent = duplicateCount;
        document.getElementById('subj-preview-failed').textContent = failedCount;
        
        const tbody = document.getElementById('subject-import-preview-tbody');
        tbody.innerHTML = currentSubjectImportPreviewData.map(row => {
            let statusBadge = '';
            if (row.status_code === 1) statusBadge = '<span class="badge" style="background: #D1FAE5; color: #065F46; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🟢 Ready</span>';
            else if (row.status_code === 2) statusBadge = '<span class="badge" style="background: #FEF3C7; color: #92400E; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🟡 Update</span>';
            else statusBadge = '<span class="badge" style="background: #FEE2E2; color: #991B1B; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">🔴 Failed</span>';
            
            return `
                <tr>
                    <td style="vertical-align: middle;">${statusBadge}</td>
                    <td style="vertical-align: middle; font-weight: 600;">${row.name}</td>
                    <td style="vertical-align: middle;">${row.semester}</td>
                    <td style="vertical-align: middle;">${row.type}</td>
                    <td style="vertical-align: middle; color: ${row.status_code === 4 ? '#991B1B' : '#4B5563'}; font-size: 0.85rem; max-width: 250px;">${row.message}</td>
                </tr>
            `;
        }).join('');
        
        const confirmBtn = document.getElementById('confirm-subject-import-btn');
        const validCount = currentSubjectImportPreviewData.filter(r => r.status_code === 1 || r.status_code === 2).length;
        if (validCount === 0) {
            confirmBtn.disabled = true;
            confirmBtn.style.opacity = '0.5';
        } else {
            confirmBtn.disabled = false;
            confirmBtn.style.opacity = '1';
        }
        
        document.getElementById('import-subjects-preview-modal').style.display = 'flex';
    } catch (e) {
        alert('Error: ' + e.message);
    } finally {
        event.target.value = '';
    }
}

async function confirmSubjectImport() {
    const confirmBtn = document.getElementById('confirm-subject-import-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Importing...';
    
    const mode = document.querySelector('input[name="subject-import-mode"]:checked').value;
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-subjects/confirm`, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                filename: currentSubjectImportFilename,
                mode: mode,
                preview_data: currentSubjectImportPreviewData
            })
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import confirmation failed');
        
        closeSubjectImportPreviewModal();
        
        document.getElementById('subj-summary-total').textContent = data.summary.total_rows || 0;
        document.getElementById('subj-summary-new').textContent = data.summary.new_records || 0;
        document.getElementById('subj-summary-updated').textContent = data.summary.updated_records || 0;
        document.getElementById('subj-summary-skipped').textContent = data.summary.skipped || 0;
        document.getElementById('subj-summary-failed').textContent = data.summary.failed || 0;
        
        const downloadBtn = document.getElementById('subj-download-error-btn');
        if (data.report_b64) {
            downloadBtn.style.display = 'inline-flex';
            downloadBtn.onclick = function() {
                const link = document.createElement('a');
                link.href = 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' + data.report_b64;
                link.download = 'Subject_Import_Report.xlsx';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            };
        } else {
            downloadBtn.style.display = 'none';
        }
        
        document.getElementById('import-subjects-summary-modal').style.display = 'flex';
        
        loadAdminSubjects();
    } catch (e) {
        alert('Error: ' + e.message);
    } finally {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Confirm Import';
    }
}

async function loadChangeRequests() {
    const tbody = document.getElementById('change-requests-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">Loading change requests...</td></tr>';

    try {
        const reqs = await apiRequest('/admin/change-requests');
        if (reqs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">No reviewed change requests found</td></tr>';
            return;
        }

        tbody.innerHTML = reqs.map(r => {
            const decisionBadgeClass = r.status === 'approved' ? 'badge-approved' : 'badge-rejected';
            const decisionLabel = r.status === 'approved' ? 'Approved ✓' : 'Rejected ✕';
            const token = getToken();
            const proofHtml = r.proof_file ? 
                `<a href="${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}" target="_blank" style="color:var(--color-primary, #6366f1); font-weight:600; text-decoration:underline;">View Proof</a>` : 
                '—';
            
            const reviewerText = r.reviewed_by_name || 'System';
            const commentText = r.teacher_comment ? ` | Remarks: "${r.teacher_comment}"` : '';
            const reviewDateText = r.reviewed_at ? ` (${formatDateTime(r.reviewed_at)})` : '';
            const reviewerRemarksHtml = `${reviewerText}${reviewDateText}${commentText}`;
            
            return `
            <tr>
                <td style="font-weight: 600;">${r.student_name} (${r.student_usn})</td>
                <td>${r.subject_name}</td>
                <td style="text-align: center;">${formatDate(r.date)}</td>
                <td style="text-align: center;">${r.created_at ? formatDateTime(r.created_at) : '—'}</td>
                <td>${r.reason || '—'}</td>
                <td style="text-align: center;">${proofHtml}</td>
                <td style="text-align: center;"><span class="status-badge ${r.old_status}">${r.old_status}</span></td>
                <td style="text-align: center;"><span class="status-badge ${r.new_status}">${r.new_status}</span></td>
                <td style="text-align: center;"><span class="${decisionBadgeClass}">${decisionLabel}</span></td>
                <td>${reviewerRemarksHtml}</td>
            </tr>
            `;
        }).join('');
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="10" class="empty-cell" style="color:var(--accent-red)">Error: ${e.message}</td></tr>`;
    }
}

async function reviewChangeRequest(reqId, action) {
    if (!confirm(`Are you sure you want to ${action} this request?`)) return;

    try {
        const res = await apiRequest(`/admin/change-requests/${reqId}/review`, 'POST', { action });
        alert(res.message);
        loadChangeRequests();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}


window.showResetView = showResetView;
window.showLoginView = showLoginView;
window.updateResetPlaceholder = updateResetPlaceholder;
window.handlePasswordReset = handlePasswordReset;
window.requestOTP = requestOTP;
window.uploadBulkStudents = uploadBulkStudents;
window.uploadBulkSubjects = uploadBulkSubjects;
window.loadChangeRequests = loadChangeRequests;
window.reviewChangeRequest = reviewChangeRequest;
window.renderMonthlyTrendsChart = renderMonthlyTrendsChart;


// =====================================================================
// Phase 2 Interactive Academic Features (Resources, Assignments, Corrections)
// =====================================================================

// --- 1. Overview Page Loader ---
async function loadOverviewPage() {
    const user = getCurrentUser();
    if (!user) return;
    
    if (user.role === 'teacher') {
        try {
            const data = await apiRequest('/teachers/overview-stats');
            window.teacherSubjects = data.subject_stats;
            
            // Dynamic Greeting
            const greetingEl = document.getElementById('teacher-greeting');
            if (greetingEl) {
                const hour = new Date().getHours();
                let greeting = 'Good Morning';
                if (hour >= 12 && hour < 17) {
                    greeting = 'Good Afternoon';
                } else if (hour >= 17) {
                    greeting = 'Good Evening';
                }
                greetingEl.textContent = `${greeting}, ${user.name} 👋`;
            }

            // Populate Quick Stats
            const pendingClasses = data.subject_stats ? data.subject_stats.filter(s => !s.marked_today).length : 0;
            const qsSubjects = document.getElementById('qs-subjects');
            if (qsSubjects) qsSubjects.textContent = data.subject_stats ? data.subject_stats.length : 0;

            const qsStudents = document.getElementById('qs-students');
            if (qsStudents) qsStudents.textContent = data.total_students || 0;

            const qsClasses = document.getElementById('qs-classes');
            if (qsClasses) qsClasses.textContent = pendingClasses;

            const qsAttendance = document.getElementById('qs-attendance');
            if (qsAttendance) {
                let attPct = data.attendance_percentage || 0;
                attPct = Math.max(0, Math.min(100, parseFloat(attPct)));
                qsAttendance.textContent = attPct.toFixed(attPct % 1 === 0 ? 0 : 1) + '%';
            }

            // Populate Subject Overview List
            const subjectListEl = document.getElementById('subject-overview-list');
            if (subjectListEl) {
                if (!data.subject_stats || data.subject_stats.length === 0) {
                    subjectListEl.innerHTML = '<div style="color: #6B7280; font-size: 0.9rem; text-align: center; padding: 20px;">No subject metrics available</div>';
                } else {
                    subjectListEl.innerHTML = data.subject_stats.map((s, index) => {
                        let progress = s.avg_attendance || 0;
                        progress = Math.max(0, Math.min(100, parseFloat(progress)));
                        let displayProgress = progress.toFixed(progress % 1 === 0 ? 0 : 1);
                        const strokeColor = progress >= 80 ? '#10B981' : progress >= 60 ? '#F59E0B' : '#EF4444';
                        const hiddenClass = index >= 4 ? ' subject-hidden' : '';
                        return `
                        <div class="subject-overview-row${hiddenClass}">
                            <div class="subject-info-wrapper">
                                <div class="subject-icon-box">
                                    <i class="fas fa-book"></i>
                                </div>
                                <div class="subject-text-box">
                                    <div class="subject-title" title="${s.subject_name}">${s.subject_name}</div>
                                    <div class="subject-classes">Classes: ${s.total_classes}</div>
                                </div>
                            </div>
                            <div class="subject-progress-wrapper">
                                <div class="subject-progress-text" style="color: ${strokeColor};">${displayProgress}%</div>
                                <svg width="36" height="36" viewBox="0 0 36 36" class="progress-ring-svg">
                                    <circle cx="18" cy="18" r="16" class="progress-ring-bg"></circle>
                                    <circle cx="18" cy="18" r="16" class="progress-ring-value" style="stroke: ${strokeColor}; stroke-dasharray: 100; stroke-dashoffset: ${100 - progress};"></circle>
                                </svg>
                            </div>
                        </div>
                        `;
                    }).join('');

                    // Add Show More / Show Less toggle if more than 4 subjects
                    if (data.subject_stats.length > 4) {
                        const toggleBtn = document.createElement('div');
                        toggleBtn.className = 'subject-overview-action';
                        toggleBtn.textContent = 'Show More ▼';
                        toggleBtn.setAttribute('data-expanded', 'false');
                        toggleBtn.addEventListener('click', function() {
                            const isExpanded = this.getAttribute('data-expanded') === 'true';
                            const hiddenRows = subjectListEl.querySelectorAll('.subject-overview-row.subject-hidden');
                            const allRows = subjectListEl.querySelectorAll('.subject-overview-row');
                            if (isExpanded) {
                                // Collapse: hide rows after the 4th
                                allRows.forEach((row, i) => {
                                    if (i >= 4) row.classList.add('subject-hidden');
                                });
                                this.textContent = 'Show More ▼';
                                this.setAttribute('data-expanded', 'false');
                            } else {
                                // Expand: show all rows
                                allRows.forEach(row => row.classList.remove('subject-hidden'));
                                this.textContent = 'Show Less ▲';
                                this.setAttribute('data-expanded', 'true');
                            }
                        });
                        subjectListEl.parentElement.appendChild(toggleBtn);
                    }
                }
            }

            // Populate Shortage Students List
            const shortageListEl = document.getElementById('home-shortage-list');
            if (shortageListEl) {
                if (typeof loadHomeData === 'function') {
                    loadHomeData();
                } else if (typeof renderHomeShortage === 'function') {
                    renderHomeShortage([]);
                }
            }

            // Initialize MediaManagers
            if (window.MediaManager && !window.overviewMediaManagersInitialized) {
                new window.MediaManager({
                    containerId: 'timetable-media-wrapper',
                    apiEndpoint: '/teachers/timetable',
                    title: 'Timetable'
                });
                
                new window.MediaManager({
                    containerId: 'calendar-media-wrapper',
                    apiEndpoint: '/teachers/calendar',
                    title: 'Academic Calendar'
                });
                window.overviewMediaManagersInitialized = true;
            }

            // Populate legacy elements for script binding safety
            const totalStudentsEl = document.getElementById('overview-total-students');
            // Populate recent notifications feed
            const notifListEl = document.getElementById('overview-notifications-list');
            if (notifListEl) {
                const notifData = await apiRequest('/teachers/notifications');
                const notifications = notifData.notifications || [];
                
                if (notifications.length === 0) {
                    notifListEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 20px;">No recent activities</div>';
                } else {
                    const icons = {
                        proof: '📄',
                        shortage: '⚠️',
                        approved: '✅',
                        rejected: '❌'
                    };
                    const recent = notifications.slice(0, 5);
                    notifListEl.innerHTML = recent.map(n => {
                        const icon = icons[n.type] || '🔔';
                        const time = n.upload_time || n.date || 'Just now';
                        return `
                        <div class="glass-card" style="padding: 12px; border-radius: 10px; display: flex; align-items: flex-start; gap: 12px; border: 1px solid var(--border-color); background: var(--bg-card); margin-bottom: 8px;">
                            <div style="font-size: 1.25rem; background: var(--bg-hover, rgba(0,0,0,0.02)); width: 32px; height: 32px; border-radius: 8px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                ${icon}
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0;">
                                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px;">
                                    <span style="font-weight: 600; font-size: 0.85rem; color: var(--text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${n.student_name || 'System'}</span>
                                    <span style="font-size: 0.72rem; color: var(--text-muted); flex-shrink: 0;">${time}</span>
                                </div>
                                <span style="font-size: 0.8rem; color: var(--text-secondary); line-height: 1.3;">${n.message || ''}</span>
                            </div>
                        </div>
                        `;
                    }).join('');
                }
            }
            
            // Render Teacher Dashboard Pie/Line Charts
            try {
                renderTeacherCharts(data);
            } catch (ec) {
                console.error('Failed to render teacher dashboard charts:', ec);
            }
            
            try {
                await loadTodayTimetable();
            } catch (e) {
                console.error('Failed to load timetable:', e);
            }
            
        } catch (e) {
            console.error('Failed to load teacher overview stats:', e);
        }
    } else if (user.role === 'student') {
        // Handled inside loadStudentDashboard
    } else if (user.role === 'admin') {
        loadGlobalStats('-admin');
    }
}

async function loadTodayTimetable() {
    try {
        const tbody = document.getElementById('today-timetable-tbody');
        if (!tbody) return;
        
        tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Loading timetable...</td></tr>';
        
        const timetable = await apiRequest('/teachers/timetable/today');
        
        if (timetable.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No classes scheduled today.</td></tr>';
            return;
        }
        
        tbody.innerHTML = timetable.map(cls => {
            let statusColor = '#6B7280'; // Upcoming (Gray)
            let statusLabel = cls.status;
            let actionBtn = '';
            
            if (cls.status === 'Ongoing') {
                statusColor = '#3B82F6'; // Blue
            } else if (cls.status === 'Attendance Pending') {
                statusColor = '#F59E0B'; // Orange
            } else if (cls.status === 'Attendance Submitted') {
                statusColor = '#10B981'; // Green
            } else if (cls.status === 'Missed Deadline') {
                statusColor = '#EF4444'; // Red
            }

            const badgeHtml = `<span style="background-color: ${statusColor}20; color: ${statusColor}; padding: 4px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; border: 1px solid ${statusColor}40;">${statusLabel}</span>`;
            
            const isHighlighted = cls.status === 'Ongoing' ? 'background-color: #F0F9FF;' : '';
            
            if (cls.status === 'Attendance Submitted') {
                actionBtn = `<button class="btn btn-sm btn-outline" style="color: #10B981; border-color: #10B981;" onclick="showSection('view')">View Attendance</button>`;
            } else {
                actionBtn = `<button class="btn btn-sm" style="background-color: var(--color-primary); color: white;" onclick="markAttendanceFromTimetable('${cls.subject_id}', '${cls.class_name}')">Mark Attendance</button>`;
            }
            
            return `
            <tr style="${isHighlighted}">
                <td style="font-weight: 600;">${cls.start_time} - ${cls.end_time}</td>
                <td>${cls.subject_name}</td>
                <td>${cls.class_name}</td>
                <td>${cls.room_no || 'TBD'}</td>
                <td>${badgeHtml}</td>
                <td>${actionBtn}</td>
            </tr>
            `;
        }).join('');
    } catch (e) {
        console.error('Failed to load today timetable:', e);
        const tbody = document.getElementById('today-timetable-tbody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="empty-cell" style="color:red;">Error loading timetable</td></tr>';
    }
}

window.markAttendanceFromTimetable = function(subjectId, className) {
    showSection('mark');
    // Pre-select the subject, class, date, and load students
    setTimeout(() => {
        const subSelect = document.getElementById('subject-select');
        const classSelect = document.getElementById('class-select');
        const dateInput = document.getElementById('attendance-date');
        
        if (subSelect) subSelect.value = subjectId;
        
        if (classSelect) {
            let classFound = false;
            for (let i = 0; i < classSelect.options.length; i++) {
                if (classSelect.options[i].value === className) {
                    classSelect.selectedIndex = i;
                    classFound = true;
                    break;
                }
            }
            if (!classFound) classSelect.value = 'All Classes';
        }
        
        if (dateInput && typeof getTodayStr === 'function') {
            dateInput.value = getTodayStr();
        }
        
        if (typeof fetchTimeSlots === 'function') fetchTimeSlots();
        
        if (typeof loadStudentsForAttendance === 'function') {
            setTimeout(loadStudentsForAttendance, 200); // Give time for fetchTimeSlots to finish
        }
    }, 100);
};

let _teacherPieChart = null;
let _teacherWeeklyChart = null;
function renderTeacherCharts(data) {
    data = data || {};
    const pieCanvas = document.getElementById('teacher-present-absent-chart');
    const lineCanvas = document.getElementById('teacher-weekly-trend-chart');
    
    if (pieCanvas) {
        const present = Number(data.present_today) || 0;
        const absent = Number(data.absent_today) || 0;
        
        if (_teacherPieChart) { _teacherPieChart.destroy(); }
        _teacherPieChart = new Chart(pieCanvas, {
            type: 'pie',
            data: {
                labels: ['Present', 'Absent'],
                datasets: [{
                    data: [present, absent],
                    backgroundColor: ['rgba(16, 185, 129, 0.85)', 'rgba(239, 68, 68, 0.85)'],
                    borderColor: ['#10B981', '#EF4444'],
                    borderWidth: 1.5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            color: '#111827',
                            font: { family: 'Inter, sans-serif', size: 12, weight: 600 }
                        }
                    }
                }
            }
        });
    }
    
    if (lineCanvas) {
        const weekly = data.weekly_trend || {};
        const labels = weekly.labels && weekly.labels.length > 0 ? weekly.labels : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
        const values = weekly.data && weekly.data.length > 0 ? weekly.data : [0, 0, 0, 0, 0];

        if (_teacherWeeklyChart) { _teacherWeeklyChart.destroy(); }
        _teacherWeeklyChart = new Chart(lineCanvas, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Attendance %',
                    data: values,
                    borderColor: '#3B82F6',
                    backgroundColor: 'rgba(59, 130, 246, 0.08)',
                    fill: true,
                    tension: 0.3,
                    borderWidth: 3,
                    pointBackgroundColor: '#3B82F6',
                    pointHoverRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { callback: v => v + '%' }
                    }
                }
            }
        });
    }
}
window.renderTeacherCharts = renderTeacherCharts;

function quickMarkAttendance(subjectName) {
    showSection('mark');
    const select = document.getElementById('subject-select');
    if (!select) return;
    
    // Find matching option
    let found = false;
    for (let i = 0; i < select.options.length; i++) {
        const option = select.options[i];
        if (option.text.toLowerCase().includes(subjectName.toLowerCase())) {
            select.value = option.value;
            found = true;
            break;
        }
    }
    
    if (found) {
        const event = new Event('change');
        select.dispatchEvent(event);
    }
}
window.quickMarkAttendance = quickMarkAttendance;





// --- 4. Correction Requests ---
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
        const response = await apiRequest('/students/request-correction', 'POST', { attendance_id: attendanceId, reason });
        
        if (typeof showToast === 'function') {
            showToast('Correction request submitted successfully.', 'success');
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast('Correction request submitted successfully.', 'success');
        } else {
            alert('Correction request submitted successfully.');
        }

        // Auto remove notification instantly from UI & update badge count
        if (typeof removeNotification === 'function') {
            removeNotification(attendanceId || { attendance_id: attendanceId });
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
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(e.message || 'Failed to submit correction request', 'error');
        } else {
            alert('Request Error: ' + e.message);
        }
    }
}

let allTeacherCorrectionRequests = [];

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
        } else if (typeof UIService !== 'undefined' && UIService.showToast) {
            UIService.showToast(e.message || 'Failed to review request', 'error');
        } else {
            alert('Review Error: ' + e.message);
        }
    }
}

async function loadAssignmentsPage() {
    return null;
}

// Window scope mapping
if (typeof loadOverviewPage !== 'undefined') window.loadOverviewPage = loadOverviewPage;
if (typeof loadResourcesPage !== 'undefined') window.loadResourcesPage = loadResourcesPage;
if (typeof loadAssignmentsPage !== 'undefined') window.loadAssignmentsPage = loadAssignmentsPage;
if (typeof loadCorrectionsPage !== 'undefined') window.loadCorrectionsPage = loadCorrectionsPage;
if (typeof openCorrectionRequestModal !== 'undefined') window.openCorrectionRequestModal = openCorrectionRequestModal;
if (typeof closeCorrectionModal !== 'undefined') window.closeCorrectionModal = closeCorrectionModal;
if (typeof submitCorrectionRequest !== 'undefined') window.submitCorrectionRequest = submitCorrectionRequest;
if (typeof openSubmitAssignmentModal !== 'undefined') window.openSubmitAssignmentModal = openSubmitAssignmentModal;
if (typeof closeSubmitAssignmentModal !== 'undefined') window.closeSubmitAssignmentModal = closeSubmitAssignmentModal;
if (typeof submitAssignmentUpload !== 'undefined') window.submitAssignmentUpload = submitAssignmentUpload;
if (typeof uploadResourceFile !== 'undefined') window.uploadResourceFile = uploadResourceFile;
if (typeof deleteResource !== 'undefined') window.deleteResource = deleteResource;
if (typeof createAssignmentTask !== 'undefined') window.createAssignmentTask = createAssignmentTask;
if (typeof viewSubmissions !== 'undefined') window.viewSubmissions = viewSubmissions;
if (typeof hideSubmissionsPanel !== 'undefined') window.hideSubmissionsPanel = hideSubmissionsPanel;
if (typeof openGradingModal !== 'undefined') window.openGradingModal = openGradingModal;
if (typeof closeGradingModal !== 'undefined') window.closeGradingModal = closeGradingModal;
if (typeof submitGrading !== 'undefined') window.submitGrading = submitGrading;
if (typeof openTeacherCorrectionReview !== 'undefined') window.openTeacherCorrectionReview = openTeacherCorrectionReview;
if (typeof closeTeacherCorrectionCommentModal !== 'undefined') window.closeTeacherCorrectionCommentModal = closeTeacherCorrectionCommentModal;
if (typeof submitTeacherCorrectionReview !== 'undefined') window.submitTeacherCorrectionReview = submitTeacherCorrectionReview;


let _studentTrendChart = null;
let _studentVisibleTrendChart = null;
async function renderStudentTrendChart(studentId) {
    const canvas = document.getElementById('student-trend-chart');
    const visibleCanvas = document.getElementById('student-visible-trend-chart');
    if (!canvas) return;
    
    try {
        const trends = await apiRequest(`/students/${studentId}/attendance-trends`);
        const labels = Object.keys(trends);
        const data = Object.values(trends);
        
        if (_studentTrendChart) { _studentTrendChart.destroy(); }
        
        const chartConfig = {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Attendance %',
                    data,
                    fill: true,
                    backgroundColor: 'rgba(79, 70, 229, 0.1)',
                    borderColor: '#4f46e5',
                    borderWidth: 3,
                    tension: 0.4,
                    pointBackgroundColor: '#4f46e5',
                    pointHoverRadius: 7
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { callback: value => `${value}%` }
                    }
                }
            }
        };

        _studentTrendChart = new Chart(canvas, chartConfig);

        if (visibleCanvas) {
            if (_studentVisibleTrendChart) { _studentVisibleTrendChart.destroy(); }
            _studentVisibleTrendChart = new Chart(visibleCanvas, chartConfig);
        }
    } catch (e) {
        console.error('Failed to render student trend chart:', e);
    }
}
window.renderStudentTrendChart = renderStudentTrendChart;

// ─── Phase 2: HOD Alerts, Reports, and System Settings ────────────────



async function downloadMonthlyReport() {
    const year = document.getElementById('report-year').value;
    const month = document.getElementById('report-month').value;
    const shortage_threshold = document.getElementById('settings-shortage-threshold').value;
    const warning_threshold = document.getElementById('settings-warning-threshold').value;
    const monthly_report_email = document.getElementById('settings-monthly-email').value.trim();
    const mail_enabled = document.getElementById('settings-mail-enabled').checked.toString();

    try {
        const body = {
            shortage_threshold,
            warning_threshold,
            monthly_report_email,
            mail_enabled
        };
        const response = await apiRequest('/admin/settings', 'POST', body);
        alert(response.message || 'Settings updated successfully.');
        
        // Refresh overview stats/cards in case shortage thresholds changed
        loadGlobalStats('-admin');
    } catch (error) {
        alert('Failed to save settings: ' + error.message);
    }
}
window.downloadMonthlyReport = downloadMonthlyReport;

async function downloadSemesterReport() {
    const sem = document.getElementById('report-semester').value;
    const url = `${API_BASE}/admin/export-semester-report?semester=${encodeURIComponent(sem)}`;
    const filename = sem ? `Semester_Report_${sem.replace(/\s+/g, '_')}.xlsx` : 'Semester_Report_All.xlsx';
    await downloadExcelFromEndpoint(url, filename);
}
window.downloadSemesterReport = downloadSemesterReport;

async function loadAdminSettings() {
    try {
        const settings = await apiRequest('/admin/settings');
        if (settings) {
            document.getElementById('settings-shortage-threshold').value = settings.shortage_threshold || 75;
            document.getElementById('shortage-threshold-val').innerText = (settings.shortage_threshold || 75) + '%';
            
            document.getElementById('settings-warning-threshold').value = settings.warning_threshold || 80;
            document.getElementById('warning-threshold-val').innerText = (settings.warning_threshold || 80) + '%';
            
            if (document.getElementById('settings-classes-limit')) {
                document.getElementById('settings-classes-limit').value = settings.classes_limit_threshold || 30;
                document.getElementById('classes-limit-val').innerText = settings.classes_limit_threshold || 30;
            }

            document.getElementById('settings-monthly-email').value = settings.monthly_report_email || '';
            document.getElementById('settings-mail-enabled').checked = (settings.mail_enabled !== 'false');
        }
    } catch (error) {
        console.error('Failed to load system settings:', error);
    }
}
window.loadAdminSettings = loadAdminSettings;

async function saveAdminSettings() {
    const shortage_threshold = document.getElementById('settings-shortage-threshold').value;
    const warning_threshold = document.getElementById('settings-warning-threshold').value;
    const classes_limit_threshold = document.getElementById('settings-classes-limit') ? document.getElementById('settings-classes-limit').value : '30';
    const monthly_report_email = document.getElementById('settings-monthly-email').value.trim();
    const mail_enabled = document.getElementById('settings-mail-enabled').checked.toString();

    try {
        const body = {
            shortage_threshold,
            warning_threshold,
            classes_limit_threshold,
            monthly_report_email,
            mail_enabled
        };
        const response = await apiRequest('/admin/settings', 'POST', body);
        alert(response.message || 'Settings updated successfully.');
        
        // Refresh overview stats/cards in case shortage thresholds changed
        loadGlobalStats('-admin');
    } catch (error) {
        alert('Failed to save settings: ' + error.message);
    }
}
window.saveAdminSettings = saveAdminSettings;

async function markAllAdminNotifsRead() {
    const list = document.getElementById('admin-notif-list');
    const badge = document.getElementById('admin-notif-badge');

    try {
        const result = await apiRequest('/admin/notifications/read-all', 'POST', {});
        if (!result || (!result.success && !result.ok)) {
            throw new Error(result?.error || 'Failed to mark all notifications as read');
        }
    } catch (err) {
        console.error('Error marking all admin notifications as read:', err);
        if (typeof showToast === 'function') {
            showToast('Failed to mark notifications as read. Please try again.', 'error');
        } else {
            alert('Failed to mark notifications as read. Please try again.');
        }
        return;
    }

    // 1. Immediately reset badge count to 0 and hide badge
    if (badge) {
        badge.textContent = '0';
        badge.style.display = 'none';
    }

    // 2. Animate items to read state and display empty state without refresh
    if (list) {
        const items = Array.from(list.querySelectorAll('.notif-item'));
        if (items.length > 0) {
            items.forEach((item, idx) => {
                item.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
                item.style.transitionDelay = `${idx * 25}ms`;
                item.style.opacity = '0.35';
                item.style.backgroundColor = '#F9FAFB';
                const btn = item.querySelector('.btn-primary');
                if (btn) {
                    btn.className = 'btn btn-outline btn-sm';
                    btn.style.borderColor = '#D1D5DB';
                    btn.style.color = '#6B7280';
                }
            });
            setTimeout(() => {
                list.innerHTML = '<div class="notif-empty" style="padding: 24px; text-align: center; color: #9CA3AF;">🔔 All notifications marked as read</div>';
            }, 350 + (items.length * 25));
        } else {
            list.innerHTML = '<div class="notif-empty" style="padding: 24px; text-align: center; color: #9CA3AF;">🔔 No notifications</div>';
        }
    }

    if (Array.isArray(_lastAdminNotifJson)) {
        _lastAdminNotifJson.forEach(n => { n.read = true; n.is_read = true; });
    }
}
window.markAllAdminNotifsRead = markAllAdminNotifsRead;

async function loadAdminNotifications() {
    const list = document.getElementById('admin-notif-list');
    const badge = document.getElementById('admin-notif-badge');
    if (!list) return;

    try {
        const response = await apiRequest('/admin/notifications');
        const notifications = response.notifications || [];
        const count = response.count ?? response.unread_count ?? (notifications.filter(n => !n.read && !n.is_read).length);

        // Update badge
        if (count > 0) {
            badge.textContent = count > 99 ? '99+' : count;
            badge.style.display = 'flex';
        } else {
            badge.textContent = '0';
            badge.style.display = 'none';
        }

        _lastAdminNotifJson = notifications;
        renderAdminNotifs(notifications);
    } catch (error) {
        console.error('Failed to load admin notifications:', error);
    }
}
window.loadAdminNotifications = loadAdminNotifications;

function renderAdminNotifs(notifications) {
    const list = document.getElementById('admin-notif-list');
    if (!list) return;

    // Filter unread or display all
    if (!notifications || notifications.length === 0) {
        list.innerHTML = '<div class="notif-empty" style="padding: 24px; text-align: center; color: #9CA3AF;">🔔 No notifications</div>';
        return;
    }

    list.innerHTML = '';

    const highlightElement = (el) => scrollToElementAndHighlight(el);

    notifications.forEach(n => {
        let icon = '🔔';
        let actionBtnLabel = 'View';
        
        if (n.type === 'shortage') {
            icon = '⚠️';
            actionBtnLabel = 'View';
        } else if (n.type === 'proof') {
            icon = '📄';
            actionBtnLabel = 'Review';
        } else if (n.type === 'correction') {
            icon = '✏️';
            actionBtnLabel = 'Manage';
        } else if (n.type === 'exceed_classes') {
            icon = '🚨';
            actionBtnLabel = 'Manage';
        }

        const isRead = !!(n.read || n.is_read);

        const item = document.createElement('div');
        item.className = 'notif-item';
        item.style.cssText = `display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border-bottom:1px solid var(--border-color); gap:10px; cursor:pointer; opacity:${isRead ? '0.5' : '1'}; background:${isRead ? '#F9FAFB' : '#FFFFFF'}; transition: all 0.2s ease;`;
        item.innerHTML = `
            <div style="display:flex; gap:10px; align-items:flex-start;">
                <span style="font-size:1.2rem; margin-top:2px;">${icon}</span>
                <div style="text-align: left;">
                    <div style="font-size:0.85rem; font-weight:600; color:var(--text-color);">${n.student_name} ${n.usn || n.student_id ? `(${n.usn || n.student_id})` : ''}</div>
                    <div style="font-size:0.8rem; color:var(--text-muted); margin-top:2px;">${n.message}</div>
                    ${n.date ? `<div style="font-size:0.75rem; color:var(--text-muted); margin-top:1px;">Date: ${n.date}</div>` : ''}
                </div>
            </div>
            <div>
                <button class="btn ${isRead ? 'btn-outline' : 'btn-primary'} btn-sm" style="font-size:10px;padding:3px 8px; ${isRead ? 'color:#6B7280; border-color:#D1D5DB;' : ''}">${actionBtnLabel}</button>
            </div>
        `;

        item.addEventListener('click', async () => {
            toggleAdminNotifications();

            const targetId = n.attendance_id || n.student_id || n.usn;

            const markReadFn = async () => {
                await apiRequest('/admin/notifications/seen', 'POST', {
                    student_id: n.student_id,
                    usn: n.usn,
                    notif_type: n.type,
                    id: n.id,
                    attendance_id: n.attendance_id
                }).catch(() => {});
            };

            if (n.type === 'shortage') {
                showSection('shortage');
                await navigateToRecord({
                    loadingFn: async () => {
                        if (typeof selectAdminShortageSemesterTab === 'function') {
                            await selectAdminShortageSemesterTab('All Semesters');
                        }
                    },
                    containerSelector: '#admin-shortage-tbody',
                    getRowFn: () => document.querySelector(`#admin-shortage-tbody tr[data-student-id="${n.student_id}"]`) ||
                                    document.querySelector(`#admin-shortage-tbody tr[data-usn="${n.usn}"]`) ||
                                    Array.from(document.querySelectorAll('#admin-shortage-tbody tr')).find(r => {
                                        return (r.cells[0] && r.cells[0].textContent.trim() === (n.usn || '').toString().trim()) ||
                                               (r.cells[0] && r.cells[0].textContent.trim() === (n.student_id || '').toString().trim()) ||
                                               (r.cells[1] && r.cells[1].textContent.trim().toLowerCase().includes((n.student_name || '').toLowerCase()));
                                    }),
                    fallbackFn: async () => {
                        if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            showSection('view');
                            toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                            insertOrHighlightAttendanceRecord(rec);
                            return document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`) ||
                                   document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'proof') {
                showSection('view');
                await navigateToRecord({
                    loadingFn: null,
                    containerSelector: '#view-records-tbody',
                    getRowFn: () => (n.attendance_id
                        ? document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`)
                        : null) ||
                        (n.date
                            ? document.querySelector(`#view-records-tbody tr[data-date="${n.date}"]`)
                            : null) ||
                        Array.from(document.querySelectorAll('#view-records-tbody tr')).find(r => r.cells[0] && r.cells[0].textContent.includes(n.student_name)),
                    fallbackFn: async () => {
                        if (typeof openProofModalById === 'function') {
                            openProofModalById(n.attendance_id);
                            return document.getElementById('proof-modal') || true;
                        } else if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            openProofModal(rec);
                            return document.getElementById('proof-modal') || true;
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'correction') {
                showSection('change-requests');
                await navigateToRecord({
                    loadingFn: loadChangeRequests,
                    containerSelector: '#change-requests-tbody',
                    getRowFn: () => (n.request_id
                        ? document.querySelector(`#change-requests-tbody tr[data-request-id="${n.request_id}"]`)
                        : null) ||
                        Array.from(document.querySelectorAll('#change-requests-tbody tr')).find(r => r.cells[0] && r.cells[0].textContent.includes(n.student_name)),
                    fallbackFn: async () => {
                        if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            showSection('view');
                            toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                            insertOrHighlightAttendanceRecord(rec);
                            return document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`) ||
                                   document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'exceed_classes') {
                showSection('teachers');
                await navigateToRecord({
                    loadingFn: loadAdminTeachers,
                    containerSelector: '#teachers-tbody',
                    getRowFn: () => Array.from(document.querySelectorAll('#teachers-tbody tr')).find(r => r.cells[1] && r.cells[1].textContent.trim() === n.usn),
                    fallbackFn: null,
                    markReadFn,
                    targetId: n.usn,
                    notification: n
                });
            } else {
                alert("The related record could not be found.");
            }
        });

        list.appendChild(item);
    });
}
window.renderAdminNotifs = renderAdminNotifs;

function toggleAdminNotifications() {
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (dropdown) {
        const isHidden = dropdown.style.display === 'none';
        dropdown.style.display = isHidden ? 'block' : 'none';
        if (isHidden) {
            loadAdminNotifications();
        }
    }
}
window.toggleAdminNotifications = toggleAdminNotifications;

function filterAdminNotifs(type) {
    const tabs = ['all', 'shortage', 'proof'];
    tabs.forEach(t => {
        const tabEl = document.getElementById(`admin-btn-notif-${t}`);
        if (tabEl) {
            if (t === type) tabEl.classList.add('active');
            else tabEl.classList.remove('active');
        }
    });

    if (!_lastAdminNotifJson) return;

    if (type === 'all') {
        renderAdminNotifs(_lastAdminNotifJson);
    } else {
        const filtered = _lastAdminNotifJson.filter(n => n.type === type);
        renderAdminNotifs(filtered);
    }
}
window.filterAdminNotifs = filterAdminNotifs;

function viewStudentShortage(studentId) {
    toggleAdminNotifications();
    showSection('shortage');
    loadAdminShortageList(studentId);
}
window.viewStudentShortage = viewStudentShortage;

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
window.openProofModalById = openProofModalById;

async function loadAdminShortageList(highlightStudentId = null) {
    // Target the tbody inside the shortage section (not the overview card one)
    const section = document.getElementById('section-shortage');
    const tbody = section
        ? section.querySelector('#admin-shortage-tbody')
        : document.getElementById('admin-shortage-tbody');
    // Also update the overview mini-table
    const overviewTbody = document.querySelector('#section-overview #admin-shortage-tbody');
    if (!tbody) return;

    const loadingHtml = '<tr><td colspan="6" class="empty-cell">Loading shortage records...</td></tr>';
    tbody.innerHTML = loadingHtml;
    if (overviewTbody) overviewTbody.innerHTML = loadingHtml;


    try {
        const response = await apiRequest('/admin/notifications');
        const shortageAlerts = (response.notifications || []).filter(n => n.type === 'shortage');

        if (shortageAlerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No students currently in shortage.</td></tr>';
            return;
        }

        let filteredAlerts = shortageAlerts;
        if (window._currentAdminShortageSemester && window._currentAdminShortageSemester !== 'All Semesters') {
            filteredAlerts = shortageAlerts.filter(n => n.semester && n.semester.trim() === window._currentAdminShortageSemester.trim());
        }

        if (filteredAlerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No students currently in shortage for this semester.</td></tr>';
            return;
        }

        const shortage_threshold = parseFloat(document.getElementById('settings-shortage-threshold')?.value || 75);

        tbody.innerHTML = filteredAlerts.map(n => {
            const isShortage = n.percentage < shortage_threshold;
            const statusLabel = isShortage ? 'Critical Shortage' : 'Warning Alert';
            const statusClass = isShortage ? 'badge-danger' : 'badge-warning';
            const highlightStyle = (highlightStudentId && highlightStudentId.toString() === n.student_id.toString()) 
                ? 'background-color: rgba(79, 70, 229, 0.15); font-weight: 600;' 
                : '';

            return `
                <tr style="${highlightStyle}" data-student-id="${n.student_id}" data-usn="${n.usn}">
                    <td>${n.usn}</td>
                    <td>${n.student_name}</td>
                    <td>${n.semester || '—'}</td>
                    <td>${n.subject || '—'}</td>
                    <td style="color: ${isShortage ? '#EF4444' : '#F59E0B'}; font-weight: 700;">${n.percentage}%</td>
                    <td><span class="badge ${statusClass}">${statusLabel}</span></td>
                </tr>
            `;
        }).join('');

        // Mirror to overview mini-table and update stat counter
        if (overviewTbody) overviewTbody.innerHTML = tbody.innerHTML;
        const overviewCount = document.getElementById('admin-overview-shortage');
        if (overviewCount) overviewCount.textContent = shortageAlerts.length;

    } catch (error) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-cell" style="color: #EF4444;">Failed to load shortage records.</td></tr>';
        if (overviewTbody) overviewTbody.innerHTML = tbody.innerHTML;
        console.error('Failed to load admin shortage list:', error);
    }
}
window.loadAdminShortageList = loadAdminShortageList;

async function selectAdminShortageSemesterTab(semester) {
    window._currentAdminShortageSemester = semester;

    // Update active tab button style specifically under section-shortage
    document.querySelectorAll('#section-shortage .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });

    let activeBtnId = 'btn-admin-shortage-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-admin-shortage-sem-${semNum[0]}`;
    }

    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');

    await loadAdminShortageList();
}
window.selectAdminShortageSemesterTab = selectAdminShortageSemesterTab;




// ═════════════════════════════════════════════════════════════════
// HOD / Admin: Schedule Management Handlers
// ═════════════════════════════════════════════════════════════════



async function openAddScheduleModal() {
    const teacherSelect = document.getElementById('schedule-teacher-select');
    const subjectSelect = document.getElementById('schedule-subject-select');
    if (!teacherSelect || !subjectSelect) return;

    // Reset dropdowns
    teacherSelect.innerHTML = '<option value="">-- Choose Teacher --</option>';
    subjectSelect.innerHTML = '<option value="">-- Choose Subject --</option>';

    try {
        // Load Teachers
        const teachers = await apiRequest('/admin/teachers');
        teachers.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.user_id;
            opt.textContent = `${t.name} (${t.subject})`;
            teacherSelect.appendChild(opt);
        });

        // Load Subjects
        const subjects = await apiRequest('/admin/subjects');
        subjects.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = `${s.name} (${s.semester})`;
            subjectSelect.appendChild(opt);
        });

        document.getElementById('add-schedule-modal').style.display = 'flex';
    } catch (error) {
        alert('Failed to initialize dropdown options: ' + error.message);
    }
}

function closeAddScheduleModal() {
    document.getElementById('add-schedule-modal').style.display = 'none';
    document.getElementById('add-schedule-form').reset();
}

async function submitTeacherSchedule(event) {
    event.preventDefault();

    const data = {
        teacher_id: parseInt(document.getElementById('schedule-teacher-select').value, 10),
        subject_id: parseInt(document.getElementById('schedule-subject-select').value, 10),
        class_name: document.getElementById('schedule-class-select').value,
        day_of_week: document.getElementById('schedule-day-select').value,
        room: document.getElementById('schedule-room').value.trim(),
        start_time: document.getElementById('schedule-start-time').value.trim(),
        end_time: document.getElementById('schedule-end-time').value.trim()
    };

    try {
        await apiRequest('/admin/teacher-schedules', 'POST', data);
        closeAddScheduleModal();
    } catch (error) {
        alert('Failed to add schedule slot: ' + error.message);
    }
}

async function deleteScheduleSlot(slotId) {
    if (!confirm('Are you sure you want to delete this schedule slot?')) return;
    try {
        await apiRequest(`/admin/teacher-schedules/${slotId}`, 'DELETE');
    } catch (error) {
        alert('Failed to delete schedule slot: ' + error.message);
    }
}


window.openAddScheduleModal = openAddScheduleModal;
window.closeAddScheduleModal = closeAddScheduleModal;
window.submitTeacherSchedule = submitTeacherSchedule;
window.deleteScheduleSlot = deleteScheduleSlot;

// =====================================================================
// PROOF VERIFICATION - TEACHER DASHBOARD
// =====================================================================
let _allProofRequests = [];

async function loadProofRequests() {
    try {
        const data = await apiRequest('/teachers/proof-requests');
        if (Array.isArray(data)) {
            _allProofRequests = data;
        } else {
            _allProofRequests = [];
        }
        
        // Populate filter dropdowns if not already populated
        populateProofFilters(_allProofRequests);
        
        // Apply filters (which will call render)
        applyProofFilters();
        
    } catch (error) {
        console.error("Error loading proof requests:", error);
        document.getElementById('proof-requests-tbody').innerHTML = `<tr><td colspan="10" class="empty-cell text-danger">Failed to load proof requests: ${error.message}</td></tr>`;
    }
}

function populateProofFilters(records) {
    const semFilter = document.getElementById('proof-semester-filter');
    const subjFilter = document.getElementById('proof-subject-filter');
    
    if (!semFilter || !subjFilter) return;
    
    // Clear existing options except the first 'All' option
    semFilter.innerHTML = '<option value="">All Semesters</option>';
    subjFilter.innerHTML = '<option value="">All Subjects</option>';
    
    const sems = new Set();
    const subjs = new Set();
    
    records.forEach(r => {
        if (r.semester) sems.add(r.semester);
        if (r.subject_name) subjs.add(r.subject_name);
    });
    
    Array.from(sems).sort().forEach(sem => {
        semFilter.innerHTML += `<option value="${sem}">${sem}</option>`;
    });
    
    Array.from(subjs).sort().forEach(subj => {
        subjFilter.innerHTML += `<option value="${subj}">${subj}</option>`;
    });
}

window.applyProofFilters = applyProofFilters;
function applyProofFilters() {
    const statusVal = document.getElementById('proof-status-filter')?.value || 'all';
    const semVal = document.getElementById('proof-semester-filter')?.value || '';
    let subjVal = document.getElementById('proof-subject-filter')?.value || '';
    const dateVal = document.getElementById('proof-date-filter')?.value || '';
    const searchVal = document.getElementById('proof-search')?.value.toLowerCase().trim() || '';
    
    // Filter subjects dynamically based on selected semester
    const subjFilter = document.getElementById('proof-subject-filter');
    if (semVal) {
        // Find which subjects belong to this semester
        const semesterSubjects = new Set();
        _allProofRequests.forEach(r => {
            if (r.semester == semVal && r.subject_name) {
                semesterSubjects.add(r.subject_name);
            }
        });
        
        // Clear and rebuild subject dropdown
        subjFilter.innerHTML = '<option value="">All Subjects</option>';
        Array.from(semesterSubjects).sort().forEach(subj => {
            subjFilter.innerHTML += `<option value="${subj}" ${subj === subjVal ? 'selected' : ''}>${subj}</option>`;
        });
        
        // Ensure the selected subject is actually in this semester
        if (subjVal && !semesterSubjects.has(subjVal)) {
            subjVal = ''; // Reset subject selection
            subjFilter.value = '';
        }
    } else {
        // If no semester is selected, repopulate with all subjects
        const allSubjects = new Set();
        _allProofRequests.forEach(r => {
            if (r.subject_name) allSubjects.add(r.subject_name);
        });
        subjFilter.innerHTML = '<option value="">All Subjects</option>';
        Array.from(allSubjects).sort().forEach(subj => {
            subjFilter.innerHTML += `<option value="${subj}" ${subj === subjVal ? 'selected' : ''}>${subj}</option>`;
        });
    }
    
    // Summary Counters
    let pending = 0, approved = 0, rejected = 0, total = _allProofRequests.length;
    
    let filtered = _allProofRequests.filter(r => {
        const rStatus = (r.proof_status || 'pending').toLowerCase();
        
        // Count for summary (before filtering)
        if (rStatus === 'pending') pending++;
        else if (rStatus === 'approved') approved++;
        else if (rStatus === 'rejected') rejected++;
        
        // Apply Filters
        if (statusVal !== 'all' && rStatus !== statusVal) return false;
        if (semVal && r.semester != semVal) return false;
        if (subjVal && r.subject_name !== subjVal) return false;
        if (dateVal && r.date !== dateVal) return false;
        
        if (searchVal) {
            const matchesName = (r.student_name || '').toLowerCase().includes(searchVal);
            const matchesUsn = (r.student_usn || '').toLowerCase().includes(searchVal);
            const matchesSubj = (r.subject_name || '').toLowerCase().includes(searchVal);
            if (!matchesName && !matchesUsn && !matchesSubj) return false;
        }
        
        return true;
    });
    
    // Update Summary Cards
    const elPending = document.getElementById('proofs-count-pending');
    const elApproved = document.getElementById('proofs-count-approved');
    const elRejected = document.getElementById('proofs-count-rejected');
    const elTotal = document.getElementById('proofs-count-total');
    
    if (elPending) elPending.textContent = pending;
    if (elApproved) elApproved.textContent = approved;
    if (elRejected) elRejected.textContent = rejected;
    if (elTotal) elTotal.textContent = total;
    
    renderProofRequests(filtered);
}

function renderProofRequests(records) {
    const tbody = document.getElementById('proof-requests-tbody');
    if (!tbody) return;
    
    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">No proof requests found.</td></tr>';
        return;
    }
    
    tbody.innerHTML = records.map(r => {
        const encodedData = btoa(encodeURIComponent(JSON.stringify(r)));
        const rStatus = (r.proof_status || 'pending').toLowerCase();
        
        let proofStatusHtml = '';
        if (rStatus === 'pending') proofStatusHtml = '<span class="status-badge pending">Pending</span>';
        else if (rStatus === 'approved') proofStatusHtml = '<span class="status-badge approved">Approved</span>';
        else if (rStatus === 'rejected') proofStatusHtml = '<span class="status-badge rejected">Rejected</span>';
        else proofStatusHtml = `<span class="status-badge pending">${rStatus}</span>`;
        
        let actionHtml = '';
        if (rStatus === 'pending') {
            actionHtml = `
                <div class="action-buttons">
                    <button class="btn-approve" onclick="updateProofVerificationStatus(${r.id}, 'approved')">Approve</button>
                    <button class="btn-reject" onclick="updateProofVerificationStatus(${r.id}, 'rejected')">Reject</button>
                </div>
            `;
        } else if (rStatus === 'approved') {
            actionHtml = '<span class="text-success" style="font-size:0.9rem; font-weight:600;">✓ Done</span>';
        } else if (rStatus === 'rejected') {
            actionHtml = '<span class="text-danger" style="font-size:0.9rem; font-weight:600;">✗ Done</span>';
        }

        return `
            <tr>
                <td style="font-weight:500;">${r.student_name || '-'}</td>
                <td>${r.student_usn || '-'}</td>
                <td>${typeof formatSubjectDisplay === 'function' ? formatSubjectDisplay(r) : (r.subject_name || '-')}</td>
                <td>${r.semester || '-'}</td>
                <td>
                    <div style="font-weight: 500;">${r.start_time && r.end_time ? format12HourTime(r.start_time) + ' – ' + format12HourTime(r.end_time) : '—'}</div>
                </td>
                <td>${formatDate(r.date)}</td>
                <td>
                    <button class="btn btn-outline" style="padding:4px 8px; font-size:0.85rem;" onclick="openProofModal('${encodedData}')">View Proof</button>
                </td>
                <td style="max-width:150px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${r.additional_reason || ''}">
                    ${r.additional_reason || '-'}
                </td>
                <td>${proofStatusHtml}</td>
                <td>${actionHtml}</td>
            </tr>
        `;
    }).join('');
}

window.updateProofVerificationStatus = updateProofVerificationStatus;
async function updateProofVerificationStatus(attendanceId, status) {
    if (!confirm(`Are you sure you want to ${status === 'approved' ? 'approve' : 'reject'} this proof?`)) return;
    
    try {
        const bodyData = { 
            attendance_id: attendanceId,
            action: status 
        };
        // Use the proper endpoint for attendance update
        const res = await apiRequest('/attendance/update-attendance', 'POST', bodyData);
        
        if (res.message || res.status === 'success') {
            const toastMsg = status === 'approved' ? 'Proof approved successfully.' : 'Proof rejected successfully.';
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
            loadProofRequests(); // Refresh table and stats immediately
        } else {
            if (typeof showToast === 'function') {
                showToast(res.error || 'Failed to update status', 'error');
            } else {
                alert(res.error || 'Failed to update status');
            }
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast(err.message || 'Error connecting to server', 'error');
        } else {
            alert(err.message || 'Error connecting to server');
        }
    }
}

window.loadProofRequests = loadProofRequests;


// ═════════════════════════════════════════════════════════════════
// RESET PASSWORD (Admin action)
// ═════════════════════════════════════════════════════════════════

async function resetUserPassword(userId, userName, userRole) {
    if (!confirm(`Are you sure you want to reset the password for ${userName}?\n\nA new temporary password will be generated and they will be required to change it on next login.`)) {
        return;
    }
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/reset-password/${userId}`, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Reset failed');
        
        // Show the temporary password in a modal
        showResetPasswordResult(userName, data.temporary_password);
        
    } catch (e) {
        alert('Error resetting password: ' + e.message);
    }
}

function showResetPasswordResult(userName, tempPassword) {
    // Remove existing modal if any
    const existingModal = document.getElementById('reset-pwd-result-modal');
    if (existingModal) existingModal.remove();
    
    const modal = document.createElement('div');
    modal.id = 'reset-pwd-result-modal';
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); display:flex; align-items:center; justify-content:center; z-index:10000;';
    
    modal.innerHTML = `
        <div style="background: white; border-radius: 16px; padding: 32px; max-width: 420px; width: 90%; box-shadow: 0 25px 50px rgba(0,0,0,0.25);">
            <div style="text-align: center; margin-bottom: 20px;">
                <div style="width: 56px; height: 56px; border-radius: 50%; background: rgba(34,197,94,0.1); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px;">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>
                </div>
                <h3 style="font-size: 1.15rem; font-weight: 700; color: #111827; margin: 0;">Password Reset Successful</h3>
                <p style="color: #6B7280; font-size: 0.9rem; margin: 8px 0 0;">New temporary password for <strong>${userName}</strong></p>
            </div>
            
            <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 10px; padding: 16px; margin-bottom: 20px;">
                <span style="font-size: 0.75rem; font-weight: 600; color: #6B7280; text-transform: uppercase; display: block; margin-bottom: 6px;">Temporary Password</span>
                <div style="display: flex; align-items: center; justify-content: space-between;">
                    <span id="reset-temp-pwd" style="font-family: monospace; font-size: 1.1rem; font-weight: 600; color: #7C3AED; letter-spacing: 0.5px;">${tempPassword}</span>
                    <button onclick="copyResetPwd()" style="padding: 4px 12px; font-size: 0.8rem; font-weight: 600; border: 1px solid #E5E7EB; border-radius: 6px; background: white; cursor: pointer; color: #374151;">Copy</button>
                </div>
            </div>
            
            <p style="color: #EF4444; font-size: 0.8rem; text-align: center; margin-bottom: 16px;">
                ⚠️ This password is shown only once. Please share it securely with the user.
            </p>
            
            <button onclick="document.getElementById('reset-pwd-result-modal').remove()" style="width: 100%; padding: 12px; border: none; border-radius: 10px; background: #7C3AED; color: white; font-weight: 600; font-size: 0.95rem; cursor: pointer;">Done</button>
        </div>
    `;
    
    document.body.appendChild(modal);
}

function copyResetPwd() {
    const pwd = document.getElementById('reset-temp-pwd').textContent;
    navigator.clipboard.writeText(pwd).then(() => {
        const btn = document.querySelector('#reset-pwd-result-modal button[onclick="copyResetPwd()"]');
        if (btn) {
            btn.textContent = 'Copied!';
            btn.style.color = '#16a34a';
            btn.style.borderColor = '#16a34a';
            setTimeout(() => {
                btn.textContent = 'Copy';
                btn.style.color = '#374151';
                btn.style.borderColor = '#E5E7EB';
            }, 2000);
        }
    });
}

window.resetUserPassword = resetUserPassword;
window.showResetPasswordResult = showResetPasswordResult;
window.copyResetPwd = copyResetPwd;

// ════════════════════════════════════════════════════════════════
// ENTERPRISE SHARED UI SERVICES & VALIDATION ENGINE
// ════════════════════════════════════════════════════════════════

const MessageBundle = {
    usn_required: "Please enter a USN.",
    usn_invalid: "USN cannot contain spaces and must be at most 20 characters.",
    usn_exists: "USN already exists.",
    name_student_required: "Please enter a student name.",
    name_student_invalid: "Name should contain only letters and spaces.",
    name_student_short: "Name must be at least 3 characters and at most 100 characters.",
    name_teacher_required: "Please enter a teacher name.",
    name_teacher_invalid: "Name must contain only letters, spaces, and periods.",
    name_teacher_short: "Name must be at least 3 characters and at most 100 characters.",
    email_required: "Please enter an email address.",
    email_invalid: "Please enter a valid email address.",
    email_exists: "Email address already exists.",
    mobile_invalid: "Mobile number must contain exactly 10 digits.",
    parent_mobile_invalid: "Parent's mobile number must contain exactly 10 digits.",
    semester_required: "Please select a semester.",
    subject_name_required: "Please enter a subject name.",
    subject_name_invalid: "Subject name must be at least 3 characters and at most 100 characters.",
    subject_type_required: "Please select a subject type.",
    teacher_allocation_invalid: "Please complete or remove any incomplete allocation rows.",
    save_student_success: "Student added successfully.",
    update_student_success: "Student details updated successfully.",
    save_teacher_success: "Teacher added successfully.",
    update_teacher_success: "Teacher details updated successfully.",
    save_subject_success: "Subject created successfully.",
    update_subject_success: "Subject updated successfully.",
    error_fallback: "Something went wrong. Please try again."
};

const ErrorMapper = {
    map: function(errorResponse, fallbackMessage = MessageBundle.error_fallback) {
        if (!errorResponse) return fallbackMessage;
        const msg = errorResponse.message || errorResponse.error || '';
        if (msg.toLowerCase().includes("usn already exists")) {
            return MessageBundle.usn_exists;
        }
        if (msg.toLowerCase().includes("email already exists") || msg.toLowerCase().includes("email already in use")) {
            return MessageBundle.email_exists;
        }
        return msg || fallbackMessage;
    }
};

const Formatter = {
    formatName: function(val) {
        if (!val) return '';
        return val.trim().replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    },
    formatEmail: function(val) {
        if (!val) return '';
        return val.trim().toLowerCase();
    },
    formatUSN: function(val) {
        if (!val) return '';
        return val.trim().toUpperCase().replace(/\s+/g, '');
    },
    formatSubject: function(val) {
        if (!val) return '';
        return val.trim().replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
};

const ValidationEngine = {
    validateStudent: function(usn, name, email, mobile, parentMobile, semester, isEdit) {
        const errors = {};
        
        // USN
        if (!usn) {
            errors['student-usn-input'] = MessageBundle.usn_required;
        } else if (usn.includes(' ') || usn.length > 20) {
            errors['student-usn-input'] = MessageBundle.usn_invalid;
        } else if (!isEdit) {
            const exists = (allAdminStudentsList || []).some(s => s.usn === usn);
            if (exists) errors['student-usn-input'] = MessageBundle.usn_exists;
        }

        // Name
        if (!name) {
            errors['student-name-input'] = MessageBundle.name_student_required;
        } else if (!/^[A-Za-z\s]+$/.test(name)) {
            errors['student-name-input'] = MessageBundle.name_student_invalid;
        } else if (name.length < 3 || name.length > 100) {
            errors['student-name-input'] = MessageBundle.name_student_short;
        }

        // Email
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email) {
            errors['student-email-input'] = MessageBundle.email_required;
        } else if (!emailRegex.test(email)) {
            errors['student-email-input'] = MessageBundle.email_invalid;
        } else {
            const exists = (allAdminStudentsList || []).some(s => s.email === email && (!isEdit || s.usn !== usn));
            if (exists) errors['student-email-input'] = MessageBundle.email_exists;
        }

        // Mobile
        if (mobile && !/^\d{10}$/.test(mobile)) {
            errors['student-mobile-input'] = MessageBundle.mobile_invalid;
        }

        // Parent Mobile
        if (parentMobile && !/^\d{10}$/.test(parentMobile)) {
            errors['student-parent-mobile-input'] = MessageBundle.parent_mobile_invalid;
        }

        // Semester
        if (!semester) {
            errors['student-semester-input'] = MessageBundle.semester_required;
        }

        return errors;
    },

    validateTeacher: function(id, name, email) {
        const errors = {};

        // Name
        if (!name) {
            errors['teacher-name-input'] = MessageBundle.name_teacher_required;
        } else if (!/^[A-Za-z\s.]+$/.test(name)) {
            errors['teacher-name-input'] = MessageBundle.name_teacher_invalid;
        } else if (name.length < 3 || name.length > 100) {
            errors['teacher-name-input'] = MessageBundle.name_teacher_short;
        }

        // Email
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email) {
            errors['teacher-email-input'] = MessageBundle.email_required;
        } else if (!emailRegex.test(email)) {
            errors['teacher-email-input'] = MessageBundle.email_invalid;
        } else {
            const exists = (allAdminTeachersList || []).some(t => t.email === email && t.id !== parseInt(id));
            if (exists) errors['teacher-email-input'] = MessageBundle.email_exists;
        }

        return errors;
    },

    validateSubject: function(id, name, subject_type, semester) {
        const errors = {};

        // Subject Name
        if (!name) {
            errors['subject-name-input'] = MessageBundle.subject_name_required;
        } else if (name.length < 3 || name.length > 100) {
            errors['subject-name-input'] = MessageBundle.subject_name_invalid;
        }

        // Subject Type
        if (!subject_type) {
            errors['subject-type-input'] = MessageBundle.subject_type_required;
        }

        // Semester
        if (!semester) {
            errors['subject-semester-input'] = MessageBundle.semester_required;
        }

        return errors;
    }
};

const UIService = {
    activeToasts: new Set(),

    showToast: function(message, type = 'success') {
        // Prevent duplicate concurrent toasts
        if (this.activeToasts.has(message)) return;
        this.activeToasts.add(message);

        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast-notification toast-${type}`;
        
        let icon = 'ℹ️';
        if (type === 'success') icon = '✅';
        else if (type === 'error') icon = '❌';
        else if (type === 'warning') icon = '⚠️';

        toast.innerHTML = `
            <span class="toast-icon">${icon}</span>
            <span class="toast-message">${message}</span>
        `;
        container.appendChild(toast);

        // Slide in
        setTimeout(() => toast.classList.add('show'), 50);

        // Slide out and remove
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => {
                toast.remove();
                this.activeToasts.delete(message);
            }, 300);
        }, 3000);
    },

    updateCharCounter: function(inputEl, counterId, limit) {
        const counterEl = document.getElementById(counterId);
        if (!counterEl) return;
        const count = inputEl.value.length;
        counterEl.textContent = `${count}/${limit}`;
        
        const pct = count / limit;
        counterEl.className = 'char-counter';
        if (pct >= 0.95) {
            counterEl.classList.add('danger');
        } else if (pct >= 0.80) {
            counterEl.classList.add('warning');
        }
    },

    showError: function(inputEl, message) {
        inputEl.classList.add('is-invalid');
        const errEl = document.getElementById(`${inputEl.id}-error`);
        if (errEl) {
            errEl.textContent = message;
            errEl.style.display = 'block';
        }
    },

    clearError: function(inputEl) {
        inputEl.classList.remove('is-invalid');
        const errEl = document.getElementById(`${inputEl.id}-error`);
        if (errEl) {
            errEl.textContent = '';
            errEl.style.display = 'none';
        }
    },

    clearAllValidationErrors: function(modalId) {
        const modal = document.getElementById(modalId);
        if (!modal) return;
        modal.querySelectorAll('.form-input, .form-select').forEach(input => {
            this.clearError(input);
        });
    },

    focusFirstInvalid: function(modalId) {
        const modal = document.getElementById(modalId);
        if (!modal) return;
        const firstInvalid = modal.querySelector('.is-invalid');
        if (firstInvalid) {
            firstInvalid.focus();
            firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    },

    showLoading: function(modalId) {
        const loading = document.getElementById(`${modalId}-loading`);
        if (loading) loading.style.display = 'flex';
    },

    hideLoading: function(modalId) {
        const loading = document.getElementById(`${modalId}-loading`);
        if (loading) loading.style.display = 'none';
    },

    confirmCloseModal: function(isDirty, closeAction) {
        if (!isDirty) {
            closeAction();
            return;
        }

        const confirmModal = document.getElementById('unsaved-changes-modal');
        if (!confirmModal) {
            // fallback
            if (confirm("You have unsaved changes. Discard changes?")) closeAction();
            return;
        }

        confirmModal.style.display = 'flex';
        document.getElementById('unsaved-keep-btn').onclick = () => {
            confirmModal.style.display = 'none';
        };
        document.getElementById('unsaved-discard-btn').onclick = () => {
            confirmModal.style.display = 'none';
            closeAction();
        };
    }
};

// Window bindings
window.MessageBundle = MessageBundle;
window.ErrorMapper = ErrorMapper;
window.Formatter = Formatter;
window.ValidationEngine = ValidationEngine;
window.UIService = UIService;

function bindERPFormsValidation() {
    // ── Student Form Bindings ──
    const studentUsn = document.getElementById('student-usn-input');
    const studentName = document.getElementById('student-name-input');
    const studentEmail = document.getElementById('student-email-input');
    const studentMobile = document.getElementById('student-mobile-input');
    const studentParentMobile = document.getElementById('student-parent-mobile-input');
    const studentSem = document.getElementById('student-semester-input');

    if (studentUsn) {
        studentUsn.addEventListener('input', (e) => {
            window.studentFormDirty = true;
            e.target.value = Formatter.formatUSN(e.target.value);
            UIService.updateCharCounter(e.target, 'student-usn-counter', 20);
        });
        studentUsn.addEventListener('blur', (e) => {
            const val = Formatter.formatUSN(e.target.value);
            e.target.value = val;
            const errors = ValidationEngine.validateStudent(val, 'validname', 'valid@email.com', '', '', '1st Sem CSE(ICB)', false);
            if (errors['student-usn-input']) {
                UIService.showError(e.target, errors['student-usn-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    if (studentName) {
        studentName.addEventListener('input', (e) => {
            window.studentFormDirty = true;
            UIService.updateCharCounter(e.target, 'student-name-counter', 100);
        });
        studentName.addEventListener('blur', (e) => {
            const val = Formatter.formatName(e.target.value);
            e.target.value = val;
            const errors = ValidationEngine.validateStudent('USN123', val, 'valid@email.com', '', '', '1st Sem CSE(ICB)', false);
            if (errors['student-name-input']) {
                UIService.showError(e.target, errors['student-name-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    if (studentEmail) {
        studentEmail.addEventListener('input', () => { window.studentFormDirty = true; });
        studentEmail.addEventListener('blur', (e) => {
            const val = Formatter.formatEmail(e.target.value);
            e.target.value = val;
            const isEdit = studentUsn ? studentUsn.disabled : false;
            const errors = ValidationEngine.validateStudent(studentUsn.value, 'validname', val, '', '', '1st Sem CSE(ICB)', isEdit);
            if (errors['student-email-input']) {
                UIService.showError(e.target, errors['student-email-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    const bindDigitsOnlyField = (inputEl, counterId, key) => {
        if (!inputEl) return;
        inputEl.addEventListener('input', (e) => {
            window.studentFormDirty = true;
            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
            UIService.updateCharCounter(e.target, counterId, 10);
        });
        inputEl.addEventListener('blur', (e) => {
            const val = e.target.value;
            const isEdit = studentUsn ? studentUsn.disabled : false;
            const errors = ValidationEngine.validateStudent(studentUsn.value, 'validname', 'valid@email.com', key === 'mobile' ? val : '', key === 'parent' ? val : '', '1st Sem CSE(ICB)', isEdit);
            const errKey = key === 'mobile' ? 'student-mobile-input' : 'student-parent-mobile-input';
            if (errors[errKey]) {
                UIService.showError(e.target, errors[errKey]);
            } else {
                UIService.clearError(e.target);
            }
        });
    };

    bindDigitsOnlyField(studentMobile, 'student-mobile-counter', 'mobile');
    bindDigitsOnlyField(studentParentMobile, 'student-parent-mobile-counter', 'parent');

    if (studentSem) {
        studentSem.addEventListener('change', (e) => {
            window.studentFormDirty = true;
            if (!e.target.value) {
                UIService.showError(e.target, MessageBundle.semester_required);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    // ── Teacher Form Bindings ──
    const teacherId = document.getElementById('teacher-edit-id');
    const teacherName = document.getElementById('teacher-name-input');
    const teacherEmail = document.getElementById('teacher-email-input');

    if (teacherName) {
        teacherName.addEventListener('input', (e) => {
            window.teacherFormDirty = true;
            UIService.updateCharCounter(e.target, 'teacher-name-counter', 100);
        });
        teacherName.addEventListener('blur', (e) => {
            const val = Formatter.formatName(e.target.value);
            e.target.value = val;
            const errors = ValidationEngine.validateTeacher(teacherId.value || 0, val, 'valid@email.com');
            if (errors['teacher-name-input']) {
                UIService.showError(e.target, errors['teacher-name-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    if (teacherEmail) {
        teacherEmail.addEventListener('input', () => { window.teacherFormDirty = true; });
        teacherEmail.addEventListener('blur', (e) => {
            const val = Formatter.formatEmail(e.target.value);
            e.target.value = val;
            const errors = ValidationEngine.validateTeacher(teacherId.value || 0, 'validname', val);
            if (errors['teacher-email-input']) {
                UIService.showError(e.target, errors['teacher-email-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    const allocationsList = document.getElementById('teacher-allocations-list');
    if (allocationsList) {
        allocationsList.addEventListener('change', () => {
            window.teacherFormDirty = true;
        });
    }

    // ── Subject Form Bindings ──
    const subjectId = document.getElementById('subject-edit-id');
    const subjectName = document.getElementById('subject-name-input');
    const subjectType = document.getElementById('subject-type-input');
    const subjectSem = document.getElementById('subject-semester-input');

    if (subjectName) {
        subjectName.addEventListener('input', (e) => {
            window.subjectFormDirty = true;
            UIService.updateCharCounter(e.target, 'subject-name-counter', 100);
        });
        subjectName.addEventListener('blur', (e) => {
            const val = Formatter.formatSubject(e.target.value);
            e.target.value = val;
            const errors = ValidationEngine.validateSubject(subjectId.value || 0, val, 'Theory', '1st Sem CSE(ICB)');
            if (errors['subject-name-input']) {
                UIService.showError(e.target, errors['subject-name-input']);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    if (subjectType) {
        subjectType.addEventListener('change', (e) => {
            window.subjectFormDirty = true;
            if (!e.target.value) {
                UIService.showError(e.target, MessageBundle.subject_type_required);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    if (subjectSem) {
        subjectSem.addEventListener('change', (e) => {
            window.subjectFormDirty = true;
            if (!e.target.value) {
                UIService.showError(e.target, MessageBundle.semester_required);
            } else {
                UIService.clearError(e.target);
            }
        });
    }

    // ── Escape Key Closing ──
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const activeModal = ['student-modal', 'teacher-modal', 'subject-modal'].find(id => {
                const modal = document.getElementById(id);
                return modal && modal.style.display === 'flex';
            });
            if (activeModal) {
                if (activeModal === 'student-modal') closeStudentModal();
                else if (activeModal === 'teacher-modal') closeTeacherModal();
                else if (activeModal === 'subject-modal') closeSubjectModal();
            }
        }
    });

    // ── Enter Key submission ──
    const handleEnterKey = (inputs, saveBtnId) => {
        inputs.forEach(id => {
            const input = document.getElementById(id);
            if (input) {
                input.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        const saveBtn = document.getElementById(saveBtnId);
                        if (saveBtn) saveBtn.click();
                    }
                });
            }
        });
    };

    handleEnterKey([
        'student-usn-input',
        'student-name-input',
        'student-email-input',
        'student-mobile-input',
        'student-parent-mobile-input',
        'student-semester-input'
    ], 'student-save-btn');

    handleEnterKey([
        'teacher-name-input',
        'teacher-email-input'
    ], 'teacher-save-btn');

    handleEnterKey([
        'subject-name-input',
        'subject-type-input',
        'subject-semester-input'
    ], 'subject-save-btn');
}

window.bindERPFormsValidation = bindERPFormsValidation;

/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: Teacher Performance State & Analytics
   ═══════════════════════════════════════════════════════════════ */
let _allTeacherPerformanceData = [];
let _selectedFacultyId = null;
let _currentFacultyTierFilter = 'all';

function renderFacultyAnalyticsKPIs(teachers) {
    if (!teachers || teachers.length === 0) return;

    const totalFaculty = teachers.length;
    let totalRate = 0;
    let totalConducted = 0;
    let criticalCount = 0;

    teachers.forEach(t => {
        totalRate += (t.submission_rate || 0);
        totalConducted += (t.conducted_classes || 0);
        if ((t.submission_rate || 0) < 80) criticalCount++;
    });

    const avgSubmission = totalFaculty > 0 ? Math.round(totalRate / totalFaculty) : 0;

    const elTotal = document.getElementById('kpi-faculty-total');
    const elAvg = document.getElementById('kpi-faculty-avg-submission');
    const elConducted = document.getElementById('kpi-faculty-conducted-classes');
    const elCritical = document.getElementById('kpi-faculty-critical-count');

    if (elTotal) elTotal.textContent = totalFaculty;
    if (elAvg) elAvg.textContent = `${avgSubmission}%`;
    if (elConducted) elConducted.textContent = totalConducted;
    if (elCritical) elCritical.textContent = criticalCount;
}

function loadFacultyAnalyticsSection() {
    if (_allTeacherPerformanceData && _allTeacherPerformanceData.length > 0) {
        renderFacultyAnalyticsKPIs(_allTeacherPerformanceData);
        renderFacultyMasterList(_allTeacherPerformanceData);
        if (!_selectedFacultyId && _allTeacherPerformanceData.length > 0) {
            selectFacultyMember(_allTeacherPerformanceData[0].id);
        }
    } else {
        loadAdminTeacherPerformance();
    }
}
window.loadFacultyAnalyticsSection = loadFacultyAnalyticsSection;

function renderFacultyMasterList(teachers) {
    const container = document.getElementById('faculty-master-items');
    const countBadge = document.getElementById('faculty-list-count-badge');
    if (countBadge) countBadge.textContent = `${teachers.length} Teachers`;
    if (!container) return;

    if (!teachers || teachers.length === 0) {
        container.innerHTML = `<div style="text-align: center; padding: 40px 16px; color: #94A3B8; font-size: 0.85rem;">No faculty matching filter.</div>`;
        return;
    }

    container.innerHTML = teachers.map(t => {
        const initial = (t.name || 'T').charAt(0).toUpperCase();
        const submissionRate = Math.round(t.submission_rate || 0);
        const tierBadge = getPerformanceTierBadge(submissionRate);
        const isSelected = t.id === _selectedFacultyId;
        const empCode = t.employee_id || `EMP-${t.id}`;
        const dept = t.department || 'Faculty';

        return `
            <div class="faculty-master-item ${isSelected ? 'active' : ''}" id="faculty-item-${t.id}" onclick="selectFacultyMember(${t.id})">
                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                    <div style="width: 38px; height: 38px; border-radius: 10px; background: #EEF2FF; color: #4F46E5; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.95rem; flex-shrink: 0;">
                        ${initial}
                    </div>
                    <div style="min-width: 0; flex: 1;">
                        <div style="font-weight: 700; font-size: 0.88rem; color: #0F172A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${t.name}</div>
                        <div style="font-size: 0.72rem; color: #64748B; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${dept} • ${empCode}</div>
                    </div>
                </div>
                <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex-shrink: 0;">
                    ${tierBadge}
                    <span style="font-size: 0.7rem; color: #64748B; font-weight: 500;">${t.conducted_classes || 0} classes</span>
                </div>
            </div>
        `;
    }).join('');
}

function setFacultyTierFilter(tier, buttonEl) {
    _currentFacultyTierFilter = tier;
    const pills = document.querySelectorAll('.faculty-filter-pill');
    pills.forEach(p => p.classList.remove('active'));
    if (buttonEl) buttonEl.classList.add('active');

    filterFacultyMasterList();
}
window.setFacultyTierFilter = setFacultyTierFilter;

function filterFacultyMasterList() {
    const query = (document.getElementById('faculty-search-input')?.value || '').toLowerCase().trim();
    const tier = _currentFacultyTierFilter || 'all';

    const filtered = _allTeacherPerformanceData.filter(t => {
        const nameMatch = (t.name || '').toLowerCase().includes(query);
        const emailMatch = (t.email || '').toLowerCase().includes(query);
        const deptMatch = (t.department || '').toLowerCase().includes(query);
        const empMatch = (t.employee_id || '').toLowerCase().includes(query);
        const subjMatch = (t.subjects || []).some(s => s.toLowerCase().includes(query));
        const matchesQuery = !query || nameMatch || emailMatch || deptMatch || empMatch || subjMatch;

        const rate = t.submission_rate || 0;
        let matchesTier = true;
        if (tier === 'good') matchesTier = rate >= 95;
        else if (tier === 'fair') matchesTier = rate >= 80 && rate < 95;
        else if (tier === 'low') matchesTier = rate >= 60 && rate < 80;
        else if (tier === 'critical') matchesTier = rate < 60;

        return matchesQuery && matchesTier;
    });

    renderFacultyMasterList(filtered);
}
window.filterFacultyMasterList = filterFacultyMasterList;

async function selectFacultyMember(teacherId) {
    _selectedFacultyId = teacherId;

    // Update active highlight in left master list
    document.querySelectorAll('.faculty-master-item').forEach(el => el.classList.remove('active'));
    const activeEl = document.getElementById(`faculty-item-${teacherId}`);
    if (activeEl) activeEl.classList.add('active');

    const emptyView = document.getElementById('faculty-detail-empty');
    const contentView = document.getElementById('faculty-detail-content');
    if (emptyView) emptyView.style.display = 'none';
    if (contentView) contentView.style.display = 'flex';

    // Find basic cached data first to render instant feedback
    const teacherBasic = _allTeacherPerformanceData.find(t => t.id === teacherId);
    if (teacherBasic) {
        const initial = (teacherBasic.name || 'T').charAt(0).toUpperCase();
        const avatarEl = document.getElementById('detail-faculty-avatar');
        if (avatarEl) avatarEl.textContent = initial;

        const nameEl = document.getElementById('detail-faculty-name');
        if (nameEl) nameEl.textContent = teacherBasic.name || 'Faculty Member';

        const empEl = document.getElementById('detail-faculty-emp-id');
        if (empEl) empEl.textContent = teacherBasic.employee_id || `EMP-${teacherId}`;

        const deptEl = document.getElementById('detail-faculty-dept');
        if (deptEl) deptEl.textContent = teacherBasic.department || 'Computer Science & Engineering';

        const desigEl = document.getElementById('detail-faculty-designation');
        if (desigEl) desigEl.textContent = teacherBasic.designation || 'Faculty Member';

        const dotEl = document.getElementById('detail-faculty-online-badge');
        if (dotEl) {
            dotEl.className = `online-dot ${teacherBasic.is_online ? 'active' : 'inactive'}`;
            dotEl.title = teacherBasic.is_online ? 'Active on system' : 'Offline';
        }
    }

    // Set loading placeholders for detail sections
    const subjTbody = document.getElementById('detail-subjects-tbody');
    if (subjTbody) subjTbody.innerHTML = `<tr><td colspan="5" style="padding: 24px; text-align: center; color: #94A3B8;">Loading allocated curriculum...</td></tr>`;

    const sessTbody = document.getElementById('detail-sessions-tbody');
    if (sessTbody) sessTbody.innerHTML = `<tr><td colspan="5" style="padding: 24px; text-align: center; color: #94A3B8;">Loading recent sessions log...</td></tr>`;

    try {
        const data = await apiRequest(`/admin/teachers/${teacherId}/recent-sessions`);
        if (!data || !data.teacher) return;

        const teacher = data.teacher;
        const stats = data.stats || {};
        const recentSessions = data.recent_sessions || [];

        // Update 4 KPIs
        const conductedEl = document.getElementById('detail-stat-conducted');
        if (conductedEl) conductedEl.textContent = stats.conducted_classes || 0;

        const subRate = Math.round(stats.submission_rate || 0);
        const subRateEl = document.getElementById('detail-stat-submission');
        if (subRateEl) subRateEl.textContent = `${subRate}%`;

        const subBarEl = document.getElementById('detail-stat-submission-bar');
        if (subBarEl) {
            subBarEl.style.width = `${Math.min(100, Math.max(0, subRate))}%`;
            subBarEl.style.background = subRate >= 95 ? '#16A34A' : (subRate >= 80 ? '#4F46E5' : (subRate >= 60 ? '#EA580C' : '#DC2626'));
        }

        const avgAtt = Math.round(stats.avg_student_attendance || 0);
        const avgAttEl = document.getElementById('detail-stat-avg-att');
        if (avgAttEl) avgAttEl.textContent = `${avgAtt}%`;

        const subjectsCount = stats.total_allocated_subjects || 0;
        const countEl = document.getElementById('detail-stat-subjects-count');
        if (countEl) countEl.textContent = subjectsCount;

        const countBadge = document.getElementById('detail-subjects-count-badge');
        if (countBadge) countBadge.textContent = `${subjectsCount} Allocated`;

        // Render Allocated Subjects Table
        const allocatedSubjects = stats.allocated_subjects_detail || [];
        if (subjTbody) {
            if (allocatedSubjects.length === 0) {
                subjTbody.innerHTML = `<tr><td colspan="5" style="padding: 24px; text-align: center; color: #94A3B8;">No assigned courses found for this faculty member.</td></tr>`;
            } else {
                subjTbody.innerHTML = allocatedSubjects.map(s => {
                    const statusColor = s.classes_conducted > 0 ? '#16A34A' : '#64748B';
                    const statusBg = s.classes_conducted > 0 ? '#DCFCE7' : '#F1F5F9';
                    const statusText = s.classes_conducted > 0 ? 'Active & Teaching' : 'Curriculum Assigned';

                    return `
                        <tr style="border-bottom: 1px solid #F1F5F9;">
                            <td style="padding: 12px 14px; font-weight: 700; color: #0F172A;">
                                <div>${s.subject_name}</div>
                                <div style="font-size: 0.72rem; color: #64748B; font-weight: 500;">Code: ${s.subject_code}</div>
                            </td>
                            <td style="padding: 12px 14px; color: #475569;">
                                <span style="background: #F1F5F9; padding: 2px 6px; border-radius: 4px; font-weight: 600; font-size: 0.75rem;">Sem ${s.semester}</span>
                                <span style="font-size: 0.75rem; color: #64748B; margin-left: 4px;">${s.type}</span>
                            </td>
                            <td style="padding: 12px 14px; font-weight: 700; color: #0F172A;">${s.classes_conducted} classes</td>
                            <td style="padding: 12px 14px; font-weight: 700; color: ${s.avg_attendance >= 75 ? '#16A34A' : '#EA580C'};">
                                ${Math.round(s.avg_attendance)}%
                            </td>
                            <td style="padding: 12px 14px;">
                                <span style="background: ${statusBg}; color: ${statusColor}; font-size: 0.72rem; font-weight: 700; padding: 3px 8px; border-radius: 6px;">
                                    ${statusText}
                                </span>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }

        // Render Recent Attendance Sessions Table
        if (sessTbody) {
            if (recentSessions.length === 0) {
                sessTbody.innerHTML = `<tr><td colspan="5" style="padding: 24px; text-align: center; color: #94A3B8;">No attendance sessions taken yet.</td></tr>`;
            } else {
                sessTbody.innerHTML = recentSessions.map(sess => {
                    const attPct = sess.total_students > 0 ? Math.round((sess.present_count / sess.total_students) * 100) : 0;
                    const attColor = attPct >= 75 ? '#16A34A' : '#EA580C';

                    return `
                        <tr style="border-bottom: 1px solid #F1F5F9;">
                            <td style="padding: 10px 14px; color: #334155; font-size: 0.8rem;">${sess.timestamp_str || sess.date || 'Recent'}</td>
                            <td style="padding: 10px 14px; font-weight: 600; color: #0F172A;">${sess.subject_name || 'Class Session'}</td>
                            <td style="padding: 10px 14px; color: #475569;">${sess.present_count} / ${sess.total_students}</td>
                            <td style="padding: 10px 14px; font-weight: 700; color: ${attColor};">${attPct}%</td>
                            <td style="padding: 10px 14px;">
                                <span style="background: #ECFDF5; color: #059669; font-size: 0.72rem; font-weight: 700; padding: 2px 6px; border-radius: 4px;">Verified</span>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }
    } catch (err) {
        console.error("Failed to load teacher details:", err);
    }
}
window.selectFacultyMember = selectFacultyMember;

function selectFacultyMemberAndNavigate(teacherId) {
    if (typeof showSection === 'function') {
        showSection('faculty-analytics');
    }
    selectFacultyMember(teacherId);
}
window.selectFacultyMemberAndNavigate = selectFacultyMemberAndNavigate;

function openTeacherTimelineFromDetail() {
    if (!_selectedFacultyId) return;
    const t = _allTeacherPerformanceData.find(x => x.id === _selectedFacultyId);
    const name = t ? t.name : 'Faculty Member';
    loadTeacherTimeline(_selectedFacultyId, name);
}
window.openTeacherTimelineFromDetail = openTeacherTimelineFromDetail;

function exportFacultyPerformanceReport() {
    if (!_allTeacherPerformanceData || _allTeacherPerformanceData.length === 0) {
        alert("No faculty performance data available to export.");
        return;
    }

    let csv = "Employee ID,Faculty Name,Department,Email,Conducted Sessions,Submission Rate (%),Avg Student Attendance (%),Allocated Courses\n";
    _allTeacherPerformanceData.forEach(t => {
        const id = `"${t.employee_id || t.id}"`;
        const name = `"${t.name || ''}"`;
        const dept = `"${t.department || 'Computer Science'}"`;
        const email = `"${t.email || ''}"`;
        const conducted = t.conducted_classes || 0;
        const subRate = t.submission_rate || 0;
        const avgAtt = t.avg_student_attendance || 0;
        const courses = `"${(t.subjects || []).join('; ')}"`;
        csv += `${id},${name},${dept},${email},${conducted},${subRate},${avgAtt},${courses}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `faculty_performance_report_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
}
window.exportFacultyPerformanceReport = exportFacultyPerformanceReport;

/* ── Teacher Timeline ────────────────────────────────────────── */
async function loadTeacherTimeline(teacherId, teacherName) {
    const modal = document.getElementById('teacher-timeline-modal');
    if (!modal) return;

    modal.style.display = 'flex';
    document.getElementById('timeline-teacher-name').textContent = `${teacherName} — Activity Timeline`;
    const container = document.getElementById('timeline-events-container');
    container.innerHTML = `<div style="text-align: center; color: #9CA3AF; padding: 24px;">Loading activity history...</div>`;

    try {
        const response = await apiRequest(`/admin/teachers/${teacherId}/timeline`);
        const events = (response && response.events) ? response.events : [];

        if (events.length === 0) {
            container.innerHTML = `<div style="text-align: center; color: #9CA3AF; padding: 24px;">No recorded events for this faculty member yet.</div>`;
            return;
        }

        container.innerHTML = events.map(e => {
            return `
                <div class="timeline-item">
                    <div class="timeline-node">📌</div>
                    <div class="timeline-content">
                        <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
                            <strong style="font-size: 0.88rem; color: #111827;">${e.title || e.action}</strong>
                            <span style="font-size: 0.72rem; color: #9CA3AF;">${e.timestamp_str || e.timestamp}</span>
                        </div>
                        <p style="font-size: 0.8rem; color: #4B5563; margin: 0;">${e.description || e.details || ''}</p>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.error("Failed to load timeline:", err);
        container.innerHTML = `<div style="text-align: center; color: #EF4444; padding: 24px;">Failed to load activity timeline.</div>`;
    }
}
window.loadTeacherTimeline = loadTeacherTimeline;

function closeTeacherTimelineModal() {
    const modal = document.getElementById('teacher-timeline-modal');
    if (modal) modal.style.display = 'none';
}
window.closeTeacherTimelineModal = closeTeacherTimelineModal;




/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: System Health & Audit Logging Module
   ═══════════════════════════════════════════════════════════════ */
let _allAuditLogs = [];

async function loadSystemHealth() {
    try {
        const data = await apiRequest('/admin/system-health');
        if (!data) return;

        const cpu = Math.round(data.cpu_usage_pct || 0);
        const ram = Math.round(data.ram_usage_pct || 0);
        const disk = Math.round(data.disk_usage_pct || 0);

        const cpuEl = document.getElementById('health-cpu-val');
        const cpuBar = document.getElementById('health-cpu-bar');
        if (cpuEl) cpuEl.textContent = `${cpu}%`;
        if (cpuBar) cpuBar.style.width = `${cpu}%`;

        const ramEl = document.getElementById('health-ram-val');
        const ramBar = document.getElementById('health-ram-bar');
        if (ramEl) ramEl.textContent = `${ram}%`;
        if (ramBar) ramBar.style.width = `${ram}%`;

        const diskEl = document.getElementById('health-disk-val');
        const diskBar = document.getElementById('health-disk-bar');
        if (diskEl) diskEl.textContent = `${disk}%`;
        if (diskBar) diskBar.style.width = `${disk}%`;

        const dbSizeEl = document.getElementById('health-db-size');
        if (dbSizeEl) dbSizeEl.textContent = data.db_size_formatted || `${data.db_size_kb || 0} KB`;

        const activeTeach = document.getElementById('health-active-teachers');
        const activeStud = document.getElementById('health-active-students');
        if (activeTeach) activeTeach.textContent = data.online_teachers || 0;
        if (activeStud) activeStud.textContent = data.online_students || 0;
    } catch (e) {
        console.error("Failed to load system health:", e);
    }
}
window.loadSystemHealth = loadSystemHealth;

async function loadSystemAuditLogs() {
    const tbody = document.getElementById('audit-logs-tbody');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #9CA3AF; padding: 24px;">Loading audit logs...</td></tr>`;

    try {
        const response = await apiRequest('/admin/system-audit-logs');
        _allAuditLogs = (response && response.logs) ? response.logs : [];

        renderAuditLogsTable(_allAuditLogs);
    } catch (e) {
        console.error("Failed to load audit logs:", e);
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #EF4444; padding: 24px;">Failed to load audit logs.</td></tr>`;
    }
}
window.loadSystemAuditLogs = loadSystemAuditLogs;

function renderAuditLogsTable(logs) {
    const tbody = document.getElementById('audit-logs-tbody');
    if (!tbody) return;

    if (!logs || logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #9CA3AF; padding: 24px;">No security logs recorded.</td></tr>`;
        return;
    }

    tbody.innerHTML = logs.map(l => {
        return `
            <tr>
                <td style="font-size: 0.8rem; color: #6B7280;">${l.timestamp_str || l.timestamp}</td>
                <td><span style="font-size: 0.72rem; font-weight: 700; background: #EEF2FF; color: #4338CA; padding: 2px 8px; border-radius: 4px;">${l.action}</span></td>
                <td style="font-weight: 600; font-size: 0.85rem; color: #111827;">${l.user_name || l.user_id || 'System'}</td>
                <td style="font-size: 0.8rem; color: #4B5563;">${l.role || '-'}</td>
                <td style="font-size: 0.78rem; font-family: monospace; color: #6B7280;">${l.ip_address || '127.0.0.1'}</td>
                <td style="font-size: 0.8rem; color: #374151;">${l.details || '-'}</td>
            </tr>
        `;
    }).join('');
}

function filterAuditLogs() {
    const query = (document.getElementById('audit-log-search')?.value || '').toLowerCase().trim();
    if (!query) {
        renderAuditLogsTable(_allAuditLogs);
        return;
    }

    const filtered = _allAuditLogs.filter(l => {
        return (l.action || '').toLowerCase().includes(query) ||
               (l.user_name || '').toLowerCase().includes(query) ||
               (l.ip_address || '').toLowerCase().includes(query) ||
               (l.details || '').toLowerCase().includes(query);
    });

    renderAuditLogsTable(filtered);
}
window.filterAuditLogs = filterAuditLogs;

function downloadDatabaseBackup() {
    const token = getToken();
    const url = `${API_BASE}/admin/backup/download${token ? '?token=' + token : ''}`;
    window.open(url, '_blank');
}
window.downloadDatabaseBackup = downloadDatabaseBackup;


/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: Unified Global Search Module
   ═══════════════════════════════════════════════════════════════ */
let _searchDebounceTimer = null;

function setupGlobalSearch() {
    const searchInput = document.getElementById('global-search-input');
    const dropdown = document.getElementById('global-search-dropdown');
    if (!searchInput || !dropdown) return;

    // Shortcut Ctrl+K / Cmd+K
    window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
            e.preventDefault();
            searchInput.focus();
            searchInput.select();
        }
    });

    searchInput.addEventListener('input', (e) => {
        clearTimeout(_searchDebounceTimer);
        const query = e.target.value.trim();

        if (query.length < 2) {
            dropdown.style.display = 'none';
            dropdown.innerHTML = '';
            return;
        }

        _searchDebounceTimer = setTimeout(async () => {
            dropdown.style.display = 'block';
            dropdown.innerHTML = `<div style="padding: 16px; text-align: center; color: #9CA3AF; font-size: 0.85rem;">Searching directory...</div>`;

            try {
                const results = await apiRequest(`/admin/global-search?q=${encodeURIComponent(query)}`);
                renderGlobalSearchResults(results, dropdown);
            } catch (err) {
                console.error("Global search error:", err);
                dropdown.innerHTML = `<div style="padding: 16px; text-align: center; color: #EF4444; font-size: 0.85rem;">Search failed.</div>`;
            }
        }, 220);
    });

    // Close on click outside
    document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.style.display = 'none';
        }
    });
}
window.setupGlobalSearch = setupGlobalSearch;

function renderGlobalSearchResults(res, dropdown) {
    if (!res || (
        (!res.teachers || res.teachers.length === 0) &&
        (!res.students || res.students.length === 0) &&
        (!res.subjects || res.subjects.length === 0) &&
        (!res.events || res.events.length === 0) &&
        (!res.shortage || res.shortage.length === 0)
    )) {
        dropdown.innerHTML = `<div style="padding: 16px; text-align: center; color: #9CA3AF; font-size: 0.85rem;">No matching records found.</div>`;
        return;
    }

    let html = '';

    if (res.teachers && res.teachers.length > 0) {
        html += `<div class="global-search-group-title">👩‍🏫 Teachers (${res.teachers.length})</div>`;
        res.teachers.forEach(t => {
            html += `
                <div class="global-search-item" onclick="selectFacultyMemberAndNavigate(${t.id}); document.getElementById('global-search-dropdown').style.display='none';">
                    <div>
                        <strong style="font-size: 0.88rem; color: #111827;">${t.name}</strong>
                        <div style="font-size: 0.72rem; color: #6B7280;">Code: ${t.employee_id || t.id} • ${t.email || ''}</div>
                    </div>
                    <span style="font-size: 0.75rem; color: #6366F1; font-weight: 600;">View Profile &rarr;</span>
                </div>
            `;
        });
    }

    if (res.students && res.students.length > 0) {
        html += `<div class="global-search-group-title">🎓 Students (${res.students.length})</div>`;
        res.students.forEach(s => {
            html += `
                <div class="global-search-item" onclick="showSection('students'); document.getElementById('global-search-dropdown').style.display='none';">
                    <div>
                        <strong style="font-size: 0.88rem; color: #111827;">${s.name}</strong>
                        <div style="font-size: 0.72rem; color: #6B7280;">USN: ${s.usn} • Sem ${s.semester}</div>
                    </div>
                    <span style="font-size: 0.75rem; color: #6366F1; font-weight: 600;">View Student &rarr;</span>
                </div>
            `;
        });
    }

    if (res.events && res.events.length > 0) {
        html += `<div class="global-search-group-title">📅 Academic Events (${res.events.length})</div>`;
        res.events.forEach(e => {
            html += `
                <div class="global-search-item" onclick="openEventDetailModal(${e.id}); document.getElementById('global-search-dropdown').style.display='none';">
                    <div>
                        <strong style="font-size: 0.88rem; color: #111827;">${e.title}</strong>
                        <div style="font-size: 0.72rem; color: #6B7280;">${e.category} • ${e.start_date ? e.start_date.substring(0, 10) : ''}</div>
                    </div>
                    <span style="font-size: 0.75rem; color: #6366F1; font-weight: 600;">View Event &rarr;</span>
                </div>
            `;
        });
    }

    if (res.subjects && res.subjects.length > 0) {
        html += `<div class="global-search-group-title">📚 Subjects (${res.subjects.length})</div>`;
        res.subjects.forEach(s => {
            html += `
                <div class="global-search-item" onclick="showSection('subjects'); document.getElementById('global-search-dropdown').style.display='none';">
                    <div>
                        <strong style="font-size: 0.88rem; color: #111827;">${s.name}</strong>
                        <div style="font-size: 0.72rem; color: #6B7280;">${s.type} • Sem ${s.semester}</div>
                    </div>
                    <span style="font-size: 0.75rem; color: #6366F1; font-weight: 600;">Manage Subject &rarr;</span>
                </div>
            `;
        });
    }

    dropdown.innerHTML = html;
}


/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: Backup Management & Disaster Recovery
   ═══════════════════════════════════════════════════════════════ */

async function loadBackupSchedule() {
    try {
        const res = await apiRequest('/admin/backup/schedule');
        if (res && res.success && res.config) {
            const cfg = res.config;
            const freqEl = document.getElementById('sched-freq-select');
            const timeEl = document.getElementById('sched-time-input');
            const retEl = document.getElementById('sched-retention-input');
            const enEl = document.getElementById('sched-enabled-checkbox');
            const statText = document.getElementById('backup-schedule-status-text');

            if (freqEl) freqEl.value = cfg.frequency || 'daily';
            if (timeEl) timeEl.value = cfg.time_of_day || '02:00';
            if (retEl) retEl.value = cfg.retention_days || 30;
            if (enEl) enEl.checked = !!cfg.auto_backup_enabled;

            if (statText) {
                if (cfg.auto_backup_enabled) {
                    statText.textContent = `${(cfg.frequency || 'daily').toUpperCase()} at ${cfg.time_of_day || '02:00'}`;
                    statText.style.color = '#10B981';
                } else {
                    statText.textContent = 'Disabled';
                    statText.style.color = '#EF4444';
                }
            }
        }
    } catch (err) {
        console.error("Failed to load backup schedule:", err);
    }
}
window.loadBackupSchedule = loadBackupSchedule;

function openBackupScheduleModal() {
    const modal = document.getElementById('backup-schedule-modal');
    if (modal) modal.style.display = 'flex';
    loadBackupSchedule();
}
window.openBackupScheduleModal = openBackupScheduleModal;

function closeBackupScheduleModal() {
    const modal = document.getElementById('backup-schedule-modal');
    if (modal) modal.style.display = 'none';
}
window.closeBackupScheduleModal = closeBackupScheduleModal;

async function saveBackupSchedule(e) {
    if (e) e.preventDefault();
    const frequency = document.getElementById('sched-freq-select')?.value || 'daily';
    const time_of_day = document.getElementById('sched-time-input')?.value || '02:00';
    const retention_days = parseInt(document.getElementById('sched-retention-input')?.value || '30', 10);
    const auto_backup_enabled = !!document.getElementById('sched-enabled-checkbox')?.checked;

    try {
        const res = await apiRequest('/admin/backup/schedule', 'POST', {
            frequency,
            time_of_day,
            retention_days,
            auto_backup_enabled
        });
        if (res && res.success) {
            showToast("Backup schedule updated successfully!", "success");
            closeBackupScheduleModal();
            loadBackupSchedule();
        } else {
            showToast(res.message || "Failed to update schedule.", "error");
        }
    } catch (err) {
        showToast("Error updating schedule: " + err.message, "error");
    }
}
window.saveBackupSchedule = saveBackupSchedule;

function openDatabaseRestoreModal() {
    const modal = document.getElementById('database-restore-modal');
    if (modal) modal.style.display = 'flex';
}
window.openDatabaseRestoreModal = openDatabaseRestoreModal;

function closeDatabaseRestoreModal() {
    const modal = document.getElementById('database-restore-modal');
    if (modal) modal.style.display = 'none';
}
window.closeDatabaseRestoreModal = closeDatabaseRestoreModal;

async function submitDatabaseRestore(e) {
    if (e) e.preventDefault();
    const fileInput = document.getElementById('restore-file-input');
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
        showToast("Please choose a valid SQLite .db file.", "error");
        return;
    }

    const file = fileInput.files[0];
    if (!confirm(`Are you sure you want to restore "${file.name}"? A safety backup will be created before applying changes.`)) {
        return;
    }

    const formData = new FormData();
    formData.append('backup_file', file);

    const token = getToken();
    try {
        showToast("Restoring database & verifying schema integrity...", "info");
        const resp = await fetch(`${API_BASE}/admin/backup/restore`, {
            method: 'POST',
            headers: {
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: formData
        });

        const data = await resp.json();
        if (resp.ok && data.success) {
            showToast("Database restored successfully! Reloading...", "success");
            closeDatabaseRestoreModal();
            setTimeout(() => {
                window.location.reload();
            }, 1200);
        } else {
            showToast(data.message || "Restore failed.", "error");
        }
    } catch (err) {
        showToast("Restore failed: " + err.message, "error");
    }
}
window.submitDatabaseRestore = submitDatabaseRestore;

async function loadBackupHistory() {
    const modal = document.getElementById('backup-history-modal');
    if (modal) modal.style.display = 'flex';

    const tbody = document.getElementById('backup-history-tbody');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #9CA3AF; padding: 20px;">Fetching server backups...</td></tr>`;

    try {
        const res = await apiRequest('/admin/backup/history');
        const backups = (res && res.backups) ? res.backups : [];

        if (backups.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #9CA3AF; padding: 20px;">No previous snapshots recorded.</td></tr>`;
            return;
        }

        tbody.innerHTML = backups.map(b => {
            return `
                <tr>
                    <td style="font-family: monospace; font-size: 0.8rem; font-weight: 600; color: #111827;">${b.filename}</td>
                    <td style="font-size: 0.8rem; color: #4B5563;">${b.size_kb} KB</td>
                    <td><span style="font-size: 0.72rem; font-weight: 700; background: #FEF3C7; color: #92400E; padding: 2px 8px; border-radius: 4px;">${b.type || 'Snapshot'}</span></td>
                    <td style="font-size: 0.8rem; color: #6B7280;">${b.created_at ? b.created_at.substring(0, 19) : '-'}</td>
                    <td>
                        <button class="btn btn-outline" onclick="downloadDatabaseBackup()" style="font-size: 0.75rem; padding: 3px 8px;">Download</button>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        console.error("Failed to load backup history:", err);
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #EF4444; padding: 20px;">Error loading backups.</td></tr>`;
    }
}
window.loadBackupHistory = loadBackupHistory;

function closeBackupHistoryModal() {
    const modal = document.getElementById('backup-history-modal');
    if (modal) modal.style.display = 'none';
}
window.closeBackupHistoryModal = closeBackupHistoryModal;


/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: Granular Role Permissions
   ═══════════════════════════════════════════════════════════════ */

async function openRolePermissionsModal() {
    const modal = document.getElementById('role-permissions-modal');
    if (modal) modal.style.display = 'flex';

    try {
        const res = await apiRequest('/admin/role-permissions');
        if (res && res.success && res.permissions) {
            const teach = res.permissions.teacher || {};
            const stud = res.permissions.student || {};

            const tSub = document.getElementById('perm-teacher-submit-att');
            const tCal = document.getElementById('perm-teacher-create-cal');
            const tCorr = document.getElementById('perm-teacher-review-corr');
            const tExp = document.getElementById('perm-teacher-export-rep');

            if (tSub && teach.submit_attendance !== undefined) tSub.checked = !!teach.submit_attendance;
            if (tCal && teach.create_events !== undefined) tCal.checked = !!teach.create_events;
            if (tCorr && teach.review_corrections !== undefined) tCorr.checked = !!teach.review_corrections;
            if (tExp && teach.export_reports !== undefined) tExp.checked = !!teach.export_reports;

            const sCorr = document.getElementById('perm-student-req-corr');
            const sDown = document.getElementById('perm-student-download-att');
            const sWarn = document.getElementById('perm-student-view-warn');

            if (sCorr && stud.request_corrections !== undefined) sCorr.checked = !!stud.request_corrections;
            if (sDown && stud.download_attachments !== undefined) sDown.checked = !!stud.download_attachments;
            if (sWarn && stud.view_shortage_warnings !== undefined) sWarn.checked = !!stud.view_shortage_warnings;
        }
    } catch (err) {
        console.error("Failed to load permissions:", err);
    }
}
window.openRolePermissionsModal = openRolePermissionsModal;

function closeRolePermissionsModal() {
    const modal = document.getElementById('role-permissions-modal');
    if (modal) modal.style.display = 'none';
}
window.closeRolePermissionsModal = closeRolePermissionsModal;

async function saveRolePermissions() {
    const permissions = {
        teacher: {
            submit_attendance: !!document.getElementById('perm-teacher-submit-att')?.checked,
            create_events: !!document.getElementById('perm-teacher-create-cal')?.checked,
            review_corrections: !!document.getElementById('perm-teacher-review-corr')?.checked,
            export_reports: !!document.getElementById('perm-teacher-export-rep')?.checked
        },
        student: {
            request_corrections: !!document.getElementById('perm-student-req-corr')?.checked,
            download_attachments: !!document.getElementById('perm-student-download-att')?.checked,
            view_shortage_warnings: !!document.getElementById('perm-student-view-warn')?.checked
        },
        admin: {
            full_system_access: true,
            manage_backups: true,
            view_audit_logs: true
        }
    };

    try {
        const res = await apiRequest('/admin/role-permissions', 'POST', { permissions });
        if (res && res.success) {
            showToast("Role permissions matrix saved successfully!", "success");
            closeRolePermissionsModal();
        } else {
            showToast(res.message || "Failed to save permissions.", "error");
        }
    } catch (err) {
        showToast("Error saving permissions: " + err.message, "error");
    }
}
window.saveRolePermissions = saveRolePermissions;


/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: System Error Logs
   ═══════════════════════════════════════════════════════════════ */

async function loadSystemErrorLogs() {
    const modal = document.getElementById('error-logs-modal');
    if (modal) modal.style.display = 'flex';

    const tbody = document.getElementById('error-logs-tbody');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #9CA3AF; padding: 20px;">Inspecting system telemetry...</td></tr>`;

    try {
        const res = await apiRequest('/admin/error-logs');
        const errors = (res && res.error_logs) ? res.error_logs : [];

        if (errors.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #10B981; padding: 20px; font-weight: 600;">✅ System healthy — 0 anomaly reports recorded.</td></tr>`;
            return;
        }

        tbody.innerHTML = errors.map(e => {
            return `
                <tr>
                    <td style="font-size: 0.8rem; color: #6B7280;">${e.timestamp_str || e.timestamp}</td>
                    <td><span style="font-size: 0.72rem; font-weight: 700; background: #FEE2E2; color: #DC2626; padding: 2px 8px; border-radius: 4px;">${e.action}</span></td>
                    <td style="font-weight: 600; font-size: 0.85rem; color: #111827;">${e.user_name || 'Anonymous'}</td>
                    <td style="font-size: 0.78rem; font-family: monospace; color: #6B7280;">${e.ip_address || '127.0.0.1'}</td>
                    <td style="font-size: 0.8rem; color: #DC2626;">${e.details || '-'}</td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        console.error("Failed to load error logs:", err);
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #EF4444; padding: 20px;">Error loading telemetry logs.</td></tr>`;
    }
}
window.loadSystemErrorLogs = loadSystemErrorLogs;

function closeErrorLogsModal() {
    const modal = document.getElementById('error-logs-modal');
    if (modal) modal.style.display = 'none';
}
window.closeErrorLogsModal = closeErrorLogsModal;


/* ═══════════════════════════════════════════════════════════════
   ENTERPRISE ERP: Universal Export Utilities (CSV / Print)
   ═══════════════════════════════════════════════════════════════ */

function exportTableToCSV(tableId, filename) {
    const table = document.getElementById(tableId);
    if (!table) {
        showToast("Table not found for export.", "error");
        return;
    }

    let csv = [];
    const rows = table.querySelectorAll('tr');

    for (let i = 0; i < rows.length; i++) {
        let row = [];
        const cols = rows[i].querySelectorAll('td, th');
        for (let j = 0; j < cols.length; j++) {
            // Clean inner text
            let text = cols[j].innerText.replace(/"/g, '""').trim();
            row.push(`"${text}"`);
        }
        if (row.length > 0) csv.push(row.join(','));
    }

    if (csv.length === 0) {
        showToast("No data to export.", "info");
        return;
    }

    const csvFile = new Blob([csv.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const downloadLink = document.createElement('a');
    downloadLink.download = `${filename || 'Export'}_${new Date().toISOString().substring(0, 10)}.csv`;
    downloadLink.href = window.URL.createObjectURL(csvFile);
    downloadLink.style.display = 'none';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    showToast("CSV export downloaded successfully!", "success");
}
window.exportTableToCSV = exportTableToCSV;

function exportFacultyPerformanceReport() {
    if (!_allFacultyMetrics || _allFacultyMetrics.length === 0) {
        showToast("No faculty metrics available to export.", "info");
        return;
    }

    let headers = ["Teacher Name", "Employee Code", "Total Assigned", "Conducted Classes", "Missed Classes", "Submission Rate (%)", "Avg Student Attendance (%)", "Compliance Tier"];
    let csvRows = [headers.join(',')];

    _allFacultyMetrics.forEach(m => {
        let row = [
            `"${m.name || ''}"`,
            `"${m.employee_id || m.id || ''}"`,
            m.total_assigned_classes || 0,
            m.total_conducted_classes || 0,
            m.total_missed_classes || 0,
            `${m.submission_rate || 0}%`,
            `${m.avg_student_attendance || 0}%`,
            `"${m.performance_tier || 'Fair'}"`
        ];
        csvRows.push(row.join(','));
    });

    const csvFile = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const downloadLink = document.createElement('a');
    downloadLink.download = `Faculty_Compliance_Report_${new Date().toISOString().substring(0, 10)}.csv`;
    downloadLink.href = window.URL.createObjectURL(csvFile);
    downloadLink.style.display = 'none';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    showToast("Faculty performance report exported as CSV!", "success");
}
window.exportFacultyPerformanceReport = exportFacultyPerformanceReport;



/* ═══════════════════════════════════════════════════════════════
   TEACHER PERFORMANCE: Dynamic Total Sessions & Semester Breakdown
   ═══════════════════════════════════════════════════════════════ */

let _facultyPerformanceList = [];

/** Load and render Teacher Performance widget and faculty section */
async function loadAdminTeacherPerformance() {
    const overviewContainer = document.getElementById('admin-teacher-performance');
    const sectionContainer = document.getElementById('faculty-section-cards-grid');
    const countBadge = document.getElementById('overview-teacher-count-badge');
    const kpiTotal = document.getElementById('kpi-faculty-total');
    const kpiConducted = document.getElementById('kpi-faculty-conducted-classes');

    if (overviewContainer) {
        overviewContainer.innerHTML = `
            <div style="text-align: center; padding: 24px; color: #64748B; font-size: 0.85rem;">
                <div style="display: inline-block; width: 24px; height: 24px; border: 2px solid #E2E8F0; border-top-color: #4F46E5; border-radius: 50%; animation: spin 1s linear infinite; margin-bottom: 8px;"></div>
                <div>Loading teacher data...</div>
            </div>
        `;
    }

    if (sectionContainer) {
        sectionContainer.innerHTML = `
            <div style="text-align: center; color: #64748B; padding: 40px; grid-column: 1 / -1;">
                <div style="display: inline-block; width: 32px; height: 32px; border: 3px solid #E2E8F0; border-top-color: #4F46E5; border-radius: 50%; animation: spin 1s linear infinite; margin-bottom: 12px;"></div>
                <p style="margin: 0; font-size: 0.9rem; font-weight: 500;">Calculating teacher attendance sessions...</p>
            </div>
        `;
    }

    try {
        const res = await apiRequest('/admin/teachers/simple-performance');
        if (res && res.success) {
            _facultyPerformanceList = res.teachers || [];

            if (countBadge) {
                countBadge.textContent = `${_facultyPerformanceList.length} Teachers`;
            }
            if (kpiTotal) {
                kpiTotal.textContent = res.total_teachers || _facultyPerformanceList.length;
            }
            if (kpiConducted) {
                kpiConducted.textContent = res.total_classes_conducted !== undefined ? res.total_classes_conducted : (res.total_sessions_conducted || 0);
            }

            renderTeacherPerformanceList(_facultyPerformanceList);
        } else {
            const errHtml = `<div style="text-align: center; color: #EF4444; padding: 20px; font-size: 0.85rem;">${res.message || 'Failed to load teachers'}</div>`;
            if (overviewContainer) overviewContainer.innerHTML = errHtml;
            if (sectionContainer) sectionContainer.innerHTML = errHtml;
        }
    } catch (err) {
        console.error("Error loading teacher performance:", err);
        const errHtml = `<div style="text-align: center; color: #EF4444; padding: 20px; font-size: 0.85rem;">Failed to load teachers: ${err.message}</div>`;
        if (overviewContainer) overviewContainer.innerHTML = errHtml;
        if (sectionContainer) sectionContainer.innerHTML = errHtml;
    }
}
window.loadAdminTeacherPerformance = loadAdminTeacherPerformance;
window.loadFacultyAnalyticsSection = loadAdminTeacherPerformance;

/** Helper function to render 8 semester badges inside an inline drawer */
function renderTeacherSemesterDrawerContent(teacherId, breakdown, stats) {
    const gridEl = document.getElementById(`teacher-sem-grid-${teacherId}`);
    if (!gridEl) return;

    let html = '';
    for (let sem = 1; sem <= 8; sem++) {
        const semKey = `Semester ${sem}`;
        let count = 0;
        if (breakdown && breakdown[semKey] !== undefined) {
            count = breakdown[semKey];
        } else if (breakdown && breakdown[sem] !== undefined) {
            count = breakdown[sem];
        } else if (stats && Array.isArray(stats)) {
            const statItem = stats.find(s => s.semester === sem);
            count = statItem ? (statItem.total_classes !== undefined ? statItem.total_classes : (statItem.sessions || 0)) : 0;
        }

        const isHighlight = count > 0;
        html += `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; background: ${isHighlight ? '#EEF2FF' : '#F8FAFC'}; border: 1px solid ${isHighlight ? '#A5B4FC' : '#E2E8F0'}; border-radius: 6px; font-size: 0.76rem; transition: all 0.15s ease;">
                <span style="font-weight: 600; color: ${isHighlight ? '#1E1B4B' : '#475569'};">Semester ${sem} :</span>
                <span style="font-weight: 700; color: ${isHighlight ? '#4338CA' : '#64748B'};">${count} Classes</span>
            </div>
        `;
    }
    gridEl.innerHTML = html;
}
window.renderTeacherSemesterDrawerContent = renderTeacherSemesterDrawerContent;

/** Toggle inline accordion drawer to show/hide semester breakdown directly on teacher card */
async function toggleTeacherSemesterBreakdown(teacherId, teacherName, teacherDept, teacherEmpId) {
    const drawer = document.getElementById(`teacher-drawer-${teacherId}`);
    const arrow = document.getElementById(`teacher-arrow-${teacherId}`);
    const wrapper = document.getElementById(`teacher-wrapper-${teacherId}`);

    if (!drawer) {
        openTeacherSemesterBreakdownModal(teacherId, teacherName, teacherDept, teacherEmpId);
        return;
    }

    const isOpen = drawer.style.display !== 'none';

    // Close all other open drawers
    document.querySelectorAll('.teacher-sem-drawer').forEach(d => {
        d.style.display = 'none';
    });
    document.querySelectorAll('[id^="teacher-arrow-"]').forEach(a => {
        a.style.transform = 'rotate(0deg)';
    });
    document.querySelectorAll('.teacher-perf-card-wrapper').forEach(w => {
        w.style.borderColor = '#E2E8F0';
        w.style.boxShadow = '0 1px 2px rgba(0,0,0,0.03)';
        const header = w.querySelector('.teacher-perf-header');
        if (header) header.style.background = '#FAFAFA';
    });

    if (!isOpen) {
        // Open this drawer
        drawer.style.display = 'block';
        if (arrow) arrow.style.transform = 'rotate(180deg)';
        if (wrapper) {
            wrapper.style.borderColor = '#6366F1';
            wrapper.style.boxShadow = '0 4px 14px rgba(99, 102, 241, 0.12)';
            const header = wrapper.querySelector('.teacher-perf-header');
            if (header) header.style.background = '#EEF2FF';
        }

        // Check if cached teacher object has breakdown
        const teacherData = (_facultyPerformanceList || []).find(t => (t.id === teacherId || t.teacher_id === teacherId));
        if (teacherData && (teacherData.semester_breakdown || teacherData.semester_statistics)) {
            renderTeacherSemesterDrawerContent(teacherId, teacherData.semester_breakdown, teacherData.semester_statistics);
        } else {
            const gridEl = document.getElementById(`teacher-sem-grid-${teacherId}`);
            if (gridEl) gridEl.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; color: #64748B; padding: 8px; font-size: 0.75rem;">Loading semester classes...</div>';
            try {
                const res = await apiRequest(`/admin/teachers/${teacherId}/semester-statistics`);
                if (res && res.success) {
                    renderTeacherSemesterDrawerContent(teacherId, res.semester_breakdown, res.semester_statistics);
                }
            } catch (err) {
                console.error("Error fetching semester stats:", err);
            }
        }
    }
}
window.toggleTeacherSemesterBreakdown = toggleTeacherSemesterBreakdown;

/** Render teacher performance list in both Overview widget and Section grid */
function renderTeacherPerformanceList(teachers) {
    const overviewContainer = document.getElementById('admin-teacher-performance');
    const sectionContainer = document.getElementById('faculty-section-cards-grid');

    if (overviewContainer) {
        if (!teachers || teachers.length === 0) {
            overviewContainer.innerHTML = `<div style="text-align: center; color: #94A3B8; padding: 30px 10px; font-size: 0.85rem;">No teachers available.</div>`;
        } else {
            overviewContainer.innerHTML = teachers.map(t => {
                const total = t.total_sessions !== undefined ? t.total_sessions : (t.total_classes || 0);
                const teacherId = t.id || t.teacher_id;
                const teacherName = (t.name || t.teacher_name || 'Teacher');
                const nameSafe = teacherName.replace(/'/g, "\\'");
                const dept = t.department || t.subject || 'CSE(ICB)';
                const deptSafe = dept.replace(/'/g, "\\'");
                const empId = t.employee_id || `EMP${teacherId ? String(teacherId).padStart(3, '0') : '001'}`;
                const empIdSafe = empId.replace(/'/g, "\\'");

                return `
                    <div class="teacher-perf-card-wrapper" id="teacher-wrapper-${teacherId}" style="flex-shrink: 0; width: 100%; box-sizing: border-box; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                        <!-- Teacher Card Header (Clickable to Toggle Semester Breakdown) -->
                        <div class="teacher-perf-header" onclick="toggleTeacherSemesterBreakdown(${teacherId}, '${nameSafe}', '${deptSafe}', '${empIdSafe}')" style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: #FAFAFA; cursor: pointer; user-select: none; transition: background 0.15s ease; min-height: 54px; box-sizing: border-box;" onmouseover="this.style.background='#EEF2FF'" onmouseout="if (!document.getElementById('teacher-drawer-${teacherId}') || document.getElementById('teacher-drawer-${teacherId}').style.display === 'none') { this.style.background='#FAFAFA'; }">
                            <div style="display: flex; align-items: center; gap: 12px; overflow: hidden;">
                                <div style="width: 36px; height: 36px; border-radius: 8px; background: #EEF2FF; color: #4F46E5; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid #C7D2FE;">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                </div>
                                <div style="overflow: hidden;">
                                    <div style="font-weight: 700; font-size: 0.88rem; color: #0F172A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">
                                        ${teacherName}
                                    </div>
                                    <div style="font-size: 0.72rem; color: #64748B; display: flex; align-items: center; gap: 6px; white-space: nowrap; margin-top: 3px;">
                                        <span style="background: #E0E7FF; color: #3730A3; padding: 1px 6px; border-radius: 4px; font-weight: 600; font-size: 0.7rem;">${dept}</span>
                                        <span style="color: #475569; font-weight: 500;">ID: ${empId}</span>
                                    </div>
                                </div>
                            </div>
                            <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                                <span style="display: inline-block; font-size: 0.76rem; font-weight: 700; color: #4338CA; background: #EEF2FF; padding: 3px 9px; border-radius: 6px; border: 1px solid #C7D2FE; white-space: nowrap;">
                                    ${total} Classes
                                </span>
                                <svg id="teacher-arrow-${teacherId}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748B" stroke-width="2.5" style="transition: transform 0.25s ease; flex-shrink: 0;"><polyline points="6 9 12 15 18 9"/></svg>
                            </div>
                        </div>

                        <!-- Expandable Semester-wise Classes Breakdown -->
                        <div id="teacher-drawer-${teacherId}" class="teacher-sem-drawer" style="display: none; padding: 12px 14px; background: #FFFFFF; border-top: 1px solid #E2E8F0;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                                <div style="font-size: 0.74rem; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.04em; display: flex; align-items: center; gap: 6px;">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4F46E5" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                                    <span>Classes Taken by Semester</span>
                                </div>
                                <button type="button" onclick="openTeacherSemesterBreakdownModal(${teacherId}, '${nameSafe}', '${deptSafe}', '${empIdSafe}', this); event.stopPropagation();" style="background: none; border: none; color: #4F46E5; font-size: 0.74rem; font-weight: 600; cursor: pointer; padding: 2px 4px; display: inline-flex; align-items: center; gap: 3px;" title="Open in popup window">
                                    <span>Popup Modal</span>
                                    <span>↗</span>
                                </button>
                            </div>

                            <!-- 8 Semesters Grid (Semester 1 to Semester 8) -->
                            <div id="teacher-sem-grid-${teacherId}" style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 10px;">
                                <div style="grid-column: 1 / -1; text-align: center; color: #64748B; padding: 8px; font-size: 0.75rem;">Loading semester classes...</div>
                            </div>

                            <!-- Total summary banner -->
                            <div style="display: flex; justify-content: space-between; align-items: center; background: #EEF2FF; border: 1px solid #C7D2FE; border-radius: 6px; padding: 8px 12px; font-size: 0.8rem;">
                                <span style="font-weight: 700; color: #312E81;">Total Classes Conducted:</span>
                                <span style="font-weight: 800; color: #4338CA;">${total} Classes</span>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }

    if (sectionContainer) {
        if (!teachers || teachers.length === 0) {
            sectionContainer.innerHTML = `<div style="text-align: center; color: #94A3B8; padding: 40px; grid-column: 1 / -1;">No faculty members found.</div>`;
        } else {
            sectionContainer.innerHTML = teachers.map(t => {
                const total = t.total_sessions !== undefined ? t.total_sessions : (t.total_classes || 0);
                const teacherId = t.id || t.teacher_id;
                const teacherName = (t.name || t.teacher_name || 'Teacher');
                const nameSafe = teacherName.replace(/'/g, "\\'");
                const dept = t.department || t.subject || 'CSE(ICB)';
                const deptSafe = dept.replace(/'/g, "\\'");
                const empId = t.employee_id || `EMP${teacherId ? String(teacherId).padStart(3, '0') : '001'}`;
                const empIdSafe = empId.replace(/'/g, "\\'");

                return `
                    <div class="glass-card teacher-perf-card" data-teacher-id="${teacherId}" onclick="openTeacherSemesterBreakdownModal(${teacherId}, '${nameSafe}', '${deptSafe}', '${empIdSafe}', this)" style="padding: 18px 20px; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; cursor: pointer; transition: all 0.2s ease; display: flex; flex-direction: column; justify-content: space-between; gap: 14px;" onmouseover="this.style.borderColor='#818CF8'; this.style.transform='translateY(-2px)';" onmouseout="this.style.borderColor='#E2E8F0'; this.style.transform='translateY(0)';">
                        <div style="display: flex; align-items: center; gap: 14px;">
                            <div style="width: 44px; height: 44px; border-radius: 10px; background: #EEF2FF; color: #4F46E5; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid #C7D2FE;">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                            </div>
                            <div style="overflow: hidden;">
                                <h4 style="margin: 0; font-size: 0.96rem; font-weight: 700; color: #111827; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${teacherName}</h4>
                                <div style="font-size: 0.75rem; color: #64748B; margin-top: 2px;">
                                    <span style="font-weight: 600; color: #4F46E5;">${dept}</span> • <span>ID: ${empId}</span>
                                </div>
                            </div>
                        </div>

                        <div style="display: flex; align-items: center; justify-content: space-between; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 14px;">
                            <span style="font-size: 0.8rem; font-weight: 600; color: #475569;">Total Attendance Sessions</span>
                            <span style="font-size: 1.05rem; font-weight: 800; color: #4F46E5;">${total}</span>
                        </div>

                        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.78rem; color: #6366F1; font-weight: 600;">
                            <span>View 8 Semesters Breakdown</span>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }
}
window.renderTeacherPerformanceList = renderTeacherPerformanceList;

/** Search / filter teachers by Name, Employee ID, or Department */
function filterSimpleTeacherPerformance() {
    const input = document.getElementById('overview-teacher-search') || document.getElementById('faculty-section-search-input');
    if (!input) return;
    const query = input.value.toLowerCase().trim();

    if (!query) {
        renderTeacherPerformanceList(_facultyPerformanceList);
        return;
    }

    const filtered = _facultyPerformanceList.filter(t => {
        const name = (t.name || t.teacher_name || '').toLowerCase();
        const empId = (t.employee_id || '').toLowerCase();
        const dept = (t.department || t.subject || '').toLowerCase();
        const email = (t.email || '').toLowerCase();
        return name.includes(query) || empId.includes(query) || dept.includes(query) || email.includes(query);
    });

    renderTeacherPerformanceList(filtered);
}
window.filterSimpleTeacherPerformance = filterSimpleTeacherPerformance;
window.filterFacultySectionCards = filterSimpleTeacherPerformance;
window.filterOverviewTeachers = filterSimpleTeacherPerformance;

/** Open exact 8-semester breakdown modal for a teacher with active highlight */
async function openTeacherSemesterBreakdownModal(teacherId, teacherName, teacherDept, teacherEmpId, cardElement) {
    // 1. Highlight selected teacher card
    document.querySelectorAll('.teacher-perf-card, .teacher-perf-card-wrapper').forEach(card => {
        card.classList.remove('selected-teacher-card');
        card.style.borderColor = '#E5E7EB';
    });

    const targetCard = cardElement || document.querySelector(`.teacher-perf-card[data-teacher-id="${teacherId}"]`) || document.getElementById(`teacher-wrapper-${teacherId}`);
    if (targetCard) {
        targetCard.classList.add('selected-teacher-card');
        targetCard.style.borderColor = '#4F46E5';
    }

    // 2. Populate Teacher Details in Modal Header & Card
    const modal = document.getElementById('teacher-semester-details-modal');
    const nameEl = document.getElementById('sem-detail-teacher-name');
    const deptEl = document.getElementById('sem-detail-teacher-dept');
    const empIdEl = document.getElementById('sem-detail-teacher-empid');
    const cardNameEl = document.getElementById('sem-detail-card-name');
    const cardDeptEl = document.getElementById('sem-detail-card-dept');
    const cardEmpIdEl = document.getElementById('sem-detail-card-empid');
    const listEl = document.getElementById('sem-detail-breakdown-list');
    const totalEl = document.getElementById('sem-detail-total-classes');

    const formattedName = teacherName || 'Teacher';
    const formattedDept = teacherDept || 'CSE(ICB)';
    const formattedEmpId = teacherEmpId || `EMP${teacherId ? String(teacherId).padStart(3, '0') : '001'}`;

    if (nameEl) nameEl.textContent = formattedName;
    if (deptEl) deptEl.textContent = formattedDept;
    if (empIdEl) empIdEl.textContent = formattedEmpId;
    if (cardNameEl) cardNameEl.textContent = formattedName;
    if (cardDeptEl) cardDeptEl.textContent = formattedDept;
    if (cardEmpIdEl) cardEmpIdEl.textContent = formattedEmpId;

    if (totalEl) totalEl.textContent = '...';

    // 3. Show loading indicator
    if (listEl) {
        listEl.innerHTML = `
            <div style="text-align: center; padding: 28px 20px; color: #64748B;">
                <div style="display: inline-block; width: 28px; height: 28px; border: 3px solid #E2E8F0; border-top-color: #4F46E5; border-radius: 50%; animation: spin 1s linear infinite; margin-bottom: 10px;"></div>
                <div style="font-size: 0.88rem; font-weight: 500;">Loading semester statistics...</div>
            </div>
        `;
    }

    if (modal) {
        modal.style.display = 'flex';
        modal.style.zIndex = '99999';
    }

    // 4. Check if cached teacher object has breakdown
    const teacherData = (_facultyPerformanceList || []).find(t => (t.id === teacherId || t.teacher_id === teacherId));
    if (teacherData && teacherData.semester_breakdown) {
        renderModalSemesterList(teacherData.semester_breakdown, teacherData.semester_statistics, teacherData.total_sessions || teacherData.total_classes);
    } else {
        // Fetch dynamic semester breakdown
        try {
            const res = await apiRequest(`/admin/teachers/${teacherId}/semester-statistics`);
            if (res && res.success) {
                const breakdown = res.semester_breakdown || {};
                const stats = res.semester_statistics || res.statistics || [];
                const total = res.total_classes !== undefined ? res.total_classes : (res.total_sessions || 0);
                renderModalSemesterList(breakdown, stats, total);
            } else {
                if (listEl) listEl.innerHTML = `<div style="text-align: center; color: #EF4444; padding: 18px; font-size: 0.85rem;">${res.message || 'Failed to load semester statistics'}</div>`;
            }
        } catch (err) {
            console.error("Breakdown error:", err);
            if (listEl) listEl.innerHTML = `<div style="text-align: center; color: #EF4444; padding: 18px; font-size: 0.85rem;">Error loading statistics: ${err.message}</div>`;
        }
    }
}
window.openTeacherSemesterBreakdownModal = openTeacherSemesterBreakdownModal;

function renderModalSemesterList(breakdown, stats, total) {
    const listEl = document.getElementById('sem-detail-breakdown-list');
    const totalEl = document.getElementById('sem-detail-total-classes');

    if (totalEl) totalEl.textContent = `${total || 0} Classes`;

    if (listEl) {
        let html = '';
        for (let sem = 1; sem <= 8; sem++) {
            const semKey = `Semester ${sem}`;
            let count = 0;
            if (breakdown && breakdown[semKey] !== undefined) {
                count = breakdown[semKey];
            } else if (breakdown && breakdown[sem] !== undefined) {
                count = breakdown[sem];
            } else if (stats && Array.isArray(stats)) {
                const statItem = stats.find(s => s.semester === sem);
                count = statItem ? (statItem.total_classes !== undefined ? statItem.total_classes : (statItem.sessions || 0)) : 0;
            }

            const isHighlight = count > 0;
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; background: ${isHighlight ? '#EEF2FF' : '#F9FAFB'}; border: 1px solid ${isHighlight ? '#C7D2FE' : '#E5E7EB'}; border-radius: 8px; transition: all 0.15s ease;">
                    <span style="font-size: 0.9rem; font-weight: 600; color: ${isHighlight ? '#1E1B4B' : '#374151'};">Semester ${sem} :</span>
                    <span style="font-size: 0.9rem; font-weight: 700; color: ${isHighlight ? '#4338CA' : '#6B7280'};">${count} Classes</span>
                </div>
            `;
        }
        listEl.innerHTML = html;
    }
}
window.renderModalSemesterList = renderModalSemesterList;

function closeTeacherSemesterModal() {
    const modal = document.getElementById('teacher-semester-details-modal');
    if (modal) modal.style.display = 'none';

    // Clear card selection
    document.querySelectorAll('.teacher-perf-card, .teacher-perf-card-wrapper').forEach(card => {
        card.classList.remove('selected-teacher-card');
        card.style.borderColor = '#E5E7EB';
    });
}
window.closeTeacherSemesterModal = closeTeacherSemesterModal;


