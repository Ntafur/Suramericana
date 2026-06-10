// QA automatizado del Editor RIPS JSON v11.
//
// Carga el HTML real en jsdom (con stubs de flatpickr, 7z-wasm y URL.createObjectURL)
// y ejercita las funcionalidades nuevas:
//   1. Casillas de selección por archivo enlazadas a "Descargar todos (7z)"
//   2. Filtros "Seleccionar todos" / "Seleccionar modificados"
//   3. Botón "NA"  (numNota null -> numFactura · tipoNota null -> "NA", solo modificados)
//   4. Botón "Quitar NA" (numNota/tipoNota -> null en archivos con tipoNota = "NA")
//   5. Regresiones: Autocompletar nulls, Alertas CSV y persistencia del estado Modificado
//
// Ejecutar:  npm test   (o: node qa/qa-editor.test.mjs)

import { JSDOM, VirtualConsole } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const HTML_PATH = new URL('../Editor_RIPS_JSON_v11.html', import.meta.url);
const DATA_DIR = new URL('../datos-prueba/', import.meta.url);
const html = readFileSync(HTML_PATH, 'utf8');

const readData = name => readFileSync(new URL(name, DATA_DIR), 'utf8');

let passed = 0;
let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✘ ${name}\n    ${err.message}`);
  }
};

function createDom() {
  const recorded = { writes: [], cmds: [], urls: 0 };
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', () => {}); // navegación de <a download> no implementada en jsdom
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://localhost/editor',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      const fp = () => ({ clear() {}, destroy() {} });
      fp.l10ns = { es: {} };
      window.flatpickr = fp;
      window.SevenZip = async () => ({
        FS: {
          mkdir() {},
          writeFile(path, data) { recorded.writes.push({ path, data: String(data) }); },
          readFile() { return new window.Uint8Array([0x37, 0x7a]); },
          unlink() {},
          rmdir() {},
          cwd() { return '/'; },
          chdir() {},
        },
        callMain(args) { recorded.cmds.push(args); return 0; },
      });
      window.URL.createObjectURL = () => { recorded.urls++; return 'blob:qa-fake'; };
      window.URL.revokeObjectURL = () => {};
    },
  });
  return { dom, window: dom.window, recorded };
}

async function waitFor(fn, msg, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (fn()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error(`Timeout esperando: ${msg}`);
}

// Carga un JSON por la misma ruta que usa la app (FileReader + loadFile)
async function loadJson(window, fileName, jsonText) {
  const file = new window.File([jsonText], fileName, { type: 'application/json' });
  window.eval('loadFile')(file);
  await waitFor(() => window.eval('state').files[fileName], `carga de ${fileName}`);
}

const getState = window => window.eval('state');
const click = (window, id) => window.document.getElementById(id).click();
const fileCheckbox = (window, key) =>
  window.document.querySelector(`.file-check[data-key="${key}"]`);
const lastToast = window => {
  const c = window.document.getElementById('toastContainer');
  return c.lastElementChild ? c.lastElementChild.textContent : '';
};

const A = '11339006.json';                       // nulls, sin cambios al cargar
const B = '11355001_modificado_al_cargar.json';  // Modificado al cargar (med "-03" normalizado)
const C = '11339006_con_NA.json';                // ya trae tipoNota "NA"
const D = '11360002_con_nota_credito.json';      // tipoNota "NC" (no debe tocarse)

async function mainSuite() {
  console.log('\n■ Suite principal');
  const { dom, window, recorded } = createDom();
  const doc = window.document;

  await loadJson(window, A, readData(A));
  await loadJson(window, B, readData(B));
  await loadJson(window, D, readData(D));
  const state = getState(window);

  check('QA-01 carga: 3 archivos y estados Modificado correctos', () => {
    assert.equal(Object.keys(state.files).length, 3);
    assert.equal(state.files[A].modified, false);
    assert.equal(state.files[B].modified, true, 'B debe quedar Modificado al cargar (normalización -03)');
    assert.equal(state.files[B].raw.usuarios[0].servicios.medicamentos[0].codTecnologiaSalud, '32606-3');
    assert.equal(state.files[D].modified, false);
  });

  check('QA-02 carga: todos los archivos quedan auto-seleccionados para el 7z', () => {
    assert.deepEqual([...state.selectedFiles].sort(), [A, B, D].sort());
    const cbs = [...doc.querySelectorAll('.file-check')];
    assert.equal(cbs.length, 3, 'debe haber una casilla por archivo');
    assert.ok(cbs.every(cb => cb.checked), 'todas las casillas marcadas');
    assert.equal(doc.getElementById('fileSelCount').textContent, '3/3 sel. 7z');
    assert.equal(doc.getElementById('btnExportAll').disabled, false);
    assert.equal(doc.getElementById('btnApplyNA').disabled, false);
    assert.equal(doc.getElementById('btnRemoveNA').disabled, false);
  });

  check('QA-03 filtro "Seleccionar modificados" deja solo los archivos Modificados', () => {
    click(window, 'btnFileSelMod');
    assert.deepEqual([...state.selectedFiles], [B]);
    assert.equal(fileCheckbox(window, A).checked, false);
    assert.equal(fileCheckbox(window, B).checked, true);
    assert.equal(fileCheckbox(window, D).checked, false);
    assert.equal(doc.getElementById('fileSelCount').textContent, '1/3 sel. 7z');
    assert.equal(doc.getElementById('btnExportAll').disabled, false);
  });

  check('QA-04 filtro "Seleccionar todos" selecciona todo y al repetirlo limpia', () => {
    click(window, 'btnFileSelAll');
    assert.equal(state.selectedFiles.size, 3);
    click(window, 'btnFileSelAll');
    assert.equal(state.selectedFiles.size, 0);
    assert.equal(doc.getElementById('fileSelCount').textContent, '0/3 sel. 7z');
    assert.equal(doc.getElementById('btnExportAll').disabled, true, 'sin selección el botón 7z se deshabilita');
  });

  check('QA-05 sin selección, Descargar todos (7z) no genera nada y avisa', () => {
    window.eval('downloadAllAs7z()');
    assert.equal(recorded.writes.length, 0);
    assert.match(lastToast(window), /No hay archivos seleccionados/);
  });

  check('QA-06 la casilla individual cambia la selección sin cambiar el archivo activo', () => {
    click(window, 'btnFileSelAll'); // vuelve a seleccionar los 3
    assert.equal(state.activeFile, A);
    fileCheckbox(window, B).click(); // desmarcar B desde la casilla
    assert.deepEqual([...state.selectedFiles].sort(), [A, D].sort());
    assert.equal(state.activeFile, A, 'clic en la casilla no debe activar el archivo');
  });

  await (async () => {
    click(window, 'btnExportAll');
    await waitFor(() => recorded.writes.length >= 2, 'escritura de archivos en el 7z');
    await new Promise(r => setTimeout(r, 30));
  })();

  check('QA-07 el 7z incluye únicamente los archivos seleccionados', () => {
    assert.equal(recorded.writes.length, 2);
    const paths = recorded.writes.map(w => w.path).join(' | ');
    assert.match(paths, /11339006\.json/);
    assert.match(paths, /11360002_con_nota_credito\.json/);
    assert.doesNotMatch(paths, /11355001/);
    const writeA = recorded.writes.find(w => w.path.includes('11339006.json'));
    assert.equal(writeA.data, JSON.stringify(state.files[A].raw, null, 2), 'contenido del JSON íntegro');
    assert.equal(recorded.cmds.length, 1, 'una sola invocación de 7-Zip');
    assert.ok(recorded.urls >= 1, 'se generó el blob de descarga');
  });

  check('QA-08 botón NA: solo toca archivos con estado Modificado', () => {
    click(window, 'btnApplyNA');
    // B es el único Modificado: numNota <- numFactura, tipoNota <- "NA"
    assert.strictEqual(state.files[B].raw.numNota, '11355001');
    assert.strictEqual(state.files[B].raw.tipoNota, 'NA');
    // A (sin cambios) y D (sin cambios) no se tocan
    assert.strictEqual(state.files[A].raw.numNota, null);
    assert.strictEqual(state.files[A].raw.tipoNota, null);
    assert.strictEqual(state.files[D].raw.numNota, 'NC4521');
    assert.strictEqual(state.files[D].raw.tipoNota, 'NC');
    assert.match(lastToast(window), /NA aplicado a 1 archivo/);
  });

  check('QA-09 botón NA: al modificar A, un nuevo clic le aplica NA con su numFactura', () => {
    window.eval(`applyChange('consultas__0', '999888777')`); // A es el archivo activo
    assert.equal(state.files[A].modified, true);
    click(window, 'btnApplyNA');
    assert.strictEqual(state.files[A].raw.numNota, '11339006');
    assert.strictEqual(state.files[A].raw.tipoNota, 'NA');
    // B ya tenía NA: queda igual
    assert.strictEqual(state.files[B].raw.numNota, '11355001');
  });

  check('QA-10 botón NA: no sobrescribe tipoNota/numNota con valor (nota crédito)', () => {
    window.eval(`state.activeFile = ${JSON.stringify(D)};`);
    window.eval(`applyChange('consultas__0', '111222333')`); // D pasa a Modificado
    assert.equal(state.files[D].modified, true);
    click(window, 'btnApplyNA');
    assert.strictEqual(state.files[D].raw.tipoNota, 'NC', 'tipoNota con valor no se reemplaza');
    assert.strictEqual(state.files[D].raw.numNota, 'NC4521', 'numNota con valor no se reemplaza');
    assert.match(lastToast(window), /No hay campos numNota\/tipoNota en null/);
  });

  await loadJson(window, C, readData(C));

  check('QA-11 carga de archivo que ya trae NA: queda Sin cambios y seleccionado', () => {
    assert.equal(state.files[C].modified, false);
    assert.strictEqual(state.files[C].raw.tipoNota, 'NA');
    assert.ok(state.selectedFiles.has(C));
  });

  check('QA-12 botón Quitar NA: deja numNota y tipoNota en null donde había "NA"', () => {
    click(window, 'btnRemoveNA');
    for (const k of [A, B, C]) {
      assert.strictEqual(state.files[k].raw.numNota, null, `${k}: numNota debe quedar null`);
      assert.strictEqual(state.files[k].raw.tipoNota, null, `${k}: tipoNota debe quedar null`);
    }
    // D conserva su nota crédito intacta
    assert.strictEqual(state.files[D].raw.tipoNota, 'NC');
    assert.strictEqual(state.files[D].raw.numNota, 'NC4521');
    assert.equal(state.files[C].modified, true, 'C ahora difiere del archivo cargado');
    assert.match(lastToast(window), /NA eliminado en 3 archivos/);
  });

  check('QA-13 Quitar NA sin candidatos: avisa y no cambia nada', () => {
    click(window, 'btnRemoveNA');
    assert.match(lastToast(window), /Ningún archivo tiene tipoNota = "NA"/);
    assert.strictEqual(state.files[D].raw.tipoNota, 'NC');
  });

  check('QA-14 regresión Autocompletar nulls: sigue reemplazando por la moda', () => {
    click(window, 'btnFillNullsMode');
    const proc = state.files[B].raw.usuarios[0].servicios.procedimientos[0];
    assert.strictEqual(proc.numAutorizacion, '555123987654');
  });

  check('QA-15 regresión Alertas CSV: se ejecuta sin errores', () => {
    assert.doesNotThrow(() => click(window, 'btnExportNullsCsv'));
  });

  check('QA-16 "Seleccionar modificados" refleja el estado actualizado (A, B, C, D modificados)', () => {
    click(window, 'btnFileSelMod');
    assert.deepEqual([...state.selectedFiles].sort(), [A, B, C, D].sort());
    assert.equal(doc.getElementById('fileSelCount').textContent, '4/4 sel. 7z');
  });

  dom.window.close();
}

async function persistenceSuite() {
  console.log('\n■ Suite de persistencia del estado Modificado');
  const { dom, window } = createDom();

  await loadJson(window, B, readData(B));
  const state = getState(window);

  check('QA-17 revertir una autorización no borra el estado Modificado por normalización', () => {
    window.eval(`applyChange('consultas__0', 'TEMPORAL')`);
    window.eval(`revertRow('consultas__0')`);
    assert.equal(state.files[B].modified, true, 'la normalización de medicamentos persiste en el raw');
  });

  check('QA-18 NA + Quitar NA dejan el encabezado igual que el archivo original', () => {
    click(window, 'btnApplyNA');
    assert.strictEqual(state.files[B].raw.numNota, '11355001');
    assert.strictEqual(state.files[B].raw.tipoNota, 'NA');
    click(window, 'btnRemoveNA');
    assert.strictEqual(state.files[B].raw.numNota, null);
    assert.strictEqual(state.files[B].raw.tipoNota, null);
    assert.equal(state.files[B].modified, true);
  });

  await loadJson(window, A, readData(A));

  check('QA-19 NA con mezcla: aplica al Modificado y respeta el archivo Sin cambios', () => {
    click(window, 'btnApplyNA');
    assert.strictEqual(state.files[B].raw.tipoNota, 'NA');
    assert.strictEqual(state.files[A].raw.tipoNota, null, 'A sigue Sin cambios: no se toca');
    assert.strictEqual(state.files[A].raw.numNota, null);
  });

  dom.window.close();
}

console.log('QA Editor RIPS JSON v11');
try {
  await mainSuite();
  await persistenceSuite();
} catch (err) {
  failed++;
  console.error(`\n✘ Error inesperado de la suite: ${err.stack || err.message}`);
}

console.log(`\nResultado: ${passed} OK · ${failed} fallidas`);
process.exit(failed ? 1 : 0);
