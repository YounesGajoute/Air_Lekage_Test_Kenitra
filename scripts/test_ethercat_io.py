#!/usr/bin/env python3
"""
Quick EtherCAT I/O Test Tool
Manual control of outputs and reading of inputs after PDO configuration
Based on XHS_ECT_MD1616_V2.0 XML configuration
"""

import pysoem
import struct
import time
import sys
import threading

# EtherCAT State Constants (compatible with different PySOEM versions)
try:
    EC_STATE_INIT = pysoem.INIT_STATE
    EC_STATE_PRE_OP = pysoem.PREOP_STATE
    EC_STATE_SAFE_OP = pysoem.SAFEOP_STATE
    EC_STATE_OP = pysoem.OP_STATE
except AttributeError:
    # Fallback to numeric values
    EC_STATE_INIT = 0x01
    EC_STATE_PRE_OP = 0x02
    EC_STATE_SAFE_OP = 0x04
    EC_STATE_OP = 0x08

def print_menu():
    """Print interactive menu"""
    print("\n" + "="*60)
    print("EtherCAT I/O Test Menu")
    print("="*60)
    print("1. Test all outputs (cycle ON/OFF)")
    print("2. Test individual output channel")
    print("3. Test valve control (chambers 0-2)")
    print("4. Test LED control")
    print("5. Read all inputs")
    print("6. Monitor buttons continuously")
    print("7. Set output pattern (hex)")
    print("8. Run process data cycle test")
    print("9. Show current I/O status")
    print("0. Exit")
    print("="*60)

def test_all_outputs(master, slave_pos):
    """Test all outputs by turning them all on then off"""
    slave = master.slaves[slave_pos]
    
    print("\nTesting all outputs...")
    print(f"Output buffer size: {len(slave.output)} bytes")
    print(f"Input buffer size: {len(slave.input)} bytes")
    
    # Ensure output buffer is correct size (2 bytes for 16 outputs)
    output_size = len(slave.output)
    if output_size == 0:
        print("❌ ERROR: Output buffer is empty!")
        print("   This means PDO mapping failed or outputs are not configured")
        print("   Outputs cannot be controlled via process data")
        print("   Check XML configuration and PDO mapping")
        return
    elif output_size < 2:
        print(f"⚠️  Warning: Output buffer is only {output_size} bytes (expected 2)")
        print("   This may indicate PDO mapping issue")
    
    print("\nSetting all HIGH (0xFFFF)...")
    print("   Sending process data continuously for 2 seconds...")
    # Send process data continuously - EtherCAT outputs need continuous updates
    start_time = time.time()
    cycles = 0
    while (time.time() - start_time) < 2.0:
        slave.output = struct.pack('<H', 0xFFFF)
        master.send_processdata()
        master.receive_processdata(2000)
        cycles += 1
        time.sleep(0.01)  # ~100Hz cycle
    print(f"   Sent {cycles} process data cycles")
    print("All outputs HIGH. Check your hardware.")
    print("   (Outputs should be ON for 3 seconds)")
    time.sleep(3)
    
    print("\nSetting all LOW (0x0000)...")
    print("   Sending process data continuously for 2 seconds...")
    # Send process data continuously
    start_time = time.time()
    cycles = 0
    while (time.time() - start_time) < 2.0:
        slave.output = struct.pack('<H', 0x0000)
        master.send_processdata()
        master.receive_processdata(2000)
        cycles += 1
        time.sleep(0.01)  # ~100Hz cycle
    print(f"   Sent {cycles} process data cycles")
    print("All outputs LOW.")
    
    # Verify by reading back
    master.send_processdata()
    master.receive_processdata(2000)
    if len(slave.output) >= 2:
        current = struct.unpack('<H', slave.output[:2])[0]
        print(f"   Verified output value: 0x{current:04X}")
        if current != 0x0000:
            print(f"   ⚠️  Warning: Output value doesn't match expected 0x0000")

def test_single_output(master, slave_pos):
    """Test a single output channel"""
    slave = master.slaves[slave_pos]
    
    channel = int(input("\nEnter channel number (0-15): "))
    if channel < 0 or channel > 15:
        print("Invalid channel")
        return
    
    state = input("Set HIGH or LOW? (h/l): ").strip().lower()
    
    # Read current output
    current = struct.unpack('<H', slave.output[:2])[0] if len(slave.output) >= 2 else 0
    
    if state == 'h':
        new_output = current | (1 << channel)
        print(f"Setting DO_{channel:02d} HIGH")
    else:
        new_output = current & ~(1 << channel)
        print(f"Setting DO_{channel:02d} LOW")
    
    # Send multiple times to ensure it's received
    for i in range(5):
        slave.output = struct.pack('<H', new_output)
        master.send_processdata()
        master.receive_processdata(2000)
        time.sleep(0.01)
    print(f"Output pattern: 0x{new_output:04X}")
    
    # Verify
    master.send_processdata()
    master.receive_processdata(2000)
    if len(slave.output) >= 2:
        verified = struct.unpack('<H', slave.output[:2])[0]
        print(f"   Verified: 0x{verified:04X}")

def test_valve_control(master, slave_pos):
    """Test valve control for chambers"""
    slave = master.slaves[slave_pos]
    
    print("\nValve Control:")
    print("1. Inlet valves (DO_00, DO_01, DO_02)")
    print("2. Outlet valves (DO_03, DO_04, DO_05)")
    
    valve_type = input("Select valve type (1/2): ").strip()
    chamber = int(input("Enter chamber number (0-2): "))
    
    if chamber < 0 or chamber > 2:
        print("Invalid chamber")
        return
    
    if valve_type == '1':
        channel = chamber  # Inlet: DO_00, DO_01, DO_02
        valve_name = "Inlet"
    elif valve_type == '2':
        channel = chamber + 3  # Outlet: DO_03, DO_04, DO_05
        valve_name = "Outlet"
    else:
        print("Invalid selection")
        return
    
    state = input("OPEN or CLOSE? (o/c): ").strip().lower()
    
    current = struct.unpack('<H', slave.output[:2])[0] if len(slave.output) >= 2 else 0
    
    if state == 'o':
        new_output = current | (1 << channel)
        print(f"Opening Chamber {chamber} {valve_name} valve (DO_{channel:02d})")
    else:
        new_output = current & ~(1 << channel)
        print(f"Closing Chamber {chamber} {valve_name} valve (DO_{channel:02d})")
    
    # Send multiple times to ensure it's received
    for i in range(5):
        slave.output = struct.pack('<H', new_output)
        master.send_processdata()
        master.receive_processdata(2000)
        time.sleep(0.01)
    print(f"Output pattern: 0x{new_output:04X}")
    
    # Verify
    master.send_processdata()
    master.receive_processdata(2000)
    if len(slave.output) >= 2:
        verified = struct.unpack('<H', slave.output[:2])[0]
        print(f"   Verified: 0x{verified:04X}")

def test_led_control(master, slave_pos):
    """Test LED control"""
    slave = master.slaves[slave_pos]
    
    print("\nLED Control:")
    print("1. Green LED (DO_09)")
    print("2. Red LED (DO_10)")
    print("3. Yellow LED (DO_11)")
    
    led = input("Select LED (1/2/3): ").strip()
    
    led_map = {'1': 9, '2': 10, '3': 11}
    if led not in led_map:
        print("Invalid selection")
        return
    
    channel = led_map[led]
    led_names = {9: 'Green', 10: 'Red', 11: 'Yellow'}
    
    state = input("ON or OFF? (on/off): ").strip().lower()
    
    current = struct.unpack('<H', slave.output[:2])[0] if len(slave.output) >= 2 else 0
    
    if state == 'on':
        new_output = current | (1 << channel)
        print(f"Turning {led_names[channel]} LED ON (DO_{channel:02d})")
    else:
        new_output = current & ~(1 << channel)
        print(f"Turning {led_names[channel]} LED OFF (DO_{channel:02d})")
    
    # Send multiple times to ensure it's received
    for i in range(5):
        slave.output = struct.pack('<H', new_output)
        master.send_processdata()
        master.receive_processdata(2000)
        time.sleep(0.01)
    print(f"Output pattern: 0x{new_output:04X}")
    
    # Verify
    master.send_processdata()
    master.receive_processdata(2000)
    if len(slave.output) >= 2:
        verified = struct.unpack('<H', slave.output[:2])[0]
        print(f"   Verified: 0x{verified:04X}")

def read_inputs(master, slave_pos):
    """Read and display all inputs"""
    slave = master.slaves[slave_pos]
    
    print("\nReading inputs...")
    master.send_processdata()
    master.receive_processdata(2000)
    
    if len(slave.input) >= 2:
        input_value = struct.unpack('<H', slave.input[:2])[0]
        print(f"\nInput value: 0x{input_value:04X}")
        print(f"Binary: {input_value:016b}")
        print("\nChannel states:")
        
        for i in range(16):
            state = "HIGH" if (input_value & (1 << i)) else "LOW"
            print(f"  DI_{i:02d}: {state}")
        
        # Check buttons (DI0=Start, DI1=Stop according to EtherCAT config)
        # Buttons are typically active LOW (pressed = 0, released = 1)
        start_pressed = (input_value & (1 << 0)) == 0  # DI0, active LOW
        stop_pressed = (input_value & (1 << 1)) == 0   # DI1, active LOW
        
        print("\nButton states (DI0=Start, DI1=Stop, active LOW):")
        print(f"  Start Button (DI_00): {'PRESSED' if start_pressed else 'NOT PRESSED'}")
        print(f"  Stop Button (DI_01):  {'PRESSED' if stop_pressed else 'NOT PRESSED'}")
    else:
        print(f"Warning: Received {len(slave.input)} bytes (expected 2)")

def monitor_buttons(master, slave_pos):
    """Continuously monitor button states"""
    slave = master.slaves[slave_pos]
    
    print("\nMonitoring buttons (Press Ctrl+C to stop)...")
    print("Press the Start or Stop buttons on your hardware\n")
    
    try:
        while True:
            master.send_processdata()
            master.receive_processdata(2000)
            
            if len(slave.input) >= 2:
                input_value = struct.unpack('<H', slave.input[:2])[0]
                
                start_pressed = (input_value & (1 << 0)) == 0  # Active LOW
                stop_pressed = (input_value & (1 << 1)) == 0   # Active LOW
                
                print(f"\r[{time.strftime('%H:%M:%S')}] Start: {'PRESSED' if start_pressed else 'released'} | "
                      f"Stop: {'PRESSED' if stop_pressed else 'released'} | "
                      f"Input: 0x{input_value:04X}", end='', flush=True)
            
            time.sleep(0.1)
    except KeyboardInterrupt:
        print("\n\nMonitoring stopped")

def set_output_pattern(master, slave_pos):
    """Set output pattern using hex value"""
    slave = master.slaves[slave_pos]
    
    pattern_str = input("\nEnter output pattern (hex, e.g., 00FF): ").strip()
    
    try:
        pattern = int(pattern_str, 16)
        if pattern > 0xFFFF:
            print("Pattern too large (max 0xFFFF)")
            return
        
        print(f"Setting output pattern: 0x{pattern:04X} (binary: {pattern:016b})")
        slave.output = struct.pack('<H', pattern)
        master.send_processdata()
        master.receive_processdata(2000)
        print("Pattern set successfully")
        
        # Show which channels are active
        print("\nActive channels:")
        for i in range(16):
            if pattern & (1 << i):
                print(f"  DO_{i:02d}")
    except ValueError:
        print("Invalid hex value")

def run_cycle_test(master, slave_pos):
    """Run a continuous process data cycle test"""
    slave = master.slaves[slave_pos]
    
    duration = int(input("\nEnter test duration in seconds (default 10): ") or "10")
    
    print(f"\nRunning {duration}s process data cycle test...")
    print("Press Ctrl+C to stop early\n")
    
    try:
        start_time = time.time()
        cycle_count = 0
        
        while (time.time() - start_time) < duration:
            master.send_processdata()
            master.receive_processdata(2000)
            
            cycle_count += 1
            
            if cycle_count % 100 == 0:
                elapsed = time.time() - start_time
                if len(slave.input) >= 2:
                    input_value = struct.unpack('<H', slave.input[:2])[0]
                    print(f"[{elapsed:.1f}s] Cycle {cycle_count}: Input = 0x{input_value:04X}")
            
            time.sleep(0.01)
    except KeyboardInterrupt:
        print("\n\nTest stopped by user")
    
    elapsed = time.time() - start_time
    print(f"\nCompleted {cycle_count} cycles in {elapsed:.2f}s")
    print(f"Average rate: {cycle_count/elapsed:.1f} Hz")

class OPStateMaintainer:
    """Maintains EtherCAT device in OP state by continuously sending process data"""
    def __init__(self, master, slave_pos, cycle_time=0.005):  # 5ms = 200Hz
        self.master = master
        self.slave_pos = slave_pos
        self.cycle_time = cycle_time
        self.running = False
        self.thread = None
        self.error_count = 0
        self.max_errors = 10
        
    def start(self):
        """Start the maintainer thread"""
        if self.running:
            return
        self.running = True
        self.thread = threading.Thread(target=self._maintain_loop, daemon=True)
        self.thread.start()
        print("✓ OP state maintainer started (continuous process data exchange)")
        
    def stop(self):
        """Stop the maintainer thread"""
        self.running = False
        if self.thread:
            self.thread.join(timeout=1.0)
        print("✓ OP state maintainer stopped")
        
    def _maintain_loop(self):
        """Background loop to continuously send process data"""
        while self.running:
            try:
                slave = self.master.slaves[self.slave_pos]
                
                # Send and receive process data
                self.master.send_processdata()
                self.master.receive_processdata(2000)
                
                # Check state periodically (every 100 cycles = ~500ms)
                if hasattr(self, '_cycle_count'):
                    self._cycle_count += 1
                else:
                    self._cycle_count = 0
                    
                if self._cycle_count % 100 == 0:
                    self.master.read_state()
                    if slave.state != EC_STATE_OP:
                        print(f"\n⚠️  WARNING: Device dropped to state {slave.state} (expected OP=8)")
                        print("   Attempting to recover...")
                        # Try to recover
                        try:
                            self.master.state = EC_STATE_OP
                            self.master.write_state()
                            time.sleep(0.1)
                            self.master.read_state()
                            if slave.state == EC_STATE_OP:
                                print("   ✓ Recovered to OP state")
                            else:
                                print(f"   ✗ Recovery failed (current state: {slave.state})")
                        except Exception as e:
                            print(f"   ✗ Recovery error: {e}")
                
                self.error_count = 0  # Reset error count on success
                time.sleep(self.cycle_time)
                
            except Exception as e:
                self.error_count += 1
                if self.error_count >= self.max_errors:
                    print(f"\n❌ OP maintainer error (count: {self.error_count}): {e}", file=sys.stderr)
                    print("   Stopping maintainer due to repeated errors", file=sys.stderr)
                    self.running = False
                    break
                time.sleep(self.cycle_time)

def show_io_status(master, slave_pos):
    """Show current I/O status"""
    slave = master.slaves[slave_pos]
    
    # Read current state
    master.send_processdata()
    master.receive_processdata(2000)
    
    # Get output status
    if len(slave.output) >= 2:
        output_value = struct.unpack('<H', slave.output[:2])[0]
    else:
        output_value = 0
    
    # Get input status
    if len(slave.input) >= 2:
        input_value = struct.unpack('<H', slave.input[:2])[0]
    else:
        input_value = 0
    
    print("\n" + "="*60)
    print("CURRENT I/O STATUS")
    print("="*60)
    
    print(f"\nOutputs: 0x{output_value:04X} (binary: {output_value:016b})")
    print("\nOutput Channels:")
    print("  Inlet Valves:")
    for i in range(3):
        state = "OPEN" if (output_value & (1 << i)) else "CLOSED"
        print(f"    Chamber {i} (DO_{i:02d}): {state}")
    
    print("  Outlet/Empty Valves:")
    for i in range(3):
        ch = i + 3
        state = "OPEN" if (output_value & (1 << ch)) else "CLOSED"
        print(f"    Chamber {i} (DO_{ch:02d}): {state}")
    
    print("  Status LEDs:")
    leds = {9: 'Green', 10: 'Red', 11: 'Yellow'}
    for ch, name in leds.items():
        state = "ON" if (output_value & (1 << ch)) else "OFF"
        print(f"    {name} LED (DO_{ch:02d}): {state}")
    
    print(f"\nInputs: 0x{input_value:04X} (binary: {input_value:016b})")
    print("\nInput Channels:")
    print("  Buttons:")
    start_pressed = (input_value & (1 << 0)) == 0  # Active LOW
    stop_pressed = (input_value & (1 << 1)) == 0   # Active LOW
    print(f"    Start Button (DI_00): {'PRESSED' if start_pressed else 'NOT PRESSED'}")
    print(f"    Stop Button (DI_01):  {'PRESSED' if stop_pressed else 'NOT PRESSED'}")

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 test_ethercat_io.py <interface>")
        print("Example: python3 test_ethercat_io.py eth0")
        print("\nNote: Requires sudo or capabilities for raw socket access")
        print("      Try: sudo python3 test_ethercat_io.py eth0")
        sys.exit(1)
    
    # Check if running with sufficient privileges
    try:
        import os
        if os.geteuid() != 0:
            print("⚠️  Warning: Not running as root")
            print("   PySOEM requires raw socket access which typically needs root privileges")
            print("   Trying anyway... (may fail with permission error)")
            print()
    except AttributeError:
        # Windows or other OS without geteuid
        pass
    
    ifname = sys.argv[1]
    
    print("="*60)
    print("EtherCAT I/O Test Tool")
    print("XHS_ECT_MD1616_V2.0 (16DI/16DO)")
    print("="*60)
    
    master = pysoem.Master()
    op_maintainer = None  # Initialize to None for cleanup
    
    try:
        # Open connection
        print(f"\nOpening interface: {ifname}")
        master.open(ifname)
        print("✓ Interface opened")
        
        # Scan for slaves
        print("Scanning for EtherCAT slaves...")
        num_slaves = master.config_init()
        
        if num_slaves > 0:
            print(f"✓ Found {len(master.slaves)} EtherCAT slave(s)")
            
            slave = master.slaves[0]
            print(f"  Name: {slave.name}")
            print(f"  State: {slave.state}")
            
            # Check current state
            master.read_state()
            current_state = slave.state
            state_name = {1: "INIT", 2: "PREOP", 4: "SAFEOP", 8: "OP"}.get(current_state, f"UNKNOWN({current_state})")
            print(f"  Current state: {state_name} ({current_state})")
            
            # Only transition states if not already in OP
            if current_state != EC_STATE_OP:
                print("\n⚠️  Device not in OP state - transitioning...")
                print("   (Note: Main application should handle state transitions during initialization)")
                
                # Configure PDO mapping (needed before OP state)
                print("\nMapping PDOs...")
                io_map_size = master.config_map()
                print(f"✓ PDO mapping complete (IO map size: {io_map_size} bytes)")
                
                # Transition to PREOP state
                if current_state < EC_STATE_PRE_OP:
                    print("Transitioning to PREOP state...")
                    master.state = EC_STATE_PRE_OP
                    master.write_state()
                    time.sleep(0.1)
                    master.read_state()
                
                # Transition to SAFEOP state
                if slave.state < EC_STATE_SAFE_OP:
                    print("Transitioning to SAFEOP state...")
                    master.state = EC_STATE_SAFE_OP
                    master.write_state()
                    time.sleep(0.1)
                    master.read_state()
                
                # Transition to OP state
                print("Transitioning to OP (Operational) state...")
                master.state = EC_STATE_OP
                master.write_state()
                time.sleep(0.1)
                master.read_state()
                
                # Wait for slave to reach OP state with proper verification
                max_retries = 20  # Increased retries
                op_reached = False
                for retry in range(max_retries):
                    master.read_state()
                    current_state = slave.state
                    state_name = {1: "INIT", 2: "PREOP", 4: "SAFEOP", 8: "OP"}.get(current_state, f"UNKNOWN({current_state})")
                    
                    if current_state == EC_STATE_OP:
                        # Verify it stays in OP by checking again
                        time.sleep(0.1)
                        master.read_state()
                        if slave.state == EC_STATE_OP:
                            op_reached = True
                            print(f"✓ Device confirmed in OP state (verified after {retry+1} attempts)")
                            break
                    else:
                        if retry < max_retries - 1:
                            print(f"   Waiting for OP state... (current: {state_name}, attempt {retry+1}/{max_retries})")
                    time.sleep(0.2)
                
                if not op_reached:
                    print(f"✗ Failed to reach OP state after {max_retries} attempts")
                    print(f"   Current state: {slave.state}")
                    raise Exception(f"Device did not reach OP state (current: {slave.state})")
            else:
                # Already in OP state - device initialized by main application
                print("\n✓ Device already in OP state (initialized by main application)")
                print("   Skipping state transitions - using existing initialization")
                
                # Check if PDOs are already mapped by checking output buffer
                # If output buffer is available, PDOs are already mapped
                if hasattr(slave, 'output') and len(slave.output) > 0:
                    print("   ✓ PDOs already mapped (output buffer available)")
                    io_map_size = len(slave.output) + (len(slave.input) if hasattr(slave, 'input') else 0)
                else:
                    # PDOs not mapped yet - map them
                    print("   Mapping PDOs...")
                    try:
                        io_map_size = master.config_map()
                        print(f"   ✓ PDO mapping complete (IO map size: {io_map_size} bytes)")
                    except Exception as e:
                        print(f"   ⚠️  PDO mapping warning: {e}")
                        print("      (PDOs may already be mapped)")
                        io_map_size = 4  # Default: 2 bytes output + 2 bytes input
                
                # Verify device is still in OP state
                master.read_state()
                if slave.state != EC_STATE_OP:
                    print(f"   ⚠️  Device state changed to {slave.state}, transitioning back to OP...")
                    master.state = EC_STATE_OP
                    master.write_state()
                    time.sleep(0.2)
                    master.read_state()
                    if slave.state == EC_STATE_OP:
                        print("   ✓ Device back in OP state")
                    else:
                        raise Exception(f"Failed to maintain OP state (current: {slave.state})")
            
            # Verify OP state
            if slave.state == EC_STATE_OP:
                print("✓ Device in OP state")
                
                # Diagnostic: Check output/input buffer sizes
                print(f"\nDiagnostic Information:")
                print(f"  Output buffer size: {len(slave.output)} bytes")
                print(f"  Input buffer size: {len(slave.input)} bytes")
                print(f"  IO map size: {io_map_size} bytes")
                
                if len(slave.output) == 0:
                    print("  ⚠️  WARNING: Output buffer is empty!")
                    print("     This indicates PDO mapping may not be correct")
                    print("     Outputs may not work - check XML configuration")
                elif len(slave.output) < 2:
                    print(f"  ⚠️  WARNING: Output buffer is only {len(slave.output)} bytes (expected 2)")
                
                # Clear all outputs initially
                if len(slave.output) >= 2:
                    slave.output = struct.pack('<H', 0x0000)
                    # Send process data multiple times to ensure it's received
                    for i in range(5):
                        master.send_processdata()
                        master.receive_processdata(2000)
                        time.sleep(0.01)
                    print("✓ All outputs cleared")
                else:
                    print("⚠️  Cannot clear outputs - output buffer too small")
                    print(f"   Expected at least 2 bytes, got {len(slave.output)}")
                    print("   Outputs may not be controllable via process data")
                
                # CRITICAL: Start background thread to maintain OP state
                # According to XML: BackToSafeopTimeout = 200ms
                # Device will drop to SAFEOP if process data stops for >200ms
                print("\n⚠️  CRITICAL: Starting continuous process data exchange")
                print("   Device requires process data every <200ms to stay in OP state")
                print("   (XML: BackToSafeopTimeout = 200ms)")
                print("   Process data cycle: 5ms (200Hz) to ensure OP state maintenance")
                op_maintainer = OPStateMaintainer(master, 0, cycle_time=0.005)  # 5ms = 200Hz
                op_maintainer.start()
                time.sleep(0.1)  # Give maintainer time to start
                
                # Interactive menu
                while True:
                    print_menu()
                    choice = input("\nEnter choice: ").strip()
                    
                    if choice == '1':
                        test_all_outputs(master, 0)
                    elif choice == '2':
                        test_single_output(master, 0)
                    elif choice == '3':
                        test_valve_control(master, 0)
                    elif choice == '4':
                        test_led_control(master, 0)
                    elif choice == '5':
                        read_inputs(master, 0)
                    elif choice == '6':
                        monitor_buttons(master, 0)
                    elif choice == '7':
                        set_output_pattern(master, 0)
                    elif choice == '8':
                        run_cycle_test(master, 0)
                    elif choice == '9':
                        show_io_status(master, 0)
                    elif choice == '0':
                        break
                    else:
                        print("Invalid choice")
                    
                    input("\nPress Enter to continue...")
                
                # Stop OP maintainer before exiting
                op_maintainer.stop()
            else:
                print(f"✗ Failed to reach OP state (current: {slave.state})")
                print("  Check device connections and power")
        else:
            print("✗ No slaves found")
            print("  Check EtherCAT network connection")
            sys.exit(1)
    
    except KeyboardInterrupt:
        print("\n\nExiting...")
        # Ensure OP maintainer is stopped
        try:
            if op_maintainer is not None:
                op_maintainer.stop()
        except:
            pass
    except ConnectionError as e:
        print(f"\n✗ Connection Error: {e}")
        print("\nTroubleshooting:")
        print("  1. Try running with sudo: sudo python3 scripts/test_ethercat_io.py eth0")
        print("  2. Or use the wrapper: bash scripts/test_ethercat_io_sudo.sh eth0")
        print("  3. Check interface name: ip link show")
        print("  4. Verify interface is UP: ip link set eth0 up")
        print("  5. Check permissions: whoami && groups")
    except Exception as e:
        print(f"\n✗ Error: {e}")
        import traceback
        traceback.print_exc()
    finally:
        # Stop OP maintainer first
        try:
            if op_maintainer is not None:
                op_maintainer.stop()
        except:
            pass
        
        # Clear outputs before closing
        try:
            if len(master.slaves) > 0:
                master.slaves[0].output = struct.pack('<H', 0x0000)
                master.send_processdata()
                master.receive_processdata(2000)
                print("✓ Outputs cleared")
        except:
            pass
        
        master.close()
        print("Connection closed")

if __name__ == '__main__':
    main()

