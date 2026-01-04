import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import ExcelJS from 'exceljs';
import GlobalCounterManager from '../services/GlobalCounterManager';
import { CHAMBER_COUNT } from '../constants/chamberCount';
import { loadTestTimeoutsConfig } from '../config/TestTimeoutsConfig';

export class DatabaseManager {
  private db: Database.Database;
  private dbPath: string;
  private readonly CURRENT_VERSION = 1;
  private globalCounterManager: GlobalCounterManager | null = null;
  private lastCounterManagerConfig: { referenceIdLength: number; counterLength: number } | null = null;

  constructor(dbPath?: string) {
    if (dbPath) {
      this.dbPath = dbPath;
    } else {
      // Use project's data directory instead of Electron userData
      // Get project root: from dist/main/database/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const dataDir = path.join(projectRoot, 'data');
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      this.dbPath = path.join(dataDir, 'techmac_unified.db');
    }

    // Check if database file exists, if not it will be created
    const dbExists = fs.existsSync(this.dbPath);
    if (!dbExists) {
      console.log(`Database file does not exist at ${this.dbPath}. Creating new database...`);
    }

    // Create database connection (better-sqlite3 will create the file if it doesn't exist)
    try {
      this.db = new Database(this.dbPath);
      console.log(`Database initialized at: ${this.dbPath}`);
      
      // GlobalCounterManager will be created on-demand with current settings
      // (not in constructor because settings may not be loaded yet)
      
      // Initialize database schema and data
      this.initDatabase();
      
      if (!dbExists) {
        console.log('New database created and initialized successfully.');
      }
    } catch (error) {
      console.error('Failed to initialize database:', error);
      throw error;
    }
  }

  /**
   * Get or create GlobalCounterManager instance with current settings
   * Creates new instance if settings changed or doesn't exist yet
   */
  private getGlobalCounterManager(): GlobalCounterManager {
    try {
      // Get current settings (use synchronous method to avoid async in synchronous contexts)
      const settings = this.getSystemSettingsSync();
      
      // Default values if not set: 5 for reference ID, 5 for counter (5+5=10 format)
      const referenceIdLength = settings.sequential_barcode_reference_id_length || 5;
      const counterLength = settings.sequential_barcode_counter_length || 5;

      // Check if we need to create/update the instance
      if (!this.globalCounterManager || 
          !this.lastCounterManagerConfig ||
          this.lastCounterManagerConfig.referenceIdLength !== referenceIdLength ||
          this.lastCounterManagerConfig.counterLength !== counterLength) {
        
        this.globalCounterManager = new GlobalCounterManager(referenceIdLength, counterLength);
        this.lastCounterManagerConfig = { referenceIdLength, counterLength };
        console.log(`[DatabaseManager] Created GlobalCounterManager with config: refIdLength=${referenceIdLength}, counterLength=${counterLength}`);
      }

      return this.globalCounterManager;
    } catch (error) {
      console.error('[DatabaseManager] Error getting GlobalCounterManager, using defaults:', error);
      // Fallback to defaults if settings read fails (5+5=10 format)
      if (!this.globalCounterManager || !this.lastCounterManagerConfig) {
        this.globalCounterManager = new GlobalCounterManager(5, 5);
        this.lastCounterManagerConfig = { referenceIdLength: 5, counterLength: 5 };
      }
      return this.globalCounterManager;
    }
  }

  /**
   * Synchronous version of getSystemSettings for use in synchronous contexts
   * Returns cached settings or reads from database synchronously
   */
  private getSystemSettingsSync(): any {
    try {
      const settings = this.db
        .prepare('SELECT setting_key, setting_value, setting_type FROM system_settings')
        .all() as Array<{ setting_key: string; setting_value: string; setting_type: string }>;
      
      const result: any = {};
      settings.forEach((s) => {
        try {
          if (s.setting_type === 'json') {
            result[s.setting_key] = JSON.parse(s.setting_value);
          } else if (s.setting_type === 'integer') {
            result[s.setting_key] = parseInt(s.setting_value, 10);
          } else if (s.setting_type === 'float') {
            result[s.setting_key] = parseFloat(s.setting_value);
          } else if (s.setting_type === 'boolean') {
            result[s.setting_key] = s.setting_value === 'true';
          } else {
            result[s.setting_key] = s.setting_value;
          }
        } catch {
          result[s.setting_key] = s.setting_value;
        }
      });
      
      return result;
    } catch (error) {
      console.error('Error reading system settings synchronously:', error);
      return {};
    }
  }

  private initDatabase() {
    // Enable foreign keys
    this.db.pragma('foreign_keys = ON');

    // Check if database exists and has tables (before creating)
    const tablesBefore = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .all() as Array<{ name: string }>;

    // Always create tables first (using IF NOT EXISTS, so it's safe)
    // This ensures schema is up-to-date even if database already exists
    this.createTables();

    // Now check version and migrate if needed (after tables are created)
    const currentVersion = this.getDatabaseVersion();
    if (currentVersion < this.CURRENT_VERSION) {
      // Migrate database asynchronously - use then/catch since initDatabase is synchronous
      this.migrateDatabase(currentVersion, this.CURRENT_VERSION).catch((error) => {
        console.error('Error during database migration:', error);
      });
    } else if (currentVersion === this.CURRENT_VERSION && tablesBefore.length > 0) {
      console.log('Database is up to date');
      // Still check if default data needs to be inserted
      this.checkAndInsertDefaultData();
      return;
    }

    // Only insert default data if database was new (no tables existed before)
    if (tablesBefore.length === 0) {
      this.insertDefaultData();
    } else {
      this.checkAndInsertDefaultData();
    }
  }

  private checkAndInsertDefaultData() {
    // Check if default data exists, if not insert it
    try {
      const roleCount = this.db.prepare('SELECT COUNT(*) as count FROM roles').get() as { count: number };
      if (roleCount && roleCount.count === 0) {
        this.insertDefaultData();
      } else {
        // Default data exists, but ensure admin user is marked as bypassed
        // This handles cases where database was created before bypassed feature was added
        this.ensureAdminBypassed();
      }
    } catch (error) {
      // If roles table doesn't exist yet (shouldn't happen, but safe guard)
      console.warn('Error checking for default data:', error);
    }
  }
  
  /**
   * Ensure the default admin user (username: 'admin') is marked as bypassed
   * and no other users have bypassed status
   */
  private ensureAdminBypassed() {
    try {
      // Check if is_bypassed column exists
      const columns = this.db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
      const hasBypassedColumn = columns.some(col => col.name === 'is_bypassed');
      
      if (!hasBypassedColumn) {
        // Column doesn't exist yet, it will be added by createTables()
        return;
      }
      
      // Ensure admin user is marked as bypassed
      const updateAdminBypass = this.db.prepare(
        'UPDATE users SET is_bypassed = 1 WHERE username = ? AND role_id = 1'
      );
      updateAdminBypass.run('admin');
      
      // Security: Ensure no other users have bypassed status (only admin should have it)
      const clearOtherBypassed = this.db.prepare(
        'UPDATE users SET is_bypassed = 0 WHERE username != ? AND is_bypassed = 1'
      );
      clearOtherBypassed.run('admin');
    } catch (error) {
      console.warn('Error ensuring admin bypassed status:', error);
    }
  }

  private createTables() {
    // Create core tables
    this.createCoreTables();
    this.createReferenceTables();
    this.createCalibrationTables();
    this.createTestResultTables();
    this.createConfigurationTables();
    this.createUtilityTables();
    this.createCounterTables();
  }

  private createCoreTables() {
    // Create roles table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role_name TEXT UNIQUE NOT NULL,
        level INTEGER NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CHECK (role_name IN ('ADMIN', 'MAINTENANCE', 'OPERATOR', 'QUALITY', 'NONE'))
      )
    `);

    // Create users table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        id_number TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role_id INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_login TIMESTAMP,
        created_by INTEGER,
        quality_level INTEGER DEFAULT 0,
        override_count INTEGER DEFAULT 0,
        last_override_date TIMESTAMP,
        FOREIGN KEY (role_id) REFERENCES roles(id),
        FOREIGN KEY (created_by) REFERENCES users(id),
        CHECK (username != ''),
        CHECK (id_number != '')
      )
    `);

    // Add quality fields to existing users table if they don't exist
    try {
      const columns = this.db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
      const columnNames = columns.map(col => col.name);
      
      if (!columnNames.includes('quality_level')) {
        this.db.exec('ALTER TABLE users ADD COLUMN quality_level INTEGER DEFAULT 0');
      }
      if (!columnNames.includes('override_count')) {
        this.db.exec('ALTER TABLE users ADD COLUMN override_count INTEGER DEFAULT 0');
      }
      if (!columnNames.includes('last_override_date')) {
        this.db.exec('ALTER TABLE users ADD COLUMN last_override_date TIMESTAMP');
      }
      if (!columnNames.includes('is_bypassed')) {
        this.db.exec('ALTER TABLE users ADD COLUMN is_bypassed INTEGER DEFAULT 0');
      }
    } catch (error) {
      console.warn('Could not add quality fields to users table:', error);
    }

    // Create role_permissions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS role_permissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role_id INTEGER NOT NULL,
        permission_type TEXT NOT NULL,
        permission_value TEXT NOT NULL,
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
        UNIQUE (role_id, permission_type)
      )
    `);

    // Create sessions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        session_token TEXT UNIQUE NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP NOT NULL,
        last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_active INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Create audit_log table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        user_id INTEGER,
        username TEXT,
        event_type TEXT NOT NULL,
        event_category TEXT NOT NULL,
        event_details TEXT,
        success INTEGER NOT NULL DEFAULT 1,
        ip_address TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        CHECK (event_type != ''),
        CHECK (event_category IN ('AUTH', 'TEST', 'CALIBRATION', 'SETTINGS', 'REFERENCE', 'SYSTEM'))
      )
    `);

    // Create indexes
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_users_active ON users(is_active)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON role_permissions(role_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(session_token)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_active ON sessions(is_active, expires_at)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log(timestamp)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_audit_category ON audit_log(event_category)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_audit_type ON audit_log(event_type)');
  }

  private createReferenceTables() {
    // Migrate old references table if it exists
    this.migrateReferencesTable();

    // Create test_references table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS test_references (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT UNIQUE NOT NULL,
        description TEXT,
        test_duration INTEGER NOT NULL DEFAULT 90,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_by INTEGER,
        last_used TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_active INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CHECK (barcode != ''),
        CHECK (test_duration > 0)
      )
    `);

    // Create reference_chamber_settings table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS reference_chamber_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_id INTEGER NOT NULL,
        chamber_number INTEGER NOT NULL,
        pressure_target REAL NOT NULL DEFAULT 150.0,
        pressure_threshold REAL NOT NULL DEFAULT 5.0,
        pressure_tolerance REAL NOT NULL DEFAULT 2.0,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (reference_id) REFERENCES test_references(id) ON DELETE CASCADE,
        UNIQUE (reference_id, chamber_number),
        CHECK (chamber_number >= 1 AND chamber_number <= 3),
        CHECK (pressure_target >= 0),
        CHECK (pressure_threshold >= 0),
        CHECK (pressure_tolerance >= 0)
      )
    `);

    // Create indexes
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_references_barcode ON test_references(barcode)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_references_active ON test_references(is_active)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_references_last_used ON test_references(last_used)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_ref_chamber_reference ON reference_chamber_settings(reference_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_ref_chamber_number ON reference_chamber_settings(chamber_number)');
  }

  private createCalibrationTables() {
    // Create calibration_events table first
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS calibration_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        performed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        performed_by INTEGER,
        calibration_type TEXT NOT NULL DEFAULT 'offset',
        notes TEXT,
        FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE SET NULL,
        CHECK (calibration_type IN ('offset', 'full', 'verification'))
      )
    `);

    // Create chamber_offsets table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chamber_offsets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        calibration_event_id INTEGER,
        chamber_number INTEGER NOT NULL,
        offset_value REAL NOT NULL,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_active INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (calibration_event_id) REFERENCES calibration_events(id) ON DELETE SET NULL,
        CHECK (chamber_number >= 1 AND chamber_number <= 3),
        CHECK (offset_value BETWEEN -100.0 AND 100.0)
      )
    `);

    // Migrate old calibration table if it exists (after new tables are created)
    this.migrateCalibrationTable();

    // Create indexes
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_calibration_timestamp ON calibration_events(performed_at)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_calibration_user ON calibration_events(performed_by)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_offsets_chamber ON chamber_offsets(chamber_number)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_offsets_active ON chamber_offsets(chamber_number, is_active)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_offsets_event ON chamber_offsets(calibration_event_id)');
  }

  private createTestResultTables() {
    // Create test_runs table first
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS test_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        operator_id TEXT NOT NULL,
        reference_id INTEGER,
        reference_barcode TEXT,
        barcode TEXT,
        counter_value INTEGER,
        counter_override INTEGER NOT NULL DEFAULT 0,
        override_reason TEXT,
        test_mode TEXT NOT NULL DEFAULT 'manual',
        test_duration INTEGER NOT NULL,
        overall_result INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        exported INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (reference_id) REFERENCES test_references(id) ON DELETE SET NULL,
        CHECK (test_mode IN ('manual', 'reference', 'sequential', 'calibration')),
        CHECK (test_duration > 0)
      )
    `);
    
    // Migrate existing operator_id from INTEGER (user.id) to TEXT (user.id_number)
    try {
      const columns = this.db.prepare("PRAGMA table_info(test_runs)").all() as Array<{ name: string; type: string }>;
      const operatorIdColumn = columns.find(col => col.name === 'operator_id');
      
      // If operator_id is INTEGER, migrate it to TEXT with id_number values
      if (operatorIdColumn && operatorIdColumn.type.toUpperCase().includes('INTEGER')) {
        console.log('Migrating operator_id from INTEGER to TEXT (id_number)...');
        
        // Create a temporary table with the new schema
        this.db.exec(`
          CREATE TABLE test_runs_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            operator_id TEXT NOT NULL,
            reference_id INTEGER,
            reference_barcode TEXT,
            barcode TEXT,
            counter_value INTEGER,
            counter_override INTEGER NOT NULL DEFAULT 0,
            override_reason TEXT,
            test_mode TEXT NOT NULL DEFAULT 'manual',
            test_duration INTEGER NOT NULL,
            overall_result INTEGER NOT NULL DEFAULT 0,
            notes TEXT,
            exported INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (reference_id) REFERENCES test_references(id) ON DELETE SET NULL,
            CHECK (test_mode IN ('manual', 'reference', 'sequential', 'calibration')),
            CHECK (test_duration > 0)
          )
        `);
        
        // Migrate data: convert user.id to user.id_number
        this.db.exec(`
          INSERT INTO test_runs_new 
          SELECT 
            tr.id,
            tr.timestamp,
            COALESCE(u.id_number, CAST(tr.operator_id AS TEXT)) as operator_id,
            tr.reference_id,
            tr.reference_barcode,
            tr.barcode,
            tr.counter_value,
            tr.counter_override,
            tr.override_reason,
            tr.test_mode,
            tr.test_duration,
            tr.overall_result,
            tr.notes,
            tr.exported
          FROM test_runs tr
          LEFT JOIN users u ON tr.operator_id = u.id
        `);
        
        // Drop old table and rename new one
        this.db.exec('DROP TABLE test_runs');
        this.db.exec('ALTER TABLE test_runs_new RENAME TO test_runs');
        
        // Recreate indexes
        this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_timestamp ON test_runs(timestamp)');
        this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_operator ON test_runs(operator_id)');
        this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_reference ON test_runs(reference_id)');
        this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_barcode ON test_runs(reference_barcode)');
        this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_result ON test_runs(overall_result)');
        
        console.log('Migration completed: operator_id now uses id_number (TEXT)');
      }
    } catch (error) {
      console.warn('Error migrating operator_id column:', error);
    }

    // Add counter fields to existing test_runs table if they don't exist
    try {
      const columns = this.db.prepare("PRAGMA table_info(test_runs)").all() as Array<{ name: string }>;
      const columnNames = columns.map(col => col.name);
      
      if (!columnNames.includes('barcode')) {
        this.db.exec('ALTER TABLE test_runs ADD COLUMN barcode TEXT');
      }
      if (!columnNames.includes('counter_value')) {
        this.db.exec('ALTER TABLE test_runs ADD COLUMN counter_value INTEGER');
      }
      if (!columnNames.includes('counter_override')) {
        this.db.exec('ALTER TABLE test_runs ADD COLUMN counter_override INTEGER NOT NULL DEFAULT 0');
      }
      if (!columnNames.includes('override_reason')) {
        this.db.exec('ALTER TABLE test_runs ADD COLUMN override_reason TEXT');
      }
      if (!columnNames.includes('operator_username')) {
        this.db.exec('ALTER TABLE test_runs ADD COLUMN operator_username TEXT');
      }
      
      // Update CHECK constraint to include 'sequential' mode if needed
      // Note: SQLite doesn't support modifying CHECK constraints, so we'll handle validation in application code
    } catch (error) {
      console.warn('Could not add counter fields to test_runs table:', error);
    }

    // Migrate old test_results table if it exists (after test_runs is created)
    this.migrateTestResultsTable();

    // Create chamber_test_results table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chamber_test_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        test_run_id INTEGER NOT NULL,
        chamber_number INTEGER NOT NULL,
        is_enabled INTEGER NOT NULL DEFAULT 0,
        pressure_target REAL NOT NULL DEFAULT 0.0,
        pressure_threshold REAL NOT NULL DEFAULT 0.0,
        pressure_tolerance REAL NOT NULL DEFAULT 0.0,
        initial_pressure REAL NOT NULL DEFAULT 0.0,
        final_pressure REAL NOT NULL DEFAULT 0.0,
        min_pressure REAL NOT NULL DEFAULT 0.0,
        max_pressure REAL NOT NULL DEFAULT 0.0,
        average_pressure REAL NOT NULL DEFAULT 0.0,
        result INTEGER NOT NULL DEFAULT 0,
        failure_reason TEXT,
        FOREIGN KEY (test_run_id) REFERENCES test_runs(id) ON DELETE CASCADE,
        UNIQUE (test_run_id, chamber_number),
        CHECK (chamber_number >= 1 AND chamber_number <= 3)
      )
    `);

    // Create indexes
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_timestamp ON test_runs(timestamp)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_operator ON test_runs(operator_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_reference ON test_runs(reference_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_barcode ON test_runs(reference_barcode)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_test_runs_result ON test_runs(overall_result)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_chamber_results_test ON chamber_test_results(test_run_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_chamber_results_chamber ON chamber_test_results(chamber_number)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_chamber_results_result ON chamber_test_results(result)');
  }

  private createConfigurationTables() {
    // Migrate system_settings if old schema exists
    this.migrateSystemSettingsTable();

    // Create system_settings table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS system_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        setting_key TEXT UNIQUE NOT NULL,
        setting_value TEXT NOT NULL,
        setting_type TEXT NOT NULL DEFAULT 'string',
        description TEXT,
        last_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        modified_by INTEGER,
        FOREIGN KEY (modified_by) REFERENCES users(id) ON DELETE SET NULL,
        CHECK (setting_key != ''),
        CHECK (setting_type IN ('string', 'integer', 'float', 'boolean', 'json'))
      )
    `);

    // Create chamber_configurations table first
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chamber_configurations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chamber_number INTEGER UNIQUE NOT NULL,
        pressure_target REAL NOT NULL DEFAULT 250.0,
        pressure_threshold REAL NOT NULL DEFAULT 220.0,
        pressure_tolerance REAL NOT NULL DEFAULT 20.0,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        inlet_pin INTEGER,
        outlet_pin INTEGER,
        description TEXT,
        last_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CHECK (chamber_number >= 1 AND chamber_number <= 3)
      )
    `);

    // Migrate chamber_settings to chamber_configurations if old table exists (after new table is created)
    this.migrateChamberSettingsTable();

    // Create indexes
    try {
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_settings_key ON system_settings(setting_key)');
    } catch (error) {
      // Index might already exist or table might not be ready yet
      console.warn('Could not create index on system_settings:', error);
    }
  }

  private migrateSystemSettingsTable() {
    try {
      // Check if table exists
      const tableExists = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='system_settings'"
      ).get() as { name: string } | undefined;

      if (tableExists) {
        // Check schema by querying table_info
        const columns = this.db.prepare("PRAGMA table_info(system_settings)").all() as Array<{ name: string }>;
        const columnNames = columns.map(col => col.name);
        
        const hasOldSchema = columnNames.includes('key') && !columnNames.includes('setting_key');
        const hasNewSchema = columnNames.includes('setting_key');

        // If old schema exists or neither schema matches, drop and recreate
        if (hasOldSchema || (!hasNewSchema && columnNames.length > 0)) {
          console.log('Migrating system_settings table from old schema...');
          this.db.exec('DROP TABLE IF EXISTS system_settings');
          console.log('system_settings table dropped (will be recreated with new schema)');
        }
        // If new schema exists, no migration needed
      }
    } catch (error) {
      // Table doesn't exist or error checking - that's fine, will be created fresh
      console.debug('No migration needed for system_settings:', error);
    }
  }

  private migrateChamberSettingsTable() {
    try {
      // Check if old chamber_settings table exists
      const tableInfo = this.db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='chamber_settings'"
      ).get() as { sql: string } | undefined;

      if (tableInfo) {
        // Old table exists - migrate data
        console.log('Migrating chamber_settings to chamber_configurations...');
        
        // Get old data
        const oldData = this.db.prepare('SELECT * FROM chamber_settings').all() as any[];
        
        // Get RTC time for migration timestamp (use system time as fallback for migration)
        // Migration happens during initialization, so we'll use system time for consistency
        const migrationTimestamp = new Date().toISOString();
        
        // Insert into new table if it exists
        const insertChamber = this.db.prepare(
          'INSERT OR REPLACE INTO chamber_configurations (chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled, last_modified) VALUES (?, ?, ?, ?, ?, ?)'
        );
        
        for (const chamber of oldData) {
          try {
            insertChamber.run(
              chamber.chamber_index || chamber.chamber_number,
              chamber.pressure_target || 150.0,
              5.0, // pressure_threshold (new field)
              chamber.pressure_tolerance || 2.0,
              chamber.enabled !== undefined ? (chamber.enabled ? 1 : 0) : 1,
              migrationTimestamp
            );
          } catch (err) {
            console.warn(`Could not migrate chamber ${chamber.chamber_index || chamber.chamber_number}:`, err);
          }
        }
        
        // Drop old table
        this.db.exec('DROP TABLE IF EXISTS chamber_settings');
        console.log('chamber_settings migrated to chamber_configurations');
      }
    } catch (error) {
      // Table doesn't exist or error - that's fine
      console.debug('No migration needed for chamber_settings:', error);
    }
  }

  private migrateReferencesTable() {
    try {
      // Check if old "references" table exists
      const tableInfo = this.db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='references'"
      ).get() as { sql: string } | undefined;

      if (tableInfo) {
        console.log('Migrating references table to test_references...');
        // Old table exists - we'll drop it (data will be lost, but references can be recreated)
        // Note: If you need to preserve data, you'd need to migrate it here
        this.db.exec('DROP TABLE IF EXISTS "references"');
        console.log('references table dropped (will be recreated as test_references)');
      }
    } catch (error) {
      console.debug('No migration needed for references:', error);
    }
  }

  private migrateTestResultsTable() {
    try {
      // Check if old test_results table exists
      const tableInfo = this.db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='test_results'"
      ).get() as { sql: string } | undefined;

      if (tableInfo) {
        console.log('Migrating test_results table to test_runs...');
        // Old table exists - we'll drop it (data will be lost)
        // Note: If you need to preserve data, you'd need to migrate it here
        this.db.exec('DROP TABLE IF EXISTS test_results');
        console.log('test_results table dropped (will be recreated as test_runs and chamber_test_results)');
      }
    } catch (error) {
      console.debug('No migration needed for test_results:', error);
    }
  }

  private migrateCalibrationTable() {
    try {
      // Check if old calibration table exists
      const tableInfo = this.db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='calibration'"
      ).get() as { sql: string } | undefined;

      if (tableInfo) {
        console.log('Migrating calibration table to calibration_events and chamber_offsets...');
        
        // Get old data
        const oldData = this.db.prepare('SELECT * FROM calibration').all() as any[];
        
        // Try to migrate data if possible
        for (const cal of oldData) {
          try {
            // Create calibration event
            const insertEvent = this.db.prepare(
              'INSERT INTO calibration_events (performed_at, performed_by, calibration_type, notes) VALUES (?, ?, ?, ?)'
            );
            // For migration, use existing calibrated_at if available, otherwise use system time
            // (Migration happens during init, RTC may not be ready)
            const migrationTimestamp = cal.calibrated_at || new Date().toISOString();
            const eventResult = insertEvent.run(
              migrationTimestamp,
              null, // performed_by not available in old schema
              'offset',
              cal.calibration_data || null
            );
            const eventId = eventResult.lastInsertRowid as number;

            // Try to parse calibration_data and create offsets
            if (cal.calibration_data) {
              try {
                const calData = JSON.parse(cal.calibration_data);
                if (calData.offset !== undefined) {
                  const insertOffset = this.db.prepare(
                    'INSERT INTO chamber_offsets (calibration_event_id, chamber_number, offset_value, is_active) VALUES (?, ?, ?, 1)'
                  );
                  insertOffset.run(eventId, cal.chamber_index || cal.chamber_number || 1, calData.offset);
                }
              } catch (parseError) {
                // If parsing fails, just create a basic offset entry
                const insertOffset = this.db.prepare(
                  'INSERT INTO chamber_offsets (calibration_event_id, chamber_number, offset_value, is_active) VALUES (?, ?, ?, 1)'
                );
                insertOffset.run(eventId, cal.chamber_index || cal.chamber_number || 1, 0);
              }
            }
          } catch (err) {
            console.warn(`Could not migrate calibration for chamber ${cal.chamber_index}:`, err);
          }
        }
        
        // Drop old table
        this.db.exec('DROP TABLE IF EXISTS calibration');
        console.log('calibration table migrated to calibration_events and chamber_offsets');
      }
    } catch (error) {
      console.debug('No migration needed for calibration:', error);
    }
  }

  private migrateCounterStateTable() {
    try {
      // Check if table exists
      const tableExists = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='counter_state'"
      ).get() as { name: string } | undefined;

      if (tableExists) {
        // Check schema by querying table_info
        const columns = this.db.prepare("PRAGMA table_info(counter_state)").all() as Array<{ name: string }>;
        const columnNames = columns.map(col => col.name);
        
        const hasOldSchema = columnNames.includes('counter_type') && columnNames.includes('value') && !columnNames.includes('current_counter');
        const hasNewSchema = columnNames.includes('current_counter');

        // If old schema exists or neither schema matches, drop and recreate
        if (hasOldSchema || (!hasNewSchema && columnNames.length > 0)) {
          console.log('Migrating counter_state table from old schema...');
          
          // Try to preserve old counter value if it exists
          let oldCounterValue = 0;
          if (hasOldSchema) {
            try {
              const oldData = this.db.prepare('SELECT value FROM counter_state LIMIT 1').get() as { value: number } | undefined;
              if (oldData) {
                oldCounterValue = oldData.value || 0;
              }
            } catch (err) {
              // No data or error reading, use default
            }
          }
          
          // Drop old table
          this.db.exec('DROP TABLE IF EXISTS counter_state');
          console.log(`counter_state table dropped ${oldCounterValue > 0 ? `(old counter value was ${oldCounterValue}, will be reset)` : '(will be recreated with new schema)'}`);
        }
        // If new schema exists, no migration needed
      }
    } catch (error) {
      // Table doesn't exist or error checking - that's fine, will be created fresh
      console.debug('No migration needed for counter_state:', error);
    }
  }

  private migrateErrorHistoryTable() {
    try {
      // Check if error_history table exists
      const tableInfo = this.db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='error_history'"
      ).get() as { sql: string } | undefined;

      if (tableInfo) {
        // Check if it has the wrong foreign key (references test_results instead of test_runs)
        const hasWrongForeignKey = tableInfo.sql.includes('REFERENCES test_results');
        
        if (hasWrongForeignKey) {
          console.log('Migrating error_history table: fixing foreign key reference from test_results to test_runs...');
          
          // Backup existing data if any
          const existingData = this.db.prepare('SELECT * FROM error_history').all() as any[];
          const dataCount = existingData.length;
          
          // Drop old table
          this.db.exec('DROP TABLE IF EXISTS error_history');
          console.log(`error_history table dropped (${dataCount} records will be lost - errors can be recreated during operation)`);
          
          // Drop indexes if they exist
          this.db.exec('DROP INDEX IF EXISTS idx_error_history_timestamp');
          this.db.exec('DROP INDEX IF EXISTS idx_error_history_test_id');
          this.db.exec('DROP INDEX IF EXISTS idx_error_history_severity');
          this.db.exec('DROP INDEX IF EXISTS idx_error_history_phase');
          this.db.exec('DROP INDEX IF EXISTS idx_error_history_chamber');
        }
      }
    } catch (error) {
      console.debug('No migration needed for error_history:', error);
    }
  }

  private createUtilityTables() {
    // Create database_version table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS database_version (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL,
        migration_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        description TEXT
      )
    `);

    // Migrate error_history table if needed (fix foreign key reference)
    this.migrateErrorHistoryTable();

    // Create error_history table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS error_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        error_message TEXT NOT NULL,
        error_type TEXT,
        error_code TEXT,
        severity TEXT,
        test_id INTEGER,
        test_timestamp TIMESTAMP,
        chamber_number INTEGER,
        phase TEXT,
        status_message TEXT,
        failure_reason TEXT,
        operator_id TEXT,
        operator_username TEXT,
        test_mode TEXT,
        reference_id TEXT,
        barcode TEXT,
        details TEXT,
        FOREIGN KEY (test_id) REFERENCES test_runs(id) ON DELETE SET NULL,
        CHECK (severity IN ('low', 'medium', 'high', 'critical') OR severity IS NULL),
        CHECK (phase IN ('FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE') OR phase IS NULL)
      )
    `);

    // Create indexes for error_history
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_error_history_timestamp ON error_history(timestamp DESC)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_error_history_test_id ON error_history(test_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_error_history_severity ON error_history(severity)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_error_history_phase ON error_history(phase)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_error_history_chamber ON error_history(chamber_number)');
  }

  private createCounterTables() {
    // Migrate counter_state if old schema exists
    this.migrateCounterStateTable();

    // Create counter_state table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS counter_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        current_counter INTEGER NOT NULL DEFAULT 0,
        last_barcode TEXT,
        last_reference_id TEXT,
        reset_pending BOOLEAN NOT NULL DEFAULT 0,
        last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        scan_count INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1
      )
    `);

    // Initialize counter_state if empty
    try {
      const count = this.db.prepare('SELECT COUNT(*) as count FROM counter_state').get() as { count: number };
      if (count.count === 0) {
        this.db.exec(`
          INSERT INTO counter_state 
          (id, current_counter, last_barcode, last_reference_id, reset_pending, scan_count, version)
          VALUES (1, 0, NULL, NULL, 0, 0, 1)
        `);
      }
    } catch (error) {
      // Table might not be ready yet, will be initialized on next run
      console.warn('Could not initialize counter_state:', error);
    }

    // Create scan_history table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS scan_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT UNIQUE NOT NULL,
        reference_id TEXT NOT NULL,
        counter_value INTEGER NOT NULL,
        scanned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        user_id TEXT,
        username TEXT,
        override_applied BOOLEAN NOT NULL DEFAULT 0,
        override_reason TEXT,
        test_result_id INTEGER,
        test_result TEXT,
        reset_event BOOLEAN NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )
    `);

    // Create counter_overrides table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS counter_overrides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT NOT NULL,
        override_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        override_user_id TEXT NOT NULL,
        override_username TEXT NOT NULL,
        reason TEXT NOT NULL,
        comment TEXT,
        original_error TEXT NOT NULL,
        expected_counter INTEGER,
        scanned_counter INTEGER,
        test_result_id INTEGER,
        created_at INTEGER NOT NULL
      )
    `);

    // Create indexes for counter tables
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_scan_barcode ON scan_history(barcode)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_scan_counter ON scan_history(counter_value)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_scan_time ON scan_history(scanned_at DESC)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_scan_reference ON scan_history(reference_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_scan_user ON scan_history(user_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_scan_override ON scan_history(override_applied) WHERE override_applied = 1');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_user ON counter_overrides(override_user_id)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_time ON counter_overrides(override_timestamp DESC)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_barcode ON counter_overrides(barcode)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_reason ON counter_overrides(reason)');
    // Index for linking overrides to test results - critical for performance
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_test_result ON counter_overrides(test_result_id) WHERE test_result_id IS NOT NULL');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_override_unlinked ON counter_overrides(barcode, created_at DESC) WHERE test_result_id IS NULL');
  }

  private getDatabaseVersion(): number {
    try {
      const result = this.db.prepare('SELECT version FROM database_version WHERE id = 1').get() as { version: number } | undefined;
      return result?.version || 0;
    } catch {
      return 0;
    }
  }

  private async migrateDatabase(fromVersion: number, toVersion: number): Promise<void> {
    console.log(`Migrating database from version ${fromVersion} to ${toVersion}`);
    // Placeholder for future migrations
    // Each migration would be implemented as a separate method
    
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Use INSERT OR REPLACE to handle case where row doesn't exist yet
    this.db.prepare(
      'INSERT OR REPLACE INTO database_version (id, version, migration_date, description) VALUES (1, ?, ?, ?)'
    ).run(toVersion, rtcTimestamp, `Migrated from version ${fromVersion} to ${toVersion}`);
    console.log('Database migration completed successfully');
  }

  private insertDefaultData() {
    // Insert default roles
    const insertRole = this.db.prepare(
      'INSERT OR IGNORE INTO roles (id, role_name, level, description) VALUES (?, ?, ?, ?)'
    );
    insertRole.run(1, 'ADMIN', 4, 'Full system access');
    insertRole.run(2, 'MAINTENANCE', 3, 'Calibration and settings access');
    insertRole.run(3, 'OPERATOR', 1, 'Basic test operation');
    insertRole.run(4, 'NONE', 0, 'No access (login only)');
    insertRole.run(5, 'QUALITY', 2, 'Operator level with sequential error override authorization');

    // Insert default role permissions
    const insertPermission = this.db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_type, permission_value) VALUES (?, ?, ?)'
    );
    // ADMIN - full access
    insertPermission.run(1, 'tabs', JSON.stringify(['login', 'main', 'settings', 'calibration', 'reference']));
    insertPermission.run(1, 'permissions', JSON.stringify(['basic_operations', 'calibration', 'settings', 'user_management']));
    // MAINTENANCE - calibration and settings
    insertPermission.run(2, 'tabs', JSON.stringify(['login', 'main', 'settings', 'calibration', 'reference']));
    insertPermission.run(2, 'permissions', JSON.stringify(['basic_operations', 'calibration', 'settings']));
    // OPERATOR - basic operations only
    insertPermission.run(3, 'tabs', JSON.stringify(['login', 'main']));
    insertPermission.run(3, 'permissions', JSON.stringify(['basic_operations']));
    // NONE - login only
    insertPermission.run(4, 'tabs', JSON.stringify(['login']));
    insertPermission.run(4, 'permissions', JSON.stringify([]));
    // QUALITY - operator level with sequential error override authorization (access to all tabs for override purposes)
    insertPermission.run(5, 'tabs', JSON.stringify(['login', 'main', 'settings', 'calibration', 'reference']));
    insertPermission.run(5, 'permissions', JSON.stringify(['basic_operations', 'counter_override', 'test_rerun', 'counter_history_view']));

    // Insert default users
    // Admin password: "Techmac@@Gajoute" by default (QuickPass disabled by default)
    // Other users: password "9012"
    const adminPasswordHash = this.hashPassword('Techmac@@Gajoute');
    const passwordHash = this.hashPassword('9012');
    // Insert admin user with bypassed status set directly
    // Only the default admin user (username: 'admin') can have bypassed status
    const insertAdminUser = this.db.prepare(
      'INSERT OR IGNORE INTO users (username, id_number, password_hash, role_id, is_bypassed) VALUES (?, ?, ?, ?, ?)'
    );
    insertAdminUser.run('admin', 'admin', adminPasswordHash, 1, 1); // is_bypassed = 1 for admin only
    
    const insertUser = this.db.prepare(
      'INSERT OR IGNORE INTO users (username, id_number, password_hash, role_id) VALUES (?, ?, ?, ?)'
    );
    insertUser.run('maintenance', 'maintenance', passwordHash, 2);
    insertUser.run('operator', 'operator', passwordHash, 3);
    // Insert quality user with quality_level 2 (Controller level) - role_id 5 is QUALITY
    const insertQualityUser = this.db.prepare(
      'INSERT OR IGNORE INTO users (username, id_number, password_hash, role_id, quality_level) VALUES (?, ?, ?, ?, ?)'
    );
    insertQualityUser.run('quality', 'quality', passwordHash, 5, 2);
    
    // Ensure default admin user (username: 'admin') is marked as bypassed (update existing if already inserted)
    // This handles cases where admin was inserted before is_bypassed column existed
    // Only the default admin user can have bypassed status - no other users should have is_bypassed = 1
    const updateAdminBypass = this.db.prepare(
      'UPDATE users SET is_bypassed = 1 WHERE username = ? AND role_id = 1'
    );
    updateAdminBypass.run('admin');
    
    // Security: Ensure no other users have bypassed status (only admin should have it)
    const clearOtherBypassed = this.db.prepare(
      'UPDATE users SET is_bypassed = 0 WHERE username != ? AND is_bypassed = 1'
    );
    clearOtherBypassed.run('admin');

    // Insert default system settings
    const insertSetting = this.db.prepare(
      'INSERT OR IGNORE INTO system_settings (setting_key, setting_value, setting_type, description) VALUES (?, ?, ?, ?)'
    );
    insertSetting.run('test_duration', '90', 'integer', 'Default test duration in seconds');
    insertSetting.run('test_mode', 'reference', 'string', 'Default test mode');
    insertSetting.run('require_login', 'false', 'boolean', 'Require login for system access');
    insertSetting.run('session_timeout', '600', 'integer', 'Session timeout in seconds');
    insertSetting.run('quickpass', 'false', 'boolean', 'QuickPass option: when enabled, admin password is "9012", when disabled it\'s "Techmac@@Gajoute"');
    insertSetting.run('max_pressure', '600', 'integer', 'Maximum allowable pressure in mbar');
    insertSetting.run('auto_export', 'false', 'boolean', 'Automatically export test results');
    insertSetting.run('calibration_method', 'offset_only', 'string', 'Calibration method');
    // chamber_count is now a build-time constant (CHAMBER_COUNT) and no longer stored in database
    // It's configured in config/system.config.json at build time and generated as a TypeScript constant

    // Insert default chamber configurations (respect chamber_count)
    const insertChamber = this.db.prepare(
      'INSERT OR IGNORE INTO chamber_configurations (chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled, inlet_pin, outlet_pin, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    // Default GPIO pins for each chamber
    const defaultPins = [
      { inlet: 24, outlet: 27 }, // Chamber 1
      { inlet: 6, outlet: 22 },  // Chamber 2
      { inlet: 13, outlet: 17 }  // Chamber 3
    ];
    for (let i = 1; i <= CHAMBER_COUNT; i++) {
      const pins = defaultPins[i - 1];
      insertChamber.run(i, 250.0, 220.0, 20.0, 1, pins.inlet, pins.outlet, `Chamber ${i}`);
    }

    // Insert database version
    this.db.prepare(
      'INSERT OR IGNORE INTO database_version (id, version, description) VALUES (?, ?, ?)'
    ).run(1, this.CURRENT_VERSION, 'Initial unified database schema');
  }

  private hashPassword(password: string): string {
    return crypto.createHash('sha256').update(password).digest('hex');
  }

  /**
   * Generate a secure random session token
   */
  private generateSessionToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Get session timeout in seconds (default: 600 = 10 minutes)
   */
  private getSessionTimeout(): number {
    try {
      const setting = this.db
        .prepare('SELECT value FROM system_settings WHERE key = ? AND type = ?')
        .get('session_timeout', 'integer') as { value: string } | undefined;
      return setting ? parseInt(setting.value, 10) : 600;
    } catch {
      return 600; // Default 10 minutes
    }
  }

  // Authentication
  async authenticateUser(username: string, password: string): Promise<any> {
    // Special handling for admin user with QuickPass setting
    if (username === 'admin') {
      // Get QuickPass setting
      const quickpassSetting = this.db
        .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
        .get('quickpass') as { setting_value: string } | undefined;
      
      const isQuickPassEnabled = quickpassSetting?.setting_value === 'true';
      
      // Determine which password should be used based on QuickPass setting
      const expectedPassword = isQuickPassEnabled ? '9012' : 'Techmac@@Gajoute';
      const expectedPasswordHash = this.hashPassword(expectedPassword);
      const providedPasswordHash = this.hashPassword(password);
      
      // Check if provided password matches expected password
      if (providedPasswordHash === expectedPasswordHash) {
        // Password matches expected password - authenticate and ensure database has correct hash
        const user = this.db
          .prepare(`
            SELECT u.*, r.role_name as role, r.level as role_level
            FROM users u
            JOIN roles r ON u.role_id = r.id
            WHERE u.username = ? AND u.is_active = 1
          `)
          .get(username) as any;

        if (user) {
          // Update admin password hash to match current QuickPass setting (in case it was out of sync)
          this.db
            .prepare('UPDATE users SET password_hash = ? WHERE username = ? AND role_id = 1')
            .run(expectedPasswordHash, username);
          
          // Debug logging for bypassed user (only in production)
          const isDevMode = process.env.NODE_ENV === 'development';
          if (!isDevMode) {
            console.log('[DatabaseManager] Admin login - is_bypassed from DB:', user.is_bypassed, 'type:', typeof user.is_bypassed, 'QuickPass:', isQuickPassEnabled);
          }
          
          // Update last login with RTC time
          const { getCurrentTimeISO } = require('../utils/TimeUtils');
          const rtcTimestamp = await getCurrentTimeISO();
          this.db
            .prepare('UPDATE users SET last_login = ? WHERE id = ?')
            .run(rtcTimestamp, user.id);
          return { success: true, user };
        }
      }
      
      // If provided password doesn't match expected, try authenticating with provided password hash
      // This allows login during transition period when database password hasn't been updated yet
      const userWithProvidedPassword = this.db
        .prepare(`
          SELECT u.*, r.role_name as role, r.level as role_level
          FROM users u
          JOIN roles r ON u.role_id = r.id
          WHERE u.username = ? AND u.password_hash = ? AND u.is_active = 1
        `)
        .get(username, providedPasswordHash) as any;

      if (userWithProvidedPassword) {
        // Provided password matches database password, but doesn't match current QuickPass setting
        // Update admin password hash to match current QuickPass setting
        this.db
          .prepare('UPDATE users SET password_hash = ? WHERE username = ? AND role_id = 1')
          .run(expectedPasswordHash, username);
        
        // Debug logging for bypassed user (only in production)
        const isDevMode = process.env.NODE_ENV === 'development';
        if (!isDevMode) {
          console.log('[DatabaseManager] Admin login - password updated to match QuickPass setting, is_bypassed from DB:', userWithProvidedPassword.is_bypassed);
        }
        
        // Update last login with RTC time
        const { getCurrentTimeISO } = require('../utils/TimeUtils');
        const rtcTimestamp = await getCurrentTimeISO();
        this.db
          .prepare('UPDATE users SET last_login = ? WHERE id = ?')
          .run(rtcTimestamp, userWithProvidedPassword.id);
        return { success: true, user: userWithProvidedPassword };
      }
      
      return { success: false, error: 'Invalid credentials' };
    }
    
    // Regular authentication for non-admin users
    const passwordHash = this.hashPassword(password);
    // Join with roles table to get role_name
    const user = this.db
      .prepare(`
        SELECT u.*, r.role_name as role, r.level as role_level
        FROM users u
        JOIN roles r ON u.role_id = r.id
        WHERE u.username = ? AND u.password_hash = ? AND u.is_active = 1
      `)
      .get(username, passwordHash) as any;

    if (user) {
      // Update last login with RTC time
      const { getCurrentTimeISO } = require('../utils/TimeUtils');
      const rtcTimestamp = await getCurrentTimeISO();
      this.db
        .prepare('UPDATE users SET last_login = ? WHERE id = ?')
        .run(rtcTimestamp, user.id);
      return { success: true, user };
    }
    return { success: false, error: 'Invalid credentials' };
  }

  /**
   * Create a new session for a user
   * @param userId - User ID
   * @param ipAddress - Optional IP address
   * @param userAgent - Optional user agent string
   * @returns Session token
   */
  async createSession(userId: number, ipAddress?: string, userAgent?: string): Promise<string> {
    // Clean up expired sessions first
    this.cleanupExpiredSessions();

    // Generate session token
    const sessionToken = this.generateSessionToken();
    const timeoutSeconds = this.getSessionTimeout();
    
    // Get RTC time for timestamps
    const { getCurrentTimeISO, getCurrentTimestamp } = require('../utils/TimeUtils');
    const rtcNow = await getCurrentTimestamp();
    const rtcNowISO = await getCurrentTimeISO();
    
    // Calculate expiration time using RTC time
    const expiresAt = new Date(rtcNow + timeoutSeconds * 1000).toISOString();

    // Insert session with RTC timestamps
    try {
      this.db
        .prepare(`
          INSERT INTO sessions (user_id, session_token, ip_address, user_agent, created_at, expires_at, last_activity)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(userId, sessionToken, ipAddress || null, userAgent || null, rtcNowISO, expiresAt, rtcNowISO);
      
      return sessionToken;
    } catch (error: any) {
      // If token collision (unlikely), try again
      if (error.message?.includes('UNIQUE constraint')) {
        return await this.createSession(userId, ipAddress, userAgent);
      }
      throw error;
    }
  }

  /**
   * Get session by token and validate it
   * @param sessionToken - Session token
   * @returns Session with user data if valid, null otherwise
   */
  getSession(sessionToken: string): any | null {
    if (!sessionToken) {
      return null;
    }

    try {
      // Clean up expired sessions first
      this.cleanupExpiredSessions();

      // Get session with user data
      const session = this.db
        .prepare(`
          SELECT s.*, u.username, u.id_number, u.role_id, u.is_bypassed, r.role_name as role, r.level as role_level
          FROM sessions s
          JOIN users u ON s.user_id = u.id
          JOIN roles r ON u.role_id = r.id
          WHERE s.session_token = ? 
            AND s.is_active = 1 
            AND s.expires_at > datetime('now')
            AND u.is_active = 1
        `)
        .get(sessionToken) as any;

      if (session) {
        // Update last activity with RTC time (async, non-blocking)
        const { getCurrentTimeISO } = require('../utils/TimeUtils');
        getCurrentTimeISO().then((rtcTimestamp: string) => {
          try {
            this.db
              .prepare('UPDATE sessions SET last_activity = ? WHERE id = ?')
              .run(rtcTimestamp, session.id);
          } catch (error: any) {
            // Handle SQLITE_READONLY_DBMOVED gracefully
            if (error?.code !== 'SQLITE_READONLY_DBMOVED') {
              console.debug('Error updating session last activity:', error);
            }
          }
        }).catch(() => {
          // Fallback to system time if RTC fails
          try {
            this.db
              .prepare('UPDATE sessions SET last_activity = CURRENT_TIMESTAMP WHERE id = ?')
              .run(session.id);
          } catch (error: any) {
            // Handle SQLITE_READONLY_DBMOVED gracefully
            if (error?.code !== 'SQLITE_READONLY_DBMOVED') {
              console.debug('Error updating session last activity (fallback):', error);
            }
          }
        });
        
        return {
          id: session.id,
          user_id: session.user_id,
          username: session.username,
          id_number: session.id_number,
          role: session.role,
          role_level: session.role_level,
          is_bypassed: session.is_bypassed || 0,
          session_token: session.session_token,
          created_at: session.created_at,
          expires_at: session.expires_at,
          last_activity: session.last_activity,
        };
      }

      return null;
    } catch (error: any) {
      // Handle SQLITE_READONLY_DBMOVED error gracefully (occurs during system updates)
      if (error?.code === 'SQLITE_READONLY_DBMOVED') {
        console.debug('Database was moved during system update, session unavailable');
        return null;
      }
      console.error('Error getting session:', error);
      return null;
    }
  }

  /**
   * Validate session token and return user
   * @param sessionToken - Session token
   * @returns User data if valid, null otherwise
   */
  validateSession(sessionToken: string): any | null {
    const session = this.getSession(sessionToken);
    if (session) {
      return {
        id: session.user_id,
        username: session.username,
        id_number: session.id_number,
        role: session.role,
        role_level: session.role_level,
        is_bypassed: session.is_bypassed || 0,
      };
    }
    return null;
  }

  /**
   * Delete session by token
   * @param sessionToken - Session token
   */
  deleteSession(sessionToken: string): void {
    if (!sessionToken) {
      return;
    }

    this.db
      .prepare('UPDATE sessions SET is_active = 0 WHERE session_token = ?')
      .run(sessionToken);
  }

  /**
   * Delete all sessions for a user
   * @param userId - User ID
   */
  deleteAllUserSessions(userId: number): void {
    this.db
      .prepare('UPDATE sessions SET is_active = 0 WHERE user_id = ?')
      .run(userId);
  }

  /**
   * Clean up expired sessions
   */
  cleanupExpiredSessions(): void {
    try {
      this.db
        .prepare("UPDATE sessions SET is_active = 0 WHERE expires_at < datetime('now') OR is_active = 0")
        .run();
    } catch (error: any) {
      // Handle SQLITE_READONLY_DBMOVED error gracefully (occurs during system updates when directory is renamed)
      if (error?.code === 'SQLITE_READONLY_DBMOVED') {
        console.debug('Database was moved during system update, skipping session cleanup');
        return;
      }
      // Ignore other cleanup errors
      console.debug('Error cleaning up expired sessions:', error);
    }
  }

  // Settings
  async getSystemSettings(): Promise<any> {
    const settings = this.db
      .prepare('SELECT setting_key, setting_value, setting_type FROM system_settings')
      .all() as Array<{ setting_key: string; setting_value: string; setting_type: string }>;
    
    const result: any = {};
    settings.forEach((s) => {
      try {
        if (s.setting_type === 'json') {
          result[s.setting_key] = JSON.parse(s.setting_value);
        } else if (s.setting_type === 'integer') {
          result[s.setting_key] = parseInt(s.setting_value, 10);
        } else if (s.setting_type === 'float') {
          result[s.setting_key] = parseFloat(s.setting_value);
        } else if (s.setting_type === 'boolean') {
          result[s.setting_key] = s.setting_value === 'true';
        } else {
          result[s.setting_key] = s.setting_value;
        }
      } catch {
        result[s.setting_key] = s.setting_value;
      }
    });
    
    // chamber_count is now a build-time constant and no longer exposed via API
    // Remove it from API response if it was stored in database (for backward compatibility)
    delete result.chamber_count;
    
    // Provide default timeout values from config if not in database
    try {
      const timeoutsConfig = loadTestTimeoutsConfig();
      if (result.filling_timeout === undefined) {
        result.filling_timeout = timeoutsConfig.filling_timeout;
      }
      if (result.regulation_timeout === undefined) {
        result.regulation_timeout = timeoutsConfig.regulation_timeout;
      }
      if (result.emptying_timeout === undefined) {
        result.emptying_timeout = timeoutsConfig.emptying_timeout;
      }
      if (result.stability_variation_threshold === undefined) {
        result.stability_variation_threshold = timeoutsConfig.stability_variation_threshold;
      }
    } catch (error) {
      console.warn('Error loading timeout defaults from config file:', error);
    }
    
    return result;
  }

  getChamberCount(): number {
    // Use build-time constant - chamber_count is configured at build time
    return CHAMBER_COUNT;
  }

  async getChamberSettings(): Promise<any[]> {
    return this.db
      .prepare('SELECT * FROM chamber_configurations ORDER BY chamber_number')
      .all() as any[];
  }

  async updateSystemSettings(settings: any): Promise<void> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Filter out chamber_count - it's a build-time constant and cannot be updated via API
    const filteredSettings = { ...settings };
    if ('chamber_count' in filteredSettings) {
      console.warn('⚠️  chamber_count is a build-time constant and cannot be updated via API. It must be configured in config/system.config.json and the application must be rebuilt.');
      delete filteredSettings.chamber_count;
    }
    
    // Check if quickpass setting is being changed
    const oldQuickPassSetting = this.db
      .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
      .get('quickpass') as { setting_value: string } | undefined;
    const oldQuickPassValue = oldQuickPassSetting?.setting_value === 'true';
    const newQuickPassValue = filteredSettings.quickpass === true;
    
    const update = this.db.prepare(
      'INSERT OR REPLACE INTO system_settings (setting_key, setting_value, setting_type, last_modified) VALUES (?, ?, ?, ?)'
    );
    const transaction = this.db.transaction((settings: any) => {
      for (const [key, value] of Object.entries(settings)) {
        const settingType = typeof value === 'number' 
          ? (Number.isInteger(value) ? 'integer' : 'float')
          : typeof value === 'boolean' 
          ? 'boolean'
          : 'string';
        const settingValue = typeof value === 'object' 
          ? JSON.stringify(value) 
          : String(value);
        update.run(key, settingValue, settingType, rtcTimestamp);
      }
    });
    transaction(filteredSettings);
    
    // If QuickPass setting changed, update admin password accordingly
    if (oldQuickPassValue !== newQuickPassValue) {
      const adminPassword = newQuickPassValue ? '9012' : 'Techmac@@Gajoute';
      const adminPasswordHash = this.hashPassword(adminPassword);
      this.db
        .prepare('UPDATE users SET password_hash = ? WHERE username = ? AND role_id = 1')
        .run(adminPasswordHash, 'admin');
      console.log(`[DatabaseManager] QuickPass setting changed to ${newQuickPassValue}, admin password updated`);
    }
  }

  async updateChamberSettings(chambers: any[]): Promise<void> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    const update = this.db.prepare(
      'INSERT OR REPLACE INTO chamber_configurations (chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled, inlet_pin, outlet_pin, description, last_modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const transaction = this.db.transaction((chambers: any[]) => {
      for (const chamber of chambers) {
        // Handle enabled state: convert enabled (boolean from frontend) or is_enabled (INTEGER from database) to INTEGER for storage
        let enabledValue: boolean
        if (chamber.enabled !== undefined) {
          // 'enabled' is a boolean from frontend
          enabledValue = Boolean(chamber.enabled)
        } else if (chamber.is_enabled !== undefined) {
          // 'is_enabled' might be an INTEGER (0 or 1) from database or boolean
          enabledValue = chamber.is_enabled === 1 || chamber.is_enabled === true || chamber.is_enabled === '1'
        } else {
          // Default to true if neither is provided
          enabledValue = true
        }
        
        update.run(
          chamber.chamber_number || chamber.chamber_index,
          chamber.pressure_target,
          chamber.pressure_threshold,
          chamber.pressure_tolerance,
          enabledValue ? 1 : 0,
          chamber.inlet_pin,
          chamber.outlet_pin,
          chamber.description,
          rtcTimestamp
        );
      }
    });
    transaction(chambers);
  }

  // Label Settings
  async getLabelSettings(): Promise<any> {
    const setting = this.db
      .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
      .get('label_settings') as { setting_value: string } | undefined;
    
    if (setting) {
      try {
        return JSON.parse(setting.setting_value);
      } catch {
        return {};
      }
    }
    return {};
  }

  async updateLabelSettings(settings: any): Promise<void> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    const update = this.db.prepare(
      'INSERT OR REPLACE INTO system_settings (setting_key, setting_value, setting_type, last_modified) VALUES (?, ?, ?, ?)'
    );
    update.run('label_settings', JSON.stringify(settings), 'json', rtcTimestamp);
  }

  // References (now test_references)
  async getReference(id: string): Promise<any> {
    // Frontend passes barcode as 'id', but database has both 'id' (primary key) and 'barcode'
    // Try to find by barcode first (most common case), then by primary key
    let ref = this.db.prepare('SELECT * FROM test_references WHERE barcode = ?').get(id) as any;
    if (!ref) {
      // Fallback to primary key lookup
      ref = this.db.prepare('SELECT * FROM test_references WHERE id = ?').get(id) as any;
    }
    
    if (!ref) {
      return null;
    }
    
    // Get chamber settings for this reference
    const chamberSettings = this.db
      .prepare('SELECT * FROM reference_chamber_settings WHERE reference_id = ? ORDER BY chamber_number')
      .all(ref.id) as any[];
    
    // Filter chambers based on configured chamber_count
    const chamberCount = this.getChamberCount();
    const filteredChamberSettings = chamberSettings.filter((cs: any) => cs.chamber_number >= 1 && cs.chamber_number <= chamberCount);
    
    // Transform chamber settings to frontend format (1-based: 1, 2, 3)
    const chambers = filteredChamberSettings.map((cs: any) => ({
      chamber: cs.chamber_number, // Already 1-based (1, 2, 3), use directly
      target_pressure: cs.pressure_target,
      pressure_threshold: cs.pressure_threshold,
      pressure_tolerance: cs.pressure_tolerance,
      enabled: cs.is_enabled === 1,
    }));
    
    // Transform to match frontend expected format
    return {
      id: ref.barcode, // Map barcode to id for frontend
      name: ref.description || ref.barcode, // Use description as name, fallback to barcode
      description: ref.description,
      test_duration: ref.test_duration,
      chambers: chambers.length > 0 ? chambers : undefined,
      created_at: ref.created_at,
      updated_at: ref.last_modified,
    };
  }

  async getReferenceByBarcode(barcode: string): Promise<any> {
    return this.db.prepare('SELECT * FROM test_references WHERE barcode = ?').get(barcode);
  }

  async getReferenceById(referenceId: string): Promise<any> {
    // For sequential mode, reference ID is the first N characters of the barcode (N = configured reference ID length)
    // We need to check if any reference has a barcode starting with this reference ID
    // or if the reference ID itself exists as a barcode
    const ref = this.db.prepare('SELECT * FROM test_references WHERE id = ? OR barcode LIKE ?').get(
      referenceId,
      `${referenceId}%`
    );
    return ref;
  }

  async isBarcodeDuplicate(barcode: string): Promise<boolean> {
    const result = this.db.prepare('SELECT COUNT(*) as count FROM scan_history WHERE barcode = ?').get(barcode) as { count: number };
    const isDuplicate = result.count > 0;
    if (isDuplicate) {
      console.log(`[isBarcodeDuplicate] Barcode "${barcode}" found in scan_history (count: ${result.count})`);
    }
    return isDuplicate;
  }

  /**
   * Deep duplicate detection for sequential mode when sequence validation is disabled.
   * Performs comprehensive duplicate checking across multiple tables:
   * - scan_history: All barcode scans
   * - test_runs: Completed test runs (checks both barcode and reference_barcode columns)
   * - counter_overrides: Barcodes that were overridden (indicates previous processing)
   * 
   * This provides comprehensive duplicate detection when sequence validation is not enforced,
   * ensuring no barcode can be scanned twice even when sequence checks are disabled.
   */
  async isBarcodeDuplicateDeep(barcode: string): Promise<{ isDuplicate: boolean; foundIn: string[]; details: any }> {
    const foundIn: string[] = [];
    const details: any = {};

    // 1. Check scan_history table - tracks all barcode scans
    const scanHistoryResult = this.db.prepare('SELECT COUNT(*) as count FROM scan_history WHERE barcode = ?').get(barcode) as { count: number };
    if (scanHistoryResult.count > 0) {
      foundIn.push('scan_history');
      const scanRecords = this.db.prepare(`
        SELECT barcode, scanned_at, user_id, username, reference_id, counter_value, override_applied, test_result_id 
        FROM scan_history 
        WHERE barcode = ? 
        ORDER BY scanned_at DESC 
        LIMIT 5
      `).all(barcode) as any[];
      details.scan_history = {
        count: scanHistoryResult.count,
        records: scanRecords
      };
      console.log(`[isBarcodeDuplicateDeep] Barcode "${barcode}" found in scan_history (count: ${scanHistoryResult.count})`);
    }

    // 2. Check test_runs table - tracks completed test runs
    // Check both barcode and reference_barcode columns to catch all occurrences
    const testRunsBarcodeResult = this.db.prepare('SELECT COUNT(*) as count FROM test_runs WHERE barcode = ?').get(barcode) as { count: number };
    const testRunsRefBarcodeResult = this.db.prepare('SELECT COUNT(*) as count FROM test_runs WHERE reference_barcode = ?').get(barcode) as { count: number };
    
    if (testRunsBarcodeResult.count > 0 || testRunsRefBarcodeResult.count > 0) {
      foundIn.push('test_runs');
      const totalTestRunsCount = testRunsBarcodeResult.count + testRunsRefBarcodeResult.count;
      const testRunRecords = this.db.prepare(`
        SELECT id, timestamp, barcode, reference_barcode, operator_username, test_mode, overall_result, counter_value, counter_override
        FROM test_runs 
        WHERE barcode = ? OR reference_barcode = ? 
        ORDER BY timestamp DESC 
        LIMIT 5
      `).all(barcode, barcode) as any[];
      details.test_runs = {
        count_barcode: testRunsBarcodeResult.count,
        count_reference_barcode: testRunsRefBarcodeResult.count,
        total: totalTestRunsCount,
        records: testRunRecords
      };
      console.log(`[isBarcodeDuplicateDeep] Barcode "${barcode}" found in test_runs (barcode: ${testRunsBarcodeResult.count}, reference_barcode: ${testRunsRefBarcodeResult.count})`);
    }

    // 3. Check counter_overrides table - tracks barcodes that were overridden
    // If a barcode was overridden, it indicates it was already processed
    const counterOverridesResult = this.db.prepare('SELECT COUNT(*) as count FROM counter_overrides WHERE barcode = ?').get(barcode) as { count: number };
    if (counterOverridesResult.count > 0) {
      foundIn.push('counter_overrides');
      const overrideRecords = this.db.prepare(`
        SELECT id, barcode, override_timestamp, override_username, reason, test_result_id, expected_counter, scanned_counter
        FROM counter_overrides 
        WHERE barcode = ? 
        ORDER BY override_timestamp DESC 
        LIMIT 5
      `).all(barcode) as any[];
      details.counter_overrides = {
        count: counterOverridesResult.count,
        records: overrideRecords
      };
      console.log(`[isBarcodeDuplicateDeep] Barcode "${barcode}" found in counter_overrides (count: ${counterOverridesResult.count})`);
    }

    const isDuplicate = foundIn.length > 0;

    if (isDuplicate) {
      console.log(`[isBarcodeDuplicateDeep] ✅ DUPLICATE DETECTED: Barcode "${barcode}" found in: ${foundIn.join(', ')}`);
      console.log(`[isBarcodeDuplicateDeep] Comprehensive duplicate check results:`, JSON.stringify(details, null, 2));
    } else {
      console.log(`[isBarcodeDuplicateDeep] ✓ No duplicates found for barcode "${barcode}" (checked: scan_history, test_runs, counter_overrides)`);
    }

    return {
      isDuplicate,
      foundIn,
      details
    };
  }

  async checkReferenceIdExists(referenceId: string): Promise<boolean> {
    // Check if reference ID exists in test_references
    // For sequential mode, we check if any reference has a barcode that starts with this reference ID
    // (reference ID length is configurable via sequential_barcode_reference_id_length setting)
    const result = this.db.prepare('SELECT COUNT(*) as count FROM test_references WHERE id = ? OR barcode LIKE ?').get(
      referenceId,
      `${referenceId}%`
    ) as { count: number };
    return result.count > 0;
  }

  async getAllReferences(): Promise<any[]> {
    const references = this.db.prepare('SELECT * FROM test_references ORDER BY barcode').all() as any[];
    
    // Transform database results to match frontend expected format
    // Frontend expects 'id' to be the barcode string, not the database primary key
    return references.map((ref: any) => {
      // Get chamber settings for this reference
      const chamberSettings = this.db
        .prepare('SELECT * FROM reference_chamber_settings WHERE reference_id = ? ORDER BY chamber_number')
        .all(ref.id) as any[];
      
      // Transform chamber settings to frontend format (1-based: 1, 2, 3)
      const chambers = chamberSettings.map((cs: any) => ({
        chamber: cs.chamber_number, // Already 1-based (1, 2, 3), use directly
        target_pressure: cs.pressure_target,
        pressure_threshold: cs.pressure_threshold,
        pressure_tolerance: cs.pressure_tolerance,
        enabled: cs.is_enabled === 1,
      }));
      
      return {
        id: ref.barcode, // Map barcode to id for frontend
        name: ref.description || ref.barcode, // Use description as name, fallback to barcode
        description: ref.description,
        test_duration: ref.test_duration,
        chambers: chambers.length > 0 ? chambers : undefined,
        created_at: ref.created_at,
        updated_at: ref.last_modified,
      };
    });
  }

  async createReference(reference: any): Promise<any> {
    // Support both 'barcode' and 'id' fields (frontend uses 'id', database uses 'barcode')
    const barcodeValue = reference.barcode || reference.id;
    
    // Validate required fields
    if (!barcodeValue || typeof barcodeValue !== 'string' || barcodeValue.trim() === '') {
      throw new Error('Barcode is required and cannot be empty');
    }

    const barcode = barcodeValue.trim();
    
    // Check if barcode already exists
    const existing = this.db.prepare('SELECT id FROM test_references WHERE barcode = ?').get(barcode) as any;
    if (existing) {
      throw new Error(`Reference with barcode "${barcode}" already exists`);
    }

    const insert = this.db.prepare(
      'INSERT INTO test_references (barcode, description, test_duration, created_by) VALUES (?, ?, ?, ?)'
    );
    const result = insert.run(
      barcode,
      reference.description || null,
      reference.test_duration || 90,
      reference.created_by || null
    );
    const referenceId = result.lastInsertRowid as number;
    
    // Insert chamber settings if provided
    // Validate chambers against configured chamber_count
    const chamberCount = this.getChamberCount();
    if (reference.chambers && Array.isArray(reference.chambers)) {
      const insertChamber = this.db.prepare(
        'INSERT INTO reference_chamber_settings (reference_id, chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const chamber of reference.chambers) {
        // Use 1-based chamber number directly (frontend now sends 1-based: 1, 2, 3)
        const chamberNumber = chamber.chamber || chamber.chamber_number || 1;
        // Validate chamber number is within configured range (1-based: 1 to chamberCount)
        if (chamberNumber < 1 || chamberNumber > chamberCount) {
          console.warn(`Skipping chamber ${chamberNumber} for reference ${barcode} - exceeds configured chamber_count (${chamberCount}). Valid range: 1 to ${chamberCount}`);
          continue;
        }
        const dbChamberNumber = chamberNumber; // Already 1-based, use directly
        // Provide default values for all required fields (NOT NULL constraints)
        const pressureTarget = chamber.target_pressure ?? chamber.pressure_target ?? 150.0;
        const pressureThreshold = chamber.pressure_threshold ?? 5.0;
        const pressureTolerance = chamber.pressure_tolerance ?? 2.0;
        const isEnabled = chamber.enabled !== undefined ? (chamber.enabled ? 1 : 0) : 1;
        
        insertChamber.run(
          referenceId,
          dbChamberNumber,
          pressureTarget,
          pressureThreshold,
          pressureTolerance,
          isEnabled
        );
      }
    } else if (reference.chamber_settings && Array.isArray(reference.chamber_settings)) {
      // Support legacy 'chamber_settings' field name
      const insertChamber = this.db.prepare(
        'INSERT INTO reference_chamber_settings (reference_id, chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const chamber of reference.chamber_settings) {
        // Use 1-based chamber number directly (frontend now sends 1-based: 1, 2, 3)
        const chamberNumber = chamber.chamber || chamber.chamber_number || 1;
        // Validate chamber number is within configured range (1-based: 1 to chamberCount)
        if (chamberNumber < 1 || chamberNumber > chamberCount) {
          console.warn(`Skipping chamber ${chamberNumber} for reference ${barcode} - exceeds configured chamber_count (${chamberCount}). Valid range: 1 to ${chamberCount}`);
          continue;
        }
        const dbChamberNumber = chamberNumber; // Already 1-based, use directly
        // Provide default values for all required fields (NOT NULL constraints)
        const pressureTarget = chamber.target_pressure ?? chamber.pressure_target ?? 150.0;
        const pressureThreshold = chamber.pressure_threshold ?? 5.0;
        const pressureTolerance = chamber.pressure_tolerance ?? 2.0;
        const isEnabled = chamber.enabled !== undefined ? (chamber.enabled ? 1 : 0) : 1;
        
        insertChamber.run(
          referenceId,
          dbChamberNumber,
          pressureTarget,
          pressureThreshold,
          pressureTolerance,
          isEnabled
        );
      }
    }
    
    return { id: referenceId, ...reference };
  }

  async updateReference(id: string, reference: any): Promise<void> {
    // Frontend passes barcode as 'id' parameter, but database has both 'id' (primary key) and 'barcode'
    // First, find the reference by barcode to get its database primary key
    const currentRef = this.db.prepare('SELECT id FROM test_references WHERE barcode = ?').get(id) as { id: number } | undefined;
    if (!currentRef) {
      throw new Error(`Reference with barcode "${id}" not found`);
    }
    const dbPrimaryKey = currentRef.id;
    
    // Support both 'barcode' and 'id' fields (frontend uses 'id', database uses 'barcode')
    const barcodeValue = reference.barcode || reference.id;
    
    // Validate required fields
    if (!barcodeValue || typeof barcodeValue !== 'string' || barcodeValue.trim() === '') {
      throw new Error('Barcode is required and cannot be empty');
    }

    const barcode = barcodeValue.trim();
    
    // Check if barcode already exists for a different reference (exclude current reference by database primary key)
    const existing = this.db.prepare('SELECT id FROM test_references WHERE barcode = ? AND id != ?').get(barcode, dbPrimaryKey) as any;
    if (existing) {
      throw new Error(`Reference with barcode "${barcode}" already exists`);
    }

    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Update using database primary key
    this.db
      .prepare(
        'UPDATE test_references SET barcode = ?, description = ?, test_duration = ?, last_modified = ? WHERE id = ?'
      )
      .run(
        barcode,
        reference.description || null,
        reference.test_duration || 90,
        rtcTimestamp,
        dbPrimaryKey
      );
    
    // Update chamber settings if provided
    const chambersToUpdate = reference.chambers || reference.chamber_settings;
    if (chambersToUpdate && Array.isArray(chambersToUpdate)) {
      // Delete existing chamber settings
      this.db.prepare('DELETE FROM reference_chamber_settings WHERE reference_id = ?').run(dbPrimaryKey);
      
      // Insert new chamber settings
      // Validate chambers against configured chamber_count
      const chamberCount = this.getChamberCount();
      const insertChamber = this.db.prepare(
        'INSERT INTO reference_chamber_settings (reference_id, chamber_number, pressure_target, pressure_threshold, pressure_tolerance, is_enabled) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const chamber of chambersToUpdate) {
        // Frontend sends chambers with 1-based chamber numbers (chamber: 1, 2, 3)
        // Use chamber.chamber directly as it's already 1-based
        const chamberNumber = chamber.chamber !== undefined ? chamber.chamber : (chamber.chamber_number !== undefined ? chamber.chamber_number : 0);
        
        // Validate chamber number is within configured range (1-based: 1 to chamberCount)
        if (chamberNumber < 1 || chamberNumber > chamberCount) {
          console.warn(`Skipping chamber ${chamberNumber} for reference ${barcode} - exceeds configured chamber_count (${chamberCount}). Valid range: 1 to ${chamberCount}`);
          continue;
        }
        
        // Use chamber number directly (already 1-based)
        const dbChamberNumber = chamberNumber;
        
        // Provide default values for all required fields (NOT NULL constraints)
        const pressureTarget = chamber.target_pressure ?? chamber.pressure_target ?? 150.0;
        const pressureThreshold = chamber.pressure_threshold ?? 5.0;
        const pressureTolerance = chamber.pressure_tolerance ?? 2.0;
        
        // CRITICAL: Properly handle enabled state - explicitly convert boolean to INTEGER (0 or 1)
        // Only chambers with enabled === true should be enabled, all others should be disabled
        const isEnabled = chamber.enabled === true ? 1 : 0;
        
        insertChamber.run(
          dbPrimaryKey,
          dbChamberNumber,
          pressureTarget,
          pressureThreshold,
          pressureTolerance,
          isEnabled
        );
      }
    }
  }

  async deleteReference(id: string): Promise<void> {
    // Frontend passes barcode as 'id' parameter, but database has both 'id' (primary key) and 'barcode'
    // Try to find by barcode first, then by primary key
    let ref = this.db.prepare('SELECT id FROM test_references WHERE barcode = ?').get(id) as { id: number } | undefined;
    if (!ref) {
      // Fallback to primary key lookup (in case it's actually a numeric ID)
      ref = this.db.prepare('SELECT id FROM test_references WHERE id = ?').get(id) as { id: number } | undefined;
    }
    
    if (!ref) {
      throw new Error(`Reference with barcode/id "${id}" not found`);
    }
    
    // Delete chamber settings first (foreign key constraint)
    this.db.prepare('DELETE FROM reference_chamber_settings WHERE reference_id = ?').run(ref.id);
    
    // Delete the reference
    this.db.prepare('DELETE FROM test_references WHERE id = ?').run(ref.id);
  }

  // Counter
  async getCounterStatus(): Promise<any> {
    const state = this.db
      .prepare('SELECT * FROM counter_state WHERE id = 1')
      .get() as any;
    
    // Calculate scans_today from scan_history table
    // Count scans where scanned_at date is today
    const scansTodayResult = this.db
      .prepare(`
        SELECT COUNT(*) as count 
        FROM scan_history 
        WHERE DATE(scanned_at) = DATE('now')
      `)
      .get() as { count: number };
    
    const scansToday = scansTodayResult?.count || 0;
    
    const baseState = state || {
      current_counter: 0,
      last_barcode: null,
      last_reference_id: null,
      reset_pending: false,
      last_updated: null,
      scan_count: 0,
      version: 1
    };
    
    // Calculate expected_next
    const currentCounter = baseState.current_counter || 0;
    const expectedNext = currentCounter === 0 ? 1 : currentCounter + 1;
    
    return {
      ...baseState,
      scans_today: scansToday,
      expected_next: expectedNext,
    };
  }

  async resetCounter(): Promise<void> {
    try {
      console.log('[resetCounter] Starting counter reset...');
      
      // First, check current state
      const beforeCount = this.db.prepare('SELECT COUNT(*) as count FROM scan_history').get() as { count: number };
      console.log(`[resetCounter] scan_history before reset: ${beforeCount.count} records`);
      
      // Get RTC time for timestamp before transaction
      const { getCurrentTimeISO } = require('../utils/TimeUtils');
      const rtcTimestamp = await getCurrentTimeISO();
      
      // Use a transaction to ensure atomicity
      const transaction = this.db.transaction(() => {
        // First, ensure the row exists
        const existing = this.db.prepare('SELECT id FROM counter_state WHERE id = 1').get() as { id: number } | undefined;
        
        if (!existing) {
          // Row doesn't exist, create it
          this.db.prepare(`
            INSERT INTO counter_state 
            (id, current_counter, last_barcode, last_reference_id, reset_pending, scan_count, version, last_updated)
            VALUES (1, 0, NULL, NULL, 0, 0, 1, ?)
          `).run(rtcTimestamp);
          console.log('[resetCounter] Counter state row created during reset');
        } else {
          // Row exists, update it
          const result = this.db.prepare(`
            UPDATE counter_state 
            SET current_counter = 0, 
                reset_pending = 0,
                scan_count = 0,
                last_barcode = NULL,
                last_reference_id = NULL,
                last_updated = ?
            WHERE id = 1
          `).run(rtcTimestamp);
          
          if (result.changes === 0) {
            throw new Error('Failed to update counter state - no rows affected');
          }
          console.log(`[resetCounter] Counter state updated, rows affected: ${result.changes}`);
        }

        // Clear scan_history table to reset duplicate scan check
        // This allows previously scanned barcodes to be scanned again after counter reset
        // The scan_history table is used by isBarcodeDuplicate() to detect duplicates
        const deleteStmt = this.db.prepare('DELETE FROM scan_history');
        const deleteResult = deleteStmt.run();
        console.log(`[resetCounter] DELETE executed, records deleted: ${deleteResult.changes}`);
        
        // Verify the deletion worked immediately
        const verifyCount = this.db.prepare('SELECT COUNT(*) as count FROM scan_history').get() as { count: number };
        if (verifyCount.count > 0) {
          console.error(`[resetCounter] ERROR: scan_history still contains ${verifyCount.count} records after deletion!`);
          // Try to get some sample barcodes to debug
          const samples = this.db.prepare('SELECT barcode FROM scan_history LIMIT 5').all() as Array<{ barcode: string }>;
          console.error(`[resetCounter] Sample barcodes still in table:`, samples.map(s => s.barcode));
          throw new Error(`Failed to clear scan_history: ${verifyCount.count} records remain`);
        } else {
          console.log(`[resetCounter] ✓ Verified: scan_history is now empty`);
        }
      });

      // Execute the transaction
      transaction();
      
      // Final verification outside transaction
      const afterCount = this.db.prepare('SELECT COUNT(*) as count FROM scan_history').get() as { count: number };
      console.log(`[resetCounter] scan_history after reset: ${afterCount.count} records`);
      
      if (afterCount.count > 0) {
        throw new Error(`scan_history still contains ${afterCount.count} records after reset transaction`);
      }
      
      console.log('[resetCounter] ✓ Counter reset completed successfully');
    } catch (error: any) {
      console.error('[resetCounter] Error in resetCounter:', error);
      throw new Error(`Failed to reset counter: ${error.message || String(error)}`);
    }
  }

  // Quality and Overrides
  async checkQualityPermission(userId: number): Promise<boolean> {
    // Check if user has QUALITY role or ADMIN role
    const user = this.db.prepare('SELECT u.quality_level, r.role_name FROM users u JOIN roles r ON u.role_id = r.id WHERE u.id = ?').get(userId) as any;
    
    console.log('DatabaseManager.checkQualityPermission:', {
      userId,
      user: user ? { role_name: user.role_name, quality_level: user.quality_level } : null,
    });
    
    if (!user) {
      console.warn('DatabaseManager.checkQualityPermission: User not found with ID:', userId);
      return false;
    }

    // ADMIN always has quality permissions
    if (user.role_name === 'ADMIN') {
      console.log('DatabaseManager.checkQualityPermission: User is ADMIN, permission granted');
      return true;
    }

    // QUALITY role users with quality_level >= 1 have permissions
    if (user.role_name === 'QUALITY' && user.quality_level >= 1) {
      console.log('DatabaseManager.checkQualityPermission: User is QUALITY with quality_level >= 1, permission granted');
      return true;
    }

    console.warn('DatabaseManager.checkQualityPermission: Permission denied - role:', user.role_name, 'quality_level:', user.quality_level);
    return false;
  }

  async getUserQualityLevel(userId: number): Promise<number> {
    const user = this.db.prepare('SELECT quality_level FROM users WHERE id = ?').get(userId) as { quality_level: number } | undefined;
    return user?.quality_level || 0;
  }

  /**
   * Get user database ID from id_number
   * @param idNumber - User's id_number (string)
   * @returns Database ID (number) or undefined if not found
   */
  getUserIdFromIdNumber(idNumber: string): number | undefined {
    const user = this.db.prepare('SELECT id FROM users WHERE id_number = ?').get(idNumber) as { id: number } | undefined;
    return user?.id;
  }

  async applyCounterOverride(
    barcode: string,
    userIdNumber: string, // id_number (string), not database ID
    username: string,
    reason: string,
    comment: string | null,
    originalError: string,
    expectedCounter: number | null,
    scannedCounter: number | null,
    testResultId: number | null
  ): Promise<number> {
    // Get RTC time for timestamps
    const { getCurrentTimeISO, getCurrentTimestamp } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    const rtcTimestampMs = await getCurrentTimestamp();
    
    // Use transaction to ensure atomicity
    const transaction = this.db.transaction(() => {
      // Record override in counter_overrides table with RTC timestamp
      const insertOverride = this.db.prepare(`
        INSERT INTO counter_overrides (
          barcode, override_user_id, override_username, reason, comment,
          original_error, expected_counter, scanned_counter, test_result_id, 
          override_timestamp, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const overrideResult = insertOverride.run(
        barcode,
        userIdNumber, // Store id_number directly as string
        username,
        reason,
        comment,
        originalError,
        expectedCounter,
        scannedCounter,
        testResultId,
        rtcTimestamp, // Use RTC time for override_timestamp
        rtcTimestampMs // Use RTC time for created_at (milliseconds)
      );
      const overrideId = overrideResult.lastInsertRowid as number;

      // Update scan_history to mark override (if record exists)
      // Note: scan_history might not exist yet if override happens before test starts
      // In that case, the override flag will be set when test starts in createTestRunPlaceholder
      const updateResult = this.db.prepare(`
        UPDATE scan_history 
        SET override_applied = 1, override_reason = ?
        WHERE barcode = ?
      `).run(reason, barcode);
      
      if (updateResult.changes === 0) {
        // scan_history doesn't exist yet - this is OK, it will be created when test starts
        console.log(`[applyCounterOverride] scan_history record for barcode "${barcode}" doesn't exist yet - will be created when test starts`);
      }

      // Update user override tracking - look up database ID from id_number
      const user = this.db.prepare('SELECT id FROM users WHERE id_number = ?').get(userIdNumber) as { id: number } | undefined;
      if (user) {
        this.db.prepare(`
          UPDATE users 
          SET override_count = override_count + 1,
              last_override_date = ?
          WHERE id = ?
        `).run(rtcTimestamp, user.id);
      } else {
        console.warn(`DatabaseManager.applyCounterOverride: User with id_number "${userIdNumber}" not found, skipping override_count update`);
      }

      // Parse barcode to update counter state
      const parsed = this.getGlobalCounterManager().parseBarcode(barcode);
      if (parsed) {
        // Update counter_state to the scanned counter
        this.db.prepare(`
          UPDATE counter_state 
          SET current_counter = ?,
              last_barcode = ?,
              last_reference_id = ?,
              scan_count = scan_count + 1,
              last_updated = ?
          WHERE id = 1
        `).run(
          parsed.counter,
          barcode,
          parsed.referenceId,
          rtcTimestamp
        );
      }

      return overrideId;
    });

    return transaction();
  }

  async getScanHistory(filters?: { limit?: number; offset?: number; barcode?: string }): Promise<any[]> {
    let query = 'SELECT * FROM scan_history WHERE 1 = 1';
    const values: any[] = [];

    if (filters?.barcode) {
      query += ' AND barcode = ?';
      values.push(filters.barcode);
    }

    query += ' ORDER BY scanned_at DESC';

    if (filters?.limit) {
      query += ' LIMIT ?';
      values.push(filters.limit);
    }

    if (filters?.offset) {
      query += ' OFFSET ?';
      values.push(filters.offset);
    }

    return this.db.prepare(query).all(...values) as any[];
  }

  async getOverrideHistory(filters?: { limit?: number; offset?: number; userId?: number }): Promise<any[]> {
    let query = 'SELECT * FROM counter_overrides WHERE 1 = 1';
    const values: any[] = [];

    if (filters?.userId) {
      query += ' AND override_user_id = ?';
      values.push(filters.userId.toString());
    }

    query += ' ORDER BY override_timestamp DESC';

    if (filters?.limit) {
      query += ' LIMIT ?';
      values.push(filters.limit);
    }

    if (filters?.offset) {
      query += ' OFFSET ?';
      values.push(filters.offset);
    }

    return this.db.prepare(query).all(...values) as any[];
  }

  // Calibration
  async getCalibration(): Promise<any[]> {
    return this.db.prepare('SELECT * FROM calibration_events ORDER BY performed_at DESC').all() as any[];
  }

  async getActiveCalibrationOffsets(): Promise<any[]> {
    return this.db.prepare('SELECT * FROM chamber_offsets WHERE is_active = 1 ORDER BY chamber_number').all() as any[];
  }

  async updateCalibration(calibration: any): Promise<void> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Insert calibration event with RTC timestamp
    const insertEvent = this.db.prepare(
      'INSERT INTO calibration_events (performed_at, performed_by, calibration_type, notes) VALUES (?, ?, ?, ?)'
    );
    const eventResult = insertEvent.run(
      rtcTimestamp,
      calibration.performed_by,
      calibration.calibration_type || 'offset',
      calibration.notes
    );
    const eventId = eventResult.lastInsertRowid as number;

    // Insert chamber offsets
    if (calibration.offsets && Array.isArray(calibration.offsets)) {
      // Deactivate old offsets
      this.db.prepare('UPDATE chamber_offsets SET is_active = 0 WHERE chamber_number = ?').run(calibration.offsets[0].chamber_number);
      
      // Insert new offsets
      const insertOffset = this.db.prepare(
        'INSERT INTO chamber_offsets (calibration_event_id, chamber_number, offset_value, is_active) VALUES (?, ?, ?, 1)'
      );
      for (const offset of calibration.offsets) {
        insertOffset.run(eventId, offset.chamber_number, offset.offset_value);
      }
    }
  }

  // History
  /**
   * Get test history with pagination and total count
   * Returns both the paginated results and the total count of matching records
   */
  async getTestHistory(params: any): Promise<{ results: any[], total: number }> {
    try {
      const filters = params || {};
      const startDate = filters.startDate ?? filters.start_date;
      const endDate = filters.endDate ?? filters.end_date;
      const referenceId = filters.referenceId ?? filters.reference_id;
      const operatorId = filters.operatorId ?? filters.operator_id;
      const result = filters.result ?? filters.overall_result;

      console.log('[getTestHistory] Called with filters:', {
        startDate,
        endDate,
        referenceId,
        operatorId,
        result,
        limit: filters.limit,
        offset: filters.offset,
      });

      // Build WHERE clause and values for reuse in both count and data queries
      const buildWhereClause = () => {
        let whereClause = ' WHERE 1 = 1';
        const values: any[] = [];

        if (startDate) {
          whereClause += ' AND tr.timestamp >= ?';
          values.push(startDate);
        }
        if (endDate) {
          whereClause += ' AND tr.timestamp <= ?';
          values.push(endDate);
        }
        if (referenceId) {
          whereClause += ' AND tr.reference_id = ?';
          values.push(referenceId);
        }
        if (operatorId) {
          whereClause += ' AND tr.operator_id = ?';
          values.push(operatorId);
        }
        if (result !== undefined && result !== null && result !== '') {
          if (typeof result === 'string') {
            const normalized = result.toUpperCase();
            if (normalized === 'PASS') {
              whereClause += ' AND tr.overall_result = 1';
            } else if (normalized === 'FAIL') {
              whereClause += ' AND tr.overall_result = 0';
            }
          } else if (typeof result === 'number') {
            whereClause += ' AND tr.overall_result = ?';
            values.push(result);
          }
        }

        return { whereClause, values };
      };

      const { whereClause, values: whereValues } = buildWhereClause();
      console.log('[getTestHistory] WHERE clause:', whereClause);
      console.log('[getTestHistory] WHERE values:', whereValues);

      // First, get the total count of matching records (without pagination)
      // Remove the LEFT JOIN from count query for better performance and to avoid issues
      const countQuery = `
        SELECT COUNT(*) as total
        FROM test_runs tr
        ${whereClause}
      `;
      
      let total = 0;
      try {
        const countResult = this.db.prepare(countQuery).get(...whereValues) as { total: number } | undefined;
        total = countResult?.total || 0;
        console.log('[getTestHistory] Total count:', total);
      } catch (countError: any) {
        console.error('[getTestHistory] Error counting records:', countError);
        console.error('[getTestHistory] Count query:', countQuery);
        console.error('[getTestHistory] Count values:', whereValues);
        throw new Error(`Failed to count test history: ${countError.message}`);
      }

      // Then, get the paginated results
      // Fixed: Ensure proper handling of NULLs in aggregate functions
      // Order by timestamp DESC first, then by id DESC as secondary sort to ensure newest tests appear first
      const query = `
        SELECT
          tr.*,
          u.username as operator_name,
          u.id_number as operator_id_number,
          COALESCE(
            json_group_array(
              CASE
                WHEN ctr.id IS NULL THEN NULL
                ELSE json_object(
                  'chamber_number', ctr.chamber_number,
                  'is_enabled', ctr.is_enabled,
                  'pressure_target', ctr.pressure_target,
                  'pressure_threshold', ctr.pressure_threshold,
                  'pressure_tolerance', ctr.pressure_tolerance,
                  'initial_pressure', ctr.initial_pressure,
                  'final_pressure', ctr.final_pressure,
                  'min_pressure', ctr.min_pressure,
                  'max_pressure', ctr.max_pressure,
                  'average_pressure', ctr.average_pressure,
                  'result', ctr.result,
                  'failure_reason', ctr.failure_reason
                )
              END
            ),
            '[]'
          ) AS chambers_json,
          COALESCE(SUM(CASE WHEN ctr.is_enabled = 1 THEN 1 ELSE 0 END), 0) AS active_chambers,
          COALESCE(COUNT(ctr.id), 0) AS total_chambers
        FROM test_runs tr
        LEFT JOIN users u ON tr.operator_id = u.id_number
        LEFT JOIN chamber_test_results ctr ON ctr.test_run_id = tr.id
        ${whereClause}
        GROUP BY tr.id 
        ORDER BY 
          tr.id DESC,
          COALESCE(tr.timestamp, '1970-01-01T00:00:00.000Z') DESC
        LIMIT ? OFFSET ?
      `;

      const limit = filters.limit || 100;
      const offset = filters.offset || 0;
      const queryValues = [...whereValues, limit, offset];
      
      console.log('[getTestHistory] Executing query with limit:', limit, 'offset:', offset);
      console.log('[getTestHistory] Full query:', query.replace(/\s+/g, ' ').trim());

      let rows: any[] = [];
      try {
        // First, let's verify the actual order in database directly
        const verifyQuery = `
          SELECT id, timestamp 
          FROM test_runs 
          ORDER BY id DESC, COALESCE(timestamp, '1970-01-01T00:00:00.000Z') DESC
          LIMIT 10
        `;
        const topTests = this.db.prepare(verifyQuery).all() as Array<{ id: number; timestamp: string }>;
        console.log('[getTestHistory] Top 10 tests by timestamp (direct query):');
        topTests.forEach((t, idx) => {
          console.log(`  [${idx + 1}] Test ID: ${t.id}, Timestamp: ${t.timestamp}`);
        });
        
        rows = this.db.prepare(query).all(...queryValues) as any[];
        console.log('[getTestHistory] Query returned', rows.length, 'rows');
      } catch (queryError: any) {
        console.error('[getTestHistory] Error executing query:', queryError);
        console.error('[getTestHistory] Query:', query);
        console.error('[getTestHistory] Query values:', queryValues);
        throw new Error(`Failed to retrieve test history: ${queryError.message}`);
      }

      // Filter chambers based on build-time chamber_count
      // CRITICAL: Chamber count is ONLY checked at build time (npm run build)
      // In production, it works according to the chamber_count set before building
      const buildTimeChamberCount = this.getChamberCount();
      const results = rows.map((row: any) => {
        if (typeof row.chambers_json === 'string') {
          try {
            const parsed = JSON.parse(row.chambers_json);
            const allChambers = Array.isArray(parsed)
              ? parsed.filter((entry: any) => entry !== null)
              : [];
            // Filter chambers to only include those within build-time configured range (1 to buildTimeChamberCount)
            row.chambers = allChambers.filter((ch: any) => {
              const chNum = ch.chamber_number || ch.chamber || 0;
              return chNum >= 1 && chNum <= buildTimeChamberCount;
            });
          } catch (error) {
            console.warn('[getTestHistory] Failed to parse chambers_json for test run', row.id, error);
            row.chambers = [];
          }
        } else {
          row.chambers = [];
        }
        delete row.chambers_json;
        
        // Recalculate chamber counts from filtered chambers array to ensure alignment with build-time chamber_count
        // CRITICAL: Always recalculate from filtered chambers, not from database values which may include all chambers
        if (Array.isArray(row.chambers)) {
          // Count active chambers (enabled) within the filtered range
          // When chamber_count = 1, all filtered chambers are enabled
          row.active_chambers = buildTimeChamberCount === 1
            ? row.chambers.length  // All chambers are enabled when chamber_count = 1
            : row.chambers.filter((ch: any) => {
                const enabled = ch?.is_enabled ?? ch?.enabled ?? false;
                return enabled === true || enabled === 1 || Number(enabled) === 1;
              }).length;
          row.total_chambers = row.chambers.length;
        } else {
          // Fallback: ensure counts don't exceed build-time chamber count
          const storedActive = typeof row.active_chambers === 'number' && !Number.isNaN(row.active_chambers)
            ? row.active_chambers : 0;
          const storedTotal = typeof row.total_chambers === 'number' && !Number.isNaN(row.total_chambers)
            ? row.total_chambers : 0;
          row.active_chambers = Math.min(storedActive, buildTimeChamberCount);
          row.total_chambers = Math.min(storedTotal, buildTimeChamberCount);
        }
        
        return row;
      });

      console.log('[getTestHistory] Returning', results.length, 'results out of', total, 'total');
      
      // Log sample data for debugging (first result and check for test 406)
      if (results.length > 0) {
        console.log('[getTestHistory] Sample result (first):', {
          id: results[0].id,
          timestamp: results[0].timestamp,
          operator_id: results[0].operator_id,
          operator_name: results[0].operator_name,
          reference_id: results[0].reference_id,
          overall_result: results[0].overall_result,
          chambers_count: results[0].chambers?.length || 0,
        });
        
        // Log all test IDs in current page for debugging
        console.log('[getTestHistory] All test IDs in current page:', results.map((r: any) => r.id).join(', '));
        console.log('[getTestHistory] Top 5 results:');
        results.slice(0, 5).forEach((r: any, idx: number) => {
          console.log(`  [${idx + 1}] Test ID: ${r.id}, Timestamp: ${r.timestamp}, Date: ${new Date(r.timestamp).toISOString()}`);
        });
        
        // Check if test 406 is in the results
        const test406 = results.find((r: any) => r.id === 406);
        if (test406) {
          const position = results.indexOf(test406) + 1;
          console.log('[getTestHistory] ✅ Test 406 found in results at position:', position);
          console.log('[getTestHistory] Test 406 details:', {
            id: test406.id,
            timestamp: test406.timestamp,
            timestampDate: new Date(test406.timestamp).toISOString(),
            operator_id: test406.operator_id,
            reference_id: test406.reference_id,
          });
          
          // Check what tests are before it
          if (position > 1) {
            const beforeTests = results.slice(0, position - 1);
            console.log(`[getTestHistory] Tests before 406 (${beforeTests.length} tests):`);
            beforeTests.forEach((r: any, idx: number) => {
              console.log(`  [${idx + 1}] Test ID: ${r.id}, Timestamp: ${r.timestamp}`);
            });
            
            // Get test 406's timestamp from database directly
            const test406Db = this.db.prepare('SELECT id, timestamp FROM test_runs WHERE id = 406').get() as { id: number; timestamp: string } | undefined;
            if (test406Db) {
              console.log('[getTestHistory] Test 406 from database:', {
                id: test406Db.id,
                timestamp: test406Db.timestamp,
                timestampDate: new Date(test406Db.timestamp).toISOString(),
              });
              
              // Compare with first result
              const firstResult = results[0];
              console.log('[getTestHistory] Comparison:', {
                firstId: firstResult.id,
                firstTimestamp: firstResult.timestamp,
                firstTimestampDate: new Date(firstResult.timestamp).toISOString(),
                test406Timestamp: test406Db.timestamp,
                test406TimestampDate: new Date(test406Db.timestamp).toISOString(),
                test406IsNewer: new Date(test406Db.timestamp) > new Date(firstResult.timestamp),
                test406IdIsHigher: test406Db.id > firstResult.id,
              });
            }
          }
        } else {
          console.log('[getTestHistory] ⚠️ Test 406 NOT in current page results');
          // Check if test 406 exists in database
          const test406Check = this.db.prepare('SELECT id, timestamp FROM test_runs WHERE id = 406').get() as { id: number; timestamp: string } | undefined;
          if (test406Check) {
            console.log('[getTestHistory] Test 406 exists in database with timestamp:', test406Check.timestamp);
            // Check what's the newest timestamp in current results
            const newestTimestamp = results[0].timestamp;
            console.log('[getTestHistory] Newest timestamp in current results:', newestTimestamp);
            console.log('[getTestHistory] Test 406 timestamp comparison:', {
              test406: test406Check.timestamp,
              newest: newestTimestamp,
              test406IsNewer: new Date(test406Check.timestamp) > new Date(newestTimestamp),
            });
          } else {
            console.log('[getTestHistory] ⚠️ Test 406 does NOT exist in database!');
          }
        }
      } else {
        console.log('[getTestHistory] No results returned, but total count is:', total);
        // Verify database has data
        const simpleCount = this.db.prepare('SELECT COUNT(*) as count FROM test_runs').get() as { count: number };
        console.log('[getTestHistory] Total test_runs in database:', simpleCount.count);
        if (simpleCount.count > 0 && total === 0) {
          console.warn('[getTestHistory] WARNING: Database has tests but filters returned 0 - check filters!');
        }
      }
      
      return { results, total };
    } catch (error: any) {
      console.error('[getTestHistory] Critical error:', error);
      console.error('[getTestHistory] Error stack:', error.stack);
      console.error('[getTestHistory] Error message:', error.message);
      
      // Try to verify database connection
      try {
        const testQuery = this.db.prepare('SELECT COUNT(*) as count FROM test_runs').get() as { count: number };
        console.error('[getTestHistory] Database connection OK. Total test_runs:', testQuery.count);
      } catch (dbError: any) {
        console.error('[getTestHistory] Database connection test FAILED:', dbError.message);
      }
      
      // Return empty result rather than throwing to prevent UI crashes
      return { results: [], total: 0 };
    }
  }

  /**
   * Diagnostic method to check why a specific test ID is not appearing in history
   * @param testId The test ID to check
   * @param filters Optional filters that are currently applied
   * @returns Diagnostic information about why the test might not be showing
   */
  async diagnoseTestHistoryVisibility(testId: number, filters?: any): Promise<{
    exists: boolean;
    testData: any | null;
    wouldBeIncluded: boolean;
    reason?: string;
    filterDetails: {
      dateFilter: { active: boolean; testDate?: string; filterStart?: string; filterEnd?: string; wouldMatch: boolean };
      pagination: { position?: number; currentPage?: number; testsBefore?: number; onCurrentPage: boolean };
      referenceFilter: { active: boolean; testReference?: string; filterReference?: string; wouldMatch: boolean };
      operatorFilter: { active: boolean; testOperator?: string; filterOperator?: string; wouldMatch: boolean };
      resultFilter: { active: boolean; testResult?: boolean; filterResult?: string; wouldMatch: boolean };
    };
  }> {
    // Check if test exists
    const testData = this.db.prepare('SELECT * FROM test_runs WHERE id = ?').get(testId) as any | undefined;
    
    if (!testData) {
      return {
        exists: false,
        testData: null,
        wouldBeIncluded: false,
        reason: 'Test ID does not exist in database',
        filterDetails: {
          dateFilter: { active: false, wouldMatch: false },
          pagination: { onCurrentPage: false },
          referenceFilter: { active: false, wouldMatch: false },
          operatorFilter: { active: false, wouldMatch: false },
          resultFilter: { active: false, wouldMatch: false },
        },
      };
    }

    const appliedFilters = filters || {};
    const startDate = appliedFilters.startDate ?? appliedFilters.start_date;
    const endDate = appliedFilters.endDate ?? appliedFilters.end_date;
    const referenceId = appliedFilters.referenceId ?? appliedFilters.reference_id;
    const operatorId = appliedFilters.operatorId ?? appliedFilters.operator_id;
    const result = appliedFilters.result ?? appliedFilters.overall_result;
    const limit = appliedFilters.limit || 100;
    const offset = appliedFilters.offset || 0;

    // Check date filters
    const testTimestamp = new Date(testData.timestamp);
    let dateFilterMatch = true;
    let dateFilterReason = '';
    if (startDate) {
      const filterStart = new Date(startDate);
      if (testTimestamp < filterStart) {
        dateFilterMatch = false;
        dateFilterReason = `Test date (${testData.timestamp}) is before filter start date (${startDate})`;
      }
    }
    if (endDate && dateFilterMatch) {
      const filterEnd = new Date(endDate);
      if (testTimestamp > filterEnd) {
        dateFilterMatch = false;
        dateFilterReason = `Test date (${testData.timestamp}) is after filter end date (${endDate})`;
      }
    }

    // Check reference filter
    let referenceMatch = true;
    if (referenceId && testData.reference_id !== referenceId) {
      referenceMatch = false;
    }

    // Check operator filter
    let operatorMatch = true;
    if (operatorId && testData.operator_id !== operatorId) {
      operatorMatch = false;
    }

    // Check result filter
    let resultMatch = true;
    if (result !== undefined && result !== null && result !== '') {
      if (typeof result === 'string') {
        const normalized = result.toUpperCase();
        if (normalized === 'PASS' && testData.overall_result !== 1) {
          resultMatch = false;
        } else if (normalized === 'FAIL' && testData.overall_result !== 0) {
          resultMatch = false;
        }
      } else if (typeof result === 'number' && testData.overall_result !== result) {
        resultMatch = false;
      }
    }

    // Check pagination position
    let testsBeforeCount = 0;
    let onCurrentPage = false;
    
    if (dateFilterMatch && referenceMatch && operatorMatch && resultMatch) {
      // Count how many tests come before this one (newer tests by ID)
      let beforeQuery = 'SELECT COUNT(*) as count FROM test_runs tr WHERE tr.id > ?';
      const beforeValues: any[] = [testId];
      
      if (startDate) {
        beforeQuery += ' AND tr.timestamp >= ?';
        beforeValues.push(startDate);
      }
      if (endDate) {
        beforeQuery += ' AND tr.timestamp <= ?';
        beforeValues.push(endDate);
      }
      if (referenceId) {
        beforeQuery += ' AND tr.reference_id = ?';
        beforeValues.push(referenceId);
      }
      if (operatorId) {
        beforeQuery += ' AND tr.operator_id = ?';
        beforeValues.push(operatorId);
      }
      if (result !== undefined && result !== null && result !== '') {
        if (typeof result === 'string') {
          const normalized = result.toUpperCase();
          if (normalized === 'PASS') {
            beforeQuery += ' AND tr.overall_result = 1';
          } else if (normalized === 'FAIL') {
            beforeQuery += ' AND tr.overall_result = 0';
          }
        } else if (typeof result === 'number') {
          beforeQuery += ' AND tr.overall_result = ?';
          beforeValues.push(result);
        }
      }
      
      const beforeResult = this.db.prepare(beforeQuery).get(...beforeValues) as { count: number } | undefined;
      testsBeforeCount = beforeResult?.count || 0;
      
      // Check if it would be on current page
      const currentPageStart = offset;
      const currentPageEnd = offset + limit;
      onCurrentPage = testsBeforeCount >= currentPageStart && testsBeforeCount < currentPageEnd;
    }

    const wouldBeIncluded = dateFilterMatch && referenceMatch && operatorMatch && resultMatch;
    
    let reason: string | undefined;
    if (!wouldBeIncluded) {
      if (!dateFilterMatch) {
        reason = dateFilterReason || 'Test is filtered out by date filter';
      } else if (!referenceMatch) {
        reason = `Test reference_id (${testData.reference_id}) does not match filter (${referenceId})`;
      } else if (!operatorMatch) {
        reason = `Test operator_id (${testData.operator_id}) does not match filter (${operatorId})`;
      } else if (!resultMatch) {
        reason = `Test result (${testData.overall_result ? 'PASS' : 'FAIL'}) does not match filter (${result})`;
      }
    } else if (!onCurrentPage) {
      reason = `Test is on a different page. It has ${testsBeforeCount} newer tests before it, so it would appear at position ${testsBeforeCount + 1} (page starts at ${offset + 1}, page size: ${limit})`;
    }

    return {
      exists: true,
      testData: {
        id: testData.id,
        timestamp: testData.timestamp,
        reference_id: testData.reference_id,
        operator_id: testData.operator_id,
        overall_result: testData.overall_result,
        barcode: testData.barcode,
      },
      wouldBeIncluded,
      reason,
      filterDetails: {
        dateFilter: {
          active: !!(startDate || endDate),
          testDate: testData.timestamp,
          filterStart: startDate,
          filterEnd: endDate,
          wouldMatch: dateFilterMatch,
        },
        pagination: {
          position: wouldBeIncluded ? testsBeforeCount + 1 : undefined,
          currentPage: Math.floor(offset / limit) + 1,
          testsBefore: wouldBeIncluded ? testsBeforeCount : undefined,
          onCurrentPage,
        },
        referenceFilter: {
          active: !!referenceId,
          testReference: testData.reference_id,
          filterReference: referenceId,
          wouldMatch: referenceMatch,
        },
        operatorFilter: {
          active: !!operatorId,
          testOperator: testData.operator_id,
          filterOperator: operatorId,
          wouldMatch: operatorMatch,
        },
        resultFilter: {
          active: result !== undefined && result !== null && result !== '',
          testResult: testData.overall_result === 1,
          filterResult: result as string,
          wouldMatch: resultMatch,
        },
      },
    };
  }

  /**
   * Cleanup old test history records
   * Removes test runs older than the specified number of days
   * @param daysToKeep Number of days of history to keep (default: 365)
   * @returns Number of records deleted
   */
  async cleanupOldTestHistory(daysToKeep: number = 365): Promise<number> {
    try {
      // Get RTC time for cutoff calculation (consistency with stored timestamps)
      const { getCurrentTime } = require('../utils/TimeUtils');
      const cutoffDate = await getCurrentTime();
      cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);
      const cutoffDateISO = cutoffDate.toISOString();

      // Delete old test runs (chamber_test_results will be deleted via CASCADE)
      const deleteStmt = this.db.prepare(`
        DELETE FROM test_runs 
        WHERE timestamp < ?
      `);

      const result = deleteStmt.run(cutoffDateISO);
      const deletedCount = result.changes || 0;

      // Vacuum database to reclaim space after deletion
      if (deletedCount > 0) {
        this.db.exec('VACUUM');
        console.log(`[cleanupOldTestHistory] Deleted ${deletedCount} test history records older than ${daysToKeep} days`);
      }

      return deletedCount;
    } catch (error: any) {
      console.error('[cleanupOldTestHistory] Error cleaning up old test history:', error);
      throw new Error(`Failed to cleanup old test history: ${error.message || String(error)}`);
    }
  }

  /**
   * Clear all test history data from the database
   * Deletes all saved test results including:
   * - All test_runs records (all saved test executions)
   * - All chamber_test_results records (all chamber-specific test data)
   * @returns Object with counts of deleted chamber results and test runs
   */
  async clearAllTestHistory(): Promise<{ chamberResultsDeleted: number; testRunsDeleted: number }> {
    try {
      // Delete all chamber_test_results first
      const deleteChambers = this.db.prepare('DELETE FROM chamber_test_results');
      const chamberResult = deleteChambers.run();
      const chamberResultsDeleted = chamberResult.changes || 0;

      console.log(`[clearAllTestHistory] Deleted ${chamberResultsDeleted} chamber results`);

      // Delete all test_runs (all saved test results)
      const deleteTestRuns = this.db.prepare('DELETE FROM test_runs');
      const testRunResult = deleteTestRuns.run();
      const testRunsDeleted = testRunResult.changes || 0;

      console.log(`[clearAllTestHistory] Deleted ${testRunsDeleted} test runs (all saved test results)`);

      // Vacuum database to reclaim space after deletion
      if (chamberResultsDeleted > 0 || testRunsDeleted > 0) {
        this.db.exec('VACUUM');
        console.log(`[clearAllTestHistory] Database vacuumed after clearing ${chamberResultsDeleted} chamber results and ${testRunsDeleted} test runs`);
      }

      return {
        chamberResultsDeleted,
        testRunsDeleted
      };
    } catch (error: any) {
      console.error('[clearAllTestHistory] Error clearing all test history:', error);
      throw new Error(`Failed to clear all test history: ${error.message || String(error)}`);
    }
  }

  /**
   * Get statistics about test history
   * @returns Object with total count, oldest record date, newest record date
   */
  async getTestHistoryStats(): Promise<{ total: number; oldestDate: string | null; newestDate: string | null }> {
    try {
      const stats = this.db.prepare(`
        SELECT 
          COUNT(*) as total,
          MIN(timestamp) as oldestDate,
          MAX(timestamp) as newestDate
        FROM test_runs
      `).get() as { total: number; oldestDate: string | null; newestDate: string | null };

      return {
        total: stats.total || 0,
        oldestDate: stats.oldestDate || null,
        newestDate: stats.newestDate || null,
      };
    } catch (error: any) {
      console.error('[getTestHistoryStats] Error getting test history stats:', error);
      return { total: 0, oldestDate: null, newestDate: null };
    }
  }

  async getTestRunWithChambers(testRunId: number): Promise<any> {
    // Get test run with operator information
    const testRun = this.db.prepare(`
      SELECT tr.*, u.username as operator_name, u.id_number as operator_id_number
      FROM test_runs tr
      LEFT JOIN users u ON tr.operator_id = u.id_number
      WHERE tr.id = ?
    `).get(testRunId) as any;
    if (!testRun) return null;
    
    // Filter chambers based on configured chamber_count
    const chamberCount = this.getChamberCount();
    const allChambers = this.db.prepare('SELECT * FROM chamber_test_results WHERE test_run_id = ? ORDER BY chamber_number').all(testRunId) as any[];
    const chambers = allChambers.filter((ch: any) => ch.chamber_number >= 1 && ch.chamber_number <= chamberCount);
    
    // Get override information from counter_overrides if override_reason exists or counter_override is set
    let qualityOverride: any = undefined;
    // Check explicitly for counter_override (can be 0 or 1) and override_reason
    const hasOverride = Boolean(testRun.override_reason) || Boolean(testRun.counter_override);
    if (hasOverride) {
      // Try to find the override record by barcode and test_result_id (or just barcode if no test_result_id match)
      // Also try by reference_barcode as fallback
      let overrideRecord = this.db.prepare(`
        SELECT override_username, override_user_id, reason, comment, override_timestamp, created_at 
        FROM counter_overrides 
        WHERE barcode = ? AND (test_result_id = ? OR test_result_id IS NULL)
        ORDER BY CASE WHEN test_result_id = ? THEN 0 ELSE 1 END, created_at DESC
        LIMIT 1
      `).get(testRun.barcode || '', testRunId, testRunId) as any;
      
      // If not found by barcode, try by reference_barcode
      if (!overrideRecord && testRun.reference_barcode) {
        overrideRecord = this.db.prepare(`
          SELECT override_username, override_user_id, reason, comment, override_timestamp, created_at 
          FROM counter_overrides 
          WHERE barcode = ? AND (test_result_id = ? OR test_result_id IS NULL)
          ORDER BY CASE WHEN test_result_id = ? THEN 0 ELSE 1 END, created_at DESC
          LIMIT 1
        `).get(testRun.reference_barcode, testRunId, testRunId) as any;
      }
      
      // If still not found, try to find any override for this barcode (without test_result_id constraint)
      if (!overrideRecord && testRun.barcode) {
        overrideRecord = this.db.prepare(`
          SELECT override_username, override_user_id, reason, comment, override_timestamp, created_at 
          FROM counter_overrides 
          WHERE barcode = ?
          ORDER BY created_at DESC
          LIMIT 1
        `).get(testRun.barcode) as any;
      }
      
      // Last resort: try by reference_barcode without test_result_id constraint
      if (!overrideRecord && testRun.reference_barcode) {
        overrideRecord = this.db.prepare(`
          SELECT override_username, override_user_id, reason, comment, override_timestamp, created_at 
          FROM counter_overrides 
          WHERE barcode = ?
          ORDER BY created_at DESC
          LIMIT 1
        `).get(testRun.reference_barcode) as any;
      }
      
      if (overrideRecord) {
        // Extract error code from reason if present (format: "ERROR_CODE - Reason text")
        const reasonParts = overrideRecord.reason ? overrideRecord.reason.split(' - ') : [];
        const errorCode = reasonParts.length > 1 && ['DUPLICATE', 'INVALID_SEQUENCE', 'BACKWARD'].includes(reasonParts[0]) 
          ? reasonParts[0] 
          : null;
        const reasonText = reasonParts.length > 1 ? reasonParts.slice(1).join(' - ') : (overrideRecord.reason || testRun.override_reason);
        
        // Convert timestamp - handle both override_timestamp (TIMESTAMP) and created_at (INTEGER)
        let overrideTimestamp: string | null = null;
        if (overrideRecord.override_timestamp) {
          overrideTimestamp = overrideRecord.override_timestamp;
        } else if (overrideRecord.created_at) {
          // created_at is INTEGER (milliseconds), convert to ISO string
          const timestamp = typeof overrideRecord.created_at === 'number' 
            ? new Date(overrideRecord.created_at).toISOString()
            : overrideRecord.created_at;
          overrideTimestamp = timestamp;
        }
        
        qualityOverride = {
          applied: true,
          quality_user: overrideRecord.override_username || null,
          quality_user_id: overrideRecord.override_user_id || null,
          reason: reasonText,
          error_code: errorCode || testRun.override_reason?.split(' - ')[0] || null,
          comment: overrideRecord.comment || null,
          override_timestamp: overrideTimestamp,
        };
      } else if (testRun.override_reason) {
        // Fallback: use override_reason from test_runs if no counter_overrides record found
        // Extract error code from override_reason if present
        const reasonParts = testRun.override_reason.split(' - ');
        const errorCode = reasonParts.length > 1 && ['DUPLICATE', 'INVALID_SEQUENCE', 'BACKWARD'].includes(reasonParts[0]) 
          ? reasonParts[0] 
          : null;
        const reasonText = reasonParts.length > 1 ? reasonParts.slice(1).join(' - ') : testRun.override_reason;
        
        qualityOverride = {
          applied: true,
          reason: reasonText,
          error_code: errorCode,
        };
      } else if (testRun.counter_override) {
        // If counter_override is set but no override record found, still mark as applied
        // This handles cases where override was applied but record wasn't properly linked
        qualityOverride = {
          applied: true,
          reason: testRun.override_reason || 'Quality override applied',
        };
      }
    }
    
    return { 
      ...testRun, 
      chambers,
      quality_override: qualityOverride,
    };
  }

  // Link override to test result after test is created
  async linkOverrideToTestResult(barcode: string, testResultId: number, referenceBarcode?: string): Promise<boolean> {
    try {
      // First check if override is already linked to this test
      const existingLink = this.db.prepare(`
        SELECT id FROM counter_overrides 
        WHERE test_result_id = ? 
        LIMIT 1
      `).get(testResultId) as { id: number } | undefined;
      
      if (existingLink) {
        console.log(`[linkOverrideToTestResult] Override already linked to test result ${testResultId} (override ID: ${existingLink.id})`);
        return true;
      }

      // Get test result information for better matching
      const testRun = this.db.prepare(`
        SELECT timestamp, barcode, reference_barcode 
        FROM test_runs 
        WHERE id = ?
      `).get(testResultId) as { timestamp: string; barcode: string | null; reference_barcode: string | null } | undefined;
      
      if (!testRun) {
        console.warn(`[linkOverrideToTestResult] Test result ${testResultId} not found`);
        return false;
      }

      // Convert test timestamp to milliseconds for comparison
      // test_runs.timestamp is TIMESTAMP string, counter_overrides.created_at is INTEGER milliseconds
      const testTimestamp = new Date(testRun.timestamp).getTime();
      
      // Use actual barcode and reference_barcode from test run if available
      const actualBarcode = testRun.barcode || barcode;
      const actualReferenceBarcode = testRun.reference_barcode || referenceBarcode;

      // Extended time window: look for overrides created within 10 minutes before or 2 minutes after test
      // This handles cases where override happens just before test, or slightly after due to timing
      const timeWindowBeforeMs = 10 * 60 * 1000; // 10 minutes before
      const timeWindowAfterMs = 2 * 60 * 1000;   // 2 minutes after
      const minCreatedAt = testTimestamp - timeWindowBeforeMs;
      const maxCreatedAt = testTimestamp + timeWindowAfterMs;

      // Strategy 1: Find override by exact barcode match within time window
      let overrideToLink = this.db.prepare(`
        SELECT id, created_at, barcode
        FROM counter_overrides 
        WHERE barcode = ? 
          AND test_result_id IS NULL
          AND created_at >= ?
          AND created_at <= ?
        ORDER BY ABS(created_at - ?) ASC, created_at DESC
        LIMIT 1
      `).get(actualBarcode, minCreatedAt, maxCreatedAt, testTimestamp) as { id: number; created_at: number; barcode: string } | undefined;

      // Strategy 2: If not found, try by reference_barcode within time window
      if (!overrideToLink && actualReferenceBarcode) {
        overrideToLink = this.db.prepare(`
          SELECT id, created_at, barcode
          FROM counter_overrides 
          WHERE barcode = ? 
            AND test_result_id IS NULL
            AND created_at >= ?
            AND created_at <= ?
          ORDER BY ABS(created_at - ?) ASC, created_at DESC
          LIMIT 1
        `).get(actualReferenceBarcode, minCreatedAt, maxCreatedAt, testTimestamp) as { id: number; created_at: number; barcode: string } | undefined;
      }

      // Strategy 3: If still not found, find the most recent unlinked override for this barcode (extended time window)
      if (!overrideToLink) {
        overrideToLink = this.db.prepare(`
          SELECT id, created_at, barcode
          FROM counter_overrides 
          WHERE barcode = ? 
            AND test_result_id IS NULL
            AND created_at >= ?
          ORDER BY created_at DESC
          LIMIT 1
        `).get(actualBarcode, testTimestamp - (30 * 60 * 1000)) as { id: number; created_at: number; barcode: string } | undefined; // 30 minutes before
      }

      // Strategy 4: Try by reference_barcode with extended time window
      if (!overrideToLink && actualReferenceBarcode) {
        overrideToLink = this.db.prepare(`
          SELECT id, created_at, barcode
          FROM counter_overrides 
          WHERE barcode = ? 
            AND test_result_id IS NULL
            AND created_at >= ?
          ORDER BY created_at DESC
          LIMIT 1
        `).get(actualReferenceBarcode, testTimestamp - (30 * 60 * 1000)) as { id: number; created_at: number; barcode: string } | undefined;
      }

      // Strategy 5: Last resort - find any unlinked override for this barcode (no time constraint)
      // This handles edge cases where there's a significant delay
      if (!overrideToLink) {
        overrideToLink = this.db.prepare(`
          SELECT id, created_at, barcode
          FROM counter_overrides 
          WHERE barcode = ? 
            AND test_result_id IS NULL
          ORDER BY created_at DESC
          LIMIT 1
        `).get(actualBarcode) as { id: number; created_at: number; barcode: string } | undefined;
      }

      // Strategy 6: Final fallback - try reference_barcode without time constraint
      if (!overrideToLink && actualReferenceBarcode) {
        overrideToLink = this.db.prepare(`
          SELECT id, created_at, barcode
          FROM counter_overrides 
          WHERE barcode = ? 
            AND test_result_id IS NULL
          ORDER BY created_at DESC
          LIMIT 1
        `).get(actualReferenceBarcode) as { id: number; created_at: number; barcode: string } | undefined;
      }

      if (overrideToLink) {
        // Update the specific override record by ID (SQLite doesn't support ORDER BY in UPDATE)
        const updateResult = this.db.prepare(`
          UPDATE counter_overrides 
          SET test_result_id = ?
          WHERE id = ?
        `).run(testResultId, overrideToLink.id);

        if (updateResult.changes > 0) {
          const timeDiff = Math.abs(overrideToLink.created_at - testTimestamp);
          const timeDiffSeconds = Math.round(timeDiff / 1000);
          console.log(`[linkOverrideToTestResult] ✅ Successfully linked override ${overrideToLink.id} to test result ${testResultId}`);
          console.log(`[linkOverrideToTestResult]   Barcode: ${overrideToLink.barcode}, Time difference: ${timeDiffSeconds}s`);
          return true;
        } else {
          console.warn(`[linkOverrideToTestResult] ⚠️  Failed to update override ${overrideToLink.id} - no rows affected`);
          return false;
        }
      } else {
        console.warn(`[linkOverrideToTestResult] ⚠️  No unlinked override found for test result ${testResultId}`);
        console.warn(`[linkOverrideToTestResult]   Searched barcode: ${actualBarcode}, reference: ${actualReferenceBarcode || 'N/A'}`);
        
        // Log available overrides for debugging
        const availableOverrides = this.db.prepare(`
          SELECT id, barcode, test_result_id, created_at 
          FROM counter_overrides 
          WHERE (barcode = ? OR barcode = ?)
            AND test_result_id IS NULL
          ORDER BY created_at DESC
          LIMIT 10
        `).all(actualBarcode, actualReferenceBarcode || '') as Array<{ id: number; barcode: string; test_result_id: number | null; created_at: number }>;
        
        if (availableOverrides.length > 0) {
          console.warn(`[linkOverrideToTestResult]   Found ${availableOverrides.length} unlinked override(s) for this barcode:`);
          availableOverrides.forEach(o => {
            const timeDiff = Math.abs(o.created_at - testTimestamp);
            const timeDiffSeconds = Math.round(timeDiff / 1000);
            console.warn(`[linkOverrideToTestResult]     - Override ${o.id}: barcode=${o.barcode}, created=${new Date(o.created_at).toISOString()}, time_diff=${timeDiffSeconds}s`);
          });
        }
        return false;
      }
    } catch (error) {
      console.error('[linkOverrideToTestResult] ❌ Error linking override to test result:', error);
      // Don't throw - this is not critical for test execution
      return false;
    }
  }

  /**
   * Retroactively link unlinked overrides to test results
   * This method can be used to fix existing unlinked overrides
   * @param testId Optional test ID to link for a specific test, or undefined to process all unlinked overrides
   * @returns Number of overrides successfully linked
   */
  async linkUnlinkedOverrides(testId?: number): Promise<number> {
    try {
      let linkedCount = 0;

      if (testId) {
        // Link for a specific test
        const testRun = this.db.prepare(`
          SELECT id, timestamp, barcode, reference_barcode 
          FROM test_runs 
          WHERE id = ?
        `).get(testId) as { id: number; timestamp: string; barcode: string | null; reference_barcode: string | null } | undefined;

        if (!testRun) {
          console.warn(`[linkUnlinkedOverrides] Test ${testId} not found`);
          return 0;
        }

        const result = await this.linkOverrideToTestResult(
          testRun.barcode || '',
          testId,
          testRun.reference_barcode || undefined
        );
        return result ? 1 : 0;
      } else {
        // Process all tests with counter_override flag or override_reason but no linked override
        const testsToLink = this.db.prepare(`
          SELECT id, timestamp, barcode, reference_barcode, counter_override, override_reason
          FROM test_runs
          WHERE (counter_override = 1 OR override_reason IS NOT NULL)
            AND id NOT IN (
              SELECT DISTINCT test_result_id 
              FROM counter_overrides 
              WHERE test_result_id IS NOT NULL
            )
          ORDER BY timestamp DESC
        `).all() as Array<{
          id: number;
          timestamp: string;
          barcode: string | null;
          reference_barcode: string | null;
          counter_override: number;
          override_reason: string | null;
        }>;

        console.log(`[linkUnlinkedOverrides] Found ${testsToLink.length} tests with override flags but no linked override record`);

        for (const test of testsToLink) {
          const result = await this.linkOverrideToTestResult(
            test.barcode || '',
            test.id,
            test.reference_barcode || undefined
          );
          if (result) {
            linkedCount++;
          }
        }

        console.log(`[linkUnlinkedOverrides] Successfully linked ${linkedCount} out of ${testsToLink.length} tests`);
        return linkedCount;
      }
    } catch (error) {
      console.error('[linkUnlinkedOverrides] Error linking unlinked overrides:', error);
      return 0;
    }
  }

  // Test results
  /**
   * Create a test run placeholder at test start to enable error linking during execution
   * Returns the test_run_id that can be used immediately for error logging
   */
  async createTestRunPlaceholder(result: {
    operator_id: string
    operator_username?: string | null
    test_mode?: string
    reference_barcode?: string | null
    barcode?: string | null
    counter_value?: number | null
    counter_override?: boolean
    override_reason?: string | null
  }): Promise<number> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Insert test run with minimal data (will be updated when test completes)
    const columns = this.db.prepare("PRAGMA table_info(test_runs)").all() as Array<{ name: string }>;
    const columnNames = columns.map(col => col.name);
    const hasOperatorUsername = columnNames.includes('operator_username');
    
    let runResult: Database.RunResult;
    
    if (hasOperatorUsername) {
      const insertRun = this.db.prepare(
        'INSERT INTO test_runs (timestamp, operator_id, operator_username, reference_id, reference_barcode, barcode, counter_value, counter_override, override_reason, test_mode, test_duration, overall_result, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      runResult = insertRun.run(
        rtcTimestamp,
        result.operator_id,
        result.operator_username || null,
        null, // reference_id (not set at start)
        result.reference_barcode || null,
        result.barcode || null,
        result.counter_value || null,
        result.counter_override ? 1 : 0,
        result.override_reason || null,
        result.test_mode || 'manual',
        0, // test_duration (will be updated)
        -1, // overall_result = -1 indicates in-progress (will be updated)
        null // notes (will be updated)
      );
    } else {
      // Fallback for older schema without operator_username
      const insertRun = this.db.prepare(
        'INSERT INTO test_runs (timestamp, operator_id, reference_id, reference_barcode, barcode, counter_value, counter_override, override_reason, test_mode, test_duration, overall_result, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      runResult = insertRun.run(
        rtcTimestamp,
        result.operator_id,
        null, // reference_id (not set at start)
        result.reference_barcode || null,
        result.barcode || null,
        result.counter_value || null,
        result.counter_override ? 1 : 0,
        result.override_reason || null,
        result.test_mode || 'manual',
        0, // test_duration (will be updated)
        -1, // overall_result = -1 indicates in-progress (will be updated)
        null // notes (will be updated)
      );
    }
    
    const testRunId = runResult.lastInsertRowid as number;
    console.log(`[createTestRunPlaceholder] Test run placeholder created with ID: ${testRunId}`);
    
    // For sequential mode tests, save barcode to scan_history when test starts
    // This ensures scan_history only contains barcodes from tests that actually started,
    // not from validations that didn't lead to tests
    if (result.test_mode === 'sequential' && result.barcode && result.counter_value !== null && result.counter_value !== undefined) {
      try {
        // Parse barcode to get reference_id
        const counterManager = this.getGlobalCounterManager();
        const parsed = counterManager.parseBarcode(result.barcode);
        
        if (parsed) {
          // Get RTC time for timestamps
          const { getCurrentTimestamp } = require('../utils/TimeUtils');
          const rtcTimestampMs = await getCurrentTimestamp();
          
          // Check if this was a reset event by checking counter_state
          // Note: reset_pending flag may have been cleared, so we check if counter_value is 1
          // and if last_barcode matches current barcode to infer reset (not perfect but reasonable)
          const counterState = await this.getCounterStatus();
          const isReset = result.counter_value === 1 && counterState.reset_pending === 1;
          
          // Check if an override exists for this barcode (might have been applied before test started)
          const existingOverride = this.db.prepare(`
            SELECT id, reason FROM counter_overrides 
            WHERE barcode = ? 
            ORDER BY override_timestamp DESC 
            LIMIT 1
          `).get(result.barcode) as { id: number; reason: string } | undefined;
          
          // Determine override_applied flag: use result.counter_override OR existing override
          const overrideApplied = result.counter_override || (existingOverride ? 1 : 0);
          const overrideReason = result.override_reason || existingOverride?.reason || null;
          
          // Insert into scan_history with link to test_result_id
          // Use INSERT OR IGNORE to handle race condition where same barcode might be inserted twice
          // (shouldn't happen if duplicate detection works correctly, but this prevents errors)
          const insertResult = this.db.prepare(`
            INSERT OR IGNORE INTO scan_history (
              barcode, reference_id, counter_value, scanned_at, 
              user_id, username, override_applied, override_reason, reset_event, created_at, test_result_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            result.barcode,
            parsed.referenceId,
            result.counter_value,
            rtcTimestamp,
            result.operator_id || null,
            result.operator_username || null,
            overrideApplied,
            overrideReason,
            isReset ? 1 : 0,
            rtcTimestampMs,
            testRunId
          );
          
          // If changes === 0, the barcode already existed (duplicate test detected)
          if (insertResult.changes === 0) {
            console.warn(`[createTestRunPlaceholder] Barcode "${result.barcode}" already exists in scan_history - duplicate test detected (changes: ${insertResult.changes})`);
          }
          
          console.log(`[createTestRunPlaceholder] Barcode "${result.barcode}" saved to scan_history with test_result_id: ${testRunId}`);
        } else {
          console.warn(`[createTestRunPlaceholder] Failed to parse barcode "${result.barcode}" for scan_history - skipping`);
        }
      } catch (error: any) {
        // Log error but don't fail test start - scan_history is important but not critical
        console.error(`[createTestRunPlaceholder] Error saving barcode to scan_history:`, error);
      }
    }
    
    return testRunId;
  }

  /**
   * Update an existing test run with complete test data
   */
  async updateTestResult(testRunId: number, result: {
    test_duration: number
    overall_result: number
    notes?: string | null
    chambers?: Array<{
      chamber_number: number
      is_enabled: boolean
      pressure_target: number
      pressure_threshold: number
      pressure_tolerance: number
      initial_pressure: number
      final_pressure: number
      min_pressure: number
      max_pressure: number
      average_pressure: number
      result: number
      failure_reason?: string | null
    }>
  }): Promise<void> {
    // Update test run with complete data
    const updateRun = this.db.prepare(
      'UPDATE test_runs SET test_duration = ?, overall_result = ?, notes = ? WHERE id = ?'
    );
    updateRun.run(
      result.test_duration,
      result.overall_result,
      result.notes || null,
      testRunId
    );

    // Delete existing chamber results for this test run (in case of re-save)
    const deleteChambers = this.db.prepare('DELETE FROM chamber_test_results WHERE test_run_id = ?');
    deleteChambers.run(testRunId);

    // Insert chamber results if provided
    // Validate chambers against build-time chamber_count
    // CRITICAL: Chamber count is ONLY checked at build time (npm run build)
    // In production, it works according to the chamber_count set before building
    const buildTimeChamberCount = this.getChamberCount();
    if (result.chambers && Array.isArray(result.chambers)) {
      const insertChamber = this.db.prepare(
        'INSERT INTO chamber_test_results (test_run_id, chamber_number, is_enabled, pressure_target, pressure_threshold, pressure_tolerance, initial_pressure, final_pressure, min_pressure, max_pressure, average_pressure, result, failure_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const chamber of result.chambers) {
        // Validate chamber_number is within build-time configured range
        const chNum = chamber.chamber_number;
        if (chNum < 1 || chNum > buildTimeChamberCount) {
          console.warn(`Skipping chamber ${chNum} for test run ${testRunId} - exceeds build-time chamber_count (${buildTimeChamberCount})`);
          continue;
        }
        insertChamber.run(
          testRunId,
          chNum,
          chamber.is_enabled ? 1 : 0,
          chamber.pressure_target,
          chamber.pressure_threshold,
          chamber.pressure_tolerance,
          chamber.initial_pressure,
          chamber.final_pressure,
          chamber.min_pressure,
          chamber.max_pressure,
          chamber.average_pressure,
          chamber.result || 0,
          chamber.failure_reason
        );
      }
    }

    console.log(`[updateTestResult] Test run ${testRunId} updated with complete data`);
  }

  /**
   * Delete a test run and its associated chamber results
   * Used when test is stopped by user (stopped tests should not be recorded)
   */
  async deleteTestRun(testRunId: number): Promise<void> {
    try {
      // Delete chamber results first (foreign key constraint)
      const deleteChambers = this.db.prepare('DELETE FROM chamber_test_results WHERE test_run_id = ?');
      deleteChambers.run(testRunId);
      
      // Delete test run
      const deleteRun = this.db.prepare('DELETE FROM test_runs WHERE id = ?');
      const result = deleteRun.run(testRunId);
      
      if (result.changes > 0) {
        console.log(`[deleteTestRun] Deleted test run ${testRunId} and its chamber results`);
      } else {
        console.warn(`[deleteTestRun] Test run ${testRunId} not found or already deleted`);
      }
    } catch (error: any) {
      console.error(`[deleteTestRun] Failed to delete test run ${testRunId}:`, error);
      throw error;
    }
  }

  async createTestResult(result: any): Promise<number> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Insert test run
    // Check if operator_username column exists
    const columns = this.db.prepare("PRAGMA table_info(test_runs)").all() as Array<{ name: string }>;
    const columnNames = columns.map(col => col.name);
    const hasOperatorUsername = columnNames.includes('operator_username');
    
    let runResult: Database.RunResult;
    
    if (hasOperatorUsername) {
      const insertRun = this.db.prepare(
        'INSERT INTO test_runs (timestamp, operator_id, operator_username, reference_id, reference_barcode, barcode, counter_value, counter_override, override_reason, test_mode, test_duration, overall_result, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      runResult = insertRun.run(
        rtcTimestamp,
        result.operator_id,
        result.operator_username || null,
        result.reference_id,
        result.reference_barcode,
        result.barcode || null,
        result.counter_value || null,
        result.counter_override ? 1 : 0,
        result.override_reason || null,
        result.test_mode || 'manual',
        result.test_duration,
        result.overall_result || 0,
        result.notes
      );
    } else {
      // Fallback for older schema without operator_username
      const insertRun = this.db.prepare(
        'INSERT INTO test_runs (timestamp, operator_id, reference_id, reference_barcode, barcode, counter_value, counter_override, override_reason, test_mode, test_duration, overall_result, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      runResult = insertRun.run(
        rtcTimestamp,
        result.operator_id,
        result.reference_id,
        result.reference_barcode,
        result.barcode || null,
        result.counter_value || null,
        result.counter_override ? 1 : 0,
        result.override_reason || null,
        result.test_mode || 'manual',
        result.test_duration,
        result.overall_result || 0,
        result.notes
      );
    }
    
    const testRunId = runResult.lastInsertRowid as number;

    // Insert chamber results if provided
    // Validate chambers against build-time chamber_count
    // CRITICAL: Chamber count is ONLY checked at build time (npm run build)
    // In production, it works according to the chamber_count set before building
    const buildTimeChamberCount = this.getChamberCount();
    if (result.chambers && Array.isArray(result.chambers)) {
      const insertChamber = this.db.prepare(
        'INSERT INTO chamber_test_results (test_run_id, chamber_number, is_enabled, pressure_target, pressure_threshold, pressure_tolerance, initial_pressure, final_pressure, min_pressure, max_pressure, average_pressure, result, failure_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const chamber of result.chambers) {
        // Validate chamber_number is within build-time configured range
        const chNum = chamber.chamber_number;
        if (chNum < 1 || chNum > buildTimeChamberCount) {
          console.warn(`Skipping chamber ${chNum} for test run ${testRunId} - exceeds build-time chamber_count (${buildTimeChamberCount})`);
          continue;
        }
        insertChamber.run(
          testRunId,
          chNum,
          chamber.is_enabled ? 1 : 0,
          chamber.pressure_target,
          chamber.pressure_threshold,
          chamber.pressure_tolerance,
          chamber.initial_pressure,
          chamber.final_pressure,
          chamber.min_pressure,
          chamber.max_pressure,
          chamber.average_pressure,
          chamber.result || 0,
          chamber.failure_reason
        );
      }
    }

    // ALWAYS try to link override if barcode exists, regardless of counter_override flag
    // This ensures overrides are linked even if the flag wasn't set properly
    // The override might have been applied but the flag not set due to timing or other issues
    if (result.barcode) {
      // Use setImmediate to ensure this happens after the transaction completes
      // and doesn't block the test result creation
      setImmediate(async () => {
        try {
          const linked = await this.linkOverrideToTestResult(
            result.barcode,
            testRunId,
            result.reference_barcode
          );
          
          // If override was linked, update the test_runs record to reflect this
          if (linked) {
            // Check if we need to update counter_override flag
            const testRun = this.db.prepare('SELECT counter_override, override_reason FROM test_runs WHERE id = ?').get(testRunId) as { counter_override: number; override_reason: string | null } | undefined;
            if (testRun && (testRun.counter_override === 0 || !testRun.override_reason)) {
              // Get the override details from the linked override
              const overrideRecord = this.db.prepare(`
                SELECT reason, override_username, override_user_id, created_at
                FROM counter_overrides 
                WHERE test_result_id = ?
                LIMIT 1
              `).get(testRunId) as { reason: string; override_username: string | null; override_user_id: string | null; created_at: number } | undefined;
              
              if (overrideRecord) {
                // Update test_runs to set counter_override flag and override_reason
                this.db.prepare(`
                  UPDATE test_runs 
                  SET counter_override = 1, 
                      override_reason = ?
                  WHERE id = ?
                `).run(overrideRecord.reason || 'Quality override applied', testRunId);
                console.log(`[createTestResult] ✅ Updated test ${testRunId} with override flag and reason after linking`);
                console.log(`[createTestResult]   Override reason: ${overrideRecord.reason || 'N/A'}, Quality user: ${overrideRecord.override_username || overrideRecord.override_user_id || 'N/A'}`);
              }
            }
          } else {
            console.debug(`[createTestResult] No override found to link for test ${testRunId} with barcode ${result.barcode}`);
          }
        } catch (error) {
          // Log but don't fail - this is a best-effort attempt
          console.warn('[createTestResult] Auto-linking override failed (non-critical):', error);
        }
      });
    }

    return testRunId;
  }

  // Users management
  async getAllUsers(): Promise<any[]> {
    // Get all users with is_bypassed field, excluding default users (admin, maintenance, operator, quality)
    const defaultUsernames = ['admin', 'maintenance', 'operator', 'quality'];
    const placeholders = defaultUsernames.map(() => '?').join(',');
    return this.db.prepare(
      `SELECT u.id, u.username, u.id_number, u.role_id, u.is_active, u.created_at, u.last_login, u.quality_level, u.is_bypassed, r.role_name as role 
       FROM users u 
       LEFT JOIN roles r ON u.role_id = r.id 
       WHERE u.username NOT IN (${placeholders})
       ORDER BY u.username`
    ).all(...defaultUsernames) as any[];
  }

  /**
   * Check if the default admin user (username: 'admin') is active and bypassed
   * Only the default admin user can have bypassed status
   * @returns true if the default admin user is active and bypassed
   */
  hasActiveBypassedUsers(): boolean {
    try {
      const result = this.db
        .prepare('SELECT COUNT(*) as count FROM users WHERE username = ? AND is_active = 1 AND is_bypassed = 1 AND role_id = 1')
        .get('admin') as { count: number };
      return (result?.count || 0) > 0;
    } catch (error) {
      console.warn('Failed to check for bypassed admin user:', error);
      return false;
    }
  }

  async createUser(userData: any): Promise<any> {
    // Validate password - must be provided and not empty
    if (!userData.password || typeof userData.password !== 'string' || userData.password.trim().length === 0) {
      throw new Error('Password is required and cannot be empty');
    }
    // Trim password to match login behavior (login trims passwords)
    const trimmedPassword = userData.password.trim();
    const passwordHash = this.hashPassword(trimmedPassword);
    const roleId = this.db.prepare('SELECT id FROM roles WHERE role_name = ?').get(userData.role || 'OPERATOR') as any;
    
    // For QUALITY users, set quality_level to at least 1 (default 1, allow override if provided)
    // This ensures they have override permissions
    const isQualityRole = (userData.role === 'QUALITY' || roleId?.id === 5);
    const qualityLevel = isQualityRole ? (userData.quality_level || 1) : 0;
    
    const insert = this.db.prepare(
      'INSERT INTO users (username, id_number, password_hash, role_id, is_active, created_by, quality_level) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const result = insert.run(
      userData.username,
      userData.id_number || userData.idNumber || '',
      passwordHash,
      roleId?.id || 3,
      userData.is_active !== undefined ? (userData.is_active ? 1 : 0) : 1,
      userData.created_by || null,
      qualityLevel
    );
    
    console.log('DatabaseManager.createUser: Created user:', {
      username: userData.username,
      role: userData.role,
      role_id: roleId?.id,
      is_quality: isQualityRole,
      quality_level: qualityLevel,
    });
    
    return { user_id: result.lastInsertRowid, id: result.lastInsertRowid };
  }

  async updateUser(userId: string, updates: any): Promise<void> {
    const updateFields: string[] = [];
    const values: any[] = [];

    if (updates.username !== undefined) {
      updateFields.push('username = ?');
      values.push(updates.username);
    }
    if (updates.id_number !== undefined || updates.idNumber !== undefined) {
      updateFields.push('id_number = ?');
      values.push(updates.id_number || updates.idNumber);
    }
    
    // Check if role is being updated to QUALITY
    let roleBeingUpdated = false;
    let isQualityRole = false;
    if (updates.role !== undefined) {
      const roleId = this.db.prepare('SELECT id FROM roles WHERE role_name = ?').get(updates.role) as any;
      if (roleId) {
        updateFields.push('role_id = ?');
        values.push(roleId.id);
        roleBeingUpdated = true;
        isQualityRole = (updates.role === 'QUALITY' || roleId.id === 5);
      }
    }
    
    // If role is being updated to QUALITY, ensure quality_level >= 1
    // If updating quality_level explicitly, use that value
    if (updates.quality_level !== undefined) {
      updateFields.push('quality_level = ?');
      values.push(updates.quality_level);
    } else if (roleBeingUpdated && isQualityRole) {
      // Role changed to QUALITY - check current quality_level
      const currentUser = this.db.prepare('SELECT quality_level FROM users WHERE id = ?').get(userId) as any;
      const currentQualityLevel = currentUser?.quality_level || 0;
      // Only update if quality_level is 0 (set to 1 for QUALITY users)
      if (currentQualityLevel < 1) {
        updateFields.push('quality_level = ?');
        values.push(1);
        console.log('DatabaseManager.updateUser: Setting quality_level to 1 for new QUALITY user');
      }
    } else if (roleBeingUpdated && !isQualityRole) {
      // Role changed away from QUALITY - set quality_level to 0
      updateFields.push('quality_level = ?');
      values.push(0);
    }
    
    if (updates.is_active !== undefined) {
      updateFields.push('is_active = ?');
      values.push(updates.is_active ? 1 : 0);
    }
    if (updates.password !== undefined) {
      // Validate and trim password to match login behavior
      if (typeof updates.password !== 'string' || updates.password.trim().length === 0) {
        throw new Error('Password cannot be empty');
      }
      const trimmedPassword = updates.password.trim();
      updateFields.push('password_hash = ?');
      values.push(this.hashPassword(trimmedPassword));
    }

    if (updateFields.length > 0) {
      values.push(userId);
      this.db.prepare(`UPDATE users SET ${updateFields.join(', ')} WHERE id = ?`).run(...values);
      console.log('DatabaseManager.updateUser: Updated user:', {
        userId,
        updateFields,
        isQualityRole,
      });
    }
  }

  async deleteUser(userId: string): Promise<void> {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = this.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as any;
    if (!user) {
      throw new Error('User not found');
    }
    // Trim passwords to match login behavior
    const trimmedCurrentPassword = currentPassword.trim();
    const trimmedNewPassword = newPassword.trim();
    
    // Validate new password
    if (trimmedNewPassword.length === 0) {
      throw new Error('New password cannot be empty');
    }
    
    const currentHash = this.hashPassword(trimmedCurrentPassword);
    if (user.password_hash !== currentHash) {
      throw new Error('Current password is incorrect');
    }
    const newHash = this.hashPassword(trimmedNewPassword);
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userId);
  }

  // Roles
  async getAllRoles(): Promise<any[]> {
    return this.db.prepare('SELECT * FROM roles ORDER BY level DESC').all() as any[];
  }

  async getRoleTabAccess(): Promise<any> {
    // Get all roles first to ensure we have all roles in the result
    const roles = this.db.prepare('SELECT id, role_name, level FROM roles').all() as any[];
    
    // Initialize result with all roles
    const result: any = {};
    const availableTabs = [
      'login', 
      'main', 
      'calibration', 
      'settings', 
      'reference', 
      'history',
      'error-history',
      // Settings pages
      'settings_general',
      'settings_chambers',
      'settings_users',
      'settings_my_account',
      'settings_diagnostics',
      'settings_history',
      'settings_export',
      'settings_labels',
    ];
    
    roles.forEach((r: any) => {
      // ADMIN role automatically gets all tabs
      if (r.role_name === 'ADMIN') {
        result[r.role_name] = { 
          level: r.level, 
          tabs: [...availableTabs], // ADMIN has all tabs
          available_tabs: availableTabs 
        };
      } else {
        result[r.role_name] = { 
          level: r.level, 
          tabs: [], 
          available_tabs: availableTabs 
        };
      }
    });
    
    // Get role permissions from role_permissions table
    // Permissions are stored with permission_type = 'tabs' and permission_value as JSON array
    // Due to UNIQUE constraint, there should be exactly one row per role for 'tabs' permission_type
    const permissions = this.db.prepare(`
      SELECT rp.role_id, r.role_name, rp.permission_value 
      FROM role_permissions rp 
      JOIN roles r ON rp.role_id = r.id 
      WHERE rp.permission_type = 'tabs'
    `).all() as any[];
    
    // Process each permission row
    permissions.forEach((p: any) => {
      if (result[p.role_name] && p.role_name !== 'ADMIN') {
        // Skip ADMIN - it always has all tabs
        try {
          const tabs = JSON.parse(p.permission_value || '[]');
          if (Array.isArray(tabs)) {
            // Replace tabs array (not append) since there should be only one row per role
            let roleTabs = [...tabs]; // Create a new array to avoid reference issues
            
            // Ensure required tabs (login and main) are always included for QUALITY, MAINTENANCE, OPERATOR, and NONE
            const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
            if (requiredRoles.includes(p.role_name)) {
              if (!roleTabs.includes('login')) {
                roleTabs.push('login')
              }
              if (!roleTabs.includes('main')) {
                roleTabs.push('main')
              }
            }
            
            result[p.role_name].tabs = roleTabs;
          } else {
            console.warn(`Invalid tabs format for role ${p.role_name}: expected array, got ${typeof tabs}`);
            result[p.role_name].tabs = [];
          }
        } catch (error) {
          console.error(`Error parsing tabs for role ${p.role_name}:`, error);
          result[p.role_name].tabs = [];
        }
      } else if (p.role_name === 'ADMIN') {
        // Ensure ADMIN always has all tabs, even if there's a permission record
        result[p.role_name].tabs = [...availableTabs];
      } else {
        console.warn(`Permission found for unknown role: ${p.role_name}`);
      }
    });
    
    // Ensure required tabs are included for roles that don't have permissions set yet
    const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
    requiredRoles.forEach(roleName => {
      if (result[roleName] && result[roleName].tabs) {
        if (!result[roleName].tabs.includes('login')) {
          result[roleName].tabs.push('login')
        }
        if (!result[roleName].tabs.includes('main')) {
          result[roleName].tabs.push('main')
        }
      }
    });

    return result;
  }

  async updateRoleTabAccess(role: string, tabs: string[]): Promise<void> {
    // ADMIN role cannot be updated - it always has all permissions
    if (role === 'ADMIN') {
      return; // Silently ignore attempts to update ADMIN permissions
    }
    
    const roleRecord = this.db.prepare('SELECT id FROM roles WHERE role_name = ?').get(role) as any;
    if (!roleRecord) {
      throw new Error(`Role ${role} not found`);
    }

    // Ensure required tabs (login and main) are always included for QUALITY, MAINTENANCE, OPERATOR, and NONE
    const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
    const tabsToSave = [...tabs]
    if (requiredRoles.includes(role)) {
      if (!tabsToSave.includes('login')) {
        tabsToSave.push('login')
      }
      if (!tabsToSave.includes('main')) {
        tabsToSave.push('main')
      }
    }

    // Use a transaction to ensure atomicity
    const transaction = this.db.transaction(() => {
      // Delete existing tab permissions for this role (only 'tabs' permission_type)
      this.db.prepare('DELETE FROM role_permissions WHERE role_id = ? AND permission_type = ?').run(roleRecord.id, 'tabs');

      // Insert new tab permissions as JSON array
      const insert = this.db.prepare('INSERT INTO role_permissions (role_id, permission_type, permission_value) VALUES (?, ?, ?)');
      insert.run(roleRecord.id, 'tabs', JSON.stringify(tabsToSave));
    });

    transaction();
  }

  // Diagnostics
  async getDiagnostics(): Promise<any> {
    const dbSize = this.db.prepare('SELECT page_count * page_size as size FROM pragma_page_count(), pragma_page_size()').get() as any;
    const userCount = this.db.prepare('SELECT COUNT(*) as count FROM users').get() as any;
    const testCount = this.db.prepare('SELECT COUNT(*) as count FROM test_runs').get() as any;
    
    return {
      database: {
        path: this.dbPath,
        size: dbSize?.size || 0,
      },
      users: {
        total: userCount?.count || 0,
      },
      tests: {
        total: testCount?.count || 0,
      },
    };
  }

  // System time - always uses RTC hardware time
  async getSystemTime(): Promise<any> {
    // Always try to get time from RTC hardware first
    const { getCurrentTime } = require('../utils/TimeUtils');
    const now = await getCurrentTime();
    
    return {
      status: 'success',
      current_time: now.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      time_source: 'rtc', // Always indicate RTC as the time source
    };
  }

  async setSystemTime(datetime: string): Promise<any> {
    try {
      console.log('[setSystemTime] Called with datetime string:', datetime);
      
      const { RTCService } = require('../hardware/RTCService');
      const rtcService = new RTCService();
      
      // Parse the datetime string (expected to be ISO format with timezone)
      // The frontend sends ISO string with timezone offset to preserve intended local time
      let date: Date;
      
      try {
        date = new Date(datetime);
        if (isNaN(date.getTime())) {
          throw new Error('Invalid date');
        }
      } catch (parseError) {
        console.error('[setSystemTime] Invalid date format:', datetime, parseError);
        return {
          status: 'error',
          message: 'Invalid date format',
        };
      }

      // Extract local time components from the parsed date
      // The Date object correctly handles timezone conversion, so getFullYear(), etc.
      // will return the local time components that match what the user intended
      const localYear = date.getFullYear();
      const localMonth = date.getMonth() + 1;
      const localDay = date.getDate();
      const localHours = date.getHours();
      const localMinutes = date.getMinutes();
      const localSeconds = date.getSeconds();
      
      console.log('[setSystemTime] Parsed date - ISO:', date.toISOString(), 'Local time:', 
        `${localYear}-${String(localMonth).padStart(2, '0')}-${String(localDay).padStart(2, '0')} ${String(localHours).padStart(2, '0')}:${String(localMinutes).padStart(2, '0')}:${String(localSeconds).padStart(2, '0')}`);
      
      // Create a new Date object using local time components to ensure we're setting
      // the exact time the user intended (avoiding any timezone conversion issues)
      const localDate = new Date(localYear, localMonth - 1, localDay, localHours, localMinutes, localSeconds, 0);

      // Set both system time and RTC using the local date
      // This ensures the time set matches exactly what the user entered
      const results = await rtcService.setDateTime(localDate);
      
      console.log('[setSystemTime] RTC service results:', JSON.stringify(results));
      
      // Cleanup
      rtcService.cleanup();

      // Build appropriate message based on NTP status
      let message = '';
      if (results.ntpActive) {
        if (results.rtcTimeSet) {
          message = 'RTC hardware updated successfully. System time is synchronized via NTP and was not changed.';
        } else {
          message = 'RTC update failed. System time is synchronized via NTP and was not changed.';
        }
      } else {
        if (results.systemTimeSet) {
          if (results.rtcTimeSet) {
            message = 'System time updated successfully and synced to RTC hardware via hwclock.';
          } else {
            message = 'System time updated successfully, but RTC sync via hwclock failed. Ensure RTC hardware is properly configured.';
          }
        } else {
          message = 'Failed to set system time. Ensure the application has sudo permissions and RTC hardware is available.';
        }
      }

      if (results.systemTimeSet || (results.ntpActive && results.rtcTimeSet)) {
        return {
          status: 'success',
          message: message,
          systemTimeSet: results.systemTimeSet,
          rtcTimeSet: results.rtcTimeSet,
          ntpActive: results.ntpActive,
        };
      } else {
        return {
          status: 'error',
          message: message,
          systemTimeSet: results.systemTimeSet,
          rtcTimeSet: results.rtcTimeSet,
          ntpActive: results.ntpActive,
        };
      }
    } catch (error: any) {
      console.error('Error setting system time:', error);
      return {
        status: 'error',
        message: error?.message || 'Failed to set system time',
      };
    }
  }

  async backupDatabase(): Promise<any> {
    const { getCurrentTimestamp } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimestamp();
    const backupPath = `${this.dbPath}.backup.${rtcTimestamp}`;
    const fs = require('fs');
    fs.copyFileSync(this.dbPath, backupPath);
    return {
      status: 'success',
      backup_path: backupPath,
      message: 'Database backup created successfully',
    };
  }

  async restoreDatabase(backupPath: string): Promise<any> {
    const fs = require('fs');
    
    if (!fs.existsSync(backupPath)) {
      throw new Error(`Backup file not found: ${backupPath}`);
    }

    try {
      if (this.db) {
        this.db.close();
      }
      
      const { getCurrentTimestamp } = require('../utils/TimeUtils');
      const rtcTimestamp = await getCurrentTimestamp();
      const oldDbPath = `${this.dbPath}.old.${rtcTimestamp}`;
      
      if (fs.existsSync(this.dbPath)) {
        fs.copyFileSync(this.dbPath, oldDbPath);
      }
      
      fs.copyFileSync(backupPath, this.dbPath);
      
      this.db = new Database(this.dbPath);
      this.initDatabase();
      
      return {
        status: 'success',
        message: 'Database restored successfully',
        old_backup: oldDbPath
      };
    } catch (error: any) {
      throw new Error(`Failed to restore database: ${error.message}`);
    }
  }

  async getSerialNumber(): Promise<string> {
    const settings = await this.getSystemSettings();
    return settings.serial_number || '';
  }

  // Barcode
  async validateBarcode(barcode: string, testMode: string, userId?: string, username?: string): Promise<any> {
    // For sequential mode, use GlobalCounterManager for validation
    if (testMode === 'sequential') {
      return await this.validateSequentialBarcode(barcode, userId, username);
    }

    // For other modes, use legacy validation
    const reference = await this.getReferenceByBarcode(barcode);
    if (reference) {
      return {
        status: 'success',
        valid: true,
        barcode,
        reference_id: reference.id,
        reference: reference,
      };
    }
    return {
      status: 'error',
      valid: false,
      barcode,
      error_message: 'Barcode not found in database',
    };
  }

  async validateSequentialBarcode(barcode: string, userId?: string, username?: string): Promise<any> {
    try {
      // Get current counter state
      const counterState = await this.getCounterStatus();
      const currentCounter = counterState.current_counter || 0;

      // Get enforce_sequential setting (default to true if not set)
      const systemSettings = await this.getSystemSettings();
      const enforceSequential = systemSettings.enforce_sequential !== false; // Default to true

      // Parse barcode using GlobalCounterManager first (needed for reference ID extraction)
      const counterManager = this.getGlobalCounterManager();
      const parsed = counterManager.parseBarcode(barcode);
      if (!parsed) {
        // Get current config for error message
        const settings = await this.getSystemSettings();
        const refIdLength = settings.sequential_barcode_reference_id_length || 5;
        const counterLength = settings.sequential_barcode_counter_length || 5;
        const totalLength = refIdLength + counterLength;
        return {
          status: 'error',
          valid: false,
          barcode,
          error_message: `Invalid barcode format. Expected ${totalLength} characters: [${refIdLength} chars][${counterLength} digits]`,
          error_code: 'INVALID_FORMAT',
        };
      }

      // Check if reference ID exists
      const referenceIdExists = await this.checkReferenceIdExists(parsed.referenceId);
      
      // Deep duplicate detection: When sequence validation is disabled, perform comprehensive duplicate check
      // This checks scan_history, test_runs, and counter_overrides tables to ensure no duplicate barcodes exist
      // When duplicates are found, return error in same format as sequence validation errors to allow quality override
      // NOTE: When enforce_sequential is false:
      //   - INVALID_SEQUENCE and BACKWARD errors are accepted (allowed to proceed)
      //   - DUPLICATE errors still require quality override (blocked until override)
      let isDuplicate: boolean;
      let duplicateDetails: any = null;
      
      if (!enforceSequential) {
        // Deep correction: Perform comprehensive duplicate detection when sequence validation is disabled
        console.log(`[validateSequentialBarcode] Sequence validation disabled - performing deep duplicate detection for barcode "${barcode}"`);
        const deepDuplicateCheck = await this.isBarcodeDuplicateDeep(barcode);
        isDuplicate = deepDuplicateCheck.isDuplicate;
        duplicateDetails = deepDuplicateCheck.details;
        
        if (isDuplicate) {
          // Return duplicate error in same format as sequence validation errors
          // This allows the frontend to show quality override dialog, same as INVALID_SEQUENCE/BACKWARD errors
          // DUPLICATE errors always require override, even when sequence validation is disabled
          const foundInStr = deepDuplicateCheck.foundIn.join(', ');
          let errorMessage = `Duplicate barcode detected. This barcode "${barcode}" has already been processed and found in: ${foundInStr}.`;
          
          // Add specific details based on where duplicates were found
          if (duplicateDetails.scan_history) {
            errorMessage += ` Previously scanned ${duplicateDetails.scan_history.count} time(s).`;
          }
          if (duplicateDetails.test_runs) {
            errorMessage += ` Used in ${duplicateDetails.test_runs.total} completed test(s).`;
          }
          if (duplicateDetails.counter_overrides) {
            errorMessage += ` Previously overridden ${duplicateDetails.counter_overrides.count} time(s).`;
          }
          errorMessage += ' Quality override may be required to proceed.';
          
          // Return error in same structure as sequence validation errors to enable quality override
          return {
            status: 'error',
            valid: false,
            barcode,
            error_message: errorMessage,
            error_code: 'DUPLICATE', // Same error code as standard duplicate check - allows override
            expected_counter: parsed.counter, // Include scanned counter as expected for consistency
            scanned_counter: parsed.counter,
            reference_id: parsed.referenceId,
            duplicate_details: duplicateDetails, // Additional context for debugging
            found_in: deepDuplicateCheck.foundIn,
          };
        }
      } else {
        // Standard duplicate check when sequence validation is enabled
        isDuplicate = await this.isBarcodeDuplicate(barcode);
      }
      
      // Validate barcode using GlobalCounterManager
      // When enforceSequential is false: INVALID_SEQUENCE and BACKWARD are detected but accepted (validation passes)
      // When enforceSequential is true: INVALID_SEQUENCE and BACKWARD are errors (validation fails)
      // DUPLICATE errors are always errors regardless of enforceSequential setting
      const validation = counterManager.validateBarcode(
        barcode,
        currentCounter,
        referenceIdExists,
        isDuplicate,
        enforceSequential
      );

      if (!validation.valid) {
        // Return detailed error information in same format for consistency
        // When enforceSequential is false, this should only happen for DUPLICATE errors
        // (INVALID_SEQUENCE and BACKWARD are accepted when enforceSequential is false)
        return {
          status: 'error',
          valid: false,
          barcode,
          error_message: validation.error || 'Barcode validation failed',
          error_code: validation.errorCode,
          expected_counter: validation.expectedCounter,
          scanned_counter: validation.scannedCounter,
          reference_id: parsed.referenceId,
        };
      }

      // Validation passed - update counter state
      // NOTE: Counter state is updated here to prevent reusing the same counter value
      // However, scan_history is NOT saved here - it will be saved when the test actually starts
      // This prevents barcodes from being marked as duplicates if validation passes but no test is started
      const nextCounter = validation.parsed!.counter;
      const isReset = currentCounter === 99999 && nextCounter === 1;

      // Get RTC time for timestamp
      const { getCurrentTimeISO } = require('../utils/TimeUtils');
      const rtcTimestamp = await getCurrentTimeISO();

      // Update counter_state (without transaction since we're not doing multiple operations)
      this.db.prepare(`
        UPDATE counter_state 
        SET current_counter = ?,
            last_barcode = ?,
            last_reference_id = ?,
            reset_pending = ?,
            scan_count = scan_count + 1,
            last_updated = ?
        WHERE id = 1
      `).run(
        nextCounter,
        barcode,
        parsed.referenceId,
        isReset ? 1 : 0,
        rtcTimestamp
      );

      // Get reference information
      const reference = await this.getReferenceById(parsed.referenceId);

      return {
        status: 'success',
        valid: true,
        barcode,
        reference_id: parsed.referenceId,
        counter_value: nextCounter,
        reference: reference,
        is_reset: isReset,
      };
    } catch (error: any) {
      console.error('Error validating sequential barcode:', error);
      return {
        status: 'error',
        valid: false,
        barcode,
        error_message: error.message || 'Failed to validate barcode',
      };
    }
  }

  async scanBarcode(barcode: string, testMode: string, userId?: string, username?: string): Promise<any> {
    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();
    
    // Update scan history with RTC timestamp
    const insert = this.db.prepare('INSERT INTO scan_history (barcode, test_mode, user_id, username, scanned_at) VALUES (?, ?, ?, ?, ?)');
    insert.run(barcode, testMode, userId || null, username || null, rtcTimestamp);
    
    // Validate barcode
    return await this.validateBarcode(barcode, testMode, userId, username);
  }

  // Calibration
  async getCalibrationChambers(): Promise<any[]> {
    const offsets = await this.getActiveCalibrationOffsets();
    const chambers: any[] = [];
    const chamberCount = this.getChamberCount();
    // Frontend now uses 1-based indices (1, 2, 3), matching database
    for (let chamberNum = 1; chamberNum <= chamberCount; chamberNum++) {
      const offset = offsets.find((o: any) => o.chamber_number === chamberNum);
      chambers.push({
        chamber: chamberNum, // Return 1-based chamber number to frontend
        offset: offset?.offset_value || 0,
        last_calibrated: offset ? (this.db.prepare('SELECT performed_at FROM calibration_events WHERE id = ?').get(offset.calibration_event_id) as any)?.performed_at : null,
        calibrated_by: offset ? (this.db.prepare('SELECT performed_by FROM calibration_events WHERE id = ?').get(offset.calibration_event_id) as any)?.performed_by : null,
      });
    }
    return chambers;
  }

  async setChamberOffset(chamberId: number, offset: number, knownPressure?: number): Promise<void> {
    // Validate chamberId is in valid range (1-based: 1 to chamberCount)
    const chamberCount = this.getChamberCount();
    if (chamberId < 1 || chamberId > chamberCount) {
      throw new Error(`Invalid chamber ID: ${chamberId}. Must be between 1 and ${chamberCount}.`);
    }

    // Frontend now uses 1-based chamber numbers directly, matching database
    const dbChamberNumber = chamberId;

    // Deactivate old offsets
    this.db.prepare('UPDATE chamber_offsets SET is_active = 0 WHERE chamber_number = ?').run(dbChamberNumber);

    // Create new calibration event
    // performed_by must be NULL or a valid user ID (integer), not a string
    const insertEvent = this.db.prepare('INSERT INTO calibration_events (performed_by, calibration_type, notes) VALUES (?, ?, ?)');
    const eventResult = insertEvent.run(null, 'offset', knownPressure ? `Known pressure: ${knownPressure} mbar` : null);
    const eventId = eventResult.lastInsertRowid as number;

    // Insert new offset with 1-based chamber number
    this.db.prepare('INSERT INTO chamber_offsets (calibration_event_id, chamber_number, offset_value, is_active) VALUES (?, ?, ?, 1)').run(eventId, dbChamberNumber, offset);
  }

  async getCalibrationHistory(limit?: number, chamber?: number): Promise<any[]> {
    let query = 'SELECT ce.*, co.chamber_number, co.offset_value FROM calibration_events ce LEFT JOIN chamber_offsets co ON ce.id = co.calibration_event_id WHERE 1=1';
    const values: any[] = [];

    if (chamber !== undefined) {
      // Frontend now uses 1-based chamber numbers directly, matching database
      const dbChamberNumber = chamber;
      query += ' AND co.chamber_number = ?';
      values.push(dbChamberNumber);
    }

    query += ' ORDER BY ce.performed_at DESC';
    
    if (limit) {
      query += ' LIMIT ?';
      values.push(limit);
    }

    const results = this.db.prepare(query).all(...values) as any[];
    
    // Get RTC time for fallback (if performed_at is missing, which shouldn't happen)
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcFallback = await getCurrentTimeISO();
    
    // Transform database results to match frontend expected format
    return results.map((row: any) => {
      // Get username if performed_by is a user ID
      let calibratedBy: string | null = null;
      if (row.performed_by) {
        try {
          const user = this.db.prepare('SELECT username FROM users WHERE id = ?').get(row.performed_by) as { username: string } | undefined;
          calibratedBy = user?.username || null;
        } catch (err) {
          // If user lookup fails, leave as null
          calibratedBy = null;
        }
      }

      return {
        id: row.id,
        chamber: row.chamber_number || 1, // Already 1-based (1, 2, 3), use directly
        offset: row.offset_value != null ? row.offset_value : 0, // Map offset_value to offset, default to 0 if null/undefined
        calibration_date: row.performed_at || rtcFallback, // Map performed_at to calibration_date (fallback uses RTC time)
        calibrated_by: calibratedBy || '',
        known_pressure: null, // Not stored in current schema
      };
    });
  }

  // History export
  async exportHistoryToCSV(filters?: any): Promise<string> {
    // Remove pagination to export all records
    const exportFilters = { ...(filters || {}), limit: 1000000, offset: 0 };
    const { results: history } = await this.getTestHistory(exportFilters);
    const headers = ['ID', 'Timestamp', 'Operator', 'Barcode', 'Reference', 'Test Mode', 'Duration', 'Result'];
    const rows = history.map((test: any) => [
      test.id,
      test.timestamp,
      test.operator_id_number || test.operator_id || test.operator_name || 'N/A',
      test.reference_barcode,
      test.reference_id,
      test.test_mode,
      test.test_duration,
      test.overall_result ? 'PASS' : 'FAIL',
    ]);
    
    const csv = [headers.join(','), ...rows.map((r: any[]) => r.map(v => `"${v}"`).join(','))].join('\n');
    return csv;
  }

  /**
   * Export test history to Excel with comprehensive details and organization
   * Creates a multi-sheet Excel file with:
   * - Summary sheet with statistics and metadata
   * - Detailed test records with all chamber information
   * - Chamber details sheet with per-chamber data
   * - Quality overrides sheet
   * - Proper formatting, colors, and data validation
   * 
   * @param filters - Optional filters for test history (date range, operator, reference, result)
   * @returns Buffer containing the Excel file data
   */
  async exportHistoryToExcel(filters?: any): Promise<Buffer> {
    try {
      // Get build-time chamber count once for the entire export
      // CRITICAL: Chamber count is ONLY checked at build time (npm run build)
      // In production, it works according to the chamber_count set before building
      const buildTimeChamberCount = this.getChamberCount();
      
      // Remove pagination to export all records
      const exportFilters = { ...(filters || {}), limit: 1000000, offset: 0 };
      const { results: history, total } = await this.getTestHistory(exportFilters);
      
      // Validate data
      if (!Array.isArray(history)) {
        throw new Error('Invalid history data format received');
      }
      
      // Create a new workbook
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Air Leakage Test System';
      workbook.company = 'Air Leakage Test System';
      
      // Get RTC time for workbook metadata
      const { getCurrentTime, getCurrentTimeISO } = require('../utils/TimeUtils');
      const rtcNow = await getCurrentTime();
      const rtcNowISO = await getCurrentTimeISO();
      workbook.created = rtcNow;
      workbook.modified = rtcNow;

    // Helper function to safely format dates
    const formatDate = (dateValue: any): Date | string => {
      if (!dateValue) return '';
      if (dateValue instanceof Date) return dateValue;
      try {
        const parsed = new Date(dateValue);
        if (isNaN(parsed.getTime())) return '';
        return parsed;
      } catch {
        return '';
      }
    };

    // Helper function to safely get numeric value
    const getNumericValue = (value: any, defaultValue: number = 0): number => {
      if (value === null || value === undefined || value === '') return defaultValue;
      const num = typeof value === 'number' ? value : parseFloat(String(value));
      return isNaN(num) ? defaultValue : num;
    };

    // Helper function to safely get string value
    const getStringValue = (value: any, defaultValue: string = ''): string => {
      if (value === null || value === undefined) return defaultValue;
      return String(value).trim();
    };

    // Helper function to auto-calculate column width based on content
    const autoSizeColumn = (sheet: ExcelJS.Worksheet, columnIndex: number, header: string, data: any[]) => {
      const headerLength = header ? String(header).length : 10;
      let maxLength = headerLength;
      
      data.forEach((row) => {
        if (row && row[columnIndex] !== undefined && row[columnIndex] !== null) {
          const cellValue = String(row[columnIndex]);
          maxLength = Math.max(maxLength, cellValue.length);
        }
      });
      
      // Set width with reasonable min/max bounds
      const width = Math.min(Math.max(maxLength + 2, 8), 50);
      sheet.getColumn(columnIndex + 1).width = width;
    };

    // Define styles
    const headerStyle: Partial<ExcelJS.Style> = {
      font: { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 },
      fill: {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF4472C4' }, // Blue
      },
      alignment: { vertical: 'middle', horizontal: 'center', wrapText: true },
      border: {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF000000' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF000000' } },
      },
    };

    const passStyle: Partial<ExcelJS.Style> = {
      fill: {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFC6EFCE' }, // Light green
      },
      font: { bold: true, color: { argb: 'FF006100' } },
    };

    const failStyle: Partial<ExcelJS.Style> = {
      fill: {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFC7CE' }, // Light red
      },
      font: { bold: true, color: { argb: 'FF9C0006' } },
    };

    const summaryHeaderStyle: Partial<ExcelJS.Style> = {
      font: { bold: true, size: 11, color: { argb: 'FF000000' } },
      fill: {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE7E6E6' }, // Light gray
      },
      alignment: { vertical: 'middle', horizontal: 'left' },
      border: {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF000000' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF000000' } },
      },
    };

    const numberStyle: Partial<ExcelJS.Style> = {
      alignment: { vertical: 'middle', horizontal: 'right' },
      numFmt: '#,##0.00',
    };

    const dateStyle: Partial<ExcelJS.Style> = {
      alignment: { vertical: 'middle', horizontal: 'center' },
      numFmt: 'yyyy-mm-dd hh:mm:ss',
    };

    // ===== SHEET 1: SUMMARY =====
    const summarySheet = workbook.addWorksheet('Summary');
    summarySheet.getColumn(1).width = 30;
    summarySheet.getColumn(2).width = 40;
    summarySheet.getColumn(3).width = 20;

    // Title
    summarySheet.mergeCells('A1:C1');
    const titleCell = summarySheet.getCell('A1');
    titleCell.value = 'Test History Export Summary';
    titleCell.font = { bold: true, size: 18, color: { argb: 'FF000000' } };
    titleCell.alignment = { horizontal: 'center' as const, vertical: 'middle' as const };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9E1F2' }, // Light blue background
    };
    summarySheet.getRow(1).height = 30;

    // Export metadata
    let row = 2;
    summarySheet.getCell(`A${row}`).value = 'Export Date:';
    summarySheet.getCell(`A${row}`).style = summaryHeaderStyle;
    summarySheet.getCell(`B${row}`).value = formatDate(rtcNowISO);
    summarySheet.getCell(`B${row}`).style = dateStyle;
    summarySheet.getRow(row).height = 22;
    row++;

    summarySheet.getCell(`A${row}`).value = 'Export Time:';
    summarySheet.getCell(`A${row}`).style = summaryHeaderStyle;
    summarySheet.getCell(`B${row}`).value = rtcNow.toLocaleString('en-US', { 
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    summarySheet.getRow(row).height = 22;
    row++;

    // System Configuration - Chamber Count
    // Using buildTimeChamberCount declared at function start
    summarySheet.getCell(`A${row}`).value = 'System Configuration:';
    summarySheet.getCell(`A${row}`).style = summaryHeaderStyle;
    summarySheet.getCell(`B${row}`).value = `Chamber Count: ${buildTimeChamberCount} (configured at build time)`;
    summarySheet.getCell(`B${row}`).style = summaryHeaderStyle;
    summarySheet.getRow(row).height = 22;
    row++;

    // Filter information
    summarySheet.getCell(`A${row}`).value = 'Filter Applied:';
    summarySheet.getCell(`A${row}`).style = summaryHeaderStyle;
    const filterInfo: string[] = [];
    const filterParams = filters || {};
    const startDate = filterParams.startDate ?? filterParams.start_date;
    const endDate = filterParams.endDate ?? filterParams.end_date;
    const referenceId = filterParams.referenceId ?? filterParams.reference_id;
    const operatorId = filterParams.operatorId ?? filterParams.operator_id;
    const result = filterParams.result ?? filterParams.overall_result;
    
    if (startDate) {
      const startDateFormatted = formatDate(startDate);
      filterInfo.push(`From: ${startDateFormatted instanceof Date ? startDateFormatted.toLocaleDateString() : startDateFormatted}`);
    }
    if (endDate) {
      const endDateFormatted = formatDate(endDate);
      filterInfo.push(`To: ${endDateFormatted instanceof Date ? endDateFormatted.toLocaleDateString() : endDateFormatted}`);
    }
    if (referenceId) filterInfo.push(`Reference: ${getStringValue(referenceId)}`);
    if (operatorId) filterInfo.push(`Operator: ${getStringValue(operatorId)}`);
    if (result !== undefined && result !== null && result !== '') {
      filterInfo.push(`Result: ${getStringValue(result)}`);
    }
    summarySheet.getCell(`B${row}`).value = filterInfo.length > 0 ? filterInfo.join(' | ') : 'All Records';
    summarySheet.getRow(row).height = filterInfo.length > 2 ? 40 : 22;
    row++;

    // Statistics - Calculate from ALL records matching filters, not just exported subset
    // Build WHERE clause for statistics query
    const buildWhereClause = () => {
      let whereClause = ' WHERE 1 = 1';
      const values: any[] = [];

      if (startDate) {
        whereClause += ' AND tr.timestamp >= ?';
        values.push(startDate);
      }
      if (endDate) {
        whereClause += ' AND tr.timestamp <= ?';
        values.push(endDate);
      }
      if (referenceId) {
        whereClause += ' AND tr.reference_id = ?';
        values.push(referenceId);
      }
      if (operatorId) {
        whereClause += ' AND tr.operator_id = ?';
        values.push(operatorId);
      }
      if (result !== undefined && result !== null && result !== '') {
        if (typeof result === 'string') {
          const normalized = result.toUpperCase();
          if (normalized === 'PASS') {
            whereClause += ' AND tr.overall_result = 1';
          } else if (normalized === 'FAIL') {
            whereClause += ' AND tr.overall_result = 0';
          }
        } else if (typeof result === 'number') {
          whereClause += ' AND tr.overall_result = ?';
          values.push(result);
        }
      }

      return { whereClause, values };
    };

    const { whereClause, values: whereValues } = buildWhereClause();

    // Get statistics from ALL records (not paginated)
    const statsQuery = `
      SELECT 
        COUNT(*) as total_count,
        SUM(CASE WHEN overall_result = 1 THEN 1 ELSE 0 END) as pass_count,
        SUM(CASE WHEN overall_result = 0 THEN 1 ELSE 0 END) as fail_count,
        SUM(CASE WHEN counter_override = 1 THEN 1 ELSE 0 END) as override_count,
        AVG(test_duration) as avg_duration,
        SUM(test_duration) as total_duration,
        MIN(timestamp) as earliest_test,
        MAX(timestamp) as latest_test
      FROM test_runs tr
      ${whereClause}
    `;
    
    let statsResult: {
      total_count: number;
      pass_count: number;
      fail_count: number;
      override_count: number;
      avg_duration: number;
      total_duration: number;
      earliest_test: string | null;
      latest_test: string | null;
    } | undefined;
    
    try {
      statsResult = this.db.prepare(statsQuery).get(...whereValues) as typeof statsResult;
    } catch (error: any) {
      console.error('[exportHistoryToExcel] Error getting statistics:', error);
      // Continue with default values
    }

    const allPassCount = getNumericValue(statsResult?.pass_count, 0);
    const allFailCount = getNumericValue(statsResult?.fail_count, 0);
    const allOverrideCount = getNumericValue(statsResult?.override_count, 0);
    const allTotalDuration = getNumericValue(statsResult?.total_duration, 0);
    const allAvgDuration = statsResult?.avg_duration ? getNumericValue(statsResult.avg_duration, 0).toFixed(2) : '0.00';
    
    // Calculate pass rate from all records
    const allTotalCount = getNumericValue(statsResult?.total_count, total);
    const passRate = allTotalCount > 0 ? ((allPassCount / allTotalCount) * 100).toFixed(2) : '0.00';
    const failRate = allTotalCount > 0 ? ((allFailCount / allTotalCount) * 100).toFixed(2) : '0.00';

    // Format duration in hours, minutes, seconds
    const formatDuration = (seconds: number): string => {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const secs = Math.floor(seconds % 60);
      if (hours > 0) {
        return `${hours}h ${minutes}m ${secs}s`;
      } else if (minutes > 0) {
        return `${minutes}m ${secs}s`;
      }
      return `${secs}s`;
    };

    const stats = [
      ['Total Records', allTotalCount],
      ['Records in Export', history.length],
      ['Passed Tests', allPassCount],
      ['Failed Tests', allFailCount],
      ['Pass Rate', `${passRate}%`],
      ['Fail Rate', `${failRate}%`],
      ['Quality Overrides', allOverrideCount],
      ['Average Duration', `${allAvgDuration} s`],
      ['Total Duration', `${formatDuration(allTotalDuration)} (${Math.round(allTotalDuration)}s)`],
    ];

    // Add date range if available
    if (statsResult?.earliest_test) {
      const earliestDate = formatDate(statsResult.earliest_test);
      if (earliestDate) {
        stats.push(['Earliest Test', earliestDate instanceof Date ? earliestDate.toLocaleString() : earliestDate]);
      }
    }
    if (statsResult?.latest_test) {
      const latestDate = formatDate(statsResult.latest_test);
      if (latestDate) {
        stats.push(['Latest Test', latestDate instanceof Date ? latestDate.toLocaleString() : latestDate]);
      }
    }

    row++;
    summarySheet.getCell(`A${row}`).value = 'Statistics:';
    summarySheet.getCell(`A${row}`).font = { bold: true, size: 14, color: { argb: 'FF000000' } };
    summarySheet.getCell(`A${row}`).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9E1F2' },
    };
    summarySheet.getRow(row).height = 25;
    row++;

    stats.forEach(([label, value]) => {
      summarySheet.getCell(`A${row}`).value = label;
      summarySheet.getCell(`A${row}`).style = summaryHeaderStyle;
      const valueCell = summarySheet.getCell(`B${row}`);
      valueCell.value = value;
      // Apply number formatting for numeric values
      if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) {
        valueCell.style = { ...summaryHeaderStyle, ...numberStyle };
      }
      summarySheet.getRow(row).height = 20;
      row++;
    });

    // ===== SHEET 2: TEST RECORDS =====
    const recordsSheet = workbook.addWorksheet('Test Records');
    
    // Headers
    const headers = [
      'ID',
      'Timestamp',
      'Operator ID Number',
      'Operator Name',
      'Reference ID',
      'Reference Barcode',
      'Barcode',
      'Counter',
      'Test Mode',
      'Duration (s)',
      'Result',
      'Active Chambers',
      'Total Chambers',
      'Counter Override',
      'Override Reason',
      'Notes',
    ];

    const headerRow = recordsSheet.getRow(1);
    headers.forEach((header, index) => {
      const cell = headerRow.getCell(index + 1);
      cell.value = header;
      cell.style = headerStyle;
    });
    headerRow.height = 25;

    // Prepare data rows for auto-sizing
    const dataRows: any[][] = [];
    
    // Data rows
    history.forEach((test: any) => {
      if (!test || typeof test !== 'object') return;
      
      // Safely get chamber count - filter to only include chambers within build-time configured range
      // This ensures exported data aligns with the system configuration from system.config.json
      let activeChambers = 0;
      let totalChambers = 0;
      if (Array.isArray(test.chambers)) {
        // Filter chambers to only include those within build-time chamber_count range (1 to buildTimeChamberCount)
        const filteredChambers = test.chambers.filter((c: any) => {
          if (!c || typeof c !== 'object') return false;
          const chamberNum = getNumericValue(c.chamber_number || c.chamber, 0);
          // Only include chambers 1 to buildTimeChamberCount
          return chamberNum >= 1 && chamberNum <= buildTimeChamberCount;
        });
        
        // Count active chambers (enabled) within the filtered range
        activeChambers = filteredChambers.filter((c: any) => {
          // When chamber_count = 1, chambers are always enabled
          if (buildTimeChamberCount === 1) {
            return true; // All filtered chambers are enabled when chamber_count = 1
          }
          const enabled = c?.is_enabled ?? c?.enabled ?? false;
          return enabled === true || enabled === 1;
        }).length;
        
        totalChambers = filteredChambers.length;
      } else {
        // Fallback: use stored values but ensure they don't exceed build-time chamber count
        const storedActive = getNumericValue(test.active_chambers, 0);
        const storedTotal = getNumericValue(test.total_chambers, 0);
        activeChambers = Math.min(storedActive, buildTimeChamberCount);
        totalChambers = Math.min(storedTotal, buildTimeChamberCount);
      }

      const rowData = [
        getNumericValue(test.id, 0),
        formatDate(test.timestamp),
        getStringValue(test.operator_id_number || test.operator_id, 'N/A'),
        getStringValue(test.operator_name || test.operator_username, 'N/A'),
        getStringValue(test.reference_id, ''),
        getStringValue(test.reference_barcode, ''),
        getStringValue(test.barcode, ''),
        getNumericValue(test.counter_value || test.counter, 0),
        getStringValue(test.test_mode, 'manual'),
        getNumericValue(test.test_duration, 0),
        test.overall_result === true || test.overall_result === 1 ? 'PASS' : 'FAIL',
        activeChambers,
        totalChambers,
        test.counter_override === true || test.counter_override === 1 ? 'Yes' : 'No',
        getStringValue(test.override_reason, ''),
        getStringValue(test.notes, ''),
      ];
      
      dataRows.push(rowData);
    });

    // Auto-size columns based on content
    headers.forEach((header, colIndex) => {
      const columnData = dataRows.map(row => row[colIndex]);
      autoSizeColumn(recordsSheet, colIndex, header, columnData);
    });

    // Write data rows
    dataRows.forEach((rowData, index) => {
      const test = history[index];
      if (!test) return;
      
      const row = recordsSheet.getRow(index + 2);
      
      rowData.forEach((value, colIndex) => {
        const cell = row.getCell(colIndex + 1);
        cell.value = value;
        
        // Apply appropriate formatting
        if (colIndex === 1) { // Timestamp
          cell.style = dateStyle;
        } else if ([0, 7, 9, 11, 12].includes(colIndex)) { // Numeric columns
          cell.style = numberStyle;
          cell.numFmt = colIndex === 9 ? '#,##0.00' : '#,##0'; // Duration with decimals, others integer
        } else {
          cell.alignment = { 
            vertical: 'middle' as const, 
            horizontal: ([0, 9, 10, 13].includes(colIndex) ? 'center' : 'left') as 'center' | 'left', 
            wrapText: true 
          };
        }
        
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF000000' } },
          left: { style: 'thin', color: { argb: 'FF000000' } },
          bottom: { style: 'thin', color: { argb: 'FF000000' } },
          right: { style: 'thin', color: { argb: 'FF000000' } },
        };

        // Apply result color
        if (colIndex === 10) { // Result column
          if (test.overall_result === true || test.overall_result === 1) {
            Object.assign(cell.style, passStyle);
          } else {
            Object.assign(cell.style, failStyle);
          }
        }
      });

      row.height = 20;
    });

    // Freeze header row
    recordsSheet.views = [{ state: 'frozen', ySplit: 1 }];
    
    // Add auto-filter
    recordsSheet.autoFilter = {
      from: 'A1',
      to: { row: 1, column: headers.length },
    };

    // ===== SHEET 3: CHAMBER DETAILS =====
    const chamberSheet = workbook.addWorksheet('Chamber Details');
    
    // Using buildTimeChamberCount declared at function start
    // Build headers dynamically based on chamber_count
    // When chamber_count = 1, hide "Chamber" and "Enabled" columns (redundant when only one chamber)
    // - "Chamber": Only one chamber exists, no need to identify which chamber
    // - "Enabled": Chamber 1 is always enabled when chamber_count = 1 (no choice)
    const chamberHeaders = [
      'Test ID',
      'Timestamp',
      'Reference ID',
      'Reference Barcode',
      // Conditionally include "Chamber" column only when chamber_count > 1
      ...(buildTimeChamberCount > 1 ? ['Chamber'] : []),
      // Conditionally include "Enabled" column only when chamber_count > 1
      ...(buildTimeChamberCount > 1 ? ['Enabled'] : []),
      'Target Pressure',
      'Threshold',
      'Tolerance',
      'Initial Pressure',
      'Final Pressure',
      'Min Pressure',
      'Max Pressure',
      'Avg Pressure',
      'Result',
      'Failure Reason',
    ];

    const chamberHeaderRow = chamberSheet.getRow(1);
    chamberHeaders.forEach((header, index) => {
      const cell = chamberHeaderRow.getCell(index + 1);
      cell.value = header;
      cell.style = headerStyle;
    });
    chamberHeaderRow.height = 25;

    // Prepare chamber data for auto-sizing
    interface ChamberDataRow {
      rowData: any[];
      chamber: any | null;
      test: any;
    }
    const chamberDataRows: ChamberDataRow[] = [];
    
    history.forEach((test: any) => {
      if (!test || typeof test !== 'object') return;
      
      if (test.chambers && Array.isArray(test.chambers) && test.chambers.length > 0) {
        test.chambers.forEach((chamber: any) => {
          if (!chamber || typeof chamber !== 'object') return;
          
          // Filter chambers to only include those within build-time chamber_count range (1 to buildTimeChamberCount)
          // This ensures exported data matches the build-time configuration
          const chamberNum = getNumericValue(
            chamber.chamber_number || chamber.chamber,
            0
          );
          
          // Only include chambers 1 to buildTimeChamberCount
          // This ensures exported data matches the build-time configuration from system.config.json
          if (chamberNum < 1 || chamberNum > buildTimeChamberCount) {
            return; // Skip chambers outside build-time configured range
          }
          
          // When chamber_count = 1, chambers are always enabled (no enable/disable functionality)
          // When chamber_count > 1, check the enabled status from chamber data
          const enabled = buildTimeChamberCount === 1 
            ? true  // Always enabled when chamber_count = 1
            : (chamber.is_enabled === true || chamber.is_enabled === 1 || 
               chamber.enabled === true || chamber.enabled === 1);
          
          // Build row data dynamically based on chamber_count
          // When chamber_count = 1, exclude chamber number and enabled status from row data
          // - Chamber number: Only one chamber exists, no need to identify which chamber
          // - Enabled status: Chamber 1 is always enabled when chamber_count = 1 (no choice)
          const rowData = [
            getNumericValue(test.id, 0),
            formatDate(test.timestamp),
            getStringValue(test.reference_id, ''),
            getStringValue(test.reference_barcode, ''),
            // Conditionally include chamber number only when chamber_count > 1
            ...(buildTimeChamberCount > 1 ? [chamberNum] : []),
            // Conditionally include enabled status only when chamber_count > 1
            // When chamber_count = 1, this column is not shown (no need to enable/disable)
            ...(buildTimeChamberCount > 1 ? [enabled ? 'Yes' : 'No'] : []),
            getNumericValue(chamber.pressure_target, null as any),
            getNumericValue(chamber.pressure_threshold, null as any),
            getNumericValue(chamber.pressure_tolerance, null as any),
            getNumericValue(chamber.initial_pressure, null as any),
            getNumericValue(chamber.final_pressure, null as any),
            getNumericValue(chamber.min_pressure, null as any),
            getNumericValue(chamber.max_pressure, null as any),
            getNumericValue(chamber.average_pressure, null as any),
            chamber.result === true ? 'PASS' : chamber.result === false ? 'FAIL' : 'N/A',
            getStringValue(chamber.failure_reason, ''),
          ];
          
          chamberDataRows.push({ rowData, chamber, test });
        });
      } else {
        // Add a row indicating no chamber data
        // Build row data dynamically based on chamber_count
        // When chamber_count = 1, exclude chamber and enabled columns
        // Column structure:
        // - Base: Test ID(0), Timestamp(1), Ref ID(2), Ref Barcode(3) = 4 columns
        // - Conditional: Chamber(4), Enabled(5) = 2 columns (only when chamber_count > 1)
        // - Pressure: Target(6/4), Threshold(7/5), Tolerance(8/6), Initial(9/7), Final(10/8), Min(11/9), Max(12/10), Avg(13/11) = 8 columns
        // - Result: Result(14/12), Failure Reason(15/13) = 2 columns
        // Total: 4 + (2 if chamber_count > 1) + 8 + 2 = 14 (chamber_count=1) or 16 (chamber_count>1)
        const rowData = [
          getNumericValue(test.id, 0),
          formatDate(test.timestamp),
          getStringValue(test.reference_id, ''),
          getStringValue(test.reference_barcode, ''),
          // Conditionally include "No chamber data" only when chamber_count > 1
          ...(buildTimeChamberCount > 1 ? ['No chamber data'] : []),
          // Conditionally include empty enabled cell only when chamber_count > 1
          ...(buildTimeChamberCount > 1 ? [''] : []),
          // Pressure columns (8 columns): Target, Threshold, Tolerance, Initial, Final, Min, Max, Avg
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          // Result columns (2 columns): Result, Failure Reason
          '',
          '',
        ];
        chamberDataRows.push({ rowData, chamber: null, test });
      }
    });

    // Auto-size columns
    chamberHeaders.forEach((header, colIndex) => {
      const columnData = chamberDataRows.map(item => item.rowData[colIndex]);
      autoSizeColumn(chamberSheet, colIndex, header, columnData);
    });

    // Write chamber data
    chamberDataRows.forEach((item, index) => {
      const { rowData, chamber, test } = item;
      const row = chamberSheet.getRow(index + 2);
      
      rowData.forEach((value: any, colIndex: number) => {
        const cell = row.getCell(colIndex + 1);
        cell.value = value;
        
        // Apply appropriate formatting
        // Column indices are dynamic based on chamber_count:
        // - When chamber_count > 1: Test ID(0), Timestamp(1), Ref ID(2), Ref Barcode(3), Chamber(4), Enabled(5), Target Pressure(6), ...
        // - When chamber_count = 1: Test ID(0), Timestamp(1), Ref ID(2), Ref Barcode(3), Target Pressure(4), ...
        const chamberColIndex = buildTimeChamberCount > 1 ? 4 : -1; // Chamber column index (or -1 if not present)
        const enabledColIndex = buildTimeChamberCount > 1 ? 5 : -1; // Enabled column index (or -1 if not present)
        const firstPressureColIndex = buildTimeChamberCount > 1 ? 6 : 4; // First pressure column (Target Pressure)
        const resultColIndex = buildTimeChamberCount > 1 ? 14 : 12; // Result column index
        
        if (colIndex === 1) { // Timestamp (always at index 1)
          cell.style = dateStyle;
        } else if (colIndex === chamberColIndex) { // Chamber column (only when chamber_count > 1)
          // Numeric column for chamber number
          cell.style = numberStyle;
          cell.numFmt = '#,##0';
          cell.alignment = { vertical: 'middle' as const, horizontal: 'center' as const };
        } else if (colIndex >= firstPressureColIndex && colIndex <= firstPressureColIndex + 7) { // Pressure columns (Target through Avg)
          // Numeric columns for pressure values
          if (value !== null && value !== '' && value !== 'No chamber data') {
            cell.style = numberStyle;
            cell.numFmt = '#,##0.000'; // Pressure values with 3 decimals
          } else {
            cell.alignment = { vertical: 'middle' as const, horizontal: 'center' as const };
          }
        } else {
          // Text columns
          const centerColumns = [0, chamberColIndex, enabledColIndex, resultColIndex].filter(idx => idx >= 0);
          cell.alignment = { 
            vertical: 'middle' as const, 
            horizontal: (centerColumns.includes(colIndex) ? 'center' : 'left') as 'center' | 'left',
            wrapText: true 
          };
        }
        
        // Handle Enabled column formatting (only when present)
        if (colIndex === enabledColIndex && enabledColIndex >= 0) {
          // Center-align enabled status
          cell.alignment = { vertical: 'middle' as const, horizontal: 'center' as const };
        }
        
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF000000' } },
          left: { style: 'thin', color: { argb: 'FF000000' } },
          bottom: { style: 'thin', color: { argb: 'FF000000' } },
          right: { style: 'thin', color: { argb: 'FF000000' } },
        };

        // Apply result color
        if (colIndex === resultColIndex && chamber) { // Result column
          if (chamber.result === true) {
            Object.assign(cell.style, passStyle);
          } else if (chamber.result === false) {
            Object.assign(cell.style, failStyle);
          }
        }
        
        // Style "No chamber data" message (only when chamber_count > 1)
        if (chamberColIndex >= 0 && colIndex === chamberColIndex && value === 'No chamber data') {
          cell.style = { 
            font: { italic: true, color: { argb: 'FF808080' } },
            alignment: { vertical: 'middle' as const, horizontal: 'center' as const }
          };
        }
      });

      row.height = 20;
    });

    // Freeze header row
    chamberSheet.views = [{ state: 'frozen', ySplit: 1 }];
    
    // Add auto-filter
    chamberSheet.autoFilter = {
      from: 'A1',
      to: { row: 1, column: chamberHeaders.length },
    };

    // ===== SHEET 4: QUALITY OVERRIDES =====
    const overridesSheet = workbook.addWorksheet('Quality Overrides');
    
    const overrideHeaders = [
      'Override ID',
      'Override Timestamp',
      'Test ID',
      'Test Timestamp',
      'Barcode',
      'Reference ID',
      'Reference Barcode',
      'Override User ID',
      'Override Username',
      'Reason',
      'Comment',
      'Original Error',
      'Expected Counter',
      'Scanned Counter',
    ];

    const overrideHeaderRow = overridesSheet.getRow(1);
    overrideHeaders.forEach((header, index) => {
      const cell = overrideHeaderRow.getCell(index + 1);
      cell.value = header;
      cell.style = headerStyle;
    });
    overrideHeaderRow.height = 25;

    // Get all quality overrides for tests in the export
    const testIds = history
      .filter((t: any) => t && t.id !== undefined && t.id !== null)
      .map((t: any) => t.id);
    let overrideData: any[] = [];
    
    if (testIds.length > 0) {
      try {
        const placeholders = testIds.map(() => '?').join(',');
        const overrideQuery = `
          SELECT 
            co.*,
            tr.timestamp as test_timestamp,
            tr.reference_id,
            tr.reference_barcode
          FROM counter_overrides co
          LEFT JOIN test_runs tr ON co.test_result_id = tr.id
          WHERE co.test_result_id IN (${placeholders})
          ORDER BY co.override_timestamp DESC
        `;
        overrideData = this.db.prepare(overrideQuery).all(...testIds) as any[];
      } catch (error: any) {
        console.error('[exportHistoryToExcel] Error fetching override data:', error);
        // Continue with empty override data
      }
    }

    // Prepare override data for auto-sizing
    const overrideDataRows: any[][] = [];
    
    if (overrideData.length > 0) {
      overrideData.forEach((override: any) => {
        if (!override || typeof override !== 'object') return;
        
        const rowData = [
          getNumericValue(override.id, 0),
          formatDate(override.override_timestamp),
          getNumericValue(override.test_result_id, 0),
          formatDate(override.test_timestamp),
          getStringValue(override.barcode, ''),
          getStringValue(override.reference_id, ''),
          getStringValue(override.reference_barcode, ''),
          getStringValue(override.override_user_id, ''),
          getStringValue(override.override_username, ''),
          getStringValue(override.reason, ''),
          getStringValue(override.comment, ''),
          getStringValue(override.original_error, ''),
          getNumericValue(override.expected_counter, null as any),
          getNumericValue(override.scanned_counter, null as any),
        ];
        
        overrideDataRows.push(rowData);
      });
    }

    // Auto-size columns
    overrideHeaders.forEach((header, colIndex) => {
      const columnData = overrideDataRows.length > 0 
        ? overrideDataRows.map(row => row[colIndex])
        : [];
      autoSizeColumn(overridesSheet, colIndex, header, columnData);
    });

    // Add override data
    if (overrideDataRows.length > 0) {
      overrideDataRows.forEach((rowData, index) => {
        const row = overridesSheet.getRow(index + 2);
        
        rowData.forEach((value, colIndex) => {
          const cell = row.getCell(colIndex + 1);
          cell.value = value;
          
          // Apply appropriate formatting
          if ([1, 3].includes(colIndex)) { // Timestamp columns
            cell.style = dateStyle;
          } else if ([0, 2, 12, 13].includes(colIndex)) { // Numeric columns
            if (value !== null && value !== '') {
              cell.style = numberStyle;
              cell.numFmt = '#,##0';
            } else {
              cell.alignment = { vertical: 'middle' as const, horizontal: 'center' as const };
            }
          } else {
            cell.alignment = { 
              vertical: 'middle' as const, 
              horizontal: ([0, 2, 7, 12, 13].includes(colIndex) ? 'center' : 'left') as 'center' | 'left',
              wrapText: true 
            };
          }
          
          cell.border = {
            top: { style: 'thin', color: { argb: 'FF000000' } },
            left: { style: 'thin', color: { argb: 'FF000000' } },
            bottom: { style: 'thin', color: { argb: 'FF000000' } },
            right: { style: 'thin', color: { argb: 'FF000000' } },
          };
        });

        row.height = 20;
      });
    } else {
      // Add a row indicating no override data
      const row = overridesSheet.getRow(2);
      row.getCell(1).value = 'No quality overrides found';
      row.getCell(1).style = { 
        font: { italic: true, color: { argb: 'FF808080' } },
        alignment: { vertical: 'middle' as const, horizontal: 'center' as const }
      };
      row.height = 20;
    }

    // Freeze header row
    overridesSheet.views = [{ state: 'frozen', ySplit: 1 }];
    
    // Add auto-filter
    if (overrideDataRows.length > 0) {
      overridesSheet.autoFilter = {
        from: 'A1',
        to: { row: 1, column: overrideHeaders.length },
      };
    }

    // Generate Excel file buffer
    try {
      const buffer = await workbook.xlsx.writeBuffer();
      return Buffer.from(buffer);
    } catch (error: any) {
      console.error('[exportHistoryToExcel] Error generating Excel buffer:', error);
      throw new Error(`Failed to generate Excel file: ${error.message || String(error)}`);
    }
    } catch (error: any) {
      console.error('[exportHistoryToExcel] Error in exportHistoryToExcel:', error);
      throw new Error(`Excel export failed: ${error.message || String(error)}`);
    }
  }

  async exportTestToPDF(testId: string): Promise<Buffer> {
    // For now, return empty buffer - PDF generation would require a library
    return Buffer.from('');
  }

  /**
   * Save error to error_history table
   * Uses RTC time for timestamp to ensure accurate error timing
   */
  async saveError(errorData: {
    error_message: string
    error_type?: string
    error_code?: string
    severity?: 'low' | 'medium' | 'high' | 'critical'
    test_id?: number
    test_timestamp?: Date | string
    chamber_number?: number
    phase?: string
    status_message?: string
    failure_reason?: string
    operator_id?: string
    operator_username?: string
    test_mode?: string
    reference_id?: string
    barcode?: string
    details?: string
  }): Promise<number> {
    try {
      // Validate required field
      if (!errorData.error_message || typeof errorData.error_message !== 'string' || errorData.error_message.trim().length === 0) {
        throw new Error('error_message is required and must be a non-empty string')
      }

      // Normalize error message
      const errorMessage = errorData.error_message.trim()

      // Validate severity if provided
      if (errorData.severity && !['low', 'medium', 'high', 'critical'].includes(errorData.severity)) {
        console.warn(`[DatabaseManager] Invalid severity "${errorData.severity}", using null instead`)
        errorData.severity = undefined
      }

      // Validate phase if provided
      const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
      if (errorData.phase && !validPhases.includes(errorData.phase)) {
        console.warn(`[DatabaseManager] Invalid phase "${errorData.phase}", using null instead`)
        errorData.phase = undefined
      }

      // Get RTC time for error timestamp (ensures accurate timing according to RTC hardware)
      const { getCurrentTime } = require('../utils/TimeUtils')
      const rtcTime = await getCurrentTime()
      const errorTimestamp = rtcTime.toISOString()

      // Prepare test_timestamp (if provided, otherwise null)
      let testTimestamp: string | null = null
      if (errorData.test_timestamp) {
        if (typeof errorData.test_timestamp === 'string') {
          testTimestamp = errorData.test_timestamp
        } else if (errorData.test_timestamp instanceof Date) {
          testTimestamp = errorData.test_timestamp.toISOString()
        }
      }

      const stmt = this.db.prepare(`
        INSERT INTO error_history (
          timestamp, error_message, error_type, error_code, severity, test_id, test_timestamp,
          chamber_number, phase, status_message, failure_reason,
          operator_id, operator_username, test_mode, reference_id, barcode, details
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)

      const result = stmt.run(
        errorTimestamp, // Explicitly set timestamp using RTC time
        errorMessage,
        errorData.error_type || null,
        errorData.error_code || null,
        errorData.severity || null,
        errorData.test_id ?? null,
        testTimestamp,
        errorData.chamber_number ?? null,
        errorData.phase || null,
        errorData.status_message || null,
        errorData.failure_reason || null,
        errorData.operator_id || null,
        errorData.operator_username || null,
        errorData.test_mode || null,
        errorData.reference_id || null,
        errorData.barcode || null,
        errorData.details || null
      )

      const errorId = result.lastInsertRowid as number

      // Keep only last 200 errors (delete oldest if more than 200)
      // Order by timestamp (RTC time) to ensure we keep the most recent errors chronologically
      try {
        const countStmt = this.db.prepare('SELECT COUNT(*) as count FROM error_history')
        const count = countStmt.get() as { count: number }
        
        if (count.count > 200) {
          const deleteStmt = this.db.prepare(`
            DELETE FROM error_history 
            WHERE id NOT IN (
              SELECT id FROM error_history 
              ORDER BY COALESCE(timestamp, '1970-01-01T00:00:00.000Z') DESC, id DESC
              LIMIT 200
            )
          `)
          deleteStmt.run()
        }
      } catch (cleanupError) {
        // Log but don't fail - cleanup is not critical
        console.warn('[DatabaseManager] Failed to cleanup old errors:', cleanupError)
      }

      return errorId
    } catch (error: any) {
      console.error('[DatabaseManager] Failed to save error to database:', error)
      console.error('[DatabaseManager] Error data:', JSON.stringify(errorData, null, 2))
      throw error
    }
  }

  /**
   * Get error history with optional filters
   */
  getErrorHistory(options: {
    limit?: number
    offset?: number
    severity?: string
    phase?: string
    chamber_number?: number
    start_date?: Date | string
    end_date?: Date | string
  } = {}): Array<{
    id: number
    timestamp: string
    error_message: string
    error_type: string | null
    error_code: string | null
    severity: string | null
    test_id: number | null
    test_timestamp: string | null
    chamber_number: number | null
    phase: string | null
    status_message: string | null
    failure_reason: string | null
    operator_id: string | null
    operator_username: string | null
    test_mode: string | null
    reference_id: string | null
    barcode: string | null
    details: string | null
  }> {
    try {
      // Validate and normalize options
      const limit = Math.max(1, Math.min(options.limit || 200, 1000)) // Limit between 1 and 1000
      const offset = Math.max(0, options.offset || 0) // Offset must be >= 0
      
      let query = 'SELECT * FROM error_history WHERE 1=1'
      const params: any[] = []

      // Validate and add severity filter
      if (options.severity) {
        const validSeverities = ['low', 'medium', 'high', 'critical']
        if (validSeverities.includes(options.severity.toLowerCase())) {
          query += ' AND severity = ?'
          params.push(options.severity.toLowerCase())
        } else {
          console.warn(`[DatabaseManager] Invalid severity filter: ${options.severity}`)
        }
      }

      // Validate and add phase filter
      if (options.phase) {
        const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
        if (validPhases.includes(options.phase.toUpperCase())) {
          query += ' AND phase = ?'
          params.push(options.phase.toUpperCase())
        } else {
          console.warn(`[DatabaseManager] Invalid phase filter: ${options.phase}`)
        }
      }

      // Add chamber number filter
      if (options.chamber_number !== undefined && options.chamber_number !== null) {
        const chamberNum = Number(options.chamber_number)
        if (!isNaN(chamberNum) && chamberNum > 0) {
          query += ' AND chamber_number = ?'
          params.push(chamberNum)
        }
      }

      // Add date filters
      if (options.start_date) {
        query += ' AND timestamp >= ?'
        const startDate = typeof options.start_date === 'string' 
          ? options.start_date 
          : options.start_date.toISOString()
        params.push(startDate)
      }

      if (options.end_date) {
        query += ' AND timestamp <= ?'
        const endDate = typeof options.end_date === 'string' 
          ? options.end_date 
          : options.end_date.toISOString()
        params.push(endDate)
      }

      // Order by timestamp (RTC time) only - ensures errors are displayed in chronological order according to RTC time
      // Since we now explicitly set timestamps with RTC time, they should be unique enough for proper ordering
      query += ' ORDER BY COALESCE(timestamp, \'1970-01-01T00:00:00.000Z\') DESC LIMIT ? OFFSET ?'
      params.push(limit, offset)

      const stmt = this.db.prepare(query)
      const results = stmt.all(...params) as Array<{
        id: number
        timestamp: string
        error_message: string
        error_type: string | null
        error_code: string | null
        severity: string | null
        test_id: number | null
        test_timestamp: string | null
        chamber_number: number | null
        phase: string | null
        status_message: string | null
        failure_reason: string | null
        operator_id: string | null
        operator_username: string | null
        test_mode: string | null
        reference_id: string | null
        barcode: string | null
        details: string | null
      }>

      return results
    } catch (error: any) {
      console.error('[DatabaseManager] Failed to get error history:', error)
      console.error('[DatabaseManager] Options:', JSON.stringify(options, null, 2))
      throw error
    }
  }

  /**
   * Get total count of errors matching filters
   */
  getErrorHistoryCount(options: {
    severity?: string
    phase?: string
    chamber_number?: number
    start_date?: Date | string
    end_date?: Date | string
  } = {}): number {
    try {
      let query = 'SELECT COUNT(*) as count FROM error_history WHERE 1=1'
      const params: any[] = []

      // Validate and add severity filter
      if (options.severity) {
        const validSeverities = ['low', 'medium', 'high', 'critical']
        if (validSeverities.includes(options.severity.toLowerCase())) {
          query += ' AND severity = ?'
          params.push(options.severity.toLowerCase())
        } else {
          console.warn(`[DatabaseManager] Invalid severity filter: ${options.severity}`)
        }
      }

      // Validate and add phase filter
      if (options.phase) {
        const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
        if (validPhases.includes(options.phase.toUpperCase())) {
          query += ' AND phase = ?'
          params.push(options.phase.toUpperCase())
        } else {
          console.warn(`[DatabaseManager] Invalid phase filter: ${options.phase}`)
        }
      }

      // Add chamber number filter
      if (options.chamber_number !== undefined && options.chamber_number !== null) {
        const chamberNum = Number(options.chamber_number)
        if (!isNaN(chamberNum) && chamberNum > 0) {
          query += ' AND chamber_number = ?'
          params.push(chamberNum)
        }
      }

      // Add date filters
      if (options.start_date) {
        query += ' AND timestamp >= ?'
        const startDate = typeof options.start_date === 'string' 
          ? options.start_date 
          : options.start_date.toISOString()
        params.push(startDate)
      }

      if (options.end_date) {
        query += ' AND timestamp <= ?'
        const endDate = typeof options.end_date === 'string' 
          ? options.end_date 
          : options.end_date.toISOString()
        params.push(endDate)
      }

      const stmt = this.db.prepare(query)
      const result = stmt.get(...params) as { count: number }
      return result?.count ?? 0
    } catch (error: any) {
      console.error('[DatabaseManager] Failed to get error history count:', error)
      console.error('[DatabaseManager] Options:', JSON.stringify(options, null, 2))
      return 0
    }
  }

  close() {
    this.db.close();
  }
}
