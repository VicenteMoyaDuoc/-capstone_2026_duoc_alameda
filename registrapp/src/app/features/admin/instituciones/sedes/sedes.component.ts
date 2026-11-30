import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { SedesService, SEDE_DUOC_ALAMEDA, type DatosSede, type ResultadoBusqueda } from '../../../../core/services/sedes.service';
import { UbicacionError, UbicacionService } from '../../../../core/services/ubicacion.service';
import { ErrorApp } from '../../../../core/errores/catalogo-errores';
import { MapaUbicacionComponent, type Punto, type ZonaMapa } from '../../../../shared/mapa-ubicacion/mapa-ubicacion.component';
import type { Sede } from '../../../../core/models/models';

interface Edicion {
  id: string | null;
  nombre: string;
  direccion: string;
  punto: Punto | null;
  radio_m: number;
}

const mensajeDe = (error: unknown, porDefecto: string): string =>
  error instanceof ErrorApp || error instanceof UbicacionError ? error.message : porDefecto;

/**
 * Sedes de la institución (colegio o empresa): una o varias, con nombre, dirección y radio.
 * La dirección se busca con OpenStreetMap y el punto se ajusta en el mapa satelital.
 */
@Component({
  selector: 'app-sedes',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, InputTextModule, InputNumberModule, MessageModule, MapaUbicacionComponent],
  templateUrl: './sedes.component.html',
  styleUrl: './sedes.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SedesComponent {
  private readonly servicio = inject(SedesService);
  private readonly ubicacion = inject(UbicacionService);

  /** En colegios se ofrece el atajo «Duoc UC · Sede Alameda». */
  readonly esEducativa = input(false);
  /** Avisa cuántas sedes activas hay (el modo proximidad necesita al menos una). */
  readonly sedesActivas = output<number>();

  readonly cargando = signal(true);
  readonly disponible = signal(true);
  readonly sedes = signal<Sede[]>([]);
  readonly mensaje = signal<{ tipo: 'success' | 'error'; texto: string } | null>(null);
  readonly confirmandoEliminar = signal<string | null>(null);

  readonly zonasActivas = computed<ZonaMapa[]>(() =>
    this.sedes()
      .filter((s) => s.activa)
      .map((s) => ({ lat: s.lat, lng: s.lng, radio: s.radio_m, etiqueta: s.nombre }))
  );
  readonly faltaDuoc = computed(
    () => this.esEducativa() && !this.sedes().some((s) => Math.abs(s.lat - SEDE_DUOC_ALAMEDA.lat) < 0.0005 && Math.abs(s.lng - SEDE_DUOC_ALAMEDA.lng) < 0.0005)
  );

  // Diálogo de agregar / editar
  readonly edicion = signal<Edicion | null>(null);
  readonly buscando = signal(false);
  readonly localizando = signal(false);
  readonly guardando = signal(false);
  readonly resultados = signal<ResultadoBusqueda[]>([]);
  readonly errorDialogo = signal<string | null>(null);
  readonly zonaEdicion = computed<ZonaMapa[]>(() => {
    const e = this.edicion();
    return e?.punto ? [{ ...e.punto, radio: e.radio_m, etiqueta: e.nombre.trim() || 'Nueva sede' }] : [];
  });
  readonly puedeGuardar = computed(() => {
    const e = this.edicion();
    return !!e && e.nombre.trim().length >= 2 && !!e.punto && e.radio_m >= 50 && e.radio_m <= 5000;
  });

  constructor() {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.sedes.set(await this.servicio.listar());
      this.disponible.set(true);
    } catch {
      // Sin la migración 14 la tabla no existe.
      this.disponible.set(false);
      this.sedes.set([]);
    }
    this.cargando.set(false);
    this.sedesActivas.emit(this.sedes().filter((s) => s.activa).length);
  }

  // ───── Lista ─────

  async agregarDuoc(): Promise<void> {
    await this.ejecutar(() => this.servicio.crear(SEDE_DUOC_ALAMEDA), `Se agregó «${SEDE_DUOC_ALAMEDA.nombre}».`);
  }

  async alternarActiva(sede: Sede): Promise<void> {
    await this.ejecutar(
      () => this.servicio.cambiarActiva(sede.id, !sede.activa),
      sede.activa ? `«${sede.nombre}» quedó inactiva: ya no sirve para registrar asistencia.` : `«${sede.nombre}» quedó activa.`
    );
  }

  async eliminar(sede: Sede): Promise<void> {
    this.confirmandoEliminar.set(null);
    await this.ejecutar(() => this.servicio.eliminar(sede.id), `Se eliminó «${sede.nombre}».`);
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

  // ───── Diálogo ─────

  abrirNueva(): void {
    this.abrir({ id: null, nombre: '', direccion: '', punto: null, radio_m: 300 });
  }

  abrirEdicion(sede: Sede): void {
    this.abrir({ id: sede.id, nombre: sede.nombre, direccion: sede.direccion ?? '', punto: { lat: sede.lat, lng: sede.lng }, radio_m: sede.radio_m });
  }

  private abrir(edicion: Edicion): void {
    this.edicion.set(edicion);
    this.resultados.set([]);
    this.errorDialogo.set(null);
  }

  cerrar(): void {
    if (!this.guardando()) this.edicion.set(null);
  }

  cambiar(campo: 'nombre' | 'direccion', valor: string): void {
    this.edicion.update((e) => (e ? { ...e, [campo]: valor } : e));
  }

  cambiarRadio(valor: number | null): void {
    this.edicion.update((e) => (e ? { ...e, radio_m: valor ?? e.radio_m } : e));
  }

  moverPunto(punto: Punto): void {
    this.edicion.update((e) => (e ? { ...e, punto } : e));
  }

  async buscar(): Promise<void> {
    const e = this.edicion();
    if (!e || this.buscando()) return;
    if (e.direccion.trim().length < 4) {
      this.errorDialogo.set('Escribe la dirección (calle, número y comuna) para buscarla.');
      return;
    }
    this.buscando.set(true);
    this.errorDialogo.set(null);
    this.resultados.set([]);
    try {
      const encontrados = await this.servicio.buscarDireccion(e.direccion);
      if (encontrados.length === 0) {
        this.errorDialogo.set('No se encontró esa dirección. Revísala o marca el punto haciendo clic en el mapa.');
      } else if (encontrados.length === 1) {
        this.elegirResultado(encontrados[0]);
      } else {
        this.resultados.set(encontrados);
        this.moverPunto({ lat: encontrados[0].lat, lng: encontrados[0].lng });
      }
    } catch (error) {
      this.errorDialogo.set(mensajeDe(error, 'No se pudo buscar la dirección. Marca el punto en el mapa.'));
    } finally {
      this.buscando.set(false);
    }
  }

  elegirResultado(r: ResultadoBusqueda): void {
    this.moverPunto({ lat: r.lat, lng: r.lng });
    this.resultados.set([]);
  }

  async usarMiUbicacion(): Promise<void> {
    if (this.localizando()) return;
    this.localizando.set(true);
    this.errorDialogo.set(null);
    try {
      const lectura = await this.ubicacion.obtener('exacta');
      this.moverPunto({ lat: Number(lectura.lat.toFixed(7)), lng: Number(lectura.lng.toFixed(7)) });
    } catch (error) {
      this.errorDialogo.set(mensajeDe(error, 'No se pudo obtener tu ubicación.'));
    } finally {
      this.localizando.set(false);
    }
  }

  async guardar(): Promise<void> {
    const e = this.edicion();
    if (!e || !e.punto || !this.puedeGuardar() || this.guardando()) return;
    const datos: DatosSede = { nombre: e.nombre, direccion: e.direccion, lat: e.punto.lat, lng: e.punto.lng, radio_m: e.radio_m };
    this.guardando.set(true);
    this.errorDialogo.set(null);
    try {
      if (e.id) await this.servicio.actualizar(e.id, datos);
      else await this.servicio.crear(datos);
      this.guardando.set(false);
      this.edicion.set(null);
      this.mensaje.set({ tipo: 'success', texto: e.id ? `Se actualizó «${datos.nombre.trim()}».` : `Se agregó «${datos.nombre.trim()}».` });
      await this.cargar();
    } catch (error) {
      this.guardando.set(false);
      this.errorDialogo.set(mensajeDe(error, 'No se pudo guardar la sede.'));
    }
  }
}
