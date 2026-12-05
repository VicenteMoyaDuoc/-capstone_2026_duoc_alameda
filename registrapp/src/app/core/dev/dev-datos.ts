/**
 * SOLO DESARROLLO — datos ficticios para trabajar el front sin una sesión real de Supabase.
 * Se usan únicamente cuando `environment.devRolFalso` tiene un rol (ver environment.development.ts).
 */
import { Rol, Usuario } from '../models/models';
import { environment } from '../../../environments/environment';
import { bloquesChocan, diaDeLaSemana, momentoEnSantiago, sumarDias } from '../utils/horario';
import { lunesDe, mapaDeDiasNoLectivos, ocurrencias } from '../utils/calendario';
import { FERIADOS_CHILE } from '../utils/feriados-chile';

export type Fila = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const DEV_INSTITUCION_ID = uuid(1000);

const ID_GRUPO = { a: uuid(2001), b: uuid(2002), c: uuid(2003) };

const ahora = Date.now();
const DIA = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const iso = (ms: number): string => new Date(ms).toISOString();

// Generador pseudoaleatorio determinista: los datos son iguales en cada recarga.
let semilla = 42;
const azar = (): number => {
  semilla = (semilla * 1664525 + 1013904223) % 4294967296;
  return semilla / 4294967296;
};

export const ID_DEV_POR_ROL: Record<Rol, string> = {
  administrador: uuid(1),
  responsable: uuid(2),
  miembro: uuid(10)
};

/** Demostración: persona elegida en este dispositivo (por ejemplo, en un celular al escanear). */
export function personaElegida(): Usuario | null {
  if (!environment.demo) return null;
  try {
    const texto = localStorage.getItem('devUsuario');
    return texto ? (JSON.parse(texto) as Usuario) : null;
  } catch {
    return null;
  }
}

/** La fila de quien está usando la app en la demostración. */
export function usuarioDemoActual(db: BaseDeDatosDev): Fila {
  const rol = rolFalsoActivo() ?? 'miembro';
  const elegida = personaElegida();
  if (elegida && elegida.rol === rol) return db.usuarios.find((u) => u['id'] === elegida.id) ?? (elegida as unknown as Fila);
  return db.usuarios.find((u) => u['id'] === ID_DEV_POR_ROL[rol])!;
}

export function usuarioDevPorRol(rol: Rol): Usuario {
  const elegida = personaElegida();
  if (elegida && elegida.rol === rol) return elegida;
  const fila = crearBaseDeDatosDev().usuarios.find((u) => u['id'] === ID_DEV_POR_ROL[rol])!;
  return fila as unknown as Usuario;
}

export interface BaseDeDatosDev {
  instituciones: Fila[];
  grupos: Fila[];
  asignaturas: Fila[];
  bloques_horario: Fila[];
  periodos_academicos: Fila[];
  dias_no_lectivos: Fila[];
  planificaciones_clase: Fila[];
  usuarios: Fila[];
  sesiones_asistencia: Fila[];
  asistencias: Fila[];
  solicitudes: Fila[];
  sedes: Fila[];
  horarios_qr: Fila[];
  pantallas_qr: Fila[];
  /** Solo demostración: los códigos QR vigentes (el servidor real los firma). */
  tokens_demo: Fila[];
}

/** Solo desarrollo: `localStorage.setItem('devGeoModo','exacta')` para probar otro modo de verificación de ubicación. */
function geoModoDev(): 'off' | 'proximidad' | 'exacta' {
  try {
    const valor = localStorage.getItem('devGeoModo');
    return valor === 'off' || valor === 'exacta' ? valor : 'proximidad';
  } catch {
    return 'proximidad';
  }
}

/** Solo desarrollo: `localStorage.setItem('devTipo','corporativa')` para ver la app como empresa. */
function tipoDevActivo(): 'educativa' | 'corporativa' {
  try {
    const guardado = localStorage.getItem('devTipo');
    if (guardado) return guardado === 'corporativa' ? 'corporativa' : 'educativa';
  } catch {
    // sin almacenamiento
  }
  // la demostración (Docker) parte como empresa
  return environment.demo ? 'corporativa' : 'educativa';
}

const HORAS_DE_CLASE: [string, string][] = [
  ['08:00', '09:30'],
  ['09:45', '11:15'],
  ['11:30', '13:00'],
  ['14:00', '15:30'],
  ['15:45', '17:15']
];

/**
 * Horario de demostración. En un colegio, cada asignatura se dicta 2 veces por semana (la Matemática, 3) en
 * bloques de 90 minutos, sin que un curso ni un profesor tengan dos clases a la vez: Marta Soto dicta
 * Matemática en tres cursos distintos, que es justo el caso que el horario resuelve. En una empresa, cada
 * departamento tiene su jornada de lunes a viernes. Incluye una reposición de Matemática ya programada.
 */
function crearHorarioDev(corporativa: boolean, grupos: Fila[], asignaturas: Fila[], creado: string): Fila[] {
  const bloques: Fila[] = [];
  let n = 0;
  const nuevo = (grupoId: string, asignaturaId: string | null, dia: number, desde: string, hasta: string, sala: string | null, fecha: string | null = null): Fila => ({
    id: uuid(8000 + ++n),
    institucion_id: DEV_INSTITUCION_ID,
    grupo_id: grupoId,
    asignatura_id: asignaturaId,
    dia_semana: dia,
    hora_inicio: `${desde}:00`,
    hora_fin: `${hasta}:00`,
    sala,
    fecha,
    creado_por: ID_DEV_POR_ROL.administrador,
    created_at: creado
  });

  if (corporativa) {
    const turnos: [string, string][] = [['09:00', '18:00'], ['08:00', '17:00'], ['10:00', '19:00']];
    grupos.forEach((g, i) => {
      for (let dia = 1; dia <= 5; dia++) bloques.push(nuevo(g['id'], null, dia, turnos[i][0], turnos[i][1], null));
    });
    return bloques;
  }

  const ocupado = new Set<string>();
  const salas = ['101', '102', '201', '202', '301'];
  asignaturas.forEach((asignatura, k) => {
    const veces = asignatura['nombre'] === 'Matemática' ? 3 : 2;
    const diasUsados = new Set<number>();
    for (let v = 0; v < veces; v++) {
      for (let intento = 0; intento < 25; intento++) {
        const idx = (k * 7 + v * 11 + intento) % 25;
        const dia = (idx % 5) + 1;
        const franja = Math.floor(idx / 5);
        const claveCurso = `${asignatura['grupo_id']}|${dia}|${franja}`;
        const claveResp = `${asignatura['responsable_id']}|${dia}|${franja}`;
        if (diasUsados.has(dia) || ocupado.has(claveCurso) || ocupado.has(claveResp)) continue;
        ocupado.add(claveCurso);
        ocupado.add(claveResp);
        diasUsados.add(dia);
        const [desde, hasta] = HORAS_DE_CLASE[franja];
        bloques.push(nuevo(asignatura['grupo_id'], asignatura['id'], dia, desde, hasta, salas[(k + dia) % salas.length]));
        break;
      }
    }
  });

  // Una reposición de Matemática (4to Medio B) pasado mañana, fuera del horario habitual.
  const hoy = momentoEnSantiago().fecha;
  let fecha = sumarDias(hoy, 2);
  if (diaDeLaSemana(fecha) > 5) fecha = sumarDias(fecha, 8 - diaDeLaSemana(fecha));
  const matematicaB = asignaturas.find((a) => a['grupo_id'] === ID_GRUPO.b && a['nombre'] === 'Matemática');
  if (matematicaB) {
    const reposicion = nuevo(matematicaB['grupo_id'], matematicaB['id'], diaDeLaSemana(fecha), '17:30', '19:00', '101', fecha);
    if (!bloques.some((b) => bloquesChocan(b as never, reposicion as never))) bloques.push(reposicion);
  }

  return bloques;
}

/** Semestre de 18 semanas en el que hoy cae en la semana 12, con los feriados del año y una semana de receso. */
function crearCalendarioDev(hoy: string, creado: string): { periodos: Fila[]; dias: Fila[] } {
  const inicio = sumarDias(lunesDe(hoy), -11 * 7);
  const periodos: Fila[] = [{ id: uuid(9001), institucion_id: DEV_INSTITUCION_ID, nombre: 'Semestre de demostración', fecha_inicio: inicio, semanas: 18, created_at: creado }];

  const dias: Fila[] = (FERIADOS_CHILE[Number(hoy.slice(0, 4))] ?? []).map((f, i) => ({
    id: uuid(9100 + i),
    institucion_id: DEV_INSTITUCION_ID,
    fecha: f.fecha,
    nombre: f.nombre,
    tipo: 'feriado',
    created_at: creado
  }));

  const recesoDesde = sumarDias(lunesDe(hoy), -6 * 7);
  for (let i = 0; i < 5; i++) {
    const fecha = sumarDias(recesoDesde, i);
    if (!dias.some((d) => d['fecha'] === fecha)) {
      dias.push({ id: uuid(9200 + i), institucion_id: DEV_INSTITUCION_ID, fecha, nombre: 'Semana de receso', tipo: 'receso', created_at: creado });
    }
  }
  return { periodos, dias };
}

const TEMAS_DEV: Record<string, string[]> = {
  Matemática: ['Funciones lineales', 'Sistemas de ecuaciones', 'Ecuación de la recta', 'Función cuadrática', 'Raíces y discriminante', 'Probabilidad condicional', 'Combinatoria', 'Repaso general'],
  Lenguaje: ['Género narrativo', 'Análisis de cuentos', 'Texto argumentativo', 'Debate en clase', 'Lectura domiciliaria', 'Ensayo breve'],
  Ciencias: ['Energía y trabajo', 'Laboratorio: circuitos', 'Ondas', 'Calor y temperatura']
};

/**
 * Planificación de ejemplo: Matemática (en sus tres cursos), Lenguaje y Ciencias de 4to Medio A, con un tema por
 * clase hasta dos semanas después de hoy y una evaluación cada seis clases. Lo que queda más lejos está sin planificar.
 */
function crearPlanificacionesDev(
  bloques: Fila[],
  asignaturas: Fila[],
  hoy: string,
  noLectivos: ReadonlyMap<string, unknown>,
  desde: string,
  creado: string
): Fila[] {
  const planes: Fila[] = [];
  let n = 0;
  for (const asignatura of asignaturas) {
    const temas = TEMAS_DEV[asignatura['nombre'] as string];
    const esDeEjemplo = asignatura['nombre'] === 'Matemática' || (asignatura['grupo_id'] === ID_GRUPO.a && !!temas);
    if (!temas || !esDeEjemplo) continue;

    const propios = bloques.filter((b) => b['fecha'] === null && b['asignatura_id'] === asignatura['id']);
    const clases = ocurrencias(propios as never[], desde, sumarDias(hoy, 14), noLectivos) as unknown as { fecha: string }[];
    const fechas = [...new Set(clases.map((c) => c.fecha))];
    fechas.forEach((fecha, i) => {
      const evaluacion = (i + 1) % 6 === 0;
      planes.push({
        id: uuid(9300 + ++n),
        institucion_id: DEV_INSTITUCION_ID,
        grupo_id: asignatura['grupo_id'],
        asignatura_id: asignatura['id'],
        fecha,
        tipo: evaluacion ? 'evaluacion' : 'clase',
        tema: evaluacion ? `Prueba ${(i + 1) / 6}` : temas[i % temas.length],
        detalle: evaluacion ? 'Contenidos de las últimas seis clases. Se puede usar calculadora.' : null,
        creado_por: asignatura['responsable_id'],
        created_at: creado,
        updated_at: creado
      });
    });
  }
  return planes;
}

export function crearBaseDeDatosDev(): BaseDeDatosDev {
  semilla = 42;
  const corporativa = tipoDevActivo() === 'corporativa';
  const creado = iso(ahora - 60 * DIA);

  const instituciones: Fila[] = [
    {
      id: DEV_INSTITUCION_ID,
      nombre: corporativa ? 'Empresa Demo Registrapp' : 'Colegio Demo Registrapp',
      tipo: corporativa ? 'corporativa' : 'educativa',
      tolerancia_min: 10,
      duracion_sesion_min: 60,
      qr_ttl_seg: 30,
      geo_modo: geoModoDev(),
      sede_lat: -33.4489437,
      sede_lng: -70.6700844,
      radio_proximidad_m: 300,
      radio_exacto_m: 40,
      paleta: paletaDev(),
      asistencia_minima: 70,
      created_at: creado
    }
  ];

  const responsables = [
    { id: uuid(2), nombre: 'Marta Soto', grupo: ID_GRUPO.a },
    { id: uuid(3), nombre: 'Luis Herrera', grupo: ID_GRUPO.b },
    { id: uuid(4), nombre: 'Paula Rojas', grupo: ID_GRUPO.c }
  ];

  const grupos: Fila[] = [
    { id: ID_GRUPO.a, institucion_id: DEV_INSTITUCION_ID, nombre: corporativa ? 'Ventas' : '4to Medio A', responsable_id: uuid(2), activo: true, created_at: creado },
    { id: ID_GRUPO.b, institucion_id: DEV_INSTITUCION_ID, nombre: corporativa ? 'Operaciones' : '4to Medio B', responsable_id: uuid(3), activo: true, created_at: creado },
    { id: ID_GRUPO.c, institucion_id: DEV_INSTITUCION_ID, nombre: corporativa ? 'Soporte' : '3ro Medio A', responsable_id: uuid(4), activo: true, created_at: creado }
  ];

  const crearAsignatura = (n: number, grupoId: string, nombre: string, responsableId: string): Fila => ({
    id: uuid(n),
    institucion_id: DEV_INSTITUCION_ID,
    grupo_id: grupoId,
    nombre,
    responsable_id: responsableId,
    activo: true,
    created_at: creado
  });

  // las empresas no subdividen un departamento en asignaturas
  const asignaturas: Fila[] = corporativa
    ? []
    : [
    crearAsignatura(3001, ID_GRUPO.a, 'Matemática', uuid(2)),
    { ...crearAsignatura(3002, ID_GRUPO.a, 'Lenguaje', uuid(3)), asistencia_minima: 75 },
    crearAsignatura(3003, ID_GRUPO.a, 'Ciencias', uuid(4)),
    crearAsignatura(3004, ID_GRUPO.b, 'Historia', uuid(3)),
    crearAsignatura(3005, ID_GRUPO.b, 'Matemática', uuid(2)),
    crearAsignatura(3006, ID_GRUPO.b, 'Inglés', uuid(4)),
    crearAsignatura(3007, ID_GRUPO.c, 'Física', uuid(4)),
    crearAsignatura(3008, ID_GRUPO.c, 'Química', uuid(2)),
    crearAsignatura(3009, ID_GRUPO.c, 'Matemática', uuid(2))
  ];


  const bloques_horario = crearHorarioDev(corporativa, grupos, asignaturas, creado);

  const base = { institucion_id: DEV_INSTITUCION_ID, activo: true, debe_cambiar_password: false, created_at: creado };

  const usuarios: Fila[] = [
    { ...base, id: uuid(1), grupo_id: null, nombre_completo: 'Admin Demo', email: 'admin@registrapp.test', rol: 'administrador' },
    ...responsables.map((r) => ({
      ...base,
      id: r.id,
      grupo_id: r.grupo,
      nombre_completo: r.nombre,
      email: `${r.nombre.split(' ')[0].toLowerCase()}@registrapp.test`,
      rol: 'responsable'
    }))
  ];

  const nombresMiembros = [
    'Camila Fuentes', 'Matías Pizarro', 'Sofía Araya', 'Benjamín Tapia',
    'Valentina Muñoz', 'Joaquín Vera', 'Isidora León', 'Tomás Cárdenas',
    'Antonia Silva', 'Vicente Bravo', 'Javiera Núñez', 'Diego Contreras'
  ];
  const gruposMiembros = [ID_GRUPO.a, ID_GRUPO.a, ID_GRUPO.a, ID_GRUPO.a, ID_GRUPO.b, ID_GRUPO.b, ID_GRUPO.b, ID_GRUPO.b, ID_GRUPO.c, ID_GRUPO.c, ID_GRUPO.c, ID_GRUPO.c];

  nombresMiembros.forEach((nombre, i) => {
    usuarios.push({
      ...base,
      id: uuid(10 + i),
      grupo_id: gruposMiembros[i],
      nombre_completo: nombre,
      email: `miembro${i + 1}@registrapp.test`,
      rol: 'miembro',
      activo: i !== 11 // el último queda desactivado para ver ese estado
    });
  });

  // Semestre de demostración (hoy cae en la semana 12 de 18), feriados y receso.
  const hoy = momentoEnSantiago().fecha;
  const { periodos, dias } = crearCalendarioDev(hoy, creado);
  const noLectivos = mapaDeDiasNoLectivos(dias as { fecha: string }[]);

  // Una sesión ya terminada por cada clase del horario desde el inicio del semestre hasta ayer, sin feriados.
  // Cada alumno tiene su propio nivel de asistencia (el tercero de cada curso falta mucho), así se ven todos los estados.
  const sesiones: Fila[] = [];
  const asistencias: Fila[] = [];
  let contador = 5000;
  const nivelPorPosicion = [0.93, 0.82, 0.6, 0.76];
  const regulares = bloques_horario.filter((b) => b['fecha'] === null);
  const aTiempo = (fecha: string, hora: string): number => new Date(`${fecha}T${String(hora).slice(0, 5)}:00-03:00`).getTime();

  for (const { fecha, bloque } of ocurrencias(regulares as never[], periodos[0]['fecha_inicio'], sumarDias(hoy, -1), noLectivos) as unknown as { fecha: string; bloque: Fila }[]) {
    const grupo = grupos.find((g) => g['id'] === bloque['grupo_id'])!;
    const asignatura = bloque['asignatura_id'] ? asignaturas.find((a) => a['id'] === bloque['asignatura_id'])! : null;
    const miembros = usuarios.filter((u) => u['rol'] === 'miembro' && u['grupo_id'] === grupo['id'] && u['activo']);
    const inicio = aTiempo(fecha, bloque['hora_inicio']);
    const fin = aTiempo(fecha, bloque['hora_fin']);
    const sesionId = uuid(contador++);
    sesiones.push({
      id: sesionId,
      institucion_id: DEV_INSTITUCION_ID,
      grupo_id: grupo['id'],
      asignatura_id: asignatura ? asignatura['id'] : null,
      creada_por: asignatura ? asignatura['responsable_id'] : grupo['responsable_id'],
      inicio: iso(inicio),
      expira_en: iso(fin),
      cerrada_en: iso(fin),
      tolerancia_min: 10,
      qr_ttl_seg: 30
    });

    miembros.forEach((m, posicion) => {
      const sesgo = asignatura ? ((Number(String(asignatura['id']).slice(-2)) % 5) - 2) * 0.03 : 0; // cada asignatura tiene su propio nivel
      const r = azar();
      if (r > nivelPorPosicion[posicion % nivelPorPosicion.length] + sesgo) return; // ausente
      const tardanza = azar() < 0.15;
      asistencias.push({
        id: uuid(contador++),
        institucion_id: DEV_INSTITUCION_ID,
        sesion_id: sesionId,
        grupo_id: grupo['id'],
        asignatura_id: asignatura ? asignatura['id'] : null,
        usuario_id: m['id'],
        registrado_en: iso(inicio + (tardanza ? 14 : 2) * MIN),
        estado: tardanza ? 'tardanza' : 'puntual',
        origen: 'qr'
      });
    });
  }

  const planificaciones_clase = crearPlanificacionesDev(bloques_horario, asignaturas, hoy, noLectivos, periodos[0]['fecha_inicio'], creado);

  const haceDias = (n: number): string => iso(ahora - n * DIA);
  const solicitud = (
    n: number,
    tipo: 'asignatura' | 'consulta',
    solicitante: string,
    grupo: string,
    nombre: string,
    estado: string,
    dias: number,
    detalle: string | null = null,
    respuesta: string | null = null
  ): Fila => ({
    id: uuid(7000 + n),
    institucion_id: DEV_INSTITUCION_ID,
    tipo,
    solicitante_id: solicitante,
    grupo_id: grupo,
    nombre,
    detalle,
    estado,
    respuesta,
    resuelta_en: estado === 'pendiente' ? null : haceDias(Math.max(dias - 1, 0)),
    created_at: haceDias(dias)
  });

  // Solicitudes de ejemplo: de asignatura (se aprueban o rechazan) y consultas (se responden).
  const solicitudes: Fila[] = corporativa
    ? [
        solicitud(1, 'consulta', uuid(2), ID_GRUPO.a, 'Cambio de horario de la reunión semanal', 'pendiente', 0, '¿Podemos mover la reunión de los lunes a las 9:00? Chocaba con la visita de clientes.'),
        solicitud(2, 'consulta', uuid(3), ID_GRUPO.b, 'Nuevo integrante sin acceso', 'respondida', 4, 'Se sumó una persona al equipo y no puede registrar asistencia.', 'Ya la agregué al equipo. Debería poder entrar con su correo.')
      ]
    : [
        solicitud(1, 'asignatura', uuid(2), ID_GRUPO.a, 'Educación Física', 'pendiente', 0),
        solicitud(2, 'consulta', uuid(4), ID_GRUPO.c, 'Cambio de sala para Física', 'pendiente', 1, 'La sala 3 no tiene proyector. ¿Podemos usar la sala 5 los martes?'),
        solicitud(3, 'asignatura', uuid(3), ID_GRUPO.b, 'Filosofía', 'rechazada', 6, null, 'Ya existe una asignatura equivalente (Historia).'),
        solicitud(4, 'consulta', uuid(2), ID_GRUPO.a, 'Alumno nuevo sin acceso', 'respondida', 5, 'Se matriculó un alumno nuevo en 4to Medio A y no aparece en mi lista.', 'Ya lo agregué al curso. Debería aparecer en la próxima clase.'),
        solicitud(5, 'asignatura', uuid(2), ID_GRUPO.a, 'Orientación', 'aprobada', 9)
      ];

  // Sedes: el colegio usa Duoc UC Alameda; la empresa, sus propias oficinas (nada de Duoc).
  const sedes: Fila[] = corporativa
    ? [
        { id: uuid(9101), institucion_id: DEV_INSTITUCION_ID, nombre: 'Casa matriz · Las Condes', direccion: 'Av. Apoquindo 3000, Las Condes', lat: -33.4172, lng: -70.6014, radio_m: 300, activa: true, created_at: creado },
        { id: uuid(9102), institucion_id: DEV_INSTITUCION_ID, nombre: 'Sucursal Santiago Centro', direccion: 'Huérfanos 1160, Santiago', lat: -33.4396, lng: -70.6536, radio_m: 250, activa: true, created_at: creado }
      ]
    : [
        { id: uuid(9101), institucion_id: DEV_INSTITUCION_ID, nombre: 'Duoc UC · Sede Alameda', direccion: 'Av. España 8, Santiago', lat: -33.4489437, lng: -70.6700844, radio_m: 300, activa: true, created_at: creado }
      ];
  const horarios_qr: Fila[] = corporativa
    ? [
        { id: uuid(9201), institucion_id: DEV_INSTITUCION_ID, nombre: 'Entrada', dias: [1, 2, 3, 4, 5], hora_inicio: '08:30:00', duracion_min: 60, tolerancia_min: 10, sede_id: null, activo: true, created_at: creado },
        { id: uuid(9202), institucion_id: DEV_INSTITUCION_ID, nombre: 'Turno tarde', dias: [1, 2, 3, 4, 5], hora_inicio: '14:00:00', duracion_min: 45, tolerancia_min: 5, sede_id: uuid(9102), activo: true, created_at: creado }
      ]
    : [];

  return {
    instituciones,
    grupos,
    asignaturas,
    bloques_horario,
    periodos_academicos: periodos,
    dias_no_lectivos: dias,
    planificaciones_clase,
    usuarios,
    sesiones_asistencia: sesiones,
    asistencias,
    solicitudes,
    sedes,
    horarios_qr,
    pantallas_qr: [],
    tokens_demo: []
  };
}

/** Equivalente en memoria de las vistas SQL de supabase/migrations/20261010_07_vistas_reportes.sql. */
export function calcularVista(nombre: string, db: BaseDeDatosDev): Fila[] {
  const detalle: Fila[] = [];
  for (const s of db.sesiones_asistencia) {
    if (!s['cerrada_en'] && new Date(s['expira_en']).getTime() > Date.now()) continue; // solo sesiones terminadas
    const grupo = db.grupos.find((g) => g['id'] === s['grupo_id']);
    for (const u of db.usuarios.filter((x) => x['rol'] === 'miembro' && x['grupo_id'] === s['grupo_id'])) {
      const a = db.asistencias.find((x) => x['sesion_id'] === s['id'] && x['usuario_id'] === u['id']);
      if (!u['activo'] && !a) continue;
      detalle.push({
        sesion_id: s['id'],
        institucion_id: s['institucion_id'],
        grupo_id: s['grupo_id'],
        grupo: grupo?.['nombre'],
        inicio: s['inicio'],
        fecha: String(s['inicio']).slice(0, 10),
        usuario_id: u['id'],
        nombre_completo: u['nombre_completo'],
        registrado_en: a?.['registrado_en'] ?? null,
        estado: a?.['estado'] ?? 'ausente',
        asignatura_id: s['asignatura_id'] ?? null,
        asignatura: db.asignaturas.find((x) => x['id'] === s['asignatura_id'])?.['nombre'] ?? null
      });
    }
  }

  if (nombre === 'v_asistencia_detalle') return detalle;

  const agrupar = (clave: (f: Fila) => string): Map<string, Fila[]> => {
    const mapa = new Map<string, Fila[]>();
    for (const f of detalle) {
      const k = clave(f);
      mapa.set(k, [...(mapa.get(k) ?? []), f]);
    }
    return mapa;
  };
  const pct = (parte: number, total: number): number | null => (total === 0 ? null : Math.round((1000 * parte) / total) / 10);

  const resumen = (filas: Fila[]): Fila => {
    const asistidas = filas.filter((f) => f['estado'] !== 'ausente').length;
    const tardanzas = filas.filter((f) => f['estado'] === 'tardanza').length;
    return {
      institucion_id: filas[0]['institucion_id'],
      grupo_id: filas[0]['grupo_id'],
      grupo: filas[0]['grupo'],
      sesiones_total: new Set(filas.map((f) => f['sesion_id'])).size,
      miembros_total: new Set(filas.map((f) => f['usuario_id'])).size,
      asistidas,
      tardanzas,
      porcentaje_asistencia: pct(asistidas, filas.length),
      porcentaje_tardanza: pct(tardanzas, filas.length),
      porcentaje_ausentismo: pct(filas.length - asistidas, filas.length)
    };
  };

  if (nombre === 'v_resumen_grupo') {
    return [...agrupar((f) => f['grupo_id']).values()].map(resumen);
  }

  if (nombre === 'v_resumen_persona') {
    return [...agrupar((f) => f['usuario_id']).values()].map((filas) => {
      const r = resumen(filas);
      return {
        ...r,
        usuario_id: filas[0]['usuario_id'],
        nombre_completo: filas[0]['nombre_completo'],
        sesiones_total: filas.length
      };
    });
  }

  return [];
}

/**
 * Rol de la sesión simulada, o null si no hay (lo normal). Nunca se activa en producción.
 * Se enciende con `devRolFalso` en environment.development.ts o, solo en el navegador de desarrollo,
 * con `localStorage.setItem('devRolFalso', 'administrador')` (útil para previsualizar sin tocar el login real).
 */
/** Paleta de la institución de demostración: se puede probar con localStorage.setItem('devPaleta', 'oceano'). */
function paletaDev(): string {
  try {
    return localStorage.getItem('devPaleta') ?? 'lima';
  } catch {
    return 'lima';
  }
}

export function rolFalsoActivo(): Rol | null {
  if (environment.production) return null;
  if (environment.devRolFalso) return environment.devRolFalso;
  try {
    const guardado = localStorage.getItem('devRolFalso');
    if (guardado === 'administrador' || guardado === 'responsable' || guardado === 'miembro') return guardado;
  } catch {
    // sin almacenamiento
  }
  return environment.demo ? 'administrador' : null;
}
