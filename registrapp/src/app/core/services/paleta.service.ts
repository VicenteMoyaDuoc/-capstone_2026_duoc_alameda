import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Theme, updatePreset } from '@primeng/themes';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { presetDePaleta } from '../utils/tema-primeng';

export type PaletaId = 'lima' | 'oceano' | 'bosque' | 'atardecer' | 'violeta' | 'grafito';

export interface PaletaInfo {
  id: PaletaId;
  nombre: string;
  descripcion: string;
}

/**
 * Paletas disponibles. Los colores de cada una viven en src/_paletas.scss; aquí solo están el nombre y
 * la descripción para el selector. Si se agrega una paleta, hay que sumarla también al CHECK de la
 * columna instituciones.paleta (migración nueva).
 */
export const PALETAS: PaletaInfo[] = [
  { id: 'lima', nombre: 'Lima', descripcion: 'Tinta oscura con acento lima. La paleta original.' },
  { id: 'oceano', nombre: 'Océano', descripcion: 'Azul profundo con turquesa. Sereno y profesional.' },
  { id: 'bosque', nombre: 'Bosque', descripcion: 'Verde bosque con menta. Natural y tranquilo.' },
  { id: 'atardecer', nombre: 'Atardecer', descripcion: 'Marrón cálido con naranja. Cercano y energético.' },
  { id: 'violeta', nombre: 'Violeta', descripcion: 'Índigo con lavanda. Moderno y creativo.' },
  { id: 'grafito', nombre: 'Grafito', descripcion: 'Gris carbón con azul. Sobrio, pensado para entornos corporativos.' }
];

export const PALETA_POR_DEFECTO: PaletaId = 'lima';

const CLAVE_LOCAL = 'rp-paleta';

export function esPaletaValida(valor: unknown): valor is PaletaId {
  return PALETAS.some((p) => p.id === valor);
}

function leerLocal(): PaletaId {
  try {
    const guardada = localStorage.getItem(CLAVE_LOCAL);
    return esPaletaValida(guardada) ? guardada : PALETA_POR_DEFECTO;
  } catch {
    return PALETA_POR_DEFECTO;
  }
}

/**
 * Cada institución elige su paleta (columna instituciones.paleta) y todos sus usuarios la ven.
 * La última paleta se recuerda en el navegador para que la pantalla de inicio de sesión ya use los
 * colores de la institución de ese dispositivo.
 */
@Injectable({
  providedIn: 'root'
})
export class PaletaService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private institucionId: string | null = null;

  /** Paleta guardada en la base de datos para la institución del usuario. */
  readonly guardada = signal<PaletaId>(leerLocal());
  /** Paleta que se está mostrando (puede ser una vista previa sin guardar). */
  readonly activa = signal<PaletaId>(leerLocal());

  /** Logo para fondos oscuros y claros, con el acento de la paleta (Lima usa los archivos originales). */
  readonly logoOscuro = computed(() => (this.activa() === 'lima' ? 'logo-qr-oscuro.svg' : `logos/logo-qr-oscuro-${this.activa()}.svg`));
  readonly logoClaro = computed(() => (this.activa() === 'lima' ? 'logo-qr-claro.svg' : `logos/logo-qr-claro-${this.activa()}.svg`));

  constructor() {
    effect(() => aplicarAlDocumento(this.activa()));
    effect(() => {
      try {
        localStorage.setItem(CLAVE_LOCAL, this.guardada());
      } catch {
        /* sin almacenamiento disponible: no se recuerda la paleta */
      }
    });
    effect(() => {
      const institucionId = this.auth.currentUser()?.institucion_id;
      this.institucionId = institucionId ?? null;
      if (institucionId) {
        this.cargar(institucionId);
      }
    });

    // Un profesor, alumno o empleado con la sesión abierta se entera del cambio de paleta al volver a la app
    // (cambiar de pestaña, desbloquear el teléfono), sin tener que recargar.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.refrescar();
      });
      window.addEventListener('focus', () => this.refrescar());
    }
  }

  /** Vuelve a leer la paleta de la institución (por si el administrador la cambió mientras la sesión seguía abierta). */
  refrescar(): void {
    if (this.institucionId) {
      void this.cargar(this.institucionId);
    }
  }

  /** Muestra una paleta sin guardarla (vista previa en la pantalla de Institución). */
  previsualizar(id: PaletaId): void {
    this.activa.set(id);
  }

  /** Vuelve a la paleta guardada (se descartó la vista previa). */
  restaurar(): void {
    this.activa.set(this.guardada());
  }

  /** Marca una paleta como guardada, después de escribirla en la base de datos. */
  confirmar(id: PaletaId): void {
    this.guardada.set(id);
    this.activa.set(id);
  }

  private async cargar(institucionId: string): Promise<void> {
    const { data } = await this.supabase.from('instituciones').select('paleta').eq('id', institucionId).single();
    const paleta = data?.['paleta'];

    // Si la migración de paletas aún no existe en la base de datos, la columna no viene y se mantiene la actual.
    if (esPaletaValida(paleta)) {
      // si el administrador está probando otra paleta (vista previa), no se la pisamos
      const enVistaPrevia = this.activa() !== this.guardada();
      this.guardada.set(paleta);
      if (!enVistaPrevia) {
        this.activa.set(paleta);
      }
    }
  }
}

function aplicarAlDocumento(id: PaletaId): void {
  const raiz = document.documentElement;
  raiz.setAttribute('data-paleta', id);

  const css = getComputedStyle(raiz);
  const variable = (nombre: string) => css.getPropertyValue(nombre).trim();

  // Los componentes de PrimeNG (botones, campos, selectores) toman el acento de la paleta.
  const acento = variable('--rp-accent');
  const tintaAcento = variable('--rp-accent-ink');
  const acentoFuerte = variable('--rp-accent-strong');
  // Solo si PrimeNG ya tiene un tema configurado (en las pruebas no lo tiene y un preset parcial lo rompería).
  const hayTema = Object.keys(Theme.preset ?? {}).length > 0;
  if (hayTema && acento && tintaAcento && acentoFuerte) {
    updatePreset(presetDePaleta(acento, tintaAcento, acentoFuerte));
  }

  // El color de la barra del navegador en el teléfono sigue a la paleta.
  const tinta = variable('--rp-ink');
  if (!tinta) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = tinta;
}
