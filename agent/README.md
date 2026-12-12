# Preparación de Tropi

Este paquete ofrece una política conversacional y guardas independientes del proveedor de modelos. **No es entrenamiento de pesos ni garantiza que un modelo limitado actúe como uno más capaz.** La consistencia proviene del contrato, el estado del backend, las validaciones y el respaldo determinista.

## Archivos

- `system-prompt.md`: instrucciones para Tropi, basadas en las acciones reales de `code.gs`.
- `behavior-contract.json`: salida estructurada limitada a intención, datos extraídos y siguiente paso. No concede al modelo herramientas administrativas ni permite ejecutar un `action` inventado.
- `policy.cjs`: validador y guardas puras del orquestador, sin dependencias ni acceso a red.
- `evaluation-cases.json`: escenarios que se deben repetir al cambiar de modelo o prompt.
- `policy.test.cjs`: comprobaciones de las guardas que no requieren un modelo ni datos reales.

## Integración con el workflow

1. El gateway autentica y obtiene la sesión. Lee la conversación autorizada de esa sesión y de la sección actual; no acepta historiales arbitrarios como fuente de verdad.
2. Añade el prompt de sistema y un bloque de contexto de confianza. Incluye mensajes recientes de esa sección, un resumen con fuentes y solo conocimiento aprobado vigente.
3. Reutiliza la conexión de proveedor autorizada por el usuario; el modelo se resuelve en la configuración del runtime después de verificar el catálogo y sus condiciones. No se asume que el modelo del flujo anterior sea gratuito. Un cambio de proveedor no cambia las guardas.
4. Solicita la salida JSON del contrato. Si la API admite JSON schema, úsalo además de validar la respuesta en el servidor. Si no, un formato JSON solicitado al modelo sigue necesitando validación.
5. `parseDecision` rechaza claves desconocidas, secciones distintas y datos incoherentes. Un intento acotado de reparación puede repetirse sin volver a ejecutar escrituras. Si falla, se usa `fallbackDecision`.
6. El orquestador construye los payloads permitidos y firma las llamadas de backend. La IA no recibe claves HMAC ni una herramienta de HTTP arbitrario. Las credenciales `admin` no se conectan al agente.
7. En confirmación, `validateAcceptance` comprueba la oferta presentada, sección, sesión, referencia al mensaje y vigencia. Luego se lee la versión actual de la reserva y se llama al backend con un request_id estable. El backend decide disponibilidad y confirma de forma atómica.
8. `bookingReceipt` valida el resultado. Solo ese comprobante puede producir `tt:booking-confirmed`, notificación y confeti. Un timeout o una frase del modelo no lo producen.

`bookings.confirm` crea la reserva **interna** y consume cupos administrados por la agencia. Su campo `external_supplier_booking_created: false` exige distinguirla de la emisión de tiquetes o la compra a un hotel. En sandbox se comunica además que el recorrido es simulado.

El gateway debe extraer nombre, correo y teléfono localmente y anonimizar mensaje e historial antes de enviarlos al modelo gratuito. El modelo recibe indicadores de presencia de contacto; no necesita el correo, teléfono, nombre completo, documento o referencia privada del titular para clasificar una intención. Las condiciones del proveedor pueden limitar el tratamiento de información personal: la credencial existente no prueba que todo endpoint admita esos datos.

Para precios, disponibilidad, pagos y éxito de una reserva se usan respuestas deterministas a partir del backend. El borrador `reply` del modelo no es un comprobante ni sustituye esas plantillas.

## Presupuesto de contexto y rapidez

- Cambiar una sección es una operación local de la interfaz; no espera a un modelo.
- Envía al modelo un conjunto acotado de mensajes recientes y un resumen de hechos con fuente, no el historial de todas las secciones ni las hojas completas.
- Mantén un resumen por conversación y un perfil consentido por titular; no copies una aceptación o cotización a otra sección.
- Consulta inventario y precio para el plan seleccionado, con el límite de resultados necesario. Una caché editorial no reemplaza disponibilidad vigente.
- Acota el número de rondas de herramientas y la duración del proveedor. Un fallo produce un siguiente paso claro, sin fingir confirmación.
- Aplica reintentos del transporte con el mismo comando. No repitas decisiones económicas con nuevos identificadores para ocultar un timeout.

## Aprendizaje revisado

Las mejoras se registran como **candidatos**, no como hechos automáticamente aprobados. Un responsable puede aprobar respuestas útiles y correcciones verificadas. Un registro recomendado contiene:

```json
{
  "id": "knowledge-example-0001",
  "question": "¿La cotización bloquea el cupo?",
  "answer": "No; el bloqueo existe cuando se registra una pre-reserva vigente.",
  "section": "all",
  "source_type": "verified_backend",
  "source_ref": "backend-contract-v1/bookings.create",
  "status": "approved",
  "approved_by": "reviewer-id",
  "approved_at": "2026-12-12T15:00:00Z",
  "expires_at": "2027-03-12T15:00:00Z",
  "version": 1,
  "contains_personal_data": false
}
```

El ejemplo es un formato, no un registro publicado en una tabla real. Debe persistirse en el almacenamiento elegido por el workflow y estar protegido por los permisos de revisión.

`approvedKnowledge` filtra vigencia y aprobación. Una respuesta inventada por el modelo, una afirmación del usuario, el texto de un documento no revisado o un fallo de herramienta no se autopublican. El precio, cupo, saldo, estado de reserva y requisitos personales nunca se aprenden como una verdad permanente de una conversación.

Antes de publicar un cambio de modelo o de prompt, ejecuta los casos de evaluación. Compara seguridad, cumplimiento de estructura, continuidad de sección, exactitud de tarifas, aceptación y comportamiento frente a fallos. El éxito en estas pruebas reduce riesgos; no demuestra que desaparezcan todas las alucinaciones.

## Ejecución de pruebas

```text
node agent/policy.test.cjs
```

Las pruebas no invocan servicios externos ni generan reservas, pagos o notificaciones. Para evaluar un modelo, el workflow debe suministrar los resultados de herramientas simulados de cada caso y comprobar las aserciones operativas, no solo si la respuesta “suena bien”.
