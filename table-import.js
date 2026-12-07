'use strict';

// Excel (.xlsx) ve CSV dosyalarını, PDF içe aktarmadakiyle aynı kayıt biçimine çevirir.
// İlk satırlar sütun başlıklarıdır; başlıklar Türkçe karakter ve büyük/küçük harfe bakmadan eşlenir.

const { normDistrict, ANTALYA, trUpper } = require('./pdf-import');

const FIELDS = {
  name: ['adsoyad', 'musteriadi', 'musteri', 'isim', 'unvan', 'adi', 'ad'],
  phone: ['telefon', 'tel', 'gsm', 'cep'],
  date: ['tarih', 'islemtarihi', 'servistarihi'],
  kind: ['islemturu', 'islem', 'tur', 'tip', 'hizmet', 'konu'],
  product: ['urunmodel', 'urun', 'model', 'cihaz'],
  result: ['sonuc', 'servisnotu', 'aciklama', 'notlar', 'not'],
  status: ['durum'],
  person: ['personel', 'teknisyen'],
  district: ['ilce', 'semt'],
  city: ['sehir', 'il'],
  address: ['acikadres', 'adres'],
};

const flat = (s) => String(s ?? '')
  .toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .replace(/[^a-z0-9]/g, '');

function mapHeader(row) {
  const used = new Set();
  const map = {};
  const heads = row.map(flat);
  for (const [field, aliases] of Object.entries(FIELDS)) {
    let idx = -1;
    for (const a of aliases) {
      idx = heads.findIndex((h, i) => !used.has(i) && h === a);
      if (idx >= 0) break;
    }
    if (idx < 0) {
      for (const a of aliases.filter((x) => x.length >= 4)) {
        idx = heads.findIndex((h, i) => !used.has(i) && h.includes(a));
        if (idx >= 0) break;
      }
    }
    if (idx >= 0) { map[field] = idx; used.add(idx); }
  }
  return map;
}

const pad2 = (n) => String(n).padStart(2, '0');

function parseDate(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getUTCFullYear()}-${pad2(v.getUTCMonth() + 1)}-${pad2(v.getUTCDate())}`;
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  return '';
}

function parsePhone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('90') && d.length === 12) d = `0${d.slice(2)}`;
  if (d.length === 10 && d.startsWith('5')) d = `0${d}`;
  return d;
}

const text = (v) => (v instanceof Date ? '' : String(v ?? '')).replace(/\s+/g, ' ').trim();

function tableToRecords(rows) {
  const headerAt = rows.slice(0, 10).findIndex((r) => {
    const m = mapHeader(r);
    return m.name !== undefined && Object.keys(m).length >= 2;
  });
  if (headerAt < 0) {
    throw new Error('Sütun başlıkları tanınmadı. İlk satırda en az "Ad Soyad" ve bir sütun daha (Telefon, Tarih, İşlem, Ürün, Adres…) olmalı.');
  }
  const map = mapHeader(rows[headerAt]);
  const today = new Date();
  const todayISO = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
  const get = (row, f) => (map[f] === undefined ? undefined : row[map[f]]);

  const records = [];
  for (const row of rows.slice(headerAt + 1)) {
    const name = text(get(row, 'name'));
    if (!name) continue;
    const district = text(get(row, 'district')) ? normDistrict(text(get(row, 'district'))) : '';
    records.push({
      date: parseDate(get(row, 'date')) || todayISO,
      time: '',
      name,
      kind: trUpper(text(get(row, 'kind'))).replace(/ANLAŞMALI/g, 'ANLASMALI'),
      product: text(get(row, 'product')),
      person: text(get(row, 'person')),
      status: text(get(row, 'status')),
      result: text(get(row, 'result')),
      district,
      city: text(get(row, 'city')) || (ANTALYA.has(district) ? 'Antalya' : ''),
      phone: parsePhone(get(row, 'phone')),
      address: text(get(row, 'address')),
    });
  }
  return records;
}

function parseCsvText(src) {
  const first = src.split(/\r?\n/, 1)[0] || '';
  const delim = [';', '\t', ','].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function parseCsv(buffer) {
  let src = new TextDecoder('utf-8').decode(buffer);
  if (src.includes('�')) src = new TextDecoder('windows-1254').decode(buffer); // Eski Excel CSV'leri
  return tableToRecords(parseCsvText(src.replace(/^﻿/, '')));
}

async function parseXlsx(buffer) {
  const { default: readAll } = await import('read-excel-file/node');
  const sheets = await readAll(buffer);
  let lastErr;
  for (const { data } of sheets) {
    try {
      const recs = tableToRecords(data);
      if (recs.length) return recs;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Dosyada müşteri satırı bulunamadı.');
}

async function parseTable(buffer, ext) {
  return ext === '.csv' ? parseCsv(buffer) : parseXlsx(buffer);
}

module.exports = { parseTable };
