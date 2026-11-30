import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { HorariosQrService, DIAS_SEMANA, type DatosHorario } from '../../../core/services/horarios-qr.service';
import { SedesService } from '../../../core/services/sedes.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { ErrorApp } from '../../../core/errores/catalogo-errores';
import type { HorarioQr, PantallaQr, Sede } from '../../../core/models/models';

interface EdicionHorario extends DatosHorario {
  id: string | null;
}

const mensajeDe = (error: unknown, porDefecto: string): string =>
  error instanceof ErrorApp || (error instanceof Error && error.message) ? (error as Error).message : porDefecto;

/** Suma minutos a "HH:MM" (para mostrar la hora de término). */
function sumarMinutos(hora: string, minutos: number): string {
  const [h, m] = hora.split(':').map(Number);
  const total = (h * 60 + m + minutos) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Solo empresas: horarios en que el QR se abre solo (una jornada por departamento) y pantallas fijas
 * de la entrada que lo muestran sin iniciar sesión.
 */
@Component({
  selector: 'app-horarios-qr',
  standalone: true,
  imports: [DatePipe, FormsModule, ButtonModule, DialogModule, InputTextModule, InputNumberModule, MessageModule, SelectModule],
  templateUrl: './horarios-qr.component.html',
  styleUrl: './horarios-qr.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HorariosQrComponent {
  private readonly servicio = inject(HorariosQrService);
  private readonly sedesServicio = inject(SedesService);
  readonly terminologia = inject(TerminologiaService);

  readonly dias = DIAS_SEMANA;
  readonly cargando = signal(true);
  readonly disponible = signal(true);
  readonly horarios = signal<HorarioQr[]>([]);
  readonly pantallas = signal<PantallaQr[]>([]);
  readonly sedes = signal<Sede[]>([]);
  readonly mensaje = signal<{ tipo: 'success' | 'error'; texto: string } | null>(null);
  readonly confirmandoEliminar = signal<string | null>(null);

  readonly opcionesSede = computed(() => [
    { id: null, nombre: 'Cualquier sede activa' },
    ...this.sedes()
      .filter((s) => s.activa)
      .map((s) => ({ id: s.id as string | null, nombre: s.nombre }))
  ]);

  // Diálogo de horario
  readonly edicion = signal<EdicionHorario | null>(null);
  readonly guardando = signal(false);
  readonly errorDialogo = signal<string | null>(null);
  readonly puedeGuardar = computed(() => {
    const e = this.edicion();
    return (
      !!e &&
      e.nombre.trim().length >= 2 &&
      e.dias.length > 0 &&
      /^\d{2}:\d{2}$/.test(e.hora_inicio) &&
      e.duracion_min >= 5 &&
      e.duracion_min <= 720 &&
      e.tolerancia_min >= 0 &&
      e.tolerancia_min <= 120
    );
  });

  // Pantallas
  readonly nombrePantalla = signal('');
  readonly creandoPantalla = signal(false);
  readonly enlaceNuevo = signal<string | null>(null);
  readonly copiado = signal(false);

  constructor() {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [horarios, pantallas, sedes] = await Promise.all([
        this.servicio.listarHorarios(),
        this.servicio.listarPantallas(),
        this.sedesServicio.listar()
      ]);
      this.horarios.set(horarios);
      this.pantallas.set(pantallas);
      this.sedes.set(sedes);
      this.disponible.set(true);
    } catch {
      this.disponible.set(false);
    }
    this.cargando.set(false);
  }

  // ───── Textos de la lista ─────

  textoDias(dias: number[]): string {
    const ordenados = [...dias].sort((a, b) => a - b).join(',');
    if (ordenados === '1,2,3,4,5') return 'Lunes a viernes';
    if (ordenados === '1,2,3,4,5,6') return 'Lunes a sábado';
    if (ordenados === '1,2,3,4,5,6,7') return 'Todos los días';
    return dias
      .map((d) => DIAS_SEMANA.find((x) => x.valor === d)?.largo ?? '')
      .join(', ')
      .replace(/^./, (c) => c.toUpperCase());
  }

  textoHorario(h: HorarioQr): string {
    const inicio = h.hora_inicio.slice(0, 5);
    return `${inicio} a ${sumarMinutos(inicio, h.duracion_min)}`;
  }

  nombreSede(id: string | null): string {
    if (!id) return 'Cualquier sede activa';
    return this.sedes().find((s) => s.id === id)?.nombre ?? 'Sede eliminada (vale cualquiera)';
  }

  // ───── Horarios ─────

  abrirNuevo(): void {
    this.abrir({ id: null, nombre: 'Entrada', dias: [1, 2, 3, 4, 5], hora_inicio: '08:30', duracion_min: 60, tolerancia_min: 10, sede_id: null, activo: true });
  }

  abrirEdicion(h: HorarioQr): void {
    this.abrir({ ...h, hora_inicio: h.hora_inicio.slice(0, 5), dias: [...h.dias] });
  }

  private abrir(e: EdicionHorario): void {
    this.edicion.set(e);
    this.errorDialogo.set(null);
  }

  cerrar(): void {
    if (!this.guardando()) this.edicion.set(null);
  }

  cambiar<K extends keyof EdicionHorario>(campo: K, valor: EdicionHorario[K]): void {
    this.edicion.update((e) => (e ? { ...e, [campo]: valor } : e));
  }

  alternarDia(dia: number): void {
    this.edicion.update((e) => (e ? { ...e, dias: e.dias.includes(dia) ? e.dias.filter((d) => d !== dia) : [...e.dias, dia] } : e));
  }

  async guardar(): Promise<void> {
    const e = this.edicion();
    if (!e || !this.puedeGuardar() || this.guardando()) return;
    const { id, ...datos } = e;
    this.guardando.set(true);
    this.errorDialogo.set(null);
    try {
      if (id) await this.servicio.actualizarHorario(id, datos);
      else await this.servicio.crearHorario(datos);
      this.guardando.set(false);
      this.edicion.set(null);
      this.mensaje.set({ tipo: 'success', texto: id ? 'Horario actualizado.' : 'Horario creado. El QR se abrirá solo en esos días y horas.' });
      await this.cargar();
    } catch (error) {
      this.guardando.set(false);
      this.errorDialogo.set(mensajeDe(error, 'No se pudo guardar el horario.'));
    }
  }

  async alternarHorario(h: HorarioQr): Promise<void> {
    await this.ejecutar(() => this.servicio.cambiarHorarioActivo(h.id, !h.activo), h.activo ? `«${h.nombre}» quedó pausado.` : `«${h.nombre}» quedó activo.`);
  }

  async eliminarHorario(h: HorarioQr): Promise<void> {
    this.confirmandoEliminar.set(null);
    await this.ejecutar(() => this.servicio.eliminarHorario(h.id), `Se eliminó «${h.nombre}».`);
  }

  // ───── Pantallas ─────

  async crearPantalla(): Promise<void> {
    const nombre = this.nombrePantalla().trim();
    if (nombre.length < 2 || this.creandoPantalla()) return;
    this.creandoPantalla.set(true);
    this.mensaje.set(null);
    try {
      this.enlaceNuevo.set(await this.servicio.crearPantalla(nombre));
      this.copiado.set(false);
      this.nombrePantalla.set('');
      await this.cargar();
    } catch (error) {
      this.mensaje.set({ tipo: 'error', texto: mensajeDe(error, 'No se pudo crear la pantalla.') });
    } finally {
      this.creandoPantalla.set(false);
    }
  }

  async copiarEnlace(): Promise<void> {
    const enlace = this.enlaceNuevo();
    if (!enlace) return;
    try {
      await navigator.clipboard.writeText(enlace);
      this.copiado.set(true);
    } catch {
      this.copiado.set(false);
    }
  }

  async alternarPantalla(p: PantallaQr): Promise<void> {
    await this.ejecutar(
      () => this.servicio.cambiarPantallaActiva(p.id, !p.activa),
      p.activa ? `«${p.nombre}» quedó desactivada: su enlace ya no muestra el QR.` : `«${p.nombre}» quedó activa.`
    );
  }

  async eliminarPantalla(p: PantallaQr): Promise<void> {
    this.confirmandoEliminar.set(null);
    await this.ejecutar(() => this.servicio.eliminarPantalla(p.id), `Se eliminó «${p.nombre}».`);
  }

  private async ejecutar(accion: () => Promise<void>, exito: string): Promise<void> {
    this.mensaje.set(null);
    try {
      await accion();
      this.mensaje.set({ tipo: 'success', texto: exito });
      await this.cargar();
    } catch (error) {
      this.mensaje.set({ tipo: 'error', texto: mensajeDe(error, 'No se pudo completar la operación.') });
    }
  }
}
