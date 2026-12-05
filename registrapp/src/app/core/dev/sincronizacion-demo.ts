/**
 * SOLO DEMOSTRACIÓN (Docker) — comparte los datos ficticios entre dispositivos a través de
 * docker/servidor-demo.mjs. Cada navegador parte de los mismos datos de ejemplo; antes de leer o escribir
 * trae por AJAX los cambios de los demás, y después de escribir envía las filas que cambió.
 * Si no hay servidor (por ejemplo, con `ng serve`), no hace nada y los datos quedan solo en el navegador.
 */
export type Fila = Record<string, unknown>;
export type Tablas = Record<string, Fila[]>;

export interface CambioDemo {
  tabla: string;
  /** Filas nuevas o modificadas (se identifican por `id`). */
  guardar: Fila[];
  /** `id` de las filas eliminadas. */
  borrar: string[];
}

type Huella = Map<string, Map<string, string>>;

/** Foto de la base: por tabla, el contenido de cada fila identificada por `id`. */
export function huella(tablas: Tablas): Huella {
  const foto: Huella = new Map();
  for (const [nombre, filas] of Object.entries(tablas)) {
    if (!Array.isArray(filas)) continue;
    foto.set(nombre, new Map(filas.filter((f) => f['id'] != null).map((f) => [String(f['id']), JSON.stringify(f)])));
  }
  return foto;
}

export function diferencias(antes: Huella, tablas: Tablas): CambioDemo[] {
  const cambios: CambioDemo[] = [];
  for (const [tabla, ahora] of huella(tablas)) {
    const previas = antes.get(tabla) ?? new Map<string, string>();
    const guardar = [...ahora].filter(([id, texto]) => previas.get(id) !== texto).map(([, texto]) => JSON.parse(texto) as Fila);
    const borrar = [...previas.keys()].filter((id) => !ahora.has(id));
    if (guardar.length || borrar.length) cambios.push({ tabla, guardar, borrar });
  }
  return cambios;
}

/** Aplica cambios recibidos (modifica los arreglos en su lugar). Devuelve las asistencias que eran nuevas. */
export function aplicarCambios(tablas: Tablas, cambios: CambioDemo[]): Fila[] {
  const nuevas: Fila[] = [];
  for (const { tabla, guardar, borrar } of cambios) {
    const filas = tablas[tabla];
    if (!Array.isArray(filas)) continue;
    for (const fila of guardar) {
      const i = filas.findIndex((f) => f['id'] === fila['id']);
      if (i >= 0) {
        Object.assign(filas[i], fila);
        continue;
      }
      // dos dispositivos a la vez no pueden duplicar la asistencia de una persona en una clase
      if (tabla === 'asistencias' && filas.some((f) => f['sesion_id'] === fila['sesion_id'] && f['usuario_id'] === fila['usuario_id'])) continue;
      filas.push({ ...fila });
      if (tabla === 'asistencias') nuevas.push(fila);
    }
    for (const id of borrar) {
      const i = filas.findIndex((f) => String(f['id']) === id);
      if (i >= 0) filas.splice(i, 1);
    }
  }
  return nuevas;
}

export interface NovedadDemo {
  asistencias: Fila[];
  sesiones: Fila[];
}

const CADA_MS = 3_000;
const LECTURA_RECIENTE_MS = 400;

export class SincronizacionDemo {
  private hasta = 0;
  private arranque: string | null = null;
  private disponible = true;
  private ultimaLectura = 0;
  private cola: Promise<unknown> = Promise.resolve();
  private readonly origen = Math.random().toString(36).slice(2, 10);
  private readonly oyentes = new Set<(n: NovedadDemo) => void>();

  constructor(
    private readonly tablas: Tablas,
    private readonly tipo: () => 'educativa' | 'corporativa',
    private readonly pedir: typeof fetch = (...args) => fetch(...args)
  ) {}

  /** Consulta periódica (AJAX) para que lo que hacen otros dispositivos aparezca solo. */
  iniciar(): void {
    setInterval(() => {
      if (this.disponible && (typeof document === 'undefined' || document.visibilityState === 'visible')) void this.traer(true);
    }, CADA_MS);
  }

  escuchar(oyente: (n: NovedadDemo) => void): () => void {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  }

  /** Trae los cambios de los demás. */
  traer(forzar = false): Promise<void> {
    return this.encolar(() => this.leer(forzar));
  }

  /** Ejecuta una operación que modifica datos y comparte lo que cambió. */
  ejecutar<T>(accion: () => T | PromiseLike<T>): Promise<T> {
    return this.encolar(async () => {
      await this.leer(true);
      const antes = huella(this.tablas);
      const resultado = await accion();
      const cambios = diferencias(antes, this.tablas);
      if (cambios.length) await this.enviar(cambios);
      return resultado;
    });
  }

  private encolar<T>(tarea: () => Promise<T>): Promise<T> {
    const siguiente = this.cola.then(tarea, tarea);
    this.cola = siguiente.catch(() => undefined);
    return siguiente;
  }

  private async leer(forzar: boolean): Promise<void> {
    if (!this.disponible || (!forzar && Date.now() - this.ultimaLectura < LECTURA_RECIENTE_MS)) return;
    try {
      const respuesta = await this.pedir(`/demo-api/cambios?tipo=${this.tipo()}&desde=${this.hasta}`, { cache: 'no-store' });
      if (!respuesta.ok || !respuesta.headers.get('content-type')?.includes('json')) {
        await respuesta.text().catch(() => undefined);
        this.disponible = false; // no hay servidor de demostración
        return;
      }
      const datos = (await respuesta.json()) as { arranque: string; hasta: number; entradas: { origen: string; cambios: CambioDemo[] }[] };
      if (this.arranque && datos.arranque !== this.arranque) {
        location.reload(); // la demostración se reinició: se vuelve a partir de los datos de ejemplo
        return;
      }
      this.arranque = datos.arranque;
      this.ultimaLectura = Date.now();
      const asistencias: Fila[] = [];
      const sesiones: Fila[] = [];
      for (const entrada of datos.entradas) {
        if (entrada.origen === this.origen) continue;
        asistencias.push(...aplicarCambios(this.tablas, entrada.cambios));
        sesiones.push(...entrada.cambios.filter((c) => c.tabla === 'sesiones_asistencia').flatMap((c) => c.guardar));
      }
      this.hasta = datos.hasta;
      if (asistencias.length || sesiones.length) this.oyentes.forEach((o) => o({ asistencias, sesiones }));
    } catch {
      // sin red por un momento: se reintenta en la próxima consulta
    }
  }

  private async enviar(cambios: CambioDemo[]): Promise<void> {
    if (!this.disponible) return;
    try {
      const respuesta = await this.pedir('/demo-api/cambios', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tipo: this.tipo(), origen: this.origen, cambios })
      });
      await respuesta.text(); // sin leer la respuesta la petición queda abierta
    } catch {
      // el cambio queda en este dispositivo
    }
  }
}
