import type { BloqueHorario } from '../models/models';
import { bloquesDeLaFecha, aMinutos, sumarDias, type EstadoHorario, type MomentoSantiago } from './horario';

/**
 * Qué clase toca ahora y cuál sigue, igual que `estadoDelHorario`, pero sabiendo que en un día sin clases
 * (feriado, receso) no se dictan las clases de la plantilla semanal; una reposición puesta ese día sí vale.
 * Así "la próxima clase" no apunta a un feriado.
 */
export function estadoConDiasNoLectivos<T extends BloqueHorario>(
  bloques: T[],
  momento: MomentoSantiago,
  noLectivos: ReadonlyMap<string, unknown>,
  margenMin = 10,
  horizonteDias = 21
): EstadoHorario<T> {
  const delDia = (fecha: string): T[] => {
    const todos = bloquesDeLaFecha(bloques, fecha);
    return noLectivos.has(fecha) ? todos.filter((b) => b.fecha !== null) : todos;
  };

  const deHoy = delDia(momento.fecha);
  const actual = deHoy.find((b) => momento.minutos >= aMinutos(b.hora_inicio) - margenMin && momento.minutos < aMinutos(b.hora_fin)) ?? null;

  for (let enDias = 0; enDias <= horizonteDias; enDias++) {
    const fecha = sumarDias(momento.fecha, enDias);
    const candidatos = delDia(fecha).filter((b) => {
      if (enDias > 0) return true;
      if (actual && b.id === actual.id) return false;
      return aMinutos(b.hora_inicio) - margenMin > momento.minutos;
    });
    if (candidatos.length > 0) return { actual, siguiente: { bloque: candidatos[0], fecha, enDias } };
  }

  return { actual, siguiente: null };
}
