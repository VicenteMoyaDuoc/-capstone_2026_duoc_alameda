import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MarcoMovilComponent } from '../../../shared/components/marco-movil/marco-movil.component';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService, type SesionAbierta } from '../../../core/services/horario.service';
import { AsistenciaPersonaService } from '../../../core/services/asistencia-persona.service';
import { AsistenciaAsignaturasComponent } from '../../../shared/components/asistencia-asignaturas/asistencia-asignaturas.component';
import type { ResumenAsistenciaClase } from '../../../core/utils/asistencia-asignatura';
import { requierenAtencion } from '../../../core/utils/asistencia-presentacion';
import { ClaseAhoraComponent } from '../../../shared/components/clase-ahora/clase-ahora.component';
import type { BloqueDetallado } from '../../../core/models/models';
import { calcularMetricas, nivelAsistencia, type FilaDetalleAsistencia } from '../../../core/utils/metricas-asistencia';
import { actualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';
import { EstadoActualizacionComponent } from '../../../shared/components/estado-actualizacion/estado-actualizacion.component';

@Component({
  selector: 'app-inicio',
  standalone: true,
  imports: [EstadoActualizacionComponent, RouterLink, MarcoMovilComponent, ClaseAhoraComponent, AsistenciaAsignaturasComponent],
  templateUrl: './inicio.component.html',
  styleUrl: './inicio.component.scss'
})
export class InicioComponent {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly asistencia = inject(AsistenciaPersonaService);
  readonly terminologia = inject(TerminologiaService);

  readonly cargando = signal(true);
  readonly nombreGrupo = signal<string | null>(null);
  readonly filas = signal<FilaDetalleAsistencia[]>([]);
  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly sesionAbierta = signal<SesionAbierta | null>(null);
  readonly resumenes = signal<ResumenAsistenciaClase[]>([]);

  readonly metricas = computed(() => calcularMetricas(this.filas()));
  readonly ausencias = computed(() => this.filas().filter((f) => f.estado === 'ausente').length);
  readonly nivel = computed(() => nivelAsistencia(this.metricas().porcentajeAsistencia));
  /** Asignaturas en riesgo o bajo el mínimo: lo único que se destaca en el inicio. */
  readonly atencion = computed(() => requierenAtencion(this.resumenes()));
  readonly ultimos = computed(() => [...this.filas()].sort((a, b) => b.inicio.localeCompare(a.inicio)).slice(0, 4));

  /** Tu asistencia y la clase en curso se actualizan solas cada 30 s. */
  readonly auto = actualizacionAutomatica(() => this.cargar(true), 30_000);

  constructor() {
    this.cargar();
  }

  get usuario() {
    return this.auth.currentUser();
  }

  get primerNombre(): string {
    return this.usuario?.nombre_completo.split(' ')[0] ?? '';
  }

  /** 'yyyy-MM-dd' → "mié 5 nov". Se arma con partes para no correr el día por zona horaria. */
  fechaCorta(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return new Date(anio, mes - 1, dia).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');
  }

  hora(iso: string): string {
    return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' });
  }

  private async cargar(silencioso = false): Promise<void> {
    const usuario = this.usuario;
    if (!usuario) {
      this.cargando.set(false);
      return;
    }

    const [grupo, datos, sesion] = await Promise.all([
      usuario.grupo_id ? this.supabase.from('grupos').select('nombre').eq('id', usuario.grupo_id).single() : Promise.resolve({ data: null }),
      // RLS limita v_asistencia_detalle a las propias filas de un miembro. El horario y el calendario son extras:
      // si no están disponibles, la pantalla sigue funcionando sin ellos.
      this.asistencia.cargar(usuario, { estricto: silencioso }),
      this.horarios.sesionAbierta().catch(() => null)
    ]);

    this.bloques.set(datos.bloques);
    this.sesionAbierta.set(sesion);
    this.resumenes.set(datos.resumenes);
    this.nombreGrupo.set((grupo.data as { nombre?: string } | null)?.nombre ?? null);
    this.filas.set(datos.filas);
    this.cargando.set(false);
  }
}
