import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Tool, ToolResult } from '@/core/plugin';
import { deletePlace, findPlace, listPlaces, placeKey, savePlace } from './places';

/** What the tools need from the device: the native module in the app, a fake in tests. */
export type OpenBackend = { open(uri: string, pkg: string | null): 'opened' | 'no_app' | 'blocked' | null };

export const NATIVE_OPEN: OpenBackend = { open: (uri, pkg) => EdjiAssistant?.openExternal?.(uri, pkg) ?? null };

export const OPEN_REPLIES = {
  unavailable: 'Abrir apps só funciona no app Android do Edji.',
  badUrl: 'Link inválido. Use um endereço completo começando com https://.',
  noApp: 'Nenhum app do aparelho abre isso.',
  blocked:
    'O Android não deixa o Edji abrir apps em segundo plano. Abra Permissões e libere “Abrir apps” (ou deixe o Edji como assistente padrão).',
  noQuery: 'Falta o que procurar.',
  noDestination: 'Falta o destino.',
  noName: 'Falta o nome do lugar (casa, trabalho...).',
  noAddress: 'Falta o endereço do lugar.',
} as const;

const MAPS = 'com.google.android.apps.maps';
const MODES = { driving: 'd', walking: 'w', bicycling: 'b', two_wheeler: 'l' } as const;
type Mode = keyof typeof MODES;
const fail = (reply: string): ToolResult => ({ ok: false, reply });
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** `https://...` only: no `intent:`, `file:` or `javascript:`, and no credentials in the address. */
export function webUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

/** A search page: on the store's own site when [site] is given (a domain), else the web. */
export function searchUrl(query: string, site?: string): string {
  const domain = site ? text(site).replace(/^https?:\/\//, '').replace(/\/.*$/, '') : '';
  const q = domain ? `${query} site:${domain}` : query;
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/** The route to [destination]: Maps' turn-by-turn screen, and the same trip as a web link where Maps is missing. */
export function routeUris(destination: string, mode: Mode): { nav: string; web: string } {
  const q = encodeURIComponent(destination);
  return {
    nav: `google.navigation:q=${q}&mode=${MODES[mode]}`,
    web: `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=${mode === 'two_wheeler' ? 'two-wheeler' : mode}`,
  };
}

function outcome(r: ReturnType<OpenBackend['open']>, done: string): ToolResult {
  if (r === null) return fail(OPEN_REPLIES.unavailable);
  if (r === 'blocked') return fail(OPEN_REPLIES.blocked);
  if (r === 'no_app') return fail(OPEN_REPLIES.noApp);
  return { ok: true, reply: done };
}

export function openTools(backend: OpenBackend = NATIVE_OPEN): Tool<any>[] {
  const url: Tool<{ url: string }> = {
    name: 'open.url',
    label: 'Abrir link',
    doing: 'Abrindo o link',
    description:
      'Abre um link https no navegador (ou no app que o trata) do aparelho. Use quando a pessoa pedir para abrir um site, página ou produto e você tiver o endereço. ' +
      'Para procurar algo numa loja ou site sem saber o endereço, use open__search.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'Endereço completo, começando com https://.' } }, required: ['url'] },
    async run(p) {
      const u = webUrl(text(p.url));
      if (!u) return fail(OPEN_REPLIES.badUrl);
      return outcome(backend.open(u.toString(), null), `Abri ${u.hostname}.`);
    },
  };

  const search: Tool<{ query: string; site?: string }> = {
    name: 'open.search',
    label: 'Procurar e abrir',
    doing: 'Abrindo a busca',
    description:
      'Abre no navegador uma busca. Com `site` (domínio da loja ou site, ex.: gsuplementos.com.br para a Growth Supplements) a busca fica só nele. ' +
      'Use para "procura X na loja Y e abre pra mim". O app só abre a página de resultados; não lê nem compara preços.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'O que procurar, ex.: maltodextrina.' },
        site: { type: 'string', description: 'Domínio onde procurar, sem https://, ex.: gsuplementos.com.br. Opcional.' },
      },
      required: ['query'],
    },
    async run(p) {
      const query = text(p.query);
      if (!query) return fail(OPEN_REPLIES.noQuery);
      return outcome(backend.open(searchUrl(query, p.site), null), `Abri a busca por “${query}”${p.site ? ` em ${text(p.site)}` : ''}.`);
    },
  };

  const navigate: Tool<{ destination: string; mode?: Mode }> = {
    name: 'open.navigate',
    label: 'Navegar até',
    doing: 'Abrindo a rota',
    description:
      'Abre o Google Maps com a rota até o destino, pronta para começar. `destination` é um lugar salvo (casa, trabalho...) ou um endereço/nome de local. ' +
      'Para "vamos pro trabalho", use destination "trabalho". Se o lugar não estiver salvo, a resposta diz; pergunte o endereço à pessoa (ou procure na memória) e guarde com open__save_place.',
    parameters: {
      type: 'object',
      properties: {
        destination: { type: 'string', description: 'Lugar salvo ("trabalho", "casa") ou endereço.' },
        mode: { type: 'string', enum: Object.keys(MODES), description: 'Meio de transporte. Padrão: driving.' },
      },
      required: ['destination'],
    },
    async run(p, ctx) {
      const wanted = text(p.destination);
      if (!wanted) return fail(OPEN_REPLIES.noDestination);
      const mode: Mode = p.mode && p.mode in MODES ? p.mode : 'driving';
      const saved = await findPlace(ctx.db, wanted);
      const key = placeKey(wanted);
      if (!saved && (key === 'casa' || key === 'trabalho')) {
        return fail(`Não tenho o endereço de “${key}” guardado. Pergunte à pessoa e guarde com open__save_place (name “${key}”), depois navegue.`);
      }
      const where = saved?.address ?? wanted;
      const { nav, web } = routeUris(where, mode);
      let r = backend.open(nav, MAPS);
      if (r === 'no_app') r = backend.open(web, null);
      return outcome(r, `Abri a rota até ${saved ? saved.name : where}.`);
    },
  };

  const save: Tool<{ name: string; address: string }> = {
    name: 'open.save_place',
    label: 'Guardar lugar',
    doing: 'Guardando o lugar',
    description:
      'Guarda (ou troca) o endereço de um lugar com nome, como casa ou trabalho, para o open__navigate usar. Só guarde o que a pessoa disse; o endereço fica no aparelho.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome do lugar: casa, trabalho, academia...' },
        address: { type: 'string', description: 'Endereço completo, como o Maps entende.' },
      },
      required: ['name', 'address'],
    },
    // A home or work address is personal data: the turn never becomes a memory fact.
    keepOutOfMemory: true,
    async run(p, ctx) {
      if (!text(p.name)) return fail(OPEN_REPLIES.noName);
      if (!text(p.address)) return fail(OPEN_REPLIES.noAddress);
      const place = await savePlace(ctx.db, p.name, p.address, Date.now());
      ctx.notifyChanged();
      return { ok: true, reply: `Guardei “${place.name}”. Agora é só pedir para ir até lá.` };
    },
  };

  const places: Tool<Record<string, never>> = {
    name: 'open.places',
    label: 'Lugares guardados',
    doing: 'Lendo os lugares',
    description: 'Lista os lugares com nome que a pessoa guardou (casa, trabalho...).',
    parameters: { type: 'object', properties: {} },
    readOnly: true,
    keepOutOfMemory: true,
    async run(_p, ctx) {
      const all = await listPlaces(ctx.db);
      return { ok: true, reply: all.length ? all.map((x) => `${x.name}: ${x.address}`).join('\n') : 'Nenhum lugar guardado ainda.' };
    },
  };

  const remove: Tool<{ name: string }> = {
    name: 'open.delete_place',
    label: 'Esquecer lugar',
    doing: 'Apagando o lugar',
    description: 'Apaga um lugar guardado.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    keepOutOfMemory: true,
    async run(p, ctx) {
      const ok = await deletePlace(ctx.db, text(p.name));
      if (ok) ctx.notifyChanged();
      return ok ? { ok, reply: 'Apaguei.' } : fail('Não achei esse lugar.');
    },
  };

  return [url, search, navigate, save, places, remove];
}
