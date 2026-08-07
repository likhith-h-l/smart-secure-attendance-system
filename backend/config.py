import os

class Config:
    """Base configuration settings for the application."""
    BASE_DIR = os.path.abspath(os.path.dirname(__file__))
    
    SECRET_KEY = os.environ.get(
        'SECRET_KEY', 'change-this-in-production-secret-key'
    )
    
    # Database configuration — defaults to database/database.db inside backend
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        'DATABASE_URL',
        f'sqlite:///{os.path.join(BASE_DIR, "database", "database.db")}'
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    
    DEBUG = os.environ.get('FLASK_DEBUG', 'false').lower() == 'true'
    
    # Upload Folder
    UPLOAD_FOLDER = os.environ.get(
        'UPLOAD_FOLDER',
        os.path.join(BASE_DIR, 'uploads')
    )
    
    # College Logo Path for Reports
    COLLEGE_LOGO_PATH = os.environ.get(
        'COLLEGE_LOGO_PATH',
        os.path.join(BASE_DIR, '..', 'frontend', 'assets', 'images', 'alvas-logo.png')
    )
    
    # Mail service configurations
    MAIL_SERVER = os.environ.get('MAIL_SERVER', '')
    MAIL_PORT = int(os.environ.get('MAIL_PORT', 587))
    MAIL_USERNAME = os.environ.get('MAIL_USERNAME', '')
    MAIL_PASSWORD = os.environ.get('MAIL_PASSWORD', '')
    MAIL_FROM_EMAIL = os.environ.get('MAIL_FROM_EMAIL', '') or os.environ.get('MAIL_USERNAME', '')
    MAIL_ENABLED = os.environ.get('MAIL_ENABLED', 'true').lower() == 'true'

    # College Period Configuration
    COLLEGE_PERIODS = [
        {"id": 1, "name": "1st Period", "start_time": "09:00 AM", "end_time": "09:50 AM"},
        {"id": 2, "name": "2nd Period", "start_time": "09:50 AM", "end_time": "10:40 AM"},
        {"id": 3, "name": "3rd Period", "start_time": "11:00 AM", "end_time": "11:50 AM"},
        {"id": 4, "name": "4th Period", "start_time": "11:50 AM", "end_time": "12:40 PM"},
        {"id": 5, "name": "5th Period", "start_time": "01:40 PM", "end_time": "02:30 PM"},
        {"id": 6, "name": "6th Period", "start_time": "02:30 PM", "end_time": "03:20 PM"},
        {"id": 7, "name": "7th Period", "start_time": "03:30 PM", "end_time": "05:00 PM"}
    ]
