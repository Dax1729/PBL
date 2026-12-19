'use strict';

let META = null;

const STATE = {
  city: 'Bangalore',
  brand: 'Toyota',
  model: 'Innova Crysta',
  fuel: 'Diesel',
  gear: 'Automatic',
  owner_type: 'First Owner',
  seller: 'Dealer',
  sold_year: 2018,
  km_driven: 45000,
  engine_cc: 2755,
  power_bhp: 171.5,
  mileage_kmpl: 11.4,
  torque_nm: 360,
  seats: 7,
  is_top_trim: false,
  is_awd_4x4: false
};

const PRESETS = [
  { label: 'Innova Crysta', city: 'Bangalore', brand: 'Toyota', model: 'Innova Crysta', sold_year: 2018, km_driven: 45000, fuel: 'Diesel', gear: 'Automatic', owner_type: 'First Owner', seller: 'Dealer' },
  { label: 'Maruti Swift', city: 'Jaipur', brand: 'Maruti', model: 'Swift', sold_year: 2017, km_driven: 35000, fuel: 'Petrol', gear: 'Manual', owner_type: 'First Owner', seller: 'Individual' },
  { label: 'Hyundai Creta', city: 'Bangalore', brand: 'Hyundai', model: 'Creta', sold_year: 2017, km_driven: 42000, fuel: 'Diesel', gear: 'Manual', owner_type: 'First Owner', seller: 'Dealer' },
  { label: 'Mahindra Scorpio', city: 'Jaipur', brand: 'Mahindra', model: 'Scorpio', sold_year: 2017, km_driven: 65000, fuel: 'Diesel', gear: 'Manual', owner_type: 'First Owner', seller: 'Dealer' }
];

function fmtINR(n) {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

function applyTheme(theme) {
  const allowed = ['light', 'dark', 'midnight', 'forest'];
  const chosen = allowed.includes(theme) ? theme : 'light';
  document.documentElement.setAttribute('data-theme', chosen);
  try {
    localStorage.setItem('veloce_theme', chosen);
  } catch (_) {}
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeChoice === chosen);
  });
}

function setupThemeSwitcher() {
  let saved = 'light';
  try {
    saved = localStorage.getItem('veloce_theme') || 'light';
  } catch (_) {}
  applyTheme(saved);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });
}

function renderSegGroup(containerId, items, stateKey) {
  const box = document.getElementById(containerId);
  box.innerHTML = '';
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `seg-btn ${STATE[stateKey] === item ? 'active' : ''}`;
    btn.textContent = item;
    btn.addEventListener('click', () => {
      STATE[stateKey] = item;
      renderSegGroup(containerId, items, stateKey);
      requestValuation();
    });
    box.appendChild(btn);
  }
}

function populateSelect(el, items, selected) {
  el.innerHTML = '';
  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item;
    opt.textContent = item;
    if (item === selected) opt.selected = true;
    el.appendChild(opt);
  }
}

function populateModels(brand, preferred) {
  const models = Object.keys(META.catalog[brand] || {}).sort();
  const options = [...models, 'Custom Model...'];
  const target = models.includes(preferred) ? preferred : models[0];
  STATE.model = target;
  populateSelect(document.getElementById('model'), options, target);
  applyModelSpecs(brand, target);
}

function applyModelSpecs(brand, modelVal) {
  const customWrap = document.getElementById('custom-model-wrap');
  customWrap.style.display = modelVal === 'Custom Model...' ? 'flex' : 'none';

  const spec = (META.catalog[brand] || {})[modelVal];
  if (spec) {
    STATE.engine_cc = spec.typicalEngineCc;
    STATE.power_bhp = spec.typicalPowerBhp;
    STATE.mileage_kmpl = spec.typicalMileageKmpl;
    STATE.torque_nm = spec.typicalTorqueNm;
    STATE.seats = spec.typicalSeats;
    STATE.fuel = spec.typicalFuel;
    STATE.gear = spec.typicalGear;
  }
}

function syncControlsFromState() {
  renderSegGroup('seg-city', META.options.cities || ['Bangalore', 'Jaipur'], 'city');
  document.getElementById('brand').value = STATE.brand;
  renderSegGroup('seg-fuel', META.options.fuels || ['Diesel', 'Petrol', 'LPG', 'Electric'], 'fuel');
  renderSegGroup('seg-transmission', META.options.gears || META.options.transmissions || ['Manual', 'Automatic'], 'gear');
  document.getElementById('owner_type').value = STATE.owner_type;
  document.getElementById('seller').value = STATE.seller;

  document.getElementById('sold_year').value = STATE.sold_year;
  document.getElementById('val-year').textContent = STATE.sold_year;
  document.getElementById('km_driven').value = STATE.km_driven;
  document.getElementById('val-km').textContent = `${STATE.km_driven.toLocaleString('en-IN')} km`;

  document.getElementById('engine_cc').value = STATE.engine_cc;
  document.getElementById('power_bhp').value = STATE.power_bhp;
  document.getElementById('mileage_kmpl').value = STATE.mileage_kmpl;
  document.getElementById('torque_nm').value = STATE.torque_nm;
  document.getElementById('seats').value = STATE.seats;
  document.getElementById('is_top_trim').checked = STATE.is_top_trim;
  document.getElementById('is_awd_4x4').checked = STATE.is_awd_4x4;
}

function readNumericInputsIntoState() {
  const modelSel = document.getElementById('model').value;
  STATE.model = modelSel === 'Custom Model...' ? (document.getElementById('custom-model').value.trim() || 'Standard') : modelSel;
  STATE.engine_cc = Number(document.getElementById('engine_cc').value);
  STATE.power_bhp = Number(document.getElementById('power_bhp').value);
  STATE.mileage_kmpl = Number(document.getElementById('mileage_kmpl').value);
  STATE.torque_nm = Number(document.getElementById('torque_nm').value);
  STATE.seats = Number(document.getElementById('seats').value);
  STATE.is_top_trim = document.getElementById('is_top_trim').checked;
  STATE.is_awd_4x4 = document.getElementById('is_awd_4x4').checked;
}

async function requestValuation() {
  readNumericInputsIntoState();
  const res = await fetch('/api/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(STATE)
  });
  const data = await res.json();
  if (res.ok) renderValuation(data);
}

function renderValuation(data) {
  const inp = data.input;
  document.getElementById('hero-price').textContent = `₹${data.predictedPriceLakhs.toFixed(2)} Lakh`;
  document.getElementById('hero-inr').textContent = `${fmtINR(data.predictedPriceINR)} INR`;
  document.getElementById('hero-vehicle-label').textContent =
    `${inp.sold_year} ${inp.brand} ${inp.model_family} (${inp.city}) · ${inp.km_driven.toLocaleString('en-IN')} km · ${inp.fuel} · ${inp.gear} · ${inp.owner_type}`;

  const [low, high] = data.confidenceRangeLakhs;
  document.getElementById('hero-range').textContent = `₹${low.toFixed(2)} – ₹${high.toFixed(2)} L`;

  const pct = v => Math.max(0, Math.min(100, ((v - 0.5) / (40 - 0.5)) * 100));
  const leftPct = pct(low);
  const rightPct = pct(high);
  document.getElementById('gauge-band').style.left = `${leftPct.toFixed(1)}%`;
  document.getElementById('gauge-band').style.width = `${Math.max(4, rightPct - leftPct).toFixed(1)}%`;
  document.getElementById('gauge-pin').style.left = `${pct(data.predictedPriceLakhs).toFixed(1)}%`;
  document.getElementById('gauge-brand-avg').textContent = `Brand Avg: ₹${data.marketBenchmark.brandAvgLakhs.toFixed(2)}L`;

  document.getElementById('cmp-brand-avg').textContent = `₹${data.marketBenchmark.brandAvgLakhs.toFixed(2)}L`;
  document.getElementById('cmp-model-avg').textContent = `₹${data.marketBenchmark.modelAvgLakhs.toFixed(2)}L`;
  document.getElementById('cmp-global-avg').textContent = `₹${data.marketBenchmark.globalAvgLakhs.toFixed(2)}L`;

  const models = [
    ['ensemble', 'Hybrid Ensemble', true],
    ['gbdt', 'Gradient Boosted', false],
    ['ridge', 'Ridge Linear', false],
    ['random_forest', 'Random Forest', false]
  ];
  document.getElementById('model-cards').innerHTML = models
    .map(([k, label, primary]) => `
      <div class="model-card ${primary ? 'primary' : ''}">
        <span>${label}</span>
        <strong>₹${data.modelBreakdown[k].toFixed(2)} L</strong>
      </div>
    `)
    .join('');

  renderProjectionChart(data.depreciationForecast);

  document.getElementById('sensitivity-grid').innerHTML = data.sensitivities
    .map(s => {
      const sign = s.deltaLakhs >= 0 ? '+' : '-';
      const cls = s.deltaLakhs >= 0 ? 'pos' : 'neg';
      return `
        <div class="sens-item">
          <span>${s.label}</span>
          <span class="${cls}">${sign}₹${Math.abs(s.deltaLakhs).toFixed(2)} L</span>
        </div>
      `;
    })
    .join('');
}

function renderProjectionChart(points) {
  const W = 560, H = 195, pad = { l: 52, r: 22, t: 22, b: 32 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;

  const prices = points.map(p => p.priceLakhs);
  const minP = Math.max(0, Math.min(...prices) * 0.85);
  const maxP = Math.max(...prices) * 1.12;

  const xAt = i => pad.l + (i / (points.length - 1)) * iw;
  const yAt = v => pad.t + ih - ((v - minP) / Math.max(0.2, maxP - minP)) * ih;

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.priceLakhs).toFixed(1)}`).join(' ');
  const areaD = `${pathD} L${xAt(points.length - 1).toFixed(1)},${pad.t + ih} L${xAt(0).toFixed(1)},${pad.t + ih} Z`;

  const grid = [0, 0.5, 1].map(f => {
    const val = minP + f * (maxP - minP);
    const y = yAt(val).toFixed(1);
    return `
      <line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${pad.l - 8}" y="${Number(y) + 4}" text-anchor="end" fill="var(--muted)" font-size="11">₹${val.toFixed(1)}L</text>
    `;
  }).join('');

  const nodes = points.map((p, i) => {
    const x = xAt(i).toFixed(1);
    const y = yAt(p.priceLakhs).toFixed(1);
    return `
      <circle cx="${x}" cy="${y}" r="4.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2" />
      <text x="${x}" y="${Number(y) - 9}" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="600">₹${p.priceLakhs.toFixed(1)}L</text>
      <text x="${x}" y="${H - 8}" text-anchor="middle" fill="var(--muted)" font-size="11">${p.yearsAhead === 0 ? 'Today' : `+${p.yearsAhead} Yr`}</text>
    `;
  }).join('');

  document.getElementById('projection-chart').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}">
      <defs>
        <linearGradient id="projFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.26"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${grid}
      <path d="${areaD}" fill="url(#projFill)" />
      <path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="2.5" />
      ${nodes}
    </svg>
  `;
}

function renderInsights() {
  if (!META || !META.stats) return;
  try {
    const s = META.stats;
    const best = META.meta.bestModel;
    const kpis = [
      ['Vehicles Indexed', META.meta.recordCount.toLocaleString('en-IN')],
      ['5-Fold CV R²', META.metrics[best].r2.toFixed(3)],
      ['Price Range', `₹${s.priceSummary.min}L – ₹${s.priceSummary.max}L`],
      ['Mean Market Value', `₹${s.priceSummary.mean} Lakh`]
    ];
    document.getElementById('kpi-strip').innerHTML = kpis
      .map(([label, val]) => `<div class="kpi-card"><span>${label}</span><strong>${val}</strong></div>`)
      .join('');

    // Brand averages
    {
      const brandStats = s.brandStats || [];
      const W = 520, H = 235, padL = 94, padR = 68, rowH = 27;
      const maxV = Math.max(...brandStats.map(b => b.avgPrice), 1);
      const area = W - padL - padR;
      const bars = brandStats.map((b, i) => {
        const y = 10 + i * rowH;
        const bw = (b.avgPrice / maxV) * area;
        return `
          <text x="${padL - 8}" y="${y + 15}" text-anchor="end" fill="var(--ink)" font-size="11.5" font-weight="600">${b.brand}</text>
          <rect x="${padL}" y="${y + 3}" width="${bw.toFixed(1)}" height="15" rx="5" fill="var(--teal)" />
          <text x="${padL + bw + 7}" y="${y + 15}" fill="var(--muted)" font-size="11">₹${b.avgPrice.toFixed(1)}L (${b.count})</text>
        `;
      }).join('');
      document.getElementById('chart-brands').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${bars}</svg>`;
    }

    // City, fuel, gear segments
    {
      const items = [
        ...(s.cityStats || []).map(c => ({ label: `City: ${c.city}`, avg: c.avgPrice, color: 'var(--accent)' })),
        ...(s.gearStats || []).map(g => ({ label: `Gear: ${g.gear}`, avg: g.avgPrice, color: 'var(--teal)' })),
        ...(s.fuelStats || []).slice(0, 3).map(f => ({ label: `Fuel: ${f.fuel}`, avg: f.avgPrice, color: 'var(--accent)' }))
      ];
      const W = 520, H = 235, padL = 122, padR = 68, rowH = 29;
      const maxV = Math.max(...items.map(x => x.avg), 1);
      const area = W - padL - padR;
      const bars = items.map((d, i) => {
        const y = 10 + i * rowH;
        const bw = (d.avg / maxV) * area;
        return `
          <text x="${padL - 8}" y="${y + 15}" text-anchor="end" fill="var(--ink)" font-size="11.5" font-weight="600">${d.label}</text>
          <rect x="${padL}" y="${y + 3}" width="${bw.toFixed(1)}" height="15" rx="5" fill="${d.color}" />
          <text x="${padL + bw + 7}" y="${y + 15}" fill="var(--muted)" font-size="11">₹${d.avg.toFixed(1)}L</text>
        `;
      }).join('');
      document.getElementById('chart-segments').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${bars}</svg>`;
    }

    // Feature importances
    {
      const top = (META.featureImportances || []).slice(0, 8);
      const W = 520, H = 235, padL = 136, padR = 52, rowH = 27;
      const maxImp = Math.max(...top.map(d => d.importance), 0.01);
      const area = W - padL - padR;
      const bars = top.map((d, i) => {
        const y = 10 + i * rowH;
        const bw = (d.importance / maxImp) * area;
        return `
          <text x="${padL - 8}" y="${y + 15}" text-anchor="end" fill="var(--ink)" font-size="11.5">${d.feature}</text>
          <rect x="${padL}" y="${y + 3}" width="${bw.toFixed(1)}" height="15" rx="5" fill="var(--accent)" />
          <text x="${padL + bw + 7}" y="${y + 15}" fill="var(--muted)" font-size="11">${(d.importance * 100).toFixed(1)}%</text>
        `;
      }).join('');
      document.getElementById('chart-features').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${bars}</svg>`;
    }

    // Scatter plot
    {
      const scatter = s.scatter || [];
      const W = 520, H = 235, pad = { l: 46, r: 20, t: 16, b: 34 };
      const iw = W - pad.l - pad.r;
      const ih = H - pad.t - pad.b;
      const maxV = Math.max(...scatter.map(p => Math.max(p.actual, p.predicted)), 40);
      const xAt = v => pad.l + (v / maxV) * iw;
      const yAt = v => pad.t + ih - (v / maxV) * ih;
      const ticks = [0, 15, 30, 45, 60].filter(t => t <= maxV + 5);
      const grid = ticks.map(t => `
        <line x1="${pad.l}" y1="${yAt(t)}" x2="${W - pad.r}" y2="${yAt(t)}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${pad.l - 6}" y="${yAt(t) + 4}" text-anchor="end" fill="var(--muted)" font-size="10.5">${t}L</text>
        <text x="${xAt(t)}" y="${H - 10}" text-anchor="middle" fill="var(--muted)" font-size="10.5">${t}L</text>
      `).join('');
      const pts = scatter.map(p => `
        <circle cx="${xAt(p.actual).toFixed(1)}" cy="${yAt(p.predicted).toFixed(1)}" r="3.2" fill="var(--accent)" fill-opacity="0.65">
          <title>${p.label}: Actual ₹${p.actual}L | Pred ₹${p.predicted}L</title>
        </circle>
      `).join('');
      document.getElementById('chart-scatter').innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
          ${grid}
          <line x1="${xAt(0)}" y1="${yAt(0)}" x2="${xAt(maxV)}" y2="${yAt(maxV)}" stroke="var(--teal)" stroke-width="1.5" stroke-dasharray="5 4" />
          ${pts}
        </svg>
      `;
    }

    // Benchmarks table
    const names = {
      ensemble: 'Hybrid Ensemble (45% Ridge + 40% GBDT + 15% RF)',
      ridge: 'Ridge Linear',
      gbdt: 'Gradient Boosted Trees',
      random_forest: 'Random Forest (120 trees)'
    };
    document.querySelector('#bench-table tbody').innerHTML = Object.entries(META.metrics)
      .map(([k, m]) => `
        <tr class="${k === best ? 'top-row' : ''}">
          <td>${names[k] || k}${k === best ? ' ★' : ''}</td>
          <td>${m.r2.toFixed(4)}</td>
          <td>₹${m.rmse.toFixed(2)}L</td>
          <td>₹${m.mae.toFixed(2)}L</td>
          <td>${m.mape.toFixed(1)}%</td>
          <td>${m.rmsle.toFixed(4)}</td>
        </tr>
      `)
      .join('');
  } catch (err) {
    console.error('Failed to render Market Insights:', err);
    document.getElementById('kpi-strip').innerHTML =
      `<div class="kpi-card"><span>Notice</span><strong>Please restart the server and refresh</strong></div>`;
  }
}

function setupTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${target}`));
      if (target === 'insights') renderInsights();
    });
  });
}

async function init() {
  setupThemeSwitcher();
  setupTabs();

  const res = await fetch('/api/metadata');
  META = await res.json();

  document.getElementById('nav-records').textContent = `${META.meta.recordCount.toLocaleString('en-IN')} Vehicles Indexed`;
  populateSelect(document.getElementById('brand'), META.options.brands, STATE.brand);
  populateSelect(document.getElementById('owner_type'), META.options.owners, STATE.owner_type);
  populateSelect(document.getElementById('seller'), META.options.sellers, STATE.seller);
  populateModels(STATE.brand, STATE.model);

  const presetBox = document.getElementById('quick-presets');
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-pill';
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      Object.assign(STATE, {
        city: p.city,
        brand: p.brand,
        model: p.model,
        sold_year: p.sold_year,
        km_driven: p.km_driven,
        fuel: p.fuel,
        gear: p.gear,
        owner_type: p.owner_type,
        seller: p.seller
      });
      populateModels(STATE.brand, STATE.model);
      STATE.fuel = p.fuel;
      STATE.gear = p.gear;
      syncControlsFromState();
      requestValuation();
    });
    presetBox.appendChild(btn);
  }

  document.getElementById('brand').addEventListener('change', e => {
    STATE.brand = e.target.value;
    populateModels(STATE.brand, null);
    syncControlsFromState();
    requestValuation();
  });

  document.getElementById('model').addEventListener('change', e => {
    STATE.model = e.target.value;
    applyModelSpecs(STATE.brand, STATE.model);
    syncControlsFromState();
    requestValuation();
  });

  document.getElementById('owner_type').addEventListener('change', e => {
    STATE.owner_type = e.target.value;
    requestValuation();
  });

  document.getElementById('seller').addEventListener('change', e => {
    STATE.seller = e.target.value;
    requestValuation();
  });

  document.getElementById('sold_year').addEventListener('input', e => {
    STATE.sold_year = Number(e.target.value);
    document.getElementById('val-year').textContent = STATE.sold_year;
  });
  document.getElementById('sold_year').addEventListener('change', requestValuation);

  document.getElementById('km_driven').addEventListener('input', e => {
    STATE.km_driven = Number(e.target.value);
    document.getElementById('val-km').textContent = `${STATE.km_driven.toLocaleString('en-IN')} km`;
  });
  document.getElementById('km_driven').addEventListener('change', requestValuation);

  document.getElementById('valuation-form').addEventListener('submit', e => {
    e.preventDefault();
    requestValuation();
  });

  syncControlsFromState();
  renderInsights();
  requestValuation();
}

init().catch(err => console.error('Initialization error:', err));
