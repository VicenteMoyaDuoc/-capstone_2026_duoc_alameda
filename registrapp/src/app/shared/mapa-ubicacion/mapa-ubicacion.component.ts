import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import type * as Leaflet from 'leaflet';
import { environment } from '../../../environments/environment';
import { SEDE_ALAMEDA } from '../../core/services/ubicacion.service';

export interface Punto {
  lat: number;
  lng: number;
}

/** Zona permitida que se dibuja: un punto con su círculo y su nombre (por ejemplo, una sede). */
export interface ZonaMapa extends Punto {
  /** Radio del círculo en metros (null = solo el punto). */
  radio: number | null;
  etiqueta: string;
}

/** Dibuja las zonas (punto + círculo) y la posición de la persona, y avisa dónde hace clic el usuario. */
interface Adaptador {
  dibujar(zonas: ZonaMapa[], yo: Punto | null): void;
  destruir(): void;
}

type Proveedor = 'google' | 'osm';

// Colores que se distinguen tanto sobre el mapa de calles como sobre la imagen satelital.
const COLOR = '#3b82f6';
const COLOR_YO = '#22c55e';
const COLOR_LINEA = '#facc15';

interface OpcionesMapa {
  alElegir: ((p: Punto) => void) | null;
  /** true: abre con la imagen satelital (con nombres de calles); false: abre con el mapa de calles. */
  satelite: boolean;
}

/** La zona más cercana a un punto (a la que se traza la línea desde «Tú»). */
function masCercana(zonas: ZonaMapa[], p: Punto): ZonaMapa {
  const d2 = (z: ZonaMapa) => (z.lat - p.lat) ** 2 + ((z.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180)) ** 2;
  return zonas.reduce((mejor, z) => (d2(z) < d2(mejor) ? z : mejor));
}

// ───────────────────────────── Google Maps (oficial) ─────────────────────────────

let googleListo: Promise<void> | null = null;

function cargarGoogleMaps(clave: string): Promise<void> {
  googleListo ??= new Promise<void>((resolve, reject) => {
    // Google llama a esta función cuando la API ya está lista (con loading=async, el evento onload llega antes).
    (window as Window & { rpGoogleMapsListo?: () => void }).rpGoogleMapsListo = () => resolve();
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(clave)}&loading=async&callback=rpGoogleMapsListo&v=weekly&language=es&region=CL`;
    script.async = true;
    script.onerror = () => {
      googleListo = null;
      script.remove();
      reject(new Error('No se pudo cargar Google Maps.'));
    };
    document.head.appendChild(script);
  });
  return googleListo;
}

async function crearGoogle(el: HTMLElement, { alElegir, satelite }: OpcionesMapa): Promise<Adaptador> {
  const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
  const mapa = new Map(el, {
    center: SEDE_ALAMEDA,
    zoom: 16,
    mapTypeControl: true, // Mapa / Satélite
    mapTypeId: satelite ? 'hybrid' : 'roadmap', // hybrid = satélite con nombres de calles
    streetViewControl: false,
    fullscreenControl: false,
    clickableIcons: false
  });
  if (alElegir) {
    mapa.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (e.latLng) alElegir({ lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
  }

  let objetos: { setMap(m: google.maps.Map | null): void }[] = [];
  const limpiar = () => {
    objetos.forEach((o) => o.setMap(null));
    objetos = [];
  };

  return {
    dibujar(zonas, yo) {
      limpiar();
      const limites = new google.maps.LatLngBounds();

      for (const z of zonas) {
        objetos.push(
          new google.maps.Marker({
            map: mapa,
            position: z,
            title: z.etiqueta,
            // El nombre de la sede queda escrito sobre el punto, legible sobre el mapa y sobre la imagen satelital.
            label: { text: z.etiqueta, color: '#ffffff', fontWeight: '700', fontSize: '12px', className: 'rp-etiqueta-mapa rp-etiqueta-zona' },
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 7,
              fillColor: COLOR,
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
              labelOrigin: new google.maps.Point(0, -2.8)
            }
          })
        );
        if (z.radio) {
          const circulo = new google.maps.Circle({
            map: mapa,
            center: z,
            radius: z.radio,
            strokeColor: COLOR,
            strokeWeight: 3,
            fillColor: COLOR,
            fillOpacity: 0.18,
            clickable: false
          });
          objetos.push(circulo);
          const b = circulo.getBounds();
          if (b) limites.union(b);
        } else {
          limites.extend(z);
        }
      }

      if (yo) {
        objetos.push(
          new google.maps.Marker({
            map: mapa,
            position: yo,
            title: 'Tú',
            zIndex: 10,
            label: { text: 'Tú', color: '#ffffff', fontWeight: '800', fontSize: '13px', className: 'rp-etiqueta-mapa' },
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 8,
              fillColor: COLOR_YO,
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 3,
              labelOrigin: new google.maps.Point(0, 3)
            }
          })
        );
        limites.extend(yo);
        if (zonas.length > 0) {
          objetos.push(
            new google.maps.Polyline({
              map: mapa,
              path: [yo, masCercana(zonas, yo)],
              strokeOpacity: 0,
              clickable: false,
              icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: COLOR_LINEA, scale: 3 }, offset: '0', repeat: '12px' }]
            })
          );
        }
      }

      if (limites.isEmpty()) {
        mapa.setCenter(SEDE_ALAMEDA);
        mapa.setZoom(13);
      } else if (zonas.length === 1 && !zonas[0].radio && !yo) {
        mapa.setCenter(zonas[0]);
        mapa.setZoom(17);
      } else {
        mapa.fitBounds(limites, { top: 72, right: 36, bottom: 36, left: 36 }); // arriba queda el selector Mapa/Satélite
      }
    },
    destruir() {
      google.maps.event.clearInstanceListeners(mapa);
      limpiar();
      el.innerHTML = '';
    }
  };
}

// ───────────────────────────── OpenStreetMap (respaldo sin clave) ─────────────────────────────

async function crearOsm(el: HTMLElement, { alElegir, satelite }: OpcionesMapa): Promise<Adaptador> {
  // En la compilación optimizada Leaflet (CommonJS) llega dentro de `default`; en desarrollo, directo.
  const modulo = await import('leaflet');
  const L = (modulo as unknown as { default?: typeof Leaflet }).default ?? modulo;
  const mapa = L.map(el).setView([SEDE_ALAMEDA.lat, SEDE_ALAMEDA.lng], 16);
  const calles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
  });
  // Imágenes satelitales de Esri (sin clave) con los nombres de calles y lugares encima.
  const imagen = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics'
  });
  const nombres = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 19 }
  );
  const capaSatelite = L.layerGroup([imagen, nombres]);
  (satelite ? capaSatelite : calles).addTo(mapa);
  L.control.layers({ Mapa: calles, Satélite: capaSatelite }, undefined, { position: 'topright', collapsed: false }).addTo(mapa);
  if (alElegir) mapa.on('click', (e: Leaflet.LeafletMouseEvent) => alElegir({ lat: e.latlng.lat, lng: e.latlng.lng }));

  const capa = L.layerGroup().addTo(mapa);
  const observador = new ResizeObserver(() => mapa.invalidateSize());
  observador.observe(el);

  return {
    dibujar(zonas, yo) {
      capa.clearLayers();
      const limites = L.latLngBounds([]);

      for (const z of zonas) {
        L.circleMarker([z.lat, z.lng], { radius: 7, color: '#ffffff', weight: 2, fillColor: COLOR, fillOpacity: 1 })
          .bindTooltip(z.etiqueta, { permanent: true, direction: 'top', offset: [0, -6] })
          .addTo(capa);
        if (z.radio) {
          const circulo = L.circle([z.lat, z.lng], { radius: z.radio, color: COLOR, weight: 3, fillColor: COLOR, fillOpacity: 0.18 }).addTo(capa);
          limites.extend(circulo.getBounds());
        } else {
          limites.extend([z.lat, z.lng]);
        }
      }

      if (yo) {
        L.circleMarker([yo.lat, yo.lng], { radius: 8, color: '#ffffff', weight: 3, fillColor: COLOR_YO, fillOpacity: 1 })
          .bindTooltip('Tú', { permanent: true, direction: 'bottom', offset: [0, 6] })
          .addTo(capa);
        limites.extend([yo.lat, yo.lng]);
        if (zonas.length > 0) {
          const destino = masCercana(zonas, yo);
          L.polyline([[yo.lat, yo.lng], [destino.lat, destino.lng]], { color: COLOR_LINEA, weight: 3, dashArray: '6 6', opacity: 1 }).addTo(capa);
        }
      }

      if (!limites.isValid()) {
        mapa.setView([SEDE_ALAMEDA.lat, SEDE_ALAMEDA.lng], 13);
      } else if (zonas.length === 1 && !zonas[0].radio && !yo) {
        mapa.setView([zonas[0].lat, zonas[0].lng], 17);
      } else {
        mapa.fitBounds(limites, { paddingTopLeft: [36, 72], paddingBottomRight: [36, 36], maxZoom: 18 });
      }
    },
    destruir() {
      observador.disconnect();
      mapa.remove();
    }
  };
}

type VentanaGoogle = Window & { gm_authFailure?: () => void };

/**
 * Mapa de una o varias sedes. Usa Google Maps si `environment.googleMapsApiKey` está configurada (o si la
 * clave falla, vuelve al respaldo satelital de Esri/OpenStreetMap para que el mapa nunca quede en blanco).
 */
@Component({
  selector: 'app-mapa-ubicacion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #contenedor class="mapa" role="img" [attr.aria-label]="'Mapa de la ubicación'" [attr.data-proveedor]="proveedor()" [style.height.px]="alto()"></div>`,
  styles: `
    :host {
      display: block;
    }
    .mapa {
      height: 320px;
      width: 100%;
      border: 1px solid var(--rp-border);
      background: var(--rp-bg);
    }
  `
})
export class MapaUbicacionComponent implements AfterViewInit, OnDestroy {
  private readonly zona = inject(NgZone);
  private readonly contenedor = viewChild.required<ElementRef<HTMLElement>>('contenedor');

  /** Zonas permitidas: cada una con su punto, su radio y su nombre. */
  readonly zonas = input<ZonaMapa[]>([]);
  /** Posición de la persona (punto verde "Tú"), opcional. */
  readonly yo = input<Punto | null>(null);
  /** Alto del mapa en píxeles. */
  readonly alto = input(320);
  /** Si es true, el mapa solo se muestra (el clic no emite `elegida`). */
  readonly soloLectura = input(false);
  /** Vista con la que abre el mapa. Por defecto la satelital; el botón «Mapa» cambia a las calles. */
  readonly vistaInicial = input<'satelite' | 'mapa'>('satelite');
  /** Se emite al hacer clic en el mapa. */
  readonly elegida = output<Punto>();

  readonly proveedor = signal<Proveedor | null>(null);
  private adaptador: Adaptador | null = null;
  private destruido = false;

  constructor() {
    effect(() => {
      this.zonas();
      this.yo();
      this.dibujar();
    });
  }

  ngAfterViewInit(): void {
    void this.zona.runOutsideAngular(() => this.iniciar());
  }

  ngOnDestroy(): void {
    this.destruido = true;
    this.adaptador?.destruir();
    this.adaptador = null;
    const ventana = window as VentanaGoogle;
    delete ventana.gm_authFailure;
  }

  private readonly alElegir = (p: Punto): void => {
    this.zona.run(() => this.elegida.emit({ lat: Number(p.lat.toFixed(7)), lng: Number(p.lng.toFixed(7)) }));
  };

  private async iniciar(): Promise<void> {
    const el = this.contenedor().nativeElement;
    const clave = environment.googleMapsApiKey;

    if (clave) {
      try {
        // Si Google rechaza la clave (restricciones, facturación), avisa con esta función global.
        (window as VentanaGoogle).gm_authFailure = () => {
          console.warn('[Mapa] Google rechazó la clave (restricciones, API no habilitada o facturación inactiva): se usa el mapa satelital de respaldo.');
          void this.cambiarAOsm();
        };
        await cargarGoogleMaps(clave);
        if (this.destruido) return;
        this.adaptador = await crearGoogle(el, this.opciones());
        this.proveedor.set('google');
        this.dibujar();
        return;
      } catch (error) {
        console.warn('[Mapa] No se pudo iniciar Google Maps, se usa el mapa satelital de respaldo:', error);
      }
    }
    await this.cambiarAOsm();
  }

  private async cambiarAOsm(): Promise<void> {
    if (this.destruido || this.proveedor() === 'osm') return;
    this.adaptador?.destruir();
    this.adaptador = null;
    this.adaptador = await crearOsm(this.contenedor().nativeElement, this.opciones());
    if (this.destruido) {
      this.adaptador.destruir();
      this.adaptador = null;
      return;
    }
    this.proveedor.set('osm');
    this.dibujar();
  }

  private opciones(): OpcionesMapa {
    return { alElegir: this.soloLectura() ? null : this.alElegir, satelite: this.vistaInicial() === 'satelite' };
  }

  private dibujar(): void {
    this.adaptador?.dibujar(this.zonas(), this.yo());
  }
}
