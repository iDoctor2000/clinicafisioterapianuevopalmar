/** 0055: código postal y población, y el recuento "¿De dónde vienen los alumnos?". */
import { describe, expect, it } from 'vitest';
import { presentarPoblacion, clavePoblacion, limpiarCodigoPostal, limpiarTexto, poblacionesConocidas, poblacionesPorCodigoPostal, recuentoPorPoblacion } from '../poblacion';

const al = (id: string, codigoPostal: string | undefined, poblacion: string | undefined, over: { activo?: boolean; altaEl?: string } = {}) =>
  ({ id, codigoPostal, poblacion, activo: over.activo ?? true, altaEl: over.altaEl ?? '2026-01-10' });

describe('Población · limpiar y agrupar lo escrito a mano', () => {
  it('quita espacios de más; el código postal sin espacios', () => {
    expect(limpiarTexto('  El   Palmar ')).toBe('El Palmar');
    expect(limpiarCodigoPostal(' 30 120 ')).toBe('30120');
    expect(limpiarTexto(undefined)).toBe('');
  });
  it('misma clave sin importar mayúsculas, tildes, guiones ni espacios', () => {
    const k = clavePoblacion('El Palmar');
    expect(clavePoblacion('el  palmar')).toBe(k);
    expect(clavePoblacion('EL PALMAR')).toBe(k);
    expect(clavePoblacion('Él Pálmar')).toBe(k);
    expect(clavePoblacion('Sangonera-la-Verde')).toBe(clavePoblacion('Sangonera la Verde'));
    expect(clavePoblacion('   ')).toBe('');
    expect(clavePoblacion('Alcantarilla')).not.toBe(k);
  });
});

describe('Población · cómo se muestra', () => {
  it('si está toda en minúsculas o en mayúsculas, con iniciales en mayúscula; si no, tal cual', () => {
    expect(presentarPoblacion('el palmar')).toBe('El Palmar');
    expect(presentarPoblacion('SANGONERA LA VERDE')).toBe('Sangonera la Verde');
    expect(presentarPoblacion('la alberca')).toBe('La Alberca');
    expect(presentarPoblacion('Torre-Pacheco')).toBe('Torre-Pacheco');
    expect(presentarPoblacion('  Murcia ')).toBe('Murcia');
  });
});

describe('Población · sugerencias', () => {
  const lista = [al('a', '30120', 'El Palmar'), al('b', '30120', 'el palmar'), al('c', '30120', 'El Palmar'), al('d', '30120', 'Sangonera'), al('e', '30005', 'Murcia'), al('f', '', 'Aljucer'), al('g', '30150', '')];
  it('la población más escrita para cada código postal (con la forma más escrita)', () => {
    const m = poblacionesPorCodigoPostal(lista);
    expect(m.get('30120')).toBe('El Palmar');
    expect(m.get('30005')).toBe('Murcia');
    expect(m.has('30150')).toBe(false); // sin población escrita
  });
  it('las poblaciones ya usadas, una por población y en orden alfabético', () => {
    expect(poblacionesConocidas(lista)).toEqual(['Aljucer', 'El Palmar', 'Murcia', 'Sangonera']);
  });
});

describe('Población · recuento para Estadísticas', () => {
  const D = '2026-11-01', H = '2026-11-30';
  it('activos por población (de más a menos), altas del periodo y los que no tienen dato', () => {
    const r = recuentoPorPoblacion([
      al('a', '30120', 'El Palmar'), al('b', '30120', 'el palmar ', { altaEl: '2026-11-05' }), al('c', '', 'EL PALMAR'),
      al('d', '30005', 'Murcia'), al('e', '30008', 'murcia'),
      al('f', '30833', 'Sangonera la Verde', { altaEl: '2026-11-20' }),
      al('g', '', ''), al('h', undefined, undefined, { altaEl: '2026-11-02' }),
      // De baja: no cuenta como activo, pero su alta del periodo sí cuenta como alta.
      al('i', '30152', 'Aljucer', { activo: false, altaEl: '2026-11-03' }),
      // De baja y alta de otro periodo: no cuenta para nada.
      al('j', '30120', 'El Palmar', { activo: false }),
    ], D, H);
    expect(r.filas).toEqual([
      { poblacion: 'El Palmar', activos: 3, altas: 1, codigosPostales: ['30120'] },
      { poblacion: 'Murcia', activos: 2, altas: 0, codigosPostales: ['30005', '30008'] },
      { poblacion: 'Sangonera la Verde', activos: 1, altas: 1, codigosPostales: ['30833'] },
      { poblacion: 'Aljucer', activos: 0, altas: 1, codigosPostales: ['30152'] },
    ]);
    expect(r).toMatchObject({ activosSinDato: 2, altasSinDato: 1, totalActivos: 8, totalAltas: 4 });
  });
  it('si solo tiene el código postal, cuenta en la población de ese código postal; si nadie la ha escrito, "C.P. xxxxx"', () => {
    const r = recuentoPorPoblacion([al('a', '30120', 'el palmar'), al('b', '30120', ''), al('c', '30 150', '')], D, H);
    expect(r.filas.map((f) => [f.poblacion, f.activos])).toEqual([['El Palmar', 2], ['C.P. 30150', 1]]);
    expect(r.activosSinDato).toBe(0);
  });
  it('sin nadie con población: sin filas y todos sin dato', () => {
    const r = recuentoPorPoblacion([al('a', '', ''), al('b', undefined, undefined)], D, H);
    expect(r.filas).toEqual([]);
    expect(r.activosSinDato).toBe(2);
  });
});
