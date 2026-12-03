"""Server tests for Renewal Reminder — run with:  python3 -m unittest discover -s tests -v

Uses only the standard library. Nothing real is sent: email, Google sign-in checks,
the database and push are all replaced with fakes.
"""
import datetime as dt
import io
import json
import os
import sys
import unittest
import urllib.error

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))
import send_reminder as s  # noqa: E402
import daily_reminders as d  # noqa: E402

BODY = json.dumps({"reminder": {"id": "netflix", "name": "Netflix", "date": "2026-11-30", "amount": 15.49, "cycle": "monthly", "daysLeft": 6}}).encode()
USER = {"localId": "u1", "email": "user@example.com", "emailVerified": True}
BREVO = {"BREVO_API_KEY": "test-key", "BREVO_SENDER": "sender@example.com"}


def post(env=None, headers=None, body=BODY, lookup=lambda k, t: USER, sender=None, ip="1.1.1.1"):
    s._hits.clear()
    sent = []
    fake = sender or (lambda *a: sent.append(a) or {"id": "m1"})
    status, out = s.process("POST", headers if headers is not None else {"Authorization": "Bearer token"}, body, ip,
                            env=BREVO if env is None else env, sender_fn=fake, lookup_fn=lookup)
    return status, out, sent


class SendReminderTests(unittest.TestCase):
    def test_sends_to_the_signed_in_users_own_address(self):
        status, out, sent = post()
        self.assertEqual(status, 200)
        self.assertEqual(out["to"], "user@example.com")
        self.assertEqual(sent[0][2], "user@example.com")

    def test_requires_sign_in(self):
        self.assertEqual(post(headers={})[0], 401)

    def test_rejects_expired_or_forged_token(self):
        self.assertEqual(post(lookup=lambda k, t: None)[0], 401)

    def test_requires_confirmed_email(self):
        status, out, _ = post(lookup=lambda k, t: dict(USER, emailVerified=False))
        self.assertEqual((status, out.get("code")), (403, "unverified"))

    def test_not_configured_without_email_service(self):
        self.assertEqual(post(env={})[1].get("code"), "not_configured")

    def test_input_validation(self):
        bad = [{"reminder": {"name": "", "date": "2026-11-30"}},
               {"reminder": {"name": "X", "date": "30/11/2026"}},
               {"reminder": {"name": "X", "date": "2026-11-30", "amount": -1}},
               {"reminder": {"name": "X", "date": "2026-11-30", "cycle": "daily"}},
               {"reminder": {"id": "bad id<script>", "name": "X", "date": "2026-11-30"}}]
        for b in bad:
            self.assertEqual(post(body=json.dumps(b).encode())[0], 400, b)

    def test_rejects_large_body_and_wrong_method(self):
        self.assertEqual(post(body=b"x" * 5000)[0], 413)
        self.assertEqual(s.process("GET", {}, b"", "1", env=BREVO)[0], 405)

    def test_rate_limit_per_user(self):
        s._hits.clear()
        codes = [s.process("POST", {"Authorization": "Bearer t"}, BODY, "1", env=BREVO,
                           sender_fn=lambda *a: {}, lookup_fn=lambda k, t: USER)[0] for _ in range(6)]
        self.assertEqual(codes[:5], [200] * 5)
        self.assertEqual(codes[5], 429)

    def test_email_service_errors_are_safe(self):
        def fail(*a):
            raise urllib.error.HTTPError("https://api.brevo.com/v3/smtp/email", 401, "", {}, io.BytesIO(b'{"message":"Key not found"}'))
        status, out, _ = post(sender=fail)
        self.assertEqual(status, 502)
        self.assertNotIn("Key not found", out["error"])  # raw provider errors stay in the server log

    def test_channel_choice(self):
        self.assertEqual(s.mail_channel(BREVO)[3], "brevo")
        self.assertEqual(s.mail_channel({**BREVO, "GMAIL_USER": "a@b.c", "GMAIL_APP_PASSWORD": "x"})[3], "gmail")
        self.assertIsNone(s.mail_channel({}))


class EmailContentTests(unittest.TestCase):
    def test_subject_text_and_link(self):
        subject, text, html = s.build_email({"id": "netflix", "name": "Netflix", "date": "2026-11-30", "amount": 15.49, "cycle": "monthly", "daysLeft": 6})
        self.assertEqual(subject, "Reminder: Netflix renews in 6 days (30 Nov 2026)")
        self.assertIn("?open=netflix&act=open", text)
        self.assertIn("&amp;act=open", html)
        self.assertNotIn("demo", text.lower())

    def test_html_is_escaped(self):
        _, _, html = s.build_email({"name": "<script>x</script>", "date": "2026-11-30", "amount": 0, "cycle": "monthly", "daysLeft": 1})
        self.assertNotIn("<script>", html)


def R(**k):
    return {"id": "x", "name": "N", "date": "2026-12-01", "cycle": "monthly", "remind": 7, "channel": "email", "status": "active", "amount": 5, **k}


class DailyJobTests(unittest.TestCase):
    T = dt.date(2026, 11, 24)

    def test_due_rules(self):
        self.assertTrue(d.due_today(R(), self.T)[0])                                   # exactly 7 days before
        self.assertFalse(d.due_today(R(date="2026-11-30"), self.T)[0])                 # 6 days before
        self.assertFalse(d.due_today(R(status="cancelled"), self.T)[0])
        self.assertTrue(d.due_today(R(date="2026-11-24", remind=0), self.T)[0])         # on the day
        self.assertTrue(d.due_today(R(date="2026-10-01"), self.T)[0])                   # monthly rolls forward
        self.assertTrue(d.due_today(R(date="2025-12-01", cycle="yearly"), self.T)[0])   # yearly rolls forward
        self.assertTrue(d.due_today(R(date="2026-12-20", status="unfinished", followUp="2026-11-24"), self.T)[0])
        self.assertFalse(d.due_today(R(date="nope"), self.T)[0])

    def run_job(self, users, **kw):
        sent, pushed = [], []
        env = {**BREVO, "FIREBASE_SERVICE_ACCOUNT": "{}", "VAPID_PRIVATE_KEY": "k"}
        status, out = d.run(env=env, today=self.T, load_fn=lambda: users, lookup_fn=lambda ids: {"a": "a@x", "b": "b@x"},
                            send_fn=lambda *a: sent.append(a[2]), push_fn=lambda sub, p, k, subj: pushed.append(sub["endpoint"]), **kw)
        return out, sent, pushed

    def test_email_and_push_split(self):
        sub = {"endpoint": "https://push/1", "keys": {"p256dh": "a", "auth": "b"}}
        out, sent, pushed = self.run_job([("a", [R(id="e"), R(id="b", channel="browser")], [sub]), ("b", [R(channel="browser")], [])])
        self.assertEqual((out["sent"], out["push_sent"], out["push_no_device"]), (1, 1, 1))
        self.assertEqual(sent, ["a@x"])
        self.assertEqual(pushed, ["https://push/1"])

    def test_skips_reminders_already_emailed_today(self):
        out, sent, _ = self.run_job([("a", [R(id="1", emailedOn="2026-11-24"), R(id="2")], [])])
        self.assertEqual(out["sent"], 1)

    def test_quarterly_rolls_three_months_and_says_quarter(self):
        self.assertEqual(d.next_date(R(date="2026-08-30", cycle="quarterly"), self.T), dt.date(2026, 11, 30))   # Aug 30 → Nov 30
        self.assertEqual(d.notif_copy({"name": "Gym", "amount": 90, "cycle": "quarterly"}, 3)[1], "Still worth $90.00 a quarter? Take a moment to decide.")
        r, err = s._validate({"reminder": {"name": "Gym", "date": "2026-12-03", "amount": 2400, "cycle": "quarterly", "currency": "UAH", "lang": "uk"}})
        self.assertIsNone(err)
        self.assertIn("₴2,400.00 / кв.", s.build_email(r)[1])

    def test_custom_interval_every_4_weeks(self):
        self.assertEqual(d.next_date(R(date="2026-11-01", cycle="every:4:week"), self.T), dt.date(2026, 11, 29))   # Nov 1 → 29
        self.assertEqual(d.next_date(R(date="2026-11-20", cycle="every:10:day"), self.T), dt.date(2026, 11, 30))
        self.assertEqual(d.notif_copy({"name": "Gym", "amount": 40, "cycle": "every:4:week"}, 3)[1], "Still worth $40.00 every 4 weeks? Take a moment to decide.")
        self.assertEqual(d.notif_copy({"name": "Gym", "amount": 40, "cycle": "every:2:month", "lang": "uk"}, 3)[1], "Ще варте $40.00 кожні 2 місяці? Хвилинка — і вирішено.")
        r, err = s._validate({"reminder": {"name": "Gym", "date": "2026-12-03", "amount": 900, "cycle": "every:4:week", "currency": "UAH", "lang": "uk"}})
        self.assertIsNone(err)
        self.assertIn("₴900.00 / 4 тиж.", s.build_email(r)[1])
        self.assertEqual(s._validate({"reminder": {"name": "G", "date": "2026-12-03", "cycle": "every:0:week"}})[1], "Unknown billing cycle.")

    def test_dry_run_and_only(self):
        out, sent, _ = self.run_job([("a", [R()], [])], dry=True)
        self.assertEqual((out["would_send"], sent), (1, []))
        out, sent, _ = self.run_job([("a", [R()], [])], only="push")
        self.assertEqual(sent, [])

    def test_job_requires_secret(self):
        self.assertFalse(d.authorized({}, {"CRON_SECRET": "s"}))
        self.assertFalse(d.authorized({"Authorization": "Bearer "}, {}))
        self.assertTrue(d.authorized({"Authorization": "Bearer s"}, {"CRON_SECRET": "s"}))

    def test_notification_copy(self):
        self.assertEqual(d.notif_copy({"name": "Disney+", "amount": 9.99, "cycle": "monthly"}, 0),
                         ("Disney+ renews today", "Still worth $9.99 a month? Decide before you’re charged."))
        self.assertEqual(d.notif_copy({"name": "Passport", "category": "document"}, 30)[0], "Passport expires in 30 days")
        self.assertEqual(d.notif_copy({"name": "Netflix"}, 3, follow_up=True)[0], "Time to decide on Netflix")

    def test_merge_old_and_new_formats(self):
        profiles = {"a": {"reminders": [R(id="old"), R(id="both", name="Old name")], "push": ["p"]}, "c": {}}
        docs = [("a", R(id="both", name="New name")), ("b", R(id="only-new"))]
        merged = {uid: (sorted(r["id"] for r in rs), {r["id"]: r["name"] for r in rs}, push) for uid, rs, push in d.merge_users(profiles, docs)}
        self.assertEqual(merged["a"][0], ["both", "old"])
        self.assertEqual(merged["a"][1]["both"], "New name")      # per-reminder record wins
        self.assertEqual(merged["a"][2], ["p"])
        self.assertEqual(merged["b"][0], ["only-new"])             # reminders without a profile doc still count
        self.assertEqual(merged["c"][0], [])

    def test_load_users_pages_through_reminder_records(self):
        root = "projects/p/databases/(default)/documents"
        def doc(uid, rid):
            return {"document": {"name": f"{root}/users/{uid}/reminders/{rid}", "fields": {"id": {"stringValue": rid}, "name": {"stringValue": rid}}}}
        pages = [[doc("u1", f"r{i:03d}") for i in range(500)], [doc("u2", "x")]]
        calls = []
        def fake_call(url, token, body=None):
            calls.append(body)
            if body is None:
                return {"documents": [{"name": f"{root}/users/u1", "fields": {"push": {"arrayValue": {}}}}]}
            return pages[len([c for c in calls if c]) - 1]
        real, d._call = d._call, fake_call
        try:
            users = dict((u, rs) for u, rs, _ in d.load_users({"project_id": "p"}, "t"))
        finally:
            d._call = real
        self.assertEqual(len(users["u1"]), 500)
        self.assertEqual([r["id"] for r in users["u2"]], ["x"])
        self.assertIn("startAt", [c for c in calls if c][1]["structuredQuery"])   # 2nd page continues after the 1st

    def test_firestore_value_decoding(self):
        v = {"mapValue": {"fields": {"a": {"integerValue": "7"}, "b": {"arrayValue": {"values": [{"stringValue": "x"}]}}}}}
        self.assertEqual(d.decode(v), {"a": 7, "b": ["x"]})


class FakeLedger:
    """In-memory stand-in for the Firestore `sent` records (create-if-absent is atomic, like Firestore)."""
    def __init__(self, broken=False):
        self.keys, self.broken = set(), broken

    def claim(self, key, info):
        if self.broken:
            raise OSError("database unavailable")
        if key in self.keys:
            return False
        self.keys.add(key)
        return True

    def release(self, key):
        self.keys.discard(key)

    def exists(self, key):
        return key in self.keys


class NoDuplicateTests(unittest.TestCase):
    T = dt.date(2026, 11, 24)
    ENV = {**BREVO, "FIREBASE_SERVICE_ACCOUNT": "{}", "VAPID_PRIVATE_KEY": "k"}

    def job(self, ledger, users, send=None, push=None, **kw):
        sent, pushed = [], []
        status, out = d.run(env=self.ENV, today=self.T, load_fn=lambda: users, lookup_fn=lambda ids: {"a": "a@x"},
                            send_fn=send or (lambda *a: sent.append(a[2])), push_fn=push or (lambda sub, *a: pushed.append(sub["endpoint"])),
                            ledger=ledger, **kw)
        return out, sent, pushed

    def test_running_the_job_twice_sends_once(self):
        ledger, users = FakeLedger(), [("a", [R(id="e")], [])]
        first, sent1, _ = self.job(ledger, users)
        second, sent2, _ = self.job(ledger, users)
        self.assertEqual((first["sent"], len(sent1)), (1, 1))
        self.assertEqual((second["sent"], second["already_sent"], sent2), (0, 1, []))

    def test_failed_send_is_retried_next_run(self):
        ledger, users = FakeLedger(), [("a", [R(id="e")], [])]
        def boom(*a):
            raise OSError("smtp down")
        out, _, _ = self.job(ledger, users, send=boom)
        self.assertEqual(out["failed"], 1)
        out, sent, _ = self.job(ledger, users)
        self.assertEqual((out["sent"], sent), (1, ["a@x"]))

    def test_push_once_and_retry_when_no_device_got_it(self):
        sub = {"endpoint": "https://push/1", "keys": {"p256dh": "a", "auth": "b"}}
        ledger, users = FakeLedger(), [("a", [R(id="p", channel="browser")], [sub])]
        def fail(*a):
            raise OSError("gone")
        out, _, _ = self.job(ledger, users, push=fail)
        self.assertEqual(out["push_failed"], 1)
        out, _, pushed = self.job(ledger, users)
        self.assertEqual(pushed, ["https://push/1"])
        out, _, pushed = self.job(ledger, users)
        self.assertEqual((pushed, out["already_sent"]), ([], 1))

    def test_dry_run_reports_already_sent_and_claims_nothing(self):
        ledger, users = FakeLedger(), [("a", [R(id="e")], [])]
        out, _, _ = self.job(ledger, users, dry=True)
        self.assertEqual((out.get("would_send"), ledger.keys), (1, set()))
        self.job(ledger, users)
        out, _, _ = self.job(ledger, users, dry=True)
        self.assertEqual((out["already_sent"], out.get("would_send")), (1, None))

    def test_records_unavailable_means_no_send(self):
        out, sent, _ = self.job(FakeLedger(broken=True), [("a", [R(id="e")], [])])
        self.assertEqual((out["failed"], sent), (1, []))


class SaveEmailNoDuplicateTests(unittest.TestCase):
    DUE = json.dumps({"due": True, "reminder": {"id": "netflix", "name": "Netflix", "date": "2026-11-30", "amount": 1, "cycle": "monthly", "daysLeft": 0}}).encode()

    def call(self, ledger, body=None, sender=None):
        s._hits.clear()
        sent = []
        status, out = s.process("POST", {"Authorization": "Bearer t"}, body or self.DUE, "1", env=BREVO,
                                sender_fn=sender or (lambda *a: sent.append(a[2]) or {"id": "m"}), lookup_fn=lambda k, t: USER, ledger=ledger)
        return status, out, sent

    def test_saving_twice_emails_once(self):
        ledger = FakeLedger()
        self.assertEqual(self.call(ledger)[2], ["user@example.com"])
        status, out, sent = self.call(ledger)
        self.assertEqual((status, out.get("already"), sent), (200, True, []))

    def test_job_and_save_share_the_same_record(self):
        ledger = FakeLedger()
        ledger.claim(s.sent_key("u1", "netflix", s.today_kyiv().isoformat(), "email"), {})
        self.assertEqual(self.call(ledger)[1].get("already"), True)

    def test_failed_send_releases_the_record(self):
        ledger = FakeLedger()
        def boom(*a):
            raise OSError("down")
        self.assertEqual(self.call(ledger, sender=boom)[0], 502)
        self.assertEqual(ledger.keys, set())

    def test_test_emails_are_not_limited(self):
        ledger, test = FakeLedger(), json.dumps({"reminder": {"id": "netflix", "name": "Netflix", "date": "2026-11-30"}}).encode()
        self.assertEqual(len(self.call(ledger, test)[2]) + len(self.call(ledger, test)[2]), 2)
        self.assertEqual(ledger.keys, set())

    def test_due_must_be_boolean(self):
        bad = json.dumps({"due": "yes", "reminder": {"name": "N", "date": "2026-11-30"}}).encode()
        self.assertEqual(self.call(FakeLedger(), bad)[0], 400)


if __name__ == "__main__":
    unittest.main()


class CurrencyTests(unittest.TestCase):
    def test_money_defaults_to_dollars_and_knows_euro_and_hryvnia(self):
        self.assertEqual(s.money_str(9.99), "$9.99")
        self.assertEqual(s.money_str(9.99, "EUR"), "€9.99")
        self.assertEqual(s.money_str(1999, "UAH"), "₴1,999.00")

    def test_email_uses_the_reminders_currency(self):
        r, err = s._validate({"reminder": {"name": "Netflix", "date": "2026-12-03", "amount": 279, "cycle": "monthly", "currency": "UAH"}})
        self.assertIsNone(err)
        self.assertIn("₴279.00", s.build_email(r)[1])

    def test_unknown_currency_is_rejected(self):
        _, err = s._validate({"reminder": {"name": "Netflix", "date": "2026-12-03", "currency": "GBP"}})
        self.assertEqual(err, "Unknown currency.")

    def test_reminders_from_before_currencies_are_in_dollars(self):
        users = d.merge_users({"a": {"currency": "EUR"}, "b": {}}, [("a", {"id": "x", "name": "N"}), ("b", {"id": "y", "name": "M"})])
        cur = {uid: rs[0]["currency"] for uid, rs, _ in users}
        self.assertEqual(cur, {"a": "USD", "b": "USD"})  # not the profile's main currency

    def test_email_in_ukrainian(self):
        r, err = s._validate({"reminder": {"name": "Megogo", "date": "2026-12-03", "amount": 99, "cycle": "monthly", "daysLeft": 5, "currency": "UAH", "lang": "uk"}})
        self.assertIsNone(err)
        subject, text, body = s.build_email(r)
        self.assertIn("Нагадування: Megogo — списання через 5 днів (3 грудня 2026)", subject)
        self.assertIn("₴99.00 / міс.", text)
        self.assertIn('lang="uk"', body)
        self.assertIn("Відкрити Renewal Reminder", body)

    def test_unknown_language_is_rejected(self):
        _, err = s._validate({"reminder": {"name": "N", "date": "2026-12-03", "lang": "de"}})
        self.assertEqual(err, "Unknown language.")

    def test_ukrainian_plurals(self):
        self.assertEqual([s.uk_days(n) for n in (1, 2, 5, 11, 21, 22)], ["1 день", "2 дні", "5 днів", "11 днів", "21 день", "22 дні"])

    def test_push_in_the_profiles_language(self):
        users = d.merge_users({"a": {"lang": "uk"}, "b": {}}, [("a", {"id": "x", "name": "Netflix", "amount": 7.99, "cycle": "monthly"}),
                                                              ("b", {"id": "y", "name": "Netflix", "amount": 7.99, "cycle": "monthly"})])
        rs = {uid: rs[0] for uid, rs, _ in users}
        self.assertEqual(d.notif_copy(rs["a"], 3), ("Netflix: списання через 3 дні", "Ще варте $7.99 на місяць? Хвилинка — і вирішено."))
        self.assertEqual(d.notif_copy(rs["b"], 1)[0], "Netflix renews tomorrow")   # profiles from before languages: English

    def test_daily_email_uses_the_reminders_language_currency_and_trial(self):
        subjects = []
        env = {**BREVO, "FIREBASE_SERVICE_ACCOUNT": "{}", "VAPID_PRIVATE_KEY": "k"}
        users = d.merge_users({"a": {"lang": "uk"}}, [("a", R(id="t", name="YouTube Premium", amount=99, currency="UAH", trial=True))])
        d.run(env=env, today=DailyJobTests.T, load_fn=lambda: users, lookup_fn=lambda ids: {"a": "a@x"},
              send_fn=lambda *a: subjects.append((a[3], a[4])), push_fn=lambda *a: None)
        subject, text = subjects[0]
        self.assertIn("пробний період YouTube Premium закінчується", subject)   # Ukrainian, as the profile
        self.assertIn("₴99.00", text)                                           # in hryvnias, not dollars

    def test_trial_counts_only_until_its_end_date(self):
        subjects = []
        env = {**BREVO, "FIREBASE_SERVICE_ACCOUNT": "{}", "VAPID_PRIVATE_KEY": "k"}
        rolled = R(id="t", name="Duolingo", date="2026-10-01", trial=True)   # trial ended in October; next charge is 1 December
        d.run(env=env, today=DailyJobTests.T, load_fn=lambda: [("a", [rolled], [])], lookup_fn=lambda ids: {"a": "a@x"},
              send_fn=lambda *a: subjects.append(a[3]), push_fn=lambda *a: None)
        self.assertIn("Duolingo renews", subjects[0])

    def test_free_trial_email_and_push(self):
        r, err = s._validate({"reminder": {"name": "Duolingo", "date": "2026-12-03", "amount": 12.99, "cycle": "monthly", "daysLeft": 1, "trial": True}})
        self.assertIsNone(err)
        subject, text, _ = s.build_email(r)
        self.assertIn("Reminder: your Duolingo free trial ends tomorrow", subject)
        self.assertIn("Then you pay: $12.99 / month", text)
        _, err = s._validate({"reminder": {"name": "N", "date": "2026-12-03", "trial": "yes"}})
        self.assertEqual(err, "trial must be true or false.")
        self.assertEqual(d.notif_copy({"name": "Duolingo", "amount": 12.99, "cycle": "monthly", "trial": True}, 1),
                         ("Duolingo: free trial ends tomorrow", "Then it’s $12.99 a month. Don’t need it? Cancel before the trial ends."))
        self.assertEqual(d.notif_copy({"name": "Duolingo", "amount": 99, "currency": "UAH", "cycle": "monthly", "trial": True, "lang": "uk"}, 2),
                         ("Duolingo: пробний період закінчується через 2 дні", "Далі — ₴99.00 на місяць. Не потрібно — скасуй до кінця пробного."))

    def test_daily_job_keeps_each_reminders_own_currency(self):
        users = d.merge_users({"a": {"currency": "EUR"}}, [("a", {"id": "x", "name": "N", "currency": "UAH"}),
                                                          ("a", {"id": "y", "name": "M"}), ("a", {"id": "z", "name": "K", "currency": "GBP"})])
        cur = {r["id"]: r["currency"] for _, rs, _ in users for r in rs}
        self.assertEqual(cur, {"x": "UAH", "y": "USD", "z": "USD"})  # own currency; none or unknown → dollars


class SchemaTests(unittest.TestCase):
    def test_app_saves_every_reminder_field_the_rules_allow(self):
        """cloud.js must send each field the database keeps (currency was once missing: hryvnias came back as dollars)."""
        import re as _re, pathlib
        root = pathlib.Path(__file__).resolve().parent.parent
        rules = (root / "firestore.rules").read_text()
        block = rules[rules.index("match /reminders/{reminderId}"):]
        allowed = set(_re.findall(r"'([A-Za-z]+)'", block[block.index("hasOnly(["):block.index("])")]))
        js = (root / "cloud.js").read_text()
        sent = set(_re.findall(r"'([A-Za-z]+)'", js[js.index("R_FIELDS = ["):js.index("];", js.index("R_FIELDS = ["))]))
        self.assertEqual(allowed - sent, {"updatedAt"})   # updatedAt is added by the save itself
        self.assertEqual(sent - allowed, set())


import lookup_service as lk  # noqa: E402


class FakeStore:
    def __init__(self, saved=None, counts=(1, 1)):
        self.saved, self.counts, self.put = saved, counts, {}
    def get_service(self, key, now):
        return self.saved
    def put_service(self, key, data, now):
        self.put[key] = data
    def count(self, uid, day):
        return self.counts


LK_FOUND = {"found": True, "name": "Mobbin", "official_site": "https://mobbin.com", "cancel_url": "https://mobbin.com/settings/billing",
         "category": "subscription", "plans": [{"name": "Pro", "price": 10, "currency": "USD", "cycle": "monthly"},
                                               {"name": "Bad", "price": -1, "currency": "USD", "cycle": "monthly"}],
         "price_note": "From the pricing page.", "source_url": "javascript:alert(1)"}
LK_ENV = {"ANTHROPIC_API_KEY": "k", "FIREBASE_SERVICE_ACCOUNT": "{}"}
LK_H = {"Authorization": "Bearer t"}
LK_USER = lambda key, tok: {"localId": "u1", "email": "a@x"}


class LookupTests(unittest.TestCase):
    def run_lookup(self, body, **kw):
        kw.setdefault("lookup_fn", LK_USER)
        kw.setdefault("store", FakeStore())
        return lk.process("POST", kw.pop("headers", LK_H), json.dumps(body).encode(), env=kw.pop("env", LK_ENV), **kw)

    def test_finds_cleans_and_saves(self):
        store = FakeStore()
        status, out = self.run_lookup({"query": "Mobbin", "currency": "UAH"}, store=store, claude_fn=lambda q, c, k: LK_FOUND)
        self.assertEqual(status, 200)
        svc = out["service"]
        self.assertEqual((svc["name"], svc["site"], svc["cancelUrl"]), ("Mobbin", "https://mobbin.com", "https://mobbin.com/settings/billing"))
        self.assertEqual([p["name"] for p in svc["plans"]], ["Pro"])          # impossible price dropped
        self.assertEqual(svc["source"], "")                                     # only https links survive
        self.assertIn("mobbin", store.put)                                      # saved for everyone after

    def test_saved_copy_needs_no_claude_call(self):
        def boom(*a):
            raise AssertionError("should not call Claude")
        status, out = self.run_lookup({"query": "mobbin"}, store=FakeStore(saved={"name": "Mobbin"}), claude_fn=boom)
        self.assertEqual((status, out["cached"]), (200, True))

    def test_needs_sign_in_key_and_limits(self):
        self.assertEqual(self.run_lookup({"query": "Mobbin"}, headers={})[0], 401)
        self.assertEqual(self.run_lookup({"query": "Mobbin"}, env={})[1].get("code"), "not_configured")
        self.assertEqual(self.run_lookup({"query": "x"})[0], 400)
        status, out = self.run_lookup({"query": "Mobbin"}, store=FakeStore(counts=(lk.PER_USER_DAY + 1, 1)), claude_fn=lambda *a: LK_FOUND)
        self.assertEqual((status, out["code"]), (429, "limit"))
        status, out = self.run_lookup({"query": "Mobbin"}, store=FakeStore(counts=(1, lk.ALL_USERS_DAY + 1)), claude_fn=lambda *a: LK_FOUND)
        self.assertEqual(status, 429)

    def test_free_search_needs_no_key_and_cleans_results(self):
        lk._free_cache.clear(); lk._free_hits.clear()
        fake = lambda url: [{"name": "Mobbin", "domain": "mobbin.com"}, {"name": "Mobbin dup", "domain": "mobbin.com"},
                            {"name": "Bad", "domain": "javascript:alert(1)"}, {"name": "Mobbing Madrid", "domain": "mobbingmadrid.org"}]
        status, out = lk.process("GET", {}, b"", env={}, query={"q": "Mobbin"}, ip="1.2.3.4", fetch_fn=fake)
        self.assertEqual(status, 200)
        self.assertEqual(out["results"], [{"name": "Mobbin", "site": "https://mobbin.com"}, {"name": "Mobbing Madrid", "site": "https://mobbingmadrid.org"}])
        self.assertEqual(lk.process("GET", {}, b"", env={}, query={"q": "x"}, ip="1.2.3.4")[0], 400)
        lk._free_hits["9.9.9.9"] = [__import__("time").time()] * lk.FREE_LIMIT
        self.assertEqual(lk.process("GET", {}, b"", env={}, query={"q": "Notion"}, ip="9.9.9.9", fetch_fn=fake)[0], 429)

    def test_tells_the_app_whether_it_is_set_up(self):
        self.assertEqual(lk.process("GET", {}, b"", env={}), (200, {"configured": False, "free": True}))
        self.assertEqual(lk.process("GET", {}, b"", env=LK_ENV), (200, {"configured": True, "free": True}))

    def test_nothing_found(self):
        status, out = self.run_lookup({"query": "qwertyzzz"}, claude_fn=lambda *a: {"found": False})
        self.assertEqual((status, out["service"]), (200, None))
        self.assertIsNone(lk.clean({"found": True, "name": "X", "official_site": "http://x.com"}))   # not https: rejected
