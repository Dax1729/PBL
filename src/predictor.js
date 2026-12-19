'use strict';

const fs = require('fs');
const path = require('path');
const {
  REFERENCE_YEAR,
  CITIES,
  BRANDS,
  FUELS,
  GEARS,
  SELLERS,
  OWNER_ORDINAL,
  normalizeBrand,
  normalizeChoice,
  extractModelFamily,
  transformRecord
} = require('./data');
const { predictModel, predictRandomForestDistribution } = require('./ml');

class CarPricePredictor {
  constructor(artifactPath = path.join(__dirname, '..', 'artifacts', 'model.json')) {
    if (!fs.existsSync(artifactPath)) {
      throw new Error(`Model artifact not found at ${artifactPath}. Run "node train.js" first.`);
    }
    this.artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
  }

  getMetadata() {
    return {
      meta: this.artifact.meta,
      metrics: this.artifact.metrics,
      featureImportances: this.artifact.featureImportances,
      catalog: this.artifact.catalog,
      stats: this.artifact.stats,
      options: {
        cities: CITIES,
        brands: BRANDS,
        fuels: FUELS,
        gears: GEARS,
        transmissions: GEARS,
        sellers: SELLERS,
        owners: Object.keys(OWNER_ORDINAL),
        yearRange: [2002, 2020]
      }
    };
  }

  resolveInput(rawInput) {
    const city = normalizeChoice(rawInput.city, CITIES, 'Bangalore');
    const brand = normalizeBrand(rawInput.brand || 'Maruti');
    const modelName = String(rawInput.model || rawInput.model_family || '').trim();
    const modelFamily = extractModelFamily(modelName, brand);
    const brandCatalog = this.artifact.catalog[brand] || {};
    const specDefaults = brandCatalog[modelFamily] || {};
    const prepMedians = this.artifact.preprocessor.medians;

    const toNum = (val, fallback) => {
      const n = Number(val);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };

    const soldYear = Math.max(2000, Math.min(2026, Math.round(Number(rawInput.sold_year) || specDefaults.typicalYear || 2016)));
    const kmDriven = Math.max(500, Math.round(Number(rawInput.km_driven ?? 45000)));
    const fuel = normalizeChoice(rawInput.fuel, FUELS, specDefaults.typicalFuel || 'Petrol');
    const gear = normalizeChoice(rawInput.gear, GEARS, specDefaults.typicalGear || 'Manual');
    const seller = normalizeChoice(rawInput.seller, SELLERS, 'Dealer');
    const ownerType = OWNER_ORDINAL[rawInput.owner_type] ? rawInput.owner_type : 'First Owner';

    return {
      city,
      raw_model: modelName || modelFamily,
      model_family: modelFamily,
      brand,
      sold_year: soldYear,
      age: Math.max(0.5, REFERENCE_YEAR - soldYear),
      km_driven: kmDriven,
      fuel,
      gear,
      seller,
      owner_type: ownerType,
      owner_rank: OWNER_ORDINAL[ownerType],
      engine_cc: toNum(rawInput.engine_cc, specDefaults.typicalEngineCc || prepMedians.engine_cc),
      power_bhp: toNum(rawInput.power_bhp, specDefaults.typicalPowerBhp || prepMedians.power_bhp),
      torque_nm: toNum(rawInput.torque_nm, specDefaults.typicalTorqueNm || prepMedians.torque_nm),
      mileage_kmpl: toNum(rawInput.mileage_kmpl, specDefaults.typicalMileageKmpl || prepMedians.mileage_kmpl),
      seats: toNum(rawInput.seats, specDefaults.typicalSeats || prepMedians.seats),
      is_awd_4x4: rawInput.is_awd_4x4 ? 1 : undefined,
      is_top_trim: rawInput.is_top_trim ? 1 : undefined
    };
  }

  predictSingleRaw(record) {
    const x = transformRecord(record, this.artifact.preprocessor);
    const X = [x];
    const logRidge = predictModel(this.artifact.models.ridge, X)[0];
    const logRf = predictModel(this.artifact.models.random_forest, X)[0];
    const logGbdt = predictModel(this.artifact.models.gbdt, X)[0];
    const logEnsemble = 0.45 * logRidge + 0.4 * logGbdt + 0.15 * logRf;

    const treeDist = predictRandomForestDistribution(this.artifact.models.random_forest, x);
    const meanTree = treeDist.reduce((a, b) => a + b, 0) / treeDist.length;
    const treeVar = treeDist.reduce((s, v) => s + (v - meanTree) ** 2, 0) / treeDist.length;
    const rmsleBase = this.artifact.metrics.ensemble.rmsle;
    const totalLogStd = Math.sqrt(0.6 * rmsleBase * rmsleBase + 0.4 * treeVar);

    return {
      ridge: Math.exp(logRidge),
      random_forest: Math.exp(logRf),
      gbdt: Math.exp(logGbdt),
      ensemble: Math.exp(logEnsemble),
      lowLakhs: Math.exp(logEnsemble - 1.15 * totalLogStd),
      highLakhs: Math.exp(logEnsemble + 1.15 * totalLogStd)
    };
  }

  predict(rawInput) {
    const resolved = this.resolveInput(rawInput);
    const base = this.predictSingleRaw(resolved);

    const depreciationForecast = [];
    for (let yrOffset = 0; yrOffset <= 5; yrOffset++) {
      const futureRec = {
        ...resolved,
        sold_year: resolved.sold_year - yrOffset,
        age: resolved.age + yrOffset,
        km_driven: resolved.km_driven + yrOffset * 12000
      };
      const pred = this.predictSingleRaw(futureRec);
      depreciationForecast.push({
        yearsAhead: yrOffset,
        projectedKm: futureRec.km_driven,
        priceLakhs: +pred.ensemble.toFixed(2)
      });
    }

    const sensitivities = [];
    const altCity = resolved.city === 'Bangalore' ? 'Jaipur' : 'Bangalore';
    const cityPred = this.predictSingleRaw({ ...resolved, city: altCity });
    sensitivities.push({
      label: `Listed in ${altCity}`,
      deltaLakhs: +(cityPred.ensemble - base.ensemble).toFixed(2)
    });

    const altGear = resolved.gear === 'Automatic' ? 'Manual' : 'Automatic';
    const gearPred = this.predictSingleRaw({ ...resolved, gear: altGear });
    sensitivities.push({
      label: `Switch to ${altGear}`,
      deltaLakhs: +(gearPred.ensemble - base.ensemble).toFixed(2)
    });

    if (resolved.owner_rank > 1) {
      const firstOwnerPred = this.predictSingleRaw({ ...resolved, owner_type: 'First Owner', owner_rank: 1 });
      sensitivities.push({
        label: 'If First Owner',
        deltaLakhs: +(firstOwnerPred.ensemble - base.ensemble).toFixed(2)
      });
    } else {
      const secondOwnerPred = this.predictSingleRaw({ ...resolved, owner_type: 'Second Owner', owner_rank: 2 });
      sensitivities.push({
        label: 'If Second Owner',
        deltaLakhs: +(secondOwnerPred.ensemble - base.ensemble).toFixed(2)
      });
    }

    if (resolved.km_driven > 20000) {
      const lowerKmPred = this.predictSingleRaw({ ...resolved, km_driven: Math.max(5000, resolved.km_driven - 25000) });
      sensitivities.push({
        label: '25,000 km Less Driven',
        deltaLakhs: +(lowerKmPred.ensemble - base.ensemble).toFixed(2)
      });
    }

    const brandMeta = this.artifact.stats.brandStats.find(b => b.brand === resolved.brand);
    const modelMeta = (this.artifact.catalog[resolved.brand] || {})[resolved.model_family];

    return {
      input: resolved,
      predictedPriceLakhs: +base.ensemble.toFixed(2),
      predictedPriceINR: Math.round(base.ensemble * 100000),
      confidenceRangeLakhs: [+base.lowLakhs.toFixed(2), +base.highLakhs.toFixed(2)],
      modelBreakdown: {
        ensemble: +base.ensemble.toFixed(2),
        ridge: +base.ridge.toFixed(2),
        gbdt: +base.gbdt.toFixed(2),
        random_forest: +base.random_forest.toFixed(2)
      },
      marketBenchmark: {
        brandAvgLakhs: brandMeta ? brandMeta.avgPrice : this.artifact.stats.priceSummary.mean,
        modelAvgLakhs: modelMeta ? modelMeta.avgPriceLakhs : this.artifact.stats.priceSummary.mean,
        globalAvgLakhs: this.artifact.stats.priceSummary.mean
      },
      depreciationForecast,
      sensitivities
    };
  }
}

module.exports = { CarPricePredictor };
