'use strict';
// Clear stale reference also on any direct programmatic parameter change detected at calculation.
let waRefKey = null;
const waKey = () => JSON.stringify([state.goal, ...(state.goal === 'interp' ? [$('queryTime').value] : [$('boundA').value, $('boundB').value])]);
for (const event of ['input', 'session-reference-restored']) $('referenceValue').addEventListener(event, () => { waRefKey = waKey(); });
const waCalculateBase = runCalculation;
runCalculation = function () { if ($('referenceValue').value.trim() && waRefKey !== waKey()) {
    $('referenceValue').value = '';
    $('referenceDetail').value = '';
    throw Error('Parameter analisis berubah. Masukkan kembali nilai pembanding untuk parameter baru.');
} return waCalculateBase(); };
