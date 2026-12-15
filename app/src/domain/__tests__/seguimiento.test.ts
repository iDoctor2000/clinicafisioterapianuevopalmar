/** 0056: alumnos con tarifa activa que llevan semanas sin venir o faltan sin avisar. */
import { describe, expect, it } from 'vitest';
import { crearSeed } from '@/data/seed';
import type { Clase, Cliente, Contrato, Reserva, Tarifa } from '../types';
import { alumnosEnRiesgo, diasSinContarCierres, errorDeSeguimiento, tiempoSinVenir, type DatosSeguimiento, type Seguimiento } from '../seguimiento';

const base = crearSeed();
const HOY = '2026-12-15';
const AHORA = new Date(`${HOY}T12:00:00`);
const recurrente = base.tarifas.find((t) => t.tipo === 'RECURRENTE')!;
const tBono: Tarifa = { ...base.tarifas.find((t) => t.tipo === 'BONO')!, id: 'bono' };
const tSuelta: Tarifa = { ...recurrente, id: 'suelta', tipo: 'CLASE_SUELTA' };

const cliente = (id: string, over: Partial<Cliente> = {}): Cliente => ({ ...base.clientes[0], id, nombre: id, apellidos: 'Prueba', activo: true, altaEl: '2026-01-10', ...over });
const contrato = (clienteId: string, over: Partial<Contrato> = {}): Contrato => ({
  id: `k-${clienteId}`, clienteId, tarifaId: recurrente.id, fechaInicio: '2026-09-01', fechaFin: '2026-12-31', modalidad: 'LIBRE', franjasFijas: [],
  sesionesRestantes: null, estado: 'ACTIVO', actividadesPermitidasIds: [], notas: '', creadoEl: '2026-09-01T00:00:00.000Z', creadoPor: 'w', ...over,
});
const clase = (fecha: string, over: Partial<Clase> = {}): Clase => ({
  id: `c-${fecha}`, plantillaId: null, actividadId: base.actividades[0].id, fecha, horaInicio: '10:00', duracionMin: 55, monitorId: base.trabajadores[0].id, plazas: 10,
  estado: 'PROGRAMADA', extraordinaria: false, claseAlternativaId: null, motivoCancelacion: null, canceladaEl: null, canceladaPor: null, ...over,
});
const reserva = (clienteId: string, fecha: string, over: Partial<Reserva> = {}): Reserva => ({
  id: `r-${clienteId}-${fecha}`, claseId: `c-${fecha}`, clienteId, contratoId: `k-${clienteId}`, origen: 'CLIENTE', estado: 'RESERVADA', asistencia: 'PENDIENTE',
  recuperacionUsadaId: null, creadaEl: '2026-09-01T10:00:00.000Z', creadaPor: 'x', canceladaEl: null, canceladaPor: null, ...over,
});
/** Una clase cada día desde el 1 de septiembre (así los datos alcanzan hasta ahí). */
const FECHAS = Array.from({ length: 130 }, (_, i) => new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10));
const db = (over: Partial<DatosSeguimiento>): DatosSeguimiento => ({
  clientes: [], contratos: [], tarifas: [recurrente, tBono, tSuelta], clases: FECHAS.map((f) => clase(f)), reservas: [], config: { diasCierre: [] }, seguimientos: [], ...over,
});
const ids = (l: { cliente: Cliente }[]) => l.map((a) => a.cliente.id);
const nota = (clienteId: string, over: Partial<Seguimiento> = {}): Seguimiento => ({ id: `s-${clienteId}-${over.creadoEl ?? ''}`, clienteId, nota: 'Hablado', pausaHasta: null, creadoEl: '2026-12-10T10:00:00.000Z', creadoPor: null, ...over });

describe('Seguimiento · días y textos', () => {
  it('los días de cierre del centro no cuentan', () => {
    expect(diasSinContarCierres('2026-12-01', '2026-12-15', new Set())).toBe(14);
    expect(diasSinContarCierres('2026-12-01', '2026-12-15', new Set(['2026-12-07', '2026-12-08', '2026-12-25']))).toBe(12);
    expect(diasSinContarCierres('2026-12-15', '2026-12-15', new Set())).toBe(0);
  });
  it('tiempo sin venir en palabras', () => {
    expect([13, 14, 20, 21, 59, 60, 95].map(tiempoSinVenir)).toEqual(['13 días', '2 semanas', '2 semanas', '3 semanas', '8 semanas', 'más de 2 meses', 'más de 3 meses']);
  });
});

describe('Seguimiento · quién sale en la lista', () => {
  it('sale quien lleva 14 días o más sin venir; quien vino hace menos, no', () => {
    const d = db({
      clientes: [cliente('viene'), cliente('justo'), cliente('casi'), cliente('lejos')],
      contratos: [contrato('viene'), contrato('justo'), contrato('casi'), contrato('lejos')],
      reservas: [reserva('viene', '2026-12-14'), reserva('justo', '2026-12-01'), reserva('casi', '2026-12-02'), reserva('lejos', '2026-10-20'), reserva('lejos', '2026-10-13')],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['lejos', 'justo']);
    expect(enRiesgo[0]).toMatchObject({ ultimaClase: '2026-10-20', dias: 56, motivos: ['SIN_VENIR'], sinEstrenar: false, masDeLoQueSeVe: false });
    expect(enRiesgo[1]).toMatchObject({ ultimaClase: '2026-12-01', dias: 14 });
  });

  it('una clase cuenta como que vino si la reserva sigue en pie, la clase no se canceló, ya ha empezado y no tiene "No asiste"', () => {
    const d = db({
      clientes: [cliente('a')], contratos: [contrato('a')],
      clases: [...FECHAS.map((f) => clase(f)).filter((c) => c.fecha !== '2026-12-11'), clase('2026-12-11', { estado: 'CANCELADA' })],
      reservas: [
        reserva('a', '2026-11-20'),
        reserva('a', '2026-12-09', { estado: 'CANCELADA_RECUPERABLE' }), reserva('a', '2026-12-10', { asistencia: 'NO_ASISTE' }),
        reserva('a', '2026-12-11', { estado: 'CANCELADA_CENTRO' }), reserva('a', '2026-12-17'),
      ],
    });
    const [a] = alumnosEnRiesgo(d, AHORA).enRiesgo;
    expect(a).toMatchObject({ ultimaClase: '2026-11-20', dias: 25, faltas: 1, proximaClase: '2026-12-17', motivos: ['SIN_VENIR'] });
  });

  it('con el centro cerrado no corre el tiempo: tras dos semanas de vacaciones no sale todo el mundo', () => {
    const cierres = FECHAS.filter((f) => f >= '2026-12-01' && f <= '2026-12-14').map((fecha) => ({ fecha, motivo: 'Vacaciones' }));
    const d = db({ clientes: [cliente('a')], contratos: [contrato('a')], reservas: [reserva('a', '2026-11-30')], config: { diasCierre: cierres } });
    expect(alumnosEnRiesgo(d, AHORA).enRiesgo).toEqual([]);
    expect(ids(alumnosEnRiesgo({ ...d, config: { diasCierre: [] } }, AHORA).enRiesgo)).toEqual(['a']);
  });

  it('solo alumnos activos con una tarifa en vigor hoy; las clases sueltas no se siguen', () => {
    const d = db({
      clientes: [cliente('baja', { activo: false }), cliente('sin-tarifa'), cliente('terminada'), cliente('futura'), cliente('suelta'), cliente('si')],
      contratos: [
        contrato('baja'), contrato('terminada', { fechaFin: '2026-11-30' }), contrato('futura', { fechaInicio: '2027-01-01', fechaFin: '2027-01-31' }),
        contrato('suelta', { tarifaId: 'suelta' }), contrato('si'),
      ],
      reservas: ['baja', 'sin-tarifa', 'terminada', 'futura', 'suelta', 'si'].map((c) => reserva(c, '2026-11-01')),
    });
    expect(ids(alumnosEnRiesgo(d, AHORA).enRiesgo)).toEqual(['si']);
  });

  it('con bono se avisa a partir de 4 semanas', () => {
    const d = db({
      clientes: [cliente('b3'), cliente('b4')], contratos: [contrato('b3', { tarifaId: 'bono' }), contrato('b4', { tarifaId: 'bono' })],
      reservas: [reserva('b3', '2026-11-24'), reserva('b4', '2026-11-17')],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['b4']);
    expect(enRiesgo[0].bono).toBe(true);
  });

  it('quien no ha venido nunca: se cuenta desde que empezó su tarifa (y no antes de tiempo)', () => {
    const d = db({
      clientes: [cliente('recien', { altaEl: '2026-12-10' }), cliente('sin-estrenar', { altaEl: '2026-11-20' })],
      contratos: [contrato('recien', { fechaInicio: '2026-12-10' }), contrato('sin-estrenar', { fechaInicio: '2026-11-20' })],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['sin-estrenar']);
    expect(enRiesgo[0]).toMatchObject({ ultimaClase: null, sinEstrenar: true, dias: 25, nuevo: true, masDeLoQueSeVe: false });
  });

  it('las renovaciones seguidas son el mismo periodo; si volvió a contratar tras un parón, se cuenta desde la tarifa nueva', () => {
    const d = db({
      clientes: [cliente('renueva'), cliente('vuelve')],
      contratos: [
        // Renueva cada mes y no viene desde octubre: la tarifa de diciembre no le "pone el contador a cero".
        contrato('renueva', { id: 'k-renueva-10', fechaInicio: '2026-10-01', fechaFin: '2026-10-31', estado: 'FINALIZADO' }),
        contrato('renueva', { id: 'k-renueva-11', fechaInicio: '2026-11-01', fechaFin: '2026-11-30', estado: 'FINALIZADO' }),
        contrato('renueva', { fechaInicio: '2026-12-01', fechaFin: '2026-12-31' }),
        // Lo dejó en septiembre y ha vuelto a contratar hace 5 días: todavía no ha tenido tiempo de venir.
        contrato('vuelve', { id: 'k-vuelve-09', fechaInicio: '2026-09-01', fechaFin: '2026-09-30', estado: 'FINALIZADO' }),
        contrato('vuelve', { fechaInicio: '2026-12-10', fechaFin: '2027-01-09' }),
      ],
      reservas: [reserva('renueva', '2026-10-06'), reserva('vuelve', '2026-09-22')],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['renueva']);
    expect(enRiesgo[0]).toMatchObject({ ultimaClase: '2026-10-06', dias: 70, sinEstrenar: false });
  });

  it('si la tarifa es anterior a los datos cargados y no consta ninguna clase: "más de lo que se ve", y va el primero', () => {
    const d = db({
      clientes: [cliente('antiguo'), cliente('otro')],
      contratos: [contrato('antiguo', { fechaInicio: '2026-03-01' }), contrato('otro')],
      reservas: [reserva('otro', '2026-09-05')],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['antiguo', 'otro']);
    expect(enRiesgo[0]).toMatchObject({ masDeLoQueSeVe: true, sinEstrenar: true, ultimaClase: null });
  });

  it('dos faltas sin avisar en 4 semanas también avisan, aunque haya venido hace poco', () => {
    const d = db({
      clientes: [cliente('falta2'), cliente('falta1'), cliente('falta-vieja')],
      contratos: [contrato('falta2'), contrato('falta1'), contrato('falta-vieja')],
      reservas: [
        reserva('falta2', '2026-12-14'), reserva('falta2', '2026-12-09', { asistencia: 'NO_ASISTE' }), reserva('falta2', '2026-11-25', { asistencia: 'NO_ASISTE' }),
        reserva('falta1', '2026-12-14'), reserva('falta1', '2026-12-09', { asistencia: 'NO_ASISTE' }),
        reserva('falta-vieja', '2026-12-14'), reserva('falta-vieja', '2026-11-10', { asistencia: 'NO_ASISTE' }), reserva('falta-vieja', '2026-11-03', { asistencia: 'NO_ASISTE' }),
      ],
    });
    const { enRiesgo } = alumnosEnRiesgo(d, AHORA);
    expect(ids(enRiesgo)).toEqual(['falta2']);
    expect(enRiesgo[0]).toMatchObject({ faltas: 2, motivos: ['FALTAS'], dias: 1 });
  });
});

describe('Seguimiento · notas y pausa', () => {
  const datos = { clientes: [cliente('a'), cliente('b')], contratos: [contrato('a'), contrato('b')], reservas: [reserva('a', '2026-11-01'), reserva('b', '2026-11-02')] };
  it('con una pausa en vigor pasa a "en pausa"; cuando vence (o se quita) vuelve a la lista', () => {
    const r = alumnosEnRiesgo(db({ ...datos, seguimientos: [nota('a', { pausaHasta: '2026-12-15' }), nota('b', { pausaHasta: '2026-12-14' })] }), AHORA);
    expect(ids(r.enRiesgo)).toEqual(['b']);
    expect(ids(r.enPausa)).toEqual(['a']);
    expect(r.enPausa[0].pausaHasta).toBe('2026-12-15');
    expect(ids(alumnosEnRiesgo(db({ ...datos, seguimientos: [nota('a', { pausaHasta: null })] }), AHORA).enRiesgo)).toEqual(['a', 'b']);
  });
  it('las notas salen de la más reciente a la más antigua', () => {
    const r = alumnosEnRiesgo(db({ ...datos, seguimientos: [nota('a', { nota: 'Primera', creadoEl: '2026-12-01T10:00:00.000Z' }), nota('a', { nota: 'Segunda', creadoEl: '2026-12-12T10:00:00.000Z' })] }), AHORA);
    expect(r.enRiesgo.find((x) => x.cliente.id === 'a')!.notas.map((n) => n.nota)).toEqual(['Segunda', 'Primera']);
  });
  it('si vuelve a clase sale de las dos listas aunque tuviera pausa', () => {
    const r = alumnosEnRiesgo(db({ ...datos, reservas: [...datos.reservas, reserva('a', '2026-12-14')], seguimientos: [nota('a', { pausaHasta: '2027-01-15' })] }), AHORA);
    expect(ids(r.enRiesgo)).toEqual(['b']);
    expect(r.enPausa).toEqual([]);
  });
  it('lo que se puede apuntar: una nota o una pausa, la fecha de hoy en adelante y como mucho un año', () => {
    expect(errorDeSeguimiento('  ', null, HOY)).toMatch(/Escribe una nota/);
    expect(errorDeSeguimiento('Vuelve en enero', null, HOY)).toBeNull();
    expect(errorDeSeguimiento('', '2026-12-15', HOY)).toBeNull();
    expect(errorDeSeguimiento('', '2026-12-14', HOY)).toMatch(/ya ha pasado/);
    expect(errorDeSeguimiento('', '2027-12-17', HOY)).toMatch(/más de un año/);
    expect(errorDeSeguimiento('x'.repeat(501), null, HOY)).toMatch(/demasiado larga/);
  });
});
