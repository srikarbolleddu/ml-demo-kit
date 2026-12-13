import { createRequester, DemoApiError, type HttpClientOptions } from "../client";
import type {
  RagConfig,
  RagDocument,
  RagLabClient,
  RagRow,
  RagSamples,
  RagSchema,
  RagTestset,
} from "./types";

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const docPath = (id: string) => `/documents/${encodeURIComponent(id)}`;

/** Client for an ml-end-to-end-rag API at `apiUrl` (e.g. https://…/api/v1). Uploads and
 * LLM-heavy steps get a longer timeout than the kit's default. */
export function createRagHttpClient(apiUrl: string, options: HttpClientOptions = {}): RagLabClient {
  const request = createRequester(apiUrl, { timeoutMs: 30_000, ...options });
  return {
    schema: () => request<RagSchema>("/schema"),
    samples: () => request<RagSamples>("/samples"),
    upload: (file) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return request<RagDocument>("/documents", { method: "POST", body: form });
    },
    testset: (id) => request<RagTestset>(`${docPath(id)}/testset`, { method: "POST" }),
    evaluate: (id, config, questionIndex, generate) =>
      request<RagRow>(
        `${docPath(id)}/evaluate`,
        json({ config, question_index: questionIndex, generate }),
      ),
    ask: (id, config, question) =>
      request<RagRow>(`${docPath(id)}/ask`, json({ config, question })),
    remove: (id) => request<void>(docPath(id), { method: "DELETE" }),
  };
}

/** Recorded API responses for the sample documents (see ml-end-to-end-rag's
 * scripts/export_web_fixture.py). `rows` maps `${docId}|${configKey(config)}|${index}` to a row. */
export interface RagFixture {
  schema: RagSchema;
  samples: RagSamples;
  documents: Record<string, RagDocument>;
  testsets: Record<string, RagTestset>;
  rows: Record<string, RagRow>;
  /** Recorded answers for the Ask tab: `${docId}|${question}`. */
  answers: Record<string, RagRow>;
}

export function configKey(config: RagConfig): string {
  return [config.rag_type, config.db, config.chunking, config.embedder, config.k].join(",");
}

/** Replays a fixture: the demo works offline and in mock mode, for the recorded configurations. */
export function createRagReplayClient(fixture: RagFixture, latencyMs = 120): RagLabClient {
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
  const live = (what: string) =>
    new DemoApiError(
      "server",
      `This preview replays recorded results; ${what} needs the live API.`,
    );
  return {
    schema: () => later(() => ({ ...fixture.schema, llm_available: false })),
    samples: () => later(() => fixture.samples),
    upload: () =>
      later<RagDocument>(() => {
        throw live("uploading a document");
      }),
    testset: (id) =>
      later(() => {
        const set = fixture.testsets[id];
        if (!set) throw live("this document");
        return set;
      }),
    evaluate: (id, config, index) =>
      later(() => {
        const row = fixture.rows[`${id}|${configKey(config)}|${index}`];
        if (!row) throw live("this combination of options");
        return row;
      }),
    ask: (id, _config, question) =>
      later(() => {
        const row = fixture.answers[`${id}|${question}`];
        if (!row) throw live("asking a new question (try a suggested one)");
        return row;
      }),
    remove: () => later(() => undefined),
  };
}
