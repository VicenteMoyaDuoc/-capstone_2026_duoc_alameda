import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService } from '../../../core/services/horario.service';
import { CONTEXTO_VACIO, CalendarioAcademicoService, type ContextoCalendario, type NuevoDiaNoLectivo } from '../../../core/services/calendario-academico.service';
import type { BloqueDetallado, DiaNoLectivo, PeriodoAcademico, TipoDiaNoLectivo } from '../../../core/models/models';
import {
  ROTULO_TIPO_DIA,
  anioMes,
  enPeriodo,
  fechaMuyCorta,
  finDelPeriodo,
  nombreDelMes,
  periodoVigente,
  semanaDelPeriodo
} from '../../../core/utils/calendario';
import { ahoraDelHorario, diaDeLaSemana, fechaCorta, momentoEnSantiago, sumarDias } from '../../../core/utils/horario';
import { FERIADOS_CHILE, aniosConFeriados } from '../../../core/utils/feriados-chile';
import { ausenciasPermitidas } from '../../../core/utils/asistencia-asignatura';

interface AsignaturaFila {
  id: string;
  nombre: string;
  grupo_id: string;
  grupo: string;
  asistencia_minima: number | null;
}

interface PeriodoVista extends PeriodoAcademico {
  fin: string;
  estado: 'en_curso' | 'proximo' | 'terminado';
  semanaActual: number | null;
}

interface DiaVista extends DiaNoLectivo {
  enSemestre: boolean;
  /** Clases del horario que ese día no se dictan. */
  clasesQuitadas: number;
}

interface MesDias {
  clave: string;
  titulo: string;
  dias: DiaVista[];
}

interface SemanaVista {
  numero: number;
  desde: string;
  actual: boolean;
  pasada: boolean;
  receso: boolean;
  dias: DiaNoLectivo[];
  etiqueta: string;
}

const MAX_DIAS_POR_RANGO = 120;

@Component({
  selector: 'app-calendario-academico-admin',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule, ButtonModule, DialogModule, InputNumberModule, InputTextModule, MessageModule, SelectModule],
  templateUrl: './calendario.component.html',
  styleUrl: './calendario.component.scss'
})
export class CalendarioAcademicoAdminComponent {
  private readonly fb = inject(FormBuilder);
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  readonly terminologia = inject(TerminologiaService);

  readonly anios = aniosConFeriados();
  readonly tiposDia: { valor: TipoDiaNoLectivo; etiqueta: string }[] = [
    { valor: 'feriado', etiqueta: 'Feriado' },
    { valor: 'suspension', etiqueta: 'Sin clases (suspensión)' },
    { valor: 'receso', etiqueta: 'Receso' }
  ];
  readonly rotuloTipo = ROTULO_TIPO_DIA;

  readonly cargando = signal(true);
  readonly errorCarga = signal<string | null>(null);
  readonly contexto = signal<ContextoCalendario>(CONTEXTO_VACIO);
  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly asignaturas = signal<AsignaturaFila[]>([]);
  readonly hoy = signal(momentoEnSantiago(ahoraDelHorario()).fecha);

  // ───────────── semestre ─────────────
  readonly dialogoPeriodo = signal(false);
  readonly editandoPeriodo = signal<PeriodoVista | null>(null);
  readonly guardandoPeriodo = signal(false);
  readonly errorPeriodo = signal<string | null>(null);

  readonly formPeriodo = this.fb.nonNullable.group({
    nombre: ['', [Validators.required, Validators.maxLength(60)]],
    fecha_inicio: ['', [Validators.required]],
    semanas: [18, [Validators.required, Validators.min(1), Validators.max(60)]]
  });
  private readonly valoresPeriodo = toSignal(this.formPeriodo.valueChanges, { initialValue: this.formPeriodo.getRawValue() });

  readonly vistaPreviaPeriodo = computed(() => {
    const { fecha_inicio, semanas } = this.valoresPeriodo();
    if (!fecha_inicio || !semanas || semanas < 1) return null;
    return finDelPeriodo({ fecha_inicio, semanas });
  });

  readonly periodos = computed<PeriodoVista[]>(() =>
    [...this.contexto().periodos]
      .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))
      .map((p) => {
        const fin = finDelPeriodo(p);
        const hoy = this.hoy();
        return {
          ...p,
          fin,
          estado: hoy < p.fecha_inicio ? 'proximo' : hoy > fin ? 'terminado' : 'en_curso',
          semanaActual: semanaDelPeriodo(hoy, p)
        } as PeriodoVista;
      })
  );

  /** El semestre que se muestra en el resumen: el de hoy, o el que viene, o el último. */
  readonly vigente = computed(() => periodoVigente(this.contexto().periodos, this.hoy()));

  readonly semanas = computed<SemanaVista[]>(() => {
    const periodo = this.vigente();
    if (!periodo) return [];
    const dias = new Map(this.contexto().diasNoLectivos.map((d) => [d.fecha, d]));
    const hoy = this.hoy();

    return Array.from({ length: periodo.semanas }, (_, i) => {
      const desde = sumarDias(periodo.fecha_inicio, 7 * i);
      const hasta = sumarDias(desde, 6);
      const sinClases: DiaNoLectivo[] = [];
      for (let k = 0; k < 7; k++) {
        const fecha = sumarDias(desde, k);
        const d = dias.get(fecha);
        if (d && diaDeLaSemana(fecha) <= 5) sinClases.push(d);
      }
      const receso = sinClases.length >= 5;
      const detalle = sinClases.length ? `: ${sinClases.map((d) => `${d.nombre} (${fechaMuyCorta(d.fecha)})`).join(', ')}` : '';
      return {
        numero: i + 1,
        desde,
        actual: hoy >= desde && hoy <= hasta,
        pasada: hasta < hoy,
        receso,
        dias: sinClases,
        etiqueta: `Semana ${i + 1}, del ${fechaMuyCorta(desde)} al ${fechaMuyCorta(hasta)}${
          sinClases.length === 0 ? '' : receso ? ', sin clases toda la semana' : `, ${sinClases.length} ${sinClases.length === 1 ? 'día sin clases' : 'días sin clases'}`
        }${detalle}`
      };
    });
  });

  readonly textoSemanaActual = computed(() => {
    const periodo = this.vigente();
    if (!periodo) return '';
    const semana = semanaDelPeriodo(this.hoy(), periodo);
    if (semana) return `Hoy es la semana ${semana} de ${periodo.semanas}.`;
    return this.hoy() < periodo.fecha_inicio ? `Empieza el ${fechaCorta(periodo.fecha_inicio)}.` : `Terminó el ${fechaCorta(finDelPeriodo(periodo))}.`;
  });

  // ───────────── días sin clases ─────────────
  readonly dialogoDia = signal(false);
  readonly guardandoDia = signal(false);
  readonly errorDia = signal<string | null>(null);
  readonly cargandoFeriados = signal<number | null>(null);
  readonly soloSemestre = signal(false);

  readonly formDia = this.fb.nonNullable.group({
    tipo: ['feriado' as TipoDiaNoLectivo, [Validators.required]],
    nombre: ['', [Validators.required, Validators.maxLength(80)]],
    desde: ['', [Validators.required]],
    hasta: [''],
    omitirFinDeSemana: [true]
  });

  /** Clases regulares por día de la semana (1-7), para saber cuántas quita cada día sin clases. */
  private readonly clasesPorDiaSemana = computed(() => {
    const cuenta = new Map<number, number>();
    for (const b of this.bloques()) if (b.fecha === null) cuenta.set(b.dia_semana, (cuenta.get(b.dia_semana) ?? 0) + 1);
    return cuenta;
  });

  readonly diasVista = computed<DiaVista[]>(() => {
    const periodo = this.vigente();
    return this.contexto().diasNoLectivos.map((d) => ({
      ...d,
      enSemestre: enPeriodo(d.fecha, periodo),
      clasesQuitadas: this.clasesPorDiaSemana().get(diaDeLaSemana(d.fecha)) ?? 0
    }));
  });

  readonly diasPorMes = computed<MesDias[]>(() => {
    const soloSemestre = this.soloSemestre() && !!this.vigente();
    const meses = new Map<string, MesDias>();
    for (const d of [...this.diasVista()].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
      if (soloSemestre && !d.enSemestre) continue;
      const clave = d.fecha.slice(0, 7);
      if (!meses.has(clave)) {
        const { anio, mes } = anioMes(d.fecha);
        meses.set(clave, { clave, titulo: nombreDelMes(anio, mes), dias: [] });
      }
      meses.get(clave)!.dias.push(d);
    }
    return [...meses.values()];
  });

  readonly impacto = computed(() => {
    const dentro = this.diasVista().filter((d) => d.enSemestre);
    return { dias: dentro.length, clases: dentro.reduce((suma, d) => suma + d.clasesQuitadas, 0) };
  });

  readonly totalDias = computed(() => this.contexto().diasNoLectivos.length);

  // ───────────── asistencia mínima ─────────────
  readonly minimoActivo = signal(true);
  readonly minimoValor = signal<number | null>(70);
  readonly guardandoMinimo = signal(false);
  readonly edicionesMinimo = signal<ReadonlyMap<string, number | null>>(new Map());
  readonly guardandoFila = signal<ReadonlySet<string>>(new Set());

  readonly minimoInstitucion = computed(() => this.contexto().minimoInstitucion);
  readonly minimoCambiado = computed(() => {
    const guardado = this.minimoInstitucion();
    const actual = this.minimoActivo() ? this.minimoValor() : null;
    return actual !== guardado;
  });

  readonly tituloMinimo = computed(() => (this.terminologia.esEducativa() ? 'Asistencia mínima para aprobar' : 'Meta de asistencia'));

  readonly ejemploMinimo = computed(() => {
    const minimo = this.minimoActivo() ? this.minimoValor() : null;
    if (!minimo) return null;
    const faltas = ausenciasPermitidas(36, minimo);
    return this.terminologia.esEducativa()
      ? `Ejemplo: en una asignatura con 36 clases y un ${minimo} % exigido, un alumno puede faltar hasta ${faltas} veces.`
      : `Ejemplo: en un período con 36 jornadas y una meta de ${minimo} %, un empleado puede faltar hasta ${faltas} veces.`;
  });

  constructor() {
    this.cargar();
  }

  // ───────────── semestre: acciones ─────────────

  abrirNuevoPeriodo(): void {
    this.editandoPeriodo.set(null);
    this.errorPeriodo.set(null);
    this.formPeriodo.reset({ nombre: '', fecha_inicio: '', semanas: 18 });
    this.dialogoPeriodo.set(true);
  }

  abrirEditarPeriodo(periodo: PeriodoVista): void {
    this.editandoPeriodo.set(periodo);
    this.errorPeriodo.set(null);
    this.formPeriodo.reset({ nombre: periodo.nombre, fecha_inicio: periodo.fecha_inicio, semanas: periodo.semanas });
    this.dialogoPeriodo.set(true);
  }

  async guardarPeriodo(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (this.formPeriodo.invalid || !institucionId || this.guardandoPeriodo()) {
      this.formPeriodo.markAllAsTouched();
      return;
    }

    const editando = this.editandoPeriodo();
    this.guardandoPeriodo.set(true);
    this.errorPeriodo.set(null);
    try {
      await this.calendario.guardarPeriodo(this.formPeriodo.getRawValue(), institucionId, editando?.id);
    } catch (error) {
      this.guardandoPeriodo.set(false);
      this.errorPeriodo.set(this.calendario.mensajeDe(error));
      return;
    }
    this.guardandoPeriodo.set(false);
    this.dialogoPeriodo.set(false);
    this.toast.add({ severity: 'success', summary: editando ? 'Semestre actualizado' : 'Semestre creado' });
    await this.recargarContexto();
  }

  confirmarEliminarPeriodo(periodo: PeriodoVista): void {
    this.confirmacion.confirm({
      header: 'Eliminar semestre',
      message: `¿Eliminar "${periodo.nombre}"? Las asistencias registradas no se borran, pero sin semestre no se puede calcular el total de clases ni las faltas que le quedan a cada ${this.terminologia.miembro().toLowerCase()}.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Eliminar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      accept: async () => {
        try {
          await this.calendario.eliminarPeriodo(periodo.id);
        } catch (error) {
          this.toast.add({ severity: 'error', summary: 'No se pudo eliminar', detail: this.calendario.mensajeDe(error) });
          return;
        }
        this.toast.add({ severity: 'success', summary: 'Semestre eliminado' });
        await this.recargarContexto();
      }
    });
  }

  // ───────────── días sin clases: acciones ─────────────

  abrirNuevoDia(): void {
    this.errorDia.set(null);
    this.formDia.reset({ tipo: 'feriado', nombre: '', desde: '', hasta: '', omitirFinDeSemana: true });
    this.dialogoDia.set(true);
  }

  async guardarDia(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (this.formDia.invalid || !institucionId || this.guardandoDia()) {
      this.formDia.markAllAsTouched();
      return;
    }

    const { tipo, nombre, desde, hasta, omitirFinDeSemana } = this.formDia.getRawValue();
    const fin = hasta || desde;
    if (fin < desde) {
      this.errorDia.set('La fecha final no puede ser anterior a la inicial.');
      return;
    }

    const dias: NuevoDiaNoLectivo[] = [];
    for (let fecha = desde; fecha <= fin; fecha = sumarDias(fecha, 1)) {
      if (fin !== desde && omitirFinDeSemana && diaDeLaSemana(fecha) > 5) continue;
      dias.push({ fecha, nombre, tipo });
      if (dias.length > MAX_DIAS_POR_RANGO) break;
    }
    if (dias.length > MAX_DIAS_POR_RANGO) {
      this.errorDia.set(`Un rango puede tener hasta ${MAX_DIAS_POR_RANGO} días. Divídelo en dos.`);
      return;
    }
    if (dias.length === 0) {
      this.errorDia.set('El rango solo tiene sábados y domingos. Desmarca "Omitir sábados y domingos" si quieres incluirlos.');
      return;
    }

    this.guardandoDia.set(true);
    this.errorDia.set(null);
    let agregados = 0;
    try {
      agregados = await this.calendario.agregarDiasNoLectivos(dias, institucionId);
    } catch (error) {
      this.guardandoDia.set(false);
      this.errorDia.set(this.calendario.mensajeDe(error));
      return;
    }
    this.guardandoDia.set(false);
    this.dialogoDia.set(false);

    const yaEstaban = dias.length - agregados;
    this.toast.add({
      severity: agregados > 0 ? 'success' : 'info',
      summary: agregados === 1 ? 'Día agregado' : agregados > 0 ? `${agregados} días agregados` : 'No se agregó nada',
      detail: yaEstaban > 0 ? `${yaEstaban === 1 ? '1 día ya estaba cargado' : yaEstaban + ' días ya estaban cargados'} y se dejó como estaba.` : undefined
    });
    await this.recargarContexto();
  }

  async cargarFeriadosChile(anio: number): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId || this.cargandoFeriados() !== null) return;

    this.cargandoFeriados.set(anio);
    try {
      const nuevos = (FERIADOS_CHILE[anio] ?? []).map((f) => ({ fecha: f.fecha, nombre: f.nombre, tipo: 'feriado' as const }));
      const agregados = await this.calendario.agregarDiasNoLectivos(nuevos, institucionId);
      this.toast.add({
        severity: agregados > 0 ? 'success' : 'info',
        summary: agregados > 0 ? `${agregados} feriados de ${anio} cargados` : `Los feriados de ${anio} ya estaban cargados`,
        detail: agregados > 0 ? 'Revísalos con el calendario oficial por si hay cambios.' : undefined
      });
      await this.recargarContexto();
    } catch (error) {
      this.toast.add({ severity: 'error', summary: 'No se pudieron cargar', detail: this.calendario.mensajeDe(error) });
    } finally {
      this.cargandoFeriados.set(null);
    }
  }

  async quitarDia(dia: DiaVista): Promise<void> {
    try {
      await this.calendario.eliminarDiaNoLectivo(dia.id);
    } catch (error) {
      this.toast.add({ severity: 'error', summary: 'No se pudo quitar', detail: this.calendario.mensajeDe(error) });
      return;
    }
    this.toast.add({ severity: 'success', summary: `"${dia.nombre}" quitado` });
    await this.recargarContexto();
  }

  // ───────────── asistencia mínima: acciones ─────────────

  alternarMinimo(activo: boolean): void {
    this.minimoActivo.set(activo);
    if (activo && !this.minimoValor()) this.minimoValor.set(70);
  }

  async guardarMinimoInstitucion(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId || this.guardandoMinimo()) return;
    const valor = this.minimoActivo() ? this.minimoValor() : null;
    if (this.minimoActivo() && (!valor || valor < 1 || valor > 100)) {
      this.toast.add({ severity: 'warn', summary: 'Escribe un porcentaje entre 1 y 100' });
      return;
    }

    this.guardandoMinimo.set(true);
    try {
      await this.calendario.guardarMinimoInstitucion(institucionId, valor);
    } catch (error) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: this.calendario.mensajeDe(error) });
      this.guardandoMinimo.set(false);
      return;
    }
    this.guardandoMinimo.set(false);
    this.toast.add({ severity: 'success', summary: valor ? `${this.tituloMinimo()}: ${valor} %` : 'Ya no se exige un mínimo' });
    await this.recargarContexto();
  }

  valorMinimoAsignatura(a: AsignaturaFila): number | null {
    const ediciones = this.edicionesMinimo();
    return ediciones.has(a.id) ? (ediciones.get(a.id) ?? null) : a.asistencia_minima;
  }

  editarMinimoAsignatura(a: AsignaturaFila, valor: number | null): void {
    const mapa = new Map(this.edicionesMinimo());
    if ((valor ?? null) === a.asistencia_minima) mapa.delete(a.id);
    else mapa.set(a.id, valor ?? null);
    this.edicionesMinimo.set(mapa);
  }

  filaCambiada(a: AsignaturaFila): boolean {
    return this.edicionesMinimo().has(a.id);
  }

  async guardarMinimoAsignatura(a: AsignaturaFila): Promise<void> {
    if (this.guardandoFila().has(a.id)) return;
    const valor = this.valorMinimoAsignatura(a);
    if (valor !== null && (valor < 1 || valor > 100)) {
      this.toast.add({ severity: 'warn', summary: 'Escribe un porcentaje entre 1 y 100, o déjalo vacío' });
      return;
    }

    this.marcarFila(a.id, true);
    try {
      await this.calendario.guardarMinimoAsignatura(a.id, valor);
    } catch (error) {
      this.toast.add({ severity: 'error', summary: `No se pudo guardar ${a.nombre}`, detail: this.calendario.mensajeDe(error) });
      this.marcarFila(a.id, false);
      return;
    }
    this.asignaturas.update((lista) => lista.map((x) => (x.id === a.id ? { ...x, asistencia_minima: valor } : x)));
    const mapa = new Map(this.edicionesMinimo());
    mapa.delete(a.id);
    this.edicionesMinimo.set(mapa);
    this.marcarFila(a.id, false);
    this.toast.add({
      severity: 'success',
      summary: valor ? `${a.grupo} — ${a.nombre}: ${valor} %` : `${a.grupo} — ${a.nombre}: usa el mínimo de la institución`
    });
  }

  quitarMinimoAsignatura(a: AsignaturaFila): void {
    this.editarMinimoAsignatura(a, null);
    this.guardarMinimoAsignatura(a);
  }

  // ───────────── apoyo de la plantilla ─────────────

  fechaCorta(fecha: string): string {
    return fechaCorta(fecha);
  }

  fechaMuyCorta(fecha: string): string {
    return fechaMuyCorta(fecha);
  }

  textoEstado(periodo: PeriodoVista): string {
    if (periodo.estado === 'en_curso') return periodo.semanaActual ? `En curso · semana ${periodo.semanaActual} de ${periodo.semanas}` : 'En curso';
    return periodo.estado === 'proximo' ? 'Próximo' : 'Terminado';
  }

  private marcarFila(id: string, guardando: boolean): void {
    const conjunto = new Set(this.guardandoFila());
    if (guardando) conjunto.add(id);
    else conjunto.delete(id);
    this.guardandoFila.set(conjunto);
  }

  private async recargarContexto(): Promise<void> {
    try {
      const contexto = await this.calendario.cargarContexto(this.auth.currentUser()?.institucion_id ?? null);
      this.contexto.set(contexto);
      this.sincronizarMinimo();
    } catch (error) {
      this.errorCarga.set(this.calendario.mensajeDe(error));
    }
  }

  private sincronizarMinimo(): void {
    const minimo = this.contexto().minimoInstitucion;
    this.minimoActivo.set(minimo !== null);
    this.minimoValor.set(minimo ?? 70);
  }

  private async cargar(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId) {
      this.cargando.set(false);
      return;
    }

    try {
      this.contexto.set(await this.calendario.cargarContexto(institucionId));
    } catch (error) {
      this.errorCarga.set(this.calendario.mensajeDe(error));
    }
    this.sincronizarMinimo();
    this.soloSemestre.set(!!this.vigente());

    // el horario y las asignaturas solo sirven para mostrar cuántas clases quita cada día y para los mínimos propios
    try {
      this.bloques.set(await this.horarios.cargar());
    } catch {
      this.bloques.set([]);
    }

    const { data } = await this.supabase
      .from('asignaturas')
      .select('id, nombre, grupo_id, asistencia_minima, grupo:grupos(nombre)')
      .eq('institucion_id', institucionId)
      .eq('activo', true)
      .order('nombre');
    this.asignaturas.set(
      ((data ?? []) as Record<string, unknown>[])
        .map((a) => ({
          id: a['id'] as string,
          nombre: a['nombre'] as string,
          grupo_id: a['grupo_id'] as string,
          grupo: ((a['grupo'] as { nombre?: string } | null)?.nombre ?? '') as string,
          asistencia_minima: (a['asistencia_minima'] as number | null | undefined) ?? null
        }))
        .sort((x, y) => x.grupo.localeCompare(y.grupo) || x.nombre.localeCompare(y.nombre))
    );

    this.cargando.set(false);
  }
}
