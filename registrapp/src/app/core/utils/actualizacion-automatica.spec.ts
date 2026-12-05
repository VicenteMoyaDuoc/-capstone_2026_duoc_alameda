import { TestBed } from '@angular/core/testing';
import { actualizacionAutomatica, textoHace, type ActualizacionAutomatica } from './actualizacion-automatica';

describe('actualizacionAutomatica', () => {
  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2026-12-04T12:00:00Z'));
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
  });

  afterEach(() => {
    TestBed.resetTestingModule(); // destruye el contexto: limpia el intervalo y los escuchadores
    jasmine.clock().uninstall();
  });

  const crear = (recargar: () => Promise<unknown>, cada = 30_000): ActualizacionAutomatica =>
    TestBed.runInInjectionContext(() => actualizacionAutomatica(recargar, cada));

  const vaciarPromesas = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it('vuelve a consultar cada intervalo y anota cuándo', async () => {
    const recargar = jasmine.createSpy('recargar').and.resolveTo();
    const auto = crear(recargar);
    const inicio = auto.ultima();

    jasmine.clock().tick(29_000);
    expect(recargar).not.toHaveBeenCalled();
    jasmine.clock().tick(1_000);
    await vaciarPromesas();

    expect(recargar).toHaveBeenCalledTimes(1);
    expect(auto.ultima()).toBe(inicio + 30_000);
    expect(auto.fallo()).toBeFalse();
  });

  it('no lanza dos consultas a la vez', async () => {
    let terminar: () => void = () => undefined;
    const recargar = jasmine.createSpy('recargar').and.callFake(() => new Promise<void>((r) => (terminar = r)));
    const auto = crear(recargar);

    void auto.ahora();
    void auto.ahora();
    jasmine.clock().tick(30_000);

    expect(recargar).toHaveBeenCalledTimes(1);
    expect(auto.actualizando()).toBeTrue();
    terminar();
    await vaciarPromesas();
    expect(auto.actualizando()).toBeFalse();
  });

  it('si falla lo marca, conserva la hora de los datos y se recupera en el siguiente intento', async () => {
    const recargar = jasmine.createSpy('recargar').and.returnValues(Promise.reject(new Error('sin red')), Promise.resolve());
    const auto = crear(recargar);
    const inicio = auto.ultima();

    await auto.ahora();
    expect(auto.fallo()).toBeTrue();
    expect(auto.ultima()).toBe(inicio);

    await auto.ahora();
    expect(auto.fallo()).toBeFalse();
  });

  it('deja de consultar cuando se destruye la pantalla', () => {
    const recargar = jasmine.createSpy('recargar').and.resolveTo();
    crear(recargar);
    TestBed.resetTestingModule();

    jasmine.clock().tick(120_000);
    expect(recargar).not.toHaveBeenCalled();
  });

  it('textoHace describe el tiempo transcurrido', () => {
    expect(textoHace(0, 4_000)).toBe('hace un momento');
    expect(textoHace(0, 47_000)).toBe('hace 40 s');
    expect(textoHace(0, 200_000)).toBe('hace 3 min');
  });
});
