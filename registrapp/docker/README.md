# registrApp con Docker — guía paso a paso

Esta carpeta permite que **cualquier persona levante registrApp y la recorra en su navegador**, sin instalar Node, sin crear cuentas y sin configurar una base de datos.

registrApp es un sistema de **registro de asistencia con código QR** para colegios y empresas, con verificación de ubicación en el mapa.

> **Es una demostración:** usa datos ficticios y simula el servidor dentro del navegador. No toca ninguna base de datos real.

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

Aparece la **portada de la demostración**, donde eliges con qué rol entrar. No pide usuario ni contraseña.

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
| `nginx.conf` | Configuración del servidor web: la raíz lleva a la portada y las demás direcciones las resuelve la app. |
| `demo.html` | La portada para elegir el rol. |
| `README.md` | Esta guía. |

### Cómo funciona por dentro
1. **Etapa «compilar»** (`node:22-alpine`): instala las dependencias (`npm ci`) y compila la app con la configuración `demo` (`ng build --configuration demo`).
2. **Etapa final** (`nginx:alpine`): copia solo el resultado compilado y lo sirve. La imagen final **no incluye el código fuente ni claves**.
3. En la configuración `demo` (`src/environments/environment.demo.ts`) la app usa un **servidor simulado en memoria** (`src/app/core/dev/`) en lugar de Supabase.

---

## 5. Dónde ingresar y qué puedes hacer

Entra siempre desde la portada **http://localhost:8080** y elige un botón. Para cambiar de rol usa la cinta amarilla de arriba: **«Demostración con datos ficticios · cambiar de rol»**.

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
| Botón de la portada | Dirección | Qué hace |
|---|---|---|
| Administrador | `/admin/qr-automatico` | **QR automático:** horarios (días, hora, duración, tolerancia) y pantallas de la entrada. También Institución (sus sedes), Departamentos, Horarios y Reportes. |
| Pantalla de la entrada | `/pantalla` | El QR grande que aparece solo a la hora programada, para una tablet o TV. |
| Jefe de área | `/responsable` | Iniciar la jornada de su departamento y mostrar el QR. |

### Marcar asistencia (simula escanear el QR)
| Botón | Qué pasa |
|---|---|
| Alumno, **con** verificación de ubicación | El navegador pide tu ubicación. En la sede: «¡Llegaste a tiempo!» y «Estás dentro del rango». Fuera: se rechaza y el mapa satelital muestra dónde estás y la distancia. |
| Alumno, **sin** verificación | Registra directamente. |

#### Simular que estás en la sede
1. En Chrome presiona `Ctrl + Shift + I`.
2. Menú **⋮** del panel → **Más herramientas → Sensores**.
3. En **Ubicación** elige **Otra…**: latitud `-33.4489`, longitud `-70.6700` (Duoc UC, sede Alameda).
4. Vuelve a la portada y elige otra vez la opción. Para simular que estás lejos usa `-33.5300` y `-70.7500`.

---

## 6. Recorrido sugerido (5 minutos)

1. **Administrador (colegio):** mira el Dashboard, entra a **Institución** y revisa la sede en el mapa.
2. **Profesor:** **Iniciar clase** → aparece el QR. Marca presente a un alumno a mano.
3. **Alumno con verificación:** prueba lejos (rechazo con mapa) y en la sede (registro correcto).
4. **Empresa → Administrador:** revisa los horarios del QR automático.
5. **Pantalla de la entrada:** así se vería el QR en una tablet.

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

- Los datos viven en la memoria del navegador: **al recargar la página vuelven a como estaban**.
- No hay inicio de sesión real ni correo.
- El QR **no se puede escanear con un celular**, porque apunta a `localhost`. Usa las opciones «Marcar asistencia» de la portada.
- El mapa usa la imagen satelital de respaldo (no Google Maps), para no incluir claves en la imagen.

## 10. Usar la aplicación real
La versión conectada a una base de datos se explica en [`../CONECTAR-SUPABASE.md`](../CONECTAR-SUPABASE.md). El registro de cambios está en [`../CAMBIOS.md`](../CAMBIOS.md).
