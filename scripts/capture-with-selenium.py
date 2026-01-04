#!/usr/bin/env python3
"""
Script to capture screenshots after logging in as admin using Selenium
"""

import time
import sys
import os
from pathlib import Path

# Try to import selenium
try:
    from selenium import webdriver
    from selenium.webdriver.common.by import By
    from selenium.webdriver.common.keys import Keys
    from selenium.webdriver.support.ui import WebDriverWait
    from selenium.webdriver.support import expected_conditions as EC
    from selenium.webdriver.chrome.options import Options
    from selenium.webdriver.chrome.service import Service
except ImportError:
    print("Selenium not installed. Installing...")
    os.system("pip3 install selenium --quiet")
    from selenium import webdriver
    from selenium.webdriver.common.by import By
    from selenium.webdriver.common.keys import Keys
    from selenium.webdriver.support.ui import WebDriverWait
    from selenium.webdriver.support import expected_conditions as EC
    from selenium.webdriver.chrome.options import Options
    from selenium.webdriver.chrome.service import Service

BASE_URL = "http://localhost:5174"
OUTPUT_DIR = Path("/home/bot/Air_Leakage_Test/screenshots")
ADMIN_USER = "admin"
ADMIN_PASS = "1234"

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

def setup_driver():
    """Setup Chrome driver with headless options"""
    chrome_options = Options()
    chrome_options.add_argument("--headless")
    chrome_options.add_argument("--no-sandbox")
    chrome_options.add_argument("--disable-dev-shm-usage")
    chrome_options.add_argument("--disable-gpu")
    chrome_options.add_argument("--window-size=1920,1080")
    chrome_options.add_argument("--disable-blink-features=AutomationControlled")
    
    try:
        driver = webdriver.Chrome(options=chrome_options)
        return driver
    except Exception as e:
        print(f"Error setting up Chrome driver: {e}")
        print("Trying with chromium-browser...")
        chrome_options.binary_location = "/usr/bin/chromium-browser"
        try:
            driver = webdriver.Chrome(options=chrome_options)
            return driver
        except Exception as e2:
            print(f"Error: {e2}")
            sys.exit(1)

def login(driver):
    """Login as admin"""
    print("Logging in as admin...")
    driver.get(f"{BASE_URL}/#/login")
    time.sleep(2)
    
    try:
        # Find username input
        username_input = WebDriverWait(driver, 10).until(
            EC.presence_of_element_located((By.ID, "username"))
        )
        username_input.clear()
        username_input.send_keys(ADMIN_USER)
        time.sleep(0.5)
        
        # Find password input
        password_input = driver.find_element(By.ID, "password")
        password_input.clear()
        password_input.send_keys(ADMIN_PASS)
        time.sleep(0.5)
        
        # Find and click login button
        login_button = driver.find_element(By.CSS_SELECTOR, "button[type='submit']")
        if not login_button:
            # Try to find by text
            buttons = driver.find_elements(By.TAG_NAME, "button")
            for btn in buttons:
                if "login" in btn.text.lower() or "sign in" in btn.text.lower():
                    login_button = btn
                    break
        
        if login_button:
            login_button.click()
            print("Login button clicked, waiting for navigation...")
            time.sleep(5)  # Wait for login to complete
            return True
        else:
            print("Login button not found")
            return False
    except Exception as e:
        print(f"Login error: {e}")
        # Maybe already logged in?
        return True

def capture_page(driver, route, filename, settings_section=None):
    """Capture a page screenshot"""
    print(f"Capturing {route} -> {filename}.png")
    
    try:
        driver.get(f"{BASE_URL}{route}")
        time.sleep(3)
        
        # For settings sections, set localStorage and wait
        if settings_section:
            driver.execute_script(f"localStorage.setItem('settings_active_section', '{settings_section}');")
            driver.refresh()
            time.sleep(3)
        
        # Take screenshot
        screenshot_path = OUTPUT_DIR / f"{filename}.png"
        driver.save_screenshot(str(screenshot_path))
        
        if screenshot_path.exists() and screenshot_path.stat().st_size > 0:
            print(f"✓ Saved: {filename}.png")
            return True
        else:
            print(f"✗ Failed: {filename}.png")
            return False
    except Exception as e:
        print(f"✗ Error capturing {filename}.png: {e}")
        return False

def main():
    """Main function"""
    print("=== Capturing all pages with admin authentication ===\n")
    
    driver = setup_driver()
    success_count = 0
    
    try:
        # Login first
        if not login(driver):
            print("Failed to login, but continuing...")
        
        # Main navigation pages
        print("\n=== Main Navigation Pages ===")
        pages = [
            ("/#/login", "login"),
            ("/#/", "main"),
            ("/#/references", "reference"),
            ("/#/calibration", "calibration"),
            ("/#/settings", "settings"),
            ("/#/error-history", "error-history"),
        ]
        
        for route, filename in pages:
            if capture_page(driver, route, filename):
                success_count += 1
            time.sleep(2)
        
        # Settings sub-tabs
        print("\n=== Settings Sub-tabs ===")
        settings_sections = [
            ("general", "settings-general"),
            ("chambers", "settings-chambers"),
            ("users", "settings-users"),
            ("diagnostics", "settings-diagnostics"),
            ("history", "settings-history"),
            ("export", "settings-export"),
            ("labels", "settings-labels"),
        ]
        
        for section_id, filename in settings_sections:
            if capture_page(driver, "/#/settings", filename, section_id):
                success_count += 1
            time.sleep(2)
        
        print(f"\n=== Capture complete: {success_count}/{len(pages) + len(settings_sections)} successful ===")
        print(f"Screenshots saved to: {OUTPUT_DIR}")
        
    finally:
        driver.quit()

if __name__ == "__main__":
    main()

