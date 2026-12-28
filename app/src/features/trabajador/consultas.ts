/** Consultas puras de la zona trabajador (sin efectos, sin React). */
import { format, parseISO, subMonths, startOfMonth, endOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Actividad, Clase, Cliente, Contrato, DiaSemana, EntradaListaEspera, Id, ISODate, PlantillaClase, Reserva, Tarifa, Trabajador } from '@/domain/types';
import type { Db } from '@/data/db';
import { contratoActivoDe, recuperacionesDisponiblesDe, tarifaDe, vistaClase, type ClaseVista } from '@/data/selectores';
import { ordenListaEspera } from '@/domain/rules';
import { aISODate, diaSemanaDe, diasEntre, esPasada, estaEntre, inicioSemana, sumarDias } from '@/domain/fechas';

// ---------------------------------------------------------------------------
// Cambios del horario sin publicar (0039)
// ---------------------------------------------------------------------------

export interface CambiosSinPublicar {
  /** Franjas en borrador (los alumnos no las ven). */
  franjas: PlantillaClase[];
  /** Clases futuras sin publicar (de franjas en borrador o extraordinarias nuevas). */
  clases: Clase[];
  /** Plazas que liberó el equipo en clases futuras y los alumnos no ven. */
  plazas: number;
  hay: boolean;
}

export function cambiosSinPublicar(db: Db, ahora: Date): CambiosSinPublicar {
  const franjas = db.plantillas.filter((p) => p.publicada === false && !p.eliminadaEl);
  const futuras = db.clases.filter((c) => c.estado === 'PROGRAMADA' && !esPasada(c.fecha, c.horaInicio, ahora));
  const clases = futuras.filter((c) => c.publicada === false);
  const plazas = futuras.reduce((n, c) => n + ((c.plazasRetenidas ?? 0) > 0 ? vistaClase(db, c).retenidas : 0), 0);
  return { franjas, clases, plazas, hay: franjas.length > 0 || clases.length > 0 || plazas > 0 };
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export interface ResumenCliente {
  cliente: Cliente;
  contrato: Contrato | null;
  tarifa: Tarifa | null;
  recuperaciones: number;
}

export function resumenCliente(db: Db, cliente: Cliente, hoy: ISODate): ResumenCliente {
  const contrato = contratoActivoDe(db, cliente.id, hoy);
  return { cliente, contrato, tarifa: tarifaDe(db, contrato), recuperaciones: recuperacionesDisponiblesDe(db, cliente.id, hoy).length };
}

/** Otras fichas con el mismo nombre y apellidos (sin tildes ni mayúsculas): posibles duplicados. */
export function fichasConMismoNombre(db: Db, nombre: string, apellidos: string, excepto?: Id): Cliente[] {
  const clave = normalizar(`${nombre} ${apellidos}`).replace(/\s+/g, ' ').trim();
  if (!clave) return [];
  return db.clientes.filter((c) => c.id !== excepto && normalizar(`${c.nombre} ${c.apellidos}`).replace(/\s+/g, ' ').trim() === clave);
}

export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Busca por nombre, apellidos, DNI o teléfono (sin acentos, sin espacios en el teléfono). */
export function buscarClientes(db: Db, texto: string, soloActivos: boolean): Cliente[] {
  const q = normalizar(texto);
  const qTel = q.replace(/\s+/g, '');
  return db.clientes
    .filter((c) => !soloActivos || c.activo)
    .filter((c) => {
      if (!q) return true;
      const nombre = normalizar(`${c.nombre} ${c.apellidos}`);
      return nombre.includes(q) || normalizar(c.dni).includes(q) || (qTel.length > 0 && c.telefono.replace(/\s+/g, '').includes(qTel))
        // 0055: también por población o código postal (desde 3 letras, para no mezclar con el nombre al empezar a escribir).
        || (q.length >= 3 && (normalizar(c.poblacion ?? '').includes(q) || (c.codigoPostal ?? '').includes(qTel)));
    })
    .sort((a, b) => `${a.apellidos} ${a.nombre}`.localeCompare(`${b.apellidos} ${b.nombre}`, 'es'));
}

export interface HistorialAsistencia {
  asistidas: number;
  faltas: number;
  canceladas: number;
  recuperables: number;
  noRecuperables: number;
  porCentro: number;
}

export function historialAsistencia(db: Db, clienteId: Id): HistorialAsistencia {
  const h: HistorialAsistencia = { asistidas: 0, faltas: 0, canceladas: 0, recuperables: 0, noRecuperables: 0, porCentro: 0 };
  for (const r of db.reservas) {
    if (r.clienteId !== clienteId) continue;
    if (r.estado === 'RESERVADA') {
      if (r.asistencia === 'ASISTE') h.asistidas += 1;
      if (r.asistencia === 'NO_ASISTE') h.faltas += 1;
    } else {
      h.canceladas += 1;
      if (r.estado === 'CANCELADA_RECUPERABLE') h.recuperables += 1;
      if (r.estado === 'CANCELADA_NO_RECUPERABLE') h.noRecuperables += 1;
      if (r.estado === 'CANCELADA_CENTRO') h.porCentro += 1;
    }
  }
  return h;
}

export function contratosDeCliente(db: Db, clienteId: Id): Contrato[] {
  return db.contratos.filter((c) => c.clienteId === clienteId).sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio));
}

export function plantillaVista(db: Db, plantillaId: Id): { plantilla: PlantillaClase; actividad: Actividad | null; monitor: Trabajador | null } | null {
  const plantilla = db.plantillas.find((p) => p.id === plantillaId);
  if (!plantilla) return null;
  return { plantilla, actividad: db.actividades.find((a) => a.id === plantilla.actividadId) ?? null, monitor: db.trabajadores.find((t) => t.id === plantilla.monitorId) ?? null };
}

// ---------------------------------------------------------------------------
// Clases y calendario
// ---------------------------------------------------------------------------

export function diasDeSemana(fecha: ISODate): ISODate[] {
  const lunes = inicioSemana(fecha);
  return diasEntre(lunes, sumarDias(lunes, 6));
}

/**
 * Clases canceladas que no aportan nada al calendario del personal y se ocultan:
 *  - las que nunca tuvieron a nadie (p. ej. canceladas a mano antes de eliminar su franja);
 *  - las de una franja que ya se eliminó del horario, tuvieran alumnos o no (a quién afectó se ve
 *    en la ficha de cada alumno, y ya recibieron aviso y recuperación).
 * Una clase cancelada con alumnos de una franja que sigue (p. ej. "monitor enfermo") se queda tachada.
 */
export function claseVisibleEnCalendario(db: Db, clase: Clase): boolean {
  if (clase.estado !== 'CANCELADA') return true;
  if (clase.plantillaId && db.plantillas.find((p) => p.id === clase.plantillaId)?.eliminadaEl) return false;
  return db.reservas.some((r) => r.claseId === clase.id);
}

export function clasesPorDiaDeSemana(db: Db, fecha: ISODate): { fecha: ISODate; clases: ClaseVista[] }[] {
  return diasDeSemana(fecha).map((f) => ({
    fecha: f,
    clases: db.clases.filter((c) => c.fecha === f && claseVisibleEnCalendario(db, c)).sort((a, b) => a.horaInicio.localeCompare(b.horaInicio)).map((c) => vistaClase(db, c)),
  }));
}

/** Un día en que a una franja activa le toca clase y no la hay (0047): el calendario del personal lo enseña con su motivo. */
export interface HuecoFranja {
  plantilla: PlantillaClase;
  actividad: Actividad;
  fecha: ISODate;
  /** QUITADA: alguien eliminó la clase (0042). SIN_CLASE: falta sin motivo conocido (no debería pasar). */
  motivo: 'QUITADA' | 'SIN_CLASE';
}

/** Franjas activas y vigentes del día sin clase ese día (desde hoy; los días de cierre no cuentan). */
export function huecosDeFranjas(db: Db, fecha: ISODate, hoy: ISODate): HuecoFranja[] {
  if (fecha < hoy || db.config.diasCierre.some((d) => d.fecha === fecha)) return [];
  const dia = diaSemanaDe(fecha);
  return db.plantillas
    .filter((p) => p.activa && !p.eliminadaEl && p.diaSemana === dia && (!p.vigenciaDesde || fecha >= p.vigenciaDesde) && (!p.vigenciaHasta || fecha <= p.vigenciaHasta))
    .filter((p) => !db.clases.some((c) => c.plantillaId === p.id && c.fecha === fecha))
    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))
    .flatMap((p) => {
      const actividad = db.actividades.find((a) => a.id === p.actividadId);
      if (!actividad) return [];
      const quitada = (db.clasesQuitadas ?? []).some((q) => q.plantillaId === p.id && q.fecha === fecha);
      return [{ plantilla: p, actividad, fecha, motivo: quitada ? 'QUITADA' as const : 'SIN_CLASE' as const }];
    });
}

export function clasesSueltasDe(vista: ClaseVista): number {
  return vista.reservas.filter((r) => r.estado === 'RESERVADA' && r.origen === 'CLASE_SUELTA').length;
}

/** Clases programadas de la misma actividad en los próximos 14 días (para proponer alternativa). */
export function alternativasPara(db: Db, clase: Clase, hoy: ISODate): ClaseVista[] {
  const hasta = sumarDias(hoy, 14);
  return db.clases
    .filter((c) => c.id !== clase.id && c.actividadId === clase.actividadId && c.estado === 'PROGRAMADA' && estaEntre(c.fecha, hoy, hasta))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.horaInicio.localeCompare(b.horaInicio))
    .map((c) => vistaClase(db, c));
}

/** Clases programadas próximas (para selectores de avisos y reservas). */
export function clasesProximas(db: Db, hoy: ISODate, dias = 14): ClaseVista[] {
  const hasta = sumarDias(hoy, dias);
  return db.clases
    .filter((c) => c.estado === 'PROGRAMADA' && estaEntre(c.fecha, hoy, hasta))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.horaInicio.localeCompare(b.horaInicio))
    .map((c) => vistaClase(db, c));
}

export function monitores(db: Db): Trabajador[] {
  return db.trabajadores.filter((t) => t.esMonitor && t.activo);
}

export function nombreTrabajador(db: Db, userIdOTrabajadorId: Id): string {
  const t = db.trabajadores.find((x) => x.id === userIdOTrabajadorId || x.userId === userIdOTrabajadorId);
  if (t) return `${t.nombre} ${t.apellidos}`.trim();
  if (userIdOTrabajadorId === 'sistema') return 'Sistema';
  const c = db.clientes.find((x) => x.id === userIdOTrabajadorId || x.userId === userIdOTrabajadorId);
  return c ? `${c.nombre} ${c.apellidos}` : userIdOTrabajadorId;
}

/** Franjas del horario sin las eliminadas (0021): se conservan solo por el historial de sus clases. */
export function plantillasVigentes(db: Db): PlantillaClase[] {
  return db.plantillas.filter((p) => !p.eliminadaEl);
}

export function plantillasPorDia(db: Db): Record<DiaSemana, PlantillaClase[]> {
  const r: Record<DiaSemana, PlantillaClase[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  for (const p of plantillasVigentes(db).sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))) r[p.diaSemana].push(p);
  return r;
}

/** Franjas fijas de una plantilla ocupadas por contratos activos de horario fijo. */
export function ocupacionFijaDePlantilla(db: Db, plantillaId: Id): number {
  return fijosDePlantilla(db, plantillaId).length;
}

/** Clientes con contrato activo de horario fijo en esa franja (los que impiden eliminarla). */
export function fijosDePlantilla(db: Db, plantillaId: Id): Cliente[] {
  const ids = db.contratos.filter((c) => c.estado === 'ACTIVO' && c.modalidad === 'FIJO' && c.franjasFijas.some((f) => f.plantillaId === plantillaId)).map((c) => c.clienteId);
  return db.clientes.filter((c) => ids.includes(c.id)).sort((a, b) => `${a.nombre} ${a.apellidos}`.localeCompare(`${b.nombre} ${b.apellidos}`, 'es'));
}

/** Qué pasaría al eliminar una franja: clases futuras con alumnos (se cancelan) y vacías (se borran). */
export function efectoEliminarPlantilla(db: Db, plantillaId: Id, ahora: Date): { conAlumnos: Clase[]; vacias: Clase[]; alumnos: number } {
  const futuras = db.clases.filter((c) => c.plantillaId === plantillaId && c.estado === 'PROGRAMADA' && !esPasada(c.fecha, c.horaInicio, ahora));
  const ocupadas = (c: Clase) => db.reservas.filter((r) => r.claseId === c.id && r.estado === 'RESERVADA').length;
  const conAlumnos = futuras.filter((c) => ocupadas(c) > 0);
  return { conAlumnos, vacias: futuras.filter((c) => ocupadas(c) === 0), alumnos: conAlumnos.reduce((n, c) => n + ocupadas(c), 0) };
}

export interface EsperaDeClase { entrada: EntradaListaEspera; cliente: Cliente | undefined; posicion: number; cambio: { clase: Clase; actividad: Actividad | undefined } | null }

/** Lista de espera de una clase por orden de llegada, con el alumno y la clase que cambiaría. */
export function listaEsperaDeClase(db: Db, claseId: Id): EsperaDeClase[] {
  return db.listaEspera
    .filter((e) => e.claseId === claseId)
    .sort(ordenListaEspera)
    .map((entrada, i) => {
      const reserva = entrada.reservaCambioId ? db.reservas.find((r) => r.id === entrada.reservaCambioId) : null;
      const clase = reserva ? db.clases.find((c) => c.id === reserva.claseId) : null;
      return { entrada, cliente: db.clientes.find((c) => c.id === entrada.clienteId), posicion: i + 1, cambio: clase ? { clase, actividad: db.actividades.find((a) => a.id === clase.actividadId) } : null };
    });
}

// ---------------------------------------------------------------------------
// Estadísticas
// ---------------------------------------------------------------------------

export type FranjaHoraria = 'TODAS' | 'MANANA' | 'TARDE';

export interface FiltroEstadisticas {
  desde: ISODate;
  hasta: ISODate;
  actividadId: Id | null;
  franja: FranjaHoraria;
}

export interface Estadisticas {
  clientesActivos: number;
  altas: number;
  bajas: number;
  clasesImpartidas: number;
  clasesCanceladas: number;
  ocupacionMedia: number; // 0-100
  plazasLibres: number;
  asistencias: number;
  faltas: number;
  cancelaciones: { total: number; recuperables: number; noRecuperables: number; centro: number };
  recuperacionesUsadas: number;
  bonoUsadas: number;
  porActividad: { actividad: Actividad; clases: number; ocupadas: number; plazas: number; porcentaje: number }[];
  porHora: { hora: string; clases: number; ocupadas: number; plazas: number; porcentaje: number }[];
}

export function esManana(hora: string): boolean {
  return hora < '15:00';
}

function cumpleFiltro(c: Clase, filtro: FiltroEstadisticas): boolean {
  if (!estaEntre(c.fecha, filtro.desde, filtro.hasta)) return false;
  if (filtro.actividadId && c.actividadId !== filtro.actividadId) return false;
  if (filtro.franja === 'MANANA' && !esManana(c.horaInicio)) return false;
  if (filtro.franja === 'TARDE' && esManana(c.horaInicio)) return false;
  return true;
}

export function calcularEstadisticas(db: Db, filtro: FiltroEstadisticas, ahora: Date): Estadisticas {
  const clases = db.clases.filter((c) => cumpleFiltro(c, filtro));
  const clasesIds = new Set(clases.map((c) => c.id));
  const impartidas = clases.filter((c) => c.estado === 'PROGRAMADA' && esPasada(c.fecha, c.horaInicio, ahora));
  const reservas = db.reservas.filter((r) => clasesIds.has(r.claseId));
  const ocupadasPorClase = new Map<Id, number>();
  for (const r of reservas) if (r.estado === 'RESERVADA') ocupadasPorClase.set(r.claseId, (ocupadasPorClase.get(r.claseId) ?? 0) + 1);

  let sumaPorc = 0;
  let libres = 0;
  for (const c of impartidas) {
    const oc = ocupadasPorClase.get(c.id) ?? 0;
    sumaPorc += c.plazas > 0 ? Math.min(1, oc / c.plazas) : 0;
    libres += Math.max(0, c.plazas - oc);
  }

  const cancel = { total: 0, recuperables: 0, noRecuperables: 0, centro: 0 };
  let asistencias = 0;
  let faltas = 0;
  let recUsadas = 0;
  let bonoUsadas = 0;
  for (const r of reservas) {
    if (r.estado === 'RESERVADA') {
      if (r.asistencia === 'ASISTE') asistencias += 1;
      if (r.asistencia === 'NO_ASISTE') faltas += 1;
      if (r.origen === 'RECUPERACION') recUsadas += 1;
      if (r.origen === 'BONO') bonoUsadas += 1;
    } else {
      cancel.total += 1;
      if (r.estado === 'CANCELADA_RECUPERABLE') cancel.recuperables += 1;
      if (r.estado === 'CANCELADA_NO_RECUPERABLE') cancel.noRecuperables += 1;
      if (r.estado === 'CANCELADA_CENTRO') cancel.centro += 1;
    }
  }

  const agrupar = <K,>(items: Clase[], clave: (c: Clase) => K) => {
    const m = new Map<K, { clases: number; ocupadas: number; plazas: number }>();
    for (const c of items) {
      const k = clave(c);
      const g = m.get(k) ?? { clases: 0, ocupadas: 0, plazas: 0 };
      g.clases += 1;
      g.ocupadas += ocupadasPorClase.get(c.id) ?? 0;
      g.plazas += c.plazas;
      m.set(k, g);
    }
    return m;
  };
  const baseOcupacion = impartidas.length > 0 ? impartidas : clases.filter((c) => c.estado === 'PROGRAMADA');
  const porAct = agrupar(baseOcupacion, (c) => c.actividadId);
  const porActividad = db.actividades
    .filter((a) => porAct.has(a.id))
    .map((a) => {
      const g = porAct.get(a.id)!;
      return { actividad: a, ...g, porcentaje: g.plazas ? Math.round((g.ocupadas / g.plazas) * 100) : 0 };
    })
    .sort((a, b) => b.porcentaje - a.porcentaje);
  const porH = agrupar(baseOcupacion, (c) => c.horaInicio);
  const porHora = Array.from(porH.entries())
    .map(([hora, g]) => ({ hora, ...g, porcentaje: g.plazas ? Math.round((g.ocupadas / g.plazas) * 100) : 0 }))
    .sort((a, b) => a.hora.localeCompare(b.hora));

  const altas = db.clientes.filter((c) => estaEntre(c.altaEl, filtro.desde, filtro.hasta)).length
    + db.contratos.filter((c) => estaEntre(c.fechaInicio, filtro.desde, filtro.hasta) && !estaEntre(db.clientes.find((x) => x.id === c.clienteId)?.altaEl ?? '', filtro.desde, filtro.hasta)).length;
  const conActivo = new Set(db.contratos.filter((c) => c.estado === 'ACTIVO').map((c) => c.clienteId));
  const bajas = db.clientes.filter((c) => c.bajaEl && estaEntre(c.bajaEl, filtro.desde, filtro.hasta)).length
    + db.contratos.filter((c) => c.estado !== 'ACTIVO' && estaEntre(c.fechaFin, filtro.desde, filtro.hasta) && !conActivo.has(c.clienteId)).length;

  return {
    clientesActivos: db.clientes.filter((c) => c.activo).length,
    altas,
    bajas,
    clasesImpartidas: impartidas.length,
    clasesCanceladas: clases.filter((c) => c.estado === 'CANCELADA').length,
    ocupacionMedia: impartidas.length ? Math.round((sumaPorc / impartidas.length) * 100) : 0,
    plazasLibres: libres,
    asistencias,
    faltas,
    cancelaciones: cancel,
    recuperacionesUsadas: recUsadas,
    bonoUsadas,
    porActividad,
    porHora,
  };
}

export interface MesAsistencias {
  mes: ISODate;
  etiqueta: string;
  asistencias: number;
  faltas: number;
}

/** Asistencias y faltas por mes de los últimos N meses (incluido el actual). */
export function asistenciasMensuales(db: Db, ahora: Date, meses = 6, actividadId: Id | null = null): MesAsistencias[] {
  const clasesPorId = new Map(db.clases.map((c) => [c.id, c]));
  const salida: MesAsistencias[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    const d = subMonths(ahora, i);
    const desde = aISODate(startOfMonth(d));
    const hasta = aISODate(endOfMonth(d));
    let asistencias = 0;
    let faltas = 0;
    for (const r of db.reservas) {
      if (r.estado !== 'RESERVADA') continue;
      const c = clasesPorId.get(r.claseId);
      if (!c || !estaEntre(c.fecha, desde, hasta)) continue;
      if (actividadId && c.actividadId !== actividadId) continue;
      if (r.asistencia === 'ASISTE') asistencias += 1;
      if (r.asistencia === 'NO_ASISTE') faltas += 1;
    }
    salida.push({ mes: desde, etiqueta: format(parseISO(desde), 'MMM', { locale: es }), asistencias, faltas });
  }
  return salida;
}

export function rangoMes(d: Date): { desde: ISODate; hasta: ISODate } {
  return { desde: aISODate(startOfMonth(d)), hasta: aISODate(endOfMonth(d)) };
}

// ---------------------------------------------------------------------------
// Reservas de un cliente
// ---------------------------------------------------------------------------

export function reservasDeClienteSeparadas(db: Db, clienteId: Id, ahora: Date): { proximas: Reserva[]; pasadas: Reserva[] } {
  const clases = new Map(db.clases.map((c) => [c.id, c]));
  const mias = db.reservas.filter((r) => r.clienteId === clienteId);
  const proximas = mias.filter((r) => { const c = clases.get(r.claseId); return c && !esPasada(c.fecha, c.horaInicio, ahora); });
  const pasadas = mias.filter((r) => { const c = clases.get(r.claseId); return c && esPasada(c.fecha, c.horaInicio, ahora); });
  const ord = (a: Reserva, b: Reserva) => { const ca = clases.get(a.claseId)!; const cb = clases.get(b.claseId)!; return ca.fecha.localeCompare(cb.fecha) || ca.horaInicio.localeCompare(cb.horaInicio); };
  return { proximas: proximas.sort(ord), pasadas: pasadas.sort((a, b) => -ord(a, b)) };
}

// ---------------------------------------------------------------------------
// Vistas Semana y Mes del calendario
// ---------------------------------------------------------------------------

/** "28 sep – 4 oct" (con año solo si la semana cambia de año). */
export function textoRangoSemana(fecha: ISODate): string {
  const lunes = inicioSemana(fecha);
  const domingo = sumarDias(lunes, 6);
  const f = (d: ISODate, patron: string) => format(parseISO(d), patron, { locale: es }).replace('.', '');
  if (lunes.slice(0, 4) !== domingo.slice(0, 4)) return `${f(lunes, 'd MMM yyyy')} – ${f(domingo, 'd MMM yyyy')}`;
  if (lunes.slice(0, 7) === domingo.slice(0, 7)) return `${f(lunes, 'd')} – ${f(domingo, 'd MMM')}`;
  return `${f(lunes, 'd MMM')} – ${f(domingo, 'd MMM')}`;
}

export function minutosDe(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

export interface RejillaSemana {
  /** Minuto del día en que empieza la rejilla (primera clase, redondeado hacia abajo al tramo). */
  desdeMin: number;
  /** Minuto del día en que termina la rejilla (fin de la última clase, redondeado hacia arriba). */
  hastaMin: number;
  /** Tamaño del tramo: 60 si todas las clases empiezan en punto, 30 si no. */
  tramoMin: number;
  /** Etiquetas de hora ("09:00", "10:00"…) de cada tramo. */
  tramos: { min: number; etiqueta: string }[];
}

/** Franja horaria real que ocupan las clases de la semana (de la primera a la última). */
export function rejillaSemana(clases: { clase: Pick<Clase, 'horaInicio' | 'duracionMin'> }[]): RejillaSemana | null {
  if (clases.length === 0) return null;
  const tramoMin = clases.every((v) => minutosDe(v.clase.horaInicio) % 60 === 0) ? 60 : 30;
  let desde = Infinity;
  let hasta = -Infinity;
  for (const v of clases) {
    const ini = minutosDe(v.clase.horaInicio);
    desde = Math.min(desde, ini);
    hasta = Math.max(hasta, ini + v.clase.duracionMin);
  }
  const desdeMin = Math.floor(desde / tramoMin) * tramoMin;
  const hastaMin = Math.ceil(hasta / tramoMin) * tramoMin;
  const tramos: RejillaSemana['tramos'] = [];
  for (let m = desdeMin; m < hastaMin; m += tramoMin) tramos.push({ min: m, etiqueta: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` });
  return { desdeMin, hastaMin, tramoMin, tramos };
}

/** Reparte en carriles las clases de un día que se solapan en el tiempo. */
export function carrilesDe(clases: ClaseVista[]): { vista: ClaseVista; carril: number; carriles: number }[] {
  const orden = [...clases].sort((a, b) => a.clase.horaInicio.localeCompare(b.clase.horaInicio) || b.clase.duracionMin - a.clase.duracionMin);
  const salida: { vista: ClaseVista; carril: number; carriles: number }[] = [];
  let grupo: { vista: ClaseVista; carril: number; carriles: number }[] = [];
  let finGrupo = -1;
  const finesCarril: number[] = [];
  const cerrarGrupo = () => { for (const g of grupo) g.carriles = finesCarril.length; grupo = []; finesCarril.length = 0; };
  for (const vista of orden) {
    const ini = minutosDe(vista.clase.horaInicio);
    const fin = ini + vista.clase.duracionMin;
    if (ini >= finGrupo) cerrarGrupo();
    let carril = finesCarril.findIndex((f) => f <= ini);
    if (carril === -1) { carril = finesCarril.length; finesCarril.push(fin); } else finesCarril[carril] = fin;
    const item = { vista, carril, carriles: 1 };
    grupo.push(item);
    salida.push(item);
    finGrupo = Math.max(finGrupo, fin);
  }
  cerrarGrupo();
  return salida;
}

/** Semanas (lunes-primero) que cubren el mes de la fecha; como máximo 6 filas. */
export function semanasDelMes(fecha: ISODate): ISODate[][] {
  const d = parseISO(fecha);
  const primero = inicioSemana(aISODate(startOfMonth(d)));
  const ultimo = aISODate(endOfMonth(d));
  const semanas: ISODate[][] = [];
  for (let lunes = primero; lunes <= ultimo && semanas.length < 6; lunes = sumarDias(lunes, 7)) semanas.push(diasEntre(lunes, sumarDias(lunes, 6)));
  return semanas;
}

export function clasesPorFechaEntre(db: Db, desde: ISODate, hasta: ISODate): Map<ISODate, ClaseVista[]> {
  const m = new Map<ISODate, ClaseVista[]>();
  for (const c of db.clases) {
    if (!estaEntre(c.fecha, desde, hasta) || !claseVisibleEnCalendario(db, c)) continue;
    const lista = m.get(c.fecha) ?? [];
    lista.push(vistaClase(db, c));
    m.set(c.fecha, lista);
  }
  for (const lista of m.values()) lista.sort((a, b) => a.clase.horaInicio.localeCompare(b.clase.horaInicio));
  return m;
}

export interface OcupacionDia {
  /** Clases programadas (no canceladas). */
  clases: number;
  ocupadas: number;
  plazas: number;
  /** 0-100. */
  porcentaje: number;
  nivel: 'verde' | 'ambar' | 'rojo';
  completo: boolean;
}

/** Ocupación global de un día: plazas ocupadas / plazas totales de sus clases programadas. */
export function ocupacionDia(clases: ClaseVista[]): OcupacionDia {
  let n = 0;
  let ocupadas = 0;
  let plazas = 0;
  for (const v of clases) {
    if (v.clase.estado !== 'PROGRAMADA') continue;
    n += 1;
    ocupadas += v.ocupadas;
    plazas += v.clase.plazas;
  }
  const porcentaje = plazas > 0 ? Math.round((Math.min(ocupadas, plazas) / plazas) * 100) : 0;
  return { clases: n, ocupadas, plazas, porcentaje, nivel: porcentaje > 85 ? 'rojo' : porcentaje >= 50 ? 'ambar' : 'verde', completo: plazas > 0 && ocupadas >= plazas };
}

// ---------------------------------------------------------------------------
// El mismo monitor en dos clases a la vez (aviso al crear o editar; no impide guardar)
// ---------------------------------------------------------------------------

type Tramo = { horaInicio: string; duracionMin: number };

/** ¿Se pisan las dos horas? Una que empieza justo cuando acaba la otra, no. */
function sePisan(a: Tramo, b: Tramo): boolean {
  const ia = minutosDe(a.horaInicio);
  const ib = minutosDe(b.horaInicio);
  return ia < ib + Number(b.duracionMin) && ib < ia + Number(a.duracionMin);
}

export interface ChoqueMonitor {
  /** Franjas fijas del mismo monitor que coinciden con esta algún día. */
  franjas: PlantillaClase[];
  /** Clases extraordinarias suyas (de hoy en adelante) que coinciden. */
  extras: Clase[];
}

/** Otras franjas activas y clases extraordinarias del mismo monitor, el mismo día de la semana, que se pisan con la franja `f`. */
export function choquesDeFranja(db: Db, f: Omit<PlantillaClase, 'id'>, propiaId: Id | null, hoy: ISODate): ChoqueMonitor {
  if (!f.activa || !f.monitorId || !f.horaInicio) return { franjas: [], extras: [] };
  // Días en los que valdría la franja, de hoy en adelante.
  const desde = f.vigenciaDesde && f.vigenciaDesde > hoy ? f.vigenciaDesde : hoy;
  const hasta = f.vigenciaHasta || '9999-12-31';
  const franjas = plantillasVigentes(db).filter((x) => x.id !== propiaId && x.activa && x.monitorId === f.monitorId && x.diaSemana === f.diaSemana && sePisan(x, f)
    && (x.vigenciaHasta || '9999-12-31') >= desde && (x.vigenciaDesde || '') <= hasta && desde <= hasta);
  const extras = db.clases
    .filter((c) => !c.plantillaId && c.estado === 'PROGRAMADA' && c.monitorId === f.monitorId && c.fecha >= desde && c.fecha <= hasta && diaSemanaDe(c.fecha) === f.diaSemana && sePisan(c, f))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { franjas, extras };
}

/** Clases en pie del mismo monitor ese día que se pisan con una clase suelta. */
export function choquesDeClase(db: Db, c: Tramo & { fecha: ISODate; monitorId: Id }): Clase[] {
  if (!c.monitorId || !c.horaInicio || !c.fecha) return [];
  return db.clases
    .filter((x) => x.estado === 'PROGRAMADA' && x.fecha === c.fecha && x.monitorId === c.monitorId && sePisan(x, c))
    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
}
