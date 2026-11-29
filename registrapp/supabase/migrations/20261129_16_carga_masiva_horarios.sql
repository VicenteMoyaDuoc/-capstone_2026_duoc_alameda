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
