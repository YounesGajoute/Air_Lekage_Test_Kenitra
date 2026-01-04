# Pre-Delivery Cleanup Script Usage Guide

## Overview

The `pre_delivery_cleanup.py` script provides a safe, flexible way to clear database contents before delivering the application to the customer. It supports selective cleanup by category and includes safety features like automatic backups and dry-run mode.

## Quick Start

```bash
# Show help
python3 scripts/pre_delivery_cleanup.py --help

# Dry-run to see what would be done
python3 scripts/pre_delivery_cleanup.py --all --dry-run

# Clear all categories (with backup)
python3 scripts/pre_delivery_cleanup.py --all

# Clear only test data
python3 scripts/pre_delivery_cleanup.py --test-data

# Clear test data and calibration data
python3 scripts/pre_delivery_cleanup.py --test-data --calibration
```

## Category Options

### 1. Test & Operational Data (`--test-data`)

Clears:
- `test_runs` - Test execution records
- `chamber_test_results` - Individual chamber results
- `error_history` - Error logs
- `audit_log` - Audit trail
- `scan_history` - Barcode scan history
- `counter_overrides` - Counter override records
- `sessions` - User sessions

**Example:**
```bash
python3 scripts/pre_delivery_cleanup.py --test-data
```

### 2. Calibration & Reference Data (`--calibration`)

Clears:
- `calibration_events` - Calibration events
- `chamber_offsets` - Calibration offsets
- `test_references` - Test references (if demo data)
- `reference_chamber_settings` - Reference settings

**Example:**
```bash
python3 scripts/pre_delivery_cleanup.py --calibration
```

### 3. State Data (`--state`)

Resets:
- `counter_state` - Resets counter to 0, clears barcode and reference

**Example:**
```bash
python3 scripts/pre_delivery_cleanup.py --state
```

### 4. Configuration Data (`--config`)

Cleans:
- `users` - Removes test accounts (keeps admin + standard accounts by default)
- `system_settings` - Updates critical settings (if flags provided)

**Example:**
```bash
python3 scripts/pre_delivery_cleanup.py --config
```

## Common Usage Patterns

### Full Cleanup Before Delivery

```bash
# Step 1: Dry-run to review
python3 scripts/pre_delivery_cleanup.py --all --dry-run

# Step 2: Execute with all safety features
python3 scripts/pre_delivery_cleanup.py --all --disable-mock
```

### Selective Cleanup

```bash
# Clear only test data
python3 scripts/pre_delivery_cleanup.py --test-data

# Clear test data and reset state
python3 scripts/pre_delivery_cleanup.py --test-data --state

# Clear calibration and reset state
python3 scripts/pre_delivery_cleanup.py --calibration --state
```

### Custom User Management

```bash
# Keep only admin (ID 1)
python3 scripts/pre_delivery_cleanup.py --config --keep-users 1

# Keep admin, maintenance, operator (IDs 1, 2, 3)
python3 scripts/pre_delivery_cleanup.py --config --keep-users 1,2,3

# Remove specific test users
python3 scripts/pre_delivery_cleanup.py --config --remove-users 5,8,9,10,11
```

### Production Settings

```bash
# Disable mock hardware (CRITICAL for production)
python3 scripts/pre_delivery_cleanup.py --config --disable-mock

# Enable login requirement
python3 scripts/pre_delivery_cleanup.py --config --enable-login

# Both
python3 scripts/pre_delivery_cleanup.py --config --disable-mock --enable-login
```

## Safety Features

### Automatic Backup

By default, the script creates a timestamped backup before making changes:
- Backup location: `data/techmac_unified_backup_YYYYMMDD_HHMMSS.db`
- To skip backup: `--no-backup` (NOT RECOMMENDED)

### Dry-Run Mode

Test what would be done without making changes:
```bash
python3 scripts/pre_delivery_cleanup.py --all --dry-run
```

### Transaction Safety

All operations run in a transaction:
- If any error occurs, changes are automatically rolled back
- Changes are only committed if all operations succeed

### Verification

After cleanup, the script automatically:
- Shows row counts for all cleared tables
- Displays remaining users
- Checks counter state
- Runs database integrity check

## Options Reference

| Option | Description |
|--------|-------------|
| `--test-data` | Clear test & operational data |
| `--calibration` | Clear calibration & reference data |
| `--state` | Reset state data |
| `--config` | Clean configuration data |
| `--all` | Clear all categories |
| `--dry-run` | Show what would be done without making changes |
| `--no-backup` | Skip automatic backup (NOT RECOMMENDED) |
| `--db-path PATH` | Path to database file (default: `data/techmac_unified.db`) |
| `--keep-users IDS` | Comma-separated user IDs to keep (default: `1,2,3,4`) |
| `--remove-users IDS` | Comma-separated user IDs to remove (overrides `--keep-users`) |
| `--disable-mock` | Disable mock hardware in system settings |
| `--enable-login` | Enable login requirement in system settings |

## Default Behavior

- **User cleanup**: Keeps users with IDs 1, 2, 3, 4 (admin, maintenance, operator, quality)
- **Test users removed**: IDs 5, 8, 9, 10, 11 (abc, ynsp, ynsq, yns, aaaaa)
- **Backup**: Created automatically with timestamp
- **Transaction**: All changes in a single transaction

## Workflow Example

```bash
# 1. Review what will be done
python3 scripts/pre_delivery_cleanup.py --all --dry-run

# 2. Review the output, check table counts

# 3. Execute cleanup with production settings
python3 scripts/pre_delivery_cleanup.py --all --disable-mock --enable-login

# 4. Verify results (script shows verification automatically)

# 5. Test the application to ensure everything works
```

## Troubleshooting

### Database Not Found
```
Error: Database file not found: /path/to/database.db
```
**Solution**: Check the database path or use `--db-path` to specify the correct location.

### Permission Denied
```
Error: Permission denied
```
**Solution**: Ensure you have read/write permissions for the database file and directory.

### Foreign Key Constraint Error
```
Error: FOREIGN KEY constraint failed
```
**Solution**: The script handles foreign keys automatically by deleting child tables first. If this error occurs, check the database schema.

## Related Documentation

- `PRE_DELIVERY_CLEANUP_GUIDE.md` - Detailed guide on what needs to be cleared
- `pre_delivery_cleanup.sql` - SQL-only version of the cleanup script

