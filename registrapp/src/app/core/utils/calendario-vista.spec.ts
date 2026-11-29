import { TONOS_CALENDARIO, capitalizar, semanasEntre, tonoDe } from './calendario-vista';

describe('calendario-vista', () => {
  it('semanasEntre cuenta semanas de lunes a lunes', () => {
    expect(semanasEntre('2026-11-28', '2026-11-28')).toBe(0);
    expect(semanasEntre('2026-11-28', '2026-11-23')).toBe(0); // mismo sábado/lunes de la misma semana
    expect(semanasEntre('2026-11-28', '2026-11-30')).toBe(1);
    expect(semanasEntre('2026-11-28', '2026-11-22')).toBe(-1); // domingo de la semana anterior
    expect(semanasEntre('2026-11-28', '2026-12-25')).toBe(4);
    expect(semanasEntre('2026-11-28', '2026-10-05')).toBe(-7);
  });

  it('tonoDe es estable y está dentro del rango', () => {
    expect(tonoDe('Matemática')).toBe(tonoDe('matemática '));
    for (const nombre of ['Matemática', 'Lenguaje', 'Ciencias', 'Historia', 'Inglés', 'Física', 'Química', '']) {
      const tono = tonoDe(nombre);
      expect(tono).toBeGreaterThanOrEqual(0);
      expect(tono).toBeLessThan(TONOS_CALENDARIO);
    }
  });

  it('capitaliza la primera letra', () => {
    expect(capitalizar('noviembre de 2026')).toBe('Noviembre de 2026');
    expect(capitalizar('')).toBe('');
  });
});
