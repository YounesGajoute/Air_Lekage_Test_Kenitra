#!/usr/bin/env python3
"""
Arduino UART Protocol Test Script
Tests all commands and verifies protocol implementation
"""

import serial
import struct
import time
import sys
from typing import Optional, List, Tuple

class ArduinoProtocolTester:
    """Test harness for Arduino UART protocol"""
    
    # Command codes
    CMD_PING = 0x01
    CMD_RESET = 0x02
    CMD_GET_VERSION = 0x03
    CMD_GET_ALL_STATUS = 0x04
    CMD_SET_VALVE = 0x10
    CMD_GET_VALVE = 0x11
    CMD_PULSE_VALVE = 0x12
    CMD_CLOSE_ALL_VALVES = 0x13
    CMD_GET_BUTTON = 0x20
    CMD_ENABLE_BUTTON_MONITOR = 0x50
    CMD_SET_LED = 0x30
    CMD_GET_LED = 0x31
    CMD_READ_PIN = 0x60
    CMD_WRITE_PIN = 0x61
    
    # Response codes
    RESP_ACK = 0xA0
    RESP_NACK = 0xA1
    RESP_BUTTON_EVENT = 0xB0
    
    # Constants
    START_BYTE = 0xAA
    VERSION = 0x01
    
    def __init__(self, port: str = '/dev/ttyACM0', baud: int = 9600):
        """Initialize connection to Arduino"""
        print(f"Connecting to Arduino on {port} at {baud} baud...")
        try:
            self.ser = serial.Serial(port, baud, timeout=1)
            time.sleep(2)  # Wait for Arduino reset
            print("✓ Connected successfully")
        except serial.SerialException as e:
            print(f"✗ Failed to connect: {e}")
            sys.exit(1)
            
        self.seq_num = 0
        
    def calculate_checksum(self, version: int, seq: int, cmd: int, data: bytes) -> int:
        """Calculate XOR checksum"""
        checksum = version ^ seq ^ cmd ^ len(data)
        for byte in data:
            checksum ^= byte
        return checksum
        
    def send_command(self, cmd: int, data: bytes = b'') -> Optional[bytes]:
        """Send command and wait for response"""
        # Build message
        msg = struct.pack('BBBBB', 
                         self.START_BYTE,
                         self.VERSION,
                         self.seq_num,
                         cmd,
                         len(data))
        msg += data
        checksum = self.calculate_checksum(self.VERSION, self.seq_num, cmd, data)
        msg += struct.pack('B', checksum)
        
        # Send
        self.ser.write(msg)
        self.seq_num = (self.seq_num + 1) % 256
        
        # Read response header
        header = self.ser.read(5)
        if len(header) < 5:
            return None
            
        start, version, seq, resp_cmd, data_len = struct.unpack('BBBBB', header)
        
        if start != self.START_BYTE:
            return None
            
        # Read data and checksum
        resp_data = self.ser.read(data_len + 1)
        if len(resp_data) < data_len + 1:
            return None
            
        data = resp_data[:data_len]
        checksum = resp_data[data_len]
        
        # Verify checksum
        calc_checksum = self.calculate_checksum(version, seq, resp_cmd, data)
        if calc_checksum != checksum:
            print(f"⚠ Checksum mismatch: expected {calc_checksum:02X}, got {checksum:02X}")
            return None
            
        return (resp_cmd, data)
        
    def test_ping(self) -> bool:
        """Test PING command"""
        print("\n--- Testing PING Command ---")
        result = self.send_command(self.CMD_PING)
        if result and result[0] == self.RESP_ACK:
            print("✓ PING successful")
            return True
        else:
            print("✗ PING failed")
            return False
            
    def test_get_version(self) -> bool:
        """Test GET_VERSION command"""
        print("\n--- Testing GET_VERSION Command ---")
        result = self.send_command(self.CMD_GET_VERSION)
        if result and result[0] == self.RESP_ACK:
            version = result[1][0] if len(result[1]) > 0 else 0
            print(f"✓ Protocol version: 0x{version:02X}")
            return True
        else:
            print("✗ GET_VERSION failed")
            return False
            
    def test_leds(self) -> bool:
        """Test LED control"""
        print("\n--- Testing LED Commands ---")
        leds = ["Green", "Red", "Yellow"]
        success = True
        
        for i, name in enumerate(leds):
            # Turn on
            print(f"Testing {name} LED ON...", end=' ')
            result = self.send_command(self.CMD_SET_LED, bytes([i, 1]))
            if result and result[0] == self.RESP_ACK:
                print("✓")
            else:
                print("✗")
                success = False
            time.sleep(0.5)
            
            # Turn off
            print(f"Testing {name} LED OFF...", end=' ')
            result = self.send_command(self.CMD_SET_LED, bytes([i, 0]))
            if result and result[0] == self.RESP_ACK:
                print("✓")
            else:
                print("✗")
                success = False
            time.sleep(0.5)
            
        return success
        
    def test_valve_control(self, chamber: int = 0) -> bool:
        """Test valve control for one chamber"""
        print(f"\n--- Testing Valve Control (Chamber {chamber}) ---")
        valve_types = ["Inlet", "Outlet", "Empty"]
        success = True
        
        for vt, name in enumerate(valve_types):
            # Open valve
            print(f"Opening {name} valve...", end=' ')
            result = self.send_command(self.CMD_SET_VALVE, bytes([chamber, vt, 1]))
            if result and result[0] == self.RESP_ACK:
                print("✓")
            else:
                print("✗")
                success = False
            time.sleep(1)
            
            # Close valve
            print(f"Closing {name} valve...", end=' ')
            result = self.send_command(self.CMD_SET_VALVE, bytes([chamber, vt, 0]))
            if result and result[0] == self.RESP_ACK:
                print("✓")
            else:
                print("✗")
                success = False
            time.sleep(0.5)
            
        return success
        
    def test_pulse_valve(self, chamber: int = 0, valve_type: int = 0, duration_ms: int = 200) -> bool:
        """Test pulse valve command"""
        print(f"\n--- Testing Pulse Valve (Chamber {chamber}, Duration {duration_ms}ms) ---")
        
        # Pack duration as 16-bit big-endian
        duration_bytes = struct.pack('>H', duration_ms)
        data = bytes([chamber, valve_type]) + duration_bytes
        
        print(f"Pulsing valve for {duration_ms}ms...", end=' ')
        result = self.send_command(self.CMD_PULSE_VALVE, data)
        if result and result[0] == self.RESP_ACK:
            print("✓")
            print(f"Waiting {duration_ms}ms for pulse to complete...")
            time.sleep(duration_ms / 1000.0 + 0.1)
            return True
        else:
            print("✗")
            return False
            
    def test_close_all_valves(self) -> bool:
        """Test close all valves command"""
        print("\n--- Testing CLOSE_ALL_VALVES Command ---")
        
        # First open some valves
        print("Opening test valves...", end=' ')
        self.send_command(self.CMD_SET_VALVE, bytes([0, 0, 1]))
        self.send_command(self.CMD_SET_VALVE, bytes([1, 1, 1]))
        print("✓")
        
        # Close all
        print("Closing all valves...", end=' ')
        result = self.send_command(self.CMD_CLOSE_ALL_VALVES, bytes([0x07]))  # All chambers
        if result and result[0] == self.RESP_ACK:
            print("✓")
            return True
        else:
            print("✗")
            return False
            
    def test_button_reading(self) -> bool:
        """Test button reading"""
        print("\n--- Testing Button Reading ---")
        buttons = ["START", "STOP"]
        success = True
        
        for i, name in enumerate(buttons):
            print(f"Reading {name} button state...", end=' ')
            result = self.send_command(self.CMD_GET_BUTTON, bytes([i]))
            if result and result[0] == self.RESP_ACK and len(result[1]) >= 2:
                state = result[1][1]
                print(f"✓ State: {'PRESSED' if state else 'RELEASED'}")
            else:
                print("✗")
                success = False
                
        return success
        
    def test_button_monitoring(self) -> bool:
        """Test button event monitoring"""
        print("\n--- Testing Button Event Monitoring ---")
        
        # Enable monitoring for START button
        print("Enabling START button monitoring...", end=' ')
        result = self.send_command(self.CMD_ENABLE_BUTTON_MONITOR, bytes([0, 1]))
        if not (result and result[0] == self.RESP_ACK):
            print("✗")
            return False
        print("✓")
        
        print("\nPress the START button within 5 seconds...")
        print("(Button events will appear as unsolicited messages)")
        
        # Wait for button event
        start_time = time.time()
        while time.time() - start_time < 5:
            if self.ser.in_waiting > 0:
                # Try to read message
                header = self.ser.read(5)
                if len(header) >= 5:
                    start, version, seq, cmd, data_len = struct.unpack('BBBBB', header)
                    if start == self.START_BYTE and cmd == self.RESP_BUTTON_EVENT:
                        data = self.ser.read(data_len + 1)
                        button = data[0]
                        state = data[1]
                        print(f"✓ Button event received: Button {button}, State {state}")
                        
        # Disable monitoring
        print("Disabling button monitoring...", end=' ')
        result = self.send_command(self.CMD_ENABLE_BUTTON_MONITOR, bytes([0, 0]))
        if result and result[0] == self.RESP_ACK:
            print("✓")
            return True
        else:
            print("✗")
            return False
            
    def test_get_all_status(self) -> bool:
        """Test get all status command"""
        print("\n--- Testing GET_ALL_STATUS Command ---")
        
        result = self.send_command(self.CMD_GET_ALL_STATUS)
        if result and result[0] == self.RESP_ACK:
            data = result[1]
            if len(data) >= 14:
                print("✓ Status received:")
                print("\nValve States:")
                for ch in range(3):
                    inlet = data[ch * 3 + 0]
                    outlet = data[ch * 3 + 1]
                    empty = data[ch * 3 + 2]
                    print(f"  Chamber {ch}: Inlet={inlet}, Outlet={outlet}, Empty={empty}")
                    
                print("\nLED States:")
                print(f"  Green={data[9]}, Red={data[10]}, Yellow={data[11]}")
                
                print("\nButton States:")
                print(f"  START={data[12]}, STOP={data[13]}")
                
                return True
        
        print("✗")
        return False
        
    def test_reset(self) -> bool:
        """Test reset command"""
        print("\n--- Testing RESET Command ---")
        
        # First set some states
        print("Setting test states...", end=' ')
        self.send_command(self.CMD_SET_LED, bytes([0, 1]))
        self.send_command(self.CMD_SET_VALVE, bytes([0, 0, 1]))
        print("✓")
        
        # Reset
        print("Sending RESET command...", end=' ')
        result = self.send_command(self.CMD_RESET)
        if result and result[0] == self.RESP_ACK:
            print("✓")
            return True
        else:
            print("✗")
            return False
            
    def run_all_tests(self):
        """Run complete test suite"""
        print("=" * 60)
        print("Arduino UART Protocol Test Suite")
        print("=" * 60)
        
        tests = [
            ("PING", self.test_ping),
            ("GET_VERSION", self.test_get_version),
            ("LEDs", self.test_leds),
            ("Valve Control", self.test_valve_control),
            ("Pulse Valve", self.test_pulse_valve),
            ("Close All Valves", self.test_close_all_valves),
            ("Button Reading", self.test_button_reading),
            ("Get All Status", self.test_get_all_status),
            ("RESET", self.test_reset),
        ]
        
        results = []
        for name, test_func in tests:
            try:
                result = test_func()
                results.append((name, result))
            except Exception as e:
                print(f"\n✗ Test '{name}' raised exception: {e}")
                results.append((name, False))
                
        # Summary
        print("\n" + "=" * 60)
        print("Test Summary")
        print("=" * 60)
        passed = sum(1 for _, result in results if result)
        total = len(results)
        
        for name, result in results:
            status = "✓ PASS" if result else "✗ FAIL"
            print(f"{name:.<40} {status}")
            
        print("=" * 60)
        print(f"Results: {passed}/{total} tests passed")
        print("=" * 60)
        
    def interactive_mode(self):
        """Interactive testing mode"""
        print("\n" + "=" * 60)
        print("Interactive Mode - Command Reference")
        print("=" * 60)
        print("1: PING")
        print("2: Get Version")
        print("3: LED Test")
        print("4: Valve Test")
        print("5: Pulse Valve")
        print("6: Get All Status")
        print("7: RESET")
        print("8: Button Test")
        print("q: Quit")
        print("=" * 60)
        
        while True:
            try:
                cmd = input("\nEnter command: ").strip().lower()
                
                if cmd == 'q':
                    break
                elif cmd == '1':
                    self.test_ping()
                elif cmd == '2':
                    self.test_get_version()
                elif cmd == '3':
                    self.test_leds()
                elif cmd == '4':
                    chamber = int(input("Chamber (0-2): "))
                    self.test_valve_control(chamber)
                elif cmd == '5':
                    chamber = int(input("Chamber (0-2): "))
                    valve = int(input("Valve type (0=Inlet, 1=Outlet, 2=Empty): "))
                    duration = int(input("Duration (ms): "))
                    self.test_pulse_valve(chamber, valve, duration)
                elif cmd == '6':
                    self.test_get_all_status()
                elif cmd == '7':
                    self.test_reset()
                elif cmd == '8':
                    self.test_button_reading()
                else:
                    print("Unknown command")
                    
            except KeyboardInterrupt:
                print("\nExiting...")
                break
            except Exception as e:
                print(f"Error: {e}")
                
    def close(self):
        """Close serial connection"""
        if self.ser and self.ser.is_open:
            self.ser.close()
            print("Connection closed")

def main():
    """Main entry point"""
    import argparse
    
    parser = argparse.ArgumentParser(description='Arduino UART Protocol Tester')
    parser.add_argument('-p', '--port', default='/dev/ttyACM0', help='Serial port')
    parser.add_argument('-b', '--baud', type=int, default=9600, help='Baud rate')
    parser.add_argument('-i', '--interactive', action='store_true', help='Interactive mode')
    parser.add_argument('-t', '--test', help='Run specific test')
    
    args = parser.parse_args()
    
    tester = ArduinoProtocolTester(args.port, args.baud)
    
    try:
        if args.interactive:
            tester.interactive_mode()
        elif args.test:
            test_method = getattr(tester, f'test_{args.test}', None)
            if test_method:
                test_method()
            else:
                print(f"Unknown test: {args.test}")
        else:
            tester.run_all_tests()
    finally:
        tester.close()

if __name__ == '__main__':
    main()
