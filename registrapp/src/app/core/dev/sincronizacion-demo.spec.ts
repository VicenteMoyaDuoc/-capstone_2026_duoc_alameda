import { SincronizacionDemo, aplicarCambios, diferencias, huella, type CambioDemo, type Tablas } from './sincronizacion-demo';

const base = (): Tablas => ({
  usuarios: [{ id: 'u1', nombre: 'Ana' }],
  asistencias: [],
  sesiones_asistencia: [{ id: 's1', cerrada_en: null }]
});

/** Servidor de demostración en memoria con la misma interfaz que docker/servidor-demo.mjs. */
function servidor(): typeof fetch {
  const entradas: { origen: string; cambios: CambioDemo[] }[] = [];
  return (async (url: RequestInfo | URL, opciones?: RequestInit) => {
    const direccion = new URL(String(url), 'http://x');
    if (opciones?.method === 'POST') entradas.push(JSON.parse(String(opciones.body)));
    const desde = Number(direccion.searchParams.get('desde') ?? 0);
    return new Response(JSON.stringify({ arranque: 'a', hasta: entradas.length, entradas: entradas.slice(desde) }), {
      headers: { 'content-type': 'application/json' }
    });
  }) as typeof fetch;
}

describe('sincronización de la demostración', () => {
  it('detecta filas nuevas, modificadas y borradas', () => {
    const tablas = base();
    const antes = huella(tablas);
    tablas['usuarios'][0]['nombre'] = 'Ana María';
    tablas['asistencias'].push({ id: 'a1', sesion_id: 's1', usuario_id: 'u1' });
    tablas['sesiones_asistencia'].splice(0, 1);

    expect(diferencias(antes, tablas)).toEqual([
      { tabla: 'usuarios', guardar: [{ id: 'u1', nombre: 'Ana María' }], borrar: [] },
      { tabla: 'asistencias', guardar: [{ id: 'a1', sesion_id: 's1', usuario_id: 'u1' }], borrar: [] },
      { tabla: 'sesiones_asistencia', guardar: [], borrar: ['s1'] }
    ]);
  });

  it('no duplica la asistencia de la misma persona en la misma clase', () => {
    const tablas = base();
    const fila = (id: string) => ({ tabla: 'asistencias', guardar: [{ id, sesion_id: 's1', usuario_id: 'u1' }], borrar: [] });

    expect(aplicarCambios(tablas, [fila('a1')]).length).toBe(1);
    expect(aplicarCambios(tablas, [fila('a2')]).length).toBe(0);
    expect(tablas['asistencias'].length).toBe(1);
  });

  it('lo que registra un dispositivo llega al otro y avisa', async () => {
    const red = servidor();
    const computador = base();
    const celular = base();
    const enComputador = new SincronizacionDemo(computador, () => 'educativa', red);
    const enCelular = new SincronizacionDemo(celular, () => 'educativa', red);
    const avisos: unknown[] = [];
    enComputador.escuchar((n) => avisos.push(...n.asistencias));

    await enCelular.ejecutar(() => celular['asistencias'].push({ id: 'a9', sesion_id: 's1', usuario_id: 'u1' }));
    await enComputador.traer(true);

    expect(computador['asistencias'].map((a) => a['id'])).toEqual(['a9']);
    expect(avisos.length).toBe(1);
  });

  it('sin servidor de demostración sigue funcionando solo en el navegador', async () => {
    const tablas = base();
    const sinServidor = new SincronizacionDemo(tablas, () => 'educativa', (async () => new Response('<html>', { status: 404 })) as typeof fetch);

    await sinServidor.ejecutar(() => tablas['usuarios'].push({ id: 'u2' }));

    expect(tablas['usuarios'].length).toBe(2);
  });
});
