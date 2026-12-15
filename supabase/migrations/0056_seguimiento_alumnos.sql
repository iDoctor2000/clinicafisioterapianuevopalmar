-- =============================================================================
-- 0056_seguimiento_alumnos.sql · Seguimiento de los alumnos que dejan de venir
--
--   La app calcula (con los datos que ya hay: reservas y asistencia) qué alumnos con tarifa
--   activa llevan semanas sin venir o faltan sin avisar. Aquí solo se guarda lo que el equipo
--   apunta al ocuparse de ellos:
--     · una nota ("He hablado con ella: vuelve en enero") y
--     · hasta cuándo no hace falta volver a avisar de ese alumno (pausa).
--   Lo ve y lo apunta el equipo que ve/edita a ese alumno. El alumno no lo ve.
--   Idempotente: se puede ejecutar varias veces.
-- =============================================================================

create table if not exists public.seguimientos (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  nota        text not null default '' check (char_length(nota) <= 500),
  -- Hasta este día (incluido) el alumno no sale en la lista de "sin venir". null = sin pausa.
  pausa_hasta date,
  creado_el   timestamptz not null default now(),
  creado_por  uuid references public.trabajadores(id) on delete set null
);
comment on table public.seguimientos is 'Notas del equipo al ocuparse de un alumno que deja de venir, con la pausa del aviso (0056). El alumno no las ve.';
create index if not exists seguimientos_cliente_idx on public.seguimientos (cliente_id, creado_el desc);

alter table public.seguimientos enable row level security;
revoke all on public.seguimientos from public, anon, authenticated;
grant select on public.seguimientos to authenticated;

drop policy if exists seguimientos_leer on public.seguimientos;
create policy seguimientos_leer on public.seguimientos for select to authenticated
  using (public.tiene_permiso('CLIENTES_VER') and public.alcance_cliente(cliente_id));

-- -----------------------------------------------------------------------------
-- Apuntar un seguimiento (nota y/o pausa)
-- -----------------------------------------------------------------------------
create or replace function public.anotar_seguimiento(p_cliente_id uuid, p_nota text, p_pausa_hasta date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_nota text := btrim(coalesce(p_nota, ''));
  v_id   uuid;
begin
  if not (public.tiene_permiso('CLIENTES_EDITAR') and public.alcance_cliente(p_cliente_id)) then
    raise exception 'No tienes permiso para apuntar el seguimiento de este alumno.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.clientes where id = p_cliente_id) then
    raise exception 'El alumno no existe.';
  end if;
  if char_length(v_nota) > 500 then
    raise exception 'La nota es demasiado larga (máximo 500 letras).';
  end if;
  if v_nota = '' and p_pausa_hasta is null then
    raise exception 'Escribe una nota o elige hasta cuándo no avisar.';
  end if;
  if p_pausa_hasta is not null and p_pausa_hasta < public._hoy() then
    raise exception 'La fecha de la pausa ya ha pasado.';
  end if;
  if p_pausa_hasta is not null and p_pausa_hasta > public._hoy() + 366 then
    raise exception 'La pausa no puede durar más de un año.';
  end if;
  insert into public.seguimientos (cliente_id, nota, pausa_hasta, creado_por)
  values (p_cliente_id, v_nota, p_pausa_hasta, public.auth_trabajador_id())
  returning id into v_id;
  perform public._auditar('ANOTAR_SEGUIMIENTO', 'cliente', p_cliente_id::text,
    case when p_pausa_hasta is null then 'Nota de seguimiento' else 'Sin avisar hasta el ' || to_char(p_pausa_hasta, 'DD/MM/YYYY') end);
  return v_id;
end $$;
comment on function public.anotar_seguimiento(uuid, text, date) is 'Apunta una nota de seguimiento de un alumno y, si se indica, deja de avisar de él hasta una fecha (0056).';
revoke all on function public.anotar_seguimiento(uuid, text, date) from public, anon;
grant execute on function public.anotar_seguimiento(uuid, text, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Quitar la pausa: el alumno vuelve a salir en la lista si sigue sin venir (las notas se conservan)
-- -----------------------------------------------------------------------------
create or replace function public.quitar_pausa_seguimiento(p_cliente_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.tiene_permiso('CLIENTES_EDITAR') and public.alcance_cliente(p_cliente_id)) then
    raise exception 'No tienes permiso para apuntar el seguimiento de este alumno.' using errcode = 'insufficient_privilege';
  end if;
  update public.seguimientos set pausa_hasta = null where cliente_id = p_cliente_id and pausa_hasta is not null;
  if found then
    perform public._auditar('ANOTAR_SEGUIMIENTO', 'cliente', p_cliente_id::text, 'Se vuelve a avisar');
  end if;
end $$;
comment on function public.quitar_pausa_seguimiento(uuid) is 'Quita la pausa del aviso de un alumno; sus notas se conservan (0056).';
revoke all on function public.quitar_pausa_seguimiento(uuid) from public, anon;
grant execute on function public.quitar_pausa_seguimiento(uuid) to authenticated;
