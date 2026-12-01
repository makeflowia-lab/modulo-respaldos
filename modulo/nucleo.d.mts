export class Aviso extends Error {}
export interface Respaldos {
  lista(): Promise<any[]>;
  crear(mensaje?: string, usuario?: string | null): Promise<any>;
  revisar(id: string): Promise<any>;
  probar(id: string): Promise<{ num: number; ms: number }>;
  restaurar(id: string, palabra: string, usuario?: string | null): Promise<any>;
}
export function comparar(antes: any, despues: any): Record<string, { antes: number; despues: number; mas: number; menos: number }>;
export function crearRespaldos(o: { base: any; almacen: any; clave: string; maxMB?: number }): Respaldos;
export function crearRutas(o: { respaldos: Respaldos | (() => Respaldos | Promise<Respaldos>); autorizar: (p: Request) => Promise<string | null> | string | null }): (p: Request) => Promise<Response>;
