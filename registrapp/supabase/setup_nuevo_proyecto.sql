-- Registrapp — Configuración completa para un proyecto de Supabase NUEVO (vacío).
-- Pegar completo en SQL Editor y ejecutar UNA sola vez. Después ejecutar setup_admin.sql.
-- Generado concatenando: 001_schema, 002_rls y migrations/*.sql en orden.


-- ════════════════════════ 001_schema.sql ════════════════════════

-- Registrapp — Semanas 1-2 — Esquema base
-- Ejecutar en el SQL Editor de Supabase, en orden, sobre un proyecto nuevo.

create extension if not exists "pgcrypto";

-- Instituciones (colegios o empresas)
create table instituciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null check (tipo in ('educativa', 'corporativa')),
  created_at timestamptz default now()
);

-- Grupos (cursos o departamentos), siempre dentro de una institución.
-- responsable_id se agrega después con alter table (ver nota de ciclo circular).
create table grupos (
  id uuid primary key default gen_random_uuid(),
  institucion_id uuid not null references instituciones(id) on delete cascade,
  nombre text not null,
  created_at timestamptz default now()
);

-- Usuarios de la aplicación, vinculados a Supabase Auth.
create table usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  institucion_id uuid not null references instituciones(id) on delete cascade,
  grupo_id uuid references grupos(id),
  nombre_completo text not null,
  rol text not null check (rol in ('administrador', 'responsable', 'miembro')),
  created_at timestamptz default now()
);

-- Se agrega ahora porque usuarios ya existe (evita el ciclo circular grupos <-> usuarios).
alter table grupos
  add column responsable_id uuid references usuarios(id);


-- ════════════════════════ 002_rls.sql ════════════════════════

-- Registrapp — Semanas 1-2 — Row Level Security
-- Ejecutar después de 001_schema.sql.
--
-- Nota de diseño: las políticas de "usuarios" no pueden hacer un subselect
-- directo a "usuarios" dentro de su propia policy (Postgres lo detecta como
-- recursión infinita al evaluar RLS). Por eso se usan funciones
-- `security definer` que consultan la tabla sin pasar por RLS, y las
-- políticas solo llaman a esas funciones.

create or replace function public.mi_institucion_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select institucion_id from usuarios where id = auth.uid()
$$;

create or replace function public.mi_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rol from usuarios where id = auth.uid()
$$;

create or replace function public.mi_grupo_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select grupo_id from usuarios where id = auth.uid()
$$;

alter table instituciones enable row level security;
alter table grupos enable row level security;
alter table usuarios enable row level security;

-- instituciones: un usuario solo lee la institución a la que pertenece.
create policy "instituciones_select_propia"
  on instituciones for select
  using (id = mi_institucion_id());

-- instituciones: solo un administrador puede editar los datos de su institución.
create policy "instituciones_update_admin"
  on instituciones for update
  using (id = mi_institucion_id() and mi_rol() = 'administrador')
  with check (id = mi_institucion_id() and mi_rol() = 'administrador');

-- grupos: lectura según rol.
--   administrador -> todos los grupos de su institución
--   responsable   -> solo el grupo del que es responsable
--   miembro       -> solo el grupo al que pertenece
create policy "grupos_select_segun_rol"
  on grupos for select
  using (
    institucion_id = mi_institucion_id()
    and (
      mi_rol() = 'administrador'
      or responsable_id = auth.uid()
      or id = mi_grupo_id()
    )
  );

-- grupos: solo un administrador crea grupos, y solo dentro de su institución.
create policy "grupos_insert_admin"
  on grupos for insert
  with check (institucion_id = mi_institucion_id() and mi_rol() = 'administrador');

-- grupos: solo un administrador edita grupos (p. ej. asignar responsable).
create policy "grupos_update_admin"
  on grupos for update
  using (institucion_id = mi_institucion_id() and mi_rol() = 'administrador')
  with check (institucion_id = mi_institucion_id() and mi_rol() = 'administrador');

-- usuarios: siempre puede leer su propia fila.
-- administrador: lee todos los usuarios de su institución.
-- responsable: lee solo los miembros de su propio grupo.
create policy "usuarios_select_segun_rol"
  on usuarios for select
  using (
    id = auth.uid()
    or (
      institucion_id = mi_institucion_id()
      and (
        mi_rol() = 'administrador'
        or (mi_rol() = 'responsable' and grupo_id = mi_grupo_id())
      )
    )
  );

-- usuarios: solo un administrador crea usuarios, y solo en su propia institución.
create policy "usuarios_insert_admin"
  on usuarios for insert
  with check (institucion_id = mi_institucion_id() and mi_rol() = 'administrador');

-- usuarios: un administrador puede editar usuarios de su institución (p. ej. asignar grupo_id).
create policy "usuarios_update_admin"
  on usuarios for update
  using (institucion_id = mi_institucion_id() and mi_rol() = 'administrador')
  with check (institucion_id = mi_institucion_id() and mi_rol() = 'administrador');


-- ════════════════════════ migrations/20261009_01_instituciones_grupos_usuarios.sql ════════════════════════

-- Fase 1.1 — Ampliación de instituciones, grupos y usuarios
-- Verificado contra los datos reales antes de escribir esta migración:
-- nombres de institución/grupo/usuario dentro de los rangos permitidos,
-- administrador sin grupo_id, miembros con grupo_id. Nada se pierde.

-- ───────────────────────── instituciones ─────────────────────────

alter table public.instituciones
  add column if not exists tolerancia_min      int not null default 10 check (tolerancia_min between 0 and 120),
  add column if not exists duracion_sesion_min int not null default 90 check (duracion_sesion_min between 5 and 480),
  add column if not exists qr_ttl_seg          int not null default 60 check (qr_ttl_seg between 20 and 300);

alter table public.instituciones
  add constraint instituciones_nombre_largo check (char_length(nombre) between 3 and 120);

-- ───────────────────────── grupos ─────────────────────────

alter table public.grupos
  add column if not exists activo boolean not null default true;

alter table public.grupos
  add constraint grupos_nombre_largo check (char_length(nombre) between 2 and 80);

create unique index if not exists uq_grupo_nombre_por_institucion
  on public.grupos (institucion_id, lower(nombre));

-- ───────────────────────── usuarios ─────────────────────────

alter table public.usuarios
  add column if not exists email text,
  add column if not exists activo boolean not null default true,
  add column if not exists debe_cambiar_password boolean not null default false;

-- Copia el correo desde auth.users para los usuarios que ya existen.
update public.usuarios u
set email = au.email
from auth.users au
where au.id = u.id
  and u.email is null;

alter table public.usuarios
  alter column email set not null;

alter table public.usuarios
  add constraint usuarios_nombre_largo check (char_length(nombre_completo) between 2 and 120);

-- D-3: un solo administrador activo por institución.
create unique index if not exists uq_un_admin_por_institucion
  on public.usuarios (institucion_id)
  where rol = 'administrador' and activo;

-- Un administrador no tiene grupo asignado; un miembro siempre debe tenerlo.
-- Verificado contra los datos reales: se cumple hoy, seguro de aplicar.
alter table public.usuarios
  add constraint usuarios_admin_sin_grupo check (rol <> 'administrador' or grupo_id is null);

alter table public.usuarios
  add constraint usuarios_miembro_con_grupo check (rol <> 'miembro' or grupo_id is not null);

-- ───────────────────────── índices en FKs ─────────────────────────

create index if not exists idx_usuarios_institucion_id on public.usuarios (institucion_id);
create index if not exists idx_usuarios_grupo_id       on public.usuarios (grupo_id);
create index if not exists idx_grupos_institucion_id   on public.grupos (institucion_id);
create index if not exists idx_grupos_responsable_id   on public.grupos (responsable_id);


-- ════════════════════════ migrations/20261009_02_tablas_asistencia.sql ════════════════════════

-- Fase 1.1 — Tablas nuevas: sesiones_asistencia, asistencias, auditoria
-- "Ausente" no se guarda: se calcula (miembros del grupo sin fila en
-- asistencias para esa sesión). Ver vistas en la Fase 5.

create table if not exists public.sesiones_asistencia (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  grupo_id        uuid not null references public.grupos(id) on delete restrict,
  creada_por      uuid not null references public.usuarios(id),
  inicio          timestamptz not null default now(),
  expira_en       timestamptz not null,
  cerrada_en      timestamptz,
  tolerancia_min  int not null,
  qr_ttl_seg      int not null,
  check (expira_en > inicio)
);

create unique index if not exists uq_sesion_abierta_por_grupo
  on public.sesiones_asistencia (grupo_id) where cerrada_en is null;

create index if not exists idx_sesiones_inst_grupo_inicio
  on public.sesiones_asistencia (institucion_id, grupo_id, inicio desc);

create table if not exists public.asistencias (
  id             uuid primary key default gen_random_uuid(),
  institucion_id uuid not null references public.instituciones(id) on delete cascade,
  sesion_id      uuid not null references public.sesiones_asistencia(id) on delete cascade,
  grupo_id       uuid not null references public.grupos(id),
  usuario_id     uuid not null references public.usuarios(id),
  registrado_en  timestamptz not null default now(),
  estado         text not null check (estado in ('puntual', 'tardanza')),
  origen         text not null default 'qr' check (origen in ('qr', 'manual')),
  unique (sesion_id, usuario_id)
);

create index if not exists idx_asistencias_inst_grupo_fecha on public.asistencias (institucion_id, grupo_id, registrado_en);
create index if not exists idx_asistencias_sesion on public.asistencias (sesion_id);
create index if not exists idx_asistencias_usuario on public.asistencias (usuario_id, registrado_en desc);

create table if not exists public.auditoria (
  id             bigint generated always as identity primary key,
  institucion_id uuid,
  usuario_id     uuid,
  evento         text not null,
  detalle        jsonb,
  creado_en      timestamptz not null default now()
);

create index if not exists idx_auditoria_inst_fecha on public.auditoria (institucion_id, creado_en desc);


-- ════════════════════════ migrations/20261009_03_funciones_seguridad_schema_app.sql ════════════════════════

-- Fase 1.2 — Funciones auxiliares de seguridad en esquema no expuesto a la API
--
-- Las funciones de semanas 1-2 vivían en public.*, lo que las expone en la
-- API autogenerada de PostgREST. Se reemplazan por equivalentes en el
-- esquema "app" (no expuesto a la API) con más capacidad: soy_responsable_de()
-- soporta que un responsable lidere varios grupos (D-4), cosa que la función
-- anterior (basada en usuarios.grupo_id) no permitía.
--
-- Primero hay que soltar las políticas viejas que usan las funciones viejas
-- (si no, Postgres no deja borrar las funciones), y recién ahí borrarlas.

drop policy if exists "instituciones_select_propia" on public.instituciones;
drop policy if exists "instituciones_update_admin"  on public.instituciones;
drop policy if exists "grupos_select_segun_rol"     on public.grupos;
drop policy if exists "grupos_insert_admin"         on public.grupos;
drop policy if exists "grupos_update_admin"         on public.grupos;
drop policy if exists "usuarios_select_segun_rol"   on public.usuarios;
drop policy if exists "usuarios_insert_admin"       on public.usuarios;
drop policy if exists "usuarios_update_admin"       on public.usuarios;

drop function if exists public.mi_institucion_id();
drop function if exists public.mi_rol();
drop function if exists public.mi_grupo_id();

create schema if not exists app;
grant usage on schema app to authenticated;

create or replace function app.mi_institucion() returns uuid
language sql stable security definer set search_path = '' as $$
  select institucion_id from public.usuarios where id = (select auth.uid()) and activo
$$;

create or replace function app.mi_rol() returns text
language sql stable security definer set search_path = '' as $$
  select rol::text from public.usuarios where id = (select auth.uid()) and activo
$$;

create or replace function app.mi_grupo() returns uuid
language sql stable security definer set search_path = '' as $$
  select grupo_id from public.usuarios where id = (select auth.uid()) and activo
$$;

create or replace function app.soy_responsable_de(p_grupo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.grupos g
                 where g.id = p_grupo and g.responsable_id = (select auth.uid()))
$$;

revoke all on function app.mi_institucion()          from public, anon;
revoke all on function app.mi_rol()                  from public, anon;
revoke all on function app.mi_grupo()                from public, anon;
revoke all on function app.soy_responsable_de(uuid)  from public, anon;

grant execute on function app.mi_institucion()         to authenticated;
grant execute on function app.mi_rol()                 to authenticated;
grant execute on function app.mi_grupo()               to authenticated;
grant execute on function app.soy_responsable_de(uuid) to authenticated;


-- ════════════════════════ migrations/20261009_04_rls_politicas.sql ════════════════════════

-- Fase 1.3 — Row Level Security en todas las tablas, con las funciones de app.*
--
-- Regla: usuarios, sesiones_asistencia, asistencias y auditoria NO tienen
-- policy de insert/update/delete para authenticated. Todo cambio a esas
-- tablas se hace desde Edge Functions con la service_role key (que ignora
-- RLS), fuera del navegador. Así nadie puede cambiarse el rol, la
-- institución, ni fabricar una asistencia.

alter table public.instituciones       enable row level security;
alter table public.grupos              enable row level security;
alter table public.usuarios            enable row level security;
alter table public.sesiones_asistencia enable row level security;
alter table public.asistencias         enable row level security;
alter table public.auditoria           enable row level security;

-- ───────────────────────── instituciones ─────────────────────────

create policy instituciones_select on public.instituciones for select to authenticated
using (id = app.mi_institucion());

create policy instituciones_update_admin on public.instituciones for update to authenticated
using      (id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (id = app.mi_institucion() and app.mi_rol() = 'administrador');

-- ───────────────────────── grupos ─────────────────────────

create policy grupos_select on public.grupos for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or responsable_id = (select auth.uid())
    or id = app.mi_grupo()
  )
);

create policy grupos_admin_write on public.grupos for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

-- ───────────────────────── usuarios (solo lectura desde el navegador) ─────────────────────────

create policy usuarios_select on public.usuarios for select to authenticated
using (
  id = (select auth.uid())
  or (
    institucion_id = app.mi_institucion()
    and (
      app.mi_rol() = 'administrador'
      or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
    )
  )
);

-- ───────────────────────── sesiones_asistencia (solo lectura) ─────────────────────────

create policy sesiones_select on public.sesiones_asistencia for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
    or (app.mi_rol() = 'miembro' and grupo_id = app.mi_grupo())
  )
);

-- ───────────────────────── asistencias (solo lectura) ─────────────────────────

create policy asistencias_select on public.asistencias for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
    or usuario_id = (select auth.uid())
  )
);

-- ───────────────────────── auditoria (solo lectura, solo admin) ─────────────────────────

create policy auditoria_select_admin on public.auditoria for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'administrador'
);

-- ───────────────────────── RPC: marcar password cambiada ─────────────────────────
-- Lo único que un usuario puede escribir sobre sí mismo: apagar el flag
-- debe_cambiar_password tras su primer cambio de contraseña.

create or replace function public.marcar_password_cambiada()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.usuarios
  set debe_cambiar_password = false
  where id = (select auth.uid())
$$;

revoke all on function public.marcar_password_cambiada() from public, anon;
grant execute on function public.marcar_password_cambiada() to authenticated;

-- ───────────────────────── anon: ningún acceso directo ─────────────────────────

revoke all on public.instituciones, public.grupos, public.usuarios,
              public.sesiones_asistencia, public.asistencias, public.auditoria
from anon;


-- ════════════════════════ migrations/20261009_05_trigger_validar_responsable.sql ════════════════════════

-- Fase 2 — Validación de integridad: el responsable_id de un grupo debe ser
-- un usuario de la MISMA institución, con rol = 'responsable' y activo.
-- Se garantiza en la base de datos (trigger), no solo en el frontend.

create or replace function public.validar_responsable_de_grupo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text;
  v_institucion_id uuid;
  v_activo boolean;
begin
  if new.responsable_id is null then
    return new;
  end if;

  select rol, institucion_id, activo
  into v_rol, v_institucion_id, v_activo
  from public.usuarios
  where id = new.responsable_id;

  if v_rol is null then
    raise exception 'El responsable indicado no existe.' using errcode = '23514';
  end if;

  if v_rol <> 'responsable' then
    raise exception 'El usuario asignado como responsable debe tener rol "responsable".' using errcode = '23514';
  end if;

  if v_institucion_id <> new.institucion_id then
    raise exception 'El responsable debe pertenecer a la misma institución que el grupo.' using errcode = '23514';
  end if;

  if not v_activo then
    raise exception 'El responsable asignado está desactivado.' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validar_responsable_de_grupo on public.grupos;

create trigger trg_validar_responsable_de_grupo
  before insert or update of responsable_id on public.grupos
  for each row
  execute function public.validar_responsable_de_grupo();


-- ════════════════════════ migrations/20261010_06_realtime_asistencia.sql ════════════════════════

-- Fase 4.1 — Habilita Realtime para el panel en tiempo real.
-- Realtime respeta RLS: cada usuario solo recibe los eventos de las filas
-- que sus políticas de "select" ya le permiten ver (sesiones_select,
-- asistencias_select de la migración 04).

alter publication supabase_realtime add table public.asistencias;
alter publication supabase_realtime add table public.sesiones_asistencia;


-- ════════════════════════ migrations/20261010_07_vistas_reportes.sql ════════════════════════

-- Fase 5.1 — Vistas de reportes. Todas con security_invoker = true para que
-- respeten las políticas RLS de quien consulta (sin esto, una vista saltaría
-- la seguridad y expondría datos de otras instituciones/grupos).

create or replace view public.v_asistencia_detalle with (security_invoker = true) as
select
  s.id                                             as sesion_id,
  s.institucion_id,
  s.grupo_id,
  g.nombre                                         as grupo,
  s.inicio,
  (s.inicio at time zone 'America/Santiago')::date as fecha,
  u.id                                             as usuario_id,
  u.nombre_completo,
  a.registrado_en,
  coalesce(a.estado, 'ausente')                    as estado   -- 'puntual' | 'tardanza' | 'ausente'
from public.sesiones_asistencia s
join public.grupos g    on g.id = s.grupo_id
join public.usuarios u  on u.grupo_id = s.grupo_id and u.rol = 'miembro'
                        and u.created_at <= s.inicio           -- no cuenta sesiones previas a que el miembro existiera
left join public.asistencias a on a.sesion_id = s.id and a.usuario_id = u.id
where (s.cerrada_en is not null or s.expira_en <= now())       -- solo sesiones terminadas
  and (u.activo or a.id is not null);                          -- miembros desactivados solo si tienen historial

-- Limitación conocida (documentada en decisiones-tecnicas.md): si un miembro
-- cambia de grupo, todo su historial pasa a atribuirse a su grupo actual,
-- porque el join usa usuarios.grupo_id (el actual), no uno histórico.

comment on view public.v_asistencia_detalle is
  'Una fila por (sesión terminada, miembro aplicable). estado es ''ausente'' si no hay registro. Fase 5.1.';

-- ───────────────────────── v_resumen_persona ─────────────────────────
-- Resumen histórico (todo el tiempo) por persona. El filtro por rango de
-- fechas de la pantalla de reportes se aplica consultando v_asistencia_detalle
-- directamente y agregando en el cliente con las mismas fórmulas.

create or replace view public.v_resumen_persona with (security_invoker = true) as
select
  institucion_id,
  grupo_id,
  grupo,
  usuario_id,
  nombre_completo,
  count(*)                                                                         as sesiones_total,
  count(*) filter (where estado <> 'ausente')                                      as asistidas,
  count(*) filter (where estado = 'tardanza')                                      as tardanzas,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado <> 'ausente') / count(*), 1)
  end as porcentaje_asistencia,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado = 'tardanza') / count(*), 1)
  end as porcentaje_tardanza,
  case when count(*) = 0 then null
       else round(100.0 - (100.0 * count(*) filter (where estado <> 'ausente') / count(*)), 1)
  end as porcentaje_ausentismo
from public.v_asistencia_detalle
group by institucion_id, grupo_id, grupo, usuario_id, nombre_completo;

comment on view public.v_resumen_persona is 'Resumen histórico (todo el tiempo) de asistencia por persona. Fase 5.1.';

-- ───────────────────────── v_resumen_grupo ─────────────────────────
-- % a nivel de grupo = promedio sobre todas las filas (persona x sesión) del
-- grupo, es decir, la tasa de asistencia agregada de todos sus miembros.

create or replace view public.v_resumen_grupo with (security_invoker = true) as
select
  institucion_id,
  grupo_id,
  grupo,
  count(distinct sesion_id)                                                        as sesiones_total,
  count(distinct usuario_id)                                                       as miembros_total,
  count(*) filter (where estado <> 'ausente')                                      as asistidas,
  count(*) filter (where estado = 'tardanza')                                      as tardanzas,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado <> 'ausente') / count(*), 1)
  end as porcentaje_asistencia,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado = 'tardanza') / count(*), 1)
  end as porcentaje_tardanza,
  case when count(*) = 0 then null
       else round(100.0 - (100.0 * count(*) filter (where estado <> 'ausente') / count(*)), 1)
  end as porcentaje_ausentismo
from public.v_asistencia_detalle
group by institucion_id, grupo_id, grupo;

comment on view public.v_resumen_grupo is 'Resumen histórico (todo el tiempo) de asistencia por grupo. Fase 5.1/5.4.';

grant select on public.v_asistencia_detalle to authenticated;
grant select on public.v_resumen_persona    to authenticated;
grant select on public.v_resumen_grupo      to authenticated;

revoke all on public.v_asistencia_detalle from anon;
revoke all on public.v_resumen_persona    from anon;
revoke all on public.v_resumen_grupo      from anon;


-- ════════════════════════ migrations/20261016_08_asignaturas.sql ════════════════════════

-- Fase 4 (ampliación — lógica de negocio real) — Asignaturas por curso.
--
-- Hallazgo de la retrospectiva: un curso real tiene varias asignaturas
-- (5 a 7 típicamente), cada una con su propio profesor, que pasa lista por
-- su cuenta. El modelo anterior solo soportaba un responsable por grupo
-- completo. Esto solo aplica a instituciones tipo 'educativa' — en
-- 'corporativa' todo sigue igual (un departamento, un jefe de área, una
-- sesión por departamento), por eso asignatura_id queda opcional (nullable)
-- en vez de reemplazar grupo_id.

create table public.asignaturas (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  grupo_id        uuid not null references public.grupos(id) on delete cascade,
  nombre          text not null,
  responsable_id  uuid references public.usuarios(id),
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint asignaturas_nombre_largo check (char_length(nombre) between 2 and 80)
);

create unique index uq_asignatura_nombre_por_grupo
  on public.asignaturas (grupo_id, lower(nombre));

create index idx_asignaturas_institucion on public.asignaturas (institucion_id);
create index idx_asignaturas_grupo       on public.asignaturas (grupo_id);
create index idx_asignaturas_responsable on public.asignaturas (responsable_id);

-- ───────────────────────── integridad: responsable de una asignatura ─────────────────────────
-- Mismo criterio que trg_validar_responsable_de_grupo (Fase 2).

create or replace function public.validar_responsable_de_asignatura()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text;
  v_institucion_id uuid;
  v_activo boolean;
begin
  if new.responsable_id is null then
    return new;
  end if;

  select rol, institucion_id, activo
  into v_rol, v_institucion_id, v_activo
  from public.usuarios
  where id = new.responsable_id;

  if v_rol is null then
    raise exception 'El responsable indicado no existe.' using errcode = '23514';
  end if;

  if v_rol <> 'responsable' then
    raise exception 'El usuario asignado como responsable debe tener rol "responsable".' using errcode = '23514';
  end if;

  if v_institucion_id <> new.institucion_id then
    raise exception 'El responsable debe pertenecer a la misma institución que la asignatura.' using errcode = '23514';
  end if;

  if not v_activo then
    raise exception 'El responsable asignado está desactivado.' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validar_responsable_de_asignatura on public.asignaturas;

create trigger trg_validar_responsable_de_asignatura
  before insert or update of responsable_id on public.asignaturas
  for each row
  execute function public.validar_responsable_de_asignatura();

-- ───────────────────────── sesiones_asistencia / asistencias: asignatura_id opcional ─────────────────────────

alter table public.sesiones_asistencia
  add column asignatura_id uuid references public.asignaturas(id) on delete cascade;

alter table public.asistencias
  add column asignatura_id uuid references public.asignaturas(id) on delete cascade;

create index idx_sesiones_asignatura    on public.sesiones_asistencia (asignatura_id);
create index idx_asistencias_asignatura on public.asistencias (asignatura_id);

-- El índice único original (una sesión abierta por grupo) ya no sirve tal
-- cual: ahora puede haber varias sesiones abiertas a la vez en el mismo
-- curso, una por asignatura. Se reemplaza por dos índices parciales:
--   - una sesión abierta por asignatura (educativa)
--   - una sesión abierta por grupo SIN asignatura (corporativa, o un curso
--     educativo que todavía no tiene asignaturas cargadas)
drop index if exists uq_sesion_abierta_por_grupo;

create unique index uq_sesion_abierta_por_asignatura
  on public.sesiones_asistencia (asignatura_id)
  where cerrada_en is null and asignatura_id is not null;

create unique index uq_sesion_abierta_por_grupo_sin_asignatura
  on public.sesiones_asistencia (grupo_id)
  where cerrada_en is null and asignatura_id is null;

-- ───────────────────────── RLS: asignaturas ─────────────────────────

alter table public.asignaturas enable row level security;

create policy asignaturas_select on public.asignaturas for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or responsable_id = (select auth.uid())
    or grupo_id = app.mi_grupo()
  )
);

create policy asignaturas_admin_write on public.asignaturas for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

revoke all on public.asignaturas from anon;

-- ───────────────────────── función helper: ¿enseño en este grupo (vía alguna asignatura)? ─────────────────────────

create or replace function app.enseno_en_grupo(p_grupo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.asignaturas a
                 where a.grupo_id = p_grupo and a.responsable_id = (select auth.uid()) and a.activo)
$$;

create or replace function app.soy_responsable_de_asignatura(p_asignatura uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.asignaturas a
                 where a.id = p_asignatura and a.responsable_id = (select auth.uid()))
$$;

revoke all on function app.enseno_en_grupo(uuid)              from public, anon;
revoke all on function app.soy_responsable_de_asignatura(uuid) from public, anon;

grant execute on function app.enseno_en_grupo(uuid)               to authenticated;
grant execute on function app.soy_responsable_de_asignatura(uuid) to authenticated;

-- ───────────────────────── políticas existentes: reconocer también el vínculo por asignatura ─────────────────────────

drop policy if exists grupos_select on public.grupos;
create policy grupos_select on public.grupos for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or responsable_id = (select auth.uid())
    or id = app.mi_grupo()
    or app.enseno_en_grupo(id)
  )
);

drop policy if exists usuarios_select on public.usuarios;
create policy usuarios_select on public.usuarios for select to authenticated
using (
  id = (select auth.uid())
  or (
    institucion_id = app.mi_institucion()
    and (
      app.mi_rol() = 'administrador'
      or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
      or (app.mi_rol() = 'responsable' and app.enseno_en_grupo(grupo_id))
    )
  )
);

drop policy if exists sesiones_select on public.sesiones_asistencia;
create policy sesiones_select on public.sesiones_asistencia for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
    or (app.mi_rol() = 'responsable' and asignatura_id is not null and app.soy_responsable_de_asignatura(asignatura_id))
    or (app.mi_rol() = 'miembro' and grupo_id = app.mi_grupo())
  )
);

drop policy if exists asistencias_select on public.asistencias;
create policy asistencias_select on public.asistencias for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de(grupo_id))
    or (app.mi_rol() = 'responsable' and asignatura_id is not null and app.soy_responsable_de_asignatura(asignatura_id))
    or usuario_id = (select auth.uid())
  )
);


-- ════════════════════════ migrations/20261112_09_reportes_por_asignatura.sql ════════════════════════

-- Reportes por asignatura — agrega la asignatura a las vistas de reportes.
--
-- v_asistencia_detalle suma dos columnas AL FINAL (asignatura_id, asignatura). Postgres permite
-- "create or replace view" cuando solo se agregan columnas al final, y las vistas que dependen de
-- ella (v_resumen_persona, v_resumen_grupo) siguen funcionando sin cambios.
-- Las sesiones de grupo completo (sin asignatura, p. ej. instituciones corporativas) quedan con null.

create or replace view public.v_asistencia_detalle with (security_invoker = true) as
select
  s.id                                             as sesion_id,
  s.institucion_id,
  s.grupo_id,
  g.nombre                                         as grupo,
  s.inicio,
  (s.inicio at time zone 'America/Santiago')::date as fecha,
  u.id                                             as usuario_id,
  u.nombre_completo,
  a.registrado_en,
  coalesce(a.estado, 'ausente')                    as estado,   -- 'puntual' | 'tardanza' | 'ausente'
  s.asignatura_id,
  asg.nombre                                       as asignatura
from public.sesiones_asistencia s
join public.grupos g    on g.id = s.grupo_id
join public.usuarios u  on u.grupo_id = s.grupo_id and u.rol = 'miembro'
                        and u.created_at <= s.inicio
left join public.asistencias a   on a.sesion_id = s.id and a.usuario_id = u.id
left join public.asignaturas asg on asg.id = s.asignatura_id
where (s.cerrada_en is not null or s.expira_en <= now())
  and (u.activo or a.id is not null);

comment on view public.v_asistencia_detalle is
  'Una fila por (sesión terminada, miembro aplicable). estado es ''ausente'' si no hay registro. Incluye la asignatura de la sesión (null si es de grupo completo).';

-- Resumen histórico (todo el tiempo) por asignatura dentro de cada grupo.
create or replace view public.v_resumen_asignatura with (security_invoker = true) as
select
  institucion_id,
  grupo_id,
  grupo,
  asignatura_id,
  asignatura,
  count(distinct sesion_id)                                                        as sesiones_total,
  count(distinct usuario_id)                                                       as miembros_total,
  count(*) filter (where estado <> 'ausente')                                      as asistidas,
  count(*) filter (where estado = 'tardanza')                                      as tardanzas,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado <> 'ausente') / count(*), 1)
  end as porcentaje_asistencia,
  case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where estado = 'tardanza') / count(*), 1)
  end as porcentaje_tardanza,
  case when count(*) = 0 then null
       else round(100.0 - (100.0 * count(*) filter (where estado <> 'ausente') / count(*)), 1)
  end as porcentaje_ausentismo
from public.v_asistencia_detalle
group by institucion_id, grupo_id, grupo, asignatura_id, asignatura;

comment on view public.v_resumen_asignatura is 'Resumen histórico de asistencia por asignatura (y grupo).';

grant select on public.v_asistencia_detalle  to authenticated;
grant select on public.v_resumen_asignatura  to authenticated;
revoke all on public.v_resumen_asignatura from anon;


-- ════════════════════════ migrations/20261112_10_solicitudes_asignatura.sql ════════════════════════

-- Solicitudes — un profesor (responsable) pide crear una asignatura y el administrador la aprueba o rechaza.
--
-- Qué hace cada rol:
--   · Administrador: crea asignaturas directamente (ya podía) y resuelve las solicitudes con
--     public.resolver_solicitud(): si la aprueba, la asignatura se crea sola con el profesor
--     solicitante como su responsable.
--   · Responsable (profesor): solo puede CREAR solicitudes para sus cursos y ver/cancelar las suyas.
--     No puede crear asignaturas por su cuenta.
--
-- "tipo" deja la tabla lista para otros tipos de solicitud en el futuro.

create table if not exists public.solicitudes (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  tipo            text not null default 'asignatura' check (tipo in ('asignatura')),
  solicitante_id  uuid not null references public.usuarios(id) on delete cascade,
  grupo_id        uuid references public.grupos(id) on delete cascade,
  nombre          text not null,
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  motivo_rechazo  text,
  resuelta_por    uuid references public.usuarios(id),
  resuelta_en     timestamptz,
  created_at      timestamptz not null default now(),
  constraint solicitudes_nombre_largo check (char_length(nombre) between 2 and 80)
);

create index if not exists idx_solicitudes_inst_estado on public.solicitudes (institucion_id, estado, created_at desc);
create index if not exists idx_solicitudes_solicitante on public.solicitudes (solicitante_id, created_at desc);

-- No se repite la misma solicitud pendiente (mismo curso y nombre).
create unique index if not exists uq_solicitud_pendiente
  on public.solicitudes (grupo_id, lower(nombre)) where estado = 'pendiente';

alter table public.solicitudes enable row level security;

-- Ve las solicitudes: el administrador (todas las de su institución) y cada solicitante (las suyas).
drop policy if exists solicitudes_select on public.solicitudes;
create policy solicitudes_select on public.solicitudes for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (app.mi_rol() = 'administrador' or solicitante_id = (select auth.uid()))
);

-- Crea: solo un responsable, a su nombre, en estado pendiente y para un curso suyo.
drop policy if exists solicitudes_insert on public.solicitudes;
create policy solicitudes_insert on public.solicitudes for insert to authenticated
with check (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and solicitante_id = (select auth.uid())
  and estado = 'pendiente'
  and tipo = 'asignatura'
  and grupo_id is not null
  and (app.soy_responsable_de(grupo_id) or app.enseno_en_grupo(grupo_id))
);

-- El solicitante puede cancelar (borrar) una solicitud suya que sigue pendiente.
drop policy if exists solicitudes_delete_propia on public.solicitudes;
create policy solicitudes_delete_propia on public.solicitudes for delete to authenticated
using (solicitante_id = (select auth.uid()) and estado = 'pendiente');

-- No hay política de update: solo se resuelven con resolver_solicitud().
revoke all on public.solicitudes from anon;

-- ───────────── resolver: solo el administrador ─────────────

create or replace function public.resolver_solicitud(p_id uuid, p_aprobar boolean, p_motivo text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.solicitudes;
  v_asignatura uuid;
begin
  if app.mi_rol() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede resolver solicitudes.' using errcode = '42501';
  end if;

  select * into s from public.solicitudes
  where id = p_id and institucion_id = app.mi_institucion()
  for update;

  if not found then
    raise exception 'La solicitud no existe.' using errcode = 'P0002';
  end if;

  if s.estado <> 'pendiente' then
    raise exception 'Esta solicitud ya fue resuelta.' using errcode = '23514';
  end if;

  if p_aprobar then
    begin
      insert into public.asignaturas (institucion_id, grupo_id, nombre, responsable_id)
      values (s.institucion_id, s.grupo_id, s.nombre, s.solicitante_id)
      returning id into v_asignatura;
    exception when unique_violation then
      raise exception 'Ya existe una asignatura con ese nombre en el curso.' using errcode = '23505';
    end;
  end if;

  update public.solicitudes
  set estado         = case when p_aprobar then 'aprobada' else 'rechazada' end,
      motivo_rechazo = case when p_aprobar then null else nullif(trim(coalesce(p_motivo, '')), '') end,
      resuelta_por   = (select auth.uid()),
      resuelta_en    = now()
  where id = p_id;

  return v_asignatura;
end;
$$;

revoke all on function public.resolver_solicitud(uuid, boolean, text) from public, anon;
grant execute on function public.resolver_solicitud(uuid, boolean, text) to authenticated;


-- ════════════════════════ migrations/20261112_11_solicitudes_consultas.sql ════════════════════════

-- Solicitudes — el profesor también puede enviar un MENSAJE al administrador y el administrador lo RESPONDE.
--
-- Qué cambia respecto de la migración 10:
--   · tipo 'consulta' (además de 'asignatura'): un asunto + un mensaje sobre un curso. Siempre se elige el
--     curso: un profesor puede dar clases en varios.
--   · estado 'respondida' para las consultas contestadas.
--   · columnas nuevas: `detalle` (el mensaje del profesor) y `respuesta` (lo que contesta el administrador;
--     también guarda el comentario o el motivo al aprobar o rechazar una asignatura).
--   · responder_solicitud(): el administrador contesta una consulta. resolver_solicitud() sigue aprobando o
--     rechazando asignaturas.
--
-- Se puede ejecutar aunque ya hayas ejecutado la migración 10.

alter table public.solicitudes add column if not exists detalle   text;
alter table public.solicitudes add column if not exists respuesta text;

-- El motivo de rechazo anterior pasa a ser la respuesta.
update public.solicitudes set respuesta = motivo_rechazo where respuesta is null and motivo_rechazo is not null;

alter table public.solicitudes drop constraint if exists solicitudes_tipo_check;
alter table public.solicitudes add  constraint solicitudes_tipo_check check (tipo in ('asignatura', 'consulta'));

alter table public.solicitudes drop constraint if exists solicitudes_estado_check;
alter table public.solicitudes add  constraint solicitudes_estado_check check (estado in ('pendiente', 'aprobada', 'rechazada', 'respondida'));

alter table public.solicitudes drop constraint if exists solicitudes_detalle_largo;
alter table public.solicitudes add  constraint solicitudes_detalle_largo check (detalle is null or char_length(detalle) <= 600);

alter table public.solicitudes drop constraint if exists solicitudes_respuesta_largo;
alter table public.solicitudes add  constraint solicitudes_respuesta_largo check (respuesta is null or char_length(respuesta) <= 600);

alter table public.solicitudes drop constraint if exists solicitudes_consulta_con_detalle;
alter table public.solicitudes add  constraint solicitudes_consulta_con_detalle
  check (tipo <> 'consulta' or char_length(btrim(coalesce(detalle, ''))) >= 3);

-- La regla "no repetir una solicitud pendiente igual" aplica solo a las de asignatura.
drop index if exists public.uq_solicitud_pendiente;
create unique index uq_solicitud_pendiente
  on public.solicitudes (grupo_id, lower(nombre)) where estado = 'pendiente' and tipo = 'asignatura';

-- Crear: un responsable, a su nombre, pendiente, y siempre para un curso suyo (sea de asignatura o consulta).
drop policy if exists solicitudes_insert on public.solicitudes;
create policy solicitudes_insert on public.solicitudes for insert to authenticated
with check (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and solicitante_id = (select auth.uid())
  and estado = 'pendiente'
  and tipo in ('asignatura', 'consulta')
  and grupo_id is not null
  and respuesta is null
  and (app.soy_responsable_de(grupo_id) or app.enseno_en_grupo(grupo_id))
);

-- ───────────── aprobar o rechazar una asignatura ─────────────

create or replace function public.resolver_solicitud(p_id uuid, p_aprobar boolean, p_motivo text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.solicitudes;
  v_asignatura uuid;
begin
  if app.mi_rol() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede resolver solicitudes.' using errcode = '42501';
  end if;

  select * into s from public.solicitudes
  where id = p_id and institucion_id = app.mi_institucion()
  for update;

  if not found then
    raise exception 'La solicitud no existe.' using errcode = 'P0002';
  end if;

  if s.estado <> 'pendiente' then
    raise exception 'Esta solicitud ya fue resuelta.' using errcode = '23514';
  end if;

  if s.tipo <> 'asignatura' then
    raise exception 'Esta solicitud se responde, no se aprueba ni se rechaza.' using errcode = '23514';
  end if;

  if p_aprobar then
    begin
      insert into public.asignaturas (institucion_id, grupo_id, nombre, responsable_id)
      values (s.institucion_id, s.grupo_id, s.nombre, s.solicitante_id)
      returning id into v_asignatura;
    exception when unique_violation then
      raise exception 'Ya existe una asignatura con ese nombre en el curso.' using errcode = '23505';
    end;
  end if;

  update public.solicitudes
  set estado         = case when p_aprobar then 'aprobada' else 'rechazada' end,
      respuesta      = nullif(left(btrim(coalesce(p_motivo, '')), 600), ''),
      motivo_rechazo = null,
      resuelta_por   = (select auth.uid()),
      resuelta_en    = now()
  where id = p_id;

  return v_asignatura;
end;
$$;

revoke all on function public.resolver_solicitud(uuid, boolean, text) from public, anon;
grant execute on function public.resolver_solicitud(uuid, boolean, text) to authenticated;

-- ───────────── responder una consulta ─────────────

create or replace function public.responder_solicitud(p_id uuid, p_respuesta text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.solicitudes;
begin
  if app.mi_rol() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede responder solicitudes.' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(p_respuesta, ''))) < 1 then
    raise exception 'Escribe una respuesta.' using errcode = '23514';
  end if;

  select * into s from public.solicitudes
  where id = p_id and institucion_id = app.mi_institucion()
  for update;

  if not found then
    raise exception 'La solicitud no existe.' using errcode = 'P0002';
  end if;

  if s.estado <> 'pendiente' then
    raise exception 'Esta solicitud ya fue resuelta.' using errcode = '23514';
  end if;

  if s.tipo <> 'consulta' then
    raise exception 'Esta solicitud se aprueba o se rechaza, no se responde.' using errcode = '23514';
  end if;

  update public.solicitudes
  set estado       = 'respondida',
      respuesta    = left(btrim(p_respuesta), 600),
      resuelta_por = (select auth.uid()),
      resuelta_en  = now()
  where id = p_id;
end;
$$;

revoke all on function public.responder_solicitud(uuid, text) from public, anon;
grant execute on function public.responder_solicitud(uuid, text) to authenticated;


-- Migración 12 — Verificación de ubicación al registrar asistencia.
--
-- Dos modos (más "off"):
--   proximidad  el alumno debe estar dentro de la sede (radio de cientos de metros
--               alrededor de las coordenadas de la sede).
--   exacta      el alumno debe estar en la sala: a pocos metros del punto donde el
--               profesor inició la clase.
--
-- La regla se guarda en la institución y se COPIA a cada sesión al iniciarla, de modo
-- que cambiar la configuración no altera clases ya abiertas. La validación la hace la
-- Edge Function registrar-asistencia (nunca el navegador).

-- ───────── Configuración de la institución ─────────
alter table public.instituciones
  add column if not exists geo_modo            text not null default 'off',
  add column if not exists sede_lat            double precision,
  add column if not exists sede_lng            double precision,
  add column if not exists radio_proximidad_m  int  not null default 300,
  add column if not exists radio_exacto_m      int  not null default 40;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'instituciones_geo_modo_chk') then
    alter table public.instituciones
      add constraint instituciones_geo_modo_chk check (geo_modo in ('off', 'proximidad', 'exacta'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'instituciones_sede_rango_chk') then
    alter table public.instituciones
      add constraint instituciones_sede_rango_chk check (
        (sede_lat is null or sede_lat between -90 and 90)
        and (sede_lng is null or sede_lng between -180 and 180)
        and ((sede_lat is null) = (sede_lng is null))
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'instituciones_radios_chk') then
    alter table public.instituciones
      add constraint instituciones_radios_chk check (
        radio_proximidad_m between 50 and 5000 and radio_exacto_m between 10 and 200
      );
  end if;
  -- La proximidad necesita saber dónde está la sede.
  if not exists (select 1 from pg_constraint where conname = 'instituciones_proximidad_requiere_sede_chk') then
    alter table public.instituciones
      add constraint instituciones_proximidad_requiere_sede_chk check (
        geo_modo <> 'proximidad' or (sede_lat is not null and sede_lng is not null)
      );
  end if;
end $$;

-- ───────── Regla vigente en cada sesión (copia al iniciarla) ─────────
alter table public.sesiones_asistencia
  add column if not exists geo_modo      text not null default 'off',
  add column if not exists geo_lat       double precision,
  add column if not exists geo_lng       double precision,
  add column if not exists geo_radio_m   int;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sesiones_geo_modo_chk') then
    alter table public.sesiones_asistencia
      add constraint sesiones_geo_modo_chk check (geo_modo in ('off', 'proximidad', 'exacta'));
  end if;
end $$;

-- ───────── Evidencia por asistencia ─────────
-- Solo se guardan la distancia al punto y la precisión del GPS. NO se guardan las
-- coordenadas del alumno: es un dato personal y no hace falta para auditar.
alter table public.asistencias
  add column if not exists geo_distancia_m  real,
  add column if not exists geo_precision_m  real;


-- ════════════════════════ migrations/20261126_13_paleta_institucion.sql ════════════════════════

-- Migración 13 — Paleta de color por institución.
--
-- Cada institución elige los colores de la plataforma (Institución > Apariencia) y todos sus
-- usuarios la ven. Las paletas se definen en el frontend (src/_paletas.scss); aquí solo se guarda
-- el identificador. Para agregar una paleta nueva hay que ampliar este CHECK en una migración nueva.
--
-- Las políticas RLS existentes de instituciones ya cubren la columna: cualquier usuario de la
-- institución la lee (instituciones_select) y solo su administrador la modifica (instituciones_update_admin).

alter table public.instituciones
  add column if not exists paleta text not null default 'lima';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'instituciones_paleta_chk') then
    alter table public.instituciones
      add constraint instituciones_paleta_chk
      check (paleta in ('lima', 'oceano', 'bosque', 'atardecer', 'violeta', 'grafito'));
  end if;
end $$;


-- ════════════════════════ migrations/20261127_14_horarios.sql ════════════════════════

-- Migración 14 — Horarios.
--
-- Una plantilla semanal de bloques (qué asignatura se dicta, en qué curso, qué día y a qué hora) que
-- comparten el responsable (profesor o jefe de área) y los miembros (alumnos o empleados).
--
--   · Bloque regular   : se repite cada semana (fecha is null, dia_semana 1 = lunes … 7 = domingo).
--   · Reposición       : bloque de un solo día (fecha con valor). Sirve para recuperar una clase que no
--                        se dictó en su horario; el responsable puede programarla por su cuenta.
--
-- En instituciones educativas cada bloque apunta a una asignatura de un curso. En las corporativas no hay
-- asignaturas: asignatura_id queda null y el bloque es la jornada del departamento (su jefe de área).
-- El responsable de un bloque no se guarda: sale de la asignatura (o del departamento), así que si el
-- administrador cambia de profesor a una asignatura, el horario sigue al nuevo profesor.
--
-- Tomar asistencia NO depende del horario: el responsable puede abrir una sesión de cualquiera de sus
-- asignaturas en cualquier momento (p. ej. una reposición). El horario solo sugiere la clase que toca.

create table public.bloques_horario (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  grupo_id        uuid not null references public.grupos(id) on delete cascade,
  asignatura_id   uuid references public.asignaturas(id) on delete cascade,
  dia_semana      smallint not null check (dia_semana between 1 and 7),
  hora_inicio     time not null,
  hora_fin        time not null,
  sala            text,
  fecha           date,
  creado_por      uuid references public.usuarios(id) on delete set null,
  created_at      timestamptz not null default now(),
  constraint bloques_horas_validas check (hora_fin > hora_inicio),
  constraint bloques_sala_larga check (sala is null or char_length(sala) <= 40),
  -- una reposición cae en un día concreto: el día de la semana tiene que coincidir con su fecha
  constraint bloques_fecha_coincide_dia check (fecha is null or dia_semana = extract(isodow from fecha))
);

create index idx_bloques_institucion on public.bloques_horario (institucion_id);
create index idx_bloques_grupo       on public.bloques_horario (grupo_id, dia_semana, hora_inicio);
create index idx_bloques_asignatura  on public.bloques_horario (asignatura_id);

-- ───────────────────────── integridad ─────────────────────────
-- · la asignatura pertenece al curso y a la institución del bloque;
-- · el curso no puede tener dos bloques a la vez;
-- · una misma persona no puede estar en dos bloques a la vez.

create or replace function public.validar_bloque_horario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grupo_inst   uuid;
  v_asig_grupo   uuid;
  v_asig_inst    uuid;
  v_responsable  uuid;
begin
  select institucion_id into v_grupo_inst from public.grupos where id = new.grupo_id;
  if v_grupo_inst is null or v_grupo_inst <> new.institucion_id then
    raise exception 'El curso no pertenece a esta institución.' using errcode = '23514';
  end if;

  if new.asignatura_id is not null then
    select grupo_id, institucion_id, responsable_id
      into v_asig_grupo, v_asig_inst, v_responsable
      from public.asignaturas where id = new.asignatura_id;
    if v_asig_grupo is null or v_asig_grupo <> new.grupo_id or v_asig_inst <> new.institucion_id then
      raise exception 'La asignatura no pertenece a ese curso.' using errcode = '23514';
    end if;
  else
    select responsable_id into v_responsable from public.grupos where id = new.grupo_id;
  end if;

  -- El curso no puede estar en dos clases a la vez (un bloque regular choca con otro regular del mismo día
  -- y con una reposición de esa fecha; dos reposiciones chocan si son de la misma fecha).
  if exists (
    select 1 from public.bloques_horario b
    where b.id <> new.id
      and b.grupo_id = new.grupo_id
      and b.dia_semana = new.dia_semana
      and (b.fecha is null or new.fecha is null or b.fecha = new.fecha)
      and b.hora_inicio < new.hora_fin and new.hora_inicio < b.hora_fin
  ) then
    raise exception 'El curso ya tiene otra clase en ese horario.' using errcode = '23514';
  end if;

  -- La misma persona no puede estar en dos clases a la vez, ni siquiera en cursos distintos.
  if v_responsable is not null and exists (
    select 1 from public.bloques_horario b
    left join public.asignaturas a on a.id = b.asignatura_id
    left join public.grupos g on g.id = b.grupo_id
    where b.id <> new.id
      and b.institucion_id = new.institucion_id
      and coalesce(a.responsable_id, g.responsable_id) = v_responsable
      and b.dia_semana = new.dia_semana
      and (b.fecha is null or new.fecha is null or b.fecha = new.fecha)
      and b.hora_inicio < new.hora_fin and new.hora_inicio < b.hora_fin
  ) then
    raise exception 'El responsable ya tiene otra clase en ese horario.' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validar_bloque_horario on public.bloques_horario;

create trigger trg_validar_bloque_horario
  before insert or update on public.bloques_horario
  for each row
  execute function public.validar_bloque_horario();

-- ───────────────────────── función helper: ¿el bloque es mío? ─────────────────────────

create or replace function app.soy_responsable_de_bloque(p_grupo uuid, p_asignatura uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_asignatura is not null then app.soy_responsable_de_asignatura(p_asignatura)
    else app.soy_responsable_de(p_grupo)
  end
$$;

revoke all on function app.soy_responsable_de_bloque(uuid, uuid) from public, anon;
grant execute on function app.soy_responsable_de_bloque(uuid, uuid) to authenticated;

-- ───────────────────────── RLS ─────────────────────────
-- Lee: el administrador (todo), cada responsable (sus bloques) y los miembros del curso.
-- Escribe: el administrador arma la plantilla; el responsable solo programa o quita reposiciones propias.

alter table public.bloques_horario enable row level security;

create policy bloques_select on public.bloques_horario for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de_bloque(grupo_id, asignatura_id))
    or (app.mi_rol() = 'miembro' and grupo_id = app.mi_grupo())
  )
);

create policy bloques_admin_write on public.bloques_horario for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

create policy bloques_responsable_insert on public.bloques_horario for insert to authenticated
with check (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and fecha is not null
  and app.soy_responsable_de_bloque(grupo_id, asignatura_id)
);

create policy bloques_responsable_delete on public.bloques_horario for delete to authenticated
using (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and fecha is not null
  and app.soy_responsable_de_bloque(grupo_id, asignatura_id)
);

revoke all on public.bloques_horario from anon;


-- ════════════════════════ migrations/20261128_15_calendario_academico.sql ════════════════════════

-- Migración 15 — Calendario académico, planificación de clases y asistencia mínima.
-- ═══════════════════════════════════════════════════════════════════════════

--
--   · periodos_academicos : el semestre (o trimestre, o año) de la institución: fecha de inicio y cuántas
--                           semanas dura (p. ej. 18). Sirve para numerar las semanas y para saber cuántas
--                           clases tiene un ramo en total.
--   · dias_no_lectivos    : feriados, suspensiones y recesos. Ese día no hay clases, así que no cuenta en el
--                           total de clases ni como inasistencia.
--   · planificaciones_clase: qué se va a hacer en cada clase (tema, actividad, evaluación). La completa el
--                           responsable de la asignatura (o el administrador) y la leen los miembros del curso.
--   · asistencia_minima   : % de asistencia que exige la institución (por defecto 70) y, si hace falta, uno
--                           distinto por asignatura. Con él se calcula cuántas faltas le quedan a cada alumno.
--
-- Tomar asistencia sigue sin depender del calendario: el calendario solo ordena y explica el total.

-- ───────────────────────── asistencia mínima ─────────────────────────

alter table public.instituciones
  add column asistencia_minima smallint default 70
  check (asistencia_minima is null or asistencia_minima between 1 and 100);

alter table public.asignaturas
  add column asistencia_minima smallint
  check (asistencia_minima is null or asistencia_minima between 1 and 100);

comment on column public.instituciones.asistencia_minima is
  '% de asistencia exigido (null = no se exige). Las asignaturas pueden tener uno propio.';
comment on column public.asignaturas.asistencia_minima is
  '% de asistencia exigido en esta asignatura; null = el de la institución.';

-- ───────────────────────── periodos_academicos ─────────────────────────

create table public.periodos_academicos (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  nombre          text not null check (char_length(btrim(nombre)) between 1 and 60),
  fecha_inicio    date not null,
  semanas         smallint not null check (semanas between 1 and 60),
  created_at      timestamptz not null default now()
);

create index idx_periodos_institucion on public.periodos_academicos (institucion_id, fecha_inicio);

-- Dos períodos de una misma institución no pueden superponerse. El último día es
-- fecha_inicio + semanas × 7 − 1.
create or replace function public.validar_periodo_academico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.periodos_academicos p
    where p.id <> new.id
      and p.institucion_id = new.institucion_id
      and p.fecha_inicio <= new.fecha_inicio + new.semanas * 7 - 1
      and new.fecha_inicio <= p.fecha_inicio + p.semanas * 7 - 1
  ) then
    raise exception 'Ese período se superpone con otro período académico.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validar_periodo_academico on public.periodos_academicos;

create trigger trg_validar_periodo_academico
  before insert or update on public.periodos_academicos
  for each row
  execute function public.validar_periodo_academico();

-- ───────────────────────── dias_no_lectivos ─────────────────────────

create table public.dias_no_lectivos (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  fecha           date not null,
  nombre          text not null check (char_length(btrim(nombre)) between 1 and 80),
  tipo            text not null default 'feriado' check (tipo in ('feriado', 'suspension', 'receso')),
  created_at      timestamptz not null default now(),
  unique (institucion_id, fecha)
);

-- ───────────────────────── planificaciones_clase ─────────────────────────

create table public.planificaciones_clase (
  id              uuid primary key default gen_random_uuid(),
  institucion_id  uuid not null references public.instituciones(id) on delete cascade,
  grupo_id        uuid not null references public.grupos(id) on delete cascade,
  asignatura_id   uuid references public.asignaturas(id) on delete cascade,
  fecha           date not null,
  tipo            text not null default 'clase' check (tipo in ('clase', 'evaluacion', 'actividad')),
  tema            text not null check (char_length(btrim(tema)) between 1 and 160),
  detalle         text check (detalle is null or char_length(detalle) <= 1000),
  creado_por      uuid references public.usuarios(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Una planificación por clase y día: una por asignatura (educativa) o una por departamento (empresa).
create unique index uq_planificacion_asignatura on public.planificaciones_clase (asignatura_id, fecha)
  where asignatura_id is not null;
create unique index uq_planificacion_grupo on public.planificaciones_clase (grupo_id, fecha)
  where asignatura_id is null;
create index idx_planificacion_grupo_fecha on public.planificaciones_clase (grupo_id, fecha);

create or replace function public.validar_planificacion_clase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grupo_inst uuid;
  v_asig_grupo uuid;
  v_asig_inst  uuid;
begin
  select institucion_id into v_grupo_inst from public.grupos where id = new.grupo_id;
  if v_grupo_inst is null or v_grupo_inst <> new.institucion_id then
    raise exception 'El curso no pertenece a esta institución.' using errcode = '23514';
  end if;

  if new.asignatura_id is not null then
    select grupo_id, institucion_id into v_asig_grupo, v_asig_inst
      from public.asignaturas where id = new.asignatura_id;
    if v_asig_grupo is null or v_asig_grupo <> new.grupo_id or v_asig_inst <> new.institucion_id then
      raise exception 'La asignatura no pertenece a ese curso.' using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validar_planificacion_clase on public.planificaciones_clase;

create trigger trg_validar_planificacion_clase
  before insert or update on public.planificaciones_clase
  for each row
  execute function public.validar_planificacion_clase();

-- ───────────────────────── RLS ─────────────────────────
-- Períodos y días sin clases: los lee cualquiera de la institución, los edita el administrador.
-- Planificaciones: las lee el administrador, el responsable de la clase y los miembros del curso;
-- las escribe el administrador o el responsable de esa clase.

alter table public.periodos_academicos  enable row level security;
alter table public.dias_no_lectivos     enable row level security;
alter table public.planificaciones_clase enable row level security;

create policy periodos_select on public.periodos_academicos for select to authenticated
using (institucion_id = app.mi_institucion());

create policy periodos_admin_write on public.periodos_academicos for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

create policy dias_select on public.dias_no_lectivos for select to authenticated
using (institucion_id = app.mi_institucion());

create policy dias_admin_write on public.dias_no_lectivos for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

create policy planificacion_select on public.planificaciones_clase for select to authenticated
using (
  institucion_id = app.mi_institucion()
  and (
    app.mi_rol() = 'administrador'
    or (app.mi_rol() = 'responsable' and app.soy_responsable_de_bloque(grupo_id, asignatura_id))
    or (app.mi_rol() = 'miembro' and grupo_id = app.mi_grupo())
  )
);

create policy planificacion_admin_write on public.planificaciones_clase for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

create policy planificacion_responsable_write on public.planificaciones_clase for all to authenticated
using (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and app.soy_responsable_de_bloque(grupo_id, asignatura_id)
)
with check (
  institucion_id = app.mi_institucion()
  and app.mi_rol() = 'responsable'
  and app.soy_responsable_de_bloque(grupo_id, asignatura_id)
);

revoke all on public.periodos_academicos   from anon;
revoke all on public.dias_no_lectivos      from anon;
revoke all on public.planificaciones_clase from anon;


-- ════════════════════════ migrations/20261129_16_carga_masiva_horarios.sql ════════════════════════

-- Migración 16 — Carga masiva de horarios.
--
-- El horario se arma desde un archivo (Excel/CSV) con una fila por clase de la semana, para todos los
-- profesores a la vez, y se vuelve a cargar al empezar cada semestre. Esta función lo guarda TODO o NADA:
--
--   · si p_reemplazar es verdadero, primero borra el horario semanal de la institución (las reposiciones, que
--     tienen fecha, se conservan);
--   · crea las asignaturas que todavía no existen en el curso y cambia el profesor de las que ya existen cuando
--     el archivo indica otro;
--   · inserta cada clase pasando por las mismas reglas de siempre (validar_bloque_horario: un curso o un
--     profesor no pueden estar en dos clases a la vez).
--
-- Si cualquier fila falla, se deshace todo (incluido el borrado) y el mensaje dice qué fila fue. La pantalla ya
-- revisó el archivo antes de llamar aquí, así que este camino es la red de seguridad, no el filtro principal.
-- Solo la usa el administrador.

create or replace function public.cargar_horario_masivo(p_bloques jsonb, p_reemplazar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inst        uuid := app.mi_institucion();
  v_item        jsonb;
  v_n           integer := 0;
  v_borrados    integer := 0;
  v_creadas     integer := 0;
  v_cambios     integer := 0;
  v_grupo       uuid;
  v_asig        uuid;
  v_nombre      text;
  v_resp        uuid;
  v_resp_actual uuid;
begin
  if app.mi_rol() is distinct from 'administrador' then
    raise exception 'Solo el administrador puede cargar horarios.' using errcode = '42501';
  end if;

  if p_bloques is null or jsonb_typeof(p_bloques) <> 'array' or jsonb_array_length(p_bloques) = 0 then
    raise exception 'No hay clases para cargar.' using errcode = '23514';
  end if;

  if jsonb_array_length(p_bloques) > 3000 then
    raise exception 'El archivo tiene demasiadas clases: divídelo en partes de hasta 3000.' using errcode = '23514';
  end if;

  if p_reemplazar then
    delete from public.bloques_horario where institucion_id = v_inst and fecha is null;
    get diagnostics v_borrados = row_count;
  end if;

  for v_item in select value from jsonb_array_elements(p_bloques) loop
    v_n := v_n + 1;

    begin
      v_grupo  := (v_item ->> 'grupo_id')::uuid;
      v_asig   := nullif(v_item ->> 'asignatura_id', '')::uuid;
      v_nombre := nullif(btrim(coalesce(v_item ->> 'asignatura_nombre', '')), '');
      v_resp   := nullif(v_item ->> 'responsable_id', '')::uuid;

      -- La asignatura se identifica por id o, si es nueva, por su nombre dentro del curso.
      if v_asig is null and v_nombre is not null then
        select id, responsable_id into v_asig, v_resp_actual
        from public.asignaturas
        where grupo_id = v_grupo and institucion_id = v_inst and lower(nombre) = lower(v_nombre);

        if v_asig is null then
          insert into public.asignaturas (institucion_id, grupo_id, nombre, responsable_id)
          values (v_inst, v_grupo, v_nombre, v_resp)
          returning id into v_asig;
          v_creadas := v_creadas + 1;
          v_resp_actual := v_resp;
        end if;
      elsif v_asig is not null then
        select responsable_id into v_resp_actual
        from public.asignaturas where id = v_asig and institucion_id = v_inst;
      end if;

      if v_asig is not null and v_resp is not null and v_resp_actual is distinct from v_resp then
        update public.asignaturas set responsable_id = v_resp where id = v_asig and institucion_id = v_inst;
        v_cambios := v_cambios + 1;
      end if;

      insert into public.bloques_horario (institucion_id, grupo_id, asignatura_id, dia_semana, hora_inicio, hora_fin, sala, fecha, creado_por)
      values (
        v_inst,
        v_grupo,
        v_asig,
        (v_item ->> 'dia_semana')::smallint,
        (v_item ->> 'hora_inicio')::time,
        (v_item ->> 'hora_fin')::time,
        nullif(btrim(coalesce(v_item ->> 'sala', '')), ''),
        null,
        (select auth.uid())
      );
    exception when others then
      -- se conserva el código del error original (así la pantalla lo traduce igual que al guardar a mano)
      raise exception 'Fila %: %', v_n, sqlerrm using errcode = sqlstate;
    end;
  end loop;

  return jsonb_build_object(
    'clases', v_n,
    'borradas', v_borrados,
    'asignaturas_creadas', v_creadas,
    'profesores_cambiados', v_cambios
  );
end;
$$;

revoke all on function public.cargar_horario_masivo(jsonb, boolean) from public, anon;
grant execute on function public.cargar_horario_masivo(jsonb, boolean) to authenticated;

-- ════════════════════════ migrations/20261130_17_asistencia_manual.sql ════════════════════════
-- Migración 17 — Asistencia manual.
--
-- El profesor (o jefe de área) de una clase, o un administrador, puede marcar como presente a alguien
-- que no pudo escanear (sin batería, falla del GPS o de la cámara, etc.). Siempre con un motivo, y
-- queda registrado quién lo hizo. Se puede usar durante la clase o después, para corregir.
--
-- Se puede ejecutar más de una vez.

alter table public.asistencias add column if not exists motivo_manual text;
alter table public.asistencias add column if not exists registrada_por uuid references public.usuarios(id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'asistencias_motivo_manual_chk') then
    alter table public.asistencias
      add constraint asistencias_motivo_manual_chk check (
        origen <> 'manual' or (motivo_manual is not null and char_length(btrim(motivo_manual)) between 3 and 300)
      );
  end if;
end $$;

-- Errores propios (código RM0xx): su mensaje es apto para mostrarse tal cual en la app.
create or replace function public.registrar_asistencia_manual(
  p_sesion_id uuid,
  p_usuario_id uuid,
  p_estado text,
  p_motivo text
) returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_llamador public.usuarios%rowtype;
  v_sesion public.sesiones_asistencia%rowtype;
  v_persona public.usuarios%rowtype;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_puede boolean;
  v_id uuid;
  v_registrado timestamptz;
begin
  select * into v_llamador from public.usuarios where id = auth.uid() and activo;
  if not found then
    raise exception 'Tu sesión no es válida. Vuelve a iniciar sesión.' using errcode = 'RM001';
  end if;

  select * into v_sesion from public.sesiones_asistencia where id = p_sesion_id and institucion_id = v_llamador.institucion_id;
  if not found then
    raise exception 'La clase no existe o no pertenece a tu institución.' using errcode = 'RM002';
  end if;

  -- Puede: un administrador de la institución, quien inició la clase, o el responsable del curso o de la asignatura.
  v_puede := v_llamador.rol = 'administrador'
    or v_sesion.creada_por = v_llamador.id
    or exists (select 1 from public.grupos g where g.id = v_sesion.grupo_id and g.responsable_id = v_llamador.id)
    or (v_sesion.asignatura_id is not null
        and exists (select 1 from public.asignaturas a where a.id = v_sesion.asignatura_id and a.responsable_id = v_llamador.id));
  if not v_puede then
    raise exception 'Solo quien está a cargo de esta clase o un administrador puede registrar asistencia manual.' using errcode = 'RM001';
  end if;

  select * into v_persona from public.usuarios
  where id = p_usuario_id and institucion_id = v_llamador.institucion_id and grupo_id = v_sesion.grupo_id and rol = 'miembro' and activo;
  if not found then
    raise exception 'Esa persona no pertenece a este curso o departamento.' using errcode = 'RM003';
  end if;

  if p_estado not in ('puntual', 'tardanza') then
    raise exception 'Elige si llegó a tiempo o con tardanza.' using errcode = 'RM004';
  end if;

  if char_length(v_motivo) < 3 or char_length(v_motivo) > 300 then
    raise exception 'Escribe el motivo (entre 3 y 300 caracteres).' using errcode = 'RM004';
  end if;

  insert into public.asistencias
    (institucion_id, sesion_id, grupo_id, asignatura_id, usuario_id, estado, origen, motivo_manual, registrada_por)
  values
    (v_sesion.institucion_id, v_sesion.id, v_sesion.grupo_id, v_sesion.asignatura_id, v_persona.id, p_estado, 'manual', v_motivo, v_llamador.id)
  on conflict (sesion_id, usuario_id) do nothing
  returning id, registrado_en into v_id, v_registrado;

  if v_id is null then
    raise exception 'Esta persona ya tiene su asistencia registrada en esta clase.' using errcode = 'RM005';
  end if;

  insert into public.auditoria (institucion_id, usuario_id, evento, detalle)
  values (
    v_sesion.institucion_id, v_llamador.id, 'asistencia_manual',
    jsonb_build_object('sesion_id', v_sesion.id, 'persona_id', v_persona.id, 'estado', p_estado, 'motivo', v_motivo)
  );

  return json_build_object('id', v_id, 'registrado_en', v_registrado, 'estado', p_estado);
end;
$$;

revoke all on function public.registrar_asistencia_manual(uuid, uuid, text, text) from public, anon;
grant execute on function public.registrar_asistencia_manual(uuid, uuid, text, text) to authenticated;

-- ════════════════════════ migrations/20261130_18_sedes_y_horarios_qr.sql ════════════════════════
-- Migración 18 — Sedes con nombre y dirección (varias por institución) y QR automático por horario.
--
-- 1. sedes: cada institución (colegio o empresa) define una o más sedes con nombre, dirección,
--    coordenadas y radio. En modo proximidad basta con estar en CUALQUIERA de sus sedes activas.
--    Reemplaza a instituciones.sede_lat / sede_lng (que se migran como primera sede y quedan sin uso).
-- 2. horarios_qr (solo empresas): a la hora programada se abre sola una jornada por departamento,
--    con un único QR para toda la empresa; cada empleado queda en su propio departamento.
-- 3. pantallas_qr: enlaces secretos para la pantalla fija de la entrada (tablet o TV), que muestra
--    el QR sin iniciar sesión. Solo se guarda el hash de la clave.
--
-- Se puede ejecutar más de una vez.

-- ───────────────────────── 1. Sedes ─────────────────────────
create table if not exists public.sedes (
  id             uuid primary key default gen_random_uuid(),
  institucion_id uuid not null references public.instituciones(id) on delete cascade,
  nombre         text not null check (char_length(btrim(nombre)) between 2 and 80),
  direccion      text check (direccion is null or char_length(direccion) <= 200),
  lat            double precision not null check (lat between -90 and 90),
  lng            double precision not null check (lng between -180 and 180),
  radio_m        int not null default 300 check (radio_m between 50 and 5000),
  activa         boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists idx_sedes_institucion on public.sedes (institucion_id);

alter table public.sedes enable row level security;

drop policy if exists sedes_select on public.sedes;
create policy sedes_select on public.sedes for select to authenticated
using (institucion_id = app.mi_institucion());

drop policy if exists sedes_admin_write on public.sedes;
create policy sedes_admin_write on public.sedes for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

grant select, insert, update, delete on public.sedes to authenticated;

-- La sede que hubiera en instituciones pasa a ser la primera sede (solo si la institución aún no tiene sedes).
insert into public.sedes (institucion_id, nombre, direccion, lat, lng, radio_m)
select i.id,
       case when abs(i.sede_lat - (-33.4489437)) < 0.0005 and abs(i.sede_lng - (-70.6700844)) < 0.0005
            then 'Duoc UC · Sede Alameda' else 'Sede principal' end,
       case when abs(i.sede_lat - (-33.4489437)) < 0.0005 and abs(i.sede_lng - (-70.6700844)) < 0.0005
            then 'Av. España 8, Santiago' else null end,
       i.sede_lat, i.sede_lng, coalesce(i.radio_proximidad_m, 300)
from public.instituciones i
where i.sede_lat is not null and i.sede_lng is not null
  and not exists (select 1 from public.sedes s where s.institucion_id = i.id);

-- Las sedes ahora viven en su propia tabla: el modo proximidad ya no exige sede_lat/sede_lng.
alter table public.instituciones drop constraint if exists instituciones_proximidad_requiere_sede_chk;

-- ───────────────────────── 2. Horarios de QR automático ─────────────────────────
create table if not exists public.horarios_qr (
  id             uuid primary key default gen_random_uuid(),
  institucion_id uuid not null references public.instituciones(id) on delete cascade,
  nombre         text not null check (char_length(btrim(nombre)) between 2 and 60),
  -- Días de la semana ISO: 1 = lunes … 7 = domingo
  dias           smallint[] not null check (cardinality(dias) between 1 and 7 and dias <@ array[1,2,3,4,5,6,7]::smallint[]),
  hora_inicio    time not null,
  duracion_min   int not null check (duracion_min between 5 and 720),
  tolerancia_min int not null default 10 check (tolerancia_min between 0 and 120),
  -- Sede donde está la pantalla; null = vale cualquier sede activa de la institución.
  sede_id        uuid references public.sedes(id) on delete set null,
  activo         boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists idx_horarios_qr_institucion on public.horarios_qr (institucion_id);

alter table public.horarios_qr enable row level security;

drop policy if exists horarios_qr_admin on public.horarios_qr;
create policy horarios_qr_admin on public.horarios_qr for all to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

grant select, insert, update, delete on public.horarios_qr to authenticated;

-- Cada jornada abierta por un horario queda marcada con el horario y el día (una por departamento).
alter table public.sesiones_asistencia add column if not exists horario_id uuid references public.horarios_qr(id) on delete set null;
alter table public.sesiones_asistencia add column if not exists ocurrencia date;
-- Zonas permitidas copiadas al abrir la clase (proximidad con varias sedes).
alter table public.sesiones_asistencia add column if not exists geo_zonas jsonb;

create unique index if not exists uq_sesion_horario_ocurrencia_grupo
  on public.sesiones_asistencia (horario_id, ocurrencia, grupo_id)
  where horario_id is not null;

-- ───────────────────────── 3. Pantallas de QR ─────────────────────────
create table if not exists public.pantallas_qr (
  id             uuid primary key default gen_random_uuid(),
  institucion_id uuid not null references public.instituciones(id) on delete cascade,
  nombre         text not null check (char_length(btrim(nombre)) between 2 and 60),
  clave_hash     text not null unique,
  activa         boolean not null default true,
  creada_por     uuid not null references public.usuarios(id),
  ultimo_uso     timestamptz,
  created_at     timestamptz not null default now()
);

alter table public.pantallas_qr enable row level security;

-- El administrador las ve, las desactiva o las borra; se crean solo con crear_pantalla_qr().
drop policy if exists pantallas_qr_admin_select on public.pantallas_qr;
create policy pantallas_qr_admin_select on public.pantallas_qr for select to authenticated
using (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

drop policy if exists pantallas_qr_admin_update on public.pantallas_qr;
create policy pantallas_qr_admin_update on public.pantallas_qr for update to authenticated
using      (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador')
with check (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

drop policy if exists pantallas_qr_admin_delete on public.pantallas_qr;
create policy pantallas_qr_admin_delete on public.pantallas_qr for delete to authenticated
using (institucion_id = app.mi_institucion() and app.mi_rol() = 'administrador');

-- clave_hash nunca se entrega al navegador: se quitan los permisos por defecto de Supabase y se
-- conceden solo columna por columna (un revoke de columna no sirve si la tabla entera tiene permiso).
revoke all on public.pantallas_qr from anon, authenticated;
grant select (id, institucion_id, nombre, activa, creada_por, ultimo_uso, created_at) on public.pantallas_qr to authenticated;
grant update (nombre, activa) on public.pantallas_qr to authenticated;
grant delete on public.pantallas_qr to authenticated;

-- Crea una pantalla y devuelve su clave UNA sola vez (en la base queda solo el hash).
create or replace function public.crear_pantalla_qr(p_nombre text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_llamador public.usuarios%rowtype;
  v_tipo text;
  v_clave text;
  v_id uuid;
  v_nombre text := btrim(coalesce(p_nombre, ''));
begin
  select * into v_llamador from public.usuarios where id = auth.uid() and activo;
  if not found or v_llamador.rol <> 'administrador' then
    raise exception 'Solo un administrador puede crear pantallas de QR.' using errcode = 'RM001';
  end if;

  select tipo into v_tipo from public.instituciones where id = v_llamador.institucion_id;
  if v_tipo <> 'corporativa' then
    raise exception 'El QR automático por horario es solo para empresas.' using errcode = 'RM006';
  end if;

  if char_length(v_nombre) < 2 or char_length(v_nombre) > 60 then
    raise exception 'Escribe un nombre para la pantalla (entre 2 y 60 caracteres).' using errcode = 'RM004';
  end if;

  v_clave := encode(extensions.gen_random_bytes(24), 'hex');

  insert into public.pantallas_qr (institucion_id, nombre, clave_hash, creada_por)
  values (v_llamador.institucion_id, v_nombre, encode(extensions.digest(v_clave, 'sha256'), 'hex'), v_llamador.id)
  returning id into v_id;

  insert into public.auditoria (institucion_id, usuario_id, evento, detalle)
  values (v_llamador.institucion_id, v_llamador.id, 'pantalla_qr_creada', jsonb_build_object('pantalla_id', v_id, 'nombre', v_nombre));

  return json_build_object('id', v_id, 'clave', v_clave);
end;
$$;

revoke all on function public.crear_pantalla_qr(text) from public, anon;
grant execute on function public.crear_pantalla_qr(text) to authenticated;
