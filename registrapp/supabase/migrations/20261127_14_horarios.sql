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
