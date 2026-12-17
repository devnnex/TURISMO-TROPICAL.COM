# Turismo Tropical en producción

El chat se abre en https://devnnex.github.io/TURISMO-TROPICAL.COM/ y el panel en https://devnnex.github.io/TURISMO-TROPICAL.COM/admin.html. Ambos permanecen en el mismo repositorio y el mismo sitio. La interfaz se conecta por HTTPS al gateway del VPS. Para la PWA, el gateway autoriza solo el origen de GitHub Pages y emite sesiones firmadas; chat, audio y envío de mensajes funcionan sin depender de cookies entre dominios. El dominio `tropi.162-35-55-202.sslip.io` se usa como API y depende de sslip.io y de que el VPS conserve su IP.

## PC y servidor

En Windows, ABRIR-TURISMO.cmd abre el sitio local en el puerto 4173. El n8n local escucha en 5678. Para administrar la instancia de producción abre ABRIR-N8N-VPS.cmd desde el PC con el alias SSH nod-vps. El túnel usa el puerto 5688. En el primer acceso completa el alta del propietario de la instancia. Cada entorno conserva sus sesiones, trabajos y credenciales. Ambos usan el CRM configurado en Apps Script: una reserva local también puede registrar datos reales.

## Operación del VPS

El proyecto vive en /srv/apps/tropi. Ejecuta Docker Compose desde deploy/tropi. Los servicios son edge (HTTPS), gateway (chat), n8n, runners y db (PostgreSQL). Docker arranca con el VPS. Los datos residen en volúmenes persistentes. Conserva los volúmenes en actualizaciones; guarda una copia antes de cambiar versiones. Actualiza n8n y runners juntos.

El servidor usa dos archivos privados, .env para Compose (CHAT_HOST, PG_PASSWORD, N8N_KEY, RUNNER_TOKEN) y gateway.env para la configuración del CRM, el administrador y TT_SESSION_SECRET. Nunca se publican en Git. Para preparar el flujo de servidor desde el export local, usa node workflow.cjs ID_DE_CREDENCIAL desde deploy/tropi. El script genera JSON en stdout y cambia solo las rutas internas y la referencia a la credencial. Antes de reimportarlo, revisa si hay cambios directos en el editor de producción.

## Más negocios y capacidad

Un administrador puede crear más workflows en el editor privado. Usa una credencial de proveedor por negocio y selecciónala explícitamente en cada nodo, con presupuestos separados en el proveedor. Los nombres de las credenciales no son permisos. Si otro negocio va a editar sus propios workflows, usa una instancia, claves, base y red separadas, o configura permisos por proyecto según la edición de n8n. El proxy expone el chat y bloquea /internal; los nuevos webhooks públicos necesitan una ruta específica y autenticación.

La instancia admite tres ejecuciones de producción simultáneas; las demás esperan. Revisa docker stats, disco disponible y los tiempos de espera con tráfico real antes de ampliar. El límite de concurrencia no garantiza una cantidad de clientes simultáneos.

## Copia y recuperación

tropi-backup.timer genera una copia diaria a las 04:35 UTC en /srv/apps/tropi-backups. Contiene un pg_dump de n8n, una instantánea SQLite del chat, las claves VAPID y la configuración privada. Cada base tiene su propia instantánea. La copia se cifra con age para la clave SSH pública del administrador. Conserva su clave privada de recuperación fuera del VPS. Se retienen unas dos semanas.

Para recuperar, descifra la copia en una carpeta privada de una máquina de confianza con age -d -i RUTA_CLAVE. En una instancia vacía, restaura los archivos de entorno y el dump con pg_restore en PostgreSQL. Coloca turismo.sqlite y vapid.json en el volumen del gateway con propietario node antes de iniciar los servicios. Verifica el chat y la voz antes de dirigir clientes a la instancia restaurada.
