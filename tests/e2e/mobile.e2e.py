import os, sys, json, time, subprocess, urllib.request
from playwright.sync_api import sync_playwright

PORT = 3099
URL = f"http://127.0.0.1:{PORT}"
ARTIFACT_SCRATCH = os.environ.get(
    "SCREENSHOT_DIR",
    "/Users/dima/.gemini/antigravity/brain/5ea36cbe-773d-4cb5-84e6-437ef47758a2/scratch",
)
os.makedirs(ARTIFACT_SCRATCH, exist_ok=True)

env = os.environ.copy()
env["PORT"] = str(PORT)
env["HOST"] = "127.0.0.1"
env["SQLITE_PATH"] = "/tmp/tg_e2e.sqlite"
if os.path.exists("/tmp/tg_e2e.sqlite"):
    os.remove("/tmp/tg_e2e.sqlite")

# Read key ONLY to assert it NEVER leaks to client
secret_key = ""
if os.path.exists(".env"):
    for line in open(".env"):
        if line.startswith("GEMINI_API_KEY="):
            secret_key = line.split("=", 1)[1].strip()

proc = subprocess.Popen(["node", "src/server.js"], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    for _ in range(30):
        try:
            with urllib.request.urlopen(f"{URL}/health", timeout=1) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.25)
    else:
        raise RuntimeError("Server failed to start on port " + str(PORT))

    # 1. Confirm API config never leaks secret key
    cfg_raw = urllib.request.urlopen(f"{URL}/api/config", timeout=5).read().decode("utf-8")
    if secret_key:
        assert secret_key[:12] not in cfg_raw, "SECURITY LEAK: GEMINI_API_KEY found in /api/config!"
    assert "geminiApiKey" not in cfg_raw, "SECURITY LEAK: geminiApiKey field exposed in /api/config!"

    console_errors = []
    page_errors = []
    bad_responses = []

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page = context.new_page()

        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.on("response", lambda r: bad_responses.append(f"{r.status} {r.url}") if r.status >= 400 and "/api/scan" not in r.url else None)

        page.goto(URL, wait_until="networkidle")
        page.wait_for_selector("#presetRow .preset-chip")

        # Verify no horizontal overflow on 390px mobile viewport
        overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
        assert not overflow, "Horizontal overflow detected on mobile viewport!"

        # Check DOM/JS/storage for secret leakage
        dom_html = page.content()
        storage_dump = page.evaluate("JSON.stringify({ls: localStorage, ss: sessionStorage})")
        if secret_key:
            assert secret_key[:12] not in dom_html, "SECURITY LEAK in DOM!"
            assert secret_key[:12] not in storage_dump, "SECURITY LEAK in WebStorage!"

        page.screenshot(path=os.path.join(ARTIFACT_SCRATCH, "e2e_01_guide_ru.png"))

        # Test RU -> EN -> RU switch
        page.click("#langToggle")
        assert page.text_content("#scanBtn").strip().endswith("What is in front of me?")
        page.click("#langToggle")
        assert page.text_content("#scanBtn").strip().endswith("Что передо мной?")

        # Test Live mode toggle
        page.click("#modeLiveBtn")
        page.wait_for_selector("#liveToggleBtn:visible")
        page.wait_for_timeout(250)
        assert not page.is_visible("#scanBtn"), "Scan button should be hidden in Live mode"
        assert not page.is_visible("#coordsDrawer"), "Coords drawer should be hidden by default"
        page.screenshot(path=os.path.join(ARTIFACT_SCRATCH, "e2e_02_live_mode.png"))
        page.click("#modeScanBtn")
        page.wait_for_timeout(250)

        # Test real Moscow preset scan (use browser TTS to keep test fast & resilient)
        page.select_option("#ttsSelect", "browser")
        page.click("#scanBtn")
        page.wait_for_selector("#storyCard:not([hidden])", timeout=35000)
        story_title = page.text_content("#storyTitle").strip()
        story_text = page.text_content("#storyText").strip()
        story_cost = page.text_content("#storyCost").strip()
        print(f"E2E SCAN OK -> title='{story_title}' cost='{story_cost}' len={len(story_text)}")
        assert len(story_text) > 20, "Story text too short"
        page.screenshot(path=os.path.join(ARTIFACT_SCRATCH, "e2e_03_scan_result.png"))

        # Test Economics tab + calculator slider recalculation
        page.click('.nav-btn[data-tab="tabEconomics"]')
        page.wait_for_selector("#econTableBody tr")
        rows_count = page.locator("#econTableBody tr").count()
        assert rows_count == 5, f"Expected 5 architectures, got {rows_count}"

        page.click('.fee-btn[data-fee="3"]')
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(ARTIFACT_SCRATCH, "e2e_04_economics.png"))

        # Verify zero console/page/network errors
        print("Console errors:", console_errors)
        print("Page errors:", page_errors)
        print("Bad responses:", bad_responses)
        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        assert len(page_errors) == 0, f"Page errors: {page_errors}"
        assert len(bad_responses) == 0, f"Bad HTTP responses: {bad_responses}"

        browser.close()
    print("E2E_ALL_PASSED")
finally:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except Exception:
        proc.kill()
    if os.path.exists("/tmp/tg_e2e.sqlite"):
        os.remove("/tmp/tg_e2e.sqlite")
