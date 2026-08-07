import sqlite3
import os

db_path = os.path.join(os.path.dirname(__file__), 'database', 'database.db')
print(f"Connecting to database at: {db_path}")

try:
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    # Step 1: Update import_history table
    print("Updating import_history table...")
    try:
        cursor.execute("ALTER TABLE import_history RENAME COLUMN new_teachers TO new_records;")
        cursor.execute("ALTER TABLE import_history RENAME COLUMN updated_teachers TO updated_records;")
        cursor.execute("ALTER TABLE import_history ADD COLUMN import_type VARCHAR(50) DEFAULT 'Teacher';")
        print("Successfully updated import_history.")
    except sqlite3.OperationalError as e:
        print(f"Skipping import_history update (might already exist): {e}")

    # Step 2: Remove UNIQUE constraint from name in subjects, and add composite unique constraint
    print("Recreating subjects table to update constraints...")
    
    cursor.execute("PRAGMA foreign_keys=OFF;")
    
    cursor.execute("""
        CREATE TABLE subjects_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(100) NOT NULL,
            subject_type VARCHAR(20) DEFAULT 'Theory',
            semester VARCHAR(20) DEFAULT '',
            CONSTRAINT uq_subject_sem UNIQUE (name, semester)
        );
    """)
    
    cursor.execute("PRAGMA table_info(subjects);")
    columns = [row[1] for row in cursor.fetchall()]
    col_names = ", ".join(columns)
    
    cursor.execute(f"INSERT INTO subjects_new ({col_names}) SELECT {col_names} FROM subjects;")
    
    cursor.execute("DROP TABLE subjects;")
    cursor.execute("ALTER TABLE subjects_new RENAME TO subjects;")
    
    cursor.execute("PRAGMA foreign_keys=ON;")
    
    conn.commit()
    print("Successfully updated subjects table.")

except Exception as e:
    print(f"Error: {e}")
finally:
    conn.close()
