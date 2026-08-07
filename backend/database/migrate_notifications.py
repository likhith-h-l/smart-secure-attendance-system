import sqlite3
import os
import shutil

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, 'database', 'database.db')
BACKUP_PATH = os.path.join(BASE_DIR, 'database', 'database.db.bak')

def migrate():
    if not os.path.exists(DB_PATH):
        print(f"[ERROR] Database file not found at: {DB_PATH}")
        return False

    # 1. Create a safe backup before altering schema
    try:
        shutil.copy2(DB_PATH, BACKUP_PATH)
        print(f"[BACKUP] Created backup at: {BACKUP_PATH}")
    except Exception as e:
        print(f"[ERROR] Failed to create database backup: {e}")
        return False

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    try:
        # 2. Inspect existing columns
        cursor.execute("PRAGMA table_info(notifications);")
        existing_cols = {row[1]: row[2] for row in cursor.fetchall()}
        print(f"[INFO] Existing columns in 'notifications': {list(existing_cols.keys())}")

        # Required columns definition
        target_columns = [
            ("action_text", "VARCHAR(100)"),
            ("icon", "VARCHAR(50)"),
            ("opened_from", "VARCHAR(50)"),
            ("created_by", "INTEGER"),
            ("expires_at", "DATETIME")
        ]

        added_cols = []
        for col_name, col_type in target_columns:
            if col_name not in existing_cols:
                sql = f"ALTER TABLE notifications ADD COLUMN {col_name} {col_type};"
                cursor.execute(sql)
                added_cols.append(col_name)
                print(f"[MIGRATION] Added column '{col_name}' ({col_type}) to 'notifications'.")
            else:
                print(f"[SKIP] Column '{col_name}' already exists in 'notifications'.")

        conn.commit()

        # 3. Verify final schema
        cursor.execute("PRAGMA table_info(notifications);")
        final_cols = [row[1] for row in cursor.fetchall()]
        print(f"[SUCCESS] Migration complete. Columns now present: {final_cols}")
        return True

    except Exception as e:
        conn.rollback()
        print(f"[ERROR] Migration failed: {e}")
        # Restore backup if migration failed
        shutil.copy2(BACKUP_PATH, DB_PATH)
        print("[RESTORE] Restored database from backup due to failure.")
        return False
    finally:
        conn.close()

if __name__ == '__main__':
    migrate()
