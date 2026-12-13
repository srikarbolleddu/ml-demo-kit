/**
 * The RAG lab API (ml-end-to-end-rag). Unlike the single-call ml-demo-kit/v1 contract, an
 * evaluation is a sequence of calls the client drives one question at a time:
 *   GET    {apiUrl}/schema                       -> RagSchema
 *   GET    {apiUrl}/samples                      -> RagSamples
 *   POST   {apiUrl}/documents (multipart "file") -> RagDocument
 *   POST   {apiUrl}/documents/{id}/testset       -> RagTestset
 *   POST   {apiUrl}/documents/{id}/evaluate      -> RagRow   (body: {config, question_index, generate})
 *   POST   {apiUrl}/documents/{id}/ask           -> RagRow   (body: {config, question})
 *   DELETE {apiUrl}/documents/{id}
 */

export interface RagOption {
  key: string;
  label: string;
}

export interface RagTypeInfo extends RagOption {
  summary: string;
  uses_llm: boolean;
}

export interface RagConfig {
  rag_type: string;
  db: string;
  chunking: string;
  embedder: string;
  k: number;
  synthesis: string;
}

export interface RagSchema {
  rag_types: RagTypeInfo[];
  vector_dbs: RagOption[];
  chunking: string[];
  embedders: RagOption[];
  synthesis: RagOption[];
  defaults: RagConfig;
  limits: {
    max_upload_mb: number;
    max_pages: number;
    max_chars: number;
    doc_ttl_minutes: number;
    max_top_k: number;
    testset_size: number;
  };
  llm_available: boolean;
}

export interface RagSampleDoc {
  id: string;
  slug: string;
  title: string;
  source: string;
  licence: string;
  kind: string;
}

/** Benchmark headline per RAG type (reports/metrics.json `summary`), on hand-written questions. */
export interface RagBenchmarkRow {
  hit_rate?: number | null;
  mrr?: number | null;
  context_precision?: number | null;
  context_chars?: number | null;
  retrieval_ms_p50?: number | null;
  llm_calls_per_question?: number | null;
  faithfulness?: number | null;
  relevance?: number | null;
  correctness?: number | null;
}

export interface RagSamples {
  samples: RagSampleDoc[];
  benchmark: { by_rag_type?: Record<string, RagBenchmarkRow> };
}

export interface RagDocument {
  id: string;
  name: string;
  chars: number;
  pages: number;
  sections: string[];
  /** Epoch seconds; null for sample documents. */
  expires_at: number | null;
  sample: boolean;
}

export interface RagTestItem {
  question: string;
  reference: string;
  quote: string;
  evidence: [number, number];
}

export interface RagTestset {
  source: "hand-written" | "llm-generated";
  items: RagTestItem[];
}

export interface RagSource {
  n: number;
  text: string;
  page: number;
  start: number;
  end: number;
  score: number;
}

export interface RagStep {
  name: string;
  ms: number;
  detail: string;
}

export interface RagRow {
  question: string;
  retrieval: {
    hit: boolean;
    reciprocal_rank: number;
    context_precision: number;
    context_recall: number;
    context_chars: number;
  } | null;
  retrieval_ms: number;
  answer: string | null;
  judge: {
    faithfulness: number | null;
    relevance: number | null;
    correctness: number | null;
    reason: string;
  } | null;
  llm_calls: number;
  llm_tokens: number;
  trace: { steps: RagStep[]; llm_calls: number; llm_tokens: number; total_ms: number };
  sources: RagSource[];
  index: Record<string, unknown>;
}

export interface RagLabClient {
  schema(): Promise<RagSchema>;
  samples(): Promise<RagSamples>;
  upload(file: File): Promise<RagDocument>;
  testset(docId: string): Promise<RagTestset>;
  evaluate(
    docId: string,
    config: RagConfig,
    questionIndex: number,
    generate: boolean,
  ): Promise<RagRow>;
  ask(docId: string, config: RagConfig, question: string): Promise<RagRow>;
  remove(docId: string): Promise<void>;
}
