Gestor.app = (() => {
  const modulos = new Map();
  let activo = null;

  const { $, el, vaciar } = Gestor.dom;
  const almacen = Gestor.almacen;
  const parametrosUrl = new URLSearchParams(location.search);
  const contexto = {
    proyecto: (parametrosUrl.get('proyecto') || '').trim(),
    proyectoId: (parametrosUrl.get('proyectoId') || '').trim(),
    embed: parametrosUrl.get('embed') === '1',
    vista: parametrosUrl.get('vista') || ''
  };

  /** Registra un módulo. Estructura esperada:
   *  { id, nombre, icono, montar(contenedor), desmontar?() }
   */
  function registrar(modulo){
    if(!modulo || !modulo.id) throw new Error('Módulo sin id');
    modulos.set(modulo.id, modulo);
  }

  function listaModulos(){ return [...modulos.values()]; }
  function idsRemotos(){ return [...listaModulos().map(m => m.id), 'gastos_config', 'affine_projects']; }

  function ir(id){
    if(!modulos.has(id)) return;
    if(activo && modulos.get(activo).desmontar) {
      try{ modulos.get(activo).desmontar(); }catch(e){}
    }
    activo = id;

    // tabs
    document.querySelectorAll('#tabs button').forEach(b => {
      b.classList.toggle('activo', b.dataset.modulo === id);
    });

    // vista
    const vista = $('#vista');
    vaciar(vista);
    modulos.get(id).montar(vista);

    // recordar última pestaña
    try{ localStorage.setItem('gestor.pestana', id); }catch(e){}
  }

  function pintarTabs(){
    const tabs = $('#tabs');
    vaciar(tabs);
    for(const m of modulos.values()){
      tabs.append(el('button', {
        dataset: { modulo: m.id },
        texto: `${m.icono || ''} ${m.nombre}`.trim(),
        onclick: () => ir(m.id)
      }));
    }
  }

  // --- tema ---
  function aplicarTema(t){
    document.documentElement.dataset.tema = t;
    $('#btnTema').textContent = t === 'oscuro' ? '☀️' : '🌙';
    document.querySelector('meta[name="theme-color"]').content = t === 'oscuro' ? '#0b1018' : '#f0f3f8';
    almacen.guardarTema(t);
  }
  function alternarTema(){
    aplicarTema(document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro');
  }

  function estadoSheets(estado){
    const etiqueta = $('#syncEstado');
    const nombres = {
      local: 'Solo dispositivo',
      conectado: 'Sheets conectado',
      sincronizando: 'Sincronizando…',
      error: 'Error de sincronización'
    };
    etiqueta.textContent = nombres[estado] || nombres.local;
    etiqueta.dataset.estado = estado;
  }

  function mostrarAviso(mensaje, tipo = ''){
    const aviso = $('#aviso');
    aviso.textContent = mensaje;
    aviso.dataset.tipo = tipo;
    aviso.hidden = false;
  }

  async function arrancar(){
    // tema
    const tema = almacen.leerTema() || 'oscuro';
    aplicarTema(tema);
    $('#btnTema').addEventListener('click', alternarTema);
    document.body.classList.toggle('modo-embed', contexto.embed);
    if(contexto.proyecto){
      const tituloProyecto = $('#proyectoActivo');
      tituloProyecto.textContent = `Proyecto · ${contexto.proyecto}`;
      tituloProyecto.hidden = false;
    }

    window.addEventListener('gestor:sheets-status', e => {
      estadoSheets(e.detail.estado);
      if(e.detail.estado === 'conectado' && $('#aviso').dataset.tipo === 'sheets-error'){
        $('#aviso').hidden = true;
      }
    });
    window.addEventListener('gestor:sheets-error', e => {
      estadoSheets('error');
      mostrarAviso(`⚠️ Google Sheets: ${e.detail.mensaje} Los cambios locales se conservan.`, 'sheets-error');
    });
    window.addEventListener('online', async () => {
      if(!Gestor.sheets.configurado()) return;
      const correcto = await almacen.sincronizarRemoto(idsRemotos());
      if(correcto && activo) ir(activo);
    });

    // aviso si no hay localStorage
    if(!almacen.soportado){
      const aviso = $('#aviso');
      aviso.hidden = false;
      aviso.innerHTML = '⚠️ Este navegador no permite guardar datos automáticamente al abrir con <code>file://</code>. ' +
        'Usa <b>⬇️ Exportar</b> antes de cerrar (o ábrelo en Firefox).';
    }

    // export/import
    $('#btnExportar').addEventListener('click', () => almacen.exportarTodo(listaModulos()));
    $('#btnImportar').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if(!f) return;
      almacen.importarTodo(f, listaModulos(), async (err) => {
        e.target.value = '';
        if(err){ alert('❌ ' + err.message); return; }
        if(Gestor.sheets.configurado()){
          try{ await Gestor.sheets.sincronizarPendientes(); }
          catch(error){
            alert(`⚠️ Se importó en este dispositivo, pero no se sincronizó con Sheets: ${error.message}`);
            return;
          }
        }
        alert('✅ Importado. Recargando…');
        location.reload();
      });
    });

    const dlgSheets = $('#dlgSheets');
    const urlSheets = $('#sheetsUrl');
    const tokenSheets = $('#sheetsToken');
    const estadoDialogo = $('#sheetsDialogStatus');
    const btnProbar = $('#btnSheetsProbar');
    const btnConectar = $('#btnSheetsGuardar');
    const btnDesconectar = $('#btnSheetsDesconectar');

    $('#btnSheets').addEventListener('click', () => {
      const cfg = Gestor.sheets.configuracion();
      urlSheets.value = cfg ? cfg.url : '';
      tokenSheets.value = cfg ? cfg.token : '';
      estadoDialogo.textContent = '';
      btnDesconectar.hidden = !cfg;
      dlgSheets.showModal();
    });
    btnProbar.addEventListener('click', async () => {
      estadoDialogo.textContent = 'Probando conexión…';
      try{
        const resultado = await Gestor.sheets.probar({ url: urlSheets.value, token: tokenSheets.value });
        estadoDialogo.textContent = `Conexión correcta${resultado ? `: ${resultado}` : ''}.`;
      }catch(error){
        estadoDialogo.textContent = error.message;
      }
    });
    btnConectar.addEventListener('click', async () => {
      btnConectar.disabled = true;
      estadoDialogo.textContent = 'Conectando y sincronizando datos…';
      try{
        const config = { url: urlSheets.value, token: tokenSheets.value };
        await Gestor.sheets.probar(config);
        Gestor.sheets.guardarConfiguracion(config);
        const correcto = await almacen.sincronizarRemoto(idsRemotos());
        if(!correcto) throw new Error('No se completó la sincronización. Revisa la conexión e inténtalo otra vez.');
        estadoDialogo.textContent = 'Conectado. Tus datos ya están sincronizados.';
        dlgSheets.close();
        if(activo) ir(activo);
        $('#aviso').hidden = true;
      }catch(error){
        estadoDialogo.textContent = error.message;
      }finally{
        btnConectar.disabled = false;
      }
    });
    btnDesconectar.addEventListener('click', () => {
      Gestor.sheets.desconectar();
      dlgSheets.close();
      mostrarAviso('Google Sheets desconectado. Los datos guardados en este dispositivo se mantienen.');
    });
    dlgSheets.addEventListener('click', e => {
      if(e.target === dlgSheets) dlgSheets.close();
    });

    // tabs y arranque
    pintarTabs();
    const recordado = (() => { try{ return localStorage.getItem('gestor.pestana'); }catch(e){ return null; } })();
    const solicitada = contexto.embed ? 'gastos' : contexto.vista;
    const inicial = modulos.has(solicitada) ? solicitada :
      ((recordado && modulos.has(recordado)) ? recordado : listaModulos()[0]?.id);
    if(Gestor.sheets.configurado()){
      estadoSheets('sincronizando');
      mostrarAviso('☁️ Sincronizando datos con Google Sheets…');
      await almacen.sincronizarRemoto(idsRemotos());
      if($('#syncEstado').dataset.estado !== 'error') $('#aviso').hidden = true;
    }
    if(inicial) ir(inicial);
  }

  return {
    registrar,
    ir,
    arrancar,
    listaModulos,
    get contexto(){ return { ...contexto }; },
    get activo(){ return activo; }
  };
})();