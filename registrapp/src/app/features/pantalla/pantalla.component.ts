import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { QRCodeModule } from 'angularx-qrcode';
import { HorariosQrService, PantallaInvalidaError, type EstadoPantalla } from '../../core/services/horarios-qr.service';
import { origenQr } from '../../core/utils/origen-qr';

const CLAVE_GUARDADA = 'pantallaQr.clave';
const ZONA = 'America/Santiago';

const hora = (iso: string | number) =>
  new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/**
 * Pantalla fija de la entrada (tablet o TV) para el QR automático de una empresa. Se abre una vez con el
 * enlace secreto que crea el administrador (#k=…) y queda funcionando sola, sin iniciar sesión:
 * a la hora programada muestra el QR (que rota solo) y fuera de horario indica cuándo empieza el próximo.
 */
@Component({
  selector: 'app-pantalla',
  standalone: true,
  imports: [QRCodeModule],
  templateUrl: './pantalla.component.html',
  styleUrl: './pantalla.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PantallaComponent {
  private readonly servicio = inject(HorariosQrService);
  private readonly destroyRef = inject(DestroyRef);

  readonly estado = signal<EstadoPantalla | null>(null);
  readonly sinClave = signal(false);
  readonly invalida = signal<string | null>(null);
  readonly sinConexion = signal(false);
  readonly ahora = signal(Date.now());

  readonly qrUrl = computed(() => {
    const e = this.estado();
    return e?.activo ? `${origenQr()}/asistir#t=${e.token}` : '';
  });
  readonly relojTexto = computed(() =>
    new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(this.ahora()))
  );
  readonly fechaTexto = computed(() => {
    const texto = new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(this.ahora()));
    return texto.charAt(0).toUpperCase() + texto.slice(1); // «Lunes, 30 de noviembre»
  });
  readonly textoProximo = computed(() => {
    const e = this.estado();
    if (!e || e.activo || !e.proximo) return null;
    const inicio = new Date(e.proximo.inicio);
    const dia = new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long' }).format(inicio);
    return `${e.proximo.nombre}: ${dia} a las ${hora(inicio.getTime())}`;
  });
  readonly textoHasta = computed(() => {
    const e = this.estado();
    return e?.activo ? hora(e.horario.fin) : '';
  });
  readonly segundosQr = computed(() => {
    const e = this.estado();
    return e?.activo ? Math.max(0, Math.ceil((e.token_expira_en - this.ahora()) / 1000)) : 0;
  });

  private clave: string | null = null;
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private bloqueoPantalla: { release(): Promise<void> } | null = null;

  constructor() {
    this.clave = this.leerClave();
    if (!this.clave) {
      this.sinClave.set(true);
      return;
    }

    const reloj = setInterval(() => this.ahora.set(Date.now()), 1000);
    const alVolver = () => {
      if (document.visibilityState === 'visible') {
        void this.mantenerEncendida();
        void this.actualizar();
      }
    };
    document.addEventListener('visibilitychange', alVolver);
    this.destroyRef.onDestroy(() => {
      clearInterval(reloj);
      if (this.temporizador) clearTimeout(this.temporizador);
      document.removeEventListener('visibilitychange', alVolver);
      void this.bloqueoPantalla?.release().catch(() => undefined);
    });

    void this.mantenerEncendida();
    void this.actualizar();
  }

  /** La clave llega en el fragmento (#k=…); se guarda en el navegador y se borra de la dirección. */
  private leerClave(): string | null {
    const coincidencia = /[#&]k=([0-9a-f]{48})/.exec(location.hash);
    if (coincidencia) {
      try {
        localStorage.setItem(CLAVE_GUARDADA, coincidencia[1]);
      } catch {
        // sin almacenamiento: igual funciona mientras la página siga abierta
      }
      history.replaceState(null, '', location.pathname);
      return coincidencia[1];
    }
    try {
      return localStorage.getItem(CLAVE_GUARDADA);
    } catch {
      return null;
    }
  }

  private async actualizar(): Promise<void> {
    if (!this.clave) return;
    if (this.temporizador) clearTimeout(this.temporizador);

    let espera = 30_000;
    try {
      const estado = await this.servicio.estadoPantalla(this.clave);
      this.estado.set(estado);
      this.invalida.set(null);
      this.sinConexion.set(false);
      if (estado.activo) {
        // Pide un QR nuevo unos segundos antes de que venza el actual.
        espera = Math.max(5_000, estado.token_expira_en - Date.now() - 5_000);
      } else if (estado.proximo) {
        espera = Math.min(30_000, Math.max(2_000, new Date(estado.proximo.inicio).getTime() - Date.now() + 1_000));
      }
    } catch (error) {
      if (error instanceof PantallaInvalidaError) {
        this.invalida.set(error.message || 'Esta pantalla no está activa. Pide al administrador un enlace nuevo.');
        this.estado.set(null);
        espera = 60_000;
      } else {
        // Sin internet o servidor caído: se mantiene lo último y se reintenta pronto.
        this.sinConexion.set(true);
        espera = 10_000;
      }
    }
    this.temporizador = setTimeout(() => void this.actualizar(), espera);
  }

  /** Evita que la tablet o TV se apague o bloquee mientras muestra el QR. */
  private async mantenerEncendida(): Promise<void> {
    try {
      const wakeLock = (navigator as Navigator & { wakeLock?: { request(tipo: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wakeLock) this.bloqueoPantalla = await wakeLock.request('screen');
    } catch {
      // no soportado o sin permiso: no es crítico
    }
  }

  async pantallaCompleta(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // el navegador puede no permitirlo
    }
  }
}
