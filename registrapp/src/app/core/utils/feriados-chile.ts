/**
 * Feriados legales de Chile, para cargarlos de una vez en el calendario de la institución en vez de
 * escribirlos a mano. Solo están los años que se pudieron verificar contra el calendario oficial: los
 * demás (o los días sin clases propios de cada colegio) se agregan a mano en el calendario académico.
 */
export interface FeriadoChile {
  fecha: string;
  nombre: string;
}

export const FERIADOS_CHILE: Record<number, FeriadoChile[]> = {
  2026: [
    { fecha: '2026-01-01', nombre: 'Año Nuevo' },
    { fecha: '2026-04-03', nombre: 'Viernes Santo' },
    { fecha: '2026-04-04', nombre: 'Sábado Santo' },
    { fecha: '2026-05-01', nombre: 'Día del Trabajo' },
    { fecha: '2026-05-21', nombre: 'Día de las Glorias Navales' },
    { fecha: '2026-06-21', nombre: 'Día de los Pueblos Indígenas' },
    { fecha: '2026-06-29', nombre: 'San Pedro y San Pablo' },
    { fecha: '2026-07-16', nombre: 'Virgen del Carmen' },
    { fecha: '2026-08-15', nombre: 'Asunción de la Virgen' },
    { fecha: '2026-09-18', nombre: 'Independencia Nacional' },
    { fecha: '2026-09-19', nombre: 'Día de las Glorias del Ejército' },
    { fecha: '2026-10-12', nombre: 'Encuentro de Dos Mundos' },
    { fecha: '2026-10-31', nombre: 'Día de las Iglesias Evangélicas' },
    { fecha: '2026-11-01', nombre: 'Todos los Santos' },
    { fecha: '2026-12-08', nombre: 'Inmaculada Concepción' },
    { fecha: '2026-12-25', nombre: 'Navidad' }
  ]
};

export function aniosConFeriados(): number[] {
  return Object.keys(FERIADOS_CHILE).map(Number).sort();
}
