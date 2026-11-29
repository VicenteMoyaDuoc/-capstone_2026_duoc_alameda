import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { PALETAS, PALETA_POR_DEFECTO, PaletaService, esPaletaValida } from './paleta.service';
import { crearAuthFake, usuarioDePrueba, type AuthFake } from '../testing/auth-fake';

function crearSupabaseFake(respuesta: Record<string, unknown> | null) {
  return {
    client: {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: () => Promise.resolve({ data: respuesta })
          })
        })
      })
    }
  };
}

function configurar(respuesta: Record<string, unknown> | null): { servicio: PaletaService; auth: AuthFake } {
  const auth = crearAuthFake();
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: SupabaseService, useValue: crearSupabaseFake(respuesta) }
    ]
  });
  return { servicio: TestBed.inject(PaletaService), auth };
}

describe('PaletaService', () => {
  beforeEach(() => {
    localStorage.removeItem('rp-paleta');
    document.documentElement.removeAttribute('data-paleta');
  });

  it('tiene paletas con identificadores únicos, incluida la paleta por defecto', () => {
    const ids = PALETAS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(PALETA_POR_DEFECTO);
    expect(esPaletaValida('oceano')).toBeTrue();
    expect(esPaletaValida('rojo-fosforescente')).toBeFalse();
  });

  it('usa la paleta por defecto antes de conocer la institución', () => {
    const { servicio } = configurar(null);
    TestBed.flushEffects();
    expect(servicio.activa()).toBe(PALETA_POR_DEFECTO);
    expect(document.documentElement.getAttribute('data-paleta')).toBe(PALETA_POR_DEFECTO);
  });

  it('carga la paleta de la institución del usuario y la aplica al documento', fakeAsync(() => {
    const { servicio, auth } = configurar({ paleta: 'violeta' });
    auth.currentUser.set(usuarioDePrueba());
    TestBed.flushEffects();
    tick();
    TestBed.flushEffects();
    expect(servicio.guardada()).toBe('violeta');
    expect(document.documentElement.getAttribute('data-paleta')).toBe('violeta');
    expect(localStorage.getItem('rp-paleta')).toBe('violeta');
  }));

  it('ignora una paleta desconocida de la base de datos', fakeAsync(() => {
    const { servicio, auth } = configurar({ paleta: 'inexistente' });
    auth.currentUser.set(usuarioDePrueba());
    TestBed.flushEffects();
    tick();
    expect(servicio.guardada()).toBe(PALETA_POR_DEFECTO);
  }));

  it('la vista previa no se guarda y se puede descartar', () => {
    const { servicio } = configurar(null);
    servicio.previsualizar('grafito');
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-paleta')).toBe('grafito');
    expect(servicio.guardada()).toBe(PALETA_POR_DEFECTO);

    servicio.restaurar();
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-paleta')).toBe(PALETA_POR_DEFECTO);
  });

  it('confirmar deja la paleta como guardada y activa', () => {
    const { servicio } = configurar(null);
    servicio.confirmar('bosque');
    TestBed.flushEffects();
    expect(servicio.guardada()).toBe('bosque');
    expect(servicio.activa()).toBe('bosque');
  });

  it('refrescar toma la paleta nueva que dejó el administrador mientras la sesión seguía abierta', fakeAsync(() => {
    let paletaEnBase = 'oceano';
    const auth = crearAuthFake();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: SupabaseService, useValue: { client: { from: () => ({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { paleta: paletaEnBase } }) }) }) }) } } }
      ]
    });
    const servicio = TestBed.inject(PaletaService);
    auth.currentUser.set(usuarioDePrueba());
    TestBed.flushEffects();
    tick();
    expect(servicio.activa()).toBe('oceano');

    paletaEnBase = 'bosque';
    servicio.refrescar();
    tick();
    expect(servicio.guardada()).toBe('bosque');
    expect(servicio.activa()).toBe('bosque');
  }));

  it('refrescar no pisa la vista previa que el administrador está probando', fakeAsync(() => {
    const { servicio, auth } = configurar({ paleta: 'oceano' });
    auth.currentUser.set(usuarioDePrueba());
    TestBed.flushEffects();
    tick();

    servicio.previsualizar('violeta');
    servicio.refrescar();
    tick();
    expect(servicio.guardada()).toBe('oceano');
    expect(servicio.activa()).toBe('violeta');
  }));
});
