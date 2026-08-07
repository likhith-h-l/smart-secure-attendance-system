"""
TextNormalizer — Centralized text normalization utility for the Attend Track ERP.

This module is the single source of truth for normalized text comparison across the
entire ERP system. Future modules MUST use this utility instead of implementing custom
normalization logic.

Supported use cases:
  - Subject names
  - Teacher names
  - Designations
  - Department names
  - Any future text field requiring case-insensitive, format-tolerant matching

Architecture:
  Excel Input → Unicode Normalization → Trim/Collapse Spaces → Lowercase
    → Remove Symbols → Lookup Maps → Alias Lookup (future) → Fuzzy Suggestions
    → Matched DB Record (original casing preserved)
"""

import re
import unicodedata
import difflib
import logging

logger = logging.getLogger(__name__)

# ═══════════════════════════════════════════════════════════════════
# Configurable Parameters
# ═══════════════════════════════════════════════════════════════════

FUZZY_MATCH_THRESHOLD = 0.4
"""
Minimum similarity score (0.0–1.0) for a fuzzy suggestion to be returned.
Lower values return more suggestions; higher values are more strict.
"""

# ═══════════════════════════════════════════════════════════════════
# Alias Registry (Extension Point — populate as needed)
# ═══════════════════════════════════════════════════════════════════

SUBJECT_ALIASES: dict[str, str] = {
    # Example entries (uncomment and extend as needed):
    # "dbms": "Database Management Systems",
    # "os": "Operating Systems",
    # "cn": "Computer Networks",
    # "oops": "Object Oriented Programming",
    # "ds": "Data Structures",
}
"""
Maps normalized abbreviations to canonical subject names.
Keys must be lowercase alphanumeric (output of normalize_alphanumeric).
Values must exactly match the database subject name (case-sensitive).

Usage:
  When a normalized input does not match any database subject through
  clean or alphanumeric lookup, the alias registry is checked before
  falling back to fuzzy suggestions.
"""


class TextNormalizer:
    """
    Generic, reusable text normalization and matching utility.

    This class provides static methods for:
      1. Text normalization (Unicode NFKC, whitespace, casing)
      2. Alphanumeric normalization (strip all symbols)
      3. Building O(1) lookup maps from database objects
      4. Fast normalized matching against pre-built maps
      5. Fuzzy suggestion generation for unmatched inputs

    All methods are stateless and thread-safe.
    """

    # ───────────────────────────────────────────────────────────────
    # Core Normalization
    # ───────────────────────────────────────────────────────────────

    @staticmethod
    def normalize_text(text) -> str:
        """
        Apply Unicode normalization (NFKC), trim leading/trailing spaces,
        collapse multiple spaces into one, and convert to lowercase.

        Handles None, empty strings, and numeric values safely.

        Examples:
            "  Database   Management Systems  " → "database management systems"
            "Café"  (combined) → "café"
            "Café" (decomposed) → "café"
            None → ""
            123 → "123"
            "" → ""
            "   " → ""
        """
        if text is None:
            return ""
        raw = str(text).strip()
        if not raw:
            return ""
        # 1. Unicode normalization (NFKC) — canonical decomposition + compatibility composition
        n_text = unicodedata.normalize('NFKC', raw)
        # 2. Lowercase
        cleaned = n_text.lower()
        # 3. Collapse multiple whitespace into single space
        return re.sub(r'\s+', ' ', cleaned).strip()

    @staticmethod
    def normalize_alphanumeric(text) -> str:
        """
        Remove all non-alphanumeric characters (symbols, punctuation, spaces)
        after applying full text normalization.

        Examples:
            "Lab + Theory"  → "labtheory"
            "Lab&Theory"    → "labtheory"
            "Lab-Theory"    → "labtheory"
            "Lab / Theory"  → "labtheory"
            "Lab_Theory"    → "labtheory"
            "Operating Systems" → "operatingsystems"
            " D B M S "    → "dbms"
            None            → ""
            123.0           → "1230"
        """
        cleaned = TextNormalizer.normalize_text(text)
        return re.sub(r'[^a-z0-9]', '', cleaned)

    # ───────────────────────────────────────────────────────────────
    # Lookup Map Builder
    # ───────────────────────────────────────────────────────────────

    @staticmethod
    def build_normalized_lookup_maps(objects, key_func=None):
        """
        Build clean-text and alphanumeric lookup dictionaries for O(1) matching.

        Lookup maps should be built ONCE per request and reused throughout the
        request lifecycle. Never rebuild them inside loops.

        If multiple objects normalize to the same key, a warning is logged to
        help detect database inconsistencies early.

        Args:
            objects: Iterable of database objects (e.g. Subject.query.all())
            key_func: Callable that extracts the text field from each object.
                      Defaults to lambda x: x.name

        Returns:
            (clean_map, alpha_map) — two dicts mapping normalized keys to objects.
        """
        if key_func is None:
            key_func = lambda x: x.name

        clean_map = {}
        alpha_map = {}

        for obj in objects:
            val = key_func(obj)
            if not val:
                continue

            c_val = TextNormalizer.normalize_text(val)
            a_val = TextNormalizer.normalize_alphanumeric(val)

            if c_val in clean_map:
                existing_name = key_func(clean_map[c_val])
                logger.warning(
                    "Duplicate clean normalized key '%s': '%s' conflicts with '%s'",
                    c_val, val, existing_name
                )
            else:
                clean_map[c_val] = obj

            if a_val in alpha_map:
                existing_name = key_func(alpha_map[a_val])
                logger.warning(
                    "Duplicate alphanumeric normalized key '%s': '%s' conflicts with '%s'",
                    a_val, val, existing_name
                )
            else:
                alpha_map[a_val] = obj

        return clean_map, alpha_map

    # ───────────────────────────────────────────────────────────────
    # Normalized Matching
    # ───────────────────────────────────────────────────────────────

    @staticmethod
    def find_normalized_match(value, clean_map, alpha_map, aliases=None):
        """
        Perform fast O(1) lookup against pre-built clean and alphanumeric maps.

        Lookup order:
          1. Clean text match (spaces collapsed, lowercased)
          2. Alphanumeric match (symbols stripped)
          3. Alias lookup (if aliases dict provided)

        Always returns the original database object with its casing preserved.

        Args:
            value: The input string to match (e.g. from Excel import)
            clean_map: Dict from build_normalized_lookup_maps
            alpha_map: Dict from build_normalized_lookup_maps
            aliases: Optional dict mapping normalized abbreviations to canonical
                     names. If provided and an alias matches, the canonical name
                     is looked up in clean_map.

        Returns:
            The matched database object, or None.
        """
        if not value:
            return None

        # Tier 1: Clean text match
        c_val = TextNormalizer.normalize_text(value)
        if c_val in clean_map:
            return clean_map[c_val]

        # Tier 2: Alphanumeric match
        a_val = TextNormalizer.normalize_alphanumeric(value)
        if a_val in alpha_map:
            return alpha_map[a_val]

        # Tier 3: Alias lookup (extension point)
        alias_registry = aliases if aliases is not None else SUBJECT_ALIASES
        if alias_registry and a_val in alias_registry:
            canonical = alias_registry[a_val]
            canonical_clean = TextNormalizer.normalize_text(canonical)
            if canonical_clean in clean_map:
                return clean_map[canonical_clean]

        return None

    # ───────────────────────────────────────────────────────────────
    # Fuzzy Suggestions
    # ───────────────────────────────────────────────────────────────

    @staticmethod
    def get_fuzzy_suggestions(input_val, objects, key_func=None, limit=3):
        """
        Generate up to `limit` fuzzy suggestions ordered by similarity.

        Comparison is performed on normalized alphanumeric strings for maximum
        tolerance, but results display the original database names.

        Args:
            input_val: The unmatched input string
            objects: All database objects to compare against
            key_func: Callable to extract the name field (defaults to x.name)
            limit: Maximum number of suggestions to return

        Returns:
            List of original database name strings, ordered by similarity.
        """
        if key_func is None:
            key_func = lambda x: x.name

        if not input_val or not objects:
            return []

        input_alpha = TextNormalizer.normalize_alphanumeric(input_val)
        if not input_alpha:
            return []

        # Build (normalized_key, original_name) pairs
        candidates = []
        for obj in objects:
            name = key_func(obj)
            if name:
                candidates.append((TextNormalizer.normalize_alphanumeric(name), name))

        keys = [c[0] for c in candidates]
        matches = difflib.get_close_matches(
            input_alpha, keys, n=limit, cutoff=FUZZY_MATCH_THRESHOLD
        )

        # Map matched normalized keys back to original DB names, preserving order
        suggestions = []
        for match in matches:
            for k, orig in candidates:
                if k == match and orig not in suggestions:
                    suggestions.append(orig)
                    break
        return suggestions
