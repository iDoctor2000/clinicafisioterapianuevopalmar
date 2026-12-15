/**
 * Seguimiento de los alumnos que dejan de venir (0056). Reglas puras sobre la instantánea: quién, con
 * tarifa activa, lleva semanas sin venir o falta sin avisar, para que el equipo le llame antes de que se
 * dé de baja. No cambia ningún dato; lo único que se guarda son las notas y pausas que apunta el equipo.
 */
import type { Clase, Cliente, Contrato, DiaCierre, Id, ISODate, ISOInstant, Reserva, Tarifa } from './types';
import { aISODate, esPasada, sumarDias } from './fechas';

/** Días sin venir (sin contar los cierres del centro) a partir de los que se avisa. */
export const DIAS_SIN_VENIR = 14;
/** Con bono se viene cuando se quiere: se avisa más tarde. */
export const DIAS_SIN_VENIR_BONO = 28;
/** Faltas sin avisar ("No asiste") en las últimas semanas que hacen saltar el aviso. */
export const FALTAS_PARA_AVISAR = 2;
export const DIAS_VENTANA_FALTAS = 28;
/** Un alumno dado de alta hace menos de esto es "nuevo": es cuando más se pierden. */
export const DIAS_ALUMNO_NUEVO_SEGUIMIENTO = 60;
/** Pausa que se propone al apuntar un seguimiento. */
export const DIAS_PAUSA_POR_DEFECTO = 30;
export const MAX_DIAS_PAUSA = 366;
export const MAX_LETRAS_NOTA_SEGUIMIENTO = 500;
/** Dos contratos seguidos (renovación) con menos días que estos entre uno y otro cuentan como el mismo periodo. */
const DIAS_ENTRE_CONTRATOS_SEGUIDOS = 7;

/** Nota del equipo al ocuparse de un alumno, con la pausa del aviso. */
export interface Seguimiento {
  id: Id;
  clienteId: Id;
  nota: string;
  /** Hasta este día (incluido) no se avisa de este alumno. null = sin pausa. */
  pausaHasta: ISODate | null;
  creadoEl: ISOInstant;
  creadoPor: Id | null;
}

export type MotivoRiesgo = 'SIN_VENIR' | 'FALTAS';

export interface AlumnoEnRiesgo {
  cliente: Cliente;
  contrato: Contrato;
  /** Última clase a la que vino (null si no consta ninguna). */
  ultimaClase: ISODate | null;
  /** Días sin venir, sin contar los cierres del centro (desde su última clase o, si no ha venido, desde que empezó su tarifa). */
  dias: number;
  /** No consta ninguna clase desde que empezó su tarifa. */
  sinEstrenar: boolean;
  /** No hay datos tan antiguos: lleva sin venir más tiempo del que alcanza la app (unos 3 meses). */
  masDeLoQueSeVe: boolean;
  /** Faltas sin avisar en las últimas 4 semanas. */
  faltas: number;
  motivos: MotivoRiesgo[];
  /** Dado de alta hace poco. */
  nuevo: boolean;
  /** Tiene bono (no cuota mensual). */
  bono: boolean;
  /** Próxima clase que tiene reservada (null si ninguna). */
  proximaClase: ISODate | null;
  /** Notas del equipo, de la más reciente a la más antigua. */
  notas: Seguimiento[];
  /** Pausa en vigor (si la hay, el alumno va a "en pausa" y no a la lista). */
  pausaHasta: ISODate | null;
}

export interface DatosSeguimiento {
  clientes: Cliente[];
  contratos: Contrato[];
  tarifas: Tarifa[];
  clases: Clase[];
  reservas: Reserva[];
  config: { diasCierre: DiaCierre[] };
  seguimientos?: Seguimiento[];
}

/** Días de (desde, hasta] que no son cierre del centro. 0 si `hasta` no es posterior. */
export function diasSinContarCierres(desde: ISODate, hasta: ISODate, cierres: ReadonlySet<ISODate>): number {
  let n = 0;
  for (let d = sumarDias(desde, 1); d <= hasta; d = sumarDias(d, 1)) if (!cierres.has(d)) n += 1;
  return n;
}

/** "2 semanas", "3 semanas", "más de 2 meses"… a partir de los días sin venir. */
export function tiempoSinVenir(dias: number): string {
  if (dias < 14) return dias === 1 ? '1 día' : `${dias} días`;
  if (dias < 60) return `${Math.floor(dias / 7)} semanas`;
  return `más de ${Math.floor(dias / 30)} meses`;
}

/** Inicio del periodo seguido de contratos que acaba en `actual` (las renovaciones cuentan como el mismo periodo). */
function inicioDelPeriodo(actual: Contrato, delCliente: Contrato[]): ISODate {
  let inicio = actual.fechaInicio;
  const anteriores = delCliente.filter((c) => c.id !== actual.id && c.estado !== 'CANCELADO').sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio));
  for (const c of anteriores) {
    if (c.fechaInicio >= inicio) continue;
    if (c.fechaFin < sumarDias(inicio, -DIAS_ENTRE_CONTRATOS_SEGUIDOS)) break;
    inicio = c.fechaInicio;
  }
  return inicio;
}

/**
 * Alumnos activos con tarifa en vigor que conviene llamar: llevan DIAS_SIN_VENIR días o más sin venir
 * (sin contar cierres), o han faltado sin avisar FALTAS_PARA_AVISAR veces o más en 4 semanas.
 * Una clase cuenta como "vino" igual que en las medallas: reserva en pie, clase no cancelada, ya empezada
 * y sin "No asiste". `enPausa` son los que el equipo ha apuntado que no hace falta avisar todavía.
 */
export function alumnosEnRiesgo(db: DatosSeguimiento, ahora: Date): { enRiesgo: AlumnoEnRiesgo[]; enPausa: AlumnoEnRiesgo[] } {
  const hoy = aISODate(ahora);
  const cierres = new Set(db.config.diasCierre.map((d) => d.fecha));
  const clasesPorId = new Map(db.clases.map((c) => [c.id, c]));
  const tarifasPorId = new Map(db.tarifas.map((t) => [t.id, t]));
  // Hasta dónde alcanzan los datos cargados (la app trae unos 3 meses hacia atrás).
  const horizonte = db.clases.reduce<ISODate>((min, c) => (c.fecha < min ? c.fecha : min), hoy);
  const desdeFaltas = sumarDias(hoy, -DIAS_VENTANA_FALTAS);

  const ultima = new Map<Id, ISODate>();
  const faltas = new Map<Id, number>();
  const proxima = new Map<Id, ISODate>();
  for (const r of db.reservas) {
    if (r.estado !== 'RESERVADA') continue;
    const c = clasesPorId.get(r.claseId);
    if (!c || c.estado !== 'PROGRAMADA') continue;
    if (!esPasada(c.fecha, c.horaInicio, ahora)) {
      const p = proxima.get(r.clienteId);
      if (!p || c.fecha < p) proxima.set(r.clienteId, c.fecha);
      continue;
    }
    if (r.asistencia === 'NO_ASISTE') {
      if (c.fecha >= desdeFaltas) faltas.set(r.clienteId, (faltas.get(r.clienteId) ?? 0) + 1);
      continue;
    }
    const u = ultima.get(r.clienteId);
    if (!u || c.fecha > u) ultima.set(r.clienteId, c.fecha);
  }

  const notasPorCliente = new Map<Id, Seguimiento[]>();
  for (const s of db.seguimientos ?? []) notasPorCliente.set(s.clienteId, [...(notasPorCliente.get(s.clienteId) ?? []), s]);

  const contratosPorCliente = new Map<Id, Contrato[]>();
  for (const k of db.contratos) contratosPorCliente.set(k.clienteId, [...(contratosPorCliente.get(k.clienteId) ?? []), k]);

  const enRiesgo: AlumnoEnRiesgo[] = [];
  const enPausa: AlumnoEnRiesgo[] = [];
  for (const cliente of db.clientes) {
    if (!cliente.activo) continue;
    const suyos = contratosPorCliente.get(cliente.id) ?? [];
    // Tarifa en vigor hoy (si tiene varias, la que empezó antes).
    const contrato = suyos.filter((k) => k.estado === 'ACTIVO' && k.fechaInicio <= hoy && k.fechaFin >= hoy).sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio))[0];
    if (!contrato) continue;
    const tipo = tarifasPorId.get(contrato.tarifaId)?.tipo;
    // Una clase suelta no es un alumno habitual: no se le sigue.
    if (tipo === 'CLASE_SUELTA') continue;
    const bono = tipo === 'BONO';
    const inicio = inicioDelPeriodo(contrato, suyos);
    const ultimaClase = ultima.get(cliente.id) ?? null;
    // Si su última clase es de antes de esta tarifa (volvió a contratar), se cuenta desde que la tarifa empezó.
    const sinEstrenar = !ultimaClase || ultimaClase < inicio;
    // Si no consta ninguna clase y la tarifa es anterior a los datos cargados, se cuenta desde donde alcanzan.
    const masDeLoQueSeVe = sinEstrenar && inicio < horizonte;
    const referencia = !sinEstrenar && ultimaClase ? ultimaClase : masDeLoQueSeVe ? horizonte : inicio;
    const dias = diasSinContarCierres(referencia, hoy, cierres);
    const nFaltas = faltas.get(cliente.id) ?? 0;
    const motivos: MotivoRiesgo[] = [];
    if (dias >= (bono ? DIAS_SIN_VENIR_BONO : DIAS_SIN_VENIR)) motivos.push('SIN_VENIR');
    if (nFaltas >= FALTAS_PARA_AVISAR) motivos.push('FALTAS');
    if (motivos.length === 0) continue;
    const notas = (notasPorCliente.get(cliente.id) ?? []).slice().sort((a, b) => b.creadoEl.localeCompare(a.creadoEl));
    const pausaHasta = notas.reduce<ISODate | null>((max, s) => (s.pausaHasta && s.pausaHasta >= hoy && (!max || s.pausaHasta > max) ? s.pausaHasta : max), null);
    const fila: AlumnoEnRiesgo = {
      cliente, contrato, ultimaClase, dias, sinEstrenar, masDeLoQueSeVe, faltas: nFaltas, motivos, bono,
      nuevo: cliente.altaEl >= sumarDias(hoy, -DIAS_ALUMNO_NUEVO_SEGUIMIENTO),
      proximaClase: proxima.get(cliente.id) ?? null, notas, pausaHasta,
    };
    (pausaHasta ? enPausa : enRiesgo).push(fila);
  }
  const orden = (a: AlumnoEnRiesgo, b: AlumnoEnRiesgo) =>
    Number(b.masDeLoQueSeVe) - Number(a.masDeLoQueSeVe) || b.dias - a.dias || b.faltas - a.faltas || a.cliente.apellidos.localeCompare(b.cliente.apellidos, 'es');
  return { enRiesgo: enRiesgo.sort(orden), enPausa: enPausa.sort((a, b) => (a.pausaHasta ?? '').localeCompare(b.pausaHasta ?? '') || orden(a, b)) };
}

/** Comprueba lo que se va a apuntar. Devuelve el mensaje de error o null si vale (mismas reglas que anotar_seguimiento). */
export function errorDeSeguimiento(nota: string, pausaHasta: ISODate | null, hoy: ISODate): string | null {
  const texto = nota.trim();
  if (texto.length > MAX_LETRAS_NOTA_SEGUIMIENTO) return `La nota es demasiado larga (máximo ${MAX_LETRAS_NOTA_SEGUIMIENTO} letras).`;
  if (!texto && !pausaHasta) return 'Escribe una nota o elige hasta cuándo no avisar.';
  if (pausaHasta && pausaHasta < hoy) return 'La fecha de la pausa ya ha pasado.';
  if (pausaHasta && pausaHasta > sumarDias(hoy, MAX_DIAS_PAUSA)) return 'La pausa no puede durar más de un año.';
  return null;
}
