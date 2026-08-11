// notifications.js
// Unified Real-Time Notification System for Student, Teacher, and Admin Dashboards

let _currentStudentNotifTab = 'attendance';
let _currentTeacherNotifTab = 'proofs';
let _currentAdminNotifTab = 'alerts';

let _allStudentNotifications = [];
let _allTeacherNotifications = [];
let _allAdminNotifications = [];

let _studentNotifPollTimer = null;
let _teacherNotifPollTimer = null;
let _adminNotifPollTimer = null;

let _socket = null;
let _isNotificationsEnabled = true;

// Retrieve current logged in user details
function _getStudentUser() {
    if (typeof getUser === 'function') {
        const u = getUser();
        if (u) return u;
    }
    if (typeof getCurrentUser === 'function') {
        const u = getCurrentUser();
        if (u) return u;
    }
    try {
        const u = localStorage.getItem('currentUser');
        return u ? JSON.parse(u) : null;
    } catch (e) {
        return null;
    }
}

// User-specific localStorage key
function getNotificationsEnabledKey() {
    const user = _getStudentUser();
    return user && (user.id || user.student_id) ? `notif_global_enabled_${user.id || user.student_id}` : 'notif_global_enabled_default';
}

function isNotificationsGloballyEnabled() {
    const key = getNotificationsEnabledKey();
    const val = localStorage.getItem(key);
    if (val !== null) {
        return val === 'true';
    }
    return _isNotificationsEnabled;
}

// ── Global Toggle State & UI Management ──

function syncNotificationToggleUI(enabled) {
    _isNotificationsEnabled = Boolean(enabled);

    // 1. Sync all toggle checkboxes on page
    const toggles = document.querySelectorAll('#global-notif-toggle, .global-notif-toggle');
    toggles.forEach(t => {
        t.checked = _isNotificationsEnabled;
    });

    if (!_isNotificationsEnabled) {
        // Stop background polling
        stopNotificationPolling();

        // Hide all count badges (bell and tab counts)
        const studentBadge = document.getElementById('notif-badge');
        if (studentBadge) studentBadge.style.display = 'none';

        const teacherBadge = document.getElementById('teacher-notif-badge');
        if (teacherBadge) teacherBadge.style.display = 'none';

        const adminBadge = document.getElementById('admin-notif-badge');
        if (adminBadge) adminBadge.style.display = 'none';

        // Hide all student tab sub-badges
        ['attendance', 'proofs', 'corrections', 'alerts'].forEach(cat => {
            const tabBadge = document.getElementById(`tab-badge-${cat}`);
            if (tabBadge) tabBadge.style.display = 'none';
        });

        // Hide all teacher tab sub-badges
        ['proofs', 'corrections', 'alerts'].forEach(cat => {
            const tabBadge = document.getElementById(`teacher-tab-badge-${cat}`);
            if (tabBadge) tabBadge.style.display = 'none';
        });

        // Hide teacher status/legacy badges
        ['badge-proof', 'badge-correction', 'badge-shortage'].forEach(id => {
            const b = document.getElementById(id);
            if (b) b.style.display = 'none';
        });

        // Hide student shortage warning banner
        const alertBannerEl = document.getElementById('student-shortage-alert-banner');
        if (alertBannerEl) {
            alertBannerEl.innerHTML = '';
        }

        // Header counts show OFF
        const studentHeaderCount = document.getElementById('notif-header-count');
        if (studentHeaderCount) studentHeaderCount.textContent = 'Notifications (OFF)';

        // RENDER the list from cache - "Existing notifications remain visible" but no badges/new fetching.
        const user = _getStudentUser();
        if (user) {
            if (user.role === 'student') {
                renderStudentNotificationList();
            } else if (user.role === 'teacher') {
                renderTeacherNotificationList();
            } else if (user.role === 'admin') {
                renderAdminNotificationList();
            }
        }
    } else {
        // Enabled: Load fresh notifications and restart polling/socket
        const user = _getStudentUser();
        if (user) {
            if (user.role === 'student') {
                loadNotifications(user.student_id || user.id);
            } else if (user.role === 'teacher') {
                loadTeacherNotifications(true);
            } else if (user.role === 'admin') {
                loadAdminNotifications(true);
            }
        }
    }
}

async function toggleNotificationsGlobal(enabled, event) {
    if (event) {
        event.stopPropagation();
    }
    _isNotificationsEnabled = Boolean(enabled);
    const key = getNotificationsEnabledKey();
    localStorage.setItem(key, String(_isNotificationsEnabled));

    // Instant local UI sync
    syncNotificationToggleUI(_isNotificationsEnabled);

    // Show toast feedback if available
    if (typeof showToast === 'function') {
        showToast(_isNotificationsEnabled ? 'Notifications enabled' : 'Notifications disabled', _isNotificationsEnabled ? 'info' : 'warning');
    }

    // Persist preference toggle to database
    try {
        if (typeof apiRequest === 'function') {
            await apiRequest('/notifications/toggle', 'PATCH', { enabled: _isNotificationsEnabled });
        }
    } catch (err) {
        console.warn("[Notifications] Failed syncing global toggle with backend:", err);
    }
}

async function fetchServerNotificationPreferences() {
    try {
        if (typeof apiRequest !== 'function') return;
        const user = _getStudentUser();
        if (!user) return;

        const res = await apiRequest('/notifications/preferences', 'GET');
        if (res && res.ok && res.preferences) {
            const serverEnabled = Boolean(res.preferences.enabled !== undefined ? res.preferences.enabled : res.preferences.notifications_enabled);
            _isNotificationsEnabled = serverEnabled;
            const key = getNotificationsEnabledKey();
            localStorage.setItem(key, String(_isNotificationsEnabled));
            syncNotificationToggleUI(_isNotificationsEnabled);
        }
    } catch (e) {
        console.warn("[Notifications] Could not fetch server preferences, using cached state:", e);
    }
}

// Sync settings cross-tabs instantly
window.addEventListener('storage', (e) => {
    const key = getNotificationsEnabledKey();
    if (e.key === key) {
        const newVal = e.newValue === 'true';
        syncNotificationToggleUI(newVal);
    }
});

// ── WebSocket Real-Time Connection ──

function initSocketIO() {
    const user = _getStudentUser();
    if (!user || !user.id) return;

    if (typeof io !== 'undefined') {
        try {
            _socket = io({
                query: { user_id: user.id }
            });
            _socket.on('connect', () => {
                console.log("[WebSocket] Connected successfully for user:", user.id);
            });
            _socket.on('notification', (notif) => {
                // If OFF, discard live incoming alerts / badges / popups
                if (!isNotificationsGloballyEnabled()) {
                    console.log("[WebSocket] Incoming notification discarded because notifications are OFF.");
                    return;
                }

                console.log("[WebSocket] Prepending real-time notification:", notif);

                // Add to role cache with desc order sort
                if (user.role === 'student') {
                    insertOrUpdateNotifCache(_allStudentNotifications, notif);
                    updateNotifBadgeCount();
                    renderStudentNotificationList();
                } else if (user.role === 'teacher') {
                    insertOrUpdateNotifCache(_allTeacherNotifications, notif);
                    updateTeacherBadgeCount();
                    renderTeacherNotificationList();
                } else if (user.role === 'admin') {
                    insertOrUpdateNotifCache(_allAdminNotifications, notif);
                    updateAdminBadgeCount();
                    renderAdminNotificationList();
                }
            });
        } catch (e) {
            console.error("[WebSocket Error] Failed to initialize socket connection:", e);
        }
    }
}

function insertOrUpdateNotifCache(cacheArray, notif) {
    if (!notif || !notif.id) return;
    const existingIdx = cacheArray.findIndex(n => n.id === notif.id);
    if (existingIdx !== -1) {
        cacheArray[existingIdx] = notif;
    } else {
        cacheArray.unshift(notif); // new alerts go to the top
    }
}

// ── Dropdown Show/Hide Handlers ──

function toggleNotifDropdown(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const dropdown = document.getElementById('notif-dropdown');
    if (!dropdown) return;

    const isVisible = dropdown.style.display !== 'none' && dropdown.style.display !== '';
    if (!isVisible) {
        dropdown.style.display = 'block';
        _currentStudentNotifTab = 'attendance';

        // Reset active tab button styles
        dropdown.querySelectorAll('.notif-tab').forEach(t => {
            const tabKey = (t.getAttribute('data-tab') || t.dataset.tab || '').toLowerCase();
            if (tabKey === 'attendance') {
                t.classList.add('active');
                t.style.fontWeight = '600';
                t.style.color = '#4F46E5';
                t.style.borderBottom = '2px solid #4F46E5';
            } else {
                t.classList.remove('active');
                t.style.fontWeight = '500';
                t.style.color = '#64748B';
                t.style.borderBottom = '2px solid transparent';
            }
        });

        if (isNotificationsGloballyEnabled()) {
            const user = _getStudentUser();
            loadNotifications(user ? (user.student_id || user.id) : null);
        } else {
            syncNotificationToggleUI(false);
        }
    } else {
        dropdown.style.display = 'none';
    }
}

function toggleTeacherNotifications(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const dropdown = document.getElementById('teacher-notif-dropdown');
    if (!dropdown) return;

    const isVisible = dropdown.style.display !== 'none' && dropdown.style.display !== '';
    if (!isVisible) {
        dropdown.style.display = 'block';
        _currentTeacherNotifTab = 'proofs';

        dropdown.querySelectorAll('.notif-tab').forEach(t => {
            const tabKey = (t.getAttribute('data-tab') || t.dataset.tab || '').toLowerCase();
            if (tabKey === 'proofs') {
                t.classList.add('active');
                t.style.fontWeight = '600';
                t.style.color = '#4F46E5';
                t.style.borderBottom = '2px solid #4F46E5';
            } else {
                t.classList.remove('active');
                t.style.fontWeight = '500';
                t.style.color = '#64748B';
                t.style.borderBottom = '2px solid transparent';
            }
        });

        if (isNotificationsGloballyEnabled()) {
            loadTeacherNotifications(true);
        } else {
            syncNotificationToggleUI(false);
        }
    } else {
        dropdown.style.display = 'none';
    }
}

function toggleAdminNotifications(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (!dropdown) return;

    const isVisible = dropdown.style.display !== 'none' && dropdown.style.display !== '';
    if (!isVisible) {
        dropdown.style.display = 'block';
        _currentAdminNotifTab = 'alerts';

        if (isNotificationsGloballyEnabled()) {
            loadAdminNotifications(true);
        } else {
            syncNotificationToggleUI(false);
        }
    } else {
        dropdown.style.display = 'none';
    }
}

// Click outside closes all dropdowns
document.addEventListener('click', (e) => {
    const studentWrap = document.getElementById('notif-bell-wrap');
    const studentDropdown = document.getElementById('notif-dropdown');
    if (studentDropdown && studentDropdown.style.display === 'block') {
        if (studentWrap && !studentWrap.contains(e.target)) {
            studentDropdown.style.display = 'none';
        }
    }

    const teacherWrap = document.getElementById('teacher-notif-wrap');
    const teacherDropdown = document.getElementById('teacher-notif-dropdown');
    if (teacherDropdown && teacherDropdown.style.display === 'block') {
        if (teacherWrap && !teacherWrap.contains(e.target)) {
            teacherDropdown.style.display = 'none';
        }
    }

    const adminWrap = document.getElementById('admin-notif-wrap');
    const adminDropdown = document.getElementById('admin-notif-dropdown');
    if (adminDropdown && adminDropdown.style.display === 'block') {
        if (adminWrap && !adminWrap.contains(e.target)) {
            adminDropdown.style.display = 'none';
        }
    }
});

// ── Helpers ──

function formatRelativeTime(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    const now = new Date();
    const diffSec = Math.floor((now - date) / 1000);

    if (diffSec < 45) return 'just now';
    if (diffSec < 90) return '1 min ago';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} mins ago`;
    if (diffSec < 7200) return '1 hour ago';
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hours ago`;
    if (diffSec < 172800) return 'yesterday';
    return `${Math.floor(diffSec / 86400)} days ago`;
}

// ── Category Normalizer ──

function getNotificationCategory(n) {
    if (!n) return 'attendance';
    const cat = (n.category || '').toLowerCase().trim();
    const type = (n.type || '').toUpperCase().trim();
    const title = (n.title || '').toLowerCase();
    const msg = (n.message || '').toLowerCase();

    // 1. Explicit Category matching from backend
    if (cat === 'attendance') return 'attendance';
    if (cat === 'proofs' || cat === 'proof') return 'proofs';
    if (cat === 'corrections' || cat === 'correction') return 'corrections';
    if (cat === 'alerts' || cat === 'alert') return 'alerts';

    // 2. Proofs (Proof submissions, approvals, rejections)
    if (type.includes('PROOF') || title.includes('proof') || msg.includes('proof')) {
        return 'proofs';
    }

    // 3. Corrections (Correction requests, approvals, rejections)
    if (cat.includes('dispute') || type.includes('CORRECTION') || type.includes('DISPUTE') ||
        title.includes('correction') || title.includes('dispute') || msg.includes('correction') || msg.includes('dispute')) {
        return 'corrections';
    }

    // 4. Alerts (Attendance shortage warnings, system broadcasts, announcements)
    if (cat === 'system' || cat === 'announcements' ||
        type.includes('SHORTAGE') || type.includes('BROADCAST') || type.includes('ALERT') || type.includes('SYSTEM') || type.includes('WARNING') ||
        title.includes('shortage') || title.includes('announcement') || title.includes('alert') || title.includes('warning') ||
        msg.includes('shortage') || msg.includes('announcement') || msg.includes('alert') || msg.includes('warning')) {
        return 'alerts';
    }

    // 5. Attendance (Absence notifications)
    return 'attendance';
}

// ── Tab Switching Handlers ──

function switchNotifTab(tabName, tabBtn, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    _currentStudentNotifTab = (tabName || 'attendance').toLowerCase();

    const tabs = document.querySelectorAll('#notif-dropdown .notif-tab');
    tabs.forEach(t => {
        const tabKey = (t.getAttribute('data-tab') || t.dataset.tab || '').toLowerCase();
        if (tabKey === _currentStudentNotifTab) {
            t.classList.add('active');
            t.style.fontWeight = '600';
            t.style.color = '#4F46E5';
            t.style.borderBottom = '2px solid #4F46E5';
        } else {
            t.classList.remove('active');
            t.style.fontWeight = '500';
            t.style.color = '#64748B';
            t.style.borderBottom = '2px solid transparent';
        }
    });

    renderStudentNotificationList();
}

function switchTeacherNotifTab(tabName, tabBtn, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    _currentTeacherNotifTab = (tabName || 'proofs').toLowerCase();

    const tabs = document.querySelectorAll('#teacher-notif-dropdown .notif-tab');
    tabs.forEach(t => {
        const tabKey = (t.getAttribute('data-tab') || t.dataset.tab || '').toLowerCase();
        if (tabKey === _currentTeacherNotifTab) {
            t.classList.add('active');
            t.style.fontWeight = '600';
            t.style.color = '#4F46E5';
            t.style.borderBottom = '2px solid #4F46E5';
        } else {
            t.classList.remove('active');
            t.style.fontWeight = '500';
            t.style.color = '#64748B';
            t.style.borderBottom = '2px solid transparent';
        }
    });

    renderTeacherNotificationList();
}

function switchAdminNotifTab(tabName, tabBtn, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    _currentAdminNotifTab = (tabName || 'alerts').toLowerCase();

    const tabs = document.querySelectorAll('#admin-notif-dropdown .notif-tab');
    tabs.forEach(t => {
        const tabKey = (t.getAttribute('data-tab') || t.dataset.tab || '').toLowerCase();
        if (tabKey === _currentAdminNotifTab) {
            t.classList.add('active');
            t.style.fontWeight = '600';
            t.style.color = '#4F46E5';
            t.style.borderBottom = '2px solid #4F46E5';
        } else {
            t.classList.remove('active');
            t.style.fontWeight = '500';
            t.style.color = '#64748B';
            t.style.borderBottom = '2px solid transparent';
        }
    });

    renderAdminNotificationList();
}

// ── Mark All Read Logic ──

async function markAllNotificationsRead(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    try {
        await apiRequest('/notifications/read-all', 'POST', {});
    } catch (e) {
        console.warn("Backend read-all request failed:", e);
    }

    // Mark locally instantly
    _allStudentNotifications.forEach(n => {
        n.is_read = true;
        n.status = 'READ';
    });
    updateNotifBadgeCount();
    renderStudentNotificationList();

    if (typeof showToast === 'function') {
        showToast('All notifications marked as read', 'success');
    }
}

async function markAllNotifsRead(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    try {
        await apiRequest('/notifications/read-all', 'POST');
    } catch (e) {
        console.warn("Backend read-all request failed:", e);
    }

    _allTeacherNotifications.forEach(n => {
        n.is_read = true;
        n.status = 'READ';
    });
    updateTeacherBadgeCount();
    renderTeacherNotificationList();

    if (typeof showToast === 'function') {
        showToast('All notifications marked as read', 'success');
    }
}

async function markAllAdminNotifsRead(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    try {
        await apiRequest('/notifications/read-all', 'POST');
    } catch (e) {
        console.warn("Backend read-all request failed:", e);
    }

    _allAdminNotifications.forEach(n => {
        n.is_read = true;
        n.status = 'READ';
    });
    updateAdminBadgeCount();
    renderAdminNotificationList();

    if (typeof showToast === 'function') {
        showToast('All notifications marked as read', 'success');
    }
}

// ── Badge & Count Management ──

function updateNotifBadgeCount() {
    // Suppress badges completely if Toggle is OFF
    if (!isNotificationsGloballyEnabled()) {
        const bellBadge = document.getElementById('notif-badge');
        if (bellBadge) bellBadge.style.display = 'none';
        ['attendance', 'proofs', 'corrections', 'alerts'].forEach(cat => {
            const tabBadge = document.getElementById(`tab-badge-${cat}`);
            if (tabBadge) tabBadge.style.display = 'none';
        });
        return;
    }

    const counts = { attendance: 0, proofs: 0, corrections: 0, alerts: 0, total: 0 };
    _allStudentNotifications.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const isDismissed = n.status === 'DISMISSED' || n.status === 'DELETED' || n.action_status === 'COMPLETED';
        if (!isDismissed && !isRead) {
            const cat = getNotificationCategory(n);
            if (counts[cat] !== undefined) counts[cat]++;
            counts.total++;
        }
    });

    const bellBadge = document.getElementById('notif-badge');
    if (bellBadge) {
        if (counts.total > 0) {
            bellBadge.style.display = 'flex';
            bellBadge.textContent = counts.total > 99 ? '99+' : counts.total;
        } else {
            bellBadge.style.display = 'none';
        }
    }

    const headerCount = document.getElementById('notif-header-count');
    if (headerCount) {
        headerCount.textContent = `Notifications (${counts.total})`;
    }

    ['attendance', 'proofs', 'corrections', 'alerts'].forEach(cat => {
        const tabBadge = document.getElementById(`tab-badge-${cat}`);
        if (tabBadge) {
            const c = counts[cat] || 0;
            if (c > 0) {
                tabBadge.style.display = 'inline-flex';
                tabBadge.textContent = c > 99 ? '99+' : c;
            } else {
                tabBadge.style.display = 'none';
            }
        }
    });
}

function updateTeacherBadgeCount() {
    if (!isNotificationsGloballyEnabled()) {
        const bellBadge = document.getElementById('teacher-notif-badge');
        if (bellBadge) bellBadge.style.display = 'none';
        ['proofs', 'corrections', 'alerts'].forEach(cat => {
            const tabBadge = document.getElementById(`teacher-tab-badge-${cat}`);
            if (tabBadge) tabBadge.style.display = 'none';
        });
        return;
    }

    const counts = { proofs: 0, corrections: 0, alerts: 0, total: 0 };
    _allTeacherNotifications.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const isDismissed = n.status === 'DISMISSED' || n.status === 'DELETED' || n.action_status === 'COMPLETED';
        if (!isDismissed && !isRead) {
            const cat = getNotificationCategory(n);
            if (counts[cat] !== undefined) counts[cat]++;
            counts.total++;
        }
    });

    const bellBadge = document.getElementById('teacher-notif-badge');
    if (bellBadge) {
        if (counts.total > 0) {
            bellBadge.style.display = 'flex';
            bellBadge.textContent = counts.total > 99 ? '99+' : counts.total;
        } else {
            bellBadge.style.display = 'none';
        }
    }

    const headerCount = document.querySelector('#teacher-notif-dropdown #notif-header-count');
    if (headerCount) {
        headerCount.textContent = `Notifications (${counts.total})`;
    }

    ['proofs', 'corrections', 'alerts'].forEach(cat => {
        const tabBadge = document.getElementById(`teacher-tab-badge-${cat}`);
        if (tabBadge) {
            const c = counts[cat] || 0;
            if (c > 0) {
                tabBadge.style.display = 'inline-flex';
                tabBadge.textContent = c > 99 ? '99+' : c;
            } else {
                tabBadge.style.display = 'none';
            }
        }
    });
}

function updateAdminBadgeCount() {
    if (!isNotificationsGloballyEnabled()) {
        const bellBadge = document.getElementById('admin-notif-badge');
        if (bellBadge) bellBadge.style.display = 'none';
        const tabBadge = document.getElementById('tab-badge-alerts');
        if (tabBadge) tabBadge.style.display = 'none';
        return;
    }

    const counts = { alerts: 0, total: 0 };
    _allAdminNotifications.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const isDismissed = n.status === 'DISMISSED' || n.status === 'DELETED' || n.action_status === 'COMPLETED';
        if (!isDismissed && !isRead) {
            counts.alerts++;
            counts.total++;
        }
    });

    const bellBadge = document.getElementById('admin-notif-badge');
    if (bellBadge) {
        if (counts.total > 0) {
            bellBadge.style.display = 'flex';
            bellBadge.textContent = counts.total > 99 ? '99+' : counts.total;
        } else {
            bellBadge.style.display = 'none';
        }
    }

    const headerCount = document.querySelector('#admin-notif-dropdown #notif-header-count');
    if (headerCount) {
        headerCount.textContent = `Notifications (${counts.total})`;
    }

    const tabBadge = document.getElementById('admin-notif-dropdown') ? document.getElementById('admin-notif-dropdown').querySelector('#tab-badge-alerts') : null;
    if (tabBadge) {
        if (counts.alerts > 0) {
            tabBadge.style.display = 'inline-flex';
            tabBadge.textContent = counts.alerts > 99 ? '99+' : counts.alerts;
        } else {
            tabBadge.style.display = 'none';
        }
    }
}

// ── Rendering Lists ──

function renderStudentNotificationList() {
    const list = document.getElementById('notif-list');
    if (!list) return;

    list.innerHTML = '';
    const currentTab = (_currentStudentNotifTab || 'attendance').toLowerCase();

    // Filter by active tab (exclude dismissed/completed/deleted)
    const items = _allStudentNotifications.filter(n => {
        if (n.status === 'DELETED' || n.status === 'DISMISSED' || n.action_status === 'COMPLETED') return false;
        const itemCat = getNotificationCategory(n);
        return itemCat === currentTab;
    });

    if (items.length === 0) {
        list.innerHTML = `<div class="notif-empty" style="padding: 28px; text-align: center; color: #94A3B8; font-size: 0.875rem;">No notifications available.</div>`;
        return;
    }

    // Sort: unread first, then newest first
    const sorted = [...items].sort((a, b) => {
        const isReadA = Boolean(a.is_read || a.status === 'READ');
        const isReadB = Boolean(b.is_read || b.status === 'READ');
        if (isReadA !== isReadB) return isReadA ? 1 : -1;
        return new Date(b.created_at || b.date) - new Date(a.created_at || a.date);
    });

    sorted.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const type = (n.type || '').toUpperCase();
        const cat = getNotificationCategory(n);

        let icon = '🔔';
        let color = '#4F46E5';
        let bgIcon = '#EEF2FF';

        if (cat === 'attendance') {
            icon = '🔴';
            color = '#DC2626';
            bgIcon = '#FEF2F2';
        } else if (cat === 'proofs') {
            if (type.includes('APPROVED')) {
                icon = '✅'; color = '#16A34A'; bgIcon = '#F0FDF4';
            } else if (type.includes('REJECTED')) {
                icon = '❌'; color = '#DC2626'; bgIcon = '#FEF2F2';
            } else {
                icon = '📤'; color = '#2563EB'; bgIcon = '#EFF6FF';
            }
        } else if (cat === 'alerts') {
            icon = '📢';
            color = '#3B82F6';
            bgIcon = '#EFF6FF';
        } else if (cat === 'corrections') {
            if (type.includes('APPROVED')) {
                icon = '✅'; color = '#16A34A'; bgIcon = '#F0FDF4';
            } else if (type.includes('REJECTED')) {
                icon = '❌'; color = '#DC2626'; bgIcon = '#FEF2F2';
            } else {
                icon = '📝'; color = '#6366F1'; bgIcon = '#EEF2FF';
            }
        }

        const relativeTime = formatRelativeTime(n.created_at || n.date);
        const itemBg = !isRead ? '#F8FAFC' : '#FFFFFF';
        const titleColor = !isRead ? '#0F172A' : '#64748B';

        const item = document.createElement('div');
        item.className = `notif-item ${!isRead ? 'unread' : 'read'}`;
        item.dataset.notificationId = n.id || '';
        if (n.attendance_id) item.dataset.attendanceId = n.attendance_id;
        if (n.proof_request_id) item.dataset.proofRequestId = n.proof_request_id;
        if (n.reference_id) item.dataset.referenceId = n.reference_id;

        item.style.cssText = `
            display: flex; align-items: flex-start; gap: 12px;
            padding: 12px 14px; margin-bottom: 6px; border-radius: 10px;
            background: ${itemBg}; border: 1px solid ${!isRead ? '#CBD5E1' : '#F1F5F9'};
            cursor: pointer; transition: all 0.15s ease; position: relative;
        `;

        const isAbsent = type.includes('ABSENT') || (n.title || '').toLowerCase().includes('absent');
        const isProofAppr = type === 'PROOF_APPROVED';
        const isCorrAppr = type === 'CORRECTION_APPROVED';

        let actionBtnHtml = '';
        if (n.action_url || isAbsent || isProofAppr || isCorrAppr) {
            const btnText = n.action_text || (isAbsent ? 'Upload Proof' : (isProofAppr || isCorrAppr ? 'View Attendance' : 'View'));
            actionBtnHtml = `<button class="notif-action-btn" onclick="handleNotifButtonClick(event, ${n.id}, 'student')" style="background:#6366F1; color:#FFFFFF; border:none; padding:4px 8px; font-size:0.725rem; font-weight:600; border-radius:4px; cursor:pointer;">${btnText}</button>`;
        }

        item.innerHTML = `
            <div style="width:36px; height:36px; border-radius:10px; background:${bgIcon}; display:flex; align-items:center; justify-content:center; flex-shrink:0; font-size:1.1rem; border:1px solid ${color}33;">
                ${icon}
            </div>
            <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:3px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:0.875rem; font-weight:600; color:${titleColor}; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                        ${n.title || 'Notification'}
                    </span>
                    <span style="font-size:0.7rem; color:#94A3B8; font-weight:500; white-space:nowrap; margin-left:6px;">
                        ${relativeTime}
                    </span>
                </div>
                <div style="font-size:0.8rem; color:#475569; line-height:1.4; word-wrap:break-word; white-space: pre-line;">
                    ${n.message || ''}
                </div>
                <div style="margin-top:6px; display:flex; align-items:center; gap:8px;">
                    ${actionBtnHtml}
                    ${!isRead ? `<button class="notif-read-btn" onclick="handleSingleMarkRead(event, ${n.id})" style="background:none; border:none; color:#10B981; font-size:0.725rem; font-weight:600; cursor:pointer; padding:4px;">Mark read</button>` : ''}
                </div>
            </div>
        `;

        item.addEventListener('click', async (e) => {
            if (e.target.closest('button')) return;
            await handleNotificationClick(e, n, 'student');
        });

        list.appendChild(item);
    });
}

function renderTeacherNotificationList() {
    const list = document.getElementById('teacher-notif-list');
    if (!list) return;

    list.innerHTML = '';
    const currentTab = (_currentTeacherNotifTab || 'proofs').toLowerCase();

    const items = _allTeacherNotifications.filter(n => {
        if (n.status === 'DELETED' || n.status === 'DISMISSED' || n.action_status === 'COMPLETED') return false;
        const itemCat = getNotificationCategory(n);
        return itemCat === currentTab;
    });

    if (items.length === 0) {
        list.innerHTML = `<div class="notif-empty" style="padding: 28px; text-align: center; color: #94A3B8; font-size: 0.875rem;">No notifications available.</div>`;
        return;
    }

    const sorted = [...items].sort((a, b) => {
        const isReadA = Boolean(a.is_read || a.status === 'READ');
        const isReadB = Boolean(b.is_read || b.status === 'READ');
        if (isReadA !== isReadB) return isReadA ? 1 : -1;
        return new Date(b.created_at || b.date) - new Date(a.created_at || a.date);
    });

    sorted.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const bgClass = !isRead ? 'unread-notif' : 'read-notif';
        const itemBg = !isRead ? '#F8FAFC' : '#FFFFFF';

        const item = document.createElement("div");
        item.className = `notification-item ${bgClass}`;
        item.dataset.notificationId = n.id || '';
        if (n.attendance_id) item.dataset.attendanceId = n.attendance_id;
        if (n.proof_request_id) item.dataset.proofRequestId = n.proof_request_id;
        if (n.reference_id) item.dataset.referenceId = n.reference_id;

        item.style.cssText = `
            padding: 12px; border-bottom: 1px solid #F1F5F9; transition: all 0.2s ease;
            background: ${itemBg}; display:flex; gap:10px; cursor:pointer;
        `;

        const type = (n.type || '').toUpperCase();
        let icon = '🔔';
        if (type.includes('PROOF')) icon = '📄';
        else if (type.includes('CORRECTION')) icon = '📝';
        else if (type.includes('SHORTAGE') || type.includes('ALERT')) icon = '⚠️';

        item.innerHTML = `
            <div style="width:32px; height:32px; border-radius:50%; background:#EEF2FF; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                ${icon}
            </div>
            <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                    <span style="font-size:0.825rem; font-weight:700; color:${!isRead ? '#0F172A' : '#64748B'};">${n.title}</span>
                    <span style="font-size:0.7rem; color:#94A3B8;">${formatRelativeTime(n.created_at || n.date)}</span>
                </div>
                <div style="font-size:0.775rem; color:#475569; white-space: pre-line;">${n.message}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                    ${n.action_url ? `<button onclick="handleNotifButtonClick(event, ${n.id}, 'teacher')" style="background:#6366F1; color:#FFFFFF; border:none; padding:4px 8px; font-size:0.7rem; font-weight:600; border-radius:4px; cursor:pointer;">Review</button>` : '<span></span>'}
                    <div style="display:flex; gap:8px;">
                        ${!isRead ? `<button onclick="handleTeacherSingleRead(event, ${n.id}, this)" style="background:none; border:none; color:#10B981; font-size:0.7rem; font-weight:600; cursor:pointer;">Mark Read</button>` : ''}
                    </div>
                </div>
            </div>
        `;

        item.addEventListener('click', async (e) => {
            if (e.target.closest('button')) return;
            await handleNotificationClick(e, n, 'teacher');
        });

        list.appendChild(item);
    });
}

function renderAdminNotificationList() {
    const list = document.getElementById('admin-notif-list');
    if (!list) return;

    list.innerHTML = '';
    const currentTab = (_currentAdminNotifTab || 'alerts').toLowerCase();

    const items = _allAdminNotifications.filter(n => {
        if (n.status === 'DELETED' || n.status === 'DISMISSED' || n.action_status === 'COMPLETED') return false;
        const itemCat = getNotificationCategory(n);
        return itemCat === currentTab;
    });

    if (items.length === 0) {
        list.innerHTML = `<div class="notif-empty" style="padding: 28px; text-align: center; color: #94A3B8; font-size: 0.875rem;">No notifications available.</div>`;
        return;
    }

    const sorted = [...items].sort((a, b) => {
        const isReadA = Boolean(a.is_read || a.status === 'READ');
        const isReadB = Boolean(b.is_read || b.status === 'READ');
        if (isReadA !== isReadB) return isReadA ? 1 : -1;
        return new Date(b.created_at || b.date) - new Date(a.created_at || a.date);
    });

    sorted.forEach(n => {
        const isRead = Boolean(n.is_read || n.status === 'READ');
        const bgClass = !isRead ? 'unread-notif' : 'read-notif';
        const itemBg = !isRead ? '#F8FAFC' : '#FFFFFF';

        const item = document.createElement("div");
        item.className = `notification-item ${bgClass}`;
        item.dataset.notificationId = n.id || '';
        if (n.attendance_id) item.dataset.attendanceId = n.attendance_id;
        if (n.proof_request_id) item.dataset.proofRequestId = n.proof_request_id;
        if (n.reference_id) item.dataset.referenceId = n.reference_id;

        item.style.cssText = `
            padding: 12px; border-bottom: 1px solid #F1F5F9; transition: all 0.2s ease;
            background: ${itemBg}; display:flex; gap:10px; cursor:pointer;
        `;

        item.innerHTML = `
            <div style="width:32px; height:32px; border-radius:50%; background:#FEF2F2; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                📢
            </div>
            <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                    <span style="font-size:0.825rem; font-weight:700; color:${!isRead ? '#0F172A' : '#64748B'};">${n.title}</span>
                    <span style="font-size:0.7rem; color:#94A3B8;">${formatRelativeTime(n.created_at || n.date)}</span>
                </div>
                <div style="font-size:0.775rem; color:#475569; white-space: pre-line;">${n.message}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                    <span></span>
                    <div style="display:flex; gap:8px;">
                        ${!isRead ? `<button onclick="handleAdminSingleRead(event, ${n.id}, this)" style="background:none; border:none; color:#10B981; font-size:0.7rem; font-weight:600; cursor:pointer;">Mark Read</button>` : ''}
                    </div>
                </div>
            </div>
        `;

        item.addEventListener('click', async (e) => {
            if (e.target.closest('button')) return;
            await handleNotificationClick(e, n, 'admin');
        });

        list.appendChild(item);
    });
}

// ── Custom Notification Actions & Helper Functions ──

function showGenericAlertModal(title, message, dateStr) {
    const existing = document.getElementById('notif-generic-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'notif-generic-modal';
    overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0, 0, 0, 0.6); z-index: 9999; display: flex;
        align-items: center; justify-content: center; backdrop-filter: blur(4px);
    `;

    const modal = document.createElement('div');
    modal.style.cssText = `
        background: #FFFFFF; border-radius: 12px; width: 90%; max-width: 500px;
        box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04);
        padding: 24px; display: flex; flex-direction: column; gap: 16px;
    `;

    const formattedDate = dateStr ? new Date(dateStr).toLocaleString(undefined, {
        weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit'
    }) : '';

    modal.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #E2E8F0; padding-bottom:12px;">
            <h3 style="margin:0; font-size:1.15rem; font-weight:700; color:#0F172A;">${title}</h3>
            <button onclick="document.getElementById('notif-generic-modal').remove()" style="background:none; border:none; font-size:1.5rem; color:#64748B; cursor:pointer; padding:0 4px; line-height:1;">&times;</button>
        </div>
        <div style="font-size:0.9rem; color:#475569; line-height:1.6; word-wrap:break-word; max-height:300px; overflow-y:auto; white-space:pre-line;">
            ${message}
        </div>
        ${formattedDate ? `<div style="font-size:0.75rem; color:#94A3B8; text-align:right;">${formattedDate}</div>` : ''}
        <div style="display:flex; justify-content:flex-end; margin-top:12px;">
            <button onclick="document.getElementById('notif-generic-modal').remove()" style="background:#6366F1; color:#FFFFFF; border:none; padding:8px 16px; font-size:0.875rem; font-weight:600; border-radius:6px; cursor:pointer;">Dismiss</button>
        </div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
    });
}
window.showGenericAlertModal = showGenericAlertModal;

async function openTeacherCorrectionReviewById(reqId, action = 'approve') {
    try {
        const req = await apiRequest(`/corrections/${reqId}`);
        if (req) {
            if (!window.allTeacherCorrectionRequests) window.allTeacherCorrectionRequests = [];
            const idx = window.allTeacherCorrectionRequests.findIndex(r => r.id === reqId);
            if (idx === -1) {
                window.allTeacherCorrectionRequests.push(req);
            } else {
                window.allTeacherCorrectionRequests[idx] = req;
            }
            if (typeof openTeacherCorrectionReview === 'function') {
                openTeacherCorrectionReview(reqId, action);
            } else {
                console.error("openTeacherCorrectionReview not found globally.");
            }
        }
    } catch (e) {
        alert('Failed to load correction request details: ' + e.message);
    }
}
window.openTeacherCorrectionReviewById = openTeacherCorrectionReviewById;

function handleStudentNotifClick(attendanceId, proofStatus) {
    if (typeof showSection === 'function') {
        showSection('records');
    }
    if (typeof toggleRecordsView === 'function') {
        if (proofStatus === 'approved') {
            toggleRecordsView('present');
        } else {
            toggleRecordsView('absent');
        }
    }
    setTimeout(() => {
        const row = document.querySelector(`tr[data-attendance-id="${attendanceId}"]`);
        if (row) {
            if (typeof scrollToElementAndHighlight === 'function') {
                scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
            } else {
                row.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            let blinkClass = 'blink-amber';
            if (proofStatus === 'approved') blinkClass = 'blink-green';
            else if (proofStatus === 'rejected') blinkClass = 'blink-red';
            row.classList.add(blinkClass);
            setTimeout(() => row.classList.remove(blinkClass), 3000);
        }
    }, 300);
}
window.handleStudentNotifClick = handleStudentNotifClick;

async function handleNotificationClick(event, n, role) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }

    const dropdown = document.getElementById('notif-dropdown') || document.getElementById('teacher-notif-dropdown') || document.getElementById('admin-notif-dropdown');
    if (dropdown) dropdown.style.display = 'none';

    const isRead = Boolean(n.is_read || n.status === 'READ');
    if (!isRead) {
        await markSingleReadRequest(n.id);
        n.is_read = true;
        n.status = 'READ';

        if (role === 'student') {
            const idx = _allStudentNotifications.findIndex(item => item.id === n.id);
            if (idx !== -1) _allStudentNotifications[idx] = n;
            updateNotifBadgeCount();
            renderStudentNotificationList();
        } else if (role === 'teacher') {
            const idx = _allTeacherNotifications.findIndex(item => item.id === n.id);
            if (idx !== -1) _allTeacherNotifications[idx] = n;
            updateTeacherBadgeCount();
            renderTeacherNotificationList();
        } else if (role === 'admin') {
            const idx = _allAdminNotifications.findIndex(item => item.id === n.id);
            if (idx !== -1) _allAdminNotifications[idx] = n;
            updateAdminBadgeCount();
            renderAdminNotificationList();
        }
    }

    const category = getNotificationCategory(n);
    const relatedId = n.related_id || n.reference_id || 1;

    if (role === 'student') {
        if (category === 'attendance') {
            handleStudentNotifClick(relatedId, n.type && n.type.includes('APPROVED') ? 'approved' : n.type && n.type.includes('REJECTED') ? 'rejected' : 'absent');
        } else if (category === 'proofs') {
            if (typeof openProofModalById === 'function') {
                openProofModalById(relatedId);
            }
        } else if (category === 'corrections') {
            handleStudentNotifClick(n.attendance_id || relatedId, n.type && n.type.includes('APPROVED') ? 'approved' : 'rejected');
        } else if (category === 'alerts') {
            if (n.action_url && n.action_url !== '#') {
                window.location.href = n.action_url;
            } else {
                showGenericAlertModal(n.title, n.message, n.created_at || n.date);
            }
        }
    } else if (role === 'teacher') {
        if (category === 'proofs') {
            if (typeof openProofModalById === 'function') {
                openProofModalById(relatedId);
            }
        } else if (category === 'corrections') {
            openTeacherCorrectionReviewById(relatedId, 'approve');
        } else if (category === 'alerts') {
            if (n.action_url && n.action_url !== '#') {
                window.location.href = n.action_url;
            } else {
                showGenericAlertModal(n.title, n.message, n.created_at || n.date);
            }
        }
    } else if (role === 'admin') {
        if (n.action_url && n.action_url !== '#') {
            window.location.href = n.action_url;
        } else {
            showGenericAlertModal(n.title, n.message, n.created_at || n.date);
        }
    }
}
window.handleNotificationClick = handleNotificationClick;

async function handleNotifButtonClick(event, notifId, role) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    let notifList = [];
    if (role === 'student') notifList = _allStudentNotifications;
    else if (role === 'teacher') notifList = _allTeacherNotifications;
    else if (role === 'admin') notifList = _allAdminNotifications;

    const n = notifList.find(item => item.id === notifId);
    if (n) {
        await handleNotificationClick(event, n, role);
    }
}
window.handleNotifButtonClick = handleNotifButtonClick;

// ── Mark Read Requests ──

async function markSingleReadRequest(notifId) {
    try {
        await apiRequest(`/notifications/${notifId}/read`, 'POST', {});
    } catch (err) {
        console.warn("Backend single read error:", err);
    }
}

async function handleSingleMarkRead(event, notifId) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    await markSingleReadRequest(notifId);
    const n = _allStudentNotifications.find(item => item.id === notifId);
    if (n) {
        n.is_read = true;
        n.status = 'READ';
    }
    updateNotifBadgeCount();
    renderStudentNotificationList();
}

async function handleTeacherSingleRead(event, notifId, btnEl) {
    if (event) event.stopPropagation();
    await markSingleReadRequest(notifId);
    const n = _allTeacherNotifications.find(item => item.id === notifId);
    if (n) {
        n.is_read = true;
        n.status = 'READ';
    }
    updateTeacherBadgeCount();
    renderTeacherNotificationList();
}

async function handleAdminSingleRead(event, notifId, btnEl) {
    if (event) event.stopPropagation();
    await markSingleReadRequest(notifId);
    const n = _allAdminNotifications.find(item => item.id === notifId);
    if (n) {
        n.is_read = true;
        n.status = 'READ';
    }
    updateAdminBadgeCount();
    renderAdminNotificationList();
}

// ── Load Notifications APIs ──

async function loadNotifications(studentId) {
    if (!isNotificationsGloballyEnabled()) {
        syncNotificationToggleUI(false);
        return;
    }

    try {
        const data = await apiRequest('/notifications?page=1&per_page=30');
        _allStudentNotifications = (data && data.notifications) ? data.notifications : [];

        // Shortage warnings banner logic
        const shortageAlerts = _allStudentNotifications.filter(n => n.type === 'ATTENDANCE_SHORTAGE' && n.status === 'ACTIVE');
        const alertBannerEl = document.getElementById('student-shortage-alert-banner');
        if (alertBannerEl) {
            if (shortageAlerts.length > 0 && isNotificationsGloballyEnabled()) {
                alertBannerEl.innerHTML = shortageAlerts.map(n => `
                    <div class="alert-banner" style="border-left:4px solid #F59E0B; background:#FFFBEB; padding:12px 16px; border-radius:10px; margin-bottom:1rem; display:flex; align-items:center; gap:10px; font-size:0.9rem; color:#92400E; font-weight:500; border:1px solid #FDE68A;">
                        <span style="font-size:1.2rem;">⚠️</span>
                        <span>${n.message}</span>
                    </div>
                `).join('');
            } else {
                alertBannerEl.innerHTML = '';
            }
        }

        updateNotifBadgeCount();
        renderStudentNotificationList();

        // Start fall-back polling timer
        startStudentNotifPolling(studentId);
    } catch (e) {
        console.error('Failed to load student notifications:', e);
    }
}

async function loadTeacherNotifications(force = false) {
    if (!isNotificationsGloballyEnabled()) {
        syncNotificationToggleUI(false);
        return;
    }

    try {
        const panel = document.getElementById('teacher-notif-dropdown');
        if (!force && panel && panel.style.display !== 'none' && panel.style.display !== '') {
            return;
        }

        const data = await apiRequest('/notifications?page=1&per_page=30');
        _allTeacherNotifications = (data && data.notifications) ? data.notifications : [];

        updateTeacherBadgeCount();
        renderTeacherNotificationList();

        startTeacherNotifPolling();
    } catch (e) {
        console.error('Failed to load teacher notifications:', e);
    }
}

async function loadAdminNotifications(force = false) {
    if (!isNotificationsGloballyEnabled()) {
        syncNotificationToggleUI(false);
        return;
    }

    try {
        const panel = document.getElementById('admin-notif-dropdown');
        if (!force && panel && panel.style.display !== 'none' && panel.style.display !== '') {
            return;
        }

        const data = await apiRequest('/notifications?page=1&per_page=30');
        _allAdminNotifications = (data && data.notifications) ? data.notifications : [];

        updateAdminBadgeCount();
        renderAdminNotificationList();

        startAdminNotifPolling();
    } catch (e) {
        console.error('Failed to load admin notifications:', e);
    }
}

// ── Unified Sync Polling ──

let _syncPollTimer = null;

function updateUnifiedBadges(total_unread) {
    const ids = ['student-notif-badge', 'teacher-notif-badge', 'admin-notif-badge'];
    ids.forEach(id => {
        const badge = document.getElementById(id);
        if (badge) {
            if (total_unread > 0) {
                badge.style.display = 'flex';
                badge.textContent = total_unread > 99 ? '99+' : total_unread;
            } else {
                badge.style.display = 'none';
            }
        }
    });
}

function startUnifiedSyncPolling() {
    if (_syncPollTimer) return;
    _syncPollTimer = setInterval(async () => {
        if (!isNotificationsGloballyEnabled()) {
            stopNotificationPolling();
            return;
        }
        if (!_socket || !_socket.connected) {
            try {
                const data = await apiRequest('/sync');
                if (!data) return;

                let unread = data.unread_count || 0;
                if (data.legacy_unread_count) unread += data.legacy_unread_count;

                updateUnifiedBadges(unread);

                if (data.role === 'student' && data.attendance_percentage !== undefined) {
                    const pctEl = document.getElementById('overall-attendance-percentage');
                    if (pctEl) {
                        pctEl.textContent = data.attendance_percentage.toFixed(1) + '%';
                    }
                    const shortageBadge = document.getElementById('attendance-shortage-badge');
                    if (shortageBadge) {
                        shortageBadge.style.display = data.has_shortage ? 'inline-block' : 'none';
                    }
                }
            } catch (e) {
                console.error('Unified sync API error', e);
            }
        }
    }, 10000);
}

function startStudentNotifPolling(studentId) { startUnifiedSyncPolling(); }
function startTeacherNotifPolling() { startUnifiedSyncPolling(); }
function startAdminNotifPolling() { startUnifiedSyncPolling(); }

function stopNotificationPolling() {
    if (_syncPollTimer) {
        clearInterval(_syncPollTimer);
        _syncPollTimer = null;
    }
}


// ── Auto Initialization ──

function initNotificationsModule() {
    const key = getNotificationsEnabledKey();
    const cached = localStorage.getItem(key);
    if (cached !== null) {
        _isNotificationsEnabled = (cached === 'true');
    }

    syncNotificationToggleUI(_isNotificationsEnabled);
    initSocketIO();

    if (_isNotificationsEnabled) {
        const user = _getStudentUser();
        if (user) {
            if (user.role === 'student') {
                loadNotifications(user.student_id || user.id);
            } else if (user.role === 'teacher') {
                loadTeacherNotifications();
            } else if (user.role === 'admin') {
                loadAdminNotifications();
            }
        }
    }

    fetchServerNotificationPreferences();
}

if (document.readyState === 'loading') {
    document.addEventListener("DOMContentLoaded", initNotificationsModule);
} else {
    initNotificationsModule();
}

// ── Remove Notification Lifecycle Helper ──

function removeNotification(identifier) {
    if (!identifier) return;

    let targetId = null;
    let targetAttId = null;
    let targetReqId = null;
    let targetRefId = null;

    if (typeof identifier === 'object') {
        targetId = identifier.id || identifier.notification_id || null;
        targetAttId = identifier.attendance_id || null;
        targetReqId = identifier.proof_request_id || identifier.request_id || null;
        targetRefId = identifier.reference_id || null;
    } else {
        targetId = Number(identifier) || identifier;
        targetAttId = Number(identifier) || identifier;
        targetReqId = Number(identifier) || identifier;
        targetRefId = Number(identifier) || identifier;
    }

    const matchesFilter = (n) => {
        if (!n) return false;
        if (targetId && (n.id == targetId || n.notification_id == targetId)) return true;
        if (targetAttId && (n.attendance_id == targetAttId || (n.meta && n.meta.attendance_id == targetAttId))) return true;
        if (targetReqId && (n.proof_request_id == targetReqId || (n.meta && n.meta.proof_request_id == targetReqId))) return true;
        if (targetRefId && (n.reference_id == targetRefId || (n.meta && n.meta.reference_id == targetRefId))) return true;
        if (targetAttId && typeof n.action_url === 'string' && n.action_url.includes(String(targetAttId))) return true;
        return false;
    };

    // Filter student notifications
    _allStudentNotifications = _allStudentNotifications.filter(n => {
        if (matchesFilter(n)) {
            n.status = 'DISMISSED';
            n.action_status = 'COMPLETED';
            return false;
        }
        return true;
    });

    // Filter teacher notifications
    _allTeacherNotifications = _allTeacherNotifications.filter(n => {
        if (matchesFilter(n)) {
            n.status = 'DISMISSED';
            n.action_status = 'COMPLETED';
            return false;
        }
        return true;
    });

    // Filter admin notifications
    _allAdminNotifications = _allAdminNotifications.filter(n => {
        if (matchesFilter(n)) {
            n.status = 'DISMISSED';
            n.action_status = 'COMPLETED';
            return false;
        }
        return true;
    });

    // Animate and remove matching DOM elements
    const selectors = [];
    if (targetId) selectors.push(`[data-notification-id="${targetId}"]`);
    if (targetAttId) selectors.push(`[data-attendance-id="${targetAttId}"]`);
    if (targetReqId) selectors.push(`[data-proof-request-id="${targetReqId}"]`);
    if (targetRefId) selectors.push(`[data-reference-id="${targetRefId}"]`);

    if (selectors.length > 0) {
        const domElements = document.querySelectorAll(selectors.join(', '));
        domElements.forEach(el => {
            el.style.transition = 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
            el.style.opacity = '0';
            el.style.transform = 'translateX(40px)';
            el.style.maxHeight = '0px';
            el.style.padding = '0px';
            el.style.margin = '0px';
            el.style.overflow = 'hidden';
            setTimeout(() => {
                if (el.parentNode) el.remove();
            }, 300);
        });
    }

    // Re-render notification lists & update badge counts immediately without refresh
    updateNotifBadgeCount();
    updateTeacherBadgeCount();
    updateAdminBadgeCount();

    setTimeout(() => {
        renderStudentNotificationList();
        renderTeacherNotificationList();
        renderAdminNotificationList();
    }, 320);
}

// Window global exposes
window.removeNotification = removeNotification;
window.removeNotificationById = removeNotification;

window.toggleNotifDropdown = toggleNotifDropdown;
window.toggleTeacherNotifications = toggleTeacherNotifications;
window.toggleAdminNotifications = toggleAdminNotifications;
window.toggleNotificationsGlobal = toggleNotificationsGlobal;
window.isNotificationsGloballyEnabled = isNotificationsGloballyEnabled;
window.syncNotificationToggleUI = syncNotificationToggleUI;

window.switchNotifTab = switchNotifTab;
window.switchTeacherNotifTab = switchTeacherNotifTab;
window.switchAdminNotifTab = switchAdminNotifTab;

window.markAllNotificationsRead = markAllNotificationsRead;
window.markAllNotifsRead = markAllNotifsRead;
window.markAllAdminNotifsRead = markAllAdminNotifsRead;

window.handleSingleMarkRead = handleSingleMarkRead;
window.handleTeacherSingleRead = handleTeacherSingleRead;
window.handleAdminSingleRead = handleAdminSingleRead;

window.loadNotifications = loadNotifications;
window.loadTeacherNotifications = loadTeacherNotifications;
window.loadAdminNotifications = loadAdminNotifications;

window.handleNotifAction = handleNotifAction;

