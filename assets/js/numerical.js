'use strict';
/* Algoritma inti: interpolasi lokal dan integrasi panel; tanpa solver eksternal. */
/* Binary search and exact local interpolation */
function lowerIndex(data, t) { let lo = 0, hi = data.length - 1; while (lo + 1 < hi) {
    let m = (lo + hi) >> 1;
    if (data[m].t <= t)
        lo = m;
    else
        hi = m;
} return lo; }
function linearAt(data, t) { let n = data.length; must(t >= data[0].t && t <= data[n - 1].t, 'Waktu berada di luar domain data. Ekstrapolasi tidak diizinkan.'); if (t === data[n - 1].t)
    return data[n - 1].v; const i = lowerIndex(data, t), a = data[i], b = data[i + 1]; return a.v + (t - a.t) * (b.v - a.v) / (b.t - a.t); }
function quadraticAt(nodes, t) { let y = 0; for (let i = 0; i < 3; i++) {
    let term = nodes[i].v;
    for (let j = 0; j < 3; j++)
        if (i !== j)
            term *= (t - nodes[j].t) / (nodes[i].t - nodes[j].t);
    y += term;
} return y; }
function nearest3(data, t) { const i = lowerIndex(data, t), start = clamp(i - 1, 0, data.length - 3); return data.slice(start, start + 3); }
function lagrangeAt(data, t) { must(t >= data[0].t && t <= data.at(-1).t, 'Waktu berada di luar domain.'); return quadraticAt(nearest3(data, t), t); }
function integrateLinear(data, a, b) { must(a >= data[0].t && b <= data.at(-1).t && b > a, 'Batas integrasi harus berada di dalam domain dan a < b.'); let i = lowerIndex(data, a), sum = 0, segments = 0, first = null; while (i < data.length - 1 && data[i].t < b) {
    let l = Math.max(a, data[i].t), r = Math.min(b, data[i + 1].t);
    if (r > l) {
        const vl = linearAtSegment(data[i], data[i + 1], l), vr = linearAtSegment(data[i], data[i + 1], r);
        const area = (r - l) * (vl + vr) / 2;
        sum += area;
        segments++;
        if (!first)
            first = { l, r, vl, vr, area };
    }
    i++;
} return { value: sum, segments, first }; }
function linearAtSegment(p, q, t) { return p.v + (t - p.t) * (q.v - p.v) / (q.t - p.t); }
/* Integrate quadratic Lagrange basis exactly using midpoint-centered polynomial coefficients.
   Panel nodes are triple (t0,t1,t2); every panel owns [t0,t2]. If an odd
   last interval remains it is handled by trapezoid, explicitly reported. */
function integrateQuadraticPanel(p, q, r, l, u) { const m = q.t, scale = Math.max(Math.abs(r.t - p.t), 1e-300); const x = [(p.t - m) / scale, 0, (r.t - m) / scale], y = [p.v, q.v, r.v]; let integral = 0; for (let j = 0; j < 3; j++) {
    const k = (j + 1) % 3, z = (j + 2) % 3, den = (x[j] - x[k]) * (x[j] - x[z]);
    const a = y[j] / den, b = -y[j] * (x[k] + x[z]) / den, c = y[j] * x[k] * x[z] / den;
    const L = (l - m) / scale, U = (u - m) / scale;
    integral += scale * (a * (U ** 3 - L ** 3) / 3 + b * (U ** 2 - L ** 2) / 2 + c * (U - L));
} return integral; }
function integrateSimpson(data, a, b) { must(a >= data[0].t && b <= data.at(-1).t && b > a, 'Batas integrasi harus di dalam domain dan a < b.'); let sum = 0, panels = 0, remainders = 0, first = null, n = data.length; for (let i = 0; i + 2 < n; i += 2) {
    let l = Math.max(a, data[i].t), u = Math.min(b, data[i + 2].t);
    if (u > l) {
        const val = integrateQuadraticPanel(data[i], data[i + 1], data[i + 2], l, u);
        sum += val;
        panels++;
        if (!first)
            first = { p: data[i], q: data[i + 1], r: data[i + 2], l, u, area: val };
    }
} if ((n - 1) % 2) {
    let i = n - 2, l = Math.max(a, data[i].t), u = Math.min(b, data[i + 1].t);
    if (u > l) {
        let vl = linearAtSegment(data[i], data[i + 1], l), vu = linearAtSegment(data[i], data[i + 1], u);
        sum += (u - l) * (vl + vu) / 2;
        remainders++;
    }
} return { value: sum, panels, remainders, first }; }
function referenceV(p, t) { return signal(t, p); }
/* Integral of the ideal generated waveform: exact antiderivatives by phase.
   Square has jump discontinuities, triangle is piecewise linear.
   Values at isolated jump points do not affect the integral. */
function referenceIntegral(p, a, b) {
    const f = p.f, A = p.A, dc = p.offset;
    if (p.shape === 'sin') {
        const w = 2 * Math.PI * f;
        return dc * (b - a) + 2 * A * Math.sin(w * (a + b) / 2) * Math.sin(w * (b - a) / 2) / w;
    }
    const F = t => {
        let phase = f * t, frac = phase - Math.floor(phase);
        if (p.shape === 'square')
            return frac <= .5 ? frac : 1 - frac;
        return frac <= .5 ? -frac + 2 * frac * frac : 3 * frac - 2 * frac * frac - 1;
    };
    return dc * (b - a) + (A / f) * (F(b) - F(a));
}
function errMetric(v, ref) { const abs = Math.abs(v - ref), den = Math.abs(ref); return { abs, percent: den > 1e-12 ? 100 * abs / den : null }; }
