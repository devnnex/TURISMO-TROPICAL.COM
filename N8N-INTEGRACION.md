# Workflow de Turismo Tropical

Publicado: [Turismo Tropical · Agente de viajes IA](http://localhost:5678/workflow/ieuUO9ZgKF36bTr5).

Entrada local: `POST http://127.0.0.1:5678/webhook/turismo-tropical-agent-v1`. El navegador usa `/api/gateway`; no llama directamente al webhook ni a Apps Script con credenciales.

## Configuración

`.env` contiene URL de Apps Script, clave HMAC del workflow, dirección de n8n, usuario y contraseña del propietario, secreto de sesión y modelos. `.env.example` contiene ejemplos sin claves reales.

El workflow reutiliza la credencial OpenRouter existente. Para importarlo en otra instancia, selecciona una credencial propia en ambos nodos de modelo. `n8n/turismo-tropical.sdk.js` contiene el grafo; `n8n/build-workflow.cjs` regenera sus validaciones desde la política local.

## Contrato interno

`POST /internal/agent/prepare` recibe `{ticket}`. Ese ticket aleatorio pertenece a un trabajo persistido y vence a los quince minutos. El gateway recupera sección, mensaje específico del turno, contexto anonimizado e inventario publicado. Devuelve los cuerpos de petición de los dos modelos y si se necesita interpretación.

Los saludos y varios pasos inequívocos se resuelven sin inferencia. Si el modelo falla o devuelve JSON inválido, se intenta el respaldo. Si tampoco cumple, las reglas locales preguntan o derivan sin inventar una reserva.

En la fase de inspiración el modelo redacta en lenguaje natural, utilizando memoria del viaje, guía y preguntas pendientes. La validación adapta esa respuesta al contrato interno. Los otros pasos mantienen JSON estricto. `integration/job-runner.cjs` limita la espera exploratoria y evita que los keepalives de un proveedor gratuito bloqueen indefinidamente una conversación. Una respuesta tardía no genera un segundo mensaje o una reserva duplicada.

`POST /internal/agent/complete` recibe `{ticket,planner}`. Verifica el contrato, aplica reglas, firma operaciones de Apps Script y persiste la respuesta. El modelo no puede elegir acciones arbitrarias del backend. Confirmar exige una oferta presentada, vigente, en la conversación correcta, sin cambios pendientes y con aceptación contextual.

La fase de inspiración usa `ConversationBuffer`: el acuse inicial significa conservación duradera en el gateway, y la creación de la conversación en Google se solapa con la inferencia. El cierre del turno confirma en Google el lote de usuario y asistente. Si se pasa a una cotización, el historial pendiente se confirma antes de construir operaciones financieras. Los historiales anteriores se migran comprobando su sesión y sin perder el mensaje nuevo.

`/api/events` entrega actualizaciones por sesión. El propietario autenticado recibe los eventos de la agencia. `sync.pull` recupera eventos perdidos tras una desconexión. La rapidez de la interfaz no significa que Google o el modelo hayan terminado la operación.

## Operación

- La reserva interna no emite servicios con proveedores externos.
- El inventario inicial es simulado; reemplázalo por información aprobada antes de ofrecer viajes reales.
- Los endpoints gratuitos pueden estar ocupados. Se comprobó una respuesta válida del modelo primario y las rutas de validación/respaldo; no se garantiza disponibilidad continua de proveedores gratuitos.
- La mejora editorial requiere aprobación del propietario. No hay autoentrenamiento de pesos ni autopublicación de conversaciones.
- Mantén servidor y n8n disponibles. La cola reside en el servidor y continúa aunque el viajero cierre la pestaña.
- Cambiar `agent/policy.cjs` o el adaptador exige regenerar y actualizar los nodos Code y publicar el workflow. El prompt compacto se lee al preparar cada trabajo nuevo.

Se aplican reintentos por operación y respaldo por nodo. No se configuró un workflow externo de errores ni canales adicionales de correo, Telegram o WhatsApp.
