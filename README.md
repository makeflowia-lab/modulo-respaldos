# Módulo de respaldos

Un apartado para la **Configuración** de tu proyecto: un botón crea un respaldo de tu base, queda en un historial como
el de GitHub y puedes volver a cualquier versión. Lo integra tu modelo; no instala paquetes.

Funciona con **Postgres** (Neon, Supabase, RDS, propia) y **SQLite**.

## Cómo usarlo

Descarga esta carpeta, ponla dentro de tu proyecto y dile a tu modelo:

> Instala este módulo de respaldos en la sección de Configuración de mi SaaS. Lee `modulo-respaldos/AGENTS.md` completo,
> revisa mi proyecto y dime qué vas a hacer. Cuando te autorice, agrégalo como apartado «Respaldos» con su bitácora
> inmutable, solo para quien administra. Pruébalo primero con una copia de mi base y enséñame la evidencia.

## Qué hace

- **Crear respaldo:** siempre de la base completa; el nombre es opcional. Copia todas las tablas en un mismo instante, la cifra (AES-256-GCM) y la lee de nuevo para comprobarla.
- **Historial:** número, código, mensaje, quién, cuándo y qué cambió (+ / −). En GitHub, cada respaldo queda en commits (archivo e historial).
- **Probar:** restaura de verdad, compara renglón por renglón y deshace. Tu base queda igual.
- **Restaurar:** muestra antes qué vuelve y qué se quita, pide escribir RESTAURAR, guarda una copia automática de cómo
  estaba y, si algo no coincide, deshace todo.

- **Bitácora inmutable:** quién, qué, cómo y cuándo de cada movimiento, aunque falle. La base rechaza modificarla, borrarla
  o vaciarla; restaurar no la toca, y cada renglón va sellado con el anterior para delatar cualquier alteración.

## Ver el ejemplo

En Windows con Node 22.13 o más nuevo, y con el laboratorio de la Clase 25 abierto: `ejemplo/abrir-ejemplo.bat`.

## Límites

- Respalda **datos**, no la estructura: tablas, índices y funciones viven en tus migraciones. Si las tablas o columnas
  cambiaron desde el respaldo, no restaura.
- No incluye archivos subidos (fotos, PDF) ni las cuentas de tu proveedor de acceso (Clerk, Supabase Auth).
- Para bases de hasta 50 MB. Para más, usa `pg_dump` o los respaldos de tu proveedor.
- Mientras se prueba o restaura, quienes usan la app no pueden guardar por unos instantes.
- Restaurar puede hacer volver datos de personas que pidieron borrarlos: vuelve a borrarlos. Los respaldos contienen
  datos personales; define cuánto tiempo los guardas. El módulo no los borra.
- El mensaje, los nombres de tablas y las cantidades del historial no van cifrados; los datos sí. Sin la clave no hay
  recuperación.
- La bitácora registra los movimientos de este módulo, no cada cambio que hace tu app. Guarda nombre, navegador y origen
  de quien administra: menciónalo en tu aviso de privacidad. Quien es dueño de la base puede quitar los disparadores o
  eliminar la tabla, pero el apartado lo detecta.
- Es un complemento: no sustituye los respaldos automáticos de tu proveedor.

## Licencia

MIT. Úsalo, modifícalo y compártelo conservando el aviso de `LICENSE`. Se entrega sin garantía: pruébalo con una copia
de tu base antes de confiar en él.

## Pruebas

`node --no-warnings pruebas/pruebas.mjs` usa bases desechables. Con `PGLITE=<ruta a @electric-sql/pglite/dist/index.js>`
prueba también Postgres real.
