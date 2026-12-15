-- =============================================================================
-- 0055_poblacion_clientes.sql · Código postal y población del alumno
--
--   Dos campos opcionales en la ficha del alumno, además de la dirección, para saber de
--   dónde viene la gente (Estadísticas → "¿De dónde vienen los alumnos?").
--   · Los rellena recepción en la ficha o el propio alumno desde "Mi perfil" (el trigger de
--     autoedición de 0025 solo bloquea nombre, DNI, alta/baja, etc.: estos los deja cambiar).
--   · Vacíos por defecto: las fichas que ya hay no cambian.
--   Idempotente: se puede ejecutar varias veces.
-- =============================================================================

alter table public.clientes add column if not exists codigo_postal text not null default '';
alter table public.clientes add column if not exists poblacion     text not null default '';

do $$ begin
  alter table public.clientes add constraint clientes_codigo_postal_corto check (char_length(codigo_postal) <= 10);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.clientes add constraint clientes_poblacion_corta check (char_length(poblacion) <= 80);
exception when duplicate_object then null; end $$;

comment on column public.clientes.codigo_postal is 'Opcional. Código postal del domicilio (para las estadísticas de procedencia).';
comment on column public.clientes.poblacion is 'Opcional. Población del domicilio (para las estadísticas de procedencia).';
