/** 0058: felicitación de Navidad del 24 de diciembre al 6 de enero, con las clases del año del alumno. */
import { describe, expect, it } from 'vitest';
import { fraseNavidad, temporadaNavidad } from '../logros';

const r = (over: Partial<Parameters<typeof fraseNavidad>[0]> = {}) => ({ anio: 2026, total: 86, horas: 79, mejorRacha: 14, primeraClase: '2026-01-08', ...over });

describe('Navidad · cuándo toca', () => {
  it('del 24 de diciembre al 6 de enero; en enero el año es el que acaba de terminar', () => {
    expect(temporadaNavidad('2026-12-23')).toBeNull();
    expect(temporadaNavidad('2026-12-24')).toEqual({ anio: 2026, anioNuevo: false });
    expect(temporadaNavidad('2026-12-31')).toEqual({ anio: 2026, anioNuevo: false });
    expect(temporadaNavidad('2027-01-01')).toEqual({ anio: 2026, anioNuevo: true });
    expect(temporadaNavidad('2027-01-06')).toEqual({ anio: 2026, anioNuevo: true });
    expect(temporadaNavidad('2027-01-07')).toBeNull();
    expect(temporadaNavidad('2027-07-15')).toBeNull();
  });
  it('si el centro la desactiva, no toca; sin el ajuste (migración sin aplicar), sí', () => {
    expect(temporadaNavidad('2026-12-25', false)).toBeNull();
    expect(temporadaNavidad('2026-12-25', true)).not.toBeNull();
    expect(temporadaNavidad('2026-12-25', undefined)).not.toBeNull();
  });
});

describe('Navidad · la frase personal', () => {
  it('con un año completo: clases, horas y su mejor racha', () => {
    expect(fraseNavidad(r(), false)).toBe('Este año has venido a 86 clases: 79 horas dedicadas a ti. Y has llegado a 14 semanas seguidas sin fallar.');
  });
  it('ya en enero habla en pasado y dice el año', () => {
    expect(fraseNavidad(r(), true)).toBe('En 2026 viniste a 86 clases: 79 horas dedicadas a ti. Y llegaste a 14 semanas seguidas sin fallar.');
  });
  it('si empezó a mitad de año (o la app se estrenó entonces) dice desde cuándo, no "este año"', () => {
    expect(fraseNavidad(r({ total: 22, horas: 20, mejorRacha: 3, primeraClase: '2026-10-05' }), false)).toBe('Desde el 5 de octubre has venido a 22 clases: 20 horas dedicadas a ti.');
    expect(fraseNavidad(r({ total: 22, horas: 20, mejorRacha: 3, primeraClase: '2026-10-05' }), true)).toBe('Desde el 5 de octubre viniste a 22 clases: 20 horas dedicadas a ti.');
  });
  it('con pocas clases anima sin cifras grandes; sin ninguna, no hay frase', () => {
    expect(fraseNavidad(r({ total: 1, horas: 1, mejorRacha: 1 }), false)).toBe('Ya has hecho tu primera clase con nosotros. ¡Buen comienzo!');
    expect(fraseNavidad(r({ total: 4, horas: 4, mejorRacha: 2 }), false)).toBe('Ya has hecho tus primeras 4 clases con nosotros. ¡Buen comienzo!');
    expect(fraseNavidad(r({ total: 0, horas: 0, mejorRacha: 0, primeraClase: null }), false)).toBeNull();
  });
});
