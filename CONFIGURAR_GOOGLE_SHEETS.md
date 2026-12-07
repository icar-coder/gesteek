# Configurar Google Sheets

La app sincroniza tareas, gastos, preferencias de gastos y metadatos de imágenes. Los archivos originales de las imágenes permanecen en el almacenamiento local del navegador.

## Preparar el Apps Script

1. Crea o abre la hoja de cálculo que usarás.
2. En la hoja, abre **Extensiones > Apps Script**.
3. Reemplaza el contenido de `Code.gs` por el archivo [`google-apps-script/Code.gs`](./google-apps-script/Code.gs) y guarda.
4. Ejecuta `inicializarGestor` desde el editor de Apps Script y concede los permisos solicitados. En **Registro de ejecución**, copia el valor `API_TOKEN`.
5. Abre **Implementar > Nueva implementación**, elige **Aplicación web**, selecciona **Ejecutar como: yo** y permite el acceso necesario para abrir la aplicación web sin iniciar sesión. Implementa y copia la URL que termina en `/exec`.
6. En Mi Gestor, pulsa el icono de nube, pega la URL y el token, pulsa **Probar** y luego **Conectar**.

La primera conexión importa los datos locales que todavía no existan en la hoja. Si la hoja ya contiene datos para un módulo, esos datos reemplazan la copia local de ese módulo.

## Seguridad y alcance

- El token es una clave de acceso: se guarda en el almacenamiento local de ese navegador y no se incluye en el repositorio. No lo compartas ni publiques.
- El despliegue ejecuta como propietario; el token protege las operaciones de lectura y escritura. Cualquier persona que obtenga el token puede acceder a los datos de la hoja.
- Esta integración está pensada para uso personal. Dos dispositivos pueden sincronizar los mismos datos, pero ediciones simultáneas del mismo módulo se guardan como una copia completa y la última escritura prevalece.
- La hoja `GestorData` la crea el script. Mantén su estructura; no edites directamente los bloques JSON.
- La conexión necesita internet. Si no está disponible, los cambios se conservan localmente y la app vuelve a intentar sincronizar.

Para filtrar gastos por proyecto e incrustarlos en AFFiNE, consulta [Integrar AFFiNE y Filen](./INTEGRACION_AFFINE_FILEN.md).
