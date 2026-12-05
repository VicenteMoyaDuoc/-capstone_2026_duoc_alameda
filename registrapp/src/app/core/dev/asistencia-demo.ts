/**
 * SOLO DEMOSTRACIÓN — simula las funciones del servidor que crean el QR y registran la asistencia
 * (sesion-asistencia, registrar-asistencia y pantalla-qr) sobre los datos en memoria, que se comparten
 * entre dispositivos. Usa la misma lógica de ubicación que el servidor real.
 */
import { datosGeoRespuesta, evaluarEnZonas, mensajeGeo, type ModoGeo, type PuntoReferencia, type Ubicacion } from '../../../../supabase/functions/_shared/geo';
import { usuarioDemoActual, type BaseDeDatosDev, type Fila } from './dev-datos';

/** Margen sobre la vigencia del QR: en la demostración hay que dar tiempo a elegir la persona y dar permisos. */
const GRACIA_QR_MS = 120_000;
/** Token que usan los accesos «marca asistencia» de la lista (sin escanear). */
export const TOKEN_ACCESO_DIRECTO = 'DEMO';

interface Respuesta {
  data: unknown;
  error: null;
}

const ok = (data: unknown): Respuesta => ({ data: { ok: true, data }, error: null });
const rechazo = (code: string, message: string, data?: unknown): Respuesta => ({ data: { ok: false, code, message, data }, error: null });
const azar = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
const diaLocal = (ahora: number) => new Date(ahora).toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });

/** Tipo de cuenta que lleva el token del QR (para que el celular cargue los datos correctos). */
export function tipoDeToken(token: string): 'educativa' | 'corporativa' | null {
  if (token.startsWith('DEMO-e-')) return 'educativa';
  if (token.startsWith('DEMO-c-')) return 'corporativa';
  return null;
}

function crearToken(db: BaseDeDatosDev, datos: Fila, ttlSeg: number) {
  const ahora = Date.now();
  // los vencidos hace rato se eliminan para que la lista no crezca sin límite
  for (let i = db.tokens_demo.length - 1; i >= 0; i--) {
    if ((db.tokens_demo[i]['expira'] as number) < ahora - 10 * 60_000) db.tokens_demo.splice(i, 1);
  }
  const letra = db.instituciones[0]['tipo'] === 'corporativa' ? 'c' : 'e';
  const id = `DEMO-${letra}-${azar()}`;
  const expira = ahora + ttlSeg * 1000;
  db.tokens_demo.push({ id, expira, ...datos });
  return { token: id, servidor_ahora: ahora, token_expira_en: expira };
}

function nuevaSesion(db: BaseDeDatosDev, datos: Fila, duracionMin: number): Fila {
  const ahora = Date.now();
  const institucion = db.instituciones[0];
  const sesion: Fila = {
    id: `demo-${azar()}`,
    institucion_id: institucion['id'],
    asignatura_id: null,
    inicio: new Date(ahora).toISOString(),
    expira_en: new Date(ahora + duracionMin * 60_000).toISOString(),
    cerrada_en: null,
    tolerancia_min: institucion['tolerancia_min'],
    qr_ttl_seg: institucion['qr_ttl_seg'] ?? 30,
    ...datos
  };
  db.sesiones_asistencia.push(sesion);
  return sesion;
}

const abierta = (s: Fila, ahora: number) => !s['cerrada_en'] && new Date(s['expira_en'] as string).getTime() > ahora;

/** Profesor o jefe de área: iniciar, renovar y cerrar. */
export function sesionAsistenciaDemo(db: BaseDeDatosDev, body: Fila): Respuesta {
  const ahora = Date.now();
  const ttl = (db.instituciones[0]['qr_ttl_seg'] as number) ?? 30;

  if (body['accion'] === 'iniciar') {
    const grupo = db.grupos.find((g) => g['id'] === body['grupo_id']) ?? db.grupos[0];
    const asignaturaId = (body['asignatura_id'] as string | null) ?? null;
    const sesion =
      db.sesiones_asistencia.find((s) => s['grupo_id'] === grupo['id'] && (s['asignatura_id'] ?? null) === asignaturaId && abierta(s, ahora)) ??
      nuevaSesion(
        db,
        { grupo_id: grupo['id'], asignatura_id: asignaturaId, creada_por: usuarioDemoActual(db)['id'] },
        (db.instituciones[0]['duracion_sesion_min'] as number) ?? 60
      );
    return ok({ sesion, ...crearToken(db, { sesion_id: sesion['id'] }, ttl) });
  }

  const sesion = db.sesiones_asistencia.find((s) => s['id'] === body['sesion_id']);
  if (body['accion'] === 'cerrar') {
    if (sesion) sesion['cerrada_en'] = new Date(ahora).toISOString();
    return ok({ servidor_ahora: ahora });
  }
  if (!sesion || !abierta(sesion, ahora)) return rechazo('SESION_CERRADA', 'La clase ya está cerrada.');
  return ok(crearToken(db, { sesion_id: sesion['id'] }, ttl));
}

/** Pantalla de la entrada (empresa): abre la jornada del día de cada departamento y entrega un QR para todos. */
export function pantallaQrDemo(db: BaseDeDatosDev, body: Fila): Respuesta {
  if (!/^[0-9a-f]{48}$/.test(String(body['clave'] ?? ''))) return rechazo('pantalla_invalida', 'Este enlace de pantalla no es válido.');
  const ahora = Date.now();
  const dia = diaLocal(ahora);
  for (const grupo of db.grupos.filter((g) => g['activo'] !== false)) {
    const id = `jornada-${dia}-${grupo['id']}`;
    if (!db.sesiones_asistencia.some((s) => s['id'] === id)) {
      nuevaSesion(db, { id, grupo_id: grupo['id'], creada_por: grupo['responsable_id'], horario: dia }, 600);
    }
  }
  const token = crearToken(db, { horario: dia }, 30);
  return ok({
    activo: true,
    institucion: db.instituciones[0]['nombre'],
    pantalla: 'Recepción (demostración)',
    horario: { nombre: 'Entrada', inicio: new Date(ahora - 10 * 60_000).toISOString(), fin: new Date(ahora + 50 * 60_000).toISOString(), tolerancia_min: 10 },
    ...token
  });
}

/** Quien escanea el QR (o usa el acceso directo de la lista). */
export function registrarAsistenciaDemo(db: BaseDeDatosDev, body: Fila): Respuesta {
  const ahora = Date.now();
  const persona = usuarioDemoActual(db);
  const grupoId = (persona['grupo_id'] as string | null) ?? (db.grupos[0]['id'] as string);
  const texto = String(body['token'] ?? '');
  const directo = texto === TOKEN_ACCESO_DIRECTO || texto.startsWith('DEMO-HORARIO');
  let sesion: Fila | undefined;

  if (directo) {
    sesion =
      db.sesiones_asistencia.find((s) => s['grupo_id'] === grupoId && abierta(s, ahora)) ??
      nuevaSesion(db, { grupo_id: grupoId, creada_por: db.grupos.find((g) => g['id'] === grupoId)?.['responsable_id'] }, 60);
  } else {
    const token = db.tokens_demo.find((t) => t['id'] === texto);
    if (!token) return rechazo('QR_INVALIDO', 'Este código QR no es válido.');
    if (ahora > (token['expira'] as number) + GRACIA_QR_MS) return rechazo('QR_EXPIRADO', 'El código venció. Escanea el que está en pantalla ahora.');
    sesion = token['horario']
      ? db.sesiones_asistencia.find((s) => s['id'] === `jornada-${token['horario']}-${grupoId}`)
      : db.sesiones_asistencia.find((s) => s['id'] === token['sesion_id']);
    if (!sesion || !abierta(sesion, ahora)) return rechazo('SESION_CERRADA', 'La clase ya está cerrada.');
    if (sesion['grupo_id'] !== grupoId) return rechazo('NO_PERTENECE', 'Este código no corresponde a tu curso o departamento.');
  }

  const yaRegistrada = db.asistencias.find((a) => a['sesion_id'] === sesion['id'] && a['usuario_id'] === persona['id']);
  if (yaRegistrada && !directo) return rechazo('YA_REGISTRADO', 'Ya registraste tu asistencia en esta clase.');

  // Proximidad: cualquiera de las sedes activas. Exacta (simulada): el «lugar del registro» es la primera sede.
  const institucion = db.instituciones[0];
  const modo = (institucion['geo_modo'] ?? 'off') as ModoGeo;
  const activas = db.sedes.filter((s) => s['activa']);
  const zonas: PuntoReferencia[] =
    modo === 'exacta'
      ? activas.slice(0, 1).map((s) => ({ lat: s['lat'] as number, lng: s['lng'] as number, radioM: (institucion['radio_exacto_m'] as number) ?? 40, nombre: 'Lugar del registro' }))
      : activas.map((s) => ({ lat: s['lat'] as number, lng: s['lng'] as number, radioM: s['radio_m'] as number, nombre: s['nombre'] as string }));
  const veredicto = evaluarEnZonas(modo, zonas, body['ubicacion'] as Ubicacion | undefined);
  if (!veredicto.ok) {
    return rechazo(veredicto.code, mensajeGeo(veredicto.code, modo, 'alumno'), datosGeoRespuesta(modo, veredicto.zona, veredicto.distanciaM));
  }

  const limite = new Date(sesion['inicio'] as string).getTime() + ((sesion['tolerancia_min'] as number) ?? 10) * 60_000;
  const estado = ahora <= limite ? 'puntual' : 'tardanza';
  const registrado = new Date(ahora).toISOString();
  if (!yaRegistrada) {
    db.asistencias.push({
      id: `asis-${azar()}`,
      institucion_id: sesion['institucion_id'],
      sesion_id: sesion['id'],
      grupo_id: grupoId,
      asignatura_id: sesion['asignatura_id'] ?? null,
      usuario_id: persona['id'],
      estado,
      origen: 'qr',
      registrado_en: registrado,
      geo_distancia_m: veredicto.distanciaM
    });
  }

  const grupo = db.grupos.find((g) => g['id'] === grupoId);
  const asignatura = db.asignaturas.find((a) => a['id'] === sesion['asignatura_id']);
  return ok({
    estado,
    registrado_en: registrado,
    grupo: grupo ? { id: grupo['id'], nombre: grupo['nombre'] } : null,
    asignatura: asignatura ? { id: asignatura['id'], nombre: asignatura['nombre'] } : null,
    sesion: { id: sesion['id'] },
    geo: modo === 'off' || !veredicto.zona ? null : datosGeoRespuesta(modo, veredicto.zona, veredicto.distanciaM)
  });
}
