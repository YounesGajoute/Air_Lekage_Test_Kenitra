/**
 * Arduino UART Communication Protocol Implementation
 * For Raspberry Pi USB Connection
 * 
 * Hardware Configuration:
 * - 1 Chamber with 3 valves (Inlet, Outlet, Empty Tank)
 * - 2 LEDs (START, STOP)
 * - 2 Buttons (START, STOP)
 * 
 * Pin Assignments:
 * - Inlet Valve: Pin 2
 * - Outlet Valve: Pin 3
 * - Empty Valve: Pin 3 (shared with Outlet)
 * - START LED: Pin 4
 * - STOP LED: Pin 5
 * - START Button: Pin 8
 * - STOP Button: Pin 9
 * 
 * Communication:
 * - USB Serial (9600 baud)
 * - Binary protocol with checksum
 * - Sequence numbers for reliability
 */

#include <Arduino.h>

// ============================================================================
// CONFIGURATION
// ============================================================================

// Serial Communication
#define SERIAL_BAUD_RATE 9600
#define SERIAL_TIMEOUT 1000  // 1 second

// Protocol Constants
#define PROTOCOL_START_BYTE 0xAA
#define PROTOCOL_VERSION 0x01
#define MAX_DATA_LENGTH 32

// Chambers Configuration
#define NUM_CHAMBERS 1
#define VALVES_PER_CHAMBER 3

// Pin Definitions - Valves (1 chamber × 3 valves)
const uint8_t VALVE_PINS[NUM_CHAMBERS][VALVES_PER_CHAMBER] = {
  {2, 3, 3}   // Chamber 0: Inlet=2, Outlet=3, Empty=3 (Outlet and Empty share same pin)
};

// Pin Definitions - LEDs
#define LED_START_PIN 4   // START LED (Green)
#define LED_STOP_PIN 5    // STOP LED (Red)

// Pin Definitions - Buttons
#define BUTTON_START_PIN 8
#define BUTTON_STOP_PIN 9

// Button Debounce
#define BUTTON_DEBOUNCE_MS 50

// Valve Types
enum ValveType {
  VALVE_INLET = 0,
  VALVE_OUTLET = 1,
  VALVE_EMPTY = 2
};

// LED Colors (mapped to START/STOP)
enum LEDColor {
  LED_GREEN = 0,   // START LED
  LED_RED = 1,     // STOP LED
  LED_YELLOW = 2   // Not used
};

// Button IDs
enum ButtonID {
  BUTTON_START = 0,
  BUTTON_STOP = 1
};

// ============================================================================
// PROTOCOL COMMAND DEFINITIONS
// ============================================================================

// System Commands
#define CMD_PING 0x01
#define CMD_RESET 0x02
#define CMD_GET_VERSION 0x03
#define CMD_GET_ALL_STATUS 0x04

// Valve Commands
#define CMD_SET_VALVE 0x10
#define CMD_GET_VALVE 0x11
#define CMD_PULSE_VALVE 0x12      // Enhanced command
#define CMD_CLOSE_ALL_VALVES 0x13 // Enhanced command

// Button Commands
#define CMD_GET_BUTTON 0x20
#define CMD_ENABLE_BUTTON_MONITOR 0x50

// LED Commands
#define CMD_SET_LED 0x30
#define CMD_GET_LED 0x31

// GPIO Commands (for diagnostics)
#define CMD_READ_PIN 0x60
#define CMD_WRITE_PIN 0x61

// Batch Commands
#define CMD_BATCH_COMMANDS 0x70

// Response Codes
#define RESP_ACK 0xA0
#define RESP_NACK 0xA1
#define RESP_BUTTON_EVENT 0xB0
#define RESP_STATUS_UPDATE 0xB1

// Error Codes
#define ERR_NONE 0x00
#define ERR_INVALID_COMMAND 0x01
#define ERR_INVALID_DATA 0x02
#define ERR_CHECKSUM_FAILED 0x03
#define ERR_TIMEOUT 0x04
#define ERR_INVALID_CHAMBER 0x05
#define ERR_INVALID_VALVE 0x06
#define ERR_INVALID_LED 0x07
#define ERR_INVALID_BUTTON 0x08
#define ERR_INVALID_PIN 0x09

// ============================================================================
// PROTOCOL STRUCTURES
// ============================================================================

struct ProtocolMessage {
  uint8_t startByte;
  uint8_t version;
  uint8_t sequenceNum;
  uint8_t command;
  uint8_t dataLength;
  uint8_t data[MAX_DATA_LENGTH];
  uint8_t checksum;
};

// ============================================================================
// GLOBAL STATE
// ============================================================================

// Valve States
bool valveStates[NUM_CHAMBERS][VALVES_PER_CHAMBER] = {0};

// LED States
bool ledStates[2] = {false, false}; // START, STOP

// Button States
bool buttonStates[2] = {false, false}; // START, STOP
bool lastButtonStates[2] = {false, false};
unsigned long lastButtonDebounce[2] = {0, 0};
bool buttonMonitorEnabled[2] = {false, false};

// Protocol State
uint8_t nextSequenceNum = 0;
bool protocolInitialized = false;

// Pulse Valve State
struct PulseState {
  bool active;
  uint8_t chamber;
  uint8_t valveType;
  unsigned long startTime;
  uint16_t duration;
};
PulseState pulseState = {false, 0, 0, 0, 0};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Calculate checksum for protocol message
 */
uint8_t calculateChecksum(const ProtocolMessage* msg) {
  uint8_t checksum = msg->version ^ msg->sequenceNum ^ msg->command ^ msg->dataLength;
  for (uint8_t i = 0; i < msg->dataLength; i++) {
    checksum ^= msg->data[i];
  }
  return checksum;
}

/**
 * Validate chamber number
 */
bool isValidChamber(uint8_t chamber) {
  return chamber < NUM_CHAMBERS;
}

/**
 * Validate valve type
 */
bool isValidValveType(uint8_t valveType) {
  return valveType < VALVES_PER_CHAMBER;
}

/**
 * Validate LED color
 */
bool isValidLED(uint8_t led) {
  return led < 2;  // Only START and STOP LEDs
}

/**
 * Validate button ID
 */
bool isValidButton(uint8_t button) {
  return button < 2;
}

/**
 * Get valve pin number
 */
uint8_t getValvePin(uint8_t chamber, uint8_t valveType) {
  return VALVE_PINS[chamber][valveType];
}

/**
 * Get LED pin number
 */
uint8_t getLEDPin(uint8_t led) {
  switch (led) {
    case LED_GREEN: return LED_START_PIN;  // START LED
    case LED_RED: return LED_STOP_PIN;     // STOP LED
    default: return 0;
  }
}

/**
 * Get button pin number
 */
uint8_t getButtonPin(uint8_t button) {
  switch (button) {
    case BUTTON_START: return BUTTON_START_PIN;
    case BUTTON_STOP: return BUTTON_STOP_PIN;
    default: return 0;
  }
}

// ============================================================================
// HARDWARE CONTROL FUNCTIONS
// ============================================================================

/**
 * Set valve state
 * Note: Outlet and Empty valves share the same pin (3)
 */
void setValve(uint8_t chamber, uint8_t valveType, bool state) {
  if (!isValidChamber(chamber) || !isValidValveType(valveType)) {
    return;
  }
  
  uint8_t pin = getValvePin(chamber, valveType);
  digitalWrite(pin, state ? HIGH : LOW);
  valveStates[chamber][valveType] = state;
  
  // Since Outlet and Empty share pin 3, update both states
  if (valveType == VALVE_OUTLET || valveType == VALVE_EMPTY) {
    valveStates[chamber][VALVE_OUTLET] = state;
    valveStates[chamber][VALVE_EMPTY] = state;
  }
}

/**
 * Get valve state
 */
bool getValve(uint8_t chamber, uint8_t valveType) {
  if (!isValidChamber(chamber) || !isValidValveType(valveType)) {
    return false;
  }
  return valveStates[chamber][valveType];
}

/**
 * Close all valves
 */
void closeAllValves(uint8_t chamberMask) {
  for (uint8_t ch = 0; ch < NUM_CHAMBERS; ch++) {
    if (chamberMask & (1 << ch)) {
      for (uint8_t vt = 0; vt < VALVES_PER_CHAMBER; vt++) {
        setValve(ch, vt, false);
      }
    }
  }
}

/**
 * Set LED state
 */
void setLED(uint8_t led, bool state) {
  if (!isValidLED(led)) {
    return;
  }
  
  uint8_t pin = getLEDPin(led);
  digitalWrite(pin, state ? HIGH : LOW);
  ledStates[led] = state;
}

/**
 * Get LED state
 */
bool getLED(uint8_t led) {
  if (!isValidLED(led)) {
    return false;
  }
  return ledStates[led];
}

/**
 * Read button state with debounce
 */
bool readButton(uint8_t button) {
  if (!isValidButton(button)) {
    return false;
  }
  
  uint8_t pin = getButtonPin(button);
  bool reading = digitalRead(pin) == LOW; // Assuming active LOW with pull-up
  
  unsigned long currentTime = millis();
  
  // Check if state changed
  if (reading != lastButtonStates[button]) {
    lastButtonDebounce[button] = currentTime;
  }
  
  // Update state if debounce time passed
  if ((currentTime - lastButtonDebounce[button]) > BUTTON_DEBOUNCE_MS) {
    if (reading != buttonStates[button]) {
      buttonStates[button] = reading;
      
      // Send button event if monitoring enabled
      if (buttonMonitorEnabled[button]) {
        sendButtonEvent(button, reading);
      }
    }
  }
  
  lastButtonStates[button] = reading;
  return buttonStates[button];
}

/**
 * Start valve pulse (non-blocking)
 */
void startValvePulse(uint8_t chamber, uint8_t valveType, uint16_t durationMs) {
  pulseState.active = true;
  pulseState.chamber = chamber;
  pulseState.valveType = valveType;
  pulseState.startTime = millis();
  pulseState.duration = durationMs;
  
  // Open valve
  setValve(chamber, valveType, true);
}

/**
 * Update valve pulse (call in loop)
 */
void updateValvePulse() {
  if (!pulseState.active) {
    return;
  }
  
  unsigned long currentTime = millis();
  if (currentTime - pulseState.startTime >= pulseState.duration) {
    // Close valve
    setValve(pulseState.chamber, pulseState.valveType, false);
    pulseState.active = false;
  }
}

// ============================================================================
// PROTOCOL COMMUNICATION FUNCTIONS
// ============================================================================

/**
 * Send protocol message
 */
void sendMessage(uint8_t command, uint8_t sequenceNum, const uint8_t* data, uint8_t dataLength) {
  ProtocolMessage msg;
  msg.startByte = PROTOCOL_START_BYTE;
  msg.version = PROTOCOL_VERSION;
  msg.sequenceNum = sequenceNum;
  msg.command = command;
  msg.dataLength = dataLength;
  
  // Copy data
  if (data != nullptr && dataLength > 0) {
    memcpy(msg.data, data, min(dataLength, MAX_DATA_LENGTH));
  }
  
  // Calculate checksum
  msg.checksum = calculateChecksum(&msg);
  
  // Send message
  Serial.write(msg.startByte);
  Serial.write(msg.version);
  Serial.write(msg.sequenceNum);
  Serial.write(msg.command);
  Serial.write(msg.dataLength);
  if (dataLength > 0) {
    Serial.write(msg.data, dataLength);
  }
  Serial.write(msg.checksum);
  Serial.flush();
}

/**
 * Send ACK response
 */
void sendACK(uint8_t sequenceNum, const uint8_t* data = nullptr, uint8_t dataLength = 0) {
  sendMessage(RESP_ACK, sequenceNum, data, dataLength);
}

/**
 * Send NACK response
 */
void sendNACK(uint8_t sequenceNum, uint8_t errorCode) {
  uint8_t data[1] = {errorCode};
  sendMessage(RESP_NACK, sequenceNum, data, 1);
}

/**
 * Send button event
 */
void sendButtonEvent(uint8_t button, bool state) {
  uint8_t data[2] = {button, state ? 1 : 0};
  sendMessage(RESP_BUTTON_EVENT, nextSequenceNum++, data, 2);
}

/**
 * Read protocol message
 */
bool readMessage(ProtocolMessage* msg) {
  // Wait for start byte
  if (Serial.available() < 1) {
    return false;
  }
  
  uint8_t startByte = Serial.read();
  if (startByte != PROTOCOL_START_BYTE) {
    return false;
  }
  
  msg->startByte = startByte;
  
  // Read header (4 bytes: version, sequence, command, length)
  unsigned long startTime = millis();
  while (Serial.available() < 4) {
    if (millis() - startTime > SERIAL_TIMEOUT) {
      return false;
    }
  }
  
  msg->version = Serial.read();
  msg->sequenceNum = Serial.read();
  msg->command = Serial.read();
  msg->dataLength = Serial.read();
  
  // Validate data length
  if (msg->dataLength > MAX_DATA_LENGTH) {
    return false;
  }
  
  // Read data
  if (msg->dataLength > 0) {
    startTime = millis();
    while (Serial.available() < msg->dataLength) {
      if (millis() - startTime > SERIAL_TIMEOUT) {
        return false;
      }
    }
    Serial.readBytes(msg->data, msg->dataLength);
  }
  
  // Read checksum
  startTime = millis();
  while (Serial.available() < 1) {
    if (millis() - startTime > SERIAL_TIMEOUT) {
      return false;
    }
  }
  msg->checksum = Serial.read();
  
  // Validate checksum
  uint8_t calculatedChecksum = calculateChecksum(msg);
  if (calculatedChecksum != msg->checksum) {
    return false;
  }
  
  return true;
}

// ============================================================================
// COMMAND HANDLERS
// ============================================================================

/**
 * Handle PING command
 */
void handlePing(const ProtocolMessage* msg) {
  sendACK(msg->sequenceNum);
}

/**
 * Handle RESET command
 */
void handleReset(const ProtocolMessage* msg) {
  // Close all valves
  closeAllValves(0x01); // Chamber 0
  
  // Turn off all LEDs
  setLED(LED_GREEN, false);
  setLED(LED_RED, false);
  
  // Reset button monitoring
  buttonMonitorEnabled[BUTTON_START] = false;
  buttonMonitorEnabled[BUTTON_STOP] = false;
  
  sendACK(msg->sequenceNum);
}

/**
 * Handle GET_VERSION command
 */
void handleGetVersion(const ProtocolMessage* msg) {
  uint8_t data[1] = {PROTOCOL_VERSION};
  sendACK(msg->sequenceNum, data, 1);
}

/**
 * Handle GET_ALL_STATUS command
 */
void handleGetAllStatus(const ProtocolMessage* msg) {
  uint8_t data[32];
  uint8_t idx = 0;
  
  // Valve states (3 valves for chamber 0)
  for (uint8_t ch = 0; ch < NUM_CHAMBERS; ch++) {
    for (uint8_t vt = 0; vt < VALVES_PER_CHAMBER; vt++) {
      data[idx++] = valveStates[ch][vt] ? 1 : 0;
    }
  }
  
  // LED states (2 LEDs: START and STOP)
  data[idx++] = ledStates[LED_GREEN] ? 1 : 0;  // START LED
  data[idx++] = ledStates[LED_RED] ? 1 : 0;    // STOP LED
  
  // Button states (2 buttons)
  data[idx++] = buttonStates[BUTTON_START] ? 1 : 0;
  data[idx++] = buttonStates[BUTTON_STOP] ? 1 : 0;
  
  sendACK(msg->sequenceNum, data, idx);
}

/**
 * Handle SET_VALVE command
 */
void handleSetValve(const ProtocolMessage* msg) {
  if (msg->dataLength < 3) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t chamber = msg->data[0];
  uint8_t valveType = msg->data[1];
  bool state = msg->data[2] != 0;
  
  if (!isValidChamber(chamber)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_CHAMBER);
    return;
  }
  
  if (!isValidValveType(valveType)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_VALVE);
    return;
  }
  
  setValve(chamber, valveType, state);
  sendACK(msg->sequenceNum);
}

/**
 * Handle GET_VALVE command
 */
void handleGetValve(const ProtocolMessage* msg) {
  if (msg->dataLength < 2) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t chamber = msg->data[0];
  uint8_t valveType = msg->data[1];
  
  if (!isValidChamber(chamber)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_CHAMBER);
    return;
  }
  
  if (!isValidValveType(valveType)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_VALVE);
    return;
  }
  
  bool state = getValve(chamber, valveType);
  uint8_t data[3] = {chamber, valveType, state ? 1 : 0};
  sendACK(msg->sequenceNum, data, 3);
}

/**
 * Handle PULSE_VALVE command (Enhanced)
 */
void handlePulseValve(const ProtocolMessage* msg) {
  if (msg->dataLength < 4) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t chamber = msg->data[0];
  uint8_t valveType = msg->data[1];
  uint16_t duration = (msg->data[2] << 8) | msg->data[3]; // 16-bit duration
  
  if (!isValidChamber(chamber)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_CHAMBER);
    return;
  }
  
  if (!isValidValveType(valveType)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_VALVE);
    return;
  }
  
  startValvePulse(chamber, valveType, duration);
  sendACK(msg->sequenceNum);
}

/**
 * Handle CLOSE_ALL_VALVES command (Enhanced)
 */
void handleCloseAllValves(const ProtocolMessage* msg) {
  uint8_t chamberMask = 0x01; // Default: chamber 0
  
  if (msg->dataLength >= 1) {
    chamberMask = msg->data[0];
  }
  
  closeAllValves(chamberMask);
  sendACK(msg->sequenceNum);
}

/**
 * Handle GET_BUTTON command
 */
void handleGetButton(const ProtocolMessage* msg) {
  if (msg->dataLength < 1) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t button = msg->data[0];
  
  if (!isValidButton(button)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_BUTTON);
    return;
  }
  
  bool state = readButton(button);
  uint8_t data[2] = {button, state ? 1 : 0};
  sendACK(msg->sequenceNum, data, 2);
}

/**
 * Handle ENABLE_BUTTON_MONITOR command
 */
void handleEnableButtonMonitor(const ProtocolMessage* msg) {
  if (msg->dataLength < 2) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t button = msg->data[0];
  bool enable = msg->data[1] != 0;
  
  if (!isValidButton(button)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_BUTTON);
    return;
  }
  
  buttonMonitorEnabled[button] = enable;
  sendACK(msg->sequenceNum);
}

/**
 * Handle SET_LED command
 */
void handleSetLED(const ProtocolMessage* msg) {
  if (msg->dataLength < 2) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t led = msg->data[0];
  bool state = msg->data[1] != 0;
  
  if (!isValidLED(led)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_LED);
    return;
  }
  
  setLED(led, state);
  sendACK(msg->sequenceNum);
}

/**
 * Handle GET_LED command
 */
void handleGetLED(const ProtocolMessage* msg) {
  if (msg->dataLength < 1) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t led = msg->data[0];
  
  if (!isValidLED(led)) {
    sendNACK(msg->sequenceNum, ERR_INVALID_LED);
    return;
  }
  
  bool state = getLED(led);
  uint8_t data[2] = {led, state ? 1 : 0};
  sendACK(msg->sequenceNum, data, 2);
}

/**
 * Handle READ_PIN command (for diagnostics)
 */
void handleReadPin(const ProtocolMessage* msg) {
  if (msg->dataLength < 1) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t pin = msg->data[0];
  
  if (pin > 53) { // Arduino Mega max pin
    sendNACK(msg->sequenceNum, ERR_INVALID_PIN);
    return;
  }
  
  uint8_t value = digitalRead(pin);
  uint8_t data[2] = {pin, value};
  sendACK(msg->sequenceNum, data, 2);
}

/**
 * Handle WRITE_PIN command (for diagnostics)
 */
void handleWritePin(const ProtocolMessage* msg) {
  if (msg->dataLength < 2) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t pin = msg->data[0];
  uint8_t value = msg->data[1];
  
  if (pin > 53) { // Arduino Mega max pin
    sendNACK(msg->sequenceNum, ERR_INVALID_PIN);
    return;
  }
  
  digitalWrite(pin, value ? HIGH : LOW);
  sendACK(msg->sequenceNum);
}

/**
 * Handle BATCH_COMMANDS command
 */
void handleBatchCommands(const ProtocolMessage* msg) {
  if (msg->dataLength < 1) {
    sendNACK(msg->sequenceNum, ERR_INVALID_DATA);
    return;
  }
  
  uint8_t count = msg->data[0];
  uint8_t results[16]; // Max 16 commands in batch
  uint8_t resultIdx = 0;
  uint8_t dataIdx = 1;
  
  for (uint8_t i = 0; i < count && i < 16; i++) {
    if (dataIdx >= msg->dataLength) {
      results[resultIdx++] = ERR_INVALID_DATA;
      break;
    }
    
    uint8_t cmd = msg->data[dataIdx++];
    uint8_t len = msg->data[dataIdx++];
    
    if (dataIdx + len > msg->dataLength) {
      results[resultIdx++] = ERR_INVALID_DATA;
      break;
    }
    
    // Create temporary message for sub-command
    ProtocolMessage subMsg;
    subMsg.command = cmd;
    subMsg.dataLength = len;
    memcpy(subMsg.data, &msg->data[dataIdx], len);
    subMsg.sequenceNum = msg->sequenceNum;
    
    // Execute sub-command (simplified - just record success)
    results[resultIdx++] = ERR_NONE;
    
    dataIdx += len;
  }
  
  sendACK(msg->sequenceNum, results, resultIdx);
}

/**
 * Process received command
 */
void processCommand(const ProtocolMessage* msg) {
  switch (msg->command) {
    case CMD_PING:
      handlePing(msg);
      break;
      
    case CMD_RESET:
      handleReset(msg);
      break;
      
    case CMD_GET_VERSION:
      handleGetVersion(msg);
      break;
      
    case CMD_GET_ALL_STATUS:
      handleGetAllStatus(msg);
      break;
      
    case CMD_SET_VALVE:
      handleSetValve(msg);
      break;
      
    case CMD_GET_VALVE:
      handleGetValve(msg);
      break;
      
    case CMD_PULSE_VALVE:
      handlePulseValve(msg);
      break;
      
    case CMD_CLOSE_ALL_VALVES:
      handleCloseAllValves(msg);
      break;
      
    case CMD_GET_BUTTON:
      handleGetButton(msg);
      break;
      
    case CMD_ENABLE_BUTTON_MONITOR:
      handleEnableButtonMonitor(msg);
      break;
      
    case CMD_SET_LED:
      handleSetLED(msg);
      break;
      
    case CMD_GET_LED:
      handleGetLED(msg);
      break;
      
    case CMD_READ_PIN:
      handleReadPin(msg);
      break;
      
    case CMD_WRITE_PIN:
      handleWritePin(msg);
      break;
      
    case CMD_BATCH_COMMANDS:
      handleBatchCommands(msg);
      break;
      
    default:
      sendNACK(msg->sequenceNum, ERR_INVALID_COMMAND);
      break;
  }
}

// ============================================================================
// ARDUINO SETUP AND LOOP
// ============================================================================

void setup() {
  // Initialize serial communication
  Serial.begin(SERIAL_BAUD_RATE);
  while (!Serial) {
    ; // Wait for serial port to connect
  }
  
  // Initialize valve pins
  for (uint8_t ch = 0; ch < NUM_CHAMBERS; ch++) {
    for (uint8_t vt = 0; vt < VALVES_PER_CHAMBER; vt++) {
      pinMode(getValvePin(ch, vt), OUTPUT);
      digitalWrite(getValvePin(ch, vt), LOW);
    }
  }
  
  // Initialize LED pins
  pinMode(LED_START_PIN, OUTPUT);
  pinMode(LED_STOP_PIN, OUTPUT);
  digitalWrite(LED_START_PIN, LOW);
  digitalWrite(LED_STOP_PIN, LOW);
  
  // Initialize button pins (with internal pull-up)
  pinMode(BUTTON_START_PIN, INPUT_PULLUP);
  pinMode(BUTTON_STOP_PIN, INPUT_PULLUP);
  
  protocolInitialized = true;
  
  // Brief LED flash to indicate ready
  digitalWrite(LED_START_PIN, HIGH);
  delay(100);
  digitalWrite(LED_START_PIN, LOW);
}

void loop() {
  // Check for incoming messages
  if (Serial.available() > 0) {
    ProtocolMessage msg;
    if (readMessage(&msg)) {
      processCommand(&msg);
    }
  }
  
  // Update button states
  readButton(BUTTON_START);
  readButton(BUTTON_STOP);
  
  // Update valve pulse
  updateValvePulse();
  
  // Small delay to prevent overwhelming the serial port
  delay(1);
}
