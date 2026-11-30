-- ═══════════════════════════════════════════════════════════════════════════
-- ACTUALIZAR UNA BASE EXISTENTE (migraciones 09 a 12, 17 y 18)
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar TODO este archivo → Run.
-- Se puede ejecutar más de una vez: cada migración revisa lo que ya existe.
-- Si algo falla, no se aplica nada (todo va dentro de una transacción).
--
-- Las migraciones 13 a 16 (paletas, horarios de clases, calendario académico y carga masiva)
-- NO están aquí porque no se pueden repetir: ejecútalas una vez, en orden, si tu base aún no las tiene
-- (ver CAMBIOS-HORARIOS-Y-CALENDARIO.md).
--
-- Para un proyecto NUEVO (vacío) usa setup_nuevo_proyecto.sql, no este archivo.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ─────────────── 20261112_09_reportes_por_asignatura.sql ───────────────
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

-- ─────────────── 20261112_10_solicitudes_asignatura.sql ───────────────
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

-- ─────────────── 20261112_11_solicitudes_consultas.sql ───────────────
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

-- ─────────────── 20261114_12_geolocalizacion.sql ───────────────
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

-- ─────────────── 20261130_17_asistencia_manual.sql ───────────────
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

-- ─────────────── 20261130_18_sedes_y_horarios_qr.sql ───────────────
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

commit;
