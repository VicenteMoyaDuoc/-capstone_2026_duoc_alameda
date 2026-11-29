import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { BloqueDetallado, DiaNoLectivo, PlanificacionClase, TipoPlanificacion } from '../../../core/models/models';
import { ROTULO_TIPO_DIA } from '../../../core/utils/calendario';
import { estadoConDiasNoLectivos } from '../../../core/utils/horario-calendario';
import type { SesionAbierta } from '../../../core/services/horario.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import {
  ahoraDelHorario,
  esFueraDeHorario,
  formatoHora,
  momentoEnSantiago,
  textoCuando
} from '../../../core/utils/horario';

/**
 * Tarjeta "Ahora" del alumno o empleado: qué clase tiene en este momento, cuál sigue, y si el profesor
 * abrió la asistencia (con un aviso cuando es una reposición fuera del horario).
 */
@Component({
  selector: 'app-clase-ahora',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './clase-ahora.component.html',
  styleUrl: './clase-ahora.component.scss'
})
export class ClaseAhoraComponent {
  readonly terminologia = inject(TerminologiaService);

  readonly bloques = input.required<BloqueDetallado[]>();
  readonly sesion = input<SesionAbierta | null>(null);
  /** Qué se planificó para cada clase: si hay algo para la de ahora o la siguiente, se muestra. */
  readonly planificaciones = input<PlanificacionClase[]>([]);
  /** Feriados y recesos: hoy no hay clases y la siguiente no cae en uno de ellos. */
  readonly diasNoLectivos = input<Pick<DiaNoLectivo, 'fecha' | 'nombre' | 'tipo'>[]>([]);

  private readonly momento = signal(momentoEnSantiago(ahoraDelHorario()));
  private readonly noLectivoPorFecha = computed(() => new Map(this.diasNoLectivos().map((d) => [d.fecha, d])));
  readonly estado = computed(() => estadoConDiasNoLectivos(this.bloques(), this.momento(), this.noLectivoPorFecha()));

  /** Hoy es feriado, receso o suspensión (y no hay una reposición en curso). */
  readonly noLectivoHoy = computed(() => {
    if (this.estado().actual) return null;
    const dia = this.noLectivoPorFecha().get(this.momento().fecha);
    return dia ? { nombre: dia.nombre, rotulo: ROTULO_TIPO_DIA[dia.tipo] } : null;
  });

  readonly planActual = computed(() => {
    const actual = this.estado().actual;
    return actual ? this.planDe(actual.grupo_id, actual.asignatura_id, this.momento().fecha) : null;
  });

  readonly planSiguiente = computed(() => {
    const sig = this.estado().siguiente;
    return sig ? this.planDe(sig.bloque.grupo_id, sig.bloque.asignatura_id, sig.fecha) : null;
  });

  /** Lo planificado hoy para la clase cuya asistencia está abierta. */
  readonly planSesion = computed(() => {
    const s = this.sesion();
    return s ? this.planDe(s.grupo_id, s.asignatura_id, this.momento().fecha) : null;
  });

  readonly fueraDeHorario = computed(() => {
    const s = this.sesion();
    return s ? esFueraDeHorario(this.bloques(), this.momento(), s.grupo_id, s.asignatura_id) : false;
  });

  constructor() {
    const reloj = setInterval(() => this.momento.set(momentoEnSantiago(ahoraDelHorario())), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }

  private planDe(grupoId: string, asignaturaId: string | null, fecha: string): PlanificacionClase | null {
    return this.planificaciones().find((p) => p.grupo_id === grupoId && (p.asignatura_id ?? null) === asignaturaId && p.fecha === fecha) ?? null;
  }

  rotuloPlan(tipo: TipoPlanificacion): string {
    return tipo === 'evaluacion' ? 'Evaluación' : tipo === 'actividad' ? 'Actividad' : 'Tema';
  }

  titulo(bloque: BloqueDetallado): string {
    return bloque.asignatura ?? bloque.grupo;
  }

  detalle(bloque: BloqueDetallado): string {
    const partes = [`${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)}`];
    if (bloque.sala) partes.push(`Sala ${bloque.sala}`);
    if (bloque.responsable) partes.push(bloque.responsable);
    return partes.join(' · ');
  }

  cuandoSiguiente(): string {
    const sig = this.estado().siguiente;
    return sig ? `${textoCuando(sig.enDias, sig.bloque.dia_semana)} ${formatoHora(sig.bloque.hora_inicio)}` : '';
  }
}
