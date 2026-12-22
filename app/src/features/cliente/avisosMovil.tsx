/**
 * Avisos en el móvil del alumno: activar y desactivar las notificaciones (lo usa el Perfil) y la tarjeta
 * de Inicio que anima a activarlas a quien no las tiene en este móvil. Con los avisos activados llegan el
 * recordatorio de clase de la tarde anterior, las cancelaciones y la entrada desde la lista de espera.
 */
import { useEffect, useState } from 'react';
import { BellRing, MoreVertical, Share, X } from 'lucide-react';
import { useModo, useStore } from '@/data/store';
import { borrarSuscripcionPush, guardarSuscripcionPush } from '@/data/supabase/push';
import { cancelarSuscripcion, clavePublicaVapid, estadoPermiso, iosSinInstalar, soportaPush, suscribir, suscripcionActual, type EstadoPermiso } from '@/lib/push';
import { Boton, Hoja, Tarjeta, toast } from '@/ui';
import { useCliente } from './useCliente';

export const MENSAJE_SIN_SOPORTE = 'Este navegador no permite notificaciones. Prueba con Chrome (Android) o instala la app en la pantalla de inicio (iPhone).';
export const MENSAJE_PERMISO_DENEGADO =
  'El navegador tiene bloqueadas las notificaciones de esta app. Para permitirlas: toca el candado o el menú del navegador → Permisos (o Ajustes del sitio) → Notificaciones → Permitir, y vuelve a activar el interruptor.';

/** Días que la tarjeta de Inicio se queda escondida tras tocar "Ahora no". */
export const DIAS_SIN_INSISTIR = 30;

// ---------------------------------------------------------------------------
// Activar y desactivar
// ---------------------------------------------------------------------------

/**
 * Estado de las notificaciones en este móvil y la orden de cambiarlas. `onInstalar` se llama cuando hace
 * falta instalar antes la app (iPhone y iPad): quien lo usa enseña los pasos. `cambiarPush` devuelve si
 * han quedado activadas.
 */
export function useAvisosMovil(onInstalar: () => void) {
  const { cliente } = useCliente();
  const ejecutar = useStore((s) => s.ejecutar);
  const modo = useModo();
  /** Solo SUPABASE: este navegador tiene una suscripción push activa (null = aún no comprobado). */
  const [suscrito, setSuscrito] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (modo !== 'SUPABASE') return;
    let vivo = true;
    void suscripcionActual().then((s) => { if (vivo) setSuscrito(s !== null); }).catch(() => { if (vivo) setSuscrito(false); });
    return () => { vivo = false; };
  }, [modo]);

  const guardarPreferencia = async (activar: boolean) => {
    const r = await ejecutar('actualizarPreferenciasCliente', { notificacionesPush: activar });
    if (!r.ok) toast.error(r.error);
    return r.ok;
  };

  /** DEMO: no hay servidor que envíe nada; solo pedimos permiso y guardamos la preferencia. */
  const cambiarDemo = async (activar: boolean): Promise<boolean> => {
    if (activar && typeof Notification !== 'undefined') {
      try {
        const permiso = await Notification.requestPermission();
        if (permiso === 'granted') toast.ok('Recibirás los avisos del centro en este móvil.');
        else if (permiso === 'denied') toast.error(MENSAJE_PERMISO_DENEGADO);
        else toast.info('No has dado permiso para los avisos. Puedes activarlos más tarde.');
      } catch {
        toast.info(MENSAJE_SIN_SOPORTE);
      }
    } else if (activar) {
      toast.info(MENSAJE_SIN_SOPORTE);
    } else {
      toast.ok('Ya no recibirás avisos en el móvil.');
    }
    return (await guardarPreferencia(activar)) && activar;
  };

  /** SUPABASE: suscripción Web Push real guardada en `suscripciones_push`. */
  const cambiarReal = async (activar: boolean): Promise<boolean> => {
    if (!activar) {
      setOcupado(true);
      try {
        const endpoint = await cancelarSuscripcion().catch(() => null);
        if (endpoint) await borrarSuscripcionPush(endpoint);
        setSuscrito(false);
        if (await guardarPreferencia(false)) toast.ok('Ya no recibirás avisos en el móvil.');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'No se ha podido desactivar.');
      } finally {
        setOcupado(false);
      }
      return false;
    }
    if (iosSinInstalar()) {
      toast.info('En iPhone y iPad, primero instala la app en la pantalla de inicio.');
      onInstalar();
      return false;
    }
    if (!soportaPush()) { toast.error(MENSAJE_SIN_SOPORTE); return false; }
    if (estadoPermiso() === 'denied') { toast.error(MENSAJE_PERMISO_DENEGADO); return false; }
    if (!clavePublicaVapid()) { toast.error('Las notificaciones aún no están configuradas. Avísanos en recepción.'); return false; }
    setOcupado(true);
    try {
      const s = await suscribir(clavePublicaVapid());
      await guardarSuscripcionPush(cliente.id, s);
      setSuscrito(true);
      if (await guardarPreferencia(true)) { toast.ok('Recibirás los avisos del centro en este móvil.'); return true; }
      return false;
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg === 'PERMISO_DENEGADO') toast.error(MENSAJE_PERMISO_DENEGADO);
      else if (msg === 'PERMISO_NO_CONCEDIDO') toast.info('No has dado permiso para los avisos. Puedes activarlos más tarde.');
      else toast.error(msg || 'No se han podido activar las notificaciones en este móvil.');
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const cambiarPush = async (activar: boolean): Promise<boolean> => {
    if (ocupado) return false;
    return modo === 'SUPABASE' ? cambiarReal(activar) : cambiarDemo(activar);
  };

  return { suscrito, setSuscrito, ocupado, setOcupado, cambiarPush };
}

/** Pasos para dejar la app en la pantalla de inicio (en iPhone hace falta para recibir avisos). */
export function HojaInstalar({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  return (
    <Hoja abierta={abierta} onCerrar={onCerrar} titulo="Instalar la app">
      <p className="text-ink-soft">Sigue estos pasos según tu móvil. Solo hay que hacerlo una vez.</p>
      <div className="mt-4 space-y-4">
        <Tarjeta className="p-4 bg-sand border-0 shadow-none">
          <p className="font-semibold text-lg mb-2">iPhone o iPad (Safari)</p>
          <ol className="space-y-2 list-decimal pl-5">
            <li>Toca el botón <span className="inline-flex items-center gap-1 font-semibold"><Share className="h-4 w-4" /> Compartir</span> en la parte de abajo de la pantalla.</li>
            <li>Baja y elige <span className="font-semibold">"Añadir a pantalla de inicio"</span>.</li>
            <li>Toca <span className="font-semibold">"Añadir"</span>. ¡Listo!</li>
          </ol>
        </Tarjeta>
        <Tarjeta className="p-4 bg-sand border-0 shadow-none">
          <p className="font-semibold text-lg mb-2">Android (Chrome)</p>
          <ol className="space-y-2 list-decimal pl-5">
            <li>Toca el menú <span className="inline-flex items-center gap-1 font-semibold"><MoreVertical className="h-4 w-4" /> (tres puntos)</span> arriba a la derecha.</li>
            <li>Elige <span className="font-semibold">"Instalar aplicación"</span> o <span className="font-semibold">"Añadir a pantalla de inicio"</span>.</li>
            <li>Confirma con <span className="font-semibold">"Instalar"</span>. ¡Listo!</li>
          </ol>
        </Tarjeta>
      </div>
      <Boton ancho tamano="lg" className="mt-5" onClick={onCerrar}>Entendido</Boton>
    </Hoja>
  );
}

// ---------------------------------------------------------------------------
// Tarjeta de Inicio: animar a activarlos
// ---------------------------------------------------------------------------

export type TarjetaAvisos = 'ACTIVAR' | 'INSTALAR' | null;

/**
 * ¿Hay que animar a este alumno a activar los avisos en este móvil?
 *   · ACTIVAR: se pueden activar con un toque.
 *   · INSTALAR: en iPhone o iPad hay que dejar antes la app en la pantalla de inicio.
 *   · null: ya los tiene aquí, no se puede hacer nada desde la app (navegador sin notificaciones o con el
 *     permiso bloqueado) o dijo "Ahora no" hace menos de DIAS_SIN_INSISTIR días.
 */
export function tarjetaAvisos(a: {
  modo: 'DEMO' | 'SUPABASE';
  /** El alumno tiene activada la preferencia de avisos. */
  preferencia: boolean;
  /** Este navegador tiene suscripción (null = aún no se sabe). Solo cuenta en SUPABASE. */
  suscrito: boolean | null;
  iosSinInstalar: boolean;
  soporta: boolean;
  permiso: EstadoPermiso;
  hayClave: boolean;
  /** Cuándo dijo "Ahora no" (instante ISO) o null. */
  luegoEl: string | null;
  ahora: Date;
}): TarjetaAvisos {
  if (a.luegoEl) {
    const desde = Date.parse(a.luegoEl);
    if (Number.isFinite(desde) && a.ahora.getTime() - desde < DIAS_SIN_INSISTIR * 86_400_000) return null;
  }
  if (a.modo !== 'SUPABASE') return a.preferencia ? null : 'ACTIVAR';
  // Todavía no se sabe si este móvil está suscrito: no se enseña nada (evita que aparezca y desaparezca).
  if (a.suscrito === null) return null;
  if (a.preferencia && a.suscrito) return null;
  if (a.iosSinInstalar) return 'INSTALAR';
  if (!a.soporta || a.permiso === 'denied' || !a.hayClave) return null;
  return 'ACTIVAR';
}

const claveLuego = (clienteId: string) => `np-avisos-movil-luego:${clienteId}`;
function leer(clave: string): string | null {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function escribir(clave: string, valor: string) {
  try { localStorage.setItem(clave, valor); } catch { /* sin almacenamiento */ }
}

/** Tarjeta de Inicio para quien no tiene los avisos activados en este móvil. */
export function TarjetaActivarAvisos() {
  const { cliente } = useCliente();
  const modo = useModo();
  const [instalar, setInstalar] = useState(false);
  const { suscrito, ocupado, cambiarPush } = useAvisosMovil(() => setInstalar(true));
  const [luegoEl, setLuegoEl] = useState(() => leer(claveLuego(cliente.id)));
  const [ahora] = useState(() => new Date());
  const tipo = tarjetaAvisos({
    modo, preferencia: cliente.notificacionesPush, suscrito, iosSinInstalar: iosSinInstalar(), soporta: soportaPush(), permiso: estadoPermiso(),
    hayClave: !!clavePublicaVapid(), luegoEl, ahora,
  });
  if (!tipo) return <HojaInstalar abierta={instalar} onCerrar={() => setInstalar(false)} />;
  const ahoraNo = () => { const v = new Date().toISOString(); escribir(claveLuego(cliente.id), v); setLuegoEl(v); };
  return (
    <>
      <Tarjeta className="p-4 mb-4 relative">
        <button type="button" onClick={ahoraNo} aria-label="Ahora no" className="absolute top-2 right-2 h-9 w-9 rounded-full flex items-center justify-center text-ink-muted hover:bg-sand tap"><X className="h-5 w-5" /></button>
        <div className="flex items-start gap-3 pr-8">
          <span className="h-11 w-11 rounded-full bg-beige-100 text-cocoa flex items-center justify-center shrink-0"><BellRing className="h-6 w-6" /></span>
          <div>
            <p className="font-semibold text-[17px] leading-tight">¿Te recordamos tus clases?</p>
            <p className="text-sm text-ink-soft mt-0.5">
              {tipo === 'INSTALAR'
                ? 'En iPhone, deja antes la app en tu pantalla de inicio. Así te avisamos la tarde anterior a cada clase y si se cancela alguna.'
                : 'Activa los avisos en este móvil: te avisamos la tarde anterior a cada clase, si se cancela alguna o si entras desde la lista de espera.'}
            </p>
          </div>
        </div>
        <div className="mt-3">
          {tipo === 'INSTALAR'
            ? <Boton ancho onClick={() => setInstalar(true)}>Ver cómo instalarla</Boton>
            : <Boton ancho cargando={ocupado} onClick={() => void cambiarPush(true)}><BellRing className="h-5 w-5" /> Activar avisos</Boton>}
        </div>
      </Tarjeta>
      <HojaInstalar abierta={instalar} onCerrar={() => setInstalar(false)} />
    </>
  );
}
