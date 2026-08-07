# Installation & Setup Guide

This document describes how to install and run the SmartSecureAttendanceSystem application locally.

## Prerequisites
- Python 3.8 or higher
- Pip (Python Package Installer)

## Installation Steps

1. **Clone or copy the workspace**
2. **Navigate to the project root:**
   ```bash
   cd SmartSecureAttendanceSystem
   ```
3. **Create a virtual environment:**
   ```bash
   python -m venv .venv
   ```
4. **Activate the virtual environment:**
   - **Windows (PowerShell):**
     ```powershell
     .venv\Scripts\Activate.ps1
     ```
   - **macOS/Linux:**
     ```bash
     source .venv/bin/activate
     ```
5. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```
6. **Configure environment variables:**
   - Copy `.env.example` to `.env`
   - Adjust keys such as `SECRET_KEY`, `DATABASE_URL`, and SMTP email settings if needed.

## Running the Application
To run the server and automatically launch the frontend dashboard:
```bash
python run.py
```
The server will start at `http://127.0.0.1:5000`.
