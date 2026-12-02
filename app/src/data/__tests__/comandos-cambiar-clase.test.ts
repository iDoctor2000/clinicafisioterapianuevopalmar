/**
 * 0054 · Horario fijo: cambiar una clase por otra con plaza en un paso. La clase nueva cuenta en la semana de la
 * original, así que la semana que deja no queda "libre" para coger otra: cambiar nunca da una clase de más.
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '@/data/db';
import type { Clase, Sesion } from '@/domain/types';
import { crearSeed } from '@/data/seed';
import { cambiarReserva } from '@/data/comandos';
import { evaluarReservaDe } from '@/features/cliente/consultas';
import { aISODate, inicioSemana, sumarDias } from '@/domain/fechas';

const ahora = new Date();
const hoy = aISODate(ahora);
const alumno = (db: Db, id: string): Sesion => {
  const c = db.clientes.find((x) => x.id === id)!;
  return { tipo: 'CLIENTE', userId: c.userId ?? `usr-${id}`, clienteId: c.id, nombre: c.nombre };
};

/** Juan (horario fijo) sin recuperaciones; su primera clase fija con margen y una de la misma categoría de esa semana con plaza. */
function preparar() {
  const db0 = crearSeed();
  const k = db0.contratos.find((c) => c.clienteId === 'juan' && c.estado === 'ACTIVO' && c.modalidad === 'FIJO')!;
  const db: Db = { ...db0, recuperaciones: db0.recuperaciones.filter((r) => r.clienteId !== 'juan') };
  const porId = new Map(db.clases.map((c) => [c.id, c]));
  const suyas = db.reservas
    .filter((r) => r.contratoId === k.id && r.estado === 'RESERVADA' && (porId.get(r.claseId)?.fecha ?? '') > sumarDias(hoy, 3))
    .sort((a, b) => porId.get(a.claseId)!.fecha.localeCompare(porId.get(b.claseId)!.fecha));
  const primera = suyas[0];
  const semana = inicioSemana(porId.get(primera.claseId)!.fecha);
  // La que deja: una suya de una semana posterior.
  const origen = suyas.find((r) => inicioSemana(porId.get(r.claseId)!.fecha) > semana)!;
  const catOrigen = db.actividades.find((a) => a.id === porId.get(origen.claseId)!.actividadId)!.categoria;
  const destino = db.clases.find((c) => c.estado === 'PROGRAMADA' && c.publicada !== false && inicioSemana(c.fecha) === semana && c.fecha > sumarDias(hoy, 1)
    && db.actividades.find((a) => a.id === c.actividadId)!.categoria === catOrigen
    && !db.reservas.some((r) => r.claseId === c.id && r.clienteId === 'juan')
    && c.plazas > db.reservas.filter((r) => r.claseId === c.id && r.estado === 'RESERVADA').length) as Clase;
  return { db, k, origen, destino, fechaOrigen: porId.get(origen.claseId)!.fecha };
}

describe('Cambiar una clase fija por otra (0054)', () => {
  it('con su semana completa no puede reservar otra, pero sí cambiar una de sus clases por ella', () => {
    const { db, origen, destino, fechaOrigen } = preparar();
    expect(destino).toBeTruthy();
    const antes = evaluarReservaDe(db, 'juan', destino.id, ahora);
    expect(antes.ok ? antes.via : (antes as { codigo: string }).codigo).not.toBe('RECUPERACION');
    const r = cambiarReserva({ db, sesion: alumno(db, 'juan'), ahora }, { reservaId: origen.id, claseId: destino.id });
    if (!r.ok) throw new Error(r.error);
    expect(r.valor).toMatchObject({ claseId: destino.id, estado: 'RESERVADA', origen: 'CLIENTE', cuentaEn: fechaOrigen, contratoId: origen.contratoId });
    expect(r.db.reservas.find((x) => x.id === origen.id)!.estado).toBe('CANCELADA_RECUPERABLE');
    expect(r.db.recuperaciones.filter((x) => x.clienteId === 'juan')).toEqual([]); // es un cambio: sin recuperación
    expect(r.db.auditoria[0]).toMatchObject({ accion: 'CAMBIAR_RESERVA' });
  });

  it('la semana que deja no queda libre: otra clase de esa semana sigue necesitando recuperación', () => {
    const { db, origen, destino, fechaOrigen } = preparar();
    const r = cambiarReserva({ db, sesion: alumno(db, 'juan'), ahora }, { reservaId: origen.id, claseId: destino.id });
    if (!r.ok) throw new Error(r.error);
    const catOrigen = db.actividades.find((a) => a.id === db.clases.find((c) => c.id === origen.claseId)!.actividadId)!.categoria;
    const otra = r.db.clases.find((c) => c.estado === 'PROGRAMADA' && inicioSemana(c.fecha) === inicioSemana(fechaOrigen) && c.id !== origen.claseId
      && r.db.actividades.find((a) => a.id === c.actividadId)!.categoria === catOrigen && !r.db.reservas.some((x) => x.claseId === c.id && x.clienteId === 'juan'));
    expect(otra).toBeTruthy(); // el seed tiene varias clases de cada tipo por semana
    if (!otra) return;
    const ev = evaluarReservaDe({ ...r.db, config: { ...r.db.config, diasVentanaReserva: 60 } }, 'juan', otra.id, ahora);
    expect(ev.ok && ev.via === 'CUPO_SEMANAL').toBe(false);
  });

  it('no vale en turno libre, ni con una reserva ajena, ni a una clase llena', () => {
    const { db, origen, destino } = preparar();
    const maria = db.reservas.find((r) => r.clienteId === 'maria' && r.estado === 'RESERVADA');
    if (maria) {
      const libre = cambiarReserva({ db, sesion: alumno(db, 'maria'), ahora }, { reservaId: maria.id, claseId: destino.id });
      expect(!libre.ok && libre.error).toMatch(/horario fijo/);
    }
    const ajena = cambiarReserva({ db, sesion: alumno(db, 'maria'), ahora }, { reservaId: origen.id, claseId: destino.id });
    expect(!ajena.ok && ajena.error).toBe('La reserva que quieres cambiar no es tuya.');
    const ocupadas = db.reservas.filter((r) => r.claseId === destino.id && r.estado === 'RESERVADA').length;
    const llena: Db = { ...db, clases: db.clases.map((c) => (c.id === destino.id ? { ...c, plazas: Math.max(1, ocupadas), ocupadas: Math.max(1, ocupadas) } : c)) };
    const r = cambiarReserva({ db: llena, sesion: alumno(llena, 'juan'), ahora }, { reservaId: origen.id, claseId: destino.id });
    expect(!r.ok && r.error).toBe('No quedan plazas libres.');
  });
});
