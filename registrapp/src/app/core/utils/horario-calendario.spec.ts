import type { BloqueHorario } from '../models/models';
import { estadoConDiasNoLectivos } from './horario-calendario';
import { estadoDelHorario, momentoEnSantiago } from './horario';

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

// viernes 27 nov 2026, 11:40
const momento = momentoEnSantiago(new Date('2026-11-27T11:40:00-03:00'));

describe('estadoConDiasNoLectivos', () => {
  const lunes = bloque(1, '08:00', '09:30');
  const viernes = bloque(5, '11:30', '13:00');

  it('sin días sin clases se comporta como estadoDelHorario', () => {
    const a = estadoConDiasNoLectivos([lunes, viernes], momento, new Map());
    const b = estadoDelHorario([lunes, viernes], momento);
    expect(a.actual?.id).toBe(b.actual?.id);
    expect(a.siguiente?.fecha).toBe(b.siguiente?.fecha);
  });

  it('en un feriado no hay clase actual', () => {
    const e = estadoConDiasNoLectivos([viernes], momento, new Map([['2026-11-27', {}]]));
    expect(e.actual).toBeNull();
  });

  it('la próxima clase salta los feriados', () => {
    // el lunes 30 es feriado: la próxima clase de lunes pasa al 7 de diciembre
    const e = estadoConDiasNoLectivos([lunes], momento, new Map([['2026-11-30', {}]]));
    expect(e.siguiente?.fecha).toBe('2026-12-07');
  });

  it('una reposición en un día sin clases sí se dicta', () => {
    const reposicion = bloque(1, '17:00', '18:30', { fecha: '2026-11-30' });
    const e = estadoConDiasNoLectivos([lunes, reposicion], momento, new Map([['2026-11-30', {}]]));
    expect(e.siguiente?.bloque.id).toBe(reposicion.id);
  });
});
