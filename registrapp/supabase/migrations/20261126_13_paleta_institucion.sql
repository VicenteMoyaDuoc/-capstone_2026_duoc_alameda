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
