'use strict';

// Servis kayıt listesi PDF'ini (tarih / müşteri / işlem / ürün / ... / telefon / adres)
// satırlara ve sütunlara ayırır. Sütunlar, metin parçalarının yatay orta noktasına göre bulunur.

const DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}:\d{2}))?$/;
const PHONE_RE = /\(?(\d{3})\)?\s*(\d{3})[-\s]?(\d{4})/;

// Sütun sınırları (pt, A4 yatay sayfada sol kenardan). [bitiş, alan adı]
const COLUMNS = [
  [75, 'date'],
  [128, 'name'],
  [185, 'kind'],
  [298, 'product'],
  [368, 'person'],
  [455, 'status'],
  [533, 'result'],
  [583, 'district'],
  [636, 'phone'],
  [722, 'address'],
  [Infinity, 'flag'],
];

const trUpper = (s) => String(s).toLocaleUpperCase('tr-TR');
const titleTr = (s) => String(s).toLocaleLowerCase('tr-TR').replace(/(^|[\s(/])([^\s(/])/g, (_m, a, b) => a + b.toLocaleUpperCase('tr-TR'));

const DISTRICTS = {
  MURATPASA: 'Muratpaşa', KONYAALTI: 'Konyaaltı', KEPEZ: 'Kepez', DOSEMEALTI: 'Döşemealtı',
  AKSU: 'Aksu', MANAVGAT: 'Manavgat', ALANYA: 'Alanya', SERIK: 'Serik', KUMLUCA: 'Kumluca',
};
const ANTALYA = new Set(Object.values(DISTRICTS));

function normDistrict(raw) {
  const key = trUpper(raw).replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C').trim();
  return DISTRICTS[key] || titleTr(raw);
}

function columnOf(center) {
  return COLUMNS.find(([end]) => center < end)[1];
}

function cell(items) {
  return items
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .map((i) => i.str.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowToRecord(items) {
  const cols = {};
  for (const it of items) (cols[columnOf(it.x + it.w / 2)] ||= []).push(it);
  const t = Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, cell(v)]));

  const m = DATE_RE.exec(t.date || '');
  if (!m) return null;
  const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;

  const pm = PHONE_RE.exec(t.phone || '');
  const phone = pm ? `0${pm[1]}${pm[2]}${pm[3]}` : '';
  const district = t.district ? normDistrict(t.district) : '';

  return {
    date,
    time: m[4] || '',
    name: titleTr(t.name || ''),
    kind: trUpper(t.kind || ''),
    product: t.product || '',
    person: t.person ? titleTr(t.person) : '',
    status: t.status || '',
    result: t.result || '',
    district,
    city: ANTALYA.has(district) ? 'Antalya' : '',
    phone,
    address: t.address ? titleTr(t.address) : '',
  };
}

async function parsePdf(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  }).promise;

  const records = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const words = items
      .filter((i) => i.str && i.str.trim())
      .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));

    // Her kayıt bir tarih hücresiyle başlar; satırın dikey sınırları komşu tarihlerin ortasındadır.
    const dates = words
      .filter((w) => w.x < 75 && DATE_RE.test(w.str.trim()))
      .sort((a, b) => b.y - a.y);

    dates.forEach((d, i) => {
      const top = i === 0 ? Infinity : (dates[i - 1].y + d.y) / 2;
      const bottom = i === dates.length - 1 ? -Infinity : (d.y + dates[i + 1].y) / 2;
      const row = words.filter((w) => w.y <= top && w.y > bottom);
      const rec = rowToRecord(row);
      if (rec) records.push(rec);
    });
  }
  return records;
}

module.exports = { parsePdf, normDistrict, ANTALYA, titleTr, trUpper };
