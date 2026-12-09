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
  function idsRemotos(){ return [...listaModulos().map(m => m.id), 'gastos_config', 'proyectos']; }
  function modulosDatos(){ return [...listaModulos(), {id:'gastos_config'}, {id:'proyectos'}]; }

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

  function estadoSupabase(estado){
    const etiqueta = $('#syncEstado');
    const nombres = {
      local: 'Solo dispositivo',
      sesion: 'Inicia sesión',
      conectado: 'Supabase conectado',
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

    window.addEventListener('gestor:supabase-status', e => {
      estadoSupabase(e.detail.estado);
      if(e.detail.estado === 'conectado' && $('#aviso').dataset.tipo === 'supabase-error'){
        $('#aviso').hidden = true;
      }
    });
    window.addEventListener('gestor:supabase-error', e => {
      estadoSupabase('error');
      mostrarAviso(`⚠️ Supabase: ${e.detail.mensaje} Los cambios locales se conservan.`, 'supabase-error');
    });
    window.addEventListener('online', async () => {
      if(!Gestor.supabase.configurado() || !Gestor.supabase.sesion()) return;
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
    $('#btnExportar').addEventListener('click', () => almacen.exportarTodo(modulosDatos()));
    $('#btnImportar').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if(!f) return;
      almacen.importarTodo(f, modulosDatos(), async (err) => {
        e.target.value = '';
        if(err){ alert('❌ ' + err.message); return; }
        if(Gestor.supabase.configurado() && Gestor.supabase.sesion()){
          try{ await Gestor.supabase.sincronizarPendientes(); }
          catch(error){
            alert(`⚠️ Se importó en este dispositivo, pero no se sincronizó con Supabase: ${error.message}`);
            return;
          }
        }
        alert('✅ Importado. Recargando…');
        location.reload();
      });
    });

    const dlgSupabase = $('#dlgSupabase');
    const urlSupabase = $('#supabaseUrl');
    const anonKey = $('#supabaseAnonKey');
    const emailSupabase = $('#supabaseEmail');
    const passwordSupabase = $('#supabasePassword');
    const estadoDialogo = $('#supabaseDialogStatus');
    const btnProbar = $('#btnSupabaseProbar');
    const btnRegistrar = $('#btnSupabaseRegistrar');
    const btnIniciar = $('#btnSupabaseIniciar');
    const btnCerrarSesion = $('#btnSupabaseCerrarSesion');
    const btnDesconectar = $('#btnSupabaseDesconectar');

    function actualizarDialogoSupabase(){
      const cfg = Gestor.supabase.configuracion();
      const sesion = Gestor.supabase.sesion();
      if(cfg){
        urlSupabase.value = cfg.url;
        anonKey.value = cfg.anonKey;
      }
      if(sesion && sesion.user.email) emailSupabase.value = sesion.user.email;
      btnCerrarSesion.hidden = !sesion;
      btnDesconectar.hidden = !cfg;
      btnRegistrar.disabled = !!sesion;
      btnIniciar.disabled = !!sesion;
      passwordSupabase.value = '';
      estadoDialogo.textContent = sesion
        ? `Sesión activa: ${sesion.user.email || 'usuario Supabase'}`
        : cfg ? 'Configuración guardada. Inicia sesión para sincronizar.' : '';
    }

    $('#btnSupabase').addEventListener('click', () => {
      actualizarDialogoSupabase();
      dlgSupabase.showModal();
    });
    btnProbar.addEventListener('click', async () => {
      estadoDialogo.textContent = 'Comprobando proyecto Supabase…';
      try{
        const resultado = await Gestor.supabase.probar({ url:urlSupabase.value, anonKey:anonKey.value });
        estadoDialogo.textContent = `${resultado}. Ahora inicia sesión o crea tu cuenta.`;
      }catch(error){
        estadoDialogo.textContent = error.message;
      }
    });
    async function autenticarSupabase(accion){
      if(!emailSupabase.checkValidity()){
        emailSupabase.reportValidity();
        return;
      }
      if(accion === 'registro' && passwordSupabase.value.length < 8){
        passwordSupabase.setCustomValidity('La contraseña debe tener al menos 8 caracteres.');
        passwordSupabase.reportValidity();
        return;
      }
      btnRegistrar.disabled = true;
      btnIniciar.disabled = true;
      estadoDialogo.textContent = accion === 'registro' ? 'Creando cuenta…' : 'Iniciando sesión…';
      try{
        const config = { url:urlSupabase.value, anonKey:anonKey.value };
        await Gestor.supabase.probar(config);
        await Gestor.supabase.configurar(config);
        const resultado = accion === 'registro'
          ? await Gestor.supabase.registrar(emailSupabase.value,passwordSupabase.value)
          : await Gestor.supabase.iniciarSesion(emailSupabase.value,passwordSupabase.value);
        passwordSupabase.value = '';
        if(!resultado.session){
          estadoDialogo.textContent = 'Cuenta creada. Confirma tu correo y luego inicia sesión aquí.';
          return;
        }
        const correcto = await almacen.sincronizarRemoto(idsRemotos());
        if(!correcto) throw new Error('La sesión inició, pero no se sincronizaron los datos. Revisa la configuración y las políticas RLS.');
        estadoDialogo.textContent = 'Conectado. Tus datos ya están sincronizados.';
        dlgSupabase.close();
        if(activo) ir(activo);
        $('#aviso').hidden = true;
      }catch(error){
        estadoDialogo.textContent = error.message;
      }finally{
        const haySesion = !!Gestor.supabase.sesion();
        btnRegistrar.disabled = haySesion;
        btnIniciar.disabled = haySesion;
      }
    }
    btnRegistrar.addEventListener('click',() => autenticarSupabase('registro'));
    btnIniciar.addEventListener('click',() => autenticarSupabase('inicio'));
    btnCerrarSesion.addEventListener('click',async () => {
      btnCerrarSesion.disabled = true;
      try{
        await Gestor.supabase.cerrarSesion();
        actualizarDialogoSupabase();
        mostrarAviso('Sesión cerrada. Los datos locales siguen disponibles en este dispositivo.');
      }catch(error){
        estadoDialogo.textContent = error.message;
      }finally{
        btnCerrarSesion.disabled = false;
      }
    });
    [emailSupabase,passwordSupabase].forEach(input =>
      input.addEventListener('input',() => input.setCustomValidity(''))
    );
    btnDesconectar.addEventListener('click', async () => {
      btnDesconectar.disabled = true;
      try{
        await Gestor.supabase.desconectar();
        dlgSupabase.close();
        mostrarAviso('Supabase desconectado. Los datos guardados en este dispositivo se mantienen.');
      }catch(error){
        estadoDialogo.textContent = error.message;
      }finally{
        btnDesconectar.disabled = false;
      }
    });
    dlgSupabase.addEventListener('click', e => {
      if(e.target === dlgSupabase) dlgSupabase.close();
    });

    // tabs y arranque
    pintarTabs();
    const recordado = (() => { try{ return localStorage.getItem('gestor.pestana'); }catch(e){ return null; } })();
    const solicitada = contexto.embed ? 'gastos' : contexto.vista;
    const inicial = modulos.has(solicitada) ? solicitada :
      ((recordado && modulos.has(recordado)) ? recordado : listaModulos()[0]?.id);
    try{
      await Gestor.supabase.inicializar();
      if(Gestor.supabase.configurado() && Gestor.supabase.sesion()){
        estadoSupabase('sincronizando');
        mostrarAviso('☁️ Sincronizando datos con Supabase…');
        await almacen.sincronizarRemoto(idsRemotos());
        if($('#syncEstado').dataset.estado !== 'error') $('#aviso').hidden = true;
      }else if(Gestor.supabase.configurado()){
        mostrarAviso('☁️ Inicia sesión en Supabase para sincronizar. Tus datos locales siguen disponibles.');
      }
    }catch(error){
      Gestor.supabase.notificarError(error);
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