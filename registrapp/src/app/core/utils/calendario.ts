import type { BloqueHorario, DiaNoLectivo, PeriodoAcademico } from '../models/models';
import { aMinutos, aplicaEnFecha, diaDeLaSemana, sumarDias } from './horario';

/**
 * Lógica pura del calendario: la cuadrícula de un mes, el semestre y sus semanas, los días sin clases y
 * cuántas veces se dicta cada clase. Las fechas son siempre 'yyyy-MM-dd' (sin zona horaria).
 */

/** Lunes de la semana de una fecha. */
export function lunesDe(fecha: string): string {
  return sumarDias(fecha, -(diaDeLaSemana(fecha) - 1));
}

export function fechaDe(anio: number, mes: number, dia: number): string {
  return `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Año y mes (1-12) de una fecha. */
export function anioMes(fecha: string): { anio: number; mes: number } {
  return { anio: Number(fecha.slice(0, 4)), mes: Number(fecha.slice(5, 7)) };
}

/** Suma meses a (año, mes), pasando de un año al otro cuando hace falta. */
export function sumarMeses(anio: number, mes: number, delta: number): { anio: number; mes: number } {
  const indice = anio * 12 + (mes - 1) + delta;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

/**
 * Las semanas que cubren un mes, de lunes a domingo, como en un calendario de pared. Incluye los días del
 * mes anterior y del siguiente que completan la primera y la última semana.
 */
export function semanasDelMes(anio: number, mes: number): string[][] {
  const primero = fechaDe(anio, mes, 1);
  const ultimo = sumarDias(fechaDe(sumarMeses(anio, mes, 1).anio, sumarMeses(anio, mes, 1).mes, 1), -1);
  const semanas: string[][] = [];
  for (let lunes = lunesDe(primero); lunes <= ultimo; lunes = sumarDias(lunes, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)));
  }
  return semanas;
}

/** "noviembre de 2026" */
export function nombreDelMes(anio: number, mes: number): string {
  return new Date(anio, mes - 1, 1).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
}

/** "sábado 28 de noviembre" */
export function fechaLarga(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "28 nov" */
export function fechaMuyCorta(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
}

// ───────────────────────── período académico ─────────────────────────

/** Último día del período: empieza en `fecha_inicio` y dura `semanas` semanas exactas. */
export function finDelPeriodo(periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'>): string {
  return sumarDias(periodo.fecha_inicio, periodo.semanas * 7 - 1);
}

export function enPeriodo(fecha: string, periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'> | null): boolean {
  return !!periodo && fecha >= periodo.fecha_inicio && fecha <= finDelPeriodo(periodo);
}

/** El período que contiene la fecha, si lo hay. */
export function periodoDeLaFecha<T extends Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'>>(periodos: T[], fecha: string): T | null {
  return periodos.find((p) => enPeriodo(fecha, p)) ?? null;
}

/**
 * El período que corresponde mostrar: el de la fecha, y si no hay (vacaciones entre dos semestres) el que
 * viene o, en su defecto, el último que hubo.
 */
export function periodoVigente<T extends Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'>>(periodos: T[], hoy: string): T | null {
  const ordenados = [...periodos].sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
  return (
    periodoDeLaFecha(ordenados, hoy) ??
    ordenados.find((p) => p.fecha_inicio > hoy) ??
    ordenados[ordenados.length - 1] ??
    null
  );
}

/** Número de semana dentro del período (1 = la primera), o null si la fecha cae fuera. */
export function semanaDelPeriodo(fecha: string, periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'> | null): number | null {
  if (!periodo || !enPeriodo(fecha, periodo)) return null;
  const dias = Math.round((Date.parse(fecha) - Date.parse(periodo.fecha_inicio)) / 86_400_000);
  return Math.floor(dias / 7) + 1;
}

// ───────────────────────── días sin clases ─────────────────────────

export function mapaDeDiasNoLectivos(dias: Pick<DiaNoLectivo, 'fecha'>[]): Map<string, (typeof dias)[number]> {
  return new Map(dias.map((d) => [d.fecha, d]));
}

export const ROTULO_TIPO_DIA: Record<DiaNoLectivo['tipo'], string> = {
  feriado: 'Feriado',
  suspension: 'Sin clases',
  receso: 'Receso'
};

// ───────────────────────── ocurrencias de las clases ─────────────────────────

export interface OcurrenciaClase<T extends BloqueHorario = BloqueHorario> {
  fecha: string;
  bloque: T;
}

/**
 * Cada vez que se dicta una clase entre dos fechas (ambas incluidas): los bloques regulares cada semana y
 * las reposiciones en su fecha. Los días sin clases (feriados, recesos) no tienen clases, ni siquiera las
 * reposiciones programadas por error ese día.
 */
export function ocurrencias<T extends BloqueHorario>(
  bloques: T[],
  desde: string,
  hasta: string,
  diasNoLectivos: ReadonlyMap<string, unknown> = new Map()
): OcurrenciaClase<T>[] {
  const resultado: OcurrenciaClase<T>[] = [];
  for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
    if (diasNoLectivos.has(fecha)) continue;
    for (const bloque of bloques) {
      if (aplicaEnFecha(bloque, fecha)) resultado.push({ fecha, bloque });
    }
  }
  return resultado.sort((a, b) => a.fecha.localeCompare(b.fecha) || aMinutos(a.bloque.hora_inicio) - aMinutos(b.bloque.hora_inicio));
}

/** Identifica "una clase": una asignatura de un curso, o el departamento completo (sin asignatura). */
export function claveDeClase(grupoId: string, asignaturaId: string | null): string {
  return `${grupoId}|${asignaturaId ?? ''}`;
}

/**
 * Cuántas clases tiene una asignatura (o departamento) en el período, sin contar los días sin clases.
 * Solo cuentan los bloques regulares: una reposición recupera una clase que no se dictó, no es una más.
 */
export function clasesDelPeriodo(
  bloques: BloqueHorario[],
  periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'>,
  diasNoLectivos: ReadonlyMap<string, unknown>,
  grupoId: string,
  asignaturaId: string | null
): number {
  const regulares = bloques.filter((b) => b.fecha === null && b.grupo_id === grupoId && b.asignatura_id === asignaturaId);
  return ocurrencias(regulares, periodo.fecha_inicio, finDelPeriodo(periodo), diasNoLectivos).length;
}
