'use strict';
/* Session navigation and combined report. Each computation retains its own parameters and units. */
(function () {
    const kinds = ['interp', 'integral'];
    const label = k => k === 'interp' ? 'Interpolasi' : 'Integrasi';
    const available = () => kinds.map(k => state.results[k]).filter(Boolean);
    const other = () => state.goal === 'interp' ? 'integral' : 'interp';
    function changeAnalysis(k, page) {
        selectGoal(k);
        openPage(page);
    }
    function tabs(id, page) {
        const root = $(id);
        root.hidden = !state.data;
        root.replaceChildren();
        if (!state.data) return;
        for (const k of kinds) {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = label(k);
            b.className = 'wa-session-tab' + (state.goal === k ? ' active' : '');
            b.setAttribute('aria-pressed', String(state.goal === k));
            b.onclick = () => changeAnalysis(k, page);
            root.append(b);
        }
    }
    function emptyResult(root) {
        root.innerHTML = `<div class="empty"><h3>Belum ada hasil ${label(state.goal).toLowerCase()}</h3><p>Atur parameter untuk menghitung ${label(state.goal).toLowerCase()} pada data aktif.</p><button class="btn" type="button">Mulai perhitungan →</button></div>`;
        root.querySelector('button').onclick = () => openPage('method');
    }
    const priorResults = renderResults;
    renderResults = function () {
        priorResults();
        tabs('sessionResultsTabs', 'results');
        const next = $('sessionNext');
        next.hidden = !state.result || !!state.results[other()];
        next.textContent = 'Hitung ' + label(other()).toLowerCase() + ' →';
        next.onclick = () => changeAnalysis(other(), 'method');
        if (state.data && !state.result) emptyResult($('resultsContent'));
    };
    const priorEngineering = renderEngineering;
    renderEngineering = function () {
        priorEngineering();
        tabs('sessionEngineeringTabs', 'engineering');
        if (state.data && !state.result) emptyResult($('engineeringContent'));
    };
    const priorOpen = openPage;
    openPage = function (name) {
        // Direct navigation from another menu prefers a valid result; tab clicks retain the selected kind.
        if (['results', 'engineering'].includes(name) && !['results','engineering'].includes(state.page) && state.data && !state.result && state.results[other()]) selectGoal(other());
        priorOpen(name);
    };
    function context(o) { return o.kind === 'interp' ? 't = ' + fmt(o.t, 12) + ' s' : 'Interval ' + fmt(o.a, 12) + '–' + fmt(o.b, 12) + ' s'; }
    const originalPrint = buildPrint;
    buildPrint = function () {
        const results = available();
        if (!results.length) return '';
        const saved = state.result;
        try {
            if (results.length === 1) { state.result = results[0]; return originalPrint(); }
            // Retain complete traceability per analysis, with common dataset information once.
            const common = document.createElement('div');
            common.className = 'print-report wa-session-print';
            let footer;
            for (const [i, o] of results.entries()) {
                state.result = o;
                const doc = document.createElement('div'); doc.innerHTML = originalPrint();
                const report = doc.querySelector('.print-report');
                const children = Array.from(report.children);
                if (i === 0) {
                    for (const el of children.slice(0, 4)) common.append(el);
                }
                const part = document.createElement('section'); part.className = 'wa-print-analysis';
                const title = document.createElement('h2'); title.textContent = label(o.kind) + ' · ' + context(o); part.append(title);
                for (const el of children.slice(4)) {
                    if (el.classList.contains('print-footer')) footer = el;
                    else part.append(el);
                }
                common.append(part);
            }
            if (footer) common.append(footer);
            return common.outerHTML;
        } finally { state.result = saved; }
    };
    const priorReport = renderReport;
    renderReport = function () {
        const results = available();
        if (!results.length) { $('printArea').innerHTML = ''; priorReport(); return; }
        const root = $('reportContent');
        root.innerHTML = `<div class="card"><h3>Ringkasan hasil</h3><p><b>Data:</b> ${esc(state.meta.title)} · ${state.quality.n.toLocaleString('id-ID')} sampel</p>${results.map(o => `<section class="wa-report-analysis"><h3>${label(o.kind)}</h3><p class="fine">${context(o)}</p><div class="tablewrap"><table><thead><tr><th>Metode</th><th>Hasil</th><th>Galat absolut</th></tr></thead><tbody>${reportTable(o)}</tbody></table></div></section>`).join('')}<div class="actions" style="margin-top:20px"><button class="btn" id="printBtn">Simpan PDF</button><button class="btn light" id="exportResultsBtn">Unduh hasil CSV</button><button class="btn ghost" id="exportRawBtn">Unduh data sumber</button></div><p class="fine" style="margin-top:12px">Pilih “Simpan sebagai PDF” pada jendela cetak browser.</p></div>`;
        $('printArea').innerHTML = buildPrint();
        $('printBtn').onclick = () => { $('printArea').innerHTML = buildPrint(); window.print(); };
        $('exportRawBtn').onclick = downloadData;
        $('exportResultsBtn').onclick = () => {
            const rows = [['jenis_analisis','metode','waktu_target_s','batas_awal_s','batas_akhir_s','hasil','satuan','nilai_acuan','galat_absolut','galat_relatif_persen','sumber_acuan']];
            for (const o of results) {
                const ip = o.kind === 'interp';
                const methods = ip ? [['Linear',o.linear],['Lagrange_orde2',o.quadratic]] : [['Trapesium',o.trap.value],['Simpson_panel_kuadratik',o.simp.value]];
                methods.forEach(([m,v],i) => rows.push([label(o.kind),m,ip?o.t:'',ip?'':o.a,ip?'':o.b,v,ip?'V':'V·s',o.ref??'',o.errors?.[i]?.abs??'',o.errors?.[i]?.percent??'',o.refSource??'']));
            }
            const cell = x => { let v = String(x); if (typeof x === 'string' && /^[=+\-@]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v; };
            downloadText(rows.map(r => r.map(cell).join(',')).join('\n')+'\n','Waveform_Analyzer_hasil.csv','text/csv;charset=utf-8');
        };
    };
})();
