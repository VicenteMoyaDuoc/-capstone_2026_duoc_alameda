-- Migración 15 — Calendario académico, planificación de clases y asistencia mínima.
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
