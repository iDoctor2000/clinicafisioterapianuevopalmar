-- =============================================================================
-- 0054_cambiar_clase_fija.sql · Horario fijo: cambiar una clase por otra con plaza, en un paso
--
--   Los alumnos de horario fijo quieren mover una clase de semana (venir 3 días esta semana porque la
--   siguiente no pueden). Ya se podía en dos pasos (cancelar con antelación → recuperación → reservar),
--   pero lo hacían al revés y la app no les dejaba. Ahora (decidido con el centro):
--
--   1. `cambiar_reserva(reserva, clase)`: el alumno de horario fijo elige cuál de sus próximas clases deja y
--      pasa a otra que tenga plaza. Mismas condiciones que el cambio de la lista de espera (_motivo_no_cambio:
--      misma categoría o una de su tarifa, la suya con las horas de antelación de cancelar, dentro de su
--      contratación) y las de reservar (publicada, no empezada, con plaza, dentro de la ventana).
--   2. `reservas.cuenta_en`: la clase nueva cuenta en la semana (o el mes, turno libre) de la original, no en
--      la suya. Así un cambio nunca da una clase de más: la semana que deja no queda "libre" para reservar
--      otra por cupo. También en los cambios de la lista de espera (_promover_lista_espera).
--   No cambia nada más. Idempotente.
-- =============================================================================

alter table public.reservas add column if not exists cuenta_en date;
comment on column public.reservas.cuenta_en is 'Viene de cambiar otra clase (0054): cuenta en la semana o el mes de esta fecha (la de la clase original), no en la suya.';

-- -----------------------------------------------------------------------------
-- 1. Cupo consumido: igual que en 0034 y 0053, contando cada reserva en su fecha de cuenta.
-- -----------------------------------------------------------------------------
create or replace function public._cupo_consumido_en_semana(p_contrato_id uuid, p_categoria public.categoria, p_fecha date, p_estricto boolean default false)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.reservas r
    join public.clases c on c.id = r.clase_id
    join public.actividades a on a.id = c.actividad_id
   where r.contrato_id = p_contrato_id
     and (public._consume_cupo(r.estado, r.origen)
          or (p_estricto and r.origen <> 'RECUPERACION' and exists (select 1 from public.recuperaciones x where x.reserva_origen_id = r.id)))
     and public._inicio_semana(coalesce(r.cuenta_en, c.fecha)) = public._inicio_semana(p_fecha)
     and (p_categoria is null or a.categoria = p_categoria)
$$;

create or replace function public._cupo_consumido_en_mes(p_contrato_id uuid, p_categoria public.categoria, p_fecha date)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.reservas r
    join public.clases c on c.id = r.clase_id
    join public.actividades a on a.id = c.actividad_id
   where r.contrato_id = p_contrato_id
     and (public._consume_cupo(r.estado, r.origen)
          or (r.origen <> 'RECUPERACION' and exists (select 1 from public.recuperaciones x where x.reserva_origen_id = r.id)))
     and date_trunc('month', coalesce(r.cuenta_en, c.fecha)) = date_trunc('month', p_fecha)
     and (p_categoria is null or a.categoria = p_categoria)
$$;

-- -----------------------------------------------------------------------------
-- 2. Cambiar una clase por otra (horario fijo)
-- -----------------------------------------------------------------------------
create or replace function public.cambiar_reserva(p_reserva_id uuid, p_clase_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cliente  uuid := public.auth_cliente_id();
  v_reserva  public.reservas%rowtype;
  v_clase    public.clases%rowtype;
  v_origen   public.clases%rowtype;
  v_contrato public.contratos%rowtype;
  v_motivo   text;
  v_ev       jsonb;
  v_id       uuid;
begin
  if v_cliente is null then
    raise exception 'Solo el alumno puede cambiar sus clases desde aquí.' using errcode = 'insufficient_privilege';
  end if;
  select * into v_reserva from public.reservas where id = p_reserva_id and cliente_id = v_cliente for update;
  if not found then raise exception 'La reserva que quieres cambiar no es tuya.' using errcode = 'insufficient_privilege'; end if;
  select * into v_clase from public.clases where id = p_clase_id for update;
  if not found then raise exception 'La clase no existe.'; end if;
  if v_reserva.contrato_id is not null then
    select * into v_contrato from public.contratos where id = v_reserva.contrato_id;
  end if;
  if v_contrato.id is null or v_contrato.modalidad <> 'FIJO' then
    raise exception 'Cambiar una clase por otra es para el horario fijo. En turno libre, cancela tu clase y reserva otra.' using errcode = 'check_violation';
  end if;
  v_motivo := public._motivo_no_cambio(v_reserva, v_clase);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'check_violation'; end if;
  -- La clase tiene que estar disponible para el alumno (no se mira su cupo: es un cambio, no una clase más).
  v_ev := public._evaluar_reserva(p_clase_id, v_cliente, false);
  if not (v_ev->>'ok')::boolean and v_ev->>'codigo' in ('CLASE_NO_EXISTE', 'CLASE_CANCELADA', 'SIN_PUBLICAR', 'CLASE_PASADA', 'YA_RESERVADA', 'SIN_PLAZAS', 'FUERA_VENTANA') then
    raise exception '%', v_ev->>'motivo' using errcode = 'check_violation';
  end if;

  select * into v_origen from public.clases where id = v_reserva.clase_id;
  -- Igual que el cambio de la lista de espera (0022): la antigua queda cancelada en su clase, sin recuperación
  -- (la clase se cambia, no se pierde; y el mantenimiento no la vuelve a apuntar allí), y se crea la nueva.
  update public.reservas
     set estado = 'CANCELADA_RECUPERABLE', cancelado_el = now(), cancelado_por = auth.uid(), recuperacion_usada_id = null
   where id = v_reserva.id;
  insert into public.reservas (clase_id, cliente_id, contrato_id, origen, recuperacion_usada_id, creado_por, cuenta_en)
  values (p_clase_id, v_cliente, v_reserva.contrato_id,
          case v_reserva.origen when 'AUTOMATICA' then 'CLIENTE'::public.origen_reserva when 'MANUAL' then 'CLIENTE'::public.origen_reserva else v_reserva.origen end,
          v_reserva.recuperacion_usada_id, auth.uid(), coalesce(v_reserva.cuenta_en, v_origen.fecha))
  returning id into v_id;  -- el disparador de aforo vigila la plaza
  if v_reserva.recuperacion_usada_id is not null then
    update public.recuperaciones set usada_en_reserva_id = v_id where id = v_reserva.recuperacion_usada_id;
  end if;
  perform public._auditar('CAMBIAR_RESERVA', 'reserva', v_id::text,
    format('%s cambia %s por %s', public._nombre_cliente(v_cliente), public._desc_clase(v_origen.id), public._desc_clase(p_clase_id)));
  return jsonb_build_object('reserva_id', v_id, 'origen', v_origen.id);
end $$;
comment on function public.cambiar_reserva(uuid, uuid) is 'Horario fijo (0054): el alumno cambia una de sus próximas clases por otra con plaza; la nueva cuenta en la semana de la original.';
revoke all on function public.cambiar_reserva(uuid, uuid) from public, anon;
grant execute on function public.cambiar_reserva(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. _promover_lista_espera: igual que en 0050, con la fecha de cuenta en el cambio (marcado «0054»).
-- -----------------------------------------------------------------------------
create or replace function public._promover_lista_espera(p_clase_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_clase    public.clases%rowtype;
  v_act      public.actividades%rowtype;
  v_libres   integer;
  v_n        integer := 0;
  e          record;
  v_reserva  public.reservas%rowtype;
  v_origen   public.clases%rowtype;
  v_contrato public.contratos%rowtype;
  v_ev       jsonb;
  v_via      text;
  v_motivo   text;
  v_reserva_id uuid;
  v_cuerpo   text;
  v_aviso_id uuid;
begin
  if coalesce(current_setting('app.sin_promocion', true), '') = '1' then return 0; end if;
  if pg_trigger_depth() > 6 then return 0; end if;  -- cadenas de cambios: nunca sin fin
  select * into v_clase from public.clases where id = p_clase_id for update;
  if not found or v_clase.estado <> 'PROGRAMADA' then return 0; end if;
  if (v_clase.fecha + v_clase.hora_inicio) < public._ahora_local() + make_interval(hours => public._horas_cierre_lista_espera()) then return 0; end if;
  if not exists (select 1 from public.lista_espera where clase_id = p_clase_id) then return 0; end if;
  select * into v_act from public.actividades where id = v_clase.actividad_id;
  -- 0039: lo que hace la lista de espera no retiene ni consume plazas retenidas (ver trg_reservas_plazas_retenidas).
  perform set_config('app.promoviendo', '1', true);

  -- 0050: primero los alumnos fijos de esa clase; después, por orden de llegada.
  for e in select * from public.lista_espera where clase_id = p_clase_id order by (contrato_fijo_id is null), creado_el, id loop
    -- 0039: las plazas retenidas por el equipo no se dan desde la lista de espera hasta que se publican los cambios.
    select v_clase.plazas - coalesce(v_clase.plazas_retenidas, 0) - count(*) into v_libres from public.reservas where clase_id = p_clase_id and estado = 'RESERVADA';
    exit when v_libres <= 0;
    -- Cada entrada por separado: si una falla, se quita de la lista y se sigue con la siguiente.
    begin
      -- Se quita antes de reservar: así ni se procesa dos veces ni la ven los disparadores anidados.
      delete from public.lista_espera where id = e.id;
      v_motivo := null;
      v_cuerpo := null;
      if e.contrato_fijo_id is not null then
        -- 0050: alumno fijo de esta clase. Entra con su horario fijo (sin mirar cupo: es su clase) y puede
        -- cancelar sin perder la clase (no la ha pedido él). Si ya no le toca, sale de la lista sin aviso.
        select * into v_contrato from public.contratos where id = e.contrato_fijo_id;
        if not found or v_contrato.estado <> 'ACTIVO' or v_clase.fecha not between v_contrato.fecha_inicio and v_contrato.fecha_fin
           or not exists (select 1 from public.contrato_franjas f where f.contrato_id = v_contrato.id and f.plantilla_id = v_clase.plantilla_id)
           or exists (select 1 from public.reservas r where r.clase_id = p_clase_id and r.cliente_id = e.cliente_id and r.estado = 'RESERVADA') then
          continue;
        end if;
        insert into public.reservas (clase_id, cliente_id, contrato_id, origen, cancelacion_libre, creado_por)
        values (p_clase_id, e.cliente_id, v_contrato.id, 'AUTOMATICA', true, null)
        returning id into v_reserva_id;
        v_via := 'FIJO';
        v_cuerpo := 'Se ha liberado sitio en tu clase fija y ya estás apuntado/a. Si no puedes venir, cancélala desde la app: no pierdes la clase.';
      elsif e.reserva_cambio_id is not null then
        select * into v_reserva from public.reservas where id = e.reserva_cambio_id and cliente_id = e.cliente_id for update;
        v_motivo := public._motivo_no_cambio(v_reserva, v_clase);
        if v_motivo is null then
          select * into v_origen from public.clases where id = v_reserva.clase_id;
          -- 0022: la reserva antigua queda cancelada (sin recuperación: la clase se cambia, no se pierde) y se
          -- crea una nueva en esta clase con los mismos derechos. Así la antigua sigue constando en su clase
          -- fija y el mantenimiento nocturno no vuelve a apuntarle allí.
          update public.reservas
             set estado = 'CANCELADA_RECUPERABLE', cancelado_el = now(), cancelado_por = null, recuperacion_usada_id = null
           where id = v_reserva.id;
          -- 0054: la nueva cuenta en la semana (o el mes) de la clase original: cambiar nunca da una clase de más.
          insert into public.reservas (clase_id, cliente_id, contrato_id, origen, recuperacion_usada_id, creado_por, cuenta_en)
          values (p_clase_id, e.cliente_id, v_reserva.contrato_id,
                  case v_reserva.origen when 'AUTOMATICA' then 'CLIENTE'::public.origen_reserva when 'MANUAL' then 'CLIENTE'::public.origen_reserva else v_reserva.origen end,
                  v_reserva.recuperacion_usada_id, null, coalesce(v_reserva.cuenta_en, v_origen.fecha))
          returning id into v_reserva_id;  -- el disparador de aforo vigila la plaza
          if v_reserva.recuperacion_usada_id is not null then
            update public.recuperaciones set usada_en_reserva_id = v_reserva_id where id = v_reserva.recuperacion_usada_id;
          end if;
          v_via := 'CAMBIO';
          v_cuerpo := format('Se ha liberado una plaza y te hemos apuntado desde la lista de espera. Tu clase del %s a las %s queda cambiada por esta.',
                             to_char(v_origen.fecha, 'DD/MM'), to_char(v_origen.hora_inicio, 'HH24:MI'));
        end if;
      else
        v_ev := public._evaluar_reserva(p_clase_id, e.cliente_id, false);
        if (v_ev->>'ok')::boolean then
          v_via := v_ev->>'via';
          v_contrato := public._contrato_activo(e.cliente_id, v_clase.fecha);
          insert into public.reservas (clase_id, cliente_id, contrato_id, origen, recuperacion_usada_id, creado_por)
          values (p_clase_id, e.cliente_id, v_contrato.id,
                  case v_via when 'RECUPERACION' then 'RECUPERACION'::public.origen_reserva when 'BONO' then 'BONO'::public.origen_reserva else 'CLIENTE'::public.origen_reserva end,
                  (v_ev->>'recuperacion_id')::uuid, null)
          returning id into v_reserva_id;
          if v_via = 'RECUPERACION' then
            update public.recuperaciones set estado = 'USADA', usada_en_reserva_id = v_reserva_id where id = (v_ev->>'recuperacion_id')::uuid;
          elsif v_via = 'BONO' and v_contrato.id is not null then
            update public.contratos set sesiones_restantes = coalesce(sesiones_restantes, 1) - 1 where id = v_contrato.id;
          end if;
          v_cuerpo := 'Se ha liberado una plaza y te hemos apuntado desde la lista de espera. ' || coalesce(v_ev->>'mensaje', '');
        elsif v_ev->>'codigo' = 'YA_RESERVADA' then
          -- Ya tenía plaza (p. ej. se la dio el personal): sin aviso.
          continue;
        else
          v_motivo := v_ev->>'motivo';
        end if;
      end if;

      if v_motivo is not null then
        -- No ha podido entrar: se le avisa y pasa el turno al siguiente.
        insert into public.avisos (titulo, cuerpo, destino_tipo, importante, publicado_por)
        values (format('Lista de espera: %s %s %s', v_act.nombre, to_char(v_clase.fecha, 'DD/MM'), to_char(v_clase.hora_inicio, 'HH24:MI')),
                'Se ha liberado una plaza pero no hemos podido reservártela: ' || v_motivo || ' Te hemos quitado de la lista de espera.',
                'CLIENTES', false, null)
        returning id into v_aviso_id;
        insert into public.aviso_destinatarios (aviso_id, cliente_id) values (v_aviso_id, e.cliente_id);
        insert into public.avisos_push_pendientes (aviso_id) values (v_aviso_id) on conflict do nothing;
        perform public._auditar('LISTA_ESPERA', 'clase', p_clase_id::text,
          format('%s no entra desde la lista (%s) · %s', public._nombre_cliente(e.cliente_id), v_motivo, public._desc_clase(p_clase_id)));
        continue;
      end if;

      v_n := v_n + 1;
      insert into public.avisos (titulo, cuerpo, destino_tipo, importante, publicado_por)
      values (format('¡Tienes plaza! %s %s %s', v_act.nombre, to_char(v_clase.fecha, 'DD/MM'), to_char(v_clase.hora_inicio, 'HH24:MI')),
              v_cuerpo, 'CLIENTES', true, null)
      returning id into v_aviso_id;
      insert into public.aviso_destinatarios (aviso_id, cliente_id) values (v_aviso_id, e.cliente_id);
      insert into public.avisos_push_pendientes (aviso_id) values (v_aviso_id) on conflict do nothing;
      perform public._auditar('LISTA_ESPERA', 'reserva', v_reserva_id::text,
        format('%s entra desde la lista de espera (%s) · %s', public._nombre_cliente(e.cliente_id), v_via, public._desc_clase(p_clase_id)));
    exception when others then
      -- La entrada ya se ha borrado dentro del bloque (se deshace con él); se borra fuera y se sigue.
      delete from public.lista_espera where id = e.id;
      perform public._auditar('LISTA_ESPERA', 'clase', p_clase_id::text,
        format('%s no entra desde la lista (error: %s) · %s', public._nombre_cliente(e.cliente_id), sqlerrm, public._desc_clase(p_clase_id)));
    end;
  end loop;
  perform set_config('app.promoviendo', '', true);
  return v_n;
end $$;
