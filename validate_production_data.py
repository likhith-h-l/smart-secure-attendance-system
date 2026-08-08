#!/usr/bin/env python3
"""
Root wrapper for production data validation.
Invokes backend/scripts/validate_production_data.py.
"""
import sys
import os

# Add backend directory to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), 'backend')))

from backend.scripts.validate_production_data import run_production_validation

if __name__ == '__main__':
    success = run_production_validation()
    sys.exit(0 if success else 1)
