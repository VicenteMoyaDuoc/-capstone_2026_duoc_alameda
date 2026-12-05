import { Component, computed, inject, signal } from '@angular/core';
import { MarcoMovilComponent } from '../../../shared/components/marco-movil/marco-movil.component';
import { AsistenciaPersonaService } from '../../../core/services/asistencia-persona.service';
import { AsistenciaAsignaturasComponent } from '../../../shared/components/asistencia-asignaturas/asistencia-asignaturas.component';
import type { ResumenAsistenciaClase } from '../../../core/utils/asistencia-asignatura';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { calcularMetricas, type EstadoAsistencia, type FilaDetalleAsistencia } from '../../../core/utils/metricas-asistencia';
import { actualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';
import { EstadoActualizacionComponent } from '../../../shared/components/estado-actualizacion/estado-actualizacion.component';

type Filtro = 'todos' | EstadoAsistencia;

@Component({
  selector: 'app-historial',
  standalone: true,
  imports: [EstadoActualizacionComponent, MarcoMovilComponent, AsistenciaAsignaturasComponent],
  templateUrl: './historial.component.html',
  styleUrl: './historial.component.scss'
})
export class HistorialComponent {
  private readonly asistencia = inject(AsistenciaPersonaService);
  private readonly auth = inject(AuthService);
  readonly terminologia = inject(TerminologiaService);

  readonly cargando = signal(true);
  readonly filas = signal<FilaDetalleAsistencia[]>([]);
  readonly resumenes = signal<ResumenAsistenciaClase[]>([]);
  readonly filtro = signal<Filtro>('todos');

  readonly metricas = computed(() => calcularMetricas(this.filas()));
  readonly ausencias = computed(() => this.filas().filter((f) => f.estado === 'ausente').length);
  readonly filasOrdenadas = computed(() => {
    const filtro = this.filtro();
    return [...this.filas()]
      .filter((f) => filtro === 'todos' || f.estado === filtro)
      .sort((a, b) => b.inicio.localeCompare(a.inicio));
  });

  readonly filtros: { id: Filtro; nombre: string }[] = [
    { id: 'todos', nombre: 'Todos' },
    { id: 'puntual', nombre: 'A tiempo' },
    { id: 'tardanza', nombre: 'Tardanzas' },
    { id: 'ausente', nombre: 'Ausencias' }
  ];

  /** Los registros nuevos aparecen solos, manteniendo el filtro elegido. */
  readonly auto = actualizacionAutomatica(() => this.cargar(true), 30_000);

  constructor() {
    this.cargar();
  }

  /** fila.fecha es una fecha pura ('yyyy-MM-dd', ya en America/Santiago según la vista); no pasar por
   *  Date/timeZone acá, porque un string sin hora se interpreta como medianoche UTC y se corre un día. */
  formatearFecha(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return new Date(anio, mes - 1, dia).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
  }

  formatearHora(iso: string): string {
    return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' });
  }

  private async cargar(silencioso = false): Promise<void> {
    const usuario = this.auth.currentUser();
    if (!usuario) {
      this.cargando.set(false);
      return;
    }

    // RLS limita v_asistencia_detalle a las propias filas de un miembro (Fase 5.5).
    const datos = await this.asistencia.cargar(usuario, { estricto: silencioso });
    this.filas.set(datos.filas);
    this.resumenes.set(datos.resumenes);
    this.cargando.set(false);
  }
}
