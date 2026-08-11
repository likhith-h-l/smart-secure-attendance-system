"""
Automated tests for backend/utils/normalization.py — TextNormalizer
"""

import sys
import os
import pytest

# Ensure the backend directory is on the path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

from utils.normalization import TextNormalizer, FUZZY_MATCH_THRESHOLD


class MockSubject:
    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return f"MockSubject('{self.name}')"


def test_normalize_text():
    assert TextNormalizer.normalize_text("DBMS") == "dbms"
    assert TextNormalizer.normalize_text("  DBMS  ") == "dbms"
    assert TextNormalizer.normalize_text("Database   Management   Systems") == "database management systems"
    assert TextNormalizer.normalize_text("DaTaBaSe MaNaGeMeNt") == "database management"
    assert TextNormalizer.normalize_text("Lab\t+\nTheory") == "lab + theory"
    assert TextNormalizer.normalize_text(None) == ""
    assert TextNormalizer.normalize_text("") == ""
    assert TextNormalizer.normalize_text("   ") == ""
    assert TextNormalizer.normalize_text(123) == "123"
    assert TextNormalizer.normalize_text(123.0) == "123.0"
    assert TextNormalizer.normalize_text("ﬁnance") == "finance"


def test_normalize_alphanumeric():
    assert TextNormalizer.normalize_alphanumeric("Lab + Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("Lab&Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("Lab-Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("Lab/Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("Lab_Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("LabTheory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric("Lab Theory") == "labtheory"
    assert TextNormalizer.normalize_alphanumeric(" D B M S ") == "dbms"
    assert TextNormalizer.normalize_alphanumeric("Operating Systems") == "operatingsystems"
    assert TextNormalizer.normalize_alphanumeric("Operating-Systems") == "operatingsystems"
    assert TextNormalizer.normalize_alphanumeric("Operating/Systems") == "operatingsystems"
    assert TextNormalizer.normalize_alphanumeric("Operating&Systems") == "operatingsystems"
    assert TextNormalizer.normalize_alphanumeric("Python Lab") == "pythonlab"
    assert TextNormalizer.normalize_alphanumeric("python lab") == "pythonlab"
    assert TextNormalizer.normalize_alphanumeric("PYTHON LAB") == "pythonlab"
    assert TextNormalizer.normalize_alphanumeric("Python-Lab") == "pythonlab"
    assert TextNormalizer.normalize_alphanumeric(None) == ""
    assert TextNormalizer.normalize_alphanumeric("") == ""
    assert TextNormalizer.normalize_alphanumeric("   ") == ""
    assert TextNormalizer.normalize_alphanumeric(123) == "123"
    assert TextNormalizer.normalize_alphanumeric(123.0) == "1230"


def test_build_normalized_lookup_maps_and_match():
    subjects = [
        MockSubject("DBMS"),
        MockSubject("Operating Systems"),
        MockSubject("Lab + Theory"),
        MockSubject("Chemistry"),
        MockSubject("Python Lab"),
        MockSubject("DSA"),
        MockSubject("Database Management Systems"),
        MockSubject("Hindi"),
    ]
    clean_map, alpha_map = TextNormalizer.build_normalized_lookup_maps(subjects)

    assert "dbms" in clean_map
    assert "operating systems" in clean_map
    assert "lab + theory" in clean_map
    assert "dbms" in alpha_map
    assert "operatingsystems" in alpha_map
    assert "labtheory" in alpha_map
    assert "pythonlab" in alpha_map
    assert "dsa" in alpha_map
    assert "databasemanagementsystems" in alpha_map

    def match_name(input_val):
        result = TextNormalizer.find_normalized_match(input_val, clean_map, alpha_map)
        return result.name if result else None

    # Case insensitivity
    assert match_name("dbms") == "DBMS"
    assert match_name("Dbms") == "DBMS"
    assert match_name("DBMS") == "DBMS"

    # Space normalization
    assert match_name("  database   management systems  ") == "Database Management Systems"

    # Alphanumeric fallback
    assert match_name(" D B M S ") == "DBMS"
    assert match_name("dsa") == "DSA"
    assert match_name("Dsa") == "DSA"
    assert match_name("d-s-a") == "DSA"

    # Lab + Theory variants
    assert match_name("Lab + Theory") == "Lab + Theory"
    assert match_name("lab + theory") == "Lab + Theory"
    assert match_name("Lab-Theory") == "Lab + Theory"
    assert match_name("LabTheory") == "Lab + Theory"
    assert match_name("Lab/Theory") == "Lab + Theory"
    assert match_name("Lab&Theory") == "Lab + Theory"
    assert match_name("lab theory") == "Lab + Theory"

    # Operating Systems variants
    assert match_name("operating systems") == "Operating Systems"
    assert match_name("Operating    Systems") == "Operating Systems"
    assert match_name("Operating-Systems") == "Operating Systems"
    assert match_name("Operating/Systems") == "Operating Systems"
    assert match_name("Operating&Systems") == "Operating Systems"

    # Python Lab variants
    assert match_name("python lab") == "Python Lab"
    assert match_name("PYTHON LAB") == "Python Lab"
    assert match_name("Python-Lab") == "Python Lab"

    # Chemistry & Hindi
    assert match_name("chemistry") == "Chemistry"
    assert match_name("CHEMISTRY") == "Chemistry"
    assert match_name("hindi") == "Hindi"
    assert match_name("HINDI") == "Hindi"
    assert match_name("HiNdI") == "Hindi"

    # Nonexistent & edge cases
    assert match_name("nonexistent") is None
    assert match_name(None) is None
    assert match_name("") is None
    assert match_name("   ") is None


def test_aliases_and_suggestions():
    subjects = [
        MockSubject("DBMS"),
        MockSubject("Operating Systems"),
        MockSubject("Lab + Theory"),
        MockSubject("Chemistry"),
        MockSubject("Python Lab"),
        MockSubject("DSA"),
        MockSubject("Database Management Systems"),
        MockSubject("Hindi"),
    ]
    clean_map, alpha_map = TextNormalizer.build_normalized_lookup_maps(subjects)
    test_aliases = {
        "os": "Operating Systems",
        "cn": "Computer Networks",
    }

    result = TextNormalizer.find_normalized_match("os", clean_map, alpha_map, aliases=test_aliases)
    assert result.name == "Operating Systems"

    result = TextNormalizer.find_normalized_match("cn", clean_map, alpha_map, aliases=test_aliases)
    assert result is None

    suggestions = TextNormalizer.get_fuzzy_suggestions("chemisrty", subjects)
    assert "Chemistry" in suggestions

    suggestions = TextNormalizer.get_fuzzy_suggestions("Databse Managment Systems", subjects)
    assert "Database Management Systems" in suggestions

    suggestions = TextNormalizer.get_fuzzy_suggestions("zzzzzzzzzzz", subjects)
    assert len(suggestions) == 0


def test_duplicate_detection():
    subjects = [
        MockSubject("DSA"),
    ]
    clean_map, alpha_map = TextNormalizer.build_normalized_lookup_maps(subjects)
    for variant in ["dsa", "d s a", "d-s-a", "D.S.A", "  DSA  ", "D S A"]:
        result = TextNormalizer.find_normalized_match(variant, clean_map, alpha_map)
        assert result is not None
        assert result.name == "DSA"
