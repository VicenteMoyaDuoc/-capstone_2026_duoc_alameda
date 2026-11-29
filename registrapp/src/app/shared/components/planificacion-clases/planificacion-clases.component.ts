import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SelectorClaseComponent } from '../selector-clase/selector-clase.component';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService } from '../../../core/services/horario.service';
import { CONTEXTO_VACIO, CalendarioAcademicoService, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import type { BloqueDetallado, PeriodoAcademico, TipoPlanificacion } from '../../../core/models/models';
import { fechaMuyCorta, finDelPeriodo, lunesDe, periodoVigente, ROTULO_TIPO_DIA } from '../../../core/utils/calendario';
import { DIAS_SEMANA, ahoraDelHorario, estadoDelHorario, momentoEnSantiago, sumarDias } from '../../../core/utils/horario';
import {
  DETALLE_MAX,
  TEMA_MAX,
  TIPOS_PLANIFICACION,
  contarPlanificadas,
  copiasEntreSecciones,
  esEditable,
  filasDePlanificacion,
  hayCambio,
  opcionesDePlanificacion,
  seccionesHermanas,
  valoresDe,
  type FilaCopiable,
  type FilaPlanificacion,
  type OpcionPlanificacion,
  type ValoresPlan
} from '../../../core/utils/planificacion';

const CLAVE_AYUDA = 'rp.planificacion.ayuda';

/** Lo escrito en una fila y todavía sin guardar. */
interface Borrador {
  grupoId: string;
  asignaturaId: string | null;
  fecha: string;
  valores: ValoresPlan;
}

interface FilaVista {
  fila: FilaPlanificacion;
  key: string;
  valores: ValoresPlan;
  /** Hay algo escrito que falta guardar. */
  porGuardar: boolean;
  error: string | null;
  esHoy: boolean;
  abierto: boolean;
  /** Texto de la cabecera de semana si esta fila es la primera de su semana. */
  cabecera: string | null;
  rotuloNoLectivo: string | null;
}

/**
 * Planificación del semestre: una fila por cada día con clase de una asignatura (o departamento), donde se
 * escribe qué se va a hacer (tema, actividad o evaluación). La usan el administrador y el responsable de la
 * clase; la base de datos decide qué clases ve y edita cada uno.
 */
@Component({
  selector: 'app-planificacion-clases',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, SelectModule, MessageModule, SelectorClaseComponent],
  templateUrl: './planificacion-clases.component.html',
  styleUrl: './planificacion-clases.component.scss'
})
export class PlanificacionClasesComponent {
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  readonly terminologia = inject(TerminologiaService);

  readonly tipos = TIPOS_PLANIFICACION;
  readonly temaMax = TEMA_MAX;
  readonly detalleMax = DETALLE_MAX;

  readonly cargando = signal(true);
  readonly errorCarga = signal<string | null>(null);
  readonly guardando = signal(false);

  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly contexto = signal<ContextoCalendario>(CONTEXTO_VACIO);

  readonly claveElegida = signal<string | null>(null);
  readonly periodoElegido = signal<string | null>(null);
  readonly soloSinPlanificar = signal(false);
  readonly desdeEstaSemana = signal(true);

  /** Lo escrito sin guardar, de todas las clases (así no se pierde al cambiar de clase). */
  readonly borradores = signal<ReadonlyMap<string, Borrador>>(new Map());
  readonly errores = signal<ReadonlyMap<string, string>>(new Map());
  readonly detallesAbiertos = signal<ReadonlySet<string>>(new Set());

  readonly hoy = signal(momentoEnSantiago(ahoraDelHorario()).fecha);

  /** La guía de uso se muestra abierta hasta que la persona la cierra (queda recordado en este navegador). */
  readonly ayudaAbierta = signal(this.ayudaGuardada() !== 'cerrada');

  readonly esAdministrador = computed(() => this.auth.currentUser()?.rol === 'administrador');

  readonly opciones = computed(() => opcionesDePlanificacion(this.bloques()));
  readonly opcion = computed<OpcionPlanificacion | null>(() => this.opciones().find((o) => o.clave === this.claveElegida()) ?? null);

  readonly periodos = computed(() => this.contexto().periodos);
  readonly periodo = computed<PeriodoAcademico | null>(() => this.periodos().find((p) => p.id === this.periodoElegido()) ?? null);
  readonly opcionesPeriodo = computed(() => this.periodos().map((p) => ({ id: p.id, nombre: `${p.nombre} (${fechaMuyCorta(p.fecha_inicio)} – ${fechaMuyCorta(finDelPeriodo(p))})` })));

  /** Los días con clase del período para la clase elegida, tal como están guardados. */
  readonly filas = computed<FilaPlanificacion[]>(() => {
    const opcion = this.opcion();
    const periodo = this.periodo();
    if (!opcion || !periodo) return [];
    return filasDePlanificacion(this.bloques(), periodo, this.contexto().diasNoLectivos, this.contexto().planificaciones, opcion.grupoId, opcion.asignaturaId);
  });

  private temaEfectivo(fila: FilaPlanificacion): string {
    const opcion = this.opcion();
    if (!opcion) return '';
    return this.borradores().get(this.llave(opcion.clave, fila.fecha))?.valores.tema ?? fila.plan?.tema ?? '';
  }

  readonly avance = computed(() => contarPlanificadas(this.filas(), (f) => this.temaEfectivo(f)));
  readonly porcentajeAvance = computed(() => (this.avance().total ? Math.round((100 * this.avance().planificadas) / this.avance().total) : 0));

  /** Lo que se muestra, con los filtros aplicados. */
  readonly vistas = computed<FilaVista[]>(() => {
    const opcion = this.opcion();
    const periodo = this.periodo();
    if (!opcion || !periodo) return [];

    const desde = this.desdeEstaSemana() ? lunesDe(this.hoy()) : null;
    const soloSin = this.soloSinPlanificar();
    const borradores = this.borradores();
    const errores = this.errores();
    const abiertos = this.detallesAbiertos();

    const resultado: FilaVista[] = [];
    let semanaAnterior: number | null = null;

    for (const fila of this.filas()) {
      if (desde && fila.fecha < desde) continue;
      const key = this.llave(opcion.clave, fila.fecha);
      const borrador = borradores.get(key);
      const valores = borrador?.valores ?? valoresDe(fila.plan);
      // el filtro mira lo guardado, no lo que se está escribiendo: la fila no debe desaparecer mientras se teclea
      if (soloSin && (!esEditable(fila) || fila.sinHorario || (fila.plan?.tema ?? '').trim() !== '')) continue;

      let cabecera: string | null = null;
      if (fila.semana !== semanaAnterior) {
        semanaAnterior = fila.semana;
        cabecera = fila.semana ? `Semana ${fila.semana} de ${periodo.semanas} · desde el ${fechaMuyCorta(sumarDias(periodo.fecha_inicio, 7 * (fila.semana - 1)))}` : null;
      }

      resultado.push({
        fila,
        key,
        valores,
        porGuardar: !!borrador && hayCambio(fila.plan, borrador.valores),
        error: errores.get(key) ?? null,
        esHoy: fila.fecha === this.hoy(),
        abierto: abiertos.has(key) || valores.detalle.trim() !== '',
        cabecera,
        rotuloNoLectivo: fila.noLectivo ? ROTULO_TIPO_DIA[fila.noLectivo.tipo] : null
      });
    }
    return resultado;
  });

  /** Cambios por guardar en todas las clases. */
  readonly pendientes = computed(() => this.listaPendientes().length);

  readonly hermanas = computed(() => {
    const opcion = this.opcion();
    return opcion ? seccionesHermanas(this.opciones(), opcion) : [];
  });

  readonly textoHermanas = computed(() => this.hermanas().map((h) => h.grupo).join(', '));

  constructor() {
    this.cargar();
  }

  // ───────────────────────── elecciones ─────────────────────────

  elegirClase(clave: string | null): void {
    this.claveElegida.set(clave);
  }

  alternarAyuda(): void {
    const abierta = !this.ayudaAbierta();
    this.ayudaAbierta.set(abierta);
    try {
      localStorage.setItem(CLAVE_AYUDA, abierta ? 'abierta' : 'cerrada');
    } catch {
      // sin almacenamiento, la guía simplemente vuelve a mostrarse abierta la próxima vez
    }
  }

  private ayudaGuardada(): string | null {
    try {
      return localStorage.getItem(CLAVE_AYUDA);
    } catch {
      return null;
    }
  }

  elegirPeriodo(id: string | null): void {
    this.periodoElegido.set(id);
  }

  // ───────────────────────── edición ─────────────────────────

  cambiar(vista: FilaVista, campo: keyof ValoresPlan, valor: string): void {
    const opcion = this.opcion();
    if (!opcion) return;
    const siguiente: ValoresPlan = { ...vista.valores, [campo]: campo === 'tipo' ? (valor as TipoPlanificacion) : valor };
    const base = valoresDe(vista.fila.plan);
    const igual = base.tipo === siguiente.tipo && base.tema === siguiente.tema && base.detalle === siguiente.detalle;

    const mapa = new Map(this.borradores());
    if (igual) mapa.delete(vista.key);
    else mapa.set(vista.key, { grupoId: opcion.grupoId, asignaturaId: opcion.asignaturaId, fecha: vista.fila.fecha, valores: siguiente });
    this.borradores.set(mapa);

    if (this.errores().has(vista.key)) {
      const errores = new Map(this.errores());
      errores.delete(vista.key);
      this.errores.set(errores);
    }
  }

  alternarDetalle(vista: FilaVista): void {
    const abiertos = new Set(this.detallesAbiertos());
    if (abiertos.has(vista.key)) abiertos.delete(vista.key);
    else abiertos.add(vista.key);
    this.detallesAbiertos.set(abiertos);
  }

  confirmarDescartar(): void {
    this.confirmacion.confirm({
      header: 'Descartar cambios',
      message: `¿Descartar los ${this.pendientes()} cambios sin guardar? Se vuelve a lo último que se guardó.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Descartar',
      rejectLabel: 'Seguir editando',
      acceptButtonProps: { severity: 'danger' },
      accept: () => {
        this.borradores.set(new Map());
        this.errores.set(new Map());
      }
    });
  }

  async guardar(): Promise<void> {
    const usuario = this.auth.currentUser();
    const institucionId = usuario?.institucion_id;
    const pendientes = this.listaPendientes();
    if (!institucionId || pendientes.length === 0 || this.guardando()) return;

    this.guardando.set(true);
    const borradores = new Map(this.borradores());
    const errores = new Map<string, string>();
    let guardados = 0;

    for (const [key, borrador] of pendientes) {
      const existente = this.contexto().planificaciones.find(
        (p) => p.grupo_id === borrador.grupoId && (p.asignatura_id ?? null) === borrador.asignaturaId && p.fecha === borrador.fecha
      );
      try {
        if (borrador.valores.tema.trim() === '') {
          if (existente) await this.calendario.eliminarPlanificacion(existente.id);
        } else {
          await this.calendario.guardarPlanificacion(
            {
              id: existente?.id,
              grupo_id: borrador.grupoId,
              asignatura_id: borrador.asignaturaId,
              fecha: borrador.fecha,
              tipo: borrador.valores.tipo,
              tema: borrador.valores.tema,
              detalle: borrador.valores.detalle
            },
            institucionId,
            usuario?.id ?? null
          );
        }
        borradores.delete(key);
        guardados++;
      } catch (error) {
        errores.set(key, this.calendario.mensajeDe(error));
      }
    }

    // los borradores que no cambian nada respecto de lo guardado ya no tienen sentido
    this.borradores.set(borradores);
    this.errores.set(errores);
    await this.recargarContexto();
    this.guardando.set(false);

    if (errores.size === 0) {
      this.toast.add({ severity: 'success', summary: guardados === 1 ? 'Planificación guardada' : `${guardados} cambios guardados` });
    } else {
      this.toast.add({
        severity: 'warn',
        summary: `${errores.size} ${errores.size === 1 ? 'cambio no se pudo guardar' : 'cambios no se pudieron guardar'}`,
        detail: guardados > 0 ? `Se guardaron ${guardados}. Revisa los avisos en rojo.` : 'Revisa los avisos en rojo.'
      });
    }
  }

  // ───────────────────────── copiar a las otras secciones ─────────────────────────

  copiarAHermanas(): void {
    const opcion = this.opcion();
    const periodo = this.periodo();
    if (!opcion || !periodo) return;

    const origen = this.copiables(opcion, periodo);
    const porSeccion = this.hermanas().map((hermana) => {
      const destino = this.copiables(hermana, periodo);
      return { hermana, copias: copiasEntreSecciones(origen, destino) };
    });
    const total = porSeccion.reduce((suma, s) => suma + s.copias.length, 0);

    if (total === 0) {
      this.toast.add({
        severity: 'info',
        summary: 'No hay nada que copiar',
        detail: 'Esta planificación no tiene temas, o las otras secciones ya tienen escrito lo que le corresponde.'
      });
      return;
    }

    const resumen = porSeccion.filter((s) => s.copias.length > 0).map((s) => `${s.hermana.grupo} (${s.copias.length})`).join(', ');
    this.confirmacion.confirm({
      header: `Copiar a mis otras secciones de ${opcion.nombre}`,
      message: `Se copiarán ${total} ${total === 1 ? 'clase' : 'clases'}: ${resumen}. La n-ésima clase de ${opcion.grupo} va a la n-ésima clase de cada sección, y solo donde todavía no hay nada escrito. Quedan como cambios sin guardar para que los revises.`,
      icon: 'pi pi-copy',
      acceptLabel: 'Copiar',
      rejectLabel: 'Cancelar',
      accept: () => this.aplicarCopias(porSeccion.map((s) => ({ hermana: s.hermana, copias: s.copias })), total)
    });
  }

  private aplicarCopias(porSeccion: { hermana: OpcionPlanificacion; copias: { fecha: string; valores: ValoresPlan }[] }[], total: number): void {
    const mapa = new Map(this.borradores());
    for (const { hermana, copias } of porSeccion) {
      for (const copia of copias) {
        mapa.set(this.llave(hermana.clave, copia.fecha), {
          grupoId: hermana.grupoId,
          asignaturaId: hermana.asignaturaId,
          fecha: copia.fecha,
          valores: copia.valores
        });
      }
    }
    this.borradores.set(mapa);
    this.toast.add({ severity: 'success', summary: `${total} ${total === 1 ? 'clase copiada' : 'clases copiadas'}`, detail: 'Revisa y usa «Guardar cambios».' });
  }

  /** Las filas de una clase en forma de "lo escrito o planificado", listas para copiar. */
  private copiables(opcion: OpcionPlanificacion, periodo: PeriodoAcademico): FilaCopiable[] {
    const filas = filasDePlanificacion(this.bloques(), periodo, this.contexto().diasNoLectivos, this.contexto().planificaciones, opcion.grupoId, opcion.asignaturaId);
    const borradores = this.borradores();
    return filas
      .filter((f) => !f.sinHorario)
      .map((f) => ({
        fecha: f.fecha,
        editable: esEditable(f),
        valores: borradores.get(this.llave(opcion.clave, f.fecha))?.valores ?? (f.plan ? valoresDe(f.plan) : null)
      }));
  }

  // ───────────────────────── apoyo de la plantilla ─────────────────────────

  diaCorto(dia: number): string {
    return DIAS_SEMANA[dia - 1].corto;
  }

  fechaCorta(fecha: string): string {
    return fechaMuyCorta(fecha);
  }

  /** El nombre de la clase con las palabras del tipo de institución, para los textos de ayuda. */
  get nombreClase(): string {
    return this.terminologia.esEducativa() ? 'clase' : 'jornada';
  }

  private llave(clave: string, fecha: string): string {
    return `${clave}|${fecha}`;
  }

  private listaPendientes(): [string, Borrador][] {
    const planes = this.contexto().planificaciones;
    return [...this.borradores().entries()].filter(([, b]) => {
      const guardada = planes.find((p) => p.grupo_id === b.grupoId && (p.asignatura_id ?? null) === b.asignaturaId && p.fecha === b.fecha) ?? null;
      return hayCambio(guardada, b.valores);
    });
  }

  private async recargarContexto(): Promise<void> {
    try {
      this.contexto.set(await this.calendario.cargarContexto(this.auth.currentUser()?.institucion_id ?? null));
    } catch (error) {
      this.errorCarga.set(this.calendario.mensajeDe(error));
    }
  }

  private async cargar(): Promise<void> {
    try {
      const [bloques, contexto] = await Promise.all([this.horarios.cargar(), this.calendario.cargarContexto(this.auth.currentUser()?.institucion_id ?? null)]);
      this.bloques.set(bloques);
      this.contexto.set(contexto);
    } catch (error) {
      this.errorCarga.set(this.calendario.mensajeDe(error));
      this.cargando.set(false);
      return;
    }

    this.periodoElegido.set(periodoVigente(this.contexto().periodos, this.hoy())?.id ?? null);

    // se parte por la clase que toca ahora (o la que sigue), que es lo que más probablemente se quiere planificar
    const estado = estadoDelHorario(this.bloques(), momentoEnSantiago(ahoraDelHorario()));
    const bloque = estado.actual ?? estado.siguiente?.bloque ?? null;
    const sugerida = bloque ? this.opciones().find((o) => o.grupoId === bloque.grupo_id && o.asignaturaId === bloque.asignatura_id) : null;
    this.claveElegida.set(sugerida?.clave ?? this.opciones()[0]?.clave ?? null);

    this.cargando.set(false);
  }
}
