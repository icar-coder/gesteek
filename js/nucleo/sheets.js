Gestor.sheets = (() => {
  const CLAVE = 'gestor.sheets.config';
  const CLAVE_PENDIENTES = 'gestor.sheets.pending';
  const MODULOS = new Set(['tareas', 'gastos', 'gastos_config', 'imagenes']);
  const TIMEOUT = 15000;
  let errorPendientes = null;
  let pendientes = cargarPendientes();
  let enviando = null;
  let temporizadorReintento = null;
  let configuracion = leerConfiguracion();

  function leerConfiguracion(){
    try{
      const valor = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      return valor && typeof valor.url === 'string' && typeof valor.token === 'string' ? valor : null;
    }catch(e){ return null; }
  }

  function cargarPendientes(){
    try{
      const datos = JSON.parse(localStorage.getItem(CLAVE_PENDIENTES) || '[]');
      if(!Array.isArray(datos)) throw new Error('Formato inválido.');
      const mapa = new Map();
      const sinDato = {};
      datos.forEach(modulo => {
        if(!MODULOS.has(modulo)) throw new Error('Registro pendiente inválido.');
        const valor = Gestor.almacen.leer(modulo, sinDato);
        if(valor === sinDato) throw new Error('Falta la copia local de un registro pendiente.');
        const json = JSON.stringify(valor);
        mapa.set(modulo, { json });
      });
      return mapa;
    }catch(error){
      errorPendientes = new Error('No se pudo recuperar una sincronización pendiente. Los datos locales siguen disponibles; vuelve a exportarlos antes de continuar.');
      return new Map();
    }
  }

  function persistirPendientes(){
    const datos = [...pendientes.keys()];
    if(Object.keys(datos).length) localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(datos));
    else localStorage.removeItem(CLAVE_PENDIENTES);
  }

  function validarConfiguracion(valor){
    if(!valor || typeof valor.url !== 'string' || typeof valor.token !== 'string'){
      throw new Error('Completa la URL de Apps Script y el token.');
    }
    let url;
    try{ url = new URL(valor.url.trim()); }
    catch(e){ throw new Error('La URL de Apps Script no es válida.'); }
    if(url.protocol !== 'https:' || url.hostname !== 'script.google.com' ||
       !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)){
      throw new Error('Usa la URL HTTPS publicada de Apps Script que termina en /exec.');
    }
    const token = valor.token.trim();
    if(token.length < 20 || token.length > 200){
      throw new Error('El token debe tener entre 20 y 200 caracteres.');
    }
    return { url: url.toString(), token };
  }

  function notificarEstado(estado){
    window.dispatchEvent(new CustomEvent('gestor:sheets-status', { detail: { estado } }));
  }

  function notificarError(error){
    const mensaje = error && error.message ? error.message : 'Error desconocido al sincronizar con Google Sheets.';
    window.dispatchEvent(new CustomEvent('gestor:sheets-error', { detail: { mensaje } }));
  }

  function jsonp(cfg, accion, parametros = {}){
    return new Promise((resolve, reject) => {
      const callback = `__gestorSheets_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const script = document.createElement('script');
      const url = new URL(cfg.url);
      url.searchParams.set('accion', accion);
      url.searchParams.set('token', cfg.token);
      url.searchParams.set('callback', callback);
      Object.entries(parametros).forEach(([key, value]) => url.searchParams.set(key, String(value)));

      let terminado = false;
      const limpiar = () => {
        if(terminado) return;
        terminado = true;
        clearTimeout(timer);
        script.remove();
        try{ delete window[callback]; }catch(e){ window[callback] = undefined; }
      };
      const timer = setTimeout(() => {
        limpiar();
        reject(new Error('Google Sheets no respondió. Verifica la conexión, la URL y los permisos del despliegue.'));
      }, TIMEOUT);

      window[callback] = datos => {
        limpiar();
        if(!datos || datos.ok !== true){
          reject(new Error(datos && datos.error ? datos.error : 'Apps Script devolvió una respuesta inválida.'));
          return;
        }
        resolve(datos);
      };
      script.onerror = () => {
        limpiar();
        reject(new Error('No se pudo contactar con Apps Script. Comprueba la URL y tu conexión.'));
      };
      script.src = url.toString();
      document.head.appendChild(script);
    });
  }

  function enviarFormulario(cfg, campos){
    return new Promise((resolve, reject) => {
      const nombre = `gestorSheets_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const iframe = document.createElement('iframe');
      iframe.name = nombre;
      iframe.title = 'Sincronización con Google Sheets';
      iframe.hidden = true;
      iframe.srcdoc = '<!doctype html><meta charset="utf-8">';

      const formulario = document.createElement('form');
      formulario.method = 'POST';
      formulario.action = cfg.url;
      formulario.target = nombre;
      formulario.enctype = 'application/x-www-form-urlencoded';
      formulario.hidden = true;
      Object.entries(campos).forEach(([key, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = String(value);
        formulario.appendChild(input);
      });

      let completado = false;
      const limpiar = () => {
        clearTimeout(timer);
        iframe.remove();
        formulario.remove();
      };
      const timer = setTimeout(() => {
        if(completado) return;
        completado = true;
        limpiar();
        reject(new Error('La escritura en Google Sheets tardó demasiado.'));
      }, TIMEOUT);

      iframe.addEventListener('load', () => {
        iframe.addEventListener('load', () => {
          if(completado) return;
          completado = true;
          limpiar();
          resolve();
        }, { once: true });
        try{ formulario.submit(); }
        catch(error){
          completado = true;
          limpiar();
          reject(error);
        }
      }, { once: true });
      document.body.append(iframe, formulario);
    });
  }

  async function guardarRemoto(cfg, modulo, datosJson){
    const requestId = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    await enviarFormulario(cfg, {
      accion: 'guardar',
      token: cfg.token,
      modulo,
      requestId,
      datos: datosJson
    });
    const confirmacion = await jsonp(cfg, 'verificar', { modulo, requestId });
    if(confirmacion.guardado !== true){
      throw new Error(confirmacion.error || `No se confirmó el guardado de "${modulo}" en Google Sheets.`);
    }
  }

  async function vaciarPendientes(){
    if(enviando) return enviando;
    enviando = (async () => {
      while(pendientes.size){
        const [modulo, registro] = pendientes.entries().next().value;
        notificarEstado('sincronizando');
        try{
          await guardarRemoto(configuracion, modulo, registro.json);
          if(pendientes.get(modulo) === registro){
            pendientes.delete(modulo);
            try{ persistirPendientes(); }
            catch(error){
              pendientes.set(modulo, registro);
              throw error;
            }
          }
          notificarEstado('conectado');
        }catch(error){
          notificarError(error);
          programarReintento();
          throw error;
        }
      }
    })().finally(() => { enviando = null; });
    return enviando;
  }

  function programarReintento(){
    if(temporizadorReintento || !configuracion) return;
    temporizadorReintento = setTimeout(() => {
      temporizadorReintento = null;
      vaciarPendientes().catch(() => {});
    }, 15000);
  }

  function guardar(modulo, datos){
    if(!configuracion) return Promise.resolve();
    if(!MODULOS.has(modulo)) return Promise.reject(new Error(`Módulo no permitido para Sheets: ${modulo}`));
    if(errorPendientes) return Promise.reject(errorPendientes);
    let json;
    try{ json = JSON.stringify(datos); }
    catch(error){ return Promise.reject(error); }
    const anterior = pendientes.get(modulo);
    pendientes.set(modulo, { json });
    try{ persistirPendientes(); }
    catch(error){
      if(anterior) pendientes.set(modulo, anterior);
      else pendientes.delete(modulo);
      return Promise.reject(new Error('No se pudo guardar la cola de sincronización en este dispositivo.'));
    }
    return vaciarPendientes();
  }

  async function probar(valor){
    const cfg = validarConfiguracion(valor);
    const respuesta = await jsonp(cfg, 'ping');
    return respuesta.nombre || 'Conexión correcta';
  }

  function guardarConfiguracion(valor){
    const nueva = validarConfiguracion(valor);
    localStorage.setItem(CLAVE, JSON.stringify(nueva));
    if(!configuracion || configuracion.url !== nueva.url || configuracion.token !== nueva.token){
      pendientes.clear();
      clearTimeout(temporizadorReintento);
      temporizadorReintento = null;
      persistirPendientes();
    }
    configuracion = nueva;
    notificarEstado('sincronizando');
  }

  function desconectar(){
    configuracion = null;
    pendientes.clear();
    errorPendientes = null;
    clearTimeout(temporizadorReintento);
    temporizadorReintento = null;
    try{
      localStorage.removeItem(CLAVE);
      persistirPendientes();
    }catch(e){ notificarError(e); }
    notificarEstado('local');
  }

  function sincronizarPendientes(){
    if(errorPendientes) return Promise.reject(errorPendientes);
    if(!configuracion) return Promise.resolve();
    return vaciarPendientes();
  }

  async function leerTodo(){
    if(!configuracion) throw new Error('Google Sheets no está configurado.');
    await sincronizarPendientes();
    const respuesta = await jsonp(configuracion, 'leer');
    if(!respuesta.datos || typeof respuesta.datos !== 'object' || Array.isArray(respuesta.datos)){
      throw new Error('Apps Script devolvió datos con un formato inválido.');
    }
    return respuesta.datos;
  }

  window.addEventListener('online', () => {
    if(configuracion && pendientes.size) vaciarPendientes().catch(() => {});
  });

  return {
    configurado: () => !!configuracion,
    configuracion: () => configuracion ? { ...configuracion } : null,
    probar,
    guardarConfiguracion,
    desconectar,
    guardar,
    sincronizarPendientes,
    leerTodo,
    notificarEstado,
    notificarError
  };
})();
