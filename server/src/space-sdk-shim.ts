// Shim mínimo do @hatch/space-sdk, só o que o actions.ts usa.
//
// No espaço Hatch, `defineAction` registra a action no worker e `Ctx`
// dá acesso ao banco gerenciado (`ctx.db()`) e à invalidação de queries.
// No standalone, o banco é um módulo próprio (./db) e não há worker:
// `defineAction` só devolve a spec, e `Ctx` existe só para tipagem —
// os handlers transformados não usam mais o `ctx`.
//
// A tipagem espelha a do SDK (ActionDefinition / ActionFactoryInput), para
// os handlers continuarem com `ctx` e `args` tipados pelo schema Zod.
import { z } from "zod";

export { z };

export interface Ctx {
  db: <T>() => unknown;
  invalidateQueries: () => void;
}

export interface ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}

export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: never) => Promise<unknown>;
  }
>;

export function defineAction<
  Req extends z.ZodType,
  Res extends z.ZodType,
>(spec: {
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return spec;
}
