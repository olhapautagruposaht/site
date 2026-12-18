import * as v from 'valibot';
import { findAngulo } from './editorial-angles';
import { isFormato } from './editorial-formats';

const texto = (limite: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(limite), v.regex(/^[^\u2013\u2014]+$/));
const resposta = v.picklist(['sim', 'nao', 'parcial', 'incerto']);
const preco = v.optional(v.pipe(v.number(), v.finite(), v.minValue(0)));

export const extras = {
  veredito: v.nullish(v.object({
    selo: v.picklist(['vale', 'espere', 'fuja']),
    motivo: texto(140),
  })),
  brasil: v.nullish(v.object({
    disponivel: resposta,
    portugues: resposta,
    preco_usd: preco,
    preco_brl_oficial: preco,
    observacao: v.optional(texto(280)),
  })),
  acoes: v.nullish(v.pipe(v.array(texto(180)), v.minLength(2), v.maxLength(3))),
};

export const camposEditoriais = v.object({
  ...extras,
  angulo: v.nullish(v.pipe(v.string(), v.check(id => !!findAngulo(id) || isFormato(id)))),
});
export type CamposEditoriais = v.InferOutput<typeof camposEditoriais>;
