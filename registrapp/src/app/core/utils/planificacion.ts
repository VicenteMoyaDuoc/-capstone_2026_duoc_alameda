import type { BloqueDetallado, BloqueHorario, DiaNoLectivo, PeriodoAcademico, PlanificacionClase, TipoPlanificacion } from '../models/models';
import { claveDeClase, finDelPeriodo, mapaDeDiasNoLectivos, semanaDelPeriodo } from './calendario';
import { aMinutos, aplicaEnFecha, diaDeLaSemana, rangoHoras, sumarDias } from './horario';

/**
 * Lógica pura de la planificación del semestre: qué días tiene clase una asignatura (o departamento), qué se
 * planificó para cada uno y cómo copiar la planificación a las otras secciones de la misma asignatura.
 */

export const TIPOS_PLANIFICACION: { valor: TipoPlanificacion; etiqueta: string }[] = [
  { valor: 'clase', etiqueta: 'Clase' },
  { valor: 'evaluacion', etiqueta: 'Evaluación' },
  { valor: 'actividad', etiqueta: 'Actividad' }
];

export const TEMA_MAX = 160;
export const DETALLE_MAX = 1000;

/** Lo que se escribe en una fila: el tema vacío significa "sin planificar". */
export interface ValoresPlan {
  tipo: TipoPlanificacion;
  tema: string;
  detalle: string;
}

export interface FilaPlanificacion {
  fecha: string;
  /** Semana dentro del período (1 = la primera). */
  semana: number | null;
  /** Día ISO: 1 = lunes … 7 = domingo. */
  dia: number;
  /** Horas de la(s) clase(s) de ese día, 'HH:MM – HH:MM'. Vacío si hay una planificación sin clase en el horario. */
  horas: string[];
  reposicion: boolean;
  /** Si el día no tiene clases (feriado, receso…): la fila no se edita, solo explica por qué falta la clase. */
  noLectivo: DiaNoLectivo | null;
  /** Hay una planificación en un día que ya no tiene clase en el horario (se cambió el horario después). */
  sinHorario: boolean;
  plan: PlanificacionClase | null;
}

/** ¿Se puede planificar esta fila? */
export function esEditable(fila: Pick<FilaPlanificacion, 'noLectivo'>): boolean {
  return !fila.noLectivo;
}

/**
 * Una fila por cada día del período en que la clase se dicta (bloques regulares y reposiciones), más los días
 * sin clases en que se dictaría, para que se vea por qué falta, y las planificaciones que quedaron en un día
 * sin clase. Los bloques y planes que no son de esa clase se ignoran.
 */
export function filasDePlanificacion(
  bloques: BloqueHorario[],
  periodo: Pick<PeriodoAcademico, 'fecha_inicio' | 'semanas'>,
  diasNoLectivos: DiaNoLectivo[],
  planes: PlanificacionClase[],
  grupoId: string,
  asignaturaId: string | null
): FilaPlanificacion[] {
  const propios = bloques.filter((b) => b.grupo_id === grupoId && b.asignatura_id === asignaturaId);
  const noLectivos = mapaDeDiasNoLectivos(diasNoLectivos) as Map<string, DiaNoLectivo>;
  const planPorFecha = new Map(
    planes.filter((p) => p.grupo_id === grupoId && (p.asignatura_id ?? null) === asignaturaId).map((p) => [p.fecha, p])
  );

  const filas: FilaPlanificacion[] = [];
  const fin = finDelPeriodo(periodo);

  for (let fecha = periodo.fecha_inicio; fecha <= fin; fecha = sumarDias(fecha, 1)) {
    const aplican = propios.filter((b) => aplicaEnFecha(b, fecha)).sort((a, b) => aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio));
    const plan = planPorFecha.get(fecha) ?? null;
    const base = { fecha, semana: semanaDelPeriodo(fecha, periodo), dia: diaDeLaSemana(fecha) };

    if (aplican.length === 0) {
      if (plan) filas.push({ ...base, horas: [], reposicion: false, noLectivo: null, sinHorario: true, plan });
      continue;
    }

    const noLectivo = noLectivos.get(fecha) ?? null;
    if (noLectivo) {
      // un feriado quita las clases regulares; una reposición programada ese día no cuenta como clase
      if (aplican.some((b) => b.fecha === null)) {
        filas.push({ ...base, horas: aplican.map(rangoHoras), reposicion: false, noLectivo, sinHorario: false, plan: null });
      }
      continue;
    }

    filas.push({
      ...base,
      horas: aplican.map(rangoHoras),
      reposicion: aplican.every((b) => b.fecha !== null),
      noLectivo: null,
      sinHorario: false,
      plan
    });
  }

  return filas;
}

/** Cuántas clases (filas editables con clase en el horario) hay y cuántas tienen tema, contando los borradores si se pasan. */
export function contarPlanificadas(
  filas: FilaPlanificacion[],
  temaDe: (fila: FilaPlanificacion) => string = (f) => f.plan?.tema ?? ''
): { planificadas: number; total: number } {
  const clases = filas.filter((f) => esEditable(f) && !f.sinHorario);
  return { total: clases.length, planificadas: clases.filter((f) => temaDe(f).trim() !== '').length };
}

// ───────────────────────── clases elegibles ─────────────────────────

export interface OpcionPlanificacion {
  clave: string;
  grupoId: string;
  asignaturaId: string | null;
  /** Asignatura (o departamento, si no hay asignatura). */
  nombre: string;
  grupo: string;
  etiqueta: string;
}

/** Las clases distintas (curso — asignatura, o departamento) que aparecen en los bloques visibles. */
export function opcionesDePlanificacion(bloques: Pick<BloqueDetallado, 'grupo_id' | 'asignatura_id' | 'grupo' | 'asignatura'>[]): OpcionPlanificacion[] {
  const mapa = new Map<string, OpcionPlanificacion>();
  for (const b of bloques) {
    const clave = claveDeClase(b.grupo_id, b.asignatura_id);
    if (mapa.has(clave)) continue;
    mapa.set(clave, {
      clave,
      grupoId: b.grupo_id,
      asignaturaId: b.asignatura_id,
      nombre: b.asignatura ?? b.grupo,
      grupo: b.grupo,
      etiqueta: b.asignatura ? `${b.grupo} — ${b.asignatura}` : b.grupo
    });
  }
  return [...mapa.values()].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
}

/** Las otras secciones de la misma asignatura (mismo nombre, otro curso). Los departamentos no tienen hermanas. */
export function seccionesHermanas(opciones: OpcionPlanificacion[], actual: OpcionPlanificacion): OpcionPlanificacion[] {
  if (!actual.asignaturaId) return [];
  const nombre = actual.nombre.trim().toLowerCase();
  return opciones.filter((o) => o.asignaturaId && o.clave !== actual.clave && o.nombre.trim().toLowerCase() === nombre);
}

// ───────────────────────── copiar a otras secciones ─────────────────────────

export interface FilaCopiable {
  fecha: string;
  editable: boolean;
  /** Lo planificado (o escrito y sin guardar); null o con tema vacío si no hay nada. */
  valores: ValoresPlan | null;
}

export interface CopiaPlan {
  fecha: string;
  valores: ValoresPlan;
}

const tieneTema = (v: ValoresPlan | null): v is ValoresPlan => !!v && v.tema.trim() !== '';

/**
 * Copia clase por clase: la n-ésima clase del origen va a la n-ésima clase del destino (las fechas son distintas
 * en cada sección, pero el avance del programa es el mismo). Solo se escribe donde el destino está vacío, y los
 * días sin clases no cuentan como clase.
 */
export function copiasEntreSecciones(origen: FilaCopiable[], destino: FilaCopiable[]): CopiaPlan[] {
  const clasesOrigen = origen.filter((f) => f.editable);
  const clasesDestino = destino.filter((f) => f.editable);
  const copias: CopiaPlan[] = [];

  clasesDestino.forEach((fila, i) => {
    const fuente = clasesOrigen[i]?.valores ?? null;
    if (tieneTema(fuente) && !tieneTema(fila.valores)) {
      copias.push({ fecha: fila.fecha, valores: { tipo: fuente.tipo, tema: fuente.tema.trim(), detalle: fuente.detalle } });
    }
  });
  return copias;
}

/** ¿Cambió lo escrito respecto de lo guardado? (se ignoran los espacios de los bordes) */
export function hayCambio(plan: Pick<PlanificacionClase, 'tipo' | 'tema' | 'detalle'> | null, valores: ValoresPlan): boolean {
  // sin nada guardado y sin tema no hay nada que guardar, aunque se haya tocado el tipo
  if (!plan && valores.tema.trim() === '') return false;
  const base = plan ?? { tipo: 'clase' as TipoPlanificacion, tema: '', detalle: '' };
  return base.tipo !== valores.tipo || base.tema.trim() !== valores.tema.trim() || (base.detalle ?? '').trim() !== valores.detalle.trim();
}

export function valoresDe(plan: Pick<PlanificacionClase, 'tipo' | 'tema' | 'detalle'> | null): ValoresPlan {
  return { tipo: plan?.tipo ?? 'clase', tema: plan?.tema ?? '', detalle: plan?.detalle ?? '' };
}
