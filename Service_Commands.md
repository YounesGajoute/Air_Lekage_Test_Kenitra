# Check status
sudo systemctl status air-leakage-test.service

# View logs
sudo journalctl -u air-leakage-test.service -f

# Restart service
sudo systemctl restart air-leakage-test.service

# Stop service
sudo systemctl stop air-leakage-test.service

# Start service
sudo systemctl start air-leakage-test.service