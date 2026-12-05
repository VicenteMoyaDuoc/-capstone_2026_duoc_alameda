import { ChangeDetectionStrategy, Component, inject, input, output, signal, type OnInit } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import type { Usuario } from '../../../core/models/models';

/**
 * Solo demostración: en un celular no hay inicio de sesión, así que antes de registrar la asistencia se
 * elige quién es la persona (de la lista del curso o departamento del QR escaneado).
 */
@Component({
  selector: 'app-selector-persona-demo',
  standalone: true,
  template: `
    <section class="selector">
      <h1>¿Quién eres?</h1>
      <p>Demostración: elige tu nombre para registrar la asistencia.</p>
      @if (cargando()) {
        <p>Cargando…</p>
      } @else {
        <ul>
          @for (p of personas(); track p.id) {
            <li>
              <button type="button" (click)="elegida.emit(p)">{{ p.nombre_completo }}</button>
            </li>
          } @empty {
            <li class="vacio">Este código ya no está disponible. Escanea el que está en pantalla ahora.</li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    .selector {
      max-width: 420px;
      margin: 0 auto;
      padding: 24px 16px 40px;
    }
    h1 {
      margin: 0 0 4px;
    }
    p {
      margin: 0 0 14px;
      color: var(--rp-text-muted);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--rp-border);
      background: var(--rp-surface);
    }
    li + li {
      border-top: 1px solid var(--rp-border);
    }
    button {
      width: 100%;
      font: inherit;
      font-weight: 600;
      text-align: left;
      padding: 14px 16px;
      background: none;
      border: 0;
      cursor: pointer;
    }
    .vacio {
      padding: 14px 16px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SelectorPersonaDemoComponent implements OnInit {
  private readonly supabase = inject(SupabaseService).client;

  readonly token = input.required<string>();
  readonly elegida = output<Usuario>();

  readonly cargando = signal(true);
  readonly personas = signal<Usuario[]>([]);

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    const { data: token } = await this.supabase.from('tokens_demo').select('*').eq('id', this.token()).maybeSingle();
    if (token) {
      let consulta = this.supabase.from('usuarios').select('*').eq('rol', 'miembro').eq('activo', true);
      if (!token['horario']) {
        const { data: sesion } = await this.supabase.from('sesiones_asistencia').select('*').eq('id', token['sesion_id']).maybeSingle();
        if (sesion) consulta = consulta.eq('grupo_id', sesion['grupo_id']);
      }
      const { data } = await consulta.order('nombre_completo');
      this.personas.set((data as Usuario[]) ?? []);
    }
    this.cargando.set(false);
  }
}
