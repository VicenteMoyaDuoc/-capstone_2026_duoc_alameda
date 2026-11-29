import { lunesDe } from './calendario';

/**
 * Ayudas de presentación del calendario del horario: cuántas semanas separan dos fechas, qué color tiene
 * cada asignatura y cómo se rotula un mes.
 */

const SEMANA_MS = 7 * 86_400_000;

/** Semanas completas entre la semana de `desde` y la de `hasta` (negativo si `hasta` es anterior). */
export function semanasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(lunesDe(hasta)) - Date.parse(lunesDe(desde))) / SEMANA_MS);
}

/** Cantidad de tonos distintos que se reparten entre las asignaturas. */
export const TONOS_CALENDARIO = 6;

/** Hash estable: la misma asignatura siempre sale del mismo tono (0 … TONOS_CALENDARIO - 1). */
export function tonoDe(texto: string): number {
  let hash = 0;
  for (const caracter of texto.toLowerCase().trim()) hash = (hash * 31 + caracter.charCodeAt(0)) >>> 0;
  return hash % TONOS_CALENDARIO;
}

/** "noviembre de 2026" → "Noviembre de 2026". */
export function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
