#!/usr/bin/env python3
"""
Pre-Delivery Database Cleanup Script
=====================================
Clears test/development data before delivering the application to the customer.

Usage:
    python3 pre_delivery_cleanup.py [OPTIONS]

Options:
    --test-data          Clear test & operational data
    --calibration        Clear calibration & reference data
    --state              Reset state data
    --config             Clean configuration data (users, settings)
    --all                Clear all categories (equivalent to all flags)
    --dry-run            Show what would be done without making changes
    --no-backup          Skip automatic backup creation
    --db-path PATH       Path to database file (default: ../data/techmac_unified.db)
    --keep-users IDS     Comma-separated user IDs to keep (default: 1,2,3,4)
    --remove-users IDS   Comma-separated user IDs to remove (overrides keep-users)
    --disable-mock       Disable mock hardware in system settings
    --enable-login       Enable login requirement in system settings

Examples:
    # Clear only test data
    python3 pre_delivery_cleanup.py --test-data

    # Clear test data and calibration data
    python3 pre_delivery_cleanup.py --test-data --calibration

    # Clear all with dry-run first
    python3 pre_delivery_cleanup.py --all --dry-run

    # Clear all and disable mock hardware
    python3 pre_delivery_cleanup.py --all --disable-mock

    # Custom user cleanup
    python3 pre_delivery_cleanup.py --config --keep-users 1,2,3
"""

import sqlite3
import argparse
import sys
import os
import shutil
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Tuple, Set


# Whitelist of valid table names to prevent SQL injection
VALID_TABLES: Set[str] = {
    'chamber_test_results',
    'test_runs',
    'error_history',
    'audit_log',
    'scan_history',
    'counter_overrides',
    'sessions',
    'chamber_offsets',
    'calibration_events',
    'reference_chamber_settings',
    'test_references',
    'counter_state',
    'users',
    'system_settings',
}


class DatabaseCleanup:
    """Handles database cleanup operations with safety features."""

    def __init__(self, db_path: str, dry_run: bool = False, no_backup: bool = False):
        self.db_path = Path(db_path).resolve()
        self.dry_run = dry_run
        self.no_backup = no_backup
        self.conn: Optional[sqlite3.Connection] = None
        self.backup_path: Optional[Path] = None

        if not self.db_path.exists():
            raise FileNotFoundError(f"Database file not found: {self.db_path}")

    def connect(self):
        """Establish database connection."""
        if self.conn is None:
            try:
                self.conn = sqlite3.connect(str(self.db_path), timeout=30.0)
                self.conn.row_factory = sqlite3.Row
                # Enable foreign keys
                self.conn.execute("PRAGMA foreign_keys = ON")
                self.conn.commit()
            except sqlite3.Error as e:
                raise RuntimeError(f"Failed to connect to database: {e}") from e

    def close(self):
        """Close database connection."""
        if self.conn:
            try:
                self.conn.close()
            except sqlite3.Error:
                pass  # Ignore errors during close
            finally:
                self.conn = None

    def create_backup(self) -> Optional[Path]:
        """Create a backup of the database."""
        if self.no_backup:
            print("⚠️  Backup creation skipped (--no-backup flag)")
            return None

        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_path = self.db_path.parent / f"{self.db_path.stem}_backup_{timestamp}.db"
        
        if self.dry_run:
            print(f"[DRY RUN] Would create backup: {backup_path}")
            return backup_path

        try:
            print(f"📦 Creating backup: {backup_path}")
            shutil.copy2(self.db_path, backup_path)
            self.backup_path = backup_path
            print(f"✅ Backup created successfully")
            return backup_path
        except Exception as e:
            raise RuntimeError(f"Failed to create backup: {e}") from e

    def _validate_table_name(self, table: str) -> str:
        """Validate table name against whitelist to prevent SQL injection."""
        if table not in VALID_TABLES:
            raise ValueError(f"Invalid table name: {table}. Must be one of: {', '.join(sorted(VALID_TABLES))}")
        return table

    def execute_sql(self, sql: str, params: tuple = ()) -> int:
        """Execute SQL and return affected rows."""
        if self.dry_run:
            print(f"[DRY RUN] Would execute: {sql}")
            if params:
                print(f"[DRY RUN] With params: {params}")
            return 0

        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")

        try:
            cursor = self.conn.execute(sql, params)
            return cursor.rowcount
        except sqlite3.Error as e:
            raise RuntimeError(f"SQL execution failed: {e}\nSQL: {sql}\nParams: {params}") from e

    def check_integrity(self) -> Tuple[bool, str]:
        """Check database integrity. Returns (is_ok, message)."""
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")
        
        try:
            cursor = self.conn.execute("PRAGMA integrity_check")
            result = cursor.fetchone()
            if result and result[0] == "ok":
                return (True, "Database integrity check passed")
            else:
                return (False, result[0] if result else "Integrity check returned unknown result")
        except sqlite3.Error as e:
            return (False, f"Integrity check failed: {e}")

    def is_corruption_error(self, error: Exception) -> bool:
        """Check if error indicates database corruption."""
        error_str = str(error).lower()
        return any(keyword in error_str for keyword in [
            "database disk image is malformed",
            "database is corrupted",
            "file is not a database",
            "malformed",
            "corrupted"
        ])

    def get_row_count(self, table: str, skip_on_error: bool = False) -> Optional[int]:
        """Get row count for a table. Returns None on error if skip_on_error is True."""
        table = self._validate_table_name(table)
        
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")

        try:
            # Use parameterized query - table name is validated via whitelist
            cursor = self.conn.execute(f"SELECT COUNT(*) as count FROM {table}")
            result = cursor.fetchone()
            return result["count"] if result else 0
        except sqlite3.Error as e:
            if skip_on_error:
                return None
            raise RuntimeError(f"Failed to get row count for table '{table}': {e}") from e

    def reset_sequence(self, table: str) -> bool:
        """Reset AUTOINCREMENT sequence for a table to start from 1."""
        table = self._validate_table_name(table)
        
        if self.dry_run:
            print(f"[DRY RUN] Would reset sequence for {table} to start from 1")
            return True
        
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")
        
        try:
            # Delete from sqlite_sequence to reset AUTOINCREMENT counter
            self.conn.execute("DELETE FROM sqlite_sequence WHERE name = ?", (table,))
            self.conn.commit()
            return True
        except sqlite3.Error as e:
            # sqlite_sequence might not exist or table might not use AUTOINCREMENT
            # This is not a critical error, just log it
            print(f"  ℹ️  Could not reset sequence for {table}: {e}")
            return False

    def reset_all_sequences(self, tables: List[str]):
        """Reset AUTOINCREMENT sequences for multiple tables."""
        if not tables:
            return
        
        print("\n" + "="*70)
        print("RESETTING: AUTOINCREMENT Sequences")
        print("="*70)
        
        reset_count = 0
        for table in tables:
            if self.reset_sequence(table):
                print(f"  ✅ Reset sequence for {table} (will start from 1)")
                reset_count += 1
        
        if reset_count > 0:
            print(f"\n✅ Reset {reset_count} sequence(s) successfully")

    def clear_test_data(self, skip_corrupted: bool = True):
        """Clear test & operational data. skip_corrupted: continue with other tables if one is corrupted."""
        print("\n" + "="*70)
        print("CLEARING: Test & Operational Data")
        print("="*70)

        tables = [
            ("chamber_test_results", "Individual chamber test results"),
            ("test_runs", "Test execution records"),
            ("error_history", "Error logs"),
            ("audit_log", "Audit trail"),
            ("scan_history", "Barcode scan history"),
            ("counter_overrides", "Counter override records"),
            ("sessions", "User sessions"),
        ]

        total_deleted = 0
        corrupted_tables = []
        cleared_tables = []  # Track successfully cleared tables for sequence reset
        
        for table, description in tables:
            try:
                count_before = self.get_row_count(table, skip_on_error=False)
                if count_before > 0:
                    print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows")
                    # Table name is validated via whitelist
                    deleted = self.execute_sql(f"DELETE FROM {table}")
                    total_deleted += deleted if not self.dry_run else count_before
                    cleared_tables.append(table)
                else:
                    print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows (already empty)")
                    # Even if empty, we should reset the sequence
                    cleared_tables.append(table)
            except Exception as e:
                if self.is_corruption_error(e):
                    # Special handling for error_history - try to repair index and retry
                    if table == "error_history":
                        print(f"  ⚠️  Corruption detected in {table}, attempting index repair...")
                        if self.repair_error_history_index():
                            try:
                                # Retry deletion after index repair
                                print(f"  🔄 Retrying deletion of {table}...")
                                deleted = self.execute_sql(f"DELETE FROM {table}")
                                total_deleted += deleted if not self.dry_run else count_before
                                print(f"  ✅ Successfully cleared {table} after index repair ({deleted} rows)")
                                cleared_tables.append(table)
                                continue  # Success, move to next table
                            except Exception as retry_error:
                                print(f"  ⚠️  Retry failed: {retry_error}")
                                # If DELETE still fails, try dropping and recreating the table
                                print(f"  🔧 Attempting to force clear by dropping and recreating {table}...")
                                if self.force_clear_error_history():
                                    print(f"  ✅ Successfully force cleared {table}")
                                    cleared_tables.append(table)
                                    continue  # Success, move to next table
                                # Fall through to skip logic if force clear also fails
                    
                    corrupted_tables.append(table)
                    print(f"  ⚠️  Skipping {table} - database corruption detected: {e}")
                    print(f"      This table cannot be cleared due to corruption. Consider running VACUUM to repair.")
                    if skip_corrupted:
                        continue  # Skip this table and continue with others
                    else:
                        raise
                else:
                    print(f"  ❌ Error clearing {table}: {e}")
                    if not self.dry_run:
                        raise

        if corrupted_tables:
            print(f"\n⚠️  Warning: {len(corrupted_tables)} table(s) could not be cleared due to corruption:")
            for table in corrupted_tables:
                print(f"    - {table}")
            print(f"  💡 Suggestion: Run 'PRAGMA integrity_check' and consider VACUUM to repair the database.")
        
        if total_deleted > 0 or not corrupted_tables:
            print(f"\n✅ Cleared {total_deleted} rows from test & operational data")
        
        # Reset AUTOINCREMENT sequences for cleared tables
        # Tables that typically use AUTOINCREMENT: test_runs, chamber_test_results, error_history, etc.
        tables_with_autoinc = ["test_runs", "chamber_test_results", "error_history", "audit_log", 
                               "scan_history", "counter_overrides", "sessions"]
        tables_to_reset = [t for t in cleared_tables if t in tables_with_autoinc]
        if tables_to_reset:
            self.reset_all_sequences(tables_to_reset)

    def clear_calibration_data(self, clear_references: bool = True, skip_corrupted: bool = True):
        """Clear calibration & reference data. skip_corrupted: continue with other tables if one is corrupted."""
        print("\n" + "="*70)
        print("CLEARING: Calibration & Reference Data")
        print("="*70)

        # Calibration data
        calibration_tables = [
            ("chamber_offsets", "Calibration offsets"),
            ("calibration_events", "Calibration events"),
        ]

        total_deleted = 0
        corrupted_tables = []
        cleared_tables = []  # Track successfully cleared tables for sequence reset
        
        for table, description in calibration_tables:
            try:
                count_before = self.get_row_count(table)
                if count_before > 0:
                    print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows")
                    # Table name is validated via whitelist
                    deleted = self.execute_sql(f"DELETE FROM {table}")
                    total_deleted += deleted if not self.dry_run else count_before
                    cleared_tables.append(table)
                else:
                    print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows (already empty)")
                    cleared_tables.append(table)
            except Exception as e:
                if self.is_corruption_error(e):
                    corrupted_tables.append(table)
                    print(f"  ⚠️  Skipping {table} - database corruption detected: {e}")
                    if skip_corrupted:
                        continue
                    else:
                        raise
                else:
                    print(f"  ❌ Error clearing {table}: {e}")
                    if not self.dry_run:
                        raise

        # Reference data (optional)
        if clear_references:
            reference_tables = [
                ("reference_chamber_settings", "Reference chamber settings"),
                ("test_references", "Test references"),
            ]

            for table, description in reference_tables:
                try:
                    count_before = self.get_row_count(table)
                    if count_before > 0:
                        print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows")
                        # Table name is validated via whitelist
                        deleted = self.execute_sql(f"DELETE FROM {table}")
                        total_deleted += deleted if not self.dry_run else count_before
                        cleared_tables.append(table)
                    else:
                        print(f"  • {table:30s} ({description:35s}): {count_before:4d} rows (already empty)")
                        cleared_tables.append(table)
                except Exception as e:
                    if self.is_corruption_error(e):
                        corrupted_tables.append(table)
                        print(f"  ⚠️  Skipping {table} - database corruption detected: {e}")
                        if skip_corrupted:
                            continue
                        else:
                            raise
                    else:
                        print(f"  ❌ Error clearing {table}: {e}")
                        if not self.dry_run:
                            raise

        if corrupted_tables:
            print(f"\n⚠️  Warning: {len(corrupted_tables)} table(s) could not be cleared due to corruption:")
            for table in corrupted_tables:
                print(f"    - {table}")
        
        if total_deleted > 0 or not corrupted_tables:
            print(f"\n✅ Cleared {total_deleted} rows from calibration & reference data")
        
        # Reset AUTOINCREMENT sequences for cleared tables
        tables_with_autoinc = ["chamber_offsets", "calibration_events", "test_references", "reference_chamber_settings"]
        tables_to_reset = [t for t in cleared_tables if t in tables_with_autoinc]
        if tables_to_reset:
            self.reset_all_sequences(tables_to_reset)

    def reset_state_data(self):
        """Reset state data to initial values."""
        print("\n" + "="*70)
        print("RESETTING: State Data")
        print("="*70)

        # Check current state
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")

        try:
            cursor = self.conn.execute("SELECT * FROM counter_state LIMIT 1")
            state = cursor.fetchone()
            
            if state:
                print(f"  Current counter_state:")
                print(f"    current_counter: {state['current_counter']}")
                print(f"    last_barcode: {state['last_barcode']}")
                print(f"    scan_count: {state['scan_count']}")
            else:
                print("  ⚠️  counter_state table is empty. Creating initial row.")
                # Create initial counter_state row if it doesn't exist
                if not self.dry_run:
                    self.conn.execute("""
                        INSERT INTO counter_state 
                        (id, current_counter, last_barcode, last_reference_id, scan_count, reset_pending, last_updated)
                        VALUES (1, 0, NULL, NULL, 0, 0, CURRENT_TIMESTAMP)
                    """)
        except sqlite3.OperationalError as e:
            if "no such table" in str(e).lower():
                raise RuntimeError("counter_state table does not exist in the database") from e
            raise
        except sqlite3.Error as e:
            raise RuntimeError(f"Failed to read counter_state: {e}") from e

        # Reset counter_state
        sql = """
            UPDATE counter_state 
            SET current_counter = 0,
                last_barcode = NULL,
                last_reference_id = NULL,
                scan_count = 0,
                reset_pending = 0,
                last_updated = CURRENT_TIMESTAMP
            WHERE id = 1
        """
        try:
            self.execute_sql(sql)
            rows_affected = self.conn.execute("SELECT changes()").fetchone()[0] if not self.dry_run else 1
            if rows_affected == 0 and not self.dry_run:
                print("  ⚠️  Warning: No rows were updated in counter_state")
            print(f"\n✅ Reset counter_state to initial values")
        except sqlite3.Error as e:
            raise RuntimeError(f"Failed to reset counter_state: {e}") from e

    def clean_config_data(self, keep_user_ids: List[int] = None, remove_user_ids: List[int] = None,
                         disable_mock: bool = False, enable_login: bool = False):
        """Clean configuration data (users and settings)."""
        print("\n" + "="*70)
        print("CLEANING: Configuration Data")
        print("="*70)

        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")

        # User cleanup
        print("\n📋 User Accounts:")
        try:
            cursor = self.conn.execute("SELECT id, username, role_id, is_active FROM users ORDER BY id")
            users = cursor.fetchall()
        except sqlite3.OperationalError as e:
            if "no such table" in str(e).lower():
                raise RuntimeError("users table does not exist in the database") from e
            raise
        except sqlite3.Error as e:
            raise RuntimeError(f"Failed to read users: {e}") from e

        print(f"  Current users ({len(users)} total):")
        for user in users:
            print(f"    ID {user['id']:2d}: {user['username']:15s} (role_id={user['role_id']}, active={user['is_active']})")

        if remove_user_ids:
            # Remove specific users
            if not remove_user_ids:
                print("  ℹ️  No users to remove (remove_user_ids is empty)")
            else:
                placeholders = ",".join("?" * len(remove_user_ids))
                sql = f"DELETE FROM users WHERE id IN ({placeholders})"
                try:
                    deleted = self.execute_sql(sql, tuple(remove_user_ids))
                    print(f"\n  🗑️  Removed {deleted if not self.dry_run else len(remove_user_ids)} test user(s)")
                except sqlite3.Error as e:
                    raise RuntimeError(f"Failed to remove users: {e}") from e
        elif keep_user_ids:
            # Keep only specified users
            if not keep_user_ids:
                print("  ⚠️  Warning: keep_user_ids is empty. No users will be kept!")
            else:
                placeholders = ",".join("?" * len(keep_user_ids))
                sql = f"DELETE FROM users WHERE id NOT IN ({placeholders})"
                try:
                    deleted = self.execute_sql(sql, tuple(keep_user_ids))
                    print(f"\n  🗑️  Removed {deleted if not self.dry_run else (len(users) - len(keep_user_ids))} user(s), kept {len(keep_user_ids)}")
                except sqlite3.Error as e:
                    raise RuntimeError(f"Failed to remove users: {e}") from e

        # Reset user override statistics
        sql = """
            UPDATE users SET 
                override_count = 0, 
                last_override_date = NULL,
                is_bypassed = 0
        """
        try:
            self.execute_sql(sql)
            print(f"  ✅ Reset override statistics for remaining users")
        except sqlite3.Error as e:
            raise RuntimeError(f"Failed to reset user statistics: {e}") from e

        # System settings updates
        print("\n⚙️  System Settings:")
        if disable_mock:
            sql = "UPDATE system_settings SET setting_value = ? WHERE setting_key = ?"
            try:
                self.execute_sql(sql, ('false', 'use_mock_hardware'))
                print(f"  ✅ Disabled mock hardware (use_mock_hardware = false)")
            except sqlite3.Error as e:
                raise RuntimeError(f"Failed to update mock hardware setting: {e}") from e

        if enable_login:
            sql = "UPDATE system_settings SET setting_value = ? WHERE setting_key = ?"
            try:
                self.execute_sql(sql, ('true', 'require_login'))
                print(f"  ✅ Enabled login requirement (require_login = true)")
            except sqlite3.Error as e:
                raise RuntimeError(f"Failed to update login requirement setting: {e}") from e

        # Show current settings
        try:
            cursor = self.conn.execute(
                "SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN (?, ?)",
                ('use_mock_hardware', 'require_login')
            )
            settings = cursor.fetchall()
            if settings:
                print(f"\n  Current critical settings:")
                for setting in settings:
                    print(f"    {setting['setting_key']:25s} = {setting['setting_value']}")
        except sqlite3.Error as e:
            print(f"  ⚠️  Warning: Could not retrieve system settings: {e}")

    def verify_cleanup(self):
        """Verify cleanup results."""
        print("\n" + "="*70)
        print("VERIFICATION: Cleanup Results")
        print("="*70)

        tables_to_check = [
            "test_runs",
            "chamber_test_results",
            "error_history",
            "scan_history",
            "counter_overrides",
            "sessions",
            "audit_log",
            "calibration_events",
            "chamber_offsets",
            "test_references",
            "reference_chamber_settings",
        ]

        print("\n📊 Table Row Counts:")
        for table in tables_to_check:
            try:
                count = self.get_row_count(table)
                status = "✅" if count == 0 else "⚠️ "
                print(f"  {status} {table:35s}: {count:4d} rows")
            except Exception as e:
                print(f"  ❌ {table:35s}: Error - {e}")

        # Check counter_state
        print("\n📊 Counter State:")
        if self.conn is None:
            print("  ❌ Database connection not available")
        else:
            try:
                cursor = self.conn.execute("SELECT * FROM counter_state LIMIT 1")
                state = cursor.fetchone()
                if state:
                    print(f"  current_counter: {state['current_counter']}")
                    print(f"  last_barcode: {state['last_barcode']}")
                    print(f"  scan_count: {state['scan_count']}")
                else:
                    print("  ⚠️  counter_state table is empty")
            except sqlite3.Error as e:
                print(f"  ❌ Error reading counter_state: {e}")

        # Check users
        print("\n📊 Remaining Users:")
        if self.conn is None:
            print("  ❌ Database connection not available")
        else:
            try:
                cursor = self.conn.execute("SELECT id, username, role_id, is_active FROM users ORDER BY id")
                users = cursor.fetchall()
                if users:
                    for user in users:
                        print(f"  ID {user['id']:2d}: {user['username']:15s} (role_id={user['role_id']}, active={user['is_active']})")
                else:
                    print("  ⚠️  No users found in database")
            except sqlite3.Error as e:
                print(f"  ❌ Error reading users: {e}")

        # Integrity check
        print("\n🔍 Database Integrity:")
        if self.conn is None:
            print("  ❌ Database connection not available")
        else:
            try:
                cursor = self.conn.execute("PRAGMA integrity_check")
                result = cursor.fetchone()
                if result and result[0] == "ok":
                    print("  ✅ Database integrity check passed")
                else:
                    print(f"  ⚠️  Integrity check result: {result[0] if result else 'Unknown'}")
            except sqlite3.Error as e:
                print(f"  ❌ Error during integrity check: {e}")

    def repair_error_history_index(self) -> bool:
        """Repair corrupted error_history index by dropping and recreating it."""
        if self.dry_run:
            print("[DRY RUN] Would repair error_history index")
            return True
        
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")
        
        try:
            print("  🔧 Attempting to repair error_history index...")
            # Drop the corrupted index
            self.conn.execute("DROP INDEX IF EXISTS idx_error_history_chamber")
            self.conn.commit()
            
            # Recreate the index
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_chamber ON error_history(chamber_number)")
            self.conn.commit()
            print("  ✅ Index repaired successfully (dropped and recreated)")
            return True
        except sqlite3.Error as e:
            print(f"  ⚠️  Could not repair index: {e}")
            return False

    def force_clear_error_history(self) -> bool:
        """Force clear error_history by dropping and recreating the table. Use when corruption prevents normal deletion."""
        if self.dry_run:
            print("[DRY RUN] Would force clear error_history by dropping and recreating table")
            return True
        
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")
        
        try:
            # Get the original table schema
            schema_result = self.conn.execute("""
                SELECT sql FROM sqlite_master 
                WHERE type='table' AND name='error_history'
            """).fetchone()
            
            if not schema_result:
                print("  ⚠️  error_history table does not exist")
                return False
            
            original_schema = schema_result[0]
            
            # Drop all indexes first
            indexes = self.conn.execute("""
                SELECT name FROM sqlite_master 
                WHERE type='index' AND tbl_name='error_history' AND sql IS NOT NULL
            """).fetchall()
            
            for (index_name,) in indexes:
                try:
                    self.conn.execute(f"DROP INDEX IF EXISTS {index_name}")
                except:
                    pass  # Ignore errors dropping indexes
            
            # Drop the table
            self.conn.execute("DROP TABLE IF EXISTS error_history")
            self.conn.commit()
            
            # Recreate the table using the original schema
            self.conn.execute(original_schema)
            self.conn.commit()
            
            # Recreate all indexes
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_timestamp ON error_history(timestamp DESC)")
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_test_id ON error_history(test_id)")
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_severity ON error_history(severity)")
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_phase ON error_history(phase)")
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_error_history_chamber ON error_history(chamber_number)")
            self.conn.commit()
            
            print("  ✅ Table dropped and recreated successfully - all data cleared")
            return True
        except sqlite3.Error as e:
            print(f"  ⚠️  Could not force clear table: {e}")
            return False

    def attempt_repair(self) -> bool:
        """Attempt to repair database using VACUUM. Returns True if successful."""
        if self.dry_run:
            print("[DRY RUN] Would attempt VACUUM repair")
            return True
        
        if self.conn is None:
            raise RuntimeError("Database connection not established. Call connect() first.")
        
        try:
            print("\n🔧 Attempting to repair database using VACUUM...")
            # Close connection before VACUUM (required for some SQLite operations)
            db_path_str = str(self.db_path)
            self.close()
            
            # Reopen connection and run VACUUM
            self.connect()
            self.conn.execute("VACUUM")
            self.conn.commit()
            print("✅ VACUUM completed successfully")
            
            # Check if error_history index corruption is mentioned in integrity check
            is_ok, message = self.check_integrity()
            if "idx_error_history_chamber" in message.lower():
                print("  ⚠️  error_history index corruption detected, attempting to repair...")
                if self.repair_error_history_index():
                    # Re-check integrity
                    is_ok, message = self.check_integrity()
            
            if is_ok:
                print("✅ Database integrity check passed after repair")
                return True
            else:
                print(f"⚠️  Database still shows issues after repair: {message}")
                return False
        except sqlite3.Error as e:
            print(f"❌ VACUUM repair failed: {e}")
            # Reconnect if we closed the connection
            if self.conn is None:
                self.connect()
            return False

    def run_cleanup(self, test_data: bool = False, calibration: bool = False,
                   state: bool = False, config: bool = False,
                   keep_user_ids: List[int] = None, remove_user_ids: List[int] = None,
                   disable_mock: bool = False, enable_login: bool = False,
                   attempt_repair_on_corruption: bool = True):
        """Run cleanup operations based on selected options."""
        try:
            self.connect()

            # Check database integrity before starting
            print("\n" + "="*70)
            print("DATABASE INTEGRITY CHECK")
            print("="*70)
            is_ok, message = self.check_integrity()
            if is_ok:
                print(f"✅ {message}")
            else:
                print(f"⚠️  {message}")
                if attempt_repair_on_corruption and not self.dry_run:
                    print("\n⚠️  Database corruption detected. Attempting repair...")
                    if self.attempt_repair():
                        print("✅ Repair successful, continuing with cleanup")
                    else:
                        print("⚠️  Repair attempt completed but issues remain. Continuing with cleanup (corrupted tables will be skipped).")
                else:
                    print("\n⚠️  Database corruption detected. Corrupted tables will be skipped during cleanup.")

            # Create backup
            if not self.dry_run:
                self.create_backup()

            # Begin transaction
            if not self.dry_run:
                self.conn.execute("BEGIN TRANSACTION")

            try:
                # Execute cleanup operations
                if test_data:
                    self.clear_test_data(skip_corrupted=True)

                if calibration:
                    self.clear_calibration_data(skip_corrupted=True)

                if state:
                    self.reset_state_data()

                if config:
                    self.clean_config_data(
                        keep_user_ids=keep_user_ids,
                        remove_user_ids=remove_user_ids,
                        disable_mock=disable_mock,
                        enable_login=enable_login
                    )

                # Verify cleanup
                self.verify_cleanup()

                # Commit or rollback
                if not self.dry_run:
                    print("\n" + "="*70)
                    print("COMMITTING CHANGES")
                    print("="*70)
                    try:
                        self.conn.commit()
                        print("✅ Changes committed successfully")
                    except sqlite3.Error as e:
                        raise RuntimeError(f"Failed to commit transaction: {e}") from e
                else:
                    print("\n" + "="*70)
                    print("DRY RUN COMPLETE - No changes were made")
                    print("="*70)

            except Exception as e:
                if not self.dry_run:
                    print(f"\n❌ Error during cleanup: {e}")
                    print("🔄 Rolling back changes...")
                    try:
                        self.conn.rollback()
                        print("✅ Rollback complete")
                    except sqlite3.Error as rollback_error:
                        print(f"⚠️  Warning: Rollback failed: {rollback_error}")
                raise

        finally:
            self.close()


def parse_user_ids(ids_str: str) -> List[int]:
    """Parse comma-separated user IDs."""
    if not ids_str:
        return []
    try:
        ids = [int(id.strip()) for id in ids_str.split(",") if id.strip()]
        if not ids:
            raise ValueError("No valid user IDs found after parsing")
        return ids
    except ValueError as e:
        raise ValueError(f"Invalid user IDs format: {ids_str}. Expected comma-separated integers. Error: {e}") from e


def main():
    parser = argparse.ArgumentParser(
        description="Pre-Delivery Database Cleanup Script",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__
    )

    # Category options
    parser.add_argument(
        "--test-data",
        action="store_true",
        help="Clear test & operational data (test_runs, error_history, sessions, etc.)"
    )
    parser.add_argument(
        "--calibration",
        action="store_true",
        help="Clear calibration & reference data (calibration_events, test_references, etc.)"
    )
    parser.add_argument(
        "--state",
        action="store_true",
        help="Reset state data (counter_state)"
    )
    parser.add_argument(
        "--config",
        action="store_true",
        help="Clean configuration data (users, system_settings)"
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Clear all categories (equivalent to all flags)"
    )

    # Safety options
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show what would be done without making changes"
    )
    parser.add_argument(
        "--no-backup",
        action="store_true",
        help="Skip automatic backup creation (NOT RECOMMENDED)"
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Skip confirmation prompt (automatically confirm)"
    )

    # Database path
    script_dir = Path(__file__).parent
    default_db_path = script_dir.parent / "data" / "techmac_unified.db"
    parser.add_argument(
        "--db-path",
        type=str,
        default=str(default_db_path),
        help=f"Path to database file (default: {default_db_path})"
    )

    # User management
    parser.add_argument(
        "--keep-users",
        type=str,
        default="1,2,3,4",
        help="Comma-separated user IDs to keep (default: 1,2,3,4 for admin, maintenance, operator, quality)"
    )
    parser.add_argument(
        "--remove-users",
        type=str,
        help="Comma-separated user IDs to remove (overrides --keep-users)"
    )

    # System settings
    parser.add_argument(
        "--disable-mock",
        action="store_true",
        help="Disable mock hardware in system settings (CRITICAL for production)"
    )
    parser.add_argument(
        "--enable-login",
        action="store_true",
        help="Enable login requirement in system settings"
    )

    args = parser.parse_args()

    # Determine which categories to process
    if args.all:
        test_data = calibration = state = config = True
    else:
        test_data = args.test_data
        calibration = args.calibration
        state = args.state
        config = args.config

    # Check if at least one category is selected
    if not any([test_data, calibration, state, config]):
        print("❌ Error: No cleanup category selected.")
        print("   Use --test-data, --calibration, --state, --config, or --all")
        parser.print_help()
        sys.exit(1)

    # Parse user IDs
    try:
        keep_user_ids = parse_user_ids(args.keep_users) if not args.remove_users else None
        remove_user_ids = parse_user_ids(args.remove_users) if args.remove_users else None
    except ValueError as e:
        print(f"❌ Error: {e}")
        sys.exit(1)

    # Print summary
    print("="*70)
    print("PRE-DELIVERY DATABASE CLEANUP")
    print("="*70)
    print(f"Database: {args.db_path}")
    print(f"Dry Run: {'Yes' if args.dry_run else 'No'}")
    print(f"Backup: {'Skipped' if args.no_backup else 'Automatic'}")
    print("\nSelected Categories:")
    if test_data:
        print("  ✅ Test & Operational Data")
    if calibration:
        print("  ✅ Calibration & Reference Data")
    if state:
        print("  ✅ State Data")
    if config:
        print("  ✅ Configuration Data")
    print("="*70)

    if not args.dry_run and not args.yes:
        try:
            response = input("\n⚠️  This will modify the database. Continue? (yes/no): ")
            if response.lower() not in ["yes", "y"]:
                print("❌ Cleanup cancelled.")
                sys.exit(0)
        except (EOFError, KeyboardInterrupt):
            print("\n❌ Cleanup cancelled (interrupted).")
            sys.exit(0)

    # Run cleanup
    try:
        cleanup = DatabaseCleanup(
            db_path=args.db_path,
            dry_run=args.dry_run,
            no_backup=args.no_backup
        )

        cleanup.run_cleanup(
            test_data=test_data,
            calibration=calibration,
            state=state,
            config=config,
            keep_user_ids=keep_user_ids,
            remove_user_ids=remove_user_ids,
            disable_mock=args.disable_mock,
            enable_login=args.enable_login
        )

        print("\n" + "="*70)
        print("✅ CLEANUP COMPLETE")
        print("="*70)
        if cleanup.backup_path:
            print(f"📦 Backup saved at: {cleanup.backup_path}")

    except KeyboardInterrupt:
        print("\n\n❌ Cleanup interrupted by user.")
        sys.exit(130)
    except Exception as e:
        print(f"\n❌ Error: {e}")
        import traceback
        if args.dry_run or os.getenv("DEBUG"):
            traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
