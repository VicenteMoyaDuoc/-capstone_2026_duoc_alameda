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
