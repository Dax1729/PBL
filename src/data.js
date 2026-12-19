'use strict';

const fs = require('fs');
const path = require('path');

const DATA_SOURCES = [
  { filename: 'bangalore_cardekho.csv', city: 'Bangalore' },
  { filename: 'jaipur_cardekho.csv', city: 'Jaipur' }
];
const REFERENCE_YEAR = 2021;

const CITIES = ['Bangalore', 'Jaipur'];
const BRANDS = ['Ford', 'Hyundai', 'Mahindra', 'Maruti', 'Skoda', 'Tata', 'Toyota', 'Volkswagen'];
const FUELS = ['Diesel', 'Petrol', 'LPG', 'Electric'];
const GEARS = ['Manual', 'Automatic'];
const SELLERS = ['Dealer', 'Individual', 'Trustmark Dealer'];

const OWNER_ORDINAL = {
  'First Owner': 1,
  'Second Owner': 2,
  'Third Owner': 3,
  'Fourth & Above Owner': 4
};

/**
 * Parse RFC-4180 CSV text into a 2D array of strings.
 */
function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

function normalizeBrand(rawBrand) {
  const s = String(rawBrand || '').trim();
  if (!s) return 'Unknown';
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function normalizeChoice(val, allowed, fallback) {
  const s = String(val || '').trim();
  const match = allowed.find(item => item.toLowerCase() === s.toLowerCase());
  return match || fallback;
}

/**
 * Parse price strings like "10.58 Lakh*" or "80,000*" into INR Lakhs.
 */
function parsePriceLakhs(rawPrice) {
  const s = String(rawPrice || '').trim();
  const lakhMatch = s.match(/([\d,.]+)\s*Lakh/i);
  if (lakhMatch) return parseFloat(lakhMatch[1].replace(/,/g, ''));
  const num = parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num)) return NaN;
  return num > 1000 ? num / 100000 : num;
}

/**
 * Extract canonical base model family from full listing title.
 */
function extractModelFamily(rawModel, brand) {
  let clean = String(rawModel || '').trim();
  clean = clean.replace(/^\d{4}\s*/, '').trim();
  if (brand && clean.toLowerCase().startsWith(brand.toLowerCase())) {
    clean = clean.slice(brand.length).trim();
  }
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 'Other';

  const first = tokens[0].toLowerCase();
  const second = (tokens[1] || '').toLowerCase();

  const twoWordModels = new Set([
    'innova crysta', 'corolla altis', 'etios liva', 'etios cross',
    'grand i10', 'elite i20', 'wagon r', 'swift dzire', 'vitara brezza',
    'safari storme', 'figo aspire', 'fiesta classic', 'tuv 300', 'kuv 100',
    'indica vista', 'indigo cs', 'alto k10', 'alto 800', 'omni e'
  ]);

  const pair = `${first} ${second}`.trim();
  if (twoWordModels.has(pair)) {
    if (pair === 'grand i10') return 'Grand i10';
    if (pair === 'elite i20') return 'Elite i20';
    if (pair === 'tuv 300') return 'TUV 300';
    if (pair === 'kuv 100') return 'KUV 100';
    if (pair === 'alto k10') return 'Alto K10';
    return tokens.slice(0, 2).map(t => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
  }

  if (first === 'ecosport') return 'EcoSport';
  if (first === 'i20' || first === 'i10') return first;
  if (first === 'e2o') return 'e2o';
  if (first === 'eon') return 'EON';
  if (first === 'xuv500') return 'XUV500';
  if (first === 's-cross') return 'S-Cross';
  if (first === 'gti') return 'GTI';
  return tokens[0].charAt(0).toUpperCase() + tokens[0].slice(1);
}

/**
 * Parse tag-prefixed attribute cells regardless of column shift.
 */
function parseTaggedAttributes(cells) {
  const attrs = {
    mileage_kmpl: NaN,
    engine_cc: NaN,
    power_bhp: NaN,
    torque_nm: NaN,
    seats: NaN
  };

  for (const raw of cells) {
    const cell = String(raw || '').trim();
    if (!cell) continue;

    if (cell.startsWith('Mileage')) {
      const m = cell.match(/([\d.]+)\s*kmpl/i);
      if (m) {
        const val = parseFloat(m[1]);
        if (val > 0) attrs.mileage_kmpl = val;
      }
    } else if (cell.startsWith('Engine')) {
      const m = cell.match(/([\d.]+)\s*CC/i);
      if (m) attrs.engine_cc = parseFloat(m[1]);
    } else if (cell.startsWith('Max Power')) {
      if (!/null|N\/A/i.test(cell)) {
        const m = cell.match(/([\d.]+)\s*bhp/i);
        if (m) attrs.power_bhp = parseFloat(m[1]);
      }
    } else if (cell.startsWith('Torque')) {
      if (!/N\/A|null/i.test(cell)) {
        const valMatch = cell.slice(6).match(/([\d.]+)/);
        if (valMatch) {
          let val = parseFloat(valMatch[1]);
          if (/kgm/i.test(cell)) val *= 9.80665;
          attrs.torque_nm = val;
        }
      }
    } else if (cell.startsWith('Seats')) {
      const m = cell.match(/Seats\s*(\d+)/i);
      if (m) attrs.seats = parseInt(m[1], 10);
    }
  }

  return attrs;
}

/**
 * Load, merge, and deduplicate both city datasets into a unified record array.
 */
function loadCleanedDataset(rootDir = process.cwd()) {
  const records = [];
  const seenKeys = new Set();
  let rawCount = 0;
  let duplicatesRemoved = 0;

  for (const source of DATA_SOURCES) {
    const filePath = path.join(rootDir, source.filename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Expected dataset file not found: ${source.filename}`);
    }
    const rawText = fs.readFileSync(filePath, 'utf8');
    const rows = parseCSV(rawText).slice(1);
    rawCount += rows.length;

    for (const row of rows) {
      if (row.length < 10) continue;

      const rawModel = String(row[1] || '').trim();
      const brand = normalizeBrand(row[2]);
      const priceLakhs = parsePriceLakhs(row[3]);
      const soldYear = parseInt(row[4], 10);
      const seller = normalizeChoice(row[5], SELLERS, 'Dealer');
      const kmDriven = parseFloat(String(row[6] || '').replace(/[^0-9.]/g, ''));
      const ownerType = String(row[7] || '').trim();
      const fuel = normalizeChoice(row[8], FUELS, 'Petrol');
      const gear = normalizeChoice(row[9], GEARS, 'Manual');

      if (!Number.isFinite(priceLakhs) || !Number.isFinite(soldYear) || !Number.isFinite(kmDriven)) {
        continue;
      }

      const dedupKey = `${source.city}|${rawModel}|${priceLakhs}|${soldYear}|${seller}|${kmDriven}|${ownerType}`;
      if (seenKeys.has(dedupKey)) {
        duplicatesRemoved++;
        continue;
      }
      seenKeys.add(dedupKey);

      const attrs = parseTaggedAttributes(row.slice(10));
      const modelFamily = extractModelFamily(rawModel, brand);
      const modelLower = rawModel.toLowerCase();

      records.push({
        city: source.city,
        raw_model: rawModel,
        model_family: modelFamily,
        brand,
        price_lakhs: priceLakhs,
        sold_year: soldYear,
        age: Math.max(1, REFERENCE_YEAR - soldYear),
        seller,
        km_driven: kmDriven,
        owner_type: ownerType,
        owner_rank: OWNER_ORDINAL[ownerType] || 1,
        fuel,
        gear,
        mileage_kmpl: attrs.mileage_kmpl,
        engine_cc: attrs.engine_cc,
        power_bhp: attrs.power_bhp,
        torque_nm: attrs.torque_nm,
        seats: attrs.seats,
        is_awd_4x4: /(4x4|4wd|awd)/i.test(modelLower) ? 1 : 0,
        is_top_trim: /(titanium|alpha|zeta|zxi|zdi|asta|sx|vx|zx|w10|w8|highline|elegance|style|l&k|gt|sportz|crysta|v8)/i.test(modelLower) ? 1 : 0
      });
    }
  }

  return {
    records,
    rawCount,
    duplicatesRemoved,
    cleanCount: records.length
  };
}

function median(values) {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
}

/**
 * Fit training-fold imputation medians and smoothed log-price target encodings.
 */
function fitPreprocessor(trainRecords) {
  const numericFields = ['mileage_kmpl', 'engine_cc', 'power_bhp', 'torque_nm', 'seats'];
  const medians = {};
  for (const field of numericFields) {
    medians[field] = median(trainRecords.map(r => r[field]));
  }

  const logPrices = trainRecords.map(r => Math.log(r.price_lakhs));
  const globalLogMean = logPrices.reduce((a, b) => a + b, 0) / logPrices.length;

  const cityAgg = {};
  const brandAgg = {};
  for (const r of trainRecords) {
    if (!cityAgg[r.city]) cityAgg[r.city] = { sum: 0, count: 0 };
    cityAgg[r.city].sum += Math.log(r.price_lakhs);
    cityAgg[r.city].count += 1;

    if (!brandAgg[r.brand]) brandAgg[r.brand] = { sum: 0, count: 0 };
    brandAgg[r.brand].sum += Math.log(r.price_lakhs);
    brandAgg[r.brand].count += 1;
  }

  const cityLogMeans = {};
  for (const [c, agg] of Object.entries(cityAgg)) {
    cityLogMeans[c] = (agg.sum + 5 * globalLogMean) / (agg.count + 5);
  }

  const brandLogMeans = {};
  for (const [b, agg] of Object.entries(brandAgg)) {
    brandLogMeans[b] = (agg.sum + 5 * globalLogMean) / (agg.count + 5);
  }

  const modelAgg = {};
  for (const r of trainRecords) {
    const key = `${r.brand}::${r.model_family}`;
    if (!modelAgg[key]) modelAgg[key] = { sum: 0, count: 0, brand: r.brand };
    modelAgg[key].sum += Math.log(r.price_lakhs);
    modelAgg[key].count += 1;
  }

  const modelLogMeans = {};
  for (const [k, agg] of Object.entries(modelAgg)) {
    const prior = brandLogMeans[agg.brand] ?? globalLogMean;
    modelLogMeans[k] = (agg.sum + 3 * prior) / (agg.count + 3);
  }

  return {
    medians,
    globalLogMean,
    cityLogMeans,
    brandLogMeans,
    modelLogMeans
  };
}

const FEATURE_NAMES = [
  'age',
  'log_age',
  'km_driven_10k',
  'log_km',
  'km_per_year_10k',
  'owner_rank',
  'engine_cc',
  'log_engine',
  'power_bhp',
  'log_power',
  'torque_nm',
  'mileage_kmpl',
  'seats',
  'power_per_cc',
  'is_awd_4x4',
  'is_top_trim',
  'model_target_enc',
  'brand_target_enc',
  'city_bangalore',
  'gear_automatic',
  'seller_individual',
  'seller_trustmark',
  'fuel_diesel',
  'fuel_petrol',
  'fuel_lpg',
  ...BRANDS.map(b => `brand_${b.toLowerCase()}`)
];

function transformRecord(record, prep) {
  const age = Math.max(0.5, Number.isFinite(record.age) ? record.age : REFERENCE_YEAR - record.sold_year);
  const km = Math.max(0, record.km_driven);
  const engine = Number.isFinite(record.engine_cc) && record.engine_cc > 0 ? record.engine_cc : prep.medians.engine_cc;
  const power = Number.isFinite(record.power_bhp) && record.power_bhp > 0 ? record.power_bhp : prep.medians.power_bhp;
  const torque = Number.isFinite(record.torque_nm) && record.torque_nm > 0 ? record.torque_nm : prep.medians.torque_nm;
  const mileage = Number.isFinite(record.mileage_kmpl) && record.mileage_kmpl > 0 ? record.mileage_kmpl : prep.medians.mileage_kmpl;
  const seats = Number.isFinite(record.seats) && record.seats > 0 ? record.seats : prep.medians.seats;

  const city = normalizeChoice(record.city, CITIES, 'Bangalore');
  const brand = normalizeBrand(record.brand);
  const modelFamily = record.model_family || extractModelFamily(record.raw_model || '', brand);
  const brandEnc = prep.brandLogMeans[brand] ?? prep.globalLogMean;
  const modelEnc = prep.modelLogMeans[`${brand}::${modelFamily}`] ?? brandEnc;

  const ownerRank = Number.isFinite(record.owner_rank)
    ? record.owner_rank
    : (OWNER_ORDINAL[record.owner_type] || 1);

  const rawText = String(record.raw_model || `${modelFamily}`).toLowerCase();
  const isAwd = Number.isFinite(record.is_awd_4x4)
    ? record.is_awd_4x4
    : (/(4x4|4wd|awd)/i.test(rawText) ? 1 : 0);
  const isTopTrim = Number.isFinite(record.is_top_trim)
    ? record.is_top_trim
    : (/(titanium|alpha|zeta|zxi|zdi|asta|sx|vx|zx|w10|w8|highline|elegance|style|l&k|gt|sportz|crysta|v8)/i.test(rawText) ? 1 : 0);

  return [
    age,
    Math.log1p(age),
    km / 10000,
    Math.log1p(km),
    (km / Math.max(1, age)) / 10000,
    ownerRank,
    engine,
    Math.log1p(engine),
    power,
    Math.log1p(power),
    torque,
    mileage,
    seats,
    power / Math.max(100, engine),
    isAwd,
    isTopTrim,
    modelEnc,
    brandEnc,
    city === 'Bangalore' ? 1 : 0,
    record.gear === 'Automatic' ? 1 : 0,
    record.seller === 'Individual' ? 1 : 0,
    record.seller === 'Trustmark Dealer' ? 1 : 0,
    record.fuel === 'Diesel' ? 1 : 0,
    record.fuel === 'Petrol' ? 1 : 0,
    record.fuel === 'LPG' ? 1 : 0,
    ...BRANDS.map(b => (brand === b ? 1 : 0))
  ];
}

module.exports = {
  DATA_SOURCES,
  REFERENCE_YEAR,
  CITIES,
  BRANDS,
  FUELS,
  GEARS,
  SELLERS,
  OWNER_ORDINAL,
  FEATURE_NAMES,
  parseCSV,
  normalizeBrand,
  normalizeChoice,
  parsePriceLakhs,
  extractModelFamily,
  loadCleanedDataset,
  fitPreprocessor,
  transformRecord
};
