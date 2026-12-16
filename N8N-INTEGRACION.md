# Workflow de Turismo Tropical

Publicado: [Turismo Tropical · Agente de viajes IA](http://localhost:5678/workflow/ieuUO9ZgKF36bTr5).

Entrada local: `POST http://127.0.0.1:5678/webhook/turismo-tropical-agent-v1`. El navegador usa `/api/gateway`; no llama directamente al webhook ni a Apps Script con credenciales.

## Configuración

`.env` contiene URL de Apps Script, clave HMAC del workflow, dirección de n8n, usuario y contraseña del propietario, secreto de sesión y modelos. `.env.example` contiene ejemplos sin claves reales.

## Conversación en directo

Importa y publica también `n8n/tropi-stream.workflow.json` con la credencial OpenAI de Turismo Tropical. En el VPS usa `node deploy/tropi/workflow.cjs ID_DE_CREDENCIAL stream` para preparar la importación. El nodo de modelo de este flujo utiliza GPT-4o mini. Configura el modelo en ese nodo si cambia la cuenta. El flujo operativo original sigue atendiendo reservas y voz.

El servidor envía solo un ticket al webhook privado `turismo-tropical-stream-v1`. El flujo obtiene el contexto una vez en `/internal/agent/advice` y transmite eventos de n8n al servidor. Este entrega fragmentos efímeros únicamente a la sesión correspondiente. Guarda la respuesta completa en SQLite junto con el trabajo de sincronización a Google. Un flujo interrumpido genera un aviso de reintento y no registra una respuesta incompleta. Si el cliente pierde los eventos, puede recuperar el texto completo por sincronización.

## Operaciones verificadas

`POST /internal/agent/prepare` recibe `{ticket}`. Ese ticket aleatorio pertenece a un trabajo persistido y vence a los quince minutos. El gateway recupera la seccion, el mensaje del turno, el contexto anonimizado y el inventario publicado. Devuelve el cuerpo de solicitud para una inferencia del modelo.

`POST /internal/agent/complete` recibe `{ticket,planner}`. Verifica el contrato, aplica reglas, firma operaciones de Apps Script y persiste la respuesta. El modelo no puede elegir acciones arbitrarias del backend. Confirmar exige una oferta presentada, vigente, en la conversación correcta, sin cambios pendientes y con aceptación contextual.

El servidor conserva los mensajes en SQLite y sincroniza el historial antes de una operación de reserva.

`/api/events` entrega actualizaciones por sesión. El propietario autenticado recibe los eventos de la agencia. `sync.pull` recupera eventos perdidos tras una desconexión. La rapidez de la interfaz no significa que Google o el modelo hayan terminado la operación.

## Operación

- La reserva interna no emite servicios con proveedores externos.
- El inventario inicial es simulado; reemplázalo por información aprobada antes de ofrecer viajes reales.
- GPT-4o mini recibe una sola llamada en el flujo normal. La salida queda limitada a 650 tokens para asesoría y 900 para clasificacion; los casos invalidos usan reglas deterministas sin otra inferencia.
- La mejora editorial requiere aprobación del propietario. No hay autoentrenamiento de pesos ni autopublicación de conversaciones.
- Mantén servidor y n8n disponibles. La cola reside en el servidor y continúa aunque el viajero cierre la pestaña.
- Cambiar `agent/policy.cjs` o el adaptador exige regenerar y actualizar los nodos Code y publicar el workflow. El prompt compacto se lee al preparar cada trabajo nuevo.

WhatsApp reutiliza el gateway y el workflow actual de Tropi. Las respuestas del modelo se validan antes de cualquier accion.

## WhatsApp Cloud API

Meta entrega los eventos a `GET/POST https://<dominio-publico>/webhooks/whatsapp`. La ruta GET valida `TT_WHATSAPP_VERIFY_TOKEN` y devuelve el reto de Meta. La ruta POST valida `X-Hub-Signature-256` con el App Secret antes de guardar cualquier evento. Los mensajes aceptados se guardan en SQLite antes de confirmar `200`, se deduplican por el ID de Meta y se procesan desde una cola persistente. Las respuestas salen por Cloud API y se reintentan si Meta devuelve `429` o `5xx`.

Configura en `.env` o en el gestor de secretos del host:

- `TT_WHATSAPP_VERIFY_TOKEN`: secreto aleatorio que tú defines; usa el mismo valor en Meta.
- `TT_WHATSAPP_APP_SECRET`: App Secret de **App settings > Basic**, utilizado solo para verificar firmas.
- `TT_WHATSAPP_ACCESS_TOKEN`: token de acceso con `whatsapp_business_messaging`, nunca expuesto al navegador.
- `TT_WHATSAPP_PHONE_NUMBER_ID`: ID del número de WhatsApp Business, no el número telefónico ni el WABA ID.
- `TT_WHATSAPP_GRAPH_VERSION`: versión de Graph API; actualízala según el ciclo de soporte de Meta.

En Meta, configura **WhatsApp > Configuration**, usa la URL pública anterior y el mismo Verify Token, y suscríbete al campo `messages`. El servidor debe estar disponible en HTTPS y el workflow actual de n8n debe permanecer activo. Durante desarrollo local Meta no puede llamar a `localhost`; usa un túnel HTTPS temporal o espera a desplegarlo. En nube, establece `HOST=0.0.0.0`, configura el proxy HTTPS y actualiza en el workflow las URL internas `http://127.0.0.1:4173/internal/...` para que apunten al gateway privado alcanzable desde n8n. No publiques esas rutas internas directamente a Internet.

La integración procesa texto y confirma la recepción de otros tipos de mensaje con una respuesta que pide enviarlo por texto. El webhook ignora notificaciones de estado; solo necesita el campo `messages`.


Para regenerar el workflow al migrar n8n y el gateway a hosts distintos, establece `TT_GATEWAY_INTERNAL_URL` con la URL privada HTTPS del gateway al ejecutar `node n8n/build-workflow.cjs`, y vuelve a importar/publicar el JSON generado. En desarrollo local usa `http://127.0.0.1:4173`.
