import type { BloqueDetallado, DiaNoLectivo, PlanificacionClase } from '../models/models';
import {
  contarPlanificadas,
  copiasEntreSecciones,
  esEditable,
  filasDePlanificacion,
  hayCambio,
  opcionesDePlanificacion,
  seccionesHermanas,
  type FilaCopiable
} from './planificacion';

let n = 0;
function bloque(dia: number, inicio: string, fin: string, extra: Partial<BloqueDetallado> = {}): BloqueDetallado {
  return {
    id: `b${++n}`,
    institucion_id: 'i',
    grupo_id: 'g1',
    asignatura_id: 'mat1',
    dia_semana: dia,
    hora_inicio: `${inicio}:00`,
    hora_fin: `${fin}:00`,
    sala: null,
    fecha: null,
    created_at: '',
    grupo: '4to A',
    asignatura: 'Matemática',
    responsable_id: null,
    responsable: null,
    ...extra
  };
}

function dia(fecha: string, nombre: string, tipo: DiaNoLectivo['tipo'] = 'feriado'): DiaNoLectivo {
  return { id: fecha, institucion_id: 'i', fecha, nombre, tipo, created_at: '' };
}

function plan(fecha: string, tema: string, extra: Partial<PlanificacionClase> = {}): PlanificacionClase {
  return {
    id: `p-${fecha}`,
    institucion_id: 'i',
    grupo_id: 'g1',
    asignatura_id: 'mat1',
    fecha,
    tipo: 'clase',
    tema,
    detalle: null,
    created_at: '',
    updated_at: '',
    ...extra
  };
}

// 3 semanas desde el lunes 2 nov 2026; clases lunes y miércoles.
const periodo = { fecha_inicio: '2026-11-02', semanas: 3 };
const lunesYMiercoles = [bloque(1, '08:00', '09:30'), bloque(3, '08:00', '09:30')];

describe('filasDePlanificacion', () => {
  it('una fila por cada día con clase del período', () => {
    const filas = filasDePlanificacion(lunesYMiercoles, periodo, [], [], 'g1', 'mat1');
    expect(filas.map((f) => f.fecha)).toEqual(['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11', '2026-11-16', '2026-11-18']);
    expect(filas[0].semana).toBe(1);
    expect(filas[5].semana).toBe(3);
    expect(filas[0].horas).toEqual(['08:00 – 09:30']);
    expect(filas.every(esEditable)).toBe(true);
  });

  it('un feriado aparece como fila no editable, con su nombre', () => {
    const filas = filasDePlanificacion(lunesYMiercoles, periodo, [dia('2026-11-04', 'Día de prueba')], [], 'g1', 'mat1');
    const fila = filas.find((f) => f.fecha === '2026-11-04')!;
    expect(fila.noLectivo?.nombre).toBe('Día de prueba');
    expect(esEditable(fila)).toBe(false);
    expect(filas.length).toBe(6);
  });

  it('un feriado en un día sin clase no agrega fila', () => {
    const filas = filasDePlanificacion(lunesYMiercoles, periodo, [dia('2026-11-03', 'Martes feriado')], [], 'g1', 'mat1');
    expect(filas.length).toBe(6);
  });

  it('une cada fila con su planificación', () => {
    const filas = filasDePlanificacion(lunesYMiercoles, periodo, [], [plan('2026-11-04', 'Funciones')], 'g1', 'mat1');
    expect(filas.find((f) => f.fecha === '2026-11-04')!.plan?.tema).toBe('Funciones');
    expect(filas.find((f) => f.fecha === '2026-11-02')!.plan).toBeNull();
  });

  it('las reposiciones suman un día y se marcan', () => {
    const repo = bloque(5, '17:00', '18:30', { fecha: '2026-11-06' });
    const filas = filasDePlanificacion([...lunesYMiercoles, repo], periodo, [], [], 'g1', 'mat1');
    const fila = filas.find((f) => f.fecha === '2026-11-06')!;
    expect(fila.reposicion).toBe(true);
    expect(filas.length).toBe(7);
  });

  it('dos clases el mismo día quedan en una sola fila', () => {
    const doble = [bloque(1, '08:00', '09:30'), bloque(1, '09:45', '11:15')];
    const filas = filasDePlanificacion(doble, periodo, [], [], 'g1', 'mat1');
    expect(filas.length).toBe(3);
    expect(filas[0].horas).toEqual(['08:00 – 09:30', '09:45 – 11:15']);
  });

  it('una planificación en un día que ya no tiene clase queda marcada', () => {
    const filas = filasDePlanificacion(lunesYMiercoles, periodo, [], [plan('2026-11-05', 'Huérfana')], 'g1', 'mat1');
    const fila = filas.find((f) => f.fecha === '2026-11-05')!;
    expect(fila.sinHorario).toBe(true);
    expect(esEditable(fila)).toBe(true);
  });

  it('ignora los bloques y planes de otras clases', () => {
    const otra = bloque(2, '08:00', '09:30', { asignatura_id: 'len1', asignatura: 'Lenguaje' });
    const planOtra = plan('2026-11-03', 'Otra', { asignatura_id: 'len1' });
    const filas = filasDePlanificacion([...lunesYMiercoles, otra], periodo, [], [planOtra], 'g1', 'mat1');
    expect(filas.length).toBe(6);
    expect(filas.every((f) => !f.plan)).toBe(true);
  });

  it('un departamento (sin asignatura) también se planifica', () => {
    const jornada = bloque(1, '09:00', '18:00', { asignatura_id: null, asignatura: null });
    const filas = filasDePlanificacion([jornada], periodo, [], [plan('2026-11-09', 'Reunión', { asignatura_id: null })], 'g1', null);
    expect(filas.map((f) => f.fecha)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
    expect(filas[1].plan?.tema).toBe('Reunión');
  });
});

describe('contarPlanificadas', () => {
  it('cuenta solo las clases reales y usa los borradores si se pasan', () => {
    const filas = filasDePlanificacion(
      lunesYMiercoles,
      periodo,
      [dia('2026-11-04', 'Feriado')],
      [plan('2026-11-02', 'Funciones'), plan('2026-11-05', 'Huérfana')],
      'g1',
      'mat1'
    );
    expect(contarPlanificadas(filas)).toEqual({ planificadas: 1, total: 5 });
    expect(contarPlanificadas(filas, (f) => (f.fecha === '2026-11-09' ? 'Nuevo' : (f.plan?.tema ?? '')))).toEqual({ planificadas: 2, total: 5 });
    expect(contarPlanificadas(filas, () => '   ')).toEqual({ planificadas: 0, total: 5 });
  });
});

describe('opciones y secciones hermanas', () => {
  const bloques = [
    bloque(1, '08:00', '09:30'),
    bloque(3, '08:00', '09:30'),
    bloque(2, '08:00', '09:30', { grupo_id: 'g2', grupo: '4to B', asignatura_id: 'mat2' }),
    bloque(2, '09:45', '11:15', { asignatura_id: 'len1', asignatura: 'Lenguaje' }),
    bloque(4, '09:00', '18:00', { grupo_id: 'g3', grupo: 'Ventas', asignatura_id: null, asignatura: null })
  ];

  it('una opción por clase, ordenada por nombre', () => {
    const opciones = opcionesDePlanificacion(bloques);
    expect(opciones.map((o) => o.etiqueta)).toEqual(['4to A — Lenguaje', '4to A — Matemática', '4to B — Matemática', 'Ventas']);
    expect(opciones[3].asignaturaId).toBeNull();
  });

  it('las hermanas son la misma asignatura en otro curso', () => {
    const opciones = opcionesDePlanificacion(bloques);
    const mat = opciones.find((o) => o.clave === 'g1|mat1')!;
    expect(seccionesHermanas(opciones, mat).map((o) => o.etiqueta)).toEqual(['4to B — Matemática']);
    expect(seccionesHermanas(opciones, opciones.find((o) => o.clave === 'g1|len1')!)).toEqual([]);
    expect(seccionesHermanas(opciones, opciones.find((o) => o.asignaturaId === null)!)).toEqual([]);
  });
});

describe('copiasEntreSecciones', () => {
  const fila = (fecha: string, tema: string | null, editable = true): FilaCopiable => ({
    fecha,
    editable,
    valores: tema === null ? null : { tipo: 'clase', tema, detalle: '' }
  });

  it('copia la n-ésima clase a la n-ésima clase, aunque las fechas sean distintas', () => {
    const origen = [fila('2026-11-02', 'Funciones'), fila('2026-11-04', 'Ecuaciones'), fila('2026-11-09', 'Rectas')];
    const destino = [fila('2026-11-03', null), fila('2026-11-05', null), fila('2026-11-10', null)];
    expect(copiasEntreSecciones(origen, destino).map((c) => [c.fecha, c.valores.tema])).toEqual([
      ['2026-11-03', 'Funciones'],
      ['2026-11-05', 'Ecuaciones'],
      ['2026-11-10', 'Rectas']
    ]);
  });

  it('no pisa lo que el destino ya tiene', () => {
    const origen = [fila('2026-11-02', 'A'), fila('2026-11-04', 'B')];
    const destino = [fila('2026-11-03', 'Ya planificado'), fila('2026-11-05', '')];
    const copias = copiasEntreSecciones(origen, destino);
    expect(copias.length).toBe(1);
    expect(copias[0].fecha).toBe('2026-11-05');
    expect(copias[0].valores.tema).toBe('B');
  });

  it('los días sin clases no cuentan como clase en ninguno de los dos lados', () => {
    const origen = [fila('2026-11-02', 'A'), fila('2026-11-04', null, false), fila('2026-11-09', 'B')];
    const destino = [fila('2026-11-03', null), fila('2026-11-05', null, false), fila('2026-11-10', null)];
    expect(copiasEntreSecciones(origen, destino).map((c) => [c.fecha, c.valores.tema])).toEqual([
      ['2026-11-03', 'A'],
      ['2026-11-10', 'B']
    ]);
  });

  it('si el destino tiene más clases que el origen, deja las últimas vacías', () => {
    const origen = [fila('2026-11-02', 'A')];
    const destino = [fila('2026-11-03', null), fila('2026-11-05', null)];
    expect(copiasEntreSecciones(origen, destino).length).toBe(1);
  });

  it('conserva el tipo y el detalle', () => {
    const origen: FilaCopiable[] = [{ fecha: '2026-11-02', editable: true, valores: { tipo: 'evaluacion', tema: 'Prueba 1', detalle: 'Con calculadora' } }];
    const copias = copiasEntreSecciones(origen, [fila('2026-11-03', null)]);
    expect(copias[0].valores).toEqual({ tipo: 'evaluacion', tema: 'Prueba 1', detalle: 'Con calculadora' });
  });
});

describe('hayCambio', () => {
  it('compara con lo guardado ignorando los espacios de los bordes', () => {
    const guardado = plan('2026-11-02', 'Funciones', { detalle: 'Guía 1' });
    expect(hayCambio(guardado, { tipo: 'clase', tema: ' Funciones ', detalle: 'Guía 1 ' })).toBe(false);
    expect(hayCambio(guardado, { tipo: 'evaluacion', tema: 'Funciones', detalle: 'Guía 1' })).toBe(true);
    expect(hayCambio(guardado, { tipo: 'clase', tema: '', detalle: '' })).toBe(true); // borrar es un cambio
  });

  it('sin nada guardado, solo cuenta si hay tema', () => {
    expect(hayCambio(null, { tipo: 'evaluacion', tema: '', detalle: '' })).toBe(false);
    expect(hayCambio(null, { tipo: 'clase', tema: 'Algo', detalle: '' })).toBe(true);
  });
});
