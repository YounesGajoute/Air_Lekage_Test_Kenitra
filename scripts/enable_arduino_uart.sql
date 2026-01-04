-- Enable Arduino UART in system_settings
-- Run this script to enable Arduino UART control

-- Insert or update use_arduino_uart setting
INSERT OR REPLACE INTO system_settings (setting_key, setting_value, setting_type, description)
VALUES ('use_arduino_uart', '1', 'boolean', 'Enable Arduino UART for GPIO control');

-- Insert or update arduino_uart_path setting
INSERT OR REPLACE INTO system_settings (setting_key, setting_value, setting_type, description)
VALUES ('arduino_uart_path', '/dev/ttyACM0', 'string', 'Arduino serial port path');

-- Insert or update arduino_uart_baud setting
INSERT OR REPLACE INTO system_settings (setting_key, setting_value, setting_type, description)
VALUES ('arduino_uart_baud', '9600', 'integer', 'Arduino serial baud rate');

-- Verify settings
SELECT setting_key, setting_value, setting_type FROM system_settings 
WHERE setting_key LIKE 'arduino%' OR setting_key = 'use_arduino_uart';
