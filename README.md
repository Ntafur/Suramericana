# Editor RIPS JSON — Suramericana

Editor web (un solo archivo HTML, sin servidor) para corrección masiva e individual de archivos RIPS JSON: números de autorización, fechas, alertas y campos de nota (`numNota` / `tipoNota`).

**Archivo principal:** `Editor_RIPS_JSON_v11.html` — se abre directamente en el navegador.

## Novedades v11

### 1. Selección de archivos enlazada a "Descargar todos (7z)"
- Cada archivo del panel **Archivos cargados** tiene una **casilla de selección**.
- El botón **⬇ Descargar todos (7z)** genera el 7z **solo con los archivos marcados**.
- Todo archivo recién cargado queda marcado por defecto (comportamiento anterior intacto).
- El contador del panel (`n/m sel. 7z`) muestra cuántos archivos entran en el 7z; sin selección, el botón se deshabilita.
- Dos filtros rápidos en el panel:
  - **Seleccionar todos**: marca todos los archivos (si ya están todos marcados, limpia la selección).
  - **Seleccionar modificados**: marca únicamente los archivos con estado `● Modificado`.

### 2. Botón "NA" (junto a "Autocompletar nulls")
Aplica **solo a archivos con estado `● Modificado`** (los demás no se tocan):

| Campo | Antes | Después |
|---|---|---|
| `numNota` | `null` | valor de `numFactura` (p. ej. `"11323405"`) |
| `tipoNota` | `null` | constante `"NA"` |

Los campos que ya tienen valor (p. ej. una nota crédito `"NC"`) **no se sobrescriben**.

### 3. Botón "Quitar NA"
Operación inversa: en los archivos cuyo `tipoNota` es exactamente `"NA"`, elimina la información de la nota dejando `numNota: null` y `tipoNota: null`. El archivo queda marcado como `● Modificado` (su contenido difiere del cargado).

## Datos de prueba (`datos-prueba/`)

| Archivo | Propósito |
|---|---|
| `11339006.json` | Factura con `numNota`/`tipoNota` en `null`, carga **Sin cambios** |
| `11303722.json` | Segunda factura con nota en `null`, carga **Sin cambios** |
| `11355001_modificado_al_cargar.json` | Queda **Modificado al cargar** (código de medicamento `32606-03` se normaliza a `32606-3`) → permite probar el botón NA de inmediato |
| `11339006_con_NA.json` | Ya trae `tipoNota: "NA"` y `numNota` diligenciado → permite probar "Quitar NA" |
| `11360002_con_nota_credito.json` | Trae `tipoNota: "NC"` / `numNota: "NC4521"` → verifica que NA no sobrescribe valores existentes |

## QA / pruebas automatizadas

La suite (`qa/qa-editor.test.mjs`) carga el HTML real en jsdom y ejercita la interfaz completa (carga por FileReader, clics en botones, casillas, generación del 7z con stub de 7z-wasm).

```bash
npm install   # una sola vez (instala jsdom)
npm test      # 19 verificaciones QA
```

Cobertura: auto-selección al cargar, filtros de selección, exclusión de archivos no marcados en el 7z, aplicación de NA solo a modificados, respeto de valores existentes, Quitar NA, regresión de "Autocompletar nulls", "Alertas CSV" y persistencia del estado Modificado.
