(() => {
  const { el, vaciar } = Gestor.dom;
  const util = Gestor.util;
  const almacen = Gestor.almacen;
  const contexto = Gestor.app.contexto;

  const ID = 'gastos';
  const CONFIG_KEY = 'gastos_config';
  const CONFIG_KEY_ANTERIOR = 'gastos.config';
  const PROJECTS_KEY = 'proyectos';
  const PROJECTS_KEY_ANTERIOR = 'affine_projects';
  const MONEDA = 'EUR';
  const LOCALE = 'es-ES';

  let movimientos = [];
  let proyectos = [];
  let editandoId = null;
  let compraPlanificada = null;
  const filtro = { texto:'', tipo:'todos', categoria:'todas', mes:'actual', orden:'reciente' };
  let refs = {};
  let onKey = null;
  let tmrBuscar = null;

  let config = {
    objetivoAhorro: 20,
    ultimoAviso: '',
    presupuestosProyectos: {},
    referenciasProyectos: {},
    estimacionesItems: {}
  };
  let chartEvol = null;
  let chartCat = null;

  const cargar = () => {
    movimientos = almacen.leer(ID, []) || [];
    proyectos = leerProyectos();
  };
  const guardar = () => almacen.escribir(ID, movimientos);
  const cargarConfig = () => {
    const guardada = almacen.leer(CONFIG_KEY, null);
    const anterior = almacen.leer(CONFIG_KEY_ANTERIOR, {});
    config = Object.assign({
      objetivoAhorro: 20,
      ultimoAviso: '',
      presupuestosProyectos: {},
      referenciasProyectos: {},
      estimacionesItems: {}
    }, guardada === null ? anterior : guardada);
    if(!config.presupuestosProyectos || typeof config.presupuestosProyectos !== 'object' || Array.isArray(config.presupuestosProyectos)){
      config.presupuestosProyectos = {};
    }
    if(!config.referenciasProyectos || typeof config.referenciasProyectos !== 'object' || Array.isArray(config.referenciasProyectos)){
      config.referenciasProyectos = {};
    }
    if(!config.estimacionesItems || typeof config.estimacionesItems !== 'object' || Array.isArray(config.estimacionesItems)){
      config.estimacionesItems = {};
    }
    if(guardada === null && Object.keys(anterior).length && !guardarConfig()){
      throw new Error('No se pudo migrar la configuración anterior de Gastos.');
    }
  };
  const guardarConfig = () => almacen.escribir(CONFIG_KEY, config);

  function migrarDatosLegacy(){
    const movimientosAntes = movimientos;
    const configAntes = {
      ...config,
      presupuestosProyectos:{...config.presupuestosProyectos},
      referenciasProyectos:{...config.referenciasProyectos}
    };
    let movimientosCambiados = false;
    movimientos = movimientos.map(movimiento => {
      if(!movimiento || (!movimiento.affineProjectId && !movimiento.affineItemId)) return movimiento;
      const resultado = { ...movimiento };
      if(resultado.projectId === undefined && resultado.affineProjectId){
        resultado.projectId = resultado.affineProjectId;
      }
      if(resultado.projectItemId === undefined && resultado.affineItemId){
        resultado.projectItemId = resultado.affineItemId;
      }
      delete resultado.affineProjectId;
      delete resultado.affineItemId;
      movimientosCambiados = true;
      return resultado;
    });

    proyectos.forEach(proyecto => {
      const pares = [
        [`affine:${proyecto.id}`,`proyecto:${proyecto.id}`],
        [`proyecto:${proyecto.name}`,`proyecto:${proyecto.id}`],
        [`proyecto:${slugProyecto(proyecto.name)}`,`proyecto:${proyecto.id}`]
      ];
      pares.forEach(([anterior,nueva]) => {
        if(config.presupuestosProyectos[nueva] === undefined && config.presupuestosProyectos[anterior] !== undefined){
          config.presupuestosProyectos[nueva] = config.presupuestosProyectos[anterior];
          delete config.presupuestosProyectos[anterior];
        }
        if(config.referenciasProyectos[nueva] === undefined && config.referenciasProyectos[anterior] !== undefined){
          config.referenciasProyectos[nueva] = config.referenciasProyectos[anterior];
          delete config.referenciasProyectos[anterior];
        }
      });
    });
    const configCambiada =
      JSON.stringify(config.presupuestosProyectos) !== JSON.stringify(configAntes.presupuestosProyectos) ||
      JSON.stringify(config.referenciasProyectos) !== JSON.stringify(configAntes.referenciasProyectos);
    if(movimientosCambiados && !guardar()){
      movimientos = movimientosAntes;
      config = configAntes;
      throw new Error('No se pudieron migrar los movimientos anteriores de AFFiNE.');
    }
    if(configCambiada && !guardarConfig()){
      config = configAntes;
      if(movimientosCambiados){
        movimientos = movimientosAntes;
        guardar();
      }
      throw new Error('No se pudieron migrar los presupuestos anteriores de AFFiNE.');
    }
  }

  const fmt = new Intl.NumberFormat(LOCALE, { style:'currency', currency: MONEDA });
  const formatoMonto = (n) => fmt.format(Number(n) || 0);

  const mesActual = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  };
  const mesDe = (fecha) => (fecha ? String(fecha).slice(0,7) : '');
  const claveProyecto = (valor) => String(valor || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

  function leerProyectos(){
    const actuales = almacen.leer(PROJECTS_KEY,null);
    const legado = almacen.leer(PROJECTS_KEY_ANTERIOR,{version:1,projects:[]});
    if((actuales !== null && (!actuales || typeof actuales !== 'object' || !Array.isArray(actuales.projects))) ||
      !legado || typeof legado !== 'object' || !Array.isArray(legado.projects)){
      throw new Error('La lista de proyectos tiene un formato inválido.');
    }
    const proyectosBase = actuales === null ? legado.projects : actuales.projects;
    const idsBase = new Set(proyectosBase.map(proyecto => proyecto && proyecto.id));
    const datos = {
      projects: [
        ...proyectosBase,
        ...(actuales === null ? [] : legado.projects.filter(proyecto => proyecto && !idsBase.has(proyecto.id)))
      ]
    };
    const ids = new Set();
    const resultado = datos.projects.map(proyecto => {
      if(!proyecto || typeof proyecto.id !== 'string' || !proyecto.id ||
        typeof proyecto.name !== 'string' || !proyecto.name ||
        !Array.isArray(proyecto.items) || ids.has(proyecto.id)){
        throw new Error('Un proyecto tiene datos inválidos o un ID repetido.');
      }
      ids.add(proyecto.id);
      const itemIds = new Set();
      const items = proyecto.items.map(item => {
        if(!item || typeof item.id !== 'string' || !item.id ||
          typeof item.name !== 'string' || !item.name || itemIds.has(item.id)){
          throw new Error(`El proyecto "${proyecto.name}" tiene elementos inválidos o IDs repetidos.`);
        }
        itemIds.add(item.id);
        return { id:item.id, name:item.name };
      });
      return {
        id:proyecto.id,
        name:proyecto.name,
        items
      };
    });
    if((actuales === null && resultado.length) ||
      (actuales !== null && resultado.length !== actuales.projects.length)){
      if(!almacen.escribir(PROJECTS_KEY,{version:1,projects:resultado})){
        throw new Error('No se pudieron migrar tus proyectos anteriores al almacenamiento local.');
      }
    }
    return resultado;
  }

  function proyectoActualData(){
    if(contexto.proyectoId){
      const porId = proyectos.find(proyecto => proyecto.id === contexto.proyectoId);
      if(porId) return porId;
    }
    return proyectos.find(proyecto =>
      claveProyecto(proyecto.name) === claveProyecto(contexto.proyecto)
    ) || null;
  }

  function proyectoCoincide(movimiento){
    if(!contexto.proyecto && !contexto.proyectoId) return true;
    const proyecto = proyectoActualData();
    if(proyecto && movimiento.projectId){
      return movimiento.projectId === proyecto.id;
    }
    return claveProyecto(movimiento.proyecto) === claveProyecto(proyecto ? proyecto.name : contexto.proyecto);
  }

  function presupuestoProyectoKey(proyecto){
    const origen = proyectoActualData();
    return origen ? `proyecto:${origen.id}` : `proyecto:${slugProyecto(proyecto)}`;
  }

  function mostrarEstadoProyecto(mensaje){
    const estado = refs.planEstado || refs.presupuestoEstado;
    if(estado) estado.textContent = mensaje;
    else console.error(mensaje);
  }

  function slugProyecto(valor){
    return String(valor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g,'-')
      .replace(/^-+|-+$/g,'')
      .slice(0,64);
  }

  function urlHttp(valor){
    if(!valor) return '';
    try{
      const url = new URL(String(valor).trim());
      return !url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : '';
    }catch(e){ return ''; }
  }

  function proyectoActual(){
    const origen = proyectoActualData();
    if(origen) return origen.name;
    const encontrado = movimientos.find(m =>
      (contexto.proyectoId && m.projectId === contexto.proyectoId) ||
      claveProyecto(m.proyecto) === claveProyecto(contexto.proyecto)
    );
    return encontrado ? String(encontrado.proyecto).trim() : contexto.proyecto;
  }

  function etiquetaMes(ym){
    if(!ym) return '—';
    const [y,m] = ym.split('-').map(Number);
    const d = new Date(y, m-1, 1);
    const s = d.toLocaleDateString(LOCALE, {month:'long', year:'numeric'});
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function etiquetaMesCorta(ym){
    if(!ym) return '';
    const [y,m] = ym.split('-').map(Number);
    return new Date(y, m-1, 1).toLocaleDateString(LOCALE, {month:'short'});
  }

  function mesesDisponibles(){
    const s = new Set();
    movimientos.forEach(m => { if(proyectoCoincide(m) && m.fecha) s.add(mesDe(m.fecha)); });
    s.add(mesActual());
    return [...s].sort().reverse();
  }

  function categoriasDisponibles(){
    const s = new Set();
    movimientos.forEach(m => { if(proyectoCoincide(m) && m.categoria) s.add(m.categoria); });
    ['Comida','Transporte','Casa','Ocio','Salud','Compras','Suscripciones','Nómina','Extras']
      .forEach(c => s.add(c));
    return [...s].sort((a,b)=>a.localeCompare(b,'es'));
  }

  function visibles(){
    const t = filtro.texto.trim().toLowerCase();
    const r = movimientos.filter(m => {
      if(!proyectoCoincide(m)) return false;
      if(filtro.tipo !== 'todos' && m.tipo !== filtro.tipo) return false;
      if(filtro.categoria !== 'todas' && m.categoria !== filtro.categoria) return false;
      if(filtro.mes !== 'todos' && mesDe(m.fecha) !== filtro.mes) return false;
      if(t){
        const blob = `${m.descripcion||''} ${m.notas||''} ${m.categoria||''} ${m.proyecto||''}`.toLowerCase();
        if(!blob.includes(t)) return false;
      }
      return true;
    });
    r.sort((a,b) => {
      if(filtro.orden === 'monto') return (Number(b.monto)||0) - (Number(a.monto)||0);
      if(filtro.orden === 'antiguo') return (a.fecha||'').localeCompare(b.fecha||'') || ((a.creada||0)-(b.creada||0));
      return (b.fecha||'').localeCompare(a.fecha||'') || ((b.creada||0)-(a.creada||0));
    });
    return r;
  }

  function resumen(){
    const vis = visibles();
    let ingresos = 0, gastos = 0;
    for(const m of vis){
      const v = Number(m.monto) || 0;
      if(m.tipo === 'ingreso') ingresos += v;
      else gastos += v;
    }
    return { ingresos, gastos, balance: ingresos - gastos, count: vis.length };
  }

  function resumenDelMes(ym){
    let ingresos = 0, gastos = 0;
    for(const m of movimientos){
      if(!proyectoCoincide(m)) continue;
      if(mesDe(m.fecha) !== ym) continue;
      const v = Number(m.monto) || 0;
      if(m.tipo === 'ingreso') ingresos += v;
      else gastos += v;
    }
    return { ingresos, gastos };
  }

  function tasaAhorro(ingresos, gastos){
    if(ingresos <= 0) return null;
    return ((ingresos - gastos) / ingresos) * 100;
  }

  function gastosPorCategoria(){
    const map = new Map();
    for(const m of movimientos){
      if(!proyectoCoincide(m)) continue;
      if(m.tipo !== 'gasto') continue;
      if(filtro.mes !== 'todos' && mesDe(m.fecha) !== filtro.mes) continue;
      const c = m.categoria || 'Sin categoría';
      map.set(c, (map.get(c)||0) + (Number(m.monto)||0));
    }
    const arr = [...map.entries()].sort((a,b)=>b[1]-a[1]);
    const total = arr.reduce((s,[,v])=>s+v,0);
    return { arr, total };
  }

  function evolucionMensual(){
    const out = [];
    const hoy = new Date();
    for(let i=5;i>=0;i--){
      const d = new Date(hoy.getFullYear(), hoy.getMonth()-i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      out.push({ ym, label: etiquetaMesCorta(ym), ingresos:0, gastos:0 });
    }
    const map = new Map(out.map(m=>[m.ym,m]));
    for(const mov of movimientos){
      if(!proyectoCoincide(mov)) continue;
      const slot = map.get(mesDe(mov.fecha));
      if(!slot) continue;
      const v = Number(mov.monto)||0;
      if(mov.tipo === 'ingreso') slot.ingresos += v;
      else slot.gastos += v;
    }
    return out;
  }

  /* ---------- Gráficas (Chart.js) ---------- */
  function leerColor(nombre, fallback){
    try{
      const v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
      return v || fallback;
    }catch(e){ return fallback; }
  }

  function destruirGraficas(){
    if(chartEvol){ chartEvol.destroy(); chartEvol = null; }
    if(chartCat){ chartCat.destroy(); chartCat = null; }
  }

  function renderGraficas(){
    if(!window.Chart || !refs.canvasEvol || !refs.canvasCat) return;

    destruirGraficas();

    const texto  = leerColor('--texto', '#151a20');
    const suave  = leerColor('--suave', '#697586');
    const borde  = leerColor('--borde', '#e2e6ea');
    const acento = leerColor('--acento', '#3b82f6');
    const verde  = '#16a34a';
    const rojo   = '#dc2626';
    const gris   = 'rgba(127,127,127,.18)';

    // 1) Evolución mensual
    const ev = evolucionMensual();
    chartEvol = new Chart(refs.canvasEvol, {
      type: 'bar',
      data: {
        labels: ev.map(m => m.label),
        datasets: [
          {
            label: 'Ingresos',
            data: ev.map(m => m.ingresos),
            backgroundColor: verde,
            borderRadius: 6,
            maxBarThickness: 26
          },
          {
            label: 'Gastos',
            data: ev.map(m => m.gastos),
            backgroundColor: rojo,
            borderRadius: 6,
            maxBarThickness: 26
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: texto, boxWidth: 10, boxHeight: 10, usePointStyle: false }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${formatoMonto(ctx.raw)}`
            }
          }
        },
        scales: {
          x: {
            ticks: { color: suave, autoSkip: false, maxRotation: 0 },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: suave,
              callback: (v) => formatoMonto(v)
            },
            grid: { color: gris }
          }
        }
      }
    });

    // 2) Doughnut de categorías
    const gc = gastosPorCategoria();
    const palette = [
      acento, '#8b5cf6', '#ec4899', '#f59e0b', '#10b981',
      '#ef4444', '#06b6d4', '#84cc16', '#f97316', '#6366f1'
    ];
    chartCat = new Chart(refs.canvasCat, {
      type: 'doughnut',
      data: {
        labels: gc.arr.map(([c]) => c),
        datasets: [{
          data: gc.arr.map(([,v]) => v),
          backgroundColor: gc.arr.map((_,i) => palette[i % palette.length]),
          borderColor: borde,
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: texto, boxWidth: 10, boxHeight: 10, padding: 12 }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = gc.total || 1;
                const pct = ((ctx.raw / total) * 100).toFixed(1);
                return ` ${ctx.label}: ${formatoMonto(ctx.raw)} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  /* ---------- Notificaciones ---------- */
  function notificacionesSoportadas(){
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  function pedirPermisoNotificaciones(){
    if(!notificacionesSoportadas()){
      alert('Este navegador no soporta notificaciones nativas.');
      return;
    }
    if(Notification.permission === 'granted'){
      notificar('Notificaciones activadas', 'Te avisaré cuando la tasa de ahorro baje del objetivo.');
      return;
    }
    if(Notification.permission === 'denied'){
      alert('Has bloqueado las notificaciones para este sitio. Actívalas desde la configuración del navegador.');
      return;
    }
    Notification.requestPermission().then((perm) => {
      if(perm === 'granted'){
        notificar('Notificaciones activadas', 'Te avisaré cuando la tasa de ahorro baje del objetivo.');
      }
    });
  }

  function notificar(titulo, cuerpo){
    if(!notificacionesSoportadas() || Notification.permission !== 'granted') return;
    try{
      new Notification(titulo, { body: cuerpo, tag: 'gestor-gastos' });
    }catch(e){
      // algunos navegadores lanzan en file:// o sin service worker; se ignora
      console.warn('Notification:', e);
    }
  }

  function comprobarObjetivo(){
    if(!notificacionesSoportadas() || Notification.permission !== 'granted') return;
    const mes = mesActual();
    if(config.ultimoAviso === mes) return;

    const { ingresos, gastos } = resumenDelMes(mes);
    const tasa = tasaAhorro(ingresos, gastos);
    if(tasa === null) return;

    if(tasa < config.objetivoAhorro){
      notificar(
        'Objetivo de ahorro',
        `Este mes ahorras el ${tasa.toFixed(1)}% (objetivo ${config.objetivoAhorro}%).`
      );
      config.ultimoAviso = mes;
      guardarConfig();
    }
  }

  function claveEstimacion(proyectoId, elementoId){
    return `${proyectoId}::${elementoId}`;
  }

  function estimacionElemento(proyectoId, elementoId){
    const estimacion = config.estimacionesItems[claveEstimacion(proyectoId,elementoId)];
    if(!estimacion || typeof estimacion !== 'object') return null;
    const monto = Number(estimacion.monto);
    return Number.isFinite(monto) && monto > 0
      ? { nombre:String(estimacion.nombre || ''), monto }
      : null;
  }

  function totalEstimadoProyecto(proyecto){
    const prefijo = `${proyecto.id}::`;
    return Object.keys(config.estimacionesItems)
      .filter(clave => clave.startsWith(prefijo))
      .reduce((total,clave) => total + (estimacionElemento(proyecto.id,clave.slice(prefijo.length))?.monto || 0),0);
  }

  function gastosProyecto(proyecto){
    return movimientos.filter(m => m.tipo === 'gasto' &&
      (m.projectId === proyecto.id ||
        (!m.projectId && claveProyecto(m.proyecto) === claveProyecto(proyecto.name)))
    );
  }

  function elementosProyecto(proyecto){
    const elementos = new Map(proyecto.items.map(item => [
      item.id,
      { ...item, archivado:false }
    ]));
    const prefijo = `${proyecto.id}::`;

    Object.entries(config.estimacionesItems).forEach(([clave, estimacion]) => {
      if(!clave.startsWith(prefijo) || !estimacion || typeof estimacion !== 'object') return;
      const id = clave.slice(prefijo.length);
      if(!elementos.has(id) && typeof estimacion.nombre === 'string' && estimacion.nombre){
        elementos.set(id,{id,name:estimacion.nombre,archivado:true});
      }
    });
    movimientos.forEach(m => {
      if(m.projectId !== proyecto.id || !m.projectItemId || elementos.has(m.projectItemId)) return;
      elementos.set(m.projectItemId,{id:m.projectItemId,name:m.descripcion,archivado:true});
    });
    return [...elementos.values()];
  }

  function comprasElemento(proyecto, elemento){
    return movimientos.filter(m => m.tipo === 'gasto' &&
      m.projectId === proyecto.id && m.projectItemId === elemento.id
    );
  }

  function navegarProyecto(proyecto){
    const destino = new URL(location.href);
    destino.searchParams.set('proyecto',proyecto.name);
    destino.searchParams.set('proyectoId',proyecto.id);
    destino.searchParams.set('vista','gastos');
    destino.searchParams.delete('embed');
    location.assign(destino.href);
  }

  function volverAProyectos(){
    const destino = new URL(location.href);
    destino.searchParams.delete('proyecto');
    destino.searchParams.delete('proyectoId');
    destino.searchParams.set('vista','gastos');
    destino.searchParams.delete('embed');
    location.assign(destino.href);
  }

  function idProyectoUnico(nombre, actualId = ''){
    const base = slugProyecto(nombre);
    if(!base) throw new Error('No se pudo generar un ID para el proyecto.');
    let id = base;
    let numero = 2;
    while(proyectos.some(proyecto => proyecto.id === id && proyecto.id !== actualId)){
      const sufijo = `-${numero++}`;
      id = `${base.slice(0,64 - sufijo.length)}${sufijo}`;
    }
    return actualId || id;
  }

  function abrirEditorProyecto(proyecto = null){
    refs.proyectoEstado.textContent = '';
    refs.proyectoEditorId.value = proyecto ? proyecto.id : '';
    refs.proyectoNombre.value = proyecto ? proyecto.name : '';
    refs.proyectoElementos.value = proyecto
      ? proyecto.items.map(item => `- [${item.id}] ${item.name}`).join('\n')
      : '';
    refs.proyectoEditorTitulo.textContent = proyecto ? 'Editar proyecto' : 'Nuevo proyecto';
    refs.dlgProyecto.showModal();
  }

  function guardarProyectoManual(evento){
    evento.preventDefault();
    const idActual = refs.proyectoEditorId.value;
    const nombre = refs.proyectoNombre.value.trim();
    if(!nombre || nombre.length > 80){
      refs.proyectoNombre.setCustomValidity('El nombre es obligatorio y no debe superar 80 caracteres.');
      refs.proyectoNombre.reportValidity();
      return;
    }
    refs.proyectoNombre.setCustomValidity('');
    let id;
    let items;
    try{
      id = idProyectoUnico(nombre,idActual);
      items = refs.proyectoElementos.value.split(/\r?\n/)
        .map((linea,indice) => {
          if(!linea.trim()) return null;
          const match = linea.trim().match(/^(?:[-*+]|\d+[.)])?\s*(?:\[([a-z0-9][a-z0-9_-]{0,63})\]\s*)?(.+?)\s*$/i);
          if(!match) throw new Error(`Línea ${indice + 1}: escribe un elemento por línea, por ejemplo "- Mesa".`);
          const itemName = match[2].trim();
          const itemId = (match[1] || slugProyecto(itemName)).toLowerCase();
          if(!itemName || itemName.length > 120 || !itemId){
            throw new Error(`Línea ${indice + 1}: el nombre del elemento debe tener hasta 120 caracteres.`);
          }
          return { id:itemId,name:itemName };
        })
        .filter(Boolean);
      if(new Set(items.map(item => item.id)).size !== items.length){
        throw new Error('Los IDs de elementos deben ser únicos dentro del proyecto.');
      }
    }catch(error){
      refs.proyectoEstado.textContent = error.message;
      return;
    }
    const anterior = proyectos;
    const editado = { id,name:nombre,items };
    proyectos = [...proyectos.filter(proyecto => proyecto.id !== id),editado];
    if(!almacen.escribir(PROJECTS_KEY,{version:1,projects:proyectos})){
      proyectos = anterior;
      refs.proyectoEstado.textContent = 'No se pudo guardar el proyecto en este dispositivo.';
      return;
    }
    refs.dlgProyecto.close();
    pintar();
  }

  function pintarProyectos(){
    const cont = refs.proyectos;
    if(!cont) return;
    cont.hidden = !!(contexto.proyecto || contexto.proyectoId);
    vaciar(cont);
    if(cont.hidden) return;

    const cabecera = el('div',{class:'gastos__proyectos-cabecera'},
      el('div',{},
        el('h3',{class:'gastos__sub',texto:'Proyectos'}),
        el('p',{class:'gastos__proyectos-ayuda',texto:'Organiza cada proyecto, estima sus elementos y registra las compras reales.'})
      ),
      el('button',{type:'button',class:'primario',texto:'+ Nuevo proyecto',onclick:()=>abrirEditorProyecto()})
    );
    cont.append(cabecera);

    if(!proyectos.length){
      cont.append(el('div',{class:'vacio',texto:'Todavía no tienes proyectos. Crea uno para organizar tus gastos y estimaciones.'}));
      return;
    }

    const tarjetas = el('div',{class:'gastos__proyectos-grid'});
    proyectos.slice().sort((a,b)=>a.name.localeCompare(b.name,'es')).forEach(proyecto => {
      const estimado = totalEstimadoProyecto(proyecto);
      const gastado = gastosProyecto(proyecto).reduce((total,m)=>total + (Number(m.monto)||0),0);
      tarjetas.append(el('article',{class:'gastos__proyecto-card'},
        el('div',{},
          el('h4',{texto:proyecto.name}),
          el('span',{class:'gastos__ayuda-proyecto',texto:`${proyecto.items.length} elementos`})
        ),
        el('div',{class:'gastos__proyecto-totales'},
          el('span',{},el('small',{texto:'Estimado'}),el('strong',{texto:formatoMonto(estimado)})),
          el('span',{},el('small',{texto:'Gastado'}),el('strong',{texto:formatoMonto(gastado)}))
        ),
        el('div',{class:'gastos__proyecto-acciones'},
          el('button',{type:'button',texto:'Editar',onclick:()=>abrirEditorProyecto(proyecto)}),
          el('button',{type:'button',class:'primario',texto:'Abrir proyecto',onclick:()=>navegarProyecto(proyecto)})
        )
      ));
    });
    cont.append(tarjetas);
  }

  function pintarPlanProyecto(){
    const cont = refs.planProyecto;
    const proyecto = proyectoActualData();
    if(!cont || !proyecto){
      if(cont) cont.hidden = true;
      return;
    }
    cont.hidden = false;
    vaciar(cont);
    const elementos = elementosProyecto(proyecto);
    cont.append(
      el('div',{class:'gastos__plan-cabecera'},
        el('div',{},
          el('h3',{class:'gastos__sub',texto:'Plan del proyecto'}),
          el('p',{class:'gastos__proyectos-ayuda',texto:'Las estimaciones no cuentan como gastos. Solo las compras registradas aparecen en los gráficos.'})
        ),
        el('button',{type:'button',texto:'Todos los proyectos',onclick:volverAProyectos})
      ),
      el('div',{class:'gastos__proyectos-estado',role:'status','aria-live':'polite'})
    );
    refs.planEstado = cont.querySelector('.gastos__proyectos-estado');
    if(!elementos.length){
      cont.append(el('div',{class:'vacio',texto:'Este proyecto todavía no tiene elementos.'}));
      return;
    }

    const lista = el('div',{class:'gastos__plan-lista'});
    elementos.forEach(elemento => {
      const clave = claveEstimacion(proyecto.id,elemento.id);
      const estimacion = estimacionElemento(proyecto.id,elemento.id);
      const compras = comprasElemento(proyecto,elemento);
      const totalReal = compras.reduce((total,m)=>total + (Number(m.monto)||0),0);
      const estimacionInput = el('input',{
        type:'number',min:'0',step:'0.01',
        value:estimacion ? estimacion.monto : '',
        placeholder:'Sin estimación',
        'aria-label':`Estimación para ${elemento.name}`
      });
      estimacionInput.addEventListener('change',()=>{
        const valor = estimacionInput.value.trim() ? Number(estimacionInput.value) : 0;
        if(!Number.isFinite(valor) || valor < 0){
          estimacionInput.setCustomValidity('Introduce un importe estimado igual o mayor que cero.');
          estimacionInput.reportValidity();
          return;
        }
        estimacionInput.setCustomValidity('');
        const anterior = config.estimacionesItems[clave];
        if(valor > 0){
          config.estimacionesItems[clave] = { nombre:elemento.name, monto:valor };
        }else{
          delete config.estimacionesItems[clave];
        }
        if(!guardarConfig()){
          if(anterior === undefined) delete config.estimacionesItems[clave];
          else config.estimacionesItems[clave] = anterior;
          estimacionInput.value = anterior && Number(anterior.monto) > 0 ? anterior.monto : '';
          mostrarEstadoProyecto('No se pudo guardar la estimación en este dispositivo.');
          return;
        }
        pintar();
      });
      const resumenReal = compras.length
        ? `${formatoMonto(totalReal)} · ${compras.length} compra${compras.length === 1 ? '' : 's'}`
        : 'Sin compras';
      lista.append(el('article',{class:`gastos__plan-item${elemento.archivado ? ' archivado' : ''}`},
        el('div',{class:'gastos__plan-nombre'},
          el('strong',{texto:elemento.name}),
          elemento.archivado ? el('span',{class:'tag',texto:'Elemento archivado'}) : null
        ),
        el('label',{class:'gastos__plan-estimacion'},
          el('span',{texto:'Estimado (€)'}),
          estimacionInput
        ),
        el('div',{class:'gastos__plan-real'},
          el('small',{texto:'Costo real'}),
          el('strong',{texto:resumenReal})
        ),
        el('button',{
          type:'button',
          texto:compras.length ? 'Añadir compra real' : 'Registrar compra',
          onclick:()=>abrirCompraProyecto(proyecto,elemento)
        })
      ));
    });
    cont.append(lista);
  }

  /* ---------- Render ---------- */
  function pintar(){
    const { lista, stats, selCat, selMes, datalist, datalistProyecto, catResumen, ahorro, presupuestoProyecto } = refs;
    if(!lista) return;

    pintarProyectos();
    pintarPlanProyecto();
    const cats = categoriasDisponibles();
    vaciar(selCat);
    selCat.append(el('option',{value:'todas',texto:'Todas las categorías'}));
    cats.forEach(c => selCat.append(el('option',{value:c,texto:c})));
    selCat.value = cats.includes(filtro.categoria) ? filtro.categoria : 'todas';
    filtro.categoria = selCat.value;

    const meses = mesesDisponibles();
    vaciar(selMes);
    selMes.append(el('option',{value:'todos',texto:'Todos los meses'}));
    meses.forEach(m => selMes.append(el('option',{value:m,texto:etiquetaMes(m)})));
    if(filtro.mes !== 'todos' && !meses.includes(filtro.mes)){
      filtro.mes = meses.includes(mesActual()) ? mesActual() : (meses[0] || 'todos');
    }
    selMes.value = filtro.mes;

    vaciar(datalist);
    cats.forEach(c => datalist.append(el('option',{value:c})));
    vaciar(datalistProyecto);
    [...new Set([
      ...movimientos.map(m => String(m.proyecto || '').trim()),
      ...proyectos.map(proyecto => proyecto.name)
    ].filter(Boolean))]
      .sort((a,b)=>a.localeCompare(b,'es'))
      .forEach(p => datalistProyecto.append(el('option',{value:p})));

    const r = resumen();
    vaciar(stats);
    stats.append(el('span',{texto:`${r.count} movimientos`}));
    stats.append(el('span',{class:'gastos--ingreso', texto:`↑ ${formatoMonto(r.ingresos)}`}));
    stats.append(el('span',{class:'gastos--gasto',   texto:`↓ ${formatoMonto(r.gastos)}`}));
    stats.append(el('span',{
      class: r.balance >= 0 ? 'gastos--positivo' : 'gastos--negativo',
      texto:`Balance: ${formatoMonto(r.balance)}`
    }));

    // tasa de ahorro (período filtrado)
    const tasa = tasaAhorro(r.ingresos, r.gastos);
    if(contexto.proyecto || contexto.proyectoId){
      ahorro.hidden = true;
      pintarPresupuestoProyecto();
    }else{
      ahorro.hidden = false;
      presupuestoProyecto.hidden = true;
      pintarAhorro(tasa, r.ingresos);
    }

    // resumen textual por categoría (se mantiene; el doughnut lo complementa)
    const gc = gastosPorCategoria();
    vaciar(catResumen);
    if(gc.total > 0){
      catResumen.append(el('h3',{class:'gastos__sub', texto:'Gastos por categoría'}));
      const cont = el('div',{class:'gastos__barras'});
      for(const [c, v] of gc.arr){
        const pct = (v / gc.total) * 100;
        cont.append(el('div',{class:'gastos__barra-fila'},
          el('span',{class:'gastos__barra-cat', texto:c}),
          el('div',{class:'gastos__barra-track'},
            el('div',{class:'gastos__barra-fill', style:`width:${pct.toFixed(1)}%`})
          ),
          el('span',{class:'gastos__barra-val', texto:formatoMonto(v)})
        ));
      }
      catResumen.append(cont);
    }

    // lista
    const vis = visibles();
    vaciar(lista);
    if(!vis.length){
      const v = el('div',{class:'vacio'});
      const tieneMovimientosProyecto = movimientos.some(proyectoCoincide);
      const estaEnProyecto = contexto.proyecto || contexto.proyectoId;
      v.append(el('div',{texto: movimientos.length && (tieneMovimientosProyecto || !estaEnProyecto)
        ? '🔍 Nada coincide' : '💸 Todavía no hay movimientos'}));
      const ayuda = estaEnProyecto && !tieneMovimientosProyecto
        ? 'Añade el primer costo real desde la lista de elementos o con "+ Nuevo".'
        : movimientos.length ? 'Cambia los filtros.' : 'Pulsa "+ Nuevo" para empezar.';
      v.append(el('div',{style:'margin-top:6px;font-size:13px',texto:ayuda}));
      lista.append(v);
    } else {
      let mesAgrupado = null;
      for(const m of vis){
        const mes = mesDe(m.fecha);
        if(mes !== mesAgrupado){
          mesAgrupado = mes;
          if(mes) lista.append(el('li',{class:'gastos__mes', texto:etiquetaMes(mes)}));
        }
        lista.append(fila(m));
      }
    }

    renderGraficas();
  }

  function pintarAhorro(tasa, ingresos){
    const cont = refs.ahorro;
    if(!cont) return;
    vaciar(cont);

    const obj = Number(config.objetivoAhorro) || 20;
    const valor = tasa === null ? '—' : `${tasa.toFixed(1)}%`;
    const pctBarra = tasa === null ? 0 : Math.max(0, Math.min(100, tasa));

    let clase = 'gastos__ahorro-card';
    if(tasa !== null){
      if(tasa >= obj) clase += ' ok';
      else if(tasa >= 0) clase += ' aviso';
      else clase += ' mal';
    }

    cont.append(el('div',{class:clase},
      el('div',{class:'gastos__ahorro-cab'},
        el('span',{class:'gastos__ahorro-label', texto:'Tasa de ahorro'}),
        el('span',{class:'gastos__ahorro-valor', texto:valor})
      ),
      el('div',{class:'gastos__ahorro-barra'},
        el('div',{class:'gastos__ahorro-fill', style:`width:${pctBarra}%`})
      ),
      el('div',{class:'gastos__ahorro-pie'},
        el('span',{texto: `Objetivo: ${obj}%`}),
        (() => {
          const btn = el('button',{
            type:'button', class:'gastos__ahorro-btn',
            texto: notificacionesSoportadas() && Notification.permission === 'granted'
              ? '🔔 Notificaciones activas'
              : '🔔 Activar notificaciones',
            onclick: pedirPermisoNotificaciones
          });
          return btn;
        })()
      )
    ));

    // input de objetivo (separado para no perder foco al repintar)
    if(!refs.objetivoInput){
      const inp = el('input',{
        type:'number', min:'0', max:'100', step:'1', value: obj,
        class:'gastos__objetivo-input', title:'Objetivo de ahorro (%)'
      });
      inp.addEventListener('change', () => {
        const v = Math.max(0, Math.min(100, Number(inp.value) || 0));
        config.objetivoAhorro = v;
        inp.value = v;
        guardarConfig();
        pintar();
      });
      refs.objetivoInput = inp;
      cont.append(inp);
    } else {
      refs.objetivoInput.value = obj;
      cont.append(refs.objetivoInput);
    }
  }

  function pintarPresupuestoProyecto(){
    const cont = refs.presupuestoProyecto;
    if(!cont || (!contexto.proyecto && !contexto.proyectoId)) return;
    cont.hidden = false;
    vaciar(cont);

    const proyecto = proyectoActual();
    const origen = proyectoActualData();
    const clave = presupuestoProyectoKey(proyecto);
    const claveAnterior = `proyecto:${proyecto}`;
    if(origen && clave !== claveAnterior){
      const configAnterior = {
        ...config,
        presupuestosProyectos:{...config.presupuestosProyectos},
        referenciasProyectos:{...config.referenciasProyectos}
      };
      let migrado = false;
      if(config.presupuestosProyectos[clave] === undefined && config.presupuestosProyectos[claveAnterior] !== undefined){
        config.presupuestosProyectos[clave] = config.presupuestosProyectos[claveAnterior];
        delete config.presupuestosProyectos[claveAnterior];
        migrado = true;
      }
      if(config.referenciasProyectos[clave] === undefined && config.referenciasProyectos[claveAnterior] !== undefined){
        config.referenciasProyectos[clave] = config.referenciasProyectos[claveAnterior];
        delete config.referenciasProyectos[claveAnterior];
        migrado = true;
      }
      if(migrado && !guardarConfig()){
        config = configAnterior;
        mostrarEstadoProyecto('No se pudieron migrar los datos anteriores del proyecto.');
      }
    }
    const clavePresupuestoActual = config.presupuestosProyectos[clave] === undefined && origen &&
      config.presupuestosProyectos[claveAnterior] !== undefined ? claveAnterior : clave;
    const claveReferenciaActual = config.referenciasProyectos[clave] === undefined && origen &&
      config.referenciasProyectos[claveAnterior] !== undefined ? claveAnterior : clave;
    const referenciaProyecto = urlHttp(config.referenciasProyectos[claveReferenciaActual]);
    const presupuesto = Math.max(0, Number(config.presupuestosProyectos[clavePresupuestoActual]) || 0);
    const gastado = movimientos.reduce((total, m) => {
      if(m.tipo !== 'gasto') return total;
      if(origen && m.projectId
        ? m.projectId !== origen.id
        : claveProyecto(m.proyecto) !== claveProyecto(proyecto)) return total;
      return total + (Number(m.monto) || 0);
    }, 0);
    const estimado = origen ? totalEstimadoProyecto(origen) : 0;
    const restante = presupuesto ? presupuesto - gastado : null;
    const porcentaje = presupuesto ? gastado / presupuesto * 100 : 0;
    const estado = presupuesto && porcentaje >= 100 ? 'mal' : presupuesto && porcentaje >= 80 ? 'aviso' : 'ok';

    const input = el('input',{
      id:'g-presupuesto-proyecto', type:'number', min:'0', step:'0.01',
      value: presupuesto || '', placeholder:'Sin límite',
      'aria-label':`Presupuesto total de ${proyecto}`
    });
    input.addEventListener('change', () => {
      const texto = input.value.trim();
      const valor = texto ? Number(texto) : 0;
      if(!Number.isFinite(valor) || valor < 0){
        input.setCustomValidity('Introduce un presupuesto igual o mayor que cero.');
        input.reportValidity();
        return;
      }
      input.setCustomValidity('');
      const presupuestosAnteriores = { ...config.presupuestosProyectos };
      if(valor > 0) config.presupuestosProyectos[clave] = valor;
      else delete config.presupuestosProyectos[clave];
      delete config.presupuestosProyectos[claveAnterior];
      if(!guardarConfig()){
        config.presupuestosProyectos = presupuestosAnteriores;
        input.value = presupuesto || '';
        mostrarEstadoProyecto('No se pudo guardar el presupuesto en este dispositivo.');
        return;
      }
      pintar();
    });

    const barra = el('div',{class:'gastos__presupuesto-track'},
      el('div',{class:`gastos__presupuesto-fill ${estado}`,style:`width:${Math.min(100,Math.max(0,porcentaje))}%`})
    );
    const estadoGuardado = el('div',{class:'gastos__proyectos-estado',role:'status','aria-live':'polite'});
    refs.presupuestoEstado = estadoGuardado;
    cont.append(
      el('div',{class:`gastos__presupuesto-card ${estado}`},
        el('div',{class:'gastos__presupuesto-cab'},
          el('div',{},
            el('span',{class:'gastos__ahorro-label',texto:'Presupuesto total del proyecto'}),
            el('h3',{texto:proyecto}),
            referenciaProyecto ? el('a',{
              class:'mov__enlace',href:referenciaProyecto,target:'_blank',rel:'noopener noreferrer',
              texto:'↗ Abrir referencia'
            }) : null
          ),
          el('label',{class:'gastos__presupuesto-entrada'},
            el('span',{texto:'Límite (€)'}),
            input
          )
        ),
        barra,
        el('div',{class:'gastos__presupuesto-resumen'},
          el('span',{},el('small',{texto:'Gastado'}),el('strong',{texto:formatoMonto(gastado)})),
          origen ? el('span',{},el('small',{texto:'Estimado'}),el('strong',{texto:formatoMonto(estimado)})) : null,
          el('span',{},el('small',{texto:'Disponible'}),el('strong',{texto:restante === null ? '—' : formatoMonto(restante)})),
          el('span',{class:'gastos__presupuesto-porcentaje',texto:presupuesto ? `${porcentaje.toFixed(1)}% utilizado` : 'Define un límite para controlar el proyecto'})
        ),
        estadoGuardado
      )
    );
  }

  function fila(m){
    const esIngreso = m.tipo === 'ingreso';

    const meta = el('div',{class:'mov__meta'});
    if(m.categoria) meta.append(el('span',{class:'tag',texto:m.categoria}));
    if(m.fecha)     meta.append(el('span',{texto:util.formatoFecha(m.fecha)}));
    if(m.proyecto && !contexto.proyecto) meta.append(el('span',{class:'tag',texto:m.proyecto}));

    const cuerpo = el('div',{class:'mov__cuerpo'},
      el('div',{class:'mov__desc', texto:m.descripcion}),
      meta.children.length ? meta : null
    );
    if(m.notas) cuerpo.append(el('div',{class:'mov__notas', texto:m.notas}));
    const referencia = urlHttp(m.urlReferencia);
    const adjunto = urlHttp(m.urlAdjunto);
    if(referencia || adjunto){
      const enlaces = el('div',{class:'mov__enlaces'});
      if(referencia) enlaces.append(el('a',{
        class:'mov__enlace',href:referencia,target:'_blank',rel:'noopener noreferrer',
        texto:'↗ Referencia'
      }));
      if(adjunto) enlaces.append(el('a',{
        class:'mov__enlace',href:adjunto,target:'_blank',rel:'noopener noreferrer',
        texto:'📎 Archivo'
      }));
      cuerpo.append(enlaces);
    }

    return el('li',{class:'item-mov '+(esIngreso?'es-ingreso':'es-gasto')},
      el('span',{class:'mov__tipo '+(esIngreso?'ingreso':'gasto'), texto: esIngreso?'💰':'💸'}),
      cuerpo,
      el('div',{class:'mov__monto '+(esIngreso?'ingreso':'gasto'),
        texto: (esIngreso?'+':'−') + formatoMonto(Number(m.monto)||0)}),
      el('div',{class:'acciones'},
        el('button',{class:'icono',title:'Editar',texto:'✏️',onclick:()=>abrirEdicion(m.id)}),
        el('button',{class:'icono',title:'Eliminar',texto:'🗑️',onclick:()=>borrar(m.id)})
      )
    );
  }

  function borrar(id){
    const m = movimientos.find(x=>x.id===id); if(!m) return;
    if(!confirm(`¿Eliminar "${m.descripcion}"?`)) return;
    movimientos = movimientos.filter(x=>x.id!==id);
    guardar(); pintar();
  }

  function abrirNuevo(){
    editandoId = null;
    compraPlanificada = null;
    refs.form.reset();
    refs.movimientoEstado.textContent = '';
    refs.tipo.disabled = false;
    refs.urlReferencia.setCustomValidity('');
    refs.urlAdjunto.setCustomValidity('');
    refs.dlgTitulo.textContent = 'Nuevo movimiento';
    refs.monto.placeholder = '0,00';
    refs.tipo.value = 'gasto';
    const proyecto = (contexto.proyecto || contexto.proyectoId) ? proyectoActual() : '';
    refs.proyecto.value = proyecto;
    refs.fecha.value = util.hoyISO();
    refs.urlReferencia.value = proyecto
      ? urlHttp(config.referenciasProyectos[presupuestoProyectoKey(proyecto)])
      : '';
    refs.dlg.showModal();
    setTimeout(()=>refs.monto?.focus(),50);
  }

  function abrirCompraProyecto(proyecto, elemento){
    abrirNuevo();
    compraPlanificada = { projectId:proyecto.id, itemId:elemento.id };
    refs.dlgTitulo.textContent = 'Registrar costo real';
    refs.tipo.disabled = true;
    refs.tipo.value = 'gasto';
    refs.descripcion.value = elemento.name;
    refs.proyecto.value = proyecto.name;
    refs.monto.value = '';
    refs.monto.placeholder = 'Costo real';
  }

  function abrirEdicion(id){
    const m = movimientos.find(x=>x.id===id); if(!m) return;
    editandoId = id;
    compraPlanificada = null;
    refs.movimientoEstado.textContent = '';
    refs.tipo.disabled = false;
    refs.urlReferencia.setCustomValidity('');
    refs.urlAdjunto.setCustomValidity('');
    refs.dlgTitulo.textContent = 'Editar';
    refs.monto.placeholder = '0,00';
    refs.tipo.value = m.tipo || 'gasto';
    refs.monto.value = m.monto || '';
    refs.descripcion.value = m.descripcion || '';
    refs.categoria.value = m.categoria || '';
    refs.proyecto.value = m.proyecto || '';
    refs.fecha.value = m.fecha || '';
    refs.notas.value = m.notas || '';
    refs.urlReferencia.value = m.urlReferencia || '';
    refs.urlAdjunto.value = m.urlAdjunto || '';
    refs.dlg.showModal();
    setTimeout(()=>refs.monto?.focus(),50);
  }

  function montar(contenedor){
    const barra = el('section',{class:'barra--gastos'},
      el('input',{id:'g-buscar',type:'search',placeholder:'Buscar…'}),
      el('select',{id:'g-tipo'},
        el('option',{value:'todos',texto:'Todo'}),
        el('option',{value:'gasto',texto:'Gastos'}),
        el('option',{value:'ingreso',texto:'Ingresos'})
      ),
      el('select',{id:'g-cat'}),
      el('select',{id:'g-mes'}),
      el('select',{id:'g-orden'},
        el('option',{value:'reciente',texto:'Más recientes'}),
        el('option',{value:'antiguo',texto:'Más antiguos'}),
        el('option',{value:'monto',texto:'Por monto'})
      )
    );

    const cab = el('div',{class:'gastos__cabecera'},
      el('h2',{style:'font-size:17px',texto:'Gastos'}),
      el('div',{class:'gastos__cab-acciones'},
        el('button',{type:'button',class:'primario',texto:'+ Nuevo',onclick:abrirNuevo})
      )
    );

    const stats      = el('section',{class:'stats'});
    const proyectosPanel = el('section',{class:'gastos__proyectos'});
    const planProyecto = el('section',{class:'gastos__plan-proyecto',hidden:true});
    const ahorro     = el('section',{class:'gastos__ahorro'});
    const graficas   = el('section',{class:'gastos__graficas'},
      el('div',{class:'gastos__chart-card'},
        el('h3',{class:'gastos__sub', texto:'Evolución mensual'}),
        el('div',{class:'gastos__chart-wrap'}, el('canvas',{id:'g-chart-evol'}))
      ),
      el('div',{class:'gastos__chart-card'},
        el('h3',{class:'gastos__sub', texto:'Gastos por categoría'}),
        el('div',{class:'gastos__chart-wrap'}, el('canvas',{id:'g-chart-cat'}))
      )
    );
    const catResumen = el('section',{class:'gastos__resumen'});
    const lista      = el('ul',{class:'lista'});

    const dlg = el('dialog',{id:'g-dlg'});
    const form = el('form',{class:'form'});
    const dlgTitulo = el('h2',{style:'font-size:17px',texto:'Nuevo movimiento'});
    const tipo = el('select',{},
      el('option',{value:'gasto',texto:'💸 Gasto'}),
      el('option',{value:'ingreso',texto:'💰 Ingreso'})
    );
    const monto = el('input',{type:'number',step:'0.01',min:'0',placeholder:'0,00',required:'true'});
    const descripcion = el('input',{type:'text',maxlength:'120',placeholder:'¿En qué?',required:'true'});
    const categoria = el('input',{list:'g-listaCats',maxlength:'30',placeholder:'Comida…'});
    const datalist = el('datalist',{id:'g-listaCats'});
    const proyecto = el('input',{id:'g-proyecto',list:'g-listaProyectos',maxlength:'80',placeholder:'Remodelación…'});
    const datalistProyecto = el('datalist',{id:'g-listaProyectos'});
    const proyectoCampo = el('div',{class:'campo'},
      el('label',{for:'g-proyecto',texto:'Proyecto'}),
      proyecto,
      datalistProyecto
    );
    proyecto.readOnly = !!(contexto.proyecto || contexto.proyectoId);
    proyectoCampo.hidden = !!(contexto.proyecto || contexto.proyectoId);
    const fecha = el('input',{type:'date'});
    const notas = el('textarea',{maxlength:'1000',placeholder:'Notas opcionales…'});
    const urlReferencia = el('input',{id:'g-url-referencia',type:'text',inputmode:'url',autocomplete:'url',maxlength:'2048',placeholder:'https://...'});
    const urlAdjunto = el('input',{id:'g-url-adjunto',type:'text',inputmode:'url',autocomplete:'url',maxlength:'2048',placeholder:'https://filen.io/...'});
    const movimientoEstado = el('div',{class:'gastos__estado-guardado',role:'status','aria-live':'polite'});
    const presupuestoProyecto = el('section',{class:'gastos__presupuesto-proyecto',hidden:true});
    const dlgProyecto = el('dialog',{id:'g-proyecto-dlg'});
    const formProyecto = el('form',{class:'form'});
    const proyectoEditorTitulo = el('h2',{style:'font-size:17px',texto:'Nuevo proyecto'});
    const proyectoEditorId = el('input',{type:'hidden'});
    const proyectoNombre = el('input',{id:'g-proyecto-nombre',type:'text',maxlength:'80',required:'true',placeholder:'Remodelación del cuarto'});
    const proyectoElementos = el('textarea',{
      id:'g-proyecto-elementos',
      rows:'7',maxlength:'10000',
      placeholder:'Mesa\nVentilador\nPintura'
    });
    const proyectoEstado = el('div',{class:'gastos__estado-guardado',role:'status','aria-live':'polite'});
    formProyecto.append(
      proyectoEditorTitulo,
      proyectoEditorId,
      el('p',{class:'gastos__ayuda-proyecto',texto:'Añade un elemento por línea. Si lo renombras, conserva su ID entre corchetes para mantener su estimación e historial.'}),
      el('div',{class:'campo'},
        el('label',{for:'g-proyecto-nombre',texto:'Nombre del proyecto'}),
        proyectoNombre
      ),
      el('div',{class:'campo'},
        el('label',{for:'g-proyecto-elementos',texto:'Elementos'}),
        proyectoElementos
      ),
      proyectoEstado,
      el('div',{class:'pie'},
        el('button',{type:'button',texto:'Cancelar',onclick:()=>dlgProyecto.close()}),
        el('button',{type:'submit',class:'primario',texto:'Guardar proyecto'})
      )
    );
    dlgProyecto.append(formProyecto);

    form.append(
      dlgTitulo,
      el('div',{class:'fila2'},
        el('div',{class:'campo'}, el('label',{texto:'Tipo'}), tipo),
        el('div',{class:'campo'}, el('label',{texto:'Monto *'}), monto)
      ),
      el('div',{class:'campo'}, el('label',{texto:'Descripción *'}), descripcion),
      el('div',{class:'fila2'},
        el('div',{class:'campo'}, el('label',{texto:'Categoría'}), categoria, datalist),
        el('div',{class:'campo'}, el('label',{texto:'Fecha'}), fecha)
      ),
      el('div',{class:'fila2'},
        proyectoCampo,
          el('div',{class:'campo'}, el('label',{for:'g-url-referencia',texto:'URL de referencia'}), urlReferencia)
      ),
      el('div',{class:'campo'}, el('label',{for:'g-url-adjunto',texto:'URL del archivo o recibo (Filen)'}), urlAdjunto),
      el('div',{class:'campo'}, el('label',{texto:'Notas'}), notas),
      movimientoEstado,
      el('div',{class:'pie'},
        el('button',{type:'button',texto:'Cancelar',onclick:()=>dlg.close()}),
        el('button',{type:'submit',class:'primario',texto:'Guardar'})
      )
    );
    dlg.append(form);

    contenedor.append(
      cab, barra, stats, proyectosPanel, planProyecto,
      presupuestoProyecto, ahorro, graficas, catResumen, lista, dlg, dlgProyecto
    );

    refs = {
      dlg, form, dlgTitulo, tipo, monto, descripcion, categoria, proyecto, fecha, notas,
      movimientoEstado,
      urlReferencia, urlAdjunto, lista, stats, catResumen, ahorro, presupuestoProyecto,
      proyectos:proyectosPanel, planProyecto,
      dlgProyecto, formProyecto, proyectoEditorId, proyectoEditorTitulo,
      proyectoNombre, proyectoElementos, proyectoEstado,
      datalist, datalistProyecto,
      canvasEvol: graficas.querySelector('#g-chart-evol'),
      canvasCat:  graficas.querySelector('#g-chart-cat'),
      selCat: barra.querySelector('#g-cat'),
      selMes: barra.querySelector('#g-mes'),
      objetivoInput: null
    };

    barra.querySelector('#g-buscar').addEventListener('input',(e)=>{
      clearTimeout(tmrBuscar); const v = e.target.value;
      tmrBuscar = setTimeout(()=>{ filtro.texto = v; pintar(); }, 130);
    });
    barra.querySelector('#g-tipo').addEventListener('change',(e)=>{ filtro.tipo = e.target.value; pintar(); });
    barra.querySelector('#g-orden').addEventListener('change',(e)=>{ filtro.orden = e.target.value; pintar(); });
    refs.selCat.addEventListener('change',(e)=>{ filtro.categoria = e.target.value; pintar(); });
    refs.selMes.addEventListener('change',(e)=>{ filtro.mes = e.target.value; pintar(); });

    form.addEventListener('submit',(e)=>{
      e.preventDefault();
      const referencia = urlReferencia.value.trim() ? urlHttp(urlReferencia.value) : '';
      const adjunto = urlAdjunto.value.trim() ? urlHttp(urlAdjunto.value) : '';
      if(urlReferencia.value.trim() && !referencia){
        urlReferencia.setCustomValidity('Usa un enlace HTTP o HTTPS válido.');
        urlReferencia.reportValidity();
        return;
      }
      if(urlAdjunto.value.trim() && !adjunto){
        urlAdjunto.setCustomValidity('Usa un enlace HTTP o HTTPS válido.');
        urlAdjunto.reportValidity();
        return;
      }
      const datos = {
        tipo: tipo.value,
        monto: parseFloat(monto.value),
        descripcion: descripcion.value.trim(),
        categoria: categoria.value.trim(),
        proyecto: (contexto.proyecto || contexto.proyectoId) ? proyectoActual() : proyecto.value.trim(),
        fecha: fecha.value,
        notas: notas.value.trim(),
        urlReferencia: referencia,
        urlAdjunto: adjunto
      };
      if(!datos.descripcion){ descripcion.focus(); return; }
      if(!isFinite(datos.monto) || datos.monto <= 0){ monto.focus(); return; }

      let movimientoEditado = null;
      let movimientoAnterior = null;
      let movimientoNuevo = null;
      if(editandoId){
        const it = movimientos.find(x=>x.id===editandoId);
        if(it){
          movimientoEditado = it;
          movimientoAnterior = { ...it };
          const proyectoAnterior = it.proyecto;
          const vinculoProyecto = { projectId:it.projectId, itemId:it.projectItemId };
          Object.assign(it, datos);
          if(vinculoProyecto.projectId && claveProyecto(proyectoAnterior) !== claveProyecto(datos.proyecto)){
            delete it.projectId;
            delete it.projectItemId;
          }
        }
      } else {
        const proyectoVinculado = compraPlanificada || (
          contexto.proyectoId && proyectoActualData()
            ? { projectId:proyectoActualData().id }
            : null
        );
        movimientoNuevo = {
          id: util.uid(),
          ...datos,
          ...(proyectoVinculado ? {
            projectId:proyectoVinculado.projectId,
            ...(proyectoVinculado.itemId ? {projectItemId:proyectoVinculado.itemId} : {})
          } : {}),
          creada: Date.now()
        };
        movimientos.push(movimientoNuevo);
      }
      if(!guardar()){
        if(movimientoEditado && movimientoAnterior) Object.assign(movimientoEditado,movimientoAnterior);
        if(movimientoNuevo) movimientos = movimientos.filter(m => m.id !== movimientoNuevo.id);
        refs.movimientoEstado.textContent = 'No se pudo guardar el movimiento en este dispositivo. Revisa el almacenamiento y vuelve a intentarlo.';
        return;
      }
      compraPlanificada = null;
      refs.monto.placeholder = '0,00';
      dlg.close(); pintar();
      if(!contexto.proyecto && !contexto.proyectoId) comprobarObjetivo();
    });

    formProyecto.addEventListener('submit',guardarProyectoManual);

    [urlReferencia,urlAdjunto].forEach(input => input.addEventListener('input', () => input.setCustomValidity('')));

    dlg.addEventListener('click',(e)=>{
      const r = dlg.getBoundingClientRect();
      const fuera = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if(fuera) dlg.close();
    });
    dlgProyecto.addEventListener('click',(e)=>{
      const r = dlgProyecto.getBoundingClientRect();
      const fuera = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if(fuera) dlgProyecto.close();
    });

    onKey = (e) => {
      if(dlg.open || dlgProyecto.open) return;
      const tag = (e.target.tagName||'').toLowerCase();
      if(tag==='input'||tag==='textarea'||tag==='select') return;
      if(e.key==='n'||e.key==='N'){ e.preventDefault(); abrirNuevo(); }
      if(e.key==='/'){ e.preventDefault(); barra.querySelector('#g-buscar').focus(); }
    };
    document.addEventListener('keydown', onKey);

    cargar();
    cargarConfig();
    migrarDatosLegacy();
    pintar();
  }

  function desmontar(){
    if(onKey){ document.removeEventListener('keydown', onKey); onKey = null; }
    if(tmrBuscar){ clearTimeout(tmrBuscar); tmrBuscar = null; }
    try{ refs.dlg?.close(); }catch(e){}
    try{ refs.dlgProyecto?.close(); }catch(e){}
    destruirGraficas();
    refs = {};
    editandoId = null;
  }

  Gestor.app.registrar({
    id: ID,
    nombre: 'Gastos',
    icono: '💸',
    montar,
    desmontar
  });
})();