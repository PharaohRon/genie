// Small, dependency-free statistics used by the scoring and visitor tests.

/** Repeatable random numbers, so the same scan always gives the same report. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

export function deviation(xs) {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

/**
 * Share of item pairs that `values` puts in the order the page used.
 * Item 0 is the top of the page, so a higher value should come first.
 * 1 = same order, 0.5 = coin flip, 0 = reversed. Ties count as half.
 */
export function pairAgreement(values) {
  let right = 0;
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) {
      total++;
      if (values[i] > values[j]) right++;
      else if (values[i] === values[j]) right += 0.5;
    }
  }
  return total ? right / total : 0.5;
}

/** Solve A x = b with Gaussian elimination and partial pivoting. */
export function solve(A, b) {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

/** Ridge regression. The intercept is not penalised. `rows` are feature vectors. */
export function ridge(rows, y, lambda = 1e-3) {
  const p = rows[0].length;
  const mx = Array.from({ length: p }, (_, j) => mean(rows.map((r) => r[j])));
  const my = mean(y);
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  rows.forEach((r, i) => {
    for (let j = 0; j < p; j++) {
      const xj = r[j] - mx[j];
      b[j] += xj * (y[i] - my);
      for (let k = 0; k < p; k++) A[j][k] += xj * (r[k] - mx[k]);
    }
  });
  for (let j = 0; j < p; j++) A[j][j] += lambda * rows.length;
  const weights = solve(A, b);
  if (!weights) return null;
  const intercept = my - weights.reduce((s, w, j) => s + w * mx[j], 0);
  return { weights, intercept };
}

export const predict = (model, row) =>
  model.intercept + model.weights.reduce((s, w, j) => s + w * row[j], 0);

/** Standard normal quantile (Acklam's approximation). */
export function normalQuantile(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const poly = (coefs, x) => coefs.reduce((s, k) => s * x + k, 0);
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return poly(c, q) / (poly(d, q) * q + 1);
  }
  if (p > 1 - 0.02425) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return (poly(a, r) * q) / (poly(b, r) * r + 1);
}

/** Turn page positions into evenly spread bell-curve targets, top item highest. */
export const positionTargets = (n) =>
  Array.from({ length: n }, (_, i) => normalQuantile((n - i - 0.375) / (n + 0.25)));

export function rSquared(actual, guess) {
  const m = mean(actual);
  const total = actual.reduce((s, y) => s + (y - m) ** 2, 0);
  const left = actual.reduce((s, y, i) => s + (y - guess[i]) ** 2, 0);
  return total ? 1 - left / total : 0;
}

export const round = (x, digits = 2) => Number(x.toFixed(digits));
