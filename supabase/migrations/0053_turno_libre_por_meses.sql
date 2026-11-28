-- =============================================================================
-- 0053_turno_libre_por_meses.sql · Turno libre: las clases se reparten en el mes como quiera el alumno
--
--   Hasta ahora un alumno de turno libre con "2 días/semana" no podía coger más de 2 clases en una
--   semana: si una semana no venía (un viaje), esas clases se perdían, y quien viene una semana sí
--   y otra no tenía que pedir al centro que le apuntara a mano. Desde ahora (decidido con el centro):
--
--   1. Turno libre cuenta por mes natural: semanales × 4 (2 por semana = 8 al mes; 3 = 12), por
--      categoría como hasta ahora (la tarifa mixta, 4 dirigidas + 4 Reformer) y "a cambio" contra el
--      total. Sin tope por semana. Si el contrato no cubre el mes entero (empieza o termina a
--      mitad), la parte proporcional a los días que cubre, redondeada (mínimo 1).
--   2. Cancelar a tiempo devuelve la clase a su mes, sin recuperación (antes daba las dos cosas). Solo
--      si quedan 7 días o menos del mes de la clase se da recuperación, porque ya no da tiempo a usarla.
--      Una cancelación que dio recuperación sigue contando en el mes (la clase está en la recuperación).
--   3. Horario fijo, bonos y clases sueltas siguen exactamente igual.
--   Idempotente.
-- =============================================================================

create or replace function public._nombre_mes(p_fecha date)
returns text language sql immutable as $$
  select (array['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'])[extract(month from p_fecha)::int]
$$;

-- Clases del mes de p_fecha para un cupo semanal: semanales × 4, o la parte proporcional a los días del mes que
-- cubre el contrato (redondeada, mínimo 1). 0 si el contrato no toca ese mes.
create or replace function public._cupo_mensual(p_sesiones_semana integer, p_inicio date, p_fin date, p_fecha date)
returns integer language sql immutable as $$
  with m as (
    select date_trunc('month', p_fecha)::date as desde,
           (date_trunc('month', p_fecha) + interval '1 month - 1 day')::date as hasta
  ), c as (
    select greatest(m.desde, p_inicio) as d, least(m.hasta, p_fin) as h, (m.hasta - m.desde + 1) as dias from m
  )
  select case
    when c.d > c.h then 0
    when (c.h - c.d + 1) >= c.dias then coalesce(p_sesiones_semana, 0) * 4
    else greatest(1, round(coalesce(p_sesiones_semana, 0) * 4 * (c.h - c.d + 1)::numeric / c.dias)::integer)
  end
  from c
$$;
comment on function public._cupo_mensual(integer, date, date, date) is 'Turno libre (0053): clases del mes = semanales × 4, proporcional si el contrato no cubre el mes entero.';

-- Clases del contrato que gastan cupo en el mes de p_fecha (categoría null = todas). Siempre estricto: una
-- cancelación que dio recuperación también cuenta.
create or replace function public._cupo_consumido_en_mes(p_contrato_id uuid, p_categoria public.categoria, p_fecha date)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from public.reservas r
    join public.clases c on c.id = r.clase_id
    join public.actividades a on a.id = c.actividad_id
   where r.contrato_id = p_contrato_id
     and (public._consume_cupo(r.estado, r.origen)
          or (r.origen <> 'RECUPERACION' and exists (select 1 from public.recuperaciones x where x.reserva_origen_id = r.id)))
     and date_trunc('month', c.fecha) = date_trunc('month', p_fecha)
     and (p_categoria is null or a.categoria = p_categoria)
$$;
comment on function public._cupo_consumido_en_mes(uuid, public.categoria, date) is
  'Turno libre (0053): clases del contrato que gastan cupo en el mes (reservadas, canceladas tarde o canceladas con recuperación).';

-- ¿Da recuperación cancelar a tiempo una clase de turno libre? Solo si quedan 7 días o menos de su mes.
drop function if exists public._libre_cancela_con_recuperacion(date);
create or replace function public._libre_cancela_con_recuperacion(p_fecha_clase date, p_hoy date default null)
returns boolean language sql stable security definer set search_path = public as $$
  select ((date_trunc('month', p_fecha_clase) + interval '1 month - 1 day')::date - coalesce(p_hoy, public._hoy()) + 1) <= 7
$$;

revoke all on function public._cupo_consumido_en_mes(uuid, public.categoria, date) from public, anon, authenticated;
revoke all on function public._libre_cancela_con_recuperacion(date, date) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- _evaluar_reserva: igual que en 0039 salvo la rama de turno libre (marcada «0053»).
-- -----------------------------------------------------------------------------
create or replace function public._evaluar_reserva(p_clase_id uuid, p_cliente_id uuid, p_ignorar_plazas boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg      public.config_centro%rowtype;
  v_clase    public.clases%rowtype;
  v_act      public.actividades%rowtype;
  v_contrato public.contratos%rowtype;
  v_tarifa   public.tarifas%rowtype;
  v_rec      jsonb;
  v_ocupadas integer;
  v_cupo     integer;
  v_usadas   integer;
  v_cat_label text;
  v_tambien  boolean := false;  -- la categoría de la clase no es de la tarifa, pero vale "a cambio"
  v_cat_cupo public.categoria;  -- categoría con la que se cuenta el cupo (null = total de la tarifa)
  v_mes      text;
begin
  select * into v_cfg from public.config_centro limit 1;
  select * into v_clase from public.clases where id = p_clase_id;
  if not found then return public._bloqueo('CLASE_NO_EXISTE', 'La clase no existe.'); end if;
  select * into v_act from public.actividades where id = v_clase.actividad_id;
  v_cat_label := case v_act.categoria when 'REFORMER' then 'Reformer' else 'Actividades dirigidas' end;

  if v_clase.estado = 'CANCELADA' then return public._bloqueo('CLASE_CANCELADA', 'Esta clase ha sido cancelada por el centro.'); end if;
  -- 0039: lo que no está publicado solo lo puede reservar el personal.
  if not v_clase.publicada and public.auth_trabajador_id() is null then return public._bloqueo('SIN_PUBLICAR', 'Esta clase todavía no está publicada.'); end if;
  if (v_clase.fecha + v_clase.hora_inicio) < public._ahora_local() then
    return public._bloqueo('CLASE_PASADA', 'Esta clase ya ha pasado.');
  end if;
  if exists (select 1 from public.reservas where clase_id = p_clase_id and cliente_id = p_cliente_id and estado = 'RESERVADA') then
    return public._bloqueo('YA_RESERVADA', 'Ya tienes plaza en esta clase.');
  end if;
  select count(*) into v_ocupadas from public.reservas where clase_id = p_clase_id and estado = 'RESERVADA';
  -- 0039: las plazas retenidas por el equipo (cambios sin publicar) no se ofrecen a los alumnos.
  if public.auth_trabajador_id() is null then v_ocupadas := v_ocupadas + coalesce(v_clase.plazas_retenidas, 0); end if;
  if not coalesce(p_ignorar_plazas, false) and v_clase.plazas - v_ocupadas <= 0 then
    return public._bloqueo('SIN_PLAZAS', 'No quedan plazas libres.');
  end if;
  if v_clase.fecha > public._hoy() + v_cfg.dias_ventana_reserva then
    return public._bloqueo('FUERA_VENTANA', format('Solo se puede reservar con %s días de antelación.', v_cfg.dias_ventana_reserva));
  end if;

  -- 1) Recuperación disponible que cubra esta categoría (la que antes caduque).
  select jsonb_build_object('ok', true, 'via', 'RECUPERACION', 'recuperacion_id', r.id, 'mensaje', 'Se utilizará una recuperación.')
    into v_rec
    from public.recuperaciones r
   where r.cliente_id = p_cliente_id and r.estado = 'DISPONIBLE' and r.caduca_el >= v_clase.fecha
     and v_act.categoria = any (r.categorias_permitidas)
   order by r.caduca_el, r.creado_el
   limit 1;

  -- 2) Derechos de la tarifa.
  v_contrato := public._contrato_activo(p_cliente_id, v_clase.fecha);
  if v_contrato.id is not null then
    select * into v_tarifa from public.tarifas where id = v_contrato.tarifa_id;
  end if;

  if v_contrato.id is null or v_tarifa.id is null then
    return coalesce(v_rec, public._bloqueo('SIN_CONTRATO', 'No tienes una tarifa activa. Consulta en recepción.'));
  end if;
  if v_clase.fecha < v_contrato.fecha_inicio or v_clase.fecha > v_contrato.fecha_fin then
    return coalesce(v_rec, public._bloqueo('FUERA_PERIODO', 'La clase está fuera del periodo de tu tarifa.'));
  end if;
  if cardinality(v_contrato.actividades_permitidas_ids) > 0 and not (v_act.id = any (v_contrato.actividades_permitidas_ids)) then
    return coalesce(v_rec, public._bloqueo('ACTIVIDAD_NO_PERMITIDA', format('Tu tarifa no incluye %s.', v_act.nombre)));
  end if;
  v_tambien := v_act.categoria = any (v_tarifa.cupo_categorias_extra);

  if v_tarifa.tipo = 'BONO' then
    if v_tarifa.bono_categoria <> v_act.categoria and not v_tambien then
      return coalesce(v_rec, public._bloqueo('ACTIVIDAD_NO_PERMITIDA',
        format('Tu bono es de %s.', case v_tarifa.bono_categoria when 'REFORMER' then 'Reformer' else 'Actividades dirigidas' end)));
    end if;
    if coalesce(v_contrato.sesiones_restantes, 0) > 0 then
      return jsonb_build_object('ok', true, 'via', 'BONO',
        'mensaje', format('Se descontará 1 sesión de tu bono (te quedarán %s).', coalesce(v_contrato.sesiones_restantes, 1) - 1));
    end if;
    return coalesce(v_rec, public._bloqueo('BONO_AGOTADO', 'Tu bono no tiene sesiones disponibles.'));
  end if;

  if v_tarifa.tipo = 'RECURRENTE' then
    select tc.sesiones_semana into v_cupo from public.tarifa_cupos tc where tc.tarifa_id = v_tarifa.id and tc.categoria = v_act.categoria;
    if v_cupo is not null then
      v_cat_cupo := v_act.categoria;
    elsif v_tambien then
      -- 0034: cuenta contra el total de clases semanales de la tarifa (a cambio de una de las suyas).
      select sum(tc.sesiones_semana) into v_cupo from public.tarifa_cupos tc where tc.tarifa_id = v_tarifa.id;
      v_cat_cupo := null;
    else
      return coalesce(v_rec, public._bloqueo('ACTIVIDAD_NO_PERMITIDA', format('Tu tarifa no incluye %s.', lower(v_cat_label))));
    end if;
    if v_contrato.modalidad = 'FIJO' and v_clase.plantilla_id is not null
       and exists (select 1 from public.contrato_franjas f where f.contrato_id = v_contrato.id and f.plantilla_id = v_clase.plantilla_id) then
      return jsonb_build_object('ok', true, 'via', 'CUPO_SEMANAL', 'mensaje', 'Es tu clase habitual.');
    end if;
    -- 0053: turno libre, por meses: las clases del mes (semanales × 4, proporcional si el contrato no cubre el mes
    -- entero) se reparten como quiera, sin tope por semana. Una cancelación que dio recuperación sigue contando.
    if v_contrato.modalidad <> 'FIJO' then
      v_mes := public._nombre_mes(v_clase.fecha);
      v_cupo := public._cupo_mensual(v_cupo, v_contrato.fecha_inicio, v_contrato.fecha_fin, v_clase.fecha);
      v_usadas := public._cupo_consumido_en_mes(v_contrato.id, v_cat_cupo, v_clase.fecha);
      if v_usadas < v_cupo then
        return jsonb_build_object('ok', true, 'via', 'CUPO_SEMANAL', 'mensaje',
          format('Clase %s de %s de %s%s.', v_usadas + 1, v_cupo, v_mes, case when v_tambien then ' (a cambio de una de las tuyas)' else '' end));
      end if;
      if v_rec is not null then
        return v_rec || jsonb_build_object('mensaje', 'Mes completo: se utilizará una recuperación.');
      end if;
      return public._bloqueo('CUPO_AGOTADO', format('Ya tienes las %s clases de %s.', v_cupo, v_mes));
    end if;
    -- 0034: con horario fijo, fuera de su franja solo si esa semana no tiene su clase ni recuperación por ella.
    v_usadas := public._cupo_consumido_en_semana(v_contrato.id, v_cat_cupo, v_clase.fecha, v_contrato.modalidad = 'FIJO');
    if v_usadas < coalesce(v_cupo, 0) then
      return jsonb_build_object('ok', true, 'via', 'CUPO_SEMANAL', 'mensaje',
        case when v_contrato.modalidad = 'FIJO' then 'A cambio de tu clase habitual de esta semana.'
             when v_tambien then format('Clase %s de %s de esta semana (a cambio de una de las tuyas).', v_usadas + 1, v_cupo)
             else format('Clase %s de %s de esta semana.', v_usadas + 1, v_cupo) end);
    end if;
    if v_rec is not null then
      return v_rec || jsonb_build_object('mensaje', 'Semana completa: se utilizará una recuperación.');
    end if;
    if v_contrato.modalidad = 'FIJO' then
      return public._bloqueo('HORARIO_FIJO', 'Tienes horario fijo y esta semana ya tienes tu clase. Para asistir a otra necesitas una recuperación disponible.');
    end if;
    return public._bloqueo('CUPO_AGOTADO', format('Ya tienes las %s clases de esta semana.', v_cupo));
  end if;

  -- CLASE_SUELTA: solo la introduce el personal.
  return coalesce(v_rec, public._bloqueo('SIN_CONTRATO', 'Las clases sueltas se reservan en recepción.'));
end $$;

-- -----------------------------------------------------------------------------
-- cancelar_reserva: igual que en 0050 salvo la recuperación en turno libre (marcada «0053»).
-- -----------------------------------------------------------------------------
create or replace function public.cancelar_reserva(p_reserva_id uuid, p_forzar_recuperable boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cfg        public.config_centro%rowtype;
  v_reserva    public.reservas%rowtype;
  v_clase      public.clases%rowtype;
  v_act        public.actividades%rowtype;
  v_contrato   public.contratos%rowtype;
  v_cliente_id uuid;
  v_min        integer;
  v_recuperable boolean;
  v_estado     public.estado_reserva;
  v_pendientes integer;
  v_rec_id     uuid;
  v_forzar     boolean := false;
  v_tarifa_tipo public.tipo_tarifa;
begin
  select * into v_cfg from public.config_centro limit 1;
  select * into v_reserva from public.reservas where id = p_reserva_id for update;
  if not found then raise exception 'La reserva no existe.'; end if;

  v_cliente_id := public.auth_cliente_id();
  if v_cliente_id is not null then
    if v_reserva.cliente_id <> v_cliente_id then raise exception 'Esta reserva no es tuya.' using errcode = 'insufficient_privilege'; end if;
  elsif public.auth_trabajador_id() is not null then
    perform public._exigir('RESERVAS_GESTIONAR');
    perform public._exigir_clase_mia(v_reserva.clase_id);  -- 0005: ámbito
    v_forzar := coalesce(p_forzar_recuperable, false);
  else
    raise exception 'No autenticado.' using errcode = 'insufficient_privilege';
  end if;

  select * into v_clase from public.clases where id = v_reserva.clase_id for update;

  -- puedeCancelarCliente
  if v_reserva.estado <> 'RESERVADA' then raise exception 'La reserva ya está cancelada.'; end if;
  if v_clase.estado = 'CANCELADA' then raise exception 'La clase ha sido cancelada por el centro.'; end if;
  v_min := public._minutos_hasta(v_clase.fecha, v_clase.hora_inicio);
  if v_min < 0 then raise exception 'La clase ya ha comenzado.'; end if;

  -- clasificarCancelacion (regla 6)
  -- 0050: si entró solo desde la lista de espera de su clase fija, cancelar nunca le hace perder la clase.
  v_recuperable := v_forzar or v_reserva.cancelacion_libre or v_min >= v_cfg.minutos_antelacion_cancelacion;
  v_estado := case when v_recuperable then 'CANCELADA_RECUPERABLE' else 'CANCELADA_NO_RECUPERABLE' end;

  update public.reservas set estado = v_estado, cancelado_el = now(), cancelado_por = auth.uid() where id = p_reserva_id;

  select * into v_act from public.actividades where id = v_clase.actividad_id;
  if v_reserva.contrato_id is not null then
    select * into v_contrato from public.contratos where id = v_reserva.contrato_id;
  end if;

  if v_recuperable then
    if v_reserva.origen = 'RECUPERACION' and v_reserva.recuperacion_usada_id is not null then
      -- Devolver la recuperación que se había consumido.
      update public.recuperaciones set estado = 'DISPONIBLE', usada_en_reserva_id = null where id = v_reserva.recuperacion_usada_id;
      v_rec_id := v_reserva.recuperacion_usada_id;
    elsif v_reserva.origen = 'BONO' and v_contrato.id is not null then
      -- Devolver la sesión al bono.
      update public.contratos set sesiones_restantes = coalesce(sesiones_restantes, 0) + 1 where id = v_contrato.id;
    elsif v_reserva.origen <> 'CLASE_SUELTA' then
      select count(*) into v_pendientes from public.recuperaciones where cliente_id = v_reserva.cliente_id and estado = 'DISPONIBLE';
      select t.tipo into v_tarifa_tipo from public.tarifas t where t.id = v_contrato.tarifa_id;
      -- 0053: en turno libre la clase vuelve a su mes y puede reservar otra; solo se da recuperación si ya no le da
      -- tiempo a usarla (quedan 7 días o menos del mes de la clase).
      if public._puede_generar_recuperacion(v_contrato.tarifa_id, v_pendientes)
         and (v_contrato.id is null or v_contrato.modalidad = 'FIJO' or v_tarifa_tipo is distinct from 'RECURRENTE'
              or public._libre_cancela_con_recuperacion(v_clase.fecha)) then
        insert into public.recuperaciones (cliente_id, contrato_id, reserva_origen_id, categoria_origen, categorias_permitidas, motivo, caduca_el, creado_por)
        values (v_reserva.cliente_id, v_contrato.id, v_reserva.id, v_act.categoria,
                public._categorias_permitidas_recuperacion(v_act.categoria, v_contrato.tarifa_id),
                'CANCELACION_CLIENTE', public._caducidad_recuperacion(v_contrato.fecha_fin, v_clase.fecha), auth.uid())
        returning id into v_rec_id;
      end if;
    end if;
  end if;

  perform public._auditar('CANCELAR_RESERVA', 'reserva', p_reserva_id::text,
    format('%s · %s · %s (%s min antelación)', public._nombre_cliente(v_reserva.cliente_id), public._desc_clase(v_clase.id), v_estado, v_min));
  return jsonb_build_object('recuperable', v_recuperable, 'estado', v_estado, 'minutos_antelacion', v_min, 'recuperacion_id', v_rec_id);
end $$;
