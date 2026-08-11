import sys
import os

# Add root directory and backend directory to path
current_dir = os.path.abspath(os.path.dirname(__file__))
backend_dir = os.path.join(current_dir, 'backend')

if current_dir not in sys.path:
    sys.path.insert(0, current_dir)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app import create_app

app = create_app()

if __name__ == '__main__':
    port = int(os.environ.get('X_ZOHO_CATALYST_LISTEN_PORT', os.environ.get('X_ZC_PORT', os.environ.get('PORT', 8080))))
    print(f" * Serving Flask app 'app'")
    print(f" * Running on http://0.0.0.0:{port}/ (Press CTRL+C to quit)")
    sys.stdout.flush()
    try:
        from waitress import serve
        serve(app, host='0.0.0.0', port=port, threads=8, channel_timeout=120)
    except Exception as e:
        print(f"[*] Fallback to Flask on port {port}: {e}")
        sys.stdout.flush()
        app.run(host='0.0.0.0', port=port, threaded=True)







