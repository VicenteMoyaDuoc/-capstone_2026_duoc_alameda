/**
 * SOLO DESARROLLO — cliente de Supabase falso, en memoria, con la parte de la API que usa la app.
 * Lo crea SupabaseService cuando `environment.devRolFalso` tiene un rol.
 * Los cambios (crear/editar/borrar) viven en memoria y se pierden al recargar la página.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BaseDeDatosDev, Fila, ID_DEV_POR_ROL, calcularVista, crearBaseDeDatosDev, rolFalsoActivo } from './dev-datos';
import { bloquesChocan } from '../utils/horario';
import { finDelPeriodo } from '../utils/calendario';
// La misma lógica de ubicación que ejecutará la Edge Function real `registrar-asistencia`.
import { datosGeoRespuesta, evaluarEnZonas, mensajeGeo, type ModoGeo, type PuntoReferencia, type Ubicacion } from '../../../../supabase/functions/_shared/geo';

interface Respuesta {
  data: unknown;
  error: { message: string; code?: string } | null;
  count: number | null;
}

type Predicado = (fila: Fila) => boolean;

const VISTAS = ['v_asistencia_detalle', 'v_resumen_grupo', 'v_resumen_persona'];

function comparar(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function coincideIlike(valor: unknown, patron: string): boolean {
  const expresion = new RegExp('^' + patron.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
  return expresion.test(String(valor ?? ''));
}

/** Convierte un filtro de PostgREST (`col.op.valor`) en un predicado. */
function predicadoDeFiltro(texto: string): Predicado {
  const [columna, operador, ...resto] = texto.split('.');
  const valor = resto.join('.');
  switch (operador) {
    case 'ilike':
      return (f) => coincideIlike(f[columna], valor);
    case 'eq':
      return (f) => String(f[columna]) === valor;
    default:
      return () => true;
  }
}

/** Las mismas reglas que el trigger validar_bloque_horario de la base de datos (migración 14). */
function errorDeBloque(db: BaseDeDatosDev, bloque: Fila): { message: string; code: string } | null {
  const responsableDe = (b: Fila): string | null => {
    const fuente = b['asignatura_id']
      ? db.asignaturas.find((a) => a['id'] === b['asignatura_id'])
      : db.grupos.find((g) => g['id'] === b['grupo_id']);
    return (fuente?.['responsable_id'] as string | null | undefined) ?? null;
  };

  if (String(bloque['hora_fin']) <= String(bloque['hora_inicio'])) {
    return { message: 'violates check constraint "bloques_horas_validas"', code: '23514' };
  }
  const otros = db.bloques_horario.filter((b) => b['id'] !== bloque['id']);
  const chocanConCurso = otros.some((b) => b['grupo_id'] === bloque['grupo_id'] && bloquesChocan(b as never, bloque as never));
  if (chocanConCurso) return { message: 'El curso ya tiene otra clase en ese horario.', code: '23514' };

  const responsable = responsableDe(bloque);
  if (responsable && otros.some((b) => responsableDe(b) === responsable && bloquesChocan(b as never, bloque as never))) {
    return { message: 'El responsable ya tiene otra clase en ese horario.', code: '23514' };
  }
  return null;
}

/** Las reglas de la migración 15: períodos sin superponerse y una sola planificación por clase y día. */
function errorDeCalendario(db: BaseDeDatosDev, tabla: string, fila: Fila): { message: string; code: string } | null {
  if (tabla === 'periodos_academicos') {
    const choca = db.periodos_academicos.some(
      (p) => p['id'] !== fila['id'] && p['fecha_inicio'] <= finDelPeriodo(fila as never) && fila['fecha_inicio'] <= finDelPeriodo(p as never)
    );
    if (choca) return { message: 'Ese período se superpone con otro período académico.', code: '23514' };
  }
  if (tabla === 'dias_no_lectivos' && db.dias_no_lectivos.some((d) => d['id'] !== fila['id'] && d['fecha'] === fila['fecha'])) {
    return { message: 'duplicate key value violates unique constraint "dias_no_lectivos_institucion_id_fecha_key"', code: '23505' };
  }
  if (tabla === 'planificaciones_clase') {
    const repetida = db.planificaciones_clase.some(
      (p) => p['id'] !== fila['id'] && p['grupo_id'] === fila['grupo_id'] && (p['asignatura_id'] ?? null) === (fila['asignatura_id'] ?? null) && p['fecha'] === fila['fecha']
    );
    if (repetida) return { message: 'duplicate key value violates unique constraint "uq_planificacion"', code: '23505' };
  }
  return null;
}

/**
 * Emula la política RLS bloques_select de la migración 14: el administrador ve todo, el responsable solo sus
 * bloques y el miembro los de su curso. (El cliente falso no tiene RLS, así que se aplica a mano.)
 */
function bloqueVisible(db: BaseDeDatosDev, bloque: Fila): boolean {
  const rol = rolFalsoActivo();
  if (rol === 'responsable') {
    const fuente = bloque['asignatura_id']
      ? db.asignaturas.find((a) => a['id'] === bloque['asignatura_id'])
      : db.grupos.find((g) => g['id'] === bloque['grupo_id']);
    return fuente?.['responsable_id'] === ID_DEV_POR_ROL.responsable;
  }
  if (rol === 'miembro') {
    const yo = db.usuarios.find((u) => u['id'] === ID_DEV_POR_ROL.miembro);
    return bloque['grupo_id'] === yo?.['grupo_id'];
  }
  return true;
}

class Consulta implements PromiseLike<Respuesta> {
  private modo: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Fila | Fila[] | null = null;
  private readonly filtros: Predicado[] = [];
  private readonly orden: { columna: string; asc: boolean }[] = [];
  private rango: [number, number] | null = null;
  private limite: number | null = null;
  private unico: 'single' | 'maybe' | null = null;
  private contar = false;

  constructor(
    private readonly db: BaseDeDatosDev,
    private readonly tabla: string
  ) {}

  select(_columnas?: string, opciones?: { count?: string }): this {
    if (this.modo === 'select') this.contar = !!opciones?.count;
    return this;
  }
  insert(datos: Fila | Fila[]): this {
    this.modo = 'insert';
    this.payload = datos;
    return this;
  }
  update(datos: Fila): this {
    this.modo = 'update';
    this.payload = datos;
    return this;
  }
  delete(): this {
    this.modo = 'delete';
    return this;
  }

  eq(columna: string, valor: unknown): this {
    this.filtros.push((f) => f[columna] === valor);
    return this;
  }
  neq(columna: string, valor: unknown): this {
    this.filtros.push((f) => f[columna] !== valor);
    return this;
  }
  in(columna: string, valores: unknown[]): this {
    this.filtros.push((f) => valores.includes(f[columna]));
    return this;
  }
  is(columna: string, valor: unknown): this {
    this.filtros.push((f) => (valor === null ? f[columna] == null : f[columna] === valor));
    return this;
  }
  not(columna: string, operador: string, valor: unknown): this {
    if (operador === 'is') this.filtros.push((f) => (valor === null ? f[columna] != null : f[columna] !== valor));
    else if (operador === 'eq') this.filtros.push((f) => f[columna] !== valor);
    return this;
  }
  gte(columna: string, valor: unknown): this {
    this.filtros.push((f) => comparar(f[columna], valor) >= 0);
    return this;
  }
  lte(columna: string, valor: unknown): this {
    this.filtros.push((f) => comparar(f[columna], valor) <= 0);
    return this;
  }
  gt(columna: string, valor: unknown): this {
    this.filtros.push((f) => comparar(f[columna], valor) > 0);
    return this;
  }
  lt(columna: string, valor: unknown): this {
    this.filtros.push((f) => comparar(f[columna], valor) < 0);
    return this;
  }
  ilike(columna: string, patron: string): this {
    this.filtros.push((f) => coincideIlike(f[columna], patron));
    return this;
  }
  or(expresion: string): this {
    const alternativas = expresion.split(',').map(predicadoDeFiltro);
    this.filtros.push((f) => alternativas.some((p) => p(f)));
    return this;
  }
  order(columna: string, opciones?: { ascending?: boolean }): this {
    this.orden.push({ columna, asc: opciones?.ascending !== false });
    return this;
  }
  range(desde: number, hasta: number): this {
    this.rango = [desde, hasta];
    return this;
  }
  limit(n: number): this {
    this.limite = n;
    return this;
  }
  single(): this {
    this.unico = 'single';
    return this;
  }
  maybeSingle(): this {
    this.unico = 'maybe';
    return this;
  }

  then<R1 = Respuesta, R2 = never>(
    alExito?: ((valor: Respuesta) => R1 | PromiseLike<R1>) | null,
    alError?: ((motivo: unknown) => R2 | PromiseLike<R2>) | null
  ): PromiseLike<R1 | R2> {
    return Promise.resolve().then(() => this.ejecutar()).then(alExito, alError);
  }

  private ejecutar(): Respuesta {
    const tablaDatos = (this.db as unknown as Record<string, Fila[]>)[this.tabla];
    const esVista = VISTAS.includes(this.tabla);

    if (!tablaDatos && !esVista) {
      return { data: null, error: { message: `[dev] tabla desconocida: ${this.tabla}` }, count: null };
    }

    const coincide = (f: Fila): boolean => this.filtros.every((p) => p(f));

    if (this.modo === 'insert') {
      const nuevas = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((d) => ({
        id: crypto.randomUUID(),
        activo: true,
        created_at: new Date().toISOString(),
        ...(this.tabla === 'solicitudes' ? { estado: 'pendiente', tipo: 'asignatura', detalle: null, respuesta: null, resuelta_en: null } : {}),
        ...d
      }));
      if (this.tabla === 'bloques_horario') {
        for (const nueva of nuevas) {
          const fallo = errorDeBloque(this.db, nueva);
          if (fallo) return { data: null, error: fallo, count: null };
          tablaDatos.push(nueva);
        }
        return this.resultado(nuevas, null);
      }
      for (const nueva of nuevas) {
        const fallo = errorDeCalendario(this.db, this.tabla, nueva);
        if (fallo) return { data: null, error: fallo, count: null };
      }
      tablaDatos.push(...nuevas);
      return this.resultado(nuevas, null);
    }

    if (this.modo === 'update') {
      const afectadas = tablaDatos.filter(coincide);
      if (this.tabla === 'bloques_horario') {
        for (const f of afectadas) {
          const fallo = errorDeBloque(this.db, { ...f, ...this.payload });
          if (fallo) return { data: null, error: fallo, count: null };
        }
      }
      for (const f of afectadas) {
        const fallo = errorDeCalendario(this.db, this.tabla, { ...f, ...this.payload });
        if (fallo) return { data: null, error: fallo, count: null };
      }
      afectadas.forEach((f) => Object.assign(f, this.payload));
      return this.resultado(afectadas, null);
    }

    if (this.modo === 'delete') {
      const afectadas = tablaDatos.filter(coincide);
      for (const f of afectadas) tablaDatos.splice(tablaDatos.indexOf(f), 1);
      return this.resultado(afectadas, null);
    }

    const origen = esVista ? calcularVista(this.tabla, this.db) : tablaDatos;
    let filas = origen.filter(coincide);
    // la planificación la ven las mismas personas que el bloque de esa clase
    if (this.tabla === 'bloques_horario' || this.tabla === 'planificaciones_clase') filas = filas.filter((b) => bloqueVisible(this.db, b));

    // Emula el join embebido `responsable:usuarios!grupos_responsable_id_fkey(nombre_completo)`.
    if (this.tabla === 'grupos') {
      filas = filas.map((g) => {
        const u = this.db.usuarios.find((x) => x['id'] === g['responsable_id']);
        return { ...g, responsable: u ? { nombre_completo: u['nombre_completo'] } : null };
      });
    }

    // Emula el join embebido `grupo:grupos(nombre)` de las asignaturas.
    if (this.tabla === 'asignaturas') {
      filas = filas.map((a) => ({ ...a, grupo: { nombre: this.db.grupos.find((g) => g['id'] === a['grupo_id'])?.['nombre'] ?? '' } }));
    }

    for (const { columna, asc } of [...this.orden].reverse()) {
      filas = [...filas].sort((a, b) => (asc ? 1 : -1) * comparar(a[columna], b[columna]));
    }

    const total = filas.length;
    if (this.rango) filas = filas.slice(this.rango[0], this.rango[1] + 1);
    if (this.limite != null) filas = filas.slice(0, this.limite);

    return this.resultado(filas, this.contar ? total : null);
  }

  private resultado(filas: Fila[], count: number | null): Respuesta {
    if (this.unico) {
      if (filas.length === 1) return { data: filas[0], error: null, count };
      if (this.unico === 'maybe' && filas.length === 0) return { data: null, error: null, count };
      return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' }, count };
    }
    return { data: filas, error: null, count };
  }
}

function crearCanalFalso(): Record<string, unknown> {
  const canal: Record<string, unknown> = {
    on: () => canal,
    subscribe: () => canal,
    unsubscribe: () => Promise.resolve('ok')
  };
  return canal;
}

/** La misma función que la migración 16: todo o nada, con las reglas de horario de siempre. */
function cargarHorarioMasivo(db: BaseDeDatosDev, args?: Fila): { data: unknown; error: { message: string; code?: string } | null } {
  const items = (args?.['p_bloques'] as Fila[] | undefined) ?? [];
  if (items.length === 0) return { data: null, error: { message: 'No hay clases para cargar.', code: '23514' } };

  const copiaBloques = [...db.bloques_horario];
  const copiaAsignaturas = db.asignaturas.map((a) => ({ ...a }));
  const deshacer = () => {
    db.bloques_horario.splice(0, db.bloques_horario.length, ...copiaBloques);
    db.asignaturas.splice(0, db.asignaturas.length, ...copiaAsignaturas);
  };

  let borradas = 0;
  if (args?.['p_reemplazar']) {
    const quedan = db.bloques_horario.filter((b) => b['fecha'] !== null);
    borradas = db.bloques_horario.length - quedan.length;
    db.bloques_horario.splice(0, db.bloques_horario.length, ...quedan);
  }

  let creadas = 0;
  let cambios = 0;
  let n = 0;
  for (const item of items) {
    n++;
    const grupo = db.grupos.find((g) => g['id'] === item['grupo_id']);
    if (!grupo) {
      deshacer();
      return { data: null, error: { message: `Fila ${n}: El curso no pertenece a esta institución.`, code: '23514' } };
    }

    let asignaturaId = (item['asignatura_id'] as string | null) ?? null;
    const nombre = String(item['asignatura_nombre'] ?? '').trim();
    const responsable = (item['responsable_id'] as string | null) ?? null;
    if (!asignaturaId && nombre) {
      let asignatura = db.asignaturas.find((a) => a['grupo_id'] === grupo['id'] && String(a['nombre']).toLowerCase() === nombre.toLowerCase());
      if (!asignatura) {
        asignatura = { id: crypto.randomUUID(), institucion_id: grupo['institucion_id'], grupo_id: grupo['id'], nombre, responsable_id: responsable, activo: true, created_at: new Date().toISOString() };
        db.asignaturas.push(asignatura);
        creadas++;
      }
      asignaturaId = asignatura['id'] as string;
    }
    const asignatura = asignaturaId ? db.asignaturas.find((a) => a['id'] === asignaturaId) : null;
    if (asignatura && responsable && asignatura['responsable_id'] !== responsable) {
      asignatura['responsable_id'] = responsable;
      cambios++;
    }

    const bloque: Fila = {
      id: crypto.randomUUID(),
      institucion_id: grupo['institucion_id'],
      grupo_id: grupo['id'],
      asignatura_id: asignaturaId,
      dia_semana: item['dia_semana'],
      hora_inicio: `${item['hora_inicio']}:00`,
      hora_fin: `${item['hora_fin']}:00`,
      sala: (item['sala'] as string | null) ?? null,
      fecha: null,
      created_at: new Date().toISOString()
    };
    const fallo = errorDeBloque(db, bloque);
    if (fallo) {
      deshacer();
      return { data: null, error: { message: `Fila ${n}: ${fallo.message}`, code: fallo.code } };
    }
    db.bloques_horario.push(bloque);
  }

  return { data: { clases: n, borradas, asignaturas_creadas: creadas, profesores_cambiados: cambios }, error: null };
}

export function crearClienteFalso(): SupabaseClient {
  const db = crearBaseDeDatosDev();

  const cliente = {
    from: (tabla: string) => new Consulta(db, tabla),
    rpc: (nombre: string, args?: Fila) => {
      if (nombre === 'resolver_solicitud') {
        const solicitud = db.solicitudes.find((x) => x['id'] === args?.['p_id']);
        if (!solicitud) return Promise.resolve({ data: null, error: { message: 'La solicitud no existe.' } });
        if (solicitud['estado'] !== 'pendiente') return Promise.resolve({ data: null, error: { message: 'Esta solicitud ya fue resuelta.' } });

        let asignaturaId: string | null = null;
        if (args?.['p_aprobar']) {
          const repetida = db.asignaturas.some(
            (a) => a['grupo_id'] === solicitud['grupo_id'] && String(a['nombre']).toLowerCase() === String(solicitud['nombre']).toLowerCase()
          );
          if (repetida) return Promise.resolve({ data: null, error: { message: 'Ya existe una asignatura con ese nombre en el curso.' } });
          asignaturaId = crypto.randomUUID();
          db.asignaturas.push({
            id: asignaturaId,
            institucion_id: solicitud['institucion_id'],
            grupo_id: solicitud['grupo_id'],
            nombre: solicitud['nombre'],
            responsable_id: solicitud['solicitante_id'],
            activo: true,
            created_at: new Date().toISOString()
          });
        }
        solicitud['estado'] = args?.['p_aprobar'] ? 'aprobada' : 'rechazada';
        solicitud['respuesta'] = String(args?.['p_motivo'] ?? '').trim() || null;
        solicitud['resuelta_en'] = new Date().toISOString();
        return Promise.resolve({ data: asignaturaId, error: null });
      }
      if (nombre === 'crear_pantalla_qr') {
        const clave = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
        const id = crypto.randomUUID();
        db.pantallas_qr.push({
          id,
          institucion_id: db.instituciones[0]['id'],
          nombre: String(args?.['p_nombre'] ?? '').trim(),
          activa: true,
          creada_por: db.usuarios.find((u) => u['rol'] === 'administrador')?.['id'] ?? null,
          ultimo_uso: null,
          created_at: new Date().toISOString()
        });
        return Promise.resolve({ data: { id, clave }, error: null });
      }
      if (nombre === 'registrar_asistencia_manual') {
        const sesion = db.sesiones_asistencia.find((x) => x['id'] === args?.['p_sesion_id']);
        if (!sesion) return Promise.resolve({ data: null, error: { code: 'RM002', message: 'La clase no existe o no pertenece a tu institución.' } });
        const motivo = String(args?.['p_motivo'] ?? '').trim();
        if (motivo.length < 3) return Promise.resolve({ data: null, error: { code: 'RM004', message: 'Escribe el motivo (entre 3 y 300 caracteres).' } });
        if (db.asistencias.some((a) => a['sesion_id'] === sesion['id'] && a['usuario_id'] === args?.['p_usuario_id'])) {
          return Promise.resolve({ data: null, error: { code: 'RM005', message: 'Esta persona ya tiene su asistencia registrada en esta clase.' } });
        }
        const registrado = new Date().toISOString();
        db.asistencias.push({
          id: crypto.randomUUID(),
          institucion_id: sesion['institucion_id'],
          sesion_id: sesion['id'],
          grupo_id: sesion['grupo_id'],
          asignatura_id: sesion['asignatura_id'] ?? null,
          usuario_id: args?.['p_usuario_id'],
          estado: args?.['p_estado'],
          origen: 'manual',
          motivo_manual: motivo,
          registrado_en: registrado
        });
        return Promise.resolve({ data: { registrado_en: registrado }, error: null });
      }
      if (nombre === 'responder_solicitud') {
        const solicitud = db.solicitudes.find((x) => x['id'] === args?.['p_id']);
        if (!solicitud) return Promise.resolve({ data: null, error: { message: 'La solicitud no existe.' } });
        if (solicitud['estado'] !== 'pendiente') return Promise.resolve({ data: null, error: { message: 'Esta solicitud ya fue resuelta.' } });
        if (!String(args?.['p_respuesta'] ?? '').trim()) return Promise.resolve({ data: null, error: { message: 'Escribe una respuesta.', code: '23514' } });
        solicitud['estado'] = 'respondida';
        solicitud['respuesta'] = String(args?.['p_respuesta']).trim();
        solicitud['resuelta_en'] = new Date().toISOString();
        return Promise.resolve({ data: null, error: null });
      }
      if (nombre === 'cargar_horario_masivo') return Promise.resolve(cargarHorarioMasivo(db, args));
      return Promise.resolve({ data: null, error: null });
    },
    channel: () => crearCanalFalso(),
    removeChannel: () => Promise.resolve('ok'),
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      signOut: () => Promise.resolve({ error: null }),
      signInWithPassword: () => Promise.resolve({ data: { user: null, session: null }, error: { message: '[dev] login deshabilitado' } }),
      signUp: () => Promise.resolve({ data: { user: null, session: null }, error: { message: '[dev] registro deshabilitado' } })
    },
    functions: {
      invoke: async (nombre: string, opciones?: { body?: Fila }): Promise<{ data: unknown; error: null }> => {
        const body = opciones?.body ?? {};

        if (nombre === 'sesion-asistencia') {
          // Simula iniciar, renovar y cerrar una clase, para que el profesor vea su QR.
          const ahora = Date.now();
          const ttl = (db.instituciones[0]['qr_ttl_seg'] as number) ?? 30;
          const token = () => ({ token: 'DEMO-' + crypto.randomUUID().replace(/-/g, ''), servidor_ahora: ahora, token_expira_en: ahora + ttl * 1000 });

          if (body['accion'] === 'iniciar') {
            const grupo = db.grupos.find((g) => g['id'] === body['grupo_id']) ?? db.grupos[0];
            const sesion: Fila = {
              id: crypto.randomUUID(),
              institucion_id: grupo['institucion_id'],
              grupo_id: grupo['id'],
              asignatura_id: body['asignatura_id'] ?? null,
              creada_por: grupo['responsable_id'],
              inicio: new Date(ahora).toISOString(),
              expira_en: new Date(ahora + 60 * 60_000).toISOString(),
              cerrada_en: null,
              tolerancia_min: db.instituciones[0]['tolerancia_min'],
              qr_ttl_seg: ttl
            };
            db.sesiones_asistencia.push(sesion);
            return { data: { ok: true, data: { sesion, ...token() } }, error: null };
          }
          if (body['accion'] === 'cerrar') {
            const sesion = db.sesiones_asistencia.find((x) => x['id'] === body['sesion_id']);
            if (sesion) sesion['cerrada_en'] = new Date(ahora).toISOString();
            return { data: { ok: true, data: { servidor_ahora: ahora } }, error: null };
          }
          return { data: { ok: true, data: token() }, error: null };
        }

        if (nombre === 'crear-usuario') {
          const id = crypto.randomUUID();
          db.usuarios.push({
            id,
            institucion_id: db.instituciones[0]['id'],
            grupo_id: body['grupo_id'] ?? null,
            nombre_completo: body['nombre_completo'],
            email: body['email'],
            rol: body['rol'],
            activo: true,
            debe_cambiar_password: true,
            created_at: new Date().toISOString()
          });
          return { data: { ok: true, data: { usuario_id: id, password_temporal: 'Temporal-Dev-123' } }, error: null };
        }

        if (nombre === 'actualizar-usuario') {
          const usuario = db.usuarios.find((u) => u['id'] === body['usuario_id']);
          if (usuario) {
            if (body['accion'] === 'editar') {
              if ('nombre_completo' in body) usuario['nombre_completo'] = body['nombre_completo'];
              if ('grupo_id' in body) usuario['grupo_id'] = body['grupo_id'];
            }
            if (body['accion'] === 'desactivar') usuario['activo'] = false;
            if (body['accion'] === 'reactivar') usuario['activo'] = true;
          }
          return { data: { ok: true, data: body['accion'] === 'resetear_password' ? { password_temporal: 'Temporal-Dev-123' } : undefined }, error: null };
        }

        if (nombre === 'registrar-asistencia') {
          // Simula el servidor: aplica la regla de ubicación de la institución de prueba (cualquier token sirve).
          const institucion = db.instituciones[0];
          const modo = (institucion['geo_modo'] ?? 'off') as ModoGeo;
          // Proximidad: cualquiera de las sedes activas. Exacta (simulada): el "lugar del registro" es la primera sede.
          const activas = db.sedes.filter((x) => x['activa']);
          const zonas: PuntoReferencia[] =
            modo === 'exacta'
              ? activas.slice(0, 1).map((x) => ({ lat: x['lat'] as number, lng: x['lng'] as number, radioM: (institucion['radio_exacto_m'] as number) ?? 40, nombre: 'Lugar del registro' }))
              : activas.map((x) => ({ lat: x['lat'] as number, lng: x['lng'] as number, radioM: x['radio_m'] as number, nombre: x['nombre'] as string }));
          const veredicto = evaluarEnZonas(modo, zonas, body['ubicacion'] as Ubicacion | undefined);

          if (!veredicto.ok) {
            return {
              data: { ok: false, code: veredicto.code, message: mensajeGeo(veredicto.code, modo, 'alumno'), data: datosGeoRespuesta(modo, veredicto.zona, veredicto.distanciaM) },
              error: null
            };
          }
          const grupo = db.grupos[0];
          return {
            data: {
              ok: true,
              data: {
                estado: 'puntual',
                registrado_en: new Date().toISOString(),
                grupo: { id: grupo['id'], nombre: grupo['nombre'] },
                asignatura: null,
                sesion: { id: 'dev-sesion' },
                geo: modo === 'off' || !veredicto.zona ? null : datosGeoRespuesta(modo, veredicto.zona, veredicto.distanciaM)
              }
            },
            error: null
          };
        }

        if (nombre === 'pantalla-qr') {
          // Simula una pantalla en horario: QR de prueba que vale para la simulación de registrar-asistencia.
          const ahora = Date.now();
          const institucion = db.instituciones[0];
          if (!/^[0-9a-f]{48}$/.test(String(body['clave'] ?? ''))) {
            return { data: { ok: false, code: 'pantalla_invalida', message: 'Este enlace de pantalla no es válido.' }, error: null };
          }
          return {
            data: {
              ok: true,
              data: {
                activo: true,
                institucion: institucion['nombre'],
                pantalla: 'Recepción (demostración)',
                servidor_ahora: ahora,
                horario: { nombre: 'Entrada', inicio: new Date(ahora - 10 * 60_000).toISOString(), fin: new Date(ahora + 50 * 60_000).toISOString(), tolerancia_min: 10 },
                token: 'DEMO-HORARIO-' + Math.floor(ahora / 30_000),
                token_expira_en: ahora + 30_000
              }
            },
            error: null
          };
        }

        if (nombre === 'crear-institucion') {
          return { data: { ok: true, data: { institucion_id: db.instituciones[0]['id'] } }, error: null };
        }

        return { data: { ok: false, code: 'dev', message: 'No disponible con datos de prueba (modo desarrollo).' }, error: null };
      }
    }
  };

  return cliente as unknown as SupabaseClient;
}
