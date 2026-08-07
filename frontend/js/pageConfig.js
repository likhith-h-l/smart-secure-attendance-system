// pageConfig.js
// Single source of truth for dashboard page names and configurations.

const PAGE_CONFIG = {
    'Admin Dashboard': {
        'dashboard': 'Dashboard',
        'overview': 'Dashboard',
        'view': 'View Records',
        'teachers': 'Teachers',
        'students': 'Students',
        'subjects': 'Subjects',
        'change-requests': 'Correction Request Management',
        'shortage': 'Attendance Shortage',
        'faculty-analytics': 'Teacher Performance',
        'system-health': 'System Health & Logs',
        'reports': 'Reports',
        'settings': 'Settings'
    },
    'Teacher Dashboard': {
        'dashboard': 'Dashboard',
        'overview': 'Dashboard',
        'mark': 'Mark Attendance',
        'students': 'Student List',
        'view': 'Attendance Records',
        'proofs': 'Proof Verification',
        'corrections': 'Correction Requests',
        'shortage': 'Attendance Shortage'
    },
    'Student Dashboard': {
        'dashboard': 'Dashboard',
        'overview': 'Dashboard',
        'records': 'My Records',
        'history': 'Attendance History',
        'proofs': 'Proof Requests',
        'corrections': 'Correction Requests',
        'notifications': 'Notifications',
        'profile': 'Profile'
    }
};

if (typeof window !== 'undefined') {
    window.PAGE_CONFIG = PAGE_CONFIG;
}
