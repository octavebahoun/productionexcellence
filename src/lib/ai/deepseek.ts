/**
 * Client DeepSeek.
 *
 * L'API est compatible OpenAI, mais deux particularités méritent d'être
 * traitées ici plutôt que dans chaque appelant :
 *
 * - Les modèles v4 raisonnent avant de répondre, et ce raisonnement consomme
 *   `max_tokens`. Sa longueur varie fortement d'un appel à l'autre : mesuré
 *   entre 146 et 413 tokens sur un prompt identique. Une enveloppe serrée
 *   passe donc la plupart du temps puis échoue sans raison apparente, en
 *   renvoyant un contenu vide. L'API accepte au moins 65536 : mieux vaut voir
 *   large, puisque seuls les tokens réellement produits sont facturés.
 * - Le modèle enrobe volontiers son JSON dans un bloc de code Markdown.
 */

const DEFAULT_ENDPOINT = "https://api.deepseek.com";

/** Le modèle rapide suffit pour de la rédaction courte ; « pro » coûte plus cher. */
export const DEFAULT_MODEL = "deepseek-v4-flash";

function readKey(): string | null {
  // DEEPSEEK_URL porte historiquement la clé dans ce projet — on accepte les
  // deux noms plutôt que d'imposer un renommage du .env.
  for (const name of ["DEEPSEEK_API_KEY", "DEEPSEEK_KEY", "DEEPSEEK_URL"]) {
    const value = process.env[name];
    if (value && value.startsWith("sk-")) return value;
  }
  return null;
}

function readEndpoint(): string {
  for (const name of ["DEEPSEEK_BASE_URL", "DEEPSEEK_ENDPOINT", "DEEPSEEK_URL"]) {
    const value = process.env[name];
    // Une valeur qui commence par sk- est une clé, pas une adresse.
    if (value && /^https?:\/\//.test(value)) return value.replace(/\/$/, "");
  }
  return DEFAULT_ENDPOINT;
}

export function isConfigured(): boolean {
  return readKey() !== null;
}

/**
 * Enveloppe par défaut : large à dessein.
 *
 * `max_tokens` est un plafond, pas une réservation — on ne paie que ce qui
 * est produit. Le serrer n'économise rien et expose aux échecs intermittents
 * décrits plus haut.
 */
export const DEFAULT_MAX_TOKENS = 16000;

export interface ChatOptions {
  system?: string;
  user: string;
  /** Enveloppe totale, raisonnement compris. Voir DEFAULT_MAX_TOKENS. */
  maxTokens?: number;
  temperature?: number;
  model?: string;
  signal?: AbortSignal;
}

export interface ChatResult {
  ok: boolean;
  content?: string;
  error?: string;
  usage?: { prompt: number; completion: number; total: number };
}

/**
 * Un appel, avec reprise si l'enveloppe a été épuisée par le raisonnement.
 *
 * Le modèle raisonne parfois deux à trois fois plus que d'ordinaire sur un
 * prompt identique : plutôt que de renvoyer un échec au CM, on réessaie une
 * fois au double. Une seule reprise — au-delà, le problème n'est pas la taille.
 */
export async function chat(opts: ChatOptions): Promise<ChatResult> {
  const first = await callOnce(opts);
  if (first.ok) return first;

  const exhausted = first.error?.includes("Enveloppe épuisée") || first.error?.includes("tronquée");
  if (!exhausted) return first;

  const doubled = (opts.maxTokens ?? DEFAULT_MAX_TOKENS) * 2;
  return callOnce({ ...opts, maxTokens: doubled });
}

async function callOnce(opts: ChatOptions): Promise<ChatResult> {
  const key = readKey();
  if (!key) {
    return {
      ok: false,
      error: "Clé DeepSeek absente — renseigner DEEPSEEK_API_KEY dans .env",
    };
  }

  const messages: Array<{ role: string; content: string }> = [];
  if (opts.system) messages.push({ role: "system", content: opts.system });
  messages.push({ role: "user", content: opts.user });

  try {
    const response = await fetch(`${readEndpoint()}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: opts.model ?? DEFAULT_MODEL,
        messages,
        // Le raisonnement consomme cette enveloppe : voir l'en-tête du fichier.
        max_tokens: opts.maxTokens ?? DEFAULT_MAX_TOKENS,
        temperature: opts.temperature ?? 0.7,
      }),
      signal: opts.signal,
    });

    if (!response.ok) {
      const body = await response.text();
      return { ok: false, error: `DeepSeek ${response.status} — ${body.slice(0, 200)}` };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    };

    const choice = data.choices?.[0];
    const content = choice?.message?.content;

    if (!content) {
      // Le raisonnement consomme l'enveloppe avant que la réponse commence :
      // le symptôme est un contenu vide avec finish_reason « length ».
      const reasoning = data.usage?.completion_tokens ?? 0;
      return {
        ok: false,
        error:
          choice?.finish_reason === "length"
            ? `Enveloppe épuisée par le raisonnement (${reasoning} tokens) — augmenter maxTokens`
            : `Réponse vide (finish_reason: ${choice?.finish_reason ?? "inconnu"})`,
        usage: data.usage && {
          prompt: data.usage.prompt_tokens,
          completion: data.usage.completion_tokens,
          total: data.usage.total_tokens,
        },
      };
    }

    if (choice?.finish_reason === "length") {
      return { ok: false, error: "Réponse tronquée — augmenter maxTokens" };
    }

    return {
      ok: true,
      content,
      usage: data.usage && {
        prompt: data.usage.prompt_tokens,
        completion: data.usage.completion_tokens,
        total: data.usage.total_tokens,
      },
    };
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      return { ok: false, error: "Requête interrompue" };
    }
    return { ok: false, error: e instanceof Error ? e.message : "DeepSeek injoignable" };
  }
}

/**
 * Extrait le premier objet JSON d'une réponse.
 *
 * Le modèle enrobe souvent son JSON dans ```json … ``` ou le fait précéder
 * d'une phrase. On cherche donc l'objet le plus englobant plutôt que de
 * parser la réponse brute.
 */
export function extractJson<T>(raw: string): T | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : raw).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Repli : du premier { à la dernière }.
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}
