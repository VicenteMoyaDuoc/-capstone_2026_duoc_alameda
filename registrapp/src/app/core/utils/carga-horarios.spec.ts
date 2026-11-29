import {
  clasesParaCargar,
  interpretarFilas,
  leerDia,
  leerHora,
  mapearColumnas,
  normalizar,
  resumirCarga,
  type ContextoCarga
} from './carga-horarios';

const contexto = (extra: Partial<ContextoCarga> = {}): ContextoCarga => ({
  esEducativa: true,
  modo: 'agregar',
  grupos: [
    { id: 'ga', nombre: '4to Medio A', responsable_id: null, activo: true },
    { id: 'gb', nombre: '4to Medio B', responsable_id: null, activo: true },
    { id: 'gx', nombre: '1ro Medio', responsable_id: null, activo: false }
  ],
  asignaturas: [
    { id: 'mat-a', nombre: 'Matemática', grupo_id: 'ga', responsable_id: 'marta', activo: true },
    { id: 'len-a', nombre: 'Lenguaje', grupo_id: 'ga', responsable_id: null, activo: true },
    { id: 'old-a', nombre: 'Taller', grupo_id: 'ga', responsable_id: 'marta', activo: false }
  ],
  responsables: [
    { id: 'marta', nombre_completo: 'Marta Soto', email: 'marta@colegio.cl' },
    { id: 'juan', nombre_completo: 'Juan Pérez', email: 'juan@colegio.cl' }
  ],
  existentes: [],
  ...extra
});

const fila = (curso: string, asignatura: string, profesor: string, dia: unknown, inicio: unknown, fin: unknown, sala = '') => ({
  curso,
  asignatura,
  profesor,
  dia,
  hora_inicio: inicio,
  hora_fin: fin,
  sala
});

describe('carga de horarios: lectura de celdas', () => {
  it('normaliza tildes, mayúsculas y espacios', () => {
    expect(normalizar('  4to  MEDÍO A ')).toBe('4to medio a');
  });

  it('entiende el día por nombre, abreviatura o número', () => {
    expect(leerDia('Lunes')).toBe(1);
    expect(leerDia('miércoles')).toBe(3);
    expect(leerDia('Sáb.')).toBe(6);
    expect(leerDia('vie')).toBe(5);
    expect(leerDia(7)).toBe(7);
    expect(leerDia('3')).toBe(3);
    expect(leerDia('festivo')).toBeNull();
    expect(leerDia(8)).toBeNull();
  });

  it('entiende las horas como las escriben las personas y como las guarda Excel', () => {
    expect(leerHora('8:30')).toBe('08:30');
    expect(leerHora('08:30:00')).toBe('08:30');
    expect(leerHora('8.30')).toBe('08:30');
    expect(leerHora('8')).toBe('08:00');
    expect(leerHora('8:30 PM')).toBe('20:30');
    expect(leerHora('12:15 am')).toBe('00:15');
    expect(leerHora(0.35416666666666674)).toBe('08:30'); // fracción de día de Excel
    expect(leerHora(0.3333333333333333)).toBe('08:00');
    expect(leerHora('25:00')).toBeNull();
    expect(leerHora('08:75')).toBeNull();
    expect(leerHora('mediodía')).toBeNull();
  });

  it('reconoce los encabezados con sinónimos, tildes y distinta escritura', () => {
    const c = mapearColumnas(['Curso', 'Asignatura', 'Correo del profesor', 'Día', 'Hora inicio', 'Hora fin', 'Sala']);
    expect(c.grupo).toBe('Curso');
    expect(c.profesor).toBe('Correo del profesor');
    expect(c.dia).toBe('Día');
    expect(c.inicio).toBe('Hora inicio');
    expect(c.fin).toBe('Hora fin');
  });
});

describe('carga de horarios: interpretación', () => {
  it('lee una clase válida y la deja lista para cargar', () => {
    const r = interpretarFilas([fila('4to medio a', 'matemática', 'marta@colegio.cl', 'Lunes', '08:00', '09:30', '201')], contexto());
    expect(r.errores).toEqual([]);
    expect(r.filas.length).toBe(1);
    expect(r.filas[0]).toEqual(jasmine.objectContaining({ grupoId: 'ga', asignaturaId: 'mat-a', asignatura: 'Matemática', dia: 1, inicio: '08:00', fin: '09:30', sala: '201', responsableId: 'marta', asignaturaNueva: false, cambiaProfesor: false }));
  });

  it('avisa si falta una columna del archivo', () => {
    const r = interpretarFilas([{ curso: '4to Medio A', asignatura: 'Matemática', dia: 'Lunes' }], contexto());
    expect(r.filas).toEqual([]);
    expect(r.errores[0].fila).toBeNull();
    expect(r.errores[0].mensaje).toContain('hora_inicio');
  });

  it('ignora las filas vacías y numera desde la 2 (la 1 es el encabezado)', () => {
    const r = interpretarFilas([fila('', '', '', '', '', ''), fila('4to Medio A', 'Matemática', '', 'lunes', 'x', '09:30')], contexto());
    expect(r.errores.map((e) => e.fila)).toEqual([3]);
  });

  it('explica cada problema con su fila', () => {
    const r = interpretarFilas(
      [
        fila('5to Medio', 'Matemática', '', 'Lunes', '08:00', '09:30'),
        fila('1ro Medio', 'Matemática', '', 'Lunes', '08:00', '09:30'),
        fila('4to Medio A', 'Taller', '', 'Lunes', '08:00', '09:30'),
        fila('4to Medio A', 'Matemática', '', 'Funday', '08:00', '09:30'),
        fila('4to Medio A', 'Matemática', '', 'Lunes', '10:00', '09:30'),
        fila('4to Medio A', 'Matemática', 'nadie@x.cl', 'Lunes', '08:00', '09:30'),
        fila('4to Medio A', 'Física', '', 'Lunes', '08:00', '09:30')
      ],
      contexto()
    );
    expect(r.filas).toEqual([]);
    expect(r.errores.map((e) => e.fila)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(r.errores[0].mensaje).toContain('No existe el curso');
    expect(r.errores[1].mensaje).toContain('archivado');
    expect(r.errores[2].mensaje).toContain('archivada');
    expect(r.errores[3].mensaje).toContain('día');
    expect(r.errores[4].mensaje).toContain('antes de empezar');
    expect(r.errores[5].mensaje).toContain('No encontré al profesor');
    expect(r.errores[6].mensaje).toContain('indica el profesor');
  });

  it('crea la asignatura que no existe si se indica el profesor, y basta decirlo una vez', () => {
    const r = interpretarFilas(
      [fila('4to Medio A', 'Física', 'juan@colegio.cl', 'Martes', '08:00', '09:30'), fila('4to Medio A', 'física', '', 'Jueves', '08:00', '09:30')],
      contexto()
    );
    expect(r.errores).toEqual([]);
    expect(r.filas.map((f) => [f.asignaturaNueva, f.responsableId])).toEqual([[true, 'juan'], [true, 'juan']]);
    expect(resumirCarga(r.filas).asignaturasNuevas).toBe(1);
  });

  it('cambia el profesor de una asignatura existente cuando el archivo indica otro', () => {
    const r = interpretarFilas([fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Lunes', '08:00', '09:30'), fila('4to Medio A', 'Matemática', 'juan@colegio.cl', 'Martes', '08:00', '09:30')], contexto());
    expect(r.errores).toEqual([]);
    expect(r.filas.map((f) => f.cambiaProfesor)).toEqual([true, true]);
    expect(resumirCarga(r.filas).cambiosDeProfesor).toBe(2);
  });

  it('la misma asignatura no puede tener dos profesores distintos en el archivo', () => {
    const r = interpretarFilas(
      [fila('4to Medio A', 'Física', 'juan@colegio.cl', 'Martes', '08:00', '09:30'), fila('4to Medio A', 'Física', 'marta@colegio.cl', 'Jueves', '08:00', '09:30')],
      contexto()
    );
    expect(r.filas.length).toBe(1);
    expect(r.errores[0].fila).toBe(3);
    expect(r.errores[0].mensaje).toContain('Juan Pérez');
  });

  it('encuentra al profesor por su nombre completo si es único', () => {
    const r = interpretarFilas([fila('4to Medio A', 'Matemática', 'marta soto', 'Lunes', '08:00', '09:30')], contexto());
    expect(r.errores).toEqual([]);
    expect(r.filas[0].responsableId).toBe('marta');
  });
});

describe('carga de horarios: choques', () => {
  it('un curso no puede tener dos clases a la vez', () => {
    const r = interpretarFilas(
      [fila('4to Medio A', 'Matemática', '', 'Lunes', '08:00', '09:30'), fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Lunes', '09:00', '10:30')],
      contexto()
    );
    expect(r.filas.length).toBe(1);
    expect(r.errores[0]).toEqual(jasmine.objectContaining({ fila: 3 }));
    expect(r.errores[0].mensaje).toContain('fila 2');
  });

  it('una persona no puede estar en dos cursos a la vez', () => {
    const r = interpretarFilas(
      [fila('4to Medio A', 'Matemática', '', 'Lunes', '08:00', '09:30'), fila('4to Medio B', 'Matemática', 'marta@colegio.cl', 'Lunes', '08:30', '10:00')],
      contexto()
    );
    expect(r.errores[0].mensaje).toContain('Marta Soto');
  });

  it('clases seguidas, una al lado de la otra, no chocan', () => {
    const r = interpretarFilas([fila('4to Medio A', 'Matemática', '', 'Lunes', '08:00', '09:30'), fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Lunes', '09:30', '11:00')], contexto());
    expect(r.errores).toEqual([]);
  });

  it('al agregar, choca con lo que ya está cargado', () => {
    const existentes = [{ id: 'b1', grupo_id: 'ga', asignatura_id: 'mat-a', dia_semana: 1, hora_inicio: '08:00:00', hora_fin: '09:30:00', fecha: null }];
    const r = interpretarFilas([fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Lunes', '09:00', '10:00')], contexto({ existentes }));
    expect(r.errores[0].mensaje).toContain('ya cargada');
  });

  it('al agregar, volver a subir la misma clase no la duplica ni da error', () => {
    const existentes = [{ id: 'b1', grupo_id: 'ga', asignatura_id: 'mat-a', dia_semana: 1, hora_inicio: '08:00:00', hora_fin: '09:30:00', fecha: null }];
    const r = interpretarFilas([fila('4to Medio A', 'Matemática', '', 'Lunes', '08:00', '09:30')], contexto({ existentes }));
    expect(r.errores).toEqual([]);
    expect(r.filas[0].yaExiste).toBe(true);
    expect(clasesParaCargar(r.filas)).toEqual([]);
    expect(resumirCarga(r.filas)).toEqual(jasmine.objectContaining({ clases: 0, yaExistentes: 1 }));
  });

  it('al reemplazar, el horario semanal de hoy no estorba, pero las reposiciones sí', () => {
    const semanal = { id: 'b1', grupo_id: 'ga', asignatura_id: 'mat-a', dia_semana: 1, hora_inicio: '08:00:00', hora_fin: '09:30:00', fecha: null };
    const reposicion = { id: 'b2', grupo_id: 'ga', asignatura_id: 'mat-a', dia_semana: 3, hora_inicio: '16:00:00', hora_fin: '17:30:00', fecha: '2026-12-02' };
    const filas = [fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Lunes', '08:00', '09:30'), fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Miércoles', '16:30', '17:00')];
    const r = interpretarFilas(filas, contexto({ modo: 'reemplazar', existentes: [semanal, reposicion] }));
    expect(r.filas.map((f) => f.fila)).toEqual([2]);
    expect(r.errores.map((e) => e.fila)).toEqual([3]);
    expect(r.errores[0].mensaje).toContain('reposición');
  });

  it('si se cambia el profesor de una asignatura, sus clases ya cargadas cuentan para el nuevo', () => {
    // Matemática de 4to A tiene clase el lunes 08:00; al pasársela a Juan, su Historia del lunes 08:00 en 4to B choca
    const existentes = [
      { id: 'b1', grupo_id: 'ga', asignatura_id: 'mat-a', dia_semana: 1, hora_inicio: '08:00:00', hora_fin: '09:30:00', fecha: null }
    ];
    const r = interpretarFilas(
      [fila('4to Medio B', 'Historia', 'juan@colegio.cl', 'Lunes', '08:00', '09:30'), fila('4to Medio A', 'Matemática', 'juan@colegio.cl', 'Martes', '08:00', '09:30')],
      contexto({ existentes })
    );
    expect(r.errores.map((e) => e.fila)).toEqual([2]); // la clase de Historia del lunes choca con Matemática, que ahora es de Juan
  });
});

describe('carga de horarios: departamentos (empresas)', () => {
  const empresa = contexto({
    esEducativa: false,
    grupos: [{ id: 'd1', nombre: 'Ventas', responsable_id: 'marta', activo: true }],
    asignaturas: []
  });
  const f = (depto: string, profesor: string, dia: string, inicio: string, fin: string) => ({ departamento: depto, jefe: profesor, dia, hora_inicio: inicio, hora_fin: fin });

  it('no pide asignatura y usa al jefe del departamento', () => {
    const r = interpretarFilas([f('Ventas', '', 'Lunes', '09:00', '18:00')], empresa);
    expect(r.errores).toEqual([]);
    expect(r.filas[0]).toEqual(jasmine.objectContaining({ grupoId: 'd1', asignaturaId: null, asignatura: null, responsableId: 'marta' }));
    expect(clasesParaCargar(r.filas)[0].responsable_id).toBeNull();
  });

  it('el jefe del archivo debe ser el del departamento', () => {
    const r = interpretarFilas([f('Ventas', 'juan@colegio.cl', 'Lunes', '09:00', '18:00')], empresa);
    expect(r.filas).toEqual([]);
    expect(r.errores[0].mensaje).toContain('Departamentos');
  });
});

describe('carga de horarios: resumen', () => {
  it('cuenta clases y cursos por profesor', () => {
    const r = interpretarFilas(
      [
        fila('4to Medio A', 'Matemática', '', 'Lunes', '08:00', '09:30'),
        fila('4to Medio A', 'Matemática', '', 'Miércoles', '08:00', '09:30'),
        fila('4to Medio A', 'Lenguaje', 'juan@colegio.cl', 'Martes', '08:00', '09:30')
      ],
      contexto()
    );
    expect(resumirCarga(r.filas).porProfesor).toEqual([
      { nombre: 'Juan Pérez', clases: 1, cursos: 1 },
      { nombre: 'Marta Soto', clases: 2, cursos: 1 }
    ]);
  });
});
