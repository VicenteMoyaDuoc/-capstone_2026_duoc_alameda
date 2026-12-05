import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/** Al volver a la pestaña solo se consulta de nuevo si pasó al menos este tiempo. */
const MINIMO_AL_VOLVER_MS = 5_000;

export interface ActualizacionAutomatica {
  /** Cuándo se obtuvieron los datos que están en pantalla (epoch ms). */
  readonly ultima: Signal<number>;
  readonly actualizando: Signal<boolean>;
  /** true si el último intento falló: se siguen mostrando los datos anteriores. */
  readonly fallo: Signal<boolean>;
  /** Consulta de nuevo ya mismo (botón «Actualizar»). */
  ahora(): Promise<void>;
}

/**
 * Actualización por AJAX sin recargar la página: vuelve a pedir los datos cada `cadaMs`, al volver a la
 * pestaña y al recuperar la conexión. No consulta con la pestaña oculta ni sin internet, y nunca hay dos
 * consultas a la vez. `recargar` debe actualizar los datos sin mostrar el estado de carga inicial y
 * lanzar un error si no pudo obtenerlos (así no se borra lo que ya se ve).
 *
 * Debe llamarse en un contexto de inyección (por ejemplo, al declarar un campo del componente).
 */
export function actualizacionAutomatica(recargar: () => Promise<unknown>, cadaMs = 30_000): ActualizacionAutomatica {
  const ultima = signal(Date.now());
  const actualizando = signal(false);
  const fallo = signal(false);

  const ahora = async (): Promise<void> => {
    if (actualizando()) return;
    actualizando.set(true);
    try {
      await recargar();
      ultima.set(Date.now());
      fallo.set(false);
    } catch {
      fallo.set(true);
    } finally {
      actualizando.set(false);
    }
  };

  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
  const conectado = () => typeof navigator === 'undefined' || navigator.onLine !== false;

  const intervalo = setInterval(() => {
    if (visible() && conectado()) void ahora();
  }, cadaMs);

  const alVolver = () => {
    if (visible() && conectado() && Date.now() - ultima() >= MINIMO_AL_VOLVER_MS) void ahora();
  };
  const alReconectar = () => {
    if (visible()) void ahora();
  };
  document.addEventListener('visibilitychange', alVolver);
  window.addEventListener('focus', alVolver);
  window.addEventListener('online', alReconectar);

  inject(DestroyRef).onDestroy(() => {
    clearInterval(intervalo);
    document.removeEventListener('visibilitychange', alVolver);
    window.removeEventListener('focus', alVolver);
    window.removeEventListener('online', alReconectar);
  });

  return { ultima, actualizando, fallo, ahora };
}

/** «hace un momento», «hace 40 s», «hace 3 min». */
export function textoHace(desde: number, ahora: number): string {
  const segundos = Math.max(0, Math.round((ahora - desde) / 1000));
  if (segundos < 10) return 'hace un momento';
  if (segundos < 60) return `hace ${Math.floor(segundos / 10) * 10} s`;
  const minutos = Math.floor(segundos / 60);
  return minutos < 60 ? `hace ${minutos} min` : `hace más de ${Math.floor(minutos / 60)} h`;
}
