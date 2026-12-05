import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageModule } from 'primeng/message';
import { MarcoMovilComponent } from '../../../shared/components/marco-movil/marco-movil.component';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { SelectorClaseComponent } from '../../../shared/components/selector-clase/selector-clase.component';
import { HorarioService, aOpcionesSelector, type OpcionClase } from '../../../core/services/horario.service';
import { CalendarioAcademicoService, CONTEXTO_VACIO, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import type { BloqueDetallado } from '../../../core/models/models';
import type { FilaDetalleAsistencia } from '../../../core/utils/metricas-asistencia';
import { periodoVigente } from '../../../core/utils/calendario';
import { ahoraDelHorario, momentoEnSantiago } from '../../../core/utils/horario';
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
import { pestanasResponsable } from '../pestanas';
import { actualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';
import { EstadoActualizacionComponent } from '../../../shared/components/estado-actualizacion/estado-actualizacion.component';

type Filtro = 'todos' | 'atencion' | 'bajo';

/**
 * Asistencia de los cursos del profesor (o jefe de área): para la clase que elija, cada alumno con su porcentaje,
 * cuántas faltas le quedan y si ya quedó bajo el mínimo. Los que necesitan atención van primero.
 */
@Component({
  selector: 'app-asistencia-responsable',
  standalone: true,
  imports: [EstadoActualizacionComponent, FormsModule, MessageModule, MarcoMovilComponent, SelectorClaseComponent],
  templateUrl: './asistencia.component.html',
  styleUrl: './asistencia.component.scss'
})
export class AsistenciaResponsableComponent {
  private readonly auth = inject(AuthService);
  private readonly supabase = inject(SupabaseService).client;
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  readonly terminologia = inject(TerminologiaService);

  readonly pestanas = computed(() => pestanasResponsable());

  readonly cargando = signal(true);
  readonly cargandoAlumnos = signal(false);
  readonly error = signal<string | null>(null);
  readonly opciones = signal<OpcionClase[]>([]);
  readonly opcionId = signal<string | null>(null);
  readonly alumnos = signal<FilaAlumnoAsistencia[]>([]);
  readonly filtro = signal<Filtro>('todos');

  private bloques: BloqueDetallado[] = [];
  private contexto: ContextoCalendario = CONTEXTO_VACIO;

  readonly opcionesSelector = computed(() => aOpcionesSelector(this.opciones()));
  readonly opcionActual = computed(() => this.opciones().find((o) => o.id === this.opcionId()) ?? null);
  readonly conteo = computed(() => contarEstados(this.alumnos()));
  readonly frase = computed(() => fraseConteo(this.conteo(), this.terminologia.miembros().toLowerCase()));
  readonly hayAlerta = computed(() => this.conteo().bajoMinimo > 0);

  /** Datos de la clase elegida (mínimo y total de clases del semestre), tomados del primer alumno. */
  readonly referencia = computed(() => this.alumnos()[0]?.resumen ?? null);

  readonly filtros = computed<{ id: Filtro; nombre: string }[]>(() => [
    { id: 'todos', nombre: 'Todos' },
    { id: 'atencion', nombre: 'Requieren atención' },
    { id: 'bajo', nombre: 'Bajo el mínimo' }
  ]);

  readonly visibles = computed(() => {
    const filtro = this.filtro();
    return this.alumnos().filter(
      (a) =>
        filtro === 'todos' ||
        a.resumen.estado === 'bajo_minimo' ||
        (filtro === 'atencion' && a.resumen.estado === 'riesgo')
    );
  });

  /** Actualiza los porcentajes de la clase elegida cada 60 s sin recargar la página. */
  readonly auto = actualizacionAutomatica(() => this.cargarAlumnos(true), 60_000);

  constructor() {
    this.cargar();
  }

  get primerNombre(): string {
    return this.auth.currentUser()?.nombre_completo.split(' ')[0] ?? '';
  }

  palabraMinimo(): string {
    return this.terminologia.esEducativa() ? 'Mínimo' : 'Meta';
  }

  etiqueta(fila: FilaAlumnoAsistencia): string {
    return ETIQUETA_ESTADO[fila.resumen.estado];
  }

  faltas(fila: FilaAlumnoAsistencia): string {
    return textoFaltasDisponibles(fila.resumen);
  }

  porcentaje(fila: FilaAlumnoAsistencia): string {
    return fila.resumen.porcentaje === null ? '—' : formatoPorcentaje(fila.resumen.porcentaje);
  }

  async elegirOpcion(id: string | null): Promise<void> {
    this.opcionId.set(id);
    await this.cargarAlumnos();
  }

  private async cargar(): Promise<void> {
    const usuario = this.auth.currentUser();
    if (!usuario) {
      this.cargando.set(false);
      return;
    }

    try {
      const todas = await this.horarios.opcionesDeClase(usuario.id);
      // una asignatura (colegio) o el departamento (empresa); un curso entero no es una clase con porcentaje propio
      const opciones = todas.filter((o) => !this.terminologia.esEducativa() || o.asignaturaId !== null);
      this.opciones.set(opciones);

      [this.bloques, this.contexto] = await Promise.all([
        this.horarios.cargar().catch(() => [] as BloqueDetallado[]),
        this.calendario.cargarContexto(usuario.institucion_id).catch(() => CONTEXTO_VACIO)
      ]);

      if (opciones.length > 0) {
        this.opcionId.set(opciones[0].id);
        await this.cargarAlumnos();
      }
    } catch {
      this.error.set('No pudimos cargar la asistencia de tus cursos. Intenta de nuevo en un momento.');
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarAlumnos(silencioso = false): Promise<void> {
    const opcion = this.opcionActual();
    if (!opcion) {
      this.alumnos.set([]);
      return;
    }
    if (silencioso && (this.cargando() || this.cargandoAlumnos())) return;

    if (!silencioso) {
      this.cargandoAlumnos.set(true);
      this.error.set(null);
    }
    try {
      // RLS limita la vista a las clases del responsable; se pagina porque PostgREST entrega 1000 filas por respuesta
      const filas = await traerTodo<FilaDetalleAsistencia>((desde, hasta) => {
        const consulta = this.supabase.from('v_asistencia_detalle').select('*').eq('grupo_id', opcion.grupoId);
        const conAsignatura = opcion.asignaturaId ? consulta.eq('asignatura_id', opcion.asignaturaId) : consulta.is('asignatura_id', null);
        return conAsignatura.order('inicio').range(desde, hasta) as never;
      });

      if (opcion.id !== this.opcionId()) return; // se eligió otra clase mientras tanto
      this.error.set(null);
      const hoy = momentoEnSantiago(ahoraDelHorario()).fecha;
      this.alumnos.set(
        resumirAlumnos(
          filas,
          { grupoId: opcion.grupoId, asignaturaId: opcion.asignaturaId, nombre: opcion.etiqueta },
          {
            bloques: this.bloques,
            periodo: periodoVigente(this.contexto.periodos, hoy),
            diasNoLectivos: this.contexto.diasNoLectivos,
            minimoInstitucion: this.contexto.minimoInstitucion,
            minimosPorAsignatura: this.contexto.minimosPorAsignatura
          }
        )
      );
    } catch (error) {
      if (silencioso) throw error;
      this.alumnos.set([]);
      this.error.set('No pudimos cargar la asistencia de esa clase. Intenta de nuevo en un momento.');
    } finally {
      if (!silencioso) this.cargandoAlumnos.set(false);
    }
  }
}
