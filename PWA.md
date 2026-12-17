# PWA y avisos de la agencia

El manifiesto, los iconos locales y `service-worker.js` permiten instalar la interfaz y cargar su estructura sin conexión. Los datos privados y las rutas `/api` y `/internal` no entran en la caché del service worker.

Abre la campana del panel y activa las notificaciones con un gesto explícito. La preferencia y la bandeja se conservan en IndexedDB. El permiso concedido se reutiliza sin preguntar de nuevo. Si se revoca en el navegador, la interfaz muestra cómo habilitarlo sin insistir con solicitudes nativas.

Cada reserva confirmada tiene identificador y versión. La bandeja, las pestañas y el service worker deduplican el evento. El push contiene una referencia mínima, sin nombre, teléfono, correo o importe en la pantalla bloqueada. Al abrirlo, el panel requiere sesión para mostrar el detalle.

## Publicar para celulares

1. Usa un dominio HTTPS estable para frontend y gateway del mismo origen.
2. Configura `TT_PUBLIC_ORIGIN=https://tu-dominio` y `TT_VAPID_SUBJECT` con un contacto HTTPS o `mailto:` de la agencia.
3. Ejecuta Node 24 y n8n como servicios permanentes. El proxy debe reenviar `/api/events` sin almacenar ni agrupar el stream.
4. Mantén `.runtime/vapid.json` y SQLite en almacenamiento persistente privado. Cambiar la clave VAPID invalida las suscripciones existentes.
5. En iPhone/iPad, agrega el sitio a la pantalla de inicio y activa los avisos desde la app instalada cuando el sistema lo permita.

El servidor escucha en `127.0.0.1:4173`, adecuado para un proxy local. El workflow llama al gateway en ese equipo. Si se trasladan a máquinas diferentes, modifica sus dos nodos HTTP internos y protege la conexión.

La versión publicada en GitHub Pages se conecta al gateway HTTPS configurado en `integration-config.js`. El gateway acepta ese origen específico y entrega una sesión firmada para que el chat, el audio, la sincronización y la transmisión de respuestas funcionen en la PWA sin depender de cookies de terceros. La sesión no se copia al service worker ni se incluye en la caché. El `start_url` abre la experiencia del viajero; el panel de agencia permanece en `admin.html` dentro del mismo sitio.

`integration/push-service.cjs` realiza los envíos Web Push desde una cola duradera, elimina suscripciones expiradas y reintenta fallos. Las pruebas usan un emisor simulado; no solicitan permisos reales ni envían avisos.

Referencias: [Push API de MDN](https://developer.mozilla.org/en-US/docs/Web/API/Push_API), [Web Push en iOS/iPadOS de WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
