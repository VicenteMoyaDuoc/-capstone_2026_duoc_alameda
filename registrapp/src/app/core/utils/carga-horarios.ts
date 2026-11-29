import type { BloqueHorario } from '../models/models';
import { DIAS_SEMANA, aMinutos, bloquesChocan, formatoHora } from './horario';

/**
 * Lógica pura de la carga masiva de horarios: lee las filas de un archivo (una fila por clase de la semana),
 * las valida contra los cursos, asignaturas y profesores que existen y detecta los choques de horario ANTES de
 * tocar la base de datos. Es el mismo criterio que el trigger validar_bloque_horario: un curso o una persona no
 * pueden estar en dos clases a la vez.
 */

export type ModoCarga = 'agregar' | 'reemplazar';

export interface GrupoCarga {
  id: string;
  nombre: string;
  responsable_id: string | null;
  activo: boolean;
}

export interface AsignaturaCarga {
  id: string;
  nombre: string;
  grupo_id: string;
  responsable_id: string | null;
  activo: boolean;
}

export interface PersonaCarga {
  id: string;
  nombre_completo: string;
  email: string;
}

export type BloqueExistente = Pick<BloqueHorario, 'id' | 'grupo_id' | 'asignatura_id' | 'dia_semana' | 'hora_inicio' | 'hora_fin' | 'fecha'>;

export interface ContextoCarga {
  esEducativa: boolean;
  grupos: GrupoCarga[];
  asignaturas: AsignaturaCarga[];
  /** Solo quienes pueden dictar clases (rol responsable y activos). */
  responsables: PersonaCarga[];
  existentes: BloqueExistente[];
  modo: ModoCarga;
}

export interface FilaCarga {
  /** Número de fila en el archivo (el encabezado es la 1). */
  fila: number;
  grupoId: string;
  grupo: string;
  asignaturaId: string | null;
  asignatura: string | null;
  /** La asignatura todavía no existe en el curso: se crea al cargar. */
  asignaturaNueva: boolean;
  responsableId: string | null;
  profesor: string | null;
  /** La asignatura ya existe con otro profesor (o sin ninguno) y el archivo indica uno distinto. */
  cambiaProfesor: boolean;
  dia: number;
  /** 'HH:MM' */
  inicio: string;
  fin: string;
  sala: string | null;
  /** Ya está cargada idéntica: no se vuelve a crear. */
  yaExiste: boolean;
}

export interface ErrorCarga {
  /** null cuando el problema es del archivo completo (falta una columna, está vacío…). */
  fila: number | null;
  mensaje: string;
}

export interface ResultadoLectura {
  filas: FilaCarga[];
  errores: ErrorCarga[];
}

export const SALA_MAX = 40;

// ───────────────────────── lectura de celdas ─────────────────────────

/** Minúsculas, sin tildes y con los espacios normalizados: "  4to  Medío A " → "4to medio a". */
export function normalizar(texto: unknown): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const NOMBRES_DIA: Record<string, number> = {
  lunes: 1, lun: 1, lu: 1,
  martes: 2, mar: 2, ma: 2,
  miercoles: 3, mie: 3, mi: 3,
  jueves: 4, jue: 4, ju: 4,
  viernes: 5, vie: 5, vi: 5,
  sabado: 6, sab: 6, sa: 6,
  domingo: 7, dom: 7, do: 7
};

/** "Lunes", "lun", "Miércoles" o 1 a 7 → número ISO (1 = lunes); null si no se entiende. */
export function leerDia(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isInteger(valor) && valor >= 1 && valor <= 7 ? valor : null;
  const texto = normalizar(valor).replace(/\.$/, '');
  if (/^[1-7]$/.test(texto)) return Number(texto);
  return NOMBRES_DIA[texto] ?? null;
}

/**
 * "8:30", "08:30", "8.30", "08:30:00", "8:30 pm", "8" o la fracción de día que entrega Excel (0.354166… = 8:30)
 * → 'HH:MM'; null si no se entiende.
 */
export function leerHora(valor: unknown): string | null {
  if (typeof valor === 'number') {
    if (!(valor >= 0 && valor < 1)) return null;
    const minutos = Math.round(valor * 24 * 60);
    return aHoraTexto(minutos);
  }

  const texto = normalizar(valor).replace(/\s*h(rs?)?\.?$/, '');
  const m = texto.match(/^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?$/);
  if (!m) return null;

  let horas = Number(m[1]);
  const minutos = m[2] === undefined ? 0 : Number(m[2]);
  const meridiano = m[3]?.replace(/[.\s]/g, '');
  if (meridiano) {
    if (horas < 1 || horas > 12) return null;
    if (meridiano === 'pm' && horas < 12) horas += 12;
    if (meridiano === 'am' && horas === 12) horas = 0;
  }
  if (horas > 23 || minutos > 59) return null;
  return aHoraTexto(horas * 60 + minutos);
}

function aHoraTexto(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

// ───────────────────────── columnas ─────────────────────────

type Columna = 'grupo' | 'asignatura' | 'profesor' | 'dia' | 'inicio' | 'fin' | 'sala';

/** Los encabezados que se aceptan para cada columna (comparados sin tildes, sin espacios ni guiones). */
const ALIAS: Record<Columna, string[]> = {
  grupo: ['curso', 'grupo', 'departamento', 'area'],
  asignatura: ['asignatura', 'ramo', 'materia'],
  profesor: ['profesor', 'profesora', 'docente', 'jefe', 'jefedearea', 'responsable', 'correo', 'correoprofesor', 'correodelprofesor', 'emailprofesor', 'email'],
  dia: ['dia', 'diadelasemana'],
  inicio: ['horainicio', 'inicio', 'desde', 'horadeinicio', 'horainicial'],
  fin: ['horafin', 'fin', 'termino', 'horatermino', 'hasta', 'horadetermino', 'horafinal'],
  sala: ['sala', 'salon', 'lugar']
};

const clave = (encabezado: string) => normalizar(encabezado).replace(/[^a-z0-9]/g, '');

/** Qué encabezado del archivo corresponde a cada columna (o null si falta). */
export function mapearColumnas(encabezados: string[]): Record<Columna, string | null> {
  const resultado = {} as Record<Columna, string | null>;
  for (const columna of Object.keys(ALIAS) as Columna[]) {
    resultado[columna] = encabezados.find((e) => ALIAS[columna].includes(clave(e))) ?? null;
  }
  return resultado;
}

// ───────────────────────── interpretación ─────────────────────────

interface Planificada {
  asignaturaId: string | null;
  nombre: string;
  responsableId: string | null;
  nueva: boolean;
  cambia: boolean;
}

/** Quién es el profesor al que apunta el texto (correo o nombre completo): la persona, 'ninguno' o 'ambiguo'. */
function buscarPersona(texto: string, personas: PersonaCarga[]): PersonaCarga | 'ninguno' | 'ambiguo' {
  const buscado = normalizar(texto);
  const porCorreo = personas.find((p) => normalizar(p.email) === buscado);
  if (porCorreo) return porCorreo;
  const porNombre = personas.filter((p) => normalizar(p.nombre_completo) === buscado);
  if (porNombre.length === 1) return porNombre[0];
  return porNombre.length > 1 ? 'ambiguo' : 'ninguno';
}

const cadena = (valor: unknown): string => String(valor ?? '').trim();

/**
 * Convierte las filas crudas del archivo en clases listas para cargar y en una lista de problemas con su
 * número de fila. Una fila con problemas no se carga, y las demás se siguen revisando.
 */
export function interpretarFilas(crudas: Record<string, unknown>[], contexto: ContextoCarga): ResultadoLectura {
  const errores: ErrorCarga[] = [];
  const nombreGrupo = contexto.esEducativa ? 'curso' : 'departamento';

  if (crudas.length === 0) return { filas: [], errores: [{ fila: null, mensaje: 'El archivo no tiene filas. Revisa que los datos estén en la primera hoja.' }] };

  const columnas = mapearColumnas(Object.keys(crudas[0]));
  const obligatorias: [Columna, string][] = [
    ['grupo', nombreGrupo],
    ...(contexto.esEducativa ? ([['asignatura', 'asignatura']] as [Columna, string][]) : []),
    ['dia', 'dia'],
    ['inicio', 'hora_inicio'],
    ['fin', 'hora_fin']
  ];
  const faltantes = obligatorias.filter(([columna]) => !columnas[columna]).map(([, nombre]) => nombre);
  if (faltantes.length > 0) {
    return { filas: [], errores: [{ fila: null, mensaje: `Falta${faltantes.length > 1 ? 'n las columnas' : ' la columna'}: ${faltantes.join(', ')}. Descarga la plantilla para ver cómo va.` }] };
  }

  const celda = (fila: Record<string, unknown>, columna: Columna): unknown => (columnas[columna] ? fila[columnas[columna]!] : '');

  const grupoPorNombre = new Map<string, GrupoCarga>();
  for (const g of contexto.grupos) grupoPorNombre.set(normalizar(g.nombre), g);

  // el primer profesor que aparece para cada asignatura vale para todas sus filas (basta escribirlo una vez)
  const profesorDeClave = new Map<string, string>();
  const planificadas = new Map<string, Planificada>();
  const origenPlan = new Map<string, number>();
  const candidatas: FilaCarga[] = [];

  crudas.forEach((cruda, indice): void => {
    const numero = indice + 2;
    const textos = (['grupo', 'asignatura', 'profesor', 'dia', 'inicio', 'fin', 'sala'] as Columna[]).map((c) => cadena(celda(cruda, c)));
    if (textos.every((t) => t === '')) return; // fila vacía

    const falla = (mensaje: string): void => {
      errores.push({ fila: numero, mensaje });
    };

    const [textoGrupo, textoAsignatura, textoProfesor, , , , textoSala] = textos;
    if (!textoGrupo) return falla(`Falta el ${nombreGrupo}.`);

    const grupo = grupoPorNombre.get(normalizar(textoGrupo));
    if (!grupo) return falla(`No existe el ${nombreGrupo} "${textoGrupo}". Escríbelo igual que en la plantilla.`);
    if (!grupo.activo) return falla(`El ${nombreGrupo} "${grupo.nombre}" está archivado.`);

    const dia = leerDia(celda(cruda, 'dia'));
    if (dia === null) return falla(`El día "${cadena(celda(cruda, 'dia'))}" no se entiende (usa lunes, martes… o 1 a 7).`);

    const inicio = leerHora(celda(cruda, 'inicio'));
    if (inicio === null) return falla(`La hora de inicio "${cadena(celda(cruda, 'inicio'))}" no se entiende (ejemplo: 08:00).`);
    const fin = leerHora(celda(cruda, 'fin'));
    if (fin === null) return falla(`La hora de término "${cadena(celda(cruda, 'fin'))}" no se entiende (ejemplo: 09:30).`);
    if (aMinutos(fin) <= aMinutos(inicio)) return falla(`La clase termina (${fin}) antes de empezar (${inicio}).`);

    if (textoSala.length > SALA_MAX) return falla(`La sala es demasiado larga (máximo ${SALA_MAX} caracteres).`);

    // ── a qué clase pertenece ──
    let asignaturaId: string | null = null;
    let asignatura: string | null = null;
    let asignaturaNueva = false;
    let responsableId: string | null = grupo.responsable_id;
    let cambiaProfesor = false;
    let profesorNombre: string | null = null;

    let personaIndicada: PersonaCarga | null = null;
    const claveAsignatura = `${grupo.id}|${normalizar(textoAsignatura)}`;
    const textoPersona = textoProfesor || (contexto.esEducativa ? (profesorDeClave.get(claveAsignatura) ?? '') : '');
    if (textoPersona) {
      const persona = buscarPersona(textoPersona, contexto.responsables);
      if (persona === 'ninguno') return falla(`No encontré al profesor "${textoPersona}" entre los ${contexto.esEducativa ? 'profesores' : 'jefes de área'} activos. Usa su correo.`);
      if (persona === 'ambiguo') return falla(`Hay más de una persona llamada "${textoPersona}": usa su correo para distinguirlas.`);
      personaIndicada = persona;
    }

    if (contexto.esEducativa) {
      if (!textoAsignatura) return falla('Falta la asignatura.');
      if (textoAsignatura.length < 2 || textoAsignatura.length > 80) return falla('El nombre de la asignatura debe tener entre 2 y 80 caracteres.');
      if (textoProfesor && !profesorDeClave.has(claveAsignatura)) profesorDeClave.set(claveAsignatura, textoProfesor);

      let plan = planificadas.get(claveAsignatura);
      if (!plan) {
        const existente = contexto.asignaturas.find((a) => a.grupo_id === grupo.id && normalizar(a.nombre) === normalizar(textoAsignatura));
        if (existente && !existente.activo) return falla(`La asignatura "${existente.nombre}" de ${grupo.nombre} está archivada: reactívala en Cursos.`);
        if (!existente && !personaIndicada) return falla(`"${textoAsignatura}" todavía no existe en ${grupo.nombre}: indica el profesor para crearla.`);

        plan = {
          asignaturaId: existente?.id ?? null,
          nombre: existente?.nombre ?? textoAsignatura,
          responsableId: personaIndicada?.id ?? existente?.responsable_id ?? null,
          nueva: !existente,
          cambia: !!existente && !!personaIndicada && existente.responsable_id !== personaIndicada.id
        };
        planificadas.set(claveAsignatura, plan);
        origenPlan.set(claveAsignatura, numero);
      } else if (personaIndicada && plan.responsableId !== personaIndicada.id) {
        const otro = contexto.responsables.find((p) => p.id === plan!.responsableId);
        return falla(`"${plan.nombre}" de ${grupo.nombre} ya tiene a ${otro?.nombre_completo ?? 'otro profesor'} (fila ${origenPlan.get(claveAsignatura)}); aquí aparece ${personaIndicada.nombre_completo}.`);
      }

      asignaturaId = plan.asignaturaId;
      asignatura = plan.nombre;
      asignaturaNueva = plan.nueva;
      responsableId = plan.responsableId;
      cambiaProfesor = plan.cambia;
      profesorNombre = contexto.responsables.find((p) => p.id === responsableId)?.nombre_completo ?? null;
    } else {
      if (personaIndicada && personaIndicada.id !== grupo.responsable_id) {
        return falla(`El jefe de área de ${grupo.nombre} es otro: para cambiarlo usa la sección Departamentos.`);
      }
      profesorNombre = contexto.responsables.find((p) => p.id === responsableId)?.nombre_completo ?? null;
    }

    candidatas.push({
      fila: numero,
      grupoId: grupo.id,
      grupo: grupo.nombre,
      asignaturaId,
      asignatura,
      asignaturaNueva,
      responsableId,
      profesor: profesorNombre,
      cambiaProfesor,
      dia,
      inicio,
      fin,
      sala: textoSala || null,
      yaExiste: false
    });
  });

  return { filas: validarChoques(candidatas, contexto, planificadas, errores), errores: ordenarErrores(errores) };
}

function ordenarErrores(errores: ErrorCarga[]): ErrorCarga[] {
  return [...errores].sort((a, b) => (a.fila ?? 0) - (b.fila ?? 0));
}

// ───────────────────────── choques de horario ─────────────────────────

const descripcion = (b: { dia_semana: number; hora_inicio: string; hora_fin: string }) =>
  `${DIAS_SEMANA[b.dia_semana - 1].largo.toLowerCase()} ${formatoHora(b.hora_inicio)}–${formatoHora(b.hora_fin)}`;

/**
 * Descarta las filas que chocan (con otra fila del archivo o con lo que ya está cargado) y marca las que ya
 * existen idénticas. Un curso no puede tener dos clases a la vez ni una persona estar en dos lugares.
 */
function validarChoques(candidatas: FilaCarga[], contexto: ContextoCarga, planificadas: Map<string, Planificada>, errores: ErrorCarga[]): FilaCarga[] {
  // quién dicta cada asignatura una vez aplicado el archivo
  const responsableDeAsignatura = new Map(contexto.asignaturas.map((a) => [a.id, a.responsable_id]));
  for (const plan of planificadas.values()) if (plan.asignaturaId) responsableDeAsignatura.set(plan.asignaturaId, plan.responsableId);
  const responsableDeGrupo = new Map(contexto.grupos.map((g) => [g.id, g.responsable_id]));

  const responsableDeBloque = (b: { grupo_id: string; asignatura_id: string | null }): string | null =>
    b.asignatura_id ? (responsableDeAsignatura.get(b.asignatura_id) ?? null) : (responsableDeGrupo.get(b.grupo_id) ?? null);

  // lo que queda en pie: todo si se agrega; solo las reposiciones (con fecha) si se reemplaza el horario semanal
  const vigentes = contexto.modo === 'reemplazar' ? contexto.existentes.filter((b) => b.fecha !== null) : contexto.existentes;

  interface Ocupado {
    grupo_id: string;
    asignatura_id: string | null;
    dia_semana: number;
    fecha: string | null;
    hora_inicio: string;
    hora_fin: string;
    origen: string;
  }
  const ocupados: Ocupado[] = vigentes.map((b) => ({ ...b, origen: b.fecha ? `una reposición ya programada (${descripcion(b)})` : `una clase ya cargada (${descripcion(b)})` }));

  const aceptadas: FilaCarga[] = [];

  for (const c of candidatas) {
    const nuevo = { grupo_id: c.grupoId, asignatura_id: c.asignaturaId, dia_semana: c.dia, fecha: null as string | null, hora_inicio: c.inicio, hora_fin: c.fin };

    // idéntica a una ya cargada: se omite (así se puede volver a subir el mismo archivo)
    const identica = contexto.modo === 'agregar' && vigentes.some((b) => b.fecha === null && b.grupo_id === c.grupoId && b.asignatura_id === c.asignaturaId && b.dia_semana === c.dia && aMinutos(b.hora_inicio) === aMinutos(c.inicio) && aMinutos(b.hora_fin) === aMinutos(c.fin));
    if (identica) {
      aceptadas.push({ ...c, yaExiste: true });
      continue;
    }

    const responsable = c.responsableId;
    const choqueCurso = ocupados.find((o) => o.grupo_id === c.grupoId && bloquesChocan(o, nuevo));
    if (choqueCurso) {
      errores.push({ fila: c.fila, mensaje: `${c.grupo} ya tiene otra clase ese día a esa hora: choca con ${choqueCurso.origen}.` });
      continue;
    }
    const choquePersona = responsable ? ocupados.find((o) => responsableDeBloque(o) === responsable && bloquesChocan(o, nuevo)) : undefined;
    if (choquePersona) {
      errores.push({ fila: c.fila, mensaje: `${c.profesor ?? 'El profesor'} ya está en otra clase a esa hora: choca con ${choquePersona.origen}.` });
      continue;
    }

    ocupados.push({ ...nuevo, origen: `la fila ${c.fila} (${descripcion({ dia_semana: c.dia, hora_inicio: c.inicio, hora_fin: c.fin })})` });
    aceptadas.push(c);
  }

  return aceptadas;
}

// ───────────────────────── resumen y envío ─────────────────────────

export interface ResumenCarga {
  /** Clases que se van a crear. */
  clases: number;
  /** Clases que ya estaban cargadas y no se repiten. */
  yaExistentes: number;
  asignaturasNuevas: number;
  cambiosDeProfesor: number;
  /** Por profesor: cuántas clases y en cuántos cursos. */
  porProfesor: { nombre: string; clases: number; cursos: number }[];
}

export function resumirCarga(filas: FilaCarga[]): ResumenCarga {
  const nuevas = filas.filter((f) => !f.yaExiste);
  const clavesNuevas = new Set(filas.filter((f) => f.asignaturaNueva).map((f) => `${f.grupoId}|${normalizar(f.asignatura)}`));
  const clavesCambio = new Set(filas.filter((f) => f.cambiaProfesor).map((f) => f.asignaturaId));

  const acumulado = new Map<string, { nombre: string; clases: number; cursos: Set<string> }>();
  for (const f of nuevas) {
    const nombre = f.profesor ?? 'Sin profesor asignado';
    const entrada = acumulado.get(nombre) ?? { nombre, clases: 0, cursos: new Set<string>() };
    entrada.clases++;
    entrada.cursos.add(f.grupoId);
    acumulado.set(nombre, entrada);
  }

  return {
    clases: nuevas.length,
    yaExistentes: filas.length - nuevas.length,
    asignaturasNuevas: clavesNuevas.size,
    cambiosDeProfesor: clavesCambio.size,
    porProfesor: [...acumulado.values()].map((e) => ({ nombre: e.nombre, clases: e.clases, cursos: e.cursos.size })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  };
}

/** Lo que recibe la función cargar_horario_masivo de la base de datos. */
export interface ClaseParaCargar {
  grupo_id: string;
  asignatura_id: string | null;
  asignatura_nombre: string | null;
  responsable_id: string | null;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  sala: string | null;
}

export function clasesParaCargar(filas: FilaCarga[]): ClaseParaCargar[] {
  return filas
    .filter((f) => !f.yaExiste)
    .map((f) => ({
      grupo_id: f.grupoId,
      asignatura_id: f.asignaturaId,
      asignatura_nombre: f.asignatura,
      // en un departamento el jefe ya es el del curso: no hay nada que asignar
      responsable_id: f.asignatura ? f.responsableId : null,
      dia_semana: f.dia,
      hora_inicio: f.inicio,
      hora_fin: f.fin,
      sala: f.sala
    }));
}

/** El horario semanal que hay hoy, en las mismas columnas que la plantilla (para corregirlo y volver a subirlo). */
export function filasParaExportar(
  bloques: { grupo: string; asignatura: string | null; responsable_email?: string | null; dia_semana: number; hora_inicio: string; hora_fin: string; sala: string | null; fecha: string | null }[]
): string[][] {
  return bloques
    .filter((b) => b.fecha === null)
    .sort((a, b) => a.grupo.localeCompare(b.grupo, 'es') || a.dia_semana - b.dia_semana || aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio))
    .map((b) => [b.grupo, b.asignatura ?? '', b.responsable_email ?? '', DIAS_SEMANA[b.dia_semana - 1].largo, formatoHora(b.hora_inicio), formatoHora(b.hora_fin), b.sala ?? '']);
}
