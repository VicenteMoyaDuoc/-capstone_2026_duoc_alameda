import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import type { BloqueDetallado, DiaNoLectivo } from '../../../core/models/models';
import { ROTULO_TIPO_DIA } from '../../../core/utils/calendario';
import { semanasEntre } from '../../../core/utils/calendario-vista';
import {
  DIAS_HABILES,
  DIAS_SEMANA,
  aMinutos,
  ahoraDelHorario,
  estadoDelHorario,
  esReposicion,
  formatoHora,
  momentoEnSantiago,
  sumarDias,
  type MomentoSantiago
} from '../../../core/utils/horario';

const PX_POR_HORA = 60;
const HORA_MIN_POR_DEFECTO = 8;
const HORA_MAX_POR_DEFECTO = 18;

interface ColumnaDia {
  numero: number;
  corto: string;
  largo: string;
  fecha: string;
  diaDelMes: number;
  esHoy: boolean;
  /** Feriado, receso o suspensión: ese día no hay clases. */
  noLectivo: Pick<DiaNoLectivo, 'nombre' | 'tipo'> | null;
  bloques: BloqueDetallado[];
}

interface BloquePosicionado {
  bloque: BloqueDetallado;
  arriba: number;
  alto: number;
}

/**
 * Horario de la semana. En pantallas anchas es una grilla (días en columnas, horas en filas); en las
 * angostas, como en el teléfono, se muestra como una agenda por día. Lo usan el administrador (editable),
 * el profesor o jefe de área y el alumno o empleado.
 */
@Component({
  selector: 'app-horario-semanal',
  standalone: true,
  templateUrl: './horario-semanal.component.html',
  styleUrl: './horario-semanal.component.scss'
})
export class HorarioSemanalComponent {
  readonly bloques = input.required<BloqueDetallado[]>();
  /** Muestra el curso (o departamento) en cada bloque: útil cuando se ve el horario de una persona. */
  readonly mostrarCurso = input(false);
  /** Muestra quién dicta cada bloque: útil cuando se ve el horario de un curso. */
  readonly mostrarResponsable = input(false);
  /** Permite agregar un bloque en un día y abrir los existentes (administrador). */
  readonly editable = input(false);
  /** Nombre de lo que se dicta cuando el bloque no tiene asignatura (jornada de un departamento). */
  readonly nombreSinAsignatura = input('Jornada');
  /** Feriados, recesos y suspensiones: se marcan en su día y ese día no se muestran las clases semanales. */
  readonly diasNoLectivos = input<Pick<DiaNoLectivo, 'fecha' | 'nombre' | 'tipo'>[]>([]);
  /** Fecha cualquiera: si se indica, se abre en la semana que la contiene. */
  readonly fechaInicial = input<string | null>(null);

  readonly agregar = output<number>();
  readonly elegir = output<BloqueDetallado>();

  private readonly ahora = signal<MomentoSantiago>(momentoEnSantiago(ahoraDelHorario()));
  /** 0 = esta semana, 1 = la que viene, -1 = la que pasó… */
  readonly semana = signal(0);

  constructor() {
    effect(
      () => {
        const fecha = this.fechaInicial();
        if (!fecha) return;
        // el "hoy" no se lee con seguimiento: si no, el reloj reiniciaría la semana cada 30 segundos
        this.semana.set(semanasEntre(untracked(() => this.ahora().fecha), fecha));
      },
      { allowSignalWrites: true }
    );

    const reloj = setInterval(() => this.ahora.set(momentoEnSantiago(ahoraDelHorario())), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }

  readonly lunes = computed(() => sumarDias(this.ahora().fecha, -(this.ahora().dia - 1) + 7 * this.semana()));
  readonly semanaActual = computed(() => this.semana() === 0);
  private readonly noLectivoPorFecha = computed(() => new Map(this.diasNoLectivos().map((d) => [d.fecha, d])));

  /** Lunes a viernes; sábado y domingo solo si tienen algo (o si se está editando, para poder agregarlos). */
  private readonly diasVisibles = computed(() => {
    const conBloques = new Set(this.bloques().map((b) => b.dia_semana));
    return DIAS_SEMANA.filter((d) => DIAS_HABILES.includes(d) || conBloques.has(d.numero));
  });

  readonly columnas = computed<ColumnaDia[]>(() =>
    this.diasVisibles().map((d) => {
      const fecha = sumarDias(this.lunes(), d.numero - 1);
      const noLectivo = this.noLectivoPorFecha().get(fecha) ?? null;
      // un día sin clases no tiene las clases de la plantilla semanal; una reposición puesta ese día sí se muestra
      const delDia = this.bloques()
        .filter((b) => (b.fecha === null ? b.dia_semana === d.numero && !noLectivo : b.fecha === fecha))
        .sort((a, b) => aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio));
      return {
        numero: d.numero,
        corto: d.corto,
        largo: d.largo,
        fecha,
        diaDelMes: Number(fecha.slice(8)),
        esHoy: fecha === this.ahora().fecha,
        noLectivo,
        bloques: delDia
      };
    })
  );

  /** Reposiciones de semanas que no se están viendo: se avisa para que no pasen desapercibidas. */
  readonly reposicionesFueraDeVista = computed(
    () => this.bloques().filter((b) => esReposicion(b) && !this.columnas().some((c) => c.fecha === b.fecha)).length
  );

  /** Bloque que está en curso ahora mismo (solo tiene sentido en la semana actual). */
  readonly actualId = computed(() => (this.semanaActual() ? (estadoDelHorario(this.bloques(), this.ahora(), 0).actual?.id ?? null) : null));

  private readonly rangoHoras = computed(() => {
    const bloques = this.bloques();
    if (bloques.length === 0) return { desde: HORA_MIN_POR_DEFECTO, hasta: HORA_MAX_POR_DEFECTO };
    const desde = Math.min(HORA_MIN_POR_DEFECTO, ...bloques.map((b) => Math.floor(aMinutos(b.hora_inicio) / 60)));
    const hasta = Math.max(HORA_MAX_POR_DEFECTO, ...bloques.map((b) => Math.ceil(aMinutos(b.hora_fin) / 60)));
    return { desde, hasta };
  });

  readonly horas = computed(() => {
    const { desde, hasta } = this.rangoHoras();
    return Array.from({ length: hasta - desde }, (_, i) => desde + i);
  });

  readonly alturaGrilla = computed(() => this.horas().length * PX_POR_HORA);
  readonly pxPorHora = PX_POR_HORA;

  readonly lineaAhora = computed(() => {
    if (!this.semanaActual()) return null;
    const { desde, hasta } = this.rangoHoras();
    const minutos = this.ahora().minutos;
    if (minutos < desde * 60 || minutos > hasta * 60) return null;
    return ((minutos - desde * 60) / 60) * PX_POR_HORA;
  });

  posicionar(bloque: BloqueDetallado): BloquePosicionado {
    const { desde } = this.rangoHoras();
    const inicio = aMinutos(bloque.hora_inicio);
    const fin = aMinutos(bloque.hora_fin);
    return {
      bloque,
      arriba: ((inicio - desde * 60) / 60) * PX_POR_HORA,
      alto: Math.max(((fin - inicio) / 60) * PX_POR_HORA - 2, 22)
    };
  }

  titulo(bloque: BloqueDetallado): string {
    return bloque.asignatura ?? bloque.grupo ?? this.nombreSinAsignatura();
  }

  hora(valor: string): string {
    return formatoHora(valor);
  }

  esReposicion(bloque: BloqueDetallado): boolean {
    return esReposicion(bloque);
  }

  /** Línea secundaria del bloque: curso, profesor o sala, según lo que se pida mostrar. */
  detalle(bloque: BloqueDetallado): string {
    const partes: string[] = [];
    if (this.mostrarCurso() && bloque.asignatura) partes.push(bloque.grupo);
    if (this.mostrarResponsable() && bloque.responsable) partes.push(bloque.responsable);
    if (bloque.sala) partes.push(`Sala ${bloque.sala}`);
    return partes.join(' · ');
  }

  rangoTexto(bloque: BloqueDetallado): string {
    return `${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)}`;
  }

  etiquetaSemana(): string {
    const s = this.semana();
    if (s === 0) return 'Esta semana';
    if (s === 1) return 'Próxima semana';
    if (s === -1) return 'Semana pasada';
    return s > 0 ? `Dentro de ${s} semanas` : `Hace ${-s} semanas`;
  }

  /** "Feriado: Viernes Santo" */
  textoNoLectivo(c: ColumnaDia): string {
    return c.noLectivo ? `${ROTULO_TIPO_DIA[c.noLectivo.tipo]}: ${c.noLectivo.nombre}` : '';
  }

  rangoSemana(): string {
    const fmt = (f: string) => {
      const [a, m, d] = f.split('-').map(Number);
      return new Date(a, m - 1, d).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
    };
    return `${fmt(this.lunes())} – ${fmt(sumarDias(this.lunes(), 6))}`;
  }

  cambiarSemana(delta: number): void {
    this.semana.update((s) => s + delta);
  }

  /** Vuelve a la semana de hoy. */
  irAHoy(): void {
    this.semana.set(0);
  }

  alElegir(bloque: BloqueDetallado): void {
    if (this.editable()) this.elegir.emit(bloque);
  }

  alAgregar(dia: number): void {
    this.agregar.emit(dia);
  }

  etiquetaBloque(bloque: BloqueDetallado): string {
    const extra = this.detalle(bloque);
    return `${this.titulo(bloque)}, ${this.rangoTexto(bloque)}${extra ? ', ' + extra : ''}${esReposicion(bloque) ? ', reposición' : ''}`;
  }
}
