import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InstitucionesComponent } from './instituciones.component';

describe('InstitucionesComponent', () => {
  let component: InstitucionesComponent;
  let fixture: ComponentFixture<InstitucionesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InstitucionesComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(InstitucionesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('solo marca cambios cuando lo que hay en pantalla difiere de lo guardado', () => {
    component['marcarComoGuardado']();
    expect(component.hayCambios()).toBeFalse();

    component.form.controls.nombre.setValue('Otro nombre');
    expect(component.hayCambios()).toBeTrue();

    // volver al valor original apaga el aviso
    component.form.controls.nombre.setValue(component['valoresGuardados']!.nombre);
    expect(component.hayCambios()).toBeFalse();

    component.elegirPaleta('violeta');
    expect(component.hayCambios()).toBeTrue();

    component.descartar();
    expect(component.hayCambios()).toBeFalse();
  });
});
