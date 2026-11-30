import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import type { AsistenciaError, DatosGeo, ResultadoRegistro } from '../../../core/services/asistencia.service';
import type { ModoGeo, UbicacionLeida } from '../../../core/services/ubicacion.service';
import { MapaUbicacionComponent, type Punto, type ZonaMapa } from '../../mapa-ubicacion/mapa-ubicacion.component';

/** Mapa que se le muestra a quien registra: la zona permitida con su radio y dónde está él. */
export interface MapaVista {
  modo: ModoGeo;
  /** Nombre de la zona: la sede usada o, en modo exacta, «Lugar del registro». */
  nombre: string;
  /** La zona lista para el mapa (se arma una sola vez para no redibujar en cada ciclo). */
  zonas: ZonaMapa[];
  radioM: number;
  alumno: Punto | null;
  distanciaM: number | null;
}

export type ResultadoAsistenciaVista =
  | { tipo: 'cargando' }
  | { tipo: 'exito'; estado: 'puntual' | 'tardanza'; horaTexto: string; grupoNombre?: string; asignaturaNombre?: string; mapa?: MapaVista }
  | { tipo: 'error'; mensaje: string; mapa?: MapaVista };

/** Hay mapa siempre que el servidor envíe la zona permitida (proximidad o exacta). */
export function mapaDeGeo(geo: DatosGeo | null | undefined, ubicacion: UbicacionLeida | undefined): MapaVista | undefined {
  if (!geo?.zona) return undefined;
  const nombre = geo.zona.nombre || (geo.modo === 'exacta' ? 'Lugar del registro' : 'Sede');
  return {
    modo: geo.modo,
    nombre,
    zonas: [{ lat: geo.zona.lat, lng: geo.zona.lng, radio: geo.zona.radio_m, etiqueta: nombre }],
    radioM: geo.zona.radio_m,
    alumno: ubicacion ? { lat: ubicacion.lat, lng: ubicacion.lng } : null,
    distanciaM: geo.distancia_m
  };
}

export const mapaDeRegistro = (r: ResultadoRegistro): MapaVista | undefined => mapaDeGeo(r.geo, r.ubicacionAlumno);

export const mapaDeError = (e: AsistenciaError): MapaVista | undefined =>
  mapaDeGeo((e.data as DatosGeo | undefined) ?? null, e.ubicacion);

@Component({
  selector: 'app-resultado-asistencia',
  standalone: true,
  imports: [ButtonModule, RouterLink, MapaUbicacionComponent],
  templateUrl: './resultado-asistencia.component.html',
  styleUrl: './resultado-asistencia.component.scss'
})
export class ResultadoAsistenciaComponent {
  readonly resultado = input.required<ResultadoAsistenciaVista>();
  readonly mostrarEscanearOtro = input(false);

  readonly escanearOtro = output<void>();

  estaDentro(m: MapaVista): boolean {
    return Math.round(m.distanciaM ?? 0) <= m.radioM;
  }

  textoDistancia(m: MapaVista): string {
    const d = Math.round(m.distanciaM ?? 0);
    const lugar = m.modo === 'exacta' ? 'del lugar donde se inició el registro' : `de ${m.nombre}`;
    return this.estaDentro(m)
      ? `Estás a ${d} m ${lugar} (permitido: ${m.radioM} m).`
      : `Estás a ${d} m ${lugar}; el máximo permitido es ${m.radioM} m.`;
  }

}
