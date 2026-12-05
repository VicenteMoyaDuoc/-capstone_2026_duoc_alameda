import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { TableModule } from 'primeng/table';
import { MessageModule } from 'primeng/message';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService } from '../../../core/services/horario.service';
import { CalendarioAcademicoService, CONTEXTO_VACIO, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import type { BloqueDetallado } from '../../../core/models/models';
import type { FilaDetalleAsistencia } from '../../../core/utils/metricas-asistencia';
import { periodoVigente } from '../../../core/utils/calendario';
import { ahoraDelHorario, momentoEnSantiago } from '../../../core/utils/horario';
import { glosaDe } from '../../../core/errores/catalogo-errores';
import {
  contarEstados,
  formatoPorcentaje,
  fraseConteo,
  resumirAlumnos,
  textoFaltasDisponibles,
  traerTodo,
  ETIQUETA_ESTADO,
  type FilaAlumnoAsistencia
} from '../../../core/utils/asistencia-presentacion';
import { actualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';

interface BloqueAsignatura {
  clave: string;
  nombre: string;
  minimo: number | null;
  totalSemestre: number | null;
  realizadas: number;
  frase: string;
  alumnos: FilaAlumnoAsistencia[];
  /** Alumnos que van bien, ocultos salvo que se pida verlos. */
  alDia: number;
}

/**
 * Alumnos bajo el mínimo de asistencia de un curso (y, si se elige, de una asignatura). A diferencia del resto de los
 * reportes no usa el rango de fechas: el mínimo se mide sobre todo el semestre vigente.
 */
@Component({
  selector: 'app-alumnos-bajo-minimo',
  standalone: true,
  imports: [TableModule, MessageModule],
  templateUrl: './alumnos-bajo-minimo.component.html',
  styleUrl: './alumnos-bajo-minimo.component.scss'
})
export class AlumnosBajoMinimoComponent {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  readonly terminologia = inject(TerminologiaService);

  /** Curso (o departamento) elegido en los filtros del reporte. */
  readonly grupoId = input<string | null>(null);
  /** Asignatura elegida; null = todas las del curso. */
  readonly asignaturaId = input<string | null>(null);

  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly verTodos = signal(false);
  readonly resultado = signal<BloqueAsignatura[]>([]);

  private bloques: BloqueDetallado[] | null = null;
  private contexto: ContextoCalendario | null = null;
  private solicitud = 0;

  readonly bloquesVisibles = computed(() =>
    this.resultado().map((b) => ({
      ...b,
      alumnos: this.verTodos() ? b.alumnos : b.alumnos.filter((a) => a.resumen.estado === 'bajo_minimo' || a.resumen.estado === 'riesgo')
    }))
  );

  /** Se vuelve a calcular cada 60 s sin recargar la página. */
  readonly auto = actualizacionAutomatica(async () => {
    const grupoId = this.grupoId();
    if (grupoId) await this.cargar(grupoId, this.asignaturaId(), true);
  }, 60_000);

  constructor() {
    effect(() => {
      const grupoId = this.grupoId();
      const asignaturaId = this.asignaturaId();
      if (grupoId) void this.cargar(grupoId, asignaturaId);
      else this.resultado.set([]);
      // escribe señales al reaccionar al curso elegido: Angular 18 exige permitirlo (si no, NG0600)
    }, { allowSignalWrites: true });
  }

  palabraMinimo(): string {
    return this.terminologia.esEducativa() ? 'Mínimo' : 'Meta';
  }

  porcentaje(fila: FilaAlumnoAsistencia): string {
    return fila.resumen.porcentaje === null ? '—' : formatoPorcentaje(fila.resumen.porcentaje);
  }

  etiqueta(fila: FilaAlumnoAsistencia): string {
    return ETIQUETA_ESTADO[fila.resumen.estado];
  }

  faltas(fila: FilaAlumnoAsistencia): string {
    return textoFaltasDisponibles(fila.resumen);
  }

  claseEstado(fila: FilaAlumnoAsistencia): string {
    return fila.resumen.estado === 'riesgo' ? 'estado-tardanza' : fila.resumen.estado === 'bajo_minimo' ? 'estado-ausente' : '';
  }

  private async cargar(grupoId: string, asignaturaId: string | null, silencioso = false): Promise<void> {
    if (silencioso && this.cargando()) return;
    const numero = ++this.solicitud;
    if (!silencioso) {
      this.cargando.set(true);
      this.error.set(null);
    }

    try {
      if (!this.bloques) this.bloques = await this.horarios.cargar().catch(() => [] as BloqueDetallado[]);
      if (!this.contexto) this.contexto = await this.calendario.cargarContexto(this.auth.currentUser()?.institucion_id ?? null).catch(() => CONTEXTO_VACIO);
      const contexto = this.contexto;
      const periodo = periodoVigente(contexto.periodos, momentoEnSantiago(ahoraDelHorario()).fecha);

      // todo el semestre (no el rango del reporte); se pagina porque PostgREST entrega 1000 filas por respuesta
      const filas = await traerTodo<FilaDetalleAsistencia>((desde, hasta) => {
        let consulta = this.supabase.from('v_asistencia_detalle').select('*').eq('grupo_id', grupoId);
        if (asignaturaId) consulta = consulta.eq('asignatura_id', asignaturaId);
        if (periodo) consulta = consulta.gte('fecha', periodo.fecha_inicio);
        return consulta.order('inicio').range(desde, hasta) as never;
      });
      if (numero !== this.solicitud) return; // llegó una consulta más nueva

      const porAsignatura = new Map<string | null, FilaDetalleAsistencia[]>();
      for (const fila of filas) {
        const clave = fila.asignatura_id ?? null;
        porAsignatura.set(clave, [...(porAsignatura.get(clave) ?? []), fila]);
      }

      const bloques: BloqueAsignatura[] = [...porAsignatura.entries()]
        .map(([clave, delAsignatura]) => {
          const nombre = delAsignatura[0].asignatura ?? delAsignatura[0].grupo;
          const alumnos = resumirAlumnos(delAsignatura, { grupoId, asignaturaId: clave, nombre }, {
            bloques: this.bloques ?? [],
            periodo,
            diasNoLectivos: contexto.diasNoLectivos,
            minimoInstitucion: contexto.minimoInstitucion,
            minimosPorAsignatura: contexto.minimosPorAsignatura
          });
          const referencia = alumnos[0]?.resumen;
          return {
            clave: clave ?? 'grupo',
            nombre,
            minimo: referencia?.minimo ?? null,
            totalSemestre: referencia?.totalSemestre ?? null,
            realizadas: referencia?.realizadas ?? 0,
            frase: fraseConteo(contarEstados(alumnos), this.terminologia.miembros().toLowerCase()),
            alumnos,
            alDia: alumnos.filter((a) => a.resumen.estado !== 'bajo_minimo' && a.resumen.estado !== 'riesgo').length
          };
        })
        .sort((a, b) => a.nombre.localeCompare(b.nombre));

      this.resultado.set(bloques);
      this.error.set(null);
    } catch (error) {
      if (numero !== this.solicitud) return;
      if (silencioso) throw error;
      this.resultado.set([]);
      this.error.set(glosaDe(error));
    } finally {
      if (numero === this.solicitud) this.cargando.set(false);
    }
  }
}
