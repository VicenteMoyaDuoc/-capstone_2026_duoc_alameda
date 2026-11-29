import type { BloqueHorario } from '../models/models';
import {
  clasesDelPeriodo,
  enPeriodo,
  finDelPeriodo,
  lunesDe,
  mapaDeDiasNoLectivos,
  ocurrencias,
  periodoDeLaFecha,
  periodoVigente,
  semanaDelPeriodo,
  semanasDelMes,
  sumarMeses
} from './calendario';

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

// 10 ago 2026 es lunes; 18 semanas terminan el domingo 13 dic.
const periodo = { fecha_inicio: '2026-08-10', semanas: 18 };

describe('calendario: cuadrícula del mes', () => {
  it('noviembre de 2026 ocupa 6 semanas de lunes a domingo', () => {
    const semanas = semanasDelMes(2026, 11);
    expect(semanas.length).toBe(6);
    expect(semanas[0][0]).toBe('2026-10-26');
    expect(semanas[0][6]).toBe('2026-11-01');
    expect(semanas[5][0]).toBe('2026-11-30');
    expect(semanas[5][6]).toBe('2026-12-06');
    expect(semanas.every((s) => s.length === 7)).toBe(true);
  });

  it('un mes que empieza en lunes no suma días del mes anterior', () => {
    expect(semanasDelMes(2026, 6)[0][0]).toBe('2026-06-01');
  });

  it('un mes puede ocupar 4, 5 o 6 semanas', () => {
    expect(semanasDelMes(2027, 2).length).toBe(4); // febrero de 2027 empieza en lunes y tiene 28 días
    expect(semanasDelMes(2025, 11).length).toBe(5);
    expect(semanasDelMes(2026, 3).length).toBe(6);
  });

  it('lunesDe devuelve el lunes de la semana', () => {
    expect(lunesDe('2026-11-28')).toBe('2026-11-23');
    expect(lunesDe('2026-11-23')).toBe('2026-11-23');
    expect(lunesDe('2026-11-29')).toBe('2026-11-23');
  });

  it('sumarMeses pasa de un año al otro', () => {
    expect(sumarMeses(2026, 12, 1)).toEqual({ anio: 2027, mes: 1 });
    expect(sumarMeses(2026, 1, -1)).toEqual({ anio: 2025, mes: 12 });
    expect(sumarMeses(2026, 5, 0)).toEqual({ anio: 2026, mes: 5 });
  });
});

describe('calendario: período académico', () => {
  it('termina el último día de la última semana', () => {
    expect(finDelPeriodo(periodo)).toBe('2026-12-13');
    expect(finDelPeriodo({ fecha_inicio: '2026-03-04', semanas: 1 })).toBe('2026-03-10');
  });

  it('sabe si una fecha está dentro', () => {
    expect(enPeriodo('2026-08-10', periodo)).toBe(true);
    expect(enPeriodo('2026-12-13', periodo)).toBe(true);
    expect(enPeriodo('2026-08-09', periodo)).toBe(false);
    expect(enPeriodo('2026-12-14', periodo)).toBe(false);
    expect(enPeriodo('2026-09-01', null)).toBe(false);
  });

  it('numera las semanas desde 1', () => {
    expect(semanaDelPeriodo('2026-08-10', periodo)).toBe(1);
    expect(semanaDelPeriodo('2026-08-16', periodo)).toBe(1);
    expect(semanaDelPeriodo('2026-08-17', periodo)).toBe(2);
    expect(semanaDelPeriodo('2026-11-28', periodo)).toBe(16);
    expect(semanaDelPeriodo('2026-12-13', periodo)).toBe(18);
    expect(semanaDelPeriodo('2026-12-14', periodo)).toBeNull();
  });

  it('elige el período vigente: el de hoy, si no el que viene, si no el último', () => {
    const primero = { fecha_inicio: '2026-03-02', semanas: 16 };
    const segundo = { fecha_inicio: '2026-08-10', semanas: 18 };
    expect(periodoDeLaFecha([primero, segundo], '2026-09-01')).toBe(segundo);
    expect(periodoVigente([primero, segundo], '2026-09-01')).toBe(segundo);
    expect(periodoVigente([primero, segundo], '2026-07-15')).toBe(segundo); // vacaciones: el que viene
    expect(periodoVigente([primero, segundo], '2027-01-10')).toBe(segundo); // después de todos: el último
    expect(periodoVigente([], '2026-09-01')).toBeNull();
  });
});

describe('calendario: ocurrencias y total de clases', () => {
  const lunesYMiercoles = [bloque(1, '08:00', '09:30'), bloque(3, '08:00', '09:30')];

  it('cuenta cada clase de la semana', () => {
    const o = ocurrencias(lunesYMiercoles, '2026-11-23', '2026-11-29');
    expect(o.map((x) => x.fecha)).toEqual(['2026-11-23', '2026-11-25']);
  });

  it('un feriado quita la clase de ese día', () => {
    const feriados = mapaDeDiasNoLectivos([{ fecha: '2026-11-25' }]);
    expect(ocurrencias(lunesYMiercoles, '2026-11-23', '2026-11-29', feriados).map((x) => x.fecha)).toEqual(['2026-11-23']);
  });

  it('suma las reposiciones en su fecha', () => {
    const reposicion = bloque(5, '17:00', '18:30', { fecha: '2026-11-27' });
    const o = ocurrencias([...lunesYMiercoles, reposicion], '2026-11-23', '2026-11-29');
    expect(o.length).toBe(3);
    expect(o[2].bloque.fecha).toBe('2026-11-27');
  });

  it('ordena por fecha y hora', () => {
    const o = ocurrencias([bloque(1, '11:30', '13:00'), bloque(1, '08:00', '09:30')], '2026-11-23', '2026-11-23');
    expect(o.map((x) => x.bloque.hora_inicio)).toEqual(['08:00:00', '11:30:00']);
  });

  it('dos clases por semana durante 18 semanas son 36', () => {
    expect(clasesDelPeriodo(lunesYMiercoles, periodo, new Map(), 'g', 'a')).toBe(36);
  });

  it('los feriados bajan el total del semestre', () => {
    // 12 oct (lunes) y 18 sep (viernes) son feriados; solo el lunes tiene clase
    const feriados = mapaDeDiasNoLectivos([{ fecha: '2026-10-12' }, { fecha: '2026-09-18' }, { fecha: '2026-12-08' }]);
    expect(clasesDelPeriodo(lunesYMiercoles, periodo, feriados, 'g', 'a')).toBe(35);
  });

  it('las reposiciones no suman al total y los bloques de otra asignatura tampoco', () => {
    const extras = [bloque(5, '17:00', '18:30', { fecha: '2026-11-27' }), bloque(2, '08:00', '09:30', { asignatura_id: 'otra' })];
    expect(clasesDelPeriodo([...lunesYMiercoles, ...extras], periodo, new Map(), 'g', 'a')).toBe(36);
  });

  it('el período empieza y termina a mitad de semana sin contar de más', () => {
    const miercolesStart = { fecha_inicio: '2026-08-12', semanas: 1 }; // miércoles 12 a martes 18
    expect(clasesDelPeriodo(lunesYMiercoles, miercolesStart, new Map(), 'g', 'a')).toBe(2); // mié 12 y lun 17
  });
});
