import type {
  ChatReply,
  ChatRequest,
  DemoClient,
  DemoSample,
  DemoSchema,
  ExploreData,
  Inputs,
  Prediction,
} from "./types";

export type DemoErrorKind = "rate_limited" | "invalid_input" | "timeout" | "network" | "server";

export class DemoApiError extends Error {
  readonly kind: DemoErrorKind;
  readonly status?: number;

  constructor(kind: DemoErrorKind, message: string, status?: number) {
    super(message);
    this.name = "DemoApiError";
    this.kind = kind;
    this.status = status;
  }
}

export interface HttpClientOptions {
  /** Abort a request after this long. Covers a Lambda cold start with room to spare. */
  timeoutMs?: number;
  /** Wait before retrying a throttled (429) read once. Demo APIs use small burst limits. */
  retryDelayMs?: number;
  fetch?: typeof fetch;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function describeValidation(detail: unknown): string {
  if (Array.isArray(detail)) {
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => {
        const field = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : undefined;
        return field ? `${String(field)}: ${d.msg ?? "invalid"}` : (d.msg ?? "invalid");
      })
      .join("; ");
  }
  return typeof detail === "string" ? detail : "Some inputs are invalid.";
}

/** Throttled (429), or a likely cold start: our timeout, or a 503/504 from the gateway. */
function isRetryable(error: DemoApiError): boolean {
  return (
    error.kind === "rate_limited" ||
    error.kind === "timeout" ||
    (error.kind === "server" && (error.status === 503 || error.status === 504))
  );
}

export type Requester = <T>(path: string, init?: RequestInit) => Promise<T>;

/** The shared request logic: timeout, one retry for a throttled or cold-start read, and plain-language errors.
 * Used by every client in the kit. */
export function createRequester(apiUrl: string, options: HttpClientOptions = {}): Requester {
  const base = apiUrl.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 20_000;
  const retryDelayMs = options.retryDelayMs ?? 800;
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    try {
      return await attempt<T>(path, init);
    } catch (error) {
      // A read is safe to repeat once: when throttled, or when the first request after idle hit a
      // cold start (a 503/504 from the gateway, or our own timeout). Predictions are never
      // retried automatically.
      const isRead = !init?.method || init.method === "GET";
      if (isRead && error instanceof DemoApiError && isRetryable(error)) {
        await sleep(retryDelayMs);
        return attempt<T>(path, init);
      }
      throw error;
    }
  }

  async function attempt<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, { ...init, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new DemoApiError("timeout", "The model took too long to answer. Please try again.");
      }
      throw new DemoApiError("network", "Couldn't reach the model. Check your connection.");
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) return undefined as T;
    if (response.ok) return (await response.json()) as T;

    const body = (await response.json().catch(() => ({}))) as { detail?: unknown };
    if (response.status === 429) {
      throw new DemoApiError(
        "rate_limited",
        typeof body.detail === "string" && body.detail !== "Too many requests, please slow down."
          ? body.detail
          : "The demo is busy. Please wait a minute and try again.",
        429,
      );
    }
    if (response.status === 422 || response.status === 413) {
      throw new DemoApiError("invalid_input", describeValidation(body.detail), response.status);
    }
    // Services may explain 4xx/503 conditions in plain words (e.g. "uploads are deleted after an
    // hour"); show those, but never echo a 500's body.
    if (response.status < 500 || response.status === 503) {
      if (typeof body.detail === "string" && body.detail.length < 300) {
        throw new DemoApiError("server", body.detail, response.status);
      }
    }
    throw new DemoApiError(
      "server",
      "The model hit an error. Please try again shortly.",
      response.status,
    );
  }

  return request;
}

/** Client for a service implementing the ml-demo-kit/v1 contract at `apiUrl` (e.g. .../api/v1). */
export function createHttpClient(apiUrl: string, options: HttpClientOptions = {}): DemoClient {
  const request = createRequester(apiUrl, options);

  return {
    schema: () => request<DemoSchema>("/schema"),
    samples: () => request<DemoSample[]>("/samples"),
    explore: () => request<ExploreData>("/explore"),
    predict: (inputs: Inputs) =>
      request<Prediction>("/predict", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(inputs),
      }),
    chat: (req: ChatRequest) =>
      request<ChatReply>("/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      }),
  };
}

export interface MockData {
  schema: DemoSchema;
  samples: DemoSample[];
  explore: ExploreData;
  /** Return a prediction for any inputs (e.g. look up the closest sample). */
  predict?: (inputs: Inputs) => Prediction;
  /** Chat services: return a reply for a question (e.g. a recorded answer). */
  chat?: (req: ChatRequest) => ChatReply;
}

/** An in-memory client for tests, Storybook-style previews and mock-API dev modes. */
export function createMockClient(data: MockData, latencyMs = 150): DemoClient {
  // A mock that throws (e.g. "uploads need the live model") rejects, like a failed request.
  const later = <T>(value: () => T) =>
    new Promise<T>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(value());
        } catch (error) {
          reject(error);
        }
      }, latencyMs),
    );
  const missing = (name: string) => () => {
    throw new DemoApiError("server", `This demo doesn't support ${name}.`);
  };
  const predict = data.predict ?? missing("predictions");
  const chat = data.chat ?? missing("chat");
  return {
    schema: () => later(() => data.schema),
    samples: () => later(() => data.samples),
    explore: () => later(() => data.explore),
    predict: (inputs) => later(() => predict(inputs)),
    chat: (req) => later(() => chat(req)),
  };
}
