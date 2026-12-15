/** 0056 · Seguimiento: el equipo apunta una nota y/o una pausa del aviso sobre un alumno que deja de venir. */
import { describe, expect, it } from 'vitest';
import type { Db } from '@/data/db';
import type { Sesion } from '@/domain/types';
import { crearSeed } from '@/data/seed';
import { anotarSeguimiento, quitarPausaSeguimiento } from '@/data/comandos';
import { alumnosEnRiesgo } from '@/domain/seguimiento';
import { recortarAlAmbito } from '@/domain/ambito';
import { aISODate, sumarDias } from '@/domain/fechas';

const ahora = new Date();
const hoy = aISODate(ahora);
const db0 = crearSeed();
const sesionDe = (db: Db, id: string): Sesion => {
  const t = db.trabajadores.find((x) => x.id === id)!;
  return { tipo: 'TRABAJADOR', userId: t.userId!, trabajadorId: t.id, nombre: t.nombre, permisos: t.permisos, rol: t.rol, gestionaHorario: t.gestionaHorario === true };
};
const laura = sesionDe(db0, 'tra-laura'); // RECEPCION, todo el centro
const ana = sesionDe(db0, 'tra-ana');     // MONITOR, solo sus clases
const rosa: Sesion = { tipo: 'CLIENTE', userId: 'usr-rosa', clienteId: 'rosa', nombre: 'Rosa' };

describe('Seguimiento · apuntar y pausar (0056)', () => {
  it('la demo trae a Rosa como alumna que ha dejado de venir', () => {
    const fila = alumnosEnRiesgo(db0, ahora).enRiesgo.find((a) => a.cliente.id === 'rosa');
    expect(fila?.motivos).toContain('SIN_VENIR');
    expect(fila!.dias).toBeGreaterThanOrEqual(14);
  });

  it('apuntar con pausa la pasa a "en pausa", guarda la nota con quién la escribió y queda en el registro', () => {
    const hasta = sumarDias(hoy, 30);
    const r = anotarSeguimiento({ db: db0, sesion: laura, ahora }, { clienteId: 'rosa', nota: '  Está de viaje, vuelve en enero.  ', pausaHasta: hasta });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.db.seguimientos).toEqual([expect.objectContaining({ clienteId: 'rosa', nota: 'Está de viaje, vuelve en enero.', pausaHasta: hasta, creadoPor: 'tra-laura' })]);
    const listas = alumnosEnRiesgo(r.db, ahora);
    expect(listas.enRiesgo.some((a) => a.cliente.id === 'rosa')).toBe(false);
    expect(listas.enPausa.map((a) => a.cliente.id)).toEqual(['rosa']);
    expect(r.db.auditoria[0]).toMatchObject({ accion: 'ANOTAR_SEGUIMIENTO', entidadId: 'rosa' });

    // Quitar la pausa: vuelve a la lista y la nota se conserva.
    const q = quitarPausaSeguimiento({ db: r.db, sesion: laura, ahora }, { clienteId: 'rosa' });
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    const fila = alumnosEnRiesgo(q.db, ahora).enRiesgo.find((a) => a.cliente.id === 'rosa');
    expect(fila?.notas.map((n) => n.nota)).toEqual(['Está de viaje, vuelve en enero.']);
    expect(fila?.pausaHasta).toBeNull();
  });

  it('solo la nota (sin pausa): sigue en la lista con su nota', () => {
    const r = anotarSeguimiento({ db: db0, sesion: laura, ahora }, { clienteId: 'rosa', nota: 'No coge el teléfono.', pausaHasta: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(alumnosEnRiesgo(r.db, ahora).enRiesgo.find((a) => a.cliente.id === 'rosa')?.notas).toHaveLength(1);
  });

  it('no deja apuntar nada vacío, con fecha pasada o a un alumno que no existe', () => {
    const con = (nota: string, pausaHasta: string | null, clienteId = 'rosa') => anotarSeguimiento({ db: db0, sesion: laura, ahora }, { clienteId, nota, pausaHasta });
    expect(con('', null)).toMatchObject({ ok: false, error: expect.stringMatching(/Escribe una nota/) });
    expect(con('x', sumarDias(hoy, -1))).toMatchObject({ ok: false, error: expect.stringMatching(/ya ha pasado/) });
    expect(con('x', null, 'no-existe')).toMatchObject({ ok: false });
  });

  it('un alumno no puede; un monitor de "sus clases" tampoco con quien no es alumno suyo, y no recibe sus notas', () => {
    expect(anotarSeguimiento({ db: db0, sesion: rosa, ahora }, { clienteId: 'rosa', nota: 'x', pausaHasta: null }).ok).toBe(false);
    expect(quitarPausaSeguimiento({ db: db0, sesion: rosa, ahora }, { clienteId: 'rosa' }).ok).toBe(false);
    const ajeno = db0.clientes.find((c) => !recortarAlAmbito(db0, ana).clientes.some((x) => x.id === c.id))!;
    expect(anotarSeguimiento({ db: db0, sesion: ana, ahora }, { clienteId: ajeno.id, nota: 'x', pausaHasta: null }).ok).toBe(false);
    const r = anotarSeguimiento({ db: db0, sesion: laura, ahora }, { clienteId: ajeno.id, nota: 'Nota del centro', pausaHasta: null });
    expect(r.ok && recortarAlAmbito(r.db, ana).seguimientos).toEqual([]);
  });
});
