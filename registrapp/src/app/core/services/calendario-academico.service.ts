import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { DiaNoLectivo, PeriodoAcademico, PlanificacionClase, TipoDiaNoLectivo, TipoPlanificacion } from '../models/models';
import { ErrorApp, aErrorApp } from '../errores/catalogo-errores';

/** Todo lo que rodea al horario: el semestre, los días sin clases, la planificación y el mínimo de asistencia. */
export interface ContextoCalendario {
  periodos: PeriodoAcademico[];
  diasNoLectivos: DiaNoLectivo[];
  planificaciones: PlanificacionClase[];
  /** Mínimo de asistencia de la institución; null si no exige uno. */
  minimoInstitucion: number | null;
  /** Mínimo propio de cada asignatura que lo tiene distinto al de la institución. */
  minimosPorAsignatura: Map<string, number | null>;
}

export interface DatosPeriodo {
  nombre: string;
  /** 'yyyy-MM-dd' */
  fecha_inicio: string;
  semanas: number;
}

export interface NuevoDiaNoLectivo {
  fecha: string;
  nombre: string;
  tipo: TipoDiaNoLectivo;
}

export interface DatosPlanificacion {
  /** Si ya existe, se actualiza; si no, se crea. */
  id?: string;
  grupo_id: string;
  asignatura_id: string | null;
  fecha: string;
  tipo: TipoPlanificacion;
  tema: string;
  detalle: string | null;
}

export const CONTEXTO_VACIO: ContextoCalendario = {
  periodos: [],
  diasNoLectivos: [],
  planificaciones: [],
  minimoInstitucion: null,
  minimosPorAsignatura: new Map()
};

/**
 * Calendario académico. La base de datos decide qué ve cada uno (RLS): el semestre y los días sin clases los
 * ven todos en su institución; la planificación, el administrador, el profesor de esa clase y su curso.
 * Si todavía no se ejecutó la migración 15, las lecturas devuelven vacío y la pantalla sigue funcionando.
 */
@Injectable({
  providedIn: 'root'
})
export class CalendarioAcademicoService {
  private readonly supabase = inject(SupabaseService).client;

  async cargarContexto(institucionId: string | null): Promise<ContextoCalendario> {
    const [periodos, dias, planes, institucion, asignaturas] = await Promise.all([
      this.supabase.from('periodos_academicos').select('*').order('fecha_inicio'),
      this.supabase.from('dias_no_lectivos').select('*').order('fecha'),
      this.supabase.from('planificaciones_clase').select('*').order('fecha'),
      institucionId ? this.supabase.from('instituciones').select('asistencia_minima').eq('id', institucionId).maybeSingle() : Promise.resolve({ data: null }),
      this.supabase.from('asignaturas').select('id, asistencia_minima').not('asistencia_minima', 'is', null)
    ]);

    const minimos = new Map<string, number | null>();
    for (const a of asignaturas.data ?? []) minimos.set(a['id'] as string, (a['asistencia_minima'] as number | null) ?? null);

    // sin la columna (migración pendiente) la institución no exige mínimo
    const minimo = (institucion.data as { asistencia_minima?: number | null } | null)?.asistencia_minima;

    return {
      periodos: (periodos.data ?? []) as PeriodoAcademico[],
      diasNoLectivos: (dias.data ?? []) as DiaNoLectivo[],
      planificaciones: (planes.data ?? []) as PlanificacionClase[],
      minimoInstitucion: minimo === undefined ? null : minimo,
      minimosPorAsignatura: minimos
    };
  }

  // ───────────────────────── semestre ─────────────────────────

  async guardarPeriodo(datos: DatosPeriodo, institucionId: string, id?: string): Promise<void> {
    const fila = { nombre: datos.nombre.trim(), fecha_inicio: datos.fecha_inicio, semanas: datos.semanas };
    const { error } = id
      ? await this.supabase.from('periodos_academicos').update(fila).eq('id', id)
      : await this.supabase.from('periodos_academicos').insert({ ...fila, institucion_id: institucionId });
    if (error) throw aErrorApp(error);
  }

  async eliminarPeriodo(id: string): Promise<void> {
    const { error } = await this.supabase.from('periodos_academicos').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  // ───────────────────────── días sin clases ─────────────────────────

  /** Agrega días sin clases; los que ya estaban cargados (misma fecha) se dejan como están. Devuelve cuántos se agregaron. */
  async agregarDiasNoLectivos(dias: NuevoDiaNoLectivo[], institucionId: string): Promise<number> {
    if (dias.length === 0) return 0;
    const { data: existentes, error: errorLectura } = await this.supabase.from('dias_no_lectivos').select('fecha').in('fecha', dias.map((d) => d.fecha));
    if (errorLectura) throw aErrorApp(errorLectura);

    const yaEstan = new Set((existentes ?? []).map((e) => e['fecha'] as string));
    const nuevos = dias.filter((d) => !yaEstan.has(d.fecha)).map((d) => ({ ...d, nombre: d.nombre.trim(), institucion_id: institucionId }));
    if (nuevos.length === 0) return 0;

    const { error } = await this.supabase.from('dias_no_lectivos').insert(nuevos);
    if (error) throw aErrorApp(error);
    return nuevos.length;
  }

  async eliminarDiaNoLectivo(id: string): Promise<void> {
    const { error } = await this.supabase.from('dias_no_lectivos').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  // ───────────────────────── asistencia mínima ─────────────────────────

  async guardarMinimoInstitucion(institucionId: string, minimo: number | null): Promise<void> {
    const { error } = await this.supabase.from('instituciones').update({ asistencia_minima: minimo }).eq('id', institucionId);
    if (error) throw aErrorApp(error);
  }

  /** `null` deja a la asignatura con el mínimo de la institución. */
  async guardarMinimoAsignatura(asignaturaId: string, minimo: number | null): Promise<void> {
    const { error } = await this.supabase.from('asignaturas').update({ asistencia_minima: minimo }).eq('id', asignaturaId);
    if (error) throw aErrorApp(error);
  }

  // ───────────────────────── planificación ─────────────────────────

  async guardarPlanificacion(datos: DatosPlanificacion, institucionId: string, usuarioId: string | null): Promise<PlanificacionClase> {
    const fila = {
      grupo_id: datos.grupo_id,
      asignatura_id: datos.asignatura_id,
      fecha: datos.fecha,
      tipo: datos.tipo,
      tema: datos.tema.trim(),
      detalle: datos.detalle?.trim() ? datos.detalle.trim() : null
    };

    const consulta = datos.id
      ? this.supabase.from('planificaciones_clase').update(fila).eq('id', datos.id)
      : this.supabase.from('planificaciones_clase').insert({ ...fila, institucion_id: institucionId, creado_por: usuarioId });
    const { data, error } = await consulta.select('*').single();
    if (error) throw aErrorApp(error);
    return data as PlanificacionClase;
  }

  async eliminarPlanificacion(id: string): Promise<void> {
    const { error } = await this.supabase.from('planificaciones_clase').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  /** Mensaje listo para mostrar a partir de cualquier error de este servicio. */
  mensajeDe(error: unknown): string {
    return (error instanceof ErrorApp ? error : aErrorApp(error)).message;
  }
}
