import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import type { BloqueDetallado, DiaNoLectivo, PeriodoAcademico, PlanificacionClase, TipoPlanificacion } from '../../../core/models/models';
import {
  ROTULO_TIPO_DIA,
  anioMes,
  enPeriodo,
  fechaLarga,
  finDelPeriodo,
  fechaMuyCorta,
  nombreDelMes,
  semanaDelPeriodo,
  semanasDelMes,
  sumarMeses
} from '../../../core/utils/calendario';
import { capitalizar, tonoDe } from '../../../core/utils/calendario-vista';
import { HorarioSemanalComponent } from '../horario-semanal/horario-semanal.component';
import {
  DIAS_SEMANA,
  ahoraDelHorario,
  aplicaEnFecha,
  aMinutos,
  diaDeLaSemana,
  estadoDelHorario,
  esReposicion,
  formatoHora,
  momentoEnSantiago
} from '../../../core/utils/horario';

type Vista = 'mes' | 'semana';

const CLAVE_VISTA = 'rp-vista-horario';
const MAX_CHIPS = 3;

export interface ClaseDelDia {
  bloque: BloqueDetallado;
  titulo: string;
  detalle: string;
  tono: number;
  plan: PlanificacionClase | null;
  esReposicion: boolean;
  esAhora: boolean;
}

export interface CeldaDia {
  fecha: string;
  diaDelMes: number;
  delMes: boolean;
  esHoy: boolean;
  esFinDeSemana: boolean;
  noLectivo: Pick<DiaNoLectivo, 'nombre' | 'tipo'> | null;
  /** 'inicio' | 'fin' del semestre, si la fecha es uno de esos días */
  hito: 'inicio' | 'fin' | null;
  clases: ClaseDelDia[];
  hayEvaluacion: boolean;
}

export interface FilaSemana {
  lunes: string;
  /** número de semana del semestre, o null si ninguna fecha de la fila cae dentro */
  numero: number | null;
  dias: CeldaDia[];
}

export const ROTULO_TIPO_PLAN: Record<TipoPlanificacion, string> = {
  clase: 'Clase',
  evaluacion: 'Evaluación',
  actividad: 'Actividad'
};

/**
 * El horario como un calendario: un mes completo con las clases de cada día, los feriados y el número de semana
 * del semestre, o la semana con sus horas. Al tocar un día se ven sus clases, lo que está planificado y si
 * hay clases ese día. Lo usan el administrador (editable), el profesor o jefe de área y el alumno o empleado.
 */
@Component({
  selector: 'app-calendario-horario',
  standalone: true,
  imports: [HorarioSemanalComponent],
  templateUrl: './calendario-horario.component.html',
  styleUrl: './calendario-horario.component.scss'
})
export class CalendarioHorarioComponent {
  readonly bloques = input.required<BloqueDetallado[]>();
  readonly diasNoLectivos = input<Pick<DiaNoLectivo, 'fecha' | 'nombre' | 'tipo'>[]>([]);
  readonly periodo = input<PeriodoAcademico | null>(null);
  readonly planificaciones = input<PlanificacionClase[]>([]);
  /** Muestra el curso (o departamento) en cada clase: útil al ver el horario de una persona. */
  readonly mostrarCurso = input(false);
  /** Muestra quién dicta cada clase: útil al ver el horario de un curso. */
  readonly mostrarResponsable = input(false);
  /** Permite agregar clases y abrir las existentes (administrador). */
  readonly editable = input(false);
  /** Nombre de lo que se dicta cuando el bloque no tiene asignatura (jornada de un departamento). */
  readonly nombreSinAsignatura = input('Jornada');

  readonly agregar = output<number>();
  readonly elegir = output<BloqueDetallado>();

  readonly vista = signal<Vista>(this.vistaGuardada());
  private readonly ahora = signal(momentoEnSantiago(ahoraDelHorario()));
  private readonly mesVisto = signal(anioMes(this.ahora().fecha));
  readonly seleccionado = signal<string>(this.ahora().fecha);
  /** Fecha con la que se abre la vista semanal (la del día elegido en el mes). */
  readonly fechaSemana = signal<string | null>(null);

  readonly diasDeLaSemana = DIAS_SEMANA;
  readonly maxChips = MAX_CHIPS;

  constructor() {
    const reloj = setInterval(() => this.ahora.set(momentoEnSantiago(ahoraDelHorario())), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }

  // ───────────────────────── datos de apoyo ─────────────────────────

  private readonly noLectivoPorFecha = computed(() => new Map(this.diasNoLectivos().map((d) => [d.fecha, d])));

  private readonly planPorClave = computed(() => {
    const mapa = new Map<string, PlanificacionClase>();
    for (const p of this.planificaciones()) mapa.set(this.clavePlan(p.grupo_id, p.asignatura_id, p.fecha), p);
    return mapa;
  });

  private readonly actualId = computed(() => estadoDelHorario(this.bloques(), this.ahora(), 0).actual?.id ?? null);

  private clavePlan(grupoId: string, asignaturaId: string | null, fecha: string): string {
    return `${grupoId}|${asignaturaId ?? ''}|${fecha}`;
  }

  // ───────────────────────── mes ─────────────────────────

  readonly tituloMes = computed(() => capitalizar(nombreDelMes(this.mesVisto().anio, this.mesVisto().mes)));
  readonly esMesActual = computed(() => {
    const hoy = anioMes(this.ahora().fecha);
    return hoy.anio === this.mesVisto().anio && hoy.mes === this.mesVisto().mes;
  });

  /** Una línea con el semestre y en qué semana va hoy. */
  readonly resumenPeriodo = computed(() => {
    const periodo = this.periodo();
    if (!periodo) return null;
    const semana = semanaDelPeriodo(this.ahora().fecha, periodo);
    return {
      nombre: periodo.nombre,
      rango: `${fechaMuyCorta(periodo.fecha_inicio)} – ${fechaMuyCorta(finDelPeriodo(periodo))}`,
      semana: semana ? `Hoy: semana ${semana} de ${periodo.semanas}` : null
    };
  });

  readonly filas = computed<FilaSemana[]>(() => {
    const { anio, mes } = this.mesVisto();
    const periodo = this.periodo();
    return semanasDelMes(anio, mes).map((fechas) => ({
      lunes: fechas[0],
      numero: fechas.map((f) => semanaDelPeriodo(f, periodo)).find((n) => n !== null) ?? null,
      dias: fechas.map((fecha) => this.celda(fecha, mes))
    }));
  });

  private celda(fecha: string, mes: number): CeldaDia {
    const periodo = this.periodo();
    const clases = this.clasesDe(fecha);
    const dia = diaDeLaSemana(fecha);
    return {
      fecha,
      diaDelMes: Number(fecha.slice(8)),
      delMes: Number(fecha.slice(5, 7)) === mes,
      esHoy: fecha === this.ahora().fecha,
      esFinDeSemana: dia >= 6,
      noLectivo: this.noLectivoPorFecha().get(fecha) ?? null,
      hito: periodo ? (fecha === periodo.fecha_inicio ? 'inicio' : fecha === finDelPeriodo(periodo) ? 'fin' : null) : null,
      clases,
      hayEvaluacion: clases.some((c) => c.plan?.tipo === 'evaluacion')
    };
  }

  /**
   * Las clases de una fecha. Un día sin clases (feriado, receso) no tiene las de la plantilla semanal, y con un
   * semestre cargado tampoco las tiene lo que cae fuera de él; una reposición programada sí se muestra siempre.
   */
  private clasesDe(fecha: string): ClaseDelDia[] {
    const periodo = this.periodo();
    const sinClases = this.noLectivoPorFecha().has(fecha) || (!!periodo && !enPeriodo(fecha, periodo));
    const esHoy = fecha === this.ahora().fecha;

    return this.bloques()
      .filter((b) => aplicaEnFecha(b, fecha) && (b.fecha !== null || !sinClases))
      .sort((a, b) => aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio))
      .map((bloque) => ({
        bloque,
        titulo: this.titulo(bloque),
        detalle: this.detalle(bloque),
        tono: tonoDe(this.titulo(bloque)),
        plan: this.planPorClave().get(this.clavePlan(bloque.grupo_id, bloque.asignatura_id, fecha)) ?? null,
        esReposicion: esReposicion(bloque),
        esAhora: esHoy && bloque.id === this.actualId()
      }));
  }

  titulo(bloque: BloqueDetallado): string {
    return bloque.asignatura ?? bloque.grupo ?? this.nombreSinAsignatura();
  }

  /** Línea secundaria de una clase: curso, profesor y sala, según lo que se pida mostrar. */
  detalle(bloque: BloqueDetallado): string {
    const partes: string[] = [];
    if (this.mostrarCurso() && bloque.asignatura) partes.push(bloque.grupo);
    if (this.mostrarResponsable() && bloque.responsable) partes.push(bloque.responsable);
    if (bloque.sala) partes.push(`Sala ${bloque.sala}`);
    return partes.join(' · ');
  }

  hora(valor: string): string {
    return formatoHora(valor);
  }

  rango(bloque: BloqueDetallado): string {
    return `${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)}`;
  }

  // ───────────────────────── detalle del día ─────────────────────────

  readonly detalleDia = computed(() => {
    const fecha = this.seleccionado();
    const periodo = this.periodo();
    const noLectivo = this.noLectivoPorFecha().get(fecha) ?? null;
    const semana = semanaDelPeriodo(fecha, periodo);
    return {
      fecha,
      titulo: capitalizar(fechaLarga(fecha)),
      esHoy: fecha === this.ahora().fecha,
      dia: diaDeLaSemana(fecha),
      semana: semana && periodo ? `Semana ${semana} de ${periodo.semanas}` : null,
      fueraDelPeriodo: !!periodo && !enPeriodo(fecha, periodo),
      noLectivo: noLectivo ? { ...noLectivo, rotulo: ROTULO_TIPO_DIA[noLectivo.tipo] } : null,
      clases: this.clasesDe(fecha)
    };
  });

  rotuloPlan(tipo: TipoPlanificacion): string {
    return ROTULO_TIPO_PLAN[tipo];
  }

  // ───────────────────────── acciones ─────────────────────────

  cambiarVista(vista: Vista): void {
    this.vista.set(vista);
    if (vista === 'semana') this.fechaSemana.set(this.seleccionado());
    else {
      this.mesVisto.set(anioMes(this.seleccionado()));
    }
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      /* sin almacenamiento: no se recuerda la elección */
    }
  }

  cambiarMes(delta: number): void {
    this.mesVisto.update(({ anio, mes }) => sumarMeses(anio, mes, delta));
  }

  irAHoy(): void {
    const hoy = this.ahora().fecha;
    this.mesVisto.set(anioMes(hoy));
    this.seleccionado.set(hoy);
  }

  elegirDia(celda: CeldaDia): void {
    this.seleccionado.set(celda.fecha);
    // al tocar un día de otro mes, el calendario se corre a ese mes
    if (!celda.delMes) this.mesVisto.set(anioMes(celda.fecha));
  }

  verSemana(): void {
    this.fechaSemana.set(this.seleccionado());
    this.cambiarVista('semana');
  }

  alAgregar(dia: number): void {
    this.agregar.emit(dia);
  }

  alElegir(bloque: BloqueDetallado): void {
    if (this.editable()) this.elegir.emit(bloque);
  }

  etiquetaCelda(celda: CeldaDia): string {
    const partes = [capitalizar(fechaLarga(celda.fecha))];
    if (celda.esHoy) partes.push('hoy');
    if (celda.noLectivo) partes.push(`${ROTULO_TIPO_DIA[celda.noLectivo.tipo]}: ${celda.noLectivo.nombre}`);
    if (celda.hito) partes.push(celda.hito === 'inicio' ? 'inicio del semestre' : 'fin del semestre');
    partes.push(celda.clases.length === 0 ? 'sin clases' : celda.clases.length === 1 ? '1 clase' : `${celda.clases.length} clases`);
    if (celda.hayEvaluacion) partes.push('con evaluación');
    return partes.join(', ');
  }

  etiquetaClase(clase: ClaseDelDia): string {
    return `${clase.titulo}, ${this.rango(clase.bloque)}${clase.detalle ? ', ' + clase.detalle : ''}${clase.esReposicion ? ', reposición' : ''}`;
  }

  private vistaGuardada(): Vista {
    try {
      return localStorage.getItem(CLAVE_VISTA) === 'semana' ? 'semana' : 'mes';
    } catch {
      return 'mes';
    }
  }
}
