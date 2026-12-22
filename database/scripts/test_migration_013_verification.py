"""Static regression checks for Migration 013 verification and overlap guards.

These tests read repository files only. They never connect to a database and
never execute SQL.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATION_PATH = (
    REPO_ROOT
    / "database"
    / "migrations"
    / "013_routes_visa_configuration_document_library.sql"
)
SCENARIO_SPEC_PATH = (
    REPO_ROOT
    / "docs"
    / "database"
    / "visa-price-rule-multirow-test-scenarios.md"
)


def extract_verification_query(sql: str, alias: str) -> str:
    """Return the commented verification query that selects `alias`."""
    lines = sql.splitlines()
    start = None
    for index, line in enumerate(lines):
        if re.search(rf"\bAS\s+{re.escape(alias)}\b", line, re.IGNORECASE):
            start = index
            break
    if start is None:
        raise AssertionError(f"verification query for {alias} not found")
    query_lines = []
    for line in lines[start:]:
        query_lines.append(line)
        if line.rstrip().endswith(";"):
            break
    else:
        raise AssertionError(f"verification query for {alias} has no terminator")
    return "\n".join(query_lines)


def extract_function_body(sql: str, name: str) -> str:
    start = sql.find(f"CREATE OR REPLACE FUNCTION public.{name}(")
    if start < 0:
        raise AssertionError(f"function {name} not found")
    end = sql.find("\n$fn$;", start)
    if end < 0:
        raise AssertionError(f"function {name} has no terminator")
    return sql[start:end]


def extract_trigger_block(sql: str, name: str) -> str:
    start = sql.find(f"CREATE TRIGGER {name}")
    if start < 0:
        raise AssertionError(f"trigger {name} not found")
    end = sql.find(";", start)
    if end < 0:
        raise AssertionError(f"trigger {name} has no terminator")
    return sql[start : end + 1]


class ObsoletePreparePendingVerificationQueryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.sql = MIGRATION_PATH.read_text(encoding="utf-8")
        cls.query = extract_verification_query(
            cls.sql, "obsolete_prepare_pending_signatures"
        )

    def test_query_uses_pg_proc_catalog_fields(self) -> None:
        self.assertRegex(self.query, r"\bFROM\s+pg_proc\s+p\b")
        self.assertRegex(self.query, r"\bJOIN\s+pg_namespace\s+n\b")
        self.assertIn("n.nspname = 'public'", self.query)
        self.assertIn("p.proname = 'visa_prepare_pending'", self.query)
        self.assertIn("p.pronargs = 1", self.query)
        self.assertIn("p.proargtypes[0] = 'uuid'::regtype::oid", self.query)

    def test_query_does_not_match_parameter_name_text(self) -> None:
        self.assertNotIn("pg_get_function_identity_arguments", self.query)
        self.assertNotIn("pg_get_function_arguments", self.query)
        self.assertNotIn("p_service_id uuid", self.query)
        self.assertNotIn(
            "pg_get_function_identity_arguments(p.oid) = 'p_service_id uuid'",
            self.sql,
        )

    def test_query_distinguishes_one_argument_from_two_argument_signature(self) -> None:
        self.assertRegex(self.query, r"\bp\.pronargs\s*=\s*1\b")
        self.assertNotRegex(self.query, r"\bpronargs\s*=\s*2\b")
        self.assertNotIn(
            "p.proargtypes[1]",
            self.query,
            "only the first input argument should be inspected for the one-argument signature",
        )


class VisaPriceRuleOverlapTriggerStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.sql = MIGRATION_PATH.read_text(encoding="utf-8")
        cls.spec = SCENARIO_SPEC_PATH.read_text(encoding="utf-8")

    PAIRS = (
        {
            "prefix": "",
            "function": "visa_price_rules_prevent_overlap",
            "table": "visa_price_rules",
            "combinations": "visa_combinations",
            "insert_trigger": "visa_price_rules_prevent_overlap_trg",
            "update_trigger": "visa_price_rules_prevent_overlap_update_trg",
        },
        {
            "prefix": "pending_",
            "function": "visa_pending_price_rules_prevent_overlap",
            "table": "visa_pending_price_rules",
            "combinations": "visa_pending_combinations",
            "insert_trigger": "visa_pending_price_rules_prevent_overlap_trg",
            "update_trigger": "visa_pending_price_rules_prevent_overlap_update_trg",
        },
    )

    def test_uses_statement_level_after_triggers_with_transition_tables(self) -> None:
        for pair in self.PAIRS:
            with self.subTest(table=pair["table"]):
                insert_block = extract_trigger_block(self.sql, pair["insert_trigger"])
                update_block = extract_trigger_block(self.sql, pair["update_trigger"])
                for block in (insert_block, update_block):
                    self.assertIn("REFERENCING NEW TABLE AS new_rows", block)
                    self.assertIn("FOR EACH STATEMENT", block)
                    self.assertIn(
                        f"EXECUTE FUNCTION public.{pair['function']}();", block
                    )
                    self.assertNotIn("FOR EACH ROW", block)
                    self.assertNotIn("BEFORE ", block)
                self.assertIn(f"AFTER INSERT ON public.{pair['table']}", insert_block)
                self.assertIn(f"AFTER UPDATE ON public.{pair['table']}", update_block)

    def test_function_checks_mutual_and_existing_row_overlaps(self) -> None:
        for pair in self.PAIRS:
            with self.subTest(table=pair["table"]):
                body = extract_function_body(self.sql, pair["function"])
                self.assertRegex(
                    body,
                    r"FROM\s+new_rows\s+a\s+JOIN\s+new_rows\s+b\b",
                    "must check rows within the same multi-row statement",
                )
                self.assertRegex(
                    body,
                    rf"JOIN\s+public\.{pair['table']}\s+r\b",
                    "must check against pre-existing rows",
                )
                self.assertIn("AND NOT EXISTS (", body)
                self.assertRegex(body, r"same\.id\s*=\s*r\.id")
                self.assertIn(
                    "a.min_age <= COALESCE(b.max_age, 2147483647)", body
                )
                self.assertIn(
                    "COALESCE(a.max_age, 2147483647) >= b.min_age", body
                )
                self.assertIn(
                    "a.min_age <= COALESCE(r.max_age, 2147483647)", body
                )
                self.assertIn(
                    "COALESCE(a.max_age, 2147483647) >= r.min_age", body
                )
                self.assertIn(
                    "RAISE EXCEPTION 'Visa age price rules must not overlap for this combination.'",
                    body,
                )
                self.assertIn("USING ERRCODE = '23514'", body)
                self.assertIn("RETURN NULL;", body)
                self.assertNotIn("NEW.", body)

    def test_locks_affected_combinations_in_deterministic_order(self) -> None:
        for pair in self.PAIRS:
            with self.subTest(table=pair["table"]):
                body = extract_function_body(self.sql, pair["function"])
                self.assertRegex(
                    body,
                    rf"FROM\s+public\.{pair['combinations']}\s+c\b",
                )
                self.assertRegex(body, r"FROM\s+new_rows\s+n\b")
                self.assertIn(
                    "ORDER BY c.service_id, c.processing_level, c.entry_type", body
                )
                order_index = body.index(
                    "ORDER BY c.service_id, c.processing_level, c.entry_type"
                )
                lock_index = body.index("FOR UPDATE", order_index)
                self.assertGreater(lock_index, order_index)

    def test_effective_and_pending_tables_and_combinations_remain_isolated(self) -> None:
        effective = extract_function_body(
            self.sql, "visa_price_rules_prevent_overlap"
        )
        pending = extract_function_body(
            self.sql, "visa_pending_price_rules_prevent_overlap"
        )
        for body, table, combinations in (
            (effective, "visa_price_rules", "visa_combinations"),
            (pending, "visa_pending_price_rules", "visa_pending_combinations"),
        ):
            self.assertIn(f"JOIN public.{table} r", body)
            self.assertIn(f"FROM public.{combinations} c", body)
            self.assertRegex(
                body,
                r"b\.service_id\s*=\s*a\.service_id\s+AND\s+b\.processing_level\s*=\s*a\.processing_level\s+AND\s+b\.entry_type\s*=\s*a\.entry_type",
            )
            self.assertRegex(
                body,
                r"r\.service_id\s*=\s*a\.service_id\s+AND\s+r\.processing_level\s*=\s*a\.processing_level\s+AND\s+r\.entry_type\s*=\s*a\.entry_type",
            )
        self.assertNotIn("visa_pending_price_rules", effective)
        self.assertNotIn("visa_pending_combinations", effective)
        self.assertNotIn("public.visa_price_rules", pending)
        self.assertNotIn("public.visa_combinations", pending)
        self.assertNotIn("public.visa_combinations c", pending)

    def test_no_old_row_level_price_rule_overlap_triggers_remain(self) -> None:
        self.assertNotIn(
            "BEFORE INSERT OR UPDATE ON public.visa_price_rules", self.sql
        )
        self.assertNotIn(
            "BEFORE INSERT OR UPDATE ON public.visa_pending_price_rules", self.sql
        )

    def test_verification_query_lists_both_insert_and_update_triggers(self) -> None:
        for pair in self.PAIRS:
            self.assertIn(f"'{pair['insert_trigger']}'", self.sql)
            self.assertIn(f"'{pair['update_trigger']}'", self.sql)

    def test_rpc_validation_paths_and_security_remain_intact(self) -> None:
        save = extract_function_body(self.sql, "visa_save_price_rules")
        self.assertIn("PERFORM public.service_validate_price_rules(p_rules);", save)
        self.assertIn("INSERT INTO public.visa_pending_price_rules", save)
        self.assertIn("INSERT INTO public.visa_price_rules", save)

        apply = extract_function_body(self.sql, "service_apply_pending_changes")
        self.assertIn(
            "PERFORM public.visa_validate_configuration(p_service_id, true);", apply
        )

        for pair in self.PAIRS:
            self.assertIn(
                f"REVOKE ALL ON FUNCTION public.{pair['function']}() "
                "FROM PUBLIC, anon, authenticated, service_role;",
                self.sql,
            )

    def test_scenario_spec_covers_required_regression_cases(self) -> None:
        spec = self.spec.lower()
        required_phrases = (
            "multi-row insert",
            "duplicate",
            "multi-row update",
            "contiguous non-overlapping",
            "inclusive boundary overlap",
            "unbounded",
            "previously committed row",
            "different combination",
            "cross-table isolation",
            "concurrent transactions",
            "atomic",
            "visa_price_rules",
            "visa_pending_price_rules",
        )
        for phrase in required_phrases:
            with self.subTest(phrase=phrase):
                self.assertIn(phrase, spec)

        sql_test_path = (
            REPO_ROOT / "database" / "scripts" / "visa_price_rule_overlap_tests.sql"
        )
        sql_test = sql_test_path.read_text(encoding="utf-8")
        self.assertIn("STATUS: NOT EXECUTED", sql_test)
        for label in (
            "E1:",
            "E2:",
            "E3:",
            "E4:",
            "E5:",
            "E6:",
            "E7:",
            "E8:",
            "E9:",
            "E10:",
            "E11:",
        ):
            with self.subTest(label=label):
                self.assertIn(label, sql_test)
        self.assertIn("'visa_price_rules'", sql_test)
        self.assertIn("'visa_pending_price_rules'", sql_test)
        self.assertIn("assert_overlap_rejected", sql_test)
        self.assertIn("ROLLBACK;", sql_test)


if __name__ == "__main__":
    unittest.main()
