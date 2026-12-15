'use strict';

// `api` preload.js tarafından global olarak tanımlanır (window.api).

const DEFAULT_SETTINGS = { theme: 'light', notifyDaysBefore: 7, serviceMonths: 6, startAtLogin: false, closeToTray: true };

const S = {
  customers: [],
  offers: [],
  offerFilter: 'all',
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
const moneyInput = (n) => (n ? String(n).replace('.', ',') : '');
const fmtMoney = (n) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);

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

// ---------- Bekleyen ödemeler ----------
// Müşteri başına tek bakiye: balance = kalan tutar (yoksa satış fiyatının tamamı), payDate = beklenen tarih, payNote = kısa not.
const isOwing = (c) => c.payment === 'pending' || c.payment === 'installment';
const owedOf = (c) => c.balance ?? (parsePrice(c.price) || null);
function pendingPayments() {
  return S.customers.filter(isOwing)
    .map((c) => ({ c, amount: owedOf(c), d: c.payDate ? daysUntil(c.payDate) : null }))
    .sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity) || a.c.name.localeCompare(b.c.name, 'tr'));
}
const sumOwed = (list) => list.reduce((n, x) => n + (x.amount || 0), 0);
function setOwed(c, left, payDate) {
  if (left > 0) {
    c.balance = round2(left);
    c.payDate = payDate || '';
  } else {
    c.payment = 'paid';
    delete c.balance;
    delete c.payDate;
    delete c.payNote;
  }
  c.updatedAt = new Date().toISOString();
}

// ---------- Kontrol durumu ----------
// Dosyadan gelen müşteri, biri bilgilerine bakana (düzenleme, servis kaydı, tamamlama) kadar "kontrol edilmedi" sayılır.
const isUnverified = (c) => !!c.imported && !c.verified;
const markVerified = (c) => { if (c && !c.verified) c.verified = todayISO(); };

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
  invoice: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h3M8 17h3M14.5 12.5v5M16.5 13.5h-2.5a1 1 0 0 0 0 2h1a1 1 0 0 1 0 2H13"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/><path d="M16.5 14h.01"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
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
    await api.save({ profileId: S.profileId, customers: S.customers, offers: S.offers, settings: S.settings });
  } catch (e) {
    toast('Kaydedilemedi: ' + e.message);
  }
}

function withUndo(mutate, message) {
  const snapshot = clone({ customers: S.customers, offers: S.offers });
  mutate();
  persist();
  render();
  toast(typeof message === 'function' ? message() : message, {
    label: 'Geri al',
    run: () => { S.customers = snapshot.customers; S.offers = snapshot.offers; persist(); render(); },
  });
}

// ---------- Görünümler ----------
const VIEWS = {
  dashboard: { title: 'Genel Bakış', icon: 'grid' },
  customers: { title: 'Müşteriler', icon: 'users' },
  offers: { title: 'Teklifler', icon: 'invoice' },
  reminders: { title: 'Hatırlatmalar', icon: 'bell' },
  payments: { title: 'Bekleyen Ödemeler', icon: 'wallet' },
  settings: { title: 'Ayarlar', icon: 'sliders' },
};

function renderNav() {
  const due = dueReminders().length;
  const pays = pendingPayments();
  const payDue = pays.filter((x) => x.d !== null && x.d <= 0).length;
  $('#nav').innerHTML = '<div class="nav-label">Menü</div>' + Object.entries(VIEWS).map(([k, v]) => `
    <button class="nav-item ${S.view === k ? 'active' : ''}" data-action="nav" data-view="${k}">
      ${icon(v.icon, 17)}<span>${v.title}</span>
      ${k === 'reminders' && due ? `<span class="badge">${due}</span>` : ''}
      ${k === 'payments' && pays.length ? (payDue ? `<span class="badge">${payDue}</span>` : `<span class="count">${pays.length}</span>`) : ''}
      ${k === 'customers' && S.customers.length ? `<span class="count">${S.customers.length}</span>` : ''}
      ${k === 'offers' && openOfferCount() ? `<span class="count">${openOfferCount()}</span>` : ''}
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

  const views = { dashboard: viewDashboard, customers: viewCustomers, offers: viewOffers, reminders: viewReminders, payments: viewPayments, settings: viewSettings };
  const { html, sub = '', actions = '' } = views[S.view]();

  $('#title').textContent = VIEWS[S.view].title;
  $('#search').placeholder = S.view === 'offers' ? 'Teklif ara' : 'Müşteri ara';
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
  // Teklif araması ile müşteri araması birbirine karışmasın
  if ((view === 'offers') !== (S.view === 'offers') && S.search) { S.search = ''; $('#search').value = ''; }
  S.view = view;
  render(animate);
}

const newCustomerBtn = `<button class="btn btn-primary" data-action="new-customer" title="Yeni müşteri (Ctrl+N)">${icon('plus', 15, 2.2)}Yeni Müşteri</button>`;
const serviceBtn = `<button class="btn btn-secondary" data-action="new-service" title="Servis kaydı ekle (Ctrl+K)">${icon('wrench', 15)}Servis Kaydı</button>`;
const mainActions = serviceBtn + newCustomerBtn;

// Hatırlatma satırı (Genel Bakış ve Hatırlatmalar ekranı)
const doneBtn = (c, r, done) => done
  ? `<button class="btn btn-sm btn-done is-done" title="Geri al" data-action="complete-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('check', 14, 2.4)}Yapıldı</button>`
  : `<button class="btn btn-sm btn-done" title="Yapıldı olarak işaretle" data-action="complete-reminder" data-cid="${c.id}" data-rid="${r.id}"><span class="ic-off">${icon('circle', 14, 2)}</span><span class="ic-on">${icon('check', 14, 2.4)}</span>Tamamla</button>`;

// Takibi kapat: notunda "başka firmaya yaptırıyor / istemiyor" yazanlarda turuncu yanar.
const stopBtn = (c, r) => {
  const h = offHint(c);
  return `<button class="icon-btn sm stop${h ? ' hint' : ''}" title="${h ? esc('Takibi kapat · Not: ' + noteOf(h)) : 'Takibi kapat (başka yere yaptırıyor, istemiyor…)'}" data-action="stop-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('power', 15)}</button>`;
};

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
        <button class="icon-btn sm" title="Servis kaydı gir" data-action="add-log" data-id="${c.id}">${icon('wrench', 15)}</button>
        <button class="icon-btn sm" title="Ertele" data-action="snooze-reminder" data-cid="${c.id}" data-rid="${r.id}">${icon('alarm', 16)}</button>
        ${stopBtn(c, r)}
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

function verifyCard() {
  const imported = S.customers.filter((c) => c.imported);
  const left = imported.filter(isUnverified).length;
  if (!left) return '';
  const done = imported.length - left;
  const pct = Math.round((done / imported.length) * 100);
  return `
    <button class="card verify-card" data-action="nav" data-view="customers" data-filter="unverified">
      <div class="stat-icon c-purple">${icon('check', 18, 2.2)}</div>
      <div class="grow">
        <div class="vc-title">Dosyadan gelen <b>${imported.length}</b> müşteriden <b>${done}</b> tanesi kontrol edildi</div>
        <div class="bar"><i class="s-ok" style="width:${Math.max(pct, 2)}%"></i></div>
        <div class="vc-sub">Servis kaydı girdikçe ya da bilgilerini düzenledikçe kendiliğinden onaylanırlar.</div>
      </div>
      <span class="vc-go">${left} kaldı${icon('chevron', 14)}</span>
    </button>`;
}

function paymentsCard() {
  const list = pendingPayments();
  if (!list.length) return '';
  const late = list.filter((x) => x.d !== null && x.d < 0).length;
  const today = list.filter((x) => x.d === 0).length;
  const sum = sumOwed(list);
  const sub = [late && `${late} ödeme gecikti`, today && `${today} ödeme bugün bekleniyor`].filter(Boolean).join(' · ') || 'Geciken ödeme yok.';
  return `
    <button class="card verify-card" data-action="nav" data-view="payments">
      <div class="stat-icon ${late ? 'c-red' : 'c-orange'}">${icon('wallet', 18)}</div>
      <div class="grow">
        <div class="vc-title"><b>${list.length}</b> müşteriden ${sum ? `<b>${fmtMoney(sum)}</b> ` : ''}ödeme bekleniyor</div>
        <div class="vc-sub">${sub}</div>
      </div>
      <span class="vc-go">Ödemeler${icon('chevron', 14)}</span>
    </button>`;
}

function viewDashboard() {
  const all = allReminders();
  const overdue = all.filter((x) => x.d < 0).length;
  const soon = all.filter((x) => x.d >= 0 && x.d <= notifyDays()).length;
  const month = todayISO().slice(0, 7);
  // İçe aktarılan müşteriler yalnızca montaj tarihleriyle sayılır, eklenme günüyle değil.
  const monthNew = S.customers.filter((c) => (c.installDate || (c.imported ? '' : c.createdAt) || '').slice(0, 7) === month).length;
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
      ${paymentsCard()}
      ${verifyCard()}
      <div class="dash-grid">
        <div class="card">
          <div class="card-head">
            <h3>Yaklaşan hatırlatmalar</h3>
            <button class="btn btn-ghost btn-sm" data-action="nav" data-view="reminders">Tümünü gör</button>
          </div>
          ${offBanner()}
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

  return { html, sub: 'Bugün neler var bir bakalım', actions: mainActions };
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
  if (S.filter === 'unverified') list = list.filter(isUnverified);
  else if (S.filter !== 'all') {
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

  const counts = { all: 0, soon: 0, overdue: 0, unverified: 0 };
  for (const c of S.customers) {
    counts.all += 1;
    if (isUnverified(c)) counts.unverified += 1;
    const n = nextReminder(c);
    if (n && n.d < 0) counts.overdue += 1;
    else if (n && n.d <= notifyDays()) counts.soon += 1;
  }
  const seg = (k, label) => `<button class="${S.filter === k ? 'on' : ''}" data-action="filter" data-value="${k}">${label}${counts[k] && k !== 'all' ? ` <span class="n">${counts[k]}</span>` : ''}</button>`;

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
          <div class="c-name">${esc(c.name)}${isUnverified(c) ? '<span class="unv-tag" title="Dosyadan geldi, henüz kontrol edilmedi"></span>' : ''}</div>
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
        <div class="list-head"><div class="seg">${seg('all', 'Tümü')}${seg('soon', 'Yaklaşan')}${seg('overdue', 'Geciken')}${counts.unverified || S.filter === 'unverified' ? seg('unverified', 'Kontrol') : ''}</div></div>
        <div class="list-scroll" data-scroll="list">${items}${listEmpty}</div>
      </div>
      <div class="detail-pane" data-scroll="detail">
        ${sel ? customerDetail(sel) : `<div class="detail-empty">${S.customers.length
          ? emptyState('users', 'Bir müşteri seç', 'Soldaki listeden bir müşteri seçerek detaylarını görebilirsin.')
          : emptyState('drop', 'İlk müşterini ekle', 'Adres, telefon, cihaz ve bakım tarihlerini kaydet. Zamanı gelince sana haber veririm.', newCustomerBtn)}</div>`}
      </div>
    </div>`;

  const sub = S.search ? `${list.length} sonuç` : `${S.customers.length} kayıtlı müşteri`;
  return { html, sub, actions: mainActions };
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
  const offHtml = c.serviceOff ? `
      <div class="rcard off">
        <div class="rcard-icon">${icon('power', 17)}</div>
        <div>
          <div class="t">Bakım takibi kapalı</div>
          <div class="s">${esc([c.serviceOff.reason, fmtDate(c.serviceOff.date)].filter(Boolean).join(' · '))}</div>
        </div>
        <span></span>
        <div class="acts"><button class="btn btn-sm btn-secondary" data-action="resume-tracking" data-cid="${c.id}">Yeniden aç</button></div>
      </div>` : '';
  const remHtml = offHtml + (reminders.length ? reminders.map((r) => {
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
  }).join('') : offHtml ? '' : `<div class="empty" style="padding:22px 10px"><p>Bu müşteri için hatırlatma yok.</p></div>`);

  const history = [...(c.history || [])].sort((a, b) => b.date.localeCompare(a.date));
  const kindStyle = { install: ['c-green', 'box'], service: ['c-accent', 'check'], info: ['c-purple', 'note'] };
  const histHtml = history.length ? `<div class="timeline">${history.map((h) => {
    const [cls, ic] = kindStyle[h.kind] || kindStyle.info;
    return `
      <div class="tl-item">
        <div class="tl-dot ${cls}">${icon(ic, 12, 2.2)}</div>
        <div class="txt selectable">${esc(h.text)}${h.amount ? ` <span class="tl-amt">${fmtMoney(h.amount)}</span>` : ''}</div>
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
          <button class="btn btn-secondary" data-action="new-offer" data-cid="${c.id}" title="Bu müşteri için fiyat teklifi hazırla">${icon('invoice', 14)}Teklif ver</button>
          <button class="btn btn-secondary" data-action="edit-customer" data-id="${c.id}">${icon('edit', 14)}Düzenle</button>
          <button class="icon-btn danger" title="Müşteriyi sil" data-action="delete-customer" data-id="${c.id}">${icon('trash', 17)}</button>
        </div>
      </div>

      ${isUnverified(c) ? `
      <div class="verify-bar">
        ${icon('alert', 15)}
        <span><b>Kontrol edilmedi.</b> Bu müşteri dosyadan geldi; bilgilerini bir gözden geçir. Servis kaydı girince ya da düzenleyince kendiliğinden onaylanır.</span>
        <button class="btn btn-sm btn-secondary" data-action="verify-customer" data-id="${c.id}">${icon('check', 14, 2.4)}Kontrol ettim</button>
      </div>` : ''}
      <div class="quick">
        <button class="qa" data-action="call" data-id="${c.id}" ${c.phone ? '' : 'disabled'}>${icon('phone', 20)}Ara</button>
        <button class="qa wa" data-action="whatsapp" data-id="${c.id}" ${c.phone ? '' : 'disabled'}>${icon('message', 20)}WhatsApp</button>
        <button class="qa" data-action="mail" data-id="${c.id}" ${c.email ? '' : 'disabled'}>${icon('mail', 20)}E-posta</button>
        <button class="qa" data-action="map" data-id="${c.id}" ${fullAddress || c.location ? '' : 'disabled'}>${icon('pin', 20)}Harita</button>
        <button class="qa" data-action="add-log" data-id="${c.id}">${icon('wrench', 20)}Servis kaydı</button>
      </div>

      <div class="d-grid">
        <div>
          <div class="section-title"><h4>İletişim</h4>${c.phone ? `<button class="btn btn-ghost btn-sm" data-action="copy" data-text="${esc(c.phone)}">${icon('copy', 13)}Numarayı kopyala</button>` : ''}${c.location ? `<button class="btn btn-ghost btn-sm" data-action="copy" data-text="${esc(c.location)}">${icon('copy', 13)}Konumu kopyala</button>` : ''}</div>
          <div class="group">
            ${infoRow('Telefon', c.phone ? esc(fmtPhone(c.phone)) : dash, !c.phone)}
            ${infoRow('E-posta', c.email ? esc(c.email) : dash, !c.email)}
            ${infoRow('İl / İlçe', loc ? esc(loc) : dash, !loc)}
            ${infoRow('Adres', c.address ? esc(c.address) : dash, !c.address)}
            ${infoRow('Konum', c.location ? `<span class="selectable">${esc(c.location)}</span>` : dash, !c.location)}
          </div>
        </div>
        <div>
          <div class="section-title"><h4>Cihaz ve satış</h4>${isOwing(c)
            ? `<button class="icon-btn sm" style="margin-left:auto" title="Kalan ödemeyi düzenle" data-action="edit-payment" data-id="${c.id}">${icon('edit', 14)}</button><button class="btn btn-ghost btn-sm" data-action="collect-payment" data-id="${c.id}">${icon('check', 13, 2.2)}Ödeme al</button>`
            : `<button class="btn btn-ghost btn-sm" data-action="edit-payment" data-id="${c.id}">${icon('plus', 14, 2.2)}Bekleyen ödeme</button>`}</div>
          <div class="group">
            ${infoRow('Ürün / Model', c.product ? esc(c.product) : dash, !c.product)}
            ${infoRow('Seri no', c.serial ? esc(c.serial) : dash, !c.serial)}
            ${infoRow('Kurulum', c.installDate ? fmtDate(c.installDate) : dash, !c.installDate)}
            ${infoRow('Garanti bitişi', warranty || dash, !warranty)}
            ${infoRow('Fiyat', price != null ? fmtMoney(price) + (pay ? `<span class="pill ${pay[1]}">${pay[0]}</span>` : '') : (pay ? `<span class="pill ${pay[1]}" style="margin:0">${pay[0]}</span>` : dash), price == null && !pay)}
            ${isOwing(c) ? infoRow('Kalan ödeme', `${owedOf(c) ? fmtMoney(owedOf(c)) : 'Tutar girilmedi'}${c.payDate ? `<span class="pill ${payStatus(daysUntil(c.payDate))}" title="${fmtDate(c.payDate)}">${relLabel(daysUntil(c.payDate))}</span>` : ''}`) : ''}
            ${isOwing(c) && c.payNote ? infoRow('Ödeme notu', esc(c.payNote)) : ''}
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

      ${customerOffersSection(c)}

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
  const html = all.length ? `<div class="stagger">${offBanner()}${groups.map(([title, st, test]) => {
    const items = all.filter((x) => test(x.d));
    if (!items.length) return '';
    return `
      <div class="rgroup">
        <div class="rgroup-title"><span class="dot ${st}"></span>${title}<span class="n">${items.length}</span></div>
        <div class="card"><div class="rem-list" style="padding:0">${items.map((x) => remRow(x, i++)).join('')}</div></div>
      </div>`;
  }).join('')}</div>`
    : `<div class="card">${emptyState('bell', 'Hatırlatma yok', 'Müşteri eklerken ya da servis kaydı girerken sonraki bakım için hatırlatma kurabilirsin.', newCustomerBtn)}</div>`;

  const due = dueReminders().length;
  return {
    html,
    sub: due ? `${due} hatırlatma ilgilenmeni bekliyor` : `${all.length} planlı hatırlatma`,
    actions: `<button class="btn btn-ghost" data-action="check-now">${icon('bell', 15)}Bildirim gönder</button>${mainActions}`,
  };
}

// ---------- Bekleyen ödemeler ekranı ----------
const payStatus = (d) => (d === null ? 's-neutral' : d < 0 ? 's-overdue' : d <= 7 ? 's-soon' : 's-ok');

function payRow({ c, amount, d }, i = 0) {
  const st = payStatus(d);
  const sub = [c.payDate && fmtDate(c.payDate), c.payment === 'installment' && 'Taksitli', c.payNote || c.product, c.phone && fmtPhone(c.phone)].filter(Boolean).join(' · ');
  return `
    <div class="rem-row pay-row" style="--i:${Math.min(i, 14)}">
      <div class="rem-main" data-action="open-customer" data-id="${c.id}">
        <span class="dot ${st}"></span>
        ${avatar(c, 'xs')}
        <div class="rem-text">
          <div class="rem-title">${esc(c.name)}</div>
          <div class="rem-sub">${esc(sub || 'Detay yok')}</div>
        </div>
      </div>
      <span class="pay-amt ${amount ? '' : 'none'}">${amount ? fmtMoney(amount) : 'Tutar yok'}</span>
      <span class="pill ${st}">${d === null ? 'Tarih yok' : relLabel(d)}</span>
      <div class="rem-actions">
        ${c.phone ? `<button class="icon-btn sm wa" title="WhatsApp'tan ödeme hatırlat" data-action="whatsapp-payment" data-id="${c.id}">${icon('message', 16)}</button>
        <button class="icon-btn sm call" title="Ara" data-action="call" data-id="${c.id}">${icon('phone', 15)}</button>` : ''}
        <button class="icon-btn sm" title="Tutarı veya tarihi değiştir" data-action="edit-payment" data-id="${c.id}">${icon('edit', 15)}</button>
        <button class="btn btn-sm btn-done" data-action="collect-payment" data-id="${c.id}"><span class="ic-off">${icon('circle', 14, 2)}</span><span class="ic-on">${icon('check', 14, 2.4)}</span>Ödeme al</button>
      </div>
    </div>`;
}

function viewPayments() {
  const all = pendingPayments();
  const addBtn = `<button class="btn btn-primary" data-action="add-payment">${icon('plus', 15, 2.2)}Bekleyen Ödeme</button>`;
  if (!all.length) {
    return {
      html: `<div class="card">${emptyState('wallet', 'Bekleyen ödeme yok', 'Parasını sonra alacağın bir iş olursa buraya ekle, günü gelince sana haber vereyim.', addBtn)}</div>`,
      sub: 'Tüm ödemeler alınmış görünüyor',
      actions: addBtn,
    };
  }
  const groups = [
    ['Gecikmiş', 's-overdue', (d) => d !== null && d < 0],
    ['Bugün', 's-soon', (d) => d === 0],
    ['Önümüzdeki 7 gün', 's-soon', (d) => d >= 1 && d <= 7],
    ['Daha sonra', 's-ok', (d) => d > 7],
    ['Tarihi belli olmayanlar', 's-neutral', (d) => d === null],
  ];
  const late = all.filter((x) => x.d !== null && x.d < 0);
  const week = all.filter((x) => x.d !== null && x.d >= 0 && x.d <= 7);
  const stat = (ic, cls, list, label) => `
    <div class="card stat">
      <div class="stat-icon ${cls}">${icon(ic, 18)}</div>
      <div><div class="stat-value sm">${fmtMoney(sumOwed(list))}</div><div class="stat-label">${label} · ${list.length} müşteri</div></div>
    </div>`;
  let i = 0;
  const html = `
    <div class="stagger">
      <div class="stats pay-stats">
        ${stat('wallet', 'c-accent', all, 'Toplam bekleyen')}
        ${stat('alert', 'c-red', late, 'Geciken')}
        ${stat('clock', 'c-orange', week, 'Bugün ve önümüzdeki 7 gün')}
      </div>
      ${groups.map(([title, st, test]) => {
        const items = all.filter((x) => test(x.d));
        if (!items.length) return '';
        return `
          <div class="rgroup">
            <div class="rgroup-title"><span class="dot ${st}"></span>${title}<span class="n">${items.length}</span></div>
            <div class="card"><div class="rem-list" style="padding:0">${items.map((x) => payRow(x, i++)).join('')}</div></div>
          </div>`;
      }).join('')}
    </div>`;
  return { html, sub: `${all.length} müşteriden ödeme bekleniyor`, actions: addBtn };
}

// cid boşsa önce müşteri seçilir. Zaten borcu olan müşteride mevcut kayıt düzenlenir.
function openPaymentSheet(cid = null) {
  let c = findC(cid) || null;
  const wrap = openSheet({
    title: 'Bekleyen ödeme',
    body: '',
    foot: `<button class="btn btn-text-danger" data-role="remove" hidden>${icon('trash', 14)}Borcu kaldır</button><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const q = (sel) => wrap.querySelector(sel);
  const body = q('.sheet-body');
  const btnRemove = q('[data-role=remove]');
  const btnSave = q('[data-role=save]');

  const drawPicker = () => {
    btnRemove.style.display = 'none';
    btnSave.disabled = true;
    body.innerHTML = `
      <div class="svc">
        <div class="svc-h">Kimden ödeme bekliyorsun?</div>
        <input class="input" data-role="q" placeholder="Ad, telefon veya ilçe yaz" autocomplete="off" spellcheck="false">
        <div class="svc-results" data-role="results"></div>
      </div>`;
    const input = q('[data-role=q]');
    const draw = () => {
      const t = trLower(input.value.trim());
      const td = digits(t);
      const list = (t
        ? S.customers.filter((x) => trLower([x.name, x.district, x.city, x.address].join(' ')).includes(t) || (td.length >= 3 && digits(x.phone).includes(td)))
        : [...S.customers].sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))).slice(0, 6);
      q('[data-role=results]').innerHTML = list.map((x) => `
        <button type="button" class="svc-res" data-id="${x.id}">
          ${avatar(x, 'xs')}
          <span class="grow"><span class="t">${esc(x.name)}</span><span class="s">${esc([fmtPhone(x.phone), x.district || x.city, isOwing(x) && 'bekleyen ödemesi var'].filter(Boolean).join(' · ') || '—')}</span></span>
        </button>`).join('') || '<div class="list-empty" style="padding:18px">Müşteri bulunamadı. Önce müşteri olarak ekle.</div>';
      wrap.querySelectorAll('.svc-res').forEach((b) => b.addEventListener('click', () => { c = findC(b.dataset.id); drawForm(); }));
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') q('.svc-res')?.click(); });
    draw();
    setTimeout(() => input.focus(), 80);
  };

  const drawForm = () => {
    const owing = isOwing(c);
    btnRemove.hidden = false;
    btnRemove.style.display = owing ? '' : 'none';
    btnSave.disabled = false;
    const days = [['Bugün', 0], ['1 hafta', 7], ['2 hafta', 14], ['1 ay', 30]];
    body.innerHTML = `
      <div class="svc">
        <div class="svc-cust svc-sec">${avatar(c)}<div class="grow"><div class="t">${esc(c.name)}</div><div class="s">${esc([fmtPhone(c.phone), owing && 'Bekleyen ödemesi var, aşağıdan güncelleyebilirsin'].filter(Boolean).join(' · ') || '—')}</div></div></div>
        <div class="fields">
          <div class="field" data-field="amount"><label>${owing ? 'Toplam kalan tutar' : 'Beklenen tutar'} <em>*</em></label><div class="input-prefix"><span>₺</span><input class="input" name="amount" inputmode="decimal" placeholder="0" value="${owing ? moneyInput(owedOf(c)) : ''}"></div></div>
          ${field('Ne zaman ödeyecek?', 'payDate', owing ? c.payDate : '', { type: 'date' })}
          <div class="chips span-2">${days.map(([l, n]) => `<button type="button" class="chip plain" data-days="${n}">${l}</button>`).join('')}</div>
          ${field('Not', 'payNote', owing ? c.payNote : '', { span: true, placeholder: 'Örn. filtre değişimi ücreti' })}
        </div>
        <div class="hint">Tarih girersen o gün bildirim gelir. Boş bırakırsan yalnızca listede durur.</div>
      </div>`;
    wrap.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => { q('[name=payDate]').value = addDays(todayISO(), Number(b.dataset.days)); }));
    body.querySelectorAll('input').forEach((x) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); }));
    setTimeout(() => q('[name=amount]')?.focus(), 80);
  };

  function save() {
    if (!c) return;
    const amount = parsePrice(q('[name=amount]').value);
    if (!amount) { q('[data-field=amount]').classList.add('error'); q('[name=amount]').focus(); return; }
    const payDate = q('[name=payDate]').value;
    const payNote = q('[name=payNote]').value.trim();
    closeSheet(wrap);
    withUndo(() => {
      if (!isOwing(c)) c.payment = 'pending';
      setOwed(c, amount, payDate);
      c.payNote = payNote;
    }, `${c.name} · ${fmtMoney(amount)} bekleniyor`);
  }
  btnSave.addEventListener('click', save);
  btnRemove.addEventListener('click', () => {
    closeSheet(wrap);
    withUndo(() => setOwed(c, 0), `${c.name} · bekleyen ödeme kaldırıldı`);
  });
  if (c) drawForm(); else drawPicker();
}

// Ödeme tam ya da kısmen alınır; kalan varsa yeni tarihiyle listede kalır. Alınan tutar geçmişe yazılır.
function openCollectSheet(cid) {
  const c = findC(cid);
  if (!c || !isOwing(c)) return;
  const owed = owedOf(c);
  const wrap = openSheet({
    title: `${c.name} · Ödeme al`,
    body: `
      <p style="margin:0 0 14px;color:var(--text-2);font-size:13px">${owed ? `Kalan borç: <b>${fmtMoney(owed)}</b>` : 'Bu müşteri için borç tutarı girilmemiş.'}${c.payNote ? ` · ${esc(c.payNote)}` : ''}</p>
      <div class="fields">
        <div class="field" data-field="got"><label>Alınan tutar <em>*</em></label><div class="input-prefix"><span>₺</span><input class="input" name="got" inputmode="decimal" value="${moneyInput(owed)}" placeholder="0"></div></div>
        ${field('Alındığı tarih', 'date', todayISO(), { type: 'date' })}
        <div class="field"><label>Geriye kalan</label><div class="input-prefix"><span>₺</span><input class="input" name="left" inputmode="decimal" placeholder="0"></div></div>
        ${field('Kalan ne zaman ödenecek?', 'next', '', { type: 'date' })}
      </div>`,
    foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">${icon('check', 14, 2.4)}Ödeme alındı</button>`,
  });
  const q = (n) => wrap.querySelector(`[name=${n}]`);
  const sync = () => { q('next').closest('.field').style.visibility = parsePrice(q('left').value) ? '' : 'hidden'; };
  q('got').addEventListener('input', () => {
    if (owed) q('left').value = moneyInput(Math.max(0, round2(owed - (parsePrice(q('got').value) || 0))));
    sync();
  });
  q('left').addEventListener('input', sync);
  sync();
  const save = () => {
    const got = parsePrice(q('got').value);
    if (!got) { wrap.querySelector('[data-field=got]').classList.add('error'); q('got').focus(); return; }
    const left = parsePrice(q('left').value) || 0;
    const date = q('date').value || todayISO();
    const next = q('next').value;
    closeSheet(wrap);
    withUndo(() => {
      (c.history = c.history || []).push({
        id: uid(), date, kind: 'info', amount: got,
        text: `Ödeme alındı${c.payNote ? ` — ${c.payNote}` : ''}${left ? ` (kalan ${fmtMoney(left)})` : ''}`,
      });
      setOwed(c, left, next);
    }, left ? `${c.name} · ${fmtMoney(got)} alındı, ${fmtMoney(left)} kaldı` : `${c.name} · ödeme tamamlandı`);
  };
  wrap.querySelector('[data-role=save]').addEventListener('click', save);
  wrap.querySelectorAll('input').forEach((x) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); }));
  setTimeout(() => { q('got').focus(); q('got').select(); }, 80);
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
        <div class="set-label">Teklifler</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('invoice', '#5856d6')}<div><div class="set-title">Teklif antedi ve varsayılan şartlar</div><div class="set-desc">Firma adın, logon, iletişim ve banka bilgilerin; teklif PDF'inin başında ve sonunda görünür.</div></div></div>
            <button class="btn btn-secondary" data-action="company-info">Düzenle…</button>
          </div>
        </div>
      </div>

      <div>
        <div class="set-label">Hatırlatmalar</div>
        <div class="set-group">
          <div class="set-row">
            <div class="l">${ic('wrench', '#0ea5e9')}<div><div class="set-title">Bakım ne sıklıkla yapılıyor?</div><div class="set-desc">Servis kaydı girerken ve listeden içe aktarırken sonraki bakım bu kadar sonraya kurulur.</div></div></div>
            <div class="seg">${[[3, '3 ay'], [6, '6 ay'], [12, '1 yıl']].map(([n, l]) => `<button class="${serviceMonths() === n ? 'on' : ''}" data-action="set-setting" data-key="serviceMonths" data-value="${n}">${l}</button>`).join('')}</div>
          </div>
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
  // Kaydedilmemiş değişikliği olan formlar kapanmadan önce sorar (false dönerse kapanmaz).
  if (wrap._guard && !wrap._guard()) return;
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

// ---------- Konum ----------
// Düz "enlem, boylam" metni ya da içinde koordinat geçen bir harita bağlantısı kabul edilir.
// Kayıt biçimi "41.008200, 28.978400"; tanınmazsa null döner.
function parseCoords(text) {
  let s = String(text || '').trim();
  try { s = decodeURIComponent(s); } catch { /* bozuk kodlama, olduğu gibi dene */ }
  const num = '(-?\\d{1,3}\\.\\d+)';
  const commaNum = '(-?\\d{1,3},\\d+)';
  const m = s.match(new RegExp(`!3d${num}!4d${num}`))
    || s.match(new RegExp(`(?:[?&](?:q|query|ll|destination|daddr)=(?:loc:)?|@|geo:|/search/|/place/)${num},[\\s+]*${num}`))
    || s.match(new RegExp(`^${num}(?:\\s*[,;]\\s*|\\s+)${num}$`))
    || s.match(new RegExp(`^${commaNum}(?:\\s*;\\s*|,?\\s+)${commaNum}$`));
  if (!m) return null;
  const [lat, lng] = [m[1], m[2]].map((n) => Number(n.replace(',', '.')));
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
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
          ${field('Konum (koordinat)', 'location', v.location, { span: true, placeholder: '36.887000, 30.702000 ya da Google Haritalar bağlantısı' })}
          <div class="hint span-2" style="margin-top:-4px">Google Haritalar'da noktaya sağ tıklayıp koordinata basarak kopyalayabilirsin.</div>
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
          <div class="field" data-owing ${isOwing(v) ? '' : 'style="display:none"'}><label>Kalan tutar</label><div class="input-prefix"><span>₺</span><input class="input" name="balance" inputmode="decimal" value="${moneyInput(v.balance)}" placeholder="Boşsa fiyatın tamamı"></div></div>
          <div class="field" data-owing ${isOwing(v) ? '' : 'style="display:none"'}><label>Ne zaman ödeyecek?</label><input class="input" type="date" name="payDate" value="${esc(v.payDate)}"></div>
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

  const locText = (fd.location || '').trim();
  const location = locText ? parseCoords(locText) : '';
  if (location === null) {
    const fl = f.wrap.querySelector('[data-field=location]');
    fl.classList.remove('error');
    void fl.offsetWidth;
    fl.classList.add('error');
    fl.querySelector('input').focus();
    toast(/goo\.gl/i.test(locText) ? 'Kısa bağlantıdan koordinat okunamıyor. Bağlantıyı tarayıcıda açıp adres çubuğundakini yapıştır.' : 'Koordinat tanınmadı. Örnek: 36.887000, 30.702000');
    return;
  }

  const fields = {
    location,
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

  if (isOwing(c)) {
    const left = parsePrice(fd.balance);
    if (left) c.balance = left; else delete c.balance;
    c.payDate = fd.payDate || '';
  } else setOwed(c, 0);

  const isNew = !f.id;
  markVerified(c);
  closeSheet(f.wrap);
  S.selectedId = c.id;
  S.filter = 'all';
  if (isNew && S.search) { S.search = ''; $('#search').value = ''; }
  persist();
  if (S.view !== 'customers') go('customers'); else render();
  toast(isNew ? `${name} eklendi` : 'Değişiklikler kaydedildi');
}

// ---------- PDF / Excel'den içe aktarma ----------
// Servis listesindeki her satır bir işlemdir (montaj, bakım, arıza…). Aynı telefon (yoksa aynı ad) tek müşteri sayılır.
// Bakım sayacı: son montaj / bakım tarihine bakım aralığı eklenir; bu tarih geçmişse hatırlatma "gecikti" olarak görünür.
const flatTr = (s) => trLower(s).replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]/g, '');
const KIND_LABELS = {
  montaj: 'Montaj', anlasmalimontaj: 'Anlaşmalı montaj', '2montaj': '2. montaj', '2montajbakim': '2. montaj + bakım',
  bakim: 'Bakım', anlasmalibakim: 'Anlaşmalı bakım', ariza: 'Arıza', kesif: 'Keşif', musluk: 'Musluk',
  cihaztasima: 'Cihaz taşıma', sebilmontaji: 'Sebil montajı', sepilaratikurulumu: 'Sebil kurulumu', servis: 'Servis',
  sukacagi: 'Su kaçağı', sugelmiyor: 'Su gelmiyor', sokum: 'Söküm', sukirecli: 'Su kireçli', suyuntadikotu: 'Suyun tadı kötü',
  recinedegisimi: 'Reçine değişimi', tankdegisimi: 'Tank değişimi', ugransin: 'Uğransın',
};
const sentenceTr = (s) => { const t = trLower(s).trim(); return t ? t[0].toLocaleUpperCase('tr-TR') + t.slice(1) : ''; };
const kindLabel = (k) => KIND_LABELS[flatTr(k)] || sentenceTr(k);
const phoneKey = (p) => digits(p).slice(-10);
const importKey = (x) => (digits(x.phone).length >= 10 ? `p${phoneKey(x.phone)}` : `n${trLower(x.name).replace(/\s+/g, ' ').trim()}`);
const isCancelled = (r) => flatTr(r.status).includes('iptal');
const isInstallKind = (k) => ['montaj', 'anlasmalimontaj'].includes(flatTr(k));
// Filtre / bakım sayacını baştan başlatan işlemler: montaj, adında "bakım" geçen her işlem ya da sonucu "bakım yapıldı" olanlar.
const resetsService = (r) => !isCancelled(r) && (isInstallKind(r.kind) || flatTr(r.kind).includes('bakim') || flatTr(r.status).includes('bakim'));
// İptal edilen bakım: bakım zamanı gelmiş ama yapılamamış demektir; hatırlatma o tarihte (gecikmiş olarak) açık kalır.
const pendingService = (r) => isCancelled(r) && flatTr(r.kind).includes('bakim');
const cleanNote = (s) => String(s || '').replace(/^\s*OK\s*[.,:]?\s*/i, '').trim();
// "LG 7A 2.2 POMPASIZ MONTAJ (MUSAB YAPACAK)" → "LG 7A 2.2 POMPASIZ"
const cleanProduct = (s) => String(s || '').replace(/\([^)]*\)/g, ' ').replace(/(^|\s)(2\.\s*)?MONTAJI?(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();

function recAmount(r) {
  if (Number(r.amount) > 0) return Number(r.amount);
  const m = /(\d{1,3}(?:\.\d{3})+|\d{3,6})\s*TL/i.exec(r.result || '');
  return m ? Number(m[1].replace(/\./g, '')) : 0;
}

function recordToEntry(r) {
  const label = kindLabel(r.kind) || 'Servis';
  const product = cleanProduct(r.product);
  const prod = product && flatTr(product) !== flatTr(r.kind) && flatTr(product) !== flatTr(label) ? ` · ${product}` : '';
  const res = cleanNote(r.result);
  const cancelled = isCancelled(r);
  return {
    date: r.date,
    text: `${label}${cancelled ? ' (iptal)' : ''}${prod}${res ? ` — ${res}` : ''}`,
    kind: cancelled ? 'info' : isInstallKind(r.kind) ? 'install' : 'service',
    amount: cancelled ? 0 : recAmount(r),
    label,
  };
}

// Müşterinin periyodik bakım hatırlatması (varsa): önce filtre/bakım hazır ayarları, yoksa ilk tekrarlayan hatırlatma.
const mainReminder = (c) => (c?.reminders || []).find((r) => r.months > 0 && (r.preset === 'filtre' || r.preset === 'bakim'))
  || (c?.reminders || []).find((r) => r.months > 0);
const serviceMonths = () => Number(S.settings.serviceMonths ?? 6);

// Bu müşteri için içe aktarma sonrası bakım hatırlatmasının ne olacağı (null: değişiklik yok).
// lastService: son yapılan montaj/bakım; pending: ondan sonra iptal edilmiş bakım tarihi.
function planReminder(existing, lastService, pending, months) {
  if (!months || (!lastService && !pending)) return null;
  const target = mainReminder(existing);
  const m = target?.months || months;
  let next = lastService ? addMonths(lastService, m) : pending;
  if (pending && pending < next) next = pending;
  if (target) {
    const start = target.lastDone || addMonths(target.nextDate, -target.months);
    if (lastService && lastService > start) return { target, months: m, lastDone: lastService, nextDate: next };
    if (pending && pending > start && pending < target.nextDate) return { target, months: m, lastDone: target.lastDone || null, nextDate: pending };
    return null;
  }
  return { target: null, months: m, lastDone: lastService, nextDate: next };
}

function buildImportPlan(records, months, prev = []) {
  const wasOff = new Set(prev.filter((p) => !p.on).map((p) => p.key));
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
    const old = existing?.history || [];
    // Aynı gün, aynı türde kayıt zaten varsa (önceki içe aktarmadan) tekrar eklenmez.
    const entries = recs.map(recordToEntry).filter((e) => !old.some((h) => h.date === e.date && flatTr(h.text).startsWith(flatTr(e.label))));
    const lastService = [...recs].reverse().find(resetsService)?.date || null;
    const pending = recs.find((r) => pendingService(r) && (!lastService || r.date > lastService))?.date || null;
    // Son iptal edilen bakımın notunda "başka firmaya yaptırıyor / istemiyor" yazıyorsa takip kapatılır.
    const offRec = [...recs].reverse().find((r) => pendingService(r) && (!lastService || r.date > lastService) && OFF_NOTE.test(flatTr(r.result)));
    const off = offRec ? { date: offRec.date, reason: offReason(offRec.result) }
      : existing?.serviceOff && !(lastService && lastService > existing.serviceOff.date) ? existing.serviceOff : null;
    const rem = off ? null : planReminder(existing, lastService, pending, months);
    const newOff = offRec && !(existing?.serviceOff && existing.serviceOff.date >= offRec.date) ? off : null;
    const state = !existing ? 'new' : entries.length || rem || newOff ? 'update' : 'skip';
    plan.push({ key, recs, last: recs[recs.length - 1], existing, entries, rem, off: newOff, offShown: off, state, on: state !== 'skip' && !wasOff.has(key) });
  }
  const order = { new: 0, update: 1, skip: 2 };
  return plan.sort((a, b) => order[a.state] - order[b.state] || a.last.name.localeCompare(b.last.name, 'tr'));
}

const IMP_STATE = { new: ['Yeni müşteri', 's-ok'], update: ['Güncellenecek', 's-soon'], skip: ['Zaten var', ''] };

function renderImportSheet(wrap) {
  const { plan, months } = wrap._imp;
  const count = (s) => plan.filter((p) => p.state === s).length;
  const picked = plan.filter((p) => p.on);
  const newPicked = picked.filter((p) => p.state === 'new').length;
  const entryCount = picked.reduce((n, p) => n + p.entries.length, 0);
  const late = picked.filter((p) => p.rem && daysUntil(p.rem.nextDate) < 0).length;
  const soon = picked.filter((p) => p.rem && daysUntil(p.rem.nextDate) >= 0 && daysUntil(p.rem.nextDate) <= 30).length;
  const offs = picked.filter((p) => p.off).length;
  const monthOpt = (m, label) => `<button type="button" class="${months === m ? 'on' : ''}" data-action="imp-months" data-value="${m}">${label}</button>`;

  wrap.querySelector('.sheet-body').innerHTML = `
    <div class="imp-sum">
      <b>${wrap._imp.records.length}</b> işlem okundu · <b>${plan.length}</b> müşteri:
      ${count('new')} yeni, ${count('update')} mevcut müşteri güncellenecek${count('skip') ? `, ${count('skip')} zaten kayıtlı` : ''}.
    </div>
    <div class="set-row imp-opt">
      <div class="l"><div>
        <div class="set-title">Bakım hatırlatması</div>
        <div class="set-desc">Her müşterinin son montaj / bakım tarihine eklenir. Tarihi geçenler “gecikti” olarak görünür.</div>
      </div></div>
      <div class="seg">${monthOpt(0, 'Ekleme')}${monthOpt(3, '3 ay')}${monthOpt(6, '6 ay')}${monthOpt(12, '1 yıl')}</div>
    </div>
    ${months && (late || soon) ? `<div class="imp-note">${icon('bell', 14)}<span>${late ? `<b>${late}</b> müşterinin bakım zamanı geçmiş` : ''}${late && soon ? ', ' : ''}${soon ? `<b>${soon}</b> müşterinin bakımı 30 gün içinde` : ''}. İçe aktarınca Hatırlatmalar ekranında görünecekler.</span></div>` : ''}
    ${offs ? `<div class="imp-note muted">${icon('power', 14)}<span><b>${offs}</b> müşterinin notunda bakımı başka firmaya yaptırdığı ya da istemediği yazıyor; bunlara hatırlatma kurulmayacak.</span></div>` : ''}
    <div class="imp-list">
      ${plan.map((p, i) => {
        const [label, cls] = IMP_STATE[p.state];
        const d = p.rem ? daysUntil(p.rem.nextDate) : null;
        const remLine = p.rem
          ? `<span class="imp-rem ${statusOf(d)}">${icon('bell', 12, 2)}${esc(p.rem.target?.title || 'Filtre değişimi')}: ${fmtDate(p.rem.nextDate, 'short')} · ${relLabel(d)}</span>`
          : p.offShown ? `<span class="imp-rem off">${icon('power', 12, 2)}Takip kapalı: ${esc(p.offShown.reason)}</span>` : '';
        return `<button type="button" class="imp-row ${p.on ? 'on' : ''}" data-action="imp-toggle" data-i="${i}">
          <span class="imp-check">${p.on ? icon('check', 12, 3) : ''}</span>
          <span class="imp-main">
            <span class="imp-name">${esc(p.last.name)}</span>
            <span class="imp-sub">${esc([fmtPhone(p.last.phone), p.last.district, `${p.entries.length ? `${p.entries.length} yeni kayıt` : 'yeni kayıt yok'}`].filter(Boolean).join(' · '))}</span>
            ${remLine}
          </span>
          <span class="imp-state ${cls}">${label}</span>
        </button>`;
      }).join('')}
    </div>`;
  const btn = wrap.querySelector('[data-action=confirm-import-pdf]');
  btn.disabled = !picked.length;
  btn.textContent = picked.length ? `${newPicked} yeni müşteri, ${entryCount} kayıt ekle` : 'Seçili kayıt yok';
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
    foot: `<span class="hint" style="margin:0">Mevcut müşteriler silinmez; yeni işlemler geçmişlerine eklenir.</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-action="confirm-import-pdf">Ekle</button>`,
  });
  const months = serviceMonths();
  wrap._imp = { records: res.records, months, plan: buildImportPlan(res.records, months) };
  renderImportSheet(wrap);
}

function applyReminderPlan(c, rem) {
  if (!rem) return;
  const t = rem.target && c.reminders.find((r) => r.id === rem.target.id);
  if (t) {
    Object.assign(t, { lastDone: rem.lastDone, nextDate: rem.nextDate });
    delete t.doneUndo;
  } else {
    c.reminders.push({ id: uid(), preset: 'filtre', title: 'Filtre değişimi', months: rem.months, nextDate: rem.nextDate, lastDone: rem.lastDone });
  }
}

function applyPdfImport(wrap) {
  const { plan } = wrap._imp;
  let added = 0;
  let updated = 0;
  let entries = 0;
  for (const p of plan) {
    if (!p.on) continue;
    const history = p.entries.map(({ label, ...e }) => ({ id: uid(), ...e }));
    entries += history.length;
    const last = p.last;
    const install = [...p.recs].reverse().find((r) => isInstallKind(r.kind) && !isCancelled(r));
    let c = p.existing;
    if (c) {
      c.history = [...(c.history || []), ...history];
      c.reminders = c.reminders || [];
      // Boş kalan bilgileri listedeki en güncel değerle tamamla; dolu alanlara dokunma.
      const fill = { phone: last.phone && fmtPhone(last.phone), city: last.city, district: last.district, address: last.address, product: install && cleanProduct(install.product), installDate: install?.date };
      for (const [k, v] of Object.entries(fill)) if (v && !c[k]) c[k] = v;
      c.updatedAt = new Date().toISOString();
      updated += 1;
    } else {
      c = {
        id: uid(), createdAt: new Date().toISOString(), imported: true,
        name: last.name, phone: fmtPhone(last.phone), email: '',
        city: last.city, district: last.district, address: last.address,
        product: install ? cleanProduct(install.product) : '', serial: '', installDate: install?.date || '',
        warrantyYears: install ? 2 : 0, price: '', payment: 'paid', notes: '',
        reminders: [], history,
      };
      S.customers.push(c);
      added += 1;
    }
    if (p.off) {
      const main = mainReminder(c);
      if (main) c.reminders = c.reminders.filter((r) => r !== main);
      c.serviceOff = p.off;
    } else if (p.rem && c.serviceOff) delete c.serviceOff;
    applyReminderPlan(c, p.rem);
  }
  closeSheet(wrap);
  persist();
  render();
  toast(`${added} yeni müşteri eklendi${updated ? `, ${updated} müşteri güncellendi` : ''} (${entries} kayıt)`);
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

// ---------- Servis kaydı ----------
// Hazır işlem türlerinden biri seçilir ya da "Başka bir şey" ile serbestçe yazılır.
const SERVICE_TYPES = [
  { key: 'bakim', label: 'Bakım', icon: 'wrench', remind: true },
  { key: 'filtre', label: 'Filtre değişimi', icon: 'drop', remind: true },
  { key: 'montaj', label: 'Montaj', icon: 'box', remind: true },
  { key: 'ariza', label: 'Arıza / tamir', icon: 'alert' },
  { key: 'membran', label: 'Membran değişimi', icon: 'refresh' },
  { key: 'kesif', label: 'Keşif', icon: 'pin' },
  { key: 'odeme', label: 'Ödeme alındı', icon: 'trend' },
  { key: 'gorusme', label: 'Görüşme', icon: 'phone' },
  { key: 'diger', label: 'Başka bir şey…', icon: 'edit', other: true },
];
const REMIND_OPTS = [['0', 'Yok'], ['3', '3 ay'], ['6', '6 ay'], ['12', '1 yıl'], ['24', '2 yıl'], ['date', 'Tarih seç']];

function openServiceSheet(cid = null) {
  const st = { cid: findC(cid) ? cid : null, isNew: false, type: null, remind: '0', remindTouched: false, titleTouched: false };
  const wrap = openSheet({
    title: 'Servis kaydı',
    body: `
      <div class="svc">
        <div class="svc-sec">
          <div class="svc-h">Müşteri</div>
          <div data-role="cust"></div>
        </div>
        <div class="svc-sec">
          <div class="svc-h">Ne yapıldı?</div>
          <div class="svc-types" data-field="type">${SERVICE_TYPES.map((t) => `
            <button type="button" class="svc-type ${t.other ? 'other' : ''}" data-role="type" data-key="${t.key}">${icon(t.icon, 16, 2)}<span>${t.label}</span></button>`).join('')}
          </div>
          <div class="field svc-other" data-field="other" hidden><input class="input" name="other" maxlength="80" placeholder="Ne yapıldı? Örn. Musluk değişti, su kaçağı giderildi"></div>
          <div class="field" style="margin-top:10px"><textarea class="input" name="text" rows="2" placeholder="Açıklama, değişen parçalar, ölçümler… (isteğe bağlı)"></textarea></div>
        </div>
        <div class="fields svc-sec">
          ${field('Tarih', 'date', todayISO(), { type: 'date' })}
          <div class="field"><label>Alınan ücret</label><div class="input-prefix"><span>₺</span><input class="input" name="amount" inputmode="decimal" placeholder="İsteğe bağlı"></div></div>
        </div>
        <div class="svc-sec" style="margin-bottom:0">
          <div class="svc-h">Sonraki hatırlatma</div>
          <div class="seg">${REMIND_OPTS.map(([v, l]) => `<button type="button" data-role="remind" data-value="${v}">${l}</button>`).join('')}</div>
          <div class="svc-rem-row" hidden>
            <input class="input" name="remTitle" maxlength="60" placeholder="Ne hatırlatılsın?">
            <input class="input" type="date" name="remDate" hidden>
          </div>
          <div class="hint" data-role="rem-hint"></div>
        </div>
      </div>`,
    foot: `<span class="hint" style="margin:0">Ctrl + Enter ile kaydet</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const q = (sel) => wrap.querySelector(sel);
  const cust = () => (st.cid ? findC(st.cid) : null);
  const typeOf = () => SERVICE_TYPES.find((t) => t.key === st.type);

  // --- Müşteri seçimi ---
  const results = (text) => {
    const t = trLower(text.trim());
    const td = digits(t);
    let list = S.customers;
    if (t) {
      list = list.filter((c) => trLower([c.name, c.district, c.city, c.address].join(' ')).includes(t) || (td.length >= 3 && digits(c.phone).includes(td)));
    } else {
      list = [...list].sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    }
    return list.slice(0, 6);
  };
  const renderResults = () => {
    const input = q('[data-role=cust-q]');
    const list = results(input.value);
    q('[data-role=cust-results]').innerHTML = list.map((c, i) => `
      <button type="button" class="svc-res ${i === 0 && input.value.trim() ? 'active' : ''}" data-role="cust-pick" data-id="${c.id}">
        ${avatar(c, 'xs')}
        <span class="grow"><span class="t">${esc(c.name)}</span><span class="s">${esc([fmtPhone(c.phone), c.district || c.city].filter(Boolean).join(' · ') || '—')}</span></span>
      </button>`).join('') + `
      <button type="button" class="svc-res add" data-role="cust-new">${icon('plus', 15, 2.2)}${input.value.trim() && !digits(input.value) ? `“${esc(input.value.trim())}” adıyla yeni müşteri ekle` : 'Yeni müşteri ekle'}</button>`;
  };
  const renderCust = (focus = false) => {
    const box = q('[data-role=cust]');
    const c = cust();
    if (c) {
      const n = nextReminder(c);
      box.innerHTML = `
        <div class="svc-cust">
          ${avatar(c)}
          <div class="grow"><div class="t">${esc(c.name)}</div><div class="s">${esc([fmtPhone(c.phone), c.district || c.city, c.product].filter(Boolean).join(' · ') || 'Detay yok')}</div></div>
          ${n ? `<span class="pill ${statusOf(n.d)}" title="${esc(n.r.title)}">${relLabel(n.d)}</span>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-role="cust-change">Değiştir</button>
        </div>`;
    } else if (st.isNew) {
      box.innerHTML = `
        <div class="fields svc-newcust">
          ${field('Ad Soyad', 'custName', st.newName || '', { required: true, placeholder: 'Örn. Ayşe Yılmaz' })}
          ${field('Telefon', 'custPhone', st.newPhone || '', { type: 'tel', placeholder: '0532 123 45 67' })}
        </div>
        <button type="button" class="btn btn-ghost btn-sm svc-back" data-role="cust-list">${icon('users', 14)}Kayıtlı müşterilerden seç</button>`;
      if (focus) setTimeout(() => q('[name=custName]')?.focus(), 30);
    } else {
      box.innerHTML = `
        <div class="field" data-field="cust"><input class="input" data-role="cust-q" placeholder="Ad, telefon ya da semt yazarak ara…" autocomplete="off" spellcheck="false"></div>
        <div class="svc-results" data-role="cust-results"></div>`;
      renderResults();
      if (focus) setTimeout(() => q('[data-role=cust-q]')?.focus(), 30);
    }
    syncRemind();
  };

  // --- Hatırlatma ---
  const remTarget = (months) => {
    const c = cust();
    if (!c) return null;
    const title = flatTr(q('[name=remTitle]').value);
    const byTitle = title && (c.reminders || []).find((r) => flatTr(r.title) === title && (months === 'date' ? true : r.months > 0));
    if (byTitle) return byTitle;
    return months !== 'date' && typeOf()?.remind ? mainReminder(c) : null;
  };
  const syncRemind = () => {
    const c = cust();
    const type = typeOf();
    if (!st.remindTouched) {
      st.remind = type?.remind ? String(mainReminder(c)?.months || serviceMonths()) : '0';
    }
    if (!st.titleTouched) {
      q('[name=remTitle]').value = st.remind === 'date'
        ? (type && !type.remind && !type.other ? `${type.label} kontrolü` : 'Tekrar uğra')
        : (type?.remind && mainReminder(c)?.title) || 'Filtre değişimi';
    }
    wrap.querySelectorAll('[data-role=remind]').forEach((b) => b.classList.toggle('on', b.dataset.value === st.remind));
    q('.svc-rem-row').hidden = st.remind === '0';
    q('[name=remDate]').hidden = st.remind !== 'date';
    q('.svc-rem-row').classList.toggle('with-date', st.remind === 'date');
    if (st.remind === 'date' && !q('[name=remDate]').value) q('[name=remDate]').value = addMonths(q('[name=date]').value || todayISO(), 1);

    const hint = q('[data-role=rem-hint]');
    if (st.remind === '0') { hint.textContent = 'Bu işlem için hatırlatma kurulmayacak.'; return; }
    const date = q('[name=date]').value || todayISO();
    const next = st.remind === 'date' ? q('[name=remDate]').value : addMonths(date, Number(st.remind));
    const target = remTarget(st.remind);
    hint.innerHTML = next
      ? `${icon('bell', 12, 2)} <b>${fmtDate(next)}</b> tarihinde hatırlatılacak${st.remind !== 'date' ? `, sonra ${intervalLabel(Number(st.remind)).toLocaleLowerCase('tr-TR')} tekrar eder` : ''}.${target ? ` Mevcut “${esc(target.title)}” hatırlatması (${fmtDate(target.nextDate, 'short')}) bununla güncellenir.` : ''}`
      : '';
  };

  // --- Olaylar ---
  wrap.addEventListener('click', (e) => {
    const el = e.target.closest('[data-role]');
    if (!el) return;
    const role = el.dataset.role;
    if (role === 'cust-pick') { st.cid = el.dataset.id; renderCust(); }
    else if (role === 'cust-change') { st.cid = null; renderCust(true); }
    else if (role === 'cust-new') {
      const typed = q('[data-role=cust-q]')?.value.trim() || '';
      st.isNew = true;
      st.newName = digits(typed).length >= 3 ? '' : typed;
      st.newPhone = digits(typed).length >= 3 ? typed : '';
      renderCust(true);
    } else if (role === 'cust-list') { st.isNew = false; renderCust(true); }
    else if (role === 'type') {
      st.type = st.type === el.dataset.key ? null : el.dataset.key;
      wrap.querySelectorAll('[data-role=type]').forEach((b) => b.classList.toggle('on', b.dataset.key === st.type));
      q('[data-field=type]').classList.remove('error');
      const other = q('.svc-other');
      other.hidden = !typeOf()?.other;
      if (!other.hidden) setTimeout(() => q('[name=other]')?.focus(), 30);
      syncRemind();
    } else if (role === 'remind') {
      st.remind = el.dataset.value;
      st.remindTouched = true;
      syncRemind();
      if (st.remind === 'date') q('[name=remDate]')?.focus();
    } else if (role === 'save') save();
  });
  wrap.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.role === 'cust-q') renderResults();
    if (t.name === 'custName') st.newName = t.value;
    if (t.name === 'custPhone') st.newPhone = t.value;
    if (t.name === 'remTitle') st.titleTouched = true;
    if (['date', 'remDate', 'remTitle'].includes(t.name)) syncRemind();
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.role === 'cust-q') {
      e.preventDefault();
      wrap.querySelector('[data-role=cust-results] .svc-res')?.click();
    }
    if (e.ctrlKey && (e.key === 'Enter' || e.key.toLowerCase() === 's')) { e.preventDefault(); e.stopPropagation(); save(); }
  });

  const shake = (sel, focusSel) => {
    const el = q(sel);
    el.classList.remove('error');
    void el.offsetWidth;
    el.classList.add('error');
    if (focusSel) q(focusSel)?.focus();
  };

  function save() {
    let c = cust();
    if (!c && !st.isNew) { shake('[data-field=cust]', '[data-role=cust-q]'); return; }
    if (!c && !(st.newName || '').trim()) { shake('[data-field=custName]', '[name=custName]'); return; }
    const type = typeOf();
    const other = q('[name=other]').value.trim();
    const desc = q('[name=text]').value.trim();
    if (type?.other && !other) { shake('[data-field=other]', '[name=other]'); return; }
    if (!type && !desc) { shake('[data-field=type]'); return; }
    if (st.remind === 'date' && !q('[name=remDate]').value) { q('[name=remDate]')?.focus(); return; }

    const date = q('[name=date]').value || todayISO();
    const label = type ? (type.other ? other : type.label) : '';
    const amount = parsePrice(q('[name=amount]').value);
    const target = st.remind !== '0' ? remTarget(st.remind) : null;
    const remTitle = q('[name=remTitle]').value.trim() || 'Hatırlatma';

    if (!c) {
      c = {
        id: uid(), createdAt: new Date().toISOString(),
        name: st.newName.trim().replace(/\s+/g, ' '), phone: (st.newPhone || '').trim(), email: '',
        city: '', district: '', address: '', product: '', serial: '', installDate: '',
        warrantyYears: 0, price: '', payment: 'paid', notes: '', reminders: [], history: [],
      };
      S.customers.push(c);
    }
    c.history = c.history || [];
    c.reminders = c.reminders || [];
    c.history.push({
      id: uid(), date,
      text: [label, desc].filter(Boolean).join(' — '),
      kind: type?.key === 'montaj' ? 'install' : ['odeme', 'gorusme'].includes(type?.key) ? 'info' : 'service',
      ...(amount ? { amount } : {}),
    });
    if (type?.key === 'montaj' && !c.installDate) c.installDate = date;
    // "Ödeme alındı" kaydı bekleyen borçtan da düşer
    const owed = type?.key === 'odeme' && amount && isOwing(c) ? owedOf(c) : null;
    if (owed) setOwed(c, owed - amount, c.payDate);

    let rem = null;
    if (st.remind !== '0') {
      const months = st.remind === 'date' ? 0 : Number(st.remind);
      const data = { title: remTitle, months, nextDate: months ? addMonths(date, months) : q('[name=remDate]').value, lastDone: months ? date : (target?.lastDone || null) };
      rem = target && c.reminders.find((r) => r.id === target.id);
      if (rem) { Object.assign(rem, data); delete rem.doneUndo; }
      else c.reminders.push(rem = { id: uid(), preset: months ? (type?.key === 'bakim' ? 'bakim' : 'filtre') : null, ...data });
      if (months) delete c.serviceOff;
    }
    markVerified(c);
    c.updatedAt = new Date().toISOString();

    closeSheet(wrap);
    persist();
    render();
    const id = c.id;
    toast(`${c.name} · kaydedildi${rem ? ` · ${rem.title}: ${fmtDate(rem.nextDate, 'short')}` : ''}`, {
      label: 'Göster',
      run: () => { S.selectedId = id; S.filter = 'all'; S.search = ''; $('#search').value = ''; go('customers'); },
    });
  }

  renderCust(!st.cid);
  if (st.cid) setTimeout(() => q('[data-role=type]')?.focus(), 80);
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
    if (u.verify) delete c.verified;
    delete r.doneUndo;
    persist();
    render();
    toast(`${r.title} geri alındı`);
    return;
  }
  const t = todayISO();
  const histId = uid();
  r.doneUndo = { date: t, histId, prevNext: r.nextDate, prevLast: r.lastDone || null, ...(c.verified ? {} : { verify: true }) };
  markVerified(c);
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

// ---------- Bakım takibini kapatma ----------
// Müşteri bakımı başka yere yaptırıyor ya da istemiyorsa hatırlatma kaldırılır, sebep servis geçmişine yazılır.
const STOP_REASONS = ['Başka firmaya yaptırıyor', 'Bakım istemiyor', 'Cihazı söktürdü', 'Ulaşılamıyor'];
const OFF_NOTE = /baska(bir)?firma|firmaya|firmaile|yaptirmis|istemiyor|istemedi|vazgec|pahalibuldu/;
const offReason = (note) => (/firma|yaptirmis/.test(flatTr(note)) ? STOP_REASONS[0] : STOP_REASONS[1]);
const noteOf = (h) => sentenceTr(String(h.text).split(' — ').slice(1).join(' — ') || h.text);
// Takibi açık ama son kaydı "iptal" edilmiş, notunda başka firmaya yaptırdığı / istemediği yazan bakım.
function offHint(c) {
  if (c.serviceOff || !mainReminder(c)) return null;
  const h = (c.history || []).reduce((a, b) => (!a || b.date >= a.date ? b : a), null);
  if (!h) return null;
  const t = flatTr(h.text);
  return t.includes('bakim') && t.includes('iptal') && OFF_NOTE.test(t.split('iptal').slice(1).join('')) ? h : null;
}
const offCandidates = () => S.customers.filter((c) => offHint(c));

function offBanner() {
  const n = offCandidates().length;
  return n ? `<button class="off-banner" data-action="review-offs">${icon('power', 15)}<span><b>${n} müşterinin</b> son notunda bakımı başka firmaya yaptırdığı ya da istemediği yazıyor.</span><span class="go">Gözden geçir</span></button>` : '';
}

function stopTracking(c, r, reason) {
  c.reminders = c.reminders.filter((x) => x.id !== r.id);
  if (r.months > 0) c.serviceOff = { date: todayISO(), reason };
  markVerified(c);
  (c.history = c.history || []).push({ id: uid(), date: todayISO(), kind: 'info', text: `${r.title} takibi kapatıldı${reason ? ` — ${reason}` : ''}` });
  c.updatedAt = new Date().toISOString();
}

function openStopSheet(cid, rid) {
  const c = findC(cid);
  const r = c?.reminders?.find((x) => x.id === rid);
  if (!r) return;
  const h = offHint(c);
  let reason = h ? offReason(h.text) : '';
  const wrap = openSheet({
    title: `${c.name} · Takibi kapat`,
    body: `
      <div class="svc">
        <p style="margin:0 0 12px;color:var(--text-2);font-size:13px">“${esc(r.title)}” hatırlatması kaldırılır ve sebebi servis geçmişine yazılır. İstediğin zaman müşteri sayfasından yeniden açabilirsin.</p>
        ${h ? `<div class="imp-note muted">${icon('note', 14)}<span><b>${fmtDate(h.date, 'short')} notu:</b> ${esc(noteOf(h))}</span></div>` : ''}
        <div class="svc-h">Neden?</div>
        <div class="svc-types two">
          ${STOP_REASONS.map((t) => `<button type="button" class="svc-type${reason === t ? ' on' : ''}" data-role="reason" data-value="${esc(t)}"><span>${esc(t)}</span></button>`).join('')}
          <button type="button" class="svc-type other" data-role="reason" data-value=""><span>Başka bir sebep…</span></button>
        </div>
        <div class="svc-sec" data-role="other" hidden>${field('Sebep', 'reason', '', { placeholder: 'Örn. taşındı' })}</div>
      </div>`,
    foot: `<button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">${icon('power', 14)}Takibi kapat</button>`,
  });
  const other = wrap.querySelector('[data-role=other]');
  const input = wrap.querySelector('[name=reason]');
  wrap.querySelectorAll('[data-role=reason]').forEach((b) => b.addEventListener('click', () => {
    wrap.querySelectorAll('[data-role=reason]').forEach((x) => x.classList.toggle('on', x === b));
    reason = b.dataset.value;
    other.hidden = !b.classList.contains('other');
    if (!other.hidden) setTimeout(() => input?.focus(), 30);
  }));
  wrap.querySelector('[data-role=save]').addEventListener('click', () => {
    const why = other.hidden ? reason : input.value.trim();
    closeSheet(wrap);
    withUndo(() => stopTracking(c, r, why), `${c.name} · takip kapatıldı`);
  });
}

function openOffReview() {
  const list = offCandidates().map((c) => ({ c, h: offHint(c), on: true }));
  if (!list.length) return;
  const wrap = openSheet({
    title: 'Takibi kapatılacak müşteriler',
    size: 'wide',
    body: '',
    foot: `<span class="hint" style="margin:0">Hatırlatmaları kaldırılır, sebep geçmişlerine yazılır.</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button>
           <button class="btn btn-primary" data-role="save"></button>`,
  });
  const btn = wrap.querySelector('[data-role=save]');
  const draw = () => {
    wrap.querySelector('.sheet-body').innerHTML = `<div class="imp-list">${list.map((x, i) => `
      <button type="button" class="imp-row ${x.on ? 'on' : ''}" data-i="${i}">
        <span class="imp-check">${x.on ? icon('check', 12, 3) : ''}</span>
        <span class="imp-main">
          <span class="imp-name">${esc(x.c.name)}</span>
          <span class="imp-sub">${fmtDate(x.h.date, 'short')} · ${esc(noteOf(x.h))}</span>
        </span>
        <span class="imp-state">${esc(offReason(x.h.text))}</span>
      </button>`).join('')}</div>`;
    wrap.querySelectorAll('.imp-row').forEach((b) => b.addEventListener('click', () => { list[b.dataset.i].on = !list[b.dataset.i].on; draw(); }));
    const n = list.filter((x) => x.on).length;
    btn.disabled = !n;
    btn.textContent = n ? `${n} müşterinin takibini kapat` : 'Seçili müşteri yok';
  };
  draw();
  btn.addEventListener('click', () => {
    const picked = list.filter((x) => x.on);
    closeSheet(wrap);
    withUndo(() => picked.forEach(({ c, h }) => stopTracking(c, mainReminder(c), offReason(h.text))), `${picked.length} müşterinin takibi kapatıldı`);
  });
}

function resumeTracking(cid) {
  const c = findC(cid);
  if (!c) return;
  withUndo(() => {
    delete c.serviceOff;
    const m = serviceMonths() || 6;
    if (!mainReminder(c)) (c.reminders = c.reminders || []).push({ id: uid(), preset: 'filtre', title: 'Filtre değişimi', months: m, nextDate: addMonths(todayISO(), m), lastDone: null });
  }, 'Bakım takibi yeniden açıldı');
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
  S.settings = { ...DEFAULT_SETTINGS, ...(S.settings.company ? { company: S.settings.company } : {}), ...(S.settings.offer ? { offer: S.settings.offer } : {}) };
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
  'verify-customer': (el) => {
    const c = findC(el.dataset.id);
    if (c) withUndo(() => markVerified(c), `${c.name} · kontrol edildi`);
  },
  'stop-reminder': (el) => openStopSheet(el.dataset.cid, el.dataset.rid),
  'review-offs': () => openOffReview(),
  'resume-tracking': (el) => resumeTracking(el.dataset.cid),
  'add-reminder': (el) => openReminderSheet(el.dataset.cid),
  'edit-reminder': (el) => openReminderSheet(el.dataset.cid, el.dataset.rid),
  'add-log': (el) => openServiceSheet(el.dataset.id),
  'new-service': () => openServiceSheet(),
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
  'add-payment': () => openPaymentSheet(),
  'edit-payment': (el) => openPaymentSheet(el.dataset.id),
  'collect-payment': (el) => openCollectSheet(el.dataset.id),
  'whatsapp-payment': (el) => {
    const c = findC(el.dataset.id);
    if (!c?.phone) return;
    const amount = owedOf(c);
    const text = `Merhaba ${c.name.split(' ')[0]}, ${amount ? `${fmtMoney(amount)} tutarındaki` : 'bekleyen'} ödemenizi hatırlatmak istedim. Uygun olduğunuzda iletebilir misiniz? Teşekkürler.`;
    api.openExternal(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(text)}`);
  },
  mail: (el) => { const c = findC(el.dataset.id); if (c?.email) api.openExternal(`mailto:${c.email}`); },
  map: (el) => {
    const c = findC(el.dataset.id);
    if (!c) return;
    // Kayıtlı koordinat varsa adres araması yerine tam o noktaya gidilir
    const q = c.location || [c.address, c.district, c.city].filter(Boolean).join(', ');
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
      S.offers = res.offers || [];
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
  'imp-months': (el) => {
    const wrap = el.closest('.sheet-backdrop');
    const imp = wrap._imp;
    imp.months = Number(el.dataset.value);
    imp.plan = buildImportPlan(imp.records, imp.months, imp.plan);
    const top = wrap.querySelector('.imp-list').scrollTop;
    renderImportSheet(wrap);
    wrap.querySelector('.imp-list').scrollTop = top;
  },
  'confirm-import-pdf': (el) => applyPdfImport(el.closest('.sheet-backdrop')),
  'open-folder': () => api.openDataFolder(),
  'check-update': () => promptUpdate(),
  'close-sheet': (el) => closeSheet(el.closest('.sheet-backdrop')),
  'save-customer': () => saveCustomer(),
  'form-pay': (el) => {
    S.form.payment = el.dataset.value;
    S.form.wrap.querySelectorAll('[data-owing]').forEach((x) => { x.style.display = isOwing(S.form) ? '' : 'none'; });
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
    if (S.view === 'offers') render();
    else if (S.view !== 'customers') { S.filter = 'all'; go('customers', false); } else render();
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
  if (k === 'k' && !sheetOpen) { e.preventDefault(); openServiceSheet(S.view === 'customers' ? S.selectedId : null); }
  if (k === 't' && !sheetOpen) { e.preventDefault(); openOfferEditor(null, S.view === 'customers' ? S.selectedId : null); }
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
  S.offers = res.data.offers || [];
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

// Diğer betikler (offers.js) yüklendikten sonra başla
document.addEventListener('DOMContentLoaded', init);
