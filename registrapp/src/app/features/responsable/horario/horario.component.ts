import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SelectModule } from 'primeng/select';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ConfirmationService, MessageService } from 'primeng/api';
import { MarcoMovilComponent } from '../../../shared/components/marco-movil/marco-movil.component';
import { CalendarioHorarioComponent } from '../../../shared/components/calendario-horario/calendario-horario.component';
import { PlanificacionClasesComponent } from '../../../shared/components/planificacion-clases/planificacion-clases.component';
import { CONTEXTO_VACIO, CalendarioAcademicoService, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import { periodoVigente } from '../../../core/utils/calendario';
import { estadoConDiasNoLectivos } from '../../../core/utils/horario-calendario';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { SelectorClaseComponent } from '../../../shared/components/selector-clase/selector-clase.component';
import { HorarioService, aOpcionesSelector, type OpcionClase } from '../../../core/services/horario.service';
import type { BloqueDetallado } from '../../../core/models/models';
import { pestanasResponsable } from '../pestanas';
import {
  ahoraDelHorario,
  aMinutos,
  bloquesChocan,
  diaDeLaSemana,
  fechaCorta,
  formatoHora,
  momentoEnSantiago,
  textoCuando
} from '../../../core/utils/horario';

/**
 * Horario del profesor (o jefe de área): su semana de clases, la que toca ahora y las reposiciones.
 * Una reposición es una clase de un solo día fuera de la plantilla, para recuperar una que no se dictó.
 */
@Component({
  selector: 'app-horario-responsable',
  standalone: true,
  imports: [FormsModule, RouterLink, SelectModule, ButtonModule, InputTextModule, MessageModule, MarcoMovilComponent, CalendarioHorarioComponent, PlanificacionClasesComponent, SelectorClaseComponent],
  templateUrl: './horario.component.html',
  styleUrl: './horario.component.scss'
})
export class HorarioResponsableComponent {
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  readonly terminologia = inject(TerminologiaService);

  readonly pestanas = computed(() => pestanasResponsable());

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly opciones = signal<OpcionClase[]>([]);
  readonly contexto = signal<ContextoCalendario>(CONTEXTO_VACIO);
  /** Calendario de las clases o planificación de lo que se hará en cada una. */
  readonly seccion = signal<'calendario' | 'planificacion'>('calendario');

  private readonly momento = signal(momentoEnSantiago(ahoraDelHorario()));
  readonly periodo = computed(() => periodoVigente(this.contexto().periodos, this.momento().fecha));
  readonly estado = computed(() =>
    estadoConDiasNoLectivos(this.bloques(), this.momento(), new Map(this.contexto().diasNoLectivos.map((d) => [d.fecha, d])))
  );

  /** La opción de tomar asistencia que corresponde a la clase de ahora (para ir directo a ella). */
  readonly opcionActual = computed(() => {
    const actual = this.estado().actual;
    return actual ? (this.opciones().find((o) => o.grupoId === actual.grupo_id && o.asignaturaId === actual.asignatura_id) ?? null) : null;
  });

  /** Qué se puede reponer: una asignatura (colegio) o el departamento (empresa); un curso entero no es una clase. */
  readonly opcionesReposicion = computed(() => this.opciones().filter((o) => !this.terminologia.esEducativa() || o.asignaturaId !== null));

  readonly opcionesReposicionSelector = computed(() => aOpcionesSelector(this.opcionesReposicion()));

  /** Reposiciones que todavía no pasan, de la más próxima a la más lejana. */
  readonly reposiciones = computed(() => {
    const hoy = this.momento().fecha;
    return this.bloques()
      .filter((b) => b.fecha !== null && b.fecha >= hoy)
      .sort((a, b) => (a.fecha! + a.hora_inicio).localeCompare(b.fecha! + b.hora_inicio));
  });

  // Formulario de reposición
  readonly mostrarFormulario = signal(false);
  readonly guardando = signal(false);
  readonly errorFormulario = signal<string | null>(null);
  readonly opcionElegida = signal<string | null>(null);
  readonly fecha = signal('');
  readonly horaInicio = signal('16:00');
  readonly horaFin = signal('17:30');
  readonly sala = signal('');

  constructor() {
    const reloj = setInterval(() => this.momento.set(momentoEnSantiago(ahoraDelHorario())), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
    this.cargar();
  }

  get primerNombre(): string {
    return this.auth.currentUser()?.nombre_completo.split(' ')[0] ?? '';
  }

  get hoy(): string {
    return this.momento().fecha;
  }

  titulo(bloque: BloqueDetallado): string {
    return bloque.asignatura ? `${bloque.asignatura} · ${bloque.grupo}` : bloque.grupo;
  }

  rango(bloque: BloqueDetallado): string {
    return `${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)}${bloque.sala ? ' · Sala ' + bloque.sala : ''}`;
  }

  cuandoSiguiente(): string {
    const sig = this.estado().siguiente;
    return sig ? `${textoCuando(sig.enDias, sig.bloque.dia_semana)} ${formatoHora(sig.bloque.hora_inicio)}` : '';
  }

  fechaCorta(fecha: string): string {
    return fechaCorta(fecha);
  }

  abrirFormulario(): void {
    this.errorFormulario.set(null);
    this.opcionElegida.set(this.opcionesReposicion().length === 1 ? this.opcionesReposicion()[0].id : null);
    this.fecha.set(this.hoy);
    this.mostrarFormulario.set(true);
  }

  cerrarFormulario(): void {
    this.mostrarFormulario.set(false);
  }

  /** Al fijar la hora de inicio se propone un bloque de 90 minutos. */
  alCambiarInicio(valor: string): void {
    this.horaInicio.set(valor);
    if (valor && aMinutos(this.horaFin()) <= aMinutos(valor)) {
      const fin = Math.min(aMinutos(valor) + 90, 23 * 60 + 55);
      this.horaFin.set(`${String(Math.floor(fin / 60)).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}`);
    }
  }

  async programar(): Promise<void> {
    const usuario = this.auth.currentUser();
    const opcion = this.opcionesReposicion().find((o) => o.id === this.opcionElegida());
    if (!usuario || !opcion || this.guardando()) {
      this.errorFormulario.set(`Elige ${this.terminologia.esEducativa() ? 'la asignatura' : 'el departamento'} que vas a reponer.`);
      return;
    }

    const fecha = this.fecha();
    if (!fecha) {
      this.errorFormulario.set('Elige el día de la reposición.');
      return;
    }
    if (fecha < this.hoy) {
      this.errorFormulario.set('La fecha no puede ser anterior a hoy.');
      return;
    }
    if (!this.horaInicio() || !this.horaFin() || aMinutos(this.horaFin()) <= aMinutos(this.horaInicio())) {
      this.errorFormulario.set('La hora de término tiene que ser posterior a la de inicio.');
      return;
    }

    const dia = diaDeLaSemana(fecha);
    const candidato = { dia_semana: dia, fecha, hora_inicio: this.horaInicio(), hora_fin: this.horaFin() };
    const choque = this.bloques().find((b) => bloquesChocan(b, candidato));
    if (choque) {
      this.errorFormulario.set(`Ese día ya tienes ${this.titulo(choque)} de ${formatoHora(choque.hora_inicio)} a ${formatoHora(choque.hora_fin)}.`);
      return;
    }

    this.guardando.set(true);
    this.errorFormulario.set(null);

    try {
      await this.horarios.crear(
        { grupo_id: opcion.grupoId, asignatura_id: opcion.asignaturaId, dia_semana: dia, hora_inicio: this.horaInicio(), hora_fin: this.horaFin(), sala: this.sala().trim() || null, fecha },
        usuario.institucion_id
      );
    } catch (error) {
      this.guardando.set(false);
      this.errorFormulario.set(this.horarios.mensajeDe(error));
      return;
    }

    this.guardando.set(false);
    this.mostrarFormulario.set(false);
    this.sala.set('');
    this.toast.add({ severity: 'success', summary: 'Reposición programada', detail: `${fechaCorta(fecha)} · ${formatoHora(this.horaInicio())}` });
    await this.recargar();
  }

  confirmarQuitar(bloque: BloqueDetallado): void {
    this.confirmacion.confirm({
      header: 'Quitar reposición',
      message: `¿Quitar la reposición de ${this.titulo(bloque)} del ${fechaCorta(bloque.fecha!)}?`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Quitar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      accept: () => this.quitar(bloque)
    });
  }

  private async quitar(bloque: BloqueDetallado): Promise<void> {
    try {
      await this.horarios.eliminar(bloque.id);
      this.toast.add({ severity: 'success', summary: 'Reposición quitada' });
      await this.recargar();
    } catch (error) {
      this.toast.add({ severity: 'error', summary: 'No se pudo quitar', detail: this.horarios.mensajeDe(error) });
    }
  }

  private async recargar(): Promise<void> {
    try {
      this.bloques.set(await this.horarios.cargar());
    } catch (error) {
      this.error.set(this.horarios.mensajeDe(error));
    }
  }

  private async cargar(): Promise<void> {
    const usuario = this.auth.currentUser();
    if (!usuario) {
      this.cargando.set(false);
      return;
    }
    try {
      const [opciones, bloques] = await Promise.all([this.horarios.opcionesDeClase(usuario.id), this.horarios.cargar()]);
      this.opciones.set(opciones);
      this.bloques.set(bloques);
      // el calendario es un extra: si falla, el horario se ve igual, sin feriados ni planificación
      this.contexto.set(await this.calendario.cargarContexto(usuario.institucion_id).catch(() => CONTEXTO_VACIO));
    } catch (error) {
      this.error.set(this.horarios.mensajeDe(error));
    }
    this.cargando.set(false);
  }
}
