import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { QRCodeModule } from 'angularx-qrcode';
import { urlLan } from '../../../../core/utils/origen-qr';

type TipoCuenta = 'corporativa' | 'educativa';

interface Acceso {
  /** Nombre del acceso en la lista. */
  titulo: string;
  /** Persona ficticia con la que se entra. */
  persona: string;
  /** Cómo obtiene su acceso en la aplicación real. */
  comoIngresa: string;
  icono: string;
  rol: 'administrador' | 'responsable' | 'miembro';
  ir: string;
  /** Verificación de ubicación para probar el registro. */
  ubicacion?: 'proximidad' | 'off';
}

const CLAVE_PANTALLA = 'a'.repeat(48);

const ACCESOS: Record<TipoCuenta, Acceso[]> = {
  corporativa: [
    {
      titulo: 'Administrador',
      persona: 'Admin Demo · admin@registrapp.test',
      comoIngresa: 'Registra la empresa y entra con su correo. Maneja sedes, usuarios, QR automático y reportes.',
      icono: 'pi-briefcase',
      rol: 'administrador',
      ir: '/admin/dashboard'
    },
    {
      titulo: 'Pantalla de la entrada',
      persona: 'Tablet o TV · sin cuenta',
      comoIngresa: 'Se abre una vez con el enlace secreto que crea el administrador y muestra el QR a la hora programada.',
      icono: 'pi-desktop',
      rol: 'administrador',
      ir: `/pantalla#k=${CLAVE_PANTALLA}`
    },
    {
      titulo: 'Jefe de área',
      persona: 'Marta Soto · marta@registrapp.test',
      comoIngresa: 'El administrador le crea la cuenta. Inicia la jornada, muestra el QR y puede marcar presente a mano.',
      icono: 'pi-id-card',
      rol: 'responsable',
      ir: '/responsable'
    },
    {
      titulo: 'Empleado',
      persona: 'Camila Fuentes · miembro1@registrapp.test',
      comoIngresa: 'El administrador le crea la cuenta. Ve su asistencia, su horario y el escáner.',
      icono: 'pi-user',
      rol: 'miembro',
      ir: '/miembro'
    },
    {
      titulo: 'Empleado marca asistencia con ubicación',
      persona: 'Camila Fuentes · simula escanear el QR',
      comoIngresa: 'El navegador pide tu ubicación: en una sede registra; lejos, rechaza y muestra el mapa satelital.',
      icono: 'pi-map-marker',
      rol: 'miembro',
      ir: '/asistir#t=DEMO',
      ubicacion: 'proximidad'
    },
    {
      titulo: 'Empleado marca asistencia sin ubicación',
      persona: 'Camila Fuentes · simula escanear el QR',
      comoIngresa: 'Registra directamente, como cuando la empresa no exige ubicación.',
      icono: 'pi-qrcode',
      rol: 'miembro',
      ir: '/asistir#t=DEMO',
      ubicacion: 'off'
    }
  ],
  educativa: [
    {
      titulo: 'Administrador',
      persona: 'Admin Demo · admin@registrapp.test',
      comoIngresa: 'Registra el colegio y entra con su correo. Maneja sedes, cursos, horarios, usuarios y reportes.',
      icono: 'pi-briefcase',
      rol: 'administrador',
      ir: '/admin/dashboard'
    },
    {
      titulo: 'Profesor',
      persona: 'Marta Soto · marta@registrapp.test',
      comoIngresa: 'El administrador le crea la cuenta. Inicia la clase, muestra el QR y puede marcar presente a mano.',
      icono: 'pi-id-card',
      rol: 'responsable',
      ir: '/responsable'
    },
    {
      titulo: 'Alumno',
      persona: 'Camila Fuentes · miembro1@registrapp.test',
      comoIngresa: 'El administrador le crea la cuenta. Ve su asistencia, su horario y el escáner.',
      icono: 'pi-user',
      rol: 'miembro',
      ir: '/miembro'
    },
    {
      titulo: 'Alumno marca asistencia con ubicación',
      persona: 'Camila Fuentes · simula escanear el QR',
      comoIngresa: 'El navegador pide tu ubicación: en la sede registra; lejos, rechaza y muestra el mapa satelital.',
      icono: 'pi-map-marker',
      rol: 'miembro',
      ir: '/asistir#t=DEMO',
      ubicacion: 'proximidad'
    },
    {
      titulo: 'Alumno marca asistencia sin ubicación',
      persona: 'Camila Fuentes · simula escanear el QR',
      comoIngresa: 'Registra directamente, como cuando el colegio no exige ubicación.',
      icono: 'pi-qrcode',
      rol: 'miembro',
      ir: '/asistir#t=DEMO',
      ubicacion: 'off'
    }
  ]
};

const SEDE_PARA_PROBAR: Record<TipoCuenta, string> = {
  corporativa: 'Casa matriz · Las Condes: latitud -33.4172, longitud -70.6014',
  educativa: 'Duoc UC · Sede Alameda: latitud -33.4489, longitud -70.6700'
};

function tipoGuardado(): TipoCuenta {
  try {
    return localStorage.getItem('devTipo') === 'educativa' ? 'educativa' : 'corporativa';
  } catch {
    return 'corporativa';
  }
}

/**
 * Solo en la versión de demostración (Docker): reemplaza el formulario de inicio de sesión por una lista
 * de accesos, sin correo ni contraseña. Se elige Empresa (por defecto) o Colegio y la persona con la que entrar.
 */
@Component({
  selector: 'app-acceso-demo',
  standalone: true,
  imports: [QRCodeModule],
  templateUrl: './acceso-demo.component.html',
  styleUrl: './acceso-demo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AccesoDemoComponent {
  readonly tipos: { valor: TipoCuenta; etiqueta: string }[] = [
    { valor: 'corporativa', etiqueta: 'Empresa' },
    { valor: 'educativa', etiqueta: 'Colegio' }
  ];
  readonly tipo = signal<TipoCuenta>(tipoGuardado());
  readonly accesos = computed(() => ACCESOS[this.tipo()]);
  readonly sedeParaProbar = computed(() => SEDE_PARA_PROBAR[this.tipo()]);
  /** Dirección para los celulares de la misma red (solo si se levantó con la IP de la red local). */
  readonly lan = urlLan;
  readonly reiniciando = signal(false);

  /** Vuelve a los datos de ejemplo en todos los dispositivos. */
  async reiniciar(): Promise<void> {
    this.reiniciando.set(true);
    try {
      await (await fetch('/demo-api/reiniciar', { method: 'POST' })).text();
    } catch {
      // sin servidor: basta con recargar
    }
    this.guardar('devUsuario', null);
    location.reload();
  }

  elegirTipo(tipo: TipoCuenta): void {
    this.tipo.set(tipo);
    this.guardar('devTipo', tipo);
  }

  /** Entra con la persona ficticia: se recarga la app para que arranque con ese rol. */
  entrar(acceso: Acceso): void {
    this.guardar('devTipo', this.tipo());
    this.guardar('devRolFalso', acceso.rol);
    this.guardar('devUsuario', null);
    this.guardar('devGeoModo', acceso.ubicacion ?? null);
    location.assign(acceso.ir);
  }

  private guardar(clave: string, valor: string | null): void {
    try {
      if (valor === null) localStorage.removeItem(clave);
      else localStorage.setItem(clave, valor);
    } catch {
      // sin almacenamiento el navegador no permite cambiar de acceso
    }
  }
}
