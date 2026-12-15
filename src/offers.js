'use strict';

// ---------- Fiyat teklifleri ----------
// app.js'teki yardımcıları (S, esc, icon, uid, openSheet, toast…) kullanır; ondan sonra yüklenir.

const OFFER_STATUS = {
  draft: ['Taslak', 's-neutral'],
  sent: ['Gönderildi', 's-info'],
  accepted: ['Kabul edildi', 's-ok'],
  rejected: ['Reddedildi', 's-overdue'],
};
const CURRENCIES = [['TRY', '₺ TL'], ['USD', '$ USD'], ['EUR', '€ EUR']];
const CUR_SYMBOL = { TRY: '₺', USD: '$', EUR: '€' };
const VAT_RATES = [0, 1, 10, 20];
const UNITS = ['Adet', 'Takım', 'Set', 'Metre', 'm²', 'm³', 'kg', 'Litre', 'Saat', 'Gün', 'Götürü'];
const SYSTEM_TYPES = [
  'Ters ozmoz (RO) sistemi', 'Atık su arıtma tesisi', 'Paket atık su arıtma', 'Su yumuşatma sistemi', 'Demir-mangan giderme',
  'Ultrafiltrasyon (UF) sistemi', 'Deniz suyu arıtma (SWRO)', 'Proses suyu arıtma', 'İçme suyu arıtma', 'Gri su geri kazanım', 'Havuz filtrasyon',
];
const WATER_SOURCES = ['Şebeke suyu', 'Kuyu suyu', 'Deniz suyu', 'Yüzey suyu', 'Evsel atık su', 'Endüstriyel atık su'];
// Büyük sistem tekliflerinde sık kullanılan kalemler (hızlı ekle)
const OFFER_ITEMS = [
  ['Ters ozmoz (RO) ünitesi', 'Takım'], ['Multimedya kum filtresi', 'Adet'], ['Aktif karbon filtresi', 'Adet'],
  ['Su yumuşatma ünitesi', 'Takım'], ['Demir-mangan giderme filtresi', 'Adet'], ['Ultrafiltrasyon (UF) ünitesi', 'Takım'],
  ['Kartuş filtre grubu', 'Takım'], ['UV sterilizatör', 'Adet'], ['Dozaj pompası ve kimyasal tankı', 'Set'],
  ['Hidrofor / yükseltici pompa', 'Adet'], ['Ham su / temiz su deposu', 'Adet'], ['Elektrik ve otomasyon panosu', 'Adet'],
  ['Boru, vana ve bağlantı elemanları', 'Götürü'], ['Montaj ve devreye alma', 'Götürü'], ['Nakliye', 'Götürü'], ['Operatör eğitimi', 'Götürü'],
];
const OFFER_DEFAULTS = {
  validityDays: 15,
  vatRate: 20,
  currency: 'TRY',
  intro: 'Talebiniz doğrultusunda hazırladığımız fiyat teklifimizi bilgilerinize sunarız. Teklifimizin uygun karşılanacağını umar, iyi çalışmalar dileriz.',
  payment: '%50 sipariş ile peşin, kalanı teslimde',
  delivery: 'Sipariş onayından itibaren 30 iş günü',
  warranty: '2 yıl (sarf malzemeleri hariç)',
  installation: 'Montaj ve devreye alma fiyata dahildir',
  shipping: 'Nakliye fiyata dahildir',
  notes: '',
};

const company = () => S.settings.company || {};
const offerDefaults = () => ({ ...OFFER_DEFAULTS, ...(S.settings.offer || {}) });
const findOffer = (id) => S.offers.find((o) => o.id === id);
const openOfferCount = () => S.offers.filter((o) => o.status === 'sent' || o.status === 'draft').length;

// ---------- Sayı / para ----------
// "1.250,50", "1250,5" ve "1250.50" biçimlerini kabul eder.
function parseNum(v) {
  let s = String(v ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (!/^-?\d+\.\d{1,2}$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
const fmtNum = (n, max = 2) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: max ? 2 : 0, maximumFractionDigits: max }).format(n || 0);
const fmtQty = (n) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(n || 0);
const fmtCur = (n, cur = 'TRY') => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function offerTotals(o) {
  const lines = (o.items || []).filter((it) => it.type !== 'section');
  const subtotal = round2(lines.reduce((s, it) => s + round2((Number(it.qty) || 0) * (Number(it.price) || 0)), 0));
  const discount = round2(subtotal * (Number(o.discount) || 0) / 100);
  const net = round2(subtotal - discount);
  const vat = round2(net * (Number(o.vatRate) || 0) / 100);
  return { subtotal, discount, net, vat, total: round2(net + vat) };
}

// Tutarı yazıyla: 12.500,50 → "On İki Bin Beş Yüz Türk Lirası Elli Kuruş"
function amountInWords(n, cur = 'TRY') {
  const ones = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz'];
  const tens = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan'];
  const groups = ['', 'Bin', 'Milyon', 'Milyar', 'Trilyon'];
  const three = (x) => {
    const h = Math.floor(x / 100);
    const t = Math.floor((x % 100) / 10);
    const o = x % 10;
    return [h ? (h === 1 ? 'Yüz' : `${ones[h]} Yüz`) : '', tens[t], ones[o]].filter(Boolean).join(' ');
  };
  const words = (x) => {
    if (!x) return 'Sıfır';
    const parts = [];
    let g = 0;
    while (x > 0 && g < groups.length) {
      const chunk = x % 1000;
      if (chunk) parts.unshift(g === 1 && chunk === 1 ? 'Bin' : [three(chunk), groups[g]].filter(Boolean).join(' '));
      x = Math.floor(x / 1000);
      g += 1;
    }
    return parts.join(' ');
  };
  const [main, sub] = { TRY: ['Türk Lirası', 'Kuruş'], USD: ['Amerikan Doları', 'Sent'], EUR: ['Euro', 'Sent'] }[cur] || ['', ''];
  const whole = Math.floor(Math.abs(n) + 1e-9);
  const frac = Math.round((Math.abs(n) - whole) * 100);
  return `${words(whole)} ${main}${frac ? ` ${words(frac)} ${sub}` : ''}`;
}

// ---------- Kayıt ----------
function nextOfferNo(date = todayISO()) {
  const year = date.slice(0, 4);
  const re = new RegExp(`^TKL-${year}-(\\d+)$`);
  const max = S.offers.reduce((m, o) => { const x = re.exec(o.no || ''); return x ? Math.max(m, Number(x[1])) : m; }, 0);
  return `TKL-${year}-${String(max + 1).padStart(3, '0')}`;
}

function clientFromCustomer(c) {
  return {
    company: c.name || '', contact: '', phone: c.phone || '', email: c.email || '',
    address: [c.address, c.district].filter(Boolean).join(', '), city: c.city || '', taxOffice: '', taxNo: '',
  };
}

function newOffer(cid) {
  const d = offerDefaults();
  const c = cid && findC(cid);
  const date = todayISO();
  return {
    id: null, no: nextOfferNo(date), date, validUntil: addDays(date, Number(d.validityDays) || 15), status: 'draft',
    currency: d.currency, vatRate: Number(d.vatRate), discount: 0,
    customerId: c ? c.id : null,
    client: c ? clientFromCustomer(c) : { company: '', contact: '', phone: '', email: '', address: '', city: '', taxOffice: '', taxNo: '' },
    subject: '', project: { system: '', capacity: '', source: '', usage: '' },
    intro: d.intro,
    items: [{ id: uid(), type: 'item', name: '', desc: '', qty: 1, unit: 'Adet', price: 0 }],
    terms: { payment: d.payment, delivery: d.delivery, warranty: d.warranty, installation: d.installation, shipping: d.shipping },
    notes: d.notes,
  };
}

const isExpired = (o) => o.status === 'sent' && o.validUntil && o.validUntil < todayISO();

// ---------- Liste ekranı ----------
function filteredOffers() {
  const q = trLower(S.search.trim());
  let list = S.offers;
  if (q) list = list.filter((o) => trLower([o.no, o.client?.company, o.client?.contact, o.subject, o.project?.system, o.client?.city].join(' ')).includes(q));
  if (S.offerFilter !== 'all') list = list.filter((o) => o.status === S.offerFilter);
  return [...list].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.no || '').localeCompare(a.no || ''));
}

// Para birimleri karışık olabilir; özet kartlarında her biri ayrı yazılır.
function sumByCurrency(list) {
  const m = {};
  for (const o of list) m[o.currency || 'TRY'] = (m[o.currency || 'TRY'] || 0) + offerTotals(o).total;
  const parts = Object.entries(m).map(([cur, v]) => fmtCur(v, cur).replace(/,00(?=\D*$)/, ''));
  return parts.length ? parts.join(' + ') : fmtCur(0).replace(/,00(?=\D*$)/, '');
}

function viewOffers() {
  const list = filteredOffers();
  const by = (st) => S.offers.filter((o) => o.status === st);
  const decided = by('accepted').length + by('rejected').length;
  const rate = decided ? Math.round((by('accepted').length / decided) * 100) : null;

  const stat = (ic, cls, value, label, filter, small = false) => `
    <button class="card stat ${S.offerFilter === filter && filter !== 'all' ? 'picked' : ''}" data-action="offer-filter" data-value="${filter}">
      <div class="stat-icon ${cls}">${icon(ic, 18)}</div>
      <div><div class="stat-value ${small ? 'sm' : ''}">${value}</div><div class="stat-label">${label}</div></div>
    </button>`;
  const seg = (k, label) => {
    const n = k === 'all' ? 0 : by(k).length;
    return `<button class="${S.offerFilter === k ? 'on' : ''}" data-action="offer-filter" data-value="${k}">${label}${n ? ` <span class="n">${n}</span>` : ''}</button>`;
  };

  const rows = list.map((o, i) => {
    const t = offerTotals(o);
    const [stLabel, stCls] = OFFER_STATUS[o.status] || OFFER_STATUS.draft;
    const vd = o.validUntil ? daysUntil(o.validUntil) : null;
    let valid = '';
    if (o.status === 'sent' || o.status === 'draft') {
      valid = vd == null ? '' : vd < 0 ? `<span class="of-valid late">Süresi doldu</span>` : `<span class="of-valid">${vd === 0 ? 'Bugün bitiyor' : `${vd} gün geçerli`}</span>`;
    }
    return `
      <div class="of-row" style="--i:${Math.min(i, 14)}" data-action="open-offer" data-id="${o.id}">
        <div class="of-no"><b>${esc(o.no)}</b><span>${fmtDate(o.date, 'short')}</span></div>
        <div class="of-main">
          <div class="of-title">${esc(o.client?.company || 'Firma adı yok')}</div>
          <div class="of-sub">${esc([o.subject || o.project?.system, o.client?.city].filter(Boolean).join(' · ') || `${(o.items || []).filter((x) => x.type !== 'section').length} kalem`)}</div>
        </div>
        <div class="of-amt">${fmtCur(t.total, o.currency)}<span>KDV dahil</span></div>
        <div class="of-st"><span class="pill ${stCls}">${stLabel}</span>${valid}</div>
        <div class="of-acts">
          <button class="icon-btn sm" title="Önizle / yazdır" data-action="offer-preview" data-id="${o.id}">${icon('eye', 16)}</button>
          <button class="icon-btn sm" title="PDF olarak kaydet" data-action="offer-pdf" data-id="${o.id}">${icon('download', 15)}</button>
          <button class="icon-btn sm" title="Kopyasını oluştur (revizyon)" data-action="offer-copy" data-id="${o.id}">${icon('copy', 15)}</button>
          <button class="icon-btn sm danger" title="Sil" data-action="offer-delete" data-id="${o.id}">${icon('trash', 15)}</button>
        </div>
      </div>`;
  }).join('');

  const newBtn = `<button class="btn btn-primary" data-action="new-offer" title="Yeni teklif (Ctrl+T)">${icon('plus', 15, 2.2)}Yeni Teklif</button>`;
  const noCompany = !company().name;
  const html = `
    <div class="stagger">
      <div class="stats">
        ${stat('invoice', 'c-accent', S.offers.length, 'Toplam teklif', 'all')}
        ${stat('clock', 'c-orange', by('sent').length, 'Cevap bekleyen', 'sent')}
        ${stat('check', 'c-green', sumByCurrency(by('accepted')), 'Kabul edilen tutar', 'accepted', true)}
        ${stat('trend', 'c-purple', rate == null ? '—' : `%${rate}`, 'Kabul oranı', 'all')}
      </div>
      ${noCompany ? `<button class="off-banner" data-action="company-info">${icon('invoice', 15)}<span><b>Firma bilgilerini gir:</b> adın, logon, telefonun ve banka bilgilerin teklifin antedinde görünsün.</span><span class="go">Düzenle</span></button>` : ''}
      <div class="card of-card">
        <div class="card-head">
          <div class="seg">${seg('all', 'Tümü')}${seg('draft', 'Taslak')}${seg('sent', 'Gönderildi')}${seg('accepted', 'Kabul')}${seg('rejected', 'Red')}</div>
        </div>
        ${list.length ? `<div class="of-list stagger">${rows}</div>`
          : S.offers.length ? `<div class="list-empty">${S.search ? `“${esc(S.search)}” için sonuç yok.` : 'Bu filtrede teklif yok.'}</div>`
          : emptyState('invoice', 'Henüz teklif yok', 'Firma bilgileri, kalemler, fiyatlar ve ticari şartlarla düzenli bir fiyat teklifi hazırla; PDF olarak kaydet ya da yazdır.', newBtn)}
      </div>
    </div>`;
  return {
    html,
    sub: S.search ? `${list.length} sonuç` : S.offers.length ? `${S.offers.length} teklif · ${by('sent').length} cevap bekliyor` : 'Fiyat tekliflerini hazırla ve takip et',
    actions: `<button class="btn btn-secondary" data-action="company-info">${icon('sliders', 15)}Firma bilgilerim</button>${newBtn}`,
  };
}

// Müşteri detayında, o müşteriye verilmiş teklifler
function customerOffersSection(c) {
  const list = S.offers.filter((o) => o.customerId === c.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (!list.length) return '';
  return `
    <div class="d-section">
      <div class="section-title"><h4>Teklifler</h4><button class="btn btn-ghost btn-sm" data-action="new-offer" data-cid="${c.id}">${icon('plus', 14, 2.2)}Teklif ver</button></div>
      <div class="group">${list.map((o) => {
        const [l, cls] = OFFER_STATUS[o.status] || OFFER_STATUS.draft;
        return `
        <div class="rcard of-mini" data-action="open-offer" data-id="${o.id}">
          <div class="rcard-icon c-accent">${icon('invoice', 17)}</div>
          <div><div class="t">${esc(o.no)}${o.subject ? ` · ${esc(o.subject)}` : ''}</div><div class="s">${fmtDate(o.date)} · ${fmtCur(offerTotals(o).total, o.currency)}</div></div>
          <span class="pill ${cls}">${l}</span>
          <div class="acts"><button class="icon-btn sm" title="Önizle / yazdır" data-action="offer-preview" data-id="${o.id}">${icon('eye', 16)}</button></div>
        </div>`;
      }).join('')}</div>
    </div>`;
}

// ---------- Teklif formu ----------
const getPath = (obj, p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
const setPath = (obj, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((o, k) => (o[k] = o[k] || {}), obj)[last] = v; };

// Daha önce tekliflerde kullanılmış kalemler (ad → son birim ve fiyat)
function pastItems() {
  const m = new Map();
  [...S.offers].sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach((o) => (o.items || []).forEach((it) => {
    if (it.type !== 'section' && it.name?.trim()) m.set(trLower(it.name.trim()), { name: it.name.trim(), unit: it.unit, price: it.price, desc: it.desc, currency: o.currency });
  }));
  return m;
}

function openOfferEditor(id, cid = null) {
  const existing = id ? findOffer(id) : null;
  const o = existing ? clone(existing) : newOffer(cid);
  const past = pastItems();
  const d = offerDefaults();
  let dirty = false;

  const f = (label, path, { type = 'text', span = false, placeholder = '', list = '', required = false, attrs = '' } = {}) => `
    <div class="field ${span ? 'span-2' : ''}" data-field="${path}">
      <label>${label}${required ? ' <em>*</em>' : ''}</label>
      <input class="input" type="${type}" data-of="${path}" value="${esc(getPath(o, path) ?? '')}" placeholder="${esc(placeholder)}" ${list ? `list="${list}"` : ''} ${attrs}>
    </div>`;
  const ta = (label, path, rows = 2, placeholder = '', span = true) => `
    <div class="field ${span ? 'span-2' : ''}"><label>${label}</label><textarea class="input" data-of="${path}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(getPath(o, path) ?? '')}</textarea></div>`;

  const companyNames = [...new Set([...S.customers.map((c) => c.name), ...S.offers.map((x) => x.client?.company)].filter(Boolean))];

  const wrap = openSheet({
    title: existing ? `Teklif · ${o.no}` : 'Yeni Fiyat Teklifi',
    size: 'xwide',
    body: `
      <div class="of-form">
        <div class="form-section">
          <h5>Teklif bilgileri</h5>
          <div class="fields of-head">
            ${f('Teklif no', 'no', { required: true })}
            ${f('Teklif tarihi', 'date', { type: 'date' })}
            <div class="field" data-field="validUntil"><label>Geçerlilik tarihi</label><input class="input" type="date" data-of="validUntil" value="${esc(o.validUntil)}"><div class="of-quick">${[7, 15, 30, 60].map((n) => `<button type="button" data-role="valid" data-days="${n}">${n} gün</button>`).join('')}</div></div>
            <div class="field"><label>Para birimi</label><select class="input" data-of="currency">${CURRENCIES.map(([k, l]) => `<option value="${k}" ${o.currency === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field span-all"><label>Durum</label><div class="seg" data-role="status-seg">${Object.entries(OFFER_STATUS).map(([k, [l]]) => `<button type="button" class="${o.status === k ? 'on' : ''}" data-role="status" data-value="${k}">${l}</button>`).join('')}</div></div>
          </div>
        </div>

        <div class="form-section">
          <h5>Teklif verilen firma</h5>
          <div class="fields">
            ${f('Firma unvanı', 'client.company', { span: true, required: true, placeholder: 'Örn. ABC Gıda San. ve Tic. A.Ş. (kayıtlı müşterilerden de seçebilirsin)', list: 'dl-of-company' })}
            <datalist id="dl-of-company">${companyNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
            ${f('Yetkili kişi', 'client.contact', { placeholder: 'Örn. Mehmet Kaya – Satın Alma' })}
            ${f('Telefon', 'client.phone', { type: 'tel', placeholder: '0242 123 45 67' })}
            ${f('E-posta', 'client.email', { type: 'email', placeholder: 'satinalma@firma.com' })}
            ${f('İl', 'client.city', { list: 'dl-city' })}<datalist id="dl-city">${Object.keys(window.TR_ILLER).map((n) => `<option value="${n}">`).join('')}</datalist>
            ${f('Adres', 'client.address', { span: true, placeholder: 'Organize Sanayi Bölgesi, 5. Cadde No: 12…' })}
            ${f('Vergi dairesi', 'client.taxOffice')}
            ${f('Vergi no', 'client.taxNo', { attrs: 'inputmode="numeric"' })}
          </div>
          <div class="hint" data-role="cust-link"></div>
        </div>

        <div class="form-section">
          <h5>Proje / tesis bilgileri</h5>
          <div class="fields">
            ${f('Teklif konusu', 'subject', { span: true, placeholder: 'Örn. 50 m³/gün kapasiteli endüstriyel ters ozmoz sistemi' })}
            ${f('Sistem türü', 'project.system', { list: 'dl-of-system', placeholder: 'Seç veya yaz' })}<datalist id="dl-of-system">${SYSTEM_TYPES.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
            ${f('Kapasite', 'project.capacity', { placeholder: 'Örn. 2 m³/saat · 50 m³/gün' })}
            ${f('Ham su kaynağı', 'project.source', { list: 'dl-of-source', placeholder: 'Seç veya yaz' })}<datalist id="dl-of-source">${WATER_SOURCES.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
            ${f('Kullanım alanı', 'project.usage', { placeholder: 'Örn. Kazan besleme, proses, içme suyu' })}
            ${ta('Ön yazı', 'intro', 2, 'Teklifin başında görünecek kısa açıklama')}
          </div>
        </div>

        <div class="form-section">
          <h5>Teklif kalemleri</h5>
          <div class="of-items">
            <div class="of-ih"><span>#</span><span>Ürün / hizmet</span><span>Miktar</span><span>Birim</span><span>Birim fiyat</span><span class="r">Tutar</span><span></span></div>
            <div data-role="items"></div>
          </div>
          <datalist id="dl-of-items">${[...new Set([...past.values()].map((x) => x.name).concat(OFFER_ITEMS.map(([n]) => n)))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
          <datalist id="dl-of-units">${UNITS.map((u) => `<option value="${u}">`).join('')}</datalist>
          <div class="of-add">
            <button type="button" class="btn btn-secondary btn-sm" data-role="add-item">${icon('plus', 13, 2.4)}Kalem ekle</button>
            <button type="button" class="btn btn-ghost btn-sm" data-role="add-section">${icon('note', 13, 2)}Başlık ekle</button>
            <span class="of-add-l">Hızlı ekle:</span>
          </div>
          <div class="chips of-chips">${OFFER_ITEMS.map(([n, u]) => `<button type="button" class="chip plain" data-role="quick-item" data-name="${esc(n)}" data-unit="${esc(u)}">${esc(n)}</button>`).join('')}</div>

          <div class="of-totals" data-role="totals"></div>
        </div>

        <div class="form-section">
          <h5>Ticari şartlar</h5>
          <div class="fields">
            ${f('Ödeme şekli', 'terms.payment')}
            ${f('Teslim süresi', 'terms.delivery')}
            ${f('Garanti', 'terms.warranty')}
            ${f('Montaj / devreye alma', 'terms.installation')}
            ${f('Nakliye', 'terms.shipping', { span: true })}
            ${ta('Ek notlar', 'notes', 3, 'Örn. İnşai işler, elektrik bağlantısı ve drenaj hattı müşteri tarafından sağlanacaktır.')}
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-role="save-defaults" style="margin-top:8px">${icon('check', 13, 2.4)}Bu şartları yeni teklifler için varsayılan yap</button>
        </div>
      </div>`,
    foot: `${existing ? `<button class="btn btn-text-danger" data-role="delete">${icon('trash', 14)}Sil</button>` : ''}
           <span class="hint" style="margin:0">Ctrl + S ile kaydet</span><span class="spacer"></span>
           <button class="btn btn-secondary" data-role="preview">${icon('eye', 14)}Önizle / Yazdır</button>
           <button class="btn btn-secondary" data-role="pdf">${icon('download', 14)}PDF kaydet</button>
           <button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const q = (sel) => wrap.querySelector(sel);

  // --- Kalemler ---
  const lineNo = (idx) => o.items.slice(0, idx + 1).filter((x) => x.type !== 'section').length;
  const renderItems = (focusId, focusKey = 'name') => {
    q('[data-role=items]').innerHTML = o.items.length ? o.items.map((it, i) => {
      const move = `<span class="of-move">
          <button type="button" class="icon-btn sm" title="Yukarı taşı" data-role="up" data-id="${it.id}" ${i === 0 ? 'disabled' : ''}><svg class="i" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg></button>
          <button type="button" class="icon-btn sm danger" title="Kaldır" data-role="remove" data-id="${it.id}">${icon('x', 13)}</button>
        </span>`;
      if (it.type === 'section') {
        return `<div class="of-irow sec" data-item="${it.id}">
          <span class="of-n">${icon('note', 13, 2)}</span>
          <input class="input" data-it="name" value="${esc(it.name)}" placeholder="Başlık (örn. Ön arıtma ekipmanları)">
          ${move}
        </div>`;
      }
      return `<div class="of-irow" data-item="${it.id}">
        <span class="of-n">${lineNo(i)}</span>
        <div class="of-name">
          <input class="input" data-it="name" value="${esc(it.name)}" placeholder="Ürün ya da hizmet adı" list="dl-of-items">
          <input class="input of-desc" data-it="desc" value="${esc(it.desc)}" placeholder="Açıklama / teknik özellik (marka, model, kapasite…)">
        </div>
        <input class="input num" data-it="qty" value="${esc(fmtQty(it.qty))}" inputmode="decimal">
        <input class="input" data-it="unit" value="${esc(it.unit)}" list="dl-of-units">
        <div class="input-prefix"><span data-role="cur-sym">${CUR_SYMBOL[o.currency] || ''}</span><input class="input num" data-it="price" value="${it.price ? esc(fmtNum(it.price)) : ''}" inputmode="decimal" placeholder="0,00"></div>
        <span class="of-line" data-role="line">${fmtNum(round2((Number(it.qty) || 0) * (Number(it.price) || 0)))}</span>
        ${move}
      </div>`;
    }).join('') : '<div class="frem-empty" style="margin:10px 4px">Kalem yok. Aşağıdan ekleyebilirsin.</div>';
    if (focusId) setTimeout(() => wrap.querySelector(`[data-item="${focusId}"] [data-it=${focusKey}]`)?.focus(), 20);
    renderTotals();
  };

  const renderTotals = () => {
    const t = offerTotals(o);
    const cur = o.currency;
    q('[data-role=totals]').innerHTML = `
      <div class="of-trow"><span>Ara toplam</span><b>${fmtCur(t.subtotal, cur)}</b></div>
      <div class="of-trow"><span>İskonto <span class="of-pct"><input class="input" data-of="discount" value="${esc(fmtQty(o.discount))}" inputmode="decimal">%</span></span><b>${t.discount ? '−' + fmtCur(t.discount, cur) : fmtCur(0, cur)}</b></div>
      <div class="of-trow"><span>KDV <select class="input of-vat" data-of="vatRate">${VAT_RATES.map((r) => `<option value="${r}" ${Number(o.vatRate) === r ? 'selected' : ''}>%${r}</option>`).join('')}</select></span><b>${fmtCur(t.vat, cur)}</b></div>
      <div class="of-trow grand"><span>Genel toplam</span><b>${fmtCur(t.total, cur)}</b></div>
      <div class="of-words">${esc(amountInWords(t.total, cur))}</div>`;
  };
  // Yazarken yalnızca rakamlar güncellenir; inputlar yeniden çizilmez (imleç kaçmasın).
  const refreshNumbers = (row) => {
    if (row) {
      const it = o.items.find((x) => x.id === row.dataset.item);
      const cell = row.querySelector('[data-role=line]');
      if (it && cell) cell.textContent = fmtNum(round2((Number(it.qty) || 0) * (Number(it.price) || 0)));
    }
    const t = offerTotals(o);
    const cur = o.currency;
    const b = wrap.querySelectorAll('[data-role=totals] .of-trow b');
    if (b.length === 4) {
      b[0].textContent = fmtCur(t.subtotal, cur);
      b[1].textContent = t.discount ? '−' + fmtCur(t.discount, cur) : fmtCur(0, cur);
      b[2].textContent = fmtCur(t.vat, cur);
      b[3].textContent = fmtCur(t.total, cur);
      q('.of-words').textContent = amountInWords(t.total, cur);
    }
  };

  const syncCustLink = () => {
    const c = o.customerId && findC(o.customerId);
    q('[data-role=cust-link]').innerHTML = c ? `${icon('users', 12, 2)} Kayıtlı müşteri <b>${esc(c.name)}</b> ile ilişkili; teklif onun sayfasında da görünür.` : '';
  };

  // Firma adı kayıtlı bir müşteriyle ya da önceki bir teklifle eşleşirse boş alanlar doldurulur.
  const fillClient = () => {
    const name = trLower((o.client.company || '').trim());
    if (!name) return;
    const c = S.customers.find((x) => trLower(x.name.trim()) === name);
    const prev = [...S.offers].sort((a, b) => (b.date || '').localeCompare(a.date || '')).find((x) => trLower((x.client?.company || '').trim()) === name);
    const src = { ...(prev ? prev.client : {}), ...(c ? Object.fromEntries(Object.entries(clientFromCustomer(c)).filter(([, v]) => v)) : {}) };
    // Eşleşme yoksa mevcut bağlantı korunur (örn. müşteri adı resmi unvanla değiştirildiyse)
    if (c || prev?.customerId) o.customerId = c ? c.id : prev.customerId;
    for (const [k, v] of Object.entries(src)) {
      if (k === 'company' || !v || o.client[k]) continue;
      o.client[k] = v;
      const el = q(`[data-of="client.${k}"]`);
      if (el) el.value = v;
    }
    syncCustLink();
  };

  const addItem = (data = {}, type = 'item') => {
    const it = type === 'section' ? { id: uid(), type, name: data.name || '' } : { id: uid(), type, name: '', desc: '', qty: 1, unit: 'Adet', price: 0, ...data };
    // Kalemler tamamen boş tek bir satırsa onun yerine geçer
    const only = o.items.length === 1 && o.items[0].type === 'item' && !o.items[0].name && !o.items[0].price;
    if (only && type === 'item') o.items = [it];
    else if (only) o.items.unshift(it); // ilk başlık boş satırın üstüne gelsin
    else o.items.push(it);
    dirty = true;
    renderItems(it.id, data.name && type === 'item' ? 'price' : 'name');
  };

  // --- Olaylar ---
  wrap.addEventListener('click', (e) => {
    const el = e.target.closest('[data-role]');
    if (!el || el.disabled) return;
    const role = el.dataset.role;
    if (role === 'status') {
      o.status = el.dataset.value;
      dirty = true;
      wrap.querySelectorAll('[data-role=status]').forEach((b) => b.classList.toggle('on', b === el));
    } else if (role === 'valid') {
      o.validUntil = addDays(o.date || todayISO(), Number(el.dataset.days));
      q('[data-of=validUntil]').value = o.validUntil;
      dirty = true;
    } else if (role === 'add-item') addItem();
    else if (role === 'add-section') addItem({}, 'section');
    else if (role === 'quick-item') {
      const p = past.get(trLower(el.dataset.name));
      addItem({ name: el.dataset.name, unit: p?.unit || el.dataset.unit, price: p && p.currency === o.currency ? p.price : 0, desc: p?.desc || '' });
    } else if (role === 'remove') {
      o.items = o.items.filter((x) => x.id !== el.dataset.id);
      dirty = true;
      renderItems();
    } else if (role === 'up') {
      const i = o.items.findIndex((x) => x.id === el.dataset.id);
      if (i > 0) [o.items[i - 1], o.items[i]] = [o.items[i], o.items[i - 1]];
      dirty = true;
      renderItems();
    } else if (role === 'save-defaults') {
      S.settings.offer = { ...offerDefaults(), ...o.terms, notes: o.notes, intro: o.intro, vatRate: Number(o.vatRate), currency: o.currency };
      persist();
      toast('Varsayılan şartlar kaydedildi');
    } else if (role === 'save') save(true);
    else if (role === 'preview' || role === 'pdf') { if (save(false)) exportOffer(o.id, role === 'pdf' ? 'save' : 'preview'); }
    else if (role === 'delete') {
      dirty = false;
      closeSheet(wrap);
      deleteOffer(o.id);
    }
  });

  wrap.addEventListener('input', (e) => {
    const t = e.target;
    dirty = true;
    if (t.dataset.of) {
      const path = t.dataset.of;
      if (path === 'discount') { o.discount = Math.min(100, Math.max(0, parseNum(t.value))); refreshNumbers(); return; }
      if (path === 'vatRate') { o.vatRate = Number(t.value); refreshNumbers(); return; }
      setPath(o, path, t.value);
      if (path === 'currency') {
        wrap.querySelectorAll('[data-role=cur-sym]').forEach((s) => { s.textContent = CUR_SYMBOL[o.currency] || ''; });
        renderTotals();
      }
      if (path === 'client.company') {
        // Listeden seçilince (tam eşleşme) bilgileri doldur
        const exact = companyNames.some((n) => trLower(n) === trLower(t.value.trim()));
        if (exact) fillClient();
      }
      return;
    }
    const row = t.closest('[data-item]');
    if (!row) return;
    const it = o.items.find((x) => x.id === row.dataset.item);
    if (!it) return;
    const key = t.dataset.it;
    if (key === 'qty' || key === 'price') { it[key] = parseNum(t.value); refreshNumbers(row); return; }
    it[key] = t.value;
    if (key === 'name' && it.type === 'item') {
      // Daha önce kullanılan bir kalem seçildiyse birim ve fiyatı getir
      const p = past.get(trLower(t.value.trim()));
      if (p && !it.price) {
        it.unit = p.unit || it.unit;
        if (p.currency === o.currency) it.price = Number(p.price) || 0;
        if (!it.desc && p.desc) it.desc = p.desc;
        renderItems(it.id, 'qty');
      }
    }
  });

  // Sayılar odaktan çıkınca düzgün biçimde yazılır
  wrap.addEventListener('focusout', (e) => {
    const t = e.target;
    const row = t.closest?.('[data-item]');
    if (row && (t.dataset.it === 'qty' || t.dataset.it === 'price')) {
      const it = o.items.find((x) => x.id === row.dataset.item);
      if (it) t.value = t.dataset.it === 'qty' ? fmtQty(it.qty) : (it.price ? fmtNum(it.price) : '');
    }
    if (t.dataset?.of === 'discount') t.value = fmtQty(o.discount);
    if (t.dataset?.of === 'client.company') fillClient();
  });

  wrap.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); save(true); }
    // Son kalemin fiyatında Enter: yeni satır
    if (e.key === 'Enter' && e.target.dataset?.it) {
      e.preventDefault();
      const row = e.target.closest('[data-item]');
      if (row && row === wrap.querySelector('[data-role=items]').lastElementChild) addItem();
    }
  });

  wrap._guard = () => {
    if (!dirty) return true;
    confirmDialog({ title: 'Değişiklikler kaydedilmedi', message: 'Bu teklifte kaydetmediğin değişiklikler var. Kaydetmeden kapatılsın mı?', ok: 'Kaydetmeden kapat', danger: true })
      .then((ok) => { if (ok) { dirty = false; closeSheet(wrap); } });
    return false;
  };

  const shake = (path) => {
    const fl = q(`[data-field="${path}"]`);
    fl.classList.remove('error');
    void fl.offsetWidth;
    fl.classList.add('error');
    fl.querySelector('input')?.focus();
  };

  function save(close) {
    o.no = (o.no || '').trim();
    o.client.company = (o.client.company || '').trim().replace(/\s+/g, ' ');
    if (!o.no) { shake('no'); return false; }
    if (S.offers.some((x) => x.no === o.no && x.id !== o.id)) { shake('no'); toast('Bu teklif numarası başka bir teklifte kullanılıyor.'); return false; }
    if (!o.client.company) { shake('client.company'); return false; }
    o.items = o.items.filter((it) => (it.name || '').trim() || (it.type !== 'section' && (it.price || it.desc)));
    o.items.forEach((it) => { it.name = (it.name || '').trim(); if (it.desc != null) it.desc = it.desc.trim(); });
    const wasAccepted = existing?.status === 'accepted';
    const now = new Date().toISOString();
    if (o.id) {
      const i = S.offers.findIndex((x) => x.id === o.id);
      o.updatedAt = now;
      if (i >= 0) S.offers[i] = clone(o); else S.offers.push(clone(o));
    } else {
      o.id = uid();
      o.createdAt = now;
      S.offers.push(clone(o));
    }
    dirty = false;
    persist();
    if (close) {
      closeSheet(wrap);
      if (S.view !== 'offers' && S.view !== 'customers') go('offers'); else render();
      const acceptedNow = o.status === 'accepted' && !wasAccepted;
      if (acceptedNow && !o.customerId) {
        const id = o.id;
        toast(`${o.no} kabul edildi`, { label: 'Müşteri olarak ekle', run: () => offerToCustomer(id) });
      } else toast(existing ? 'Teklif güncellendi' : `${o.no} kaydedildi`);
    } else {
      if (!existing) wrap.querySelector('.sheet-head h2').textContent = `Teklif · ${o.no}`;
      renderItems();
      render();
    }
    return true;
  }

  renderItems();
  syncCustLink();
  setTimeout(() => q(o.client.company ? '[data-of=subject]' : '[data-of="client.company"]')?.focus(), 80);
}

function offerToCustomer(id) {
  const o = findOffer(id);
  if (!o) return;
  const t = offerTotals(o);
  const c = {
    id: uid(), createdAt: new Date().toISOString(),
    name: o.client.company, phone: o.client.phone || '', email: o.client.email || '',
    city: o.client.city || '', district: '', address: o.client.address || '', location: '',
    product: o.subject || o.project?.system || '', serial: '', installDate: '', warrantyYears: 2,
    price: o.currency === 'TRY' ? moneyInput(t.total) : '', payment: 'pending',
    notes: [o.client.contact && `Yetkili: ${o.client.contact}`, o.client.taxOffice && `VD: ${o.client.taxOffice} ${o.client.taxNo || ''}`.trim()].filter(Boolean).join('\n'),
    reminders: [],
    history: [{ id: uid(), date: todayISO(), kind: 'info', text: `${o.no} numaralı teklif kabul edildi — ${fmtCur(t.total, o.currency)}` }],
  };
  S.customers.push(c);
  o.customerId = c.id;
  persist();
  S.selectedId = c.id;
  S.filter = 'all';
  S.search = '';
  $('#search').value = '';
  go('customers');
  toast(`${c.name} müşterilere eklendi`);
}

function deleteOffer(id) {
  const o = findOffer(id);
  if (!o) return;
  withUndo(() => { S.offers = S.offers.filter((x) => x.id !== id); }, `${o.no} silindi`);
}

function copyOffer(id) {
  const src = findOffer(id);
  if (!src) return;
  const d = offerDefaults();
  const date = todayISO();
  const o = clone(src);
  Object.assign(o, { id: uid(), no: nextOfferNo(date), date, validUntil: addDays(date, Number(d.validityDays) || 15), status: 'draft', createdAt: new Date().toISOString() });
  delete o.updatedAt;
  o.items.forEach((it) => { it.id = uid(); });
  S.offers.push(o);
  persist();
  render();
  toast(`${src.no} kopyalandı → ${o.no}`, { label: 'Aç', run: () => openOfferEditor(o.id) });
}

// ---------- PDF ----------
async function exportOffer(id, mode) {
  const o = findOffer(id);
  if (!o) return;
  toast(mode === 'save' ? 'PDF hazırlanıyor…' : 'Önizleme açılıyor…');
  try {
    const name = `${o.no} ${o.client?.company || ''}`.trim();
    const ok = await api.offerPdf(offerHtml(o), name, mode);
    if (ok && mode === 'save') toast('PDF kaydedildi');
  } catch (e) {
    toast(String(e.message || e).replace(/^.*Error: /, ''));
  }
}

const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

function offerHtml(o) {
  const co = company();
  const t = offerTotals(o);
  const cur = o.currency || 'TRY';
  const money = (n) => fmtCur(n, cur);
  const kv = (rows) => rows.filter(([, v]) => v && String(v).trim()).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${nl2br(v)}</td></tr>`).join('');

  const clientRows = kv([
    ['Yetkili', o.client.contact], ['Adres', [o.client.address, o.client.city].filter(Boolean).join(' / ')],
    ['Telefon', o.client.phone && fmtPhone(o.client.phone)], ['E-posta', o.client.email],
    ['Vergi D. / No', [o.client.taxOffice, o.client.taxNo].filter(Boolean).join(' / ')],
  ]);
  const projectRows = kv([
    ['Konu', o.subject], ['Sistem', o.project?.system], ['Kapasite', o.project?.capacity],
    ['Ham su', o.project?.source], ['Kullanım', o.project?.usage],
  ]);

  let n = 0;
  const itemRows = (o.items || []).map((it) => {
    if (it.type === 'section') return `<tr class="sec"><td colspan="6">${esc(it.name)}</td></tr>`;
    n += 1;
    const line = round2((Number(it.qty) || 0) * (Number(it.price) || 0));
    return `<tr>
      <td class="c">${n}</td>
      <td><div class="nm">${esc(it.name)}</div>${it.desc ? `<div class="ds">${nl2br(it.desc)}</div>` : ''}</td>
      <td class="r">${fmtQty(it.qty)}</td>
      <td class="c">${esc(it.unit)}</td>
      <td class="r">${it.price ? money(it.price) : '—'}</td>
      <td class="r b">${it.price ? money(line) : '—'}</td>
    </tr>`;
  }).join('');

  const termRows = kv([
    ['Ödeme şekli', o.terms?.payment], ['Teslim süresi', o.terms?.delivery], ['Garanti', o.terms?.warranty],
    ['Montaj', o.terms?.installation], ['Nakliye', o.terms?.shipping],
    ['Teklif geçerliliği', o.validUntil ? `${fmtDate(o.validUntil)} tarihine kadar` : ''],
    ['Fiyatlar', `${cur === 'TRY' ? 'Türk Lirası' : cur} cinsindendir${Number(o.vatRate) ? `, KDV ayrıca gösterilmiştir` : ''}.${cur !== 'TRY' ? ' Ödeme günündeki TCMB döviz satış kuru esas alınır.' : ''}`],
  ]);
  const bankRows = kv([['Banka', co.bank], ['Hesap sahibi', co.iban ? (co.accountName || co.name) : ''], ['IBAN', co.iban]]);
  const contact = [co.address, [co.phone, co.email, co.web].filter(Boolean).join('  ·  ')].filter(Boolean);
  const tax = [co.taxOffice, co.taxNo].filter(Boolean).join(' / ');

  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>${esc(o.no)}</title>
<style>
@font-face { font-family: 'Inter'; font-weight: 100 900; src: url('__FONT_DIR__/inter-latin-ext-wght-normal.woff2') format('woff2-variations'); unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1E00-1E9F, U+20A0-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
@font-face { font-family: 'Inter'; font-weight: 100 900; src: url('__FONT_DIR__/inter-latin-wght-normal.woff2') format('woff2-variations'); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Inter', 'Segoe UI', sans-serif; font-size: 9.6pt; color: #1d1d1f; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 14px; border-bottom: 2.5px solid #0c7fb8; }
.brand { display: flex; gap: 14px; align-items: center; max-width: 62%; }
.brand img { max-height: 58px; max-width: 150px; object-fit: contain; }
.brand h1 { font-size: 14pt; font-weight: 700; letter-spacing: -.01em; color: #0b3c5d; }
.brand p { font-size: 8pt; color: #6e6e73; margin-top: 2px; }
.doc { text-align: right; }
.doc h2 { font-size: 17pt; font-weight: 800; letter-spacing: .04em; color: #0c7fb8; }
.doc table { margin-left: auto; margin-top: 6px; border-collapse: collapse; font-size: 8.6pt; }
.doc th { text-align: left; font-weight: 500; color: #6e6e73; padding: 1px 10px 1px 0; }
.doc td { text-align: right; font-weight: 600; }
.boxes { display: flex; gap: 12px; margin-top: 16px; }
.box { flex: 1; border: 1px solid #e3e6ea; border-radius: 8px; padding: 10px 12px; break-inside: avoid; }
.box h3 { font-size: 7.6pt; font-weight: 700; color: #0c7fb8; text-transform: uppercase; letter-spacing: .08em; margin-bottom: 5px; }
.box .co { font-size: 11pt; font-weight: 700; margin-bottom: 4px; }
.kv { border-collapse: collapse; width: 100%; font-size: 8.8pt; }
.kv th { text-align: left; font-weight: 500; color: #6e6e73; white-space: nowrap; padding: 1.5px 12px 1.5px 0; vertical-align: top; width: 1%; }
.kv td { padding: 1.5px 0; }
.intro { margin: 16px 0 12px; }
.intro .hi { font-weight: 600; margin-bottom: 3px; }
.items { width: 100%; border-collapse: collapse; margin-top: 4px; }
.items thead th { background: #0b3c5d; color: #fff; font-size: 8pt; font-weight: 600; padding: 7px 8px; text-align: left; }
.items thead th:first-child { border-radius: 6px 0 0 0; } .items thead th:last-child { border-radius: 0 6px 0 0; }
.items td { padding: 7px 8px; border-bottom: 1px solid #e8eaee; vertical-align: top; }
.items tbody tr { break-inside: avoid; }
.items tr.sec td { background: #eef6fb; color: #0b3c5d; font-weight: 700; font-size: 8.8pt; padding: 6px 8px; }
.items .nm { font-weight: 600; }
.items .ds { font-size: 8pt; color: #6e6e73; margin-top: 1px; }
.r { text-align: right; white-space: nowrap; } .c { text-align: center; } .b { font-weight: 600; }
.items th.r { text-align: right; } .items th.c { text-align: center; }
.sum { display: flex; justify-content: flex-end; margin-top: 10px; break-inside: avoid; }
.sum table { border-collapse: collapse; min-width: 46%; font-size: 9.4pt; }
.sum td { padding: 4px 8px; } .sum td:last-child { text-align: right; font-weight: 600; white-space: nowrap; }
.sum tr.g td { background: #0c7fb8; color: #fff; font-size: 11pt; font-weight: 700; padding: 7px 8px; }
.sum tr.g td:first-child { border-radius: 6px 0 0 6px; } .sum tr.g td:last-child { border-radius: 0 6px 6px 0; }
.words { text-align: right; font-size: 8.2pt; color: #6e6e73; margin-top: 4px; font-style: italic; }
.sect { margin-top: 18px; break-inside: avoid; }
.sect h3 { font-size: 8pt; font-weight: 700; color: #0c7fb8; text-transform: uppercase; letter-spacing: .08em; padding-bottom: 4px; border-bottom: 1px solid #e3e6ea; margin-bottom: 6px; }
.notes { font-size: 8.8pt; margin-top: 6px; }
.sign { display: flex; gap: 24px; margin-top: 28px; break-inside: avoid; }
.sign div { flex: 1; border-top: 1px solid #c9ced6; padding-top: 6px; font-size: 8.6pt; min-height: 70px; }
.sign b { display: block; font-size: 9pt; }
.sign span { color: #6e6e73; }
</style></head>
<body>
  <div class="top">
    <div class="brand">
      ${co.logo ? `<img src="${esc(co.logo)}" alt="">` : ''}
      <div>
        <h1>${esc(co.name || 'Firma adı')}</h1>
        ${contact.map((l) => `<p>${esc(l)}</p>`).join('')}
        ${tax ? `<p>V.D. / V.N.: ${esc(tax)}</p>` : ''}
      </div>
    </div>
    <div class="doc">
      <h2>FİYAT TEKLİFİ</h2>
      <table>
        <tr><th>Teklif no</th><td>${esc(o.no)}</td></tr>
        <tr><th>Tarih</th><td>${fmtDate(o.date)}</td></tr>
        ${o.validUntil ? `<tr><th>Geçerlilik</th><td>${fmtDate(o.validUntil)}</td></tr>` : ''}
      </table>
    </div>
  </div>

  <div class="boxes">
    <div class="box">
      <h3>Sayın</h3>
      <div class="co">${esc(o.client.company)}</div>
      <table class="kv">${clientRows}</table>
    </div>
    ${projectRows ? `<div class="box"><h3>Proje bilgileri</h3><table class="kv">${projectRows}</table></div>` : ''}
  </div>

  ${o.intro ? `<div class="intro"><div class="hi">Sayın ${esc(o.client.contact || 'Yetkili')},</div>${nl2br(o.intro)}</div>` : '<div style="height:14px"></div>'}

  <table class="items">
    <thead><tr><th class="c" style="width:28px">#</th><th>Ürün / hizmet</th><th class="r" style="width:58px">Miktar</th><th class="c" style="width:58px">Birim</th><th class="r" style="width:96px">Birim fiyat</th><th class="r" style="width:104px">Tutar</th></tr></thead>
    <tbody>${itemRows || '<tr><td colspan="6" class="c" style="color:#9a9aa0">Kalem yok</td></tr>'}</tbody>
  </table>

  <div class="sum"><table>
    <tr><td>Ara toplam</td><td>${money(t.subtotal)}</td></tr>
    ${t.discount ? `<tr><td>İskonto (%${fmtQty(o.discount)})</td><td>−${money(t.discount)}</td></tr><tr><td>İskontolu toplam</td><td>${money(t.net)}</td></tr>` : ''}
    <tr><td>KDV (%${fmtQty(o.vatRate)})</td><td>${money(t.vat)}</td></tr>
    <tr class="g"><td>GENEL TOPLAM</td><td>${money(t.total)}</td></tr>
  </table></div>
  <div class="words">Yalnız: ${esc(amountInWords(t.total, cur))}</div>

  ${termRows ? `<div class="sect"><h3>Ticari şartlar</h3><table class="kv">${termRows}</table>${o.notes ? `<div class="notes">${nl2br(o.notes)}</div>` : ''}</div>` : ''}
  ${bankRows ? `<div class="sect"><h3>Banka bilgileri</h3><table class="kv">${bankRows}</table></div>` : ''}

  <div class="sign">
    <div><b>Teklifi veren</b>${esc(co.name || '')}${co.signer ? `<br>${esc(co.signer)}` : ''}<br><span>Kaşe / İmza</span></div>
    <div><b>Müşteri onayı</b>${esc(o.client.company)}<br><span>Tarih / Kaşe / İmza</span></div>
  </div>
</body></html>`;
}

// ---------- Firma bilgileri (antet) ----------
function openCompanySheet() {
  const co = { ...company() };
  const d = offerDefaults();
  const f = (label, key, opts = {}) => field(label, key, co[key] || '', opts);
  const df = (label, key, opts = {}) => field(label, `d_${key}`, d[key] ?? '', opts);
  const wrap = openSheet({
    title: 'Firma bilgileri ve teklif ayarları',
    size: 'wide',
    body: `
      <div class="form-section">
        <h5>Logo</h5>
        <div class="co-logo">
          <div class="co-logo-prev" data-role="logo-prev"></div>
          <div>
            <button type="button" class="btn btn-secondary btn-sm" data-role="logo-pick">${icon('upload', 13)}Logo seç…</button>
            <button type="button" class="btn btn-text-danger btn-sm" data-role="logo-remove">Kaldır</button>
            <div class="hint">PNG, JPG ya da WEBP · en fazla 1,5 MB. Şeffaf arka planlı PNG en iyi sonucu verir.</div>
          </div>
        </div>
      </div>
      <div class="form-section">
        <h5>Firma (teklifin antedinde görünür)</h5>
        <div class="fields">
          ${f('Firma unvanı', 'name', { span: true, placeholder: 'Örn. Antalya Arıtma Su Sistemleri Ltd. Şti.' })}
          ${f('Adres', 'address', { span: true })}
          ${f('Telefon', 'phone', { type: 'tel' })}
          ${f('E-posta', 'email', { type: 'email' })}
          ${f('Web sitesi', 'web', { placeholder: 'www.firmaniz.com' })}
          ${f('Teklifi hazırlayan', 'signer', { placeholder: 'Ad Soyad – Unvan' })}
          ${f('Vergi dairesi', 'taxOffice')}
          ${f('Vergi no', 'taxNo')}
        </div>
      </div>
      <div class="form-section">
        <h5>Banka bilgileri</h5>
        <div class="fields">
          ${f('Banka / şube', 'bank')}
          ${f('Hesap sahibi', 'accountName', { placeholder: 'Boşsa firma unvanı yazılır' })}
          ${f('IBAN', 'iban', { span: true, placeholder: 'TR00 0000 0000 0000 0000 0000 00' })}
        </div>
      </div>
      <div class="form-section">
        <h5>Yeni teklifler için varsayılanlar</h5>
        <div class="fields">
          <div class="field"><label>Geçerlilik süresi</label><select class="input" name="d_validityDays">${[7, 10, 15, 30, 45, 60, 90].map((n) => `<option value="${n}" ${Number(d.validityDays) === n ? 'selected' : ''}>${n} gün</option>`).join('')}</select></div>
          <div class="field"><label>KDV oranı</label><select class="input" name="d_vatRate">${VAT_RATES.map((r) => `<option value="${r}" ${Number(d.vatRate) === r ? 'selected' : ''}>%${r}</option>`).join('')}</select></div>
          <div class="field"><label>Para birimi</label><select class="input" name="d_currency">${CURRENCIES.map(([k, l]) => `<option value="${k}" ${d.currency === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${df('Ödeme şekli', 'payment')}
          ${df('Teslim süresi', 'delivery')}
          ${df('Garanti', 'warranty')}
          ${df('Montaj', 'installation')}
          ${df('Nakliye', 'shipping')}
          <div class="field span-2"><label>Ön yazı</label><textarea class="input" name="d_intro" rows="2">${esc(d.intro)}</textarea></div>
          <div class="field span-2"><label>Ek notlar</label><textarea class="input" name="d_notes" rows="2" placeholder="Her teklifin altına eklenecek not">${esc(d.notes)}</textarea></div>
        </div>
      </div>`,
    foot: `<span class="spacer"></span><button class="btn btn-secondary" data-action="close-sheet">Vazgeç</button><button class="btn btn-primary" data-role="save">Kaydet</button>`,
  });
  const q = (sel) => wrap.querySelector(sel);
  const drawLogo = () => {
    q('[data-role=logo-prev]').innerHTML = co.logo ? `<img src="${esc(co.logo)}" alt="">` : `<span>${icon('drop', 22)}</span>`;
    q('[data-role=logo-remove]').style.display = co.logo ? '' : 'none';
  };
  drawLogo();
  q('[data-role=logo-pick]').addEventListener('click', async () => {
    try {
      const url = await api.pickLogo();
      if (url) { co.logo = url; drawLogo(); }
    } catch (e) { toast(String(e.message || e).replace(/^.*Error: /, '')); }
  });
  q('[data-role=logo-remove]').addEventListener('click', () => { delete co.logo; drawLogo(); });
  q('[data-role=save]').addEventListener('click', () => {
    const v = (n) => (q(`[name=${n}]`)?.value || '').trim();
    for (const k of ['name', 'address', 'phone', 'email', 'web', 'signer', 'taxOffice', 'taxNo', 'bank', 'accountName', 'iban']) co[k] = v(k);
    S.settings.company = co;
    S.settings.offer = {
      validityDays: Number(v('d_validityDays')) || 15, vatRate: Number(v('d_vatRate')), currency: v('d_currency') || 'TRY',
      payment: v('d_payment'), delivery: v('d_delivery'), warranty: v('d_warranty'), installation: v('d_installation'),
      shipping: v('d_shipping'), intro: v('d_intro'), notes: v('d_notes'),
    };
    closeSheet(wrap);
    persist();
    render();
    toast('Firma bilgileri kaydedildi');
  });
  setTimeout(() => q('[name=name]')?.focus(), 80);
}

// ---------- Tıklamalar ----------
Object.assign(actions, {
  'new-offer': (el) => openOfferEditor(null, el.dataset.cid || null),
  'open-offer': (el) => openOfferEditor(el.dataset.id),
  'offer-filter': (el) => { S.offerFilter = el.dataset.value; render(); },
  'offer-preview': (el) => exportOffer(el.dataset.id, 'preview'),
  'offer-pdf': (el) => exportOffer(el.dataset.id, 'save'),
  'offer-copy': (el) => copyOffer(el.dataset.id),
  'offer-delete': async (el) => {
    const o = findOffer(el.dataset.id);
    if (!o) return;
    const ok = await confirmDialog({ title: `${o.no} silinsin mi?`, message: `${o.client?.company || 'Bu'} için hazırlanan teklif silinecek.`, ok: 'Sil', danger: true });
    if (ok) deleteOffer(o.id);
  },
  'company-info': () => openCompanySheet(),
});
