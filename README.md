# Turismo Tropical

Sitio del viajero, panel de agencia, chat por secciones, Apps Script y workflow publicado en n8n.

## Abrir

Ejecuta **ABRIR-TURISMO.cmd**. Requiere Node.js **24 o superior** y n8n en ejecución.

- Viajero: http://127.0.0.1:4173/
- Agencia: http://127.0.0.1:4173/admin.html
- Workflow: http://localhost:5678/workflow/ieuUO9ZgKF36bTr5

El acceso conectado usa `TT_ADMIN_USER` y `TT_ADMIN_PASSWORD` del archivo privado `.env`. El PIN `1234` corresponde exclusivamente a la maqueta sin conexión y no autentica contra el servidor.

Para otro equipo: `npm ci`, configurar `.env` desde `.env.example`, importar el workflow y ejecutar `npm start`. Conserva `.runtime` para mantener sesiones, colas, conocimiento y claves Web Push. No publiques `.env` ni `.runtime`.

## Recorrido conectado

1. El mensaje y el cambio de sección aparecen inmediatamente. Cada sección conserva su conversación.
2. El gateway valida la sesión, guarda el trabajo en SQLite y entrega un ticket temporal a n8n.
3. El modelo interpreta el mensaje anonimizado; un adaptador estricto valida su salida. El servidor decide las operaciones permitidas.
4. Apps Script devuelve salidas, tarifas y condiciones. Tropi solicita los datos que falten y el consentimiento.
5. Una pre-reserva bloquea cupos temporalmente. Solo la aceptación del resumen vigente y la confirmación del backend convierten al prospecto en cliente.
6. El chat recibe la referencia, aparece el confeti y los propietarios reciben el evento de reserva. El panel se actualiza sin recargar.

La reserva es interna: no compra tiquetes, no contrata hoteles y no verifica pagos a partir de afirmaciones del viajero. El inventario inicial sigue siendo **simulado**, como se indica al cotizar.

## Acceso y recuperación

Cookies firmadas, `HttpOnly`, validación de origen, límites de solicitudes, aislamiento entre clientes, colas duraderas y operaciones idempotentes. Los reintentos repiten el comando original; no duplican reservas, mensajes o avisos. Una modificación de fechas o viajeros invalida la aceptación anterior.

Las claves HMAC y la clave privada VAPID permanecen en el servidor. n8n no conserva el historial de ejecuciones de producción. La información operativa necesaria permanece en `.runtime/turismo.sqlite`; aplica los plazos de conservación de la agencia al desplegar.

Apps Script está desplegado y se comprobó su acceso firmado. El instalador y su contrato se documentan en [BACKEND-APPS-SCRIPT.md](BACKEND-APPS-SCRIPT.md).

## Modelos y conocimiento

Modelo primario: `liquid/lfm-3-1.7b:free`. Secundario: `recursive/flint-v1.1:free`. Se reutiliza la credencial OpenRouter existente en n8n; no hay respaldo de pago. Sus cuotas y disponibilidad dependen del proveedor.

`agent/classifier-prompt.md` contiene la instrucción compacta enviada al modelo. `agent/system-prompt.md` documenta la política completa; `agent/policy.cjs`, el adaptador y el controlador aplican las validaciones.

En **Asistente IA**, el propietario puede aprobar respuestas generales con vigencia. Solo el conocimiento revisado se incorpora al contexto. No se aprueban automáticamente conversaciones ni respuestas del modelo. Este proceso amplía la base editorial y no entrena pesos ni garantiza capacidades idénticas entre modelos.

## Panel administrativo

Están conectados el login, las conversaciones, respuestas de operadores, estados permitidos de solicitudes, prospectos del chat, clientes de reservas, alertas y conocimiento aprobado.

Los formularios originales de catálogo visual, equipo, marca y alta manual de clientes conservan funciones de maqueta. No cambian tarifas, cupos ni credenciales en Apps Script. El inventario real se administra en las tablas del Sheet respetando el contrato del backend. Una acción sin ruta implementada permanece pendiente de revisión y no se anuncia como guardada en el backend.

## PWA y publicación

Consulta [PWA.md](PWA.md). El permiso se solicita al activar los avisos. Si ya está concedido, se reutiliza sin volver a preguntar.

Para celulares y push con la app cerrada, publica sitio y gateway bajo un origen HTTPS estable; configura `TT_PUBLIC_ORIGIN` y `TT_VAPID_SUBJECT`, y mantén Node y n8n disponibles. Subir el repositorio no despliega automáticamente estos servicios. GitHub Pages sirve archivos estáticos y no ejecuta este gateway Node.

Abrir `index.html` directamente conserva el modo demostración y no ejecuta el workflow. El servidor local escucha en `127.0.0.1:4173`.

## Verificación

`npm run check` verifica sintaxis. `npm test` ejecuta backend, políticas, recuperación, navegador, sincronización, confeti y push simulado. Las pruebas del navegador necesitan Playwright y Chrome; `NODE_PATH`, `BROWSER_PATH` y `TEST_URL` permiten configurarlos.

`node tests/live-connection.cjs` ejecuta una prueba real opcional: guarda una conversación de prueba y un saludo en Apps Script, pasa por el workflow publicado y comprueba la respuesta. No crea clientes ni reservas. Las otras pruebas usan servicios simulados y perfiles aislados; no envían notificaciones reales.

Consulta [N8N-INTEGRACION.md](N8N-INTEGRACION.md) para configuración y despliegue.

## Recursos visuales

Imágenes y tipografía locales. Fondo de [Unsplash](https://images.unsplash.com/photo-1507525428034-b723cf961d3e); Cartagena de Natalia FaLon en [Pexels](https://www.pexels.com/photo/a-colorful-building-cartagena-colombia-20375717/); San Andrés de Sônia Motta en [Pexels](https://www.pexels.com/photo/peaceful-beach-view-in-san-andres-colombia-35830884/). DM Sans de [Google Fonts](https://fonts.google.com/specimen/DM+Sans), licencia SIL incluida en `assets/FONT-LICENSE.txt`. Símbolo e iconos SVG propios de la interfaz.
