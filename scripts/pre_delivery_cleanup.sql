-- ============================================================================
-- Pre-Delivery Database Cleanup Script
-- Generated: 2025-12-20
-- Purpose: Clear test/development data before customer delivery
-- WARNING: Review this script carefully before execution!
-- 
-- IMPORTANT STEPS BEFORE RUNNING:
-- 1. Create a full backup of the database
-- 2. Review test_references table - are they demo data or customer-specific?
-- 3. Review users table - which accounts to keep?
-- 4. Review system_settings - update customer-specific values
-- 5. Test on a copy first
-- ============================================================================

BEGIN TRANSACTION;

-- ============================================================================
-- STEP 1: MUST CLEAR - Test and operational data
-- ============================================================================

-- Clear all test runs and results
DELETE FROM chamber_test_results;
DELETE FROM test_runs;

-- Clear error history
DELETE FROM error_history;

-- Clear audit logs
DELETE FROM audit_log;

-- Clear scan history
DELETE FROM scan_history;

-- Clear counter overrides
DELETE FROM counter_overrides;

-- Clear all user sessions (force fresh login)
DELETE FROM sessions;

-- ============================================================================
-- STEP 2: SHOULD CLEAR - Calibration and reference data
-- ============================================================================

-- Clear calibration data (customer should perform their own calibration)
DELETE FROM chamber_offsets;
DELETE FROM calibration_events;

-- Clear test references (ONLY if they are demo/test data)
-- ⚠️ REVIEW FIRST: If test_references contain customer-specific configs, COMMENT OUT these lines
-- Current references include: EBA0, AEBA, REF1-REF8 (appear to be demo data)
DELETE FROM reference_chamber_settings;
DELETE FROM test_references;

-- ============================================================================
-- STEP 3: RESET - Counter state
-- ============================================================================

-- Reset counter to 0
UPDATE counter_state 
SET current_counter = 0,
    last_barcode = NULL,
    last_reference_id = NULL,
    scan_count = 0,
    reset_pending = 0,
    last_updated = CURRENT_TIMESTAMP;

-- ============================================================================
-- STEP 4: REVIEW REQUIRED - User accounts
-- ============================================================================

-- Option A: Keep only admin (most conservative)
-- DELETE FROM users WHERE id NOT IN (1);

-- Option B: Keep admin + standard accounts (recommended)
-- Keep: admin (1), maintenance (2), operator (3), quality (4)
-- Remove: abc (5), ynsp (8), ynsq (9), yns (10), aaaaa (11)
DELETE FROM users WHERE id IN (5, 8, 9, 10, 11);

-- Reset override statistics for remaining users
UPDATE users SET 
    override_count = 0, 
    last_override_date = NULL,
    is_bypassed = 0;

-- ============================================================================
-- STEP 5: REVIEW REQUIRED - System Settings
-- ============================================================================

-- ⚠️ CRITICAL: Disable mock hardware for production
UPDATE system_settings SET setting_value = 'false' WHERE setting_key = 'use_mock_hardware';

-- ⚠️ REVIEW: Update label settings with customer information
-- Current contains "LEAR - KENITRA" and "Body V216 L2" - update as needed
-- UPDATE system_settings SET setting_value = '{"customer":"CUSTOMER_NAME",...}' WHERE setting_key = 'label_settings';

-- ⚠️ REVIEW: Enable login requirement for production (if desired)
-- UPDATE system_settings SET setting_value = 'true' WHERE setting_key = 'require_login';

-- ============================================================================
-- STEP 6: Verify cleanup
-- ============================================================================

SELECT 'test_runs' as table_name, COUNT(*) as remaining_rows FROM test_runs
UNION ALL SELECT 'chamber_test_results', COUNT(*) FROM chamber_test_results
UNION ALL SELECT 'error_history', COUNT(*) FROM error_history
UNION ALL SELECT 'scan_history', COUNT(*) FROM scan_history
UNION ALL SELECT 'counter_overrides', COUNT(*) FROM counter_overrides
UNION ALL SELECT 'sessions', COUNT(*) FROM sessions
UNION ALL SELECT 'audit_log', COUNT(*) FROM audit_log
UNION ALL SELECT 'calibration_events', COUNT(*) FROM calibration_events
UNION ALL SELECT 'chamber_offsets', COUNT(*) FROM chamber_offsets
UNION ALL SELECT 'test_references', COUNT(*) FROM test_references
UNION ALL SELECT 'reference_chamber_settings', COUNT(*) FROM reference_chamber_settings;

-- ============================================================================
-- STEP 7: Verify database integrity
-- ============================================================================

PRAGMA integrity_check;

-- ============================================================================
-- STEP 8: Verify counter reset
-- ============================================================================

SELECT * FROM counter_state;

-- ============================================================================
-- STEP 9: Verify remaining users
-- ============================================================================

SELECT id, username, role_id, is_active FROM users ORDER BY id;

-- ============================================================================
-- COMMIT TRANSACTION
-- ============================================================================

-- Review all output above before committing
-- If everything looks correct, uncomment the COMMIT line below:
-- COMMIT;

-- If you need to rollback, use:
-- ROLLBACK;

