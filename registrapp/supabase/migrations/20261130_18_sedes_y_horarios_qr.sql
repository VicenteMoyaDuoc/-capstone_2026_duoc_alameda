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
