import type { BloqueHorario } from '../models/models';
import { ausenciasPermitidas, resumenGeneral, resumirAsistencia, resumirUnidad, type ContextoAsistencia } from './asistencia-asignatura';

let n = 0;
function bloque(dia: number, extra: Partial<BloqueHorario> = {}): BloqueHorario {
  return {
    id: `b${++n}`,
    institucion_id: 'i',
    grupo_id: 'g',
    asignatura_id: 'mat',
    dia_semana: dia,
    hora_inicio: '08:00:00',
    hora_fin: '09:30:00',
    sala: null,
    fecha: null,
    created_at: '',
    ...extra
  };
}

/** `presentes` clases a las que asistió y `faltas` a las que no, en fechas dentro del semestre. */
function filas(presentes: number, faltas: number, extra: Record<string, unknown> = {}) {
  const hechas = [...Array(presentes).fill('puntual'), ...Array(faltas).fill('ausente')] as ('puntual' | 'ausente')[];
  return hechas.map((estado, i) => ({
    sesion_id: `s${i}`,
    estado,
    fecha: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
    grupo_id: 'g',
    grupo: '4to A',
    asignatura_id: 'mat',
    asignatura: 'Matemática',
    ...extra
  }));
}

// 2 clases por semana x 18 semanas = 36 clases.
const contexto: ContextoAsistencia = {
  bloques: [bloque(1), bloque(3)],
  periodo: { fecha_inicio: '2026-08-10', semanas: 18 },
  diasNoLectivos: [],
  minimoInstitucion: 70
};
const mat = { grupoId: 'g', asignaturaId: 'mat', nombre: 'Matemática' };

describe('ausenciasPermitidas', () => {
  it('con 70 % de mínimo, de 36 clases se pueden faltar 10', () => {
    expect(ausenciasPermitidas(36, 70)).toBe(10); // 26 de 36 = 72,2 %; 25 de 36 = 69,4 %
  });
  it('no tiene errores de redondeo en los bordes', () => {
    expect(ausenciasPermitidas(10, 70)).toBe(3); // 7 de 10 = 70 % exacto
    expect(ausenciasPermitidas(20, 75)).toBe(5);
    expect(ausenciasPermitidas(3, 70)).toBe(0);
    expect(ausenciasPermitidas(36, 100)).toBe(0);
  });
});

describe('resumirUnidad', () => {
  it('calcula el porcentaje, el total del semestre y las faltas que quedan', () => {
    const r = resumirUnidad(mat, filas(14, 2), contexto);
    expect(r.realizadas).toBe(16);
    expect(r.asistidas).toBe(14);
    expect(r.ausencias).toBe(2);
    expect(r.porcentaje).toBe(87.5);
    expect(r.totalSemestre).toBe(36);
    expect(r.restantes).toBe(20);
    expect(r.ausenciasPermitidas).toBe(10);
    expect(r.ausenciasDisponibles).toBe(8);
    expect(r.estado).toBe('bien');
  });

  it('un feriado baja el total y las faltas permitidas', () => {
    const conFeriados: ContextoAsistencia = { ...contexto, diasNoLectivos: [{ fecha: '2026-10-12' }, { fecha: '2026-12-07' }] };
    const r = resumirUnidad(mat, filas(10, 0), conFeriados);
    expect(r.totalSemestre).toBe(34);
    expect(r.ausenciasPermitidas).toBe(10); // floor(34 * 0.3) = 10
  });

  it('avisa cuando quedan pocas faltas', () => {
    const r = resumirUnidad(mat, filas(10, 9), contexto);
    expect(r.ausenciasDisponibles).toBe(1);
    expect(r.estado).toBe('riesgo');
  });

  it('con 10 faltas todavía alcanza el mínimo, con 11 ya no', () => {
    expect(resumirUnidad(mat, filas(10, 10), contexto).estado).toBe('riesgo');
    const r = resumirUnidad(mat, filas(10, 11), contexto);
    expect(r.estado).toBe('bajo_minimo');
    expect(r.ausenciasDisponibles).toBe(-1);
    expect(r.maximoAlcanzable).toBe(69.4);
  });

  it('un mínimo propio de la asignatura gana sobre el de la institución', () => {
    const exigente: ContextoAsistencia = { ...contexto, minimosPorAsignatura: new Map([['mat', 85]]) };
    const r = resumirUnidad(mat, filas(10, 5), exigente);
    expect(r.minimo).toBe(85);
    expect(r.ausenciasPermitidas).toBe(5); // floor(36 * 0.15)
    expect(r.estado).toBe('riesgo');
  });

  it('una asignatura sin mínimo propio (null) usa el de la institución', () => {
    const r = resumirUnidad(mat, filas(5, 0), { ...contexto, minimosPorAsignatura: new Map([['mat', null]]) });
    expect(r.minimo).toBe(70);
  });

  it('sin mínimo no hay estado de riesgo', () => {
    const r = resumirUnidad(mat, filas(5, 5), { ...contexto, minimoInstitucion: null });
    expect(r.minimo).toBeNull();
    expect(r.ausenciasPermitidas).toBeNull();
    expect(r.estado).toBe('sin_minimo');
    expect(r.porcentaje).toBe(50);
  });

  it('al principio, sin clases realizadas, ya dice cuántas faltas caben', () => {
    const r = resumirUnidad(mat, [], contexto);
    expect(r.porcentaje).toBeNull();
    expect(r.estado).toBe('sin_datos');
    expect(r.ausenciasPermitidas).toBe(10);
    expect(r.restantes).toBe(36);
  });

  it('sin período solo se puede comparar el porcentaje actual con el mínimo', () => {
    const sinPeriodo: ContextoAsistencia = { ...contexto, periodo: null };
    expect(resumirUnidad(mat, filas(8, 4), sinPeriodo).totalSemestre).toBeNull();
    expect(resumirUnidad(mat, filas(8, 4), sinPeriodo).estado).toBe('riesgo'); // 66,7 % < 70 %
    expect(resumirUnidad(mat, filas(9, 1), sinPeriodo).estado).toBe('bien');
  });

  it('ignora las clases de fuera del semestre', () => {
    const fuera = filas(3, 0, { fecha: '2026-03-10' });
    expect(resumirUnidad(mat, [...filas(4, 1), ...fuera.map((f, i) => ({ ...f, sesion_id: `x${i}` }))], contexto).realizadas).toBe(5);
  });

  it('si se dictaron más clases que las del horario, manda lo real', () => {
    const poco: ContextoAsistencia = { ...contexto, bloques: [bloque(1)], periodo: { fecha_inicio: '2026-09-01', semanas: 1 } };
    const r = resumirUnidad(mat, filas(4, 0), poco); // el horario dice 1, se hicieron 4
    expect(r.totalSemestre).toBe(4);
  });
});

describe('resumirAsistencia y resumenGeneral', () => {
  it('arma una fila por asignatura con la plantilla y con lo ya realizado', () => {
    const lenguaje = { asignatura_id: 'len', asignatura: 'Lenguaje' };
    const todas = [...filas(8, 2), ...filas(5, 5, lenguaje).map((f) => ({ ...f, sesion_id: 'l' + f.sesion_id }))];
    const bloques = [
      { ...bloque(1), grupo: '4to A', asignatura: 'Matemática' },
      { ...bloque(3), grupo: '4to A', asignatura: 'Matemática' },
      { ...bloque(2, { asignatura_id: 'len' }), grupo: '4to A', asignatura: 'Lenguaje' },
      { ...bloque(4, { asignatura_id: 'cie' }), grupo: '4to A', asignatura: 'Ciencias' }
    ];
    const res = resumirAsistencia(todas, bloques, { periodo: contexto.periodo, diasNoLectivos: [], minimoInstitucion: 70 });

    expect(res.map((r) => r.nombre)).toEqual(['Ciencias', 'Lenguaje', 'Matemática']);
    expect(res[0].estado).toBe('sin_datos');
    expect(res[0].ausenciasPermitidas).toBe(5); // 18 clases
    expect(res[1].porcentaje).toBe(50);
    expect(res[2].porcentaje).toBe(80);

    const general = resumenGeneral(res);
    expect(general.asistidas).toBe(13);
    expect(general.ausencias).toBe(7);
    expect(general.porcentaje).toBe(65);
  });

  it('el general es null mientras no haya clases', () => {
    expect(resumenGeneral([]).porcentaje).toBeNull();
  });
});
