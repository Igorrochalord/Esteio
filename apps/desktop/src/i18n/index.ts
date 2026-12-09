/**
 * Idiomas da interface. O texto em português (Brasil) é a própria chave: `t("Nova venda")`.
 * Inglês e espanhol ficam em `en.ts` e `es.ts`; texto sem tradução aparece em português.
 *
 * Trocar de idioma recarrega a tela (a sessão continua no núcleo), então textos definidos
 * fora de componentes (rótulos, colunas) também saem no idioma certo.
 * Moeda (R$) e o formato de datas e números continuam no padrão brasileiro.
 */
import en from "./en";
import es from "./es";

export type Lang = "pt-BR" | "en" | "es";
export type Dict = Record<string, string>;
type Vars = Record<string, string | number | null | undefined>;

export const LANGUAGES: { code: Lang; label: string }[] = [
  { code: "pt-BR", label: "Português (Brasil)" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
];

const STORAGE_KEY = "nucleo.lang";
const DICTS: Record<Lang, Dict | null> = { "pt-BR": null, en, es };

const isLang = (v: unknown): v is Lang => v === "pt-BR" || v === "en" || v === "es";

function initial(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // sem localStorage: segue o sistema
  }
  const sys = (typeof navigator !== "undefined" ? navigator.language : "").toLowerCase();
  if (sys.startsWith("en")) return "en";
  if (sys.startsWith("es")) return "es";
  return "pt-BR";
}

const current: Lang = initial();
if (typeof document !== "undefined") document.documentElement.lang = current;

export const getLanguage = (): Lang => current;

/** Já há um idioma escolhido neste computador? (senão, vale o do sistema) */
export function hasStoredLanguage(): boolean {
  try {
    return isLang(localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

/** Grava o idioma neste computador e recarrega a tela, se mudou. */
export function changeLanguage(next: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignora: vale só até fechar
  }
  if (next !== current) window.location.reload();
}

function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? "") : m));
}

/**
 * Traduz um texto da interface. Variáveis entre chaves: `t("Venda nº {n}", { n: 12 })`.
 * A chave é o texto em português, exatamente como aparece.
 */
export function t(text: string, vars?: Vars): string {
  const dict = DICTS[current];
  return fill(dict?.[text] ?? text, vars);
}

// ------------------------------------------------------------------ mensagens do núcleo

interface Pattern {
  re: RegExp;
  names: string[];
  translation: string;
}
let patterns: Pattern[] | null = null;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Chaves com `{variável}` viram padrões para casar as mensagens montadas no núcleo. */
function compile(dict: Dict): Pattern[] {
  const out: Pattern[] = [];
  for (const [key, translation] of Object.entries(dict)) {
    if (!/\{\w+\}/.test(key)) continue;
    const names: string[] = [];
    const src = key
      .split(/(\{\w+\})/)
      .map((part) => {
        const m = /^\{(\w+)\}$/.exec(part);
        if (!m) return escapeRe(part);
        names.push(m[1]);
        return "(.+?)";
      })
      .join("");
    out.push({ re: new RegExp(`^${src}$`, "s"), names, translation });
  }
  // padrões mais específicos (mais texto fixo) primeiro
  return out.sort((a, b) => b.re.source.length - a.re.source.length);
}

/**
 * Traduz uma mensagem vinda do núcleo (erros, avisos, nomes de serviços). Tenta o texto exato
 * e, se não houver, os modelos com variáveis ("Estoque insuficiente de {produto}: há {qtd}…").
 */
export function tMsg(message: string | null | undefined): string {
  if (!message) return message ?? "";
  return DICTS[current] ? translateMsg(message, 0) : message;
}

function translateMsg(message: string, depth: number): string {
  const dict = DICTS[current]!;
  const exact = dict[message];
  if (exact) return exact;
  // mensagens compostas do núcleo: "Informe o nome; CPF inválido"
  if (message.includes("; ")) {
    const parts = message.split("; ");
    const done = parts.map((part) => translateMsg(part, depth));
    if (done.some((d, i) => d !== parts[i])) return done.join("; ");
  }
  patterns ??= compile(dict);
  for (const p of patterns) {
    const m = p.re.exec(message);
    if (!m) continue;
    const vars: Vars = {};
    // o que vai dentro também pode ser texto do núcleo ("1 min e 30 s")
    p.names.forEach((n, i) => (vars[n] = depth < 1 ? translateMsg(m[i + 1], depth + 1) : m[i + 1]));
    return fill(p.translation, vars);
  }
  return message;
}

/** Traduz todos os valores de um mapa de rótulos (`{ pago: "Pago", … }`). */
export function tr<T extends Record<string, string>>(labels: T): T {
  return Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, t(v)])) as T;
}

/** Localidade para nomes de mês e dia da semana (números e datas curtas seguem o padrão brasileiro). */
export const uiLocale = (): string => (current === "en" ? "en-US" : current);
