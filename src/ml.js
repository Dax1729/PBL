'use strict';

/**
 * Deterministic Mulberry32 PRNG so training and CV splits are 100% reproducible.
 */
function createRng(seed = 42) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleIndices(n, rng) {
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

/* ======================== Evaluation Metrics ======================== */

function computeMetrics(yTrue, yPred) {
  const n = yTrue.length;
  const meanY = yTrue.reduce((a, b) => a + b, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  let absErr = 0;
  let pctErr = 0;
  let logSqErr = 0;

  for (let i = 0; i < n; i++) {
    const err = yTrue[i] - yPred[i];
    ssRes += err * err;
    ssTot += (yTrue[i] - meanY) ** 2;
    absErr += Math.abs(err);
    pctErr += Math.abs(err) / Math.max(0.1, yTrue[i]);
    const le = Math.log1p(Math.max(0, yTrue[i])) - Math.log1p(Math.max(0, yPred[i]));
    logSqErr += le * le;
  }

  return {
    r2: 1 - ssRes / Math.max(1e-12, ssTot),
    rmse: Math.sqrt(ssRes / n),
    mae: absErr / n,
    mape: (pctErr / n) * 100,
    rmsle: Math.sqrt(logSqErr / n)
  };
}

/* ======================== Ridge Regression ======================== */

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    if (Math.abs(div) < 1e-12) continue;

    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map(row => row[n]);
}

function trainRidge(X, y, alpha = 10.0) {
  const n = X.length;
  const p = X[0].length;

  const means = new Array(p).fill(0);
  const stds = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) means[j] += X[i][j];
  }
  for (let j = 0; j < p; j++) means[j] /= n;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      const d = X[i][j] - means[j];
      stds[j] += d * d;
    }
  }
  for (let j = 0; j < p; j++) {
    stds[j] = Math.sqrt(stds[j] / n);
    if (stds[j] < 1e-9) stds[j] = 1;
  }

  const Xs = X.map(row => row.map((v, j) => (v - means[j]) / stds[j]));
  const yMean = y.reduce((a, b) => a + b, 0) / n;

  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    const yc = y[i] - yMean;
    const row = Xs[i];
    for (let j = 0; j < p; j++) {
      Xty[j] += row[j] * yc;
      for (let k = j; k < p; k++) {
        XtX[j][k] += row[j] * row[k];
      }
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) XtX[j][k] = XtX[k][j];
    XtX[j][j] += alpha;
  }

  const weights = solveLinearSystem(XtX, Xty);
  return {
    type: 'ridge',
    means,
    stds,
    yMean,
    weights
  };
}

function predictRidge(model, X) {
  return X.map(row => {
    let pred = model.yMean;
    for (let j = 0; j < model.weights.length; j++) {
      pred += ((row[j] - model.means[j]) / model.stds[j]) * model.weights[j];
    }
    return pred;
  });
}

/* ======================== Decision Tree (CART) ======================== */

function fitRegressionTree(X, y, indices, opts, rng, importanceAccum) {
  const { maxDepth, minSamplesLeaf, featureFraction, l2Reg = 0 } = opts;
  const p = X[0].length;

  function buildNode(nodeIdx, depth) {
    const count = nodeIdx.length;
    let sum = 0;
    for (let i = 0; i < count; i++) sum += y[nodeIdx[i]];
    const leafValue = sum / (count + l2Reg);

    if (depth >= maxDepth || count < minSamplesLeaf * 2) {
      return { leaf: true, value: leafValue };
    }

    // Check if target is nearly constant
    const mean = sum / count;
    let totalVar = 0;
    for (let i = 0; i < count; i++) {
      const d = y[nodeIdx[i]] - mean;
      totalVar += d * d;
    }
    if (totalVar < 1e-10) {
      return { leaf: true, value: leafValue };
    }

    const mTry = Math.max(1, Math.min(p, Math.floor(p * featureFraction)));
    const featPool = shuffleIndices(p, rng).slice(0, mTry);

    let bestGain = 0;
    let bestFeat = -1;
    let bestThresh = 0;
    let bestLeft = null;
    let bestRight = null;

    const totalScore = (sum * sum) / (count + l2Reg);

    for (const f of featPool) {
      // Sort nodeIdx by feature f
      const sorted = nodeIdx.slice().sort((a, b) => X[a][f] - X[b][f]);
      let leftSum = 0;
      let leftCount = 0;

      for (let i = 0; i < count - 1; i++) {
        const idx = sorted[i];
        const nextIdx = sorted[i + 1];
        leftSum += y[idx];
        leftCount++;

        if (X[idx][f] === X[nextIdx][f]) continue;
        if (leftCount < minSamplesLeaf || count - leftCount < minSamplesLeaf) continue;

        const rightSum = sum - leftSum;
        const rightCount = count - leftCount;
        const score =
          (leftSum * leftSum) / (leftCount + l2Reg) +
          (rightSum * rightSum) / (rightCount + l2Reg);
        const gain = score - totalScore;

        if (gain > bestGain) {
          bestGain = gain;
          bestFeat = f;
          bestThresh = 0.5 * (X[idx][f] + X[nextIdx][f]);
          bestLeft = sorted.slice(0, i + 1);
          bestRight = sorted.slice(i + 1);
        }
      }
    }

    if (bestFeat === -1 || bestGain <= 1e-9) {
      return { leaf: true, value: leafValue };
    }

    if (importanceAccum) {
      importanceAccum[bestFeat] += bestGain;
    }

    return {
      leaf: false,
      f: bestFeat,
      t: bestThresh,
      l: buildNode(bestLeft, depth + 1),
      r: buildNode(bestRight, depth + 1)
    };
  }

  return buildNode(indices, 0);
}

function predictSingleTree(tree, row) {
  let node = tree;
  while (!node.leaf) {
    node = row[node.f] <= node.t ? node.l : node.r;
  }
  return node.value;
}

/* ======================== Random Forest Regressor ======================== */

function trainRandomForest(X, y, config = {}) {
  const {
    nTrees = 120,
    maxDepth = 10,
    minSamplesLeaf = 3,
    featureFraction = 0.45,
    seed = 42
  } = config;

  const n = X.length;
  const p = X[0].length;
  const rng = createRng(seed);
  const trees = [];
  const importances = new Array(p).fill(0);

  for (let t = 0; t < nTrees; t++) {
    const boot = new Array(n);
    for (let i = 0; i < n; i++) boot[i] = Math.floor(rng() * n);
    trees.push(
      fitRegressionTree(X, y, boot, { maxDepth, minSamplesLeaf, featureFraction }, rng, importances)
    );
  }

  const impSum = importances.reduce((a, b) => a + b, 0) || 1;
  return {
    type: 'random_forest',
    trees,
    importances: importances.map(v => v / impSum)
  };
}

function predictRandomForest(model, X) {
  return X.map(row => {
    let sum = 0;
    for (let t = 0; t < model.trees.length; t++) {
      sum += predictSingleTree(model.trees[t], row);
    }
    return sum / model.trees.length;
  });
}

function predictRandomForestDistribution(model, row) {
  return model.trees.map(tree => predictSingleTree(tree, row));
}

/* ======================== Gradient Boosted Trees ======================== */

function trainGBDT(X, y, config = {}) {
  const {
    nEstimators = 140,
    learningRate = 0.05,
    maxDepth = 4,
    minSamplesLeaf = 4,
    subsample = 0.8,
    featureFraction = 0.7,
    l2Reg = 2.0,
    seed = 101
  } = config;

  const n = X.length;
  const p = X[0].length;
  const rng = createRng(seed);
  const baseScore = y.reduce((a, b) => a + b, 0) / n;
  const preds = new Array(n).fill(baseScore);
  const residuals = new Array(n);
  const trees = [];
  const importances = new Array(p).fill(0);

  for (let m = 0; m < nEstimators; m++) {
    for (let i = 0; i < n; i++) residuals[i] = y[i] - preds[i];
    const subCount = Math.max(10, Math.floor(n * subsample));
    const subIdx = shuffleIndices(n, rng).slice(0, subCount);

    const tree = fitRegressionTree(
      X,
      residuals,
      subIdx,
      { maxDepth, minSamplesLeaf, featureFraction, l2Reg },
      rng,
      importances
    );
    trees.push(tree);

    for (let i = 0; i < n; i++) {
      preds[i] += learningRate * predictSingleTree(tree, X[i]);
    }
  }

  const impSum = importances.reduce((a, b) => a + b, 0) || 1;
  return {
    type: 'gbdt',
    baseScore,
    learningRate,
    trees,
    importances: importances.map(v => v / impSum)
  };
}

function predictGBDT(model, X) {
  return X.map(row => {
    let pred = model.baseScore;
    for (let t = 0; t < model.trees.length; t++) {
      pred += model.learningRate * predictSingleTree(model.trees[t], row);
    }
    return pred;
  });
}

function predictModel(model, X) {
  if (model.type === 'ridge') return predictRidge(model, X);
  if (model.type === 'random_forest') return predictRandomForest(model, X);
  if (model.type === 'gbdt') return predictGBDT(model, X);
  throw new Error(`Unknown model type: ${model.type}`);
}

module.exports = {
  createRng,
  shuffleIndices,
  computeMetrics,
  trainRidge,
  trainRandomForest,
  trainGBDT,
  predictModel,
  predictRandomForestDistribution
};
