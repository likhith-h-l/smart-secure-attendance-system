import glob
import os

for filepath in glob.glob('tests/*.py'):
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Replace the path insertion
    # sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
    # with
    # sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))
    content = content.replace("'..'))", "'..', 'backend'))")
    
    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(content)
