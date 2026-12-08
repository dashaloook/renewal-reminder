"""Main user flows in a real browser (demo account, nothing is sent anywhere).

Run:  pip install -r tests/e2e/requirements.txt && playwright install chromium
      python -m pytest tests/e2e -v
"""
import datetime as dt
import re

import pytest

from playwright.sync_api import Page, expect


def iso(days):
    return (dt.date.today() + dt.timedelta(days=days)).isoformat()


def start_demo(page: Page, base_url):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    expect(page.get_by_role("heading", name="No more surprise charges.")).to_be_visible()
    page.get_by_role("button", name="Skip").click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))


def pick_date(page: Page, field_id, day_iso):
    page.locator(f"#{field_id}").click()
    cell = page.locator(f'[data-d="{day_iso}"]')
    for _ in range(14):  # the date may be in a later month
        if cell.count() and cell.first.is_visible():
            break
        page.get_by_role("button", name="Next month").click()
    cell.first.click()


def open_more(page: Page):
    """The link and note sit under "More details" (closed until opened)."""
    more = page.locator("details.more")
    if not more.evaluate("d => d.open"):
        more.locator("summary").click()


def add_reminder(page: Page, name, amount="12.50", days=20, note="", currency=None):
    page.goto(page.url.split("#")[0] + "#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-name").fill(name)
    if currency:
        page.get_by_label("Currency").select_option(currency)
    page.locator("#f-amount").fill(amount)
    pick_date(page, "f-date", iso(days))
    if note:
        open_more(page)
        page.locator("#f-note").fill(note)
    page.get_by_role("button", name="Save reminder").click()
    dialog = page.get_by_role("dialog", name=re.compile("Added"))
    expect(dialog).to_be_visible()
    return dialog


def row(page: Page, name):
    return page.locator(".rrow", has_text=name)


def find(page: Page, name):
    """Switch to the list view (the calendar shows one month) and search."""
    page.goto(page.url.split("#")[0] + "#/reminders")
    search = page.get_by_placeholder(re.compile("Search", re.I)).first
    search.fill("")                                   # a search left open from before covers the view switcher
    page.keyboard.press("Escape")
    page.locator("h1").first.click()
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="List").click()
    search.fill(name)
    return row(page, name)


def open_details(page: Page, name):
    find(page, name).first.click()
    drawer = page.get_by_role("dialog", name=name)
    expect(drawer).to_be_visible()
    return drawer


# ---------------------------------------------------------------- tests

def test_login_screen_offers_google_and_demo(page: Page, base_url, errors):
    page.goto(base_url + "/")
    expect(page.get_by_role("heading", name="Log in")).to_be_visible()
    expect(page.get_by_role("button", name="Continue with Google")).to_be_visible()
    expect(page.get_by_role("button", name="Try the demo without signing up")).to_be_visible()


def test_onboarding_adds_picked_services(page: Page, base_url, errors):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    expect(page.get_by_role("heading", name="No more surprise charges.")).to_be_visible()
    page.get_by_role("button", name="Let’s find yours").click()
    expect(page.get_by_role("heading", name="What do you pay for?")).to_be_visible()
    expect(page.get_by_role("button", name="Add 1 reminder")).to_be_visible()     # only the first service is preselected
    expect(page.locator(".onb3-svc.on")).to_have_count(1)
    expect(page.locator(".onb3-svc.on")).to_contain_text("Netflix")
    page.get_by_role("button", name=re.compile("^Telegram Premium")).click()  # add Telegram Premium
    page.get_by_role("radiogroup", name="Telegram Premium plan").get_by_role("radio", name=re.compile("Yearly")).click()
    page.get_by_role("button", name=re.compile("^Claude")).click()              # add Claude
    page.get_by_role("radiogroup", name="Claude plan").get_by_role("radio", name=re.compile("Max 5")).click()
    page.get_by_role("button", name="Add 3 reminders").click()
    expect(page.get_by_role("heading", name="You’re covered 🎉")).to_be_visible()
    for text in ("Netflix", "Telegram Premium", "Yearly", "Claude", "Max 5"):
        expect(page.locator(".onb3-sum")).to_contain_text(text)
    page.get_by_role("button", name="Go to my dashboard").click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))
    page.goto(base_url + "/#/reminders")
    expect(find(page, "Telegram Premium")).to_contain_text("$35.99")      # dollars by default
    expect(find(page, "Claude")).to_contain_text("$100.00")
    expect(find(page, "Claude")).to_contain_text("Max 5×")                # the chosen plan is shown


def test_claude_is_listed_right_after_chatgpt(page: Page, base_url, errors):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    page.get_by_role("button", name="Let’s find yours").click()
    names = page.locator(".onb3-svc-head b").all_inner_texts()
    assert names.index("Claude") == names.index("ChatGPT") + 1, names


def test_add_reminder_shows_in_list_with_note(page: Page, base_url, errors):
    start_demo(page, base_url)
    dialog = add_reminder(page, "QA Streaming", note="Shared with Sam")
    expect(dialog).to_contain_text("QA Streaming")
    expect(dialog).to_contain_text("Shared with Sam")
    dialog.get_by_role("button", name="Go to my list").click()
    expect(row(page, "QA Streaming")).to_be_visible()
    expect(row(page, "QA Streaming")).to_contain_text("Shared with Sam")


def test_form_explains_missing_fields(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-amount").fill("abc")
    page.get_by_role("button", name="Save reminder").click()
    expect(page.get_by_text(re.compile("Add a name so you know what this is"))).to_be_visible()
    expect(page.get_by_text(re.compile("Add the next charge or expiry date"))).to_be_visible()
    expect(page.get_by_text("Use numbers only, like 9.99.").first).to_be_visible()
    expect(page).to_have_url(re.compile(r"#/new$"))  # nothing saved


def test_keep_it_then_undo(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Keep", days=5).get_by_role("button", name="Go to my list").click()   # inside the 7-day reminder window
    drawer = open_details(page, "QA Keep")
    drawer.get_by_role("button", name="Keep it").click()
    expect(page.get_by_role("button", name="Undo")).to_be_visible()
    page.get_by_role("button", name="Undo").click()
    drawer = page.get_by_role("dialog", name="QA Keep")  # undo reopens the details it came from
    expect(drawer).to_be_visible()
    expect(drawer.get_by_role("button", name="Keep it")).to_be_visible()


def test_decide_later_moves_to_unfinished(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Later", days=5).get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Later")
    drawer.get_by_role("button", name="Decide later").click()
    later = page.get_by_role("dialog", name="Decide later")
    later.locator('[role="radiogroup"] .chip').first.click()
    later.get_by_role("button", name="Save and remind me").click()
    expect(later).to_be_hidden()
    expect(find(page, "QA Later")).to_contain_text(re.compile("Postponed|Unfinished|Decide", re.I))
    page.get_by_placeholder(re.compile("Search", re.I)).first.fill("")
    page.locator(".badge-btn").first.click()  # "N need a decision" opens the Unfinished tab
    expect(page.locator(".rrow", has_text="QA Later")).to_be_visible()


def test_edit_reminder(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Edit").get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Edit")
    drawer.get_by_role("button", name="Edit").click()
    expect(page.get_by_role("heading", name="Edit QA Edit")).to_be_visible()
    page.locator("#f-name").fill("QA Edited")
    page.get_by_role("button", name="Save changes").click()
    expect(find(page, "QA Edited")).to_have_count(1)
    expect(find(page, "QA Edit")).to_have_count(1)  # only the renamed one; the old name is gone


def test_delete_asks_first_and_can_be_undone(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Delete").get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Delete")
    drawer.get_by_role("button", name="Delete").click()
    confirm = page.get_by_role("alertdialog")
    expect(confirm).to_contain_text("Delete the QA Delete reminder?")
    confirm.get_by_role("button", name="Delete reminder").click()
    expect(row(page, "QA Delete")).to_have_count(0)
    page.get_by_role("button", name="Undo").click()
    expect(page.get_by_role("dialog", name="QA Delete")).to_be_visible()  # restored, details reopened
    page.get_by_role("button", name="Close details").click()
    expect(find(page, "QA Delete")).to_have_count(1)


def test_reminders_survive_reload(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Reload").get_by_role("button", name="Go to my list").click()
    page.reload()
    expect(find(page, "QA Reload")).to_be_visible()


def test_search_finds_reminder(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Search Unique").get_by_role("button", name="Go to my list").click()
    expect(find(page, "QA Search Unique")).to_be_visible()
    expect(page.locator(".rrow")).to_have_count(1)


def test_phone_width_has_no_sideways_scroll(page: Page, base_url, errors):
    page.set_viewport_size({"width": 375, "height": 812})
    start_demo(page, base_url)

    def check(where):
        page.wait_for_timeout(300)
        overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert overflow <= 0, f"{where} scrolls sideways by {overflow}px at 375px wide"

    for route in ("dashboard", "reminders", "new"):
        page.goto(base_url + "/#/" + route)
        expect(page.locator(".skel, [aria-busy=true]")).to_have_count(0)
        check("#" + route)
    page.goto(base_url + "/#/reminders")
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="List").click()
    check("list view")
    search = page.locator("#ls").bounding_box()
    assert search["height"] < 60, "search box should not stretch into a tall empty block"


def test_phone_profile_opens_as_bottom_sheet(page: Page, base_url, errors):
    page.set_viewport_size({"width": 390, "height": 844})
    start_demo(page, base_url)
    page.get_by_role("button", name="Profile").click()
    sheet = page.get_by_role("dialog", name="Alex Koval")
    expect(sheet).to_be_visible()
    expect(sheet.get_by_role("button", name="Log out")).to_be_visible()
    page.wait_for_timeout(400)  # slide-up animation
    box = sheet.bounding_box()
    assert abs(box["y"] + box["height"] - 844) <= 1, "sheet should sit on the bottom edge"
    sheet.get_by_role("button", name="Cancel").click()
    expect(sheet).to_be_hidden()


def test_note_warns_when_pasted_text_lost_its_letters(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    open_more(page)
    page.locator("#f-note").fill("Обов'язково перевірити ціну")
    expect(page.get_by_text(re.compile("came through as"))).to_have_count(0)
    page.locator("#f-note").fill("???'?????? ????????")
    expect(page.get_by_text(re.compile("came through as"))).to_be_visible()


def test_next_years_dates_show_the_year(page: Page, base_url, errors):
    start_demo(page, base_url)
    days = (dt.date(dt.date.today().year + 1, 1, 15) - dt.date.today()).days  # mid-January next year
    add_reminder(page, "QA Next Year", days=days).get_by_role("button", name="Go to my list").click()
    expect(open_details(page, "QA Next Year")).to_contain_text(f"15 January {dt.date.today().year + 1}")


def test_note_grows_and_clear_button_empties_it(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    open_more(page)
    note = page.locator("#f-note")
    expect(page.get_by_role("button", name="Clear note")).to_have_count(0)
    empty_h = note.bounding_box()["height"]
    note.fill("Довга нотатка, яка займає кілька рядків. " * 12)
    assert note.bounding_box()["height"] > empty_h * 2, "note should grow with its text"
    assert note.evaluate("e => e.scrollHeight - e.clientHeight") <= 0, "no scrolling inside the note"
    page.get_by_role("button", name="Clear note").click()
    expect(note).to_have_value("")
    expect(note).to_be_focused()


def test_phone_sheet_log_out_works(page: Page, base_url, errors):
    page.set_viewport_size({"width": 390, "height": 844})
    start_demo(page, base_url)
    page.get_by_role("button", name="Profile").click()
    page.get_by_role("dialog", name="Alex Koval").get_by_role("button", name="Log out").click()
    expect(page.get_by_role("heading", name="Log in")).to_be_visible()


def test_phone_form_has_fixed_save_bar_and_no_tab_bar(page: Page, base_url, errors):
    page.set_viewport_size({"width": 390, "height": 844})
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    expect(page.locator(".bottom-bar")).to_be_hidden()
    bar = page.locator(".form-bar")
    expect(bar).to_be_visible()
    page.locator("#f-name").fill("QA Bar")
    pick_date(page, "f-date", iso(20))
    expect(bar).to_contain_text("We’ll remind you on")
    bar.get_by_role("button", name="Save reminder").click()
    expect(page.get_by_role("dialog", name=re.compile("Added"))).to_be_visible()


def test_statistics_hide_categories_without_costs(page: Page, base_url, errors):
    start_demo(page, base_url)
    card = page.locator(".card", has=page.get_by_role("heading", name="Spend by category"))
    expect(card).not_to_contain_text("No cost")


def test_onboarding_back_takes_back_added_reminders(page: Page, base_url, errors):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    page.get_by_role("button", name="Let’s find yours").click()
    page.get_by_role("button", name=re.compile("^Claude")).click()
    page.get_by_role("button", name="Add 2 reminders").click()
    expect(page.get_by_role("heading", name="You’re covered 🎉")).to_be_visible()
    page.get_by_role("button", name="Back").click()                      # back to step 2, Claude removed again
    expect(page.get_by_role("heading", name="What do you pay for?")).to_be_visible()
    page.get_by_role("button", name=re.compile("^Claude")).click()       # unselect Claude
    page.get_by_role("button", name="Add 1 reminder").click()
    page.get_by_role("button", name="Back").click()
    page.get_by_role("button", name="Back").click()                      # back to step 1
    expect(page.get_by_role("heading", name="No more surprise charges.")).to_be_visible()
    page.get_by_role("button", name="Let’s find yours").click()
    page.get_by_role("button", name="Add 1 reminder").click()
    page.get_by_role("button", name="Go to my dashboard").click()
    page.goto(base_url + "/#/reminders")
    expect(find(page, "Claude")).to_have_count(0)


def test_famous_services_show_their_logo(page: Page, base_url, errors):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    page.get_by_role("button", name="Let’s find yours").click()
    logos = page.locator(".onb3-svc .brand-logo img")
    expect(logos).to_have_count(16)                                  # every service: own logo, or its site's icon
    page.wait_for_function("[...document.querySelectorAll('.brand-logo img[src^=\"logos/\"]')].every(i => i.complete && i.naturalWidth > 0)")
    expect(page.locator(".onb3-svc", has_text="Megogo").locator(".brand-logo img")).to_have_attribute("src", re.compile("favicons\\?domain=megogo.net"))
    expect(page.locator(".onb3-svc", has_text="Disney+")).to_have_count(0)   # not available in Ukraine
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="List").click()
    expect(page.locator(".rrow", has_text="Netflix").locator(".brand-logo img")).to_have_attribute("src", "logos/netflix.svg")
    expect(page.locator(".rrow", has_text="Gym membership").locator(".topic-logo svg")).to_have_count(1)  # dumbbell icon


def test_mac_paste_with_question_marks_uses_formatted_copy(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    open_more(page)
    value = page.evaluate("""() => { const el = document.getElementById('f-note'); el.focus(); const dt = new DataTransfer();
        dt.setData('text/plain', '?? Rive ???????? Realm: ?????????');
        dt.setData('text/html', '<meta charset="utf-8"><p>Rive запускає Realm: платформу з іграми</p>');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return el.value; }""")
    assert value == "Rive запускає Realm: платформу з іграми", value
    expect(page.get_by_text(re.compile("came through as"))).to_have_count(0)


def test_phone_date_picker_stays_inside_its_card(page: Page, base_url, errors):
    page.set_viewport_size({"width": 375, "height": 812})
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-date").click()
    box = page.evaluate("""() => { const a = document.querySelector('.dp').getBoundingClientRect(), h = document.getElementById('f-date').closest('.card').getBoundingClientRect();
        return { inside: a.left >= h.left - 0.5 && a.right <= h.right + 0.5, w: a.width, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }""")
    assert box["inside"] and box["w"] <= 296 and box["sideways"] <= 0, box


def test_delete_confirmation_has_centred_icon_and_title(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Confirm").get_by_role("button", name="Go to my list").click()
    open_details(page, "QA Confirm").get_by_role("button", name="Delete").click()
    confirm = page.get_by_role("alertdialog")
    expect(confirm.locator(".logo")).to_be_visible()
    expect(confirm.get_by_role("heading")).to_have_css("text-align", "center")


def test_dashboard_charts_open_the_calendar(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.locator(".cb-row", has_text="Insurance").click()
    expect(page.get_by_role("group", name="Active filters")).to_contain_text("Insurance")
    expect(page.locator(".cal-name")).not_to_contain_text("Nothing due")          # opens on its next payment
    page.goto(base_url + "/#/dashboard")
    month = page.locator(".mb-col").nth(3)
    long_name = month.get_attribute("aria-label").split(":")[0]                    # e.g. "February 2027"
    month.click()
    expect(page.locator("#cal-h")).to_have_text(long_name)
    assert page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") <= 0


def test_search_suggests_your_reminders_and_shows_results(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.locator("#ls").click()
    page.locator("#ls").fill("Net")
    sug = page.get_by_role("listbox", name="Suggestions")
    expect(sug.locator(".option").first).to_contain_text("Netflix")             # best match first
    expect(page.locator(".cal")).to_have_count(0)                               # results page instead of the calendar
    expect(page.locator(".search-head")).to_contain_text("results for “Net”")
    sug.locator(".option").first.click()
    expect(page.get_by_role("dialog", name="Netflix")).to_be_visible()
    page.get_by_role("button", name="Close details").click()
    expect(page.get_by_role("listbox", name="Suggestions")).to_have_count(0)
    page.locator("#ls").fill("Megogo")
    expect(page.get_by_role("listbox", name="Suggestions")).to_contain_text("Add Megogo")
    page.locator(".card.empty").get_by_role("button", name="Clear search").click()
    expect(page.locator(".cal")).to_have_count(1)                               # calendar is back


def test_currency_defaults_to_dollars_and_can_switch(page: Page, base_url, errors):
    page.goto(base_url + "/")
    page.get_by_role("button", name="Try the demo without signing up").click()
    page.get_by_role("button", name="Let’s find yours").click()
    cur = page.get_by_role("radiogroup", name="Main currency")
    expect(cur.get_by_role("radio", name="US dollar")).to_have_attribute("aria-checked", "true")
    expect(page.locator(".cur-rate")).to_contain_text("₴40.00")                # today's rate is shown
    expect(page.locator(".onb3-svc.on")).to_contain_text("$17.99")             # Netflix Standard
    cur.get_by_role("radio", name="Hryvnia").click()
    expect(page.locator(".onb3-svc.on")).to_contain_text("₴279.00")            # Netflix has its own Ukrainian price (not 17.99 × 40)
    page.get_by_role("button", name=re.compile("^Megogo")).click()
    page.get_by_role("button", name="Add 2 reminders").click()
    page.get_by_role("button", name="Go to my dashboard").click()
    expect(find(page, "Megogo").first).to_contain_text("₴99.00")               # added in hryvnias
    expect(find(page, "Spotify Family").first).to_contain_text("$17.99")       # entered in dollars, stays in dollars
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    expect(page.get_by_label("Currency")).to_have_value("UAH")                # new reminders start in the main currency


def test_each_reminder_keeps_its_currency_and_totals_convert(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Kyiv gym", amount="800", currency="UAH").get_by_role("button", name="Go to my list").click()
    expect(find(page, "QA Kyiv gym").first).to_contain_text("₴800.00")
    expect(find(page, "QA Kyiv gym").first).to_contain_text("≈ $20.00")                 # also in the main currency (800 / 40)
    expect(find(page, "Spotify Family").first).not_to_contain_text("≈")                  # same currency: no second amount
    expect(find(page, "Spotify Family").first).to_contain_text("$17.99")
    page.goto(base_url + "/#/dashboard")
    month = page.locator(".card", has_text="This month").first
    expect(month).to_contain_text("· at today’s rate")                    # mixed currencies are converted
    page.set_viewport_size({"width": 1280, "height": 900})
    page.locator(".profile-btn").click()
    page.get_by_role("radiogroup", name="Main currency").get_by_role("radio", name="Euro").click()
    expect(month).to_contain_text("€")                                         # totals now in euros
    expect(month).to_contain_text("· at today’s rate")
    expect(find(page, "Spotify Family").first).to_contain_text("$17.99")       # amounts are not changed
    expect(find(page, "QA Kyiv gym").first).to_contain_text("₴800.00")
    expect(find(page, "QA Kyiv gym").first).to_contain_text("≈ €16.00")                  # follows the main currency (800 / 50)
    expect(find(page, "Spotify Family").first).to_contain_text("≈ €14.39")


def test_changing_form_currency_converts_the_typical_price(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="ChatGPT").first.click()
    expect(page.locator("#f-amount")).to_have_value("20")
    page.get_by_label("Currency").select_option("UAH")
    expect(page.locator("#f-amount")).to_have_value("800")                    # 20 × 40
    page.locator("#f-amount").fill("750")
    page.get_by_label("Currency").select_option("EUR")
    expect(page.locator("#f-amount")).to_have_value("750")                    # typed by the person: kept


def test_ukrainian_by_default_and_switch_to_english(page: Page, base_url, errors):
    page.add_init_script("try{if(!sessionStorage.getItem('t-lang')){localStorage.removeItem('rr-lang');sessionStorage.setItem('t-lang','1')}}catch(e){}")
    page.goto(base_url + "/")
    expect(page.get_by_role("heading", name="Увійти")).to_be_visible()                      # a new visitor sees Ukrainian
    expect(page.locator("html")).to_have_attribute("lang", "uk")
    page.get_by_role("radio", name="English").click()
    expect(page.get_by_role("heading", name="Log in")).to_be_visible()
    page.reload()
    expect(page.get_by_role("heading", name="Log in")).to_be_visible()                      # the choice is remembered
    page.get_by_role("radio", name="Українська").click()
    page.get_by_role("button", name="Спробувати демо без реєстрації").click()
    expect(page.get_by_role("heading", name="Жодних несподіваних списань.")).to_be_visible()
    page.get_by_role("button", name="Пропустити").click()
    expect(page.get_by_role("heading", name=re.compile("^(Доброго ранку|Добрий день|Добрий вечір)"))).to_be_visible()
    expect(page.get_by_text("Netflix").first).to_be_visible()                                # brand names stay as they are
    page.goto(base_url + "/#/reminders")
    page.get_by_role("radiogroup", name="Вигляд").get_by_role("radio", name="Усі").click()   # each reminder once, with its next date
    expect(page.locator(".rrow", has_text="Абонемент у спортзал")).to_contain_text("Через 26 днів")
    assert page.evaluate("[...RR_MISSES].filter(s => !/@|\\.(com|net|tv)$/.test(s))") == []   # nothing left untranslated


def test_language_switch_in_profile(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.set_viewport_size({"width": 1280, "height": 900})
    page.locator(".profile-btn").click()
    page.get_by_role("radiogroup", name="Language").get_by_role("radio", name="Українська").click()
    expect(page.get_by_role("link", name="Мої нагадування").first).to_be_visible()
    page.locator(".profile-btn").click() if page.get_by_role("radiogroup", name="Мова").count() == 0 else None
    page.get_by_role("radiogroup", name="Мова").get_by_role("radio", name="English").click()
    expect(page.get_by_role("link", name="My reminders").first).to_be_visible()


def test_closing_the_google_window_stops_waiting_quickly(page: Page, base_url, errors):
    page.goto(base_url + "/")
    btn = page.get_by_role("button", name="Continue with Google")
    expect(btn).to_be_visible()
    page.wait_for_load_state("networkidle"); page.wait_for_timeout(300)
    if not page.evaluate("!!(window.RRCloud && RRCloud.enabled)"):
        pytest.skip("no Firebase on this page")
    # The Google window never answers (like Firebase's long wait after it is closed).
    page.evaluate("RRCloud.signInWithGoogle = () => new Promise(() => {}); true")
    btn.click()
    expect(page.get_by_role("button", name="Try the demo without signing up")).to_be_disabled()
    page.wait_for_timeout(600)
    page.evaluate("window.dispatchEvent(new Event('focus'))")                 # back on the page, window closed
    expect(page.get_by_role("button", name="Try the demo without signing up")).to_be_enabled(timeout=2500)
    expect(btn).to_be_enabled()


def test_old_dollar_reminders_marked_with_hryvnia_are_fixed_once(page: Page, base_url, errors):
    start_demo(page, base_url)
    # A reminder from before 28 Nov 2026 that the first currency switch wrongly marked ₴.
    page.evaluate("""() => { const k = Object.keys(localStorage).find((x) => { try { return JSON.parse(localStorage[x]).reminders; } catch (e) { return false; } });
      const s = JSON.parse(localStorage[k]); const r = s.reminders.find((x) => x.name === 'iCloud+'); r.currency = 'UAH';
      r.history = [{ type: 'created', date: '2026-11-01', text: 'Created' }]; localStorage[k] = JSON.stringify(s); localStorage.removeItem('rr-fix-cur-1'); }""")
    page.reload()
    expect(find(page, "iCloud+").first).to_contain_text("$2.99")
    expect(find(page, "iCloud+").first).not_to_contain_text("₴")


def test_form_picks_a_service_first_then_shows_its_details(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    expect(page.locator("#f-name")).to_have_count(0)                              # stage 1: only the service choice
    expect(page.get_by_role("button", name="Save reminder")).to_have_count(0)
    page.locator(".chip", has_text="Spotify").first.click()
    expect(page.locator("#f-name")).to_have_value("Spotify")
    for h in ["When you pay", "Price", "Reminder"]:
        expect(page.get_by_role("heading", name=h, exact=True)).to_be_visible()
    expect(page.locator("#f-link")).not_to_be_visible()                          # the service's link, tucked away under More details
    expect(page.locator("#f-link")).to_have_value(re.compile("spotify.com"))
    page.get_by_role("button", name="Choose another service").click()
    expect(page.locator("#tpl")).to_be_focused()
    expect(page.locator("#f-name")).to_have_count(0)


def test_services_with_a_ukrainian_price_use_it_in_hryvnias(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="YouTube Premium").first.click()
    page.get_by_label("Currency").select_option("UAH")
    expect(page.locator("#f-amount")).to_have_value("99")                     # real Ukrainian price, not 13.99 × 40
    plans = page.get_by_role("radiogroup", name="YouTube Premium plan")
    expect(plans).to_contain_text("₴179.00")
    page.get_by_label("Currency").select_option("USD")
    expect(page.locator("#f-amount")).to_have_value("13.99")


def test_choice_groups_take_one_tab_stop_and_arrow_keys(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Netflix").first.click()
    group = page.get_by_role("radiogroup", name="Remind me (days before)")
    focusable = group.locator('[role="radio"][tabindex="0"]')
    expect(focusable).to_have_count(1)                                        # one Tab stop: the chosen option
    expect(focusable).to_have_attribute("aria-checked", "true")
    focusable.focus()
    page.keyboard.press("ArrowRight")
    expect(group.get_by_role("radio", name="14 days")).to_have_attribute("aria-checked", "true")
    expect(group.get_by_role("radio", name="14 days")).to_be_focused()
    page.keyboard.press("Home")
    expect(group.get_by_role("radio", name="1 day")).to_have_attribute("aria-checked", "true")


def test_plan_and_free_trial_are_saved_and_shown(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="YouTube Premium").first.click()
    page.get_by_role("radiogroup", name="YouTube Premium plan").get_by_role("radio", name=re.compile("Family")).click()
    page.locator("#f-amount").fill("21.50")                                   # own price, plan stays Family
    expect(page.get_by_role("radio", name=re.compile("Family"))).to_have_attribute("aria-checked", "true")
    page.get_by_role("switch", name=re.compile("Free trial")).check()
    expect(page.locator("label[for=f-date]")).to_contain_text("Trial ends")
    expect(page.get_by_role("radiogroup", name="Remind me (days before)").get_by_role("radio", name="3 days")).to_have_attribute("aria-checked", "true")
    pick_date(page, "f-date", iso(10))
    page.get_by_role("button", name="Save reminder").click()
    page.get_by_role("dialog", name=re.compile("Added")).get_by_role("button", name="Go to my list").click()
    row = find(page, "YouTube Premium").filter(has_text="Free trial")
    expect(row).to_contain_text("Family")
    row.first.click()
    drawer = page.get_by_role("dialog", name="YouTube Premium")
    expect(drawer).to_contain_text("Trial ends")
    expect(drawer).to_contain_text("After the trial")


def test_apple_music_is_a_popular_service_with_plans(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    chip = page.locator(".chip", has_text="Apple Music")
    expect(chip).to_have_count(1)                                             # among the Quick start chips
    chip.click()
    expect(page.locator(".svc-head .brand-logo img")).to_have_attribute("src", "logos/applemusic.svg")
    plans = page.get_by_role("radiogroup", name="Apple Music plan")
    for p in ("Individual", "Family", "Student"):
        expect(plans.get_by_role("radio", name=re.compile(p))).to_be_visible()
    expect(page.locator("#f-amount")).to_have_value("10.99")


def test_search_finds_services_by_company_and_links_their_site(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.locator("#ls").fill("apple")
    sug = page.get_by_role("listbox", name="Suggestions")
    expect(sug.get_by_role("option", name=re.compile("iCloud"))).to_have_count(1)          # your iCloud+ reminder: Apple's
    expect(sug.get_by_role("option", name=re.compile("Add Apple Music"))).to_have_count(1)
    link = sug.get_by_role("option", name=re.compile("Add Apple Music")).locator("a.lb-site")
    expect(link).to_have_attribute("href", "https://www.apple.com/apple-music/")
    expect(link).to_have_attribute("target", "_blank")
    page.locator("#ls").fill("епл")                                                         # Ukrainian spelling
    expect(sug.get_by_role("option", name=re.compile("Add Apple TV"))).to_have_count(1)
    page.goto(base_url + "/#/new")                                                          # the form's service search too
    page.locator("#tpl").fill("google")
    names = page.locator("#tpl-list .option b").all_inner_texts()
    assert "Google One" in names and "YouTube Premium" in names, names


def test_quarterly_payments(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-name").fill("QA Quarterly")
    page.get_by_role("radiogroup", name="Billing cycle").get_by_role("radio", name="Quarterly").click()
    page.locator("#f-amount").fill("90")
    pick_date(page, "f-date", iso(20))
    page.get_by_role("button", name="Save reminder").click()
    page.get_by_role("dialog", name=re.compile("Added")).get_by_role("button", name="Go to my list").click()
    expect(find(page, "QA Quarterly")).to_contain_text("Quarterly")
    expect(page.locator(".rrow", has_text="QA Quarterly")).to_have_count(1)
    assert page.evaluate("RR.monthlyEq({ amount: 90, cycle: 'quarterly', status: 'active', currency: 'USD' }, true)") == 30   # counts as $30 a month


def test_online_lookup_is_hidden_until_the_server_has_it(page: Page, base_url, errors):
    start_demo(page, base_url)                                                 # local server: no lookup set up
    page.goto(base_url + "/#/new")
    page.locator("#tpl").fill("Mobbin")
    expect(page.get_by_role("option", name=re.compile("Enter “Mobbin” manually"))).to_be_visible()
    expect(page.get_by_role("option", name=re.compile("Look up"))).to_have_count(0)


def test_service_not_in_the_list_can_be_looked_up_online(page: Page, base_url, errors):
    page.route("**/api/lookup_service", lambda route: route.fulfill(status=200, content_type="application/json", body='{"configured": true}')
               if route.request.method == "GET" else route.continue_())
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator("#tpl").fill("Mobbin")
    page.get_by_role("option", name=re.compile("Look up “Mobbin” online")).click()   # in the suggestions; demo: not signed in
    expect(page.locator(".lookup-card")).to_contain_text("Log in to look up services online.")
    page.evaluate("""() => { window.RRApi.lookupService = async () => ({ ok: true, cached: false, service: {
        name: 'Mobbin', site: 'https://mobbin.com', cancelUrl: 'https://mobbin.com/settings/billing', category: 'subscription',
        plans: [{ name: 'Pro', price: 10, currency: 'USD', cycle: 'monthly' }, { name: 'Team', price: 25, currency: 'USD', cycle: 'monthly' }],
        note: '', source: 'https://mobbin.com/pricing' } }); }""")
    page.locator("#tpl").fill("Mobbin ")
    page.keyboard.press("Enter")                                                # no match: the lookup is the first option
    card = page.locator(".lookup-card")
    expect(card).to_contain_text("Pro")
    expect(card.locator("a.lb-site")).to_have_attribute("href", "https://mobbin.com")
    card.get_by_role("button", name="Use this").click()
    expect(page.locator("#f-name")).to_have_value("Mobbin")
    expect(page.locator("#f-amount")).to_have_value("10")
    expect(page.get_by_role("radiogroup", name="Mobbin plan").get_by_role("radio", name=re.compile("Team"))).to_be_visible()
    expect(page.locator(".svc-head .brand-logo img")).to_have_attribute("src", re.compile("favicons\\?domain=mobbin.com"))


def test_documents_can_have_a_fee_and_duplicates_are_named_briefly(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-name").fill("Tax return")                                 # the demo already has it
    expect(page.get_by_text("Tax return is already in your list.")).to_be_visible()
    page.locator("#f-cat").select_option("document")
    expect(page.get_by_role("heading", name="Cost")).to_be_visible()
    page.locator("#f-name").fill("QA Passport fee")
    page.locator("#f-amount").fill("45")
    pick_date(page, "f-date", iso(40))
    page.get_by_role("button", name="Save reminder").click()
    page.get_by_role("dialog", name=re.compile("Added")).get_by_role("button", name="Go to my list").click()
    expect(find(page, "QA Passport fee")).to_contain_text("$45.00")


def test_list_view_shows_one_month_with_arrows(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="List").click()
    title = page.locator("#ml-h")
    now = dt.date.today()
    expect(title).to_contain_text(str(now.year))
    first = page.locator(".rrow").count()
    assert first > 0
    page.get_by_role("button", name="Next month").click()
    expect(title).not_to_have_text(re.compile(now.strftime("%B")))             # moved on a month
    expect(page.locator(".rrow", has_text="Spotify Family")).to_have_count(1)  # monthly: appears every month
    page.get_by_role("button", name="Go to today").click()
    expect(title).to_contain_text(now.strftime("%B"))


def test_free_internet_search_suggests_real_services(page: Page, base_url, errors):
    found = '{"ok": true, "results": [{"name": "Mobbin", "site": "https://mobbin.com"}, {"name": "Mobbing Madrid", "site": "https://mobbingmadrid.org"}]}'
    page.route("**/api/lookup_service?q=*", lambda r: r.fulfill(status=200, content_type="application/json", body=found))
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator("#tpl").fill("Mobbin")
    option = page.get_by_role("option", name=re.compile("^Mobbin mobbin.com"))
    expect(option).to_be_visible()
    expect(option.locator("a.lb-site")).to_have_attribute("href", "https://mobbin.com")
    option.click()
    expect(page.locator("#f-name")).to_have_value("Mobbin")
    expect(page.locator(".svc-head .brand-logo img")).to_have_attribute("src", re.compile("favicons\\?domain=mobbin.com"))
    page.goto(base_url + "/#/reminders")                                       # the main search offers it too
    page.locator("#ls").fill("Mobbin Madrid")
    expect(page.get_by_role("button", name="Add Mobbin")).to_be_visible()


def test_custom_interval_every_4_weeks(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-name").fill("QA Every 4 weeks")
    page.get_by_role("radiogroup", name="Billing cycle").get_by_role("radio", name="Custom").click()
    group = page.get_by_role("group", name="Custom interval")
    expect(group.get_by_label("How many")).to_have_value("4")
    expect(group.get_by_label("Unit")).to_have_value("week")
    group.get_by_label("How many").fill("6")
    page.locator("#f-amount").fill("30")
    pick_date(page, "f-date", iso(5))
    page.get_by_role("button", name="Save reminder").click()
    page.get_by_role("dialog", name=re.compile("Added")).get_by_role("button", name="Go to my list").click()
    expect(find(page, "QA Every 4 weeks")).to_contain_text("Every 6 weeks")
    assert page.evaluate("Math.round(RR.monthlyEq({ amount: 30, cycle: 'every:6:week', status: 'active', currency: 'USD' }, true) * 100)") == round(30 * 52 / 12 / 6 * 100)


def test_dashboard_view_all_opens_the_all_tab(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/dashboard")
    page.locator("a.ud-all").click()
    expect(page).to_have_url(re.compile(r"#/reminders$"))
    expect(page.locator(".active-filters")).to_have_count(0)                  # no filter on: everything is shown
    page.get_by_role("button", name="Filters").click()
    expect(page.get_by_role("radiogroup", name="Status").get_by_role("radio", name="All")).to_have_attribute("aria-checked", "true")


def test_after_editing_the_list_opens_on_today(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Far Away", days=40).get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Far Away")
    drawer.get_by_role("button", name="Edit").click()
    page.locator("#f-name").fill("QA Far Away 2")
    page.get_by_role("button", name="Save changes").click()
    expect(page).to_have_url(re.compile(r"#/reminders$"))
    today = dt.date.today()
    expect(page.locator(".cal-title").first).to_contain_text(today.strftime("%B"))   # this month, not the edited date's


def test_all_view_and_month_counts(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.get_by_role("button", name="Filters").click()
    chips = page.get_by_role("group", name="Category")
    count = lambda: int(chips.get_by_role("button", name=re.compile("^Documents · ")).inner_text().split("·")[1])
    in_month = count()                                                          # documents due this month
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="All").click()
    expect(page.locator("#al-h")).to_have_text("All reminders")
    rows = page.locator(".rrow").count()
    expect(page.locator(".month-bar")).to_contain_text(f"{rows} reminders")    # every reminder, not just this month
    if not page.get_by_role("group", name="Category").count():
        page.get_by_role("button", name="Filters").click()
    assert count() >= in_month
    chips.get_by_role("button", name=re.compile("^Documents · ")).click()
    expect(page.locator(".rrow")).to_have_count(count())                       # the chip number matches what's shown
    page.keyboard.press("Escape")
    chip = page.get_by_role("group", name="Active filters").get_by_role("button", name=re.compile("Documents"))
    expect(chip).to_be_visible()                                               # active filter as a removable chip
    chip.click()
    expect(page.locator(".active-filters")).to_have_count(0)

def test_day_heading_says_today(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    page.locator(f'[data-day="{iso(0)}"]').click()
    expect(page.locator("#day-h")).to_contain_text(re.compile(r"^Today, "))


def test_logo_from_the_internet_and_using_since(page: Page, base_url, errors):
    found = '{"ok": true, "results": [{"name": "lifecell", "site": "https://lifecell.ua"}]}'
    page.route("**/api/lookup_service?q=*", lambda r: r.fulfill(status=200, content_type="application/json", body=found))
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Enter manually").click()
    page.locator("#f-name").fill("lifecell")
    page.locator("#f-amount").fill("270")
    pick_date(page, "f-date", iso(10))
    pick_date(page, "f-since", iso(0))
    page.get_by_role("button", name="Save reminder").click()
    page.get_by_role("dialog", name=re.compile("Added")).get_by_role("button", name="Go to my list").click()
    row_ = find(page, "lifecell").first
    expect(row_.locator(".brand-logo img")).to_have_attribute("src", re.compile("favicons\\?domain=lifecell.ua"))   # same on every device
    drawer = open_details(page, "lifecell")
    expect(drawer).to_contain_text("Using since")


def test_no_decision_asked_months_before_the_charge(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Far Renewal", days=90).get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Far Renewal")
    expect(drawer.get_by_role("button", name="Keep it")).to_have_count(0)
    expect(drawer).to_contain_text("Nothing to decide yet")
    expect(drawer.get_by_role("button", name="Already cancelled it?")).to_be_visible()


def test_app_name_goes_to_the_dashboard_and_logo_is_the_duck(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/reminders")
    brand = page.get_by_role("link", name=re.compile("RenewDuck, go to the dashboard")).first
    expect(brand.locator(".brand-mark img")).to_have_attribute("src", "logo-renewduck.png")
    brand.click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))
    page.set_viewport_size({"width": 390, "height": 800})                  # phone header too
    page.goto(base_url + "/#/reminders")
    page.locator(".mobile-top .brand-link").click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))


def test_every_screen_is_fully_ukrainian(page: Page, base_url, errors):
    """Walks the main screens in Ukrainian; any English text the app shows is reported (RR_MISSES)."""
    page.add_init_script("try{localStorage.setItem('rr-lang','uk')}catch(e){}")
    page.goto(base_url + "/")
    page.get_by_role("button", name="Спробувати демо без реєстрації").click()
    page.get_by_role("button", name="Пропустити").click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))
    seen = {}

    def grab(where):
        for m in page.evaluate("[...window.RR_MISSES]"):
            seen.setdefault(m, where)

    def go(h):
        page.evaluate(f"location.hash='{h}'"); page.wait_for_timeout(500); grab(h)

    go("#/dashboard")
    go("#/reminders")
    for v in range(3):                                                         # Calendar, List, All
        page.locator(".view-seg button").nth(v).click(); page.wait_for_timeout(300); grab(f"view {v}")
    page.locator(".filters-btn").click(); page.wait_for_timeout(200); grab("filters"); page.keyboard.press("Escape")
    for i in range(min(4, page.locator(".rrow").count())):                    # details of a few reminders
        page.locator(".rrow").nth(i).click(); page.wait_for_timeout(300); grab(f"drawer {i}"); page.keyboard.press("Escape")
    page.locator(".profile-btn").click(); page.wait_for_timeout(200); grab("profile"); page.keyboard.press("Escape")
    go("#/new")
    page.locator("#tpl").fill("Net"); page.wait_for_timeout(300); grab("search")
    page.locator("#tpl").fill(""); page.keyboard.press("Escape"); page.locator("h1").first.click()
    page.locator(".chip.dashed").click(); page.wait_for_timeout(200)                # enter manually
    page.locator("#f-name").fill("Тест")
    for days in (2, 0):                                                         # "only N days left…" / "renews today…" hints
        page.locator("#f-date").click(); page.wait_for_timeout(150)
        cell = page.locator(f'[data-d="{iso(days)}"]')
        if cell.count() and cell.first.is_visible():
            cell.first.click(); page.wait_for_timeout(150); grab(f"date in {days} days")
        else:
            page.keyboard.press("Escape")
    page.get_by_role("switch").check(); grab("trial")
    assert page.locator(".cycle-seg").count() == 0 and page.locator("#f-since").count() == 0  # trial: no cycle row, no "Using since"
    assert page.locator(".per-select").count() == 1  # how often after the trial sits next to the price
    page.get_by_role("switch").uncheck()  # the billing cycle row is hidden during a free trial
    page.locator(".cycle-seg button").last.click(); grab("custom interval")
    page.locator("details.more summary").click(); grab("more details")
    page.locator("#f-link").fill("netflix.com/cancelplan"); page.wait_for_timeout(150); grab("cancel link hint")
    page.locator("form button[type=submit]").first.click(); page.wait_for_timeout(300); grab("errors")
    brands = page.evaluate("RR.TEMPLATES.map((t) => t.name.toLowerCase())")
    is_brand_piece = lambda m: any(m.strip().lower() in b for b in brands)                # e.g. the typed "Net" + "flix"
    leftovers = {m: w for m, w in seen.items() if any(c.isalpha() for c in m) and not is_brand_piece(m)
                 and not re.search(r"@|\.(com|net|tv|ua|org)$|^https?:", m)}
    assert not leftovers, f"English left in the Ukrainian interface: {leftovers}"


def test_a_missed_charge_stays_visible_until_decided(page: Page, base_url, errors):
    start_demo(page, base_url)
    # A monthly reminder added 40 days ago whose charge 3 days ago got no decision (as if the app was closed).
    page.evaluate("""() => { const R = window.RR; const ago = (n) => R.iso(R.addDays(R.today(), -n));
      const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => { try { return Array.isArray(JSON.parse(localStorage.getItem(k)).reminders); } catch (e) { return false; } })));
      s.reminders.push({ id: 'qa-missed', name: 'QA Missed', category: 'subscription', amount: 20, currency: 'USD', cycle: 'monthly', date: ago(3), remind: 3,
        channel: 'browser', link: '', note: '', status: 'active', reason: '', followUp: '', tone: 'peach', history: [{ type: 'created', date: ago(40), text: 'Created' }] });
      localStorage.setItem(Object.keys(localStorage).find((k) => { try { return Array.isArray(JSON.parse(localStorage.getItem(k)).reminders); } catch (e) { return false; } }), JSON.stringify(s)); }""")
    page.reload()
    page.goto(base_url + "/#/dashboard")
    card = page.locator(".dq-row.missed", has_text="QA Missed")
    expect(card).to_be_visible()                                               # in "decisions waiting", not gone
    expect(page.locator(".page-head")).to_contain_text("waiting for you")
    page.goto(base_url + "/#/reminders")                                       # still on its day in the calendar
    missed_day = page.evaluate("RR.iso(RR.addDays(RR.today(), -3))")
    expect(page.locator(f'[data-day="{missed_day}"] .cal-chip.missed')).to_have_count(1)
    page.goto(base_url + "/#/dashboard")
    card.get_by_role("button", name="Keep it").click()
    expect(page.locator(".dq-row.missed", has_text="QA Missed")).to_have_count(0)  # answered: gone from the list


def test_choosing_another_service_asks_before_clearing(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Netflix").first.click()
    page.get_by_role("button", name="Choose another service").click()        # nothing typed yet: no question
    expect(page.locator("#tpl")).to_be_visible()
    page.keyboard.press("Escape"); page.locator("h1").first.click()            # the search opens its suggestions; close them
    page.locator(".chip", has_text="Netflix").first.click()
    page.locator("#f-amount").fill("9.99")                                     # the person's own input
    page.get_by_role("button", name="Choose another service").click()
    dialog = page.get_by_role("alertdialog", name="Choose another service?")
    expect(dialog).to_be_visible()
    dialog.get_by_role("button", name="Cancel").click()
    expect(page.locator("#f-amount")).to_have_value("9.99")                    # kept
    page.get_by_role("button", name="Choose another service").click()
    page.get_by_role("alertdialog", name="Choose another service?").get_by_role("button", name="Choose another").click()
    expect(page.locator("#tpl")).to_be_visible()


def test_leaving_a_filled_form_through_the_sidebar_asks_first(page: Page, base_url, errors):
    start_demo(page, base_url)
    page.goto(base_url + "/#/new")
    page.locator(".sidebar a", has_text="My reminders").click()                # nothing filled in: just goes
    expect(page).to_have_url(re.compile(r"#/reminders$"))
    page.goto(base_url + "/#/new")
    page.locator(".chip", has_text="Netflix").first.click()
    page.locator("#f-amount").fill("9.99")
    page.locator(".sidebar a", has_text="Dashboard").click()
    dialog = page.get_by_role("alertdialog", name="Discard this reminder?")
    expect(dialog).to_be_visible()
    dialog.get_by_role("button", name="Cancel").click()
    expect(page).to_have_url(re.compile(r"#/new$"))
    expect(page.locator("#f-amount")).to_have_value("9.99")                    # kept
    page.locator(".sidebar .brand-link").click()                               # the logo asks too
    page.get_by_role("alertdialog", name="Discard this reminder?").get_by_role("button", name="Discard").click()
    expect(page).to_have_url(re.compile(r"#/dashboard$"))


def test_a_decision_made_by_mistake_can_be_changed(page: Page, base_url, errors):
    start_demo(page, base_url)
    add_reminder(page, "QA Mistake", days=3).get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Mistake")
    drawer.get_by_role("button", name="I cancelled it").click()                 # oops
    drawer = open_details(page, "QA Mistake")
    expect(drawer).to_contain_text("You cancelled this")
    drawer.get_by_role("button", name="I still pay for it").click()             # fixed, without counting a new decision
    expect(page.locator(".toast")).to_contain_text("back in your reminders")
    expect(drawer).not_to_contain_text("You cancelled this")
    expect(drawer).to_contain_text("Changed: I still pay for it")
    drawer.get_by_role("button", name="Changed your mind? I cancelled it").click()   # and back again
    drawer = open_details(page, "QA Mistake")
    expect(drawer).to_contain_text("You cancelled this")


def test_test_notification_says_where_to_look_if_it_does_not_show(page: Page, base_url, errors):
    # The browser accepts it, but the computer can still hide it (system settings, Do Not Disturb):
    # after a test notification we say where to look.
    # Headless Chrome always blocks notifications: act as a browser that allows them.
    page.add_init_script("""
      Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
      Notification.requestPermission = async () => 'granted';
      ServiceWorkerRegistration.prototype.showNotification = async () => {};
      if (window.PushManager) { PushManager.prototype.getSubscription = async () => null;
        PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: 'https://example.test/push' }) }); }
    """)
    start_demo(page, base_url)
    add_reminder(page, "QA Notify", days=3).get_by_role("button", name="Go to my list").click()
    drawer = open_details(page, "QA Notify")
    drawer.get_by_role("button", name="Turn on notifications").click()
    drawer.get_by_role("button", name="Send test notification").click()
    expect(drawer.locator(".msg.ok")).to_contain_text("Test notification sent")
    expect(drawer.locator(".notif-help")).to_contain_text("Don’t see it?")
