import { Component, computed, inject, signal } from '@angular/core';
import { MarcoMovilComponent } from '../../../shared/components/marco-movil/marco-movil.component';
import { CalendarioHorarioComponent } from '../../../shared/components/calendario-horario/calendario-horario.component';
import { ClaseAhoraComponent } from '../../../shared/components/clase-ahora/clase-ahora.component';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService, type SesionAbierta } from '../../../core/services/horario.service';
import type { BloqueDetallado } from '../../../core/models/models';
import { CONTEXTO_VACIO, CalendarioAcademicoService, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import { periodoVigente } from '../../../core/utils/calendario';
import { ahoraDelHorario, momentoEnSantiago } from '../../../core/utils/horario';

/** Horario del alumno o empleado: la semana de su curso (o departamento) y qué toca ahora. */
@Component({
  selector: 'app-horario-miembro',
  standalone: true,
  imports: [MarcoMovilComponent, CalendarioHorarioComponent, ClaseAhoraComponent],
  templateUrl: './horario.component.html',
  styleUrl: './horario.component.scss'
})
export class HorarioMiembroComponent {
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  readonly terminologia = inject(TerminologiaService);

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly sesion = signal<SesionAbierta | null>(null);
  readonly contexto = signal<ContextoCalendario>(CONTEXTO_VACIO);
  readonly periodo = computed(() => periodoVigente(this.contexto().periodos, momentoEnSantiago(ahoraDelHorario()).fecha));

  constructor() {
    this.cargar();
  }

  get primerNombre(): string {
    return this.auth.currentUser()?.nombre_completo.split(' ')[0] ?? '';
  }

  private async cargar(): Promise<void> {
    try {
      const [bloques, sesion] = await Promise.all([this.horarios.cargar(), this.horarios.sesionAbierta().catch(() => null)]);
      this.bloques.set(bloques);
      this.sesion.set(sesion);
      // el calendario es un extra: si falla, el horario se ve igual, sin feriados ni planificación
      this.contexto.set(await this.calendario.cargarContexto(this.auth.currentUser()?.institucion_id ?? null).catch(() => CONTEXTO_VACIO));
    } catch (error) {
      this.error.set(this.horarios.mensajeDe(error));
    }
    this.cargando.set(false);
  }
}
