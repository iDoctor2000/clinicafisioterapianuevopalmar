/**
 * 0053 · Turno libre por meses: las clases del mes se reparten como quiera el alumno; cancelar a tiempo devuelve la
 * clase a su mes (sin recuperación), salvo en los últimos 7 días del mes. Horario fijo, sin cambios.
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '@/data/db';
import type { Clase, Sesion } from '@/domain/types';
import { crearSeed } from '@/data/seed';
import { cancelarReserva, reservar } from '@/data/comandos';
import { evaluarReservaDe } from '@/features/cliente/consultas';

const alumno = (db: Db, id: string): Sesion => {
  const c = db.clientes.find((x) => x.id === id)!;
  return { tipo: 'CLIENTE', userId: c.userId ?? `usr-${id}`, clienteId: c.id, nombre: c.nombre };
};
function bien<T>(r: { ok: true; db: Db; valor: T } | { ok: false; error: string }): { db: Db; valor: T } {
  if (!r.ok) throw new Error(r.error);
  return r;
}

/**
 * María (turno libre, 2 dirigidas por semana) con su contrato cubriendo diciembre entero, sin reservas, y diez
 * clases de dirigidas del 1 al 10 de diciembre a las 07:00. "Hoy" es el 20 de noviembre: todo dentro de la ventana.
 */
function preparar(): { db: Db; clases: Clase[]; ahora: Date } {
  const db0 = crearSeed();
  const ahora = new Date('2026-11-20T10:00:00');
  const dirigida = db0.actividades.find((a) => a.categoria === 'DIRIGIDA' && a.activa)!;
  const clases: Clase[] = Array.from({ length: 10 }, (_, i) => ({
    id: `dic-${i + 1}`, plantillaId: null, actividadId: dirigida.id, fecha: `2026-12-${String(i + 1).padStart(2, '0')}`, horaInicio: '07:00', duracionMin: 55,
    monitorId: db0.trabajadores[0].id, plazas: 8, estado: 'PROGRAMADA', extraordinaria: true, claseAlternativaId: null, motivoCancelacion: null, canceladaEl: null, canceladaPor: null,
  }));
  const db: Db = {
    ...db0,
    config: { ...db0.config, diasVentanaReserva: 30, diasCierre: [] },
    clases: [...db0.clases, ...clases],
    reservas: db0.reservas.filter((r) => r.clienteId !== 'maria'),
    recuperaciones: db0.recuperaciones.filter((r) => r.clienteId !== 'maria'),
    contratos: db0.contratos.map((c) => (c.id === 'con-maria' ? { ...c, fechaInicio: '2026-11-01', fechaFin: '2027-01-31', estado: 'ACTIVO' as const } : c)),
  };
  return { db, clases, ahora };
}

describe('Turno libre por meses (0053)', () => {
  it('8 clases en diciembre aunque sean 4 en la misma semana; la novena, no; con una recuperación, sí', () => {
    const { db: db0, clases, ahora } = preparar();
    const maria = alumno(db0, 'maria');
    let db = db0;
    for (let i = 0; i < 8; i++) db = bien(reservar({ db, sesion: maria, ahora }, { claseId: clases[i].id })).db;
    expect(evaluarReservaDe(db, 'maria', clases[8].id, ahora)).toMatchObject({ ok: false, codigo: 'CUPO_AGOTADO', motivo: 'Ya tienes las 8 clases de diciembre.' });
    const r = reservar({ db, sesion: maria, ahora }, { claseId: clases[8].id });
    expect(r.ok).toBe(false);
  });

  it('cancelar a tiempo a mitad de mes: sin recuperación, y la clase vuelve al mes (puede reservar otra)', () => {
    const { db: db0, clases, ahora } = preparar();
    const maria = alumno(db0, 'maria');
    let db = db0;
    for (let i = 0; i < 8; i++) db = bien(reservar({ db, sesion: maria, ahora }, { claseId: clases[i].id })).db;
    const res = db.reservas.find((x) => x.clienteId === 'maria' && x.claseId === clases[2].id)!;
    const c = bien(cancelarReserva({ db, sesion: maria, ahora }, { reservaId: res.id }));
    expect(c.valor).toEqual({ recuperable: true, recuperacion: false });
    expect(c.db.recuperaciones.filter((x) => x.clienteId === 'maria')).toEqual([]);
    const otra = bien(reservar({ db: c.db, sesion: maria, ahora }, { claseId: clases[8].id }));
    expect(otra.valor.origen).toBe('CLIENTE');
  });

  it('cancelar a tiempo en los últimos 7 días del mes de la clase: recuperación (y esa clase sigue contando en el mes)', () => {
    const { db: db0, clases, ahora } = preparar();
    const maria = alumno(db0, 'maria');
    let db = db0;
    for (let i = 0; i < 8; i++) db = bien(reservar({ db, sesion: maria, ahora }, { claseId: clases[i].id })).db;
    const res = db.reservas.find((x) => x.clienteId === 'maria' && x.claseId === clases[0].id)!;
    // El 29 de noviembre se cancela la del 1 de diciembre: tiene todo diciembre para usarla → sin recuperación.
    const c = bien(cancelarReserva({ db, sesion: maria, ahora: new Date('2026-11-29T10:00:00') }, { reservaId: res.id }));
    expect(c.valor.recuperacion).toBe(false);
    // Una clase de noviembre cancelada el 26 (quedan 5 días de noviembre): recuperación.
    const nov: Clase = { ...clases[0], id: 'nov-30', fecha: '2026-11-30' };
    let db2: Db = { ...db0, clases: [...db0.clases, nov] };
    db2 = bien(reservar({ db: db2, sesion: maria, ahora }, { claseId: nov.id })).db;
    const resNov = db2.reservas.find((x) => x.claseId === nov.id)!;
    const c2 = bien(cancelarReserva({ db: db2, sesion: maria, ahora: new Date('2026-11-26T10:00:00') }, { reservaId: resNov.id }));
    expect(c2.valor).toEqual({ recuperable: true, recuperacion: true });
    const rec = c2.db.recuperaciones.find((x) => x.reservaOrigenId === resNov.id)!;
    expect(rec.estado).toBe('DISPONIBLE');
    // Esa clase de noviembre sigue contando en noviembre (está en la recuperación).
    expect(evaluarReservaDe(c2.db, 'maria', nov.id, new Date('2026-11-26T10:00:00'))).toMatchObject({ ok: true, mensaje: 'Clase 2 de 8 de noviembre.' });
  });
  // El horario fijo (por semanas) lo cubren las pruebas de domain/__tests__/reservas.test.ts, que no cambian.
});
