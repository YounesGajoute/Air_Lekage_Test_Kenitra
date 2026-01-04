# GitHub Upload Quick Reference

## ✅ What to Upload

### Source Code
- `main/` - Electron backend (TypeScript)
- `frontend/src/` - React frontend
- `frontend/public/` - Public assets
- `scripts/` - All utility scripts (.sh, .py, .js)
- `services/` - System services and udev rules

### Configuration
- `config/` - All JSON config files (except .backup variants)
- `package.json`, `package-lock.json` - Dependencies
- `requirements.txt` - Python dependencies
- `*.config.js`, `*.json` - Config files

### Documentation
- All `.md` files (README, guides, analysis docs)
- `docs/` directory

### Assets
- `logo.png`
- `image/` directory
- `arduino_uart_controller.ino`
- `XHS_ECT_050_v2.0 2.xml`

### Templates & References
- `needed_update/reference_import_template*.csv`
- `needed_update/Label_Cable_Identification.zpl`
- `needed_update/*.md` (documentation)

---

## ❌ What NOT to Upload

### Dependencies (Regenerated)
- `node_modules/` (591MB)
- `frontend/node_modules/`
- `venv_ethercat/` (64MB)
- `venv_python/`

### Build Outputs (Regenerated)
- `dist/` (2.1MB)
- `frontend/dist/`
- `dist-electron/`

### Runtime Data (User Generated)
- `data/*.db` - Database files
- `data/*.db-journal` - Journal files
- `data/*.db.backup.*` - Backup files
- `data/backups/` - Backup directory
- `log/` - Log files
- `*.log` - All log files

### Temporary Files
- `8388609` (6MB temporary PNG)
- `*.tmp`, `*.temp`

### IDE/OS Files
- `.vscode/`, `.idea/`
- `.DS_Store`, `Thumbs.db`

---

## 🔧 Pre-Upload Checklist

```bash
# 1. Verify .gitignore is updated
cat .gitignore | grep -E "(venv_ethercat|8388609|data/backups)"

# 2. Check what will be excluded
git status --ignored

# 3. Clean up temporary files
rm -f 8388609
rm -rf data/*.db data/*.db-journal data/*.db.backup.*
rm -rf log/*.log

# 4. Verify no sensitive data
grep -r "password\|secret\|api_key" config/ --exclude-dir=node_modules

# 5. Test fresh clone (optional)
# Clone to temp location and verify build works
```

---

## 📊 Size Estimates

- **Excludable:** ~800MB+ (dependencies + build + data)
- **Uploadable:** ~200-300MB (source + docs)
- **Review Needed:** `needed_update/` (152MB) - review contents

---

## ⚠️ Important Notes

1. **Test Files:** Currently excluded. Consider including test source files but excluding results.

2. **needed_update/:** Large directory (152MB). Review contents - keep docs/templates, remove duplicates/temp files.

3. **Config Backups:** Files like `system.config.json.backup` should be excluded. Variant files (`.ethercat`, `.gpio`) might be useful as examples.

4. **Screenshots:** User-generated screenshots excluded, but directory structure and example screenshots can be included.

---

## 🚀 Quick Start

1. Review `GITHUB_UPLOAD_ANALYSIS.md` for detailed analysis
2. Update `.gitignore` (already done)
3. Clean temporary files
4. Review `needed_update/` directory
5. Verify no sensitive data
6. Test git status
7. Upload to GitHub

---

**See `GITHUB_UPLOAD_ANALYSIS.md` for complete detailed analysis.**

