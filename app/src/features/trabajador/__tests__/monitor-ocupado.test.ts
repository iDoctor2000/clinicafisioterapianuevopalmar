/** Aviso de que el monitor elegido ya da otra clase a la misma hora (franjas y clases extraordinarias). */
import { describe, expect, it } from 'vitest';
import type { Db } from '@/data/db';
import { crearSeed } from '@/data/seed';
import type { Clase, PlantillaClase } from '@/domain/types';
import { choquesDeClase, choquesDeFranja } from '../consultas';

const HOY = '2026-12-28'; // lunes
const base = crearSeed();
const franja = (id: string, over: Partial<PlantillaClase> = {}): PlantillaClase => ({
  id, actividadId: 'act-reformer', diaSemana: 1, horaInicio: '19:00', duracionMin: 55, monitorId: 'ana', plazas: 4, activa: true, vigenciaDesde: null, vigenciaHasta: null, ...over,
});
const clase = (id: string, fecha: string, over: Partial<Clase> = {}): Clase => ({
  id, plantillaId: null, actividadId: 'act-reformer', fecha, horaInicio: '19:00', duracionMin: 55, monitorId: 'ana', plazas: 4, estado: 'PROGRAMADA',
  extraordinaria: true, claseAlternativaId: null, motivoCancelacion: null, canceladaEl: null, canceladaPor: null, ...over,
});
const db = (plantillas: PlantillaClase[], clases: Clase[] = []): Db => ({ ...base, plantillas, clases });
const nueva = franja('x', { actividadId: 'act-suelo' });
const ids = (d: Db, f = nueva, propia: string | null = null) => choquesDeFranja(d, f, propia, HOY).franjas.map((p) => p.id);

describe('Franjas: el monitor ya da otra clase a esa hora', () => {
  it('avisa con el mismo monitor, día y hora, aunque sea otra actividad; con otro monitor u otro día, no', () => {
    expect(ids(db([franja('a')]))).toEqual(['a']);
    expect(ids(db([franja('a', { monitorId: 'jose' })]))).toEqual([]);
    expect(ids(db([franja('a', { diaSemana: 3 })]))).toEqual([]);
  });
  it('cuenta si se pisan en parte; una detrás de otra, no', () => {
    expect(ids(db([franja('a', { horaInicio: '18:30' })]))).toEqual(['a']);
    expect(ids(db([franja('a', { horaInicio: '18:00', duracionMin: 60 }), franja('b', { horaInicio: '19:55' })]))).toEqual([]);
    expect(ids(db([franja('a', { horaInicio: '18:00', duracionMin: 75 })]))).toEqual(['a']);
  });
  it('no cuentan la propia franja, las desactivadas ni las eliminadas; y una franja desactivada no avisa', () => {
    expect(ids(db([franja('a')]), franja('a'), 'a')).toEqual([]);
    expect(ids(db([franja('a', { activa: false }), franja('b', { eliminadaEl: '2026-12-01T10:00:00.000Z' })]))).toEqual([]);
    expect(ids(db([franja('a')]), { ...nueva, activa: false })).toEqual([]);
  });
  it('solo si coinciden sus fechas: una franja que ya terminó, o que acaba antes de que empiece esta, no', () => {
    expect(ids(db([franja('a', { vigenciaHasta: '2026-12-20' })]))).toEqual([]);
    expect(ids(db([franja('a', { vigenciaHasta: '2026-12-31' })]), { ...nueva, vigenciaDesde: '2027-01-04' })).toEqual([]);
    expect(ids(db([franja('a', { vigenciaHasta: '2027-01-04' })]), { ...nueva, vigenciaDesde: '2027-01-04' })).toEqual(['a']);
    expect(ids(db([franja('a', { vigenciaDesde: '2027-02-01' })]), { ...nueva, vigenciaHasta: '2027-01-31' })).toEqual([]);
  });
  it('también las clases extraordinarias de hoy en adelante, sin las canceladas ni las de una franja', () => {
    const d = db([], [
      clase('lun4', '2027-01-04'), clase('pasada', '2026-12-21'), clase('martes', '2027-01-05'),
      clase('cancelada', '2027-01-11', { estado: 'CANCELADA' }), clase('defranja', '2027-01-18', { plantillaId: 'a' }),
    ]);
    expect(choquesDeFranja(d, nueva, null, HOY).extras.map((c) => c.id)).toEqual(['lun4']);
  });
});

describe('Clase extraordinaria: el monitor ya da otra clase ese día a esa hora', () => {
  const d = db([], [clase('fija', '2027-01-04', { plantillaId: 'a' }), clase('extra', '2027-01-04', { horaInicio: '19:30' }), clase('cancelada', '2027-01-04', { estado: 'CANCELADA' }), clase('otra', '2027-01-04', { monitorId: 'jose' }), clase('otrodia', '2027-01-05')]);
  const mira = (over = {}) => choquesDeClase(d, { fecha: '2027-01-04', horaInicio: '19:00', duracionMin: 55, monitorId: 'ana', ...over }).map((c) => c.id);
  it('cuentan las fijas y las extraordinarias en pie', () => {
    expect(mira()).toEqual(['fija', 'extra']);
    expect(mira({ horaInicio: '20:25' })).toEqual([]);
    expect(mira({ monitorId: '' })).toEqual([]);
  });
});
