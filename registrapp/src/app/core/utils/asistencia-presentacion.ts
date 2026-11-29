import {
  PESO_ESTADO,
  resumirUnidad,
  type ContextoAsistencia,
  type EstadoAsistenciaClase,
  type ResumenAsistenciaClase,
  type UnidadDeClase
} from './asistencia-asignatura';
import type { FilaDetalleAsistencia } from './metricas-asistencia';

/**
 * Lo que se le dice a cada persona sobre su asistencia: etiquetas, mensajes y el orden de lo más grave a lo
 * más tranquilo. Sin dependencias de Angular, para poder probarlo.
 */

/** 87.5 → "87,5". */
export function formatoPorcentaje(valor: number): string {
  return String(valor).replace('.', ',');
}

function veces(n: number): string {
  return `${n} ${n === 1 ? 'vez' : 'veces'}`;
}

export const ETIQUETA_ESTADO: Record<EstadoAsistenciaClase, string> = {
  bien: 'Al día',
  riesgo: 'En riesgo',
  bajo_minimo: 'Bajo el mínimo',
  sin_datos: 'Sin clases aún',
  sin_minimo: 'Sin mínimo'
};

export interface OpcionesMensaje {
  /** Instituciones educativas hablan de "mínimo" y "colegio"; las empresas, de "meta" y "empresa". */
  esEducativa: boolean;
}

export interface MensajeAsistencia {
  etiqueta: string;
  /** Qué significa para la persona, en segunda persona. Vacío si no hay nada que agregar. */
  detalle: string;
  /** Aviso aparte cuando falta configurar el semestre (no es alarmante: solo explica qué no se puede calcular). */
  nota: string | null;
}

/** El mensaje para el propio alumno o empleado ("Puedes faltar 8 veces más…"). */
export function mensajeParaPersona(r: ResumenAsistenciaClase, opciones: OpcionesMensaje): MensajeAsistencia {
  const min = r.minimo;
  const etiqueta = ETIQUETA_ESTADO[r.estado];
  const nota =
    r.totalSemestre === null && min !== null
      ? `${opciones.esEducativa ? 'El colegio' : 'La empresa'} aún no configura el semestre, por eso no se puede calcular cuántas faltas te quedan.`
      : null;
  const disponibles = r.ausenciasDisponibles;

  switch (r.estado) {
    case 'bien':
      return {
        etiqueta,
        detalle: disponibles !== null ? `Puedes faltar ${veces(disponibles)} más y seguir sobre el ${min}\u00a0%.` : `Vas sobre el ${min}\u00a0% exigido.`,
        nota
      };
    case 'riesgo':
      if (disponibles === null) return { etiqueta, detalle: `Estás bajo el ${min}\u00a0% exigido.`, nota };
      return {
        etiqueta,
        detalle:
          disponibles === 0
            ? `Cuidado: no puedes faltar más. Una falta más te deja bajo el ${min}\u00a0%.`
            : `Cuidado: solo puedes faltar ${veces(disponibles)} más para no bajar del ${min}\u00a0%.`,
        nota
      };
    case 'bajo_minimo':
      return {
        etiqueta,
        detalle: `Ya no alcanzas el ${min}\u00a0% aunque asistas a todas las clases que quedan (máximo posible: ${formatoPorcentaje(r.maximoAlcanzable ?? 0)}\u00a0%).`,
        nota
      };
    case 'sin_datos':
      return {
        etiqueta,
        detalle:
          r.ausenciasPermitidas !== null
            ? `Todavía no hay clases realizadas. En el semestre puedes faltar hasta ${veces(r.ausenciasPermitidas)}.`
            : 'Todavía no hay clases realizadas.',
        nota
      };
    case 'sin_minimo':
      return { etiqueta, detalle: '', nota: null };
  }
}

/** Resumen corto en tercera persona, para la lista que ve el profesor o el administrador. */
export function textoFaltasDisponibles(r: ResumenAsistenciaClase): string {
  switch (r.estado) {
    case 'bajo_minimo':
      return `Ya no alcanza el ${r.minimo}\u00a0%`;
    case 'sin_minimo':
      return 'Sin mínimo exigido';
    default:
      if (r.ausenciasDisponibles === null) return r.estado === 'sin_datos' ? 'Sin clases realizadas' : 'Semestre sin configurar';
      return r.ausenciasDisponibles === 0 ? 'No puede faltar más' : `Puede faltar ${r.ausenciasDisponibles} más`;
  }
}

/** Lo más grave primero y, a igual gravedad, por nombre. */
export function ordenarPorGravedad<T extends ResumenAsistenciaClase>(resumenes: T[]): T[] {
  return [...resumenes].sort((a, b) => PESO_ESTADO[a.estado] - PESO_ESTADO[b.estado] || a.nombre.localeCompare(b.nombre));
}

/** Las asignaturas que requieren atención (en riesgo o bajo el mínimo), las peores primero. */
export function requierenAtencion(resumenes: ResumenAsistenciaClase[]): ResumenAsistenciaClase[] {
  return ordenarPorGravedad(resumenes).filter((r) => r.estado === 'bajo_minimo' || r.estado === 'riesgo');
}

export interface FilaAlumnoAsistencia {
  usuarioId: string;
  nombreCompleto: string;
  resumen: ResumenAsistenciaClase;
}

type FilaParaAlumnos = Pick<FilaDetalleAsistencia, 'usuario_id' | 'nombre_completo' | 'estado' | 'fecha' | 'sesion_id'>;

/**
 * Una fila por alumno para UNA asignatura (o departamento): su porcentaje y estado. Las filas deben ser las de esa
 * asignatura; el orden es el de gravedad (bajo el mínimo primero), después menor porcentaje y por último el nombre.
 */
export function resumirAlumnos(filas: FilaParaAlumnos[], unidad: UnidadDeClase, ctx: ContextoAsistencia): FilaAlumnoAsistencia[] {
  const porAlumno = new Map<string, FilaParaAlumnos[]>();
  for (const fila of filas) {
    const lista = porAlumno.get(fila.usuario_id) ?? [];
    lista.push(fila);
    porAlumno.set(fila.usuario_id, lista);
  }

  return [...porAlumno.entries()]
    .map(([usuarioId, propias]) => ({ usuarioId, nombreCompleto: propias[0].nombre_completo, resumen: resumirUnidad(unidad, propias, ctx) }))
    .sort(
      (a, b) =>
        PESO_ESTADO[a.resumen.estado] - PESO_ESTADO[b.resumen.estado] ||
        (a.resumen.porcentaje ?? 101) - (b.resumen.porcentaje ?? 101) ||
        a.nombreCompleto.localeCompare(b.nombreCompleto)
    );
}

export interface ConteoEstados {
  total: number;
  bajoMinimo: number;
  riesgo: number;
}

export function contarEstados(alumnos: FilaAlumnoAsistencia[]): ConteoEstados {
  return {
    total: alumnos.length,
    bajoMinimo: alumnos.filter((a) => a.resumen.estado === 'bajo_minimo').length,
    riesgo: alumnos.filter((a) => a.resumen.estado === 'riesgo').length
  };
}

/** "3 de 28 alumnos bajo el mínimo" (y, si los hay, "5 en riesgo"). `miembros` en plural, minúscula. */
export function fraseConteo(conteo: ConteoEstados, miembros: string): string {
  if (conteo.total === 0) return `Todavía no hay ${miembros} con clases registradas.`;
  const bajo = conteo.bajoMinimo === 0 ? 'Nadie bajo el mínimo' : `${conteo.bajoMinimo} de ${conteo.total} ${miembros} bajo el mínimo`;
  return conteo.riesgo > 0 ? `${bajo} · ${conteo.riesgo} en riesgo` : bajo;
}

/** Pagina una consulta de PostgREST (tope de 1000 filas por respuesta) hasta traer todo. */
export async function traerTodo<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>, tamano = 1000): Promise<T[]> {
  const todo: T[] = [];
  for (let desde = 0; ; desde += tamano) {
    const { data, error } = await pagina(desde, desde + tamano - 1);
    if (error) throw error;
    todo.push(...(data ?? []));
    if (!data || data.length < tamano) return todo;
  }
}
