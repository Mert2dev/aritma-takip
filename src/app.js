'use strict';

// `api` preload.js tarafından global olarak tanımlanır (window.api).

const DEFAULT_SETTINGS = { theme: 'light', notifyDaysBefore: 7, startAtLogin: false, closeToTray: true };

const S = {
  customers: [],
  settings: { ...DEFAULT_SETTINGS },
  user: '',
  version: '',
  profiles: [],
  profileId: null,
  view: 'dashboard',
  selectedId: null,
  search: '',
  filter: 'all',
  form: null,
  renderedDay: null,
};

const PRESETS = [
  { key: 'filtre', title: 'Filtre değişimi', months: 6, label: '6 ay' },
  { key: 'bakim', title: 'Yıllık bakım', months: 12, label: '1 yıl' },
  { key: 'membran', title: 'Membran değişimi', months: 24, label: '2 yıl' },
];

const INTERVALS = [
  [0, 'Tek seferlik'], [1, 'Her ay'], [3, '3 ayda bir'], [6, '6 ayda bir'],
  [12, 'Yılda bir'], [18, '18 ayda bir'], [24, '2 yılda bir'], [36, '3 yılda bir'],
];

const PAYMENTS = { paid: ['Ödendi', 's-ok'], installment: ['Taksitli', 's-soon'], pending: ['Bekliyor', 's-overdue'] };

const LOG_PRESETS = ['Filtre değiştirildi', 'Bakım yapıldı', 'Arıza / servis', 'Ödeme alındı', 'Telefonla görüşüldü'];

// ---------- Küçük yardımcılar ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clone = (o) => JSON.parse(JSON.stringify(o));
const trLower = (s) => String(s ?? '').toLocaleLowerCase('tr-TR');
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const findC = (id) => S.customers.find((c) => c.id === id);
const notifyDays = () => Number(S.settings.notifyDaysBefore ?? 7);

// ---------- Tarih ----------
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayISO = () => toISO(new Date());

function addMonths(iso, months) {
  const d = parseISO(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}
function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
function daysUntil(iso) { return Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000); }

// Kurulum tarihinden itibaren bugünden sonraki ilk periyodu bulur.
function nextCycle(base, months) {
  const today = todayISO();
  let k = 1;
  let d = addMonths(base, months);
  while (d < today && k < 500) { k += 1; d = addMonths(base, months * k); }
  return d;
}

function fmtDate(iso, month = 'long') {
  if (!iso) return '';
  return parseISO(iso).toLocaleDateString('tr-TR', { day: 'numeric', month, year: 'numeric' });
}

function relLabel(d) {
  if (d < 0) return `${-d} gün gecikti`;
  if (d === 0) return 'Bugün';
  if (d === 1) return 'Yarın';
  if (d <= 45) return `${d} gün kaldı`;
  if (d < 365) return `${Math.round(d / 30)} ay kaldı`;
  const y = Math.round((d / 365) * 10) / 10;
  return `${String(y).replace('.', ',')} yıl kaldı`;
}

function intervalLabel(m) {
  if (!m) return 'Tek seferlik';
  if (m === 12) return 'Her yıl';
  if (m % 12 === 0) return `Her ${m / 12} yılda bir`;
  if (m === 1) return 'Her ay';
  return `Her ${m} ayda bir`;
}

const statusOf = (d) => (d < 0 ? 's-overdue' : d <= notifyDays() ? 's-soon' : 's-ok');

function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Günaydın';
  if (h >= 12 && h < 18) return 'İyi günler';
  if (h >= 18 && h < 23) return 'İyi akşamlar';
  return 'İyi geceler';
}

// ---------- Kişi yardımcıları ----------
function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  const a = parts[0]?.[0] || '?';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (a + b).toLocaleUpperCase('tr-TR');
}
function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
const avatar = (c, size = '') => `<div class="avatar ${size}" style="--h:${hue(c.name)}">${esc(initials(c.name))}</div>`;

function fmtPhone(p) {
  const d = digits(p);
  if (d.length === 11 && d.startsWith('0')) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  if (d.length === 10 && d.startsWith('5')) return `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`;
  return p || '';
}
function waNumber(p) {
  let d = digits(p);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '90' + d.slice(1);
  if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  return d;
}
function parsePrice(v) {
  const s = String(v ?? '').replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
const fmtMoney = (n) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(n);

// ---------- Hatırlatma sorguları ----------
// "Yapıldı" işaretli hatırlatma: bugün tamamlandıysa doneUndo dolu kalır, tekrar basınca geri alınır.
const isDone = (r) => !!r.doneUndo && r.doneUndo.date === todayISO();
function purgeStaleDone(c) {
  if (!c.reminders?.some((r) => r.doneUndo && !isDone(r))) return;
  c.reminders = c.reminders.filter((r) => !(r.doneUndo && !isDone(r) && !(r.months > 0)));
  c.reminders.forEach((r) => { if (!isDone(r)) delete r.doneUndo; });
}
// withDone: liste ekranları için bugün yapılanları da (orijinal tarihiyle) döndürür; sayaçlar dışarıda bırakır.
function allReminders(withDone = false) {
  const out = [];
  for (const c of S.customers) {
    purgeStaleDone(c);
    for (const r of c.reminders || []) {
      if (!r.nextDate) continue;
      const done = isDone(r);
      if (done && !withDone) continue;
      out.push({ c, r, done, d: daysUntil(done ? r.doneUndo.prevNext : r.nextDate) });
    }
  }
  return out.sort((a, b) => a.d - b.d);
}
const dueReminders = () => allReminders().filter((x) => x.d <= notifyDays());
function nextReminder(c) {
  return (c.reminders || []).filter((r) => r.nextDate && !(isDone(r) && !(r.months > 0))).map((r) => ({ r, d: daysUntil(r.nextDate) })).sort((a, b) => a.d - b.d)[0];
}

// ---------- İkonlar ----------
const ICONS = {
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sticky: '<path d="M5 4h14v10l-6 6H5zM13 20v-6h6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  message: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  circle: '<circle cx="12" cy="12" r="8.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  drop: '<path d="M12 2.7s-6.5 7-6.5 11.8a6.5 6.5 0 0 0 13 0C18.5 9.7 12 2.7 12 2.7z"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  tray: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
};
const icon = (name, size = 18, sw = 1.8) =>
  `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

// ---------- Tema ----------
// Tema yalnızca elle seçilir; Windows ayarına bakılmaz.
const themeOf = (t) => (t === 'dark' ? 'dark' : 'light');
function applyTheme(animate) {
  const resolved = themeOf(S.settings.theme);
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-anim');
    setTimeout(() => root.classList.remove('theme-anim'), 450);
  }
  root.dataset.theme = resolved;
}

// ---------- Kaydetme ----------
async function persist() {
  try {
    await api.save({ profileId: S.profileId, customers: S.customers, settings: S.settings });
  } catch (e) {
    toast('Kaydedilemedi: ' + e.message);
  }
}

function withUndo(mutate, message) {
  const snapshot = clone(S.customers);
  mutate();
  persist();
  render();
  toast(typeof message === 'function' ? message() : message, {
    label: 'Geri al',
    run: () => { S.customers = snapshot; persist(); render(); },
  });
}

// ---------- Görünümler ----------
const VIEWS = {
  dashboard: { title: 'Genel Bakış', icon: 'grid' },
  customers: { title: 'Müşteriler', icon: 'users' },
  reminders: { title: 'Hatırlatmalar', icon: 'bell' },
  settings: { title: 'Ayarlar', icon: 'sliders' },
};

function renderNav() {
  const due = dueReminders().length;
  $('#nav').innerHTML = '<div class="nav-label">Menü</div>' + Object.entries(VIEWS).map(([k, v]) => `
    <button class="nav-item ${S.view === k ? 'active' : ''}" data-action="nav" data-view="${k}">
      ${icon(v.icon, 17)}<span>${v.title}</span>
      ${k === 'reminders' && due ? `<span class="badge">${due}</span>` : ''}
      ${k === 'customers' && S.customers.length ? `<span class="count">${S.customers.length}</span>` : ''}
    </button>`).join('');
}

function renderFoot() {
  const t = themeOf(S.settings.theme);
  const next = t === 'dark' ? 'light' : 'dark';
  const label = t === 'dark' ? 'Koyu tema' : 'Açık tema';
  $('#sidebar-foot').innerHTML = `
    <button class="foot-profile" data-action="profiles" title="Profil değiştir">
      <div class="avatar xs" style="--h:${hue(S.user)}">${esc(initials(S.user))}</div>
      <div class="who"><b>${esc(S.user)}</b><span>${esc(profileName() || label)}</span></div>
    </button>
    <button class="icon-btn sm" data-action="new-note" title="Yapışkan not ekle (Ctrl+Alt+N)">${icon('sticky', 16)}</button>
    <button class="icon-btn sm" data-action="set-theme" data-value="${next}" title="${t === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}">
      ${icon(document.documentElement.dataset.theme === 'dark' ? 'moon' : 'sun', 16)}
    </button>`;
}

function render(animate = false) {
  S.renderedDay = todayISO();
  renderNav();
  renderFoot();

  const content = $('#content');
  const scrolls = {};
  content.querySelectorAll('[data-scroll]').forEach((el) => { scrolls[el.dataset.scroll] = el.scrollTop; });
  const mainScroll = content.scrollTop;

  const views = { dashboard: viewDashboard, customers: viewCustomers, reminders: viewReminders, settings: viewSettings };
  const { html, sub = '', actions = '' } = views[S.view]();

  $('#title').textContent = VIEWS[S.view].title;
  $('#subtitle').textContent = sub;
  $('#toolbar-actions').innerHTML = actions;
  content.className = 'content' + (S.view === 'customers' ? ' flush' : '');
  document.body.classList.toggle('quiet', !animate);
  content.innerHTML = html;

  if (animate) {
    content.classList.add('view-enter');
    content.scrollTop = 0;
  } else {
    content.scrollTop = mainScroll;
    content.querySelectorAll('[data-scroll]').forEach((el) => { el.scrollTop = scrolls[el.dataset.scroll] || 0; });
  }
}

function go(view, animate = true) {
  if (S.view === view && !animate) return;
  S.view = view;
  render(animate);
}

const newCustomerBtn = `<button class="btn btn-primary" data-action="new-customer">${icon('plus', 15, 2.2)}Yeni Müşteri</button>`;

// Hatırlatma satırı (Genel Bakış ve Hatırlatmalar ekranı)
const doneBtn = (c, r, done) => done
  ? `<button class="btn btn-sm btn-done is-done" title="Geri al" data-action="complete-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('check', 14, 2.4)}Yapıldı</button>`
  : `<button class="btn btn-sm btn-done" title="Yapıldı olarak işaretle" data-action="complete-reminder" data-cid="${c.id}" data-rid="${r.id}"><span class="ic-off">${icon('circle', 14, 2)}</span><span class="ic-on">${icon('check', 14, 2.4)}</span>Tamamla</button>`;

function remRow({ c, r, d, done }, i = 0) {
  const st = statusOf(d);
  return `
    <div class="rem-row${done ? ' done' : ''}" style="--i:${Math.min(i, 14)}">
      <div class="rem-main" data-action="open-customer" data-id="${c.id}">
        <span class="dot ${st}"></span>
        ${avatar(c, 'xs')}
        <div class="rem-text">
          <div class="rem-title">${esc(c.name)}</div>
          <div class="rem-sub">${esc(r.title)} · ${fmtDate(r.nextDate)}${c.phone ? ' · ' + esc(fmtPhone(c.phone)) : ''}</div>
        </div>
      </div>
      <span class="pill ${done ? 's-done' : st}">${done ? 'Tamamlandı' : relLabel(d)}</span>
      <div class="rem-actions">
        ${c.phone ? `<button class="icon-btn sm wa" title="WhatsApp mesajı" data-action="whatsapp" data-id="${c.id}" data-rid="${r.id}">${icon('message', 16)}</button>
        <button class="icon-btn sm call" title="Ara" data-action="call" data-id="${c.id}">${icon('phone', 15)}</button>` : ''}
        <button class="icon-btn sm" title="Ertele" data-action="snooze-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('alarm', 16)}</button>
        ${doneBtn(c, r, done)}
      </div>
    </div>`;
}

function emptyState(ic, title, text, btn = '') {
  return `<div class="empty"><div class="empty-icon">${icon(ic, 26)}</div><b>${title}</b><p>${text}</p>${btn}</div>`;
}

// Bugünden başlayan 7 günlük, ince gün şeridi; o güne denk gelen hatırlatma sayısını nokta olarak gösterir.
function weekStrip(all) {
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(today, i);
    const items = all.filter((x) => x.r.nextDate === iso);
    const d = parseISO(iso);
    const pop = `<div class="wpop ${i >= 5 ? 'right' : ''}">
        <div class="wpop-h">${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })}</div>
        ${items.length ? items.map((x) => `
          <div class="wpop-i" data-action="open-customer" data-id="${x.c.id}">
            <b>${esc(x.c.name || x.c.fullName || 'Müşteri')}</b><span>${esc(x.r.title)}</span>
          </div>`).join('') : '<div class="wpop-e">Bu gün için plan yok</div>'}
      </div>`;
    return `
      <div class="wday ${i === 0 ? 'today' : ''} ${items.length ? 'has' : ''}" data-action="toggle-day">
        <span class="wd">${d.toLocaleDateString('tr-TR', { weekday: 'short' })}</span>
        <span class="wn">${d.getDate()}</span>
        <span class="wdot ${items.length ? 'on' : ''}"></span>
        ${pop}
      </div>`;
  }).join('');
  return `<div class="week">${days}</div>`;
}

function viewDashboard() {
  const all = allReminders();
  const overdue = all.filter((x) => x.d < 0).length;
  const soon = all.filter((x) => x.d >= 0 && x.d <= notifyDays()).length;
  const month = todayISO().slice(0, 7);
  const monthNew = S.customers.filter((c) => (c.installDate || c.createdAt || '').slice(0, 7) === month).length;
  // Tarih ne kadar ileride olursa olsun en yakın 20 hatırlatma (gecikenler en üstte).
  const upcoming = allReminders(true).slice(0, 20);
  const recent = [...S.customers].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 6);

  let summary;
  if (!S.customers.length) summary = 'Hadi ilk müşterini ekleyerek başlayalım.';
  else if (overdue && soon) summary = `${overdue} gecikmiş ve ${soon} yaklaşan hatırlatman var.`;
  else if (overdue) summary = `${overdue} hatırlatmanın tarihi geçti, bir göz atmak isteyebilirsin.`;
  else if (soon) summary = `Önümüzdeki ${notifyDays()} gün içinde ${soon} hatırlatman var.`;
  else summary = 'Her şey yolunda, yakında bekleyen bir iş yok.';

  const stat = (ic, cls, value, label, view, filter = '') => `
    <button class="card stat" data-action="nav" data-view="${view}" data-filter="${filter}">
      <div class="stat-icon ${cls}">${icon(ic, 18)}</div>
      <div><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>
    </button>`;

  const html = `
    <div class="stagger">
      <div class="hero">
        <div class="hero-date">${new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <h2>${greeting()}, ${esc(S.user)}</h2>
        <p>${summary}</p>
      </div>
      ${weekStrip(all)}
      <div class="stats">
        ${stat('users', 'c-accent', S.customers.length, 'Toplam müşteri', 'customers')}
        ${stat('clock', 'c-orange', soon, `Yaklaşan (${notifyDays()} gün)`, 'reminders')}
        ${stat('alert', 'c-red', overdue, 'Geciken hatırlatma', 'reminders')}
        ${stat('trend', 'c-green', monthNew, 'Bu ayki kurulum', 'customers')}
      </div>
      <div class="dash-grid">
        <div class="card">
          <div class="card-head">
            <h3>Yaklaşan hatırlatmalar</h3>
            <button class="btn btn-ghost btn-sm" data-action="nav" data-view="reminders">Tümünü gör</button>
          </div>
          ${upcoming.length
            ? `<div class="rem-list stagger">${upcoming.map(remRow).join('')}</div>`
            : emptyState('bell', 'Planlı hatırlatma yok', 'Yaklaşan bir filtre değişimi ya da bakım yok.')}
        </div>
        <div class="card">
          <div class="card-head">
            <h3>Son eklenen müşteriler</h3>
            <button class="btn btn-ghost btn-sm" data-action="nav" data-view="customers">Tümü</button>
          </div>
          <div class="rem-list">
            ${recent.length ? recent.map((c) => {
              const n = nextReminder(c);
              return `
                <div class="mini-row" data-action="open-customer" data-id="${c.id}">
                  ${avatar(c)}
                  <div class="grow">
                    <div class="t">${esc(c.name)}</div>
                    <div class="s">${esc([c.product, c.city].filter(Boolean).join(' · ') || fmtPhone(c.phone) || 'Detay yok')}</div>
                  </div>
                  ${n ? `<span class="dot ${statusOf(n.d)}" title="${esc(n.r.title)}: ${relLabel(n.d)}"></span>` : ''}
                  <span class="chev">${icon('chevron', 16)}</span>
                </div>`;
            }).join('') : emptyState('users', 'Henüz müşteri yok', 'İlk satışını kaydet, hatırlatmaları ben takip edeyim.', newCustomerBtn)}
          </div>
        </div>
      </div>
    </div>`;

  return { html, sub: 'Bugün neler var bir bakalım', actions: newCustomerBtn };
}

function filteredCustomers() {
  const q = trLower(S.search.trim());
  const qd = digits(q);
  let list = S.customers;
  if (q) {
    list = list.filter((c) =>
      trLower([c.name, c.phone, c.email, c.city, c.district, c.address, c.product, c.serial, c.notes].join(' ')).includes(q)
      || (qd.length >= 3 && digits(c.phone).includes(qd)));
  }
  if (S.filter !== 'all') {
    list = list.filter((c) => {
      const n = nextReminder(c);
      if (!n) return false;
      return S.filter === 'overdue' ? n.d < 0 : n.d >= 0 && n.d <= notifyDays();
    });
  }
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

function viewCustomers() {
  const list = filteredCustomers();
  if (!list.find((c) => c.id === S.selectedId)) S.selectedId = list[0]?.id || null;
  const sel = findC(S.selectedId);

  const counts = { all: 0, soon: 0, overdue: 0 };
  for (const c of S.customers) {
    counts.all += 1;
    const n = nextReminder(c);
    if (n && n.d < 0) counts.overdue += 1;
    else if (n && n.d <= notifyDays()) counts.soon += 1;
  }
  const seg = (k, label) => `<button class="${S.filter === k ? 'on' : ''}" data-action="filter" data-value="${k}">${label}${counts[k] ? ` <span class="n">${counts[k]}</span>` : ''}</button>`;

  let lastLetter = '';
  const items = list.map((c) => {
    const letter = (c.name.trim()[0] || '#').toLocaleUpperCase('tr-TR');
    const head = letter !== lastLetter && !S.search ? `<div class="letter">${esc(letter)}</div>` : '';
    lastLetter = letter;
    const n = nextReminder(c);
    const st = n ? statusOf(n.d) : '';
    return `${head}
      <button class="c-item ${c.id === S.selectedId ? 'selected' : ''}" data-action="select-customer" data-id="${c.id}">
        ${avatar(c)}
        <div class="c-meta">
          <div class="c-name">${esc(c.name)}</div>
          <div class="c-sub">${esc([c.product, c.district || c.city].filter(Boolean).join(' · ') || fmtPhone(c.phone) || '—')}</div>
        </div>
        ${st && st !== 's-ok' ? `<span class="dot ${st}"></span>` : ''}
      </button>`;
  }).join('');

  let listEmpty = '';
  if (!list.length) {
    listEmpty = S.search ? `<div class="list-empty">“${esc(S.search)}” için sonuç yok.</div>`
      : S.filter !== 'all' ? '<div class="list-empty">Bu filtrede müşteri yok.</div>'
      : '<div class="list-empty">Henüz müşteri eklenmedi.</div>';
  }

  const html = `
    <div class="split">
      <div class="list-pane">
        <div class="list-head"><div class="seg">${seg('all', 'Tümü')}${seg('soon', 'Yaklaşan')}${seg('overdue', 'Geciken')}</div></div>
        <div class="list-scroll" data-scroll="list">${items}${listEmpty}</div>
      </div>
      <div class="detail-pane" data-scroll="detail">
        ${sel ? customerDetail(sel) : `<div class="detail-empty">${S.customers.length
          ? emptyState('users', 'Bir müşteri seç', 'Soldaki listeden bir müşteri seçerek detaylarını görebilirsin.')
          : emptyState('drop', 'İlk müşterini ekle', 'Adres, telefon, cihaz ve bakım tarihlerini kaydet. Zamanı gelince sana haber veririm.', newCustomerBtn)}</div>`}
      </div>
    </div>`;

  const sub = S.search ? `${list.length} sonuç` : `${S.customers.length} kayıtlı müşteri`;
  return { html, sub, actions: newCustomerBtn };
}

function infoRow(k, v, muted = false) {
  return `<div class="info-row"><div class="k">${k}</div><div class="v selectable ${muted ? 'muted' : ''}">${v}</div></div>`;
}

function customerDetail(c) {
  const dash = '—';
  const loc = [c.district, c.city].filter(Boolean).join(' / ');
  const fullAddress = [c.address, loc].filter(Boolean).join(', ');
  const since = c.installDate ? `${fmtDate(c.installDate)} tarihinden beri müşteri` : `${fmtDate((c.createdAt || '').slice(0, 10))} tarihinde eklendi`;

  let warranty = '';
  if (c.installDate && Number(c.warrantyYears) > 0) {
    const end = addMonths(c.installDate, Number(c.warrantyYears) * 12);
    const d = daysUntil(end);
    warranty = d < 0
      ? `${fmtDate(end)}<span class="pill s-neutral">Sona erdi</span>`
      : `${fmtDate(end)}<span class="pill ${d <= 60 ? 's-soon' : 's-ok'}">${relLabel(d)}</span>`;
  }
  const price = parsePrice(c.price);
  const pay = PAYMENTS[c.payment];

  const reminders = [...(c.reminders || [])].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const remHtml = reminders.length ? reminders.map((r) => {
    const d = daysUntil(r.nextDate);
    const st = statusOf(d);
    let bar = '';
    if (r.months > 0) {
      const start = r.lastDone || addMonths(r.nextDate, -r.months);
      const total = Math.max(1, -daysUntil(start) + d);
      const pct = Math.min(100, Math.max(3, Math.round(((total - Math.max(d, 0)) / total) * 100)));
      bar = `<div class="bar"><i class="${st}" style="width:${pct}%"></i></div>`;
    }
    const color = st === 's-overdue' ? 'c-red' : st === 's-soon' ? 'c-orange' : 'c-accent';
    return `
      <div class="rcard">
        <div class="rcard-icon ${color}">${icon(r.preset === 'bakim' ? 'wrench' : r.months ? 'drop' : 'calendar', 17)}</div>
        <div>
          <div class="t">${esc(r.title)}</div>
          <div class="s">${fmtDate(r.nextDate)} · ${intervalLabel(r.months)}${r.lastDone ? ` · Son: ${fmtDate(r.lastDone, 'short')}` : ''}</div>
          ${bar}
        </div>
        <span class="pill ${st}">${relLabel(d)}</span>
        <div class="acts">
          <button class="icon-btn sm" title="Düzenle" data-action="edit-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('edit', 15)}</button>
          <button class="icon-btn sm" title="Ertele" data-action="snooze-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('alarm', 16)}</button>
          ${doneBtn(c, r, isDone(r))}
        </div>
      </div>`;
  }).join('') : `<div class="empty" style="padding:22px 10px"><p>Bu müşteri için hatırlatma yok.</p></div>`;

  const history = [...(c.history || [])].sort((a, b) => b.date.localeCompare(a.date));
  const kindStyle = { install: ['c-green', 'box'], service: ['c-accent', 'check'], info: ['c-purple', 'note'] };
  const histHtml = history.length ? `<div class="timeline">${history.map((h) => {
    const [cls, ic] = kindStyle[h.kind] || kindStyle.info;
    return `
      <div class="tl-item">
        <div class="tl-dot ${cls}">${icon(ic, 12, 2.2)}</div>
        <div class="txt selectable">${esc(h.text)}</div>
        <div class="when">${fmtDate(h.date, 'short')}</div>
        <button class="icon-btn sm danger" title="Kaydı sil" data-action="delete-log" data-cid="${c.id}" data-hid="${h.id}">${icon('x', 14)}</button>
      </div>`;
  }).join('')}</div>` : `<div class="empty" style="padding:22px 10px"><p>Henüz servis kaydı yok.</p></div>`;

  return `
    <div class="detail" key="${c.id}">
      <div class="d-head">
        ${avatar(c, 'lg')}
        <div class="grow">
          <h2 class="selectable">${esc(c.name)}</h2>
          <div class="d-sub">${since}</div>
        </div>
        <div class="d-head-actions">
          <button class="btn btn-secondary" data-action="edit-customer" data-id="${c.id}">${icon('edit', 14)}Düzenle</button>
          <button class="icon-btn danger" title="Müşteriyi sil" data-action="delete-customer" data-id="${c.id}">${icon('trash', 17)}</button>
        </div>
      </div>

      <div class="quick">
        <button class="qa" data-action="call" data-id="${c.id}" ${c.phone ? '' : 'disabled'}>${icon('phone', 20)}Ara</button>
        <button class="qa wa" data-action="whatsapp" data-id="${c.id}" ${c.phone ? '' : 'disabled'}>${icon('message', 20)}WhatsApp</button>
        <button class="qa" data-action="mail" data-id="${c.id}" ${c.email ? '' : 'disabled'}>${icon('mail', 20)}E-posta</button>
        <button class="qa" data-action="map" data-id="${c.id}" ${fullAddress ? '' : 'disabled'}>${icon('pin', 20)}Harita</button>
        <button class="qa" data-action="add-log" data-id="${c.id}">${icon('wrench', 20)}Servis kaydı</button>
      </div>

      <div class="d-grid">
        <div>
          <div class="section-title"><h4>İletişim</h4>${c.phone ? `<button class="btn btn-ghost btn-sm" data-action="copy" data-text="${esc(c.phone)}">${icon('copy', 13)}Numarayı kopyala</button>` : ''}</div>
          <div class="group">
            ${infoRow('Telefon', c.phone ? esc(fmtPhone(c.phone)) : dash, !c.phone)}
            ${infoRow('E-posta', c.email ? esc(c.email) : dash, !c.email)}
            ${infoRow('İl / İlçe', loc ? esc(loc) : dash, !loc)}
            ${infoRow('Adres', c.address ? esc(c.address) : dash, !c.address)}
          </div>
        </div>
        <div>
          <div class="section-title"><h4>Cihaz ve satış</h4></div>
          <div class="group">
            ${infoRow('Ürün / Model', c.product ? esc(c.product) : dash, !c.product)}
            ${infoRow('Seri no', c.serial ? esc(c.serial) : dash, !c.serial)}
            ${infoRow('Kurulum', c.installDate ? fmtDate(c.installDate) : dash, !c.installDate)}
            ${infoRow('Garanti bitişi', warranty || dash, !warranty)}
            ${infoRow('Fiyat', price != null ? fmtMoney(price) + (pay ? `<span class="pill ${pay[1]}">${pay[0]}</span>` : '') : (pay ? `<span class="pill ${pay[1]}" style="margin:0">${pay[0]}</span>` : dash), price == null && !pay)}
          </div>
        </div>
      </div>

      <div class="d-section">
        <div class="section-title"><h4>Hatırlatmalar</h4><button class="btn btn-ghost btn-sm" data-action="add-reminder" data-cid="${c.id}">${icon('plus', 14, 2.2)}Hatırlatma ekle</button></div>
        <div class="group">${remHtml}</div>
      </div>

      <div class="d-section">
        <div class="section-title"><h4>Servis geçmişi</h4><button class="btn btn-ghost btn-sm" data-action="add-log" data-id="${c.id}">${icon('plus', 14, 2.2)}Kayıt ekle</button></div>
        <div class="group">${histHtml}</div>
      </div>

      ${c.notes ? `<div class="d-section"><div class="section-title"><h4>Notlar</h4></div><div class="group"><div class="notes selectable">${esc(c.notes)}</div></div></div>` : ''}
    </div>`;
}

function viewReminders() {
  const all = allReminders(true);
  const groups = [
    ['Gecikmiş', 's-overdue', (d) => d < 0],
    ['Bugün', 's-soon', (d) => d === 0],
    ['Bu hafta', 's-soon', (d) => d >= 1 && d <= 7],
    ['Bu ay', 's-ok', (d) => d >= 8 && d <= 31],
    ['Daha sonra', 's-ok', (d) => d > 31],
  ];
  let i = 0;
  const html = all.length ? `<div class="stagger">${groups.map(([title, st, test]) => {
    const items = all.filter((x) => test(x.d));
    if (!items.length) return '';
    return `
      <div class="rgroup">
        <div class="rgroup-title"><span class="dot ${st}"></span>${title}<span class="n">${items.length}</span></div>
        <div class="card"><div class="rem-list" style="padding:0">${items.map((x) => remRow(x, i++)).join('')}</div></div>
      </div>`;
  }).join('')}</div>`
    : `<div class="card">${emptyState('bell', 'Hatırlatma yok', 'Müşteri eklerken 6 aylık filtre ya da yıllık bakım hatırlatması seçebilirsin.', newCustomerBtn)}</div>`;

  const due = dueReminders().length;
  return {
    html,
    sub: due ? `${due} hatırlatma ilgilenmeni bekliyor` : `${all.length} planlı hatırlatma`,
    actions: `<button class="btn btn-secondary" data-action="check-now">${icon('bell', 15)}Bildirim gönder</button>`,
  };
}

function viewSettings() {
  const s = S.settings;
  const themeOpt = (val, label, cls) => `
    <button class="theme-opt ${themeOf(s.theme) === val ? 'on' : ''}" data-action="set-theme" data-value="${val}">
      <div class="prev ${cls}"></div>${label}
    </button>`;
  const dayOpt = (n) => `<button class="${Number(s.notifyDaysBefore) === n ? 'on' : ''}" data-action="set-setting" data-key="notifyDaysBefore" data-value="${n}">${n} gün</button>`;
  const sw = (key) => `<button class="switch ${s[key] ? 'on' : ''}" data-action="toggle-setting" data-key="${key}" role="switch" aria-checked="${!!s[key]}"></button>`;
  const ic = (name, bg) => `<div class="set-icon" style="background:${bg}">${icon(name, 15, 2)}</div>`;

  const html = `
    <div class="settings stagger">
      <div>
        <div class="set-label">Profil</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('users', '#0ea5e9')}<div><div class="set-title">${esc(profileName())}</div><div class="set-desc">Her profilin müşterileri, notları ve yedekleri ayrıdır.</div></div></div>
            <button class="btn btn-secondary" data-action="profiles">Profil değiştir</button>
          </div>
        </div>
      </div>

      <div>
        <div class="set-label">Görünüm</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('sun', '#ff9500')}<div><div class="set-title">Tema</div><div class="set-desc">Açık ya da koyu; seçtiğin tema Windows ayarından bağımsız kalır.</div></div></div>
            <div class="theme-pick">${themeOpt('light', 'Açık', 'light')}${themeOpt('dark', 'Koyu', 'dark')}</div>
          </div>
        </div>
      </div>

      <div>
        <div class="set-label">Bildirimler</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('bell', '#ff3b30')}<div><div class="set-title">Ne kadar önce haber vereyim?</div><div class="set-desc">Hatırlatma tarihine bu kadar gün kala bildirim gelir.</div></div></div>
            <div class="seg">${[1, 3, 7, 14, 30].map(dayOpt).join('')}</div>
          </div>
          <div class="set-row">
            <div class="l">${ic('check', '#34c759')}<div><div class="set-title">Bildirimleri dene</div><div class="set-desc">Windows bildirimlerinin açık olduğundan emin ol.</div></div></div>
            <button class="btn btn-secondary" data-action="test-notify">Test bildirimi</button>
          </div>
        </div>
      </div>

      <div>
        <div class="set-label">Uygulama</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('power', '#af52de')}<div><div class="set-title">Windows açılınca başlat</div><div class="set-desc">Arka planda sessizce açılır, hatırlatmaları kaçırmazsın.</div></div></div>
            ${sw('startAtLogin')}
          </div>
          <div class="set-row">
            <div class="l">${ic('tray', '#8e8e93')}<div><div class="set-title">Kapatınca arka planda çalışsın</div><div class="set-desc">Pencereyi kapatsan da saat yanındaki simgeden çalışmaya devam eder.</div></div></div>
            ${sw('closeToTray')}
          </div>
        </div>
      </div>

      <div>
        <div class="set-label">Güncelleme</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('refresh', '#0ea5e9')}<div><div class="set-title">Güncellemeleri denetle</div><div class="set-desc">Şu an kullandığın sürüm: ${esc(S.version)}</div></div></div>
            <button class="btn btn-primary" data-action="check-update">Denetle</button>
          </div>
        </div>
        <div class="set-foot">Yeni sürüm yayınlanınca uygulama kendisi haber verir. Sağ alttaki simgeye sağ tıklayıp da denetleyebilirsin.</div>
      </div>

      <div>
        <div class="set-label">Veriler</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('download', '#0ea5e9')}<div><div class="set-title">Yedek al</div><div class="set-desc">Tüm müşterileri tek bir dosya olarak kaydet (USB, Drive vb.).</div></div></div>
            <button class="btn btn-secondary" data-action="export">Yedekle…</button>
          </div>
          <div class="set-row">
            <div class="l">${ic('upload', '#ff9500')}<div><div class="set-title">Yedekten geri yükle</div><div class="set-desc">Mevcut kayıtların yerine yedek dosyasındakiler gelir.</div></div></div>
            <button class="btn btn-secondary" data-action="import">Geri yükle…</button>
          </div>
          <div class="set-row">
            <div class="l">${ic('upload', '#34c759')}<div><div class="set-title">PDF / Excel'den içe aktar</div><div class="set-desc">PDF, Excel (.xlsx) veya CSV listesindeki müşterileri ve geçmişi ekler. Mevcut kayıtlar silinmez.</div></div></div>
            <button class="btn btn-secondary" data-action="import-file">Dosya seç…</button>
          </div>
          <div class="set-row">
            <div class="l">${ic('folder', '#8e8e93')}<div><div class="set-title">Veri klasörü</div><div class="set-desc">Otomatik günlük yedekler de burada saklanır.</div></div></div>
            <button class="btn btn-secondary" data-action="open-folder">Klasörü aç</button>
          </div>
        </div>
        <div class="set-foot">Veriler yalnızca bu bilgisayarda tutulur. ${S.customers.length} müşteri, ${allReminders().length} hatırlatma kayıtlı.</div>
      </div>

      <div>
        <div class="set-label">Sıfırla</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('refresh', '#ff3b30')}<div><div class="set-title">Ayarları varsayılana döndür</div><div class="set-desc">Yalnızca ayarlar sıfırlanır, müşteri kayıtların silinmez.</div></div></div>
            <button class="btn btn-danger" data-action="reset-settings">Sıfırla…</button>
          </div>
        </div>
      </div>
    </div>`;
  return { html, sub: 'Uygulamayı kendine göre ayarla' };
}

// ---------- Sheet / modal ----------
function openSheet({ title, body, foot = '', size = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet ${size}" role="dialog">
      ${title ? `<div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-action="close-sheet">${icon('x', 17)}</button></div>` : ''}
      <div class="sheet-body">${body}</div>
      ${foot ? `<div class="sheet-foot">${foot}</div>` : ''}
    </div>`;
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeSheet(wrap); });
  $('#sheet-root').appendChild(wrap);
  return wrap;
}

function closeSheet(wrap = $('#sheet-root').lastElementChild) {
  if (!wrap || wrap.classList.contains('closing')) return;
  wrap.classList.add('closing');
  wrap._resolve?.(false);
  if (S.form?.wrap === wrap) S.form = null;
  setTimeout(() => wrap.remove(), 190);
}

function confirmDialog({ title, message, ok = 'Tamam', danger = false, typeToConfirm = '' }) {
  return new Promise((resolve) => {
    const wrap = openSheet({
      size: 'alert',
      body: `<svg class="alert-logo" viewBox="0 0 32 32" fill="none" aria-hidden="true"><defs><clipPath id="drop-alert"><path d="M16 2.6C16 2.6 6.4 13 6.4 19.6a9.6 9.6 0 0 0 19.2 0C25.6 13 16 2.6 16 2.6Z"/></clipPath></defs><path d="M16 2.6C16 2.6 6.4 13 6.4 19.6a9.6 9.6 0 0 0 19.2 0C25.6 13 16 2.6 16 2.6Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path clip-path="url(#drop-alert)" d="M3 18.4c3.2-1.9 6.5-1.9 9.7 0s6.5 1.9 9.7 0 6.5-1.9 9.7 0V32H3Z" fill="currentColor"/></svg><h3>${esc(title)}</h3><p>${esc(message)}</p>
             ${typeToConfirm ? `<p>Onaylamak için aşağıya <b>${esc(typeToConfirm)}</b> yaz.</p>
             <input class="input" data-role="confirm-text" autocomplete="off" spellcheck="false" placeholder="${esc(typeToConfirm)}">` : ''}`,
      foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
             <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-role="ok"${typeToConfirm ? ' disabled' : ''}>${esc(ok)}</button>`,
    });
    wrap._resolve = resolve;
    const okBtn = wrap.querySelector('[data-role=ok]');
    const confirm = () => { if (okBtn.disabled) return; wrap._resolve = null; resolve(true); closeSheet(wrap); };
    okBtn.addEventListener('click', confirm);
    if (typeToConfirm) {
      const input = wrap.querySelector('[data-role=confirm-text]');
      const matches = () => input.value.trim().toLocaleUpperCase('tr') === typeToConfirm.toLocaleUpperCase('tr');
      input.addEventListener('input', () => { okBtn.disabled = !matches(); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirm(); });
      setTimeout(() => input.focus(), 50);
    } else {
      setTimeout(() => okBtn.focus(), 50);
    }
  });
}

function toast(message, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${action ? `<span class="ok">${icon('check', 12, 3)}</span>` : ''}<span>${esc(message)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  const root = $('#toast-root');
  while (root.children.length > 2) root.firstElementChild.remove();
  root.appendChild(el);
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  if (action) el.querySelector('button').addEventListener('click', () => { action.run(); hide(); });
  setTimeout(hide, action ? 5500 : 2800);
}

// ---------- Müşteri formu ----------
const field = (label, name, value = '', { type = 'text', span = false, placeholder = '', required = false, attrs = '' } = {}) => `
  <div class="field ${span ? 'span-2' : ''}" data-field="${name}">
    <label>${label}${required ? ' <em>*</em>' : ''}</label>
    <input class="input" type="${type}" name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${attrs}>
  </div>`;

function formBase() {
  return S.form?.wrap.querySelector('[name=installDate]').value || todayISO();
}

function newFormReminder(preset, base) {
  const months = preset ? preset.months : 6;
  return { id: uid(), preset: preset?.key || null, title: preset?.title || '', months, nextDate: nextCycle(base, months), lastDone: null, manual: false };
}

function openCustomerForm(c) {
  const isNew = !c;
  const v = c || { installDate: todayISO(), warrantyYears: 2, payment: 'paid' };
  const reminders = isNew
    ? []
    : clone(c.reminders || []).map((r) => ({ ...r, manual: true }));

  const warrantyOpts = [0, 1, 2, 3, 5].map((y) => `<option value="${y}" ${Number(v.warrantyYears) === y ? 'selected' : ''}>${y ? `${y} yıl` : 'Garanti yok'}</option>`).join('');

  const body = `
    <form id="cform" autocomplete="off">
      <div class="form-section">
        <h5>Müşteri bilgileri</h5>
        <div class="fields">
          ${field('Ad Soyad', 'name', v.name, { span: true, required: true, placeholder: 'Örn. Ayşe Yılmaz' })}
          ${field('Telefon', 'phone', v.phone, { type: 'tel', placeholder: '0532 123 45 67' })}
          ${field('E-posta', 'email', v.email, { type: 'email', placeholder: 'ornek@mail.com' })}
        </div>
      </div>
      <div class="form-section">
        <h5>Adres</h5>
        <div class="fields">
          ${field('İl', 'city', v.city, { placeholder: 'İl seç veya yaz', attrs: 'list="dl-city"' })}<datalist id="dl-city">${Object.keys(window.TR_ILLER).map((n) => `<option value="${n}">`).join('')}</datalist>
          ${field('İlçe', 'district', v.district, { placeholder: 'İlçe seç veya yaz', attrs: 'list="dl-district"' })}<datalist id="dl-district"></datalist>
          <div class="field span-2"><label>Açık adres</label><textarea class="input" name="address" rows="2" placeholder="Mahalle, sokak, bina no, daire…">${esc(v.address)}</textarea></div>
        </div>
      </div>
      <div class="form-section">
        <h5>Cihaz ve satış</h5>
        <div class="fields">
          ${field('Ürün / Model', 'product', v.product, { placeholder: 'Örn. 5 aşamalı tezgah altı' })}
          ${field('Seri no', 'serial', v.serial, { placeholder: 'İsteğe bağlı' })}
          ${field('Kurulum tarihi', 'installDate', v.installDate, { type: 'date' })}
          <div class="field"><label>Garanti</label><select class="input" name="warrantyYears">${warrantyOpts}</select></div>
          <div class="field"><label>Fiyat</label><div class="input-prefix"><span>₺</span><input class="input" name="price" inputmode="decimal" value="${esc(v.price)}" placeholder="0"></div></div>
          <div class="field"><label>Ödeme durumu</label>
            <div class="seg" id="f-pay" style="width:100%">${Object.entries(PAYMENTS).map(([k, [label]]) => `<button type="button" style="flex:1" class="${v.payment === k ? 'on' : ''}" data-action="form-pay" data-value="${k}">${label}</button>`).join('')}</div>
          </div>
        </div>
      </div>
      <div class="form-section">
        <h5>Hatırlatmalar</h5>
        <div class="chips" id="f-presets"></div>
        <div id="f-rems"></div>
        <div class="hint">Tarihler kurulum tarihine göre hesaplanır, istersen elle değiştirebilirsin.</div>
      </div>
      <div class="form-section">
        <h5>Notlar</h5>
        <textarea class="input" name="notes" rows="3" placeholder="Müşteriyle ilgili hatırlamak istediğin her şey…">${esc(v.notes)}</textarea>
      </div>
    </form>`;

  const wrap = openSheet({
    title: isNew ? 'Yeni Müşteri' : 'Müşteriyi Düzenle',
    size: 'wide',
    body,
    foot: `<span class="hint" style="margin:0">Ctrl + S ile kaydet</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-action="save-customer">${isNew ? 'Müşteriyi Ekle' : 'Kaydet'}</button>`,
  });
  S.form = { id: c?.id || null, wrap, reminders, payment: v.payment || 'paid' };
  setupCityDistrict(wrap);
  renderFormReminders();
  setTimeout(() => wrap.querySelector('[name=name]').focus(), 80);
}

function setupCityDistrict(wrap) {
  const city = wrap.querySelector('[name=city]');
  const dist = wrap.querySelector('[name=district]');
  const dl = wrap.querySelector('#dl-district');
  const find = (list, val) => list.find((n) => trLower(n) === trLower(val.trim()));
  const cityOf = () => find(Object.keys(window.TR_ILLER), city.value);
  const fillDistricts = () => {
    const il = cityOf();
    dl.innerHTML = (il ? window.TR_ILLER[il] : []).map((n) => `<option value="${n}">`).join('');
  };
  city.addEventListener('input', fillDistricts);
  city.addEventListener('change', () => {
    const il = cityOf();
    if (il) city.value = il;
    fillDistricts();
    if (il && dist.value && !find(window.TR_ILLER[il], dist.value)) dist.value = '';
  });
  dist.addEventListener('change', () => {
    const il = cityOf();
    const d = il && find(window.TR_ILLER[il], dist.value);
    if (d) dist.value = d;
  });
  fillDistricts();
}

function intervalSelect(months, attrs) {
  const known = INTERVALS.some(([m]) => m === months);
  const opts = (known ? INTERVALS : [...INTERVALS, [months, intervalLabel(months)]])
    .map(([m, l]) => `<option value="${m}" ${m === months ? 'selected' : ''}>${l}</option>`).join('');
  return `<select class="input" ${attrs}>${opts}</select>`;
}

function renderFormReminders() {
  const f = S.form;
  if (!f) return;
  f.wrap.querySelector('#f-presets').innerHTML = PRESETS.map((p) => {
    const on = f.reminders.some((r) => r.preset === p.key);
    return `<button type="button" class="chip ${on ? 'on' : ''}" data-action="form-preset" data-key="${p.key}">${icon('plus', 13, 2.4)}${p.title} <small>${p.label}</small></button>`;
  }).join('') + `<button type="button" class="chip plain" data-action="form-add-rem">${icon('calendar', 13, 2)}Özel hatırlatma</button>`;

  f.wrap.querySelector('#f-rems').innerHTML = f.reminders.length ? f.reminders.map((r) => `
    <div class="frem" data-frem="${r.id}">
      <input class="input" data-rf="title" value="${esc(r.title)}" placeholder="Ne hatırlatılsın? (örn. Arayıp memnuniyet sor)">
      ${intervalSelect(r.months, 'data-rf="months"')}
      <input class="input" type="date" data-rf="nextDate" value="${esc(r.nextDate)}">
      <button type="button" class="icon-btn sm danger" title="Kaldır" data-action="form-remove-rem" data-rid="${r.id}">${icon('x', 14)}</button>
    </div>`).join('') : '<div class="frem-empty">Hatırlatma eklenmedi. Yukarıdan seçebilirsin.</div>';
}

function saveCustomer() {
  const f = S.form;
  if (!f) return;
  const fd = Object.fromEntries(new FormData(f.wrap.querySelector('#cform')));
  const name = (fd.name || '').trim().replace(/\s+/g, ' ');
  if (!name) {
    const fl = f.wrap.querySelector('[data-field=name]');
    fl.classList.remove('error');
    void fl.offsetWidth;
    fl.classList.add('error');
    fl.querySelector('input').focus();
    return;
  }

  const fields = {
    name,
    phone: (fd.phone || '').trim(),
    email: (fd.email || '').trim(),
    city: (fd.city || '').trim(),
    district: (fd.district || '').trim(),
    address: (fd.address || '').trim(),
    product: (fd.product || '').trim(),
    serial: (fd.serial || '').trim(),
    installDate: fd.installDate || '',
    warrantyYears: Number(fd.warrantyYears) || 0,
    price: (fd.price || '').trim(),
    payment: f.payment,
    notes: (fd.notes || '').trim(),
  };
  const reminders = f.reminders.map(({ manual, ...r }) => ({
    ...r,
    title: r.title.trim() || 'Hatırlatma',
    nextDate: r.nextDate || addMonths(todayISO(), r.months || 1),
  }));

  let c = f.id && findC(f.id);
  if (c) {
    Object.assign(c, fields, { reminders, updatedAt: new Date().toISOString() });
  } else {
    c = { id: uid(), createdAt: new Date().toISOString(), ...fields, reminders, history: [] };
    if (fields.installDate) c.history.push({ id: uid(), date: fields.installDate, text: `${fields.product || 'Arıtma cihazı'} kurulumu yapıldı`, kind: 'install' });
    S.customers.push(c);
  }

  const isNew = !f.id;
  closeSheet(f.wrap);
  S.selectedId = c.id;
  S.filter = 'all';
  if (isNew && S.search) { S.search = ''; $('#search').value = ''; }
  persist();
  if (S.view !== 'customers') go('customers'); else render();
  toast(isNew ? `${name} eklendi` : 'Değişiklikler kaydedildi');
}

// ---------- PDF'ten içe aktarma ----------
const KIND_LABELS = {
  MONTAJ: 'Montaj', 'ANLASMALI MONTAJ': 'Anlaşmalı montaj', '2.MONTAJ': '2. montaj', '2.MONTAJ+ BAKIM': '2. montaj + bakım',
  BAKIM: 'Bakım', 'ANLASMALI BAKIM': 'Anlaşmalı bakım', ARIZA: 'Arıza', KESIF: 'Keşif', MUSLUK: 'Musluk',
  'CIHAZ TASIMA': 'Cihaz taşıma', 'SEBIL MONTAJI': 'Şebil montajı', 'SEPIL ARATI KURULUM U': 'Şebil kurulumu',
};
const kindLabel = (k) => KIND_LABELS[k] || (trLower(k).charAt(0).toLocaleUpperCase('tr-TR') + trLower(k).slice(1));
const phoneKey = (p) => digits(p).slice(-10);
const importKey = (x) => (digits(x.phone).length >= 10 ? `p${phoneKey(x.phone)}` : `n${trLower(x.name).replace(/\s+/g, ' ').trim()}`);
const isInstallKind = (k) => /^(ANLASMALI )?MONTAJ$/.test(k);
const wantsReminder = (r) => /^(ANLASMALI )?(MONTAJ|BAKIM)$/.test(r.kind) && !/İPTAL|IPTAL/.test(trUpper(r.status));
const trUpper = (s) => String(s ?? '').toLocaleUpperCase('tr-TR');

function recordToEntry(r) {
  const prod = r.product && trUpper(r.product) !== r.kind ? ` · ${r.product}` : '';
  const res = r.result ? ` — ${r.result}` : '';
  const label = kindLabel(r.kind) || 'Kayıt';
  return { date: r.date, text: `${label}${prod}${res}`, kind: isInstallKind(r.kind) ? 'install' : 'service' };
}

function buildImportPlan(records) {
  const groups = new Map();
  for (const r of records) {
    const k = importKey(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const plan = [];
  for (const [key, recs] of groups) {
    recs.sort((a, b) => a.date.localeCompare(b.date));
    const existing = S.customers.find((c) => importKey(c) === key);
    const seen = new Set((existing?.history || []).map((h) => `${h.date}|${h.text}`));
    const entries = recs.map(recordToEntry).filter((e) => !seen.has(`${e.date}|${e.text}`));
    const state = !existing ? 'new' : entries.length ? 'update' : 'skip';
    plan.push({ key, recs, last: recs[recs.length - 1], existing, entries, state, on: state !== 'skip' });
  }
  const order = { new: 0, update: 1, skip: 2 };
  return plan.sort((a, b) => order[a.state] - order[b.state] || a.last.name.localeCompare(b.last.name, 'tr'));
}

const IMP_STATE = { new: ['Yeni müşteri', 's-ok'], update: ['Kayıt eklenecek', 's-soon'], skip: ['Zaten var', ''] };

function renderImportSheet(wrap) {
  const { plan, remind } = wrap._imp;
  const count = (s) => plan.filter((p) => p.state === s).length;
  const picked = plan.filter((p) => p.on);
  const newPicked = picked.filter((p) => p.state === 'new').length;
  const entryCount = picked.reduce((n, p) => n + p.entries.length, 0);

  wrap.querySelector('.sheet-body').innerHTML = `
    <div class="imp-sum">
      <b>${wrap._imp.records.length}</b> kayıt okundu · <b>${plan.length}</b> müşteri:
      ${count('new')} yeni, ${count('update')} mevcut müşteriye kayıt eklenecek, ${count('skip')} zaten var.
    </div>
    <div class="set-row imp-opt">
      <div class="l"><div><div class="set-title">6 aylık filtre hatırlatması ekle</div><div class="set-desc">Yeni müşteriler için, son montaj/bakım tarihinden itibaren hesaplanır.</div></div></div>
      <button type="button" class="switch ${remind ? 'on' : ''}" data-action="imp-remind" aria-label="Hatırlatma ekle"></button>
    </div>
    <div class="imp-list">
      ${plan.map((p, i) => {
        const [label, cls] = IMP_STATE[p.state];
        return `<button type="button" class="imp-row ${p.on ? 'on' : ''}" data-action="imp-toggle" data-i="${i}">
          <span class="imp-check">${p.on ? icon('check', 12, 3) : ''}</span>
          <span class="imp-main"><span class="imp-name">${esc(p.last.name)}</span><span class="imp-sub">${esc([fmtPhone(p.last.phone), p.last.district, `${p.recs.length} kayıt`].filter(Boolean).join(' · '))}</span></span>
          <span class="imp-state ${cls}">${label}</span>
        </button>`;
      }).join('')}
    </div>`;
  const btn = wrap.querySelector('[data-action=confirm-import-pdf]');
  btn.disabled = !picked.length;
  btn.textContent = picked.length ? `${newPicked} müşteri, ${entryCount} kayıt ekle` : 'Seçili kayıt yok';
}

async function startPdfImport() {
  let res;
  try {
    res = await api.importFile();
  } catch (e) {
    toast(String(e.message || e).replace(/^.*Error: /, ''));
    return;
  }
  if (!res) return;
  const wrap = openSheet({
    title: `İçe aktar · ${res.file}`,
    size: 'wide',
    body: '',
    foot: `<span class="hint" style="margin:0">Mevcut müşteriler değiştirilmez, yalnızca geçmişlerine kayıt eklenir.</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-action="confirm-import-pdf">Ekle</button>`,
  });
  wrap._imp = { records: res.records, plan: buildImportPlan(res.records), remind: true };
  renderImportSheet(wrap);
}

function applyPdfImport(wrap) {
  const { plan, remind } = wrap._imp;
  let added = 0;
  let updated = 0;
  let entries = 0;
  for (const p of plan) {
    if (!p.on) continue;
    const history = p.entries.map((e) => ({ id: uid(), ...e }));
    entries += history.length;
    if (p.existing) {
      p.existing.history = [...(p.existing.history || []), ...history];
      p.existing.updatedAt = new Date().toISOString();
      updated += 1;
      continue;
    }
    const last = p.last;
    const install = p.recs.find((r) => isInstallKind(r.kind));
    const c = {
      id: uid(), createdAt: new Date().toISOString(),
      name: last.name, phone: fmtPhone(last.phone), email: '',
      city: last.city, district: last.district, address: last.address,
      product: install?.product || '', serial: '', installDate: install?.date || '',
      warrantyYears: install ? 2 : 0, price: '', payment: 'paid', notes: '',
      reminders: [], history,
    };
    const base = [...p.recs].reverse().find(wantsReminder)?.date;
    if (remind && base) {
      const done = p.recs.some((r) => r.kind.endsWith('BAKIM') && r.date === base);
      c.reminders.push({ id: uid(), preset: 'filtre', title: 'Filtre değişimi', months: 6, nextDate: nextCycle(base, 6), lastDone: done ? base : null });
    }
    S.customers.push(c);
    added += 1;
  }
  closeSheet(wrap);
  persist();
  render();
  toast(`${added} yeni müşteri eklendi${updated ? `, ${updated} müşteriye kayıt işlendi` : ''} (${entries} kayıt)`);
}

// ---------- Tek hatırlatma ve servis kaydı ----------
function openReminderSheet(cid, rid) {
  const c = findC(cid);
  if (!c) return;
  const r = rid ? c.reminders.find((x) => x.id === rid) : null;
  const v = r || { title: '', months: 6, nextDate: addMonths(todayISO(), 6) };
  const wrap = openSheet({
    title: r ? 'Hatırlatmayı düzenle' : `${c.name} · Yeni hatırlatma`,
    body: `
      <div class="chips" style="margin-bottom:16px">${PRESETS.map((p) => `<button type="button" class="chip plain" data-role="preset" data-title="${p.title}" data-months="${p.months}">${p.title} <small>${p.label}</small></button>`).join('')}</div>
      <div class="fields">
        ${field('Başlık', 'title', v.title, { span: true, placeholder: 'Örn. Filtre değişimi' })}
        <div class="field"><label>Tekrar</label>${intervalSelect(v.months, 'name="months"')}</div>
        ${field('Tarih', 'nextDate', v.nextDate, { type: 'date' })}
      </div>`,
    foot: `${r ? `<button class="btn btn-text-danger" data-role="delete">${icon('trash', 14)}Sil</button>` : ''}<span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const q = (n) => wrap.querySelector(`[name=${n}]`);
  wrap.querySelectorAll('[data-role=preset]').forEach((b) => b.addEventListener('click', () => {
    q('title').value = b.dataset.title;
    q('months').value = b.dataset.months;
    q('nextDate').value = addMonths(todayISO(), Number(b.dataset.months));
  }));
  q('months').addEventListener('input', () => {
    const m = Number(q('months').value);
    if (m > 0) q('nextDate').value = addMonths(r?.lastDone || todayISO(), m);
  });
  wrap.querySelector('[data-role=save]').addEventListener('click', () => {
    const title = q('title').value.trim();
    if (!title) { q('title').closest('.field').classList.add('error'); q('title').focus(); return; }
    const data = { title, months: Number(q('months').value), nextDate: q('nextDate').value || todayISO() };
    if (r) { Object.assign(r, data); delete r.doneUndo; }
    else (c.reminders = c.reminders || []).push({ id: uid(), preset: null, lastDone: null, ...data });
    closeSheet(wrap);
    persist();
    render();
    toast(r ? 'Hatırlatma güncellendi' : 'Hatırlatma eklendi');
  });
  wrap.querySelector('[data-role=delete]')?.addEventListener('click', () => {
    closeSheet(wrap);
    withUndo(() => { c.reminders = c.reminders.filter((x) => x.id !== r.id); }, 'Hatırlatma silindi');
  });
  setTimeout(() => q('title').focus(), 80);
}

function openLogSheet(cid) {
  const c = findC(cid);
  if (!c) return;
  const recurring = (c.reminders || []).filter((r) => r.months > 0 && r.nextDate);
  const wrap = openSheet({
    title: `${c.name} · Servis kaydı`,
    body: `
      <div class="chips" style="margin-bottom:16px">${LOG_PRESETS.map((t) => `<button type="button" class="chip plain" data-role="preset">${t}</button>`).join('')}</div>
      <div class="fields">
        <div class="field span-2"><label>Ne yapıldı?</label><textarea class="input" name="text" rows="3" placeholder="Örn. 3 filtre değişti, su basıncı kontrol edildi."></textarea></div>
        ${field('Tarih', 'date', todayISO(), { type: 'date' })}
      </div>
      ${recurring.length ? `
      <div style="margin-top:16px">
        <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:6px">Bu işlem hangi hatırlatmayı karşılıyor?</label>
        ${recurring.map((r) => `
          <label style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:13px;cursor:pointer">
            <input type="checkbox" data-role="rem" data-rid="${r.id}" data-preset="${esc(r.preset || '')}">
            <span>${esc(r.title)} · ${r.months} ayda bir <span style="color:var(--text-3)">(şu an ${fmtDate(r.nextDate, 'short')})</span></span>
          </label>`).join('')}
        <div style="font-size:12px;color:var(--text-3);margin-top:4px">İşaretlenirse sonraki tarih, yukarıdaki tarihten itibaren yeniden hesaplanır; eski tarih iptal olur.</div>
      </div>` : ''}`,
    foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const text = wrap.querySelector('[name=text]');
  const presetMap = { 'Filtre değiştirildi': 'filtre', 'Bakım yapıldı': 'bakim' };
  wrap.querySelectorAll('[data-role=preset]').forEach((b) => b.addEventListener('click', () => {
    text.value = b.textContent;
    text.focus();
    const key = presetMap[b.textContent];
    if (key) wrap.querySelectorAll('[data-role=rem]').forEach((cb) => { cb.checked = cb.dataset.preset === key; });
  }));
  wrap.querySelector('[data-role=save]').addEventListener('click', () => {
    if (!text.value.trim()) { text.closest('.field').classList.add('error'); text.focus(); return; }
    const date = wrap.querySelector('[name=date]').value || todayISO();
    (c.history = c.history || []).push({ id: uid(), date, text: text.value.trim(), kind: 'service' });
    let moved = null;
    wrap.querySelectorAll('[data-role=rem]:checked').forEach((cb) => {
      const r = c.reminders.find((x) => x.id === cb.dataset.rid);
      if (!r) return;
      r.lastDone = date;
      r.nextDate = addMonths(date, r.months);
      delete r.doneUndo;
      moved = r;
    });
    closeSheet(wrap);
    persist();
    render();
    toast(moved ? `Kaydedildi · ${moved.title} sonraki: ${fmtDate(moved.nextDate, 'short')}` : 'Servis kaydı eklendi');
  });
  setTimeout(() => text.focus(), 80);
}

// ---------- Hatırlatma işlemleri ----------
// Yapıldı düğmesi aç/kapa: ilk basış geçmişe kaydeder, ikinci basış kaydı siler ve tarihleri eski haline getirir.
function completeReminder(cid, rid) {
  const c = findC(cid);
  const r = c?.reminders?.find((x) => x.id === rid);
  if (!r) return;
  if (isDone(r)) {
    const u = r.doneUndo;
    c.history = (c.history || []).filter((h) => h.id !== u.histId);
    r.nextDate = u.prevNext;
    r.lastDone = u.prevLast;
    delete r.doneUndo;
    persist();
    render();
    toast(`${r.title} geri alındı`);
    return;
  }
  const t = todayISO();
  const histId = uid();
  r.doneUndo = { date: t, histId, prevNext: r.nextDate, prevLast: r.lastDone || null };
  (c.history = c.history || []).push({ id: histId, date: t, text: `${r.title} yapıldı`, kind: 'service' });
  if (r.months > 0) {
    r.lastDone = t;
    r.nextDate = addMonths(t, r.months);
  }
  persist();
  render();
  toast(r.months > 0 ? `${r.title} tamamlandı · Sonraki: ${fmtDate(r.nextDate, 'short')}` : `${r.title} tamamlandı`);
}

function snoozeReminder(cid, rid) {
  const c = findC(cid);
  const r = c?.reminders?.find((x) => x.id === rid);
  if (!r) return;
  const base = daysUntil(r.nextDate) < 0 ? todayISO() : r.nextDate;
  const opts = [['1 gün', 1], ['2 gün', 2], ['3 gün', 3], ['1 hafta', 7], ['2 hafta', 14], ['1 ay', 30]];
  const wrap = openSheet({
    title: `${c.name} · Ertele`,
    body: `
      <p style="margin:0 0 12px;color:var(--text-2);font-size:13px">${esc(r.title)} · şu an ${fmtDate(r.nextDate, 'short')}</p>
      <div class="chips" style="margin-bottom:16px">${opts.map(([t, n]) => `<button type="button" class="chip plain" data-role="preset" data-days="${n}">${t}</button>`).join('')}</div>
      <div class="fields">${field('Yeni tarih', 'newDate', addDays(base, 7), { type: 'date' })}</div>`,
    foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">Ertele</button>`,
  });
  const input = wrap.querySelector('[name=newDate]');
  wrap.querySelectorAll('[data-role=preset]').forEach((b) => b.addEventListener('click', () => {
    input.value = addDays(base, Number(b.dataset.days));
  }));
  wrap.querySelector('[data-role=save]').addEventListener('click', () => {
    if (!input.value) { input.closest('.field').classList.add('error'); input.focus(); return; }
    closeSheet(wrap);
    withUndo(() => { r.nextDate = input.value; }, () => `Ertelendi · ${fmtDate(r.nextDate, 'short')}`);
  });
}

// ---------- Ayarlar ----------
function setSetting(key, value) {
  S.settings[key] = value;
  persist();
  if (key === 'theme') {
    api.setTheme(value);
    applyTheme(true);
  }
  render();
}

async function resetSettings() {
  const ok = await confirmDialog({
    title: 'Ayarlar sıfırlansın mı?',
    message: 'Tema, bildirim günü, ve başlangıç ayarları varsayılana dönecek. Müşteri kayıtların silinmez.',
    ok: 'Sıfırla',
    danger: true,
    typeToConfirm: 'SIFIRLA',
  });
  if (!ok) return;
  S.settings = { ...DEFAULT_SETTINGS };
  persist();
  api.setTheme(S.settings.theme);
  applyTheme(true);
  render();
  toast('Ayarlar varsayılana döndürüldü');
}

// ---------- Profiller ----------
const profileName = () => S.profiles.find((p) => p.id === S.profileId)?.name || '';

// required: ilk açılış; bir profil seçilmeden kapatılamaz.
function showProfiles(required = false) {
  let el = $('#profiles');
  if (!el) {
    el = document.createElement('div');
    el.id = 'profiles';
    el.className = 'profiles';
    document.body.appendChild(el);
  }
  el.dataset.required = required ? '1' : '';
  el.innerHTML = `
    <div class="drag-bar"></div>
    <h2>Profil seç</h2>
    <p>${S.profiles.length ? 'Hangi profille devam edelim?' : 'Başlamak için bir profil ekle.'}</p>
    <div class="profile-grid">
      <button class="profile-card add" data-action="add-profile">
        <span class="profile-art">${icon('plus', 44, 1.6)}</span>
        <span class="profile-name">Profil ekle</span>
      </button>
      ${S.profiles.map((p) => `
        <button class="profile-card ${!required && p.id === S.profileId ? 'current' : ''}" data-action="pick-profile" data-id="${esc(p.id)}">
          <span class="profile-art">${p.legacy
            ? '<span class="profile-logo" role="img" aria-label="Antalya Arıtma logosu"></span>'
            : `<span class="avatar profile-initials" style="--h:${hue(p.name)}">${esc(initials(p.name))}</span>`}</span>
          <span class="profile-name">${esc(p.name)}</span>
        </button>`).join('')}
    </div>
    ${required ? '' : '<button class="btn btn-secondary" data-action="close-profiles">Vazgeç</button>'}`;
}

function closeProfiles() {
  $('#profiles')?.remove();
}

async function pickProfile(id) {
  // Seçilen zaten açıksa yalnızca ekran kapanır; değilse ana süreç arayüzü yeniden yükler.
  if (!(await api.selectProfile(id))) closeProfiles();
}

function openProfileForm() {
  const wrap = openSheet({
    title: 'Profil ekle',
    body: `<div class="fields">${field('Profil adı', 'profileName', '', { span: true, placeholder: 'Örn. İşletme adı', attrs: 'maxlength="40"' })}</div>`,
    foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">Ekle</button>`,
  });
  const input = wrap.querySelector('[name=profileName]');
  let busy = false;
  const save = async () => {
    if (busy) return;
    if (!input.value.trim()) { input.closest('.field').classList.add('error'); input.focus(); return; }
    busy = true;
    try {
      const id = await api.createProfile(input.value);
      closeSheet(wrap);
      await pickProfile(id);
    } catch (e) {
      busy = false;
      toast(String(e.message || e).replace(/^.*Error: /, ''));
    }
  };
  wrap.querySelector('[data-role=save]').addEventListener('click', save);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  setTimeout(() => input.focus(), 80);
}

// ---------- Tıklama yönetimi ----------
const actions = {
  profiles: () => showProfiles(),
  'pick-profile': (el) => pickProfile(el.dataset.id),
  'add-profile': () => openProfileForm(),
  'close-profiles': () => closeProfiles(),
  nav: (el) => {
    if (el.dataset.filter !== undefined) S.filter = el.dataset.filter || 'all';
    go(el.dataset.view);
  },
  'toggle-day': (el) => {
    const open = el.classList.contains('open');
    document.querySelectorAll('.wday.open').forEach((x) => x.classList.remove('open'));
    if (!open) el.classList.add('open');
  },
  'new-customer': () => openCustomerForm(),
  'select-customer': (el) => { S.selectedId = el.dataset.id; render(); $('[data-scroll=detail]').scrollTop = 0; },
  'open-customer': (el) => {
    S.selectedId = el.dataset.id;
    S.filter = 'all';
    S.search = '';
    $('#search').value = '';
    go('customers');
  },
  'edit-customer': (el) => openCustomerForm(findC(el.dataset.id)),
  'delete-customer': async (el) => {
    const c = findC(el.dataset.id);
    if (!c) return;
    const ok = await confirmDialog({ title: `${c.name} silinsin mi?`, message: 'Müşterinin tüm bilgileri, hatırlatmaları ve servis geçmişi silinecek.', ok: 'Sil', danger: true });
    if (!ok) return;
    withUndo(() => { S.customers = S.customers.filter((x) => x.id !== c.id); }, `${c.name} silindi`);
  },
  'complete-reminder': (el) => completeReminder(el.dataset.cid, el.dataset.rid),
  'snooze-reminder': (el) => snoozeReminder(el.dataset.cid, el.dataset.rid),
  'add-reminder': (el) => openReminderSheet(el.dataset.cid),
  'edit-reminder': (el) => openReminderSheet(el.dataset.cid, el.dataset.rid),
  'add-log': (el) => openLogSheet(el.dataset.id),
  'delete-log': (el) => {
    const c = findC(el.dataset.cid);
    if (!c) return;
    withUndo(() => { c.history = c.history.filter((h) => h.id !== el.dataset.hid); }, 'Kayıt silindi');
  },
  call: (el) => { const c = findC(el.dataset.id); if (c?.phone) api.openExternal(`tel:${digits(c.phone)}`); },
  whatsapp: (el) => {
    const c = findC(el.dataset.id);
    if (!c?.phone) return;
    const r = el.dataset.rid && c.reminders.find((x) => x.id === el.dataset.rid);
    const first = c.name.split(' ')[0];
    const text = r ? `?text=${encodeURIComponent(`Merhaba ${first}, arıtma cihazınızın ${trLower(r.title)} zamanı geldi. Size uygun bir gün ayarlayalım mı?`)}` : '';
    api.openExternal(`https://wa.me/${waNumber(c.phone)}${text}`);
  },
  mail: (el) => { const c = findC(el.dataset.id); if (c?.email) api.openExternal(`mailto:${c.email}`); },
  map: (el) => {
    const c = findC(el.dataset.id);
    if (!c) return;
    const q = [c.address, c.district, c.city].filter(Boolean).join(', ');
    if (q) api.openExternal(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`);
  },
  copy: (el) => { navigator.clipboard.writeText(el.dataset.text); toast('Kopyalandı'); },
  filter: (el) => { S.filter = el.dataset.value; render(); },
  'new-note': () => api.newNote(),
  'set-theme': (el) => setSetting('theme', el.dataset.value),
  'set-setting': (el) => setSetting(el.dataset.key, Number(el.dataset.value)),
  'toggle-setting': (el) => setSetting(el.dataset.key, !S.settings[el.dataset.key]),
  'reset-settings': () => resetSettings(),
  'test-notify': () => { api.testNotification(); toast('Test bildirimi gönderildi'); },
  'check-now': async () => {
    const n = await api.checkNow();
    toast(n ? `${n} hatırlatma için bildirim gönderildi` : 'Şu an bildirilecek hatırlatma yok');
  },
  export: async () => { if (await api.exportData()) toast('Yedek kaydedildi'); },
  import: async () => {
    const ok = await confirmDialog({ title: 'Yedekten geri yüklensin mi?', message: 'Şu anki kayıtların yerine seçtiğin yedek dosyasındakiler gelecek. Mevcut veriler önce otomatik yedeklenir.', ok: 'Dosya seç' });
    if (!ok) return;
    try {
      const res = await api.importData();
      if (!res) return;
      S.customers = res.customers;
      S.settings = { ...DEFAULT_SETTINGS, ...res.settings };
      applyTheme(true);
      render();
      toast(`${S.customers.length} müşteri geri yüklendi`);
    } catch (e) {
      toast(String(e.message || e).replace(/^.*Error: /, ''));
    }
  },
  'import-file': () => startPdfImport(),
  'imp-toggle': (el) => {
    const wrap = el.closest('.sheet-backdrop');
    const p = wrap._imp.plan[Number(el.dataset.i)];
    p.on = !p.on;
    const list = wrap.querySelector('.imp-list');
    const top = list.scrollTop;
    renderImportSheet(wrap);
    wrap.querySelector('.imp-list').scrollTop = top;
  },
  'imp-remind': (el) => {
    const wrap = el.closest('.sheet-backdrop');
    wrap._imp.remind = !wrap._imp.remind;
    el.classList.toggle('on', wrap._imp.remind);
  },
  'confirm-import-pdf': (el) => applyPdfImport(el.closest('.sheet-backdrop')),
  'open-folder': () => api.openDataFolder(),
  'check-update': () => promptUpdate(),
  'close-sheet': (el) => closeSheet(el.closest('.sheet-backdrop')),
  'save-customer': () => saveCustomer(),
  'form-pay': (el) => {
    S.form.payment = el.dataset.value;
    el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
  },
  'form-preset': (el) => {
    const p = PRESETS.find((x) => x.key === el.dataset.key);
    const f = S.form;
    if (f.reminders.some((r) => r.preset === p.key)) f.reminders = f.reminders.filter((r) => r.preset !== p.key);
    else f.reminders.push(newFormReminder(p, formBase()));
    renderFormReminders();
  },
  'form-add-rem': () => {
    const r = newFormReminder(null, formBase());
    r.months = 0;
    r.nextDate = addMonths(todayISO(), 1);
    S.form.reminders.push(r);
    renderFormReminders();
    S.form.wrap.querySelector(`[data-frem="${r.id}"] [data-rf=title]`).focus();
  },
  'form-remove-rem': (el) => {
    S.form.reminders = S.form.reminders.filter((r) => r.id !== el.dataset.rid);
    renderFormReminders();
  },
};

document.addEventListener('click', (e) => {
  if (!e.target.closest('.wday')) document.querySelectorAll('.wday.open').forEach((x) => x.classList.remove('open'));
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  e.preventDefault();
  actions[el.dataset.action]?.(el, e);
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'cform') saveCustomer();
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'search') {
    S.search = t.value;
    if (S.view !== 'customers') { S.filter = 'all'; go('customers', false); } else render();
    return;
  }
  t.closest('.field.error')?.classList.remove('error');
  const f = S.form;
  if (!f || !f.wrap.contains(t)) return;

  const row = t.closest('[data-frem]');
  if (row) {
    const r = f.reminders.find((x) => x.id === row.dataset.frem);
    if (!r) return;
    const key = t.dataset.rf;
    if (key === 'title') r.title = t.value;
    if (key === 'nextDate') { r.nextDate = t.value; r.manual = true; }
    if (key === 'months') {
      r.months = Number(t.value);
      if (r.months > 0) {
        r.nextDate = r.lastDone ? addMonths(r.lastDone, r.months) : nextCycle(formBase(), r.months);
        row.querySelector('[data-rf=nextDate]').value = r.nextDate;
      }
    }
    return;
  }
  if (t.name === 'installDate' && t.value) {
    f.reminders.forEach((r) => { if (!r.manual && !r.lastDone && r.months > 0) r.nextDate = nextCycle(t.value, r.months); });
    renderFormReminders();
  }
});

document.addEventListener('keydown', (e) => {
  const sheetOpen = !!$('#sheet-root').lastElementChild;
  const picker = $('#profiles');
  if (picker) {
    if (e.key === 'Escape') {
      if (sheetOpen) closeSheet();
      else if (!picker.dataset.required) closeProfiles();
    }
    return;
  }
  if (e.key === 'Escape') {
    if (sheetOpen) closeSheet();
    else if (document.activeElement.id === 'search') {
      S.search = '';
      e.target.value = '';
      e.target.blur();
      render();
    }
    return;
  }
  if (!e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === 'n' && !sheetOpen) { e.preventDefault(); openCustomerForm(); }
  if (k === 'f' && !sheetOpen) { e.preventDefault(); $('#search').focus(); $('#search').select(); }
  if (k === 's' && S.form) { e.preventDefault(); saveCustomer(); }
});

window.addEventListener('focus', () => {
  if (S.renderedDay && S.renderedDay !== todayISO()) render();
});

api.onNavigate((view, id) => {
  closeSheet();
  if (view === 'customer') {
    S.selectedId = id;
    S.filter = 'all';
    S.search = '';
    $('#search').value = '';
    go('customers');
  } else {
    go(view);
  }
});

// ---------- Güncelleme ----------
// silent=true: sadece yeni sürüm varsa haber verir (açılıştaki kontrol için).
async function promptUpdate(silent = false) {
  const u = await api.checkUpdate();
  if (u.status === 'error') { if (!silent) toast(u.message); return; }
  if (u.status === 'none') { if (!silent) toast(`En güncel sürümü kullanıyorsun (${u.current})`); return; }

  if (silent) {
    toast(`Yeni sürüm hazır: ${u.latest}`, { label: 'Güncelle', run: () => promptUpdate() });
    return;
  }
  const ok = await confirmDialog({
    title: `Yeni sürüm hazır: ${u.latest}`,
    message: `Şu an ${u.current} sürümünü kullanıyorsun. Güncelleme birkaç saniye sürer; uygulama kapanıp kendiliğinden yeniden açılır. Müşteri kayıtların korunur.`,
    ok: 'Şimdi güncelle',
  });
  if (!ok) return;
  toast('Güncelleme indiriliyor, bitince uygulama kendiliğinden yeniden açılacak…');
  const r = await api.installUpdate();
  if (r.message) toast(r.message);
}

api.onUpdatePrompt(() => { closeSheet(); promptUpdate(); });

// ---------- Başlangıç ----------
async function init() {
  const res = await api.init();
  S.customers = res.data.customers || [];
  S.settings = { ...DEFAULT_SETTINGS, ...res.data.settings };
  if (S.settings.theme !== 'light' && S.settings.theme !== 'dark') {
    S.settings.theme = 'light';
    persist();
  }
  S.user = res.user;
  S.version = res.version;
  S.profiles = res.profiles;
  S.profileId = res.profileId;
  applyTheme(false);

  const all = allReminders();
  const overdue = all.filter((x) => x.d < 0).length;
  const soon = all.filter((x) => x.d >= 0 && x.d <= notifyDays()).length;
  const today = all.filter((x) => x.d === 0).length;
  let sub;
  if (res.needsProfile) sub = 'Önce bir profil seçelim.';
  else if (!S.customers.length) sub = 'Hadi ilk müşterini ekleyelim.';
  else if (today) sub = `Bugün ${today} hatırlatman var.`;
  else if (overdue) sub = `${overdue} gecikmiş hatırlatma seni bekliyor.`;
  else if (soon) sub = `Yakında ${soon} hatırlatman var.`;
  else sub = 'Bugün her şey yolunda görünüyor.';

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 12 ? 'Günaydın'
    : hour >= 12 && hour < 17 ? 'Tünaydın'
    : hour >= 17 && hour < 22 ? 'İyi akşamlar'
    : 'İyi geceler';
  $('#splash-hello').textContent = `${greeting}, hoş geldin,`;
  $('#splash-name').textContent = S.user;
  $('#splash-sub').textContent = sub;
  render(true);

  const splash = $('#splash');
  if (res.skipSplash) {
    splash.remove();
    $('#app').classList.add('ready');
    toast(`${profileName()} profili açıldı`);
    return;
  }
  const finish = () => {
    if (splash.classList.contains('hide')) return;
    if (res.needsProfile) showProfiles(true);
    splash.classList.add('hide');
    $('#app').classList.add('ready');
    setTimeout(() => splash.remove(), 900);
  };
  splash.addEventListener('click', finish);
  setTimeout(finish, 2600);
  setTimeout(() => promptUpdate(true), 3500);
}

init();
