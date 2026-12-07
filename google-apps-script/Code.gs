const HOJA_DATOS = 'GestorData';
const MODULOS_PERMITIDOS = ['tareas', 'gastos', 'gastos_config', 'imagenes', 'affine_projects'];
const CABECERAS = ['modulo', 'bloque', 'contenido', 'actualizado', 'requestId'];
const TAM_BLOQUE = 40000;

function inicializarGestor() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  if (!libro) throw new Error('Abre este proyecto desde Extensiones > Apps Script en tu hoja.');

  const token = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid()].join('');
  const propiedades = PropertiesService.getScriptProperties();
  propiedades.setProperty('SPREADSHEET_ID', libro.getId());
  propiedades.setProperty('API_TOKEN', token);
  Logger.log('API_TOKEN=' + token);
}

function doGet(e) {
  const callback = e && e.parameter ? String(e.parameter.callback || '') : '';
  try {
    const config = obtenerConfiguracion_(e && e.parameter ? e.parameter.token : '');
    const accion = e.parameter.accion;
    let resultado;

    if (accion === 'ping') {
      resultado = { ok: true, nombre: SpreadsheetApp.openById(config.spreadsheetId).getName() };
    } else if (accion === 'leer') {
      resultado = { ok: true, datos: leerDatos_(config.spreadsheetId) };
    } else if (accion === 'verificar') {
      const modulo = validarModulo_(e.parameter.modulo);
      const requestId = validarRequestId_(e.parameter.requestId);
      resultado = { ok: true, guardado: verificarGuardado_(config.spreadsheetId, modulo, requestId) };
    } else {
      throw new Error('Acción no permitida.');
    }

    return responder_(resultado, callback);
  } catch (error) {
    return responder_({ ok: false, error: 'Solicitud rechazada o fallida.' }, callback);
  }
}

function doPost(e) {
  try {
    const parametros = e && e.parameter ? e.parameter : {};
    const config = obtenerConfiguracion_(parametros.token);
    if (parametros.accion !== 'guardar') throw new Error('Acción no permitida.');

    const modulo = validarModulo_(parametros.modulo);
    const requestId = validarRequestId_(parametros.requestId);
    const datos = JSON.parse(parametros.datos);
    if (datos !== null && typeof datos !== 'object') throw new Error('Formato de datos inválido.');
    guardarDatos_(config.spreadsheetId, modulo, datos, requestId);
  } catch (error) {
    console.error(error);
  }

  return HtmlService.createHtmlOutput('<!doctype html><meta charset="utf-8"><title>Sincronización</title>')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function obtenerConfiguracion_(token) {
  const propiedades = PropertiesService.getScriptProperties();
  const apiToken = propiedades.getProperty('API_TOKEN');
  const spreadsheetId = propiedades.getProperty('SPREADSHEET_ID');
  if (!apiToken || !spreadsheetId || !token || String(token) !== apiToken) {
    throw new Error('Acceso no autorizado.');
  }
  return { spreadsheetId: spreadsheetId };
}

function validarModulo_(modulo) {
  const valor = String(modulo || '');
  if (MODULOS_PERMITIDOS.indexOf(valor) === -1) throw new Error('Módulo no permitido.');
  return valor;
}

function validarRequestId_(requestId) {
  const valor = String(requestId || '');
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(valor)) throw new Error('Identificador de solicitud inválido.');
  return valor;
}

function obtenerHoja_(spreadsheetId) {
  const libro = SpreadsheetApp.openById(spreadsheetId);
  let hoja = libro.getSheetByName(HOJA_DATOS);
  if (!hoja) hoja = libro.insertSheet(HOJA_DATOS);

  if (hoja.getLastRow() === 0) {
    hoja.getRange(1, 1, 1, CABECERAS.length).setValues([CABECERAS]);
  } else {
    const actuales = hoja.getRange(1, 1, 1, CABECERAS.length).getValues()[0];
    if (JSON.stringify(actuales) !== JSON.stringify(CABECERAS)) {
      throw new Error('La hoja GestorData tiene cabeceras inesperadas.');
    }
  }
  return hoja;
}

function leerDatos_(spreadsheetId) {
  const hoja = obtenerHoja_(spreadsheetId);
  const ultimaFila = hoja.getLastRow();
  const datos = {};
  if (ultimaFila < 2) return datos;

  const filas = hoja.getRange(2, 1, ultimaFila - 1, CABECERAS.length).getValues();
  const bloques = {};
  filas.forEach(function(fila) {
    const modulo = String(fila[0] || '');
    if (MODULOS_PERMITIDOS.indexOf(modulo) === -1) return;
    if (!bloques[modulo]) bloques[modulo] = [];
    bloques[modulo].push({ orden: Number(fila[1]), contenido: String(fila[2]) });
  });

  Object.keys(bloques).forEach(function(modulo) {
    bloques[modulo].sort(function(a, b) { return a.orden - b.orden; });
    datos[modulo] = JSON.parse(bloques[modulo].map(function(bloque) {
      return bloque.contenido;
    }).join(''));
  });
  return datos;
}

function guardarDatos_(spreadsheetId, modulo, datos, requestId) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(10000);
  try {
    const hoja = obtenerHoja_(spreadsheetId);
    const ultimaFila = hoja.getLastRow();
    const filas = ultimaFila > 1
      ? hoja.getRange(2, 1, ultimaFila - 1, CABECERAS.length).getValues()
      : [];
    const restantes = filas.filter(function(fila) { return String(fila[0]) !== modulo; });
    const contenido = JSON.stringify(datos);
    const nuevos = dividirContenido_(contenido).map(function(parte, indice) {
      return [modulo, indice, parte, new Date().toISOString(), requestId];
    });
    const salida = [CABECERAS].concat(restantes, nuevos);

    hoja.clearContents();
    hoja.getRange(1, 1, salida.length, CABECERAS.length).setValues(salida);
    SpreadsheetApp.flush();
  } finally {
    bloqueo.releaseLock();
  }
}

function dividirContenido_(contenido) {
  const partes = [];
  for (let inicio = 0; inicio < contenido.length;) {
    let fin = Math.min(inicio + TAM_BLOQUE, contenido.length);
    const ultimo = contenido.charCodeAt(fin - 1);
    if (fin < contenido.length && ultimo >= 0xD800 && ultimo <= 0xDBFF) fin--;
    partes.push(contenido.slice(inicio, fin));
    inicio = fin;
  }
  return partes.length ? partes : [''];
}

function verificarGuardado_(spreadsheetId, modulo, requestId) {
  const hoja = obtenerHoja_(spreadsheetId);
  const ultimaFila = hoja.getLastRow();
  if (ultimaFila < 2) return false;
  const filas = hoja.getRange(2, 1, ultimaFila - 1, CABECERAS.length).getValues();
  return filas.some(function(fila) {
    return String(fila[0]) === modulo && String(fila[4]) === requestId;
  });
}

function responder_(resultado, callback) {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback)) {
    return ContentService.createTextOutput(callback + '(' + JSON.stringify(resultado) + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(JSON.stringify(resultado))
    .setMimeType(ContentService.MimeType.JSON);
}
