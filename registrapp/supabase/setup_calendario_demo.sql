-- Registrapp — Calendario académico de ejemplo (requiere las migraciones 14 y 15).
--
-- Arma, dentro de la institución de tu administrador:
--   · el segundo semestre de 2026: 18 semanas desde el lunes 10 de agosto (hasta el domingo 13 de diciembre)
--   · los feriados legales de Chile de 2026 y la semana de Fiestas Patrias como receso escolar
--   · una asistencia mínima propia en Lenguaje (75 %); el resto usa el 70 % de la institución
--   · la planificación de Matemática (en los tres cursos) y de Lenguaje y Ciencias de 4to Medio A, un tema por
--     clase desde el 2 de noviembre hasta el fin del semestre, con una evaluación cada seis clases
--
-- No crea cuentas. Se puede ejecutar más de una vez sin duplicar nada. Revisa los feriados con el calendario
-- oficial: son los de 2026 al momento de escribir este archivo.
--
-- ANTES de ejecutar: tener aplicadas las migraciones (hasta la 15) y haber cargado el horario
-- (setup_horarios_demo.sql). Revisa el correo del administrador.

do $$
declare
  -- ───── EDITA ESTA LÍNEA ─────
  v_admin_email text := 'admin@registrapp.test';   -- correo de tu administrador

  v_inst  uuid;
  v_tipo  text;
begin
  select u.institucion_id into v_inst
  from public.usuarios u
  where lower(u.email) = lower(v_admin_email) and u.rol = 'administrador';

  if v_inst is null then
    raise exception 'No se encontró un administrador con el correo %.', v_admin_email;
  end if;

  select tipo into v_tipo from public.instituciones where id = v_inst;

  -- ───────────── Semestre ─────────────
  insert into public.periodos_academicos (institucion_id, nombre, fecha_inicio, semanas)
  select v_inst, 'Segundo semestre 2026', date '2026-08-10', 18
  where not exists (select 1 from public.periodos_academicos p where p.institucion_id = v_inst);

  -- ───────────── Feriados y receso ─────────────
  insert into public.dias_no_lectivos (institucion_id, fecha, nombre, tipo)
  select v_inst, f.fecha::date, f.nombre, 'feriado'
  from (values
    ('2026-01-01', 'Año Nuevo'),
    ('2026-04-03', 'Viernes Santo'),
    ('2026-04-04', 'Sábado Santo'),
    ('2026-05-01', 'Día del Trabajo'),
    ('2026-05-21', 'Día de las Glorias Navales'),
    ('2026-06-21', 'Día de los Pueblos Indígenas'),
    ('2026-06-29', 'San Pedro y San Pablo'),
    ('2026-07-16', 'Virgen del Carmen'),
    ('2026-08-15', 'Asunción de la Virgen'),
    ('2026-09-18', 'Independencia Nacional'),
    ('2026-09-19', 'Día de las Glorias del Ejército'),
    ('2026-10-12', 'Encuentro de Dos Mundos'),
    ('2026-10-31', 'Día de las Iglesias Evangélicas'),
    ('2026-11-01', 'Todos los Santos'),
    ('2026-12-08', 'Inmaculada Concepción'),
    ('2026-12-25', 'Navidad')
  ) as f(fecha, nombre)
  on conflict (institucion_id, fecha) do nothing;

  insert into public.dias_no_lectivos (institucion_id, fecha, nombre, tipo)
  select v_inst, d::date, 'Fiestas Patrias (receso escolar)', 'receso'
  from generate_series(date '2026-09-14', date '2026-09-17', interval '1 day') as d
  on conflict (institucion_id, fecha) do nothing;

  if v_tipo = 'corporativa' then
    raise notice 'Calendario de ejemplo cargado (semestre y feriados; las empresas no tienen asignaturas que planificar).';
    return;
  end if;

  -- ───────────── Asistencia mínima propia ─────────────
  update public.asignaturas
  set asistencia_minima = 75
  where institucion_id = v_inst and lower(nombre) = 'lenguaje' and asistencia_minima is null;

  -- ───────────── Planificación ─────────────
  -- Un tema por clase (los días con clase de cada asignatura, sin feriados ni recesos), y cada sexta clase es una prueba.
  insert into public.planificaciones_clase (institucion_id, grupo_id, asignatura_id, fecha, tipo, tema, detalle, creado_por)
  select
    v_inst,
    x.grupo_id,
    x.asignatura_id,
    x.fecha,
    case when x.n % 6 = 0 then 'evaluacion' else 'clase' end,
    case
      when x.n % 6 = 0 then 'Prueba ' || (x.n / 6)
      when lower(x.nombre) = 'matemática' then (array['Función cuadrática', 'Raíces y discriminante', 'Probabilidad condicional', 'Combinatoria', 'Repaso general'])[1 + (x.n - 1) % 5]
      when lower(x.nombre) = 'lenguaje'   then (array['Texto argumentativo', 'Debate en clase', 'Lectura domiciliaria', 'Ensayo breve'])[1 + (x.n - 1) % 4]
      else                                     (array['Ondas', 'Calor y temperatura', 'Laboratorio'])[1 + (x.n - 1) % 3]
    end,
    case when x.n % 6 = 0 then 'Contenidos de las últimas seis clases. Se puede usar calculadora.' end,
    x.responsable_id
  from (
    select f.*, dense_rank() over (partition by f.asignatura_id order by f.fecha) as n
    from (
      select distinct a.grupo_id, a.id as asignatura_id, a.nombre, a.responsable_id, dia.fecha
      from public.asignaturas a
      join public.bloques_horario b on b.asignatura_id = a.id and b.fecha is null
      cross join lateral (
        select g::date as fecha
        from generate_series(date '2026-11-02', date '2026-12-13', interval '1 day') as g
        where extract(isodow from g) = b.dia_semana
      ) dia
      where a.institucion_id = v_inst
        and a.activo
        and (
          lower(a.nombre) = 'matemática'
          or (lower(a.nombre) in ('lenguaje', 'ciencias') and a.grupo_id = (
                select id from public.grupos where institucion_id = v_inst and lower(nombre) = '4to medio a'))
        )
        and not exists (
          select 1 from public.dias_no_lectivos n where n.institucion_id = v_inst and n.fecha = dia.fecha
        )
    ) f
  ) x
  where not exists (
    select 1 from public.planificaciones_clase p where p.asignatura_id = x.asignatura_id and p.fecha = x.fecha
  );

  raise notice 'Calendario de ejemplo cargado.';
end;
$$;
