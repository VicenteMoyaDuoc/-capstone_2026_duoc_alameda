import type { BloqueHorario, DiaNoLectivo, PeriodoAcademico } from '../models/models';
import { claveDeClase, clasesDelPeriodo, enPeriodo, finDelPeriodo, mapaDeDiasNoLectivos } from './calendario';
import type { FilaDetalleAsistencia } from './metricas-asistencia';

/**
 * Porcentaje de asistencia por asignatura y cuántas faltas le quedan a cada alumno para no bajar del
 * mínimo que exige la institución (p. ej. 70 %).
 *
 *   · Clases realizadas = sesiones de asistencia ya terminadas (lo que pasó de verdad).
 *   · Total del semestre = las veces que el horario dicta la clase entre el inicio y el fin del período,
 *     sin contar feriados ni días sin clases. Así un feriado no cambia el total ni cuenta como falta.
 *   · Faltas permitidas = las que caben en el total sin bajar del mínimo: piso(total × (100 − mínimo) / 100).
 *
 * Tardanza cuenta como asistencia, igual que en los reportes.
 */

export type EstadoAsistenciaClase =
  /** todavía no hay clases realizadas */
  | 'sin_datos'
  /** la institución no exige un mínimo */
  | 'sin_minimo'
  | 'bien'
  /** quedan pocas faltas disponibles */
  | 'riesgo'
  /** ya no alcanza el mínimo ni asistiendo a todo lo que queda */
  | 'bajo_minimo';

export interface ContextoAsistencia {
  bloques: BloqueHorario[];
  periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'> | null;
  diasNoLectivos: Pick<DiaNoLectivo, 'fecha'>[];
  /** Mínimo de la institución; null si no exige uno. */
  minimoInstitucion: number | null;
  /** Mínimo propio de cada asignatura (por id); si falta o es null, rige el de la institución. */
  minimosPorAsignatura?: ReadonlyMap<string, number | null>;
}

export interface ResumenAsistenciaClase {
  clave: string;
  grupoId: string;
  asignaturaId: string | null;
  nombre: string;
  realizadas: number;
  asistidas: number;
  tardanzas: number;
  ausencias: number;
  /** null mientras no haya clases realizadas */
  porcentaje: number | null;
  minimo: number | null;
  /** Clases del semestre según el horario (sin feriados); null si no hay período o horario que lo calcule. */
  totalSemestre: number | null;
  /** Clases que todavía faltan por hacer. */
  restantes: number | null;
  /** Faltas que caben en el semestre sin bajar del mínimo. */
  ausenciasPermitidas: number | null;
  /** Faltas que todavía puede tener: permitidas − ausencias (negativo si ya se pasó). */
  ausenciasDisponibles: number | null;
  /** El mejor porcentaje final posible si asiste a todas las clases que quedan. */
  maximoAlcanzable: number | null;
  estado: EstadoAsistenciaClase;
}

function redondear1(valor: number): number {
  return Math.round(valor * 10) / 10;
}

/** Faltas que caben en `total` clases sin bajar del mínimo. Aritmética entera: sin errores de redondeo. */
export function ausenciasPermitidas(total: number, minimo: number): number {
  return Math.floor((total * (100 - minimo)) / 100);
}

export interface UnidadDeClase {
  grupoId: string;
  asignaturaId: string | null;
  nombre: string;
}

/**
 * El resumen de una asignatura (o departamento) a partir de las filas de asistencia que le corresponden.
 * Las filas deben ser las de UNA persona; para varios alumnos se llama una vez por cada uno.
 */
export function resumirUnidad(unidad: UnidadDeClase, filas: Pick<FilaDetalleAsistencia, 'estado' | 'fecha' | 'sesion_id'>[], ctx: ContextoAsistencia): ResumenAsistenciaClase {
  const periodo = ctx.periodo;
  const dentro = periodo ? filas.filter((f) => enPeriodo(f.fecha, periodo)) : filas;

  const realizadas = new Set(dentro.map((f) => f.sesion_id)).size;
  const asistidas = dentro.filter((f) => f.estado !== 'ausente').length;
  const tardanzas = dentro.filter((f) => f.estado === 'tardanza').length;
  const ausencias = dentro.filter((f) => f.estado === 'ausente').length;
  const porcentaje = realizadas === 0 ? null : redondear1((100 * asistidas) / (asistidas + ausencias));

  const minimoPropio = unidad.asignaturaId ? ctx.minimosPorAsignatura?.get(unidad.asignaturaId) : undefined;
  const minimo = minimoPropio ?? ctx.minimoInstitucion;

  let totalSemestre: number | null = null;
  if (periodo) {
    const programadas = clasesDelPeriodo(ctx.bloques, periodo, mapaDeDiasNoLectivos(ctx.diasNoLectivos), unidad.grupoId, unidad.asignaturaId);
    // sin horario no se puede saber cuántas clases habrá; y si se hicieron más que las programadas, manda lo real
    totalSemestre = programadas > 0 || realizadas > 0 ? Math.max(programadas, realizadas) : null;
  }

  const permitidas = totalSemestre !== null && minimo !== null ? ausenciasPermitidas(totalSemestre, minimo) : null;
  const disponibles = permitidas !== null ? permitidas - ausencias : null;
  const maximoAlcanzable = totalSemestre ? redondear1((100 * (totalSemestre - ausencias)) / totalSemestre) : null;

  let estado: EstadoAsistenciaClase;
  if (minimo === null) estado = realizadas === 0 ? 'sin_datos' : 'sin_minimo';
  else if (disponibles !== null) {
    if (disponibles < 0) estado = 'bajo_minimo';
    else if (realizadas === 0) estado = 'sin_datos';
    else if (disponibles <= Math.ceil((permitidas ?? 0) / 4)) estado = 'riesgo';
    else estado = 'bien';
  } else if (porcentaje === null) estado = 'sin_datos';
  else estado = porcentaje < minimo ? 'riesgo' : 'bien';

  return {
    clave: claveDeClase(unidad.grupoId, unidad.asignaturaId),
    grupoId: unidad.grupoId,
    asignaturaId: unidad.asignaturaId,
    nombre: unidad.nombre,
    realizadas,
    asistidas,
    tardanzas,
    ausencias,
    porcentaje,
    minimo,
    totalSemestre,
    restantes: totalSemestre !== null ? Math.max(totalSemestre - realizadas, 0) : null,
    ausenciasPermitidas: permitidas,
    ausenciasDisponibles: disponibles,
    maximoAlcanzable,
    estado
  };
}

/** Todas las asignaturas de una persona (las del horario y las que ya tienen clases realizadas). */
export function resumirAsistencia(
  filas: Pick<FilaDetalleAsistencia, 'estado' | 'fecha' | 'sesion_id' | 'grupo_id' | 'grupo' | 'asignatura_id' | 'asignatura'>[],
  bloques: (BloqueHorario & { grupo?: string; asignatura?: string | null })[],
  ctx: Omit<ContextoAsistencia, 'bloques'>
): ResumenAsistenciaClase[] {
  const unidades = new Map<string, UnidadDeClase>();
  for (const b of bloques) {
    unidades.set(claveDeClase(b.grupo_id, b.asignatura_id), { grupoId: b.grupo_id, asignaturaId: b.asignatura_id, nombre: b.asignatura ?? b.grupo ?? '' });
  }
  for (const f of filas) {
    const clave = claveDeClase(f.grupo_id, f.asignatura_id ?? null);
    if (!unidades.has(clave)) unidades.set(clave, { grupoId: f.grupo_id, asignaturaId: f.asignatura_id ?? null, nombre: f.asignatura ?? f.grupo });
  }

  const contexto: ContextoAsistencia = { ...ctx, bloques };
  return [...unidades.values()]
    .map((u) => resumirUnidad(u, filas.filter((f) => claveDeClase(f.grupo_id, f.asignatura_id ?? null) === claveDeClase(u.grupoId, u.asignaturaId)), contexto))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export interface ResumenGeneral {
  realizadas: number;
  asistidas: number;
  ausencias: number;
  porcentaje: number | null;
  /** asignaturas bajo el mínimo o en riesgo */
  enRiesgo: number;
  bajoMinimo: number;
}

/** El total de todas las asignaturas juntas. */
export function resumenGeneral(resumenes: ResumenAsistenciaClase[]): ResumenGeneral {
  const asistidas = resumenes.reduce((s, r) => s + r.asistidas, 0);
  const ausencias = resumenes.reduce((s, r) => s + r.ausencias, 0);
  return {
    realizadas: resumenes.reduce((s, r) => s + r.realizadas, 0),
    asistidas,
    ausencias,
    porcentaje: asistidas + ausencias === 0 ? null : redondear1((100 * asistidas) / (asistidas + ausencias)),
    enRiesgo: resumenes.filter((r) => r.estado === 'riesgo').length,
    bajoMinimo: resumenes.filter((r) => r.estado === 'bajo_minimo').length
  };
}

/** Fin del período en texto corto, para mensajes ("hasta el 13 dic"). */
export function finDelSemestre(periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'> | null): string | null {
  return periodo ? finDelPeriodo(periodo) : null;
}

/** Orden de gravedad: lo peor primero. */
export const PESO_ESTADO: Record<EstadoAsistenciaClase, number> = {
  bajo_minimo: 0,
  riesgo: 1,
  bien: 2,
  sin_minimo: 3,
  sin_datos: 4
};
