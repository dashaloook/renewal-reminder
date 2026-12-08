/* RenewDuck — interactive prototype (demo data only). React 18 + htm, no build step. */
const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = React;
const L = window.RRI18n; // languages: L.t(text), L.lang(), L.locale()
const html = htm.bind(L.h);
const pw = (n, w) => (L.lang() === 'uk' ? L.plural(n, ...L.W[w]) : n === 1 ? w : w + 's'); // word for a count: 1 reminder / 5 нагадувань
const R = window.RR;

// ---------- helpers ----------
// Money in the account's currency: US dollars by default; € and ₴ on request. Amounts are not converted —
// people enter them in their own currency.
const CURRENCIES = [['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['UAH', '₴', 'Hryvnia']];
let CUR = 'USD';
const curSym = (c = CUR) => (CURRENCIES.find((x) => x[0] === c) || CURRENCIES[0])[1];
const money = (n, cur) => curSym(cur) + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Short amount for tight spots (chart labels): no cents, thousands as "k" from 10,000 — $3,448 · ₴138.2k.
const moneyShort = (n, cur) => { const v = Math.round(Number(n || 0)); return curSym(cur) + (v >= 10000 ? (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k' : v.toLocaleString('en-US')); };
// Notification wording (same rules as the server's daily job, api/daily_reminders.py).
const notifCopy = (r, followUp) => {
  const n = R.daysUntil(r.date); const name = r.name;
  if (followUp) return { title: L.t(`Time to decide on ${name}`), body: L.t('You asked us to remind you today. It only takes a moment.') };
  const when = n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  if (r.trial) { const perT = perPhrase(r.cycle); return { title: L.t(`${name}: free trial ends ${when}`), body: `${Number(r.amount) > 0 ? L.t(`Then it’s ${rMoney(r)}${perT}.`) + ' ' : ''}${L.t('Don’t need it? Cancel before the trial ends.')}` }; }
  if (r.category === 'document') return { title: L.t(`${name} expires ${when}`), body: L.t(n <= 0 ? 'Check what you need to renew it.' : 'Start renewing it now, so it doesn’t run out.') };
  const per = perPhrase(r.cycle);
  const ask = Number(r.amount) > 0 ? `Still worth ${rMoney(r)}${per}?` : 'Still need it?';
  return { title: L.t(`${name} renews ${when}`), body: `${L.t(ask)} ${L.t(n <= 0 ? 'Decide before you’re charged.' : n === 1 ? 'Decide before tomorrow’s charge.' : 'Take a moment to decide.')}` };
};
const remindTxt = (n) => (n === 0 ? 'on the day' : `${n} ${n === 1 ? 'day' : 'days'} before`);
// Text where letters were replaced by “?” or “�” (copied from an app that lost them).
const isPhone = () => { try { return matchMedia('(max-width: 860px)').matches; } catch (e) { return false; } };
const garbled = (t) => /\?{3,}|\uFFFD/.test(t || '');
const fmt = (s, opts) => { const d = R.parse(s); return L.date(d, opts || (d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' })); };
const rel = (n) => n < -1 ? `${-n} days ago` : n === -1 ? 'Yesterday' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
const tone = (n) => n <= 2 ? 'red' : n <= 7 ? 'amber' : 'neutral';
const cat = (id) => R.CATEGORIES.find((c) => c.id === id) || R.CATEGORIES[0];
const unitWord = (n, unit) => `${n} ${n === 1 ? unit : unit + 's'}`;
// Custom intervals (every:4:week) read "Every 4 weeks" and "/ 4 weeks"; the rest come from R.CYCLES.
const cyc = (id) => { const s = R.CUSTOM_RE.test(id || '') ? R.cycleSpan(id) : null; return s ? { id, label: `Every ${unitWord(s.n, s.unit)}`, per: unitWord(s.n, s.unit) } : R.CYCLES.find((c) => c.id === id) || R.CYCLES[1]; };
// " a month", " every 4 weeks" — after a price in notifications.
const perPhrase = (c) => { const s = R.CUSTOM_RE.test(c || '') ? R.cycleSpan(c) : null; return s ? ` every ${unitWord(s.n, s.unit)}` : ({ weekly: ' a week', monthly: ' a month', quarterly: ' a quarter', yearly: ' a year' })[c] || ''; };
let QS = new URLSearchParams(location.search).get('state'); // empty | loading | error (also switchable from the profile menu)
const DEMO_USER = { ...window.RR.USER };
const LS_KEY = 'renewal-reminder-demo-v1';
// Older saved demos have no links yet: fill them in from the service templates (by name) once.
const load = () => { try { const s = JSON.parse(localStorage.getItem(LS_KEY)); if (!(s && Array.isArray(s.reminders))) return null; s.reminders = s.reminders.map((r) => (r.link === undefined ? { ...r, link: (R.TEMPLATES.find((t) => t.name === r.name) || {}).url || '' } : r)); return s; } catch (e) { return null; } };
const save = (s) => { try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) { /* storage unavailable: keep in memory */ } };
const freshState = () => ({ reminders: R.seedReminders(), notif: false, bannerDismissed: false, stats: { ...R.SEED_STATS }, onboarded: false, authed: false, account: 'demo', user: null, loadFail: false });
const uid = () => Math.random().toString(36).slice(2, 9);
const rMoney = (r) => money(r.amount, R.curOf(r)); // an amount in the reminder's own currency
// The same amount in the main currency ("≈ $17.77"), only when the reminder uses another currency.
const approx = (r) => (Number(r.amount) && R.curOf(r) !== CUR ? `≈ ${money(R.inMain(r))}` : '');
const amountLine = (r) => r.amount ? `${rMoney(r)}${cyc(r.cycle).per ? ' / ' + cyc(r.cycle).per : ''}${approx(r) ? ` (${approx(r)})` : ''}` : 'No cost';

// ---------- icons (Lucide paths) ----------
const P = {
  scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  'calendar-plus': '<path d="M16 19h6"/><path d="M16 2v4"/><path d="M19 16v6"/><path d="M21 12.6V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.5"/><path d="M3 10h18"/><path d="M8 2v4"/>',
  'bell-ring': '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/>',
  'circle-x': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  dumbbell: '<path d="m6.5 6.5 11 11"/><path d="m21 21-1-1"/><path d="m3 3 1 1"/><path d="m18 22 4-4"/><path d="m2 6 4-4"/><path d="m3 10 7-7"/><path d="m14 21 7-7"/>',
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/>',
  droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  smartphone: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  'id-card': '<path d="M16 10h2"/><path d="M16 14h2"/><path d="M6.17 15a3 3 0 0 1 5.66 0"/><circle cx="9" cy="11" r="2"/><rect x="2" y="5" width="20" height="14" rx="2"/>',
  passport: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 17h6"/>',
  'heart-pulse': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/>',
  house: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .71-1.53l7-6a2 2 0 0 1 2.58 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  'shield-plain': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  'credit-card': '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/>',
  tv: '<path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>',
  'bell-off': '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  'calendar-today': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><rect x="10" y="14" width="4" height="4" rx="1" fill="currentColor" stroke="none"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>', 'panel-close': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>', 'panel-open': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>', 'chevron-left': '<path d="m15 18-6-6 6-6"/>', 'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M10.7 5.1A10 10 0 0 1 12 5c7 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6C3.6 8.5 2 12 2 12s3 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  hourglass: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/><path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', 'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>', mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  trash: '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  note: '<path d="M8 2v4"/><path d="M12 2v4"/><path d="M16 2v4"/><path d="M11 22H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5"/><path d="M4 9h16"/><path d="M8 13h6"/><path d="M8 17h3"/><path d="M21.4 14.6a1.5 1.5 0 0 0-2.1-2.1L14 17.8V20h2.2z"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  rows: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M21 9H3"/><path d="M21 15H3"/>',
  filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  range: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M17 14h-6"/><path d="M13 18H7"/>',
};
// Every group of choices (role="radiogroup": chips, tabs, plans…) works like real radio buttons (WAI-ARIA):
// Tab stops once per group, on the chosen option; arrow keys move and choose; Home/End jump to the ends.
(function rovingRadios() {
  const radios = (g) => [...g.querySelectorAll('[role="radio"]')].filter((r) => r.closest('[role="radiogroup"]') === g);
  const usable = (r) => !r.disabled && r.getAttribute('aria-disabled') !== 'true';
  const sync = () => document.querySelectorAll('[role="radiogroup"]').forEach((g) => {
    const rs = radios(g); if (!rs.length) return;
    const on = rs.find((r) => r.getAttribute('aria-checked') === 'true' && usable(r)) || rs.find(usable);
    rs.forEach((r) => { const t = r === on ? '0' : '-1'; if (r.getAttribute('tabindex') !== t) r.setAttribute('tabindex', t); });
  });
  const start = () => {
    sync();
    new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'disabled'] });
    document.addEventListener('keydown', (e) => {
      const r = e.target.closest && e.target.closest('[role="radio"]'); if (!r || e.altKey || e.ctrlKey || e.metaKey) return;
      const g = r.closest('[role="radiogroup"]'); if (!g) return;
      const rs = radios(g).filter(usable); const i = rs.indexOf(r); if (i < 0) return;
      const k = e.key; let j = null;
      if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % rs.length;
      else if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i - 1 + rs.length) % rs.length;
      else if (k === 'Home') j = 0; else if (k === 'End') j = rs.length - 1;
      if (j === null) return;
      e.preventDefault(); rs[j].focus(); if (rs[j].getAttribute('aria-checked') !== 'true') rs[j].click();
    });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

// The app's mark: the duck's face (from the Figma illustration). Decorative — the name next to it says what it is.
const DuckMark = ({ size = 32 }) => html`<span class="brand-mark" style=${{ width: size, height: size }} aria-hidden="true"><picture><source type="image/webp" srcset="logo-renewduck.webp" /><img src="logo-renewduck.png" width=${size} height=${size} alt="" /></picture></span>`;
// The app name and mark take you to the dashboard, as in most apps.
const homeLink = (e) => { e.preventDefault(); go('dashboard'); };
const Icon = ({ n, c = '', label, style }) => html`<svg class=${'icon ' + c} style=${style} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden=${label ? undefined : 'true'} role=${label ? 'img' : undefined} aria-label=${label} dangerouslySetInnerHTML=${{ __html: P[n] || '' }}></svg>`;

// Real accounts (Firebase): signed in with Google or with email + password.
const isCloud = (a) => a === 'google' || a === 'email';
// New reminders: real accounts get Email by default (works even when the browser is closed); the demo can't receive email, so it uses Browser.
const defaultChannel = () => (R.CLOUD_ACCOUNT ? 'email' : 'browser');
const Demo = () => R.CLOUD_ACCOUNT ? null : html`<span class="demo-tag" role="note" title="Demo mode: all data is for demonstration" aria-label="Demo mode: all data is for demonstration">Demo</span>`;
const ServiceLink = ({ r }) => r.link
  ? html`<a class="link" href=${r.link} target="_blank" rel="noopener noreferrer" aria-label=${`Cancel on ${hostOf(r.link)} (opens in a new tab)`}>Cancel on ${hostOf(r.link)}<${Icon} n="external" c="xs" /></a>`
  : html`<a class="link" href=${'#/edit/' + r.id}>Add a cancel link<${Icon} n="plus" c="xs" /></a>`;
// Real brand logos for well-known services (logos/, from Simple Icons, CC0); everything else keeps its letter.
const BRANDS = [[/^netflix/, 'netflix'], [/^spotify/, 'spotify'], [/^(chatgpt|openai)/, 'chatgpt'], [/^claude/, 'claude'], [/^icloud/, 'icloud'],
  [/^youtube/, 'youtube'], [/^amazon prime|^prime video/, 'amazonprime'], [/^adobe/, 'adobe'], [/^telegram/, 'telegram'],
  [/^meta verified|^instagram|^facebook/, 'meta'], [/^x premium|^twitter|^x \(/, 'x'], [/^snapchat/, 'snapchat'], [/^google one/, 'googleone'],
  [/^apple music/, 'applemusic'], [/^apple/, 'apple']];
const brandOf = (name) => { const n = String(name || '').trim().toLowerCase(); const b = BRANDS.find(([re]) => re.test(n)); return b ? b[1] : null; };
// No brand logo? A fitting icon by keywords in the name, else by category (unknown subscriptions keep their letter).
const TOPICS = [[/megogo|sweet\.?tv|kyivstar|\btv\b|streaming/, 'tv'], [/\btax|\bvat\b|accountant|bookkeep/, 'receipt'], [/passport|visa/, 'passport'], [/\bgym|fitness|\bsports?\b|yoga|pilates|swim/, 'dumbbell'], [/internet|wi-?fi|broadband|fibre|fiber/, 'wifi'], [/water/, 'droplet'],
  [/electric|power|energy|\bgas\b|heating/, 'zap'], [/phone|mobile|\bsim\b|cellular/, 'smartphone'], [/car\b|vehicle|parking|\bauto|inspection|\bmot\b/, 'car'],
  [/licen[cs]e|driver|\bid\b|identity/, 'id-card'], [/health|medical|dental|doctor|clinic/, 'heart-pulse'],
  [/rent|mortgage|home|house|flat|apartment/, 'house']];
const TOPIC_COLOR = { tv: '#C2255C', dumbbell: '#E8590C', wifi: '#1971C2', droplet: '#0C8599', zap: '#E67700', smartphone: '#6741D9', car: '#2F9E44',
  'id-card': '#7048E8', passport: '#364FC7', 'heart-pulse': '#E03131', house: '#2B8A3E', receipt: '#087F5B', 'shield-plain': '#1864AB', 'credit-card': '#3B5BDB', 'file-text': '#495057' };
const CAT_ICON = { payment: 'credit-card', insurance: 'shield-plain', document: 'file-text', household: 'house' };
const topicOf = (r) => { const n = String(r.name || '').toLowerCase(); const t = TOPICS.find(([re]) => re.test(n)); return t ? t[1] : CAT_ICON[r.category] || null; };
const nameTopic = (r) => { const n = String(r.name || '').toLowerCase(); const t = TOPICS.find(([re]) => re.test(n)); return t ? t[1] : null; };
// Logos from the internet that look the same on every device (not only where the service was added):
// the known service's site, the reminder's own link, or a free lookup by the exact name (remembered on the device).
const LOGO_KEY = 'rr-logos'; let logoSites = {}; try { logoSites = JSON.parse(localStorage.getItem(LOGO_KEY) || '{}') || {}; } catch (e) { /* ok */ }
const logoAsked = new Set(); const logoSubs = new Set();
const normName = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/g, '');
const askLogo = (name) => {
  const k = normName(name); if (k.length < 3 || k in logoSites || logoAsked.has(k) || !window.RRApi || !window.RRApi.searchServices) return;
  logoAsked.add(k);
  window.RRApi.searchServices(String(name).trim()).then((items) => {
    if (!items.length) return; // nothing came back (maybe offline): ask again next time
    const hit = items.find((w) => normName(w.name) === k); logoSites[k] = hit ? hit.site : '';
    try { localStorage.setItem(LOGO_KEY, JSON.stringify(logoSites)); } catch (e) { /* ok */ }
    logoSubs.forEach((f) => f());
  });
};
const webLogo = (r) => {
  const t = tplFor(r) || {}; if (r.logo || t.logo) return r.logo || t.logo; if (t.site) return favicon(t.site);
  if (nameTopic(r)) return null;                                     // gym, taxes, internet…: the meaning icon says more
  if (r.link && hostOf(normUrl(r.link) || '')) return favicon(normUrl(r.link));
  const k = normName(r.name); if (logoSites[k]) return favicon(logoSites[k]);
  if (!(k in logoSites)) askLogo(r.name);
  return null;
};
function Logo({ r, size = '' }) {
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((x) => x + 1); logoSubs.add(f); return () => { logoSubs.delete(f); }; }, []);
  const b = brandOf(r.name); const web = b ? null : webLogo(r); const ic = b || web ? null : topicOf(r);
  return web ? html`<span class=${`logo ${size} brand-logo`} aria-hidden="true"><img src=${web} alt="" width="24" height="24" loading="lazy" referrerpolicy="no-referrer" /></span>`
    : b ? html`<span class=${`logo ${size} brand-logo`} aria-hidden="true"><img src=${`logos/${b}.svg`} alt="" width="24" height="24" loading="lazy" /></span>`
    : ic ? html`<span class=${`logo ${size} topic-logo`} style=${{ color: TOPIC_COLOR[ic] || 'var(--brand)' }} aria-hidden="true"><${Icon} n=${ic} /></span>`
    : html`<span class=${`logo ${size} tone-${r.tone || 'lavender'}`} aria-hidden="true">${(r.name || '?').trim().charAt(0).toUpperCase()}</span>`;
}
const UrgBadge = ({ r }) => { const n = R.daysUntil(r.date); const t = r.status === 'cancelled' ? 'neutral' : tone(n);
  return html`<span class=${'badge t-' + t}><${Icon} n=${t === 'red' ? 'alert' : 'clock'} />${r.category === 'document' && n >= 0 ? (n === 0 ? 'Expires today' : rel(n)) : rel(n)}</span>`; };
const StatusBadge = ({ r }) => {
  const m = { active: ['neutral', 'Active', null], unfinished: ['brand', 'Unfinished decision', 'hourglass'], kept: ['green', 'Kept', 'check'], cancelled: ['neutral', 'Cancelled', 'x'] }[r.status];
  return html`<span class=${'badge t-' + m[0]}>${m[2] && html`<${Icon} n=${m[2]} />`}${m[1]}</span>`;
};
const Btn = ({ v = 'primary', sm, icon, iconR, children, loading, full, ...p }) => html`<button type="button" ...${p} class=${`btn ${v} ${sm ? 'sm' : ''} ${full ? 'full' : ''} ${p.class || ''}`} disabled=${loading || p.disabled} aria-busy=${loading ? 'true' : undefined}>${loading ? html`<span class="spinner" aria-hidden="true"></span>` : icon && html`<${Icon} n=${icon} c=${sm ? 's' : ''} />`}${children}${iconR && !loading && html`<${Icon} n=${iconR} c=${sm ? 's' : ''} />`}</button>`;
const Skel = ({ w = '100%', h = 16, style = {} }) => html`<div class="skel" style=${{ width: w, height: h, ...style }} aria-hidden="true"></div>`;

// focus management + Esc for overlays
function useOverlay(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current; const f = el && el.querySelector('[data-autofocus], button, input, [tabindex]'); f && f.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab' && el) { const els = [...el.querySelectorAll('button:not([disabled]), input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')]; if (!els.length) return; const first = els[0], last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); prev && prev.focus && prev.focus(); };
  }, []);
  return ref;
}
function useCompact() { const [c, setC] = useState(() => innerHeight < 860); useEffect(() => { const f = () => setC(innerHeight < 860); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []); return c; }
function useLoading(key) { const [l, setL] = useState(true); useEffect(() => { setL(true); if (QS === 'loading') return; const t = setTimeout(() => setL(false), 600 + Math.random() * 300); return () => clearTimeout(t); }, [key]); return l; }

// ---------- routing ----------
const getRoute = () => (location.hash.replace(/^#\/?/, '') || '').split('/');
function useRoute() { const [r, setR] = useState(getRoute()); useEffect(() => { const f = () => { setR(getRoute()); window.scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return r; }
// Links: accept "netflix.com/cancelplan" or a full URL; only http(s) with a real host is allowed.
const normUrl = (v) => { v = (v || '').trim(); if (!v) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v; try { const u = new URL(v); return (/^https?:$/.test(u.protocol) && u.hostname.includes('.')) ? u.href : null; } catch (e) { return null; } };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
// The service's official site next to a search suggestion (apple.com ↗). Opens in a new tab without picking the suggestion.
const SiteLink = ({ t }) => (t && t.site ? html`<a class="lb-site" href=${t.site} target="_blank" rel="noopener" tabindex="-1" title=${`${t.name} — official site`}
  onMouseDown=${(e) => { e.preventDefault(); e.stopPropagation(); }} onClick=${(e) => e.stopPropagation()}>${hostOf(t.site)}<${Icon} n="external" c="xs" /></a>` : null);
// The online lookup appears only once the server has it set up (ANTHROPIC_API_KEY), never as a feature that can't work.
function useLookupReady() {
  const [ok, setOk] = useState(false);
  useEffect(() => { let on = true; if (window.RRApi && window.RRApi.lookupReady) window.RRApi.lookupReady().then((v) => { if (on) setOk(v); }); return () => { on = false; }; }, []);
  return ok;
}
// The service a reminder is for (same name as a known one), so searching "apple" also finds your iCloud+.
const tplFor = (r) => R.TEMPLATES.find((t) => t.name.toLowerCase() === String(r.name || '').trim().toLowerCase());
// Services found on the internet (/api/lookup_service) become templates like the built-in ones, so plans,
// prices, the cancel link and the logo work the same. Remembered on this device.
const ONLINE_KEY = 'rr-online';
const favicon = (site) => { const h = hostOf(site); return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=64` : ''; };
const onlineTpl = (s) => {
  const base = (s.plans[0] || {}).currency || 'USD'; const plans = s.plans.filter((p) => p.currency === base);
  return { name: s.name, group: 'Online', url: s.cancelUrl || s.site, site: s.site, category: s.category || 'subscription', cycle: (plans[0] || {}).cycle || 'monthly', tone: 'lavender',
    base, prices: { [base]: (plans[0] || {}).price || 0 }, plans: plans.length > 1 ? plans.map((p) => [p.name, { [base]: p.price }, p.cycle]) : undefined,
    online: true, logo: favicon(s.site), note: s.note || '', source: s.source || '' };
};
const addOnline = (s) => {
  const t = onlineTpl(s); const i = R.TEMPLATES.findIndex((x) => x.name.toLowerCase() === t.name.toLowerCase());
  if (i >= 0) { if (R.TEMPLATES[i].online) R.TEMPLATES[i] = t; else return R.TEMPLATES[i]; } else R.TEMPLATES.push(t);
  try { const all = JSON.parse(localStorage.getItem(ONLINE_KEY) || '{}'); all[t.name.toLowerCase()] = s; localStorage.setItem(ONLINE_KEY, JSON.stringify(all)); } catch (e) { /* ok */ }
  return t;
};
try { Object.values(JSON.parse(localStorage.getItem(ONLINE_KEY) || '{}')).forEach((s) => { if (s && s.name && s.site && Array.isArray(s.plans) && !R.TEMPLATES.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) R.TEMPLATES.push(onlineTpl(s)); }); } catch (e) { /* ok */ }
const go = (p) => { location.hash = '#/' + p; };
// Set by the reminder form while it has unsaved input: leaving through the sidebar, bottom bar, logo or Log out asks first.
let leaveGuard = null;
const guardLeave = (fn) => (leaveGuard ? leaveGuard(fn) : fn());

// =====================================================================
function App() {
  const [state, setState] = useState(() => { const s = load(); return s ? { ...s, reminders: R.rollForward(s.reminders) } : freshState(); });
  const [toast, setToast] = useState(null);
  const [, setRatesTick] = useState(0);  // redraw when today's exchange rates arrive
  useEffect(() => { const f = () => setRatesTick((t) => t + 1); window.addEventListener('rr-rates', f); return () => window.removeEventListener('rr-rates', f); }, []);
  const [drawer, setDrawer] = useState(null);
  const [later, setLater] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [delAccount, setDelAccount] = useState(false);
  const [added, setAdded] = useState(null); // { id, date, phase: 'popup' | 'new' } — the reminder that was just created
  const [, bump] = useState(0);
  const route = useRoute();
  useEffect(() => { save(state); }, [state]);
  // ---- Real accounts (Firebase). Only active when firebase-config.js has a config.
  const cloud = window.RRCloud && window.RRCloud.enabled ? window.RRCloud : null;
  const cloudUid = isCloud(state.account) && state.user ? state.user.uid : null;
  const cloudReady = useRef(false); // true once this user's data came from the cloud, so we never overwrite it with an empty list
  const saveErr = useRef(false);
  // What the cloud currently has for each reminder (id → reminder). Saves write only the difference.
  const synced = useRef(new Map());
  const [liveTick, setLiveTick] = useState(0); // bumps when the cloud data is (re)loaded, to (re)start live sync
  const markSynced = (d) => { synced.current = new Map(((d && d.reminders) || []).map((r) => [r.id, r])); setLiveTick((n) => n + 1); };
  const cloudFields = (d) => ({ reminders: R.rollForward((d && d.reminders) || []), stats: (d && d.stats) || { onTime: 0, total: 0 }, onboarded: !!(d && d.onboarded), notif: !!(d && d.notif), bannerDismissed: !!(d && d.bannerDismissed) });
  // After a reload: confirm the Google session is still valid and refresh the data from the cloud.
  useEffect(() => cloud ? cloud.onUser(async (u) => {
    const s = load(); if (!s || !isCloud(s.account)) return;
    if (!u || (s.user && s.user.uid !== u.uid)) { cloudReady.current = false; setState((x) => (isCloud(x.account) ? { ...freshState() } : x)); return; }
    try { const d = await cloud.load(u.uid); markSynced(d); cloudReady.current = true; setState((x) => (isCloud(x.account) ? { ...x, ...cloudFields(d), user: u, loadFail: false } : x)); }
    catch (e) { setState((x) => ({ ...x, loadFail: true })); }
  }) : undefined, []);
  // The message matches the cause: no connection, or the account refused the change (it isn't the person's connection then).
  const saveFailed = (e) => { if (!saveErr.current) { saveErr.current = true; const denied = e && e.code === 'permission-denied';
    console.error('[sync] save failed', e && (e.code || e.message));
    showToast('Couldn’t save to your account', denied ? 'Your account didn’t accept this change. It’s kept on this device. Reload the page and try again; if it keeps happening, tell us.' : 'Check your connection. Changes stay on this device and sync when you’re back online.', null, null, 'error'); } };
  // Save settings/stats (debounced).
  useEffect(() => {
    if (!cloud || !cloudUid || !state.authed || !cloudReady.current) return;
    const t = setTimeout(() => { cloud.saveProfile(cloudUid, state).then(() => { saveErr.current = false; }).catch(saveFailed); }, 600);
    return () => clearTimeout(t);
  }, [state.stats, state.onboarded, state.notif, state.bannerDismissed, cloudUid, state.authed]);
  // Save reminders (debounced): only the ones that changed on this device are written or deleted,
  // so another device's edits to other reminders are never overwritten.
  useEffect(() => {
    if (!cloud || !cloudUid || !state.authed || !cloudReady.current) return;
    const t = setTimeout(() => { cloud.syncReminders(cloudUid, state.reminders, synced.current).then(() => { saveErr.current = false; }).catch(saveFailed); }, 600);
    return () => clearTimeout(t);
  }, [state.reminders, cloudUid, state.authed]);
  // Live: changes made on other devices appear here right away.
  useEffect(() => {
    if (!cloud || !cloudUid || !cloudReady.current) return;
    return cloud.watchReminders(cloudUid, (changes) => {
      const fresh = changes.filter((c) => (c.type === 'delete' ? synced.current.has(c.id) : !(synced.current.has(c.id) && cloud.sameReminder(synced.current.get(c.id), c.reminder))));
      if (!fresh.length) return;
      fresh.forEach((c) => (c.type === 'delete' ? synced.current.delete(c.id) : synced.current.set(c.id, c.reminder)));
      setState((x) => {
        if (!isCloud(x.account)) return x;
        let list = x.reminders;
        fresh.forEach((c) => {
          if (c.type === 'delete') list = list.filter((r) => r.id !== c.id);
          else { const r = R.rollForward([c.reminder])[0]; list = list.some((o) => o.id === c.id) ? list.map((o) => (o.id === c.id ? r : o)) : [...list, r]; }
        });
        return { ...x, reminders: list };
      });
    });
  }, [cloudUid, liveTick]);
  // After any real sign-in: load this person's reminders and open the app.
  const enterCloud = async (u) => {
    if (!u) return;
    const d = await cloud.load(u.uid);
    markSynced(d);
    cloudReady.current = true;
    setState((s) => ({ ...freshState(), ...cloudFields(d), account: u.provider, user: u, authed: true, loadFail: false }));
    go(d && d.onboarded ? 'dashboard' : 'onboarding');
  };
  const auth = cloud ? {
    google: async () => enterCloud(await cloud.signInWithGoogle()),
    logIn: async (email, pw) => enterCloud(await cloud.signInWithEmail(email, pw)),
    signUp: async (email, pw, name) => enterCloud(await cloud.signUpWithEmail(email, pw, name)),
    reset: (email) => cloud.resetPassword(email),
    resendVerification: () => cloud.resendVerification(),
    friendly: cloud.friendly,
  } : null;
  // Demo state switcher (same as ?state=loading|empty|error in the URL, but available from the profile menu)
  const setDemo = (s) => {
    QS = s || null;
    try { const u = new URL(location.href); if (s) u.searchParams.set('state', s); else u.searchParams.delete('state'); history.replaceState(null, '', u.toString()); } catch (e) { /* ok */ }
    setDrawer(null); setLater(null); setConfirm(null); bump((n) => n + 1);
  };
  useEffect(() => { if (route[0] !== 'reminders') setAdded(null); }, [route[0]]);

  Object.assign(R.USER, { photo: '' }, state.user || DEMO_USER);
  R.CLOUD_ACCOUNT = isCloud(state.account);
  CUR = CURRENCIES.some((c) => c[0] === state.currency) ? state.currency : 'USD'; window.RR_CUR = CUR; R.setMain(CUR);
  if ((state.lang === 'uk' || state.lang === 'en') && state.lang !== L.lang()) L.setLang(state.lang);
  useEffect(() => { if (state.authed && !state.lang) update(() => ({ lang: L.lang() })); }, [state.authed, state.lang]);
  // One-time fix (30 Nov 2026): on 27 Nov, switching the main currency marked older reminders (whose
  // amounts were typed in dollars) with the previous main currency, e.g. iCloud+ "₴2.99". Put those
  // back to dollars: reminders created before 28 Nov, marked ₴ or €, and not edited since.
  useEffect(() => {
    if (!state.authed || !state.reminders.length) return;
    let done = false; try { done = localStorage.getItem('rr-fix-cur-1') === '1'; } catch (e) { /* ok */ }
    if (done) return;
    const created = (r) => ((r.history || []).find((h) => h.type === 'created') || (r.history || [])[0] || {}).date || '';
    const edited = (r) => (r.history || []).some((h) => h.type === 'edited' && h.date >= '2026-11-27');
    const wrong = (r) => r.currency && r.currency !== 'USD' && created(r) && created(r) < '2026-11-28' && !edited(r);
    if (state.reminders.some(wrong)) update((s) => ({ reminders: s.reminders.map((r) => (wrong(r) ? { ...r, currency: 'USD' } : r)) }));
    try { localStorage.setItem('rr-fix-cur-1', '1'); } catch (e) { /* ok */ }
  }, [state.authed, state.reminders.length]);
  const reminders = QS === 'empty' ? [] : state.reminders;
  // Notifications count as "on" only if the browser really allows them on this device.
  const pushApi = window.RRPush;
  // On = this account turned notifications on AND this browser allows them. Each account chooses for
  // itself: a new account starts off, even if the browser allowed them for someone before (then
  // "Allow notifications" turns them on at once, without asking the browser again).
  // Blocked = the person said "Block" in the browser, so a button can't help — we explain how to unblock.
  const notifPerm = pushApi ? pushApi.permission() : 'unsupported';
  const notifOn = !!state.notif && notifPerm === 'granted';
  const view = { ...state, reminders, notif: notifOn, notifBlocked: notifPerm === 'denied' };
  const update = (fn) => setState((s) => ({ ...s, ...fn(s) }));

  // reopen = the reminder whose details were open when the action happened; Undo opens it again.
  const showToast = (title, desc, undoSnapshot, reopen, kind) => {
    const id = uid(); setToast({ id, title, desc, undo: undoSnapshot, reopen: reopen || null, kind: kind || 'ok' });
    setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 6000);
  };
  // Undo puts you back where you were: the change is reverted, and if you acted from a reminder's
  // details, those details open again so you can choose differently. Otherwise nothing stays open.
  const undo = () => { if (toast && toast.undo) { setState((s) => ({ ...s, ...toast.undo })); setLater(null); setConfirm(null); setDrawer(toast.reopen || null); setToast(null); } };

  const decide = (id, status) => {
    const snap = { reminders: state.reminders, stats: state.stats };
    const r = state.reminders.find((x) => x.id === id);
    const onTime = R.daysUntil(r.date) >= 0 && !R.missedCharge(r);
    update((s) => ({
      reminders: s.reminders.map((x) => x.id !== id ? x : { ...x, status, reason: '', followUp: '', history: [...x.history, { type: status, date: R.iso(R.today()), text: status === 'cancelled' ? 'Decided: I cancelled it' : 'Decided: Keep it' }] }),
      stats: { onTime: s.stats.onTime + (onTime ? 1 : 0), total: s.stats.total + 1 },
    }));
    showToast(`${r.name}: ${status === 'cancelled' ? 'marked as cancelled' : 'kept'}`, 'Totals updated. You can undo for 6 seconds.', snap, drawer === id ? id : null);
  };
  // Fixing a decision made by mistake (cancelled ↔ still paying). Not a new decision, so the "decided on time" stats stay.
  const changeDecision = (id, status) => {
    const snap = { reminders: state.reminders };
    const r = state.reminders.find((x) => x.id === id);
    update((s) => ({ reminders: s.reminders.map((x) => x.id !== id ? x : R.rollForward([{ ...x, status, reason: '', followUp: '', history: [...x.history, { type: status, date: R.iso(R.today()), text: status === 'cancelled' ? 'Changed: I cancelled it' : 'Changed: I still pay for it' }] }])[0]) }));
    showToast(status === 'cancelled' ? `${r.name}: marked as cancelled` : `${r.name}: back in your reminders`, status === 'cancelled' ? 'Totals updated. You can undo for 6 seconds.' : 'It counts in your totals again. You can undo for 6 seconds.', snap, drawer === id ? id : null);
  };
  const postpone = (id, reason, note, followUp, silent) => {
    const r = state.reminders.find((x) => x.id === id);
    update((s) => ({ reminders: s.reminders.map((x) => x.id !== id ? x : { ...x, status: 'unfinished', reason, followUp, note: note || x.note, history: [...x.history, { type: 'postponed', date: R.iso(R.today()), text: `Postponed because: ${reason}` }] }) }));
    showToast(silent ? `${r.name} saved as “Decide later”` : `${r.name}: we’ll remind you on ${fmt(followUp)}`, silent ? 'It stays in Unfinished decisions so it won’t get lost.' : `Reason saved: ${reason}.`, null);
  };
  const remove = (id) => {
    const snap = { reminders: state.reminders };
    const r = state.reminders.find((x) => x.id === id);
    update((s) => ({ reminders: s.reminders.filter((x) => x.id !== id) })); setDrawer(null);
    showToast(`${r.name} reminder deleted`, 'Your subscription itself was not changed.', snap, drawer === id ? id : null);
  };
  const upsert = (rec) => update((s) => {
    const exists = s.reminders.some((x) => x.id === rec.id);
    return { reminders: exists ? s.reminders.map((x) => (x.id === rec.id ? { ...x, ...rec, history: [...x.history, { type: 'edited', date: R.iso(R.today()), text: 'Edited' }] } : x)) : [...s.reminders, rec] };
  });
  const reset = () => { const f = freshState(); setState({ ...f, onboarded: true, authed: true }); setDrawer(null); if (QS) setDemo(null); showToast('Demo reset', 'All demo data is back to the start.', null); go('dashboard'); };
  // Sign in: the demo account (alex@example.com / "Try the demo") has sample data; any other email is a brand-new, empty account.
  // `offline@example.com` simulates a failed first load (Try again recovers).
  const signIn = (account, email) => {
    setState((s) => {
      const isNew = account === 'new';
      // Returning to the same non-demo account: keep its data and don't show onboarding again. The demo account replays it every time.
      if (s.account === account && (!isNew || (s.user && s.user.email.toLowerCase() === (email || '').toLowerCase()))) return { ...s, authed: true, onboarded: isNew ? s.onboarded : false, loadFail: /^offline@/i.test(email || '') };
      const local = (email || 'you').split('@')[0].replace(/[._-]+/g, ' ').trim() || 'you';
      const name = local.replace(/\b\w/g, (c) => c.toUpperCase());
      const user = isNew ? { name, first: name.split(' ')[0], email, initials: name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() } : null;
      // A different account always starts from its own data: demo = sample data, new = nothing at all.
      return { ...freshState(), notif: s.notif, bannerDismissed: false, account, user, authed: true, onboarded: false, loadFail: /^offline@/i.test(email || ''),
        ...(isNew ? { reminders: [], stats: { onTime: 0, total: 0 } } : {}) };
    });
    const returning = account === 'new' && state.account === 'new' && state.onboarded && state.user && state.user.email.toLowerCase() === (email || '').toLowerCase();
    go(returning ? 'dashboard' : 'onboarding');
  };
  // Permanently delete a real account (see cloud.js), then clear this device.
  const deleteAccount = async (password) => {
    await cloud.deleteAccount(password);
    cloudReady.current = false;
    try { localStorage.removeItem('rr-notified'); sessionStorage.removeItem('rr-login-email'); } catch (e) { /* ok */ }
    setDelAccount(false); setDrawer(null); setLater(null); setConfirm(null);
    setState(freshState()); go('login');
    showToast('Your account is deleted', 'Your reminders and settings are gone. Thanks for trying RenewDuck.', null);
  };
  const logout = () => {
    // A real account: sign out of Google and remove its reminders from this device.
    if (isCloud(state.account)) { cloudReady.current = false; if (cloud) cloud.signOut(); setState(freshState()); go('login'); return; }
    update(() => ({ authed: false })); go('login');
  };

  // Saved an Email reminder on or after its reminder day? The 08:00 job has already run (or won't
  // match), so send it now and mark it, so the job doesn't send the same reminder again today.
  const emailIfDueNow = (r) => {
    if (!isCloud(state.account) || r.channel !== 'email' || r.status === 'cancelled' || !window.RRApi) return;
    const today = R.iso(R.today()); const n = R.daysUntil(r.date);
    if (n < 0 || n > Number(r.remind) || r.emailedOn === today) return;
    window.RRApi.sendReminder(r, { due: true })
      .then((d) => { update((s) => ({ reminders: s.reminders.map((x) => (x.id === r.id ? { ...x, emailedOn: today } : x)) })); if (!d.already) showToast('Reminder email sent', `We emailed ${d.to} about ${r.name}. Check Spam if it’s not in your inbox.`, null); })
      .catch((e) => showToast('Couldn’t send the reminder email', e.message, null));
  };
  // Turn on real browser notifications for this device (asks the browser for permission).
  const enableNotifications = async () => {
    if (!pushApi) return;
    const res = await pushApi.enable();
    if (!res.ok) { showToast('Notifications are off', res.error, null); return; }
    update(() => ({ notif: true, bannerDismissed: true }));
    if (cloud && cloudUid && res.subscription) { try { await cloud.savePush(cloudUid, res.subscription); } catch (e) { /* not critical */ } }
    showToast('Notifications are on for this browser', res.error || (cloudUid ? 'We’ll notify this device on each reminder day, even when the app is closed.' : 'We’ll notify you on each reminder day while the app is open. Log in with a real account to get them when it’s closed.'), null);
    pushApi.show(L.t('You’re all set'), L.t('We’ll nudge you here before anything renews, so you can decide in time.'), 'welcome');
  };
  // Signed in on a device that already allows notifications: keep its push subscription up to date.
  useEffect(() => { if (cloudUid && notifOn && pushApi) pushApi.enable().then((r) => r.subscription && cloud.savePush(cloudUid, r.subscription)).catch(() => {}); }, [cloudUid]);
  // While the app is open: show today's browser reminders once per day on this device.
  useEffect(() => {
    if (!notifOn || !state.authed) return;
    const today = R.iso(R.today()); let seen = {};
    try { seen = JSON.parse(localStorage.getItem('rr-notified') || '{}'); } catch (e) { /* ok */ }
    if (seen.day !== today) seen = { day: today, ids: [] };
    state.reminders.filter((r) => r.channel !== 'email' && r.status !== 'cancelled' && !seen.ids.includes(r.id)
      && ((R.daysUntil(r.date) >= 0 && R.daysUntil(r.date) === Number(r.remind)) || (r.status === 'unfinished' && r.followUp === today)))
      .forEach((r) => { const c = notifCopy(r, r.status === 'unfinished' && r.followUp === today && R.daysUntil(r.date) !== Number(r.remind)); pushApi.show(c.title, c.body, `rr-${r.id}-${today}`, r.id); seen.ids.push(r.id); });
    try { localStorage.setItem('rr-notified', JSON.stringify(seen)); } catch (e) { /* ok */ }
  }, [notifOn, state.authed, state.reminders]);

  const ctx = { state: view, update, decide, changeDecision, postpone, remove, upsert, openDrawer: setDrawer, openLater: setLater, showToast, reset, logout, signIn, auth, confirm: setConfirm, added, setAdded, demo: QS, setDemo, enableNotifications, emailIfDueNow, openDeleteAccount: cloud ? () => setDelAccount(true) : null };
  // Opened from a notification: /?open=<reminder id>&act=keep|later|open. Handled once this
  // person's reminders have loaded (after sign-in too), then removed from the address.
  const fromNotif = useRef((() => { try { const q = new URLSearchParams(location.search); return q.get('open') ? { id: q.get('open'), act: q.get('act') || 'open' } : null; } catch (e) { return null; } })());
  useEffect(() => {
    const p = fromNotif.current; if (!p || !state.authed) return;
    const r = state.reminders.find((x) => x.id === p.id); if (!r) return;
    fromNotif.current = null;
    try { const u = new URL(location.href); u.searchParams.delete('open'); u.searchParams.delete('act'); history.replaceState(null, '', u.toString()); } catch (e) { /* ok */ }
    if (p.act === 'keep' && r.status !== 'cancelled') decide(r.id, 'kept');
    else if (p.act === 'later' && r.status !== 'cancelled') setLater(r.id);
    else setDrawer(r.id);
  }, [state.authed, state.reminders]);

  // route guard
  let [page, param] = route;
  // Every fresh load of the prototype starts at log in → onboarding (demo data is kept).
  if (!page) page = 'login';
  if (['onboarding', 'dashboard', 'reminders', 'new', 'edit'].includes(page) && !state.authed) page = 'login';

  let body;
  if (page === 'onboarding') body = html`<${Onboarding} ctx=${ctx} />`;
  else if (['login', 'signup', 'reset'].includes(page)) body = html`<${Login} ctx=${ctx} mode=${page} key=${page} />`;
  else body = html`<${Shell} ctx=${ctx} page=${page}>
      ${page === 'dashboard' && html`<${Dashboard} ctx=${ctx} key=${'d' + QS} />`}
      ${page === 'reminders' && html`<${ListScreen} ctx=${ctx} key=${'l' + QS} />`}
      ${(page === 'new' || page === 'edit') && html`<${CreateForm} ctx=${ctx} editId=${page === 'edit' ? param : null} key=${page + (param || '') + QS} />`}
    <//>`;

  const dr = drawer && state.reminders.find((x) => x.id === drawer);
  const lt = later && state.reminders.find((x) => x.id === later);
  const ad = added && added.phase === 'popup' && page === 'reminders' && state.reminders.find((x) => x.id === added.id);
  return html`${body}
    ${ad && html`<${AddedDialog} r=${ad} ctx=${ctx} />`}
    ${dr && html`<${Drawer} r=${dr} ctx=${ctx} onClose=${() => setDrawer(null)} />`}
    ${lt && html`<${DecideLater} r=${lt} ctx=${ctx} onClose=${() => setLater(null)} />`}
    ${confirm && html`<${Confirm} ...${confirm} onClose=${() => setConfirm(null)} />`}
    ${delAccount && R.CLOUD_ACCOUNT && html`<${DeleteAccount} ctx=${ctx} count=${state.reminders.length} onDelete=${deleteAccount} onClose=${() => setDelAccount(false)} />`}
    <div aria-live="polite" class="sr-only">${toast ? toast.title : ''}</div>
    ${toast && html`<div class=${'toast' + (toast.kind === 'error' ? ' error' : '')} role=${toast.kind === 'error' ? 'alert' : 'status'}><${Icon} n=${toast.kind === 'error' ? 'alert' : 'circle-check'} /><div class="grow"><div style=${{ fontWeight: 600 }}>${toast.title}</div><div class="small" style=${{ color: 'var(--accent-text)' }}>${toast.desc}</div></div>
      ${toast.undo && html`<button class="undo" onClick=${undo}><${Icon} n="undo" c="s" />Undo</button>`}
      <button class="undo" aria-label="Dismiss notification" onClick=${() => setToast(null)}><${Icon} n="x" c="s" /></button>
      ${toast.undo && html`<span class="bar"><i key=${toast.id}></i></span>`}</div>`}`;
}

// ---------- Shell ----------
const SIDE_KEY = 'rr-sidebar-collapsed';
function Shell({ ctx, page, children }) {
  const [menu, setMenu] = useState(false);
  // Close the profile menu on a click/tap anywhere outside it, or with Esc (focus goes back to the button).
  useEffect(() => {
    if (!menu) return;
    const outside = (e) => { if (!e.target.closest('.profile, .m-sheet, .bottom-bar')) setMenu(false); };  // the phone sheet and its Profile button handle their own taps
    const esc = (e) => { if (e.key === 'Escape') { setMenu(false); const b = document.querySelector('.profile-btn'); if (b) b.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, [menu]);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(SIDE_KEY) === '1'; } catch (e) { return false; } });
  const toggleSide = () => setCollapsed((c) => { try { localStorage.setItem(SIDE_KEY, c ? '0' : '1'); } catch (e) { /* per-viewer convenience only */ } setMenu(false); return !c; });
  const active = page === 'dashboard' ? 'dashboard' : 'reminders';
  useEffect(() => { if (!menu) return; const k = (e) => e.key === 'Escape' && setMenu(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [menu]);
  const Menu = () => html`<div class="menu" role="menu" style=${{ minWidth: 240 }}>
    <div class="menu-cur" role="none"><${LangSwitch} ctx=${ctx} compact /><${CurrencySwitch} ctx=${ctx} compact /></div><div class="menu-sep" role="separator"></div>
    ${R.CLOUD_ACCOUNT && ctx.openDeleteAccount && html`<button role="menuitem" class="danger-item" onClick=${() => { setMenu(false); ctx.openDeleteAccount(); }}><${Icon} n="trash" c="s" />Delete account</button><div class="menu-sep" role="separator"></div>`}
    <button role="menuitem" onClick=${() => { setMenu(false); guardLeave(ctx.logout); }}><${Icon} n="logout" c="s" />Log out</button></div>`;
  const navClick = (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#/"]');
    if (!a || !leaveGuard || !a.closest('.sidebar, .topbar, .bottom-bar')) return;
    e.preventDefault(); e.stopPropagation();
    const to = a.getAttribute('href').replace(/^#\/?/, '');
    guardLeave(() => go(to));
  };
  return html`<div class=${'app' + (page === 'new' || page === 'edit' ? ' is-form' : '')} onClickCapture=${navClick}>
    <aside class=${'sidebar' + (collapsed ? ' collapsed' : '')} aria-label="Main navigation">
      <div class="side-head"><a class="brand brand-link" href="#/dashboard" onClick=${homeLink} aria-label="RenewDuck, go to the dashboard"><${DuckMark} /><span class="lbl col brand-txt"><span>RenewDuck</span><${Demo} /></span></a>
        <button class="side-toggle" aria-label=${collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title=${collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded=${!collapsed} aria-controls="side-nav" onClick=${toggleSide}><${Icon} n=${collapsed ? 'panel-open' : 'panel-close'} /></button></div>
      <nav class="nav" id="side-nav"><a href="#/dashboard" title=${collapsed ? 'Dashboard' : undefined} aria-current=${active === 'dashboard' ? 'page' : undefined}><${Icon} n="dashboard" /><span class="lbl">Dashboard</span></a><a href="#/reminders" title=${collapsed ? 'My reminders' : undefined} aria-current=${active === 'reminders' ? 'page' : undefined}><${Icon} n="list" /><span class="lbl">My reminders</span></a></nav>
      <div class="profile">${menu && !isPhone() && html`<${Menu} />`}<button class="profile-btn" aria-label=${collapsed ? `${R.USER.name}, account menu` : undefined} title=${collapsed ? R.USER.name : undefined} aria-haspopup="menu" aria-expanded=${menu} onClick=${() => setMenu(!menu)}><span class="avatar">${R.USER.photo ? html`<img src=${R.USER.photo} alt="" referrerpolicy="no-referrer" width="36" height="36" style=${{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />` : R.USER.initials}</span><span class="grow col lbl profile-txt" title=${`${R.USER.name} · ${R.USER.email}`}><b style=${{ fontWeight: 600 }}>${R.USER.name}</b><span class="small c3">${R.USER.email}</span></span><span class="lbl row"><${Icon} n="chevron-down" c="s" /></span></button></div>
    </aside>
    <main class="main" id="main">
      <div class="topbar no-desk">
        <div class="mobile-top"><a class="brand brand-link" href="#/dashboard" onClick=${homeLink} style=${{ padding: 0 }} aria-label="RenewDuck, go to the dashboard"><${DuckMark} size=${28} />RenewDuck<${Demo} /></a></div>
      </div>
      <div class="content">${children}</div>
    </main>
    ${page !== 'new' && page !== 'edit' && html`<button class="fab" aria-label="Add reminder" onClick=${() => go('new')}><${Icon} n="plus" /></button>`}
    <nav class="bottom-bar" aria-label="Main navigation">
      <a href="#/dashboard" aria-current=${active === 'dashboard' && page !== 'new' ? 'page' : undefined}><${Icon} n="dashboard" />Dashboard</a>
      <a href="#/reminders" aria-current=${active === 'reminders' && page !== 'new' ? 'page' : undefined}><${Icon} n="list" />My reminders</a>
      <button aria-haspopup="dialog" aria-expanded=${menu} aria-current=${menu ? 'page' : undefined} onClick=${() => setMenu(!menu)}><${Icon} n="user" />Profile</button>
    </nav>
    ${menu && isPhone() && html`<${ProfileSheet} ctx=${ctx} onClose=${() => setMenu(false)} />`}
  </div>`;
}

// $ / € / ₴ — one setting per account, saved with the profile.
// Interface language. Ukrainian by default; saved in this browser and (for accounts) in the profile.
function LangSwitch({ ctx, compact }) {
  const lid = compact ? 'lang-lm' : 'lang-l';
  const pick = (l) => { if (l === L.lang()) return; L.setLang(l); if (ctx && ctx.update) ctx.update(() => ({ lang: l })); else window.dispatchEvent(new Event('rr-rates')); };
  return html`<div class=${'cur-switch' + (compact ? ' compact' : '')}><span class="small c2" id=${lid}>Language</span>
    <div class="seg" role="radiogroup" aria-labelledby=${lid}>${L.LANGS.map(([code, label, short]) => html`<button type="button" role="radio" lang=${code} aria-checked=${L.lang() === code} aria-label=${label} title=${label} onClick=${() => pick(code)}>${short}</button>`)}</div></div>`;
}

function CurrencySwitch({ ctx, compact }) {
  // Switching converts every saved amount at today's rate (undo restores the old amounts).
  // Main currency = what totals are shown in (and the "≈" next to amounts in other currencies).
  // Each reminder keeps its own currency.
  const pick = (code) => { if (code !== CUR) ctx.update(() => ({ currency: code })); };

  const r = R.RATES; const two = (x) => x.toFixed(2);
  const rate = CUR === 'UAH' ? `$1 = ₴${two(r.USD)} · €1 = ₴${two(r.EUR)}` : CUR === 'EUR' ? `€1 = $${two(r.EUR / r.USD)} · ₴${two(r.EUR)}` : `$1 = €${two(r.USD / r.EUR)} · ₴${two(r.USD)}`;
  const lid = compact ? 'cur-lm' : 'cur-l';
  return html`<div class=${'cur-switch cur-full' + (compact ? ' compact' : '')}><span class="small c2" id=${lid}>Main currency</span>
    <div class="seg" role="radiogroup" aria-labelledby=${lid}>${CURRENCIES.map(([code, sym, label]) => html`<button type="button" role="radio" aria-checked=${CUR === code} aria-label=${label} title=${label} onClick=${() => pick(code)}>${sym} ${code}</button>`)}</div>
    <span class="small c3 cur-rate" title=${r.src === 'NBU' ? 'Official rate of the National Bank of Ukraine' : r.src === 'built-in' ? 'Offline: approximate rate' : 'Exchange rate from ' + r.src}>${rate} · ${r.src === 'NBU' ? 'NBU' : r.src === 'built-in' ? 'approx.' : 'market'}, ${fmt(r.date, { day: 'numeric', month: 'short' })}</span></div>`;
}

// Phones: the profile menu opens as a bottom sheet (the sidebar menu is used on wider screens).
function ProfileSheet({ ctx, onClose }) {
  const ref = useOverlay(onClose);
  return html`<div class="m-sheet"><div class="scrim" onClick=${onClose}></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ps-h" ref=${ref}>
    <span class="sheet-grip" aria-hidden="true"></span>
    <div class="row gap12 sheet-head"><span class="avatar">${R.USER.photo ? html`<img src=${R.USER.photo} alt="" referrerpolicy="no-referrer" width="40" height="40" style=${{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />` : R.USER.initials}</span>
      <div class="grow col profile-txt"><b id="ps-h">${R.USER.name}</b><span class="small c2">${R.USER.email}</span></div></div>
    <${LangSwitch} ctx=${ctx} /><${CurrencySwitch} ctx=${ctx} />
    <div class="col sheet-actions">
      <button class="sheet-btn" data-autofocus onClick=${() => { onClose(); guardLeave(ctx.logout); }}><${Icon} n="logout" c="s" />Log out</button>
      ${R.CLOUD_ACCOUNT && ctx.openDeleteAccount && html`<button class="sheet-btn danger" onClick=${() => { onClose(); ctx.openDeleteAccount(); }}><${Icon} n="trash" c="s" />Delete account</button>`}
    </div>
    <${Btn} v="secondary" full onClick=${onClose}>Cancel<//>
  </div></div>`;
}

// Pasting from a Mac via Universal Clipboard can bring a plain-text copy whose letters became "?"
// (e.g. Cyrillic). The formatted (HTML) copy usually still has them, so use that one instead.
function htmlToText(markup) {
  const doc = new DOMParser().parseFromString(markup, 'text/html');   // parsed only, never run
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,blockquote').forEach((el) => el.append('\n'));
  return (doc.body ? doc.body.textContent : '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function fixGarbledPaste(e, oneLine, onInput) {
  const cd = e.clipboardData; if (!cd) return;
  const plain = cd.getData('text/plain'); if (!garbled(plain)) return;
  const markup = cd.getData('text/html'); if (!markup) return;
  let text = htmlToText(markup); if (!text || garbled(text)) return;
  if (oneLine) text = text.replace(/\s*\n\s*/g, ' ');
  e.preventDefault();
  const el = e.target; el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
  onInput({ target: el });
}

// A text field that grows with its text instead of scrolling inside itself (Mobbin: Brainly, Hinge).
// oneLine keeps it a single value (no new lines) but lets long text, like a link, wrap.
function GrowText({ value, onInput, oneLine, className = '', ...rest }) {
  const ref = useRef(null);
  const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = el.scrollHeight + (el.offsetHeight - el.clientHeight) + 'px'; };
  useLayoutEffect(fit, [value]);
  return html`<textarea ref=${ref} rows="1" class=${'input grow-text' + (oneLine ? ' one-line' : '') + (className ? ' ' + className : '')} value=${value}
    onInput=${(e) => { if (oneLine && /\n/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*\n\s*/g, ' '); onInput(e); }}
    onKeyDown=${oneLine ? (e) => { if (e.key === 'Enter') e.preventDefault(); } : undefined}
    onPaste=${(e) => fixGarbledPaste(e, oneLine, onInput)} onFocus=${fit} onBlur=${fit} ...${rest}></textarea>`;
}
const NOTE_MAX = 1000; // same limit as firestore.rules

// Clear (x) button inside a field, shown only when it has text (Mobbin: TikTok, Cash App, Oura).
// single: fixed-height one-line field, the button is centred vertically.
function Clear({ show, label, target, onClear, single, children }) {
  return html`<div class=${'clear-wrap' + (show ? ' on' : '') + (single ? ' single' : '')}>${children}
    ${show && html`<button type="button" class="clear-btn" aria-label=${label} title=${label} onMouseDown=${(e) => e.preventDefault()} onClick=${() => { onClear(); const t = document.getElementById(target); if (t) t.focus(); }}><${Icon} n="x" c="xs" /></button>`}</div>`;
}

// Empty state (Figma S2): mascot, message, primary action, popular templates that pre-fill the form
function EmptyState({ title = 'No reminders yet' }) {
  const pop = ['Netflix', 'Spotify Family', 'iCloud+'];
  const start = (n) => { try { if (n) sessionStorage.setItem('rr-tpl', n); } catch (e) { /* ok */ } go('new'); };
  return html`<div class="card empty empty-hero"><picture><source type="image/webp" srcset="duck-empty.webp?v=202612031240" /><img class="mascot-empty" src="duck-empty.png?v=202612031240" width="160" height="160" alt="" /></picture><h2 class="h2">${title}</h2><p class="c2" style=${{ maxWidth: 440, margin: 0 }}>Add a subscription, payment, document or insurance. We’ll remind you before it renews and help you decide.</p><${Btn} icon="plus" onClick=${() => start()}>Add your first reminder<//>
    <div class="row wrap" style=${{ justifyContent: 'center', gap: 8 }} role="group" aria-label="Popular services"><span class="small c3">Popular:</span>${pop.map((n) => html`<button type="button" class="chip" onClick=${() => start(n)}>${n}</button>`)}</div></div>`;
}

// ---------- Onboarding (v3: 3 short steps — pain → pick your first reminders → you're covered) ----------
// Plans and prices are typical EU list prices (estimates); people can change them later.
function P3(usd, eur, uah) { return { USD: usd, EUR: eur, UAH: uah }; }
const ONB = [
  // plans: [label, { USD, EUR, UAH }, cycle?] — typical list prices (estimates). tpl = template with the cancel link.
  { name: 'Netflix', group: 'Video & music', plans: [['Basic', P3(7.99, 5.99, 199)], ['Standard', P3(17.99, 13.99, 279)], ['Premium', P3(24.99, 19.99, 359)]], def: 1, days: 6 },
  { name: 'YouTube Premium', group: 'Video & music', plans: [['Individual', P3(13.99, 12.99, 99)], ['Family', P3(22.99, 25.99, 179)]], def: 0, days: 15 },
  { name: 'Spotify', group: 'Video & music', plans: [['Individual', P3(11.99, 10.99, 169)], ['Duo', P3(16.99, 14.99, 229)], ['Family', P3(19.99, 17.99, 269)]], def: 0, days: 12 },
  { name: 'Megogo', base: 'UAH', group: 'Video & music', plans: [['Light', P3(2.99, 2.99, 99)], ['Maximum', P3(6.99, 6.49, 249)]], def: 0, days: 10 },
  { name: 'Kyivstar TV', base: 'UAH', group: 'Video & music', plans: [['Basic', P3(2.49, 2.29, 99)], ['Premium', P3(5.99, 5.59, 249)]], def: 0, days: 13 },
  { name: 'Sweet.tv', base: 'UAH', group: 'Video & music', plans: [['Start', P3(1.49, 1.39, 49)], ['Max', P3(4.99, 4.69, 199)]], def: 0, days: 16 },
  { name: 'Prime Video', group: 'Video & music', plans: [['Monthly', P3(8.99, 4.99, 215)]], def: 0, days: 22 },
  { name: 'ChatGPT', tpl: 'ChatGPT Plus', group: 'AI', plans: [['Plus', P3(20, 23, 849)], ['Pro', P3(200, 229, 8299)]], def: 0, days: 17 },
  { name: 'Claude', group: 'AI', plans: [['Pro', P3(20, 18, 829)], ['Max 5×', P3(100, 90, 4149)], ['Max 20×', P3(200, 180, 8299)]], def: 0, days: 19 },
  { name: 'Telegram Premium', group: 'Social', plans: [['Monthly', P3(4.99, 4.99, 209)], ['Yearly', P3(35.99, 35.99, 1499), 'yearly']], def: 0, days: 8 },
  { name: 'Meta Verified', group: 'Social', plans: [['Instagram / Facebook', P3(14.99, 13.99, 619)]], def: 0, days: 20 },
  { name: 'X Premium', group: 'Social', plans: [['Basic', P3(3, 3, 129)], ['Premium', P3(8, 8, 339)]], def: 1, days: 23 },
  { name: 'Snapchat+', group: 'Social', plans: [['Monthly', P3(3.99, 3.99, 169)]], def: 0, days: 25 },
  { name: 'iCloud+', group: 'Cloud & tools', plans: [['50 GB', P3(0.99, 0.99, 39)], ['200 GB', P3(2.99, 2.99, 109)], ['2 TB', P3(9.99, 9.99, 369)]], def: 1, days: 9 },
  { name: 'Google One', group: 'Cloud & tools', plans: [['100 GB', P3(1.99, 1.99, 79)], ['2 TB', P3(9.99, 9.99, 339)]], def: 0, days: 14 },
  { name: 'Adobe Creative Cloud', group: 'Cloud & tools', plans: [['Photography', P3(19.99, 11.99, 829)], ['All Apps', P3(59.99, 62.99, 2499)]], def: 0, days: 27 },
];
// The same plans are offered in the reminder form when one of these services is picked (one source of prices).
ONB.forEach((o) => { const t = R.TEMPLATES.find((x) => x.name === (o.tpl || o.name)); if (t && o.plans.length > 1) t.plans = o.plans; });
const ONB_GROUPS = ['Video & music', 'AI', 'Social', 'Cloud & tools'];
const onbTone = (s) => (R.TEMPLATES.find((t) => t.name === (s.tpl || s.name)) || {}).tone || 'lavender';
const ONB_DEFAULT = [ONB[0].name]; // only the first service is preselected
const onbPlan = (s, i) => { const [label, prices, cycle] = s.plans[i]; const t = R.TEMPLATES.find((x) => x.name === (s.tpl || s.name)) || {}; return { label, amount: R.priceOf({ base: s.base, ua: t.ua, prices }, CUR), cycle: cycle || 'monthly' }; };
const perMonth = (p) => (p.cycle === 'yearly' ? p.amount / 12 : p.amount);

function Onboarding({ ctx }) {
  const [step, setStep] = useState(1);
    // picks: { [service name]: { plan: index, date: 'YYYY-MM-DD' } }
  const [picks, setPicks] = useState(() => Object.fromEntries(ONB_DEFAULT.map((n) => { const s = ONB.find((x) => x.name === n); return [n, { plan: s.def, date: R.off(s.days) }]; })));
  const [added, setAdded] = useState([]); const [made, setMade] = useState([]);
  const toggle = (s) => setPicks((p) => { const n = { ...p }; if (n[s.name]) delete n[s.name]; else n[s.name] = { plan: s.def, date: R.off(s.days) }; return n; });
  const setPick = (name, patch) => setPicks((p) => ({ ...p, [name]: { ...p[name], ...patch } }));
  const chosen = ONB.filter((s) => picks[s.name]).map((s) => ({ s, p: onbPlan(s, picks[s.name].plan), date: picks[s.name].date }));
  const monthly = chosen.reduce((a, c) => a + perMonth(c.p), 0);
  const leave = () => { ctx.update(() => ({ onboarded: true })); go('dashboard'); };
  const create = () => {
    const have = new Set(ctx.state.reminders.map((r) => r.name.toLowerCase()));
    const fresh = chosen.filter((c) => !have.has(c.s.name.toLowerCase()));
    const tpl = (c) => R.TEMPLATES.find((t) => t.name === (c.s.tpl || c.s.name)) || {};
    const recs = fresh.map((c) => ({ id: 'ob-' + uid(), name: c.s.name, category: 'subscription', amount: c.p.amount, currency: CUR, cycle: c.p.cycle, date: c.date, remind: 7, channel: defaultChannel(), link: tpl(c).url || '',
      note: '', plan: c.s.plans.length > 1 ? c.p.label : '', status: 'active', reason: '', followUp: '', tone: onbTone(c.s), history: [{ type: 'created', date: R.iso(R.today()), text: 'Added during setup' }] }));
    if (recs.length) ctx.update((st) => ({ reminders: [...st.reminders, ...recs] }));
    setMade(recs.map((r) => r.id)); setAdded(chosen); setStep(3);
  };
  // Back from step 3 takes back the reminders just added, so changing the choice never duplicates them.
  const back = () => { if (step === 3 && made.length) { const ids = new Set(made); ctx.update((st) => ({ reminders: st.reminders.filter((r) => !ids.has(r.id)) })); setMade([]); } setStep(step - 1); };
  const headRef = useRef(null);
  useEffect(() => { headRef.current && headRef.current.focus(); }, [step]);
  const total = (m) => html`<b>${money(m)}</b>/month · <b>${money(m * 12)}</b>/year`;

  const body = step === 1 ? html`
    <div class="onb3-hero" aria-hidden="true">
      <div class="onb3-alert bad"><img class="onb3-duck-sm" src="duck-cry.png" width="60" height="60" alt="" /><div class="grow"><b>Netflix</b><span class="small c2">Charged today · you forgot to cancel</span></div><b class="danger-txt">−${money(onbPlan(ONB[0], 1).amount)}</b></div>
      <span class="onb3-vs">instead</span>
      <div class="onb3-alert good"><img class="onb3-duck-sm" src="duck-cool.png" width="60" height="60" alt="" /><div class="grow"><b>Netflix renews in 7 days</b><span class="small c2">Keep it, cancel it, or decide later</span></div><span class="badge t-brand">Reminder</span></div>
    </div>
    <h1 class="h1 big" id="onb-h" tabindex="-1" ref=${headRef}>No more surprise charges.</h1>
    <p class="body-l c2 onb3-sub">We remind you a week before you pay. You decide.</p>
    <p class="onb3-stat"><span class="onb3-stat-n">42%</span><span>of people found they were still paying for a subscription they forgot about. <a class="link small" href="https://www.cnbc.com/2022/09/06/consumers-underestimate-monthly-subscription-costs-by-at-least-100.html" target="_blank" rel="noopener">Source</a></span></p>`
  : step === 2 ? html`
    <h1 class="h1 big" id="onb-h" tabindex="-1" ref=${headRef}>What do you pay for?</h1>
    <p class="body-l c2 onb3-sub">Tap to add — these become your first reminders. Pick your plan and next charge date.</p>
    <${CurrencySwitch} ctx=${ctx} />
    ${ONB_GROUPS.map((g) => html`<section class="onb3-group" aria-label=${g} key=${g}><h2 class="onb3-gh">${g}</h2><ul class="onb3-list">${ONB.filter((s) => s.group === g).map((s) => { const on = !!picks[s.name]; const pk = picks[s.name]; const cheapest = Math.min(...s.plans.map((x, i) => onbPlan(s, i).amount)); const tone = onbTone(s);
      return html`<li class=${'onb3-svc' + (on ? ' on' : '')} key=${s.name}>
        <button type="button" class="onb3-svc-head" aria-pressed=${on} onClick=${() => toggle(s)}><${Logo} r=${{ name: s.name, tone }} size="sm" /><span class="grow"><b>${s.name}</b><span class="small c3">${on ? `${onbPlan(s, pk.plan).label} · ${money(onbPlan(s, pk.plan).amount)} / ${onbPlan(s, pk.plan).cycle === 'yearly' ? 'year' : 'month'}` : `${s.plans.length > 1 ? 'from ' : ''}${money(cheapest)}`}</span></span><span class="onb3-check" aria-hidden="true">${on ? html`<${Icon} n="check" c="s" />` : html`<${Icon} n="plus" c="s" />`}</span></button>
        ${on && html`<div class="onb3-opts">${s.plans.length > 1 && html`<div class="row wrap" role="radiogroup" aria-label=${`${s.name} plan`}>${s.plans.map((pl, i) => html`<button type="button" class="chip sm" role="radio" aria-checked=${pk.plan === i} onClick=${() => setPick(s.name, { plan: i })}>${pl[0]} · ${money(onbPlan(s, i).amount)}</button>`)}</div>`}
          <div class="row onb3-date"><span class="small c2">Next charge</span><${DateField} id=${'onb-d-' + s.name.replace(/\W/g, '')} height=${40} min=${R.iso(R.today())} value=${pk.date} onChange=${(v) => setPick(s.name, { date: v })} /></div></div>`}
      </li>`; })}</ul></section>`)}
    <p class="small c3" style=${{ margin: 0 }}>Prices are typical list prices — change them anytime. Anything else? Add it from “My reminders” later.</p>`
  : html`
    <div class="onb3-done"><img src="duck-wave.png" width="128" height="128" alt="" class="onb3-duck" />
      <h1 class="h1 big" id="onb-h" tabindex="-1" ref=${headRef}>${added.length ? 'You’re covered 🎉' : 'All set 👋'}</h1>
      <p class="body-l c2 onb3-sub">${added.length ? html`${added.length} reminder${added.length > 1 ? 's' : ''} · ${total(added.reduce((a, c) => a + perMonth(c.p), 0))}` : 'Add your first reminder whenever you’re ready.'}</p></div>
    ${added.length > 0 && html`<ul class="onb3-sum">${added.slice().sort((a, b) => a.date.localeCompare(b.date)).map((c) => html`<li><${Logo} r=${{ name: c.s.name, tone: onbTone(c.s) }} size="sm" /><span class="grow"><b>${c.s.name}</b><span class="small c3">${c.p.label} · renews ${fmt(c.date)}</span></span><span class="small cb onb3-when" title="First reminder">${fmt(R.iso(R.addDays(R.parse(c.date), -7)) < R.iso(R.today()) ? R.iso(R.today()) : R.iso(R.addDays(R.parse(c.date), -7)))}</span></li>`)}</ul>`}
    <ol class="onb3-flow" aria-label="How it works"><li><span class="onb3-ic t-brand"><${Icon} n="bell-ring" /></span>We remind you 7 days before</li><li><span class="onb3-ic t-amber"><${Icon} n="scale" /></span>Keep, cancel or decide later</li><li><span class="onb3-ic t-green"><${Icon} n="shield" /></span>No surprise charges</li></ol>`;

  const backBtn = html`<${Btn} v="secondary" icon="chevron-left" onClick=${back}>Back<//>`;
  const foot = step === 1 ? html`<${Btn} full iconR="arrow-right" onClick=${() => setStep(2)}>Let’s find yours<//>`
    : step === 2 ? html`<div class="small c2 onb3-total" aria-live="polite">${chosen.length ? html`${chosen.length} selected · ${total(monthly)}` : 'Nothing selected yet'}</div><div class="onb3-btns">${backBtn}<${Btn} iconR="arrow-right" class="grow" onClick=${create}>${chosen.length ? `Add ${chosen.length} reminder${chosen.length > 1 ? 's' : ''}` : 'Continue without adding'}<//></div>`
    : html`<div class="onb3-btns">${backBtn}<${Btn} iconR="arrow-right" class="grow" data-autofocus onClick=${leave}>Go to my dashboard<//></div>`;

  return html`<main class="onb onb3" id="main" tabindex="-1">
    <div class="onb3-top"><span class="brand-mark" style=${{ width: 32, height: 32 }} aria-hidden="true"><${Icon} n="bell" c="s" /></span>
      <div class="onb3-prog" role="progressbar" aria-valuemin="1" aria-valuemax="3" aria-valuenow=${step} aria-label=${`Step ${step} of 3`}>${[1, 2, 3].map((i) => html`<i class=${i <= step ? 'on' : ''}></i>`)}</div>
      ${step < 3 ? html`<${Btn} v="ghost" sm onClick=${leave}>Skip<//>` : html`<span style=${{ width: 56 }}></span>`}</div>
    <section class=${'onb3-body s' + step} aria-labelledby="onb-h">${body}</section>
    <div class="onb3-foot">${foot}</div>
  </main>`;
}

// ---------- Login ----------
const GoogleG = () => html`<svg class="icon s" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PW_RULES = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'At least 1 uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'At least 1 lowercase letter', test: (p) => /[a-z]/.test(p) },
  { label: 'At least 1 number', test: (p) => /[0-9]/.test(p) },
];
const LOGIN_TEXT = {
  login: { h: 'Log in', sub: 'Welcome back. Your reminders are waiting.', go: 'Log in', busy: 'Logging in…' },
  signup: { h: 'Create account', sub: 'Your reminders are saved to your account, on any device.', go: 'Continue', busy: 'Continue' },
  password: { h: 'Create your password', sub: '', go: 'Create account', busy: 'Creating account…' },
  reset: { h: 'Reset password', sub: 'Enter your account email. We’ll send you a link to choose a new password.', go: 'Send reset link', busy: 'Sending…' },
};
function Login({ ctx, mode = 'login' }) {
  const [email, setEmail] = useState(() => sessionStorage.getItem('rr-login-email') || '');
  const [name, setName] = useState(''); const [pw, setPw] = useState(''); const [show, setShow] = useState(false);
  const [err, setErr] = useState({}); const [loading, setLoading] = useState(null); const [sent, setSent] = useState('');
  // Create account has two steps: 1) name + email, 2) password.
  const [step, setStep] = useState(1); const pwStep = mode === 'signup' && step === 2;
  const t = pwStep ? LOGIN_TEXT.password : LOGIN_TEXT[mode]; const real = !!ctx.auth;
  useEffect(() => { setErr({}); setSent(''); setPw(''); setStep(1); }, [mode]);
  const rules = PW_RULES.map((r) => ({ ...r, ok: r.test(pw) }));
  // Keep the typed email when switching between log in / create account / reset.
  const typeEmail = (v) => { setEmail(v); try { sessionStorage.setItem('rr-login-email', v); } catch (e) { /* ok */ } };
  const fail = (e) => { const m = ctx.auth.friendly(e); if (m) setErr({ form: m }); };
  const enter = (which) => {
    setErr({});
    if (which === 'google' && real) {
      // Closing the Google window: Firebase only reports it after a long wait (often ~8 s). When the
      // person is back on this page and nothing has finished a moment later, stop the spinner at once.
      // (If sign-in did go through, it still completes and opens the app.)
      setLoading('google'); let done = false;
      const off = () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
      const back = () => { if (document.visibilityState === 'hidden') return; setTimeout(() => { if (!done) { off(); setLoading(null); } }, 1200); };
      setTimeout(() => { if (!done) { window.addEventListener('focus', back); document.addEventListener('visibilitychange', back); } }, 400);
      ctx.auth.google().catch(fail).finally(() => { done = true; off(); setLoading(null); });
      return;
    }
    setLoading(which); setTimeout(() => (which === 'google' ? ctx.signIn('new', 'olena.shevchenko@gmail.com') : ctx.signIn('demo')), 800);
  };
  const submit = (e) => {
    e.preventDefault(); const er = {}; const em = email.trim();
    if (!em) er.email = 'Enter your email.';
    else if (!EMAIL_RE.test(em)) er.email = 'This doesn’t look like an email yet. Try the format name@example.com.';
    if (mode === 'signup' && !name.trim()) er.name = 'Enter your name, so we know what to call you.';
    if (pwStep && rules.some((r) => !r.ok)) er.pw = pw ? 'Your password needs everything on the list below.' : 'Choose a password that matches the list below.';
    if (mode === 'login' && !pw) er.pw = 'Enter your password.';
    setErr(er); const first = ['name', 'email', 'pw'].find((k) => er[k]); if (first) { document.getElementById(first).focus(); return; }
    // Step 1 of create account: name and email are fine, now ask for the password.
    if (mode === 'signup' && step === 1) { setStep(2); setTimeout(() => { const el = document.getElementById('pw'); if (el) el.focus(); }, 0); return; }
    setLoading('form');
    if (!real) { // no Firebase config: the old simulated sign-in
      setTimeout(() => { setLoading(null); if (mode === 'reset') { setSent(em); return; } ctx.signIn(em.toLowerCase() === 'alex@example.com' ? 'demo' : 'new', em); }, 800); return;
    }
    const job = mode === 'reset' ? ctx.auth.reset(em).then(() => setSent(em))
      : mode === 'signup' ? ctx.auth.signUp(em, pw, name.trim().replace(/\s+/g, ' ')) : ctx.auth.logIn(em, pw);
    job.catch((x) => { if (mode === 'reset' && x && x.code === 'auth/user-not-found') { setSent(em); return; } fail(x); }).finally(() => setLoading(null));
  };
  const field = (id, label, input, extra) => html`<div class="field">${extra || html`<label for=${id}>${label}</label>`}${input}
    ${err[id] && html`<span class="msg err" id=${id + '-err'}><${Icon} n="info" c="xs" />${err[id]}</span>`}</div>`;
  const inp = (id, type, value, set, ac, ph) => html`<input id=${id} class=${'input' + (err[id] ? ' err' : '')} type=${type} autocomplete=${ac} value=${value} onInput=${(e) => set(e.target.value)} aria-invalid=${!!err[id]} aria-describedby=${err[id] ? id + '-err' : undefined} placeholder=${ph} />`;
  return html`<main class="login" id="main" tabindex="-1">
    <div class="login-form">
      <div class="row" style=${{ justifyContent: 'center', flexWrap: 'wrap', gap: 12 }}><div class="brand" style=${{ padding: 0 }}><${DuckMark} />RenewDuck${mode === 'login' && html`<${Demo} />`}</div></div>
      <form onSubmit=${submit} noValidate aria-labelledby="login-h">
        <div class="col" style=${{ gap: 8, textAlign: 'center' }}><h1 class="h1" id="login-h">${t.h}</h1>
          <p class="c2" style=${{ margin: 0 }}>${pwStep ? html`Let’s create a password for <b style=${{ color: 'var(--text)', fontWeight: 600 }}>${email.trim()}</b>. <button type="button" class="link" style=${{ fontSize: 'inherit' }} onClick=${() => { setStep(1); setErr({}); setPw(''); }}>Not you?</button>` : t.sub}</p></div>
        ${mode === 'reset' && sent ? html`<div class="reason" role="status"><span class="cb"><${Icon} n="mail" /></span><div><b>Check your inbox</b><div class="small c2">If there’s an account for ${sent}, a reset link is on its way. It can take a minute; check spam too. Open the link, choose a new password, then log in.</div></div></div>
          <${Btn} full onClick=${() => go('login')}>Back to log in<//>
          <button type="button" class="link" style=${{ alignSelf: 'center' }} onClick=${() => setSent('')}>Use a different email</button>`
        : html`
        ${(mode === 'login' || (mode === 'signup' && step === 1)) && html`
          <${Btn} full loading=${loading === 'google'} disabled=${!!loading} onClick=${() => enter('google')}><span class="g-mark"><${GoogleG} /></span>Continue with Google<//>
          ${mode === 'login' && html`<${Btn} v="secondary" full iconR="arrow-right" loading=${loading === 'demo'} disabled=${!!loading} onClick=${() => enter('demo')}>Try the demo without signing up<//>`}
          <div class="divider">${mode === 'signup' ? 'or create an account with email' : 'or log in with email'}</div>`}
        ${mode === 'signup' && step === 1 && field('name', 'Name', inp('name', 'text', name, setName, 'name', 'Your name'))}
        ${!pwStep && field('email', 'Email', inp('email', 'email', email, typeEmail, 'email', 'name@example.com'))}
        ${pwStep && html`<input type="email" autocomplete="username" value=${email.trim()} readonly hidden />`}
        ${(mode === 'login' || pwStep) && field('pw', 'Password', html`<div class="input-wrap">${inp('pw', show ? 'text' : 'password', pw, setPw, pwStep ? 'new-password' : 'current-password', '')}
            <button type="button" class="icon-btn trail pw-eye" aria-pressed=${show} aria-label=${show ? 'Hide password' : 'Show password'} title=${show ? 'Hide password' : 'Show password'} onClick=${() => setShow(!show)}><${Icon} n=${show ? 'eye-off' : 'eye'} c="s" /></button></div>`,
          mode === 'login' && html`<div class="row" style=${{ justifyContent: 'space-between' }}><label for="pw">Password</label><a class="link" href="#/reset">Forgot password?</a></div>`)}
        ${pwStep && html`<ul class="pw-rules" aria-label="Your password needs">${rules.map((r) => html`<li class=${r.ok ? 'ok' : err.pw ? 'bad' : ''}><${Icon} n=${r.ok ? 'circle-check' : 'x'} c="xs" />${r.label}<span class="sr-only">${r.ok ? ': done' : ': not yet'}</span></li>`)}</ul>`}
        ${err.form && html`<span class="msg err" role="alert"><${Icon} n="info" c="xs" />${err.form}</span>`}
        <button type="submit" class=${'btn full ' + (mode === 'reset' || pwStep ? 'primary' : 'secondary')} disabled=${!!loading} aria-busy=${loading === 'form'}>${loading === 'form' ? html`<span class="spinner"></span>${t.busy}` : t.go}</button>
        ${pwStep && html`<span class="small c3" style=${{ textAlign: 'center' }}>We’ll email you a link to confirm your address. You need it to get reminder emails.</span>`}`}
        <div class="login-lang"><${LangSwitch} compact /></div>
        <p class="c2" style=${{ margin: 0, textAlign: 'center' }}>${mode === 'login' ? html`No account yet? <a class="link" href="#/signup">Create one</a>`
          : mode === 'signup' ? html`Already have an account? <a class="link" href="#/login">Log in instead</a>`
          : html`Remembered it? <a class="link" href="#/login">Back to log in</a>`}</p>
      </form>
    </div>
    <aside class="login-side" aria-hidden="true">
      <picture><source media="(max-width: 1100px)" srcset="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" /><img class="login-art" src="login-art-3.webp" width="1200" height="1560" alt="" fetchpriority="high" /></picture>
    </aside>
  </main>`;
}

// ---------- Dashboard ----------
function Dashboard({ ctx }) {
  const { state } = ctx; const loading = useLoading('dash');
  const [chartErr, setChartErr] = useState((QS === 'error' || ctx.state.loadFail || !navigator.onLine)); const [retrying, setRetrying] = useState(false);
  const list = state.reminders;
  const a = useMemo(() => R.analytics(list), [list, CUR, R.RATES.USD, R.RATES.EUR, L.lang()]); // totals in the main currency
  const mixedNote = new Set(list.filter((r) => Number(r.amount)).map(R.curOf)).size > 1 ? ' · at today’s rate' : '';
  const unfinished = list.filter((r) => r.status === 'unfinished').sort((x, y) => x.date.localeCompare(y.date));
  // Charges that went through with no decision stay here until the person answers (they don't silently disappear).
  const missed = list.filter((r) => R.missedCharge(r)).sort((x, y) => R.missedCharge(x).localeCompare(R.missedCharge(y)));
  const waitingN = unfinished.length + missed.length;
  const upcoming = list.filter((r) => r.status !== 'cancelled' && R.daysUntil(r.date) >= 0).sort((x, y) => x.date.localeCompare(y.date));
  const next = upcoming[0];
  const hour = new Date().getHours(); const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const dateStr = L.date(R.today(), { weekday: 'long', day: 'numeric', month: 'long' });
  if (loading) return html`<div class="col gap16" aria-busy="true"><div class="row c2"><span class="spinner"></span>Loading your reminders…</div><${Skel} w="320px" h=${32} /><div class="hero"><${Skel} w="220px" h=${24} /><ul class="dq">${[0, 1].map(() => html`<li class="dq-row"><${Skel} w="40%" h=${40} /></li>`)}</ul></div><div class="kpis">${[0, 1, 2, 3].map(() => html`<div class="card kpi"><${Skel} w="50%" h=${12} /><${Skel} w="70%" h=${28} style=${{ marginTop: 8 }} /></div>`)}</div></div>`;
  if (!list.length) return html`<div class="col gap4"><h1 class="h1">Welcome, ${R.USER.first}</h1><p class="body-l c2" style=${{ margin: 0 }}>Let’s add the first thing you don’t want to renew by accident.</p></div><${EmptyState} />`;
  return html`
    <div class="page-head"><div class="col gap4"><h1 class="h1">${greet}, ${R.USER.first}</h1><p class="body-l c2" style=${{ margin: 0 }}>${dateStr} · ${waitingN ? `${waitingN} decision${waitingN > 1 ? 's are' : ' is'} waiting for you` : 'nothing is waiting for you'}</p></div><${Btn} sm icon="plus" class="ph-add" onClick=${() => go('new')}>Add reminder<//></div>
    ${!state.notif && !state.notifBlocked && !state.bannerDismissed && html`<div class="banner" role="region" aria-label="Notifications are off"><span class="ic"><${Icon} n="bell-off" /></span><div class="grow"><b>Turn on notifications so you don’t miss a renewal</b><div class="c2">Browser notifications are off. We only notify you about reminders you set.</div></div>
      <${Btn} sm onClick=${ctx.enableNotifications}>Turn on<//><${Btn} v="ghost" sm onClick=${() => ctx.update(() => ({ bannerDismissed: true }))}>Dismiss<//></div>`}
    <section class="hero" aria-labelledby="ud-h">
      <div class="row gap12 ud-head"><h2 class="h2" id="ud-h">Decisions waiting</h2>${waitingN > 0 && html`<span class="ud-count" aria-label=${`${waitingN} waiting`}>${waitingN}</span>`}<span class="grow"></span><a class="link ud-all" href="#/reminders" onClick=${(e) => { e.preventDefault(); try { sessionStorage.setItem('rr-filter', 'all'); } catch (er) { /* ok */ } go('reminders'); }}>View all</a></div>
      ${waitingN ? html`<p class="c2" style=${{ margin: 0 }}>${unfinished.length && !missed.length ? 'You postponed these. They stay here until you decide.' : 'Did you keep or cancel these? Tell us, so the next reminder is right.'}</p>
        <ul class="dq" role="list">${missed.map((r) => html`<${DecisionRow} r=${r} ctx=${ctx} missedOn=${R.missedCharge(r)} key=${'m' + r.id} />`)}${unfinished.map((r) => html`<${DecisionRow} r=${r} ctx=${ctx} key=${r.id} />`)}</ul>`
        : html`<div class="row gap16 ic-top" style=${{ padding: 20, background: 'var(--success-subtle)', borderRadius: 12 }}><${Icon} n="circle-check" c="pop" style=${{ color: 'var(--success)' }} /><div><b>${`All decided.${next ? ` Next charge: ${next.name}, ${R.daysUntil(next.date) === 0 ? 'today' : R.daysUntil(next.date) === 1 ? 'tomorrow' : `in ${R.daysUntil(next.date)} days`}.` : ''}`}</b><div class="c2">No decisions waiting, so you can relax. We’ll remind you before the next charge.</div></div></div>`}
    </section>
    <section class="kpis" aria-label="Key numbers">
      ${[['This month', money(a.month), 'Average per month' + mixedNote], ['Per year (projection)', money(a.year), 'Next 12 months, incl. one-off costs'], ['Next 30 days', `${a.next30Count} charge${a.next30Count === 1 ? '' : 's'}`, `${money(a.next30Sum)} in total`], ['Decided on time', state.stats.total ? `${state.stats.onTime} of ${state.stats.total}` : '—', state.stats.total ? 'Decided before the charge' : 'Fills in after your first decision']].map(([l, v, c]) => html`<div class="card kpi"><div class="c2">${l}</div><div class="v">${v}</div><div class="small c3">${c}</div></div>`)}
    </section>
    <section class="charts">
      <div class="card pad24 col gap16 chart-card"><div><h2 class="h3">Spend by category</h2></div><${CatBars} data=${a.byCat} /></div>
      <div class="card pad24 col gap16 chart-card"><div><h2 class="h3">Charges over the next 6 months</h2></div>
        ${chartErr ? html`<div class="empty" style=${{ background: 'var(--subtle)', borderRadius: 12, padding: 32 }}><span class="ic t-amber"><${Icon} n="alert" /></span><b>We couldn’t load this chart</b><span class="c2">Your reminders are safe. Check your connection and try again.</span><${Btn} v="secondary" sm icon="refresh" loading=${retrying} onClick=${() => { setRetrying(true); setTimeout(() => { setRetrying(false); if (navigator.onLine) { QS = QS === 'error' ? null : QS; ctx.update(() => ({ loadFail: false })); setChartErr(false); } }, 700); }}>Try again<//></div>` : html`<${MonthBars} data=${a.months} />`}
      </div>
    </section>
    <section class="card list-card" aria-labelledby="up-h"><div class="row" style=${{ justifyContent: 'space-between', padding: 20 }}><h2 class="h2" id="up-h">Upcoming</h2><a class="link" href="#/reminders">See all reminders</a></div>
      ${upcoming.slice(0, 5).map((r) => html`<${Row} r=${r} ctx=${ctx} key=${r.id} />`)}</section>`;
}
// One line per waiting decision (Rocket Money / Copilot "to review" style): what it is, why it waits, two answers.
// The name opens the details (cancel link, history); colour says why: red = charged with no answer, lavender = postponed.
function DecisionRow({ r, ctx, missedOn }) {
  return html`<li class=${'dq-row' + (missedOn ? ' missed' : ' later')}>
    <button type="button" class="dq-main" onClick=${() => ctx.openDrawer(r.id)} aria-label=${`${r.name}: open details`}><${Logo} r=${r} />
      <span class="dq-txt"><b class="dq-name">${r.name}</b><span class="dq-why">${missedOn ? html`<${Icon} n="alert" c="xs" />${`Charged on ${fmt(missedOn)} with no decision`}` : html`<${Icon} n="hourglass" c="xs" />${`Postponed · renews ${fmt(r.date)}`}`}<span class="dq-amt"> · ${amountLine(r)}</span></span></span></button>
    <div class="dq-act" role="group" aria-label=${`What did you decide about ${r.name}?`}><${Btn} v="secondary" sm onClick=${() => ctx.decide(r.id, 'cancelled')}>I cancelled it<//><${Btn} sm onClick=${() => ctx.decide(r.id, 'kept')}>Keep it<//></div>
  </li>`;
}
// Dashboard charts. Every bar is a button: a category opens the calendar filtered to it, a month opens that month.
const openCalendar = ({ cat: c, focus }) => { try { if (c) sessionStorage.setItem('rr-cat', c); if (focus) sessionStorage.setItem('rr-focus', focus); } catch (e) { /* ok */ } go('reminders'); };
function CatBars({ data: all }) {
  // Only categories that cost something, biggest first (empty ones just said "No cost").
  const data = all.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  if (!data.length) return html`<span class="c2">No costs yet. Add an amount to a reminder to see where your money goes.</span>`;
  const max = Math.max(...data.map((d) => d.value), 1); const total = data.reduce((s, d) => s + d.value, 0); const top = data[0];
  return html`<div class="cb-rows">${data.map((d) => html`<button type="button" class="cb-row" key=${d.id} aria-label=${`${d.label}: ${money(d.value)} a year. Show in the calendar`} onClick=${() => openCalendar({ cat: d.id })}>
      <span class="c2 cb-lab">${d.label}</span><span class="cb-track" aria-hidden="true"><i class="cb-fill" style=${{ width: `${Math.max(d.value / max * 100, 3)}%` }}></i></span><b class="cb-val">${money(d.value)}</b><span class="c3 cb-go" aria-hidden="true"><${Icon} n="chevron-right" c="s" /></span></button>`)}</div>
    <span class="small c3">${data.length === 1 ? `All your yearly costs are ${top.label.toLowerCase()}.` : `${top.label} are the biggest share: ${Math.round(top.value / total * 100)}% of your yearly total.`}</span>`;
}
function MonthBars({ data }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const peak = [...data].sort((a, b) => b.value - a.value).slice(0, 2).filter((d) => d.value > 0).map((d) => d.long);
  const todayIso = R.iso(R.today());
  return html`<div class="mb" role="group" aria-label="Charges per month">${data.map((d) => { const isPeak = peak.includes(d.long);
      return html`<button type="button" class="mb-col" key=${d.long} aria-label=${`${d.long}: ${money(d.value)}. Open in the calendar`} onClick=${() => openCalendar({ focus: d.start.slice(0, 7) === todayIso.slice(0, 7) ? todayIso : d.start })}>
        <span class="mb-val" aria-hidden="true">${moneyShort(d.value)}</span><span class="mb-track" aria-hidden="true"><i class=${'mb-fill' + (isPeak ? ' peak' : '')} style=${{ height: `${d.value ? Math.max(d.value / max * 100, 4) : 0}%` }}></i></span><span class="mb-lab">${d.label}</span></button>`; })}</div>
    <span class="small c3">${peak.length ? `Peaks in ${peak.map((l) => l.split(' ')[0]).join(' and ')}.` : 'No charges in the next 6 months.'}</span>`;
}
// The reminder's own note. row = list (2 lines max), card = Added/Saved card (own section under a divider).
const NoteLine = ({ note, row, card }) => (note && note.trim()) ? html`<div class=${'note-line' + (row ? ' in-row' : '') + (card ? ' in-card' : '')} title=${row ? note : undefined}><span class="note-txt">${note.trim()}</span></div>` : null;
// A row for a charge that went through with no decision (rows in the calendar and lists carry that charge's date).
const isMissedRow = (r, ctx) => { const real = ctx.state.reminders.find((x) => x.id === r.id); return !!real && R.missedCharge(real) === r.date; };
function Row({ r, ctx, isNew }) {
  // A div (not a <button>) so its text can be selected and copied; selecting doesn't open the details.
  const open = () => { const sel = window.getSelection && String(window.getSelection()); if (!sel || !sel.trim()) ctx.openDrawer(r.id); };
  return html`<div class=${'rrow' + (isNew ? ' is-new' : '')} role="button" tabindex="0" onClick=${open} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ctx.openDrawer(r.id); } }} aria-label=${`${isNew ? L.t('New reminder') + ', ' : ''}${L.t(r.name)}, ${L.t(amountLine(r))}, ${fmt(r.date)}, ${L.t(rel(R.daysUntil(r.date)))}, ${r.status === 'unfinished' ? L.t('unfinished decision') + ': ' + L.t(r.reason) : L.t(r.status)}${r.note ? ', ' + L.t('note') + ': ' + L.t(r.note) : ''}`}>
    <${Logo} r=${r} /><span class="nm grow col" style=${{ gap: 2 }}><span class="nm-line"><b class="h3" style=${{ fontSize: 16 }}>${r.name}</b><span class="nm-cat">/ ${r.plan || cat(r.category).one}</span>${r.trial && html`<span class="badge t-amber">Free trial</span>`}</span><${NoteLine} note=${r.note} row />${r.status === 'unfinished' && html`<span class="small cb row gap4 reason-inline ic-top"><${Icon} n="hourglass" c="xs" />Postponed: ${r.reason}</span>`}${(isNew || r.status === 'kept' || r.status === 'cancelled') && html`<span class="st-inline">${isNew ? html`<span class="badge t-brand">New</span>` : isMissedRow(r, ctx) ? html`<span class="badge t-red"><${Icon} n="alert" />Missed</span>` : html`<${StatusBadge} r=${r} />`}</span>`}</span>
    <span class="amt"><b class="h3" style=${{ fontSize: 16, display: 'block' }}>${r.amount ? rMoney(r) : '—'}</b>${approx(r) && html`<span class="small c3 amt-main">${approx(r)}</span>`}<span class="small c3">${r.category === 'document' ? 'Expires' : cyc(r.cycle).label}</span><span class="mob-badge"><${UrgBadge} r=${r} /></span></span>
    <span class="when"><span class="date">${fmt(r.date)}</span><${UrgBadge} r=${r} /></span><span class="st">${isNew ? html`<span class="badge t-brand">New</span>` : isMissedRow(r, ctx) ? html`<span class="badge t-red"><${Icon} n="alert" />Missed</span>` : html`<${StatusBadge} r=${r} />`}${r.status === 'unfinished' && r.reason && html`<span class="st-reason">Postponed: ${r.reason}</span>`}</span><span class="chev c3"><${Icon} n="chevron-right" /></span>
  </div>`;
}

// ---------- Drawer ----------
function Drawer({ r, ctx, onClose }) {
  const ref = useOverlay(onClose);
  // On small screens the details are a full page: the page behind mustn't scroll (no second scrollbar).
  useEffect(() => { document.documentElement.classList.add('drawer-open'); return () => document.documentElement.classList.remove('drawer-open'); }, []); const n = R.daysUntil(r.date);
  // Ask "keep or cancel?" only when it's time to decide: a postponed decision, or the charge is inside the reminder window.
  // Months away there is nothing to decide, so the panel says when we'll ask instead.
  const missedOn = R.missedCharge(r);
  const decideNow = !!missedOn || r.status === 'unfinished' || (!R.keptNow(r) && n <= Math.max(Number(r.remind) || 0, 7));
  const remindOn = (() => { const d = R.iso(R.addDays(R.parse(r.date), -(Number(r.remind) || 0))); return R.daysUntil(d) < 0 ? R.iso(R.today()) : d; })();
  const [mail, setMail] = useState({ s: 'idle', msg: '' });
  const sendTest = async () => {
    setMail({ s: 'sending', msg: '' });
    try { const d = await window.RRApi.sendReminder(r); setMail({ s: 'sent', msg: `Test email sent to ${d.to}. It can take a minute; if it’s not in your inbox, check Spam.` }); ctx.showToast(`Test email sent for ${r.name}`, `It went to ${d.to}.`, null); }
    catch (e) { setMail({ s: 'error', msg: e.message, code: e.code }); }
  };
  const testNotif = async () => {
    const c = notifCopy(r); const ok = await window.RRPush.show(c.title, c.body, 'test-' + r.id, r.id);
    setMail(ok ? { s: 'notif', msg: 'Test notification sent. Look at the corner of your screen.' } : { s: 'notif-err', msg: 'This browser didn’t show it. Check that notifications are allowed for this site.' });
  };
  const resend = () => ctx.auth.resendVerification().then(() => setMail({ s: 'sent', msg: `Confirmation link sent to ${R.USER.email}. Open it, then send the test email again.` })).catch((e) => setMail({ s: 'error', msg: ctx.auth.friendly(e) }));
  return html`<div class="scrim" onClick=${onClose}></div>
  <div class="drawer" role="dialog" aria-modal="true" aria-labelledby="dr-h" ref=${ref}>
    <div class="row gap12 drawer-head"><${Logo} r=${r} size="lg" /><div class="grow"><h2 class="h2" id="dr-h">${r.name}</h2><span class="c2">${cat(r.category).one}${r.plan ? ' · ' : ''}${r.plan || ''} · ${cyc(r.cycle).label}</span></div><button class="icon-btn" aria-label="Edit reminder" title="Edit" onClick=${() => { onClose(); go('edit/' + r.id); }}><${Icon} n="pencil" c="s" /></button><button class="icon-btn dr-close" aria-label="Close details" onClick=${onClose} data-autofocus><span class="dr-x"><${Icon} n="x" c="s" /></span><span class="dr-back"><${Icon} n="chevron-left" /></span></button></div>
    <div class="drawer-body">
      <div class="row wrap"><${UrgBadge} r=${r} /><${StatusBadge} r=${r} />${r.trial && html`<span class="badge t-amber">Free trial</span>`}</div>
      ${r.status === 'unfinished' && html`<div class="reason"><span class="cb"><${Icon} n="hourglass" /></span><div><b>Postponed because: ${r.reason}</b><div class="small c2">${r.followUp ? `Follow-up on ${fmt(r.followUp)}.` : ''}${r.note ? ` Your note: “${r.note}”` : ''}</div></div></div>`}
      ${r.status !== 'cancelled' ? html`<div class="col gap12">
        <${ServiceLink} r=${r} />
        <span class="small c3">${r.link ? `Opens ${hostOf(r.link)} in a new tab. ` : ''}RenewDuck never cancels anything for you — you do it on the service, then tell us here.</span></div>`
      : html`<div class="decided"><span class="decided-ic"><${Icon} n="circle-x" /></span><div class="grow"><b>You cancelled this</b><div class="small c2">${`It no longer counts in your totals and we won’t remind you. Marked on ${fmt(([...r.history].reverse().find((h) => h.type === 'cancelled') || { date: R.iso(R.today()) }).date)}.`}</div>
        <div class="decided-q"><span class="small c2">Marked it by mistake, or still paying?</span><${Btn} v="secondary" sm icon="refresh" onClick=${() => ctx.changeDecision(r.id, 'kept')}>I still pay for it<//></div></div></div>`}
      <dl class="card facts" style=${{ margin: 0 }}>
        <div><dt>${r.trial ? 'After the trial' : 'Amount'}</dt><dd>${amountLine(r)}</dd></div>${r.amount > 0 && r.cycle !== 'one-time' && html`<div><dt>Per year</dt><dd>${money(R.monthlyEq({ ...r, status: 'active' }, true) * 12, R.curOf(r))}</dd></div>`}
        <div><dt>${r.category === 'document' ? 'Expires' : r.trial ? 'Trial ends' : 'Next charge'}</dt><dd>${fmt(r.date)} (${rel(n).toLowerCase()})</dd></div>
        ${r.since && html`<div><dt>Using since</dt><dd>${(() => { const months = Math.max(0, (R.today() - R.parse(r.since)) / (1000 * 60 * 60 * 24 * 30.44)); const paid = r.amount > 0 && r.cycle !== 'one-time' ? R.monthlyEq({ ...r, status: 'active' }, true) * months : 0;
          return `${fmt(r.since, { day: 'numeric', month: 'long', year: 'numeric' })}${paid >= 1 ? ` · about ${money(paid, R.curOf(r))} paid so far` : ''}`; })()}</dd></div>`}
        <div><dt>Remind me</dt><dd>${remindTxt(r.remind)} · ${r.channel === 'email' ? 'Email' : 'Browser'}</dd></div>
        ${r.note && r.note.trim() ? html`<div class="note-row"><dt>Note</dt><dd>${r.note.trim()}</dd></div>` : html`<div><dt>Note</dt><dd>—</dd></div>`}</dl>
      ${r.status !== 'cancelled' && (r.channel === 'email' ? html`<div class="col" style=${{ gap: 8 }}><b>Email reminder</b>
        ${R.CLOUD_ACCOUNT ? html`<span class="small c2">On the reminder day we email <b>${R.USER.email}</b>. Send yourself a test now to see it.</span>
        <div><${Btn} v="secondary" sm icon="mail" loading=${mail.s === 'sending'} onClick=${sendTest}>${mail.s === 'sending' ? 'Sending…' : 'Send test email'}<//></div>`
        : html`<span class="small c2">Emails go to your own address. Log in with Google or a real email account to get them.</span>`}
        <span aria-live="polite">${mail.s === 'sent' ? html`<span class="msg ok"><${Icon} n="circle-check" c="xs" />${mail.msg}</span>` : mail.s === 'error' ? html`<span class="msg err" role="alert"><${Icon} n="info" c="xs" />${mail.msg}</span>${mail.code === 'unverified' && ctx.auth && html` <button type="button" class="link" onClick=${resend}>Send the confirmation link again</button>`}` : ''}</span></div>`
      : html`<div class="col" style=${{ gap: 8 }}><b>Browser notification</b>
        ${ctx.state.notif ? html`<span class="small c2">On the reminder day this browser shows a notification${R.CLOUD_ACCOUNT ? ', even if the app is closed' : ' while the app is open'}.</span>
          <div><${Btn} v="secondary" sm icon="bell" onClick=${testNotif}>Send test notification<//></div>`
        : ctx.state.notifBlocked ? html`<span class="small c2">Notifications are blocked for this site. To get reminders here, allow them in your browser’s site settings — the icon to the left of the address.</span>`
        : html`<span class="small c2">Notifications are off on this device, so we can’t remind you here.</span>
          <div><${Btn} v="secondary" sm icon="bell" onClick=${ctx.enableNotifications}>Turn on notifications<//></div>`}
        <span aria-live="polite">${mail.s === 'notif' ? html`<span class="msg ok"><${Icon} n="circle-check" c="xs" />${mail.msg}</span><span class="msg hint notif-help"><${Icon} n="info" c="xs" />Don’t see it? Check that your device’s settings allow notifications for this browser, and turn off Do Not Disturb or Focus.</span>` : mail.s === 'notif-err' ? html`<span class="msg err" role="alert"><${Icon} n="info" c="xs" />${mail.msg}</span>` : ''}</span></div>`)}
      <div class="col gap12"><b>History</b>${[...r.history].reverse().map((h) => html`<div class="row gap12"><span class="logo sm" style=${{ background: 'var(--subtle)', color: 'var(--text-2)' }}><${Icon} n=${{ created: 'calendar-plus', reminded: 'bell-ring', postponed: 'hourglass', cancelled: 'circle-x', kept: 'circle-check', edited: 'pencil' }[h.type] || 'info'} c="xs" /></span><div><div>${h.text}</div><div class="small c3">${fmt(h.date)}</div></div></div>`)}</div>
      <button type="button" class="link danger-link" onClick=${() => ctx.confirm({ title: `Delete the ${r.name} reminder?`, body: `This removes the reminder, its note and history from RenewDuck. It doesn’t cancel your ${r.name} subscription.`, tip: 'Stopped paying? Use “I cancelled it” instead — it keeps the history.', ok: 'Delete reminder', danger: true, onOk: () => ctx.remove(r.id) })}><${Icon} n="trash" c="s" />Delete reminder</button>
    </div>
    ${r.status !== 'cancelled' && (decideNow ? html`<div class="drawer-foot" role="group" aria-labelledby="dr-q">${missedOn && html`<span class="msg warn ic-top"><${Icon} n="alert" c="xs" />${`Charged on ${fmt(missedOn)} with no decision. Did you keep it or cancel it?`}</span>`}<span class=${'small c2' + (missedOn ? ' sr-only' : '')} id="dr-q">What did you decide?</span>
      <div class="row gap8"><${Btn} icon="check" full onClick=${() => { ctx.decide(r.id, 'kept'); onClose(); }}>Keep it<//><${Btn} v="secondary" icon="x" full onClick=${() => { ctx.decide(r.id, 'cancelled'); onClose(); }}>I cancelled it<//></div>
      <${Btn} v="ghost" sm icon="hourglass" full onClick=${() => { onClose(); ctx.openLater(r.id); }}>Decide later<//></div>`
    : html`<div class="drawer-foot calm"><span class="small c2 row gap8 ic-top"><span class="msg-ic"><${Icon} n=${R.keptNow(r) ? 'circle-check' : 'clock'} c="xs" /></span>${R.keptNow(r) ? `You’re keeping it. We’ll remind you again before the next charge.` : `Nothing to decide yet. We’ll remind you on ${fmt(remindOn)}.`}</span>
      <button type="button" class="link small" style=${{ alignSelf: 'flex-start' }} onClick=${() => { R.keptNow(r) ? ctx.changeDecision(r.id, 'cancelled') : ctx.decide(r.id, 'cancelled'); onClose(); }}>${R.keptNow(r) ? 'Changed your mind? I cancelled it' : 'Already cancelled it?'}</button></div>`)}
  </div>`;
}


// ---------- "Added" popup over the calendar (after Save reminder) ----------
function AddedDialog({ r, ctx }) {
  const toList = () => ctx.setAdded({ ...ctx.added, phase: 'new' });
  const another = () => { ctx.setAdded(null); go('new'); };
  const ref = useOverlay(toList);
  const rd = R.iso(R.addDays(R.parse(r.date), -r.remind)); const remindOn = R.daysUntil(rd) < 0 ? R.iso(R.today()) : rd;
  const total = R.analytics(ctx.state.reminders).month;
  return html`<div class="scrim" onClick=${toList}></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ad-h" ref=${ref} style=${{ width: 520, alignItems: 'center', textAlign: 'center' }}>
    <span class="logo lg" style=${{ background: 'var(--success-subtle)', color: 'var(--success)' }}><${Icon} n="circle-check" /></span>
    <h2 class="h2" id="ad-h">Added. We’ll remind you on ${fmt(remindOn)}</h2>
    <div class="col" style=${{ padding: 16, background: 'var(--subtle)', borderRadius: 12, width: '100%', textAlign: 'left' }}><div class="row gap12"><${Logo} r=${r} /><div class="grow" style=${{ minWidth: 0 }}><b>${r.name} · ${amountLine(r)}</b><div class="small c3">${r.category === 'document' ? 'Expires' : r.trial ? 'Trial ends' : 'Renews'} ${fmt(r.date)} · reminder ${remindTxt(r.remind)}, ${r.channel === 'email' ? 'by email' : 'in the browser'}</div></div></div><${NoteLine} note=${r.note} card /></div>
    <${ChannelNote} r=${r} ctx=${ctx} on=${remindOn} />
    <p class="c2" style=${{ margin: 0 }}>It’s already on your dashboard and in your list.${total ? ` Your monthly total is now ${money(total)}.` : ''}</p>
    <div class="row wrap" style=${{ justifyContent: 'center' }}><${Btn} v="secondary" icon="plus" onClick=${another}>Add another<//><${Btn} iconR="arrow-right" data-autofocus onClick=${toList}>Go to my list<//></div>
  </div>`;
}

// Grey tip box in pop-ups: the icon sits on the first line of text (like the green/amber notices).
const tipBox = (text) => html`<div class="row gap12 small c2" style=${{ padding: '10px 14px', background: 'var(--subtle)', borderRadius: 8, alignItems: 'flex-start' }}><span class="msg-ic"><${Icon} n="info" c="s" /></span><div>${text}</div></div>`;

// Says exactly where the reminder will go: which email address, or this browser.
function ChannelNote({ r, ctx, on }) {
  const when = fmt(on);
  const box = (icon, tone, body) => html`<div class="row gap12" role="status" style=${{ padding: 14, borderRadius: 12, width: '100%', textAlign: 'left', background: tone === 'ok' ? 'var(--success-subtle)' : 'var(--warning-subtle)', alignItems: 'flex-start' }}><span class="msg-ic" style=${{ color: tone === 'ok' ? 'var(--success)' : 'var(--warning)' }}><${Icon} n=${icon} c="s" /></span><div class="small" style=${{ color: 'var(--text)' }}>${body}</div></div>`;
  if (r.channel === 'email') return R.CLOUD_ACCOUNT
    ? box('mail', 'ok', html`<b>Email reminder is set.</b> ${`We’ll email you on ${when}:`} <b>${R.USER.email}</b>. ${'If it isn’t in your inbox, check Spam and mark it “Not spam”.'}`)
    : box('info', 'warn', html`<b>Email reminders need a real account.</b> ${`Log in with Google or your email account and we’ll email you on ${when}.`}`);
  if (ctx.state.notif) return box('bell', 'ok', html`<b>You’re all set.</b> ${`Notifications are on, so we’ll remind you in this browser on ${when}${R.CLOUD_ACCOUNT ? ' — even if the app is closed' : ''}.`}`);
  if (ctx.state.notifBlocked) return box('bell-off', 'warn', html`<b>Notifications are blocked for this site.</b> ${`To get this reminder on ${when}, allow them in your browser’s site settings — the icon to the left of the address.`}`);
  // Same box as the other messages: icon, bold lead, text — and a compact link to act.
  return box('bell', 'warn', html`<b>${`Remind you on ${when}?`}</b> ${`Browser notifications are off. Allow them and this browser will remind you about ${r.name}${R.CLOUD_ACCOUNT ? ', even when the app is closed' : ''}.`}
    <div style=${{ marginTop: 8 }}><button type="button" class="link" onClick=${ctx.enableNotifications}>Allow notifications</button></div>`);
}

// ---------- Decide later ----------
function DecideLater({ r, ctx, onClose }) {
  // If the charge is today or already past, the deadline becomes the next renewal (recurring) or none (one-time).
  const n0 = R.daysUntil(r.date); const passed = n0 < 1;
  const nextCharge = (() => {
    if (!passed) return r.date;
    if (r.cycle === 'one-time') return null;
    let d = R.parse(r.date); const a = d.getDate(); let g = 0;
    while (R.daysUntil(R.iso(d)) < 1 && g++ < 400) d = R.step(d, r.cycle, a) || R.addMonths(d, 1, a);
    return R.iso(d);
  })();
  const charge = nextCharge || R.iso(R.addDays(R.today(), 30)); const n = R.daysUntil(charge);
  const [reason, setReason] = useState(r.reason || ''); const [note, setNote] = useState(r.note || '');
  const opts = [['Tomorrow', 1], ['In 3 days', 3], ...(nextCharge ? [[passed ? 'The day before the next charge' : 'The day before the charge', n - 1]] : []), ['Next week', 7]].map(([l, d]) => ({ l, d, date: R.iso(R.addDays(R.today(), d)), ok: d >= 1 && d <= n }));
  const [pick, setPick] = useState((opts.find((o) => o.ok) || {}).date || ''); const [custom, setCustom] = useState(''); const [why, setWhy] = useState(''); const [err, setErr] = useState('');
  // Cancelling or closing leaves the reminder exactly as it was; only “Save and remind me” changes it.
  const close = onClose;
  const ref = useOverlay(close);
  const submit = () => {
    const fu = custom || pick; if (!fu) { setWhy('Choose when we should remind you.'); return; }
    if (R.daysUntil(fu) > n) { setWhy(`Pick a date on or before ${fmt(charge)} — after that, ${r.name} renews before you decide.`); return; }
    ctx.postpone(r.id, reason || 'Not decided yet', note, fu); onClose();
  };
  return html`<div class="scrim" onClick=${close}></div>
  <div class="dialog later" role="dialog" aria-modal="true" aria-labelledby="dl-h" ref=${ref}>
    <div class="row gap12 later-head"><${Logo} r=${r} /><div class="grow"><h2 class="h2" id="dl-h">Decide later</h2><span class="c2 small">${r.name} · ${r.amount ? rMoney(r) + ' · ' : ''}renews ${fmt(r.date)} (${rel(n0).toLowerCase()})</span></div><button class="icon-btn" aria-label="Cancel. Nothing changes." onClick=${close}><${Icon} n="x" c="s" /></button></div>
    <div class="later-body">${passed && html`<div class="row gap12 small ic-top" role="note" style=${{ padding: '10px 14px', background: 'var(--warning-subtle)', borderRadius: 8, color: 'var(--text)' }}><span class="msg-ic" style=${{ color: 'var(--warning)' }}><${Icon} n="info" c="s" /></span><div>${`${n0 === 0 ? 'This charge is today' : 'This charge date has passed'}, so it may already have gone through. ${nextCharge ? `Pick a reminder before the next one on ${fmt(nextCharge)}.` : 'Pick when to remind you.'}`}</div></div>`}
    <div class="col gap12" role="radiogroup" aria-labelledby="dl-r"><b id="dl-r">What’s stopping you right now? <span class="c3" style=${{ fontWeight: 400 }}>(optional)</span></b><div class="row wrap">${R.REASONS.map((x) => html`<button class="chip" role="radio" aria-checked=${reason === x} data-autofocus=${x === R.REASONS[0] ? true : undefined} onClick=${() => { setReason(x); setErr(''); }}>${reason === x && html`<${Icon} n="check" c="s" />`}${x}</button>`)}</div>
      ${err && html`<span class="msg err"><${Icon} n="info" c="xs" />${err}</span>`}
      <label class="sr-only" for="dl-note">Note</label><${Clear} show=${!!note} label="Clear note" target="dl-note" onClear=${() => setNote('')}><${GrowText} id="dl-note" maxlength=${NOTE_MAX} placeholder=${reason === 'Other' ? 'What’s stopping you? (optional)' : 'Note for future you, e.g. “Ask Sam for the password” (optional)'} value=${note} onInput=${(e) => setNote(e.target.value)} /><//></div>
    <div class="col" style=${{ gap: 8 }} role="radiogroup" aria-labelledby="dl-f"><b id="dl-f">Remind me again</b>
      ${opts.map((o) => html`<button class="radio" role="radio" aria-checked=${!custom && pick === o.date && o.ok} aria-disabled=${!o.ok} onClick=${() => { if (!o.ok) { setWhy(o.d < 1 ? 'That’s today — pick a later time.' : `Not later than ${fmt(charge)}: after that, ${r.name} renews before you decide.`); return; } setPick(o.date); setCustom(''); setWhy(''); }}>
        <span class="dot"></span><span class="grow"><span style=${{ display: 'block', fontWeight: 500 }}>${o.l}</span><span class="small c3">${o.d >= 1 ? fmt(o.date) + ', 9:00' : 'Not available'}${!o.ok && o.d >= 1 ? ' — after the charge' : ''}</span></span>${!o.ok && html`<${Icon} n="lock" c="s" />`}</button>`)}
      <div class="row gap12"><label for="dl-date" class="c2" style=${{ whiteSpace: 'nowrap' }}>Or pick a date</label><${DateField} id="dl-date" height=${40} min=${R.iso(R.addDays(R.today(), 1))} max=${charge} value=${custom} placeholder="Choose a date" onChange=${(v) => { setCustom(v); setWhy(v && R.daysUntil(v) > n ? `Pick a date on or before ${fmt(charge)} — after that, ${r.name} renews before you decide.` : ''); }} /></div>
      ${why && html`<span class="msg warn" role="alert"><${Icon} n="info" c="xs" />${why}</span>`}</div>
    </div>
    <div class="row gap8 later-foot"><${Btn} v="secondary" onClick=${close}>Cancel<//><${Btn} icon="clock" full onClick=${submit}>Save and remind me<//></div>
  </div>`;
}
function Confirm({ title, body, tip, ok, danger, onOk, onClose }) {
  const ref = useOverlay(onClose);
  return html`<div class="scrim" style=${{ zIndex: 58 }} onClick=${onClose}></div><div class="dialog alert" style=${{ width: 520, zIndex: 61 }} role="alertdialog" aria-modal="true" aria-labelledby="cf-h" aria-describedby="cf-b" ref=${ref}>
    ${danger && html`<span class="logo lg" style=${{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}><${Icon} n="trash" /></span>`}
    <h2 class="h2" id="cf-h">${title}</h2><p class="c2" id="cf-b" style=${{ margin: 0 }}>${body}</p>${tip && tipBox(tip)}
    <div class="row dialog-btns"><${Btn} v="secondary" data-autofocus onClick=${onClose}>${danger ? 'Keep reminder' : 'Cancel'}<//><${Btn} v=${danger ? 'danger' : 'primary'} icon=${danger ? 'trash' : undefined} onClick=${() => { onOk(); onClose(); }}>${ok}<//></div></div>`;
}

// ---------- Delete account ----------
function DeleteAccount({ ctx, count, onDelete, onClose }) {
  const busyRef = useRef(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [pw, setPw] = useState('');
  const close = () => { if (!busyRef.current) onClose(); };
  const ref = useOverlay(close);
  const isEmail = R.USER.provider === 'email';
  const submit = async () => {
    if (isEmail && !pw) { setErr('Enter your password to confirm it’s you.'); document.getElementById('del-pw').focus(); return; }
    setErr(''); setBusy(true); busyRef.current = true;
    try { await onDelete(pw); }
    catch (e) {
      busyRef.current = false; setBusy(false);
      const c = (e && e.code) || '';
      if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return; // changed their mind
      setErr(['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(c) ? 'That password isn’t right. Nothing was deleted.' : (ctx.auth ? ctx.auth.friendly(e) : 'Something went wrong.') + ' Nothing was deleted.');
    }
  };
  return html`<div class="scrim" style=${{ zIndex: 58 }} onClick=${close}></div>
  <div class="dialog alert" style=${{ width: 520, zIndex: 61 }} role="alertdialog" aria-modal="true" aria-labelledby="da-h" aria-describedby="da-b" ref=${ref}>
    <span class="logo lg" style=${{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}><${Icon} n="trash" /></span>
    <h2 class="h2" id="da-h">Delete your account?</h2>
    <div class="col gap12" id="da-b">
      <p class="c2" style=${{ margin: 0 }}>Your account <b style=${{ color: 'var(--text)' }}>${R.USER.email}</b>${count === 0 ? ' will be deleted for good.' : count === 1 ? ' and your reminder will be deleted for good.' : ` and all ${count} reminders will be deleted for good.`} Reminder emails and notifications will stop.</p>
      ${tipBox('Your subscriptions stay active. Cancel them on each service’s website.')}
      ${isEmail ? html`<div class="field"><label for="del-pw">Enter your password to confirm</label>
          <input id="del-pw" class=${'input' + (err && !pw ? ' err' : '')} type="password" autocomplete="current-password" value=${pw} onInput=${(e) => setPw(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') submit(); }} /></div>`
        : html`<p class="small c2" style=${{ margin: 0 }}>Google will ask you to confirm it’s you.</p>`}
      ${err && html`<span class="msg err" role="alert"><${Icon} n="info" c="xs" />${err}</span>`}
    </div>
    <div class="row dialog-btns"><${Btn} v="secondary" data-autofocus disabled=${busy} onClick=${close}>Keep my account<//><${Btn} v="danger" icon="trash" loading=${busy} onClick=${submit}>${busy ? 'Deleting…' : 'Delete account'}<//></div>
  </div>`;
}

// ---------- Create / edit ----------
// ---------- DateField: custom date picker in the app's style (replaces the native <input type="date">) ----------
const WEEK_S = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
function DateField({ id, value, onChange, min, max, className = '', height, describedBy, invalid, placeholder = 'Select a date' }) {
  const [open, setOpen] = useState(false); const [up, setUp] = useState(false); const [shiftX, setShiftX] = useState(0); const [pickW, setPickW] = useState(316);
  const base = value ? R.parse(value) : R.today();
  const [month, setMonth] = useState(new Date(base.getFullYear(), base.getMonth(), 1));
  const [focus, setFocus] = useState(value || R.iso(R.today()));
  const wrap = useRef(null); const gridRef = useRef(null);
  const todayIso = R.iso(R.today());
  const ok = (iso) => (!min || iso >= min) && (!max || iso <= max);
  const openIt = () => {
    const b = value ? R.parse(value) : R.today(); setMonth(new Date(b.getFullYear(), b.getMonth(), 1)); setFocus(value || (ok(todayIso) ? todayIso : (min || max || todayIso)));
    try { const r = wrap.current.getBoundingClientRect(); setUp(window.innerHeight - r.bottom < 380 && r.top > 380); /* keep the picker inside its dialog/card (and the screen), never wider than the room it has */
      const vw = document.documentElement.clientWidth; const host = wrap.current.closest('.dialog, .card, .onb3-svc'); const hb = host ? host.getBoundingClientRect() : { left: 0, right: vw };
      const lo = Math.max(hb.left, 0) + 8, hi = Math.min(hb.right, vw) - 8; const w = Math.min(vw <= 480 ? 296 : 316, Math.max(260, hi - lo));
      setPickW(w); setShiftX(Math.max(lo - r.left, Math.min(0, hi - r.left - w))); } catch (e) { /* ok */ }
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const out = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', out); return () => document.removeEventListener('mousedown', out);
  }, [open]);
  useEffect(() => { if (open && gridRef.current) { const el = gridRef.current.querySelector(`[data-d="${focus}"]`); if (el) el.focus({ preventScroll: true }); } }, [open, focus, month]);
  const first = new Date(month.getFullYear(), month.getMonth(), 1); const lead = (first.getDay() + 6) % 7;
  const start = R.addDays(first, -lead);
  const cells = [...Array(42)].map((_, i) => R.addDays(start, i));
  const pick = (iso) => { if (!ok(iso)) return; onChange(iso); setOpen(false); setTimeout(() => { const t = document.getElementById(id); if (t) t.focus(); }, 0); };
  const go2 = (iso) => { const d = R.parse(iso); setFocus(iso); if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const onKey = (e) => {
    const d = R.parse(focus); let n = null;
    if (e.key === 'ArrowLeft') n = R.addDays(d, -1); else if (e.key === 'ArrowRight') n = R.addDays(d, 1); else if (e.key === 'ArrowUp') n = R.addDays(d, -7); else if (e.key === 'ArrowDown') n = R.addDays(d, 7);
    else if (e.key === 'PageUp') n = R.addMonths(d, -1); else if (e.key === 'PageDown') n = R.addMonths(d, 1);
    else if (e.key === 'Home') n = R.addDays(d, -((d.getDay() + 6) % 7)); else if (e.key === 'End') n = R.addDays(d, 6 - ((d.getDay() + 6) % 7));
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); const t = document.getElementById(id); if (t) t.focus(); return; }
    else if (e.key === 'Tab') { setOpen(false); return; }
    if (n) { e.preventDefault(); go2(R.iso(n)); }
  };
  const shift = (k) => setMonth(new Date(month.getFullYear(), month.getMonth() + k, 1));
  const label = L.date(month, { month: 'long', year: 'numeric' });
  return html`<div class="datefield" ref=${wrap}>
    <button type="button" id=${id} class=${'input datebtn ' + className + (open ? ' open' : '')} style=${height ? { height } : undefined} aria-haspopup="dialog" aria-expanded=${open} aria-invalid=${invalid ? 'true' : undefined} aria-describedby=${describedBy} onClick=${() => (open ? setOpen(false) : openIt())} onKeyDown=${(e) => { if ((e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') && !open) { e.preventDefault(); openIt(); } }}>
      <span class=${'grow' + (value ? '' : ' c3')}>${value ? fmt(value, { day: 'numeric', month: 'long', year: 'numeric' }) : placeholder}</span><${Icon} n="calendar" c="s" /></button>
    ${open && html`<div class=${'dp' + (up ? ' up' : '')} style=${{ left: shiftX + 'px', width: pickW + 'px' }} role="dialog" aria-label=${'Choose a date, ' + label} onKeyDown=${onKey}>
      <div class="dp-head"><b class="dp-title" aria-live="polite">${label}</b><span class="row" style=${{ gap: 4 }}><button type="button" class="icon-btn" aria-label="Today" title="Today" disabled=${!ok(todayIso)} onClick=${() => pick(todayIso)}><${Icon} n="calendar-today" c="s" /></button><button type="button" class="icon-btn" aria-label="Previous month" onClick=${() => shift(-1)}><${Icon} n="chevron-left" /></button><button type="button" class="icon-btn" aria-label="Next month" onClick=${() => shift(1)}><${Icon} n="chevron-right" /></button></span></div>
      <div class="dp-grid" role="grid" aria-label=${label} ref=${gridRef}>
        ${WEEK_S.map((w) => html`<span class="dp-wd" aria-hidden="true" key=${w}>${w}</span>`)}
        ${cells.map((d) => { const iso = R.iso(d); const out = d.getMonth() !== month.getMonth(); const dis = !ok(iso);
          return html`<button type="button" key=${iso} data-d=${iso} role="gridcell" class=${'dp-day' + (out ? ' out' : '') + (iso === value ? ' sel' : '') + (iso === todayIso ? ' today' : '')} disabled=${dis} tabindex=${iso === focus ? 0 : -1} aria-selected=${iso === value} aria-current=${iso === todayIso ? 'date' : undefined} aria-label=${L.date(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (iso === todayIso ? ', ' + L.t('today') : '')} onClick=${() => pick(iso)}>${d.getDate()}</button>`; })}
      </div>
      <div class="dp-foot"><span class="small c3">Arrow keys move · Enter picks · Esc closes</span></div>
    </div>`}
  </div>`;
}

function CreateForm({ ctx, editId }) {
  const editing = editId && ctx.state.reminders.find((r) => r.id === editId);
  const blank = { name: '', category: 'subscription', amount: '', currency: CUR, cycle: 'monthly', date: '', remind: 7, channel: defaultChannel(), note: '', link: '', tone: 'lavender', plan: '', trial: false, since: '' };
  const [f, setF] = useState(editing ? { ...editing, currency: R.curOf(editing), amount: editing.amount ? String(editing.amount) : '', plan: editing.plan || '', trial: !!editing.trial, since: editing.since || '' } : blank);
  const [dirty, setDirty] = useState(false); const [errors, setErrors] = useState({}); const [saving, setSaving] = useState(false); const [done, setDone] = useState(null);
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [hi, setHi] = useState(0); const [tpl, setTpl] = useState(null);
  // Two stages for a new reminder: pick a service (or 'Enter manually'), then its details. Editing opens on the details.
  const [manualOn, setManualOn] = useState(false);
  // Online lookup of a service that isn't in the list: { q, status: 'loading' | 'found' | 'none' | 'error', t, s, error, code }
  const [look, setLook] = useState(null);
  const runLookup = (raw) => { const qq = String(raw || '').trim(); if (qq.length < 2) return; setOpen(false); setLook({ q: qq, status: 'loading' });
    window.RRApi.lookupService(qq, CUR).then((d) => setLook(d.service ? { q: qq, status: 'found', s: d.service, t: addOnline(d.service) } : { q: qq, status: 'none' }))
      .catch((e) => setLook({ q: qq, status: 'error', error: e.message, code: e.code })); };
  const [moreOpen, setMoreOpen] = useState(!!(editing && (editing.link || editing.note)));
  const loading = useLoading('form');
  const REMIND_OPTS = [1, 3, 7, 14, 30];
  // The "every N" number while it's being typed (may be briefly empty); the saved interval lives in f.cycle.
  const [customN, setCustomN] = useState(() => { const sp = editing && R.CUSTOM_RE.test(editing.cycle || '') ? R.cycleSpan(editing.cycle) : null; return String(sp ? sp.n : 4); });
  const [pref, setPref] = useState(editing ? editing.remind : 7); // the lead time the person actually asked for
  const leadDays = (date) => (date ? R.daysUntil(date) : null);
  // A reminder can't fire in the past: only offer lead times that fit before the charge, and fall back to the largest that fits.
  const fitRemind = (p, date) => { const l = leadDays(date); if (l === null) return p; if (l < 1) return 0; const ok = REMIND_OPTS.filter((o) => o <= Math.min(p, l)); return ok.length ? ok[ok.length - 1] : 1; };
  const [edited, setEdited] = useState(false); // the person typed or chose something themselves
  const set = (k, v) => {
    setEdited(true);
    setF((x) => (k === 'date' ? { ...x, date: v, remind: fitRemind(pref, v) } : { ...x, [k]: v })); setDirty(true); if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  // However the date got here (typed, picked from a service, or an older reminder opened for editing),
  // the "remind me" choice must fit before it: 7 days can't be picked for a charge in 6 days.
  useEffect(() => { const l = leadDays(f.date); const bad = l !== null && (l < 1 ? f.remind !== 0 : (f.remind < 1 || f.remind > l)); if (bad) setF((x) => ({ ...x, remind: fitRemind(pref, x.date) })); }, [f.date, f.remind]);
  const results = q.trim() ? R.TEMPLATES.map((t) => [t, R.tplRank(t, q)]).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([t]) => t) : R.TEMPLATES.filter((t) => t.category === 'subscription').slice(0, 8);
  // Offer the online lookup when what's typed isn't exactly one of the known services.
  const lookReady = useLookupReady();
  const notKnown = q.trim().length >= 2 && !results.some((t) => t.name.toLowerCase() === q.trim().toLowerCase());
  const canLook = lookReady && notKnown;
  // Free search on the internet: real services with that name and their official sites (logo = the site's icon).
  const [web, setWeb] = useState({ q: '', items: [] });
  useEffect(() => {
    const qq = q.trim(); if (!notKnown || !window.RRApi || !window.RRApi.searchServices) { setWeb({ q: qq, items: [] }); return undefined; }
    const timer = setTimeout(() => window.RRApi.searchServices(qq).then((items) => setWeb((w) => (q.trim() === qq ? { q: qq, items } : w))), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const webItems = web.q === q.trim() ? web.items.filter((w) => !R.TEMPLATES.some((t) => !t.online && t.name.toLowerCase() === w.name.toLowerCase())) : [];
  const pickWeb = (w) => applyTpl(addOnline({ name: w.name, site: w.site, cancelUrl: '', category: 'subscription', plans: [], note: '', source: '' }));
  const webIdx = results.length; const lookIdx = webIdx + webItems.length;
  const manualIdx = lookIdx + (canLook ? 1 : 0);
  useEffect(() => { try { const n = loading ? null : sessionStorage.getItem('rr-tpl'); if (n && !editId) { sessionStorage.removeItem('rr-tpl'); const t = R.TEMPLATES.find((x) => x.name === n); if (t) applyTpl(t); } } catch (e) { /* ok */ } }, [loading]);
  useEffect(() => { try { const v = loading ? null : sessionStorage.getItem('rr-web'); if (v && !editId) { sessionStorage.removeItem('rr-web'); const w = JSON.parse(v); if (w && w.name && /^https:\/\//.test(w.site || '')) applyTpl(addOnline({ name: w.name, site: w.site, cancelUrl: '', category: 'subscription', plans: [], note: '', source: '' })); } } catch (e) { /* ok */ } }, [loading]);
  // From the main search: "Look up “X” online".
  useEffect(() => { try { const v = loading ? null : sessionStorage.getItem('rr-lookup'); if (v && !editId) { sessionStorage.removeItem('rr-lookup'); setQ(v); runLookup(v); } } catch (e) { /* ok */ } }, [loading]);
  const applyTpl = (t) => { setF((x) => { const price = R.priceOf(t, x.currency); const pl = (t.plans || []).find((p) => R.priceOf({ base: t.base, ua: t.ua, prices: p[1] }, x.currency) === price); return { ...x, link: t.url || x.link || '', name: t.name, category: t.category, amount: price ? String(price) : '', cycle: t.cycle, tone: t.tone, plan: pl ? pl[0] : '' }; }); setTpl(t.name); setQ(''); setOpen(false); setDirty(true); setErrors({}); setTimeout(() => { const el = document.getElementById(f.date ? 'f-amount' : 'f-date'); if (el) el.focus(); }, 0); };
  const manual = () => { setF((x) => ({ ...blank, name: q.trim() })); setTpl(null); setManualOn(true); setOpen(false); setQ(''); setTimeout(() => { const el = document.getElementById('f-name'); if (el) el.focus(); }, 0); };
  // Back to the service list; what's tied to the old service (name, price, link…) goes, the date stays.
  // If the person already filled something in, ask first, so nothing is lost by accident.
  const changeSvc = () => (edited ? ctx.confirm({ title: 'Choose another service?', body: 'What you’ve filled in for this service will be cleared. The date and reminder stay.', ok: 'Choose another', onOk: backToServices }) : backToServices());
  const backToServices = () => { setF((x) => ({ ...blank, date: x.date, remind: x.remind, channel: x.channel })); setTpl(null); setManualOn(false); setErrors({}); setEdited(false); setTimeout(() => { const el = document.getElementById('tpl'); if (el) { el.focus(); setOpen(true); } }, 0); };
  const cancel = useCallback(() => { const leave = () => go(editing ? 'reminders' : 'dashboard'); if (dirty && !done) ctx.confirm({ title: 'Discard this reminder?', body: 'You’ve started filling it in. If you leave now, these changes won’t be saved.', ok: 'Discard', onOk: leave }); else leave(); }, [dirty, done]);
  useEffect(() => { const h = () => cancel(); addEventListener('rr-cancel', h); return () => removeEventListener('rr-cancel', h); }, [cancel]);
  // Leaving through the navigation (or closing the tab) with unsaved input asks first, like Cancel does.
  useEffect(() => {
    if (!dirty || done) { leaveGuard = null; return undefined; }
    leaveGuard = (fn) => ctx.confirm({ title: 'Discard this reminder?', body: 'You’ve started filling it in. If you leave now, these changes won’t be saved.', ok: 'Discard', onOk: fn });
    const unload = (e) => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', unload);
    return () => { leaveGuard = null; removeEventListener('beforeunload', unload); };
  }, [dirty, done]);
  const amountNum = parseFloat(String(f.amount).replace(',', '.'));
  const amountBad = f.amount !== '' && (!/^\s*\d+([.,]\d{1,2})?\s*$/.test(String(f.amount)));
  const past = f.date && R.daysUntil(f.date) < 0;
  const remindDate = f.date ? R.iso(R.addDays(R.parse(f.date), -f.remind)) : '';
  const submit = (e) => {
    e && e.preventDefault(); const er = {};
    if (!f.name.trim()) er.name = 'Add a name so you know what this is, e.g. “Disney+”.';
    if (!f.date) er.date = 'Add the next charge or expiry date — we remind you before it.';
    if (amountBad) er.amount = 'Use numbers only, like 9.99.';
    const linkOk = normUrl(f.link); if (linkOk === null) er.link = 'This doesn’t look like a web address. Try netflix.com/cancelplan or paste the full link.';
    setErrors(er); if (er.link) setMoreOpen(true); if (Object.keys(er).length) { document.getElementById(er.name ? 'f-name' : er.amount ? 'f-amount' : er.date ? 'f-date' : 'f-link').focus(); return; }
    setSaving(true);
    setTimeout(() => {
      const rec = { ...f, link: normUrl(f.link) || '', id: editing ? editing.id : uid(), name: f.name.trim(), amount: isNaN(amountNum) ? 0 : amountNum, cycle: f.category === 'document' ? 'one-time' : f.cycle,
        plan: f.category !== 'document' && plans && planIdx >= 0 ? plans[planIdx][0] : '', trial: f.category !== 'document' && !!f.trial, since: f.category !== 'document' && f.since ? f.since : '',
        status: editing ? editing.status : 'active', reason: editing ? editing.reason : '', followUp: editing ? editing.followUp : '', history: editing ? editing.history : [{ type: 'created', date: R.iso(R.today()), text: 'Created' }] };
      ctx.upsert(rec); setSaving(false); setDirty(false);
      ctx.emailIfDueNow(rec);
      // After an edit the list opens as usual (today), not on the edited reminder's date; the toast says what was saved.
      if (editing) { ctx.showToast(`${rec.name} saved`, rec.channel === 'email' ? (R.CLOUD_ACCOUNT ? `Reminder by email to ${R.USER.email}.` : 'Email reminders need a real account.') : (ctx.state.notif ? 'Reminder by notification in this browser.' : 'Turn on notifications to get the browser reminder.'), null); go('reminders'); }
      else { ctx.setAdded({ id: rec.id, date: rec.date, phase: 'popup' }); go('reminders'); }
    }, 800);
  };
  if (loading) return html`<div class="col gap16" aria-busy="true"><${Skel} w="280px" h=${32} /><div class="form-layout"><div class="card pad24 col gap16">${[0, 1, 2, 3, 4].map(() => html`<${Skel} h=${48} />`)}</div><div class="card pad24"><${Skel} h=${120} /></div></div></div>`;
  if (done) {
    const rd = R.iso(R.addDays(R.parse(done.date), -done.remind));
    return html`<div class="card col gap16" style=${{ maxWidth: 560, margin: '40px auto', padding: 40, alignItems: 'center', textAlign: 'center', boxShadow: 'var(--shadow-m)', border: 0 }} role="status">
      <span class="logo lg" style=${{ background: 'var(--success-subtle)', color: 'var(--success)' }}><${Icon} n="circle-check" /></span>
      <h1 class="h2">${editing ? 'Saved.' : 'Added.'} We’ll remind you on ${fmt(R.daysUntil(rd) < 0 ? R.iso(R.today()) : rd)}</h1>
      <div class="col" style=${{ padding: 16, background: 'var(--subtle)', borderRadius: 12, width: '100%', textAlign: 'left' }}><div class="row gap12"><${Logo} r=${done} /><div class="grow" style=${{ minWidth: 0 }}><b>${done.name} · ${amountLine(done)}</b><div class="small c3">${done.category === 'document' ? 'Expires' : done.trial ? 'Trial ends' : 'Renews'} ${fmt(done.date)} · reminder ${remindTxt(done.remind)}, ${done.channel === 'email' ? 'by email' : 'in the browser'}</div></div></div><${NoteLine} note=${done.note} card /></div>
      <${ChannelNote} r=${done} ctx=${ctx} on=${R.daysUntil(rd) < 0 ? R.iso(R.today()) : rd} />
      <p class="c2" style=${{ margin: 0 }}>It’s already on your dashboard and in your list.</p>
      <div class="row wrap" style=${{ justifyContent: 'center' }}><${Btn} v="secondary" icon="plus" onClick=${() => { setDone(null); setF(blank); setTpl(null); go('new'); }}>Add another<//><${Btn} iconR="arrow-right" data-autofocus onClick=${() => { try { sessionStorage.setItem('rr-focus', done.date); } catch (e) { /* ok */ } go('reminders'); }}>Go to my list<//></div></div>`;
  }
  const isDoc = f.category === 'document';
  // Hints appear only when they tell you something new.
  const typed = f.name.trim().toLowerCase();
  const dup = typed && ctx.state.reminders.find((x) => x.status !== 'cancelled' && x.name.trim().toLowerCase() === typed && (!editing || x.id !== editing.id));
  const dupName = dup ? dup.name : '';
  // A known service: picked from Quick start, or typed/opened with the same name (so editing YouTube Premium shows its plans too).
  const tplData = R.TEMPLATES.find((t) => t.name === (tpl || f.name.trim()));
  const priceFromTpl = !!(tplData && R.priceOf(tplData, f.currency) && String(R.priceOf(tplData, f.currency)) === String(f.amount));
  // Plans (Individual, Family…) with typical prices. Picking one fills the amount; the amount stays editable,
  // and a price that matches no plan simply leaves none selected.
  const plans = tplData && tplData.plans ? tplData.plans : null;
  const planPrice = (p, cur) => R.priceOf({ base: tplData.base, ua: tplData.ua, prices: p[1] }, cur);
  // The chosen plan is saved with the reminder; older reminders without one match by price.
  const planIdx = !plans ? -1 : f.plan ? plans.findIndex((p) => p[0] === f.plan) : plans.findIndex((p) => String(planPrice(p, f.currency)) === String(f.amount));
  const planPriced = planIdx >= 0 && String(planPrice(plans[planIdx], f.currency)) === String(f.amount);
  const pickPlan = (p) => { setDirty(true); setEdited(true); setErrors((e) => ({ ...e, amount: undefined })); setF((x) => ({ ...x, plan: p[0], amount: String(planPrice(p, x.currency)), cycle: p[2] || tplData.cycle })); };
  // Changing the currency of a typical price converts it; a price the person typed stays as typed.
  const setCur = (c) => { setDirty(true); setEdited(true); setF((x) => ({ ...x, currency: c, amount: planPriced ? String(planPrice(plans[planIdx], c)) : priceFromTpl ? String(R.priceOf(tplData, c)) : x.amount })); };
  const picking = !editing && !tpl && !manualOn;
  const trial = !isDoc && !!f.trial;
  // How often it's billed. During a free trial it isn't shown here: a small picker next to the price after the trial takes its place.
  const cycleField = (label) => html`<div class="field"><span class="flabel" id="cy-l">${label}</span><div class="seg cycle-seg" role="radiogroup" aria-labelledby="cy-l">${R.CYCLES.map((c) => html`<button type="button" role="radio" aria-checked=${f.cycle === c.id} onClick=${() => set('cycle', c.id)}>${c.label}</button>`)}<button type="button" role="radio" aria-checked=${isCustom} onClick=${() => { if (!isCustom) set('cycle', 'every:4:week'); }}>Custom</button></div>
        <select class="input cycle-select" aria-labelledby="cy-l" value=${isCustom ? 'custom' : f.cycle} onChange=${(e) => set('cycle', e.target.value === 'custom' ? (isCustom ? f.cycle : 'every:4:week') : e.target.value)}>${R.CYCLES.map((c) => html`<option value=${c.id}>${c.label}</option>`)}<option value="custom">Custom…</option></select>
        ${isCustom && html`<div class="row custom-cycle" role="group" aria-label="Custom interval"><span>Every</span><input class="input" id="cy-n" type="number" inputmode="numeric" min="1" max="99" aria-label="How many" value=${customN}
            onInput=${(e) => { const v = e.target.value; setCustomN(v); const n = parseInt(v, 10); if (n >= 1 && n <= 99) set('cycle', `every:${n}:${span.unit}`); }} onBlur=${() => setCustomN(String(span.n))} />
          <select class="input" aria-label="Unit" value=${span.unit} onChange=${(e) => set('cycle', `every:${span.n}:${e.target.value}`)}>${[['day', 'days'], ['week', 'weeks'], ['month', 'months']].map(([u, l]) => html`<option value=${u}>${l}</option>`)}</select></div>`}</div>`;
  const isCustom = R.CUSTOM_RE.test(f.cycle || ''); const span = isCustom ? R.cycleSpan(f.cycle) : null;
  // A free trial: remind 3 days before it turns paid (unless the person picks otherwise); back to 7 when switched off.
  const setTrial = (on) => { const p = on ? 3 : 7; setPref(p); setDirty(true); setEdited(true); setF((x) => ({ ...x, trial: on, remind: fitRemind(p, x.date), ...(on && x.cycle === 'one-time' ? { cycle: 'monthly' } : {}) })); };
  return html`<div class="col gap4"><span class="small c3">My reminders › ${editing ? 'Edit' : 'New'}</span><div class="page-head"><h1 class="h1">${editing ? `Edit ${editing.name}` : 'Add a reminder'}</h1><${Btn} v="ghost" sm icon="x" class="ph-add" onClick=${cancel}>Cancel<//></div><p class="body-l c2" style=${{ margin: 0 }}>${picking ? 'Pick a service to prefill, or enter it yourself. Takes about 30 seconds.' : editing ? 'Change what you need. The reminder updates when you save.' : 'Check the details and choose when to be reminded.'}</p></div>
  <form class=${'form-layout' + (picking ? ' picking' : '')} onSubmit=${submit} noValidate>
    <div class="card col gap24 form-card">
      ${picking ? html`<div class="col gap16"><h2 class="h3">What do you pay for?</h2>
        <div style=${{ position: 'relative' }}><label for="tpl" class="sr-only">Search service templates</label>
          <div class="input-wrap"><${Clear} single show=${!!q} label="Clear search" target="tpl" onClear=${() => { setQ(''); setOpen(true); }}><input id="tpl" class="input" style=${{ paddingLeft: 44 }} role="combobox" aria-expanded=${open} aria-controls="tpl-list" aria-autocomplete="list" autocomplete="off" placeholder="Search services, e.g. Netflix, Spotify, iCloud" value=${q}
            onInput=${(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus=${() => setOpen(true)} onClick=${() => setOpen(true)} onBlur=${() => setTimeout(() => setOpen(false), 150)}
            onKeyDown=${(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(Math.min(hi + 1, manualIdx)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(Math.max(hi - 1, 0)); } else if (e.key === 'Enter') { e.preventDefault(); hi < results.length ? applyTpl(results[hi]) : hi < lookIdx ? pickWeb(webItems[hi - webIdx]) : canLook && hi === lookIdx ? runLookup(q) : manual(); } else if (e.key === 'Escape') { setOpen(false); } }} /><//>
            <span style=${{ position: 'absolute', left: 14, top: 14 }} class="c3"><${Icon} n="search" /></span></div>
          ${open && html`<div class="listbox" id="tpl-list" role="listbox" aria-label=${q.trim() ? 'Matching services' : 'Popular subscriptions'}>${!(q.trim() && !results.length && webItems.length) && html`<div class="lb-h" aria-hidden="true">${q.trim() ? (results.length ? 'Results' : 'No matching service') : 'Popular subscriptions'}</div>`}${results.map((t, i) => html`<div class="option" role="option" aria-selected=${i === hi} onMouseDown=${(e) => { e.preventDefault(); applyTpl(t); }}><${Logo} r=${t} size="sm" /><span class="grow"><b>${q.trim() && t.name.toLowerCase().startsWith(q.trim().toLowerCase()) ? html`<span class="hl">${t.name.slice(0, q.trim().length)}</span>${t.name.slice(q.trim().length)}` : t.name}</b><span class="small c3" style=${{ display: 'block' }}>${cat(t.category).one}${R.priceOf(t, CUR) ? ` · ${money(R.priceOf(t, CUR))} / ${cyc(t.cycle).per}` : ''}${t.site ? ' · ' : ''}<${SiteLink} t=${t} /></span></span></div>`)}
            ${webItems.length > 0 && html`<div class="lb-h" aria-hidden="true">From the internet</div>`}
            ${webItems.map((w, i) => html`<div class="option" role="option" key=${w.site} aria-selected=${hi === webIdx + i} onMouseDown=${(e) => { e.preventDefault(); pickWeb(w); }}><${Logo} r=${{ name: w.name, logo: favicon(w.site) }} size="sm" /><span class="grow" style=${{ minWidth: 0 }}><b>${w.name}</b><span class="small c3" style=${{ display: 'block' }}><${SiteLink} t=${{ name: w.name, site: w.site }} /></span></span></div>`)}
            ${canLook && html`<div class="option" role="option" aria-selected=${hi === lookIdx} onMouseDown=${(e) => { e.preventDefault(); runLookup(q); }}><span class="logo sm" style=${{ background: 'var(--brand-subtle)', color: 'var(--brand)' }}><${Icon} n="search" c="xs" /></span><span class="grow"><b>${`Look up “${q.trim()}” online`}</b><span class="small c3" style=${{ display: 'block' }}>Logo, site and prices from the internet</span></span></div>`}
            <div class="option" role="option" aria-selected=${hi === manualIdx} onMouseDown=${(e) => { e.preventDefault(); manual(); }}><span class="logo sm" style=${{ background: 'var(--subtle)' }}><${Icon} n="pencil" c="xs" /></span><b>${q.trim() ? `Enter “${q.trim()}” manually` : 'Enter manually'}</b></div></div>`}
        </div>
        ${!open && canLook && (!look || look.q !== q.trim()) && html`<div class="row wrap lookup-ask"><span class="small c2">Not in the list?</span><button type="button" class="link small" onClick=${() => runLookup(q)}><${Icon} n="search" c="xs" />${`Look up “${q.trim()}” online`}</button></div>`}
        ${look && html`<div class="lookup-card" role="status" aria-live="polite">${look.status === 'loading'
          ? html`<div class="row gap12"><span class="spinner"></span><div class="col" style=${{ gap: 2 }}><b>${`Looking up “${look.q}” on the internet…`}</b><span class="small c3">It usually takes 10–30 seconds.</span></div></div>`
          : look.status === 'found' ? html`<div class="row gap12 ic-top"><${Logo} r=${look.t} size="lg" /><div class="grow col" style=${{ gap: 4, minWidth: 0 }}><b class="h3">${look.s.name}</b><span class="small"><${SiteLink} t=${look.t} /></span>
              ${look.s.plans.length ? html`<ul class="lookup-plans">${look.s.plans.map((p) => html`<li key=${p.name}>${p.name}${' · '}<b>${money(p.price, p.currency)}</b>${cyc(p.cycle).per ? ` / ${cyc(p.cycle).per}` : ''}</li>`)}</ul>` : html`<span class="small c3">No prices found — you can type yours.</span>`}
              <span class="small c3">${look.s.source ? html`Found online · <a class="link" href=${look.s.source} target="_blank" rel="noopener">${hostOf(look.s.source)}</a>. Check it’s right before saving.` : 'Found online. Check it’s right before saving.'}</span></div></div>
              <div class="row wrap"><${Btn} sm icon="check" onClick=${() => { const t = look.t; setLook(null); applyTpl(t); }}>Use this<//><${Btn} sm v="ghost" onClick=${() => { setLook(null); manual(); }}>Not it — enter it myself<//></div>`
          : look.status === 'none' ? html`<div class="col gap8"><b>${`Couldn’t find “${look.q}” online.`}</b><div class="row wrap"><${Btn} sm v="secondary" icon="pencil" onClick=${() => { setLook(null); manual(); }}>Enter it myself<//></div></div>`
          : html`<div class="col gap8"><span class="msg warn"><${Icon} n="info" c="xs" />${look.error}</span><div class="row wrap">${!['signin_required', 'not_configured', 'limit'].includes(look.code) && html`<${Btn} sm v="secondary" icon="refresh" onClick=${() => runLookup(look.q)}>Try again<//>`}<${Btn} sm v="ghost" icon="pencil" onClick=${() => { setLook(null); manual(); }}>Enter it myself<//></div></div>`}</div>`}
        <div class="row wrap">${R.TEMPLATES.slice(0, 7).map((t) => html`<button type="button" class="chip" aria-pressed=${tpl === t.name} onClick=${() => applyTpl(t)}>${tpl === t.name && html`<${Icon} n="check" c="s" />`}${t.name}</button>`)}<button type="button" class="chip dashed" onClick=${manual}><${Icon} n="pencil" c="xs" />Enter manually</button></div>
        </div>` : html`
      <div class="col gap16"><div class="row fsec-top"><h2 class="fsec-h">${isDoc ? 'What expires' : 'What you pay for'}</h2>${!editing && html`<button type="button" class="link small" onClick=${changeSvc}><${Icon} n="chevron-left" c="xs" />Choose another service</button>`}</div>
      <div class="svc-head"><${Logo} r=${{ ...f, name: f.name || '?' }} size="lg" /><div class="grid2 grow">
        <div class="field"><label for="f-name">Name <span aria-hidden="true">*</span></label><${Clear} show=${!!f.name} label="Clear name" target="f-name" onClear=${() => set('name', '')}><${GrowText} oneLine id="f-name" className=${errors.name ? 'err' : ''} maxlength="80" value=${f.name} required aria-invalid=${!!errors.name} aria-describedby=${errors.name ? 'e-name' : undefined} onInput=${(e) => set('name', e.target.value)} /><//>${errors.name && html`<span class="msg err" id="e-name"><${Icon} n="info" c="xs" />${errors.name}</span>`}${!errors.name && dupName && html`<span class="msg warn"><${Icon} n="info" c="xs" />${`${dupName} is already in your list.`}</span>`}</div>
        <div class="field"><label for="f-cat">Category</label><select id="f-cat" class="input" value=${f.category} onChange=${(e) => set('category', e.target.value)}>${R.CATEGORIES.map((c) => html`<option value=${c.id}>${c.one}</option>`)}</select></div>
      </div></div></div>
      <section class="fsec" aria-labelledby="s-when"><h2 class="fsec-h" id="s-when">${isDoc ? 'When it expires' : 'When you pay'}</h2>
      ${!isDoc && html`<label class="trial-row"><span class="col grow" style=${{ gap: 2 }}><b>Free trial</b><span class="small c2">${trial ? 'We’ll remind you before it turns into a paid subscription.' : 'Turn on if you’re trying it for free now.'}</span></span><input type="checkbox" role="switch" class="switch" checked=${trial} onChange=${(e) => setTrial(e.target.checked)} /></label>`}
      <div class="field"><label for="f-date">${isDoc ? 'Expiry date' : trial ? 'Trial ends' : 'Next charge date'} <span aria-hidden="true">*</span></label><${DateField} id="f-date" className=${errors.date ? 'err' : past ? 'warn' : ''} value=${f.date} invalid=${!!errors.date} describedBy="e-date" onChange=${(v) => set('date', v)} />
        ${errors.date ? html`<span class="msg err" id="e-date"><${Icon} n="info" c="xs" />${errors.date}</span>` : past ? html`<span class="msg warn" id="e-date"><${Icon} n="alert" c="xs" />This date is in the past. You can still save — just check it’s right.</span>` : null}</div>
      ${!isDoc && html`${!trial && cycleField('Billing cycle')}
      ${!trial && html`<div class="field"><label for="f-since">Using since (optional)</label><${DateField} id="f-since" value=${f.since || ''} max=${R.iso(R.today())} placeholder="When did you start?" onChange=${(v) => set('since', v)} />
        ${f.since && html`<button type="button" class="link small" style=${{ alignSelf: 'flex-start' }} onClick=${() => set('since', '')}>Clear the date</button>`}</div>`}
`}</section>
      ${html`<section class="fsec" aria-labelledby="s-price"><h2 class="fsec-h" id="s-price">${isDoc ? 'Cost' : 'Price'}</h2>
      <div class="field"><label for="f-amount">${trial ? 'Price after the trial (optional)' : isDoc ? 'Fee or payment (optional)' : 'Amount (optional)'}</label><div class="amount-row"><select class="input cur-select" aria-label="Currency" value=${f.currency} onChange=${(e) => setCur(e.target.value)}>${CURRENCIES.map(([c, sym]) => html`<option value=${c} key=${c}>${sym} ${c}</option>`)}</select><div class="input-wrap grow"><span style=${{ position: 'absolute', left: 16, top: 13 }} class="c2 body-l" aria-hidden="true">${curSym(f.currency)}</span><input id="f-amount" inputmode="decimal" class=${'input' + (errors.amount || amountBad ? ' err' : '')} style=${{ paddingLeft: 32 }} placeholder="0.00" value=${f.amount} aria-invalid=${!!(errors.amount || amountBad)} aria-describedby="e-amount" onInput=${(e) => set('amount', e.target.value)} /></div>${trial && html`<select class="input per-select" aria-label="How often after the trial" value=${f.cycle} onChange=${(e) => set('cycle', e.target.value)}>${R.CYCLES.filter((c) => c.id !== 'one-time').map((c) => html`<option value=${c.id} key=${c.id}>${c.label}</option>`)}${isCustom && html`<option value=${f.cycle}>Custom</option>`}</select>`}</div>
        ${plans && html`<div class="row wrap plan-chips" role="radiogroup" aria-label=${`${tplData.name} plan`}>${plans.map((p, i) => html`<button type="button" key=${p[0]} class="chip sm" role="radio" aria-checked=${planIdx === i} onClick=${() => pickPlan(p)}>${planIdx === i && html`<${Icon} n="check" c="xs" />`}${p[0]}${' · '}${money(planPrice(p, f.currency), f.currency)}</button>`)}</div>`}
        ${errors.amount || amountBad ? html`<span class="msg err" id="e-amount"><${Icon} n="info" c="xs" />Use numbers only, like 9.99.</span>` : planPriced ? html`<span class="msg hint" id="e-amount">Typical ${`${tplData.name} ${plans[planIdx][0]}`} price. Change it if yours differs.</span>` : priceFromTpl ? html`<span class="msg hint" id="e-amount">Typical ${tplData.name} price. Change it if yours differs.</span>` : plans && f.amount ? html`<span class="msg hint" id="e-amount">Your own price. It’s saved as you typed it.</span>` : null}</div>
      </section>`}
      <section class="fsec" aria-labelledby="s-rem"><h2 class="fsec-h" id="s-rem">Reminder</h2>
      <div class="field"><span class="flabel" id="rm-l">Remind me (days before)</span><div class="row wrap" role="radiogroup" aria-labelledby="rm-l">${((leadDays(f.date) !== null && leadDays(f.date) < 1) ? [0, ...REMIND_OPTS] : REMIND_OPTS).map((d) => { const lead = leadDays(f.date); const off = d > 0 && lead !== null && lead < d; return html`<button type="button" class="chip" role="radio" aria-checked=${f.remind === d} disabled=${off} title=${off ? `Your charge is ${lead < 1 ? 'today or past' : 'in ' + lead + (lead === 1 ? ' day' : ' days')} — too late for ${d} days before` : undefined} onClick=${() => { if (d === 0) return; setPref(d); set('remind', d); }}>${f.remind === d && html`<${Icon} n="check" c="s" />`}${d === 0 ? 'On the day' : `${d} ${d === 1 ? 'day' : 'days'}`}</button>`; })}</div>
        ${(() => { const lead = leadDays(f.date);
          if (lead !== null && lead < 1) return html`<span class="msg hint"><${Icon} n="info" c="xs" />${lead === 0 ? 'It renews today, so we’ll remind you today.' : 'This date has passed, so we’ll remind you today.'}</span>`;
          if (lead !== null && f.remind < pref) return html`<span class="msg hint"><${Icon} n="info" c="xs" />${`Only ${lead} ${lead === 1 ? 'day' : 'days'} left, so we’ll remind you ${f.remind} ${f.remind === 1 ? 'day' : 'days'} before.`}</span>`;
          return null; })()}</div>
      <div class="field"><span class="flabel" id="ch-l">Channel</span><div class="seg" role="radiogroup" aria-labelledby="ch-l">${[['browser', 'Browser'], ['email', 'Email']].map(([id, l]) => html`<button type="button" role="radio" aria-checked=${f.channel === id} onClick=${() => set('channel', id)}>${l}</button>`)}</div>
        ${f.channel === 'browser' && !ctx.state.notif && html`<div class="msg-box notif-inline">${ctx.state.notifBlocked
          ? html`<span class="msg warn"><${Icon} n="bell-off" c="xs" />Notifications are blocked for this site. Allow them in your browser’s site settings, or choose Email.</span>`
          : html`<span class="msg hint"><${Icon} n="bell" c="xs" />Browser reminders need notifications on this device. <button type="button" class="link" onClick=${ctx.enableNotifications}>Allow notifications</button></span>`}</div>`}</div>
      </section>
      <details class="fsec more" open=${moreOpen} onToggle=${(e) => setMoreOpen(e.currentTarget.open)}><summary><span class="col grow" style=${{ gap: 2 }}><span class="fsec-h">More details</span></span><span class="more-chev" aria-hidden="true"><${Icon} n="chevron-down" c="s" /></span></summary><div class="col gap20 more-body">
      <div class="field"><label for="f-link">Link to cancel or manage (optional)</label><${Clear} show=${!!f.link} label="Clear link" target="f-link" onClear=${() => set('link', '')}><${GrowText} oneLine id="f-link" className=${errors.link ? 'err' : ''} inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. netflix.com/cancelplan" value=${f.link || ''} aria-invalid=${!!errors.link} aria-describedby="e-link" onInput=${(e) => set('link', e.target.value)} /><//>
        ${errors.link ? html`<span class="msg err" id="e-link"><${Icon} n="info" c="xs" />${errors.link}</span>` : f.link && normUrl(f.link) && !(tplData && tplData.url && f.link === tplData.url) ? html`<span class="msg hint" id="e-link"><${Icon} n="info" c="xs" />${`Adds a “Cancel on ${hostOf(normUrl(f.link))}” shortcut. We never cancel for you.`}</span>` : null}</div>
      <div class="field"><label for="f-note">Note (optional)</label><${Clear} show=${!!f.note} label="Clear note" target="f-note" onClear=${() => set('note', '')}><${GrowText} id="f-note" maxlength=${NOTE_MAX} placeholder="e.g. Family plan, shared with Sam" value=${f.note} aria-describedby=${garbled(f.note) ? 'e-note' : f.note.length > NOTE_MAX - 100 ? 'n-count' : undefined} onInput=${(e) => set('note', e.target.value)} /><//>
        ${f.note.length > NOTE_MAX - 100 && html`<span class="small c3" id="n-count" aria-live="polite" style=${{ alignSelf: 'flex-end' }}>${f.note.length} / ${NOTE_MAX}</span>`}
        ${garbled(f.note) && html`<span class="msg warn" id="e-note"><${Icon} n="alert" c="xs" />Some letters came through as “?”. The app you copied from lost them — copy the text again from the original, or type it here.</span>`}</div>
      </div></details>`}
      ${!picking && html`<div class="row form-actions" style=${{ justifyContent: 'flex-end' }}><${Btn} v="ghost" onClick=${cancel}>Cancel<//><button type="submit" class="btn primary" disabled=${saving} aria-busy=${saving}>${saving ? html`<span class="spinner"></span>Saving…` : html`<${Icon} n="check" />${editing ? 'Save changes' : 'Save reminder'}`}</button></div>`}
    </div>
    ${!picking && html`<div class="form-bar">
      <span class="small c2 form-bar-sum" aria-live="polite">${f.name && f.date ? html`<${Icon} n="bell" c="xs" />We’ll remind you on <b>${fmt(R.daysUntil(remindDate) < 0 ? R.iso(R.today()) : remindDate)}</b> · ${f.channel === 'email' ? 'by email' : 'in this browser'}` : 'Add a name and a date to save.'}</span>
      <div class="row"><${Btn} v="secondary" onClick=${cancel}>Cancel<//><button type="submit" class="btn primary grow" disabled=${saving} aria-busy=${saving}>${saving ? html`<span class="spinner"></span>Saving…` : html`<${Icon} n="check" />${editing ? 'Save changes' : 'Save reminder'}`}</button></div>
    </div>`}
    <aside class="preview" aria-label="Preview">
      <div class="card pad24 col gap16" style=${{ border: '2px solid var(--brand-subtle)', borderRadius: 16 }} aria-live="polite">
        <div class="row gap12"><${Logo} r=${{ ...f, name: f.name || '?' }} /><div><b class="h3">${f.name || 'Your reminder'}</b><div class="small c3">${cat(f.category).one}${isDoc ? '' : ' · ' + cyc(f.cycle).label}</div></div></div>
        <p class="body-l" style=${{ margin: 0 }}>${f.name && f.date ? (isDoc ? `${f.name} expires on ${fmt(f.date)}. ` : trial ? `${f.name} free trial ends on ${fmt(f.date)}${f.amount && !amountBad ? `, then ${money(amountNum, f.currency)}` : ''}. ` : `${f.name} renews on ${fmt(f.date)}${f.amount && !amountBad ? `, ${money(amountNum, f.currency)}` : ''}. `) + `We’ll remind you on ${fmt(remindDate)}.` : 'Add a name and date to see your reminder here.'}</p>
        ${f.date && html`<div class="col gap12">${[['circle-check', 'Reminder set', 'Today'], ['bell', `We remind you (${f.channel === 'email' ? 'email' : 'browser'})`, fmt(remindDate)], ['calendar', `${f.name || 'It'} ${isDoc ? 'expires' : trial ? 'free trial ends' : 'renews'}${f.amount && !isDoc && !amountBad ? ' · ' + money(amountNum, f.currency) : ''}`, fmt(f.date)]].map(([ic, l, d]) => html`<div class="row gap12 ic-top"><span class="cb"><${Icon} n=${ic} c="s" /></span><div><div>${l}</div><div class="small c3">${d}</div></div></div>`)}</div>`}
      </div>
      ${f.channel !== 'email' && (ctx.state.notif
        ? html`<div class="card pad20 row gap12" style=${{ alignItems: 'flex-start' }}><span class="cb msg-ic"><${Icon} n="bell" c="s" /></span><div class="col" style=${{ gap: 4 }}><b>Notifications are on</b><span class="small c2">This reminder will reach you in this browser${R.CLOUD_ACCOUNT ? ' — even when the app is closed' : ''}.</span></div></div>`
        : ctx.state.notifBlocked
        ? html`<div class="card pad20 col gap12"><b class="row ic-top"><span class="cb"><${Icon} n="bell-off" c="s" /></span>Notifications are blocked</b><span class="small c2">Notifications are blocked for this site. To get reminders here, allow them in your browser’s site settings — the icon to the left of the address. You can still save — it will show on your dashboard.</span></div>`
        : html`<div class="card pad20 col gap12"><b class="row ic-top"><span class="cb"><${Icon} n="bell" c="s" /></span>${`Remind you ${remindTxt(f.remind)}${f.name ? ` ${f.name} renews` : ''}?`}</b><span class="small c2">Browser notifications are off. You can still save without them — we’ll show it on your dashboard.</span>
        <div class="row"><${Btn} v="secondary" sm onClick=${ctx.enableNotifications}>Allow notifications<//><${Btn} v="ghost" sm onClick=${() => ctx.update(() => ({ bannerDismissed: true, notif: false }))}>Not now<//></div></div>`)}
    </aside>
  </form>`;
}

// ---------- All reminders ----------
// ---------- My reminders: month calendar with day details below ----------
// One-time items, documents and cancelled items appear once on their date; recurring ones on every charge.
const occOf = (r, from, to) => {
  if (r.status === 'cancelled' || !r.amount || r.cycle === 'one-time') { const d = R.parse(r.date); return d >= from && d <= to ? [d] : []; }
  // Charges that already went through stay on their days (back to when the reminder was added), not only future ones.
  const past = []; const created = ((r.history || []).find((h) => h.type === 'created') || {}).date || r.date;
  const start = r.since && r.since > created ? r.since : created; const anchor = R.parse(r.date).getDate();
  let d = R.stepBack(R.parse(r.date), r.cycle, anchor);
  for (let g = 0; d && d >= from && g < 60; g++) { if (R.iso(d) >= start && d <= to) past.unshift(new Date(d)); d = R.stepBack(d, r.cycle, anchor); }
  return [...past, ...R.occurrences(r, from, to)];
};
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthName = (d) => L.date(d, { month: 'long' });
const firstOf = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const take = (k) => { try { const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; } catch (e) { return null; } };

function ListScreen({ ctx }) {
  const loading = useLoading('list'); const compact = useCompact(); const maxChips = compact ? 1 : 2;
  const [init] = useState(() => { const o = { filter: take('rr-filter'), focus: take('rr-focus'), cat: take('rr-cat') };
    // From a dashboard category: open the calendar on that category's next payment (up to a year ahead).
    if (o.cat && !o.focus) { const t = R.today(); const d = ctx.state.reminders.filter((r) => r.status !== 'cancelled' && r.category === o.cat).flatMap((r) => occOf(r, t, R.addDays(t, 400))).sort((x, y) => x - y)[0]; if (d) o.focus = R.iso(d); }
    return o; });
  const todayIso = R.iso(R.today());
  const [sugOpen, setSugOpen] = useState(false);
  const lookReady = useLookupReady();
  const [webL, setWebL] = useState({ q: '', items: [] });
  const [fOpen, setFOpen] = useState(false); const fRef = useRef(null); const fBtn = useRef(null);
  useEffect(() => { if (!fOpen) return undefined;
    const out = (e) => { if (fRef.current && !fRef.current.contains(e.target) && !(fBtn.current && fBtn.current.contains(e.target))) setFOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setFOpen(false); if (fBtn.current) fBtn.current.focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); }; }, [fOpen]);
  const [q, setQ] = useState(''); const [catF, setCatF] = useState(init.cat || 'all'); const [status, setStatus] = useState(init.filter || 'all'); const [sort, setSort] = useState('date'); const [view, setView] = useState('calendar');
  // Default selection: the focused item's date, else the next day that has something due (so details aren't empty), else today.
  const [sel, setSel] = useState(() => {
    if (init.focus) return init.focus;
    const t = R.today(); const end = new Date(t.getFullYear(), t.getMonth() + 1, 0);
    const first = ctx.state.reminders.filter((r) => r.status !== 'cancelled' && (init.filter !== 'unfinished' || r.status === 'unfinished') && (!init.cat || r.category === init.cat)).flatMap((r) => occOf(r, t, end)).sort((x, y) => x - y)[0];
    return first ? R.iso(first) : todayIso;
  });
  const [month, setMonth] = useState(() => firstOf(R.parse(init.focus || todayIso)));
  const [err, setErr] = useState((QS === 'error' || ctx.state.loadFail || !navigator.onLine)); const [retry, setRetry] = useState(false);
  const all = ctx.state.reminders;
  const counts = { unfinished: all.filter((r) => r.status === 'unfinished').length, next30: all.filter((r) => r.status !== 'cancelled' && R.daysUntil(r.date) >= 0 && R.daysUntil(r.date) <= 30).length, cancelled: all.filter((r) => r.status === 'cancelled').length };
  const hit = (r, k) => (r.name + ' ' + (r.note || '')).toLowerCase().includes(k) || (tplFor(r) ? R.tplRank(tplFor(r), k) < 9 : false);
  const activeN = (catF !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0);
  const statusOk = (r) => status === 'all' || (status === 'unfinished' && r.status === 'unfinished') || (status === 'cancelled' && r.status === 'cancelled') || (status === 'next30' && r.status !== 'cancelled' && R.daysUntil(r.date) >= 0 && R.daysUntil(r.date) <= 30);
  let items = all.filter((r) => (catF === 'all' || r.category === catF) && (!q.trim() || hit(r, q.trim().toLowerCase())) && statusOk(r));
  const term = q.trim().toLowerCase(); const searching = !!term;
  // best matches first: name starts with it, then a word in the name does, then anywhere, then the note
  const rank = (r) => { const n = r.name.toLowerCase(); return n.startsWith(term) ? 0 : n.split(/[\s\-+]+/).some((w) => w.startsWith(term)) ? 1 : n.includes(term) ? 2 : 3; };
  const mine = searching ? all.filter((r) => hit(r, term)).sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date)).slice(0, 5) : [];
  // Services not added yet, best match first — by name or by another name ("apple" → Apple Music, Apple TV+, Apple One, iCloud+).
  const newTpls = searching ? R.TEMPLATES.map((t) => [t, R.tplRank(t, term)]).filter(([t, k]) => k < 9 && !all.some((r) => r.name.toLowerCase() === t.name.toLowerCase())).sort((a, b) => a[1] - b[1]).map(([t]) => t).slice(0, 4) : [];
  const sugs = [...mine, ...newTpls];
  // Nothing known matches: real services with that name from the internet (free search), to add one.
  useEffect(() => {
    const qq = q.trim(); if (qq.length < 2 || newTpls.length || !window.RRApi || !window.RRApi.searchServices) { setWebL({ q: qq, items: [] }); return undefined; }
    const timer = setTimeout(() => window.RRApi.searchServices(qq).then((items) => setWebL((w) => (q.trim() === qq ? { q: qq, items } : w))), 400);
    return () => clearTimeout(timer);
  }, [q, newTpls.length]);
  const webTop = webL.q === q.trim() ? webL.items[0] : null;
  const addWeb = (w) => { try { sessionStorage.setItem('rr-web', JSON.stringify(w)); } catch (e) { /* ok */ } go('new'); };
  items = [...items].sort((a, b) => sort === 'amount' ? R.inMain(b) - R.inMain(a) : sort === 'name' ? a.name.localeCompare(b.name) : a.date.localeCompare(b.date));
  const groups = sort !== 'date' ? [['All results', items]] : [['This week', items.filter((r) => R.daysUntil(r.date) <= 7)], ['This month', items.filter((r) => R.daysUntil(r.date) > 7 && R.daysUntil(r.date) <= 30)], ['Later', items.filter((r) => R.daysUntil(r.date) > 30)]].filter((g) => g[1].length);
  const resetF = () => { setQ(''); setCatF('all'); setStatus('all'); };

  // calendar maths
  const mEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const lead = (month.getDay() + 6) % 7; const gStart = R.addDays(month, -lead);
  const weeks = Math.ceil((lead + mEnd.getDate()) / 7); const gEnd = R.addDays(gStart, weeks * 7 - 1);
  const occ = items.flatMap((r) => occOf(r, gStart, gEnd).map((d) => ({ r, iso: R.iso(d) })));
  const byDay = {}; occ.forEach((o) => { (byDay[o.iso] = byDay[o.iso] || []).push(o); });
  const mKey = R.iso(month).slice(0, 7);
  const inMonth = occ.filter((o) => o.iso.slice(0, 7) === mKey).sort((a, b) => a.iso.localeCompare(b.iso) || a.r.name.localeCompare(b.r.name));
  const live = (list) => list.filter((o) => o.r.status !== 'cancelled'); // cancelled items stay visible but aren't "due"
  const monthDue = live(inMonth); const monthSum = monthDue.reduce((s, o) => s + R.inMain(o.r), 0);
  // List view: this month's charges (recurring ones on each of their dates), in the chosen order.
  const monthRows = (sort === 'date' ? inMonth : [...inMonth].sort((a, b) => items.indexOf(a.r) - items.indexOf(b.r))).map((o) => ({ ...o.r, date: o.iso }));
  // Category chips count what the current view shows: this month in the calendar and month list, everything in All or a search.
  const catCount = (c) => { const pool = all.filter((r) => r.category === c && statusOk(r) && (!term || hit(r, term)));
    return view === 'all' || searching ? pool.length : pool.filter((r) => occOf(r, month, mEnd).length).length; };
  // All: every reminder at once, by category, with what it costs a month and a year (Orbit, Monzo, Rocket Money).
  const perMonthOf = (rs) => rs.reduce((t, r) => t + R.monthlyEq(r), 0);
  const allGroups = R.CATEGORIES.map((c) => [c, items.filter((r) => r.category === c.id)]).filter(([, rs]) => rs.length);
  const allMonth = perMonthOf(items); const allYear = items.reduce((t, r) => t + R.yearly(r), 0);
  const allView = html`<section class="card month-bar" aria-labelledby="al-h"><div class="col cal-name"><h2 class="h2 cal-title" id="al-h">${catF === 'all' ? 'All reminders' : cat(catF).label}</h2>
      <span class="c2 small">${`${items.length} ${items.length === 1 ? 'reminder' : 'reminders'}`}${allMonth ? html` · <b>${money(allMonth)}</b>${' / month · '}<b>${money(allYear)}</b>${' / year'}` : ''}</span></div></section>
    ${allGroups.map(([c, rs]) => html`<section class="card list-card" aria-label=${c.label} key=${c.id}><div class="group-h">${c.label}<span class="c3" style=${{ fontWeight: 400 }}>${rs.length}</span><span class="grow"></span>${perMonthOf(rs) > 0 && html`<span class="c2 small" style=${{ fontWeight: 400 }}>${money(perMonthOf(rs))}${' / month'}</span>`}</div>${rs.map((r) => html`<${Row} r=${r} ctx=${ctx} key=${r.id} />`)}</section>`)}`;
  const dayItems = byDay[sel] || []; const rest = inMonth.filter((o) => o.iso !== sel);
  const nextAfter = (iso) => { const from = R.addDays(R.parse(iso), 1); const to = R.addMonths(from, 13); return items.flatMap((r) => occOf(r, from, to).map((d) => ({ r, iso: R.iso(d) }))).sort((a, b) => a.iso.localeCompare(b.iso))[0]; };
  const focusDay = (iso) => setTimeout(() => { const el = document.querySelector(`[data-day="${iso}"]`); if (el) el.focus(); }, 0);
  const pick = (iso, focus) => { const d = R.parse(iso); setSel(iso); if (R.iso(firstOf(d)) !== R.iso(month)) setMonth(firstOf(d)); if (focus) focusDay(iso); };
  const shiftMonth = (n, focus) => { const m = new Date(month.getFullYear(), month.getMonth() + n, 1); const iso = R.iso(m).slice(0, 7) === todayIso.slice(0, 7) ? todayIso : R.iso(m); setMonth(m); setSel(iso); if (focus) focusDay(iso); };
  const onKey = (e) => {
    if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); shiftMonth(e.key === 'PageUp' ? -1 : 1, true); return; }
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (n == null) return;
    e.preventDefault(); pick(R.iso(R.addDays(R.parse(sel), n)), true);
  };
  const newId = ctx.added && ctx.added.phase === 'new' ? ctx.added.id : null; const newDate = newId ? ctx.added.date : null;
  useEffect(() => { if (!newId) return; setQ(''); setCatF('all'); setStatus('all'); setView('calendar'); pick(newDate, false); }, [newId]);
  const atToday = sel === todayIso && R.iso(month).slice(0, 7) === todayIso.slice(0, 7);
  const sumLine = (list) => { const s = live(list).reduce((a, o) => a + R.inMain(o.r), 0); return s ? ' · ' + money(s) : ''; };
  const dueLine = (list) => { const n = live(list).length; const c = list.length - n; return [n ? `${n} due${sumLine(list)}` : '', c ? `${c} cancelled` : ''].filter(Boolean).join(' · ') || 'Nothing due'; };

  const header = html`<div class="page-head"><div class="row gap12 wrap ph-row" style=${{ alignItems: 'baseline' }}><h1 class="h1">My reminders</h1><div class="row c2 ph-meta"><span>${all.length} <span class="on-desk">${pw(all.length, 'reminder')}</span><span class="on-phone">${L.t('all')}</span></span>${counts.unfinished > 0 && html`<span aria-hidden="true"> · </span><button type="button" class="badge t-brand badge-btn" aria-pressed=${status === 'unfinished'} aria-label=${`${counts.unfinished} need${counts.unfinished === 1 ? 's' : ''} a decision. Show only these`} title="Show only unfinished decisions" onClick=${() => { setQ(''); setCatF('all'); setStatus('unfinished'); }}><${Icon} n="hourglass" />${`${counts.unfinished} need${counts.unfinished === 1 ? 's' : ''} a decision`}</button>`}</div></div><${Btn} sm icon="plus" class="ph-add" onClick=${() => go('new')}>Add reminder<//></div>`;
  if (loading) return html`${header}<div class="card pad20"><${Skel} h=${40} /></div><div class="card pad20 col gap12" aria-busy="true"><${Skel} w="200px" h=${28} /><div class="cal-grid">${[...Array(35)].map(() => html`<${Skel} h=${72} style=${{ borderRadius: 8 }} />`)}</div></div>`;
  if (err) return html`${header}<div class="card empty"><span class="ic t-amber"><${Icon} n="alert" /></span><h2 class="h2">We couldn’t load your reminders</h2><p class="c2" style=${{ margin: 0 }}>Your data is safe. Check your connection and try again.</p><${Btn} v="secondary" icon="refresh" loading=${retry} onClick=${() => { setRetry(true); setTimeout(() => { setRetry(false); if (navigator.onLine) { QS = QS === 'error' ? null : QS; ctx.update(() => ({ loadFail: false })); setErr(false); } }, 700); }}>Try again<//></div>`;
  if (!all.length) return html`${header}<${EmptyState} />`;

  const cells = [...Array(weeks * 7)].map((_, i) => {
    const d = R.addDays(gStart, i); const iso = R.iso(d); const list = byDay[iso] || [];
    const out = iso.slice(0, 7) !== mKey; const past = iso < todayIso; const isToday = iso === todayIso; const n = R.daysUntil(iso); const isNewDay = newDate === iso && list.some((o) => o.r.id === newId);
    const label = `${L.date(d, { weekday: 'long', day: 'numeric', month: 'long' })}${isToday ? ', ' + L.t('today') : ''}: ${list.length ? L.t(`${list.length} due`) + ' — ' + list.map((o) => `${L.t(o.r.name)}${o.r.amount ? ' ' + rMoney(o.r) : ''}${o.r.id === newId ? ', ' + L.t('new') : ''}${o.r.status === 'unfinished' ? ', ' + L.t('unfinished decision') : o.r.status === 'cancelled' ? ', ' + L.t('cancelled') : ''}`).join('; ') : L.t('nothing due')}`;
    const urgent = n >= 0 && n <= 2;
    return html`<button type="button" key=${iso} data-day=${iso} class=${'cal-day' + (out ? ' out' : '') + (past ? ' past' : '') + (isToday ? ' today' : '') + (iso === sel ? ' sel' : '') + (list.length ? ' has' : '')} tabindex=${iso === sel ? 0 : -1} aria-pressed=${iso === sel} aria-label=${label} onClick=${() => pick(iso)}>
      <span class="cal-top" aria-hidden="true"><span class="cal-num">${d.getDate()}</span>${isNewDay ? html`<span class="cal-tag new">New</span>` : isToday ? html`<span class="cal-tag">Today</span>` : n === 1 ? html`<span class="cal-tag soft">Tomorrow</span>` : ''}</span>
      <span class="cal-chips" aria-hidden="true">${list.slice(0, maxChips).map((o) => html`<span class=${'cal-chip' + (o.r.status === 'cancelled' ? ' off' : R.missedCharge(o.r) === o.iso ? ' urgent missed' : o.iso < todayIso ? ' past' : o.r.status === 'unfinished' ? ' waiting' : urgent ? ' urgent' : '')} key=${o.r.id}><${Logo} r=${o.r} size="xs" /><span class="t">${o.r.name}</span>${R.missedCharge(o.r) === o.iso ? html`<${Icon} n="alert" c="xs" />` : o.iso < todayIso ? '' : o.r.status === 'unfinished' ? html`<${Icon} n="hourglass" c="xs" />` : urgent && o.r.status !== 'cancelled' ? html`<${Icon} n="alert" c="xs" />` : ''}</span>`)}${list.length > maxChips && html`<span class="cal-more">+${list.length - maxChips} more</span>`}</span>
      ${list.length > 0 && html`<span class="cal-dots" aria-hidden="true">${list.slice(0, 3).map((o) => html`<${Logo} r=${o.r} size="xs" key=${o.r.id} />`)}${list.length > 3 && html`<b>+${list.length - 3}</b>`}</span>`}
    </button>`;
  });
  const nx = !dayItems.length && nextAfter(sel); const nxMonth = !rest.length && nextAfter(R.iso(mEnd));
  const selD = R.parse(sel);

  // Month name with ‹ › and Today — the same header for the calendar and the list.
  const monthHead = (hid) => html`<div class="cal-head">
        <div class="col cal-name"><h2 class="h2 cal-title" id=${hid} aria-live="polite">${((t) => t.charAt(0).toUpperCase() + t.slice(1))(L.date(month, { month: 'long', year: 'numeric' }))}</h2>
          <span class="c2 small">${monthDue.length ? `${monthDue.length} due in ${monthName(month)}${monthSum ? ' · ' + money(monthSum) : ''}` : `Nothing due in ${monthName(month)}`}</span></div>
        <div class="row cal-nav"><button class="icon-btn" aria-label="Go to today" title="Today" disabled=${atToday} onClick=${() => pick(todayIso, true)}><${Icon} n="calendar-today" /></button><button class="icon-btn" aria-label="Previous month" onClick=${() => shiftMonth(-1)}><${Icon} n="chevron-left" /></button><button class="icon-btn" aria-label="Next month" onClick=${() => shiftMonth(1)}><${Icon} n="chevron-right" /></button></div>
      </div>`;
  const calendar = html`<section class="card cal" aria-labelledby="cal-h">
      ${monthHead('cal-h')}
      <div class="cal-grid" role="group" aria-label=${`${L.date(month, { month: 'long', year: 'numeric' })}. ${L.t('Use arrow keys to move between days, Page Up and Page Down to change month.')}`} onKeyDown=${onKey}>
        ${WEEK.map((w) => html`<span class="cal-wd" aria-hidden="true" key=${w}>${w}</span>`)}${cells}
      </div>
      <p class="small c3 cal-hint">Arrow keys move between days · Page Up / Page Down change month · Enter opens a reminder below</p>
    </section>
    <section class="card list-card" aria-labelledby="day-h">
      <div class="group-h"><span id="day-h">${sel === todayIso ? `${L.t('Today')}, ` : ''}${L.date(selD, { weekday: 'long', day: 'numeric', month: 'long' })}</span><span class="c3" style=${{ fontWeight: 400 }}>${dueLine(dayItems)}</span></div>
      ${dayItems.length ? dayItems.map((o) => html`<${Row} r=${{ ...o.r, date: o.iso }} ctx=${ctx} isNew=${o.r.id === newId} key=${o.r.id + o.iso} />`)
      : html`<div class="day-empty"><span class="c2">Nothing is due on this day.</span>${nx && html`<button class="link" onClick=${() => pick(nx.iso, true)}>Next: ${nx.r.name} · ${fmt(nx.iso)}<${Icon} n="arrow-right" c="xs" /></button>`}</div>`}
    </section>
    <section class="card list-card" aria-labelledby="rest-h">
      <div class="group-h"><span id="rest-h">${dayItems.length || inMonth.length ? `Also in ${monthName(month)}` : `In ${monthName(month)}`}</span><span class="c3" style=${{ fontWeight: 400 }}>${dueLine(rest)}</span></div>
      ${rest.length ? rest.map((o) => html`<${Row} r=${{ ...o.r, date: o.iso }} ctx=${ctx} isNew=${o.r.id === newId} key=${o.r.id + o.iso} />`)
      : html`<div class="day-empty"><span class="c2">${`Nothing else is due in ${monthName(month)}.`}</span>${nxMonth && html`<button class="link" onClick=${() => pick(nxMonth.iso, true)}>Next: ${nxMonth.r.name} · ${fmt(nxMonth.iso, { day: 'numeric', month: 'long', year: 'numeric' })}<${Icon} n="arrow-right" c="xs" /></button>`}</div>`}
    </section>`;

  return html`${header}
    <div class="card col filters-card" role="search">
      <div class="row gap12 filters-row">
        <div class="grow" style=${{ position: 'relative' }}><label for="ls" class="sr-only">Search reminders</label><${Clear} single show=${!!q} label="Clear search" target="ls" onClear=${() => setQ('')}><input id="ls" class="input" style=${{ height: 44, paddingLeft: 42 }} placeholder="Search by name or note" value=${q} role="combobox" aria-expanded=${sugOpen && sugs.length > 0} aria-controls="ls-sug" aria-autocomplete="list" autocomplete="off"
          onInput=${(e) => { setQ(e.target.value); setSugOpen(true); }} onClick=${() => setSugOpen(true)} onBlur=${() => setTimeout(() => setSugOpen(false), 150)} onKeyDown=${(e) => { if (e.key === 'Escape') setSugOpen(false); if (e.key === 'Enter') { e.preventDefault(); setSugOpen(false); e.target.blur(); } }} /><//><span class="c3 search-ic" aria-hidden="true"><${Icon} n="search" /></span>
          ${sugOpen && sugs.length > 0 && html`<div class="listbox" id="ls-sug" role="listbox" aria-label="Suggestions">
            ${mine.length > 0 && html`<div class="lb-h" aria-hidden="true">Your reminders</div>`}
            ${mine.map((r) => html`<div class="option" role="option" aria-selected="false" key=${r.id} onMouseDown=${(e) => { e.preventDefault(); setSugOpen(false); ctx.openDrawer(r.id); }}><${Logo} r=${r} size="sm" /><span class="grow" style=${{ minWidth: 0 }}><b>${r.name}</b><span class="small c3" style=${{ display: 'block' }}>${r.amount ? rMoney(r) + ' · ' : ''}${r.status === 'cancelled' ? 'cancelled' : (r.category === 'document' ? 'expires ' : 'renews ') + fmt(r.date)}</span></span><${Icon} n="chevron-right" c="s" /></div>`)}
            ${newTpls.length > 0 && html`<div class="lb-h" aria-hidden="true">Add a new reminder</div>`}
            ${newTpls.map((t) => html`<div class="option" role="option" aria-selected="false" key=${t.name} onMouseDown=${(e) => { e.preventDefault(); try { sessionStorage.setItem('rr-tpl', t.name); } catch (er) { /* ok */ } go('new'); }}><${Logo} r=${t} size="sm" /><span class="grow"><b>Add ${t.name}</b><span class="small c3" style=${{ display: 'block' }}>${R.priceOf(t, CUR) ? money(R.priceOf(t, CUR)) + ' / ' + cyc(t.cycle).per : cat(t.category).one}${t.site ? ' · ' : ''}<${SiteLink} t=${t} /></span></span><${Icon} n="plus" c="s" /></div>`)}
          </div>`}</div>
        <div class="filters-anchor"><button type="button" class=${'btn secondary filters-btn' + (activeN ? ' on' : '')} ref=${fBtn} aria-expanded=${fOpen} aria-controls="filters-panel" onClick=${() => setFOpen(!fOpen)}><${Icon} n="filter" c="s" /><span>Filters</span>${activeN > 0 && html`<span class="f-count">${activeN}</span>`}</button>
          ${fOpen && html`<div class="filters-panel" id="filters-panel" role="dialog" aria-label="Filters" ref=${fRef}>
            <div class="fp-sec"><span class="fp-h" id="fp-cat">Category</span><div class="row wrap" role="group" aria-label="Category" style=${{ gap: 8 }}>${[['all', 'All categories'], ...R.CATEGORIES.map((c) => [c.id, `${c.label} · ${catCount(c.id)}`])].map(([id, l]) => html`<button type="button" class="chip sm" aria-pressed=${catF === id} disabled=${id !== 'all' && catF !== id && !catCount(id)} onClick=${() => setCatF(id)}>${catF === id && html`<${Icon} n="check" c="xs" />`}${l}</button>`)}</div></div>
            <div class="fp-sec"><span class="fp-h" id="fp-st">Status</span><div class="seg" role="radiogroup" aria-labelledby="fp-st">${[['all', 'All'], ['unfinished', `Postponed · ${counts.unfinished}`], ['cancelled', `Cancelled · ${counts.cancelled}`]].map(([id, l]) => html`<button type="button" role="radio" aria-checked=${status === id} onClick=${() => setStatus(id)}>${l}</button>`)}</div></div>
            <div class="fp-sec"><span class="fp-h" id="fp-so">Sort lists</span><div class="seg" role="radiogroup" aria-labelledby="fp-so">${[['date', 'By date'], ['amount', 'By amount'], ['name', 'By name']].map(([id, l]) => html`<button type="button" role="radio" aria-checked=${sort === id} onClick=${() => setSort(id)}>${l}</button>`)}</div></div>
            <div class="row fp-foot"><button type="button" class="link" disabled=${!activeN && sort === 'date'} onClick=${() => { resetF(); setSort('date'); }}>Reset</button><span class="grow"></span><${Btn} sm onClick=${() => { setFOpen(false); if (fBtn.current) fBtn.current.focus(); }}>${`Show ${items.length}`}<//></div>
          </div>`}</div>
        ${all.length > 0 && html`<div class="seg view-seg" role="radiogroup" aria-label="View">${[['calendar', 'Calendar', 'calendar'], ['list', 'List', 'rows'], ['all', 'All', 'layers']].map(([id, l, ic]) => html`<button role="radio" aria-checked=${view === id} onClick=${() => setView(id)}><${Icon} n=${ic} c="s" /><span class="vs-l">${l}</span></button>`)}</div>`}
      </div>
      ${activeN > 0 && html`<div class="row wrap active-filters" role="group" aria-label="Active filters">${catF !== 'all' && html`<button type="button" class="chip sm" onClick=${() => setCatF('all')} aria-label=${`Remove filter: ${cat(catF).label}`}>${cat(catF).label}<${Icon} n="x" c="xs" /></button>`}${status !== 'all' && html`<button type="button" class="chip sm" onClick=${() => setStatus('all')} aria-label=${`Remove filter: ${status === 'unfinished' ? 'Postponed' : status === 'cancelled' ? 'Cancelled' : 'Next 30 days'}`}>${status === 'unfinished' ? 'Postponed' : status === 'cancelled' ? 'Cancelled' : 'Next 30 days'}<${Icon} n="x" c="xs" /></button>`}<button type="button" class="link small" onClick=${resetF}>Clear filters</button></div>`}
    </div>
    ${searching && items.length > 0 && html`<div class="row search-head" role="status"><b>${`${items.length} result${items.length === 1 ? '' : 's'} for “${q.trim()}”`}</b><span class="grow"></span><button type="button" class="link" onClick=${() => setQ('')}>Clear search</button></div>`}
    ${!items.length ? html`<div class="card empty"><span class="ic t-neutral"><${Icon} n="search" /></span><h2 class="h2">Nothing found</h2><p class="c2" style=${{ margin: 0 }}>${q ? `No reminders match “${q.trim()}”. ` : 'No reminders match these filters. '}${newTpls.length ? 'Not added yet?' : webTop ? 'Found it on the internet:' : searching && lookReady ? 'Not in our list? Look it up online.' : 'Try another name, or reset filters.'}</p>
        <div class="row wrap" style=${{ justifyContent: 'center' }}>${newTpls.slice(0, 1).map((t) => html`<${Btn} icon="plus" onClick=${() => { try { sessionStorage.setItem('rr-tpl', t.name); } catch (e) { /* ok */ } go('new'); }}>Add ${t.name}<//>${t.site && html`<a class="btn ghost" href=${t.site} target="_blank" rel="noopener">${hostOf(t.site)}<${Icon} n="external" c="s" /></a>`}`)}${!newTpls.length && webTop && html`<${Btn} icon="plus" onClick=${() => addWeb(webTop)}>${`Add ${webTop.name}`}<//><a class="btn ghost" href=${webTop.site} target="_blank" rel="noopener">${hostOf(webTop.site)}<${Icon} n="external" c="s" /></a>`}${lookReady && searching && !newTpls.length && term.length >= 2 && html`<${Btn} icon="search" onClick=${() => { try { sessionStorage.setItem('rr-lookup', q.trim()); } catch (e) { /* ok */ } go('new'); }}>${`Look up “${q.trim()}” online`}<//>`}<${Btn} v="secondary" icon="reset" onClick=${resetF}>${searching ? 'Clear search' : 'Reset filters'}<//></div></div>`
    : view === 'calendar' && !searching ? calendar
    : view === 'all' && !searching ? allView
    : searching ? groups.map(([g, rs]) => html`<section class="card list-card" aria-label=${g} key=${g}><div class="group-h">${g}<span class="c3" style=${{ fontWeight: 400 }}>${rs.length}</span></div>${rs.map((r) => html`<${Row} r=${r} ctx=${ctx} key=${r.id} />`)}</section>`)
    : html`<section class="card month-bar" aria-labelledby="ml-h">${monthHead('ml-h')}</section>
      ${monthRows.length ? html`<section class="card list-card" aria-label=${L.date(month, { month: 'long', year: 'numeric' })}>${monthRows.map((r) => html`<${Row} r=${r} ctx=${ctx} key=${r.id + r.date} />`)}</section>`
        : html`<div class="card empty"><span class="ic t-neutral"><${Icon} n="calendar" /></span><p class="c2" style=${{ margin: 0 }}>${`Nothing due in ${monthName(month)}`}</p>${(() => { const nx = nextAfter(R.iso(mEnd)); return nx && html`<${Btn} v="secondary" iconR="arrow-right" onClick=${() => pick(nx.iso)}>${`Next: ${nx.r.name}, ${fmt(nx.iso)}`}<//>`; })()}</div>`}`}`;
}

ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`);
