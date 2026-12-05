# registrApp con Docker — guía paso a paso

Esta carpeta permite que **cualquier persona levante registrApp y la recorra en su navegador**, sin instalar Node, sin crear cuentas y sin configurar una base de datos.

registrApp es un sistema de **registro de asistencia con código QR** para colegios y empresas, con verificación de ubicación en el mapa.

> **Es una demostración:** usa datos ficticios y un servidor simulado. No toca ninguna base de datos real.
>
> **¿Vas a mostrarla con celulares escaneando el QR?** Ve directo a [Día de la demostración](#día-de-la-demostración-celulares-en-la-red-local).

---

## ⚠️ El código QR: por qué en `localhost` no funciona y por qué se usará una red LAN

**Si levantas la demostración solo con `docker compose up`, el QR no se puede escanear desde un celular.**

- La app queda en `http://localhost:8080`, y **`localhost` significa «este mismo equipo»**. Si un celular escanea un QR con esa dirección, se busca a sí mismo y no encuentra nada.
- Además, el celular solo permite usar la **cámara y la ubicación** en direcciones seguras (**HTTPS**).

**Por eso, el día de la demostración se utilizará una red local (LAN):** el computador y los celulares se conectan a la misma red y la app se levanta con `levantar-lan.ps1`.

| | Solo en el computador | Red local (LAN), para la demostración |
|---|---|---|
| Comando | `docker compose up --build` | `powershell -File .\levantar-lan.ps1` |
| Dirección en el computador | `http://localhost:8080` | `http://localhost:8080` |
| Dirección en los celulares | No pueden entrar | `https://IP-DEL-COMPUTADOR:8443` |
| Contenido del QR | `localhost` | La IP del computador en la LAN |
| ¿Se puede escanear con el celular? | **No** | **Sí** |
| ¿La asistencia del celular aparece en el computador? | No | Sí, en unos segundos |

Sin celulares igual se puede probar el registro, con los accesos **«marca asistencia»** de la pantalla de inicio.

El paso a paso está en [Día de la demostración](#día-de-la-demostración-celulares-en-la-red-local).

> Estado de las pruebas: el modo LAN se probó con celulares **simulados** en el navegador. Falta probarlo con un teléfono físico en la red que se usará.

---

## 1. Qué necesitas

| Requisito | Detalle |
|---|---|
| **Docker Desktop** | Descárgalo en https://www.docker.com/products/docker-desktop/ e instálalo. Debe estar **abierto** antes de empezar. |
| **Internet** | Para descargar las dependencias la primera vez y para ver los mapas. |
| **Navegador** | Chrome o Edge recomendados. |
| **Puerto 8080 libre** | Si está ocupado, ver [Problemas frecuentes](#8-problemas-frecuentes). |
| **Espacio en disco** | Unos 2 GB durante la construcción; la imagen final pesa cerca de 90 MB. |

No necesitas Node, Angular ni Supabase.

---

## 2. Levantarlo paso a paso

### Paso 1 · Abre Docker Desktop
Espera a que abajo a la izquierda diga **Engine running**.

### Paso 2 · Descarga el proyecto
Con Git:
```bash
git clone https://github.com/VicenteMoyaDuoc/-capstone_2026_duoc_alameda.git capstone
```
Sin Git: en la página del repositorio, botón verde **Code → Download ZIP**, y descomprime el archivo.

### Paso 3 · Entra a la carpeta `docker`
```bash
cd capstone/registrapp/docker
```
(Si descargaste el ZIP, abre una terminal dentro de la carpeta `registrapp/docker`.)

### Paso 4 · Levanta la aplicación
```bash
docker compose up --build
```
La **primera vez tarda entre 3 y 8 minutos**: descarga Node y nginx, instala las dependencias y compila la app. Las siguientes veces tarda segundos.

Está lista cuando la terminal muestra que el contenedor `registrapp` arrancó y deja de imprimir pasos.

### Paso 5 · Ábrela
En el navegador: **http://localhost:8080**

Aparece la **pantalla de inicio de registrApp**. En lugar de correo y contraseña hay una **lista de accesos**: arriba eliges **Empresa** (viene seleccionada) o **Colegio**, y debajo con quién entrar.

### Paso 6 · Detenerla
En la terminal presiona `Ctrl + C`. Para borrar además el contenedor:
```bash
docker compose down
```

---

## 3. Qué hace cada comando

Todos se ejecutan **desde la carpeta `registrapp/docker`**.

| Comando | Qué hace |
|---|---|
| `docker compose up --build` | Construye la imagen (si hace falta) y levanta la app. Muestra los mensajes en la terminal. |
| `docker compose up -d` | La levanta en segundo plano; la terminal queda libre. |
| `docker compose ps` | Muestra si está corriendo y en qué puerto. `healthy` significa que responde bien. |
| `docker compose logs -f` | Muestra en vivo los mensajes del servidor web. |
| `docker compose stop` | La detiene sin borrarla. |
| `docker compose start` | La vuelve a iniciar. |
| `docker compose down` | La detiene y borra el contenedor y su red. |
| `docker compose build --no-cache` | Reconstruye todo desde cero (úsalo si algo quedó raro). |
| `docker image rm registrapp-demo` | Borra la imagen para liberar espacio. |

---

## 4. Qué hace cada archivo de esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `docker-compose.yml` | La receta para levantar todo con un comando: qué construir, nombre y puerto (`8080:80`). |
| `Dockerfile` | Cómo se construye la imagen, en dos etapas (ver abajo). |
| `Dockerfile.dockerignore` | Lo que **no** se copia a la imagen (`node_modules`, videos, archivos `.env`, etc.). |
| `nginx.conf` | Configuración del servidor web: sirve la app por HTTP (8080) y HTTPS (8443). |
| `servidor-demo.mjs` | Pequeño servidor que comparte los datos ficticios entre el computador y los celulares. |
| `certificado.sh` | Crea el certificado HTTPS al arrancar (los celulares lo necesitan para cámara y ubicación). |
| `levantar-lan.ps1` | Levanta todo para usarlo con celulares en la red local (detecta la IP del computador). |
| `README.md` | Esta guía. |

### Cómo funciona por dentro
1. **Etapa «compilar»** (`node:22-alpine`): instala las dependencias y compila la app con la configuración `demo`.
2. **Contenedor `registrapp`** (`nginx`): sirve la app compilada. La imagen **no incluye el código fuente ni claves**.
3. **Contenedor `sincroniza`** (`node`): guarda en memoria los cambios y los reparte, para que lo que hace un dispositivo lo vean los demás (la app consulta cada pocos segundos por AJAX).
4. En la configuración `demo` la app usa un **servidor simulado** (`src/app/core/dev/`) en lugar de Supabase.

---

## 5. Dónde ingresar y qué puedes hacer

Todo parte en **http://localhost:8080** (pantalla de inicio). Para cambiar de persona usa la cinta amarilla de abajo a la derecha, **«cambiar de acceso»**, o el botón de cerrar sesión.

### Lista de accesos
| Cuenta | Acceso | Persona ficticia | Cómo obtiene su acceso en la app real |
|---|---|---|---|
| Empresa | Administrador | Admin Demo | Registra la empresa. |
| Empresa | Pantalla de la entrada | (tablet o TV) | Con el enlace secreto que crea el administrador. |
| Empresa | Jefe de área | Marta Soto | El administrador le crea la cuenta. |
| Empresa | Empleado | Camila Fuentes | El administrador le crea la cuenta. |
| Colegio | Administrador | Admin Demo | Registra el colegio. |
| Colegio | Profesor | Marta Soto | El administrador le crea la cuenta. |
| Colegio | Alumno | Camila Fuentes | El administrador le crea la cuenta. |

En los dos tipos de cuenta hay además dos accesos para **marcar asistencia** (con y sin verificación de ubicación).

### Colegio · Administrador
| Pantalla | Dirección | Qué hace |
|---|---|---|
| Dashboard | `/admin/dashboard` | Resumen: asistencia de 30 días, cursos, alumnos, profesores, clases de hoy y gráficos. |
| Institución | `/admin/institucion` | Nombre, reglas de asistencia (tolerancia, duración, vigencia del QR), paleta de colores, modo de verificación de ubicación y **sedes** en el mapa (agregar, buscar dirección, editar, desactivar). |
| Cursos | `/admin/grupos` | Crear y editar cursos y sus asignaturas, con su profesor. |
| Horarios | `/admin/horarios` | Bloques de clase por curso o por profesor, vista mensual y semanal, y **carga masiva** desde Excel o CSV. |
| Calendario académico | `/admin/calendario` | Semestres, días sin clases, feriados de Chile y asistencia mínima para aprobar. |
| Planificación | `/admin/planificacion` | Revisar la planificación de las clases por asignatura. |
| Usuarios | `/admin/usuarios` | Crear profesores y alumnos, uno a uno o por carga masiva. La app entrega una contraseña temporal. |
| Solicitudes | `/admin/solicitudes` | Aprobar o rechazar asignaturas pedidas por profesores y responder mensajes. |
| Asistencia en vivo | `/admin/asistencia` | Ver cualquier clase de cualquier curso y **marcar presente a mano**. |
| Reportes | `/admin/reportes` | Resumen, por asignatura, por alumno, mínimo de asistencia y detalle; exporta a Excel y PDF. |

### Colegio · Profesor
| Pantalla | Dirección | Qué hace |
|---|---|---|
| Clases | `/responsable` | Elegir curso o asignatura, **Iniciar clase** y mostrar el QR. En la lista, **Marcar presente** registra a mano con un motivo. |
| Horario | `/responsable/horario` | Su calendario, reposiciones y planificación de clases. |
| Asistencia | `/responsable/asistencia` | Asistencia de sus cursos y alumnos que requieren atención o están bajo el mínimo. |
| Solicitudes | `/responsable/solicitudes` | Pedir una asignatura o escribir al administrador. |

### Colegio · Alumno
| Pantalla | Dirección | Qué hace |
|---|---|---|
| Inicio | `/miembro` | Su porcentaje de asistencia y últimos registros. |
| Escanear | `/miembro/escanear` | Abre la cámara para leer el QR de la clase. |
| Horario | `/miembro/horario` | Su calendario de clases. |
| Asistencia | `/miembro/historial` | Asistencia por asignatura, faltas y registros. |

### Empresa
| Acceso | Dirección | Qué hace |
|---|---|---|
| Administrador | `/admin/dashboard` | Dashboard, Institución (sus sedes), Departamentos, Horarios, **QR automático** (horarios y pantallas) y Reportes. |
| Pantalla de la entrada | `/pantalla` | El QR grande que aparece solo a la hora programada, para una tablet o TV. |
| Jefe de área | `/responsable` | Iniciar la jornada de su departamento, mostrar el QR y marcar presente a mano. |
| Empleado | `/miembro` | Su asistencia, su horario y el escáner. |

### Marcar asistencia (simula escanear el QR)
| Acceso | Qué pasa |
|---|---|
| **Con** ubicación | El navegador pide tu ubicación. En una sede: «¡Llegaste a tiempo!» y «Estás dentro del rango». Lejos: se rechaza y el mapa satelital muestra dónde estás y la distancia. |
| **Sin** ubicación | Registra directamente. |

#### Simular que estás en la sede
1. En Chrome presiona `Ctrl + Shift + I`.
2. Menú **⋮** del panel → **Más herramientas → Sensores**.
3. En **Ubicación** elige **Otra…**:
   - Empresa (Casa matriz, Las Condes): latitud `-33.4172`, longitud `-70.6014`.
   - Colegio (Duoc UC, sede Alameda): latitud `-33.4489`, longitud `-70.6700`.
4. Vuelve a la lista de accesos y entra otra vez. Para simular que estás lejos usa `-33.5300` y `-70.7500`.

---

## Día de la demostración: celulares en la red local

Con esto el computador muestra el QR, **los celulares lo escanean** y la asistencia aparece sola en la pantalla del profesor.

### Antes (en tu casa, una vez)
1. Levántalo con celulares (paso A) y haz una prueba completa con tu propio teléfono.
2. Si el celular no abre la página, abre el puerto en el firewall de Windows. En **PowerShell como administrador**:
   ```powershell
   New-NetFirewallRule -DisplayName "registrApp demo" -Direction Inbound -Protocol TCP -LocalPort 8080,8443 -Action Allow -Profile Private
   ```
   La red debe estar marcada como **Privada** en Windows. Cuando termine la demostración, quítala:
   ```powershell
   Remove-NetFirewallRule -DisplayName "registrApp demo"
   ```

### El día
**Red:** el computador y los celulares deben estar en la **misma red**. Las redes Wi-Fi de institutos suelen impedir que los equipos se vean entre sí: lo más seguro es usar tu propio router o la **zona Wi-Fi de un celular**, y conectar ahí el computador y los demás.

**A. Levantar** (en la carpeta `registrapp\docker`):
```powershell
powershell -File .\levantar-lan.ps1
```
Muestra algo como `https://192.168.1.50:8443`. Si detectó otra IP, indícala: `-Ip 192.168.x.x` (la ves con `ipconfig`, «Dirección IPv4»). **Si cambias de red, vuelve a ejecutarlo.**

**B. En el computador** abre **http://localhost:8080**. En la pantalla de inicio aparece la dirección y un **QR para los celulares**.

**C. Cada celular** (una sola vez) escanea ese QR. El navegador advertirá que la conexión no es privada, porque el certificado lo crea tu propio computador:
- Android (Chrome): **Configuración avanzada → Continuar al sitio**.
- iPhone (Safari): **Mostrar detalles → visitar este sitio web**.

**D. Poner la sede donde están** (si usas verificación de ubicación): en el computador entra como **Administrador → Institución → Sedes → Editar → Usar mi ubicación actual → Guardar**. Un computador calcula su posición con la red y puede equivocarse: revisa el punto en el mapa (haz clic para corregirlo) y, si hace falta, sube el radio (por ejemplo a 500 m). Hazlo **antes** de iniciar la clase.

**E. Mostrar el proceso:**
1. En el computador: **Profesor** (colegio) o **Jefe de área** (empresa) → elegir curso → **Iniciar clase**. Aparece el QR.
2. En el celular: abrir la **cámara**, escanear el QR, tocar el enlace, **elegir tu nombre** y **permitir la ubicación**.
3. El celular muestra el resultado con el mapa, y en el computador la persona pasa a **presente** en unos segundos.
4. Muestra el rechazo: con la ubicación desactivada o lejos de la sede.
5. Marca a alguien **a mano** y revisa **Asistencia en vivo** y **Reportes** como Administrador.

Para empezar de cero: en la pantalla de inicio, **«Reiniciar los datos de la demostración»**.

---

## 6. Recorrido sugerido (5 minutos), viendo el proceso completo

1. **Empresa → Administrador:** mira el Dashboard, la sede en **Institución** y los horarios en **QR automático**.
2. **Pantalla de la entrada:** así ve el QR la gente al llegar.
3. **Empleado marca asistencia con ubicación:** prueba lejos (rechazo con mapa) y en la sede (registro correcto).
4. **Jefe de área:** **Iniciar jornada** → aparece el QR. Marca presente a alguien a mano.
5. Cambia a **Colegio** y repite como Administrador, Profesor y Alumno.

---

## 7. Funciones del servidor

En la aplicación real estas funciones corren en Supabase (`supabase/functions/`). En la demostración se **simulan en el navegador**, con la misma lógica de ubicación (`supabase/functions/_shared/geo.ts`).

| Función | Qué hace en la app real |
|---|---|
| `crear-institucion` | Crea el colegio o la empresa de quien se registra y lo deja como administrador. |
| `crear-usuario` | El administrador crea profesores y alumnos (o jefes y empleados) con contraseña temporal. |
| `actualizar-usuario` | Editar, desactivar, reactivar o restablecer la contraseña. |
| `sesion-asistencia` | Iniciar, renovar y cerrar una clase; genera el QR que cambia cada pocos segundos. |
| `registrar-asistencia` | Valida el QR, comprueba la ubicación y guarda la asistencia (a tiempo o tardanza). |
| `pantalla-qr` | La pantalla fija de la entrada: abre sola la jornada a la hora programada y entrega el QR. |

Además, la base de datos tiene funciones para la **asistencia manual** (`registrar_asistencia_manual`), las **pantallas** (`crear_pantalla_qr`), la **carga masiva de horarios** (`cargar_horario_masivo`) y las **solicitudes** (`resolver_solicitud`, `responder_solicitud`).

---

## 8. Problemas frecuentes

| Problema | Solución |
|---|---|
| `failed to connect to the docker API` | Docker Desktop no está abierto. Ábrelo y espera **Engine running**. |
| `port is already allocated` (8080 ocupado) | En `docker-compose.yml` cambia `"8080:80"` por `"8090:80"` y abre http://localhost:8090 |
| `no configuration file provided` | No estás en la carpeta correcta: haz `cd registrapp/docker`. |
| Falla al descargar dependencias | Revisa tu conexión y repite `docker compose build --no-cache`. |
| La página no cambia después de actualizar el código | `docker compose up --build` y recarga con `Ctrl + F5`. |
| El mapa sale gris | Falta internet: las imágenes del mapa se descargan en línea. |
| No me pide la ubicación | Revisa el candado junto a la dirección → Permisos → Ubicación → Permitir. |

---

## 9. Límites de la demostración

- Los datos son ficticios y se guardan en memoria: **al detener el contenedor (o reiniciar los datos) vuelven a como estaban**.
- No hay inicio de sesión real ni correo. En una red compartida, cualquiera que abra la dirección puede entrar a la demostración.
- El QR solo se puede escanear desde otro equipo si la levantas con `levantar-lan.ps1`.
- Se necesita internet para ver las imágenes de los mapas y para buscar direcciones.
- El mapa usa la imagen satelital de respaldo (no Google Maps), para no incluir claves en la imagen.

---

## 10. Usar la aplicación real
La versión conectada a una base de datos se explica en [`../CONECTAR-SUPABASE.md`](../CONECTAR-SUPABASE.md). El registro de cambios está en [`../CAMBIOS.md`](../CAMBIOS.md).
