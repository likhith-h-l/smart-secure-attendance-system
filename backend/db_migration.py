import sqlite3
import os

DB_PATH = 'database/database.db'

def run_migration():
    if not os.path.exists(DB_PATH):
        print(f"Database {DB_PATH} not found.")
        return

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    try:
        print("Migrating teachers table...")
        # Add phone and designation to teachers if not exists
        try:
            cursor.execute("ALTER TABLE teachers ADD COLUMN phone VARCHAR(15);")
            print("Added phone to teachers.")
        except sqlite3.OperationalError as e:
            if "duplicate column name" in str(e).lower():
                print("Phone column already exists.")
            else:
                raise e
        
        try:
            cursor.execute("ALTER TABLE teachers ADD COLUMN designation VARCHAR(50);")
            print("Added designation to teachers.")
        except sqlite3.OperationalError as e:
            if "duplicate column name" in str(e).lower():
                print("Designation column already exists.")
            else:
                raise e

        print("Migrating teacher_allocations table...")
        cursor.execute("CREATE TABLE IF NOT EXISTS teacher_allocations_new ("
                       "id INTEGER PRIMARY KEY,"
                       "teacher_id INTEGER NOT NULL,"
                       "subject_id INTEGER NOT NULL,"
                       "class_name VARCHAR(100),"
                       "FOREIGN KEY(teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,"
                       "FOREIGN KEY(subject_id) REFERENCES subjects(id) ON DELETE CASCADE,"
                       "CONSTRAINT uq_teacher_subject UNIQUE (teacher_id, subject_id)"
                       ");")
        
        cursor.execute("INSERT OR IGNORE INTO teacher_allocations_new (id, teacher_id, subject_id, class_name) "
                       "SELECT id, teacher_id, subject_id, class_name FROM teacher_allocations;")
        cursor.execute("DROP TABLE teacher_allocations;")
        cursor.execute("ALTER TABLE teacher_allocations_new RENAME TO teacher_allocations;")
        print("Recreated teacher_allocations with unique constraint and nullable class_name.")

        print("Creating import_history table...")
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS import_history (
                id INTEGER PRIMARY KEY,
                filename VARCHAR(255) NOT NULL,
                mode VARCHAR(50) NOT NULL,
                total_rows INTEGER,
                new_teachers INTEGER,
                updated_teachers INTEGER,
                skipped INTEGER,
                failed INTEGER,
                imported_by INTEGER,
                status VARCHAR(50) NOT NULL,
                duration_seconds FLOAT,
                created_at DATETIME,
                FOREIGN KEY(imported_by) REFERENCES users(id)
            );
        """)
        print("Created import_history table.")

        conn.commit()
        print("Migration successful.")
    except Exception as e:
        conn.rollback()
        print(f"Migration failed: {e}")
    finally:
        conn.close()

if __name__ == '__main__':
    run_migration()
