-- Registrapp — Historial de asistencia de ejemplo (requiere las migraciones 14 y 15 y setup_calendario_demo.sql).
--
-- Para ver los porcentajes de asistencia con datos: crea una sesión ya terminada por cada clase del horario de
-- 4to Medio A, desde el inicio del semestre hasta ayer (sin feriados ni recesos), y registra la asistencia de los
-- alumnos activos de ese curso. Cada alumno tiene su propio nivel, así se ven todos los estados:
--   · miembro1@registrapp.test  ≈ 93 %   (va bien)
--   · miembro2@registrapp.test  ≈ 80 %   (va bien, con algunas faltas)
--   · miembro3@registrapp.test  ≈ 62 %   (bajo el mínimo: ya no alcanza el 70 %)
--   · cualquier otro alumno del curso ≈ 85 %
--
-- Son datos de DEMOSTRACIÓN: aparecerán también en los reportes y en la asistencia de ese curso. Para borrarlos
-- (solo las sesiones creadas por este script), ver el final de este archivo. Se puede ejecutar más de una vez sin
-- duplicar sesiones.
--
-- ANTES de ejecutar: revisa el correo del administrador.

do $$
declare
  -- ───── EDITA ESTA LÍNEA ─────
  v_admin_email text := 'admin@registrapp.test';   -- correo de tu administrador

  v_inst   uuid;
  v_tipo   text;
  v_prof   uuid;
  v_grupo  uuid;
  v_inicio date;
  v_ayer   date := (now() at time zone 'America/Santiago')::date - 1;
begin
  select u.institucion_id into v_inst
  from public.usuarios u
  where lower(u.email) = lower(v_admin_email) and u.rol = 'administrador';

  if v_inst is null then
    raise exception 'No se encontró un administrador con el correo %.', v_admin_email;
  end if;

  select tipo into v_tipo from public.instituciones where id = v_inst;
  if v_tipo <> 'educativa' then
    raise exception 'Este historial de ejemplo es para instituciones educativas.';
  end if;

  select fecha_inicio into v_inicio
  from public.periodos_academicos where institucion_id = v_inst order by fecha_inicio desc limit 1;
  if v_inicio is null then
    raise exception 'Falta el semestre: ejecuta antes setup_calendario_demo.sql.';
  end if;

  select id into v_grupo from public.grupos where institucion_id = v_inst and lower(nombre) = '4to medio a';
  if v_grupo is null then
    raise exception 'Falta el curso 4to Medio A: ejecuta antes setup_horarios_demo.sql.';
  end if;

  select id into v_prof from public.usuarios
  where institucion_id = v_inst and rol = 'responsable' and activo order by created_at limit 1;

  -- ───────────── Sesiones: una por cada clase del horario ─────────────
  insert into public.sesiones_asistencia (institucion_id, grupo_id, asignatura_id, creada_por, inicio, expira_en, cerrada_en, tolerancia_min, qr_ttl_seg)
  select
    v_inst,
    b.grupo_id,
    b.asignatura_id,
    coalesce(a.responsable_id, v_prof),
    (d.fecha + b.hora_inicio) at time zone 'America/Santiago',
    (d.fecha + b.hora_fin)    at time zone 'America/Santiago',
    (d.fecha + b.hora_fin)    at time zone 'America/Santiago',
    10,
    30
  from public.bloques_horario b
  join public.asignaturas a on a.id = b.asignatura_id
  cross join lateral (
    select g::date as fecha
    from generate_series(v_inicio, v_ayer, interval '1 day') as g
    where extract(isodow from g) = b.dia_semana
  ) d
  where b.grupo_id = v_grupo
    and b.fecha is null
    and not exists (select 1 from public.dias_no_lectivos n where n.institucion_id = v_inst and n.fecha = d.fecha)
    and not exists (
      select 1 from public.sesiones_asistencia s
      where s.asignatura_id = b.asignatura_id
        and s.inicio = (d.fecha + b.hora_inicio) at time zone 'America/Santiago'
    );

  -- ───────────── Asistencia de cada alumno activo del curso ─────────────
  insert into public.asistencias (institucion_id, sesion_id, grupo_id, asignatura_id, usuario_id, registrado_en, estado, origen)
  select
    v_inst, s.id, s.grupo_id, s.asignatura_id, u.id,
    s.inicio + (case when t.tarde then interval '14 minutes' else interval '2 minutes' end),
    case when t.tarde then 'tardanza' else 'puntual' end,
    'qr'
  from public.sesiones_asistencia s
  join public.usuarios u on u.grupo_id = s.grupo_id and u.rol = 'miembro' and u.activo and u.created_at <= s.inicio
  cross join lateral (
    select
      abs(hashtext(u.email || s.inicio::text)) % 100 as azar,
      (abs(hashtext(u.email || s.inicio::text || 't')) % 100) < 15 as tarde,
      case lower(u.email)
        when 'miembro1@registrapp.test' then 93
        when 'miembro2@registrapp.test' then 80
        when 'miembro3@registrapp.test' then 62
        else 85
      end as nivel
  ) t
  where s.grupo_id = v_grupo
    and s.cerrada_en < now()
    and t.azar < t.nivel
    and not exists (select 1 from public.asistencias x where x.sesion_id = s.id and x.usuario_id = u.id);

  raise notice 'Historial de asistencia de ejemplo cargado.';
end;
$$;

-- ───────────── Para borrar este historial de ejemplo ─────────────
-- Quita las sesiones del curso 4to Medio A que empezaron desde el inicio del semestre y ya terminaron (sus
-- asistencias se borran con ellas). Ojo: borra también cualquier sesión REAL de ese curso en ese rango.
--
-- delete from public.sesiones_asistencia
-- where grupo_id = (select id from public.grupos where lower(nombre) = '4to medio a' limit 1)
--   and cerrada_en is not null
--   and inicio >= (select fecha_inicio from public.periodos_academicos order by fecha_inicio desc limit 1);
