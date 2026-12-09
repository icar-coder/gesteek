# Configurar Supabase para Mi Gestor

Supabase proporciona PostgreSQL y autenticación para sincronizar las tareas, gastos, imágenes (sus metadatos), proyectos y configuración de la PWA. Los datos se guardan primero en el navegador; con una sesión iniciada, los cambios se sincronizan con la cuenta actual. Los archivos originales de imágenes siguen en este dispositivo.

## 1. Crear el proyecto

1. Crea un proyecto en [Supabase](https://supabase.com/). Revisa las condiciones y límites vigentes del plan gratuito antes de depender de él como único respaldo.
2. En **SQL Editor**, ejecuta este esquema:

   ```sql
   create table if not exists public.gestor_data (
     user_id uuid not null references auth.users(id) on delete cascade,
     module text not null check (
       module in ('tareas', 'gastos', 'gastos_config', 'imagenes', 'proyectos')
     ),
     data jsonb,
     updated_at timestamptz not null default now(),
     primary key (user_id, module)
   );

   alter table public.gestor_data enable row level security;
   revoke all on table public.gestor_data from anon, public;
   grant select, insert, update on table public.gestor_data to authenticated;

   drop policy if exists "Users read their own gestor data" on public.gestor_data;
   drop policy if exists "Users insert their own gestor data" on public.gestor_data;
   drop policy if exists "Users update their own gestor data" on public.gestor_data;

   create policy "Users read their own gestor data"
     on public.gestor_data for select to authenticated
     using ((select auth.uid()) = user_id);

   create policy "Users insert their own gestor data"
     on public.gestor_data for insert to authenticated
     with check ((select auth.uid()) = user_id);

   create policy "Users update their own gestor data"
     on public.gestor_data for update to authenticated
     using ((select auth.uid()) = user_id)
     with check ((select auth.uid()) = user_id);
   ```

3. En **Authentication → Providers**, habilita Email. En **Authentication → URL Configuration**, configura como URL del sitio `https://icar-coder.github.io/gesteek/`. Si activas confirmación por correo, confirma la cuenta antes de iniciar sesión; configura SMTP si Supabase no entrega el correo de confirmación.
4. Copia el **Project URL** y la **publishable key** (o la antigua clave `anon`) desde la configuración de API. **Nunca uses ni publiques la `secret` o `service_role` key.**

La tabla solo permite a cada usuario autenticado leer y modificar sus propias filas. No habilites políticas públicas para `anon`.

## 2. Conectar la PWA

1. Despliega la PWA actualizada en GitHub Pages y ábrela en una pestaña independiente.
2. Pulsa el icono de nube, pega el Project URL y la clave publicable, y pulsa **Probar**.
3. Usa **Crear cuenta** o **Iniciar sesión**. Después de iniciar sesión, la app sincroniza automáticamente.
4. Para usar otro dispositivo, abre la PWA, introduce la misma URL y clave publicable e inicia sesión con la misma cuenta.

La URL y la clave publicable pueden estar en el navegador. La seguridad depende de la autenticación y de las políticas RLS; la `service_role` key nunca debe estar en GitHub Pages.

## Datos actuales y migración

- La primera sincronización envía los módulos locales cuando todavía no existen en la cuenta Supabase. Si ya hay datos remotos para un módulo, esos datos reemplazan la copia local de ese módulo. Exporta un JSON desde la PWA antes de conectar una cuenta con datos si quieres conservar una copia.
- Los cambios hechos sin sesión, después de haber usado una cuenta en ese navegador, quedan asociados a esa cuenta y se envían al volver a iniciar sesión con ella. No se mezclarán con una cuenta distinta; si cambias de cuenta con cambios pendientes, vuelve a la cuenta original para sincronizarlos.
- La sincronización anterior de Google Sheets no se importa automáticamente. Antes de retirar la versión antigua, sincronízala y exporta un JSON, o descarga tus datos desde Sheets; luego impórtalos en Mi Gestor antes de conectar Supabase.
- Los proyectos, presupuestos y movimientos que ya estén en el almacenamiento local se conservan. Los proyectos previamente importados desde otras fuentes se migran a proyectos administrados directamente en la PWA.
- La app elimina del navegador la configuración local antigua de Sheets al iniciar la nueva versión; tus datos locales no se borran.
- **Exportar JSON** sigue disponible como respaldo manual. Supabase no almacena los archivos originales de imágenes.

## Si no quieres usar la nube

Puedes usar Mi Gestor sin configurar Supabase. Los cambios se guardan solo en ese navegador; exporta JSON con regularidad para respaldarlos y para moverlos a otro dispositivo.
