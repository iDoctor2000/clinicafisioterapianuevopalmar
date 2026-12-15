/**
 * Código postal y población del alumno (0055) y el recuento "¿De dónde vienen los alumnos?" de
 * Estadísticas. Las poblaciones se escriben a mano, así que se agrupan sin tener en cuenta
 * mayúsculas, tildes ni espacios de más ("el palmar", "El  Palmar" y "EL PALMAR" son la misma).
 */
import type { Cliente, Id, ISODate } from './types';

/** Longitud máxima de cada campo (igual que los check de 0055). */
export const MAX_CODIGO_POSTAL = 10;
export const MAX_POBLACION = 80;

/** Texto sin espacios de más. */
export function limpiarTexto(texto: string | null | undefined): string {
  return (texto ?? '').replace(/\s+/g, ' ').trim();
}

/** Código postal sin espacios (en España, 5 cifras; se admite cualquier texto corto por si es de fuera). */
export function limpiarCodigoPostal(cp: string | null | undefined): string {
  return (cp ?? '').replace(/\s+/g, '').toUpperCase();
}

/** Clave para agrupar: minúsculas, sin tildes, sin signos y con un solo espacio. '' si no hay población. */
export function clavePoblacion(poblacion: string | null | undefined): string {
  return limpiarTexto(poblacion)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

type ConDireccion = Pick<Cliente, 'codigoPostal' | 'poblacion'>;

/** Lo que se muestra para quien solo tiene un código postal que nadie ha asociado a una población. */
const ETIQUETA_CP = 'C.P. ';

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'i', 'en']);

/**
 * Cómo se muestra una población: tal cual si está escrita con mayúsculas y minúsculas; si está toda
 * en minúsculas o toda en mayúsculas, con la inicial de cada palabra en mayúscula ("el palmar" →
 * "El Palmar", "SANGONERA LA VERDE" → "Sangonera la Verde").
 */
export function presentarPoblacion(texto: string | null | undefined): string {
  const t = limpiarTexto(texto);
  if ((t !== t.toLowerCase() && t !== t.toUpperCase()) || t.startsWith(ETIQUETA_CP)) return t;
  return t.toLowerCase().split(' ')
    .map((p, i) => (i > 0 && PARTICULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

/** De varias formas de escribir la misma población, la más escrita; en un empate, la mejor escrita y luego la primera en orden alfabético. */
function formaPreferida(formas: Map<string, number>): string {
  const bien = (t: string) => (t !== t.toLowerCase() && t !== t.toUpperCase() ? 0 : 1);
  const [t] = [...formas.entries()].sort((a, b) => b[1] - a[1] || bien(a[0]) - bien(b[0]) || a[0].localeCompare(b[0], 'es'))[0];
  return presentarPoblacion(t);
}

/**
 * Población más escrita para cada código postal (para rellenarla sola al escribir el código postal,
 * y para contar a los que solo tienen el código postal). En un empate gana la que va primero en orden alfabético.
 */
export function poblacionesPorCodigoPostal(clientes: ConDireccion[]): Map<string, string> {
  // Por código postal: por cada población (clave), cuántas veces y de qué formas se ha escrito.
  const cuentas = new Map<string, Map<string, { formas: Map<string, number>; n: number }>>();
  for (const c of clientes) {
    const cp = limpiarCodigoPostal(c.codigoPostal);
    const clave = clavePoblacion(c.poblacion);
    if (!cp || !clave) continue;
    const porClave = cuentas.get(cp) ?? new Map<string, { formas: Map<string, number>; n: number }>();
    const x = porClave.get(clave) ?? { formas: new Map<string, number>(), n: 0 };
    const t = limpiarTexto(c.poblacion);
    x.formas.set(t, (x.formas.get(t) ?? 0) + 1);
    x.n += 1;
    porClave.set(clave, x);
    cuentas.set(cp, porClave);
  }
  const r = new Map<string, string>();
  for (const [cp, porClave] of cuentas) {
    const nombres = [...porClave.values()].map((x) => ({ texto: formaPreferida(x.formas), n: x.n }));
    r.set(cp, nombres.sort((a, b) => b.n - a.n || a.texto.localeCompare(b.texto, 'es'))[0].texto);
  }
  return r;
}

/** Nombres de población ya usados (uno por población, con la forma más escrita), en orden alfabético: para sugerirlos al escribir. */
export function poblacionesConocidas(clientes: ConDireccion[]): string[] {
  const porClave = new Map<string, Map<string, number>>();
  for (const c of clientes) {
    const clave = clavePoblacion(c.poblacion);
    if (!clave) continue;
    const formas = porClave.get(clave) ?? new Map<string, number>();
    const t = limpiarTexto(c.poblacion);
    formas.set(t, (formas.get(t) ?? 0) + 1);
    porClave.set(clave, formas);
  }
  return [...porClave.values()]
    .map(formaPreferida)
    .sort((a, b) => a.localeCompare(b, 'es'));
}

export interface FilaPoblacion {
  /** Nombre que se muestra (la forma más escrita). */
  poblacion: string;
  /** Alumnos activos que viven allí. */
  activos: number;
  /** Altas del periodo (activos o no) que viven allí. */
  altas: number;
  /** Códigos postales que se han escrito para esa población. */
  codigosPostales: string[];
}

export interface RecuentoPoblaciones {
  filas: FilaPoblacion[];
  /** Alumnos activos sin población ni código postal conocido. */
  activosSinDato: number;
  altasSinDato: number;
  totalActivos: number;
  totalAltas: number;
}

/**
 * Alumnos activos y altas del periodo [desde, hasta] por población, de más a menos alumnos activos.
 * Si un alumno solo tiene el código postal, cuenta en la población que más se ha escrito con ese
 * código postal; si nadie la ha escrito, sale como "C.P. 30120".
 */
export function recuentoPorPoblacion(clientes: (ConDireccion & Pick<Cliente, 'id' | 'activo' | 'altaEl'>)[], desde: ISODate, hasta: ISODate): RecuentoPoblaciones {
  const deCp = poblacionesPorCodigoPostal(clientes);
  const grupos = new Map<string, { formas: Map<string, number>; activos: Set<Id>; altas: Set<Id>; cps: Set<string> }>();
  let activosSinDato = 0;
  let altasSinDato = 0;
  let totalActivos = 0;
  let totalAltas = 0;
  for (const c of clientes) {
    const esAlta = c.altaEl >= desde && c.altaEl <= hasta;
    if (!c.activo && !esAlta) continue;
    if (c.activo) totalActivos += 1;
    if (esAlta) totalAltas += 1;
    const cp = limpiarCodigoPostal(c.codigoPostal);
    const texto = limpiarTexto(c.poblacion) || (cp ? deCp.get(cp) ?? `${ETIQUETA_CP}${cp}` : '');
    const clave = clavePoblacion(texto);
    if (!clave) {
      if (c.activo) activosSinDato += 1;
      if (esAlta) altasSinDato += 1;
      continue;
    }
    const g = grupos.get(clave) ?? { formas: new Map<string, number>(), activos: new Set<Id>(), altas: new Set<Id>(), cps: new Set<string>() };
    g.formas.set(texto, (g.formas.get(texto) ?? 0) + 1);
    if (c.activo) g.activos.add(c.id);
    if (esAlta) g.altas.add(c.id);
    if (cp) g.cps.add(cp);
    grupos.set(clave, g);
  }
  const filas = [...grupos.values()]
    .map((g) => ({
      poblacion: formaPreferida(g.formas),
      activos: g.activos.size,
      altas: g.altas.size,
      codigosPostales: [...g.cps].sort(),
    }))
    .sort((a, b) => b.activos - a.activos || b.altas - a.altas || a.poblacion.localeCompare(b.poblacion, 'es'));
  return { filas, activosSinDato, altasSinDato, totalActivos, totalAltas };
}
