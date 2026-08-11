import os

class Config:
    """Base configuration settings for the application."""
    BASE_DIR = os.path.abspath(os.path.dirname(__file__))
    ENV = os.environ.get('FLASK_ENV', os.environ.get('ENV', 'development')).lower()
    
    SECRET_KEY = os.environ.get(
        'SECRET_KEY', 'change-this-in-production-secret-key'
    )
    
    # Database configuration — handles writable /tmp for AppSail container environments
    _raw_db_url = os.environ.get('DATABASE_URL')
    if _raw_db_url:
        if _raw_db_url.startswith('postgres://'):
            _raw_db_url = _raw_db_url.replace('postgres://', 'postgresql://', 1)
        SQLALCHEMY_DATABASE_URI = _raw_db_url
    else:
        _local_db_path = os.path.join(BASE_DIR, "database", "database.db")
        # In cloud containers (AppSail/Lambda), /tmp is the guaranteed writable storage
        if os.path.exists('/tmp') and (not os.access(os.path.dirname(_local_db_path), os.W_OK) or os.environ.get('X_ZOHO_CATALYST_LISTEN_PORT')):
            import shutil
            _tmp_db_path = '/tmp/database.db'
            if not os.path.exists(_tmp_db_path) and os.path.exists(_local_db_path):
                try:
                    shutil.copy2(_local_db_path, _tmp_db_path)
                except Exception:
                    pass
            SQLALCHEMY_DATABASE_URI = f'sqlite:///{_tmp_db_path}'
        else:
            SQLALCHEMY_DATABASE_URI = f'sqlite:///{_local_db_path}'
        
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    if SQLALCHEMY_DATABASE_URI.startswith('sqlite'):
        SQLALCHEMY_ENGINE_OPTIONS = {
            'connect_args': {
                'check_same_thread': False,
                'timeout': 30
            },
            'pool_pre_ping': True
        }
    else:
        SQLALCHEMY_ENGINE_OPTIONS = {
            'pool_pre_ping': True
        }
    
    DEBUG = os.environ.get('FLASK_DEBUG', 'false').lower() == 'true'

    
    # Upload Folder — handles writable /tmp in containers
    if os.path.exists('/tmp') and (not os.access(BASE_DIR, os.W_OK) or os.environ.get('X_ZOHO_CATALYST_LISTEN_PORT')):
        UPLOAD_FOLDER = os.environ.get('UPLOAD_FOLDER', '/tmp/uploads')
    else:
        UPLOAD_FOLDER = os.environ.get('UPLOAD_FOLDER', os.path.join(BASE_DIR, 'uploads'))

    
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

    @classmethod
    def validate_production_config(cls):
        """Validates that production environment variables are properly set."""
        if cls.ENV == 'production':
            if not cls.SECRET_KEY or 'change-this' in cls.SECRET_KEY:
                raise ValueError("SECRET_KEY is required and must be a secure random string in production.")
            if cls.SQLALCHEMY_DATABASE_URI.startswith('sqlite:'):
                raise ValueError("SQLite is not allowed in production. DATABASE_URL must be set and use PostgreSQL.")


