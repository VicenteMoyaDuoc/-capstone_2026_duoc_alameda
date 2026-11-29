import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { BloqueDetallado, BloqueHorario } from '../models/models';
import { ErrorApp, aErrorApp } from '../errores/catalogo-errores';
import { ordenarBloques } from '../utils/horario';
import type { ClaseParaCargar } from '../utils/carga-horarios';

export interface NuevoBloque {
  grupo_id: string;
  asignatura_id: string | null;
  dia_semana: number;
  /** 'HH:MM' */
  hora_inicio: string;
  hora_fin: string;
  sala: string | null;
  /** 'yyyy-MM-dd' para una reposición; null para un bloque que se repite cada semana */
  fecha: string | null;
}

/**
 * Una clase que el responsable puede dictar: una asignatura de un curso (instituciones educativas) o el
 * departamento completo (empresas). Es lo que se elige al tomar asistencia y al programar una reposición.
 */
export interface OpcionClase {
  id: string;
  etiqueta: string;
  grupoId: string;
  asignaturaId: string | null;
  /** Nombre del curso (o del departamento). */
  grupo: string;
  /** Nombre de la asignatura; en un departamento o un curso completo, el del curso. */
  nombre: string;
}

/** La misma lista vista por el selector de dos pasos (curso y asignatura). */
export function aOpcionesSelector(opciones: OpcionClase[]): { clave: string; grupoId: string; grupo: string; asignaturaId: string | null; nombre: string }[] {
  return opciones.map((o) => ({ clave: o.id, grupoId: o.grupoId, grupo: o.grupo, asignaturaId: o.asignaturaId, nombre: o.nombre }));
}

export interface ResultadoCargaMasiva {
  clases: number;
  /** Clases semanales del horario anterior que se borraron (solo al reemplazar). */
  borradas: number;
  asignaturasCreadas: number;
  profesoresCambiados: number;
}

/** Una sesión de asistencia que está abierta ahora mismo en el curso del miembro. */
export interface SesionAbierta {
  grupo_id: string;
  asignatura_id: string | null;
  asignatura: string | null;
}

/**
 * Horario compartido. La base de datos decide qué ve cada uno (RLS): el administrador todo, el responsable
 * sus clases y el miembro las de su curso. Los nombres se resuelven en el cliente con consultas simples.
 */
@Injectable({
  providedIn: 'root'
})
export class HorarioService {
  private readonly supabase = inject(SupabaseService).client;

  async cargar(): Promise<BloqueDetallado[]> {
    const { data: bloquesData, error } = await this.supabase.from('bloques_horario').select('*');
    if (error) throw aErrorApp(error);

    const bloques = (bloquesData ?? []) as BloqueHorario[];
    if (bloques.length === 0) return [];

    const grupoIds = [...new Set(bloques.map((b) => b.grupo_id))];
    const [grupos, asignaturas] = await Promise.all([
      this.supabase.from('grupos').select('id, nombre, responsable_id, activo').in('id', grupoIds),
      this.supabase.from('asignaturas').select('id, nombre, responsable_id, activo').in('grupo_id', grupoIds)
    ]);

    const grupoPorId = new Map((grupos.data ?? []).map((g) => [g['id'] as string, g]));
    const asignaturaPorId = new Map((asignaturas.data ?? []).map((a) => [a['id'] as string, a]));

    // Los nombres de los responsables solo los ve quien tiene permiso (administrador, o uno mismo);
    // para un miembro quedan en null y la pantalla simplemente no los muestra.
    const responsableIds = [
      ...new Set(
        bloques
          .map((b) => this.responsableDe(b, grupoPorId, asignaturaPorId))
          .filter((id): id is string => !!id)
      )
    ];
    const nombres = new Map<string, string>();
    if (responsableIds.length > 0) {
      const { data } = await this.supabase.from('usuarios').select('id, nombre_completo').in('id', responsableIds);
      for (const u of data ?? []) nombres.set(u['id'] as string, u['nombre_completo'] as string);
    }

    // un curso o una asignatura archivados ya no tienen clases en el horario
    const vigentes = bloques.filter(
      (b) => grupoPorId.get(b.grupo_id)?.['activo'] !== false && (!b.asignatura_id || asignaturaPorId.get(b.asignatura_id)?.['activo'] !== false)
    );

    return ordenarBloques(
      vigentes.map((b) => {
        const responsableId = this.responsableDe(b, grupoPorId, asignaturaPorId);
        return {
          ...b,
          grupo: (grupoPorId.get(b.grupo_id)?.['nombre'] as string | undefined) ?? '',
          asignatura: b.asignatura_id ? ((asignaturaPorId.get(b.asignatura_id)?.['nombre'] as string | undefined) ?? null) : null,
          responsable_id: responsableId,
          responsable: responsableId ? (nombres.get(responsableId) ?? null) : null
        };
      })
    );
  }

  /** La sesión de asistencia abierta ahora en el curso del miembro (RLS: solo ve las de su curso), o null. */
  async sesionAbierta(): Promise<SesionAbierta | null> {
    const { data } = await this.supabase
      .from('sesiones_asistencia')
      .select('grupo_id, asignatura_id')
      .is('cerrada_en', null)
      .gt('expira_en', new Date().toISOString())
      .order('inicio', { ascending: false })
      .limit(1);

    const sesion = data?.[0];
    if (!sesion) return null;

    let asignatura: string | null = null;
    if (sesion['asignatura_id']) {
      const { data: fila } = await this.supabase.from('asignaturas').select('nombre').eq('id', sesion['asignatura_id']).maybeSingle();
      asignatura = (fila?.['nombre'] as string | undefined) ?? null;
    }
    return { grupo_id: sesion['grupo_id'] as string, asignatura_id: (sesion['asignatura_id'] as string | null) ?? null, asignatura };
  }

  /** Las clases (o departamentos) que dicta este responsable, ordenadas por nombre. */
  async opcionesDeClase(responsableId: string): Promise<OpcionClase[]> {
    const [grupos, asignaturas] = await Promise.all([
      this.supabase.from('grupos').select('id, nombre').eq('responsable_id', responsableId).eq('activo', true).order('nombre'),
      this.supabase
        .from('asignaturas')
        .select('id, nombre, grupo_id, grupo:grupos(nombre)')
        .eq('responsable_id', responsableId)
        .eq('activo', true)
        .order('nombre')
    ]);

    const opciones: OpcionClase[] = [];

    for (const grupo of grupos.data ?? []) {
      opciones.push({
        id: grupo['id'] as string,
        etiqueta: grupo['nombre'] as string,
        grupoId: grupo['id'] as string,
        asignaturaId: null,
        grupo: grupo['nombre'] as string,
        nombre: grupo['nombre'] as string
      });
    }

    for (const asignatura of asignaturas.data ?? []) {
      const nombreGrupo = (asignatura['grupo'] as unknown as { nombre: string } | null)?.nombre ?? '';
      opciones.push({
        id: `${asignatura['grupo_id']}:${asignatura['id']}`,
        etiqueta: `${nombreGrupo} — ${asignatura['nombre']}`,
        grupoId: asignatura['grupo_id'] as string,
        asignaturaId: asignatura['id'] as string,
        grupo: nombreGrupo,
        nombre: asignatura['nombre'] as string
      });
    }

    return opciones.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  }

  async crear(bloque: NuevoBloque, institucionId: string): Promise<void> {
    const { error } = await this.supabase.from('bloques_horario').insert({ ...bloque, institucion_id: institucionId });
    if (error) throw aErrorApp(error);
  }

  async actualizar(id: string, bloque: NuevoBloque): Promise<void> {
    const { error } = await this.supabase.from('bloques_horario').update(bloque).eq('id', id);
    if (error) throw aErrorApp(error);
  }

  async eliminar(id: string): Promise<void> {
    const { error } = await this.supabase.from('bloques_horario').delete().eq('id', id);
    if (error) throw aErrorApp(error);
  }

  /**
   * Carga masiva del horario semanal (solo el administrador). Todo o nada: si una clase falla no se guarda ninguna,
   * y con `reemplazar` tampoco se borra el horario anterior.
   */
  async cargarMasivo(clases: ClaseParaCargar[], reemplazar: boolean): Promise<ResultadoCargaMasiva> {
    const { data, error } = await this.supabase.rpc('cargar_horario_masivo', { p_bloques: clases, p_reemplazar: reemplazar });
    if (error) throw aErrorApp(error);
    const r = (data ?? {}) as Partial<Record<'clases' | 'borradas' | 'asignaturas_creadas' | 'profesores_cambiados', number>>;
    return { clases: r.clases ?? 0, borradas: r.borradas ?? 0, asignaturasCreadas: r.asignaturas_creadas ?? 0, profesoresCambiados: r.profesores_cambiados ?? 0 };
  }

  /** Mensaje listo para mostrar a partir de cualquier error de este servicio. */
  mensajeDe(error: unknown): string {
    return (error instanceof ErrorApp ? error : aErrorApp(error)).message;
  }

  private responsableDe(
    bloque: BloqueHorario,
    grupos: Map<string, Record<string, unknown>>,
    asignaturas: Map<string, Record<string, unknown>>
  ): string | null {
    const fuente = bloque.asignatura_id ? asignaturas.get(bloque.asignatura_id) : grupos.get(bloque.grupo_id);
    return (fuente?.['responsable_id'] as string | null | undefined) ?? null;
  }
}
