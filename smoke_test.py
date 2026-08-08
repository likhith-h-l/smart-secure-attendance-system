#!/usr/bin/env python3
"""
Root wrapper for production smoke test runner.
Usage:
    python smoke_test.py --url http://127.0.0.1:5000
    python smoke_test.py --url https://your-service.onrender.com
"""
import sys
import os
import argparse

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), 'backend')))
from backend.scripts.smoke_test import run_smoke_test

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description="Run production post-deploy smoke test.")
    parser.add_argument("--url", default="http://127.0.0.1:5000", help="Base URL of the application")
    args = parser.parse_args()
    success = run_smoke_test(args.url)
    sys.exit(0 if success else 1)
