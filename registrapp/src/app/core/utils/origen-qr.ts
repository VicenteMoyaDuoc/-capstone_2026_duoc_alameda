import { signal } from '@angular/core';
import { environment } from '../../../environments/environment';

/** Dirección de la app en la red local (solo en la demostración con Docker levantada con LAN_IP). */
export const urlLan = signal<string | null>(null);

export async function cargarInfoDemo(): Promise<void> {
  if (!environment.demo) return;
  try {
    const respuesta = await fetch('/demo-api/info', { cache: 'no-store' });
    if (!respuesta.ok) {
      await respuesta.text().catch(() => undefined);
      return;
    }
    const info = (await respuesta.json()) as { lan?: string | null };
    urlLan.set(info.lan ?? null);
  } catch {
    // sin servidor de demostración
  }
}

/**
 * Dirección que se pone dentro del QR. Normalmente es la misma donde está abierta la app; en la
 * demostración, si el computador la abrió como «localhost», se usa la de la red local para que los
 * celulares puedan abrirla.
 */
export function origenQr(): string {
  const lan = urlLan();
  return environment.demo && lan && ['localhost', '127.0.0.1'].includes(location.hostname) ? lan : location.origin;
}
