const MODULE = 'affine_projects';
const SEARCH_QUERY = 'GESTEEK_PROYECTO';
const SEARCH_LIMIT = 20;

export default {
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(sincronizar(env).catch(error => {
      console.error('AFFiNE project sync failed:', error instanceof Error ? error.message : String(error));
    }));
  }
};

function requerido(env, clave) {
  const valor = String(env[clave] || '').trim();
  if (!valor) throw new Error(`Missing Worker setting: ${clave}`);
  return valor;
}

async function llamadaMcp(env, id, method, params) {
  const base = requerido(env, 'AFFINE_BASE_URL').replace(/\/+$/, '');
  const workspaceId = encodeURIComponent(requerido(env, 'AFFINE_WORKSPACE_ID'));
  const response = await fetch(`${base}/api/workspaces/${workspaceId}/mcp/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${requerido(env, 'AFFINE_MCP_TOKEN')}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`AFFiNE MCP returned HTTP ${response.status}.`);

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error('AFFiNE MCP returned a non-JSON response.');
  }
  if (payload.error) throw new Error(`AFFiNE MCP error: ${payload.error.message || 'unknown error'}`);
  return payload.result;
}

async function herramientaMcp(env, id, name, args) {
  const result = await llamadaMcp(env, id, 'tools/call', { name, arguments: args });
  if (!result || result.isError) {
    const message = result && result.content && result.content[0] && result.content[0].text;
    throw new Error(message || `AFFiNE MCP tool failed: ${name}`);
  }
  const text = result.content && result.content.find(item => item.type === 'text')?.text;
  if (typeof text !== 'string') throw new Error(`AFFiNE MCP tool returned no text: ${name}`);
  return text;
}

function slug(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parsearProyecto(markdown, hit) {
  const lineas = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  if (!lineas.some(linea => /^\s*#{0,6}\s*GESTEEK_PROYECTO\s*$/i.test(linea))) return null;

  let nombre = '';
  let id = '';
  let enElementos = false;
  const elementos = [];
  for (let indice = 0; indice < lineas.length; indice++) {
    const linea = lineas[indice].trim();
    if (/^```/.test(linea)) continue;
    const titulo = linea.replace(/^#{1,6}\s*/, '');
    const nombreMatch = titulo.match(/^proyecto\s*:\s*(.+)$/i);
    if (nombreMatch) {
      nombre = nombreMatch[1].trim();
      continue;
    }
    const idMatch = titulo.match(/^(?:proyecto\s+)?id\s*:\s*([a-z0-9][a-z0-9_-]{0,63})$/i);
    if (idMatch) {
      id = idMatch[1].toLowerCase();
      continue;
    }
    if (/^elementos\s*:\s*$/i.test(titulo)) {
      enElementos = true;
      continue;
    }
    if (!enElementos || !linea) continue;
    if (/^#{1,6}\s+/.test(linea)) break;

    const item = linea.match(/^(?:[-*+]|\d+[.)])\s*(?:\[[ xX]\]\s*)?(?:\[([a-z0-9][a-z0-9_-]{0,63})\]\s*)?(.+?)\s*$/i);
    if (!item) throw new Error(`Invalid item line in AFFiNE document "${hit.title}".`);
    const itemName = item[2].trim();
    const itemId = (item[1] || slug(itemName)).toLowerCase();
    if (!itemName || itemName.length > 120 || !itemId) {
      throw new Error(`Invalid item in AFFiNE document "${hit.title}".`);
    }
    if (elementos.some(elemento => elemento.id === itemId)) {
      throw new Error(`Duplicate item ID "${itemId}" in AFFiNE document "${hit.title}".`);
    }
    elementos.push({ id: itemId, name: itemName });
  }

  if (!nombre) nombre = String(hit.title || '').trim();
  if (!nombre || nombre.length > 80) {
    throw new Error(`Missing or invalid project name in AFFiNE document "${hit.title}".`);
  }
  if (!enElementos) {
    throw new Error(`Missing "Elementos:" section in AFFiNE document "${hit.title}".`);
  }
  if (!elementos.length) {
    throw new Error(`No project items found in AFFiNE document "${hit.title}".`);
  }
  id = id || slug(nombre);
  if (!id) throw new Error(`Cannot generate a stable project ID for "${nombre}".`);

  return {
    id,
    name: nombre,
    source: 'affine-mcp',
    docId: hit.doc_id,
    items: elementos
  };
}

async function leerProyectosAffine(env) {
  const inicializacion = await llamadaMcp(env, 1, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'Gesteek Sync', version: '1.0.0' }
  });
  if (!inicializacion || inicializacion.protocolVersion !== '2025-03-26') {
    throw new Error('AFFiNE MCP initialization returned an unsupported protocol response.');
  }
  const searchText = await herramientaMcp(env, 2, 'doc_search', {
    query: SEARCH_QUERY,
    limit: SEARCH_LIMIT
  });
  let search;
  try {
    search = JSON.parse(searchText);
  } catch {
    throw new Error('AFFiNE MCP search response is not valid JSON.');
  }
  if (!search || !Array.isArray(search.hits)) {
    throw new Error('AFFiNE MCP search response has no hits array.');
  }
  const hits = search.hits;
  if (hits.length >= SEARCH_LIMIT) {
    throw new Error(`AFFiNE search reached its ${SEARCH_LIMIT}-document limit; refusing a partial sync.`);
  }

  const vistos = new Set();
  const proyectos = [];
  let requestId = 3;
  for (const hit of hits) {
    if (!hit || typeof hit.doc_id !== 'string' || !hit.doc_id) {
      throw new Error('AFFiNE MCP search returned a document without an ID.');
    }
    if (vistos.has(hit.doc_id)) continue;
    vistos.add(hit.doc_id);
    const markdown = await herramientaMcp(env, requestId++, 'read_document', { docId: hit.doc_id });
    const proyecto = parsearProyecto(markdown, hit);
    if (proyecto) proyectos.push(proyecto);
  }
  return proyectos;
}

async function leerDatosSheets(env) {
  const url = new URL(requerido(env, 'SHEETS_API_URL'));
  url.searchParams.set('accion', 'leer');
  url.searchParams.set('token', requerido(env, 'SHEETS_API_TOKEN'));
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Google Apps Script returned HTTP ${response.status}.`);
  const result = await response.json();
  if (!result || result.ok !== true || !result.datos || typeof result.datos !== 'object') {
    throw new Error('Google Apps Script returned invalid data.');
  }
  return result.datos;
}

async function guardarModuloSheets(env, datos) {
  const url = requerido(env, 'SHEETS_API_URL');
  const requestId = `affine_${Date.now()}_${crypto.randomUUID().replace(/-/g, '')}`;
  const formulario = new URLSearchParams({
    accion: 'guardar',
    token: requerido(env, 'SHEETS_API_TOKEN'),
    modulo: MODULE,
    requestId,
    datos: JSON.stringify(datos)
  });
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: formulario,
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`Google Apps Script save returned HTTP ${response.status}.`);

  const verifyUrl = new URL(url);
  verifyUrl.searchParams.set('accion', 'verificar');
  verifyUrl.searchParams.set('token', requerido(env, 'SHEETS_API_TOKEN'));
  verifyUrl.searchParams.set('modulo', MODULE);
  verifyUrl.searchParams.set('requestId', requestId);
  const verification = await fetch(verifyUrl, { signal: AbortSignal.timeout(20000) });
  if (!verification.ok) throw new Error(`Google Apps Script verification returned HTTP ${verification.status}.`);
  const result = await verification.json();
  if (!result || result.ok !== true || result.guardado !== true) {
    throw new Error('Google Apps Script did not confirm the AFFiNE project update.');
  }
}

async function sincronizar(env) {
  const nuevos = await leerProyectosAffine(env);
  const actuales = await leerDatosSheets(env);
  const almacenados = actuales[MODULE];
  if (almacenados !== undefined &&
    (!almacenados || typeof almacenados !== 'object' || !Array.isArray(almacenados.projects))) {
    throw new Error('Google Apps Script contains invalid AFFiNE project data; refusing to overwrite it.');
  }
  const previos = almacenados ? almacenados.projects : [];
  const porId = new Map(previos
    .filter(proyecto => proyecto && typeof proyecto.id === 'string')
    .map(proyecto => [proyecto.id, proyecto]));
  nuevos.forEach(proyecto => porId.set(proyecto.id, proyecto));

  const datos = {
    version: 1,
    updatedAt: new Date().toISOString(),
    projects: [...porId.values()]
  };
  await guardarModuloSheets(env, datos);
  console.log(`AFFiNE sync complete: ${nuevos.length} tagged project(s) refreshed.`);
}
