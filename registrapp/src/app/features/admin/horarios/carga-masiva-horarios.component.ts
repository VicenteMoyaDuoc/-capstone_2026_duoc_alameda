import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ConfirmationService, MessageService } from 'primeng/api';
import * as XLSX from 'xlsx';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { HorarioService, type ResultadoCargaMasiva } from '../../../core/services/horario.service';
import type { BloqueDetallado } from '../../../core/models/models';
import { leerFilasDeArchivo } from '../../../core/utils/leer-tabla';
import {
  clasesParaCargar,
  filasParaExportar,
  interpretarFilas,
  resumirCarga,
  type AsignaturaCarga,
  type BloqueExistente,
  type GrupoCarga,
  type ModoCarga,
  type PersonaCarga
} from '../../../core/utils/carga-horarios';

/**
 * Carga masiva del horario semanal: un archivo (Excel o CSV) con una fila por clase, de todos los profesores,
 * que se revisa completo antes de guardar y se guarda todo o nada. Sirve para armar el horario de cada semestre.
 */
@Component({
  selector: 'app-carga-masiva-horarios',
  standalone: true,
  imports: [DialogModule, ButtonModule, MessageModule],
  templateUrl: './carga-masiva-horarios.component.html',
  styleUrl: './carga-masiva-horarios.component.scss'
})
export class CargaMasivaHorariosComponent {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly horarios = inject(HorarioService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  readonly terminologia = inject(TerminologiaService);

  readonly visible = model(false);
  /** El horario que se ve hoy (sirve para "descargar el horario actual"). */
  readonly bloques = input<BloqueDetallado[]>([]);
  readonly cargado = output<void>();

  readonly preparando = signal(false);
  readonly errorPreparacion = signal<string | null>(null);
  readonly nombreArchivo = signal<string | null>(null);
  readonly errorArchivo = signal<string | null>(null);
  readonly cargando = signal(false);
  readonly resultado = signal<ResultadoCargaMasiva | null>(null);
  readonly errorCarga = signal<string | null>(null);

  readonly modo = signal<ModoCarga>('agregar');
  private readonly crudas = signal<Record<string, unknown>[] | null>(null);

  private readonly grupos = signal<GrupoCarga[]>([]);
  private readonly asignaturas = signal<AsignaturaCarga[]>([]);
  private readonly responsables = signal<PersonaCarga[]>([]);
  private readonly existentes = signal<BloqueExistente[]>([]);

  readonly esEducativa = computed(() => this.terminologia.esEducativa());
  readonly semanalesActuales = computed(() => this.existentes().filter((b) => b.fecha === null).length);

  /** El archivo revisado contra lo que hay hoy; se recalcula al cambiar entre agregar y reemplazar. */
  readonly lectura = computed(() => {
    const crudas = this.crudas();
    if (!crudas) return null;
    return interpretarFilas(crudas, {
      esEducativa: this.esEducativa(),
      grupos: this.grupos(),
      asignaturas: this.asignaturas(),
      responsables: this.responsables(),
      existentes: this.existentes(),
      modo: this.modo()
    });
  });

  readonly resumen = computed(() => resumirCarga(this.lectura()?.filas ?? []));
  readonly errores = computed(() => this.lectura()?.errores ?? []);

  /** Al reemplazar el horario no se admite ninguna fila con problemas: quedaría un horario a medias. */
  readonly puedeCargar = computed(() => {
    const lectura = this.lectura();
    if (!lectura || this.cargando()) return false;
    const hayClases = this.resumen().clases > 0;
    return hayClases && (this.modo() === 'agregar' || lectura.errores.length === 0);
  });

  readonly textoBoton = computed(() => {
    const n = this.resumen().clases;
    const clases = n === 1 ? '1 clase' : `${n} clases`;
    if (this.modo() === 'reemplazar') return `Reemplazar el horario con ${clases}`;
    return this.errores().length > 0 ? `Cargar solo las ${clases} correctas` : `Cargar ${clases}`;
  });

  readonly nombreGrupo = computed(() => (this.esEducativa() ? 'curso' : 'departamento'));

  // ───────────────────────── apertura ─────────────────────────

  async alAbrir(): Promise<void> {
    this.crudas.set(null);
    this.nombreArchivo.set(null);
    this.errorArchivo.set(null);
    this.errorCarga.set(null);
    this.resultado.set(null);
    this.modo.set('agregar');
    await this.prepararDatos();
  }

  /** Lo que hay hoy en la institución, para reconocer nombres y detectar choques (incluye lo archivado). */
  private async prepararDatos(): Promise<void> {
    const institucionId = this.auth.currentUser()?.institucion_id;
    if (!institucionId) return;

    this.preparando.set(true);
    this.errorPreparacion.set(null);
    try {
      const [grupos, asignaturas, responsables, bloques] = await Promise.all([
        this.supabase.from('grupos').select('id, nombre, responsable_id, activo').eq('institucion_id', institucionId),
        this.supabase.from('asignaturas').select('id, nombre, grupo_id, responsable_id, activo').eq('institucion_id', institucionId),
        this.supabase.from('usuarios').select('id, nombre_completo, email').eq('institucion_id', institucionId).eq('rol', 'responsable').eq('activo', true).order('nombre_completo'),
        this.supabase.from('bloques_horario').select('id, grupo_id, asignatura_id, dia_semana, hora_inicio, hora_fin, fecha').eq('institucion_id', institucionId)
      ]);
      const fallo = grupos.error ?? asignaturas.error ?? responsables.error ?? bloques.error;
      if (fallo) throw fallo;

      this.grupos.set((grupos.data ?? []) as GrupoCarga[]);
      this.asignaturas.set((asignaturas.data ?? []) as AsignaturaCarga[]);
      this.responsables.set((responsables.data ?? []) as PersonaCarga[]);
      this.existentes.set((bloques.data ?? []) as BloqueExistente[]);
    } catch {
      this.errorPreparacion.set('No pudimos preparar la carga. Cierra esta ventana e intenta de nuevo en un momento.');
    } finally {
      this.preparando.set(false);
    }
  }

  // ───────────────────────── archivo ─────────────────────────

  async alElegirArchivo(evento: Event): Promise<void> {
    const entrada = evento.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;

    this.resultado.set(null);
    this.errorCarga.set(null);
    this.errorArchivo.set(null);
    try {
      this.crudas.set(await leerFilasDeArchivo(archivo));
      this.nombreArchivo.set(archivo.name);
    } catch (error) {
      this.crudas.set(null);
      this.nombreArchivo.set(null);
      this.errorArchivo.set(error instanceof Error && error.message.includes('filas') ? error.message : 'No pudimos leer el archivo. Usa un Excel (.xlsx) o un CSV, con los datos en la primera hoja.');
    }
  }

  cambiarModo(modo: ModoCarga): void {
    this.modo.set(modo);
  }

  // ───────────────────────── plantilla y exportación ─────────────────────────

  private encabezados(): string[] {
    return this.esEducativa()
      ? ['curso', 'asignatura', 'profesor', 'dia', 'hora_inicio', 'hora_fin', 'sala']
      : ['departamento', 'asignatura', 'profesor', 'dia', 'hora_inicio', 'hora_fin', 'sala'];
  }

  descargarPlantilla(): void {
    const encabezados = this.encabezados();
    const grupo = this.grupos().find((g) => g.activo)?.nombre ?? (this.esEducativa() ? '4to Medio A' : 'Ventas');
    const asignatura = this.asignaturas().find((a) => a.activo)?.nombre ?? 'Matemática';
    const profesor = this.responsables()[0]?.email ?? 'profesor@colegio.cl';
    const ejemplos = this.esEducativa()
      ? [
          [grupo, asignatura, profesor, 'Lunes', '08:00', '09:30', '201'],
          [grupo, asignatura, profesor, 'Miércoles', '08:00', '09:30', '201'],
          [grupo, 'Lenguaje', profesor, 'Martes', '10:00', '11:30', '']
        ]
      : [
          [grupo, '', profesor, 'Lunes', '09:00', '18:00', ''],
          [grupo, '', profesor, 'Martes', '09:00', '18:00', '']
        ];

    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.aoa_to_sheet([encabezados, ...ejemplos]);
    hoja['!cols'] = [{ wch: 18 }, { wch: 22 }, { wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(libro, hoja, 'Horario');

    // una segunda hoja con los nombres exactos que se pueden escribir
    const grupos = this.grupos().filter((g) => g.activo).map((g) => g.nombre).sort((a, b) => a.localeCompare(b, 'es'));
    const profesores = this.responsables().map((r) => `${r.nombre_completo} <${r.email}>`);
    const largo = Math.max(grupos.length, profesores.length, 1);
    const filas: string[][] = [[this.esEducativa() ? 'Cursos' : 'Departamentos', 'Profesores (escribe su correo)', 'Días válidos', 'Horas']];
    const dias = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    for (let i = 0; i < largo; i++) filas.push([grupos[i] ?? '', profesores[i] ?? '', dias[i] ?? '', i === 0 ? 'Formato 08:30 (de 00:00 a 23:59)' : '']);
    const ayuda = XLSX.utils.aoa_to_sheet(filas);
    ayuda['!cols'] = [{ wch: 22 }, { wch: 46 }, { wch: 14 }, { wch: 34 }];
    XLSX.utils.book_append_sheet(libro, ayuda, 'Nombres válidos');

    XLSX.writeFile(libro, 'plantilla-horarios.xlsx');
  }

  descargarActual(): void {
    const correo = new Map(this.responsables().map((r) => [r.id, r.email]));
    const filas = filasParaExportar(this.bloques().map((b) => ({ ...b, responsable_email: b.responsable_id ? (correo.get(b.responsable_id) ?? null) : null })));
    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.aoa_to_sheet([this.encabezados(), ...filas]);
    hoja['!cols'] = [{ wch: 18 }, { wch: 22 }, { wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(libro, hoja, 'Horario');
    XLSX.writeFile(libro, 'horario-actual.xlsx');
  }

  get hayHorarioActual(): boolean {
    return this.bloques().some((b) => b.fecha === null);
  }

  // ───────────────────────── carga ─────────────────────────

  confirmarCarga(): void {
    if (!this.puedeCargar()) return;
    if (this.modo() === 'agregar') {
      void this.cargar();
      return;
    }
    const n = this.semanalesActuales();
    this.confirmacion.confirm({
      header: 'Reemplazar el horario',
      message: `Se van a borrar las ${n} ${n === 1 ? 'clase semanal' : 'clases semanales'} que hay hoy y se cargará el horario del archivo (${this.resumen().clases}). Las reposiciones, las planificaciones y las asistencias ya registradas no se tocan.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Reemplazar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      accept: () => void this.cargar()
    });
  }

  private async cargar(): Promise<void> {
    const lectura = this.lectura();
    if (!lectura || this.cargando()) return;

    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const resultado = await this.horarios.cargarMasivo(clasesParaCargar(lectura.filas), this.modo() === 'reemplazar');
      this.resultado.set(resultado);
      this.crudas.set(null);
      this.nombreArchivo.set(null);
      this.toast.add({ severity: 'success', summary: resultado.clases === 1 ? 'Se cargó 1 clase' : `Se cargaron ${resultado.clases} clases` });
      this.cargado.emit();
      await this.prepararDatos();
    } catch (error) {
      this.errorCarga.set(this.horarios.mensajeDe(error));
    } finally {
      this.cargando.set(false);
    }
  }

  cerrar(): void {
    this.visible.set(false);
  }
}
