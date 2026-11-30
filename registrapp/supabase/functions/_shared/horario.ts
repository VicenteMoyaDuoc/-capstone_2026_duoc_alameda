// QR automático por horario: cálculo de la ventana activa en la zona horaria de la institución.
// Lógica pura (sin red ni base de datos) para poder probarla con `deno test`.

export const ZONA_HORARIA = 'America/Santiago';

export interface HorarioQr {
  id: string;
  nombre: string;
  /** Días ISO: 1 = lunes … 7 = domingo. */
  dias: number[];
  /** "HH:MM" o "HH:MM:SS" (hora local de la institución). */
  hora_inicio: string;
  duracion_min: number;
  tolerancia_min: number;
  sede_id: string | null;
  activo: boolean;
}

export interface VentanaActiva {
  horario: HorarioQr;
  /** Día local de la jornada, AAAA-MM-DD. */
  ocurrencia: string;
  inicio: Date;
  fin: Date;
}

interface PartesLocales {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

const formatos = new Map<string, Intl.DateTimeFormat>();

function formato(zona: string): Intl.DateTimeFormat {
  let f = formatos.get(zona);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zona,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    formatos.set(zona, f);
  }
  return f;
}

/** Fecha y hora "de reloj" en la zona dada. */
export function partesEnZona(fecha: Date, zona: string): PartesLocales {
  const valores: Record<string, number> = {};
  for (const p of formato(zona).formatToParts(fecha)) {
    if (p.type !== 'literal') valores[p.type] = Number(p.value);
  }
  return { anio: valores['year'], mes: valores['month'], dia: valores['day'], hora: valores['hour'], minuto: valores['minute'], segundo: valores['second'] };
}

/** Minutos que la zona está desplazada respecto de UTC en ese instante (Chile: -180 o -240). */
function desfaseMin(fecha: Date, zona: string): number {
  const p = partesEnZona(fecha, zona);
  const comoUtc = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  return Math.round((comoUtc - Math.floor(fecha.getTime() / 1000) * 1000) / 60000);
}

/** Instante UTC de una fecha y hora locales (AAAA-MM-DD + HH:MM[:SS]) en la zona dada. */
export function aInstante(fechaLocal: string, hora: string, zona: string): Date {
  const [anio, mes, dia] = fechaLocal.split('-').map(Number);
  const [h, m, s] = hora.split(':').map(Number);
  const comoUtc = Date.UTC(anio, mes - 1, dia, h, m, s || 0);
  // Dos pasadas: la segunda corrige si el cambio de horario cae entre medio.
  let instante = comoUtc - desfaseMin(new Date(comoUtc), zona) * 60000;
  instante = comoUtc - desfaseMin(new Date(instante), zona) * 60000;
  return new Date(instante);
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

/** Día local (AAAA-MM-DD) de un instante, desplazado `dias` días. */
function diaLocal(fecha: Date, zona: string, dias = 0): string {
  const p = partesEnZona(fecha, zona);
  const base = new Date(Date.UTC(p.anio, p.mes - 1, p.dia + dias));
  return `${base.getUTCFullYear()}-${dosDigitos(base.getUTCMonth() + 1)}-${dosDigitos(base.getUTCDate())}`;
}

/** Día de la semana ISO (1 = lunes … 7 = domingo) de un día local AAAA-MM-DD. */
export function diaSemanaIso(fechaLocal: string): number {
  const [anio, mes, dia] = fechaLocal.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return d === 0 ? 7 : d;
}

function ventanaDe(horario: HorarioQr, fechaLocal: string, zona: string): VentanaActiva {
  const inicio = aInstante(fechaLocal, horario.hora_inicio, zona);
  return { horario, ocurrencia: fechaLocal, inicio, fin: new Date(inicio.getTime() + horario.duracion_min * 60000) };
}

/**
 * Horario en curso ahora. Mira hoy y ayer (por si una jornada cruza la medianoche).
 * Si hay varios a la vez, elige el que empezó primero.
 */
export function horarioActivo(horarios: HorarioQr[], ahora: Date, zona = ZONA_HORARIA): VentanaActiva | null {
  const candidatas: VentanaActiva[] = [];
  for (const horario of horarios) {
    if (!horario.activo) continue;
    for (const desplazamiento of [0, -1]) {
      const fecha = diaLocal(ahora, zona, desplazamiento);
      if (!horario.dias.includes(diaSemanaIso(fecha))) continue;
      const v = ventanaDe(horario, fecha, zona);
      if (ahora >= v.inicio && ahora < v.fin) candidatas.push(v);
    }
  }
  candidatas.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
  return candidatas[0] ?? null;
}

/** Próximo inicio (en los próximos 8 días) de cualquiera de los horarios activos. */
export function proximoInicio(horarios: HorarioQr[], ahora: Date, zona = ZONA_HORARIA): VentanaActiva | null {
  let mejor: VentanaActiva | null = null;
  for (const horario of horarios) {
    if (!horario.activo) continue;
    for (let d = 0; d <= 8; d++) {
      const fecha = diaLocal(ahora, zona, d);
      if (!horario.dias.includes(diaSemanaIso(fecha))) continue;
      const v = ventanaDe(horario, fecha, zona);
      if (v.inicio > ahora && (!mejor || v.inicio < mejor.inicio)) mejor = v;
    }
  }
  return mejor;
}
