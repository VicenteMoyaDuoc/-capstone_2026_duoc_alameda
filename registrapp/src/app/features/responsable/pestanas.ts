import type { PestanaMovil } from '../../shared/components/marco-movil/marco-movil.component';

/** Pestañas del profesor (o jefe de área): sus clases, su horario y sus solicitudes al administrador. */
export function pestanasResponsable(): PestanaMovil[] {
  return [
    { ruta: '/responsable', icono: 'pi-qrcode', texto: 'Clases', exacta: true },
    { ruta: '/responsable/horario', icono: 'pi-clock', texto: 'Horario' },
    { ruta: '/responsable/asistencia', icono: 'pi-chart-bar', texto: 'Asistencia' },
    { ruta: '/responsable/solicitudes', icono: 'pi-send', texto: 'Solicitudes' }
  ];
}
