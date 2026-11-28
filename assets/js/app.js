'use strict';
/* Dashboard state, event handlers, rendering, validation, charts and report. Core formulas: numerical.js. CSV parsing: data.js. */
const $ = id => document.getElementById(id);
const state = { page: 'overview', source: 'synthetic', goal: 'interp', data: null, meta: null, result: null, results: { interp: null, integral: null }, references: { interp: null, integral: null }, quality: null };
const fmt = (v, d = 7) => Number.isFinite(v) ? Number(v).toPrecision(d).replace(/(?:\.0+|(?<=\.[0-9]*?)0+)(e|$)/, '$1') : '—';
const fixed = (v, d = 5) => Number.isFinite(v) ? Number(v).toFixed(d) : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const must = (condition, msg) => { if (!condition)
    throw new Error(msg); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const xdomain = data => [data[0].t, data[data.length - 1].t];
const sourceNames = { synthetic: 'Sinyal sintetis', csv: 'CSV pengguna' };
function showMsg(el, msg, type = 'warning') { el.innerHTML = '<div class="note ' + (type === 'danger' ? 'danger' : type === 'success' ? '' : 'warning') + '">' + esc(msg) + '</div>'; }
function openPage(name) { state.page = name; document.querySelectorAll('.page').forEach(p => { const active = p.id === 'page-' + name; p.classList.toggle('active', active); p.setAttribute('aria-hidden', active ? 'false' : 'true'); }); document.querySelectorAll('[data-page]').forEach(b => { const active = b.dataset.page === name; b.classList.toggle('active', active); if (active)
    b.setAttribute('aria-current', 'page');
else
    b.removeAttribute('aria-current'); }); $('crumb').textContent = ({ overview: 'Beranda', data: 'Pengelolaan Data', inspect: 'Visualisasi', method: 'Perhitungan Numerik', results: 'Evaluasi Hasil', engineering: 'Interpretasi Teknik', report: 'Laporan', guide: 'Panduan Penggunaan' })[name]; const mobileLocation = $('mobileLocation'); if (mobileLocation) {
    mobileLocation.textContent = ({ overview: 'Beranda', data: 'Data', inspect: 'Grafik', method: 'Perhitungan', results: 'Evaluasi', engineering: 'Interpretasi', report: 'Laporan', guide: 'Panduan' })[name] || $('crumb').textContent;
    mobileLocation.title = $('crumb').textContent;
} if (name === 'inspect')
    renderInspect(); if (name === 'method')
    renderMethod(); if (name === 'results')
    renderResults(); if (name === 'engineering')
    renderEngineering(); if (name === 'report')
    renderReport(); window.scrollTo({ top: 0, behavior: 'instant' }); }
document.querySelectorAll('[data-page],[data-go]').forEach(b => b.addEventListener('click', () => openPage(b.dataset.page || b.dataset.go)));
document.querySelectorAll('[data-scroll]').forEach(b => b.addEventListener('click', () => $(b.dataset.scroll).scrollIntoView({ behavior: 'smooth' })));
document.querySelectorAll('[data-source]').forEach(b => b.addEventListener('click', () => { state.source = b.dataset.source; document.querySelectorAll('[data-source]').forEach(e => e.classList.toggle('selected', e === b)); ['synthetic', 'csv'].forEach(s => $('source-' + s).classList.toggle('hidden', s !== state.source)); $('loadFeedback').innerHTML = ''; }));
// One dataset, two independent analysis results and reference inputs.
function clearSession() {
    state.results = { interp: null, integral: null };
    state.references = { interp: null, integral: null };
    state.result = null;
    $('printArea').innerHTML = '';
}
function invalidateResult(kind) {
    state.results[kind] = null;
    state.result = state.results[state.goal];
    $('printArea').innerHTML = '';
    syncNav();
}
function clearReference(kind) {
    state.references[kind] = null;
    if (state.goal === kind) {
        $('referenceValue').value = '';
        $('referenceDetail').value = '';
    }
}
function selectGoal(kind) {
    if (state.goal !== kind) {
        state.references[state.goal] = { value: $('referenceValue').value, detail: $('referenceDetail').value, kind: $('referenceKind').value };
        state.goal = kind;
        const ref = state.references[kind];
        $('referenceValue').value = ref?.value || '';
        $('referenceDetail').value = ref?.detail || '';
        $('referenceKind').value = ref?.kind || 'Perhitungan manual';
        // Restore the validation key when returning to the same reference context.
        $('referenceValue').dispatchEvent(new Event('session-reference-restored'));
    }
    state.result = state.results[kind];
    document.querySelectorAll('[data-goal]').forEach(b => b.classList.toggle('selected', b.dataset.goal === kind));
    $('interpControls').classList.toggle('hidden', kind !== 'interp');
    $('integralControls').classList.toggle('hidden', kind !== 'integral');
    $('calcFeedback').innerHTML = '';
    updateReferenceUnit();
    syncNav();
}
document.querySelectorAll('[data-goal]').forEach(b => b.addEventListener('click', () => selectGoal(b.dataset.goal)));
function getParams() { must(['amplitude', 'frequency', 'offset', 'duration', 'samples'].every(id => $(id).value.trim() !== ''), 'Lengkapi amplitudo, frekuensi, ofset DC, durasi, dan jumlah sampel.'); const p = { shape: $('waveShape').value, A: Number($('amplitude').value), f: Number($('frequency').value), offset: Number($('offset').value), T: Number($('duration').value), N: Number($('samples').value) }; must([p.A, p.f, p.offset, p.T, p.N].every(Number.isFinite), 'Semua parameter harus berupa bilangan yang valid.'); must(p.A >= 0 && p.A <= 1e8, 'Amplitudo harus berada pada rentang 0–100.000.000 V.'); must(p.f > 0 && p.f <= 1e8, 'Frekuensi harus positif dan tidak melebihi 100 MHz.'); must(p.T > 0 && p.T <= 1e6, 'Durasi harus lebih besar dari nol dan tidak melebihi 1.000.000 detik.'); must(Number.isInteger(p.N) && p.N >= 3 && p.N <= 200000, 'Jumlah sampel harus bilangan bulat antara 3 dan 200.000.'); must(p.f * p.T <= 1e6, 'Terlalu banyak periode untuk direpresentasikan dengan tepat. Kurangi frekuensi atau durasi.'); return p; }
function saveData(data, meta) { const q = quality(data); $('referenceValue').value = ''; $('referenceDetail').value = ''; state.data = data; state.meta = meta; state.quality = q; clearSession(); $('methodArea').dataset.init = ''; $('queryTime').value = ''; $('boundA').value = ''; $('boundB').value = ''; syncNav(); showMsg($('loadFeedback'), q.n + ' sampel berhasil dibaca. Data telah diperiksa. Lanjutkan untuk melihat grafik.', 'success'); openPage('inspect'); }
function syncNav() { const snap = state.quality; const n = (id, value) => { const el = $(id); if (el)
    el.textContent = value; }; n('ovSamples', snap ? snap.n.toLocaleString('id-ID') : '—'); n('ovDuration', snap ? fmt(snap.t1 - snap.t0, 6) : '—'); n('ovPeak', snap ? fmt(Math.max(Math.abs(snap.vmin), Math.abs(snap.vmax)), 6) : '—'); n('ovSource', state.meta ? state.meta.title : 'Belum dipilih'); $('goInspectBtn').disabled = !state.data; $('goMethodBtn').disabled = !state.data; $('goResultsBtn').disabled = !Object.values(state.results).some(Boolean); $('goReportBtn').disabled = !state.result; }
$('generateBtn').onclick = () => { try {
    let p = getParams();
    saveData(makeSynthetic(p), { type: 'synthetic', title: 'Sinyal ' + ({ sin: 'sinus', square: 'kotak', triangle: 'segitiga' })[p.shape] + ' sintetis', params: p, source: 'Generator sinyal Waveform Analyzer', format: 't (s), V (V)' });
}
catch (e) {
    showMsg($('loadFeedback'), e.message, 'danger');
} };
$('uploadBtn').onclick = async () => { try {
    let file = $('csvFile').files[0];
    must(file, 'Pilih file CSV terlebih dahulu.');
    must(file.size < 25e6, 'Ukuran file maksimum adalah 25 MB.');
    const tc = $('csvTimeCol').value.trim(), vc = $('csvVoltageCol').value.trim();
    must((!tc && !vc) || (tc && vc), 'Isi kedua indeks kolom, atau kosongkan keduanya.');
    const ti = tc ? Number(tc) - 1 : null, vi = vc ? Number(vc) - 1 : null;
    must(ti === null || (Number.isInteger(ti) && Number.isInteger(vi) && ti >= 0 && vi >= 0 && ti !== vi), 'Indeks kolom harus bilangan bulat positif dan berbeda.');
    const res = parseCSV(await file.text(), ti, vi);
    const ts = Number($('csvTimeUnit').value), vs = Number($('csvVoltageUnit').value);
    const converted = res.rows.map(p => ({ t: p.t * ts, v: p.v * vs }));
    saveData(converted, { type: 'csv', title: file.name, origin: $('csvDataCategory').value, source: 'Berkas lokal: ' + file.name + ($('csvSourceNote').value.trim() ? ' · Asal dinyatakan: ' + $('csvSourceNote').value.trim() : ''), format: res.format + '; konversi waktu ×' + ts + '; tegangan ×' + vs });
}
catch (e) {
    showMsg($('loadFeedback'), e.message, 'danger');
} };
function runCalculation() { must(state.data, 'Data belum dimasukkan.'); const d = state.data, q = state.quality, p = state.meta?.params; let out; if (state.goal === 'interp') {
    const t = Number($('queryTime').value);
    must($('queryTime').value.trim() && Number.isFinite(t), 'Waktu yang dimasukkan tidak valid.');
    must(t >= q.t0 && t <= q.t1, 'Waktu t harus berada dalam rentang ' + fmt(q.t0) + ' sampai ' + fmt(q.t1) + ' s.');
    const i = lowerIndex(d, t), L = linearAt(d, t), Q = lagrangeAt(d, t), nodes = nearest3(d, t), ref = p ? referenceV(p, t) : null;
    out = { kind: 'interp', t, linear: L, quadratic: Q, nodes, segment: [d[i], d[i + 1]], ref, errors: ref === null ? null : [errMetric(L, ref), errMetric(Q, ref)] };
}
else {
    const a = Number($('boundA').value), b = Number($('boundB').value);
    must($('boundA').value.trim() && $('boundB').value.trim() && Number.isFinite(a) && Number.isFinite(b), 'Batas integrasi harus angka yang valid.');
    must(a >= q.t0 && b <= q.t1 && a < b, 'Rentang harus memenuhi t_min ≤ a < b ≤ t_max.');
    const trap = integrateLinear(d, a, b), simp = integrateSimpson(d, a, b), ref = p ? referenceIntegral(p, a, b) : null;
    out = { kind: 'integral', a, b, trap, simp, ref, errors: ref === null ? null : [errMetric(trap.value, ref), errMetric(simp.value, ref)] };
} const rawRef = $('referenceValue').value.trim(); if (rawRef) {
    must($('referenceDetail').value.trim(), 'Tuliskan sumber nilai pembanding pada waktu atau interval yang dipilih.');
    const userRef = Number(rawRef);
    must(Number.isFinite(userRef), 'Nilai referensi harus bilangan yang valid.');
    out.analyticalRef = out.ref;
    out.ref = userRef;
    out.refSource = 'Referensi pengguna — ' + $('referenceKind').value + ($('referenceDetail').value.trim() ? ' · ' + $('referenceDetail').value.trim() : '');
    out.refIsUser = true;
    out.errors = out.kind === 'interp' ? [errMetric(out.linear, userRef), errMetric(out.quadratic, userRef)] : [errMetric(out.trap.value, userRef), errMetric(out.simp.value, userRef)];
}
else if (out.ref !== null) {
    out.refSource = 'Solusi analitik model sinyal sintetis (' + state.meta.params.shape + ')';
    out.refIsUser = false;
}
else {
    out.refSource = null;
    out.refIsUser = false;
} out.at = new Date().toLocaleString('id-ID'); state.results[out.kind] = out; state.result = out; $('printArea').innerHTML = ''; syncNav(); return out; }
$('calculateBtn').onclick = () => { try {
    runCalculation();
    $('calcFeedback').innerHTML = '';
    openPage('results');
}
catch (e) {
    showMsg($('calcFeedback'), e.message, 'danger');
} };
function plotSVG(data, { mark = [], range = null, reference = null, labels = true } = {}) { if (!data?.length)
    return ''; let pts = data; const W = 900, H = 315, L = 65, R = 20, T = 18, B = 50; let xl = range ? range[0] : data[0].t, xr = range ? range[1] : data.at(-1).t; must(xr > xl, 'Rentang grafik tidak valid'); const filtered = data.filter(p => p.t >= xl && p.t <= xr), vdata = filtered.length ? filtered : data; let ymin = Math.min(...vdata.filter((_, i) => i % Math.max(1, Math.floor(vdata.length / 2000)) === 0).map(p => p.v)), ymax = Math.max(...vdata.filter((_, i) => i % Math.max(1, Math.floor(vdata.length / 2000)) === 0).map(p => p.v)); for (let pt of mark)
    if (pt.t >= xl && pt.t <= xr) {
        ymin = Math.min(ymin, pt.v);
        ymax = Math.max(ymax, pt.v);
    } if (!Number.isFinite(ymin) || !Number.isFinite(ymax)) {
    ymin = -1;
    ymax = 1;
} let pad = Math.max((ymax - ymin) * .13, Math.max(Math.abs(ymax), Math.abs(ymin), 1) * .02); ymin -= pad; ymax += pad; let X = x => L + (x - xl) / (xr - xl) * (W - L - R), Y = v => T + (ymax - v) / (ymax - ymin) * (H - T - B); let tick = ''; for (let i = 0; i <= 5; i++) {
    let x = L + i / 5 * (W - L - R), t = xl + (xr - xl) * i / 5;
    tick += `<line x1="${x}" y1="${T}" x2="${x}" y2="${H - B}" stroke="#e2e7dd"/><text x="${x}" y="${H - B + 22}" text-anchor="middle" fill="#647069" font-size="11">${esc(fmt(t, 4))}</text>`;
} for (let i = 0; i <= 4; i++) {
    let y = T + i / 4 * (H - T - B), v = ymax - (ymax - ymin) * i / 4;
    tick += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="#e2e7dd"/><text x="${L - 11}" y="${y + 4}" text-anchor="end" fill="#647069" font-size="11">${esc(fmt(v, 4))}</text>`;
} const step = Math.max(1, Math.ceil(data.length / 1800)), coords = []; for (let i = 0; i < data.length; i += step) {
    let p = data[i];
    if (p.t >= xl && p.t <= xr)
        coords.push(`${X(p.t).toFixed(2)},${Y(p.v).toFixed(2)}`);
} let last = data.at(-1); if (last.t >= xl && last.t <= xr)
    coords.push(`${X(last.t).toFixed(2)},${Y(last.v).toFixed(2)}`); const path = `<polyline points="${coords.join(' ')}" fill="none" stroke="#17191c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`; let dots = mark.map(p => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="6.5" fill="#b9ff66" stroke="#17191c" stroke-width="2.2"><title>${esc('t=' + fmt(p.t) + ' s · V=' + fmt(p.v) + ' V')}</title></circle>`).join(''); let refl = ''; if (reference) {
    let arr = [];
    for (let j = 0; j <= 500; j++) {
        let t = xl + (xr - xl) * j / 500;
        arr.push(`${X(t).toFixed(2)},${Y(reference(t)).toFixed(2)}`);
    }
    refl = `<polyline points="${arr.join(' ')}" fill="none" stroke="#8ac13b" stroke-width="2" stroke-dasharray="7 5"/>`;
} return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik tegangan terhadap waktu"><rect x="0" y="0" width="${W}" height="${H}" rx="8" fill="#fbfcf9"/>${tick}<line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#4d5750"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" stroke="#4d5750"/>${path}${refl}${dots}<text x="${(W + L) / 2}" y="${H - 7}" font-size="13" fill="#39433d" text-anchor="middle">Waktu (s)</text><text x="17" y="${H / 2}" font-size="13" fill="#39433d" transform="rotate(-90 17 ${H / 2})" text-anchor="middle">Tegangan (V)</text></svg>`; }
function metricsHTML(q) { return `<div class="statrow"><div class="stat"><label>Jumlah sampel</label><b>${q.n.toLocaleString('id-ID')}</b></div><div class="stat"><label>Durasi (s)</label><b>${fmt(q.t1 - q.t0)}</b></div><div class="stat"><label>V minimum (V)</label><b>${fmt(q.vmin)}</b></div><div class="stat"><label>V maksimum (V)</label><b>${fmt(q.vmax)}</b></div></div>`; }
function renderInspect() { if (!state.data) {
    $('inspectContent').innerHTML = '<div class="empty"><h3>Belum ada data untuk diperiksa</h3><p>Mulai dari tahap 1 dengan membuat atau mengimpor sinyal.</p><button class="btn" data-go="data">Masukkan data →</button></div>';
    bindDynamic();
    return;
} const q = state.quality, meta = state.meta; let uniform = q.uniform; let aliasWarning = meta.type === 'synthetic' && meta.params?.f * q.dtmean >= .5; let warning = aliasWarning ? 'Jumlah sampel terlalu sedikit untuk frekuensi yang dipilih. Gelombang dapat ditampilkan secara keliru (aliasing).' : meta.type === 'synthetic' && meta.params.shape !== 'sin' ? 'Sinyal ini memiliki perubahan bentuk yang tajam. Gunakan lebih banyak sampel jika memerlukan ketelitian lebih tinggi.' : !uniform ? 'Jarak waktu antar sampel tidak seragam. Sistem tetap menggunakan waktu aktual setiap titik saat menghitung.' : 'Jarak waktu antar sampel hampir seragam.'; $('inspectContent').innerHTML = `<div class="card"><div class="toprow"><div><h3>${esc(meta.title)}</h3><p>Asal: ${esc(meta.source)}</p></div><span class="pill ${meta.type === 'synthetic' ? '' : 'gray'}">${meta.type === 'csv' ? 'CSV pengguna' : meta.type === 'simulation' ? 'Simulasi internal' : 'Data sintetis'}</span></div><div class="chartbox" id="inspectionPlot">${interactiveChartHTML("inspect")}</div><div style="margin-top:15px">${metricsHTML(q)}</div><details class="inspection-details"><summary>Rincian kualitas data <span aria-hidden="true">⌄</span></summary><div class="inspection-stats"><div class="stat"><label>Rentang waktu (s)</label><b>${fmt(q.t0)} — ${fmt(q.t1)}</b></div><div class="stat"><label>Interval rata-rata (s)</label><b>${fmt(q.dtmean)}</b></div><div class="stat"><label>Interval terkecil (s)</label><b>${fmt(q.dmin)}</b></div><div class="stat"><label>Interval terbesar (s)</label><b>${fmt(q.dmax)}</b></div><div class="stat"><label>Rata-rata tegangan (V)</label><b>${fmt(q.mean)}</b></div><div class="stat"><label>RMS sampel (V)</label><b>${fmt(q.rms)}</b></div></div></details><div class="note ${aliasWarning ? 'danger' : 'warning'}">${esc(warning)}</div><div class="actions"><button class="btn ghost sm" id="downloadDataBtn">Unduh data CSV</button></div></div>`; $('downloadDataBtn').onclick = downloadData; mountAllCharts(); }
function renderMethod() { const has = !!state.data; $('noDataMethod').classList.toggle('hidden', has); $('methodArea').classList.toggle('hidden', !has); if (!has)
    return; const q = state.quality; if (!$('methodArea').dataset.init) {
    $('queryTime').value = String(q.t0 + (q.t1 - q.t0) / 2);
    $('boundA').value = String(q.t0);
    $('boundB').value = String(q.t1);
    $('methodArea').dataset.init = 'yes';
} $('queryRange').textContent = 'Domain: ' + fmt(q.t0) + ' – ' + fmt(q.t1) + ' s'; $('interpControls').classList.toggle('hidden', state.goal !== 'interp'); $('integralControls').classList.toggle('hidden', state.goal !== 'integral'); }
function resetBounds() { ['queryTime', 'boundA', 'boundB'].forEach(id => $(id).value = ''); delete $('methodArea').dataset.init; }
const oldSave = saveData;
saveData = function (data, meta) { resetBounds(); oldSave(data, meta); };
function errorText(e) { return e ? `Galat absolut: <b>${fmt(e.abs)}</b>${e.percent === null ? ' · Galat relatif tidak dihitung karena nilai acuan mendekati nol.' : ' · Galat relatif: <b>' + fmt(e.percent, 6) + '%</b>'}` : 'Tidak tersedia referensi analitik yang sah.'; }
function nodesTable(nodes) { return `<div class="tablewrap"><table><thead><tr><th>Titik</th><th>t (s)</th><th>V (V)</th></tr></thead><tbody>${nodes.map((p, i) => `<tr><td>${i + 1}</td><td class="num">${fmt(p.t, 11)}</td><td class="num">${fmt(p.v, 11)}</td></tr>`).join('')}</tbody></table></div>`; }
function referenceNotice(out) { return out.ref === null ? '<div class="note warning"><b>Nilai acuan belum tersedia.</b> Selisih antarmetode dan residual hold-out membantu menilai konsistensi hasil. Tambahkan pembanding independen atau perhitungan manual yang setara untuk menghitung galat.</div>' : out.refIsUser ? '<div class="note"><b>Pembanding dimasukkan oleh pengguna.</b> Galat dihitung terhadap nilai rujukan yang diberikan (' + esc(out.refSource) + '). Sistem tidak dapat memverifikasi ketepatan asal, satuan, atau independensi nilai pembanding.</div>' : '<div class="note"><b>Solusi analitik model sintetis.</b> Galat dihitung terhadap persamaan sinyal ideal yang menghasilkan data. Validasi ini mengukur ketepatan metode terhadap model matematis ideal.</div>'; }
function renderResults() {
    if (!state.result) {
        $('resultsContent').innerHTML = '<div class="empty"><h3>Belum ada perhitungan</h3><p>Pilih data dan jalankan metode numerik pada tahap 3 untuk menampilkan hasil yang dapat diperiksa.</p><button class="btn" data-go="method">Atur analisis →</button></div>';
        bindDynamic();
        return;
    }
    const o = state.result, d = state.data, q = state.quality;
    const interp = o.kind === 'interp';
    let html = '';
    if (interp) {
        let delta = Math.abs(o.linear - o.quadratic), p = state.meta.params;
        html = `<div class="grid two"><div class="card lime"><span class="tiny">Interpolasi linear</span><div class="metric" style="font-size:36px;margin:12px 0">${fmt(o.linear, 7)} <small style="color:var(--ink)">V</small></div><div>Estimasi berdasarkan dua sampel yang mengapit waktu target.</div></div><div class="card dark"><span class="tiny" style="color:var(--lime)">Lagrange kuadratik</span><div class="metric" style="font-size:36px;margin:12px 0">${fmt(o.quadratic, 7)} <small style="color:#dae1d7">V</small></div><div>Estimasi polinomial melalui tiga sampel terdekat.</div></div></div><div class="sectionhead"><h2>Visualisasi estimasi</h2></div><div class="card soft"><div class="chartbox">${interactiveChartHTML("results")}</div><div class="chartlegend"><span><i class="swatch black"></i> Gelombang sampel</span><span>● Titik hasil estimasi pada t = ${fmt(o.t, 9)} s</span></div></div><div class="sectionhead"><h2>Langkah perhitungan yang dapat diaudit</h2></div><div class="grid two"><div class="card"><h3>01 · Interpolasi linear</h3><div class="formula">V(t) = V₀ + (t−t₀) × (V₁−V₀)/(t₁−t₀)\n\nt₀ = ${fmt(o.segment[0].t, 12)} s\nt₁ = ${fmt(o.segment[1].t, 12)} s\nV₀ = ${fmt(o.segment[0].v, 12)} V\nV₁ = ${fmt(o.segment[1].v, 12)} V\nt   = ${fmt(o.t, 12)} s\n\nHasil = ${fmt(o.linear, 12)} V</div></div><div class="card"><h3>02 · Interpolasi Lagrange</h3><div class="formula">P₂(t) = Σ [Vᵢ × Π (t−tⱼ)/(tᵢ−tⱼ)]\ni = 0,1,2; j ≠ i\n\nTiga simpul terdekat:\n${o.nodes.map((p, i) => `t${i} = ${fmt(p.t, 12)} s  ·  V${i} = ${fmt(p.v, 12)} V`).join('\n')}\n\nHasil = ${fmt(o.quadratic, 12)} V</div></div></div><div class="sectionhead"><h2>Data pendukung dan evaluasi</h2></div><div class="grid two"><div class="card"><h3>Tiga simpul yang digunakan</h3>${nodesTable(o.nodes)}</div><div class="card"><h3>Perbandingan hasil</h3><div class="stat"><label>Selisih absolut antara metode (V)</label><b>${fmt(delta, 10)}</b></div><p class="fine">${o.ref === null ? 'Tidak ada nilai acuan yang diketahui.' : 'Nilai acuan (' + esc(o.refSource) + '): ' + fmt(o.ref, 12) + ' V.'}</p>${o.errors ? `<p class="fine">Linear — ${errorText(o.errors[0])}</p><p class="fine">Lagrange — ${errorText(o.errors[1])}</p>` : ''}</div></div>${referenceNotice(o)}${convergenceHTML(o)}`;
    }
    else {
        let delta = Math.abs(o.trap.value - o.simp.value), odd = o.simp.remainders > 0;
        html = `<div class="grid two"><div class="card lime"><span class="tiny">Trapesium majemuk</span><div class="metric" style="font-size:34px;margin:12px 0">${fmt(o.trap.value, 7)} <small style="color:var(--ink)">V·s</small></div><div>${o.trap.segments} potongan interval terintegrasi.</div></div><div class="card dark"><span class="tiny" style="color:var(--lime)">Simpson · panel kuadratik</span><div class="metric" style="font-size:34px;margin:12px 0">${fmt(o.simp.value, 7)} <small style="color:#dae1d7">V·s</small></div><div>${o.simp.panels} panel kuadratik${odd ? ', ditambah ' + o.simp.remainders + ' interval trapesium' : ''}.</div></div></div><div class="sectionhead"><h2>Domain integrasi</h2></div><div class="card soft"><div class="chartbox">${interactiveChartHTML("results")}</div><div class="chartlegend"><span><i class="swatch black"></i> V(t) pada domain integrasi</span><span>a = ${fmt(o.a)} s · b = ${fmt(o.b)} s</span></div><div class="note">Integral bertanda ∫ V(t) dt dapat bernilai positif, nol, atau negatif. Untuk menghitung energi listrik, diperlukan informasi tambahan seperti arus atau resistansi.</div></div><div class="sectionhead"><h2>Rumus dan prosedur numerik</h2></div><div class="grid two"><div class="card"><h3>01 · Trapesium majemuk</h3><div class="formula">I ≈ Σ [(tᵢ₊₁−tᵢ) × (Vᵢ+Vᵢ₊₁)/2]\n\nBatas: [${fmt(o.a, 10)}, ${fmt(o.b, 10)}] s\nJumlah potongan: ${o.trap.segments}\n${o.trap.first ? `Potongan pertama:\n  [${fmt(o.trap.first.l, 9)}, ${fmt(o.trap.first.r, 9)}] s\n  V kiri = ${fmt(o.trap.first.vl, 9)} V\n  V kanan = ${fmt(o.trap.first.vr, 9)} V\n  Luas = ${fmt(o.trap.first.area, 10)} V·s\n` : ''}\nTotal = ${fmt(o.trap.value, 12)} V·s</div></div><div class="card"><h3>02 · Simpson berbasis Lagrange</h3><div class="formula">P₂(t) = Σ Vᵢ Lᵢ(t) untuk tiga simpul\nI_panel = ∫ P₂(t) dt, secara eksak\n\nJumlah panel: ${o.simp.panels}\nSisa satu interval: ${o.simp.remainders}\n${o.simp.first ? `Panel pertama:\n  t = ${[o.simp.first.p, o.simp.first.q, o.simp.first.r].map(x => fmt(x.t, 9)).join(', ')} s\n  Rentang dipakai = [${fmt(o.simp.first.l, 9)}, ${fmt(o.simp.first.u, 9)}] s\n  Luas panel = ${fmt(o.simp.first.area, 11)} V·s\n` : ''}\nTotal = ${fmt(o.simp.value, 12)} V·s</div><p class="fine">Pada grid seragam, integrasi tiga titik lengkap identik dengan Simpson 1/3. Untuk grid tidak seragam, gunakan integral polinom kuadratik dengan posisi waktu aktual. Bobot klasik h/3 × (1,4,1) berlaku pada grid seragam.</p></div></div><div class="sectionhead"><h2>Perbandingan dan validasi</h2></div><div class="card"><div class="stat"><label>Selisih absolut antarmetode (V·s)</label><b>${fmt(delta, 11)}</b></div>${o.ref === null ? '<p>Nilai referensi tidak diketahui pada sumber ini.</p>' : `<p>Referensi (${esc(o.refSource)}): <b>${fmt(o.ref, 12)} V·s</b></p><p class="fine">Trapesium — ${errorText(o.errors[0])}</p><p class="fine">Simpson — ${errorText(o.errors[1])}</p>`}</div>${referenceNotice(o)}${odd ? '<div class="note warning">Dataset memiliki jumlah interval ganjil. Metode Simpson menggunakan panel kuadratik pada interval berpasangan, dan trapesium untuk interval terakhir. Ini dinyatakan agar tidak terjadi klaim keliru bahwa seluruh rentang dihitung dengan aturan Simpson klasik.</div>' : ''}${convergenceHTML(o)}`;
    }
    
    $('resultsContent').innerHTML = html;
}
function localRange(d, t) { let i = lowerIndex(d, t), s = Math.max(0, i - 15), e = Math.min(d.length - 1, i + 15); return [d[s].t, d[e].t]; }
function engineeringText(o) { if (o.kind === 'interp') {
    return `Pada t = ${fmt(o.t, 8)} s, interpolasi Linear menghasilkan ${fmt(o.linear, 9)} V dan Lagrange kuadratik ${fmt(o.quadratic, 9)} V. Selisih ${fmt(Math.abs(o.linear - o.quadratic), 7)} V menunjukkan sensitivitas terhadap model interpolasi lokal.${o.ref === null ? ' Diperlukan data acuan independen untuk menilai ketepatan absolut.' : ' Model sinyal sintetis ideal tersedia untuk membandingkan kedua hasil dengan nilai ideal.'}`;
} return `Pada interval ${fmt(o.a, 8)} sampai ${fmt(o.b, 8)} s, metode Trapesium menghasilkan ${fmt(o.trap.value, 9)} V·s dan pendekatan kuadratik menghasilkan ${fmt(o.simp.value, 9)} V·s. Nilai integral merupakan akumulasi tegangan bertanda; kedua metode dapat berbeda akibat kurvatur sinyal dan kepadatan pencuplikan.${o.ref === null ? ' Galat terhadap nilai sebenarnya memerlukan acuan independen.' : ' Solusi model sintetis digunakan untuk menghitung galat metode.'}`; }
function convergenceHTML(o) { const p = state.meta?.params; if (!p)
    return '<div class="card soft" style="margin-top:16px"><h3>Studi konvergensi</h3><p class="fine">Hanya tersedia untuk sinyal sintetis dengan model ideal terdefinisi. Pada dataset riil, diperlukan referensi atau eksperimen pengambilan sampel tambahan.</p></div>'; let rows = []; for (let N of [17, 33, 65, 129, 257]) {
    let data = makeSynthetic(p, N);
    let a, b, ref, m1, m2;
    if (o.kind === 'interp') {
        let t = o.t;
        ref = referenceV(p, t);
        m1 = linearAt(data, t);
        m2 = lagrangeAt(data, t);
    }
    else {
        a = o.a;
        b = o.b;
        ref = referenceIntegral(p, a, b);
        m1 = integrateLinear(data, a, b).value;
        m2 = integrateSimpson(data, a, b).value;
    }
    rows.push(`<tr><td>${N}</td><td class="num">${fmt(Math.abs(m1 - ref), 7)}</td><td class="num">${fmt(Math.abs(m2 - ref), 7)}</td></tr>`);
} return `<div class="sectionhead"><h2>Uji konvergensi pada model sinyal sintetis</h2></div><div class="card"><p class="fine">Percobaan numerik tambahan pada model sinyal sintetis yang sama, dengan jumlah sampel ditingkatkan dan domain tetap. Kolom menunjukkan galat absolut terhadap hasil analitik; nilai yang lebih kecil menunjukkan pendekatan lebih dekat ke acuan pada kasus ini.</p><div class="tablewrap"><table><thead><tr><th>Jumlah sampel</th><th>Galat ${o.kind === 'interp' ? 'Linear (V)' : 'Trapesium (V·s)'}</th><th>Galat ${o.kind === 'interp' ? 'Lagrange (V)' : 'Simpson (V·s)'}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div><p class="fine" style="margin-top:12px">Catatan: konvergensi dapat tidak monoton pada titik khusus dan parameter tertentu. Tabel ini tidak membuktikan akurasi metode untuk semua sinyal.</p></div>`; }
function downloadText(text, name, mime) { const blob = new Blob([text], { type: mime }), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500); }
function downloadData() { if (!state.data)
    return; downloadText('time_s,voltage_V\n' + state.data.map(p => p.t + ',' + p.v).join('\n') + '\n', 'Waveform_Analyzer_data.csv', 'text/csv;charset=utf-8'); }
function reportTable(o) { if (o.kind === 'interp')
    return `<tr><td>Interpolasi Linear</td><td>${fmt(o.linear, 12)} V</td><td>${o.errors ? fmt(o.errors[0].abs, 9) + ' V' : 'Tidak tersedia'}</td></tr><tr><td>Lagrange orde 2</td><td>${fmt(o.quadratic, 12)} V</td><td>${o.errors ? fmt(o.errors[1].abs, 9) + ' V' : 'Tidak tersedia'}</td></tr>`; return `<tr><td>Trapesium majemuk</td><td>${fmt(o.trap.value, 12)} V·s</td><td>${o.errors ? fmt(o.errors[0].abs, 9) + ' V·s' : 'Tidak tersedia'}</td></tr><tr><td>Simpson 1/3 (panel kuadratik)</td><td>${fmt(o.simp.value, 12)} V·s</td><td>${o.errors ? fmt(o.errors[1].abs, 9) + ' V·s' : 'Tidak tersedia'}</td></tr>`; }
function buildPrint() { let o = state.result, q = state.quality, m = state.meta; if (!o)
    return ''; return `<div class="print-report"><div class="print-hd"><div><strong>∿ Waveform Analyzer.</strong><div>Sistem Analisis Bentuk Gelombang Elektronik</div></div><div style="text-align:right"><b>LAPORAN ANALISIS NUMERIK</b><br>${esc(new Date().toLocaleDateString('id-ID'))}</div></div><h1 class="report-title">Analisis Bentuk Gelombang Elektronik</h1><p><b>Penulis:</b> Reza Arya Aditya · D4 Teknik Elektronika, PENS<br><b>Dosen:</b> Ronny Susetyoko, S.Si., M.Si.<br><b>Dibuat:</b> ${esc(o.at)}</p><div class="print-section"><h3>01 · Identitas dan kualitas dataset</h3><p><b>Dataset:</b> ${esc(m.title)}<br><b>Jenis:</b> ${esc(m.type === 'synthetic' || m.type === 'model' ? 'Sinyal sintetis internal' : m.origin || 'CSV eksternal (belum diverifikasi)')}<br><b>Asal:</b> ${esc(m.source)}<br><b>Format:</b> ${esc(m.format)}<br><b>Sampel:</b> ${q.n}; <b>Domain:</b> ${fmt(q.t0)} sampai ${fmt(q.t1)} s; <b>Interval rata-rata:</b> ${fmt(q.dtmean)} s.</p><div class="print-stats"><div>V min: <b>${fmt(q.vmin)} V</b></div><div>V maks: <b>${fmt(q.vmax)} V</b></div><div>Sampling: <b>${q.uniform ? 'hampir seragam' : 'tidak seragam'}</b></div></div></div><div class="print-section"><h3>02 · Definisi perhitungan</h3><p>${o.kind === 'interp' ? 'Tujuan: memperkirakan V(t) pada t = ' + fmt(o.t, 12) + ' s. Metode: Interpolasi Linear dan Lagrange orde 2.' : 'Tujuan: menghitung integral bertanda V(t)dt dari ' + fmt(o.a, 12) + ' s hingga ' + fmt(o.b, 12) + ' s. Metode: Trapesium majemuk dan integrasi polinom Lagrange orde 2 pada panel dua interval.'}</p><p>${o.kind === 'integral' ? 'Panel kuadratik: ' + o.simp.panels + '; interval sisa trapesium: ' + o.simp.remainders + '.' : 'Tiga titik penopang Lagrange: ' + o.nodes.map(n => '(' + fmt(n.t, 9) + ' s; ' + fmt(n.v, 9) + ' V)').join(', ') + '.'}</p><div class="print-chart">${plotSVG(state.data, { range: o.kind === 'integral' ? [o.a, o.b] : localRange(state.data, o.t), mark: o.kind === 'interp' ? [{ t: o.t, v: o.linear }, { t: o.t, v: o.quadratic }] : [] })}</div><p style="font-size:10px;color:#555">Grafik data aktif; garis hitam menunjukkan sampel dan penanda menunjukkan estimasi interpolasi bila digunakan.</p></div><div class="print-section"><h3>03 · Hasil dan acuan</h3><table style="width:100%;border-collapse:collapse" border="1" cellspacing="0" cellpadding="7"><thead><tr><th>Metode</th><th>Hasil</th><th>Galat absolut terhadap acuan</th></tr></thead><tbody>${reportTable(o)}</tbody></table><p><b>Nilai pembanding:</b> ${o.ref === null ? 'Tidak tersedia. Tidak dilakukan klaim galat absolut terhadap nilai sebenarnya.' : fmt(o.ref, 12) + (o.kind === 'interp' ? ' V' : ' V·s') + ' (' + esc(o.refSource || 'sumber tidak dinyatakan') + ').'}</p></div><div class="print-section"><h3>04 · Interpretasi dan keterbatasan</h3><p>${esc(engineeringText(o))}</p><p>${o.kind === 'integral' ? 'Integral tegangan terhadap waktu mempunyai satuan V·s dan tidak dapat langsung diinterpretasikan sebagai energi.' : 'Interpolasi di luar domain dilarang. Lagrange menggunakan polinom lokal orde 2.'}</p><p>Rujukan metodologis: Chapra & Canale, Numerical Methods for Engineers; Burden & Faires, Numerical Analysis. Rujukan data publik (jika digunakan): ${esc(m.source)}.</p></div><div class="print-footer"><span>Waveform Analyzer · Reza Arya Aditya · PENS</span><span>Laporan disusun berdasarkan dataset aktif</span></div></div>`; }
function renderReport() { if (!state.result) {
    $('reportContent').innerHTML = '<div class="empty"><h3>Belum ada hasil untuk dilaporkan</h3><p>Laporan baru dapat dibuat setelah perhitungan numerik dijalankan.</p><button class="btn" data-go="method">Jalankan analisis →</button></div>';
    bindDynamic();
    return;
} const o = state.result, q = state.quality; $('reportContent').innerHTML = `<div class="card"><h3>Ringkasan hasil</h3><p><b>Data:</b> ${esc(state.meta.title)} · ${q.n.toLocaleString('id-ID')} sampel</p><p><b>Analisis:</b> ${o.kind === 'interp' ? 'Interpolasi pada t = ' + fmt(o.t, 10) + ' s' : 'Integrasi pada ' + fmt(o.a, 10) + '–' + fmt(o.b, 10) + ' s'}</p><div class="tablewrap"><table><thead><tr><th>Metode</th><th>Hasil</th><th>Galat absolut</th></tr></thead><tbody>${reportTable(o)}</tbody></table></div><div class="actions" style="margin-top:20px"><button class="btn" id="printBtn">Simpan PDF</button><button class="btn light" id="exportResultsBtn">Unduh hasil CSV</button><button class="btn ghost" id="exportRawBtn">Unduh data sumber</button></div><p class="fine" style="margin-top:12px">Pilih “Simpan sebagai PDF” pada jendela cetak browser.</p></div>`; $('printArea').innerHTML = buildPrint(); $('printBtn').onclick = () => window.print(); $('exportRawBtn').onclick = downloadData; $('exportResultsBtn').onclick = () => { const rows = o.kind === 'interp' ? [['metode', 'hasil_V', 'galat_absolut_V'], ['Linear', o.linear, o.errors ? o.errors[0].abs : ''], ['Lagrange_orde2', o.quadratic, o.errors ? o.errors[1].abs : '']] : [['metode', 'hasil_V_s', 'galat_absolut_V_s'], ['Trapesium', o.trap.value, o.errors ? o.errors[0].abs : ''], ['Simpson_panel_kuadratik', o.simp.value, o.errors ? o.errors[1].abs : '']]; downloadText(rows.map(r => r.join(',')).join('\n') + '\n', 'Waveform_Analyzer_hasil.csv', 'text/csv;charset=utf-8'); }; }
function bindDynamic() { document.querySelectorAll('.page.active [data-go]').forEach(b => { if (!b.dataset.bound) {
    b.dataset.bound = '1';
    b.addEventListener('click', () => openPage(b.dataset.go));
} }); }
$('goInspectBtn').onclick = () => openPage('inspect');
$('goMethodBtn').onclick = () => openPage('method');
$('goResultsBtn').onclick = () => openPage('results');
$('goReportBtn').onclick = () => openPage('engineering');
/* In-page regression tests are exposed for the developer console, not shown as user data. */
window.WaveformAnalyzerTests = () => { let tests = []; const check = (name, got, want, tol) => { let ok = Math.abs(got - want) <= tol; tests.push({ name, got, want, tol, ok }); if (!ok)
    throw Error('Uji gagal: ' + name + ' (' + got + ' ≠ ' + want + ')'); }; let d = [{ t: 0, v: 0 }, { t: .5, v: 1 }, { t: 1, v: 0 }]; check('Linear midpoint', linearAt(d, .25), .5, 1e-12); check('Lagrange kuadratik', lagrangeAt(d, .25), .75, 1e-12); check('Integral trapesium', integrateLinear(d, 0, 1).value, .5, 1e-12); check('Integral Simpson', integrateSimpson(d, 0, 1).value, 2 / 3, 1e-12); let p = { shape: 'sin', A: 2, f: 3, offset: .4, T: 1, N: 101 }, s = makeSynthetic(p); check('Sinus periodik Simpson', integrateSimpson(s, 0, 1).value, .4, 1e-5); let irregular = [{ t: 0, v: 0 }, { t: .2, v: .04 }, { t: 1, v: 1 }]; check('Kuadratik tidak seragam', integrateSimpson(irregular, 0, 1).value, 1 / 3, 1e-12); return tests; };
/* ================================================
   VERIFICATION & REPRODUCIBILITY EXTENSION
   Hold-out evaluates measured points excluded from fitting.
   This is a residual, NOT true unknown-signal error.
   ================================================ */
function datasetFingerprint(data) { let h = 2166136261 >>> 0; for (const p of data) {
    for (const n of [p.t, p.v]) {
        const v = Number(n).toPrecision(12);
        for (let i = 0; i < v.length; i++) {
            h ^= v.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
    }
} return h.toString(16).padStart(8, '0'); }
function holdoutValidation(data) {
    if (!data || data.length < 8)
        return null;
    const stride = data.length > 25000 ? Math.ceil(data.length / 20000) : 1;
    const target = [];
    const training = [];
    for (let i = 0; i < data.length; i++) {
        if (i > 0 && i < data.length - 1 && i % 5 === 2 && i % stride === 0)
            target.push(data[i]);
        else
            training.push(data[i]);
    }
    if (target.length < 1)
        return null;
    const acc = [{ sum: 0, sq: 0, max: 0 }, { sum: 0, sq: 0, max: 0 }];
    for (const p of target) {
        const est = [linearAt(training, p.t), lagrangeAt(training, p.t)];
        est.forEach((v, k) => { const e = Math.abs(v - p.v); acc[k].sum += e; acc[k].sq += e * e; acc[k].max = Math.max(acc[k].max, e); });
    }
    return { n: target.length, rate: 5, methods: acc.map(x => ({ mae: x.sum / target.length, rmse: Math.sqrt(x.sq / target.length), max: x.max })), note: 'Sampel yang disisihkan menjadi pembanding untuk menilai rekonstruksi pada titik uji.' };
}
function pencuplikanStability(data, a, b) {
    if (!data || data.length < 9)
        return null;
    const sparse = data.filter((p, i) => i % 2 === 0 || i === data.length - 1);
    if (sparse.length < 3)
        return null;
    const base = { trap: integrateLinear(data, a, b).value, simp: integrateSimpson(data, a, b).value };
    const half = { trap: integrateLinear(sparse, a, b).value, simp: integrateSimpson(sparse, a, b).value };
    return { full: base, half, dt: Math.abs(base.trap - half.trap), ds: Math.abs(base.simp - half.simp), n: sparse.length };
}
function accuracyContext() {
    const o = state.result, d = state.data;
    if (!o || !d)
        return null;
    let cv = holdoutValidation(d), st = o.kind === 'integral' ? pencuplikanStability(d, o.a, o.b) : null;
    return { cv, st, fingerprint: datasetFingerprint(d) };
}
function auditHTML() {
    const obj = accuracyContext();
    if (!obj)
        return '';
    const { cv, st, fingerprint } = obj;
    let h = `<div class="sectionhead"><h2>Audit numerik dan keterulangan</h2><small>Data yang sedang digunakan</small></div><div class="card"><div class="result-kicker">Jejak dataset</div><h3 style="margin-top:7px">Identitas dan mutu data</h3><p>Asal: <span class="sourcebox">${esc(state.meta.source)}</span></p><p class="fine">Penanda data FNV-1a 32-bit: <code>${fingerprint}</code> · Penanda nonkriptografis ini membantu mengidentifikasi dataset. Domain waktu dan satuan menggunakan SI.</p><p class="fine">Rentang Δt: ${fmt(state.quality.dmin, 9)} s — ${fmt(state.quality.dmax, 9)} s. ${state.quality.uniform ? 'Sampling mendekati seragam.' : 'Sampling tidak seragam. Panel kuadratik diintegrasikan berdasarkan posisi waktu aktual.'}</p></div>`;
    if (cv) {
        h += `<div class="card" style="margin-top:14px"><div class="result-kicker">Uji residu berdasarkan sampel terukur</div><h3 style="margin-top:7px">Validasi hold-out interpolasi</h3><p>Setiap titik interior ke-5 (posisi indeks 2, 7, 12, …) disisihkan sementara. Metode menghitung tegangan titik tersebut dari sampel lain dan hasilnya dibandingkan dengan nilai asli yang disimpan. Ada <b>${cv.n}</b> titik uji.</p><div class="tablewrap"><table class="research-table"><thead><tr><th>Metode</th><th>MAE (V)</th><th>RMSE (V)</th><th>Galat maksimum (V)</th></tr></thead><tbody><tr><td>Linear</td><td>${fmt(cv.methods[0].mae, 8)}</td><td>${fmt(cv.methods[0].rmse, 8)}</td><td>${fmt(cv.methods[0].max, 8)}</td></tr><tr><td>Lagrange orde 2</td><td>${fmt(cv.methods[1].mae, 8)}</td><td>${fmt(cv.methods[1].rmse, 8)}</td><td>${fmt(cv.methods[1].max, 8)}</td></tr></tbody></table></div><div class="note warning"><b>Batas validasi:</b> RMSE mengukur ketepatan rekonstruksi pada titik sampel yang disisihkan. Evaluasi gelombang analog kontinu memerlukan acuan tambahan. Pada diskontinuitas, polinom kuadratik dapat mengalami overshoot.</div></div>`;
    }
    if (st) {
        h += `<div class="card" style="margin-top:14px"><div class="result-kicker">Pengujian sensitivitas terhadap kepadatan sampel</div><h3 style="margin-top:7px">Hasil integral pada dua resolusi</h3><p>Perhitungan diulangi dengan mengambil sampel berselang-seling (${st.n} titik), pada batas integrasi sama. Perubahan hasil menunjukkan sensitivitas terhadap pengurangan jumlah sampel.</p><div class="tablewrap"><table><thead><tr><th>Metode</th><th>Data penuh (V·s)</th><th>Data setengah (V·s)</th><th>Selisih mutlak (V·s)</th></tr></thead><tbody><tr><td>Trapesium</td><td>${fmt(st.full.trap, 10)}</td><td>${fmt(st.half.trap, 10)}</td><td>${fmt(st.dt, 8)}</td></tr><tr><td>Simpson / kuadratik</td><td>${fmt(st.full.simp, 10)}</td><td>${fmt(st.half.simp, 10)}</td><td>${fmt(st.ds, 8)}</td></tr></tbody></table></div><div class="note warning">Perubahan nilai tidak dapat ditafsirkan sebagai galat benar tanpa nilai referensi independen; penurunan jumlah sampel dapat menyembunyikan perubahan sinyal cepat.</div></div>`;
    }
    return h;
}
const renderResultsBase = renderResults;
renderResults = function () { renderResultsBase(); if (state.result) {
    $('resultsContent').insertAdjacentHTML('beforeend', auditHTML());
    mountAllCharts();
} };
const buildPrintBase = buildPrint;
buildPrint = function () { let html = buildPrintBase(); if (!state.result)
    return html; let extra = auditHTML(); extra = extra.replace(/class="sectionhead"/g, 'class="sectionhead audit-appendix"'); return html.replace('<div class="print-footer">', `<div class="print-section"><h3>05 · Pemeriksaan residual, kualitas dan kestabilan</h3><p>Audit di bawah ini adalah pemeriksaan tambahan. Residu hold-out dan sensitivitas pencuplikan digunakan untuk mengevaluasi konsistensi hasil. Galat sejati hanya ditampilkan bila tersedia referensi analitik atau acuan independen.</p>${extra}</div><div class="print-footer">`); };
// Changing one analysis parameter invalidates only its own result and reference.
for (const id of ['queryTime', 'boundA', 'boundB'])
    $(id).addEventListener('input', () => {
        const kind = id === 'queryTime' ? 'interp' : 'integral';
        clearReference(kind); invalidateResult(kind);
    });
// On algorithm audit show explicit pass/fail per deterministic test, not a demo.
$('runAuditBtn').onclick = () => {
    const root = $('auditFeedback');
    try {
        const tests = WaveformAnalyzerTests();
        const cases = [...tests];
        const f = x => x * x * x - 2 * x + 1;
        const d = [0, .2, .57, 1].map(t => ({ t, v: f(t) }));
        const integral = integrateSimpson(d, 0, 1).value;
        // n=4 -> last interval is a documented trapezoid remainder, so only
        // assert known exactness for one full nonuniform 3-point panel.
        const nodes = [0, .37, 1].map(t => ({ t, v: 4 * t * t - 2 * t + 3 }));
        cases.push({ name: 'Panel Simpson 1/3 / panel kuadratik nonseragam', got: integrateSimpson(nodes, 0, 1).value, want: 4 / 3 - 1 + 3, tol: 1e-11, ok: Math.abs(integrateSimpson(nodes, 0, 1).value - (4 / 3 - 1 + 3)) < 1e-11 });
        const q = holdoutValidation(Array.from({ length: 101 }, (_, i) => ({ t: i / 100, v: 2 * i / 100 + 3 })));
        cases.push({ name: 'Hold-out sinyal linear (RMSE)', got: q.methods[0].rmse, want: 0, tol: 1e-12, ok: q.methods[0].rmse < 1e-12 });
        const invalid = [{ t: 0, v: 0 }, { t: 1, v: 2 }, { t: 1, v: 3 }];
        let rejected = false;
        try {
            quality(invalid);
        }
        catch (e) {
            rejected = true;
        }
        cases.push({ name: 'Tolak waktu duplikat', got: rejected ? 1 : 0, want: 1, tol: 0, ok: rejected });
        const passed = cases.filter(x => x.ok).length;
        root.innerHTML = `<div class="note ${passed === cases.length ? '' : 'danger'}" style="margin-top:14px"><b>${passed}/${cases.length} pengujian lolos.</b> ${passed === cases.length ? 'Seluruh pemeriksaan numerik internal sesuai nilai acuan.' : 'Ada pengujian yang belum memenuhi toleransi; periksa hasilnya.'} Uji ini tidak menggantikan pengujian alat ukur fisik.</div><div class="tablewrap"><table><thead><tr><th>Pengujian</th><th>Hasil</th></tr></thead><tbody>${cases.map(x => `<tr><td>${esc(x.name)}</td><td>${x.ok ? 'Lulus' : 'GAGAL'} · ${fmt(x.got, 9)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    catch (e) {
        root.innerHTML = `<div class="note danger">Pengujian berhenti: ${esc(e.message)}</div>`;
    }
};
window.WaveformAnalyzerAudit = { holdoutValidation, pencuplikanStability, datasetFingerprint };
syncNav();
/* Accessible mobile drawer, with no desktop navigation behavior changes */
(function () {
    const toggle = document.getElementById('menuToggle'), scrim = document.getElementById('menuScrim'), location = document.getElementById('mobileLocation');
    const close = () => { document.body.classList.remove('menu-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-label', 'Buka menu navigasi'); };
    const open = () => { document.body.classList.add('menu-open'); toggle.setAttribute('aria-expanded', 'true'); toggle.setAttribute('aria-label', 'Tutup menu navigasi'); };
    toggle.addEventListener('click', () => document.body.classList.contains('menu-open') ? close() : open());
    scrim.addEventListener('click', close);
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && document.body.classList.contains('menu-open')) {
        close();
        toggle.focus();
    } });
    document.querySelectorAll('#mainNav [data-page]').forEach(b => b.addEventListener('click', () => { location.textContent = ({ overview: 'Beranda', data: 'Data', inspect: 'Grafik', method: 'Perhitungan', results: 'Evaluasi', engineering: 'Interpretasi', report: 'Laporan', guide: 'Panduan' })[b.dataset.page] || b.textContent.trim(); close(); if (window.innerWidth <= 850) toggle.focus({preventScroll:true}); }));
    window.addEventListener('resize', () => { if (window.innerWidth > 850)
        close(); }, { passive: true });
})();
/* INTERACTIVE WAVEFORMS — all data remains local; no remote dependencies. */
function interactiveChartHTML(kind) {
    const pick = kind === 'inspect';
    return `<div class="interactive-wave" data-wave-chart="${kind}">
   <div class="chart-toolbar"><div class="chart-toolbar-left">
    <button type="button" class="chart-tool active" data-action="explore" aria-pressed="true">↔ Geser grafik</button>
    ${pick ? '<button type="button" class="chart-tool" data-action="point" aria-pressed="false">◎ Pilih titik</button><button type="button" class="chart-tool" data-action="interval" aria-pressed="false">▥ Pilih interval</button>' : ''}
   </div><div class="chart-toolbar-right">
    <button type="button" class="chart-tool quiet" data-action="zoomIn" aria-label="Perbesar grafik" title="Perbesar">+</button>
    <button type="button" class="chart-tool quiet" data-action="zoomOut" aria-label="Perkecil grafik" title="Perkecil">−</button>
    <button type="button" class="chart-tool" data-action="reset">Atur ulang</button>
   </div></div>
   <div class="chart-viewport mode-explore" tabindex="0" role="group" aria-label="Grafik interaktif tegangan terhadap waktu. Gunakan tombol zoom dan pilihan mode di atas.">
     <canvas aria-label="Grafik sinyal interaktif"></canvas><div class="chart-tooltip hidden" aria-hidden="true"></div>
   </div>
   <div class="chart-footer"><div class="chart-help"><span class="chart-help-dot">i</span><span data-chart-hint>${pick ? 'Sentuh grafik untuk memeriksa titik. Gunakan tombol +/− untuk mengubah skala.' : 'Gunakan tombol +/− untuk memperbesar atau memperkecil grafik.'}</span></div>
     ${pick ? '<button type="button" class="chart-quick-action hidden" data-action="calculate">Hitung titik atau interval →</button>' : ''}
   </div>
  </div>`;
}
const waveCharts = new Map();
function mountAllCharts() {
    document.querySelectorAll('[data-wave-chart]').forEach(root => {
        if (waveCharts.has(root))
            return;
        for (const [key, chart] of waveCharts) {
            if (!key.isConnected) {
                chart.destroy();
                waveCharts.delete(key);
            }
        }
        const chart = new InteractiveWaveChart(root);
        waveCharts.set(root, chart);
    });
}
function cleanNumber(v) { return Number.isFinite(v) ? Number(v).toPrecision(15).replace(/(?:\.0+|(?<=\.[0-9]*?)0+)(e|$)/, '$1') : '0'; }
function scaleTime(span) {
    const a = Math.abs(span);
    return a < 1e-6 ? { m: 1e9, u: 'ns' } : a < 1e-3 ? { m: 1e6, u: 'µs' } : a < 1 ? { m: 1e3, u: 'ms' } : { m: 1, u: 's' };
}
class InteractiveWaveChart {
    constructor(root) {
        this.root = root;
        this.canvas = root.querySelector('canvas');
        this.view = root.querySelector('.chart-viewport');
        this.tooltip = root.querySelector('.chart-tooltip');
        this.hint = root.querySelector('[data-chart-hint]');
        this.kind = root.dataset.waveChart;
        this.mode = 'explore';
        this.data = state.data;
        this.active = null;
        this.hover = null;
        this.drag = null;
        this.raf = 0;
        this.selection = null;
        this.minX = this.data[0].t;
        this.maxX = this.data[this.data.length - 1].t;
        const out = this.kind === 'results' ? state.result : null;
        let chosen = out?.kind === 'interp' ? localRange(this.data, out.t) : out?.kind === 'integral' ? [out.a, out.b] : [this.minX, this.maxX];
        const full = this.maxX - this.minX, extra = out?.kind === 'integral' ? Math.min(full * .03, Math.max((chosen[1] - chosen[0]) * .14, 0)) : 0;
        this.lo = Math.max(this.minX, chosen[0] - extra);
        this.hi = Math.min(this.maxX, chosen[1] + extra);
        if (this.hi - this.lo < full * 1e-11) {
            this.lo = this.minX;
            this.hi = this.maxX;
        }
        if (out?.kind === 'interp')
            this.selection = { type: 'point', t: out.t };
        if (out?.kind === 'integral')
            this.selection = { type: 'interval', a: out.a, b: out.b };
        this.onResize = () => this.queueDraw();
        this.resizeObserver = ('ResizeObserver' in window) ? new ResizeObserver(this.onResize) : null;
        if (this.resizeObserver)
            this.resizeObserver.observe(this.view);
        else
            window.addEventListener('resize', this.onResize, { passive: true });
        root.addEventListener('click', e => {
            const b = e.target.closest('[data-action]');
            if (!b)
                return;
            const what = b.dataset.action;
            if (['explore', 'point', 'interval'].includes(what))
                this.setMode(what);
            if (what === 'zoomIn' || what === 'zoomOut')
                this.zoom(what === 'zoomIn' ? .62 : 1 / .62, (this.lo + this.hi) / 2);
            if (what === 'reset')
                this.reset();
            if (what === 'calculate') {
                try {
                    runCalculation();
                    $('calcFeedback').innerHTML = '';
                    openPage('results');
                }
                catch (err) {
                    this.hint.textContent = err.message;
                    this.hint.setAttribute('role', 'alert');
                }
            }
        });
        this.canvas.addEventListener('wheel', e => { const x = this.localX(e), a = this.plotArea(); if (x < a.left || x > a.w - a.right)
            return; e.preventDefault(); this.zoom(Math.exp(Math.max(-300, Math.min(300, e.deltaY)) * .0016), this.xToTime(x)); }, { passive: false });
        this.canvas.addEventListener('pointerdown', e => this.pointerDown(e));
        this.canvas.addEventListener('pointermove', e => this.pointerMove(e));
        this.canvas.addEventListener('pointerup', e => this.pointerUp(e));
        this.canvas.addEventListener('pointercancel', () => { this.drag = null; this.hover = null; this.tooltip.classList.add('hidden'); this.view.classList.remove('is-dragging'); this.queueDraw(); });
        this.canvas.addEventListener('pointerleave', () => { if (!this.drag) {
            this.hover = null;
            this.tooltip.classList.add('hidden');
            this.queueDraw();
        } });
        this.view.addEventListener('keydown', e => {
            if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                this.zoom(.75, (this.lo + this.hi) / 2);
            }
            if (e.key === '-') {
                e.preventDefault();
                this.zoom(1.333333, (this.lo + this.hi) / 2);
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                this.pan((e.key === 'ArrowLeft' ? -1 : 1) * (this.hi - this.lo) * .12);
            }
            if (e.key === 'Home') {
                e.preventDefault();
                this.reset();
            }
        });
        this.queueDraw();
    }
    destroy() { cancelAnimationFrame(this.raf); this.resizeObserver?.disconnect(); if (!this.resizeObserver)
        window.removeEventListener('resize', this.onResize); }
    setMode(mode) { this.mode = mode; this.tooltip.classList.add('hidden'); this.view.className = 'chart-viewport mode-' + mode; this.root.querySelectorAll('[data-action=explore],[data-action=point],[data-action=interval]').forEach(b => { const on = b.dataset.action === mode; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); this.hint.textContent = mode === 'explore' ? 'Seret grafik untuk menggeser tampilan. Gunakan tombol + atau − untuk mengubah skala.' : mode === 'point' ? 'Klik atau ketuk grafik untuk menentukan waktu yang ingin diperkirakan.' : 'Seret pada grafik untuk menentukan batas awal dan akhir integrasi.'; this.queueDraw(); }
    reset() { this.lo = this.minX; this.hi = this.maxX; this.queueDraw(); }
    zoom(factor, center) { const full = this.maxX - this.minX, span = this.hi - this.lo; const minSpan = Math.max(full * 1e-8, Number.EPSILON * Math.max(Math.abs(center), 1) * 64); let next = clamp(span * factor, minSpan, full); const frac = clamp((center - this.lo) / span, 0, 1); let lo = center - frac * next; lo = clamp(lo, this.minX, this.maxX - next); this.lo = lo; this.hi = lo + next; this.queueDraw(); }
    pan(dt) { const span = this.hi - this.lo; this.lo = clamp(this.lo + dt, this.minX, this.maxX - span); this.hi = this.lo + span; this.queueDraw(); }
    localX(e) { return e.clientX - this.canvas.getBoundingClientRect().left; }
    plotArea() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; const narrow = w < 460; const left = narrow ? 62 : 92, right = narrow ? 24 : 28, top = 32, bottom = 54; return { w, h, left, right, top, bottom, plotW: w - left - right, plotH: h - top - bottom }; }
    xToTime(px) { const a = this.plotArea(); return this.lo + clamp((px - a.left) / Math.max(1, a.plotW), 0, 1) * (this.hi - this.lo); }
    timeToX(t) { const a = this.plotArea(); return a.left + (t - this.lo) / (this.hi - this.lo) * a.plotW; }
    pointerDown(e) { if (e.button !== 0 && e.pointerType === 'mouse')
        return; const x = this.localX(e); const a = this.plotArea(); if (x < a.left || x > a.w - a.right)
        return; this.canvas.setPointerCapture(e.pointerId); const t = this.xToTime(x); this.drag = { x, originLo: this.lo, originHi: this.hi, start: t, end: t, moved: false }; this.view.classList.add('is-dragging'); if (this.mode === 'interval') {
        this.selection = { type: 'interval', a: t, b: t };
        this.queueDraw();
    } }
    pointerMove(e) {
        let x = this.localX(e);
        const rect = this.canvas.getBoundingClientRect();
        const cy = e.clientY - rect.top;
        const a = this.plotArea();
        this.hover = { x: clamp(x, a.left, a.w - a.right), y: cy, t: this.xToTime(x) };
        if (this.drag) {
            if (Math.abs(x - this.drag.x) > 3)
                this.drag.moved = true;
            if (this.mode === 'explore') {
                let dt = -(x - this.drag.x) / Math.max(1, a.plotW) * (this.drag.originHi - this.drag.originLo);
                const span = this.drag.originHi - this.drag.originLo;
                this.lo = clamp(this.drag.originLo + dt, this.minX, this.maxX - span);
                this.hi = this.lo + span;
            }
            else if (this.mode === 'interval') {
                this.drag.end = this.xToTime(x);
                this.selection = { type: 'interval', a: Math.min(this.drag.start, this.drag.end), b: Math.max(this.drag.start, this.drag.end) };
            }
        }
        if (cy >= a.top && cy <= a.h - a.bottom && x >= a.left && x <= a.w - a.right)
            this.showTooltip(e);
        else
            this.tooltip.classList.add('hidden');
        this.queueDraw();
    }
    pointerUp(e) {
        if (!this.drag)
            return;
        const d = this.drag;
        this.drag = null;
        this.view.classList.remove('is-dragging');
        try {
            this.canvas.releasePointerCapture(e.pointerId);
        }
        catch (_) { }
        if (this.mode === 'point') {
            this.selection = { type: 'point', t: this.xToTime(this.localX(e)) };
            this.applySelection();
        }
        if (this.mode === 'interval') {
            let a = Math.min(d.start, d.end), b = Math.max(d.start, d.end);
            if (!d.moved || b - a < (this.maxX - this.minX) * 1e-12) {
                this.hint.textContent = 'Seret dari waktu awal sampai waktu akhir untuk membuat interval.';
                this.selection = null;
            }
            else {
                this.selection = { type: 'interval', a, b };
                this.applySelection();
            }
        }
        this.queueDraw();
    }
    applySelection() {
        if (this.kind !== 'inspect' || !this.selection)
            return;
        const sel = this.selection;
        renderMethod();
        selectGoal(sel.type === 'point' ? 'interp' : 'integral');
        clearReference(state.goal);
        invalidateResult(state.goal);
        if (sel.type === 'point') {
            $('queryTime').value = cleanNumber(sel.t);
            this.hint.textContent = 't = ' + fmt(sel.t, 10) + ' s terpilih. Tekan “Hitung dari grafik” untuk melihat hasil.';
        }
        else {
            $('boundA').value = cleanNumber(sel.a);
            $('boundB').value = cleanNumber(sel.b);
            this.hint.textContent = 'Rentang ' + fmt(sel.a, 8) + '–' + fmt(sel.b, 8) + ' s terpilih. Tekan “Hitung dari grafik”.';
        }
        $('methodArea').dataset.init = 'yes';
        document.querySelectorAll('[data-goal]').forEach(b => b.classList.toggle('selected', b.dataset.goal === state.goal));
        $('interpControls').classList.toggle('hidden', state.goal !== 'interp');
        $('integralControls').classList.toggle('hidden', state.goal !== 'integral');
        syncNav();
        this.root.querySelector('[data-action=calculate]')?.classList.remove('hidden');
    }
    showTooltip(e) { if (!this.hover)
        return; const t = this.hover.t, i = lowerIndex(this.data, t), p = this.data[i], q = this.data[Math.min(i + 1, this.data.length - 1)]; const closest = Math.abs(p.t - t) <= Math.abs(q.t - t) ? p : q; const v = linearAt(this.data, t); const unit = scaleTime(this.hi - this.lo); this.tooltip.textContent = 'Waktu  ' + fmt(t * unit.m, 8) + ' ' + unit.u + '\nTegangan (linier)  ' + fmt(v, 8) + ' V\nSampel terdekat  ' + fmt(closest.v, 8) + ' V'; this.tooltip.classList.remove('hidden'); const r = this.view.getBoundingClientRect(), w = this.tooltip.offsetWidth, h = this.tooltip.offsetHeight; this.tooltip.style.left = clamp(e.clientX - r.left + 13, 8, r.width - w - 8) + 'px'; this.tooltip.style.top = clamp(e.clientY - r.top - h - 15, 8, r.height - h - 8) + 'px'; }
    queueDraw() { if (!this.raf)
        this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
    draw() {
        const canvas = this.canvas, cw = canvas.clientWidth, ch = canvas.clientHeight;
        if (!cw || !ch)
            return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
            canvas.width = Math.round(cw * dpr);
            canvas.height = Math.round(ch * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (!ctx)
            return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cw, ch);
        const a = this.plotArea();
        if (a.plotW < 10)
            return;
        const lo = this.lo, hi = this.hi, span = hi - lo, first = Math.max(0, lowerIndex(this.data, lo) - 1), last = Math.min(this.data.length - 1, lowerIndex(this.data, hi) + 2);
        let min = Infinity, max = -Infinity;
        for (let i = first; i <= last; i++) {
            const v = this.data[i].v;
            if (v < min)
                min = v;
            if (v > max)
                max = v;
        }
        const res = this.kind === 'results' ? state.result : null;
        if (res?.kind === 'interp') {
            min = Math.min(min, res.linear, res.quadratic);
            max = Math.max(max, res.linear, res.quadratic);
        }
        if (this.selection?.type === 'interval' && res?.kind === 'integral') {
            min = Math.min(min, 0);
            max = Math.max(max, 0);
        }
        let pad = Math.max((max - min) * .13, Math.max(Math.abs(max), Math.abs(min), 1e-9) * .03);
        if (max === min)
            pad = Math.max(Math.abs(max) * .15, 1e-6);
        min -= pad;
        max += pad;
        const yy = v => a.top + (max - v) / (max - min) * a.plotH;
        const xx = t => a.left + (t - lo) / span * a.plotW;
        this.yRange = [min, max];
        ctx.font = '11px Inter, Segoe UI, Arial, sans-serif';
        ctx.lineWidth = 1;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        for (let k = 0; k <= 4; k++) {
            const y = a.top + k * a.plotH / 4;
            ctx.strokeStyle = '#e7ece4';
            ctx.beginPath();
            ctx.moveTo(a.left, y);
            ctx.lineTo(cw - a.right, y);
            ctx.stroke();
            ctx.fillStyle = '#637267';
            ctx.fillText(fmt(max - (max - min) * k / 4, 4), a.left - 10, y);
        }
        const unit = scaleTime(span);
        ctx.textAlign = 'center';
        const tickCount = cw < 320 ? 3 : cw < 460 ? 4 : 5;
        for (let k = 0; k <= tickCount; k++) {
            const x = a.left + k * a.plotW / tickCount;
            ctx.strokeStyle = '#e9eee6';
            ctx.beginPath();
            ctx.moveTo(x, a.top);
            ctx.lineTo(x, a.top + a.plotH);
            ctx.stroke();
            ctx.fillStyle = '#637267';
            ctx.fillText(fmt((lo + k * span / tickCount) * unit.m, 4), x, a.top + a.plotH + 19);
        }
        ctx.fillStyle = '#47584a';
        ctx.font = '600 12px Inter, Segoe UI, Arial, sans-serif';
        ctx.fillText('Waktu (' + unit.u + ')', a.left + a.plotW / 2, ch - 10);
        // Keep the unit heading clear of numeric tick labels on every viewport.
        ctx.textAlign = 'left';
        ctx.fillText('Tegangan (V)', 8, 14);
        ctx.save();
        ctx.beginPath();
        ctx.rect(a.left, a.top, a.plotW, a.plotH);
        ctx.clip();
        if (this.selection?.type === 'interval') {
            let x1 = xx(this.selection.a), x2 = xx(this.selection.b);
            ctx.fillStyle = 'rgba(185,255,102,.23)';
            ctx.fillRect(x1, a.top, x2 - x1, a.plotH);
            ctx.strokeStyle = '#7dbb38';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([5, 5]);
            for (const x of [x1, x2]) {
                ctx.beginPath();
                ctx.moveTo(x, a.top);
                ctx.lineTo(x, a.top + a.plotH);
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }
        if (min < 0 && max > 0) {
            ctx.strokeStyle = '#aebbb0';
            ctx.setLineDash([4, 5]);
            ctx.beginPath();
            ctx.moveTo(a.left, yy(0));
            ctx.lineTo(cw - a.right, yy(0));
            ctx.stroke();
            ctx.setLineDash([]);
        }
        // Min/max pixel-column decimation preserves spikes while bounding drawing cost.
        const buckets = Math.max(1, Math.ceil(a.plotW)), columns = new Array(buckets);
        for (let i = first; i <= last; i++) {
            const p = this.data[i];
            if (p.t < lo || p.t > hi)
                continue;
            let bin = clamp(Math.floor((p.t - lo) / span * buckets), 0, buckets - 1);
            let b = columns[bin];
            if (!b) {
                columns[bin] = { first: i, last: i, min: i, max: i };
            }
            else {
                b.last = i;
                if (p.v < this.data[b.min].v)
                    b.min = i;
                if (p.v > this.data[b.max].v)
                    b.max = i;
            }
        }
        const indices = [];
        for (let k = 0; k < columns.length; k++) {
            const b = columns[k];
            if (!b)
                continue;
            const arr = [b.first, b.min, b.max, b.last].sort((x, y) => x - y);
            for (const i of arr)
                if (indices[indices.length - 1] !== i)
                    indices.push(i);
        }
        ctx.strokeStyle = '#191a1e';
        ctx.lineWidth = 2.15;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        let started = false;
        for (const i of indices) {
            const p = this.data[i];
            if (!started) {
                ctx.moveTo(xx(p.t), yy(p.v));
                started = true;
            }
            else
                ctx.lineTo(xx(p.t), yy(p.v));
        }
        if (started)
            ctx.stroke();
        if (indices.length <= 35) {
            ctx.fillStyle = '#191a1e';
            for (const i of indices) {
                const p = this.data[i];
                ctx.beginPath(); ctx.arc(xx(p.t), yy(p.v), 2.4, 0, 2 * Math.PI); ctx.fill();
            }
        }
        if ((this.kind === 'results' && res?.kind === 'interp') || (this.kind === 'inspect' && state.showInterpCurve)) {
            const steps = Math.min(1100, Math.max(200, Math.floor(a.plotW * 1.6)));
            ctx.save();
            ctx.strokeStyle = '#5e9a25';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([7, 4]);
            ctx.beginPath();
            for (let k = 0; k <= steps; k++) {
                const t = clamp(lo + span * k / steps, this.minX, this.maxX), v = lagrangeAt(this.data, t);
                if (k === 0)
                    ctx.moveTo(xx(t), yy(v));
                else
                    ctx.lineTo(xx(t), yy(v));
            }
            ctx.stroke();
            ctx.restore();
        }
        if (res?.kind === 'integral') {
            // True signed area under displayed piecewise-linear signal, anchored at V=0.
            const left = Math.max(lo, res.a), right = Math.min(hi, res.b);
            if (right > left) {
                ctx.beginPath();
                ctx.moveTo(xx(left), yy(0));
                ctx.lineTo(xx(left), yy(linearAt(this.data, left)));
                let j = lowerIndex(this.data, left) + 1;
                while (j < this.data.length && this.data[j].t < right) {
                    ctx.lineTo(xx(this.data[j].t), yy(this.data[j].v));
                    j++;
                }
                ctx.lineTo(xx(right), yy(linearAt(this.data, right)));
                ctx.lineTo(xx(right), yy(0));
                ctx.closePath();
                ctx.fillStyle = 'rgba(135,202,59,.20)';
                ctx.fill();
            }
        }
        if (this.selection?.type === 'point' || res?.kind === 'interp') {
            const t = this.selection?.t ?? res.t, vl = res?.kind === 'interp' ? res.linear : linearAt(this.data, t), vq = res?.kind === 'interp' ? res.quadratic : null, x = xx(t);
            ctx.strokeStyle = '#75ad38';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(x, a.top);
            ctx.lineTo(x, a.top + a.plotH);
            ctx.stroke();
            ctx.setLineDash([]);
            for (const [v, col] of [[vl, '#b9ff66'], ...(vq === null ? [] : [[vq, '#e5a24c']])]) {
                ctx.beginPath();
                ctx.arc(x, yy(v), 5.8, 0, 2 * Math.PI);
                ctx.fillStyle = col;
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#191a1e';
                ctx.stroke();
            }
        }
        if (this.hover && !this.drag) {
            const t = this.hover.t;
            if (t >= lo && t <= hi) {
                let x = xx(t), v = linearAt(this.data, t), y = yy(v);
                ctx.strokeStyle = 'rgba(54,88,44,.65)';
                ctx.setLineDash([3, 4]);
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x, a.top);
                ctx.lineTo(x, a.top + a.plotH);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
                ctx.fillStyle = '#b9ff66';
                ctx.fill();
                ctx.strokeStyle = '#1b1d1a';
                ctx.stroke();
            }
        }
        ctx.restore();
        ctx.fillStyle = '#758375';
        ctx.font = '10px Inter, Arial';
        ctx.textAlign = 'right';
        ctx.fillText('Sampel: ' + this.data.length.toLocaleString('id-ID'), cw - 19, 14);
    }
}
/* Immediate synthetic signal preview: changes to inputs do not silently change the active data. */
function setupLivePreview() {
    const c = $('livePreview');
    if (!c)
        return;
    const fields = ['waveShape', 'amplitude', 'frequency', 'offset', 'duration', 'samples'];
    let raf = 0;
    function update() {
        raf = 0;
        const w = c.clientWidth, h = c.clientHeight;
        if (!w || !h)
            return;
        let p;
        try {
            p = getParams();
        }
        catch (e) {
            $('previewReadout').textContent = 'Periksa parameter';
            const ctx = c.getContext('2d');
            ctx.clearRect(0, 0, w, h);
            ctx.font = '13px Arial';
            ctx.fillStyle = '#a13c36';
            ctx.fillText(e.message, 15, h / 2);
            return;
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2), ctx = c.getContext('2d');
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const L = 42, R = 13, T = 15, B = 29, W = w - L - R, H = h - T - B;
        ctx.fillStyle = '#f9fcf5';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i <= 4; i++) {
            let y = T + i / 4 * H;
            ctx.beginPath();
            ctx.moveTo(L, y);
            ctx.lineTo(w - R, y);
            ctx.strokeStyle = '#e3eddf';
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        for (let i = 0; i <= 6; i++) {
            let x = L + i / 6 * W;
            ctx.beginPath();
            ctx.moveTo(x, T);
            ctx.lineTo(x, T + H);
            ctx.strokeStyle = '#e3eddf';
            ctx.stroke();
        }
        const yMin = p.offset - p.A, yMax = p.offset + p.A, span = Math.max(1e-8, yMax - yMin);
        const Y = v => T + H * (.88 - (v - yMin) / span * .76);
        ctx.beginPath();
        ctx.lineWidth = 2.7;
        ctx.strokeStyle = '#191a1e';
        ctx.lineJoin = 'round';
        const steps = Math.min(1300, Math.max(260, Math.round(w * 2)));
        for (let i = 0; i <= steps; i++) {
            const t = p.T * i / steps, x = L + i / steps * W, y = Y(signal(t, p));
            if (i === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.font = '11px Inter, Arial';
        ctx.fillStyle = '#667567';
        ctx.textAlign = 'right';
        ctx.fillText(fmt(yMax, 4) + ' V', L - 6, T + 4);
        ctx.fillText(fmt(yMin, 4) + ' V', L - 6, T + H - 4);
        ctx.textAlign = 'center';
        const u = scaleTime(p.T);
        ctx.fillText('0', L, T + H + 15);
        ctx.fillText(fmt(p.T * u.m, 5) + ' ' + u.u, L + W, T + H + 15);
        $('previewReadout').textContent = fmt(p.f, 6) + ' Hz · ' + fmt(p.A, 5) + ' V · ' + p.N + ' sampel';
    }
    const schedule = () => { if (!raf)
        raf = requestAnimationFrame(update); };
    fields.forEach(id => $(id).addEventListener('input', schedule));
    if ('ResizeObserver' in window)
        new ResizeObserver(schedule).observe(c);
    else
        window.addEventListener('resize', schedule, { passive: true });
    schedule();
}
function setupCSVExperience() {
    const drop = $('csvDropZone'), file = $('csvFile'), pv = $('csvFilePreview'), name = $('csvPickedName');
    if (!drop || !file)
        return;
    function pick() { file.click(); }
    drop.addEventListener('click', pick);
    drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pick();
    } });
    for (const ev of ['dragenter', 'dragover'])
        drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('dragover'); });
    for (const ev of ['dragleave', 'drop'])
        drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('dragover'); });
    drop.addEventListener('drop', e => { if (e.dataTransfer?.files?.length) {
        try {
            file.files = e.dataTransfer.files;
            file.dispatchEvent(new Event('change', { bubbles: true }));
        }
        catch (error) {
            showMsg($('loadFeedback'), 'Browser tidak mendukung penyeretan berkas ini. Ketuk area unggah untuk memilih CSV.', 'danger');
        }
    } });
    file.addEventListener('change', async () => {
        $('csvDataCategory').selectedIndex = 0;
        $('csvSourceNote').value = '';
        $('csvTimeCol').value = '';
        $('csvVoltageCol').value = '';
        const f = file.files?.[0];
        const title = $('csvDropTitle');
        drop.classList.toggle('has-file', !!f);
        name.textContent = f ? '✓ ' + f.name : '';
        title.textContent = f ? 'File dipilih · Ketuk untuk mengganti' : 'Pilih file CSV';
        $('loadFeedback').innerHTML = '';
        pv.classList.add('hidden');
        if (!f)
            return;
        if (f.size >= 25e6) {
            showMsg($('loadFeedback'), 'Ukuran file melebihi batas 25 MB. Silakan pilih CSV yang lebih kecil.', 'danger');
            return;
        }
        if (!/\.(csv|txt)$/i.test(f.name)) {
            showMsg($('loadFeedback'), 'Gunakan berkas dengan ekstensi .csv atau .txt.', 'danger');
            return;
        }
        try {
            const contents = await f.slice(0, 14000).text();
            const lines = contents.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean).slice(0, 7);
            pv.innerHTML = '<b>Pratinjau isi file · ' + esc(f.name) + '</b><pre>' + esc(lines.join('\n').slice(0, 1100)) + '</pre><div class="fine" style="margin-top:7px">Pastikan satuan dan kolom sesuai. Waveform Analyzer tidak mengirim berkas ke server.</div>';
            pv.classList.remove('hidden');
        }
        catch (e) {
            pv.innerHTML = '<div class="fine">Pratinjau tidak tersedia; file masih bisa dicoba untuk diimpor.</div>';
            pv.classList.remove('hidden');
        }
    });
}
setupLivePreview();
setupCSVExperience();
/* Academic completion: independent reference, traceability, and engineering reading. */
function renderEngineering() {
    const root = $('engineeringContent'), o = state.result, q = state.quality, m = state.meta;
    if (!o) {
        root.innerHTML = '<div class="empty"><h3>Analisis numerik belum dilakukan</h3><p>Pilih data, kemudian jalankan interpolasi atau integrasi. Interpretasi teknik hanya disusun dari hasil yang benar-benar dihitung.</p><button class="btn" data-go="method">Jalankan analisis →</button></div>';
        bindDynamic();
        return;
    }
    const interpolation = o.kind === 'interp';
    const comparison = interpolation ? Math.abs(o.linear - o.quadratic) : Math.abs(o.trap.value - o.simp.value);
    const unit = interpolation ? 'V' : 'V·s';
    const theme = interpolation ? 'Estimasi tegangan di antara sampel' : 'Integral tegangan bertanda';
    const source = m.type === 'synthetic' ? 'Sinyal sintetis (model persamaan ideal)' : esc(m.origin || 'CSV yang diunggah pengguna (asal belum diverifikasi)');
    const interpretation = interpolation ?
        `Pada t = <b>${fmt(o.t, 10)} s</b>, interpolasi Linear menghasilkan <b>${fmt(o.linear, 10)} V</b>, sedangkan Lagrange orde 2 menghasilkan <b>${fmt(o.quadratic, 10)} V</b>. Perbedaan keduanya sebesar <b>${fmt(comparison, 8)} V</b> mengindikasikan pengaruh pendekatan model lokal. Ketelitian bergantung pada jarak pencuplikan, derau, dan perubahan sinyal di antara titik.` :
        `Integral tegangan dari <b>${fmt(o.a, 10)} s</b> hingga <b>${fmt(o.b, 10)} s</b> adalah <b>${fmt(o.trap.value, 10)} V·s</b> (Trapesium) dan <b>${fmt(o.simp.value, 10)} V·s</b> (panel kuadratik). Selisihnya <b>${fmt(comparison, 8)} V·s</b>. Bagian positif dan negatif gelombang dapat saling meniadakan. Hasil dinyatakan dalam V·s; perhitungan energi atau muatan memerlukan informasi rangkaian tambahan.`;
    root.innerHTML = `<div class="card"><div class="study-kicker">Kasus terapan dan bukti perhitungan</div><h3 style="margin-top:8px">${theme}</h3><p>${interpretation}</p>
  <div class="case-limits"><span>${q.n.toLocaleString('id-ID')} sampel</span><span>t: ${fmt(q.t0)}–${fmt(q.t1)} s</span><span>${q.uniform ? 'Grid mendekati seragam' : 'Grid tidak seragam'}</span><span>${esc(source)}</span></div>
  <div class="grid two" style="margin-top:16px"><div class="card soft"><h3>Manfaat pada praktikum elektronika</h3><p>Memperkirakan tegangan di antara titik osiloskop, membandingkan algoritma perhitungan, dan mendokumentasikan besaran V(t) atau ∫V(t)dt saat memeriksa sinyal keluaran rangkaian atau sensor.</p></div><div class="card soft"><h3>Asumsi dan keterbatasan</h3><p>Data harus berurutan dan mempunyai satuan benar. Sampel terbatas tidak membuktikan perilaku analog di antara sampel. Noise, aliasing, perubahan cepat, diskontinuitas, ketidakpastian instrumen dan skala waktu dapat memengaruhi hasil.</p></div></div></div>
 <div class="sectionhead"><h2>Bagaimana membaca validasi?</h2></div>
 <div class="grid two"><div class="card"><h3>${o.ref === null ? 'Belum ada nilai benar sebagai pembanding' : 'Pembanding dan galat'}</h3><p>${o.ref === null ? 'Tidak tersedia nilai rujukan independen atau analitik. Selisih metode, residual sampel sisihan, dan perubahan resolusi menunjukkan konsistensi pendekatan numerik.' : 'Acuan: <b>' + fmt(o.ref, 12) + ' ' + unit + '</b> · ' + esc(o.refSource) + '. Galat pada Evaluasi menunjukkan selisih terhadap acuan yang digunakan.'}</p></div><div class="card"><h3>Metode yang sesuai</h3><p>${interpolation ? 'Linear sebagai model lokal paling sederhana. Lagrange kuadratik dapat mengikuti kelengkungan tetapi berisiko overshoot di dekat diskontinuitas.' : 'Trapesium cocok pada sampel tidak seragam dan bersifat sederhana. Panel kuadratik dapat meningkatkan aproksimasi sinyal halus. Pada grid seragam panel lengkap mengikuti Simpson 1/3; interval ganjil dilengkapi trapesium.'}</p></div></div>
 <div class="note"><b>Batas interpretasi:</b> Hasil numerik merupakan estimasi atas data yang diberikan; tanpa pengukuran referensi, sistem tidak menilai akurasi sensor atau kalibrasi osiloskop.</div>`;
}
function traceRows(limit = Infinity) {
    const o = state.result, d = state.data;
    if (!o || !d)
        return [];
    const rows = [];
    if (o.kind === 'interp') {
        const [p, q] = o.segment, t = o.t, alpha = (t - p.t) / (q.t - p.t);
        rows.push(['Interpolasi Linear', 'segmen', p.t, q.t, p.v, q.v, alpha, o.linear]);
        for (let i = 0; i < 3; i++) {
            let w = 1;
            for (let j = 0; j < 3; j++)
                if (i !== j)
                    w *= (t - o.nodes[j].t) / (o.nodes[i].t - o.nodes[j].t);
            rows.push(['Lagrange orde 2', 'simpul ' + (i + 1), o.nodes[i].t, t, o.nodes[i].v, '', w, w * o.nodes[i].v]);
        }
        return rows;
    }
    let k = 0, i = lowerIndex(d, o.a);
    const perMethod = Number.isFinite(limit) ? Math.max(1, Math.floor(limit / 2)) : Infinity;
    while (i < d.length - 1 && d[i].t < o.b) {
        const l = Math.max(o.a, d[i].t), r = Math.min(o.b, d[i + 1].t);
        if (r > l) {
            const vl = linearAtSegment(d[i], d[i + 1], l), vr = linearAtSegment(d[i], d[i + 1], r);
            rows.push(['Trapesium', 'interval ' + (++k), l, r, vl, vr, r - l, (r - l) * (vl + vr) / 2]);
            if (rows.length >= perMethod)
                break;
        }
        i++;
    }
    for (let j = 0; j + 2 < d.length; j += 2) {
        const l = Math.max(o.a, d[j].t), r = Math.min(o.b, d[j + 2].t);
        if (r > l) {
            rows.push(['Panel kuadratik', 'panel ' + (j / 2 + 1), l, r, d[j].v, d[j + 2].v, d[j + 1].t, integrateQuadraticPanel(d[j], d[j + 1], d[j + 2], l, r)]);
            if (rows.length >= limit)
                return rows;
        }
    }
    if ((d.length - 1) % 2) {
        const j = d.length - 2, l = Math.max(o.a, d[j].t), r = Math.min(o.b, d[j + 1].t);
        if (r > l) {
            const vl = linearAtSegment(d[j], d[j + 1], l), vr = linearAtSegment(d[j], d[j + 1], r);
            rows.push(['Trapesium sisa', 'interval terakhir', l, r, vl, vr, r - l, (r - l) * (vl + vr) / 2]);
        }
    }
    return rows;
}
function traceBlockHTML() {
    if (!state.result)
        return '';
    const o = state.result, kind = o.kind === 'interp' ? 'Inter./polinom' : 'Integrasi';
    const preview = traceRows(8);
    return `<div class="sectionhead"><h2>Rincian jejak perhitungan</h2><small>Perhitungan dilakukan di perangkat Anda</small></div><div class="card"><p>Setiap nilai dihitung langsung oleh algoritma dalam aplikasi. Ringkasan berikut memperlihatkan substitusi atau kontribusi panel, sedangkan CSV menyediakan jejak seluruh langkah pada rentang analisis.</p>
 <div class="tablewrap trace-preview"><table><thead><tr><th>Metode</th><th>Langkah</th><th>t awal (s)</th><th>t akhir / target (s)</th><th>Nilai 1</th><th>Nilai 2</th><th>Bobot / Δt</th><th>Hasil / kontribusi</th></tr></thead><tbody>${preview.map(r => '<tr>' + r.map((c, i) => '<td' + (i > 1 ? ' class="num"' : '') + '>' + esc(typeof c === 'number' ? fmt(c, 10) : c) + '</td>').join('') + '</tr>').join('')}</tbody></table></div>
 <div class="actions" style="margin-top:15px"><button type="button" class="btn ghost" id="downloadTraceBtn">Unduh jejak perhitungan (.csv) ↓</button></div>
 <p class="fine">${o.kind === 'integral' ? 'Kolom Δt/bobot pada panel kuadratik mencatat waktu simpul tengah; hasil kontribusi adalah integral polinom kuadratik setiap panel.' : 'Bobot Linear menyatakan fraksi posisi target; bobot Lagrange dikalikan dengan tegangan simpul untuk membentuk hasil.'}</p></div>`;
}
function downloadTrace() {
    const header = ['metode', 'langkah', 't_awal_s', 't_akhir_atau_target_s', 'nilai_1', 'nilai_2', 'bobot_dt_atau_t_tengah', 'hasil_atau_kontribusi'];
    const rows = traceRows();
    const csv = [header, ...rows].map(r => r.map(x => { const s = String(x ?? ''); return /[,"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';
    downloadText(csv, 'Waveform_Analyzer_Jejak_Perhitungan.csv', 'text/csv;charset=utf-8');
}
const _renderResultsComplete = renderResults;
renderResults = function () { _renderResultsComplete(); if (state.result) {
    $('resultsContent').insertAdjacentHTML('beforeend', traceBlockHTML());
    $('downloadTraceBtn').onclick = downloadTrace;
} };
const _buildPrintComplete = buildPrint;
buildPrint = function () {
    let html = _buildPrintComplete();
    const o = state.result;
    if (!o)
        return html;
    const q = state.quality, m = state.meta;
    const appendix = `<div class="print-section"><h3>06 · Studi kasus, metode dan keterulangan</h3><p><b>Rumusan masalah:</b> Menentukan tegangan di antara waktu sampel dan integral tegangan pada interval terpilih berdasarkan data sinyal diskret.</p><p><b>Input:</b> sampel waktu tᵢ (s) dan tegangan Vᵢ (V), ${o.kind === 'interp' ? 'waktu target t = ' + fmt(o.t, 10) + ' s' : 'batas integral a = ' + fmt(o.a, 10) + ' s, b = ' + fmt(o.b, 10) + ' s'}. <b>Output:</b> ${o.kind === 'interp' ? 'V(t) dalam V' : 'integral bertanda dalam V·s'}.</p><p><b>Asumsi:</b> waktu meningkat ketat, data 3–200.000 titik, tanpa ekstrapolasi. Pada sinyal diskontinu atau kurang tersampel, hasil perlu ditafsirkan hati-hati.</p><p><b>Alasan metode:</b> Linear/Trapesium sebagai pendekatan berbasis garis lurus; Lagrange/panel kuadratik menangkap kurvatur lokal dan dapat diuji terhadap hasil pertama.</p><p><b>Klasifikasi sumber:</b> ${esc(m.type === 'synthetic' || m.type === 'model' ? 'Sintetis / model matematis internal' : m.origin || 'CSV pengguna, tidak dapat diverifikasi otomatis')}. <b>Format:</b> ${esc(m.format)}.</p><p><b>Referensi:</b> ${o.ref === null ? 'Nilai referensi belum tersedia. Residual hold-out mengukur rekonstruksi titik sampel uji.' : esc(o.refSource) + ': ' + fmt(o.ref, 12) + ' ' + (o.kind === 'interp' ? 'V' : 'V·s') + '. ' + (o.refIsUser ? 'Disediakan pengguna, belum diverifikasi independensinya.' : 'Solusi matematis model ideal.')}</p><p><b>Jejak perhitungan:</b> dapat diunduh pada halaman Evaluasi sebagai CSV (seluruh kontribusi interval atau bobot interpolasi).</p></div>`;
    return html.replace('<div class="print-footer">', appendix + '<div class="print-footer">');
};
function updateReferenceUnit() { $('referenceUnit').textContent = state.goal === 'interp' ? '(V)' : '(V·s)'; }
for (const b of document.querySelectorAll('[data-goal]'))
    b.addEventListener('click', updateReferenceUnit);
for (const id of ['referenceValue', 'referenceKind', 'referenceDetail'])
    $(id).addEventListener('input', () => invalidateResult(state.goal));
updateReferenceUnit();
/* Progressive disclosure: first present results, then optional mathematical detail. */
const _renderResultsAccessible = renderResults;
renderResults = function () {
    _renderResultsAccessible();
    if (!state.result)
        return;
    const root = $('resultsContent');
    const sections = [
        { match: /Langkah perhitungan yang dapat diaudit|Rumus dan prosedur numerik/i, label: 'Rumus dan langkah perhitungan', description: 'Lihat metode, titik sampel, dan substitusi yang digunakan.', all: false },
        { match: /Uji konvergensi/i, label: 'Uji konvergensi numerik', description: 'Periksa pengaruh jumlah sampel terhadap galat metode.', all: false },
        { match: /Audit numerik dan keterulangan/i, label: 'Pemeriksaan kualitas dan residual', description: 'Tinjau residual uji sampel sisihan dan kestabilan hasil.', all: true },
        { match: /Rincian jejak perhitungan/i, label: 'Jejak komputasi dan ekspor CSV', description: 'Periksa setiap kontribusi perhitungan dan unduh datanya.', all: true }
    ];
    for (const entry of sections) {
        const head = [...root.children].find(e => e.classList.contains('sectionhead') && entry.match.test(e.textContent));
        if (!head)
            continue;
        const details = document.createElement('details');
        details.className = 'result-detail-panel';
        const summary = document.createElement('summary');
        summary.innerHTML = '<span>' + entry.label + '<small>' + entry.description + '</small></span><span class="detail-chevron" aria-hidden="true">⌄</span>';
        details.appendChild(summary);
        const body = document.createElement('div');
        body.className = 'result-detail-body';
        const nodes = [];
        let node = head.nextElementSibling;
        while (node) {
            if (node.classList.contains('sectionhead'))
                break;
            if (!entry.all && nodes.length >= 1)
                break;
            nodes.push(node);
            node = node.nextElementSibling;
        }
        if (!nodes.length)
            continue;
        root.insertBefore(details, head);
        head.remove();
        nodes.forEach(n => body.appendChild(n));
        details.appendChild(body);
    }
};
/* Consistent six-step navigation and source shortcuts, without replacing numerical routines. */
const flowPages = ['data', 'inspect', 'method', 'results', 'engineering', 'report'];
const flowLabels = ['Pengelolaan data', 'Visualisasi gelombang', 'Perhitungan numerik', 'Evaluasi hasil', 'Interpretasi teknik', 'Laporan'];
const flowVisited = new Set();
function updateFlowUI() {
    document.querySelectorAll('[data-source]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.source === state.source)));
    document.querySelectorAll('[data-goal]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.goal === state.goal)));
}
const _openPageFlowBase = openPage;
openPage = function (name) {
    _openPageFlowBase(name);
    if (flowPages.includes(name)) {
        if (name === 'data' || (state.data && (name === 'inspect' || name === 'method')) || (state.result && ['results', 'engineering', 'report'].includes(name)))
            flowVisited.add(name);
    }
    updateFlowUI();
};
const _syncNavFlowBase = syncNav;
syncNav = function () { _syncNavFlowBase(); updateFlowUI(); };
document.querySelectorAll('.journey-step').forEach(b => b.addEventListener('click', () => openPage(b.dataset.journey)));
document.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', () => {
    const src = document.querySelector(`[data-source="${b.dataset.start}"]`);
    if (src)
        src.click();
    openPage('data');
    const section = $('source-' + b.dataset.start);
    if (section)
        section.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}));
document.querySelectorAll('[data-goal],[data-source]').forEach(b => b.addEventListener('click', updateFlowUI));
updateFlowUI();
/* Accessible step progress and mobile navigation keyboard behavior. */
(function () {
    const progress = document.querySelector('.journey-progress');
    const label = document.getElementById('journeyPosition');
    const observer = new MutationObserver(() => {
        if (!progress || !label)
            return;
        const match = label.textContent.match(/Langkah\s+(\d+)/);
        if (match)
            progress.setAttribute('aria-valuenow', match[1]);
    });
    if (label)
        observer.observe(label, { childList: true, subtree: true, characterData: true });
    const drawer = document.querySelector('.sidebar');
    const toggle = document.getElementById('menuToggle');
    if (!drawer || !toggle)
        return;
    drawer.addEventListener('keydown', e => {
        if (e.key !== 'Tab' || !document.body.classList.contains('menu-open'))
            return;
        const items = [...drawer.querySelectorAll('button:not([disabled]),a[href],input:not([disabled])')].filter(x => x.getClientRects().length);
        if (!items.length)
            return;
        if (e.shiftKey && document.activeElement === items[0]) {
            e.preventDefault();
            items.at(-1).focus();
        }
        else if (!e.shiftKey && document.activeElement === items.at(-1)) {
            e.preventDefault();
            items[0].focus();
        }
    });
    const watch = new MutationObserver(() => {
        if (document.body.classList.contains('menu-open')) {
            const current = drawer.querySelector('.navbtn.active') || drawer.querySelector('.navbtn');
            if (current && !(drawer.contains(document.activeElement)))
                current.focus({ preventScroll: true });
        }
    });
    watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
/* academic rubric integration */
'use strict';
// Academic rubric extension, offline and dependency-free.
state.showInterpCurve = false;
let _waTablePage = 0;
const _waBaseSignal = signal;
signal = function (t, p) {
    if (p?.shape === 'rc')
        return p.Vmax * (1 - Math.exp(-Math.max(0, t) / p.tau));
    return _waBaseSignal(t, p);
};
const _waBaseReferenceIntegral = referenceIntegral;
referenceIntegral = function (p, a, b) {
    if (p?.shape === 'rc')
        return p.Vmax * ((b - a) + p.tau * (Math.exp(-b / p.tau) - Math.exp(-a / p.tau)));
    return _waBaseReferenceIntegral(p, a, b);
};
// CSV preprocessing runs before the existing quality and arithmetic checks.
function waPrepareData(data, options, invalidCount) {
    let rows = data.map(p => ({ t: p.t, v: p.v })), log = [];
    if (invalidCount) {
        log.push(invalidCount + ' baris tidak valid dibuang setelah data pertama dikenali');
    }
    if (options.sort) {
        rows.sort((a, b) => a.t - b.t);
        log.push('Baris diurutkan berdasarkan waktu (menaik)');
    }
    if (options.dedup) {
        const seen = new Set(), previous = rows.length;
        rows = rows.filter(p => { if (seen.has(p.t))
            return false; seen.add(p.t); return true; });
        log.push((previous - rows.length) + ' baris dengan waktu duplikat dibuang (kemunculan pertama dipertahankan)');
    }
    must(rows.length >= 3, 'Data akhir harus memiliki sekurang-kurangnya tiga sampel setelah pengolahan awal.');
    if (options.zero) {
        let t0 = rows[0].t;
        rows = rows.map(p => ({ t: p.t - t0, v: p.v }));
        log.push('Waktu digeser sebesar ' + fmt(t0, 10) + ' s agar sampel pertama berada pada t=0 s');
    }
    if (options.dc) {
        const vMean = rows.reduce((sum, p) => sum + p.v, 0) / rows.length;
        rows = rows.map(p => ({ t: p.t, v: p.v - vMean }));
        log.push('Rata-rata aritmetika sampel ' + fmt(vMean, 10) + ' V dikurangkan dari setiap sampel tegangan');
    }
    if (!log.length)
        log = ['Tidak dilakukan pengolahan awal; seluruh sampel dipertahankan.'];
    return { rows, log };
}
$('uploadBtn').onclick = async () => {
    try {
        const file = $('csvFile').files[0];
        must(file, 'Pilih file CSV terlebih dahulu.');
        must(file.size < 25e6, 'Ukuran file maksimum adalah 25 MB.');
        must($('csvDataCategory').value !== 'Asal data belum dinyatakan', 'Pilih asal data CSV terlebih dahulu.');
        must($('csvSourceNote').value.trim(), 'Tuliskan nama alat, model, atau sumber dataset.');
        const tc = $('csvTimeCol').value.trim(), vc = $('csvVoltageCol').value.trim();
        must((!tc && !vc) || (tc && vc), 'Isi kedua indeks kolom atau biarkan keduanya kosong.');
        const ti = tc ? Number(tc) - 1 : null, vi = vc ? Number(vc) - 1 : null;
        must(ti === null || (Number.isInteger(ti) && Number.isInteger(vi) && ti >= 0 && vi >= 0 && ti !== vi), 'Indeks kolom harus bilangan bulat positif yang berbeda.');
        const options = { sort: $('preSort').checked, dedup: $('preDedup').checked, invalid: $('preInvalid').checked, zero: $('preZero').checked, dc: $('preDC').checked };
        const res = parseCSV(await file.text(), ti, vi, { dropInvalid: options.invalid });
        const ts = Number($('csvTimeUnit').value), vs = Number($('csvVoltageUnit').value);
        const converted = res.rows.map(p => ({ t: p.t * ts, v: p.v * vs }));
        const processed = waPrepareData(converted, options, res.invalid || 0);
        saveData(processed.rows, { type: 'csv', title: file.name, origin: $('csvDataCategory').value, source: 'Berkas lokal: ' + file.name + ($('csvSourceNote').value.trim() ? ' · Asal dinyatakan: ' + $('csvSourceNote').value.trim() : ''), format: res.format + '; waktu ×' + ts + '; tegangan ×' + vs, processingLog: processed.log });
    }
    catch (e) {
        showMsg($('loadFeedback'), e.message, 'danger');
    }
};
function waUpdateDatasetSummary() {
    const box = $('activeDatasetSummary'), root = $('activeDatasetMeta');
    if (!box || !root)
        return;
    if (!state.data) {
        box.classList.add('hidden');
        root.innerHTML = '';
        return;
    }
    const q = state.quality, m = state.meta;
    box.classList.remove('hidden');
    root.innerHTML = `<div class="dataset-facts"><span><b>${esc(m.title)}</b></span><span>${q.n.toLocaleString('id-ID')} sampel</span><span>t: ${fmt(q.t0, 8)}–${fmt(q.t1, 8)} s</span><span>Δt rata-rata: ${fmt(q.dtmean, 8)} s</span><span>${q.uniform ? 'Sampel waktu mendekati seragam' : 'Sampel waktu tidak seragam'}</span></div><p class="fine"><b>Asal:</b> ${esc(m.origin || m.source)}</p><details><summary>Riwayat pengolahan data</summary>${(m.processingLog || ['Tidak dilakukan pengolahan awal.']).map(line => `<div class="log-item">• ${esc(line)}</div>`).join('')}</details>`;
}
const _waBaseSave = saveData;
saveData = function (data, meta) { _waTablePage = 0; state.showInterpCurve = false; $('showInterpCurve').checked = false; state.goal = 'interp'; document.querySelectorAll('[data-goal]').forEach(b => { b.classList.toggle('selected', b.dataset.goal === 'interp'); b.setAttribute('aria-pressed', String(b.dataset.goal === 'interp')); }); updateReferenceUnit(); _waBaseSave(data, meta); waUpdateDatasetSummary(); };
$('resetDatasetBtn').onclick = () => {
    state.data = null;
    state.meta = null;
    clearSession();
    state.quality = null;
    _waTablePage = 0;
    state.showInterpCurve = false;
    for (const [node, chart] of waveCharts) {
        chart.destroy();
    }
    waveCharts.clear();
    $('showInterpCurve').checked = false;
    $('csvFile').value = '';
    $('csvPickedName').textContent = '';
    $('csvDropTitle').textContent = 'Pilih file CSV';
    $('csvDropZone').classList.remove('has-file');
    $('csvFilePreview').classList.add('hidden');
    ['queryTime', 'boundA', 'boundB', 'referenceValue', 'referenceDetail'].forEach(id => $(id).value = '');
    syncNav();
    waUpdateDatasetSummary();
    $('dataTablePanel').classList.add('hidden');
    $('resamplePanel').classList.add('hidden');
    openPage('data');
    showMsg($('loadFeedback'), 'Dataset telah dikosongkan. Pilih sumber data untuk memulai analisis baru.', 'success');
};
// Paginated sample table underneath interactive chart.
function waRenderDataTable() {
    const root = $('dataTablePanel');
    if (!state.data) {
        root.classList.add('hidden');
        return;
    }
    const data = state.data, pageSize = 20, total = Math.ceil(data.length / pageSize);
    _waTablePage = clamp(_waTablePage, 0, total - 1);
    const start = _waTablePage * pageSize, shown = data.slice(start, start + pageSize);
    root.classList.remove('hidden');
    root.innerHTML = `<div class="sectionhead"><h2>Tabel data waktu dan tegangan</h2><small>${data.length.toLocaleString('id-ID')} sampel · 20 baris per halaman</small></div><div class="tablewrap"><table><thead><tr><th>No.</th><th>Waktu, t (s)</th><th>Tegangan, V (V)</th></tr></thead><tbody>${shown.map((p, i) => `<tr><td>${start + i + 1}</td><td class="num">${fmt(p.t, 12)}</td><td class="num">${fmt(p.v, 12)}</td></tr>`).join('')}</tbody></table></div><div class="pagination"><button type="button" class="btn ghost sm" id="samplePrev" ${_waTablePage === 0 ? 'disabled' : ''}>← Sebelumnya</button><span>Halaman ${_waTablePage + 1} dari ${total}</span><button type="button" class="btn ghost sm" id="sampleNext" ${_waTablePage === total - 1 ? 'disabled' : ''}>Berikutnya →</button></div>`;
    $('samplePrev').onclick = () => { _waTablePage--; waRenderDataTable(); };
    $('sampleNext').onclick = () => { _waTablePage++; waRenderDataTable(); };
}
const _waBaseInspect = renderInspect;
renderInspect = function () { _waBaseInspect(); waRenderDataTable(); $('resamplePanel').classList.toggle('hidden', !state.data); if (state.data)
    $('showInterpCurve').checked = !!state.showInterpCurve; };
$('showInterpCurve').onchange = (e) => { state.showInterpCurve = e.target.checked; for (const chart of waveCharts.values())
    chart.queueDraw(); };
$('resampleExportBtn').onclick = () => {
    try {
        must(state.data, 'Pilih data gelombang terlebih dahulu.');
        const n = Number($('resampleCount').value);
        must(Number.isInteger(n) && n >= 3 && n <= 5000, 'Jumlah keluaran harus bilangan bulat antara 3 dan 5.000.');
        const method = $('resampleMethod').value, d = state.data, t0 = d[0].t, t1 = d[d.length - 1].t;
        const rows = ['time_s,estimated_voltage_V'];
        for (let i = 0; i < n; i++) {
            const t = t0 + (t1 - t0) * i / (n - 1), v = method === 'lagrange' ? lagrangeAt(d, t) : linearAt(d, t);
            rows.push(t + ',' + v);
        }
        downloadText(rows.join('\n') + '\n', 'Waveform_Analyzer_Resampling_' + method + '_' + n + '.csv', 'text/csv;charset=utf-8');
        $('resampleFeedback').textContent = n + ' titik interpolasi telah disiapkan untuk diunduh. Titik baru merupakan hasil interpolasi.';
    }
    catch (e) {
        $('resampleFeedback').textContent = e.message;
    }
};
// Source-accurate deterministic benchmarks; analytical reference not a measured trace.
function waBenchmarks() {
    const quad = Array.from({ length: 11 }, (_, i) => { let t = i / 10; return { t, v: 1 + 2 * t + 3 * t * t }; });
    const specs = [
        { name: 'Kuadratik, 0–1 s', data: quad, a: 0, b: 1, ref: 3, source: 'Analitik (polinom)' },
        ...[
            { name: 'Sinus 50 Hz, 0–0,025 s', p: { shape: 'sin', A: 2, f: 50, offset: 0.3, T: 0.025, N: 13 } },
            { name: 'Kotak 50 Hz, 0–0,025 s', p: { shape: 'square', A: 1, f: 50, offset: 0.2, T: 0.025, N: 32 } },
            { name: 'Segitiga 50 Hz, 0–0,017 s', p: { shape: 'triangle', A: 1, f: 50, offset: 0.1, T: 0.025, N: 19 } },
        ].map(x => { const end = x.name.startsWith('Segitiga') ? 0.017 : x.p.T; return { name: x.name, data: makeSynthetic(x.p), a: 0, b: end, ref: referenceIntegral(x.p, 0, end), source: 'Analitik (sinyal ideal)' }; })
    ];
    return specs.map(x => {
        const tr = integrateLinear(x.data, x.a, x.b).value, si = integrateSimpson(x.data, x.a, x.b).value, et = Math.abs(tr - x.ref), es = Math.abs(si - x.ref), tol = Math.max(1e-9, Math.abs(x.ref) * .05);
        return { ...x, trap: tr, simp: si, et, es, tol, status: Math.max(et, es) <= tol ? 'Lulus' : 'Perlu ditinjau' };
    });
}
function waRenderBenchmarks() {
    const root = $('rubricBenchmark');
    if (!root)
        return;
    try {
        const results = waBenchmarks();
        root.innerHTML = `<div class="tablewrap"><table><thead><tr><th>Skenario</th><th>Acuan</th><th>Trapesium</th><th>Simpson</th><th>Galat mutlak (Trapesium / Simpson)</th><th>Status</th></tr></thead><tbody>${results.map(v => `<tr><td>${esc(v.name)}<div class="fine">${esc(v.source)}</div></td><td class="num">${fmt(v.ref, 9)}</td><td class="num">${fmt(v.trap, 9)}</td><td class="num">${fmt(v.simp, 9)}</td><td class="num">${fmt(v.et, 6)} / ${fmt(v.es, 6)}</td><td class="benchmark-status ${v.status === 'Lulus' ? 'passed' : 'failed'}">${v.status}</td></tr>`).join('')}</tbody></table></div><p class="benchmark-foot">Semua nilai dalam V·s. Kriteria uji aplikasi: galat kedua metode ≤ 5% dari besar acuan (toleransi minimum 10⁻⁹ V·s). Ketepatan hasil bergantung pada bentuk sinyal dan kerapatan sampel. Gelombang kotak memerlukan pencuplikan rapat di sekitar perubahan tegangan.</p>`;
    }
    catch (e) {
        root.innerHTML = '<div class="note danger">Pengujian tidak dapat dihitung: ' + esc(e.message) + '</div>';
    }
}
function waConvergenceSVG() {
    const p = { shape: 'sin', A: 2, f: 50, offset: .3, T: .025, N: 13 }, ref = referenceIntegral(p, 0, p.T), Ns = [13, 17, 25, 33, 49, 65, 97, 129, 193, 257];
    const data = Ns.map(n => { const d = makeSynthetic(p, n); return { n, trap: Math.abs(integrateLinear(d, 0, p.T).value - ref), simp: Math.abs(integrateSimpson(d, 0, p.T).value - ref) }; });
    const W = 790, H = 285, L = 85, R = 28, T = 26, B = 55, ex = Math.max(...data.map(x => Math.log10(Math.max(x.trap, x.simp, 1e-16)))), mn = Math.min(...data.map(x => Math.log10(Math.max(Math.min(x.trap, x.simp), 1e-16))));
    const ymax = Math.ceil(ex), ymin = Math.floor(mn), dy = Math.max(1, ymax - ymin);
    const X = n => L + (n - 13) / (257 - 13) * (W - L - R), Y = e => T + (ymax - Math.log10(Math.max(e, 1e-16))) / dy * (H - T - B);
    let grid = '';
    for (let k = 0; k <= 5; k++) {
        let power = ymax - dy * k / 5, y = T + k * (H - T - B) / 5;
        grid += `<path d="M${L} ${y}H${W - R}" stroke="#e0e7d8"/><text x="${L - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#637168">10^${fmt(power, 3)}</text>`;
    }
    const trace = (k, color) => `<polyline points="${data.map(d => X(d.n).toFixed(1) + ',' + Y(d[k]).toFixed(1)).join(' ')}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`;
    let dots = data.map(d => `<circle cx="${X(d.n)}" cy="${Y(d.trap)}" r="3.6" fill="#191a1e"/><circle cx="${X(d.n)}" cy="${Y(d.simp)}" r="3.6" fill="#6ba42a"/>`).join('');
    const ticks = Ns.filter((_, i) => i % 2 === 0 || i === Ns.length - 1).map(n => `<text x="${X(n)}" y="${H - B + 19}" text-anchor="middle" font-size="11" fill="#647069">${n}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Galat absolut integral sinus berkurang ketika jumlah sampel bertambah; garis hitam untuk Trapesium dan garis hijau untuk Simpson"><rect width="${W}" height="${H}" rx="10" fill="#fff"/>${grid}<path d="M${L} ${T}V${H - B}H${W - R}" stroke="#323832" fill="none"/>${trace('trap', '#191a1e')}${trace('simp', '#6ba42a')}${dots}${ticks}<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" font-size="13" fill="#39443d">Jumlah sampel</text><text x="16" y="${H / 2}" transform="rotate(-90 16 ${H / 2})" text-anchor="middle" font-size="12" fill="#39443d">Galat absolut (V·s)</text><g font-size="12" fill="#374638"><path d="M${W - 252} 18h25" stroke="#191a1e" stroke-width="3"/><text x="${W - 221}" y="22">Trapesium</text><path d="M${W - 140} 18h25" stroke="#6ba42a" stroke-width="3"/><text x="${W - 110}" y="22">Simpson</text></g></svg>`;
}
$('rerunRubricTests').onclick = () => { waRenderBenchmarks(); $('rubricConvergence').innerHTML = waConvergenceSVG(); };
waRenderBenchmarks();
$('rubricConvergence').innerHTML = waConvergenceSVG();
// Engineering quantities derived from the SAME sampled voltage and integration algorithms.
function waCrossingEstimates(d) {
    // For large sets, determine threshold using complete dataset and no spread overhead.
    let lo = Infinity, hi = -Infinity;
    for (const p of d) {
        lo = Math.min(lo, p.v);
        hi = Math.max(hi, p.v);
    }
    if (d.length < 3 || hi === lo)
        return null;
    const level = (lo + hi) / 2;
    let crosses = [];
    for (let i = 0; i + 1 < d.length; i++) {
        const a = d[i], b = d[i + 1];
        if (a.v <= level && b.v > level && b.v !== a.v) {
            const t = a.t + (level - a.v) * (b.t - a.t) / (b.v - a.v);
            crosses.push(t);
        }
    }
    if (crosses.length < 3)
        return null;
    const periods = crosses.slice(1).map((t, i) => t - crosses[i]).filter(x => x > 0);
    const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
    const variance = periods.reduce((a, b) => a + (b - mean) ** 2, 0) / periods.length;
    if (variance ** .5 / mean > .25)
        return null;
    return { period: mean, freq: 1 / mean, cycles: crosses.length - 1 };
}
function waDutyCycle(d, a, b, level) {
    let total = 0;
    for (let i = 0; i + 1 < d.length; i++) {
        const p = d[i], q = d[i + 1], l = Math.max(a, p.t), r = Math.min(b, q.t);
        if (r <= l)
            continue;
        const vl = linearAtSegment(p, q, l), vr = linearAtSegment(p, q, r);
        if (vl >= level && vr >= level)
            total += r - l;
        else if (vl < level && vr < level) { }
        else {
            const t = l + (level - vl) * (r - l) / (vr - vl);
            total += vl >= level ? t - l : r - t;
        }
    }
    return total / (b - a) * 100;
}
function waEngineeringMetrics() {
    const d = state.data, o = state.result;
    if (!d || !o)
        return '';
    const a = o.kind === 'integral' ? o.a : d[0].t, b = o.kind === 'integral' ? o.b : d[d.length - 1].t, T = b - a;
    const iTrap = integrateLinear(d, a, b).value, iSimpson = integrateSimpson(d, a, b).value;
    const squared = d.map(p => ({ t: p.t, v: p.v * p.v }));
    const rmsTrap = Math.sqrt(Math.max(0, integrateLinear(squared, a, b).value / T));
    const qsq = integrateSimpson(squared, a, b).value;
    const rmsSimpson = qsq >= 0 ? Math.sqrt(qsq / T) : null;
    const avgTrap = iTrap / T, avgSimpson = iSimpson / T;
    let localMin = Math.min(linearAt(d, a), linearAt(d, b)), localMax = Math.max(linearAt(d, a), linearAt(d, b));
    for (const pt of d) {
        if (pt.t >= a && pt.t <= b) {
            localMin = Math.min(localMin, pt.v);
            localMax = Math.max(localMax, pt.v);
        }
    }
    const intervalData = [{ t: a, v: linearAt(d, a) }, ...d.filter(pt => pt.t > a && pt.t < b), { t: b, v: linearAt(d, b) }];
    const freq = waCrossingEstimates(intervalData);
    const isSquare = state.meta?.params?.shape === 'square';
    const duty = isSquare ? waDutyCycle(d, a, b, (localMin + localMax) / 2) : null;
    const cards = [
        ['Tegangan rata-rata (Trapesium)', fmt(avgTrap, 9) + ' V', 'V̄ = (1/T) ∫V(t)dt'],
        ['Tegangan rata-rata (Kuadratik)', fmt(avgSimpson, 9) + ' V', 'Integral polinom lokal / durasi'],
        ['RMS (Trapesium)', fmt(rmsTrap, 9) + ' V', 'Vrms = √[(1/T)∫V(t)²dt]'],
        ['RMS (Kuadratik)', rmsSimpson === null ? 'Tidak valid' : fmt(rmsSimpson, 9) + ' V', 'Integrasi V² pada panel kuadratik'],
        ['Tegangan puncak-ke-puncak (Vpp)', fmt(localMax - localMin, 9) + ' V', 'Vpp = Vmaks − Vmin pada interval yang dianalisis'],
        ['Frekuensi perkiraan', freq ? fmt(freq.freq, 7) + ' Hz' : 'Belum dapat ditentukan', 'Dari jarak lintas ambang naik yang konsisten'],
        ['Periode perkiraan', freq ? fmt(freq.period, 8) + ' s' : 'Belum dapat ditentukan', 'T = 1/f, berdasarkan lintas ambang naik'],
    ];
    if (isSquare)
        cards.push(['Duty cycle perkiraan', fmt(duty, 7) + ' %', 'Fraksi waktu di atas titik tengah rentang V']);
    return `<section class="engineering-numbers"><div class="sectionhead"><h2>Besaran elektronika dari data</h2><small>Interval ${fmt(a, 9)}–${fmt(b, 9)} s</small></div><div class="grid two">${cards.map(c => `<div class="card soft"><div class="fine">${esc(c[0])}</div><div class="metric" style="font-size:22px;margin:6px 0">${esc(c[1])}</div><div class="fine">${esc(c[2])}</div></div>`).join('')}</div><div class="note"><b>Penafsiran:</b> Nilai rata-rata menyatakan komponen DC pada interval yang dipilih, sedangkan RMS menyatakan tegangan DC setara untuk daya pada beban resistif yang sama. Interpretasi berkala memerlukan cakupan periode utuh; nilai juga bergantung pada jumlah sampel dan laju sampling. Vpp adalah rentang sampel teramati, sehingga puncak yang terlewat tidak dapat diketahui.</div><div class="card soft"><h3>Contoh pemakaian praktikum</h3><p>Membandingkan keluaran generator fungsi dengan pengaturan amplitudo dan frekuensi; mengamati riak pada penyearah; atau menilai perubahan tegangan sensor. Untuk energi atau daya aktual dibutuhkan informasi rangkaian dan arus atau resistansi.</p></div></section>`;
}
const _waBaseEngineering = renderEngineering;
renderEngineering = function () { _waBaseEngineering(); if (state.data && state.result)
    $('engineeringContent').insertAdjacentHTML('beforeend', waEngineeringMetrics()); };
// Make reproducibility information available in printed report.
const _waBaseBuildPrint = buildPrint;
buildPrint = function () {
    const html = _waBaseBuildPrint();
    if (!state.result)
        return html;
    const o = state.result, log = state.meta?.processingLog || [];
    const a = o.kind === 'integral' ? o.a : state.data[0].t, b = o.kind === 'integral' ? o.b : state.data[state.data.length - 1].t;
    const duration = b - a;
    const vAverage = integrateLinear(state.data, a, b).value / duration;
    const sq = state.data.map(p => ({ t: p.t, v: p.v * p.v }));
    const vRms = Math.sqrt(Math.max(0, integrateLinear(sq, a, b).value / duration));
    const engineeringReport = `<div class="print-section"><h3>Besaran elektronika turunan</h3><p>Rata-rata tegangan (Trapesium): <b>${fmt(vAverage, 10)} V</b>; RMS (integrasi V² dengan Trapesium): <b>${fmt(vRms, 10)} V</b>. Interval: ${fmt(a, 10)} sampai ${fmt(b, 10)} s. Nilai berlaku untuk data dan asumsi pengambilan sampel yang tercantum.</p></div>`;
    const tail = `<div class="print-section"><h3>Pengolahan awal dan keterulangan</h3><p><b>Asal data:</b> ${esc(state.meta?.origin || state.meta?.source || 'Tidak dinyatakan')}.</p><p><b>Riwayat pengolahan:</b> ${log.map(esc).join('; ') || 'Tidak ada transformasi yang dipilih.'}</p><p>Perhitungan dan tabel acuan pada aplikasi menggunakan sampel dengan satuan waktu s dan tegangan V. Untuk mengulangi analisis, gunakan berkas dan parameter yang sama.</p></div>`;
    return html.replace('<div class="print-footer">', engineeringReport + tail + '<div class="print-footer">');
};
window.WA_Rubric = { waBenchmarks, waPrepareData, waEngineeringMetrics };
// Mobile drawer can always be dismissed from within the sidebar.
$('sidebarClose').addEventListener('click', () => { $('menuScrim').click(); $('menuToggle').focus(); });
