# Publicación en GitHub Pages

Sitio: https://devnnex.github.io/TURISMO-TROPICAL.COM/

La raíz abre directamente el `index.html` del proyecto en `main`. El panel está en `admin.html` dentro del mismo sitio. No hay redirecciones a otros dominios ni enlaces de túneles en la configuración pública.

La versión de `integration-config.js` y la caché del service worker se actualizaron para retirar la redirección anterior también en visitas repetidas.

## Conexión del asistente

GitHub Pages sirve HTML, CSS, JavaScript e imágenes; no ejecuta `server.cjs`, SQLite o n8n. En el entorno local, el proyecto conecta con su gateway y el workflow publicado. Para conectar la IA desde Pages hace falta configurar una API pública autenticada compatible con solicitudes desde ese origen. Esa integración debe conservar la URL de Pages y mantener todas las credenciales en el backend.

Hasta configurar esa API, el sitio informa que el asistente no está conectado y conserva el borrador. No cambia silenciosamente a respuestas de demostración. La maqueta se puede explorar explícitamente con `?demo=1`.

Nunca publiques `.env`, `.runtime`, claves HMAC o credenciales de n8n en los archivos estáticos.
