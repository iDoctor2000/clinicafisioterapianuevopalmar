-- =============================================================================
-- 0057_recordatorio_clases.sql · Recordatorio de clase en el móvil
--
--   La tarde anterior (sobre las 20:00) cada alumno recibe en el móvil el aviso de la clase del
--   día siguiente: "Mañana tienes clase · Pilates suelo a las 18:00. Si no puedes venir, cancela a
--   tiempo para dejar tu plaza." Así hay menos faltas sin avisar y más plazas para la lista de espera.
--
--   1. clientes.recordatorio_clases: cada alumno lo puede quitar desde su perfil (por defecto, sí).
--   2. recordatorios_enviados: de qué reservas ya se ha avisado (cada una, una sola vez).
--   3. recordatorios_por_enviar(): la función enviar-push la llama con { pendientes: true }; devuelve
--      lo que toca mandar AHORA y lo deja apuntado como enviado.
--        · De 20:00 a 22:30: las clases de mañana.
--        · Si por la noche no salió (nadie lo pidió): por la mañana, desde las 7:30 y hasta 2 horas
--          antes de la clase, como "Hoy tienes clase".
--        · No se recuerda lo que el alumno ha reservado ese mismo día (lo acaba de hacer).
--   4. A las 20:00 la base de datos llama ella sola a enviar-push (pg_cron + pg_net) para que salgan a
--      su hora. Si esa llamada no pudiera hacerse, salen en cuanto alguien abre la app.
--
--   Tras ejecutarla hay que volver a desplegar la función enviar-push (Edge Functions → Deploy).
--   Idempotente: se puede ejecutar varias veces.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Preferencia del alumno
-- -----------------------------------------------------------------------------
alter table public.clientes add column if not exists recordatorio_clases boolean not null default true;
comment on column public.clientes.recordatorio_clases is 'El alumno quiere el recordatorio de sus clases la tarde anterior (0057). Lo cambia él desde su perfil.';

-- -----------------------------------------------------------------------------
-- 2. De qué reservas se ha avisado ya
-- -----------------------------------------------------------------------------
create table if not exists public.recordatorios_enviados (
  reserva_id uuid primary key references public.reservas(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  enviado_el timestamptz not null default now()
);
comment on table public.recordatorios_enviados is 'Reservas de las que ya se ha mandado el recordatorio al móvil (0057). Solo la función enviar-push.';
create index if not exists recordatorios_enviados_el_idx on public.recordatorios_enviados (enviado_el);
alter table public.recordatorios_enviados enable row level security;
revoke all on public.recordatorios_enviados from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Qué toca mandar en un instante dado (sin apuntar nada: para probarlo y para el informe)
-- -----------------------------------------------------------------------------
create or replace function public._recordatorios_clase(p_ahora timestamp)
returns table (reserva_id uuid, cliente_id uuid, fecha date, hora time, actividad text, es_manana boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.cliente_id, c.fecha, c.hora_inicio, coalesce(a.nombre, 'Clase'), c.fecha = p_ahora::date + 1
    from public.reservas r
    join public.clases c on c.id = r.clase_id
    join public.clientes cl on cl.id = r.cliente_id
    left join public.actividades a on a.id = c.actividad_id
   where r.estado = 'RESERVADA'
     and c.estado = 'PROGRAMADA' and c.publicada
     and cl.activo and cl.notificaciones_push and cl.recordatorio_clases
     and exists (select 1 from public.suscripciones_push s where s.cliente_id = r.cliente_id)
     and not exists (select 1 from public.recordatorios_enviados e where e.reserva_id = r.id)
     and (
       -- La tarde anterior: de 20:00 a 22:30, las de mañana que no se hayan reservado hoy mismo.
       (c.fecha = p_ahora::date + 1 and p_ahora::time >= time '20:00' and p_ahora::time < time '22:30'
        and (r.creado_el at time zone coalesce((select zona_horaria from public.config_centro limit 1), 'Europe/Madrid'))::date < p_ahora::date)
       -- Si anoche no salió: por la mañana, hasta 2 horas antes, las de hoy que ya estaban reservadas ayer a las 20:00.
       or (c.fecha = p_ahora::date and p_ahora::time >= time '07:30' and (c.fecha + c.hora_inicio) > p_ahora + interval '2 hours'
           and (r.creado_el at time zone coalesce((select zona_horaria from public.config_centro limit 1), 'Europe/Madrid')) < (p_ahora::date - 1) + time '20:00')
     )
$$;
comment on function public._recordatorios_clase(timestamp) is 'Reservas de las que toca mandar el recordatorio en ese instante (hora local del centro). No apunta nada (0057).';
revoke all on function public._recordatorios_clase(timestamp) from public, anon, authenticated;

-- Lo que manda enviar-push: un aviso por alumno y día, y lo deja apuntado (si dos lo piden a la vez, solo sale una vez).
create or replace function public._recordatorios_por_enviar(p_ahora timestamp)
returns table (cliente_id uuid, titulo text, cuerpo text, url text, etiqueta text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  delete from public.recordatorios_enviados where enviado_el < now() - interval '60 days';
  return query
  with apuntadas as (
    insert into public.recordatorios_enviados (reserva_id, cliente_id)
    select x.reserva_id, x.cliente_id from public._recordatorios_clase(p_ahora) x
    on conflict (reserva_id) do nothing
    returning recordatorios_enviados.reserva_id
  ),
  clases as (
    select x.* from public._recordatorios_clase(p_ahora) x join apuntadas ap on ap.reserva_id = x.reserva_id
  ),
  por_dia as (
    select k.cliente_id, k.fecha, bool_or(k.es_manana) as es_manana, count(*) as n,
           array_agg(k.actividad || ' a las ' || to_char(k.hora, 'FMHH24:MI') order by k.hora) as textos
      from clases k group by k.cliente_id, k.fecha
  )
  select d.cliente_id,
         (case when d.es_manana then 'Mañana' else 'Hoy' end) || case when d.n = 1 then ' tienes clase' else ' tienes ' || d.n || ' clases' end,
         (case when d.n = 1 then d.textos[1]
               else array_to_string(d.textos[1:d.n - 1], ', ') || ' y ' || d.textos[d.n] end)
           || '. Si no puedes venir, cancela a tiempo para dejar tu plaza.',
         '#/'::text,
         'recordatorio-' || d.fecha::text
    from por_dia d;
end $$;
comment on function public._recordatorios_por_enviar(timestamp) is 'Recordatorios que tocan en ese instante, uno por alumno y día, y los apunta como enviados (0057).';
revoke all on function public._recordatorios_por_enviar(timestamp) from public, anon, authenticated;

create or replace function public.recordatorios_por_enviar()
returns table (cliente_id uuid, titulo text, cuerpo text, url text, etiqueta text)
language sql security definer set search_path = public as $$
  select * from public._recordatorios_por_enviar(public._ahora_local())
$$;
comment on function public.recordatorios_por_enviar() is 'Lo llama la función enviar-push: recordatorios de clase que tocan ahora (0057).';
revoke all on function public.recordatorios_por_enviar() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. La llamada de las 20:00 (para que salgan a su hora aunque nadie abra la app)
-- -----------------------------------------------------------------------------
-- La dirección de la función y la clave pública del proyecto las apunta la propia función enviar-push la
-- primera vez que alguien la usa; el secreto lo genera la base de datos y solo lo conocen ella y la función.
create table if not exists public.push_interno (
  id             boolean primary key default true check (id),
  secreto        text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  funcion_url    text,
  clave_publica  text,
  actualizado_el timestamptz not null default now()
);
comment on table public.push_interno is 'Datos para que la base de datos llame a enviar-push a las 20:00 (0057). Sin acceso desde la app.';
alter table public.push_interno enable row level security;
revoke all on public.push_interno from public, anon, authenticated;
insert into public.push_interno (id) values (true) on conflict (id) do nothing;

create or replace function public._empujar_recordatorios()
returns text language plpgsql security definer set search_path = public as $$
declare
  v public.push_interno%rowtype;
begin
  -- pg_cron va en UTC: la tarea se lanza a las 18:00 y a las 19:00 UTC y aquí solo sigue la que cae a las 20 en el centro.
  if extract(hour from public._ahora_local()) <> 20 then return 'no es la hora'; end if;
  if to_regproc('net.http_post') is null then return 'sin pg_net'; end if;
  select * into v from public.push_interno where id;
  if v.funcion_url is null or v.clave_publica is null then return 'la función enviar-push aún no se ha usado tras desplegarla'; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using v.funcion_url,
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v.clave_publica, 'apikey', v.clave_publica, 'x-push-secreto', v.secreto),
          jsonb_build_object('pendientes', true);
  return 'pedido';
end $$;
comment on function public._empujar_recordatorios() is 'A las 20:00 (hora del centro) pide a enviar-push que mande los recordatorios de clase (0057).';
revoke all on function public._empujar_recordatorios() from public, anon, authenticated;

do $$
begin
  begin
    if exists (select 1 from pg_available_extensions where name = 'pg_net') then
      create extension if not exists pg_net;
    else
      raise notice 'pg_net no disponible: los recordatorios saldrán cuando alguien abra la app.';
    end if;
  exception when others then
    raise notice 'No se ha podido activar pg_net (%): los recordatorios saldrán cuando alguien abra la app.', sqlerrm;
  end;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'recordatorio-clases';
    perform cron.schedule('recordatorio-clases', '0 18,19 * * *', 'select public._empujar_recordatorios()');
  else
    raise notice 'pg_cron no disponible: programar recordatorio-clases manualmente.';
  end if;
end $$;

-- La función enviar-push trabaja con service_role (como en 0027).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.recordatorios_enviados, public.push_interno to service_role;
    grant execute on function public.recordatorios_por_enviar() to service_role;
  end if;
end $$;
