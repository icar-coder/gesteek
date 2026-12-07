# Integrar gastos con AFFiNE y Filen

## Vista de presupuesto por proyecto

En AFFiNE, crea un bloque de inserción (Embed) con una URL de tu PWA como:

```text
https://tu-dominio.example/?proyecto=Remodelaci%C3%B3n&vista=gastos&embed=1
```

`proyecto` filtra los movimientos por nombre de proyecto, `vista=gastos` abre el módulo de gastos y `embed=1` oculta la navegación y los controles generales. El campo Proyecto se fija al proyecto indicado al crear un movimiento. Puedes quitar `embed=1` si prefieres abrir la vista en la PWA completa.

El presupuesto es un límite total acumulado: compara el importe de todos los gastos etiquetados con ese proyecto, sin depender del filtro mensual. Los movimientos antiguos sin proyecto no aparecerán en la vista filtrada; edítalos desde la vista general para asignarles un proyecto.

## Enlaces de referencia y adjuntos

Al crear o editar un gasto, puedes guardar:

- **URL de la nota AFFiNE**, para volver desde el registro a la nota o tarea.
- **URL del archivo o recibo**, por ejemplo un enlace compartido de Filen.

Solo se aceptan enlaces HTTP o HTTPS. La PWA guarda el enlace, no descarga ni sube el archivo. Configura los permisos del enlace compartido de Filen según la sensibilidad del documento.

## Publicación y privacidad

- Para que el Embed funcione, el hosting debe permitir que AFFiNE cargue la PWA en un `iframe` (por ejemplo, con una política CSP `frame-ancestors` compatible); la configuración de AFFiNE también debe permitir el destino.
- El parámetro `embed=1` solo cambia la presentación; no agrega autenticación. No publiques una vista con información privada en un dominio accesible públicamente.
- Si usas Google Sheets, protege la URL de Apps Script y su token. Cualquier visitante que pueda abrir la PWA y tenga configurado ese acceso puede interactuar con los datos sincronizados.

## Límites actuales

- La app no sube respaldos a Filen ni ejecuta Filen CLI. La automatización de copias debe configurarse fuera del navegador (por ejemplo, con Filen CLI y el Programador de tareas de Windows).
- El Service Worker no puede programar notificaciones push con la app cerrada. Las notificaciones push requieren un servicio/backend de notificaciones; no forman parte de esta integración.
