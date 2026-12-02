import { describe, expect, it } from 'vitest';
import { cupoMensual, evaluarReserva, libreCancelaConRecuperacion, type ContextoReserva } from '../rules';
import type { Clase, Reserva } from '../types';
import { actDirigida, actReformer, actividadesPorId, clase, config, contrato, recuperacion, reserva, tarifaBonoDir, tarifaDir2, tarifaMixta, tarifaRef1 } from './fixtures';

const ahora = new Date(2026, 9, 5, 10, 0); // lunes 5 oct 2026

function ctx(over: Partial<ContextoReserva> = {}): ContextoReserva {
  const k = over.clase ?? clase();
  const clasesPorId = new Map([[k.id, k], ...(over.clasesPorId ?? new Map())]);
  return {
    ahora, config, contrato: contrato(), tarifa: tarifaDir2, clase: k, actividad: actDirigida,
    reservasCliente: [], reservasClase: [], recuperaciones: [], clasesPorId, actividadesPorId, ...over,
  };
}

/** `n` reservas del cliente en octubre (desde el día `desde`, una por día) con sus clases, para llenar el mes. */
function enOctubre(n: number, over: Partial<Reserva> = {}, desde = 6, clasePor: Partial<Clase> = {}): { reservas: Reserva[]; clases: Map<string, Clase> } {
  const reservas: Reserva[] = [];
  const clases = new Map<string, Clase>();
  for (let i = 0; i < n; i++) {
    const k = clase({ id: `ko${i}`, fecha: `2026-10-${String(desde + i).padStart(2, '0')}`, ...clasePor });
    clases.set(k.id, k);
    reservas.push(reserva({ id: `ro${i}`, claseId: k.id, ...over }));
  }
  return { reservas, clases };
}

describe('evaluarReserva – turno libre', () => {
  it('reserva dentro del cupo semanal', () => {
    const r = evaluarReserva(ctx());
    expect(r.ok && r.via).toBe('CUPO_SEMANAL');
  });

  it('0053: por meses: con 2 por semana, 8 en octubre repartidas como quiera (4 en una semana también); la novena, no', () => {
    const tres = enOctubre(3); // martes 6, miércoles 7 y jueves 8: tres en la misma semana
    const cuarta = evaluarReserva(ctx({ clase: clase({ id: 'k9', fecha: '2026-10-09' }), clasesPorId: tres.clases, reservasCliente: tres.reservas }));
    expect(cuarta.ok && cuarta.via).toBe('CUPO_SEMANAL');
    expect(cuarta.ok && cuarta.mensaje).toBe('Clase 4 de 8 de octubre.');
    const ocho = enOctubre(8);
    const novena = evaluarReserva(ctx({ clase: clase({ id: 'k9', fecha: '2026-10-19' }), clasesPorId: ocho.clases, reservasCliente: ocho.reservas }));
    expect(!novena.ok && novena.codigo).toBe('CUPO_AGOTADO');
    expect(!novena.ok && novena.motivo).toBe('Ya tienes las 8 clases de octubre.');
  });

  it('0053: las del mes siguiente no cuentan en este', () => {
    const ocho = enOctubre(8);
    const noviembre = clase({ id: 'kn', fecha: '2026-11-02' });
    const r = evaluarReserva(ctx({ ahora: new Date(2026, 9, 25, 10, 0), clase: noviembre, clasesPorId: ocho.clases, reservasCliente: ocho.reservas }));
    expect(r.ok && r.mensaje).toBe('Clase 1 de 8 de noviembre.');
  });

  it('0053: cancelar tarde sigue gastando la clase; a tiempo sin recuperación la devuelve al mes; con recuperación, no (va en la recuperación)', () => {
    const siete = enOctubre(7);
    const base = { clase: clase({ id: 'k9', fecha: '2026-10-19' }), clasesPorId: new Map([...siete.clases, ['kx', clase({ id: 'kx', fecha: '2026-10-16' })]]) };
    const tarde = evaluarReserva(ctx({ ...base, reservasCliente: [...siete.reservas, reserva({ id: 'rx', claseId: 'kx', estado: 'CANCELADA_NO_RECUPERABLE' })] }));
    expect(!tarde.ok && tarde.codigo).toBe('CUPO_AGOTADO');
    const aTiempo = evaluarReserva(ctx({ ...base, reservasCliente: [...siete.reservas, reserva({ id: 'rx', claseId: 'kx', estado: 'CANCELADA_RECUPERABLE' })] }));
    expect(aTiempo.ok && aTiempo.via).toBe('CUPO_SEMANAL');
    // Con su recuperación (aunque ya la haya usado o caducado): la clase está en la recuperación.
    const conRec = evaluarReserva(ctx({
      ...base, reservasCliente: [...siete.reservas, reserva({ id: 'rx', claseId: 'kx', estado: 'CANCELADA_RECUPERABLE' })],
      recuperacionesTodas: [recuperacion({ reservaOrigenId: 'rx', estado: 'USADA' })],
    }));
    expect(!conRec.ok && conRec.codigo).toBe('CUPO_AGOTADO');
  });

  it('un cliente de dirigidas no puede reservar Reformer', () => {
    const r = evaluarReserva(ctx({ clase: clase({ actividadId: 'a-ref' }), actividad: actReformer }));
    expect(!r.ok && r.codigo).toBe('ACTIVIDAD_NO_PERMITIDA');
  });

  it('0053: la tarifa mixta (1 dirigida + 1 Reformer por semana) da 4 de cada al mes, cada categoría por su lado', () => {
    const mixta = { tarifa: tarifaMixta, contrato: contrato({ tarifaId: 't-mixta' }) };
    const cuatro = enOctubre(4); // cuatro dirigidas en la misma semana (6–9)
    const quinta = evaluarReserva(ctx({ ...mixta, clase: clase({ id: 'k9', fecha: '2026-10-13' }), clasesPorId: cuatro.clases, reservasCliente: cuatro.reservas }));
    expect(!quinta.ok && quinta.motivo).toBe('Ya tienes las 4 clases de octubre.');
    const reformer = evaluarReserva(ctx({ ...mixta, clase: clase({ id: 'kr', actividadId: 'a-ref', fecha: '2026-10-13' }), actividad: actReformer, clasesPorId: cuatro.clases, reservasCliente: cuatro.reservas }));
    expect(reformer.ok && reformer.mensaje).toBe('Clase 1 de 4 de octubre.');
  });

  it('bloquea sin plazas, clase pasada y clase cancelada', () => {
    expect((evaluarReserva(ctx({ reservasClase: Array.from({ length: 8 }, (_, i) => ({ claseId: 'k1', estado: 'RESERVADA' as const, id: String(i) })) })) as { codigo: string }).codigo).toBe('SIN_PLAZAS');
    expect((evaluarReserva(ctx({ clase: clase({ fecha: '2026-10-01' }) })) as { codigo: string }).codigo).toBe('CLASE_PASADA');
    expect((evaluarReserva(ctx({ clase: clase({ estado: 'CANCELADA' }) })) as { codigo: string }).codigo).toBe('CLASE_CANCELADA');
  });

  it('respeta la ventana de reserva', () => {
    const r = evaluarReserva(ctx({ clase: clase({ fecha: '2026-11-20' }) }));
    expect(!r.ok && r.codigo).toBe('FUERA_VENTANA');
  });
});

describe('evaluarReserva – recuperaciones', () => {
  it('turno libre: usa una recuperación cuando el mes está completo', () => {
    const ocho = enOctubre(8);
    const r = evaluarReserva(ctx({ clase: clase({ id: 'k9', fecha: '2026-10-19' }), clasesPorId: ocho.clases, reservasCliente: ocho.reservas, recuperaciones: [recuperacion()] }));
    expect(r.ok && r.via).toBe('RECUPERACION');
    expect(r.ok && r.mensaje).toBe('Mes completo: se utilizará una recuperación.');
  });

  it('una recuperación de dirigidas no sirve para Reformer', () => {
    const r = evaluarReserva(ctx({ clase: clase({ actividadId: 'a-ref' }), actividad: actReformer, recuperaciones: [recuperacion()] }));
    expect(r.ok).toBe(false);
  });

  it('una recuperación autorizada como excepción sí permite Reformer', () => {
    const r = evaluarReserva(ctx({
      clase: clase({ actividadId: 'a-ref' }), actividad: actReformer,
      recuperaciones: [recuperacion({ categoriasPermitidas: ['DIRIGIDA', 'REFORMER'], motivo: 'AUTORIZACION_MANUAL' })],
    }));
    expect(r.ok && r.via).toBe('RECUPERACION');
  });

  it('no usa recuperaciones caducadas', () => {
    const r = evaluarReserva(ctx({ clase: clase({ actividadId: 'a-ref' }), actividad: actReformer, recuperaciones: [recuperacion({ categoriasPermitidas: ['REFORMER'], caducaEl: '2026-10-01' })] }));
    expect(r.ok).toBe(false);
  });

  it('con horario fijo: otra clase solo con recuperación mientras tenga su clase de la semana; si no la tiene, a cambio', () => {
    const fijo = contrato({ modalidad: 'FIJO', franjasFijas: [{ plantillaId: 'p-mar-18' }] });
    const habitual = clase(); // k1, martes 6, su franja
    expect(evaluarReserva(ctx({ contrato: fijo })).ok).toBe(true); // su clase habitual
    const otra = clase({ id: 'k5', plantillaId: 'p-jue-18', fecha: '2026-10-08' });
    const k2 = clase({ id: 'k2', fecha: '2026-10-07' });
    // Tiene sus dos clases de la semana reservadas → otra solo con recuperación.
    const conSuyas = { contrato: fijo, clase: otra, clasesPorId: new Map([[habitual.id, habitual], [k2.id, k2]]), reservasCliente: [reserva({ claseId: 'k1', origen: 'AUTOMATICA' }), reserva({ id: 'r2', claseId: 'k2', origen: 'AUTOMATICA' })] };
    expect((evaluarReserva(ctx(conSuyas)) as { codigo: string }).codigo).toBe('HORARIO_FIJO');
    expect(evaluarReserva(ctx({ ...conSuyas, recuperaciones: [recuperacion()] })).ok).toBe(true);
    // 0034: canceló una sin antelación (sin recuperación): la clase de la semana está gastada igualmente.
    expect(evaluarReserva(ctx({ ...conSuyas, reservasCliente: [reserva({ claseId: 'k1', origen: 'AUTOMATICA' }), reserva({ id: 'r2', claseId: 'k2', origen: 'AUTOMATICA', estado: 'CANCELADA_NO_RECUPERABLE' })] })).ok).toBe(false);
    // Canceló con antelación y tiene la recuperación: con horario fijo esa clase sigue gastada (el derecho está en la recuperación) y se usa esta.
    const r = evaluarReserva(ctx({ ...conSuyas, reservasCliente: [reserva({ claseId: 'k1', origen: 'AUTOMATICA' }), reserva({ id: 'r2', claseId: 'k2', origen: 'AUTOMATICA', estado: 'CANCELADA_RECUPERABLE' })], recuperaciones: [recuperacion({ reservaOrigenId: 'r2' })] }));
    expect(r.ok && r.via).toBe('RECUPERACION');
    // Se la canceló el centro (con recuperación): igual, va con la recuperación, no dos veces.
    const centro = evaluarReserva(ctx({ ...conSuyas, reservasCliente: [reserva({ claseId: 'k1', origen: 'AUTOMATICA' }), reserva({ id: 'r2', claseId: 'k2', origen: 'AUTOMATICA', estado: 'CANCELADA_CENTRO' })], recuperaciones: [recuperacion({ reservaOrigenId: 'r2' })] }));
    expect(centro.ok && centro.via).toBe('RECUPERACION');
    // Esa semana no tiene ninguna de sus clases (p. ej. no había plaza): puede usar una a cambio.
    const sin = evaluarReserva(ctx({ contrato: fijo, clase: otra }));
    expect(sin.ok && sin.via).toBe('CUPO_SEMANAL');
  });

  it('0034: una tarifa de Reformer puede ir a una dirigida a cambio de su clase; una de dirigidas a Reformer no', () => {
    const ref = contrato({ tarifaId: 't-ref1', modalidad: 'FIJO', franjasFijas: [{ plantillaId: 'p-lun-10' }] });
    const reformerLunes = clase({ id: 'kr', plantillaId: 'p-lun-10', actividadId: 'a-ref', fecha: '2026-10-05', horaInicio: '10:00' });
    const funcionalMartes = clase({ id: 'kf', plantillaId: 'p-mar-18', fecha: '2026-10-06' });
    // Con su Reformer reservado, la dirigida necesita recuperación (y la de Reformer vale ahí).
    const con = { tarifa: tarifaRef1, contrato: ref, clase: funcionalMartes, clasesPorId: new Map([[reformerLunes.id, reformerLunes]]) };
    const bloqueada = evaluarReserva(ctx({ ...con, reservasCliente: [reserva({ claseId: 'kr', origen: 'AUTOMATICA' })] }));
    expect(!bloqueada.ok && bloqueada.codigo).toBe('HORARIO_FIJO');
    // Con su Reformer gastado (cancelado sin antelación) y una recuperación de Reformer: la recuperación vale en la dirigida.
    const conRec = evaluarReserva(ctx({ ...con, reservasCliente: [reserva({ claseId: 'kr', origen: 'AUTOMATICA', estado: 'CANCELADA_NO_RECUPERABLE' })], recuperaciones: [recuperacion({ categoriaOrigen: 'REFORMER', categoriasPermitidas: ['REFORMER', 'DIRIGIDA'] })] }));
    expect(conRec.ok && conRec.via).toBe('RECUPERACION');
    // Sin su Reformer esa semana: la dirigida vale a cambio.
    const aCambio = evaluarReserva(ctx({ ...con, reservasCliente: [] }));
    expect(aCambio.ok && aCambio.via).toBe('CUPO_SEMANAL');
    // Turno libre (0053): la dirigida cuenta contra su total del mes (1 por semana = 4 en octubre).
    const libre = contrato({ tarifaId: 't-ref1' });
    const l1 = evaluarReserva(ctx({ tarifa: tarifaRef1, contrato: libre, clase: funcionalMartes }));
    expect(l1.ok && l1.mensaje).toBe('Clase 1 de 4 de octubre (a cambio de una de las tuyas).');
    const cuatroRef = enOctubre(4, {}, 7, { actividadId: 'a-ref' });
    const l2 = evaluarReserva(ctx({ tarifa: tarifaRef1, contrato: libre, clase: funcionalMartes, clasesPorId: cuatroRef.clases, reservasCliente: cuatroRef.reservas }));
    expect(!l2.ok && l2.codigo).toBe('CUPO_AGOTADO');
    // Al revés no: dirigidas → Reformer sigue bloqueado.
    const inversa = evaluarReserva(ctx({ clase: reformerLunes, actividad: actReformer }));
    expect(!inversa.ok && inversa.codigo).toBe('ACTIVIDAD_NO_PERMITIDA');
  });
});

describe('evaluarReserva – bonos', () => {
  it('descuenta del bono mientras queden sesiones', () => {
    const r = evaluarReserva(ctx({ tarifa: tarifaBonoDir, contrato: contrato({ tarifaId: 't-bono', sesionesRestantes: 3 }) }));
    expect(r.ok && r.via).toBe('BONO');
  });
  it('bloquea con el bono agotado', () => {
    const r = evaluarReserva(ctx({ tarifa: tarifaBonoDir, contrato: contrato({ tarifaId: 't-bono', sesionesRestantes: 0 }) }));
    expect(!r.ok && r.codigo).toBe('BONO_AGOTADO');
  });
  it('el bono de dirigidas no vale para Reformer', () => {
    const r = evaluarReserva(ctx({ tarifa: tarifaBonoDir, contrato: contrato({ tarifaId: 't-bono', sesionesRestantes: 3 }), clase: clase({ actividadId: 'a-ref' }), actividad: actReformer }));
    expect(r.ok).toBe(false);
  });
});

describe('0053 · cupo del mes y cancelaciones en turno libre', () => {
  const todo = { fechaInicio: '2026-01-01', fechaFin: '2026-12-31' };
  it('mes entero: semanales × 4, también en febrero', () => {
    expect(cupoMensual(2, todo, '2026-10-15')).toBe(8);
    expect(cupoMensual(3, todo, '2026-02-10')).toBe(12);
    expect(cupoMensual(1, todo, '2026-11-30')).toBe(4);
  });
  it('mes a medias: la parte proporcional a los días que cubre el contrato (redondeada, al menos 1)', () => {
    // Empieza el 15 de noviembre (16 de 30 días): la mitad, más o menos.
    expect(cupoMensual(2, { fechaInicio: '2026-11-15', fechaFin: '2026-12-31' }, '2026-11-20')).toBe(4);
    // Empieza el 8 de octubre (24 de 31 días) con 1 por semana: 3.
    expect(cupoMensual(1, { fechaInicio: '2026-10-08', fechaFin: '2026-12-31' }, '2026-10-20')).toBe(3);
    // Termina el 10 de diciembre (10 de 31 días): 3.
    expect(cupoMensual(2, { fechaInicio: '2026-10-01', fechaFin: '2026-12-10' }, '2026-12-05')).toBe(3);
    // Un solo día: al menos 1. Fuera del contrato: 0.
    expect(cupoMensual(1, { fechaInicio: '2026-10-31', fechaFin: '2026-12-31' }, '2026-10-31')).toBe(1);
    expect(cupoMensual(2, { fechaInicio: '2026-11-01', fechaFin: '2026-11-30' }, '2026-10-20')).toBe(0);
  });
  it('cancelar a tiempo da recuperación solo si quedan 7 días o menos del mes de la clase', () => {
    expect(libreCancelaConRecuperacion('2026-11-30', '2026-11-24')).toBe(true); // del 24 al 30: 7 días
    expect(libreCancelaConRecuperacion('2026-11-30', '2026-11-23')).toBe(false);
    expect(libreCancelaConRecuperacion('2026-11-10', '2026-11-03')).toBe(false);
    // La clase es del mes siguiente: tiene todo ese mes para usarla.
    expect(libreCancelaConRecuperacion('2026-12-02', '2026-11-28')).toBe(false);
  });
  it('el mensaje de una clase de un contrato que empieza a mitad de mes usa su parte proporcional', () => {
    const r = evaluarReserva(ctx({ contrato: contrato({ fechaInicio: '2026-10-15' }), clase: clase({ fecha: '2026-10-16' }) }));
    expect(r.ok && r.mensaje).toBe('Clase 1 de 4 de octubre.');
  });
});

describe('0054 · una clase cambiada cuenta en la semana (o el mes) de la original', () => {
  it('horario fijo: la semana que deja sigue gastada y la semana a la que va no gasta de más', () => {
    const fijo = contrato({ modalidad: 'FIJO', franjasFijas: [{ plantillaId: 'p-mar-18' }] });
    const dir1 = { ...tarifaDir2, cupos: [{ categoria: 'DIRIGIDA' as const, sesionesSemana: 1 }] };
    // Su clase del martes 13 se cambió por una del jueves 8 (semana anterior): la nueva cuenta el 13.
    const original = clase({ id: 'k13', fecha: '2026-10-13' });
    const nueva = clase({ id: 'k8', plantillaId: 'p-jue-18', fecha: '2026-10-08' });
    const clasesPorId = new Map([[original.id, original], [nueva.id, nueva]]);
    const reservas = [
      reserva({ id: 'r13', claseId: 'k13', origen: 'AUTOMATICA', estado: 'CANCELADA_RECUPERABLE' }),
      reserva({ id: 'r8', claseId: 'k8', origen: 'CLIENTE', cuentaEn: '2026-10-13' }),
    ];
    // Semana del 12: otra clase fuera de su franja → no "a cambio" (sigue gastada).
    const semana12 = evaluarReserva(ctx({ contrato: fijo, tarifa: dir1, clase: clase({ id: 'k14', plantillaId: 'p-mie-18', fecha: '2026-10-14' }), clasesPorId, reservasCliente: reservas }));
    expect(!semana12.ok && semana12.codigo).toBe('HORARIO_FIJO');
    // Semana del 5: la cambiada (jueves 8) no cuenta ahí; no tiene otra esa semana → otra vale a cambio.
    const semana5 = evaluarReserva(ctx({ contrato: fijo, tarifa: dir1, clase: clase({ id: 'k9', plantillaId: 'p-vie-18', fecha: '2026-10-09' }), clasesPorId, reservasCliente: reservas }));
    expect(semana5.ok && semana5.via).toBe('CUPO_SEMANAL');
  });
});
