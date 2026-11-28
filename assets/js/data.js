'use strict';
/* Generator sinyal, parsing CSV, dan pemeriksaan mutu sampel. */
function signal(t, p) { let ph = p.f * t, cy = ph - Math.floor(ph); if (p.shape === 'sin')
    return p.offset + p.A * Math.sin(2 * Math.PI * ph); if (p.shape === 'square')
    return p.offset + p.A * (cy < .5 ? 1 : -1); return p.offset + p.A * (1 - 4 * Math.abs(cy - .5)); }
function makeSynthetic(p, N = p.N) { const data = []; for (let i = 0; i < N; i++) {
    let t = i === N - 1 ? p.T : p.T * i / (N - 1);
    data.push({ t, v: signal(t, p) });
} return data; }
function parseNumeric(s) { if (typeof s !== 'string')
    return NaN; const a = s.trim().replace(/^"|"$/g, '').replace(/\ufeff/g, ''); return a ? Number(a) : NaN; }
function parseCSV(text, timeCol = null, voltageCol = null, options = {}) {
    const lines = text.replace(/^\ufeff/, '').split(/\r?\n/), rows = [];
    let invalid = 0, format = '', seenNumeric = false, detected = null;
    const csvCells = line => {
        const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
        const out = [];
        let buf = '', quote = false;
        for (let k = 0; k < line.length; k++) {
            const c = line[k];
            if (c === '"') {
                if (quote && line[k + 1] === '"') {
                    buf += '"';
                    k++;
                }
                else
                    quote = !quote;
            }
            else if (c === sep && !quote) {
                out.push(buf);
                buf = '';
            }
            else
                buf += c;
        }
        out.push(buf);
        return out;
    };
    const key = c => String(c || '').toLowerCase().replace(/[^a-z0-9µ]/g, '');
    const isTime = v => v === 't' || v === 'x' || v === 'waktu' || v === 'timestamp' || v.startsWith('time') || v.startsWith('elapsedtime') || v.startsWith('seconds');
    const isVoltage = v => v === 'v' || v === 'y' || v.startsWith('voltage') || v.startsWith('tegangan') || v.startsWith('volt') || v === 'ch1' || v === 'ch2' || v === 'channel1' || v === 'channel2';
    for (const line of lines) {
        if (!line.trim())
            continue;
        const cols = csvCells(line);
        let candidates = [];
        if (timeCol !== null && voltageCol !== null) {
            candidates.push([parseNumeric(cols[timeCol]), parseNumeric(cols[voltageCol]), 'Kolom ' + (timeCol + 1) + ' dan ' + (voltageCol + 1)]);
        }
        else {
            if (!seenNumeric && !detected) {
                const keys = cols.map(key), ti = keys.findIndex(isTime), vi = keys.findIndex((v, i) => i !== ti && isVoltage(v));
                if (ti >= 0 && vi >= 0) {
                    detected = [ti, vi];
                    continue;
                }
            }
            if (detected) {
                candidates.push([parseNumeric(cols[detected[0]]), parseNumeric(cols[detected[1]]), 'Kolom ' + (detected[0] + 1) + ' dan ' + (detected[1] + 1) + ' (judul CSV)']);
            }
            else {
                if (cols.length >= 6)
                    candidates.push([parseNumeric(cols[4]), parseNumeric(cols[5]), 'Tektronix 6 kolom']);
                if (cols.length === 5)
                    candidates.push([parseNumeric(cols[3]), parseNumeric(cols[4]), 'Tektronix 5 kolom']);
                if (cols.length >= 2)
                    candidates.push([parseNumeric(cols[0]), parseNumeric(cols[1]), 'Kolom 1 dan 2']);
            }
        }
        const value = candidates.find(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (value) {
            rows.push({ t: value[0], v: value[1] });
            format = value[2];
            seenNumeric = true;
        }
        else if ((seenNumeric || detected) && cols.some(c => c.trim()))
            invalid++;
    }
    must(rows.length >= 3, 'CSV harus memiliki sedikitnya tiga pasangan waktu–tegangan yang valid. Periksa kolom dan satuannya.');
    must(rows.length <= 200000, 'Batas maksimum adalah 200.000 sampel.');
    if (!options.dropInvalid)
        must(invalid === 0, 'Terdapat ' + invalid + ' baris data yang tidak terbaca. Periksa berkas atau pilih kolom secara manual.');
    return { rows, format, invalid };
}
function quality(data) { must(Array.isArray(data) && data.length >= 3, 'Minimal tiga sampel diperlukan.'); let ds = [], vmin = Infinity, vmax = -Infinity, vsum = 0, v2 = 0; for (let i = 0; i < data.length; i++) {
    let { t, v } = data[i];
    must(Number.isFinite(t) && Number.isFinite(v), 'Terdapat nilai waktu atau tegangan yang tidak valid.');
    if (i) {
        let dt = t - data[i - 1].t;
        must(dt > 0, 'Waktu harus meningkat ketat. Ada baris duplikat atau tidak berurutan di indeks ' + i + '.');
        ds.push(dt);
    }
    vmin = Math.min(vmin, v);
    vmax = Math.max(vmax, v);
    vsum += v;
    v2 += v * v;
} let dmin = Infinity, dmax = -Infinity; for (const dt of ds) {
    if (dt < dmin)
        dmin = dt;
    if (dt > dmax)
        dmax = dt;
} let dtmean = (data.at(-1).t - data[0].t) / (data.length - 1); return { n: data.length, t0: data[0].t, t1: data.at(-1).t, vmin, vmax, mean: vsum / data.length, rms: Math.sqrt(v2 / data.length), dmin, dmax, dtmean, uniform: (dmax - dmin) <= Math.max(1e-12 * dtmean, 1e-9 * dtmean) }; }
;
