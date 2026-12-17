# Backend de Turismo Tropical

`code.gs` contiene el backend completo de esta etapa. El instalador usa el Sheet **1iWsziRUmpviFsm8GfMyOzMTZyOr4G90MwyWsBc6rpTM**, crea la estructura y carga inventario **simulado** para probar conversaciones, cotizaciones y reservas.

**Regla acordada:** aceptación explícita del viajero + disponibilidad de cupos de la agencia. El abono es independiente de la confirmación. Una confirmación interna no compra servicios a un proveedor ni emite un tiquete.

## Instalación: una sola función

1. Abre el Sheet con una cuenta que tenga permiso de edición. Entra a **Extensiones → Apps Script**.
2. Copia **todo** `code.gs` al editor. Si el proyecto ya tiene `doPost`, `doGet` o funciones con los mismos nombres, integra el código en un proyecto dedicado para este backend.
3. En Configuración del proyecto, muestra `appsscript.json` y usa el manifiesto incluido. Activa V8. No hacen falta librerías ni servicios avanzados de Google.
4. Selecciona **`instalarTurismoTropical`**, pulsa **Ejecutar** y autoriza los permisos que solicite Google con la cuenta de la agencia.

Esa ejecución crea las 28 tablas, el panel, columnas, validaciones, catálogos, condiciones y planes de ejemplo; genera las claves privadas y crea el mantenimiento cada cinco minutos. **No es necesario ejecutar las funciones individuales de clientes, reservas, pagos o tablas.**

Pegar el archivo por sí solo no ejecuta código: Google exige esa primera ejecución autorizada. El despliegue HTTP también se publica desde el editor.

El instalador se puede repetir: conserva registros, claves existentes y hojas ajenas al prefijo del proyecto. Si encuentra una hoja `TT_` incompatible, se detiene antes de editar la estructura. No borra las hojas originales del archivo.

Después ejecuta `diagnosticoTurismoTropical()` y verifica `headers_ok: true` para todas las tablas y un mantenimiento programado. Recarga el Sheet para ver el menú **Turismo Tropical**.

El gateway utiliza la aplicación web publicada de Apps Script. La cuenta propietaria autoriza los permisos de hoja de cálculo y envío de correo.

## Qué queda creado

| Hoja | Contenido |
| --- | --- |
| `TT_CONFIG` | Identidad de agencia, moneda, entorno, bloqueos y configuración no secreta. |
| `TT_CATALOGOS` | Estados y valores admitidos por la API. |
| `TT_SECCIONES` | Los seis contextos del chat y sus instrucciones. |
| `TT_DESTINOS` | Catálogo de lugares. |
| `TT_CONDICIONES` | Inclusiones, exclusiones, alojamiento, alimentos, transporte, equipaje, menores, pagos, cambios, cancelación y privacidad; con versión. |
| `TT_VIAJES` | Productos con duración, itinerario, destino y condiciones. |
| `TT_SALIDAS` | Fechas, ciudad de origen, capacidad, cupos bloqueados y reservados. |
| `TT_TARIFAS` | Precio por categoría y acomodación, edad y vigencia. |
| `TT_MOVIMIENTOS_CUPO` | Historial de bloqueos, liberaciones y consumo de cupos. |
| `TT_PROVEEDORES` | Operadores y prestadores reales que la agencia registre después. |
| `TT_PROSPECTOS` | Contactos y etapas comerciales previas a la conversión. |
| `TT_CLIENTES` | Titulares registrados al confirmar una reserva o por un administrador. |
| `TT_SOLICITUDES` | Necesidad del viajero y su seguimiento. |
| `TT_CONVERSACIONES` | Sesión, sección, responsable y resumen. |
| `TT_MENSAJES` | Historial con identificadores externos para deduplicar. |
| `TT_SEGUIMIENTOS` | Próxima gestión, fecha, canal y resultado. |
| `TT_COTIZACIONES` | Precio y copia de las condiciones ofrecidas. |
| `TT_ITEMS_COTIZACION` | Tarifas seleccionadas, cantidades e importes calculados. |
| `TT_RESERVAS` | Pre-reservas, confirmaciones, titular, saldos y estado del cupo. |
| `TT_VIAJEROS` | Pasajeros de cada reserva, separados del titular cliente. |
| `TT_SERVICIOS` | Alojamiento, transporte, tours y otros servicios asociados. |
| `TT_PAGOS` | Asientos de cobro, reembolso y anulación, sin ejecutar movimientos bancarios. |
| `TT_DOCUMENTOS` | Referencias HTTPS de vouchers, tiquetes, seguros y otros documentos; no sube archivos. |
| `TT_EQUIPO` | Responsables y roles de operación; no almacena contraseñas ni crea logins. |
| `TT_TAREAS` | Cola durable para el workflow con concesiones y reintentos. |
| `TT_EVENTOS` | Secuencia de cambios para sincronización incremental. |
| `TT_AUDITORIA` | Actor, operación, entidad y campos modificados; no duplica el texto del chat. |
| `TT_OPERACIONES` | Idempotencia y diario de recuperación. |
| `TT_PANEL` | Indicadores calculados, incluidos cobros COP separados de otras monedas. |

El prefijo y los encabezados son parte del contrato. No renombres, ordenes manualmente ni borres filas de `TT_OPERACIONES`, `TT_EVENTOS` o `TT_AUDITORIA`. Las protecciones de encabezados son advertencias de edición; la privacidad depende de los permisos del archivo de Google, no de ocultar pestañas.

## Catálogo comercial de Google Sheets

El catálogo comercial utiliza las cinco filas P001–P005 de TT_VIAJES. La primera petición autenticada después de actualizar Apps Script agrega las columnas y filas que faltan. El instalador también carga los ejemplos en una instalación nueva. Las filas con identificadores existentes conservan sus valores.

| Datos | Hoja de Google Sheets | Edición |
| --- | --- | --- |
| Paquetes | TT_VIAJES y TT_DESTINOS | Nombre, destino, duración, itinerario, descripción, actividad y marca demo. |
| Detalles y condiciones | TT_CONDICIONES | hotel y categoría en accommodation, transporte en transport, comidas en meals, inclusiones y exclusiones. |
| Fechas e inventario | TT_SALIDAS | Fecha, hora, punto de encuentro, regreso, capacidad y estado. cupos_disponibles se calcula automáticamente. |
| Precios | TT_TARIFAS | Tarifa vigente por salida y categoría. Para COP, 950.000 pesos se guardan como 95000000 unidades menores. |
| Reservas | TT_RESERVAS | Referencia, salida, titular por customer_id, total, aceptación y estado del pago. |
| Pasajeros | TT_VIAJEROS | Una fila por pasajero vinculada por booking_id. |
| Titular | TT_CLIENTES | Correo y teléfono de contacto. |

| Paquete DEMO | Salida | Fecha y hora (Colombia) | Capacidad inicial | COP por persona |
| --- | --- | --- | ---: | ---: |
| Cartagena Caribe y Playas | S001 | 15/01/2027 06:00 | 40 | 950.000 |
| Santa Marta Sol y Naturaleza | S002 | 22/01/2027 05:30 | 35 | 890.000 |
| San Andrés Experiencia Caribe | S003 | 29/01/2027 08:00 | 20 | 1.850.000 |
| Eje Cafetero Naturaleza y Aventura | S004 | 05/02/2027 05:00 | 30 | 1.100.000 |
| Medellín y Encanto de Guatapé | S005 | 12/02/2027 06:00 | 35 | 780.000 |

Conserva los ID de los cinco paquetes al reemplazar su contenido comercial y crea las fechas adicionales en TT_SALIDAS vinculadas con trip_id. La hora de regreso se muestra cuando está informada. Valida los puntos de encuentro, horarios, condiciones y tarifas antes de activar las salidas comerciales reales.

El gateway precarga las salidas publicadas al iniciar y conserva la última copia en SQLite. Actualiza el catálogo en segundo plano cada 30 segundos tras cada consulta terminada. El chat filtra el destino localmente y consulta al modelo solo cuando necesita interpretar el mensaje. Si la verificación del cupo supera 90 segundos, el chat indica que está pendiente de actualización. La copia del catálogo caduca tras cinco minutos.

El cálculo de una cotización y la confirmación siguen leyendo el inventario de Sheets. Una reserva confirmada actualiza inmediatamente el saldo local con la versión y los cupos devueltos por el backend. Un resultado anterior de la actualización automática no puede sobrescribir ese saldo.

La cotización calcula el precio con las tarifas de la salida. El titular da su correo y su autorización de uso de datos. Se piden los nombres de los pasajeros y se muestra el resumen y las condiciones. Los paquetes del catálogo descuentan cupos al confirmar la aceptación. Apps Script verifica el cupo bajo bloqueo, registra los pasajeros y el movimiento de inventario en el mismo diario transaccional y guarda la clave de idempotencia. Una salida agotada pasa a full (completa). Al cancelar en el backend, el movimiento de liberación devuelve cupos una sola vez. Las solicitudes de cambio del chat se derivan al equipo.

El identificador del comprobante se basa en la referencia de la reserva. El gateway encola el correo y registra la notificación administrativa tras confirmar la escritura. La interfaz activa la animación al recibir el evento confirmado. Los contadores de reservas, bloqueos y cupos en la hoja son campos de operación del backend.

## Asistente administrativo

En **Asistente IA** del panel, el jefe puede consultar registros y revisar propuestas de actualización. La solicitud usa el modelo de n8n mediante un ticket privado de un solo uso. El gateway aplica el cambio solo al pulsar **Aplicar cambio**, usa la versión leída del registro y guarda con una clave de idempotencia. Las operaciones conservan las validaciones de Apps Script. El VPS guarda la credencial administrativa en `TT_ADMIN_HMAC_KEY`.

Editar clientes, prospectos, solicitudes y equipo desde el panel guarda los cambios en la hoja. Al retirar un registro, el panel conserva el historial vinculado. Si se retira una reserva pendiente o confirmada, Apps Script la cancela y devuelve sus cupos como parte de la misma operación. El equipo gestiona eventuales reembolsos por separado.

Una nueva sesión puede reservar con un correo o teléfono ya utilizado. El backend conserva el contacto de la sesión anterior y vincula los pasajeros a la reserva nueva. Después de confirmar, el panel genera el aviso y reproduce un tono cuando el navegador tiene audio habilitado. El botón **Probar sonido** habilita y comprueba ese audio.

Para un restablecimiento autorizado desde el VPS, ejecuta `node integration/admin-setup.cjs --temporary` con la contraseña temporal por entrada estándar. El jefe recibe un enlace privado válido durante 24 horas. Al iniciar con ese enlace se abre el cambio de contraseña. El acceso anterior y sus sesiones se revocan, y los datos de la agencia siguen disponibles.

## Entorno de producción

La instalación usa `environment.mode = "sandbox"`. Para pasar a `production` deben completarse nombre, registro real de la agencia, dirección, correo, teléfono y URL de privacidad. Esto comprueba que haya información, no verifica la vigencia del RNT.

La API bloquea viajes, salidas, condiciones o tarifas marcados como `demo` cuando trabaja en producción. Crea inventario real con condiciones revisadas y valores de la agencia. No basta con cambiar el texto de una oferta de ejemplo y presentarla como real.

El código no promete disponibilidad de terceros. Cuando el negocio dependa del cupo externo de un operador, el workflow debe verificarlo antes de confirmar el cupo administrado aquí.

## Publicar la API

1. **Implementar → Nueva implementación → Aplicación web.**
2. Ejecutar como la cuenta propietaria del backend.
3. Para llamadas desde n8n, elegir el acceso que permita al servidor invocar la URL. Si se habilita acceso público de transporte, las operaciones de datos siguen exigiendo firma HMAC.
4. Conserva la URL terminada en **`/exec`** en la configuración privada del workflow.
5. Desde el Sheet, menú **Turismo Tropical → Credenciales privadas para el workflow**, consulta la clave de `workflow`. También están en Propiedades del script, como `TT_HMAC_WORKFLOW`, `TT_HMAC_ADMIN` y `TT_HMAC_READER`.

No pongas esas claves en `index.html`, `admin.html`, `integration-config.js`, `localStorage` ni en el repositorio. No uses la clave `admin` como herramienta general del agente conversacional.

| Credencial | Alcance |
| --- | --- |
| `workflow` | Prospectos, conversaciones, cotizaciones con precios del catálogo, reservas, viajeros, pagos registrados y tareas. |
| `admin` | Lo anterior más catálogo, tarifas, configuración, clientes manuales, anulación contable y archivo de registros no referenciados. |
| `reader` | Lectura privada del backend. Tampoco debe exponerse al navegador. |

El PIN `1234` del frontend sigue siendo una demostración. No autoriza operaciones remotas. El futuro gateway debe autenticar a cada persona y distinguir administración, asesor y cliente antes de firmar llamadas al backend.

## Firma y contrato HTTP

Todas las operaciones de datos usan POST con este cuerpo:

```json
{
  "api_version": "v1",
  "key_id": "workflow",
  "request_id": "workflow-UUID-del-evento",
  "action": "availability.get",
  "payload_json": "{\"departure_id\":\"DEMO-SAL-CTG-01\"}",
  "timestamp": 1797087600,
  "signature": "HMAC_SHA256_HEXADECIMAL"
}
```

`timestamp` es un entero Unix en segundos, actualizado al enviar. El número mostrado solo ilustra el formato; no es una firma vigente.

La firma se calcula sobre estos seis valores unidos con `\n`, sin salto adicional al final:

```text
v1
key_id
timestamp
request_id
action
payload_json
```

El helper **`integration/backend-client.cjs`** crea y firma este contrato con `node:crypto` y sigue la redirección del servicio de contenido de Google. El comando conserva el mismo `request_id` y exactamente el mismo `payload_json` en cada reintento; solo se renuevan la fecha y la firma.

```js
const { createCommand, postCommand } = require('./integration/backend-client.cjs');

// request_id debe provenir del evento persistido en el workflow.
const command = createCommand('availability.get', {
  departure_id: 'DEMO-SAL-CTG-01'
}, 'workflow-evento-estable-0001');

const result = await postCommand(
  process.env.TT_APPS_SCRIPT_URL,
  command,
  process.env.TT_WORKFLOW_HMAC_KEY
);
if (!result.ok) {
  // Evaluar result.error.code y result.error.retryable.
}
```

En n8n se podrá usar un nodo de firma HMAC o adaptar el helper al entorno autorizado. La implementación del workflow es la siguiente etapa; este archivo no lo crea ni lo activa.

Apps Script devuelve JSON mediante ContentService. **HTTP 200 no significa que la operación se haya guardado**: hay que comprobar `ok` y `data.committed`. Los errores incluyen `error.http_status`, que es el estado lógico porque ContentService no permite establecer libremente los códigos HTTP o cabeceras CORS.

```json
{
  "ok": false,
  "request_id": "workflow-evento-estable-0001",
  "error": {
    "code": "INSUFFICIENT_CAPACITY",
    "message": "No hay cupos suficientes para este grupo.",
    "http_status": 409,
    "retryable": false
  }
}
```

Un GET sin firma solo devuelve salud básica y versión: no hay lectura pública de clientes, conversaciones o inventario privado.

## Recorrido del agente

1. `availability.search`: buscar por destino, sección, origen, fechas y viajeros.
2. `availability.get`: obtener cupos efectivos, tarifas, itinerario y condiciones de una salida concreta.
3. `identity.resolve`: comprobar si el correo, teléfono o documento ya corresponde a un prospecto o cliente. Si datos distintos apuntan a personas diferentes, detenerse para revisión.
4. `prospects.upsert`: crear o actualizar el prospecto; guardar evidencia de consentimiento cuando corresponda. Un nombre solo no fusiona contactos. Los teléfonos se envían en E.164, sin adivinar país.
5. `conversations.upsert` y `messages.append`: registrar el contexto y el historial. Una conversación no cambia de sección después de creada. Cada mensaje exige `external_id` estable.
6. `requests.upsert` y, si hace falta, `followups.upsert`: guardar la solicitud y la próxima gestión.
7. `quotes.upsert`: enviar IDs de tarifas y cantidades. El backend calcula los precios; el agente no puede sustituirlos por otro importe.
8. Mostrar al viajero el total, moneda, fechas, inclusiones, exclusiones y condiciones de la cotización vigente.
9. `bookings.create`: crear pre-reserva con un bloqueo temporal de cupos; por defecto 30 minutos en los ejemplos. Aún no convierte al prospecto en cliente.
10. `bookings.confirm`: aportar la aceptación explícita del viajero y su referencia. El backend comprueba vigencia y cupos bajo el bloqueo de escritura, consume el cupo y crea o vincula **un** cliente.
11. `travelers.upsert`, `services.upsert` y `documents.upsert`: completar pasajeros, servicios y referencias documentales.
12. `payments.record`: registrar un movimiento verificado. Nunca tratar un mensaje “ya pagué” como comprobación bancaria suficiente.

Las actualizaciones de un registro existente requieren su `expected_version`. Lee el registro con `records.get` o `identity.resolve` antes de modificarlo. Un conflicto exige releer y decidir; no se resuelve sobrescribiendo automáticamente.

### Cotizar dos adultos

```json
{
  "action": "quotes.upsert",
  "payload": {
    "id": "quote-ejemplo-0001",
    "prospect_id": "prospect-ejemplo-0001",
    "departure_id": "DEMO-SAL-CTG-01",
    "items": [
      { "fare_id": "DEMO-SAL-CTG-01-ADULTO", "quantity": 2 }
    ],
    "status": "sent"
  }
}
```

El total es calculado en **unidades monetarias menores enteras**. $1.390.000 COP se guarda como `139000000`; dos adultos, `278000000`. Al presentar COP al usuario se divide entre 100. Esto evita errores de coma flotante y no combina monedas.

### Pre-reservar y confirmar

```json
{
  "action": "bookings.create",
  "payload": {
    "id": "booking-ejemplo-0001",
    "quote_id": "quote-ejemplo-0001",
    "expected_quote_version": 1,
    "hold": true
  }
}
```

```json
{
  "action": "bookings.confirm",
  "payload": {
    "booking_id": "booking-ejemplo-0001",
    "expected_version": 1,
    "acceptance": {
      "accepted": true,
      "accepted_at": "2027-01-01T15:00:00Z",
      "reference": "conversation-ID/message-ID-de-aceptacion",
      "policy_version": "DEMO-2026-01"
    }
  }
}
```

Las fechas y versiones de estos ejemplos deben sustituirse por las del recorrido ejecutado. No se debe generar una evidencia de aceptación que el viajero no haya dado.

`bookings.confirm` responde con `external_supplier_booking_created: false`: confirma el registro interno y el cupo propio. El workflow no debe anunciar la emisión de un tiquete o una reserva de hotel que no haya ocurrido.

## API disponible

| Área | Acciones |
| --- | --- |
| Salud y contrato | `system.health`, `system.describe` |
| Configuración privada | `settings.get`, `settings.patch` |
| Catálogo e inventario | `catalog.get`, `catalog.upsert`, `availability.search`, `availability.get` |
| Lectura de entidades | `records.get`, `records.list`, `identity.resolve` |
| CRM | `prospects.upsert`, `customers.upsert`, `requests.upsert` |
| Chat | `conversations.upsert`, `messages.append` |
| Seguimiento | `followups.upsert`, `tasks.claim`, `tasks.complete`, `tasks.fail` |
| Cotizaciones | `quotes.upsert`, `quotes.accept` |
| Reservas | `bookings.create`, `bookings.confirm`, `bookings.transition`, `bookings.cancel` |
| Viaje | `travelers.upsert`, `services.upsert`, `documents.upsert` |
| Libro de dinero | `payments.record`, `payments.void` |
| Trazabilidad | `sync.pull`, `operations.get`, `records.archive` |

`system.describe` devuelve los encabezados, catálogos y acciones exactos. `catalog.upsert` usa `{entity, record, expected_version}`. `records.list` devuelve páginas con `next_cursor` y `has_more`; permite filtros exactos y búsqueda acotada.

`quotes.accept` permite guardar la aceptación antes de confirmar. No reserva cupo por sí sola. Una cotización aceptada o vinculada a una reserva no se edita silenciosamente: se gestiona el cambio mediante un nuevo proceso.

Los documentos son enlaces HTTPS de recursos cuya autorización debe controlar su almacenamiento. Este backend no carga archivos a Drive, no comparte enlaces y no guarda números de tarjeta o CVV.

## Cupos y cancelaciones

- Disponible = capacidad − reservas − bloqueos **vigentes**.
- La confirmación transforma el bloqueo propio en reserva dentro de una sola operación recuperable.
- Un bloqueo vencido deja de contarse en la consulta aunque el trigger aún no lo haya procesado; se libera durablemente antes de una nueva asignación.
- El inventario de una salida con reservas no admite cambios silenciosos de itinerario, origen o moneda.
- Cancelar libera el cupo y conserva la reserva, aceptación y asientos de dinero.
- Un cargo de cancelación positivo exige credencial de administrador. No se calcula una penalidad legal universal ni se ejecuta un cobro.
- Un saldo a favor se informa como `credit_minor`; registrar un reembolso exige referencia y no puede superar el dinero recibido.

Una referencia de pago ya registrada no produce otro asiento, incluso si el workflow usa un nuevo request_id por error. Las monedas no se convierten automáticamente.

## Consistencia, errores y mantenimiento

Las escrituras se serializan con `LockService`. El diario guarda el plan **antes** de modificar tablas. Si hay un corte a mitad de la operación, una llamada posterior o el mantenimiento completa el mismo plan. Los IDs y posiciones del plan son estables; los registros ya aplicados no se duplican.

Al terminar se vacía `plan_json` para no conservar indefinidamente copias del contenido de los registros en el diario. Se conservan el hash de la operación y referencias del resultado para deduplicar reintentos.

Esto proporciona recuperación para escritores que usan esta API; **no convierte Sheets en una base transaccional ni bloquea ediciones manuales del propietario**. Un conflicto con una edición externa detiene la recuperación para revisión en lugar de sobreescribir datos ajenos.

El mantenimiento cada cinco minutos:

- recupera operaciones preparadas;
- libera bloqueos vencidos;
- vence cotizaciones enviadas o borradores fuera de vigencia;
- libera concesiones de tareas cuyo trabajador desapareció.

Procesa lotes acotados para mantenerse dentro de los límites de Apps Script. La cola entrega tareas **al menos una vez**: el workflow debe deduplicar cualquier envío externo por `task.id` y verificar consentimiento, etapa y canal antes de enviar. Apps Script no envía correos ni mensajes por su cuenta.

| Error | Tratamiento |
| --- | --- |
| `BUSY`, `INTERNAL_ERROR`, timeout | Reintentar el mismo comando e identificador con espera progresiva. |
| `SIGNATURE_EXPIRED` | Renovar timestamp/firma sin cambiar comando ni request_id. |
| `IDEMPOTENCY_CONFLICT` | Se reutilizó un identificador para contenido distinto; corregir el origen del evento. |
| `VERSION_CONFLICT` | Leer el registro y resolver el cambio; no reintentar a ciegas con otra versión. |
| `INSUFFICIENT_CAPACITY`, `HOLD_EXPIRED` | Ofrecer alternativa o volver a consultar cupos; no anunciar confirmación. |
| `RECOVERY_CONFLICT`, `SCHEMA_CONFLICT` | Revisar el Sheet y el diario; no borrar el diario para forzar la escritura. |
| `TRANSACTION_TOO_LARGE` | Dividir datos en lotes menores antes de enviar; no hubo escritura de negocio. |

Se limita el cuerpo de petición a 250 KB y el plan de una operación a 42.000 caracteres para respetar el tamaño de celda del diario. Las páginas tienen máximo 100 registros y escaneo acotado. No hay eliminación automática de documentación contable ni de clientes por una política de retención supuesta: esa política debe definirse con la agencia.

## Frontend optimista preparado

`integration-config.js` mantiene la conexión **desactivada** hasta que exista el gateway del workflow. No pongas allí la URL de Apps Script ni su clave privada.

`sync.js` guarda cada intención en una entrada independiente de outbox, muestra el cambio local inmediatamente y conserva el comando en reintentos. Usa un bloqueo entre pestañas cuando el navegador lo soporta; la idempotencia del servidor sigue siendo necesaria.

Al habilitarlo, el gateway debe implementar el protocolo **`tt-gateway-v1`**:

```json
{
  "protocol": "tt-gateway-v1",
  "action": "sync.push",
  "request_id": "mutation-ID-estable",
  "payload": {
    "mutation_id": "mutation-ID-estable",
    "intent": {
      "type": "record.patch",
      "collection": "requests",
      "id": "ID-local-estable",
      "patch": { "destination": "Cartagena" }
    },
    "expected_version": null
  }
}
```

El gateway autentica la sesión y autoriza cada intención; después adapta nombres y estados de la interfaz a la API, firma las operaciones permitidas y ejecuta el agente cuando corresponda. **No puede firmar indiscriminadamente la acción que pida el navegador.** `expected_version: null` requiere que resuelva la versión actual del registro; no permite saltarse el control de versiones del backend.

Solo después del guardado confirmado responde:

```json
{
  "ok": true,
  "data": {
    "committed": true,
    "updates": [
      {
        "collection": "requests",
        "version": 2,
        "record": {
          "id": "ID-local-estable",
          "destination": "Cartagena",
          "status": "En gestión"
        }
      }
    ]
  }
}
```

Un recibo “aceptado para procesar” sin `committed: true` permanece pendiente. Un conflicto definitivo queda visible para revisión y no revierte ediciones posteriores del usuario.

La lectura `sync.pull` del gateway devuelve `{updates, cursor, cursor_epoch}`. El cursor debe avanzar solo sobre un flujo autorizado para esa sesión. No devuelvas datos de otros viajeros ni claves de administración a un navegador cliente. El gateway traduce los registros canónicos a los de la interfaz y sus mensajes a `{id, role, text, at}`; cada actualización exige una versión positiva.

Intenciones disponibles: `record.patch`, `record.archive`, `messages.append`, `brand.patch`, `context.patch` y `chat.reply.request`. Al estar conectado, el chat solicita respuesta al gateway y deja de generar respuestas locales de ejemplo. Los mensajes de una sección mantienen su conversación original.

La subida de archivos y logos requiere que el futuro gateway use almacenamiento autorizado y pase al backend solo referencias HTTPS. Las funciones locales del prototipo no publican por sí solas imágenes ni documentos.

La actualización local es inmediata; la confirmación depende de la latencia real de Apps Script/Sheets. Otros cambios llegan por consulta incremental, por defecto cada 15 segundos mientras la pestaña está visible. No hay WebSocket ni promesa de tiempo real instantáneo entre dispositivos.

## Comprobaciones incluidas

```text
npm run check
npm run test:backend
npm run test:ui
npm run test:sync
```

Las pruebas de backend ejecutan el `code.gs` real contra simulaciones de servicios Google: instalación repetible, conservación de hojas ajenas, HMAC, identidad, idempotencia, tarifas, cupos, aceptación, conversión a cliente, bloqueos, dinero, tareas, fallos parciales, cursores y esquema.

Las pruebas de sincronización usan un gateway simulado. Ninguna de estas pruebas afirma haber instalado o validado una implementación real en la cuenta de Google. Después de desplegar, ejecuta diagnóstico y un recorrido de sandbox antes de habilitar datos reales.

## Referencias técnicas y de estructura comercial

- [Aplicaciones web de Apps Script](https://developers.google.com/apps-script/guides/web).
- [ContentService y redirecciones](https://developers.google.com/apps-script/guides/content).
- [Buenas prácticas: operaciones por lotes y caché](https://developers.google.com/apps-script/guides/support/best-practices).
- [LockService para acceso concurrente](https://developers.google.com/apps-script/reference/lock/lock-service).
- [Cuotas y límites de Apps Script](https://developers.google.com/apps-script/guides/services/quotas).
- [Guía de MinCIT para agencias de viajes](https://www.mincit.gov.co/minturismo/analisis-sectorial-y-promocion/guias-legales-de-los-prestadores-de-servicios-turi/28-09-2022-guia-pst-agencias-de-viajes-sept2022.aspx).
- [Compilación normativa de turismo, Ministerio de Relaciones Exteriores](https://cancilleria.gov.co/sites/default/files/Normograma/docs/decreto_1074_2015_pr043.htm).

Las referencias comerciales fundamentan la estructura de información, no los precios ni una garantía de cumplimiento legal de las condiciones de ejemplo.
