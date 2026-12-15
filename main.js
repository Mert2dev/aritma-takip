const { app, BrowserWindow, ipcMain, Notification, Tray, Menu, nativeTheme, shell, dialog, nativeImage, globalShortcut, screen, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const { parsePdf } = require('./pdf-import');
const { parseTable } = require('./table-import');

const APP_ID = 'com.aritmatakip.app';
app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);
app.setPath('userData', path.join(app.getPath('appData'), 'AritmaTakip'));

const DATA_DIR = app.getPath('userData');
const PROFILES_FILE = path.join(DATA_DIR, 'profiller.json');
// Aktif profilin dosyaları; hiç profil yoksa null (hiçbir yere yazılmaz).
let DATA_FILE = null;
let BACKUP_DIR = null;
const ICON = path.join(__dirname, 'build', 'icon.png');
const CHECK_EVERY_MS = 30 * 60 * 1000;
// GitHub şifresiz isteklere saatte 60 hak tanır; aynı ağdaki iki bilgisayar için 10 dakika rahat yeter.
const UPDATE_EVERY_MS = 10 * 60 * 1000;
// Yeni sürümler bu GitHub deposunun "Releases" bölümünden alınır.
const REPO = require('./package.json').githubRepo;
const INSTALLER_RE = /^AritmaTakip-Kurulum-(\d+)\.(\d+)\.(\d+)\.exe$/i;

const DEFAULT_SETTINGS = { theme: 'light', notifyDaysBefore: 7, serviceMonths: 6, startAtLogin: false, closeToTray: true };

let data;
let profiles = { list: [], activeId: null, chosen: false };
let skipSplash = false;
let win = null;
let tray = null;
let quitting = false;
const liveNotifications = new Set();
const noteWins = new Map();
let noteSaveTimer = null;

// ---------- Tarih yardımcıları ----------
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayISO = () => toISO(new Date());
const daysUntil = (iso) => Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000);
const fmtDate = (iso) => parseISO(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

// ---------- Profiller ----------
// Her profilin verisi ayrıdır. Profillerden önceki veriyi devralan profil onu yerinden taşımaz:
// "legacy" profili doğrudan eski veriler.json ve yedekler klasörünü kullanır.
const profileDir = (p) => (p.legacy ? DATA_DIR : path.join(DATA_DIR, 'profiller', p.id));
const activeProfile = () => profiles.list.find((p) => p.id === profiles.activeId) || null;

function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function loadProfiles() {
  try {
    const raw = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8'));
    if (Array.isArray(raw.list)) return raw;
  } catch { /* henüz profil yok */ }
  return { list: [], activeId: null, chosen: false };
}

// Aktif profilin verisini belleğe alır.
function openProfileData() {
  const p = activeProfile();
  DATA_FILE = p ? path.join(profileDir(p), 'veriler.json') : null;
  BACKUP_DIR = p ? path.join(profileDir(p), 'yedekler') : null;
  data = loadData();
  try { dailyBackup(); } catch (e) { console.error('Yedek alınamadı', e); }
}

function selectProfile(id) {
  if (!profiles.list.some((p) => p.id === id)) throw new Error('Profil bulunamadı');
  const changed = profiles.activeId !== id;
  if (changed) {
    // Bekleyen kayıtlar eski profile yazılsın, notları kapansın
    clearTimeout(noteSaveTimer);
    writeData();
    for (const w of noteWins.values()) { w.removing = true; w.destroy(); }
    noteWins.clear();
  }
  profiles.activeId = id;
  profiles.chosen = true;
  writeJSON(PROFILES_FILE, profiles);
  if (changed) {
    openProfileData();
    applySettings();
    applyWindowTheme(data.settings.theme);
    restoreNotes();
    setTimeout(() => checkAll(), 4000);
  }
  return changed;
}

function createProfile(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!clean) throw new Error('Profil adı boş olamaz.');
  const key = (s) => s.toLocaleLowerCase('tr-TR');
  if (profiles.list.some((p) => key(p.name) === key(clean))) throw new Error('Bu adda bir profil zaten var.');
  const p = { id: `p-${Date.now().toString(36)}`, name: clean };
  // Tema gibi ayarlar o anki profilden devralınır
  writeJSON(path.join(profileDir(p), 'veriler.json'), { customers: [], offers: [], settings: data.settings, notified: {}, notes: [] });
  profiles.list.push(p);
  writeJSON(PROFILES_FILE, profiles);
  return p.id;
}

// ---------- Veri ----------
function loadData() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return {
      customers: Array.isArray(raw.customers) ? raw.customers : [],
      offers: Array.isArray(raw.offers) ? raw.offers : [],
      settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
      notified: raw.notified || {},
      notes: Array.isArray(raw.notes) ? raw.notes : [],
    };
  } catch {
    return { customers: [], offers: [], settings: { ...DEFAULT_SETTINGS }, notified: {}, notes: [] };
  }
}

function writeData() {
  if (DATA_FILE) writeJSON(DATA_FILE, data);
}

// Her gün ilk açılışta bir kopya alır, son 30 kopyayı saklar.
function dailyBackup() {
  if (!DATA_FILE || !fs.existsSync(DATA_FILE)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const target = path.join(BACKUP_DIR, `veriler-${todayISO()}.json`);
  if (!fs.existsSync(target)) fs.copyFileSync(DATA_FILE, target);
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('veriler-')).sort();
  files.slice(0, Math.max(0, files.length - 30)).forEach((f) => fs.unlinkSync(path.join(BACKUP_DIR, f)));
}

function displayName() {
  const raw = (os.userInfo().username || process.env.USERNAME || 'Kullanıcı').trim();
  return raw.charAt(0).toLocaleUpperCase('tr-TR') + raw.slice(1);
}

// ---------- Pencere ----------
function createWindow(startHidden) {
  win = new BrowserWindow({
    width: 1260,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(data?.settings?.theme),
    show: false,
    icon: ICON,
    title: 'Arıtma Takip',
    backgroundColor: bgColor(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.on('close', (e) => {
    if (!quitting && data.settings.closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
}

function showWindow() {
  if (!win) createWindow(false);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Arıtma Takip');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Arıtma Takip\'i aç', click: showWindow },
    { label: 'Yeni yapışkan not  (Ctrl+Alt+N)', click: createNote },
    { label: 'Hatırlatmaları kontrol et', click: () => { if (!checkAll(true)) notify('Her şey yolunda', 'Yaklaşan ya da geciken hatırlatma yok.'); } },
    { label: 'Güncellemeleri denetle', click: promptUpdateInWindow },
    { type: 'separator' },
    { label: `Sürüm ${app.getVersion()}`, enabled: false },
    { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

// Tema yalnızca elle seçilir (açık/koyu); Windows teması takip edilmez.
const themeOf = (t) => (t === 'dark' ? 'dark' : 'light');
const bgColor = () => (themeOf(data?.settings?.theme) === 'dark' ? '#1e1e20' : '#f5f5f7');
// Windows'un kendi küçült/büyüt/kapat düğmeleri; zemin saydam, simge rengi temaya göre.
const titleBarColors = (theme) => ({
  color: 'rgba(0, 0, 0, 0)',
  symbolColor: themeOf(theme) === 'dark' ? '#f5f5f7' : '#1d1d1f',
  height: 32,
});

function applySettings() {
  nativeTheme.themeSource = themeOf(data.settings.theme);
  const args = app.isPackaged ? ['--hidden'] : [path.resolve(process.argv[1] || '.'), '--hidden'];
  app.setLoginItemSettings({ openAtLogin: !!data.settings.startAtLogin, path: process.execPath, args });
}

// ---------- Bildirimler ----------
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON });
  liveNotifications.add(n);
  n.on('click', () => { showWindow(); onClick?.(); });
  n.on('close', () => liveNotifications.delete(n));
  n.show();
  setTimeout(() => liveNotifications.delete(n), 10 * 60 * 1000);
}

function describe(d, iso) {
  if (d < 0) return `${-d} gün gecikti (${fmtDate(iso)})`;
  if (d === 0) return 'Bugün yapılması gerekiyor';
  if (d === 1) return 'Yarın yapılması gerekiyor';
  return `${d} gün sonra · ${fmtDate(iso)}`;
}

// force=true: daha önce bildirilmiş olsa da yaklaşan her şeyi tekrar gösterir.
function checkReminders(force = false) {
  const before = Number(data.settings.notifyDaysBefore ?? 7);
  const today = todayISO();
  const items = [];

  for (const c of data.customers) {
    for (const r of c.reminders || []) {
      if (!r.nextDate) continue;
      const d = daysUntil(r.nextDate);
      if (d > before) continue;
      const stage = d < 0 ? `gecikti:${today}` : d === 0 ? 'bugun' : 'yaklasiyor';
      const key = `${r.id}|${r.nextDate}|${stage}`;
      if (!force && data.notified[key]) continue;
      data.notified[key] = today;
      items.push({ c, r, d });
    }
  }

  // 60 günden eski bildirim kayıtlarını temizle
  for (const [k, v] of Object.entries(data.notified)) {
    if (daysUntil(v) < -60) delete data.notified[k];
  }

  if (!items.length) return 0;
  writeData();
  items.sort((a, b) => a.d - b.d);

  if (items.length === 1) {
    const { c, r, d } = items[0];
    notify(`${c.name} · ${r.title}`, describe(d, r.nextDate), () => win?.webContents.send('navigate', 'customer', c.id));
  } else {
    const late = items.filter((x) => x.d < 0).length;
    const title = late ? `${items.length} hatırlatma · ${late} tanesi gecikti` : `${items.length} hatırlatma yaklaşıyor`;
    const names = items.slice(0, 3).map((x) => `${x.c.name} – ${x.r.title}`).join('\n');
    const more = items.length > 3 ? `\n+${items.length - 3} hatırlatma daha` : '';
    notify(title, names + more, () => win?.webContents.send('navigate', 'reminders'));
  }
  return items.length;
}

// Bekleyen ödemeler: tarihi gelen gün ve geciktikçe her gün bir kez haber verilir.
function checkPayments(force = false) {
  const today = todayISO();
  const items = [];
  for (const c of data.customers) {
    if (!['pending', 'installment'].includes(c.payment) || !c.payDate) continue;
    const d = daysUntil(c.payDate);
    if (d > 0) continue;
    const key = `odeme:${c.id}|${c.payDate}|${today}`;
    if (!force && data.notified[key]) continue;
    data.notified[key] = today;
    items.push({ c, d });
  }
  if (!items.length) return 0;
  writeData();
  items.sort((a, b) => a.d - b.d);
  const open = () => win?.webContents.send('navigate', 'payments');
  const when = (d) => (d < 0 ? `${-d} gün gecikti` : 'bugün bekleniyor');
  if (items.length === 1) {
    const { c, d } = items[0];
    notify(`${c.name} · Bekleyen ödeme`, `Ödeme ${when(d)}${c.payNote ? ` · ${c.payNote}` : ''}`, open);
  } else {
    const more = items.length > 3 ? `\n+${items.length - 3} ödeme daha` : '';
    notify(`${items.length} bekleyen ödeme`, items.slice(0, 3).map((x) => `${x.c.name} – ${when(x.d)}`).join('\n') + more, open);
  }
  return items.length;
}

const checkAll = (force = false) => checkReminders(force) + checkPayments(force);

// ---------- Güncelleme ----------
// Yeni sürümler GitHub'da "AritmaTakip-Kurulum-x.y.z.exe" dosyası olan bir sürüm (release) olarak yayınlanır.
function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

async function findUpdate() {
  const current = app.getVersion();
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { status: 'none', current, latest: null };
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const release = await res.json();
    for (const asset of release.assets || []) {
      const m = asset.name.match(INSTALLER_RE);
      if (!m) continue;
      const latest = m.slice(1, 4).map(Number).join('.');
      if (compareVersions(latest, current) <= 0) return { status: 'none', current, latest };
      return { status: 'available', current, latest, asset };
    }
    return { status: 'none', current, latest: null };
  } catch (e) {
    console.error('Güncelleme denetlenemedi', e);
    return { status: 'error', current, message: 'Güncelleme denetlenemedi. İnternet bağlantını kontrol et.' };
  }
}

// Kurulum dosyasını geçici klasöre indirir; eksik ya da bozuk inen dosya çalıştırılmaz.
async function download(asset) {
  const res = await net.fetch(asset.browser_download_url, { signal: AbortSignal.timeout(15 * 60 * 1000) });
  if (!res.ok) throw new Error(`İndirme başarısız: ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  const sha = `sha256:${crypto.createHash('sha256').update(buffer).digest('hex')}`;
  if (buffer.length !== asset.size || (asset.digest && asset.digest !== sha)) throw new Error('İnen dosya bozuk');
  const local = path.join(app.getPath('temp'), path.basename(asset.name));
  await fs.promises.writeFile(local, buffer);
  return local;
}

// Düğmeye basılması ile otomatik kurulum aynı ana denk gelirse dosya iki kez indirilmesin.
let installing = null;
function installUpdate(beforeRun) {
  installing ||= runInstall(beforeRun).finally(() => { installing = null; });
  return installing;
}

async function runInstall(beforeRun) {
  const u = await findUpdate();
  if (u.status !== 'available') return u;
  if (!app.isPackaged) return { status: 'error', message: 'Geliştirme modunda güncelleme kurulmaz, kurulu uygulamada dene.' };

  // Güncellemeden önce verilerin bir kopyası
  if (DATA_FILE && fs.existsSync(DATA_FILE)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `guncelleme-oncesi-${u.current}.json`));
  }
  let local;
  try {
    local = await download(u.asset);
  } catch (e) {
    console.error('Güncelleme indirilemedi', e);
    return { status: 'error', message: 'Güncelleme indirilemedi. İnternet bağlantını kontrol edip tekrar dene.' };
  }
  beforeRun?.(u.latest);

  // Sessiz kurulum: aynı klasöre kurar, bitince uygulamayı yeniden açar
  spawn(local, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => { quitting = true; app.quit(); }, 600);
  return { status: 'installing', latest: u.latest };
}

function promptUpdateInWindow() {
  showWindow();
  const send = () => win.webContents.send('update:prompt');
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(send, 3000));
  else send();
}

// Yeni sürüm bulunca sormadan kurar. Pencere o an önündeyse kullanıcıyı bölmemek için
// pencere arka plana geçene (ya da tepsiye inene) kadar bekler.
// Aynı sürüm bir kez denenip kurulamadıysa tekrar tekrar kapanmasın diye denenen sürüm not edilir.
const AUTO_TRIED_FILE = path.join(DATA_DIR, 'otomatik-guncelleme.txt');
let pendingAutoInstall = false;
async function autoInstall() {
  const u = await findUpdate();
  if (u.status !== 'available') return;
  try { if (fs.readFileSync(AUTO_TRIED_FILE, 'utf8').trim() === u.latest) return; } catch { /* hiç denenmemiş */ }
  // İndirme başarısız olursa sürüm not edilmez, sonraki kontrolde yeniden denenir
  await installUpdate((version) => fs.writeFileSync(AUTO_TRIED_FILE, version, 'utf8'));
}
const runAutoInstall = () => autoInstall().catch((e) => console.error('Güncelleme kurulamadı', e));
async function autoCheckUpdate() {
  if (pendingAutoInstall || (await findUpdate()).status !== 'available' || pendingAutoInstall) return;
  const busy = () => win && !win.isDestroyed() && win.isVisible() && win.isFocused();
  if (!busy()) { runAutoInstall(); return; }
  pendingAutoInstall = true;
  const go = () => {
    win.off('blur', go); win.off('hide', go);
    setTimeout(() => {
      pendingAutoInstall = false;
      if (!busy()) runAutoInstall();
    }, 1500);
  };
  win.on('blur', go); win.on('hide', go);
}

// ---------- Yapışkan notlar ----------
const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink', 'dark'];

function saveNotesSoon() {
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(() => { try { writeData(); } catch (e) { console.error('Not kaydedilemedi', e); } }, 400);
}

function noteOf(event) {
  for (const [id, w] of noteWins) if (w.webContents === event.sender) return data.notes.find((n) => n.id === id);
  return null;
}

function openNote(note) {
  const w = new BrowserWindow({
    x: note.x, y: note.y, width: note.w, height: note.h,
    minWidth: 160, minHeight: 120,
    frame: false, transparent: true, hasShadow: true,
    skipTaskbar: true, show: false,
    alwaysOnTop: note.pinned !== false,
    icon: ICON, title: 'Not',
    webPreferences: {
      preload: path.join(__dirname, 'preload-note.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    },
  });
  noteWins.set(note.id, w);
  w.loadFile(path.join(__dirname, 'src', 'note.html'));
  w.once('ready-to-show', () => w.showInactive());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());

  const keepBounds = () => {
    if (w.isDestroyed()) return;
    const b = w.getBounds();
    Object.assign(note, { x: b.x, y: b.y, w: b.width, h: b.height });
    saveNotesSoon();
  };
  w.on('moved', keepBounds);
  w.on('resized', keepBounds);
  // Notu yalnızca silme düğmesi kaldırır; Alt+F4 gibi kapatmalar yok sayılır.
  w.on('close', (e) => { if (!quitting && !w.removing) e.preventDefault(); });
  w.on('closed', () => noteWins.delete(note.id));
}

function createNote() {
  if (!DATA_FILE) { showWindow(); return; }
  const area = screen.getPrimaryDisplay().workArea;
  const offset = (data.notes.length % 8) * 28;
  const note = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: '', color: NOTE_COLORS[data.notes.length % 4], pinned: true,
    w: 240, h: 240,
    x: Math.max(area.x, area.x + area.width - 280 - offset),
    y: area.y + 40 + offset,
  };
  data.notes.push(note);
  writeData();
  openNote(note);
}

function restoreNotes() {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  for (const note of data.notes) {
    const visible = areas.some((a) => note.x < a.x + a.width - 40 && note.x + note.w > a.x + 40 && note.y >= a.y - 10 && note.y < a.y + a.height - 40);
    if (!visible) { note.x = areas[0].x + 60; note.y = areas[0].y + 60; }
    openNote(note);
  }
}

ipcMain.handle('note:get', (e) => noteOf(e) || null);
ipcMain.on('note:update', (e, patch) => {
  const note = noteOf(e);
  if (!note || !patch || typeof patch !== 'object') return;
  if (typeof patch.text === 'string') note.text = patch.text.slice(0, 20000);
  if (NOTE_COLORS.includes(patch.color)) note.color = patch.color;
  if (typeof patch.pinned === 'boolean') {
    note.pinned = patch.pinned;
    noteWins.get(note.id)?.setAlwaysOnTop(note.pinned);
  }
  saveNotesSoon();
});
ipcMain.on('note:delete', (e) => {
  const note = noteOf(e);
  if (!note) return;
  const w = noteWins.get(note.id);
  data.notes = data.notes.filter((n) => n.id !== note.id);
  writeData();
  if (w) { w.removing = true; w.destroy(); }
});
ipcMain.on('note:new', createNote);
ipcMain.on('note:new-from-main', createNote);

// ---------- IPC ----------
ipcMain.handle('app:init', () => {
  const skip = skipSplash;
  skipSplash = false;
  return {
    data: { customers: data.customers, offers: data.offers || [], settings: data.settings },
    user: displayName(),
    version: app.getVersion(),
    profiles: profiles.list.map(({ id, name, legacy }) => ({ id, name, legacy: !!legacy })),
    profileId: profiles.activeId,
    needsProfile: !profiles.chosen,
    skipSplash: skip,
  };
});

// Profil değişince arayüz baştan yüklenir; eski profilin verisi ekranda kalmaz.
ipcMain.handle('profile:select', (e, id) => {
  const changed = selectProfile(id);
  if (changed) {
    skipSplash = true;
    setImmediate(() => e.sender.reload());
  }
  return changed;
});
ipcMain.handle('profile:create', (_e, name) => createProfile(name));

ipcMain.handle('data:save', (_e, payload) => {
  if (!payload || !Array.isArray(payload.customers)) throw new Error('Geçersiz veri');
  // Profil değişirken geride kalan bir kayıt yanlış profile yazılmasın
  if (payload.profileId !== profiles.activeId || !DATA_FILE) return false;
  const prevLogin = data.settings.startAtLogin;
  const prevTheme = data.settings.theme;
  data.customers = payload.customers;
  if (Array.isArray(payload.offers)) data.offers = payload.offers;
  data.settings = { ...DEFAULT_SETTINGS, ...(payload.settings || {}) };
  writeData();
  if (prevLogin !== data.settings.startAtLogin || prevTheme !== data.settings.theme) applySettings();
  return true;
});

ipcMain.handle('theme:set', (_e, theme) => applyWindowTheme(theme));

function applyWindowTheme(theme) {
  nativeTheme.themeSource = themeOf(theme);
  win?.setBackgroundColor(themeOf(theme) === 'dark' ? '#1e1e20' : '#f5f5f7');
  win?.setTitleBarOverlay(titleBarColors(theme));
}

ipcMain.handle('open:external', (_e, url) => {
  if (typeof url === 'string' && /^(https:|tel:|mailto:)/i.test(url)) return shell.openExternal(url);
});

ipcMain.handle('data:export', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Yedek kaydet',
    defaultPath: path.join(app.getPath('documents'), `aritma-yedek-${todayISO()}.json`),
    filters: [{ name: 'Yedek dosyası', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, JSON.stringify({ app: 'aritma-takip', exportedAt: new Date().toISOString(), customers: data.customers, offers: data.offers || [], settings: data.settings }, null, 2), 'utf8');
  return true;
});

ipcMain.handle('data:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Yedekten geri yükle',
    properties: ['openFile'],
    filters: [{ name: 'Yedek dosyası', extensions: ['json'] }],
  });
  if (canceled || !filePaths[0]) return null;
  const raw = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
  if (!Array.isArray(raw.customers)) throw new Error('Bu dosya bir Arıtma Takip yedeği değil.');
  if (!DATA_FILE) throw new Error('Önce bir profil seç.');
  if (fs.existsSync(DATA_FILE)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `geri-yukleme-oncesi-${Date.now()}.json`));
  }
  data.customers = raw.customers;
  data.offers = Array.isArray(raw.offers) ? raw.offers : [];
  data.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  writeData();
  applySettings();
  return { customers: data.customers, offers: data.offers, settings: data.settings };
});

ipcMain.handle('data:importFile', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Müşteri / servis listesini içe aktar',
    properties: ['openFile'],
    filters: [
      { name: 'PDF, Excel veya CSV', extensions: ['pdf', 'xlsx', 'csv'] },
      { name: 'Tüm dosyalar', extensions: ['*'] },
    ],
  });
  if (canceled || !filePaths[0]) return null;
  const ext = path.extname(filePaths[0]).toLowerCase();
  if (ext === '.xls') throw new Error('Eski .xls biçimi desteklenmiyor. Excel\'de "Farklı kaydet" ile .xlsx yapıp tekrar dene.');
  if (!['.pdf', '.xlsx', '.csv'].includes(ext)) throw new Error('Desteklenen dosya türleri: PDF, Excel (.xlsx) ve CSV.');
  const buffer = fs.readFileSync(filePaths[0]);
  const records = ext === '.pdf' ? await parsePdf(buffer) : await parseTable(buffer, ext);
  if (!records.length) throw new Error('Bu dosyada tanınan müşteri ya da servis kaydı bulunamadı.');
  return { file: path.basename(filePaths[0]), records };
});

// ---------- Teklif ----------
// Teklif sayfası (HTML) gizli bir pencerede açılıp A4 PDF'e çevrilir; betik çalıştırılmaz.
async function offerToPdf(html) {
  const fontDir = pathToFileURL(path.join(__dirname, 'src', 'fonts')).href;
  const tmp = path.join(os.tmpdir(), `aritma-teklif-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, String(html).replace(/__FONT_DIR__/g, fontDir), 'utf8');
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await w.loadFile(tmp);
    return await w.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:7.5px;color:#9a9aa0;text-align:right;padding:0 14mm;font-family:Segoe UI,sans-serif">Sayfa <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    w.destroy();
    fs.rm(tmp, { force: true }, () => {});
  }
}

const safeFileName = (s) => String(s || 'teklif').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'teklif';

// mode: 'save' → konum sorulur ve kaydedilir; 'preview' → geçici dosyaya yazılıp varsayılan PDF görüntüleyicide açılır (oradan yazdırılır).
ipcMain.handle('offer:pdf', async (_e, { html, fileName, mode }) => {
  const pdf = await offerToPdf(html);
  let target;
  if (mode === 'save') {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Teklifi PDF olarak kaydet',
      defaultPath: path.join(app.getPath('documents'), `${safeFileName(fileName)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return false;
    target = filePath;
  } else {
    // Görüntüleyicide açık kalan önceki önizleme dosyası kilitli olabilir; her seferinde yeni ad
    target = path.join(os.tmpdir(), `${safeFileName(fileName)}-onizleme-${Date.now().toString(36)}.pdf`);
  }
  fs.writeFileSync(target, pdf);
  const err = await shell.openPath(target);
  if (err && mode !== 'save') throw new Error('PDF açılamadı: ' + err);
  return true;
});

// Teklif antedindeki logo; veri olarak (data URL) ayarlarda saklanır.
ipcMain.handle('company:logo', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Logo seç',
    properties: ['openFile'],
    filters: [{ name: 'Resim', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  if (canceled || !filePaths[0]) return null;
  const buf = fs.readFileSync(filePaths[0]);
  if (buf.length > 1.5 * 1024 * 1024) throw new Error('Logo en fazla 1,5 MB olabilir.');
  const ext = path.extname(filePaths[0]).slice(1).toLowerCase();
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
});

ipcMain.handle('data:folder', () => shell.openPath(activeProfile() ? profileDir(activeProfile()) : DATA_DIR));

ipcMain.handle('update:check', () => findUpdate());
ipcMain.handle('update:install', () => installUpdate());
ipcMain.handle('notify:test', () => notify('Bildirimler çalışıyor', 'Hatırlatma zamanı yaklaştığında sana böyle haber vereceğim.'));
ipcMain.handle('notify:check', () => checkAll(true));

// ---------- Başlat ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    profiles = loadProfiles();
    openProfileData();
    applySettings();
    createWindow(process.argv.includes('--hidden'));
    createTray();
    restoreNotes();
    globalShortcut.register('CommandOrControl+Alt+N', createNote);
    setTimeout(() => checkAll(), 4000);
    setInterval(() => checkAll(), CHECK_EVERY_MS);
    // Pencere açıkken açılıştaki kontrolü arayüz yapar; arka planda başladıysa bildirimle haber ver.
    if (app.isPackaged) {
      setTimeout(autoCheckUpdate, 10000);
      setInterval(autoCheckUpdate, UPDATE_EVERY_MS);
    }
  });

  app.on('before-quit', () => { quitting = true; try { writeData(); } catch {} });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => {
    if (!data?.settings.closeToTray) app.quit();
  });
}
