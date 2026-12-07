# Importar proyectos de AFFiNE a Mi Gestor

AFFiNE puede seguir siendo la ficha privada del proyecto y Mi Gestor el registro de presupuesto y gastos. La importación es manual, desde la PWA abierta directamente, no desde su Embed dentro de AFFiNE.

## 1. Añade este bloque a la nota de AFFiNE

Usa un bloque de texto/código para que las líneas se copien sin cambios. Reemplaza el ejemplo por tus datos:

```text
Proyecto: Remodelación de cocina
Presupuesto total: 2500.00 EUR

Gastos:
Fecha | Descripción | Monto | Categoría
---------- | ---------- | ---------- | ----------
2026-12-07 | Pintura | 120.00 | Materiales
2026-12-08 | Mano de obra | 450.00 | Servicios
```

- Copia solo el bloque al importar.
- El nombre del proyecto admite hasta 80 caracteres. El presupuesto debe ser mayor que cero y usa EUR.
- Cada gasto va en una línea: `AAAA-MM-DD | Descripción | Monto | Categoría`. La categoría es opcional; para dejar la fecha vacía usa `| | Descripción | Monto | Categoría |` y se usará la fecha de hoy.
- Para montos usa punto o coma decimal y hasta dos decimales, sin separadores de miles: `2500.00` o `2500,00`.
- Las líneas importadas se registran como gastos. Puedes dejar solo `Gastos:` si todavía no tienes gastos que importar.

## 2. Importa el bloque en la PWA

1. Abre [Mi Gestor en GitHub Pages](https://icar-coder.github.io/gesteek/) en una pestaña normal del navegador. No hagas la importación dentro del Embed de AFFiNE: ese iframe puede bloquear el almacenamiento local.
2. En **Gastos**, pulsa **Importar desde AFFiNE**.
3. Pega el bloque completo y la URL privada de la nota de AFFiNE.
4. Revisa el resumen de importación y confirma. La PWA guarda el presupuesto y enlace del proyecto, agrega los gastos y abre su panel.

Después puedes volver directamente al panel del proyecto con una URL como:

```text
https://icar-coder.github.io/gesteek/?proyecto=Remodelaci%C3%B3n%20de%20cocina&vista=gastos
```

Los movimientos también se sincronizan con Google Sheets si ya configuraste esa conexión. Consulta [CONFIGURAR_GOOGLE_SHEETS.md](./CONFIGURAR_GOOGLE_SHEETS.md).

## Qué ocurre al volver a importar

- El presupuesto y el enlace de referencia del proyecto se actualizan con los valores de la nota.
- Las líneas idénticas —mismo proyecto, fecha, descripción, monto y categoría— no se duplican, aunque hayas editado el movimiento importado desde la PWA.
- La importación agrega gastos nuevos; no modifica ni elimina movimientos existentes. Si cambias una línea ya importada en AFFiNE, la PWA la considerará nueva y conservará la anterior. Gestiona los gastos existentes desde la PWA.
- Puedes añadir a cada gasto un enlace de recibo o archivo compartido de Filen al editarlo. La PWA guarda el enlace, no sube ni descarga el archivo.

## Privacidad y límites

- La nota puede permanecer privada: copias su bloque y pegas su contenido en Mi Gestor. La PWA no inicia sesión en AFFiNE ni consulta la nota por URL.
- No encontré una API pública documentada de AFFiNE Cloud para leer notas privadas. No pongas cookies ni credenciales de AFFiNE en el código público de GitHub Pages.
- El Embed de la PWA dentro de AFFiNE sirve como vista, pero puede no guardar datos si el iframe bloquea `localStorage`; abre Mi Gestor en una pestaña independiente para importar y registrar gastos.
- Los respaldos con Filen CLI y las notificaciones push requieren una configuración externa; no los ejecuta la PWA.
