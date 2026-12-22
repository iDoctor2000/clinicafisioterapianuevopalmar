-- =============================================================================
-- 0058_felicitacion_navidad.sql · Felicitación de Navidad para los alumnos
--
--   Del 24 de diciembre al 6 de enero, al abrir la app, cada alumno ve una vez una felicitación
--   con sus clases del año. Aquí solo se guardan los ajustes (Ajustes → Sorpresas):
--     · navidad_activa: se muestra o no (por defecto, sí).
--     · mensaje_navidad: el texto del centro (vacío = el de por defecto de la app).
--   Sin esta migración la felicitación sale igual, con el mensaje de por defecto; lo que no se
--   puede es cambiar el texto ni desactivarla.
--   Idempotente: se puede ejecutar varias veces.
-- =============================================================================

alter table public.config_centro
  add column if not exists navidad_activa  boolean not null default true,
  add column if not exists mensaje_navidad text not null default '';

do $$ begin
  alter table public.config_centro add constraint config_mensaje_navidad_corto check (char_length(mensaje_navidad) <= 400);
exception when duplicate_object then null; end $$;

comment on column public.config_centro.navidad_activa is 'Felicitación de Navidad a los alumnos del 24/12 al 06/01 (0058).';
comment on column public.config_centro.mensaje_navidad is 'Texto de la felicitación de Navidad. Vacío = el de por defecto de la app (0058).';
