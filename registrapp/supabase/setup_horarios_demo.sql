-- Registrapp — Horario de ejemplo (requiere la migración 14).
--
-- Arma, dentro de la institución de tu administrador:
--   · 3 cursos: 4to Medio A, 4to Medio B y 3ro Medio A (se crean los que falten)
--   · Matemática en LOS TRES cursos con el mismo profesor, y Lenguaje en dos: el caso típico que el
--     horario resuelve (un profesor, la misma asignatura, varias secciones)
--   · Ciencias e Historia en algunos cursos, todavía sin profesor asignado
--   · un horario semanal en bloques de 90 minutos, sin choques de curso ni de profesor
--   · una reposición de Matemática ya programada para los próximos días
--
-- No crea cuentas: el profesor es el primer responsable activo de la institución. Se puede ejecutar más
-- de una vez sin duplicar nada. En una institución corporativa arma, en cambio, una jornada de lunes a
-- viernes para cada departamento.
--
-- ANTES de ejecutar: tener aplicadas las migraciones (hasta la 14) y revisar el correo del administrador.

do $$
declare
  -- ───── EDITA ESTA LÍNEA ─────
  v_admin_email text := 'admin@registrapp.test';   -- correo de tu administrador

  v_inst   uuid;
  v_tipo   text;
  v_prof   uuid;
  v_fecha  date;
  v_hoy    date := (now() at time zone 'America/Santiago')::date;
  v_grupo  record;
  v_a      uuid;
  v_b      uuid;
  v_c      uuid;
  g_a      uuid;
  g_b      uuid;
  g_c      uuid;
  v_asig_mat_b uuid;
  d        int;
begin
  select u.institucion_id into v_inst
  from public.usuarios u
  where lower(u.email) = lower(v_admin_email) and u.rol = 'administrador';

  if v_inst is null then
    raise exception 'No se encontró un administrador con el correo %.', v_admin_email;
  end if;

  select tipo into v_tipo from public.instituciones where id = v_inst;

  select id into v_prof
  from public.usuarios
  where institucion_id = v_inst and rol = 'responsable' and activo
  order by created_at
  limit 1;

  -- ───────────── Empresa: una jornada por departamento, de lunes a viernes ─────────────
  if v_tipo = 'corporativa' then
    for v_grupo in select id from public.grupos where institucion_id = v_inst and activo loop
      for d in 1..5 loop
        insert into public.bloques_horario (institucion_id, grupo_id, dia_semana, hora_inicio, hora_fin)
        select v_inst, v_grupo.id, d, '09:00', '18:00'
        where not exists (
          select 1 from public.bloques_horario b
          where b.grupo_id = v_grupo.id and b.dia_semana = d and b.fecha is null and b.asignatura_id is null
        );
      end loop;
    end loop;
    raise notice 'Horario de ejemplo cargado (jornadas de lunes a viernes).';
    return;
  end if;

  if v_prof is null then
    raise exception 'La institución no tiene ningún profesor (responsable) activo: crea uno antes de cargar el horario.';
  end if;

  -- ───────────── Cursos ─────────────
  insert into public.grupos (institucion_id, nombre)
  select v_inst, n from unnest(array['4to Medio A', '4to Medio B', '3ro Medio A']) as n
  where not exists (select 1 from public.grupos g where g.institucion_id = v_inst and lower(g.nombre) = lower(n));

  select id into g_a from public.grupos where institucion_id = v_inst and lower(nombre) = '4to medio a';
  select id into g_b from public.grupos where institucion_id = v_inst and lower(nombre) = '4to medio b';
  select id into g_c from public.grupos where institucion_id = v_inst and lower(nombre) = '3ro medio a';

  -- ───────────── Asignaturas ─────────────
  -- Matemática y Lenguaje las dicta el profesor; Ciencias e Historia quedan sin profesor (se asignan después).
  insert into public.asignaturas (institucion_id, grupo_id, nombre, responsable_id)
  select v_inst, x.grupo, x.nombre, x.prof
  from (values
    (g_a, 'Matemática', v_prof), (g_b, 'Matemática', v_prof), (g_c, 'Matemática', v_prof),
    (g_a, 'Lenguaje',   v_prof), (g_b, 'Lenguaje',   v_prof),
    (g_a, 'Ciencias',   null::uuid), (g_c, 'Ciencias', null::uuid),
    (g_a, 'Historia',   null::uuid), (g_b, 'Historia', null::uuid)
  ) as x(grupo, nombre, prof)
  where not exists (
    select 1 from public.asignaturas a where a.grupo_id = x.grupo and lower(a.nombre) = lower(x.nombre)
  );

  -- ───────────── Bloques de la semana (1 = lunes … 5 = viernes) ─────────────
  insert into public.bloques_horario (institucion_id, grupo_id, asignatura_id, dia_semana, hora_inicio, hora_fin, sala)
  select v_inst, a.grupo_id, a.id, x.dia, x.desde::time, x.hasta::time, x.sala
  from (values
    -- Matemática, 4to Medio A
    ('4to medio a', 'matemática', 1, '08:00', '09:30', '102'),
    ('4to medio a', 'matemática', 4, '08:00', '09:30', '102'),
    -- Matemática, 4to Medio B
    ('4to medio b', 'matemática', 1, '09:45', '11:15', '103'),
    ('4to medio b', 'matemática', 3, '09:45', '11:15', '103'),
    -- Matemática, 3ro Medio A
    ('3ro medio a', 'matemática', 1, '11:30', '13:00', '201'),
    ('3ro medio a', 'matemática', 5, '08:00', '09:30', '201'),
    -- Lenguaje
    ('4to medio a', 'lenguaje', 2, '09:45', '11:15', '102'),
    ('4to medio a', 'lenguaje', 5, '09:45', '11:15', '102'),
    ('4to medio b', 'lenguaje', 2, '08:00', '09:30', '103'),
    ('4to medio b', 'lenguaje', 4, '09:45', '11:15', '103'),
    -- Ciencias e Historia (sin profesor todavía)
    ('4to medio a', 'ciencias', 3, '08:00', '09:30', 'Laboratorio'),
    ('3ro medio a', 'ciencias', 2, '08:00', '09:30', 'Laboratorio'),
    ('4to medio a', 'historia', 4, '11:30', '13:00', '102'),
    ('4to medio b', 'historia', 5, '08:00', '09:30', '103')
  ) as x(curso, asignatura, dia, desde, hasta, sala)
  join public.grupos g on g.institucion_id = v_inst and lower(g.nombre) = x.curso
  join public.asignaturas a on a.grupo_id = g.id and lower(a.nombre) = x.asignatura
  where not exists (
    select 1 from public.bloques_horario b
    where b.grupo_id = g.id and b.asignatura_id = a.id and b.dia_semana = x.dia and b.fecha is null
  );

  -- ───────────── Una reposición ya programada ─────────────
  -- Matemática de 4to Medio B pasado mañana (si cae en fin de semana, el lunes), fuera del horario habitual.
  v_fecha := v_hoy + 2;
  if extract(isodow from v_fecha) = 6 then v_fecha := v_fecha + 2;
  elsif extract(isodow from v_fecha) = 7 then v_fecha := v_fecha + 1;
  end if;

  select a.id into v_asig_mat_b from public.asignaturas a where a.grupo_id = g_b and lower(a.nombre) = 'matemática';

  insert into public.bloques_horario (institucion_id, grupo_id, asignatura_id, dia_semana, hora_inicio, hora_fin, sala, fecha, creado_por)
  select v_inst, g_b, v_asig_mat_b, extract(isodow from v_fecha)::int, '17:30', '19:00', '103', v_fecha, v_prof
  where not exists (
    select 1 from public.bloques_horario b where b.asignatura_id = v_asig_mat_b and b.fecha is not null and b.fecha >= v_hoy
  );

  raise notice 'Horario de ejemplo cargado.';
end;
$$;
