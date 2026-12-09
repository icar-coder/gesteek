Gestor.supabase = (() => {
  const CONFIG_KEY = 'gestor.supabase.config';
  const PENDING_KEY = 'gestor.supabase.pending';
  const LAST_USER_KEY = 'gestor.supabase.last-user';
  const TABLE = 'gestor_data';
  const MODULOS = new Set(['tareas', 'gastos', 'gastos_config', 'imagenes', 'proyectos']);
  let configuracion = leerConfiguracion();
  let cliente = null;
  let sesion = null;
  let ultimoUsuarioId = leerUltimoUsuarioId();
  let errorPendientes = null;
  let pendientes = leerPendientes();
  let enviando = null;
  let cargaSdk = null;

  function leerConfiguracion(){
    try{
      const datos = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
      return datos && typeof datos.url === 'string' && typeof datos.anonKey === 'string' ? datos : null;
    }catch(error){ return null; }
  }

  function cargarCliente(){
    if(!configuracion) return null;
    if(!window.supabase || typeof window.supabase.createClient !== 'function'){
      throw new Error('No se pudo cargar el cliente de Supabase. Comprueba tu conexión e inténtalo otra vez.');
    }
    if(!cliente){
      cliente = window.supabase.createClient(configuracion.url, configuracion.anonKey, {
        auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:false }
      });
      cliente.auth.onAuthStateChange((_event, nuevaSesion) => {
        actualizarSesion(nuevaSesion);
        notificarEstado(nuevaSesion ? 'conectado' : configuracion ? 'sesion' : 'local');
      });
    }
    return cliente;
  }

  function leerUltimoUsuarioId(){
    try{
      const id = localStorage.getItem(LAST_USER_KEY);
      return id && id.length <= 128 ? id : null;
    }catch(error){
      console.warn('Could not restore the last Supabase account for pending changes:',error);
      return null;
    }
  }

  function actualizarSesion(nuevaSesion){
    sesion = nuevaSesion;
    const userId = nuevaSesion && nuevaSesion.user && nuevaSesion.user.id;
    if(!userId) return;
    ultimoUsuarioId = userId;
    try{ localStorage.setItem(LAST_USER_KEY,userId); }
    catch(error){ console.error('Could not remember the last Supabase account for pending changes:',error); }
  }

  function cargarSDK(){
    if(window.supabase && typeof window.supabase.createClient === 'function'){
      return Promise.resolve();
    }
    if(!cargaSdk){
      cargaSdk = new Promise((resolve,reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
        script.async = true;
        script.onload = () => {
          if(window.supabase && typeof window.supabase.createClient === 'function') resolve();
          else reject(new Error('El CDN no entregó el cliente de Supabase esperado.'));
        };
        script.onerror = () => reject(new Error('No se pudo cargar el cliente de Supabase. Comprueba tu conexión e inténtalo otra vez.'));
        document.head.appendChild(script);
      }).catch(error => {
        cargaSdk = null;
        throw error;
      });
    }
    return cargaSdk;
  }

  function leerPendientes(){
    try{
      const datos = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
      if(!Array.isArray(datos)) throw new Error('Invalid pending data.');
      const resultado = new Map();
      datos.forEach(registro => {
        if(!registro || !MODULOS.has(registro.module) ||
          typeof registro.json !== 'string' ||
          (registro.userId !== null && typeof registro.userId !== 'string')){
          throw new Error('Invalid pending record.');
        }
        JSON.parse(registro.json);
        resultado.set(registro.module,registro);
      });
      return resultado;
    }catch(error){
      console.error('Supabase pending sync could not be restored:',error);
      errorPendientes = new Error('No se pudo recuperar una sincronización pendiente. Exporta tus datos locales antes de volver a configurar Supabase.');
      return new Map();
    }
  }

  function persistirPendientes(){
    const registros = [...pendientes.values()];
    if(registros.length) localStorage.setItem(PENDING_KEY,JSON.stringify(registros));
    else localStorage.removeItem(PENDING_KEY);
  }

  function validarConfiguracion(valor){
    if(!valor || typeof valor.url !== 'string' || typeof valor.anonKey !== 'string'){
      throw new Error('Completa la URL del proyecto Supabase y la clave publicable.');
    }
    let url;
    try{ url = new URL(valor.url.trim()); }
    catch(error){ throw new Error('La URL de Supabase no es válida.'); }
    const anonKey = valor.anonKey.trim();
    if(url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      anonKey.length < 20 || anonKey.length > 2000){
      throw new Error('Usa una URL HTTPS y una clave publicable válida de Supabase.');
    }
    if(anonKey.startsWith('sb_secret_')){
      throw new Error('No uses una clave secreta en la PWA. Pega la clave publicable (anon o sb_publishable_).');
    }
    try{
      const payload = anonKey.split('.')[1];
      if(payload){
        const claims = JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
        if(claims.role === 'service_role') throw new Error('No uses una clave service_role en la PWA.');
      }
    }catch(error){
      if(error.message && error.message.includes('service_role')) throw error;
    }
    return { url:url.toString().replace(/\/+$/,''), anonKey };
  }

  function notificarEstado(estado){
    window.dispatchEvent(new CustomEvent('gestor:supabase-status',{detail:{estado}}));
  }

  function notificarError(error){
    const mensaje = error && error.message ? error.message : 'Error desconocido al sincronizar con Supabase.';
    window.dispatchEvent(new CustomEvent('gestor:supabase-error',{detail:{mensaje}}));
  }

  async function probar(valor){
    const cfg = validarConfiguracion(valor);
    const respuesta = await fetch(`${cfg.url}/auth/v1/settings`,{
      headers:{apikey:cfg.anonKey},
      signal:AbortSignal.timeout(15000)
    });
    if(!respuesta.ok){
      throw new Error(`Supabase respondió HTTP ${respuesta.status}. Revisa la URL y la clave publicable.`);
    }
    return 'Proyecto Supabase disponible';
  }

  async function inicializar(){
    try{
      localStorage.removeItem('gestor.sheets.config');
      localStorage.removeItem('gestor.sheets.pending');
    }catch(error){ console.warn('No se pudo limpiar la configuración anterior de Sheets:',error); }
    if(!configuracion){
      notificarEstado('local');
      return null;
    }
    await cargarSDK();
    const instancia = cargarCliente();
    const { data, error } = await instancia.auth.getSession();
    if(error) throw error;
    actualizarSesion(data.session);
    notificarEstado(sesion ? 'conectado' : 'sesion');
    return sesion;
  }

  async function configurar(valor){
    const nueva = validarConfiguracion(valor);
    await cargarSDK();
    const cambioConfiguracion = !configuracion || configuracion.url !== nueva.url ||
      configuracion.anonKey !== nueva.anonKey;
    if(cambioConfiguracion){
      if(cliente) await cliente.auth.signOut();
      cliente = null;
      actualizarSesion(null);
    }
    localStorage.setItem(CONFIG_KEY,JSON.stringify(nueva));
    configuracion = nueva;
    cargarCliente();
    notificarEstado(sesion ? 'conectado' : 'sesion');
  }

  async function registrar(email,password){
    await cargarSDK();
    const instancia = cargarCliente();
    const resultado = await instancia.auth.signUp({email:String(email || '').trim(),password});
    if(resultado.error) throw resultado.error;
    actualizarSesion(resultado.data.session);
    notificarEstado(sesion ? 'conectado' : 'sesion');
    return resultado.data;
  }

  async function iniciarSesion(email,password){
    await cargarSDK();
    const instancia = cargarCliente();
    const resultado = await instancia.auth.signInWithPassword({email:String(email || '').trim(),password});
    if(resultado.error) throw resultado.error;
    actualizarSesion(resultado.data.session);
    notificarEstado('conectado');
    return resultado.data;
  }

  async function cerrarSesion(){
    if(cliente){
      const { error } = await cliente.auth.signOut();
      if(error) throw error;
    }
    actualizarSesion(null);
    notificarEstado(configuracion ? 'sesion' : 'local');
  }

  async function usuarioActual(){
    if(!configuracion) return null;
    await cargarSDK();
    const instancia = cargarCliente();
    const { data, error } = await instancia.auth.getSession();
    if(error) throw error;
    actualizarSesion(data.session);
    return sesion && sesion.user ? sesion.user : null;
  }

  async function guardarRemoto(userId,module,json){
    const data = JSON.parse(json);
    const { error } = await cargarCliente().from(TABLE).upsert(
      { user_id:userId,module,data,updated_at:new Date().toISOString() },
      { onConflict:'user_id,module' }
    );
    if(error) throw error;
  }

  async function vaciarPendientes(userId){
    if(errorPendientes) throw errorPendientes;
    if(enviando) return enviando;
    enviando = (async () => {
      while(pendientes.size){
        const [module,registro] = pendientes.entries().next().value;
        if(registro.userId !== userId){
          throw new Error(`Hay cambios locales de "${module}" asociados a otra sesión. Inicia sesión con esa cuenta antes de sincronizar.`);
        }
        notificarEstado('sincronizando');
        await guardarRemoto(userId,module,registro.json);
        if(pendientes.get(module) === registro){
          pendientes.delete(module);
          try{ persistirPendientes(); }
          catch(error){
            pendientes.set(module,registro);
            throw new Error('El cambio se sincronizó, pero no se pudo actualizar la cola local de Supabase.');
          }
        }
      }
    })().finally(() => { enviando = null; });
    return enviando;
  }

  function guardar(module,datos){
    if(!configuracion || !MODULOS.has(module)) return Promise.resolve();
    if(errorPendientes) return Promise.reject(errorPendientes);
    const userId = sesion && sesion.user ? sesion.user.id : ultimoUsuarioId;
    if(!userId) return Promise.resolve();
    let json;
    try{ json = JSON.stringify(datos); }
    catch(error){ return Promise.reject(error); }
    const registro = { module,json,userId };
    const anterior = pendientes.get(module);
    pendientes.set(module,registro);
    try{ persistirPendientes(); }
    catch(error){
      if(anterior) pendientes.set(module,anterior);
      else pendientes.delete(module);
      return Promise.reject(new Error('No se pudo guardar la cola de sincronización de Supabase.'));
    }
    if(!sesion) return Promise.resolve();
    return vaciarPendientes(userId).catch(error => {
      notificarError(error);
      programarReintento();
      throw error;
    });
  }

  let temporizadorReintento = null;
  function programarReintento(){
    if(temporizadorReintento || !configuracion || !sesion) return;
    temporizadorReintento = setTimeout(() => {
      temporizadorReintento = null;
      sincronizarPendientes().catch(() => {});
    },15000);
  }

  async function sincronizarPendientes(){
    if(errorPendientes) throw errorPendientes;
    const user = await usuarioActual();
    if(!user) return;
    await vaciarPendientes(user.id);
  }

  async function sincronizarRemoto(modulos){
    if(!configuracion) return false;
    try{
      const user = await usuarioActual();
      if(!user) throw new Error('Inicia sesión con Supabase para sincronizar los datos.');
      await vaciarPendientes(user.id);
      const { data:remotos,error } = await cargarCliente().from(TABLE)
        .select('module,data')
        .eq('user_id',user.id)
        .in('module',modulos);
      if(error) throw error;
      const porModulo = new Map((remotos || []).map(registro => [registro.module,registro.data]));
      for(const module of modulos){
        if(porModulo.has(module)){
          if(!escribirLocal(module,porModulo.get(module))){
            throw new Error(`No se pudo guardar localmente "${module}".`);
          }
          continue;
        }
        const local = Gestor.almacen.leer(module,null);
        if(local !== null) await guardarRemoto(user.id,module,JSON.stringify(local));
      }
      notificarEstado('conectado');
      return true;
    }catch(error){
      notificarError(error);
      return false;
    }
  }

  function escribirLocal(module,datos){
    return Gestor.almacen.escribirLocal(module,datos);
  }

  async function desconectar(){
    const instancia = cliente;
    if(instancia){
      const { error } = await instancia.auth.signOut();
      if(error) throw error;
    }
    try{ localStorage.removeItem(CONFIG_KEY); }
    catch(error){ throw new Error('No se pudo quitar la configuración de Supabase del navegador.'); }
    cliente = null;
    actualizarSesion(null);
    configuracion = null;
    notificarEstado('local');
  }

  window.addEventListener('online',() => {
    if(configuracion && sesion && pendientes.size){
      sincronizarPendientes().catch(error => {
        notificarError(error);
        programarReintento();
      });
    }
  });

  return {
    configurado:() => !!configuracion,
    configuracion:() => configuracion ? { ...configuracion } : null,
    sesion:() => sesion,
    inicializar,
    probar,
    configurar,
    registrar,
    iniciarSesion,
    cerrarSesion,
    desconectar,
    guardar,
    sincronizarPendientes,
    sincronizarRemoto,
    notificarEstado,
    notificarError
  };
})();
