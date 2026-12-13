import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { formatValue } from "../format";
import { useLoad } from "../hooks";
import { createRagHttpClient } from "../rag/client";
import type {
  RagBenchmarkRow,
  RagConfig,
  RagDocument,
  RagLabClient,
  RagRow,
  RagSamples,
  RagSchema,
  RagTestset,
} from "../rag/types";
import { FormattedAnswer } from "./ChatDemo";
import { ErrorNotice, Loading } from "./Status";

export interface RagLabDemoProps {
  /** Base URL of an ml-end-to-end-rag API, e.g. https://api.example.com/api/v1 */
  apiUrl?: string;
  /** Or any RagLabClient (e.g. createRagReplayClient) – takes precedence over apiUrl. */
  client?: RagLabClient;
  className?: string;
  /** Called after every finished evaluation run. */
  onRun?: (run: RagRun) => void;
}

export interface RagRun {
  id: number;
  document: string;
  config: RagConfig;
  generate: boolean;
  testset: RagTestset["source"];
  rows: RagRow[];
  summary: RunSummary;
}

export interface RunSummary {
  questions: number;
  hit_rate: number | null;
  mrr: number | null;
  context_precision: number | null;
  context_recall: number | null;
  faithfulness: number | null;
  relevance: number | null;
  correctness: number | null;
  retrieval_ms_p50: number | null;
  llm_calls: number | null;
  context_chars: number | null;
}

type Setup = { schema: RagSchema; samples: RagSamples };
type Selected = { doc: RagDocument; label: string };

function useRagClient(apiUrl?: string, client?: RagLabClient): RagLabClient {
  return useMemo(() => {
    if (client) return client;
    if (!apiUrl) throw new Error("ml-demo-kit: pass either `apiUrl` or `client`.");
    return createRagHttpClient(apiUrl);
  }, [apiUrl, client]);
}

export function RagLabDemo({ apiUrl, client: given, className, onRun }: RagLabDemoProps) {
  const client = useRagClient(apiUrl, given);
  const [setup, retry] = useLoad<Setup>(async () => {
    const schema = await client.schema();
    const samples = await client.samples();
    return { schema, samples };
  }, [client]);
  return (
    <section className={["mdk-root", "mdk-rag", className].filter(Boolean).join(" ")}>
      {setup.status === "loading" && <Loading label="Loading the RAG lab…" />}
      {setup.status === "error" && <ErrorNotice error={setup.error} onRetry={retry} />}
      {setup.status === "ready" && (
        <Lab
          client={client}
          schema={setup.data.schema}
          samples={setup.data.samples}
          onRun={onRun}
        />
      )}
    </section>
  );
}

function Lab({
  client,
  schema,
  samples,
  onRun,
}: {
  client: RagLabClient;
  schema: RagSchema;
  samples: RagSamples;
  onRun?: (run: RagRun) => void;
}) {
  const [selected, setSelected] = useState<Selected | null>(() => {
    const first = samples.samples[0];
    return first ? { doc: sampleDoc(first.id, first.title), label: first.title } : null;
  });
  const [config, setConfig] = useState<RagConfig>(schema.defaults);
  const [generate, setGenerate] = useState(schema.llm_available);
  const [tab, setTab] = useState<"evaluate" | "ask">("evaluate");
  const [runs, setRuns] = useState<RagRun[]>([]);
  const tabsId = useId();

  const addRun = (run: RagRun) => {
    setRuns((prev) => [...prev, run]);
    onRun?.(run);
  };

  return (
    <>
      <DocumentPicker
        client={client}
        schema={schema}
        samples={samples}
        selected={selected}
        onSelect={setSelected}
      />
      <ConfigPanel
        schema={schema}
        config={config}
        onChange={setConfig}
        generate={generate}
        onGenerate={setGenerate}
      />

      <div className="mdk-tabs" role="tablist" aria-label="Lab mode">
        {(["evaluate", "ask"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`${tabsId}-${t}`}
            aria-selected={tab === t}
            aria-controls={`${tabsId}-${t}-panel`}
            className={`mdk-tab${tab === t ? " mdk-tab--active" : ""}`}
            onClick={() => setTab(t)}
          >
            {t === "evaluate" ? "Evaluate" : "Ask a question"}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${tabsId}-${tab}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
        {!selected ? (
          <p className="mdk-muted">Pick a sample or upload a document first.</p>
        ) : tab === "evaluate" ? (
          <Evaluate
            key={selected.doc.id}
            client={client}
            schema={schema}
            selected={selected}
            config={config}
            generate={generate}
            onRun={addRun}
          />
        ) : (
          <Ask key={selected.doc.id} client={client} selected={selected} config={config} />
        )}
      </div>

      {runs.length > 0 && <Comparison runs={runs} schema={schema} onClear={() => setRuns([])} />}
      {selected?.doc.sample && samples.benchmark.by_rag_type && (
        <Benchmark schema={schema} rows={samples.benchmark.by_rag_type} />
      )}
    </>
  );
}

function sampleDoc(id: string, title: string): RagDocument {
  return { id, name: title, chars: 0, pages: 0, sections: [], expires_at: null, sample: true };
}

// --- 1. Document ---------------------------------------------------------------------------------

function DocumentPicker({
  client,
  schema,
  samples,
  selected,
  onSelect,
}: {
  client: RagLabClient;
  schema: RagSchema;
  samples: RagSamples;
  selected: Selected | null;
  onSelect: (s: Selected | null) => void;
}) {
  const fileId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [uploaded, setUploaded] = useState<RagDocument | null>(null);
  const limits = schema.limits;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > limits.max_upload_mb * 1024 * 1024) {
      setError(new Error(`That file is over ${limits.max_upload_mb} MB.`));
      return;
    }
    setUploading(true);
    try {
      const doc = await client.upload(file);
      setUploaded(doc);
      onSelect({ doc, label: doc.name });
    } catch (e) {
      setError(e);
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    if (!uploaded) return;
    await client.remove(uploaded.id).catch(() => undefined);
    setUploaded(null);
    const first = samples.samples[0];
    onSelect(first ? { doc: sampleDoc(first.id, first.title), label: first.title } : null);
  };

  return (
    <fieldset className="mdk-fieldset mdk-rag-docs">
      <legend className="mdk-legend">1. Document</legend>
      <div className="mdk-doc-options" role="radiogroup" aria-label="Document">
        {samples.samples.map((s) => (
          <label key={s.id} className="mdk-doc-option">
            <input
              type="radio"
              name="mdk-doc"
              checked={selected?.doc.id === s.id}
              onChange={() => onSelect({ doc: sampleDoc(s.id, s.title), label: s.title })}
            />
            <span>
              <span className="mdk-doc-option__title">{s.title}</span>
              <span className="mdk-help">{s.kind}</span>
            </span>
          </label>
        ))}
        {uploaded && (
          <label className="mdk-doc-option">
            <input
              type="radio"
              name="mdk-doc"
              checked={selected?.doc.id === uploaded.id}
              onChange={() => onSelect({ doc: uploaded, label: uploaded.name })}
            />
            <span>
              <span className="mdk-doc-option__title">{uploaded.name}</span>
              <span className="mdk-help">
                {uploaded.pages} page{uploaded.pages === 1 ? "" : "s"} ·{" "}
                {formatValue(uploaded.chars, "integer")} characters · {uploaded.sections.length}{" "}
                sections
              </span>
            </span>
          </label>
        )}
      </div>

      <div className="mdk-upload">
        <label htmlFor={fileId} className="mdk-label">
          Or upload your own (PDF, TXT or Markdown, up to {limits.max_upload_mb} MB /{" "}
          {limits.max_pages} pages)
        </label>
        <input
          id={fileId}
          type="file"
          accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
          disabled={uploading}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="mdk-help" role="note">
          Uploads are deleted after {limits.doc_ttl_minutes} minutes. Don&apos;t upload anything
          private or confidential.
        </p>
        {uploading && <Loading label="Reading and indexing your document…" />}
        {error != null && <ErrorNotice error={error} />}
        {uploaded && (
          <button
            type="button"
            className="mdk-button mdk-button--ghost"
            onClick={() => void remove()}
          >
            Delete my document now
          </button>
        )}
      </div>
    </fieldset>
  );
}

// --- 2. Options -------------------------------------------------------------------------------

function ConfigPanel({
  schema,
  config,
  onChange,
  generate,
  onGenerate,
}: {
  schema: RagSchema;
  config: RagConfig;
  onChange: (c: RagConfig) => void;
  generate: boolean;
  onGenerate: (g: boolean) => void;
}) {
  const ids = useId();
  const type = schema.rag_types.find((t) => t.key === config.rag_type);
  const set = <K extends keyof RagConfig>(key: K, value: RagConfig[K]) =>
    onChange({ ...config, [key]: value });

  return (
    <fieldset className="mdk-fieldset">
      <legend className="mdk-legend">2. Options</legend>
      <div className="mdk-grid">
        <div className="mdk-field">
          <label className="mdk-label" htmlFor={`${ids}-type`}>
            RAG type
          </label>
          <select
            id={`${ids}-type`}
            className="mdk-input"
            value={config.rag_type}
            onChange={(e) => set("rag_type", e.target.value)}
          >
            {schema.rag_types.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
                {t.uses_llm ? " (uses LLM)" : ""}
              </option>
            ))}
          </select>
        </div>
        <Select
          id={`${ids}-db`}
          label="Vector database"
          value={config.db}
          options={schema.vector_dbs}
          onChange={(v) => set("db", v)}
        />
        <Select
          id={`${ids}-chunk`}
          label="Chunking"
          value={config.chunking}
          options={schema.chunking.map((c) => ({ key: c, label: capitalise(c) }))}
          onChange={(v) => set("chunking", v)}
        />
        <Select
          id={`${ids}-emb`}
          label="Embedding model"
          value={config.embedder}
          options={schema.embedders}
          onChange={(v) => set("embedder", v)}
        />
        <div className="mdk-field">
          <label className="mdk-label" htmlFor={`${ids}-k`}>
            Passages retrieved (k)
          </label>
          <input
            id={`${ids}-k`}
            className="mdk-input mdk-number"
            type="number"
            min={1}
            max={schema.limits.max_top_k}
            value={config.k}
            onChange={(e) =>
              set("k", Math.min(Math.max(Number(e.target.value) || 1, 1), schema.limits.max_top_k))
            }
          />
        </div>
        <Select
          id={`${ids}-syn`}
          label="Answer strategy"
          value={config.synthesis}
          options={schema.synthesis}
          onChange={(v) => set("synthesis", v)}
        />
      </div>
      {type && (
        <p className="mdk-help">
          <strong>{type.label}:</strong> {type.summary}
        </p>
      )}
      <label className="mdk-check">
        <input
          type="checkbox"
          checked={generate}
          disabled={!schema.llm_available}
          onChange={(e) => onGenerate(e.target.checked)}
        />
        <span>
          Also write and grade answers (faithfulness, relevance, correctness)
          {!schema.llm_available && (
            <span className="mdk-muted"> — the language model isn&apos;t available right now</span>
          )}
        </span>
      </label>
    </fieldset>
  );
}

function Select({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: { key: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="mdk-field">
      <label className="mdk-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="mdk-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// --- 3. Evaluate --------------------------------------------------------------------------------

function Evaluate({
  client,
  schema,
  selected,
  config,
  generate,
  onRun,
}: {
  client: RagLabClient;
  schema: RagSchema;
  selected: Selected;
  config: RagConfig;
  generate: boolean;
  onRun: (run: RagRun) => void;
}) {
  const [testset, setTestset] = useState<RagTestset | null>(null);
  const [rows, setRows] = useState<RagRow[]>([]);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState("");
  const [error, setError] = useState<unknown>(null);
  const cancelled = useRef(false);
  const nextRunId = useRef(1);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
      cancelled.current = true;
    },
    [],
  );

  const run = async () => {
    setError(null);
    setRows([]);
    setRunning(true);
    cancelled.current = false;
    try {
      let set = testset;
      if (!set) {
        setPhase(
          selected.doc.sample
            ? "Loading the test questions…"
            : "Writing test questions from your document…",
        );
        set = await client.testset(selected.doc.id);
        if (!live.current) return;
        setTestset(set);
      }
      const done: RagRow[] = [];
      for (let i = 0; i < set.items.length; i++) {
        if (cancelled.current) break;
        setPhase(`Question ${i + 1} of ${set.items.length}`);
        const row = await client.evaluate(selected.doc.id, config, i, generate);
        if (!live.current) return;
        done.push(row);
        setRows([...done]);
      }
      if (done.length > 0) {
        onRun({
          id: nextRunId.current++,
          document: selected.label,
          config,
          generate,
          testset: set.source,
          rows: done,
          summary: summarise(done),
        });
      }
    } catch (e) {
      if (live.current) setError(e);
    } finally {
      if (live.current) {
        setRunning(false);
        setPhase("");
      }
    }
  };

  const total = testset?.items.length ?? schema.limits.testset_size;
  const summary = rows.length > 0 ? summarise(rows) : null;

  return (
    <div className="mdk-rag-panel">
      <div className="mdk-actions">
        <button type="button" className="mdk-button" disabled={running} onClick={() => void run()}>
          {running ? "Running…" : `Run evaluation (${total} questions)`}
        </button>
        {running && (
          <button
            type="button"
            className="mdk-button mdk-button--ghost"
            onClick={() => (cancelled.current = true)}
          >
            Stop
          </button>
        )}
      </div>
      {testset && (
        <p className="mdk-help" role="note">
          {testset.source === "hand-written"
            ? "Hand-written test questions in everyday words, each with a located evidence quote."
            : "Test questions written by the LLM from your document. They reuse its wording, so scores here run higher than with real users' questions."}
        </p>
      )}
      {running && (
        <div className="mdk-progress" role="status" aria-live="polite">
          <span>{phase}</span>
          <progress max={total} value={rows.length} aria-label="Evaluation progress" />
        </div>
      )}
      {error != null && (
        <ErrorNotice error={error} onRetry={running ? undefined : () => void run()} />
      )}
      {summary && <MetricCards summary={summary} />}
      {rows.length > 0 && <QuestionTable rows={rows} />}
    </div>
  );
}

const pct = (v: number | null | undefined) => (v == null ? "–" : formatValue(v, "percent"));
const num = (v: number | null | undefined, digits = 2) =>
  v == null ? "–" : Number(v.toFixed(digits)).toLocaleString("en-US");

function MetricCards({ summary }: { summary: RunSummary }) {
  const cards: [string, string, string][] = [
    ["Hit rate", pct(summary.hit_rate), "Questions where a retrieved passage holds the evidence"],
    ["MRR", num(summary.mrr), "1 / rank of the first passage with the evidence, averaged"],
    [
      "Context precision",
      pct(summary.context_precision),
      "Share of retrieved passages that touch the evidence",
    ],
    [
      "Context recall",
      pct(summary.context_recall),
      "Share of the evidence covered by retrieved text",
    ],
    [
      "Faithfulness",
      pct(summary.faithfulness),
      "Answer claims supported by the passages (LLM judge)",
    ],
    ["Answer relevance", pct(summary.relevance), "Answer addresses the question (LLM judge)"],
    ["Correctness", pct(summary.correctness), "Answer agrees with the reference (LLM judge)"],
    [
      "Retrieval time (p50)",
      summary.retrieval_ms_p50 == null ? "–" : `${num(summary.retrieval_ms_p50, 0)} ms`,
      "Median time to retrieve, including any LLM steps",
    ],
    ["LLM calls / question", num(summary.llm_calls, 1), "Retrieval and answering combined"],
    [
      "Context size",
      summary.context_chars == null
        ? "–"
        : `${formatValue(summary.context_chars, "integer")} chars`,
      "Text sent to the LLM per question",
    ],
  ];
  return (
    <dl
      className="mdk-headline mdk-metrics"
      aria-label={`Results over ${summary.questions} questions`}
    >
      {cards.map(([label, value, help]) => (
        <div key={label} className="mdk-stat" title={help}>
          <dt className="mdk-label">{label}</dt>
          <dd className="mdk-stat__value">{value}</dd>
          <dd className="mdk-help">{help}</dd>
        </div>
      ))}
    </dl>
  );
}

function QuestionTable({ rows }: { rows: RagRow[] }) {
  return (
    <div className="mdk-table-wrap">
      <table className="mdk-table">
        <caption className="mdk-label">Per question</caption>
        <thead>
          <tr>
            <th scope="col">Question</th>
            <th scope="col">Evidence found</th>
            <th scope="col">Rank</th>
            <th scope="col">Faithful</th>
            <th scope="col">Time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const r = row.retrieval;
            const rank = r && r.reciprocal_rank > 0 ? Math.round(1 / r.reciprocal_rank) : null;
            return (
              <tr key={i}>
                <td>
                  <details>
                    <summary>{row.question}</summary>
                    <Sources row={row} />
                  </details>
                </td>
                <td className={r?.hit ? "mdk-cell--good" : "mdk-cell--bad"}>
                  {r?.hit ? "Yes" : "No"}
                </td>
                <td>{rank ?? "–"}</td>
                <td>{pct(row.judge?.faithfulness)}</td>
                <td>{num(row.retrieval_ms, 0)} ms</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function summarise(rows: RagRow[]): RunSummary {
  const mean = (values: (number | null | undefined)[]) => {
    const real = values.filter((v): v is number => typeof v === "number");
    return real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
  };
  const times = rows.map((r) => r.retrieval_ms).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median =
    times.length === 0
      ? null
      : times.length % 2
        ? (times[mid] ?? null)
        : ((times[mid - 1] ?? 0) + (times[mid] ?? 0)) / 2;
  return {
    questions: rows.length,
    hit_rate: mean(rows.map((r) => (r.retrieval ? Number(r.retrieval.hit) : null))),
    mrr: mean(rows.map((r) => r.retrieval?.reciprocal_rank)),
    context_precision: mean(rows.map((r) => r.retrieval?.context_precision)),
    context_recall: mean(rows.map((r) => r.retrieval?.context_recall)),
    faithfulness: mean(rows.map((r) => r.judge?.faithfulness)),
    relevance: mean(rows.map((r) => r.judge?.relevance)),
    correctness: mean(rows.map((r) => r.judge?.correctness)),
    retrieval_ms_p50: median,
    llm_calls: mean(rows.map((r) => r.llm_calls)),
    context_chars: mean(rows.map((r) => r.retrieval?.context_chars)),
  };
}

// --- 4. Ask ------------------------------------------------------------------------------------

function Ask({
  client,
  selected,
  config,
}: {
  client: RagLabClient;
  selected: Selected;
  config: RagConfig;
}) {
  const inputId = useId();
  const [question, setQuestion] = useState("");
  const [row, setRow] = useState<RagRow | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    if (selected.doc.sample) {
      client.testset(selected.doc.id).then(
        (set) => live && setSuggestions(set.items.slice(0, 4).map((i) => i.question)),
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, [client, selected.doc.id, selected.doc.sample]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (q.length < 3 || pending) return;
    setQuestion(q);
    setPending(true);
    setError(null);
    try {
      setRow(await client.ask(selected.doc.id, config, q));
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(question);
  };

  return (
    <div className="mdk-rag-panel">
      {suggestions.length > 0 && (
        <div className="mdk-chips" role="group" aria-label="Suggested questions">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              className="mdk-chip"
              disabled={pending}
              onClick={() => void ask(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <form className="mdk-chat-form" onSubmit={submit}>
        <label htmlFor={inputId} className="mdk-visually-hidden">
          Your question about {selected.label}
        </label>
        <input
          id={inputId}
          className="mdk-input"
          maxLength={500}
          placeholder={`Ask about ${selected.label}`}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="submit"
          className="mdk-button"
          disabled={pending || question.trim().length < 3}
        >
          {pending ? "Asking…" : "Ask"}
        </button>
      </form>
      {pending && <Loading label="Retrieving and answering…" />}
      {error != null && <ErrorNotice error={error} />}
      {row && !pending && (
        <div className="mdk-reply" aria-live="polite">
          {row.answer ? (
            <FormattedAnswer text={row.answer} sourceId={(n) => `mdk-rag-src-${n}`} />
          ) : (
            <p className="mdk-help">
              The language model isn&apos;t available right now, so here are the passages it would
              have answered from.
            </p>
          )}
          {row.judge && (
            <p className="mdk-help">
              Judge: faithfulness {pct(row.judge.faithfulness)}, relevance{" "}
              {pct(row.judge.relevance)}
              {row.judge.reason ? ` — ${row.judge.reason}` : ""}
            </p>
          )}
          <Sources row={row} anchors />
          <TraceList row={row} />
        </div>
      )}
    </div>
  );
}

function Sources({ row, anchors }: { row: RagRow; anchors?: boolean }) {
  return (
    <ol className="mdk-sources__list" aria-label="Retrieved passages">
      {row.sources.map((s) => (
        <li key={s.n} id={anchors ? `mdk-rag-src-${s.n}` : undefined} className="mdk-source">
          <span className="mdk-label">
            [{s.n}] page {s.page} · score {num(s.score, 3)}
          </span>
          <span className="mdk-help mdk-passage">
            {readable(s.text.length > 600 ? `${s.text.slice(0, 600)}…` : s.text)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Join lines wrapped by the source file; keep paragraph breaks. */
function readable(text: string): string {
  return text.replace(/([^\n])\n(?!\n)/g, "$1 ");
}

function TraceList({ row }: { row: RagRow }) {
  return (
    <details className="mdk-trace">
      <summary className="mdk-label">
        Pipeline: {row.trace.steps.length} steps, {num(row.trace.total_ms, 0)} ms, {row.llm_calls}{" "}
        LLM call{row.llm_calls === 1 ? "" : "s"}, {formatValue(row.llm_tokens, "integer")} tokens
      </summary>
      <ol>
        {row.trace.steps.map((step, i) => (
          <li key={i}>
            <span>{step.name}</span>
            {step.detail && <span className="mdk-muted"> ({step.detail})</span>}
            <span className="mdk-mono"> {num(step.ms, 1)} ms</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

// --- Comparison and benchmark ------------------------------------------------------------------

function label(schema: RagSchema, config: RagConfig): string {
  const type = schema.rag_types.find((t) => t.key === config.rag_type)?.label ?? config.rag_type;
  const db = schema.vector_dbs.find((d) => d.key === config.db)?.label.split(" ")[0] ?? config.db;
  return `${type} · ${db} · ${config.chunking} · ${config.embedder} · k=${config.k}`;
}

function Comparison({
  runs,
  schema,
  onClear,
}: {
  runs: RagRun[];
  schema: RagSchema;
  onClear: () => void;
}) {
  const best = (pick: (s: RunSummary) => number | null, low = false) => {
    const values = runs.map((r) => pick(r.summary)).filter((v): v is number => v != null);
    if (!values.length) return null;
    return low ? Math.min(...values) : Math.max(...values);
  };
  const top = {
    hit: best((s) => s.hit_rate),
    mrr: best((s) => s.mrr),
    faith: best((s) => s.faithfulness),
    ms: best((s) => s.retrieval_ms_p50, true),
  };
  const cls = (value: number | null, target: number | null) =>
    value != null && target != null && value === target && runs.length > 1
      ? "mdk-cell--good"
      : undefined;
  return (
    <section className="mdk-rag-compare" aria-label="Comparison of runs">
      <div className="mdk-actions">
        <h4 className="mdk-subtitle">Your runs, side by side</h4>
        <button type="button" className="mdk-button mdk-button--ghost" onClick={onClear}>
          Clear
        </button>
      </div>
      <div className="mdk-table-wrap">
        <table className="mdk-table">
          <thead>
            <tr>
              <th scope="col">Document</th>
              <th scope="col">Configuration</th>
              <th scope="col">Hit rate</th>
              <th scope="col">MRR</th>
              <th scope="col">Faithfulness</th>
              <th scope="col">p50 time</th>
              <th scope="col">LLM calls</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td>{run.document}</td>
                <td>{label(schema, run.config)}</td>
                <td className={cls(run.summary.hit_rate, top.hit)}>{pct(run.summary.hit_rate)}</td>
                <td className={cls(run.summary.mrr, top.mrr)}>{num(run.summary.mrr)}</td>
                <td className={cls(run.summary.faithfulness, top.faith)}>
                  {pct(run.summary.faithfulness)}
                </td>
                <td className={cls(run.summary.retrieval_ms_p50, top.ms)}>
                  {num(run.summary.retrieval_ms_p50, 0)} ms
                </td>
                <td>{num(run.summary.llm_calls, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Benchmark({ schema, rows }: { schema: RagSchema; rows: Record<string, RagBenchmarkRow> }) {
  const types = schema.rag_types.filter((t) => rows[t.key]);
  if (!types.length) return null;
  return (
    <details className="mdk-rag-benchmark">
      <summary className="mdk-subtitle">
        Benchmark on the sample documents (hand-written questions)
      </summary>
      <p className="mdk-help">
        Every RAG type with the default options (recursive chunking, BGE small, NumPy, k=4), across
        all three samples. Answer scores come from an LLM judge on a subset of the questions.
      </p>
      <div className="mdk-table-wrap">
        <table className="mdk-table">
          <thead>
            <tr>
              <th scope="col">RAG type</th>
              <th scope="col">Hit rate</th>
              <th scope="col">MRR</th>
              <th scope="col">Faithfulness</th>
              <th scope="col">Correctness</th>
              <th scope="col">p50 time</th>
              <th scope="col">LLM calls</th>
            </tr>
          </thead>
          <tbody>
            {types.map((t) => {
              const r = rows[t.key] ?? {};
              return (
                <tr key={t.key}>
                  <th scope="row">{t.label}</th>
                  <td>{pct(r.hit_rate)}</td>
                  <td>{num(r.mrr)}</td>
                  <td>{pct(r.faithfulness)}</td>
                  <td>{pct(r.correctness)}</td>
                  <td>{num(r.retrieval_ms_p50, 0)} ms</td>
                  <td>{num(r.llm_calls_per_question, 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
