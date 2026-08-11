import os
import sys

if __name__ == '__main__':
    port = os.environ.get('X_ZC_PORT', os.environ.get('PORT', '8080'))
    print(f"[*] Starting Gunicorn on 0.0.0.0:{port} with 1 worker and 4 threads...")
    
    # Run gunicorn directly via sys.executable
    args = [
        sys.executable, "-m", "gunicorn",
        "--bind", f"0.0.0.0:{port}",
        "wsgi:app",
        "--workers", "1",
        "--threads", "4",
        "--timeout", "120",
        "--access-logfile", "-",
        "--error-logfile", "-"
    ]
    
    if hasattr(os, 'execvp') and sys.platform != 'win32':
        os.execvp(sys.executable, args)
    else:
        import subprocess
        sys.exit(subprocess.call(args))

