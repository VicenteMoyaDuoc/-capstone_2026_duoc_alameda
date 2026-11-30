export type Rol = 'administrador' | 'responsable' | 'miembro';

export interface Institucion {
  id: string;
  nombre: string;
  tipo: 'educativa' | 'corporativa';
  tolerancia_min: number;
  duracion_sesion_min: number;
  qr_ttl_seg: number;
  /** Verificación de ubicación al registrar asistencia: apagada, en la sede o exacta en la sala. */
  geo_modo: 'off' | 'proximidad' | 'exacta';
  /** Obsoletos desde la migración 14: las sedes viven en la tabla `sedes`. */
  sede_lat: number | null;
  sede_lng: number | null;
  radio_proximidad_m: number;
  radio_exacto_m: number;
  /** Paleta de color de la institución (ver PaletaService). */
  paleta?: string;
  /** % de asistencia que se exige (null = no se exige). Cada asignatura puede tener el suyo. */
  asistencia_minima?: number | null;
  created_at: string;
}

/** Sede de una institución (colegio o empresa). En proximidad basta con estar en alguna sede activa. */
export interface Sede {
  id: string;
  institucion_id: string;
  nombre: string;
  direccion: string | null;
  lat: number;
  lng: number;
  radio_m: number;
  activa: boolean;
  created_at: string;
}

/** Horario de QR automático (solo empresas). `dias`: 1 = lunes … 7 = domingo. */
export interface HorarioQr {
  id: string;
  institucion_id: string;
  nombre: string;
  dias: number[];
  /** "HH:MM:SS" */
  hora_inicio: string;
  duracion_min: number;
  tolerancia_min: number;
  sede_id: string | null;
  activo: boolean;
  created_at: string;
}

/** Pantalla fija (tablet o TV) que muestra el QR automático. Su clave nunca vuelve a mostrarse. */
export interface PantallaQr {
  id: string;
  institucion_id: string;
  nombre: string;
  activa: boolean;
  creada_por: string;
  ultimo_uso: string | null;
  created_at: string;
}

export interface Grupo {
  id: string;
  institucion_id: string;
  nombre: string;
  responsable_id: string | null;
  activo: boolean;
  created_at: string;
}

/** Fase 4 (ampliación) — una materia dentro de un curso, con su propio profesor. Solo aplica a instituciones educativas. */
export interface Asignatura {
  id: string;
  institucion_id: string;
  grupo_id: string;
  nombre: string;
  responsable_id: string | null;
  activo: boolean;
  /** % de asistencia exigido en esta asignatura; null = el de la institución. */
  asistencia_minima?: number | null;
  created_at: string;
}

/**
 * Horario — un bloque de la plantilla semanal. `fecha` null: se repite cada semana (dia_semana 1 = lunes … 7 = domingo).
 * Con `fecha`: reposición de un solo día. En instituciones corporativas `asignatura_id` es null (jornada del departamento).
 */
export interface BloqueHorario {
  id: string;
  institucion_id: string;
  grupo_id: string;
  asignatura_id: string | null;
  dia_semana: number;
  /** 'HH:MM:SS' tal como lo entrega Postgres */
  hora_inicio: string;
  hora_fin: string;
  sala: string | null;
  fecha: string | null;
  created_at: string;
}

/** Un bloque con los nombres ya resueltos, listo para mostrar. */
export interface BloqueDetallado extends BloqueHorario {
  grupo: string;
  asignatura: string | null;
  responsable_id: string | null;
  responsable: string | null;
}

/** El semestre (o trimestre, o año): empieza en `fecha_inicio` y dura `semanas` semanas completas. */
export interface PeriodoAcademico {
  id: string;
  institucion_id: string;
  nombre: string;
  /** 'yyyy-MM-dd' */
  fecha_inicio: string;
  semanas: number;
  created_at: string;
}

export type TipoDiaNoLectivo = 'feriado' | 'suspension' | 'receso';

/** Un día sin clases: no cuenta en el total de clases ni como inasistencia. */
export interface DiaNoLectivo {
  id: string;
  institucion_id: string;
  /** 'yyyy-MM-dd' */
  fecha: string;
  nombre: string;
  tipo: TipoDiaNoLectivo;
  created_at: string;
}

export type TipoPlanificacion = 'clase' | 'evaluacion' | 'actividad';

/** Qué se va a hacer en una clase (tema, actividad o evaluación). `asignatura_id` null: jornada de un departamento. */
export interface PlanificacionClase {
  id: string;
  institucion_id: string;
  grupo_id: string;
  asignatura_id: string | null;
  /** 'yyyy-MM-dd' */
  fecha: string;
  tipo: TipoPlanificacion;
  tema: string;
  detalle: string | null;
  created_at: string;
  updated_at: string;
}

export interface Usuario {
  id: string;
  institucion_id: string;
  grupo_id: string | null;
  nombre_completo: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debe_cambiar_password: boolean;
  created_at: string;
}
