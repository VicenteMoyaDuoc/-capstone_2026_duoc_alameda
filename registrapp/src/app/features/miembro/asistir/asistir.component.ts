import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { AsistenciaService, AsistenciaError } from '../../../core/services/asistencia.service';
import { esperarAuthListo } from '../../../core/guards/esperar-auth';
import { guardarTokenPendiente, tomarTokenPendiente } from '../../../core/utils/asistir-pendiente';
import { formatearHora } from '../../../core/utils/reloj-servidor';
import { extraerTokenDeHash } from '../../../core/utils/token-qr';
import { ResultadoAsistenciaComponent, mapaDeError, mapaDeRegistro, type ResultadoAsistenciaVista } from '../../../shared/components/resultado-asistencia/resultado-asistencia.component';
import { environment } from '../../../../environments/environment';
import { personaElegida } from '../../../core/dev/dev-datos';
import { tipoDeToken } from '../../../core/dev/asistencia-demo';
import type { Usuario } from '../../../core/models/models';
import { SelectorPersonaDemoComponent } from './selector-persona-demo.component';

/** Fase 3.4 — Vía A: el celular abre esta ruta al leer el QR con la cámara nativa. */
@Component({
  selector: 'app-asistir',
  standalone: true,
  imports: [ResultadoAsistenciaComponent, SelectorPersonaDemoComponent],
  templateUrl: './asistir.component.html',
  styleUrl: './asistir.component.scss'
})
export class AsistirComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly asistenciaService = inject(AsistenciaService);

  readonly resultado = signal<ResultadoAsistenciaVista>({ tipo: 'cargando' });
  /** Demostración: token a la espera de que se elija quién es la persona. */
  readonly eligiendo = signal<string | null>(null);
  /** Demostración: con quién se está registrando un QR escaneado. */
  readonly como = signal<string | null>(null);
  private tokenDemo: string | null = null;

  constructor() {
    this.iniciar();

    // Si se abre otro QR en la misma pestaña solo cambia el fragmento (#t=…) y la página no se recarga.
    const alCambiarFragmento = () => {
      if (!extraerTokenDeHash(window.location.hash)) return;
      this.resultado.set({ tipo: 'cargando' });
      this.eligiendo.set(null);
      this.como.set(null);
      void this.iniciar();
    };
    window.addEventListener('hashchange', alCambiarFragmento);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('hashchange', alCambiarFragmento));
  }

  private async iniciar(): Promise<void> {
    const tokenDesdeHash = this.extraerYLimpiarHash();
    if (tokenDesdeHash) {
      guardarTokenPendiente(tokenDesdeHash);
    }

    await esperarAuthListo(this.auth);

    if (!this.auth.currentUser()) {
      if (!tokenDesdeHash) {
        this.resultado.set({ tipo: 'error', mensaje: 'No se encontró un código QR para procesar.' });
        return;
      }
      await this.router.navigateByUrl('/login');
      return;
    }

    const token = tomarTokenPendiente();
    if (!token) {
      this.resultado.set({ tipo: 'error', mensaje: 'No se encontró un código QR para procesar.' });
      return;
    }

    if (environment.demo && this.prepararDemo(token)) return;
    await this.registrar(token);
  }

  /** Demostración, QR escaneado: carga los datos del mismo tipo de cuenta y pregunta quién es. true = esperar. */
  private prepararDemo(token: string): boolean {
    const tipo = tipoDeToken(token);
    if (!tipo) return false; // acceso directo desde la lista
    this.tokenDemo = token;
    if ((localStorage.getItem('devTipo') ?? 'corporativa') !== tipo) {
      localStorage.setItem('devTipo', tipo);
      localStorage.removeItem('devUsuario');
      guardarTokenPendiente(token);
      location.assign('/asistir');
      return true;
    }
    const persona = personaElegida();
    if (persona?.rol === 'miembro' && localStorage.getItem('devRolFalso') === 'miembro') {
      this.como.set(persona.nombre_completo);
      return false;
    }
    this.eligiendo.set(token);
    return true;
  }

  async elegirPersona(persona: Usuario): Promise<void> {
    localStorage.setItem('devRolFalso', 'miembro');
    localStorage.setItem('devUsuario', JSON.stringify(persona));
    localStorage.removeItem('devGeoModo');
    this.auth.currentUser.set(persona);
    this.como.set(persona.nombre_completo);
    const token = this.eligiendo()!;
    this.eligiendo.set(null);
    await this.registrar(token);
  }

  cambiarPersona(): void {
    localStorage.removeItem('devUsuario');
    this.como.set(null);
    this.resultado.set({ tipo: 'cargando' });
    this.eligiendo.set(this.tokenDemo);
  }

  private async registrar(token: string): Promise<void> {
    try {
      const registro = await this.asistenciaService.registrarAsistencia(token);
      this.resultado.set({
        tipo: 'exito',
        estado: registro.estado,
        horaTexto: formatearHora(registro.registrado_en),
        grupoNombre: registro.grupo?.nombre,
        asignaturaNombre: registro.asignatura?.nombre,
        mapa: mapaDeRegistro(registro)
      });
    } catch (error) {
      const mensaje = error instanceof AsistenciaError ? error.message : 'Ocurrió un error. Intenta nuevamente.';
      this.resultado.set({ tipo: 'error', mensaje, mapa: error instanceof AsistenciaError ? mapaDeError(error) : undefined });
    }
  }

  /** Lee el token del fragmento (#t=...) y lo borra de la URL (nunca debe quedar en el historial). */
  private extraerYLimpiarHash(): string | null {
    const hash = window.location.hash;
    const token = extraerTokenDeHash(hash);

    if (hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    return token;
  }
}
