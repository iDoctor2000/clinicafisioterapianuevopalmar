/** Tarjeta de Inicio que anima a activar los avisos en el móvil: cuándo sale y qué propone. */
import { describe, expect, it } from 'vitest';
import { DIAS_SIN_INSISTIR, tarjetaAvisos } from '../avisosMovil';

const AHORA = new Date('2026-12-22T19:00:00');
const base = {
  modo: 'SUPABASE' as const, preferencia: true, suscrito: false as boolean | null, iosSinInstalar: false, soporta: true, permiso: 'default' as const,
  hayClave: true, luegoEl: null as string | null, ahora: AHORA,
};
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString();

describe('Tarjeta "¿Te recordamos tus clases?"', () => {
  it('sale si este móvil no está suscrito, aunque la preferencia esté activada (es lo que le pasa a casi todos)', () => {
    expect(tarjetaAvisos(base)).toBe('ACTIVAR');
    expect(tarjetaAvisos({ ...base, preferencia: false })).toBe('ACTIVAR');
    expect(tarjetaAvisos({ ...base, preferencia: false, suscrito: true })).toBe('ACTIVAR'); // los quitó desde otro sitio
  });
  it('no sale si ya los tiene en este móvil, ni mientras no se sabe', () => {
    expect(tarjetaAvisos({ ...base, suscrito: true })).toBeNull();
    expect(tarjetaAvisos({ ...base, suscrito: null })).toBeNull();
  });
  it('en iPhone sin instalar propone instalar la app; con el permiso ya concedido de antes también vale activar', () => {
    expect(tarjetaAvisos({ ...base, iosSinInstalar: true, soporta: false })).toBe('INSTALAR');
    expect(tarjetaAvisos({ ...base, permiso: 'granted' })).toBe('ACTIVAR');
  });
  it('no sale si desde la app no se puede hacer nada: navegador sin notificaciones, permiso bloqueado o sin configurar', () => {
    expect(tarjetaAvisos({ ...base, soporta: false })).toBeNull();
    expect(tarjetaAvisos({ ...base, permiso: 'denied' })).toBeNull();
    expect(tarjetaAvisos({ ...base, hayClave: false })).toBeNull();
  });
  it(`tras "Ahora no" se esconde ${DIAS_SIN_INSISTIR} días y luego vuelve a salir`, () => {
    expect(tarjetaAvisos({ ...base, luegoEl: hace(1) })).toBeNull();
    expect(tarjetaAvisos({ ...base, luegoEl: hace(DIAS_SIN_INSISTIR - 1) })).toBeNull();
    expect(tarjetaAvisos({ ...base, luegoEl: hace(DIAS_SIN_INSISTIR + 1) })).toBe('ACTIVAR');
    expect(tarjetaAvisos({ ...base, luegoEl: 'no-es-una-fecha' })).toBe('ACTIVAR');
  });
  it('en la demo depende solo de la preferencia', () => {
    expect(tarjetaAvisos({ ...base, modo: 'DEMO', preferencia: false, suscrito: null })).toBe('ACTIVAR');
    expect(tarjetaAvisos({ ...base, modo: 'DEMO', preferencia: true, suscrito: null })).toBeNull();
  });
});
