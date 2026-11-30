// Verificación de ubicación para la asistencia. Lógica pura (sin red ni base de datos)
// para poder probarla con `deno test supabase/functions/_shared/geo.test.ts`.

export type ModoGeo = 'off' | 'proximidad' | 'exacta';

export interface Ubicacion {
  lat: number;
  lng: number;
  /** Radio de error del GPS en metros (coords.accuracy). */
  precision: number;
}

export interface PuntoReferencia {
  lat: number;
  lng: number;
  radioM: number;
  /** Nombre que ve la persona en el mapa (por ejemplo, el de la sede). */
  nombre?: string;
}

export type CodigoGeo = 'UBICACION_REQUERIDA' | 'UBICACION_IMPRECISA' | 'FUERA_DE_RANGO';

export type VeredictoGeo = { ok: true; distanciaM: number | null } | { ok: false; code: CodigoGeo; distanciaM: number | null };

/** Veredicto contra varias zonas: además indica qué zona se usó (la que cumple o, si ninguna, la más cercana). */
export type VeredictoZonas = VeredictoGeo & { zona: PuntoReferencia | null };

/** Modo "exacta": si el GPS dice tener un error mayor a esto, se pide intentar de nuevo. */
export const PRECISION_MAX_EXACTA_M = 35;

/** Modo "proximidad": cuánto error del GPS se le perdona a quien registra, como máximo. */
export const CREDITO_PRECISION_MAX_M = 100;

/** Distancia en metros entre dos puntos (fórmula de Haversine). */
export function distanciaM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = (grados: number) => (grados * Math.PI) / 180;
  const h = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const redondear = (n: number): number => Math.round(n * 10) / 10;

/**
 * Decide si una ubicación cumple la regla de una zona.
 * - off, o sin punto de referencia configurado → se acepta (no se bloquea por mala configuración).
 * - exacta: la precisión del GPS debe ser buena y la distancia no puede superar el radio.
 * - proximidad: se descuenta el error del GPS (hasta 100 m) antes de comparar con el radio.
 */
export function evaluarUbicacion(modo: ModoGeo, referencia: PuntoReferencia | null, ubicacion: Ubicacion | undefined): VeredictoGeo {
  if (modo === 'off' || !referencia) return { ok: true, distanciaM: null };
  if (!ubicacion) return { ok: false, code: 'UBICACION_REQUERIDA', distanciaM: null };

  const d = redondear(distanciaM(ubicacion.lat, ubicacion.lng, referencia.lat, referencia.lng));

  if (modo === 'exacta') {
    if (ubicacion.precision > PRECISION_MAX_EXACTA_M) return { ok: false, code: 'UBICACION_IMPRECISA', distanciaM: d };
    return d <= referencia.radioM ? { ok: true, distanciaM: d } : { ok: false, code: 'FUERA_DE_RANGO', distanciaM: d };
  }

  const credito = Math.min(Math.max(ubicacion.precision, 0), CREDITO_PRECISION_MAX_M);
  return d - credito <= referencia.radioM ? { ok: true, distanciaM: d } : { ok: false, code: 'FUERA_DE_RANGO', distanciaM: d };
}

/**
 * Igual que evaluarUbicacion, pero con varias zonas permitidas (por ejemplo, varias sedes):
 * basta con cumplir una. Si ninguna se cumple, el rechazo se informa respecto de la más cercana.
 */
export function evaluarEnZonas(modo: ModoGeo, zonas: PuntoReferencia[], ubicacion: Ubicacion | undefined): VeredictoZonas {
  if (modo === 'off' || zonas.length === 0) return { ok: true, distanciaM: null, zona: null };
  if (!ubicacion) return { ok: false, code: 'UBICACION_REQUERIDA', distanciaM: null, zona: null };

  const evaluadas = zonas
    .map((zona) => ({ zona, veredicto: evaluarUbicacion(modo, zona, ubicacion) }))
    .sort((a, b) => (a.veredicto.distanciaM ?? 0) - (b.veredicto.distanciaM ?? 0));

  const cumple = evaluadas.find((e) => e.veredicto.ok);
  const elegida = cumple ?? evaluadas[0];
  return { ...elegida.veredicto, zona: elegida.zona };
}

/** Sede activa tal como la entrega la base de datos. */
export interface SedeConfig {
  nombre: string;
  lat: number;
  lng: number;
  radio_m: number;
}

export interface ConfigGeoInstitucion {
  geo_modo: ModoGeo;
  radio_exacto_m: number;
  /** Sedes activas de la institución. */
  sedes: SedeConfig[];
}

/** Zona guardada en la clase (columna geo_zonas). */
export interface ZonaGuardada {
  nombre: string;
  lat: number;
  lng: number;
  radio_m: number;
}

export interface GeoDeSesion {
  geo_modo: ModoGeo;
  geo_lat: number | null;
  geo_lng: number | null;
  geo_radio_m: number | null;
  geo_zonas: ZonaGuardada[] | null;
}

export type ResolucionGeoSesion = { ok: true; sesion: GeoDeSesion } | { ok: false; code: CodigoGeo };

const SIN_GEO: GeoDeSesion = { geo_modo: 'off', geo_lat: null, geo_lng: null, geo_radio_m: null, geo_zonas: null };

const aZona = (s: SedeConfig): PuntoReferencia => ({ lat: s.lat, lng: s.lng, radioM: s.radio_m, nombre: s.nombre });
const aGuardada = (s: SedeConfig): ZonaGuardada => ({ nombre: s.nombre, lat: s.lat, lng: s.lng, radio_m: s.radio_m });

/** Regla "estar en alguna de estas sedes" lista para guardarse en la clase. */
function proximidadEnSedes(sedes: SedeConfig[]): GeoDeSesion {
  if (sedes.length === 0) return SIN_GEO; // sin sedes no hay con qué comparar: no se bloquea a nadie
  const primera = sedes[0];
  return { geo_modo: 'proximidad', geo_lat: primera.lat, geo_lng: primera.lng, geo_radio_m: primera.radio_m, geo_zonas: sedes.map(aGuardada) };
}

/**
 * Fija la regla de ubicación de una clase al iniciarla (la usa sesion-asistencia).
 * - proximidad: vale cualquiera de las sedes activas.
 * - exacta: el centro es donde está quien inicia ahora; por eso su ubicación es obligatoria,
 *   debe ser precisa y, si hay sedes configuradas, debe estar dentro de alguna.
 */
export function resolverGeoDeSesion(config: ConfigGeoInstitucion, ubicacionProfesor: Ubicacion | undefined): ResolucionGeoSesion {
  if (config.geo_modo === 'off') return { ok: true, sesion: SIN_GEO };
  if (config.geo_modo === 'proximidad') return { ok: true, sesion: proximidadEnSedes(config.sedes) };

  if (!ubicacionProfesor) return { ok: false, code: 'UBICACION_REQUERIDA' };
  if (ubicacionProfesor.precision > PRECISION_MAX_EXACTA_M) return { ok: false, code: 'UBICACION_IMPRECISA' };

  if (config.sedes.length > 0) {
    const dentroDeSede = evaluarEnZonas('proximidad', config.sedes.map(aZona), ubicacionProfesor);
    if (!dentroDeSede.ok) return { ok: false, code: 'FUERA_DE_RANGO' };
  }

  return {
    ok: true,
    sesion: { geo_modo: 'exacta', geo_lat: ubicacionProfesor.lat, geo_lng: ubicacionProfesor.lng, geo_radio_m: config.radio_exacto_m, geo_zonas: null }
  };
}

/**
 * Regla de una jornada abierta automáticamente por un horario (pantalla fija, sin nadie que inicie).
 * No hay un "profesor" cuya posición fije el centro: aunque la institución use el modo exacta,
 * se exige estar en la sede del horario (o en cualquier sede activa si el horario no indica una).
 */
export function geoParaHorario(config: ConfigGeoInstitucion, sedeDelHorario: SedeConfig | null): GeoDeSesion {
  if (config.geo_modo === 'off') return SIN_GEO;
  return proximidadEnSedes(sedeDelHorario ? [sedeDelHorario] : config.sedes);
}

/** Zonas permitidas de una clase ya abierta: las guardadas en geo_zonas o, si no hay, el punto único (geo_lat/lng). */
export function zonasDeSesion(sesion: {
  geo_zonas?: unknown;
  geo_lat?: number | null;
  geo_lng?: number | null;
  geo_radio_m?: number | null;
  geo_modo?: ModoGeo | null;
}): PuntoReferencia[] {
  if (Array.isArray(sesion.geo_zonas) && sesion.geo_zonas.length > 0) {
    return (sesion.geo_zonas as ZonaGuardada[])
      .filter((z) => typeof z?.lat === 'number' && typeof z?.lng === 'number' && typeof z?.radio_m === 'number')
      .map((z) => ({ lat: z.lat, lng: z.lng, radioM: z.radio_m, nombre: z.nombre }));
  }
  if (sesion.geo_lat != null && sesion.geo_lng != null && sesion.geo_radio_m != null) {
    return [{ lat: sesion.geo_lat, lng: sesion.geo_lng, radioM: sesion.geo_radio_m, nombre: sesion.geo_modo === 'exacta' ? 'Lugar del registro' : 'Sede' }];
  }
  return [];
}

/**
 * Texto que ve el usuario. Es neutro para que sirva a colegios y empresas.
 * `quien` distingue a quien registra asistencia de quien inicia el registro (profesor o jefe de área).
 */
export function mensajeGeo(code: CodigoGeo, modo: ModoGeo, quien: 'alumno' | 'profesor'): string {
  switch (code) {
    case 'UBICACION_REQUERIDA':
      return 'Debes permitir el acceso a tu ubicación para continuar.';
    case 'UBICACION_IMPRECISA':
      return 'No se pudo precisar tu ubicación. Acércate a una ventana, espera unos segundos e intenta de nuevo.';
    case 'FUERA_DE_RANGO':
      if (quien === 'profesor') return 'Para iniciar el registro de asistencia debes estar en una de las sedes.';
      return modo === 'exacta'
        ? 'Estás lejos del lugar donde se inició el registro. Acércate y vuelve a intentarlo.'
        : 'Parece que no estás en la sede. Debes estar en el lugar para registrar tu asistencia.';
  }
}

/** Lo que el servidor le devuelve a quien registra, para mostrarle el mapa y la distancia. */
export interface DatosGeoRespuesta {
  modo: ModoGeo;
  distancia_m: number | null;
  /**
   * Zona permitida usada para decidir: en proximidad, la sede que cumple (o la más cercana);
   * en exacta, el punto donde se inició el registro, que es el mismo para todos los presentes.
   */
  zona?: { lat: number; lng: number; radio_m: number; nombre?: string };
}

export function datosGeoRespuesta(modo: ModoGeo, referencia: PuntoReferencia | null, distancia: number | null): DatosGeoRespuesta {
  const datos: DatosGeoRespuesta = { modo, distancia_m: distancia };
  if (modo !== 'off' && referencia) {
    datos.zona = { lat: referencia.lat, lng: referencia.lng, radio_m: referencia.radioM };
    if (referencia.nombre) datos.zona.nombre = referencia.nombre;
  }
  return datos;
}
