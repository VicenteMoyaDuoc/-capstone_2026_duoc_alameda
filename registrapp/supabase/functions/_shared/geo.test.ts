// Pruebas de la verificación de ubicación.
// Ejecutar con: deno test supabase/functions/_shared/geo.test.ts

import { assert, assertAlmostEquals, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  datosGeoRespuesta,
  distanciaM,
  evaluarEnZonas,
  evaluarUbicacion,
  geoParaHorario,
  resolverGeoDeSesion,
  zonasDeSesion,
  type ConfigGeoInstitucion,
  type GeoDeSesion,
  type PuntoReferencia,
  type SedeConfig
} from './geo.ts';

// Duoc UC, sede Alameda (Av. España 8)
const SEDE = { lat: -33.4489437, lng: -70.6700844 };
const sedeRef: PuntoReferencia = { ...SEDE, radioM: 300 };
const salaRef: PuntoReferencia = { ...SEDE, radioM: 40 };

/** Punto desplazado `metros` hacia el norte de la sede (1° de latitud ≈ 111 195 m). */
function alNorte(metros: number): { lat: number; lng: number } {
  return { lat: SEDE.lat + metros / 111_195, lng: SEDE.lng };
}

Deno.test('distanciaM: mismo punto es 0 y 1° de latitud son ~111 km', () => {
  assertEquals(distanciaM(SEDE.lat, SEDE.lng, SEDE.lat, SEDE.lng), 0);
  assertAlmostEquals(distanciaM(0, 0, 1, 0), 111_195, 50);
});

Deno.test('distanciaM: 100 m al norte miden ~100 m', () => {
  const p = alNorte(100);
  assertAlmostEquals(distanciaM(SEDE.lat, SEDE.lng, p.lat, p.lng), 100, 0.5);
});

Deno.test('off: siempre acepta, incluso sin ubicación', () => {
  assertEquals(evaluarUbicacion('off', sedeRef, undefined), { ok: true, distanciaM: null });
});

Deno.test('sin punto de referencia configurado no se bloquea a nadie', () => {
  assertEquals(evaluarUbicacion('proximidad', null, undefined), { ok: true, distanciaM: null });
});

Deno.test('proximidad: exige ubicación', () => {
  const v = evaluarUbicacion('proximidad', sedeRef, undefined);
  assert(!v.ok && v.code === 'UBICACION_REQUERIDA');
});

Deno.test('proximidad: dentro del campus se acepta y fuera se rechaza', () => {
  assert(evaluarUbicacion('proximidad', sedeRef, { ...alNorte(150), precision: 20 }).ok);
  const lejos = evaluarUbicacion('proximidad', sedeRef, { ...alNorte(2000), precision: 20 });
  assert(!lejos.ok && lejos.code === 'FUERA_DE_RANGO');
});

Deno.test('proximidad: se perdona el error del GPS, con tope de 100 m', () => {
  // a 380 m con ±80 m de error: 380 − 80 = 300 → entra
  assert(evaluarUbicacion('proximidad', sedeRef, { ...alNorte(380), precision: 80 }).ok);
  // a 500 m con ±5000 m de error: el crédito se topa en 100 → 400 > 300 → no entra
  const v = evaluarUbicacion('proximidad', sedeRef, { ...alNorte(500), precision: 5000 });
  assert(!v.ok && v.code === 'FUERA_DE_RANGO');
});

Deno.test('exacta: dentro de la sala y con buena precisión se acepta', () => {
  const v = evaluarUbicacion('exacta', salaRef, { ...alNorte(25), precision: 10 });
  assert(v.ok);
  assertAlmostEquals(v.distanciaM as number, 25, 0.5);
});

Deno.test('exacta: a 60 m (otra sala o pasillo lejano) se rechaza', () => {
  const v = evaluarUbicacion('exacta', salaRef, { ...alNorte(60), precision: 10 });
  assert(!v.ok && v.code === 'FUERA_DE_RANGO');
});

Deno.test('exacta: GPS impreciso (>35 m) se rechaza aunque esté cerca', () => {
  const v = evaluarUbicacion('exacta', salaRef, { ...alNorte(5), precision: 80 });
  assert(!v.ok && v.code === 'UBICACION_IMPRECISA');
});

Deno.test('exacta: no se perdona el error del GPS (a diferencia de proximidad)', () => {
  const v = evaluarUbicacion('exacta', salaRef, { ...alNorte(45), precision: 30 });
  assert(!v.ok && v.code === 'FUERA_DE_RANGO');
});

const ALAMEDA: SedeConfig = { nombre: 'Duoc UC · Sede Alameda', lat: SEDE.lat, lng: SEDE.lng, radio_m: 300 };
// Segunda sede a ~5,5 km (Providencia), para probar varias sedes.
const PROVIDENCIA: SedeConfig = { nombre: 'Sede Providencia', lat: -33.4255, lng: -70.6145, radio_m: 300 };

const configBase: ConfigGeoInstitucion = { geo_modo: 'off', radio_exacto_m: 40, sedes: [ALAMEDA] };

const SIN_GEO: GeoDeSesion = { geo_modo: 'off', geo_lat: null, geo_lng: null, geo_radio_m: null, geo_zonas: null };

Deno.test('sesión en modo off: no guarda punto', () => {
  assertEquals(resolverGeoDeSesion(configBase, undefined), { ok: true, sesion: SIN_GEO });
});

Deno.test('sesión en proximidad: guarda las sedes y no necesita ubicación del profesor', () => {
  const r = resolverGeoDeSesion({ ...configBase, geo_modo: 'proximidad', sedes: [ALAMEDA, PROVIDENCIA] }, undefined);
  assertEquals(r, {
    ok: true,
    sesion: {
      geo_modo: 'proximidad',
      geo_lat: SEDE.lat,
      geo_lng: SEDE.lng,
      geo_radio_m: 300,
      geo_zonas: [
        { nombre: 'Duoc UC · Sede Alameda', lat: SEDE.lat, lng: SEDE.lng, radio_m: 300 },
        { nombre: 'Sede Providencia', lat: -33.4255, lng: -70.6145, radio_m: 300 }
      ]
    }
  });
});

Deno.test('sesión en proximidad sin sedes: no bloquea la clase', () => {
  const r = resolverGeoDeSesion({ ...configBase, geo_modo: 'proximidad', sedes: [] }, undefined);
  assert(r.ok && r.sesion.geo_modo === 'off');
});

Deno.test('sesión exacta: exige la ubicación del profesor', () => {
  const r = resolverGeoDeSesion({ ...configBase, geo_modo: 'exacta' }, undefined);
  assert(!r.ok && r.code === 'UBICACION_REQUERIDA');
});

Deno.test('sesión exacta: el centro es donde está el profesor', () => {
  const profe = { ...alNorte(80), precision: 12 };
  const r = resolverGeoDeSesion({ ...configBase, geo_modo: 'exacta' }, profe);
  assertEquals(r, { ok: true, sesion: { geo_modo: 'exacta', geo_lat: profe.lat, geo_lng: profe.lng, geo_radio_m: 40, geo_zonas: null } });
});

Deno.test('sesión exacta: profesor con GPS impreciso o fuera de todas las sedes no puede iniciar', () => {
  const impreciso = resolverGeoDeSesion({ ...configBase, geo_modo: 'exacta' }, { ...alNorte(10), precision: 90 });
  assert(!impreciso.ok && impreciso.code === 'UBICACION_IMPRECISA');

  const fuera = resolverGeoDeSesion({ ...configBase, geo_modo: 'exacta' }, { ...alNorte(5000), precision: 10 });
  assert(!fuera.ok && fuera.code === 'FUERA_DE_RANGO');
});

Deno.test('sesión exacta: con varias sedes, el profesor puede iniciar desde cualquiera', () => {
  const enProvidencia = { lat: PROVIDENCIA.lat + 0.0003, lng: PROVIDENCIA.lng, precision: 10 };
  const r = resolverGeoDeSesion({ ...configBase, geo_modo: 'exacta', sedes: [ALAMEDA, PROVIDENCIA] }, enProvidencia);
  assert(r.ok && r.sesion.geo_modo === 'exacta');
});

Deno.test('varias sedes: basta con estar en una; si no, se informa la más cercana', () => {
  const zonas = [ALAMEDA, PROVIDENCIA].map((s) => ({ lat: s.lat, lng: s.lng, radioM: s.radio_m, nombre: s.nombre }));

  const enProvidencia = evaluarEnZonas('proximidad', zonas, { lat: PROVIDENCIA.lat, lng: PROVIDENCIA.lng + 0.001, precision: 15 });
  assert(enProvidencia.ok);
  assertEquals(enProvidencia.zona?.nombre, 'Sede Providencia');

  const cercaDeAlameda = evaluarEnZonas('proximidad', zonas, { ...alNorte(1500), precision: 15 });
  assert(!cercaDeAlameda.ok && cercaDeAlameda.code === 'FUERA_DE_RANGO');
  assertEquals(cercaDeAlameda.zona?.nombre, 'Duoc UC · Sede Alameda');

  assertEquals(evaluarEnZonas('proximidad', [], undefined), { ok: true, distanciaM: null, zona: null });
});

Deno.test('jornada por horario: usa la sede del horario o todas; en exacta también exige sede', () => {
  const config = { ...configBase, geo_modo: 'proximidad' as const, sedes: [ALAMEDA, PROVIDENCIA] };
  assertEquals(geoParaHorario(config, PROVIDENCIA).geo_zonas, [{ nombre: 'Sede Providencia', lat: -33.4255, lng: -70.6145, radio_m: 300 }]);
  assertEquals(geoParaHorario(config, null).geo_zonas?.length, 2);
  assertEquals(geoParaHorario({ ...config, geo_modo: 'exacta' }, null).geo_modo, 'proximidad');
  assertEquals(geoParaHorario({ ...config, geo_modo: 'off' }, null).geo_modo, 'off');
});

Deno.test('zonas de una clase: usa geo_zonas o, en clases antiguas, el punto único', () => {
  assertEquals(zonasDeSesion({ geo_zonas: [{ nombre: 'A', lat: 1, lng: 2, radio_m: 300 }] }), [{ lat: 1, lng: 2, radioM: 300, nombre: 'A' }]);
  assertEquals(zonasDeSesion({ geo_lat: 1, geo_lng: 2, geo_radio_m: 40, geo_modo: 'exacta' }), [{ lat: 1, lng: 2, radioM: 40, nombre: 'Lugar del registro' }]);
  assertEquals(zonasDeSesion({}), []);
});

Deno.test('datos para el mapa: incluye la zona permitida en los dos modos y nada si la verificación está apagada', () => {
  const ref = { lat: -33.4489, lng: -70.6701, radioM: 300 };
  assertEquals(datosGeoRespuesta('proximidad', ref, 120), {
    modo: 'proximidad',
    distancia_m: 120,
    zona: { lat: -33.4489, lng: -70.6701, radio_m: 300 }
  });
  assertEquals(datosGeoRespuesta('exacta', { ...ref, radioM: 40 }, 12), {
    modo: 'exacta',
    distancia_m: 12,
    zona: { lat: -33.4489, lng: -70.6701, radio_m: 40 }
  });
  assertEquals(datosGeoRespuesta('proximidad', null, null), { modo: 'proximidad', distancia_m: null });
  assertEquals(datosGeoRespuesta('proximidad', { ...ref, nombre: 'Sede Providencia' }, 50).zona?.nombre, 'Sede Providencia');
  assertEquals(datosGeoRespuesta('off', ref, null), { modo: 'off', distancia_m: null });
});
