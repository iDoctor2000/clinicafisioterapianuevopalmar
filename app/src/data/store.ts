import { create, type StateCreator, type StoreApi, type UseBoundStore } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Sesion } from '@/domain/types';
import { DB_VERSION, dbVacio, type Db } from './db';
import { crearSeed } from './seed';
import * as comandos from './comandos';
import { generarClasesPendientes, type Ctx, type Resultado } from './comandos';
import type { ArgsComando, NombreComando, ValorComando } from './tiposComandos';
import { hayServidor, servidor } from './supabase/cliente';
import { cargarConsultas, cargarDb, cargarLecturas, cargarPagos, cargarSeguimientos } from './supabase/cargar';
import { ejecutarRemoto } from './supabase/comandos';
import * as auth from './supabase/auth';
import { alRegistrarError, esStandalone, registrar } from '@/lib/diagnostico';
import { activarTiempoReal } from './supabase/tiempoReal';
import { enviarPushPendientes, invocarEnvioPush } from './supabase/push';

export type Modo = 'DEMO' | 'SUPABASE';

interface Estado {
  /** DEMO: datos en memoria/localStorage. SUPABASE: datos del servidor (no se persisten en el navegador). */
  modo: Modo;
  db: Db;
  sesion: Sesion | null;
  /** Solo SUPABASE: usuario autenticado (aunque no esté dado de alta como cliente/trabajador). */
  usuarioAuth: auth.UsuarioAuth | null;
  /** Solo SUPABASE: carga inicial en curso. */
  cargando: boolean;
  /** Solo SUPABASE: error de la carga inicial (la UI ofrece "Reintentar"). */
  errorCarga: string | null;
  /** Solo SUPABASE: el usuario ha llegado desde el enlace de "he olvidado mi contraseña". */
  recuperandoContrasena: boolean;
  /** Último resultado de un comando (para avisos en pantalla). */
  ultimoError: string | null;
  /** Solo SUPABASE: por qué se ha vuelto a la pantalla de acceso sin que el usuario cerrase sesión (caducó). */
  avisoAcceso: string | null;
  /** Arranque (una vez, al montar la app): en SUPABASE restaura la sesión y carga los datos. */
  arrancar: () => Promise<void>;
  /** Solo DEMO: entra como el usuario indicado sin contraseña. */
  iniciarSesion: (userId: string) => void;
  /** Solo SUPABASE. */
  iniciarSesionEmail: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  crearCuentaEmail: (email: string, password: string) => Promise<{ ok: true; pendienteConfirmar: boolean } | { ok: false; error: string }>;
  cerrarSesion: () => Promise<void>;
  /** Solo SUPABASE: vuelve a leer la instantánea del servidor. */
  recargar: () => Promise<void>;
  terminarRecuperacionContrasena: () => void;
  /**
   * Ejecuta un comando. Siempre devuelve una promesa (en DEMO resuelta al instante);
   * en SUPABASE resuelve después de recargar los datos, así la UI ya ve el estado fresco.
   */
  ejecutar: <K extends NombreComando>(nombre: K, args: ArgsComando<K>) => Promise<Resultado<ValorComando<K>>>;
  reiniciarDemo: () => void;
  mantenimientoDiario: () => void;
}

const STORAGE_KEY = 'np-pilates-demo-v1';
const MODO: Modo = hayServidor() ? 'SUPABASE' : 'DEMO';

// 0035: los errores que ve la gente se anotan también en el servidor (sin bloquear ni fallar nunca).
if (MODO === 'SUPABASE') {
  alRegistrarError((e) => {
    void servidor().rpc('registrar_error_app', {
      p_tipo: e.tipo, p_mensaje: e.mensaje, p_pantalla: e.pantalla, p_detalle: e.detalle,
      p_version: __BUILD_TIME__, p_navegador: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    }).then(() => undefined, () => undefined);
  });
}

/**
 * 0048: el equipo anota qué versión de la app lleva cada vez que la abre (o vuelve a ella tras media hora).
 * Lo leen el diagnóstico y el bot (/informehoy). Nunca bloquea ni falla: sin la migración, no hace nada.
 */
const MS_ENTRE_APERTURAS = 30 * 60 * 1000;
let ultimaApertura = 0;
export function anotarApertura(sesion: Sesion | null, ahora = Date.now()): void {
  if (MODO !== 'SUPABASE' || sesion?.tipo !== 'TRABAJADOR') return;
  if (ahora - ultimaApertura < MS_ENTRE_APERTURAS) return;
  ultimaApertura = ahora;
  void servidor().rpc('registrar_apertura', {
    p_version: __BUILD_TIME__, p_navegador: typeof navigator !== 'undefined' ? navigator.userAgent : '', p_instalada: esStandalone(),
  }).then(() => undefined, () => undefined);
}

function sesionDeUsuario(db: Db, userId: string): Sesion | null {
  const u = db.usuarios.find((x) => x.id === userId);
  if (!u) return null;
  if (u.tipo === 'CLIENTE' && u.clienteId) {
    const c = db.clientes.find((x) => x.id === u.clienteId);
    if (!c) return null;
    return { tipo: 'CLIENTE', userId: u.id, clienteId: c.id, nombre: c.nombre };
  }
  if (u.tipo === 'TRABAJADOR' && u.trabajadorId) {
    const t = db.trabajadores.find((x) => x.id === u.trabajadorId);
    if (!t) return null;
    return { tipo: 'TRABAJADOR', userId: u.id, trabajadorId: t.id, nombre: t.nombre, permisos: t.permisos, rol: t.rol, veFinanzas: t.veFinanzas === true, gestionaHorario: t.gestionaHorario === true, atiendeBuzon: t.atiendeBuzon === true };
  }
  return null;
}

/**
 * Solo SUPABASE: comandos que únicamente cambian unas pocas tablas. Tras ellos se vuelven a leer solo esas
 * (≈ 0,5 s) en vez de todo el centro (≈ 3 s). El resto recarga todo.
 */
const recargaParcial: { [K in NombreComando]?: (db: Db) => Promise<Db> } = {
  guardarPago: async (db) => ({ ...db, pagos: await cargarPagos() }),
  borrarPago: async (db) => ({ ...db, pagos: await cargarPagos() }),
  // Buzón (0052): escribir y contestar solo cambia las consultas (y, al abrirlas el alumno, sus avisos leídos).
  enviarConsulta: async (db) => ({ ...db, consultas: await cargarConsultas() }),
  responderConsulta: async (db) => ({ ...db, consultas: await cargarConsultas() }),
  cerrarConsulta: async (db) => ({ ...db, consultas: await cargarConsultas() }),
  leerConsulta: async (db) => {
    const [consultas, lecturas] = await Promise.all([cargarConsultas(), cargarLecturas()]);
    return { ...db, consultas, lecturas };
  },
  // Seguimiento (0056): apuntar una nota o una pausa solo cambia esa tabla.
  anotarSeguimiento: async (db) => ({ ...db, seguimientos: await cargarSeguimientos() }),
  quitarPausaSeguimiento: async (db) => ({ ...db, seguimientos: await cargarSeguimientos() }),
};

/**
 * Órdenes en curso, por nombre y argumentos. Si llega la misma orden mientras la primera aún se está guardando
 * (doble toque en un botón), no se vuelve a mandar: recibe el mismo resultado que la primera. Si no, la segunda
 * fallaría con mensajes como «Ya tienes plaza en esta clase» aunque todo haya ido bien.
 */
const enCurso = new Map<string, Promise<Resultado<unknown>>>();

/** Recarga completa en curso (se comparte: varias peticiones seguidas hacen como mucho una más al terminar). */
let recargaEnCurso: Promise<void> | null = null;
let otraRecarga = false;

let detenerTiempoReal: (() => void) | null = null;
let detenerAuth: (() => void) | null = null;
/** true mientras el usuario está pulsando "Cerrar sesión" (para distinguirlo de una sesión caducada). */
let cerrandoSesion = false;

/** Envía las notificaciones push de un aviso sin bloquear al usuario (la Edge Function `enviar-push`). */
function enviarPushDeAviso(avisoId: string): void {
  invocarEnvioPush({ avisoId })
    .then((r) => { if (r.fallidas > 0 || r.borradas > 0) console.warn('[push] Aviso enviado con incidencias:', r); })
    .catch((e) => console.warn('[push] No se han podido enviar las notificaciones del aviso:', e instanceof Error ? e.message : e));
}

/**
 * Solo SUPABASE: acciones que se disparan después de que un comando haya tenido éxito
 * (con la instantánea ya recargada). No bloquean ni afectan al resultado del comando.
 */
const despuesDe: { [K in NombreComando]?: (args: ArgsComando<K>, valor: ValorComando<K>, db: Db) => void } = {
  publicarAviso: (_args, aviso) => enviarPushDeAviso(aviso.id),
  anunciarClienteDelMes: (_args, valor) => { if (valor.avisoId) enviarPushDeAviso(valor.avisoId); },
  cancelarClase: (args, valor, db) => {
    if (!args.avisar || valor.afectados === 0) return;
    // La RPC crea el aviso de cancelación: es el más reciente dirigido a esa clase.
    const aviso = db.avisos
      .filter((a) => a.destino.tipo === 'CLASE' && a.destino.claseId === args.claseId)
      .sort((a, b) => b.publicadoEl.localeCompare(a.publicadoEl))[0];
    if (aviso) enviarPushDeAviso(aviso.id);
    else console.warn('[push] No se ha encontrado el aviso de la clase cancelada; no se envían notificaciones.');
  },
  // Acciones que pueden liberar una plaza: si alguien entra desde la lista de espera, la base de
  // datos deja su aviso pendiente y aquí se manda por push (0021).
  cancelarReserva: () => { void enviarPushPendientes(); },
  // 0054: la plaza que deja al cambiar su clase puede ser para alguien de la lista de espera.
  cambiarReserva: () => { void enviarPushPendientes(); },
  quitarAlumno: () => { void enviarPushPendientes(); },
  guardarPlantilla: () => { void enviarPushPendientes(); },
  eliminarPlantilla: () => { void enviarPushPendientes(); },
  // 0039: al publicar se liberan las plazas retenidas y puede entrar gente de la lista de espera.
  publicarCambios: () => { void enviarPushPendientes(); },
  // 0052: la base de datos deja preparado el aviso al móvil (al equipo o al alumno) y aquí se manda.
  enviarConsulta: () => { void enviarPushPendientes(); },
  responderConsulta: () => { void enviarPushPendientes(); },
};

const crearEstado: StateCreator<Estado> = (set, get) => {
  /** SUPABASE: carga la instantánea y resuelve la sesión del usuario autenticado. */
  const cargarYResolver = async (usuario: auth.UsuarioAuth | null): Promise<void> => {
    if (!usuario) {
      set({ usuarioAuth: null, sesion: null, db: dbVacio() });
      return;
    }
    const t0 = performance.now();
    const db = await cargarDb();
    const sesion = auth.sesionDesdeUsuario(usuario, db);
    registrar('arranque', `Datos cargados del servidor (${Math.round(performance.now() - t0)} ms)`, { usuario: usuario.email, sesion: sesion ? { tipo: sesion.tipo, nombre: sesion.nombre } : 'sin ficha vinculada', clases: db.clases.length, reservas: db.reservas.length });
    set({ db, usuarioAuth: usuario, sesion, errorCarga: null, avisoAcceso: null });
    // Por si la noche anterior (o un cambio hecho desde otro sitio) dejó avisos de la lista de espera sin mandar.
    if (sesion) void enviarPushPendientes();
  };

  const activarEscucha = () => {
    // Se llama tras cada entrada o arranque con sesión: buen momento para anotar la apertura (0048).
    anotarApertura(get().sesion);
    if (detenerTiempoReal) return;
    detenerTiempoReal = activarTiempoReal(() => {
      if (get().usuarioAuth) void get().recargar();
    });
  };
  const detenerEscucha = () => {
    detenerTiempoReal?.();
    detenerTiempoReal = null;
  };

  /** Cuerpo real de `ejecutar` (sin el registro de diagnóstico). */
  const ejecutarInterno = async (nombre: NombreComando, args: unknown): Promise<Resultado<unknown>> => {
    const { db, sesion } = get();
    if (!sesion) return { ok: false, error: 'Sesión no iniciada.' };

    if (MODO === 'SUPABASE') {
      // Antes de tocar el servidor: si la sesión ha caducado y no se puede refrescar, no se manda nada
      // (saldría con la clave anónima → "permission denied"); la librería emite SALIDA y se vuelve a la entrada.
      if (!(await auth.haySesionViva())) {
        set({ ultimoError: auth.SESION_CADUCADA });
        return { ok: false, error: auth.SESION_CADUCADA };
      }
      const rr = await ejecutarRemoto(nombre, args as never, sesion);
      if (!rr.ok) {
        set({ ultimoError: rr.error });
        return rr;
      }
      const parcial = recargaParcial[nombre] as ((db: Db) => Promise<Db>) | undefined;
      let hecho = false;
      if (parcial) {
        try {
          const t0 = performance.now();
          set({ db: await parcial(get().db) });
          registrar('arranque', `Datos recargados en parte tras ${nombre} (${Math.round(performance.now() - t0)} ms)`);
          hecho = true;
          // Si había una recarga completa a medias, pudo leer los datos de antes: que se repita al terminar.
          if (recargaEnCurso) otraRecarga = true;
        } catch (e) {
          console.warn(`[supabase] Recarga parcial tras ${nombre} fallida; se recarga todo:`, e instanceof Error ? e.message : String(e));
        }
      }
      if (!hecho) await get().recargar();
      const fresco = get().db;
      set({ ultimoError: null });
      const valor = rr.valor(fresco);
      try {
        (despuesDe[nombre] as ((a: unknown, v: unknown, db: Db) => void) | undefined)?.(args, valor, fresco);
      } catch (e) {
        console.warn(`[push] Error tras el comando ${nombre}:`, e);
      }
      return { ok: true, db: fresco, valor };
    }

    const fn = comandos[nombre] as (ctx: Ctx, a: unknown) => Resultado<unknown>;
    const r = fn({ db, sesion, ahora: new Date() }, args);
    if (r.ok) {
      set({ db: r.db, ultimoError: null });
      // Si la sesión es de un trabajador y se editó a sí mismo, refrescar permisos.
      if (sesion.tipo === 'TRABAJADOR') set({ sesion: sesionDeUsuario(r.db, sesion.userId) ?? sesion });
    } else {
      set({ ultimoError: r.error });
    }
    return r;
  };

  return {
    modo: MODO,
    db: MODO === 'DEMO' ? crearSeed() : dbVacio(),
    sesion: null,
    usuarioAuth: null,
    cargando: MODO === 'SUPABASE',
    errorCarga: null,
    recuperandoContrasena: false,
    ultimoError: null,
    avisoAcceso: null,

    arrancar: async () => {
      if (MODO === 'DEMO') {
        get().mantenimientoDiario();
        return;
      }
      set({ cargando: true, errorCarga: null });
      try {
        if (!detenerAuth) {
          detenerAuth = auth.suscribirAuth((evento, usuario) => {
            registrar('auth', `Evento de autenticación: ${evento}`, { usuario: usuario?.email });
            if (evento === 'RECUPERACION_CONTRASENA') set({ recuperandoContrasena: true });
            if (evento === 'SALIDA') {
              // Si no ha sido el usuario (botón "Cerrar sesión"), es que Supabase ha dado la sesión por
              // perdida (token caducado y refresco rechazado): se avisa en la pantalla de entrada.
              const expulsado = !cerrandoSesion && get().usuarioAuth !== null;
              if (expulsado) registrar('auth', 'Sesión caducada: Supabase ha rechazado el refresco del token');
              detenerEscucha();
              set({ usuarioAuth: null, sesion: null, db: dbVacio(), avisoAcceso: expulsado ? auth.SESION_CADUCADA : null });
            }
            // Sesión iniciada en otra pestaña (o desde el enlace de recuperación): cargar si aún no tenemos a ese usuario.
            if (evento === 'ENTRADA' && usuario && get().usuarioAuth?.id !== usuario.id) {
              set({ cargando: true });
              cargarYResolver(usuario)
                .then(activarEscucha)
                .catch((e) => set({ errorCarga: e instanceof Error ? e.message : String(e) }))
                .finally(() => set({ cargando: false }));
            }
          });
        }
        const usuario = await auth.usuarioActual();
        await cargarYResolver(usuario);
        if (usuario) activarEscucha();
        auth.limpiarUrlTrasAcceso();
      } catch (e) {
        registrar('error', `Error en el arranque: ${e instanceof Error ? e.message : String(e)}`, e);
        set({ errorCarga: e instanceof Error ? e.message : String(e) });
      } finally {
        set({ cargando: false });
      }
    },

    iniciarSesion: (userId) => set({ sesion: sesionDeUsuario(get().db, userId) }),

    iniciarSesionEmail: async (email, password) => {
      const r = await auth.iniciarSesionEmail(email, password);
      registrar('auth', r.ok ? 'Entrada con contraseña correcta' : `Entrada con contraseña fallida: ${r.error}`, { email });
      if (!r.ok) return r;
      set({ cargando: true, errorCarga: null });
      try {
        await cargarYResolver(r.usuario);
        activarEscucha();
        return { ok: true };
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        set({ errorCarga: error });
        return { ok: false, error };
      } finally {
        set({ cargando: false });
      }
    },

    crearCuentaEmail: async (email, password) => {
      const r = await auth.crearCuenta(email, password);
      registrar('auth', r.ok ? `Cuenta creada (pendiente de confirmar: ${r.pendienteConfirmar ? 'sí' : 'no'})` : `Crear cuenta fallido: ${r.error}`, { email });
      if (!r.ok) return r;
      if (r.pendienteConfirmar || !r.usuario) return { ok: true, pendienteConfirmar: true };
      set({ cargando: true, errorCarga: null });
      try {
        await cargarYResolver(r.usuario);
        activarEscucha();
        return { ok: true, pendienteConfirmar: false };
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        set({ errorCarga: error });
        return { ok: false, error };
      } finally {
        set({ cargando: false });
      }
    },

    cerrarSesion: async () => {
      if (MODO === 'SUPABASE') {
        detenerEscucha();
        cerrandoSesion = true;
        try {
          await auth.cerrarSesion();
        } finally {
          cerrandoSesion = false;
        }
        set({ sesion: null, usuarioAuth: null, db: dbVacio(), recuperandoContrasena: false, avisoAcceso: null });
      } else {
        set({ sesion: null });
      }
    },

    recargar: async () => {
      if (MODO !== 'SUPABASE') return;
      // Si ya hay una en marcha, no se lanza otra a la vez: se pide una más al terminar y se espera a esa.
      if (recargaEnCurso) { otraRecarga = true; return recargaEnCurso; }
      recargaEnCurso = (async () => {
        do {
          otraRecarga = false;
          const usuario = get().usuarioAuth;
          if (!usuario) return;
          if (!(await auth.haySesionViva())) return; // caducada: el evento SALIDA ya vacía el estado
          try {
            await cargarYResolver(usuario);
          } catch (e) {
            console.warn('[supabase] No se han podido recargar los datos:', e instanceof Error ? e.message : String(e));
          }
        } while (otraRecarga);
      })().finally(() => { recargaEnCurso = null; });
      return recargaEnCurso;
    },

    terminarRecuperacionContrasena: () => set({ recuperandoContrasena: false }),

    ejecutar: ((nombre: NombreComando, args: unknown) => {
      let clave: string;
      try { clave = `${nombre}|${JSON.stringify(args) ?? ''}`; } catch { clave = ''; }
      const repetida = clave ? enCurso.get(clave) : undefined;
      if (repetida) {
        registrar('comando', `${nombre} repetido mientras se guardaba: se ignora`, { args });
        return repetida;
      }
      const promesa = (async () => {
        const t0 = performance.now();
        const r = await ejecutarInterno(nombre, args);
        const ms = Math.round(performance.now() - t0);
        if (r.ok) registrar('comando', `${nombre} correcto (${ms} ms)`, { args });
        else registrar('comando', `${nombre} FALLIDO (${ms} ms): ${r.error}`, { args });
        return r;
      })();
      if (clave) {
        enCurso.set(clave, promesa);
        void promesa.finally(() => { if (enCurso.get(clave) === promesa) enCurso.delete(clave); });
      }
      return promesa;
    }) as Estado['ejecutar'],

    reiniciarDemo: () => {
      if (MODO === 'DEMO') set({ db: crearSeed(), sesion: null });
    },

    // En SUPABASE el mantenimiento lo hace pg_cron en el servidor.
    mantenimientoDiario: () => {
      if (MODO === 'DEMO') set({ db: generarClasesPendientes(get().db, new Date()) });
    },
  };
};

/**
 * En DEMO la instantánea se persiste en localStorage. En SUPABASE no se guarda
 * nada en el navegador (datos personales y de salud): cada arranque recarga del servidor.
 */
export const useStore: UseBoundStore<StoreApi<Estado>> =
  MODO === 'DEMO'
    ? create<Estado>()(
        persist(crearEstado, {
          name: STORAGE_KEY,
          storage: createJSONStorage(() => localStorage),
          version: DB_VERSION,
          migrate: () => ({ db: crearSeed(), sesion: null, ultimoError: null }) as unknown as Estado,
          partialize: (s) => ({ db: s.db, sesion: s.sesion }) as Estado,
        }),
      )
    : create<Estado>()(crearEstado);

export const useDb = () => useStore((s) => s.db);
export const useSesion = () => useStore((s) => s.sesion);
export const useModo = () => useStore((s) => s.modo);

// 0048: al volver a la app tras un rato, también cuenta como abrirla.
if (MODO === 'SUPABASE' && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') anotarApertura(useStore.getState().sesion);
  });
}
