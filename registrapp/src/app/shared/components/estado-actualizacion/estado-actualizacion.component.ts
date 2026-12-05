import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { textoHace, type ActualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';

/** Línea «Actualizado hace… · Actualizar» de las pantallas que se refrescan solas. */
@Component({
  selector: 'app-estado-actualizacion',
  standalone: true,
  template: `
    <span class="estado" role="status" aria-live="off">
      <i class="pi" [class.pi-sync]="!auto().fallo()" [class.pi-exclamation-triangle]="auto().fallo()" [class.girando]="auto().actualizando()" aria-hidden="true"></i>
      @if (auto().fallo()) {
        <span class="aviso">No se pudo actualizar; se muestran los datos de {{ hace() }}.</span>
      } @else {
        <span>Se actualiza solo · {{ auto().actualizando() ? 'actualizando…' : 'actualizado ' + hace() }}</span>
      }
      @if (conBoton()) {
        <button type="button" (click)="auto().ahora()" [disabled]="auto().actualizando()">Actualizar</button>
      }
    </span>
  `,
  styles: `
    :host {
      display: block;
    }
    .estado {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;
      color: var(--rp-text-muted, #666);
    }
    .aviso {
      color: #9a3412;
      font-weight: 600;
    }
    i {
      font-size: 12px;
    }
    .girando {
      animation: girar 0.9s linear infinite;
    }
    @keyframes girar {
      to {
        transform: rotate(360deg);
      }
    }
    button {
      font: inherit;
      font-weight: 700;
      background: none;
      border: 0;
      padding: 2px 4px;
      color: var(--rp-text, #222);
      text-decoration: underline;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EstadoActualizacionComponent {
  readonly auto = input.required<ActualizacionAutomatica>();
  readonly conBoton = input(true);

  private readonly reloj = signal(Date.now());
  readonly hace = computed(() => textoHace(this.auto().ultima(), Math.max(this.reloj(), this.auto().ultima())));

  constructor() {
    const intervalo = setInterval(() => this.reloj.set(Date.now()), 5_000);
    inject(DestroyRef).onDestroy(() => clearInterval(intervalo));
  }
}
