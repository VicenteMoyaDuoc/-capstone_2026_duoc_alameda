# registrApp con Docker

Armamos esta carpeta, `docker`, para que cualquiera pueda levantar registrApp y recorrerlo en su navegador sin instalar Node, sin crear cuentas y sin configurar una base de datos.

registrApp es nuestro sistema de registro de asistencia con código QR para colegios y empresas. Además de escanear el código, puede comprobar en el mapa que la persona esté en el lugar.

Lo que van a ver aquí es una **versión de demostración**: los datos son inventados y el servidor está simulado, así que nada de lo que hagan toca una base de datos real.

Si vienen a ver la demostración con celulares, la parte que les interesa es [Cómo hacemos la demostración con celulares](#5-cómo-hacemos-la-demostración-con-celulares).

---

## 1. El QR y la red: por qué usamos una LAN

Si levantamos el proyecto solo con `docker compose up`, **el QR no se puede escanear desde un celular**. La razón es que la aplicación queda en `http://localhost:8080`, y `localhost` significa «este mismo equipo»: un celular que lea esa dirección se busca a sí mismo y no encuentra nada. A eso se suma que los celulares solo permiten usar la cámara y la ubicación en direcciones seguras (HTTPS).

Por eso, **para el día de la demostración vamos a usar una red local (LAN)**. Conectamos el computador y los celulares a la misma red y levantamos el proyecto con un script que preparamos, `levantar-lan.ps1`. Así el QR lleva la dirección del computador dentro de la red.

| | Solo en el computador | En red local (LAN) |
|---|---|---|
| Cómo lo levantamos | `docker compose up --build` | `powershell -File .\levantar-lan.ps1` |
| Dirección en el computador | `http://localhost:8080` | `http://localhost:8080` |
| Dirección en los celulares | No pueden entrar | `https://IP-DEL-COMPUTADOR:8443` |
| ¿Se puede escanear el QR con un celular? | No | Sí |
| ¿Lo que marca el celular aparece en el computador? | No | Sí, a los pocos segundos |

Sin celulares igual se puede probar el registro, usando las opciones «marca asistencia» de la pantalla de inicio.

El modo LAN lo hemos probado con celulares simulados en el navegador. Antes de presentar lo vamos a probar con un teléfono real en la misma red que usaremos.

---

## 2. Qué se necesita

| Requisito | Para qué |
|---|---|
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado y abierto | Es lo que levanta el proyecto |
| Internet | Para descargar las dependencias la primera vez y para ver los mapas |
| Chrome o Edge | Son los navegadores con los que lo probamos |
| Puertos 8080 y 8443 libres | Si alguno está ocupado, ver [Si algo falla](#9-si-algo-falla) |
| Unos 2 GB libres en disco | Para construir las imágenes |

No hace falta instalar Node, Angular ni Supabase.

---

## 3. Cómo levantarlo

**1. Abrimos Docker Desktop** y esperamos a que abajo a la izquierda diga *Engine running*.

**2. Descargamos el proyecto:**
```bash
git clone https://github.com/VicenteMoyaDuoc/-capstone_2026_duoc_alameda.git capstone
```
Sin Git también se puede: en la página del repositorio, **Code → Download ZIP**, y descomprimir.

**3. Entramos a esta carpeta:**
```bash
cd capstone/docker
```

**4. Lo levantamos:**
```bash
docker compose up --build
```
La primera vez demora unos minutos, porque descarga lo necesario y compila la aplicación. Las siguientes es mucho más rápido.

**5. Abrimos http://localhost:8080** en el navegador. Aparece la pantalla de inicio. Como es una demostración, en vez de pedir correo y contraseña mostramos una lista de accesos: arriba se elige **Empresa** o **Colegio**, y abajo con quién entrar.

**6. Para detenerlo,** `Ctrl + C` en la terminal. Si además queremos borrar los contenedores:
```bash
docker compose down
```

---

## 4. Cómo entrar y qué hace cada pantalla

Todo parte en la pantalla de inicio. Para cambiar de persona está el aviso amarillo de abajo a la derecha, **«cambiar de acceso»**, o el botón de cerrar sesión.

### Con quién se puede entrar

| Cuenta | Acceso | Persona de ejemplo | En la aplicación real, cómo obtiene su acceso |
|---|---|---|---|
| Empresa | Administrador | Admin Demo | Registra la empresa |
| Empresa | Pantalla de la entrada | Una tablet o un televisor | Con un enlace secreto que crea el administrador |
| Empresa | Jefe de área | Marta Soto | El administrador le crea la cuenta |
| Empresa | Empleado | Camila Fuentes | El administrador le crea la cuenta |
| Colegio | Administrador | Admin Demo | Registra el colegio |
| Colegio | Profesor | Marta Soto | El administrador le crea la cuenta |
| Colegio | Alumno | Camila Fuentes | El administrador le crea la cuenta |

Preferimos que las cuentas las cree el administrador: así controlamos quién pertenece a cada curso o departamento.

### Administrador de un colegio

| Pantalla | Dirección | Qué hacemos ahí |
|---|---|---|
| Dashboard | `/admin/dashboard` | Ver el resumen de los últimos 30 días, cursos, alumnos, profesores y las clases de hoy |
| Institución | `/admin/institucion` | Configurar el nombre, las reglas de asistencia, los colores, la verificación de ubicación y las sedes |
| Cursos | `/admin/grupos` | Crear cursos y asignaturas y asignarles profesor |
| Horarios | `/admin/horarios` | Armar el horario por curso o por profesor, a mano o con carga masiva desde Excel o CSV |
| Calendario académico | `/admin/calendario` | Definir semestres, días sin clases, feriados y la asistencia mínima |
| Planificación | `/admin/planificacion` | Revisar lo planificado en cada asignatura |
| Usuarios | `/admin/usuarios` | Crear profesores y alumnos, uno a uno o con carga masiva |
| Solicitudes | `/admin/solicitudes` | Aprobar asignaturas que piden los profesores y responder sus mensajes |
| Asistencia en vivo | `/admin/asistencia` | Mirar cualquier clase y marcar presente a mano |
| Reportes | `/admin/reportes` | Revisar la asistencia por curso, asignatura y alumno, y exportarla a Excel o PDF |

### Profesor

| Pantalla | Dirección | Qué hace |
|---|---|---|
| Clases | `/responsable` | Elige el curso, inicia la clase y muestra el QR. Si alguien no puede escanear, lo marca a mano indicando el motivo |
| Horario | `/responsable/horario` | Ve su calendario, programa reposiciones y planifica sus clases |
| Asistencia | `/responsable/asistencia` | Revisa sus cursos y quiénes están cerca de quedar bajo el mínimo |
| Solicitudes | `/responsable/solicitudes` | Pide una asignatura o le escribe al administrador |

### Alumno

| Pantalla | Dirección | Qué hace |
|---|---|---|
| Inicio | `/miembro` | Ve su porcentaje de asistencia y sus últimos registros |
| Escanear | `/miembro/escanear` | Abre la cámara para leer el QR |
| Horario | `/miembro/horario` | Ve sus clases |
| Asistencia | `/miembro/historial` | Revisa su asistencia por asignatura y cuántas faltas le quedan |

### Empresa

| Acceso | Dirección | Qué hace |
|---|---|---|
| Administrador | `/admin/dashboard` | Maneja sus sedes, departamentos, horarios, el QR automático y los reportes |
| Pantalla de la entrada | `/pantalla` | Muestra el QR solo, a la hora programada, en una tablet o televisor |
| Jefe de área | `/responsable` | Inicia la jornada de su departamento y muestra el QR |
| Empleado | `/miembro` | Ve su asistencia, su horario y el escáner |

### Marcar asistencia sin escanear

En la pantalla de inicio dejamos dos opciones para probar el registro desde el mismo computador:
- **Con ubicación:** el navegador pide permiso para usarla. Dentro de la sede registra la asistencia; fuera, la rechaza y muestra en el mapa satelital dónde está la persona y a qué distancia.
- **Sin ubicación:** registra directamente.

Para simular que estamos en la sede usamos las herramientas de Chrome: `Ctrl + Shift + I` → menú **⋮** → **Más herramientas → Sensores** → **Ubicación → Otra**.

| Sede de ejemplo | Latitud | Longitud |
|---|---|---|
| Empresa (Casa matriz, Las Condes) | `-33.4172` | `-70.6014` |
| Colegio (Duoc UC, sede Alameda) | `-33.4489` | `-70.6700` |
| Un punto lejos, para ver el rechazo | `-33.5300` | `-70.7500` |

---

## 5. Cómo hacemos la demostración con celulares

Con este modo el computador muestra el QR, los celulares lo escanean y la asistencia aparece sola en la pantalla del profesor.

### Antes del día
1. Lo levantamos en modo red local (paso A) y hacemos una prueba completa con un teléfono nuestro.
2. Si el celular no abre la página, abrimos los puertos en el firewall de Windows, desde **PowerShell como administrador**:
   ```powershell
   New-NetFirewallRule -DisplayName "registrApp demo" -Direction Inbound -Protocol TCP -LocalPort 8080,8443 -Action Allow -Profile Private
   ```
   La red tiene que estar marcada como **privada** en Windows. Cuando terminamos, quitamos la regla:
   ```powershell
   Remove-NetFirewallRule -DisplayName "registrApp demo"
   ```

### El día de la presentación

El computador y los celulares tienen que estar en **la misma red**. Las redes Wi-Fi de los institutos muchas veces no dejan que los equipos se vean entre sí, así que lo más seguro es llevar un router propio o compartir internet desde un teléfono y conectar ahí todo.

**A. Levantamos el proyecto** desde la carpeta `docker`:
```powershell
powershell -File .\levantar-lan.ps1
```
Al terminar muestra una dirección como `https://192.168.1.50:8443`. Si detecta una IP equivocada, la indicamos a mano con `-Ip 192.168.x.x` (se ve con `ipconfig`, en «Dirección IPv4»). Si cambiamos de red, hay que ejecutarlo otra vez.

**B. En el computador** abrimos `http://localhost:8080`. En la pantalla de inicio aparece un QR para que los celulares entren.

**C. En cada celular,** la primera vez, escaneamos ese QR. El navegador va a avisar que la conexión no es privada; es normal, porque el certificado lo genera nuestro propio computador:
- En Android (Chrome): *Configuración avanzada → Continuar al sitio*.
- En iPhone (Safari): *Mostrar detalles → visitar este sitio web*.

**D. Ubicamos la sede donde estamos.** Entramos como **Administrador → Institución → Sedes → Editar → Usar mi ubicación actual → Guardar**. Un computador calcula su posición a partir de la red y puede equivocarse, así que revisamos el punto en el mapa, lo corregimos con un clic si hace falta y, si sigue fallando, ampliamos el radio. Esto va **antes** de iniciar la clase.

**E. Mostramos el proceso:**
1. En el computador entramos como **Profesor** (o **Jefe de área**), elegimos el curso e iniciamos la clase. Aparece el QR.
2. En el celular abrimos la cámara, escaneamos, tocamos el enlace, elegimos nuestro nombre y permitimos la ubicación.
3. El celular muestra el resultado con el mapa y, a los pocos segundos, la persona aparece como presente en el computador.
4. Mostramos también un caso rechazado, desde lejos de la sede.
5. Marcamos a alguien a mano y revisamos **Asistencia en vivo** y **Reportes** como administrador.

Para volver a empezar está la opción **«Reiniciar los datos de la demostración»** en la pantalla de inicio.

---

## 6. Un recorrido corto si no hay celulares (unos 5 minutos)

1. **Empresa → Administrador:** el dashboard, la sede en Institución y los horarios del QR automático.
2. **Pantalla de la entrada:** así ve el QR la gente al llegar.
3. **Empleado marca asistencia con ubicación:** primero lejos y después dentro de la sede.
4. **Jefe de área:** iniciar la jornada, ver el QR y marcar a alguien a mano.
5. Cambiar a **Colegio** y repetir como administrador, profesor y alumno.

---

## 7. Cómo está armado

### Archivos de esta carpeta

| Archivo | Para qué lo usamos |
|---|---|
| `docker-compose.yml` | Levanta todo con un solo comando y define los puertos 8080 y 8443 |
| `Dockerfile` | Indica cómo construir las imágenes |
| `Dockerfile.dockerignore` | Lista lo que no se copia a la imagen, como `node_modules` o los videos |
| `nginx.conf` | Configura el servidor web |
| `servidor-demo.mjs` | Servidor pequeño que comparte los datos entre el computador y los celulares |
| `certificado.sh` | Crea el certificado HTTPS al arrancar |
| `levantar-lan.ps1` | Levanta el proyecto para usarlo con celulares y detecta la IP |

### Cómo funciona
1. Primero se **compila** la aplicación con Node.
2. El contenedor **`registrapp`** usa nginx para entregarla. No lleva el código fuente ni claves.
3. El contenedor **`sincroniza`** guarda los cambios en memoria y los reparte. La aplicación le consulta cada pocos segundos (AJAX), y por eso lo que hace un dispositivo lo ven los demás.
4. En lugar de Supabase, la demostración usa un servidor simulado que está en `registrapp/src/app/core/dev/`.

### Funciones del servidor

En la aplicación real, estas funciones corren en Supabase (`registrapp/supabase/functions/`). En la demostración las simulamos, usando la misma lógica de ubicación.

| Función | Qué hace |
|---|---|
| `crear-institucion` | Crea el colegio o la empresa y deja como administrador a quien se registra |
| `crear-usuario` | Crea profesores, alumnos, jefes o empleados con una contraseña temporal |
| `actualizar-usuario` | Edita, desactiva, reactiva o restablece la contraseña |
| `sesion-asistencia` | Inicia, renueva y cierra una clase, y genera el QR que va cambiando |
| `registrar-asistencia` | Revisa el QR y la ubicación, y guarda la asistencia como puntual o atrasada |
| `pantalla-qr` | Abre la jornada a la hora programada y entrega el QR a la pantalla de la entrada |

La base de datos tiene además funciones propias para la asistencia manual, las pantallas, la carga masiva de horarios y las solicitudes.

---

## 8. Comandos útiles

Se ejecutan desde la carpeta `docker`.

| Comando | Qué hace |
|---|---|
| `docker compose up --build` | Construye y levanta el proyecto mostrando los mensajes |
| `docker compose up -d` | Lo levanta y deja libre la terminal |
| `powershell -File .\levantar-lan.ps1` | Lo levanta para usarlo con celulares |
| `docker compose ps` | Muestra si está corriendo (`healthy` quiere decir que responde) |
| `docker compose logs -f` | Muestra los mensajes en vivo |
| `docker compose stop` / `start` | Lo pausa y lo vuelve a iniciar |
| `docker compose down` | Lo detiene y borra los contenedores |
| `docker compose build --no-cache` | Reconstruye todo desde cero |

---

## 9. Si algo falla

| Lo que pasa | Qué hacemos |
|---|---|
| `failed to connect to the docker API` | Docker Desktop está cerrado: abrirlo y esperar *Engine running* |
| `port is already allocated` | El puerto está ocupado: en `docker-compose.yml` cambiar, por ejemplo, `"8080:80"` por `"8090:80"` y entrar por el nuevo |
| `no configuration file provided` | No estamos en la carpeta correcta: `cd capstone/docker` |
| Windows no permite ejecutar `levantar-lan.ps1` | Hacerlo a mano: `$env:LAN_IP="192.168.x.x"; docker compose up --build -d` |
| El celular no abre la página | Revisar que esté en la misma red y la regla del firewall |
| El QR del computador dice `localhost` | El proyecto se levantó sin el modo red local |
| La página no muestra los cambios | `docker compose up --build` y recargar con `Ctrl + F5` |
| El mapa se ve gris | No hay internet |
| No pide la ubicación | Revisar los permisos en el candado junto a la dirección |
| El navegador «traduce» la página y salen palabras raras | Desactivar la traducción automática: la aplicación y esta guía ya están en español |

---

## 10. Hasta dónde llega la demostración

- Los datos son inventados y viven en memoria: al detener el proyecto o reiniciar los datos, vuelven al comienzo.
- No hay inicio de sesión real ni envío de correos. Cualquiera en la misma red que abra la dirección puede entrar.
- El mapa usa una imagen satelital que no requiere clave, para no incluir claves nuestras en la imagen.
- Necesita internet para los mapas y para buscar direcciones.

Para usar la aplicación conectada a una base de datos real está la guía [`CONECTAR-SUPABASE.md`](../registrapp/CONECTAR-SUPABASE.md), y el detalle de todo lo que hemos hecho está en [`CAMBIOS.md`](../registrapp/CAMBIOS.md).
