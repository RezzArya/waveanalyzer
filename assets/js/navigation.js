/* Final interface: single calculation context, no repeated error summary. */
(function () {
    const method = $('page-method');
    const info = document.createElement('p');
    info.className = 'wa-active-context';
    method.insertBefore(info, $('noDataMethod'));
    function refreshContext() {
        method.classList.toggle('wa-integral-mode', state.goal === 'integral');
        info.hidden = !state.data;
        info.textContent = state.data ? 'Data aktif: ' + state.meta.title + ' · ' + state.quality.n.toLocaleString('id-ID') + ' sampel' : '';
    }
    const baseSync = syncNav;
    syncNav = function () { baseSync(); refreshContext(); };
    const baseOpen = openPage;
    openPage = function (name) { baseOpen(name); refreshContext(); };
    const baseResults = renderResults;
    renderResults = function () {
        baseResults();
        if (!state.result) return;
        const root = $('resultsContent'), out = state.result;
        const info = document.createElement('p');
        info.className = 'wa-active-context';
        const heading = out.kind === 'interp' ? 't = ' + fmt(out.t, 10) + ' s' : 'Interval ' + fmt(out.a, 10) + '–' + fmt(out.b, 10) + ' s';
        info.textContent = heading + ' · ' + state.meta.title;
        root.prepend(info);
        // The separate Engineering Interpretation page retains the full explanation.
        root.querySelector(':scope > .research')?.remove();
        // CSV has no analytic convergence table; residual/stability tests remain available.
        if (!state.meta?.params) {
            for (const card of root.querySelectorAll(':scope > .card')) {
                if (card.querySelector('h3')?.textContent.trim() === 'Studi konvergensi') card.remove();
            }
        }
    };
    refreshContext();
})();
'use strict';
(function () {
    function synchronizeCompactMenu() {
        const current = state.page;
        document.querySelectorAll('[data-cluster]').forEach(g => {
            const key = g.getAttribute('data-cluster');
            g.classList.toggle('is-expanded', key === 'data' ? (current === 'data' || current === 'inspect') : (current === 'results' || current === 'engineering'));
        });
        const help = document.querySelector('.wa-guide-link');
        if (help) {
            help.classList.toggle('active', current === 'guide');
            if (current === 'guide')
                help.setAttribute('aria-current', 'page');
            else
                help.removeAttribute('aria-current');
        }
    }
    const priorOpenPage = openPage;
    openPage = function (name) { priorOpenPage(name); synchronizeCompactMenu(); };
    synchronizeCompactMenu();
})();
