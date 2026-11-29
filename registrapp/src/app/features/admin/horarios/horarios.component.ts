import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService, type NuevoBloque } from '../../../core/services/horario.service';
import { CargaMasivaHorariosComponent } from './carga-masiva-horarios.component';
import { CalendarioHorarioComponent } from '../../../shared/components/calendario-horario/calendario-horario.component';
import { CONTEXTO_VACIO, CalendarioAcademicoService, type ContextoCalendario } from '../../../core/services/calendario-academico.service';
import { periodoVigente } from '../../../core/utils/calendario';
import type { BloqueDetallado } from '../../../core/models/models';
import { DIAS_SEMANA, ahoraDelHorario, aMinutos, bloquesChocan, diaDeLaSemana, formatoHora, momentoEnSantiago } from '../../../core/utils/horario';

interface GrupoSimple {
  id: string;
  nombre: string;
  responsable_id: string | null;
}

interface AsignaturaSimple {
  id: string;
  nombre: string;
  grupo_id: string;
  responsable_id: string | null;
}

interface Persona {
  id: string;
  nombre_completo: string;
}

/** Algo que se puede poner en el horario: una asignatura de un curso, o (en empresas) la jornada de un departamento. */
interface OpcionBloque {
  valor: string;
  etiqueta: string;
  grupoId: string;
  asignaturaId: string | null;
  responsableId: string | null;
}

type Vista = 'grupo' | 'responsable';

@Component({
  selector: 'app-horarios',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule, DialogModule, ButtonModule, InputTextModule, SelectModule, MessageModule, CalendarioHorarioComponent, CargaMasivaHorariosComponent],
  templateUrl: './horarios.component.html',
  styleUrl: './horarios.component.scss'
})
export class HorariosComponent {
  private readonly fb = inject(FormBuilder);
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly calendario = inject(CalendarioAcademicoService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  readonly terminologia = inject(TerminologiaService);

  readonly dias = DIAS_SEMANA;

  readonly cargando = signal(true);
  readonly errorCarga = signal<string | null>(null);
  readonly bloques = signal<BloqueDetallado[]>([]);
  readonly grupos = signal<GrupoSimple[]>([]);
  readonly asignaturas = signal<AsignaturaSimple[]>([]);
  readonly responsables = signal<Persona[]>([]);
  /** Semestre, feriados y planificación: lo que rodea al horario en el calendario. */
  readonly contexto = signal<ContextoCalendario>(CONTEXTO_VACIO);
  readonly periodo = computed(() => periodoVigente(this.contexto().periodos, momentoEnSantiago(ahoraDelHorario()).fecha));

  readonly vista = signal<Vista>('grupo');
  readonly grupoId = signal<string | null>(null);
  readonly responsableId = signal<string | null>(null);

  readonly mostrarCarga = signal(false);
  readonly mostrarDialogo = signal(false);
  readonly editando = signal<BloqueDetallado | null>(null);
  readonly guardando = signal(false);
  readonly errorDialogo = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    opcion: ['' as string | null, [Validators.required]],
    dia_semana: [1, [Validators.required]],
    hora_inicio: ['08:00', [Validators.required]],
    hora_fin: ['09:30', [Validators.required]],
    sala: ['', [Validators.maxLength(40)]],
    fecha: ['' as string | null]
  });

  /** Lo que se está mirando: las clases de un curso, o las de una persona. */
  readonly bloquesVisibles = computed(() => {
    if (this.vista() === 'grupo') return this.bloques().filter((b) => b.grupo_id === this.grupoId());
    return this.bloques().filter((b) => b.responsable_id === this.responsableId());
  });

  readonly hayEleccion = computed(() => (this.vista() === 'grupo' ? !!this.grupoId() : !!this.responsableId()));

  /** Opciones del selector de la derecha, según la vista. */
  readonly opcionesEntidad = computed(() =>
    this.vista() === 'grupo'
      ? this.grupos().map((g) => ({ id: g.id, nombre: g.nombre }))
      : this.responsables().map((r) => ({ id: r.id, nombre: r.nombre_completo }))
  );

  readonly entidadElegida = computed(() => (this.vista() === 'grupo' ? this.grupoId() : this.responsableId()));

  /** Lo que se puede agendar en la vista actual. */
  readonly opcionesBloque = computed<OpcionBloque[]>(() => {
    const porGrupo = this.vista() === 'grupo';
    const grupoNombre = (id: string) => this.grupos().find((g) => g.id === id)?.nombre ?? '';
    const nombreResponsable = (id: string | null) => this.responsables().find((r) => r.id === id)?.nombre_completo ?? null;

    if (this.terminologia.esEducativa()) {
      return this.asignaturas()
        .filter((a) => (porGrupo ? a.grupo_id === this.grupoId() : a.responsable_id === this.responsableId()))
        .map((a) => ({
          valor: a.id,
          etiqueta: porGrupo ? `${a.nombre}${nombreResponsable(a.responsable_id) ? ' · ' + nombreResponsable(a.responsable_id) : ''}` : `${grupoNombre(a.grupo_id)} — ${a.nombre}`,
          grupoId: a.grupo_id,
          asignaturaId: a.id,
          responsableId: a.responsable_id
        }))
        .sort((x, y) => x.etiqueta.localeCompare(y.etiqueta));
    }

    return this.grupos()
      .filter((g) => (porGrupo ? g.id === this.grupoId() : g.responsable_id === this.responsableId()))
      .map((g) => ({ valor: g.id, etiqueta: g.nombre, grupoId: g.id, asignaturaId: null, responsableId: g.responsable_id }));
  });

  readonly textoVacio = computed(() => {
    if (this.grupos().length === 0) return `Primero crea un ${this.terminologia.grupo().toLowerCase()} en la sección ${this.terminologia.grupos()}.`;
    if (!this.hayEleccion()) return '';
    if (this.opcionesBloque().length === 0) {
      return this.terminologia.esEducativa()
        ? this.vista() === 'grupo'
          ? 'Este curso todavía no tiene asignaturas. Créalas en la sección Cursos para poder armar su horario.'
          : 'Este profesor todavía no tiene asignaturas a cargo. Asígnalas en la sección Cursos.'
        : 'Este jefe de área todavía no tiene departamentos a cargo. Asígnalo en la sección Departamentos.';
    }
    return '';
  });

  constructor() {
    this.cargar();
  }

  /** Después de una carga masiva se vuelve a leer todo: pueden haber aparecido asignaturas y profesores nuevos. */
  async alCargarMasivo(): Promise<void> {
    await this.cargar();
  }

  cambiarVista(vista: Vista): void {
    this.vista.set(vista);
    this.elegirPrimero();
  }

  elegirEntidad(id: string | null): void {
    if (this.vista() === 'grupo') this.grupoId.set(id);
    else this.responsableId.set(id);
  }

  abrirNuevo(dia = 1): void {
    this.editando.set(null);
    this.errorDialogo.set(null);
    const opciones = this.opcionesBloque();
    this.form.reset({
      opcion: opciones.length === 1 ? opciones[0].valor : null,
      dia_semana: dia,
      hora_inicio: this.siguienteHoraLibre(dia),
      hora_fin: '',
      sala: '',
      fecha: null
    });
    this.alCambiarInicio();
    this.mostrarDialogo.set(true);
  }

  abrirEditar(bloque: BloqueDetallado): void {
    this.editando.set(bloque);
    this.errorDialogo.set(null);
    this.form.reset({
      opcion: bloque.asignatura_id ?? bloque.grupo_id,
      dia_semana: bloque.dia_semana,
      hora_inicio: formatoHora(bloque.hora_inicio),
      hora_fin: formatoHora(bloque.hora_fin),
      sala: bloque.sala ?? '',
      fecha: bloque.fecha
    });
    this.mostrarDialogo.set(true);
  }

  /** Al elegir la hora de inicio se propone un bloque de 90 minutos (dos módulos de 45), que se puede cambiar. */
  alCambiarInicio(): void {
    const { hora_inicio, hora_fin } = this.form.getRawValue();
    if (!hora_inicio) return;
    if (!hora_fin || aMinutos(hora_fin) <= aMinutos(hora_inicio)) {
      const fin = Math.min(aMinutos(hora_inicio) + 90, 23 * 60 + 55);
      this.form.patchValue({ hora_fin: `${String(Math.floor(fin / 60)).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}` });
    }
  }

  async guardar(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (this.form.invalid || !institucionId || this.guardando()) {
      this.form.markAllAsTouched();
      return;
    }

    const valores = this.form.getRawValue();
    const opcion = this.opcionesBloque().find((o) => o.valor === valores.opcion);
    const editando = this.editando();

    if (!opcion && !editando) {
      this.errorDialogo.set('Elige qué se dicta en este bloque.');
      return;
    }
    if (aMinutos(valores.hora_fin) <= aMinutos(valores.hora_inicio)) {
      this.errorDialogo.set('La hora de término tiene que ser posterior a la de inicio.');
      return;
    }

    const grupoId = opcion?.grupoId ?? editando!.grupo_id;
    const asignaturaId = opcion ? opcion.asignaturaId : editando!.asignatura_id;
    const responsableId = opcion ? opcion.responsableId : editando!.responsable_id;
    const fecha = valores.fecha || null;
    const diaSemana = fecha ? diaDeLaSemana(fecha) : valores.dia_semana;

    const candidato = { dia_semana: diaSemana, fecha, hora_inicio: valores.hora_inicio, hora_fin: valores.hora_fin };
    const choque = this.buscarChoque(candidato, grupoId, responsableId, editando?.id ?? null);
    if (choque) {
      this.errorDialogo.set(choque);
      return;
    }

    const datos: NuevoBloque = {
      grupo_id: grupoId,
      asignatura_id: asignaturaId,
      dia_semana: diaSemana,
      hora_inicio: valores.hora_inicio,
      hora_fin: valores.hora_fin,
      sala: valores.sala.trim() || null,
      fecha
    };

    this.guardando.set(true);
    this.errorDialogo.set(null);

    try {
      if (editando) await this.horarios.actualizar(editando.id, datos);
      else await this.horarios.crear(datos, institucionId);
    } catch (error) {
      this.guardando.set(false);
      this.errorDialogo.set(this.horarios.mensajeDe(error));
      return;
    }

    this.guardando.set(false);
    this.mostrarDialogo.set(false);
    this.toast.add({ severity: 'success', summary: editando ? 'Bloque actualizado' : 'Bloque agregado' });
    await this.recargarBloques();
  }

  confirmarEliminar(): void {
    const bloque = this.editando();
    if (!bloque) return;
    this.confirmacion.confirm({
      header: 'Quitar del horario',
      message: `¿Quitar "${bloque.asignatura ?? bloque.grupo}" del ${this.dias[bloque.dia_semana - 1].largo.toLowerCase()} (${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)})? Las asistencias ya registradas no se borran.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Quitar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      accept: () => this.eliminar(bloque)
    });
  }

  private async eliminar(bloque: BloqueDetallado): Promise<void> {
    try {
      await this.horarios.eliminar(bloque.id);
    } catch (error) {
      this.errorDialogo.set(this.horarios.mensajeDe(error));
      return;
    }
    this.mostrarDialogo.set(false);
    this.toast.add({ severity: 'success', summary: 'Bloque quitado' });
    await this.recargarBloques();
  }

  /** Mismo criterio que la base de datos, pero con un mensaje que dice con qué choca. */
  private buscarChoque(
    candidato: Pick<BloqueDetallado, 'dia_semana' | 'fecha' | 'hora_inicio' | 'hora_fin'>,
    grupoId: string,
    responsableId: string | null,
    ignorarId: string | null
  ): string | null {
    const otros = this.bloques().filter((b) => b.id !== ignorarId && bloquesChocan(b, candidato));
    const rango = (b: BloqueDetallado) => `de ${formatoHora(b.hora_inicio)} a ${formatoHora(b.hora_fin)}`;
    const nombre = (b: BloqueDetallado) => b.asignatura ?? b.grupo;

    const delCurso = otros.find((b) => b.grupo_id === grupoId);
    if (delCurso) return `Ese ${this.terminologia.grupo().toLowerCase()} ya tiene ${nombre(delCurso)} ${rango(delCurso)} ese día.`;

    const delResponsable = responsableId ? otros.find((b) => b.responsable_id === responsableId) : null;
    if (delResponsable) {
      const quien = delResponsable.responsable ?? this.terminologia.responsable().toLowerCase();
      return `${quien} ya tiene ${nombre(delResponsable)} (${delResponsable.grupo}) ${rango(delResponsable)} ese día.`;
    }
    return null;
  }

  /** Propone empezar justo cuando termina la última clase de ese día en la vista actual (o a las 08:00). */
  private siguienteHoraLibre(dia: number): string {
    const delDia = this.bloquesVisibles().filter((b) => b.fecha === null && b.dia_semana === dia);
    if (delDia.length === 0) return '08:00';
    const fin = Math.max(...delDia.map((b) => aMinutos(b.hora_fin)));
    if (fin >= 22 * 60) return '08:00';
    return `${String(Math.floor(fin / 60)).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}`;
  }

  private elegirPrimero(): void {
    if (this.vista() === 'grupo' && !this.grupoId()) this.grupoId.set(this.grupos()[0]?.id ?? null);
    if (this.vista() === 'responsable' && !this.responsableId()) this.responsableId.set(this.responsables()[0]?.id ?? null);
  }

  private async recargarBloques(): Promise<void> {
    try {
      this.bloques.set(await this.horarios.cargar());
    } catch (error) {
      this.errorCarga.set(this.horarios.mensajeDe(error));
    }
  }

  private async cargar(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId) {
      this.cargando.set(false);
      return;
    }

    const [grupos, asignaturas, responsables] = await Promise.all([
      this.supabase.from('grupos').select('id, nombre, responsable_id').eq('institucion_id', institucionId).eq('activo', true).order('nombre'),
      this.supabase.from('asignaturas').select('id, nombre, grupo_id, responsable_id').eq('institucion_id', institucionId).eq('activo', true).order('nombre'),
      this.supabase.from('usuarios').select('id, nombre_completo').eq('institucion_id', institucionId).eq('rol', 'responsable').eq('activo', true).order('nombre_completo')
    ]);

    this.grupos.set((grupos.data ?? []) as GrupoSimple[]);
    this.asignaturas.set((asignaturas.data ?? []) as AsignaturaSimple[]);
    this.responsables.set((responsables.data ?? []) as Persona[]);
    this.elegirPrimero();
    await this.recargarBloques();
    // el calendario es un extra: si falla, el horario se ve igual, sin feriados ni semestre
    this.contexto.set(await this.calendario.cargarContexto(institucionId).catch(() => CONTEXTO_VACIO));
    this.cargando.set(false);
  }
}
