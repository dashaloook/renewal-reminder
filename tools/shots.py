#!/usr/bin/env python3
"""Screenshots of the key screens, desktop (1280) and phone (390), in Ukrainian — one command for visual checks.

    python3 tools/shots.py                      # against the local dev server (python3 dev_server.py)
    python3 tools/shots.py https://renewduck.vercel.app
Saves PNGs to shots/ (not committed). Uses the demo, so no account is touched.
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173").rstrip("/")
OUT = pathlib.Path(__file__).resolve().parent.parent / "shots"
SCREENS = [("dashboard", "#/dashboard", None), ("calendar", "#/reminders", 0), ("list", "#/reminders", 1),
           ("all", "#/reminders", 2), ("new", "#/new", None)]


def main():
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for label, w, h in (("desktop", 1280, 900), ("phone", 390, 844)):
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.add_init_script("try{localStorage.setItem('rr-lang','uk')}catch(e){}")
            page.goto(BASE + "/")
            page.wait_for_timeout(1200)
            page.screenshot(path=str(OUT / f"{label}-login.png"))
            page.get_by_role("button", name="Спробувати демо без реєстрації").click()
            page.get_by_role("button", name="Пропустити").click()
            for name, hash_, view in SCREENS:
                page.evaluate(f"location.hash='{hash_}'")
                page.wait_for_timeout(700)
                if view is not None:
                    page.locator(".view-seg button").nth(view).click()
                    page.wait_for_timeout(500)
                page.screenshot(path=str(OUT / f"{label}-{name}.png"), full_page=True)
            print(f"{label}: {len(SCREENS) + 1} screenshots" + (f", JS errors: {errors}" if errors else ""))
            page.close()
        browser.close()
    print(f"saved to {OUT}")


if __name__ == "__main__":
    main()
