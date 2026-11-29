import type { BloqueHorario } from '../models/models';
import {
  aMinutos,
  aplicaEnFecha,
  bloquesChocan,
  bloquesDeLaFecha,
  diaDeLaSemana,
  esFueraDeHorario,
  estadoDelHorario,
  formatoHora,
  momentoEnSantiago,
  sumarDias,
  textoCuando
} from './horario';

let n = 0;
function bloque(dia: number, inicio: string, fin: string, extra: Partial<BloqueHorario> = {}): BloqueHorario {
  return {
    id: `b${++n}`,
    institucion_id: 'i',
    grupo_id: 'g',
    asignatura_id: 'a',
    dia_semana: dia,
    hora_inicio: `${inicio}:00`,
    hora_fin: `${fin}:00`,
    sala: null,
    fecha: null,
    created_at: '',
    ...extra
  };
}

// 2026-11-23 es lunes
const LUNES = '2026-11-23';
const momento = (fecha: string, hhmm: string) => ({ fecha, dia: diaDeLaSemana(fecha), minutos: aMinutos(hhmm) });

describe('horario (utilidades)', () => {
  it('calcula el día ISO de una fecha', () => {
    expect(diaDeLaSemana('2026-11-23')).toBe(1);
    expect(diaDeLaSemana('2026-11-27')).toBe(5);
    expect(diaDeLaSemana('2026-11-29')).toBe(7);
  });

  it('suma días cruzando fin de mes y de año', () => {
    expect(sumarDias('2026-11-30', 1)).toBe('2026-12-01');
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formatea horas', () => {
    expect(aMinutos('08:30:00')).toBe(510);
    expect(formatoHora('08:30:00')).toBe('08:30');
  });

  it('ve el instante desde America/Santiago, no desde la zona del navegador', () => {
    // 03:30 UTC del 24-nov es 00:30 del 24-nov en Santiago (UTC-3 en verano austral)
    const m = momentoEnSantiago(new Date('2026-11-24T03:30:00Z'));
    expect(m.fecha).toBe('2026-11-24');
    expect(m.minutos).toBe(30);
    // 01:00 UTC del 24-nov sigue siendo el 23-nov en Santiago
    expect(momentoEnSantiago(new Date('2026-11-24T01:00:00Z')).fecha).toBe('2026-11-23');
  });

  it('un bloque regular aplica todas las semanas y una reposición solo su fecha', () => {
    const regular = bloque(1, '08:00', '09:30');
    const reposicion = bloque(3, '16:00', '17:30', { fecha: '2026-11-25' });
    expect(aplicaEnFecha(regular, '2026-11-23')).toBeTrue();
    expect(aplicaEnFecha(regular, '2026-11-30')).toBeTrue();
    expect(aplicaEnFecha(regular, '2026-11-24')).toBeFalse();
    expect(aplicaEnFecha(reposicion, '2026-11-25')).toBeTrue();
    expect(aplicaEnFecha(reposicion, '2026-12-02')).toBeFalse();
  });

  it('ordena los bloques del día por hora', () => {
    const tarde = bloque(1, '14:00', '15:30');
    const manana = bloque(1, '08:00', '09:30');
    expect(bloquesDeLaFecha([tarde, manana], LUNES)).toEqual([manana, tarde]);
  });

  describe('estadoDelHorario', () => {
    const matematica = bloque(1, '08:00', '09:30');
    const lenguaje = bloque(1, '10:00', '11:30');
    const martes = bloque(2, '08:00', '09:30');
    const todos = [matematica, lenguaje, martes];

    it('detecta la clase en curso', () => {
      const e = estadoDelHorario(todos, momento(LUNES, '08:45'));
      expect(e.actual).toBe(matematica);
      expect(e.siguiente?.bloque).toBe(lenguaje);
      expect(e.siguiente?.enDias).toBe(0);
    });

    it('cuenta como "ahora" los minutos previos al inicio', () => {
      expect(estadoDelHorario(todos, momento(LUNES, '07:52')).actual).toBe(matematica);
      expect(estadoDelHorario(todos, momento(LUNES, '07:40')).actual).toBeNull();
    });

    it('entre clases no hay clase actual y la siguiente es la de hoy', () => {
      const e = estadoDelHorario(todos, momento(LUNES, '09:45'));
      expect(e.actual).toBeNull();
      expect(e.siguiente?.bloque).toBe(lenguaje);
    });

    it('terminada la jornada, la siguiente es la de otro día', () => {
      const e = estadoDelHorario(todos, momento(LUNES, '12:00'));
      expect(e.actual).toBeNull();
      expect(e.siguiente?.bloque).toBe(martes);
      expect(e.siguiente?.enDias).toBe(1);
      expect(e.siguiente?.fecha).toBe('2026-11-24');
    });

    it('da la vuelta a la semana', () => {
      const e = estadoDelHorario(todos, momento('2026-11-27', '10:00')); // viernes sin clases
      expect(e.siguiente?.bloque).toBe(matematica);
      expect(e.siguiente?.enDias).toBe(3);
    });

    it('sin bloques no hay nada', () => {
      expect(estadoDelHorario([], momento(LUNES, '10:00'))).toEqual({ actual: null, siguiente: null });
    });

    it('una reposición de hoy cuenta como clase actual', () => {
      const repo = bloque(1, '16:00', '17:30', { fecha: LUNES });
      expect(estadoDelHorario([matematica, repo], momento(LUNES, '16:30')).actual).toBe(repo);
    });
  });

  describe('bloquesChocan', () => {
    it('detecta horas que se cruzan el mismo día', () => {
      expect(bloquesChocan(bloque(1, '08:00', '09:30'), bloque(1, '09:00', '10:00'))).toBeTrue();
    });
    it('bloques contiguos no chocan', () => {
      expect(bloquesChocan(bloque(1, '08:00', '09:30'), bloque(1, '09:30', '11:00'))).toBeFalse();
    });
    it('días distintos no chocan', () => {
      expect(bloquesChocan(bloque(1, '08:00', '09:30'), bloque(2, '08:00', '09:30'))).toBeFalse();
    });
    it('una reposición choca con el bloque regular de ese día pero no con otra fecha', () => {
      const regular = bloque(3, '16:00', '17:30');
      expect(bloquesChocan(regular, bloque(3, '17:00', '18:00', { fecha: '2026-11-25' }))).toBeTrue();
      expect(bloquesChocan(bloque(3, '16:00', '17:30', { fecha: '2026-11-25' }), bloque(3, '16:00', '17:30', { fecha: '2026-12-02' }))).toBeFalse();
    });
  });

  describe('esFueraDeHorario', () => {
    const matematica = bloque(1, '08:00', '09:30', { grupo_id: 'A', asignatura_id: 'mat' });
    const lenguaje = bloque(1, '10:00', '11:30', { grupo_id: 'A', asignatura_id: 'len' });

    it('la clase que toca ahora no es una reposición', () => {
      expect(esFueraDeHorario([matematica, lenguaje], momento(LUNES, '08:30'), 'A', 'mat')).toBeFalse();
    });
    it('otra clase distinta de la que toca sí lo es', () => {
      expect(esFueraDeHorario([matematica, lenguaje], momento(LUNES, '08:30'), 'A', 'len')).toBeTrue();
    });
    it('a una hora sin clases cualquier clase abierta es una reposición', () => {
      expect(esFueraDeHorario([matematica, lenguaje], momento(LUNES, '16:00'), 'A', 'mat')).toBeTrue();
    });
    it('sin horario cargado no se afirma nada', () => {
      expect(esFueraDeHorario([], momento(LUNES, '16:00'), 'A', 'mat')).toBeFalse();
    });
  });

  it('textoCuando', () => {
    expect(textoCuando(0, 1)).toBe('Hoy');
    expect(textoCuando(1, 2)).toBe('Mañana');
    expect(textoCuando(3, 4)).toBe('Jueves');
  });
});
