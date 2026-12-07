# AFFiNE + Mi Gestor: proyectos, estimaciones y compras

AFFiNE conserva la ficha del proyecto y su lista de elementos. Mi Gestor guarda las estimaciones y compras reales: solo estas compras cuentan como gastos y aparecen en los gráficos. La integración automática usa AFFiNE MCP, un Cloudflare Worker programado y el módulo `affine_projects` de Google Sheets.

## 1. Escribe la nota en AFFiNE

Incluye este bloque en la nota. Usa un ID estable para el proyecto y para cada elemento; no los cambies al renombrarlos:

```text
#GESTEEK_PROYECTO
Proyecto: Remodelación del cuarto
ID: remodelacion-cuarto
Elementos:
- [mesa] Mesa
- [ventilador] Ventilador
- [pintura] Pintura
```

- `#GESTEEK_PROYECTO` identifica las notas que debe encontrar el Worker.
- `Proyecto:` es el nombre que verá la PWA. `ID:` y los IDs entre corchetes son opcionales, pero recomendados para mantener el historial si cambias los nombres.
- La lista acepta viñetas `-`, `*`, `+` o números. No pongas precios en AFFiNE: las estimaciones y compras se editan en la PWA.
- Si eliminas un elemento de la nota, la PWA lo conserva como archivado junto a su estimación e historial de compras.

## 2. Prepara Google Sheets

1. Configura Google Apps Script siguiendo [CONFIGURAR_GOOGLE_SHEETS.md](./CONFIGURAR_GOOGLE_SHEETS.md).
2. Actualiza el despliegue de la aplicación web con el código actual de `google-apps-script/Code.gs`. Debe permitir el módulo `affine_projects`.
3. Conserva la URL de la aplicación web y el token generado por Apps Script; los necesitarás al configurar el Worker y la PWA.

## 3. Configura y despliega el Worker

El Worker se ejecuta por cron cada 15 minutos. Busca la etiqueta en AFFiNE, lee las notas encontradas y actualiza `affine_projects` en Sheets. No publica una API HTTP para la PWA; por eso no necesita Cloudflare Access. No pongas el token MCP ni el token de Sheets en el repositorio ni en el JavaScript de GitHub Pages.

1. En `cloudflare/affine-sync/wrangler.toml`, reemplaza `AFFINE_WORKSPACE_ID` por el ID de tu espacio de trabajo.
2. Desde `cloudflare/affine-sync`, configura los valores secretos:

   ```powershell
   npx wrangler secret put AFFINE_MCP_TOKEN
   npx wrangler secret put SHEETS_API_URL
   npx wrangler secret put SHEETS_API_TOKEN
   ```

   Pega el valor correspondiente cuando Wrangler lo solicite. `SHEETS_API_URL` es la URL `/exec` de Apps Script y `SHEETS_API_TOKEN` es el token que generó ese script.
3. Despliega desde esa misma carpeta:

   ```powershell
   npx wrangler deploy
   ```

4. Revisa los logs del Worker en Cloudflare. El primer ciclo programado puede tardar hasta 15 minutos. Si AFFiNE MCP o Apps Script rechazan una solicitud, el Worker registra el error y no confirma una sincronización parcial.

El Worker conserva proyectos anteriores que ya estaban en Sheets cuando no aparecen en una búsqueda posterior. Esto evita borrarlos por una búsqueda incompleta; eliminar la nota de AFFiNE no borra automáticamente el proyecto guardado en Sheets.

## 4. Conecta la PWA

1. Abre [Mi Gestor en GitHub Pages](https://icar-coder.github.io/gesteek/) en una pestaña independiente.
2. Pulsa el botón de nube, pega la URL y el token de Apps Script y conecta Google Sheets.
3. En **Gastos**, pulsa **Actualizar** en la sección **Proyectos AFFiNE** para cargar los datos actuales; luego la PWA también los lee al sincronizar con Sheets.
4. Abre un proyecto, escribe una estimación por elemento y usa **Registrar compra** para guardar cada costo real. Puedes enlazar una nota de AFFiNE y añadir la URL del recibo o archivo alojado en Filen.

La estimación se guarda separada de los movimientos reales y no afecta los gráficos. Las compras se vinculan al ID del proyecto y del elemento, se conservan aunque el elemento se quite de AFFiNE y sí cuentan en gastos, resúmenes y gráficas.

La conexión a Sheets desde la PWA es independiente de las credenciales privadas del Worker. No compartas el token de Apps Script; en la PWA se guarda en el almacenamiento local del navegador que uses.

## Importación manual alternativa

Si todavía no configuraste el Worker, en **Gastos** pulsa **Importar desde AFFiNE** y pega el bloque de la nota. La importación guarda solo el proyecto y sus elementos en este dispositivo (y en Sheets si ya conectaste la PWA). No importa costos.

## Filen y respaldos

La PWA guarda enlaces de recibos/archivos, no sube ni descarga los documentos a Filen. Para respaldo manual, usa **Exportar** en la PWA y guarda el JSON en Filen. El Worker no realiza respaldos ni sincroniza adjuntos.
