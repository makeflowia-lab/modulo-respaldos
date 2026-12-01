export class Aviso extends Error {}
export interface Persona { nombre: string; id?: string; origen?: string }
export interface Respaldos {
  lista(): Promise<any[]>;
  bitacora(limite?: number): Promise<{ integra: boolean; causa: string; total: number; filas: any[] }>;
  crear(mensaje?: string, usuario?: Persona | string | null): Promise<any>;
  revisar(id: string): Promise<any>;
  probar(id: string, usuario?: Persona | string | null): Promise<{ num: number; ms: number }>;
  restaurar(id: string, palabra: string, usuario?: Persona | string | null): Promise<any>;
}
export function comparar(antes: any, despues: any): Record<string, { antes: number; despues: number; mas: number; menos: number }>;
export function crearRespaldos(o: { base: any; almacen: any; clave: string; maxMB?: number }): Respaldos;
export function crearRutas(o: { respaldos: Respaldos | (() => Respaldos | Promise<Respaldos>); autorizar: (p: Request) => Promise<Persona | string | null> | Persona | string | null }): (p: Request) => Promise<Response>;
