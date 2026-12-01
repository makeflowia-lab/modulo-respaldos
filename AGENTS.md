# Instrucciones para el modelo que integra este módulo

Cuando la persona diga «instálalo en la sección de Configuración de mi proyecto», «agrega respaldos a mi SaaS» o algo
parecido, se refiere a este módulo. Sigue este archivo de principio a fin.

Lee este archivo completo antes de escribir código. Objetivo: agregar el apartado **Respaldos** en la Configuración
del proyecto, con crear, probar, restaurar y la **bitácora inmutable** de todos esos movimientos. No reescribas el módulo: cópialo y conéctalo.

## Reglas

0. Si el proyecto no tiene sección de Configuración, dilo y propón dónde crearla, con el diseño que ya usa el proyecto.
1. Primero revisa el proyecto y dile a la persona, en palabras sencillas: qué base usa, dónde está Configuración, cómo
   sabes quién administra y qué archivos vas a crear. Espera su autorización.
2. Copia la carpeta `modulo/` tal cual (por ejemplo a `src/respaldos/`). No instala paquetes nuevos.
3. **La autorización es obligatoria.** El respaldo contiene TODA la base. Solo el dueño o la administración general.
   En una app con varias empresas en la misma base, quien administra una empresa NO puede usarlo.
   Decide con la sesión del servidor, nunca con un dato que mande el navegador.
4. Las claves van en variables de entorno del servidor. Nunca en el código, en el chat ni en variables públicas
   (`NEXT_PUBLIC_`, `VITE_`). Pide a la persona que las ponga ella.
5. Prueba primero en local o en una copia de la base. **Nunca restaures en producción para probar**: usa «Probar».
6. No quites la bitácora, la copia automática, el cifrado, la palabra RESTAURAR ni la comparación final.

## Variables

| Variable | Qué es |
|---|---|
| `RESPALDOS_CLAVE` | 64 caracteres hexadecimales. Se genera con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Si se pierde, los respaldos no se pueden abrir.** Guardarla también fuera del servidor. |
| `RESPALDOS_REPO` | `dueño/repositorio`: un repositorio **privado** y aparte, con al menos un archivo inicial. |
| `RESPALDOS_GITHUB_TOKEN` | Token de permisos finos, solo para ese repositorio, con *Contents: Read and write*. |

## Qué elegir

- **Postgres** (Neon, Supabase, RDS, propia): `postgres.mjs` con un `Pool` de `pg` o de `@neondatabase/serverless`.
  Usa la conexión **directa**. El cliente HTTP `neon()` y `supabase-js` no sirven: no mantienen una transacción.
- **Con Prisma o Drizzle:** crea aparte un `Pool` con la misma cadena de conexión, si `pg` ya está en el proyecto.
  Si no está, pide permiso antes de instalarlo.
- **SQLite:** `sqlite.mjs` con `node:sqlite` (Node 22.13+) o `better-sqlite3`.
- **Otra base** (MySQL, MongoDB, D1): no está incluida. Dilo; no improvises un adaptador sin pruebas equivalentes.
- **Guardar en GitHub:** `almacen-github.mjs` (sirve en Vercel, Cloudflare y servidor propio).
- **Guardar en carpeta:** `almacen-carpeta.mjs` (solo computadora o servidor propio con disco permanente).

## Next.js (App Router) con Postgres

`src/app/api/respaldos/[accion]/route.ts`

```ts
import { Pool } from 'pg';
import { crearRespaldos, crearRutas } from '@/respaldos/nucleo.mjs';
import { postgres } from '@/respaldos/postgres.mjs';
import { github } from '@/respaldos/almacen-github.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

let listo: ReturnType<typeof crearRespaldos> | undefined;
const respaldos = () => (listo ??= crearRespaldos({
  base: postgres(new Pool({ connectionString: process.env.DATABASE_URL, max: 2 })),
  almacen: github({ repo: process.env.RESPALDOS_REPO!, token: process.env.RESPALDOS_GITHUB_TOKEN! }),
  clave: process.env.RESPALDOS_CLAVE!,
}));
const rutas = crearRutas({
  respaldos,
  // CAMBIAR: usa la sesión del proyecto. Devuelve { nombre, id, origen } de quien administra, o null.
  // Esos datos quedan en la bitácora: deben salir de la sesión del servidor.
  autorizar: async () => null,
});
export const GET = (p: Request) => rutas(p);
export const POST = (p: Request) => rutas(p);
```

Si el proyecto tiene `middleware.ts` o `proxy.ts` con lista de rutas, agrega `/api/respaldos` a las protegidas.

`src/respaldos/ApartadoRespaldos.tsx`

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { montar } from './panel.mjs';

export function ApartadoRespaldos() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? montar(ref.current, { api: '/api/respaldos' }) : undefined), []);
  return <div ref={ref} />;
}
```

Colócalo en la página de Configuración y muéstralo solo a quien administra (el servidor lo vuelve a comprobar).

## Otros marcos

- **Hono, Workers, SvelteKit, Astro, Remix:** `crearRutas` recibe un `Request` y devuelve un `Response`.
- **Express o Node:** convierte la petición como en `ejemplo/servidor.mjs`. Detrás de un proxy, conserva `Host`.
- **Vue, Svelte, HTML:** llama `montar(elemento)` al mostrar, y la función que devuelve al quitar.
- **Colores:** `--resp-acento`, `--resp-texto`, `--resp-fondo`, `--resp-borde`.

## Bitácora inmutable (ya viene integrada)

Cada movimiento deja constancia de **quién** (nombre e identificador de la sesión), **qué** (crear, probar, restaurar),
**cómo** (resultado, tablas y renglones que cambiaron, navegador y origen) y **cuándo** (fecha y hora exactas).

- Se anota antes de empezar («inició») y al terminar («completó» o «falló»). Si no se puede anotar, no se hace nada. Un
  «inició» sin cierre significa que la operación se interrumpió.
- El «completó» de una restauración va en la misma transacción: o quedan los dos, o ninguno.
- En Postgres se crea sola en `respaldos.bitacora`; en SQLite, en `respaldos_bitacora`. Disparadores de la base rechazan
  modificar, borrar o vaciar. Si el usuario de la app no puede crear tablas, quien administra la base corre
  `SQL_BITACORA` (exportado por `postgres.mjs`) y da a la app solo `USAGE` del esquema y `SELECT, INSERT` de la tabla.
- Nunca entra en un respaldo ni se restaura: volver a una fecha anterior no borra lo que pasó.
- Cada renglón lleva un sello ligado al anterior y hecho con `RESPALDOS_CLAVE`; el historial guarda aparte hasta dónde
  iba. Si alguien con acceso total a la base la altera, el apartado lo avisa.
- No la incluyas en migraciones que la borren (`prisma migrate reset`, `db push` de todo el esquema). En Prisma o
  Drizzle, limita sus esquemas a los del proyecto.
- `RESPALDOS_CLAVE` no se cambia: con otra clave el módulo se niega a trabajar, para no romper la bitácora ni dejar
  respaldos que no abren.
- `origen`: pasa la IP solo si la da tu proveedor en un encabezado confiable (`cf-connecting-ip` en Cloudflare,
  `x-vercel-forwarded-for` en Vercel). Avisa en el aviso de privacidad que se guarda.

## Tablas que no deben restaurarse

Registros inmutables (pruebas gratuitas usadas, bitácoras legales) van en `excluir`:
`postgres(pool, { excluir: ['pruebas_usadas'] })`. Si una tabla excluida depende de una respaldada, el módulo se niega.

## Antes de decir «ya quedó»

- [ ] Sin sesión y con un usuario normal, `GET /api/respaldos/lista` responde 403.
- [ ] Con quien administra: crear, **Probar** y ver el historial.
- [ ] En una copia de la base: crear, borrar un renglón, restaurar, y el renglón vuelve.
- [ ] En la pestaña Bitácora aparece quién hizo cada movimiento, y dice «íntegra».
- [ ] En la copia, `UPDATE`, `DELETE` y `TRUNCATE` sobre la bitácora fallan.
- [ ] El repositorio de respaldos es privado y la clave está guardada en otro lugar.
- [ ] Buscar las claves en el código y en el paquete del navegador: cero resultados.
- [ ] Le dijiste a la persona lo que no se respalda («Límites» del README).
