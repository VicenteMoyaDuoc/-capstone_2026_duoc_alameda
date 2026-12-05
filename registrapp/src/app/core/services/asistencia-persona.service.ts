import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { HorarioService } from './horario.service';
import { CalendarioAcademicoService, CONTEXTO_VACIO } from './calendario-academico.service';
import type { BloqueDetallado } from '../models/models';
import type { FilaDetalleAsistencia } from '../utils/metricas-asistencia';
import { resumenGeneral, resumirAsistencia, type ResumenAsistenciaClase, type ResumenGeneral } from '../utils/asistencia-asignatura';
import { periodoVigente } from '../utils/calendario';
import { ahoraDelHorario, momentoEnSantiago } from '../utils/horario';
import { traerTodo } from '../utils/asistencia-presentacion';

export interface AsistenciaDePersona {
  filas: FilaDetalleAsistencia[];
  /** Una entrada por asignatura (o departamento), con el mínimo y las faltas que quedan. */
  resumenes: ResumenAsistenciaClase[];
  general: ResumenGeneral;
  bloques: BloqueDetallado[];
}

/**
 * La asistencia de un alumno o empleado: sus registros (RLS limita la vista a las propias filas), su horario y el
 * calendario académico. Cada parte se carga por separado: si el horario o el semestre no están disponibles, la
 * persona sigue viendo su porcentaje, solo sin el cálculo de cuántas faltas le quedan.
 */
@Injectable({
  providedIn: 'root'
})
export class AsistenciaPersonaService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);

  /** `estricto`: si no se pueden leer los registros, falla en vez de devolver una lista vacía (al actualizar de fondo). */
  async cargar(usuario: { id: string; institucion_id: string | null }, { estricto = false } = {}): Promise<AsistenciaDePersona> {
    const [filas, bloques, contexto] = await Promise.all([
      traerTodo<FilaDetalleAsistencia>((desde, hasta) =>
        this.supabase.from('v_asistencia_detalle').select('*').eq('usuario_id', usuario.id).order('inicio').range(desde, hasta) as never
      ).catch((error) => {
        if (estricto) throw error;
        return [] as FilaDetalleAsistencia[];
      }),
      this.horarios.cargar().catch(() => [] as BloqueDetallado[]),
      this.calendario.cargarContexto(usuario.institucion_id).catch(() => CONTEXTO_VACIO)
    ]);

    const hoy = momentoEnSantiago(ahoraDelHorario()).fecha;
    const resumenes = resumirAsistencia(filas, bloques, {
      periodo: periodoVigente(contexto.periodos, hoy),
      diasNoLectivos: contexto.diasNoLectivos,
      minimoInstitucion: contexto.minimoInstitucion,
      minimosPorAsignatura: contexto.minimosPorAsignatura
    });

    return { filas, resumenes, general: resumenGeneral(resumenes), bloques };
  }
}
