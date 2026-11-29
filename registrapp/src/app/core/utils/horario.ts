import type { BloqueHorario } from '../models/models';
import { environment } from '../../../environments/environment';

/**
 * Lógica pura del horario: días, horas y qué clase toca "ahora". Todo se evalúa en America/Santiago (D-10),
 * igual que el resto de la app, sin importar la zona del navegador.
 */

const ZONA = 'America/Santiago';

export interface DiaSemana {
  numero: number;
  corto: string;
  largo: string;
}

/** ISO: 1 = lunes … 7 = domingo. */
export const DIAS_SEMANA: DiaSemana[] = [
  { numero: 1, corto: 'Lun', largo: 'Lunes' },
  { numero: 2, corto: 'Mar', largo: 'Martes' },
  { numero: 3, corto: 'Mié', largo: 'Miércoles' },
  { numero: 4, corto: 'Jue', largo: 'Jueves' },
  { numero: 5, corto: 'Vie', largo: 'Viernes' },
  { numero: 6, corto: 'Sáb', largo: 'Sábado' },
  { numero: 7, corto: 'Dom', largo: 'Domingo' }
];

/** Lunes a viernes: lo habitual en colegios y oficinas. Sábado y domingo se muestran solo si hay bloques. */
export const DIAS_HABILES = DIAS_SEMANA.slice(0, 5);

export function diaPorNumero(numero: number): DiaSemana {
  return DIAS_SEMANA[numero - 1] ?? DIAS_SEMANA[0];
}

/** 'HH:MM' o 'HH:MM:SS' → minutos desde la medianoche. */
export function aMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** 'HH:MM:SS' → 'HH:MM'. */
export function formatoHora(hora: string): string {
  return hora.slice(0, 5);
}

export function rangoHoras(bloque: Pick<BloqueHorario, 'hora_inicio' | 'hora_fin'>): string {
  return `${formatoHora(bloque.hora_inicio)} – ${formatoHora(bloque.hora_fin)}`;
}

/**
 * El "ahora" del horario. Solo en desarrollo se puede fijar con localStorage.setItem('devAhora', '2026-11-27T11:40:00-03:00')
 * para ver cómo se comporta la pantalla a otra hora. En producción siempre es la hora real.
 */
export function ahoraDelHorario(): Date {
  if (!environment.production) {
    try {
      const fijado = localStorage.getItem('devAhora');
      const fecha = fijado ? new Date(fijado) : null;
      if (fecha && !Number.isNaN(fecha.getTime())) return fecha;
    } catch {
      /* sin almacenamiento: hora real */
    }
  }
  return new Date();
}

export interface MomentoSantiago {
  /** 'yyyy-MM-dd' */
  fecha: string;
  /** ISO: 1 = lunes … 7 = domingo */
  dia: number;
  /** minutos desde la medianoche */
  minutos: number;
}

/** El instante dado (por defecto, ahora) visto desde America/Santiago. */
export function momentoEnSantiago(instante: Date = new Date()): MomentoSantiago {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: ZONA,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
      .formatToParts(instante)
      .map((p) => [p.type, p.value])
  );
  const hora = Number(partes['hour']) % 24; // algunos motores devuelven "24" a medianoche
  const fecha = `${partes['year']}-${partes['month']}-${partes['day']}`;
  return { fecha, dia: diaDeLaSemana(fecha), minutos: hora * 60 + Number(partes['minute']) };
}

/** Día ISO (1 = lunes … 7 = domingo) de una fecha 'yyyy-MM-dd'. */
export function diaDeLaSemana(fecha: string): number {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const js = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0 = domingo
  return js === 0 ? 7 : js;
}

/** Suma días a una fecha 'yyyy-MM-dd'. */
export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

export function esReposicion(bloque: Pick<BloqueHorario, 'fecha'>): boolean {
  return bloque.fecha !== null;
}

/** ¿El bloque se dicta en esa fecha? Los regulares, según el día de la semana; las reposiciones, solo su fecha. */
export function aplicaEnFecha(bloque: BloqueHorario, fecha: string): boolean {
  return bloque.fecha === null ? bloque.dia_semana === diaDeLaSemana(fecha) : bloque.fecha === fecha;
}

export function ordenarBloques<T extends BloqueHorario>(bloques: T[]): T[] {
  return [...bloques].sort(
    (a, b) => a.dia_semana - b.dia_semana || aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio) || (a.fecha ?? '').localeCompare(b.fecha ?? '')
  );
}

/** Bloques de una fecha concreta, en orden de hora. */
export function bloquesDeLaFecha<T extends BloqueHorario>(bloques: T[], fecha: string): T[] {
  return bloques
    .filter((b) => aplicaEnFecha(b, fecha))
    .sort((a, b) => aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio));
}

export interface ProximoBloque<T extends BloqueHorario> {
  bloque: T;
  fecha: string;
  /** días desde hoy (0 = hoy) */
  enDias: number;
}

export interface EstadoHorario<T extends BloqueHorario> {
  /** La clase que está en curso en este momento, si la hay. */
  actual: T | null;
  /** La próxima clase (hoy más tarde o en los días que vienen), si la hay. */
  siguiente: ProximoBloque<T> | null;
}

/**
 * Qué clase toca en este momento y cuál sigue. `margenMin` adelanta el inicio: el profesor suele abrir
 * la sesión unos minutos antes de la hora, y ese rato ya cuenta como "la clase de ahora".
 */
export function estadoDelHorario<T extends BloqueHorario>(bloques: T[], momento: MomentoSantiago, margenMin = 10): EstadoHorario<T> {
  const deHoy = bloquesDeLaFecha(bloques, momento.fecha);
  const actual =
    deHoy.find((b) => momento.minutos >= aMinutos(b.hora_inicio) - margenMin && momento.minutos < aMinutos(b.hora_fin)) ?? null;

  for (let enDias = 0; enDias <= 7; enDias++) {
    const fecha = sumarDias(momento.fecha, enDias);
    const candidatos = bloquesDeLaFecha(bloques, fecha).filter((b) => {
      if (enDias > 0) return true;
      if (actual && b.id === actual.id) return false;
      return aMinutos(b.hora_inicio) - margenMin > momento.minutos;
    });
    if (candidatos.length > 0) {
      return { actual, siguiente: { bloque: candidatos[0], fecha, enDias } };
    }
  }

  return { actual, siguiente: null };
}

/**
 * ¿Una clase abierta está fuera del horario (reposición, clase adelantada…)? Si no hay horario cargado no se
 * puede afirmar nada y devuelve false.
 */
export function esFueraDeHorario<T extends BloqueHorario>(
  bloques: T[],
  momento: MomentoSantiago,
  grupoId: string,
  asignaturaId: string | null,
  margenMin = 10
): boolean {
  if (bloques.length === 0) return false;
  const actual = estadoDelHorario(bloques, momento, margenMin).actual;
  return !(actual && actual.grupo_id === grupoId && actual.asignatura_id === asignaturaId);
}

/**
 * ¿Dos bloques chocan? Igual que la regla de la base de datos: mismo día de la semana, fechas compatibles
 * (un bloque regular choca con una reposición de ese día) y horas que se cruzan.
 */
export function bloquesChocan(a: Pick<BloqueHorario, 'dia_semana' | 'fecha' | 'hora_inicio' | 'hora_fin'>, b: typeof a): boolean {
  if (a.dia_semana !== b.dia_semana) return false;
  if (a.fecha !== null && b.fecha !== null && a.fecha !== b.fecha) return false;
  return aMinutos(a.hora_inicio) < aMinutos(b.hora_fin) && aMinutos(b.hora_inicio) < aMinutos(a.hora_fin);
}

/** "Hoy", "Mañana" o el nombre del día: cuándo es la próxima clase. */
export function textoCuando(enDias: number, dia: number): string {
  if (enDias === 0) return 'Hoy';
  if (enDias === 1) return 'Mañana';
  return diaPorNumero(dia).largo;
}

/** 'yyyy-MM-dd' → "mié 5 nov" (se arma con partes para no correr el día por zona horaria). */
export function fechaCorta(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return new Date(anio, mes - 1, dia).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');
}
