import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DemoApiError } from "../client";
import {
  configKey,
  createRagHttpClient,
  createRagReplayClient,
  type RagFixture,
} from "../rag/client";
import type { RagConfig, RagLabClient, RagRow, RagSchema } from "../rag/types";
import { RagLabDemo, summarise } from "./RagLabDemo";

const defaults: RagConfig = {
  rag_type: "naive",
  db: "numpy",
  chunking: "recursive",
  embedder: "bge-small",
  k: 4,
  synthesis: "stuff",
};

const schema: RagSchema = {
  rag_types: [
    { key: "naive", label: "Naive RAG", summary: "Top-k closest chunks.", uses_llm: false },
    { key: "hyde", label: "HyDE", summary: "Hypothetical answers.", uses_llm: true },
  ],
  vector_dbs: [
    { key: "numpy", label: "NumPy (exact)" },
    { key: "faiss", label: "FAISS (flat)" },
  ],
  chunking: ["fixed", "recursive"],
  embedders: [{ key: "bge-small", label: "BGE small" }],
  synthesis: [{ key: "stuff", label: "Stuff" }],
  defaults,
  limits: {
    max_upload_mb: 2,
    max_pages: 30,
    max_chars: 150000,
    doc_ttl_minutes: 60,
    max_top_k: 10,
    testset_size: 2,
  },
  llm_available: true,
};

function row(question: string, hit: boolean, ms: number): RagRow {
  return {
    question,
    retrieval: {
      hit,
      reciprocal_rank: hit ? 0.5 : 0,
      context_precision: hit ? 0.25 : 0,
      context_recall: hit ? 1 : 0,
      context_chars: 3000,
    },
    retrieval_ms: ms,
    answer: hit ? "Thirty five years [1]." : "The document doesn't say.",
    judge: { faithfulness: 1, relevance: hit ? 1 : 0, correctness: hit ? 1 : 0, reason: "ok" },
    llm_calls: 2,
    llm_tokens: 900,
    trace: {
      steps: [{ name: "vector search (numpy)", ms: 3, detail: "top 4" }],
      llm_calls: 2,
      llm_tokens: 900,
      total_ms: 3,
    },
    sources: [
      {
        n: 1,
        text: "who shall not have attained to the Age of thirty five Years",
        page: 1,
        start: 0,
        end: 10,
        score: 0.81,
      },
    ],
    index: { chunks: 38 },
  };
}

const doc = "sample-us-constitution";
const fixture: RagFixture = {
  schema,
  samples: {
    samples: [
      {
        id: doc,
        slug: "us-constitution",
        title: "The U.S. Constitution",
        source: "x",
        licence: "Public domain",
        kind: "legal text",
      },
    ],
    benchmark: {
      by_rag_type: {
        naive: { hit_rate: 0.9, mrr: 0.7, retrieval_ms_p50: 12, llm_calls_per_question: 0 },
      },
    },
  },
  documents: {},
  testsets: {
    [doc]: {
      source: "hand-written",
      items: [
        {
          question: "How old must a president be?",
          reference: "35",
          quote: "thirty five",
          evidence: [0, 10],
        },
        {
          question: "Who declares war?",
          reference: "Congress",
          quote: "declare War",
          evidence: [20, 30],
        },
      ],
    },
  },
  rows: {
    [`${doc}|${configKey(defaults)}|0`]: row("How old must a president be?", true, 10),
    [`${doc}|${configKey(defaults)}|1`]: row("Who declares war?", false, 30),
  },
  answers: {
    [`${doc}|How old must a president be?`]: row("How old must a president be?", true, 10),
  },
};

describe("RagLabDemo", () => {
  it("evaluates a sample, shows metrics, and records the run", async () => {
    const onRun = vi.fn();
    render(<RagLabDemo client={createRagReplayClient(fixture, 0)} onRun={onRun} />);
    await userEvent.click(await screen.findByRole("button", { name: /run evaluation/i }));

    await screen.findByText(/hand-written test questions/i);
    const metrics = await screen.findByLabelText("Results over 2 questions");
    const stat = (name: string) =>
      within(metrics).getByText(name).closest(".mdk-stat") as HTMLElement;
    expect(stat("Hit rate")).toHaveTextContent("50%");
    expect(stat("MRR")).toHaveTextContent("0.25");
    expect(within(metrics).getByText("20 ms")).toBeInTheDocument(); // median of 10 and 30
    expect(screen.getByRole("table", { name: /per question/i })).toBeInTheDocument();
    await waitFor(() => expect(onRun).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("region", { name: /comparison of runs/i })).toHaveTextContent(
      "Naive RAG · NumPy",
    );
    // The preview's llm_available is false, so answer grading starts off.
    expect(screen.getByRole("checkbox", { name: /grade answers/i })).toBeDisabled();
  });

  it("explains when a combination isn't recorded in the preview", async () => {
    render(<RagLabDemo client={createRagReplayClient(fixture, 0)} />);
    await userEvent.selectOptions(await screen.findByLabelText("Vector database"), "faiss");
    await userEvent.click(screen.getByRole("button", { name: /run evaluation/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/needs the live API/);
  });

  it("asks a suggested question and shows sources and the pipeline trace", async () => {
    render(<RagLabDemo client={createRagReplayClient(fixture, 0)} />);
    await userEvent.click(await screen.findByRole("tab", { name: /ask a question/i }));
    await userEvent.click(
      await screen.findByRole("button", { name: "How old must a president be?" }),
    );
    expect(await screen.findByText(/Thirty five years/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Source 1" })).toHaveAttribute(
      "href",
      "#mdk-rag-src-1",
    );
    expect(screen.getByText(/page 1 · score 0.81/)).toBeInTheDocument();
    expect(screen.getByText(/2 LLM calls/)).toBeInTheDocument();
  });

  it("uploads a document, then deletes it", async () => {
    const client: RagLabClient = {
      ...createRagReplayClient(fixture, 0),
      schema: async () => schema,
      upload: vi.fn(async (file: File) => ({
        id: "6f1c1f1e-1111-4111-8111-111111111111",
        name: file.name,
        chars: 4200,
        pages: 3,
        sections: ["Intro", "Scope"],
        expires_at: Date.now() / 1000 + 3600,
        sample: false,
      })),
      remove: vi.fn(async () => undefined),
    };
    render(<RagLabDemo client={client} />);
    const input = await screen.findByLabelText(/or upload your own/i);
    await userEvent.upload(input, new File(["hello world"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText("notes.txt")).toBeInTheDocument();
    expect(screen.getByText(/3 pages · 4,200 characters · 2 sections/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /notes\.txt/ })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: /delete my document/i }));
    expect(client.remove).toHaveBeenCalledWith("6f1c1f1e-1111-4111-8111-111111111111");
    await waitFor(() => expect(screen.queryByText("notes.txt")).not.toBeInTheDocument());
  });

  it("rejects an oversized file before uploading", async () => {
    const client = { ...createRagReplayClient(fixture, 0), upload: vi.fn() };
    render(<RagLabDemo client={client} />);
    const big = new File([new Uint8Array(3 * 1024 * 1024)], "big.pdf", { type: "application/pdf" });
    await userEvent.upload(await screen.findByLabelText(/or upload your own/i), big);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(client.upload).not.toHaveBeenCalled();
  });

  it("shows the sample benchmark", async () => {
    render(<RagLabDemo client={createRagReplayClient(fixture, 0)} />);
    const benchmark = await screen.findByText(/benchmark on the sample documents/i);
    await userEvent.click(benchmark);
    expect(screen.getByRole("rowheader", { name: "Naive RAG" })).toBeInTheDocument();
    expect(screen.getByText("90%")).toBeInTheDocument();
  });
});

describe("summarise", () => {
  it("averages only what was measured", () => {
    const rows = [row("a", true, 10), { ...row("b", false, 20), judge: null }];
    const s = summarise(rows);
    expect(s.hit_rate).toBe(0.5);
    expect(s.faithfulness).toBe(1);
    expect(s.retrieval_ms_p50).toBe(15);
    expect(summarise([]).retrieval_ms_p50).toBeNull();
  });
});

describe("createRagHttpClient", () => {
  it("sends uploads as multipart and JSON bodies elsewhere, and surfaces plain errors", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url.endsWith("/ask")) {
        return new Response(JSON.stringify({ detail: "That document isn't available any more." }), {
          status: 404,
        });
      }
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const client = createRagHttpClient("https://api.test/api/v1/", {
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await client.upload(new File(["x"], "a.txt"));
    expect(calls[0]![0]).toBe("https://api.test/api/v1/documents");
    expect(calls[0]![1]!.body).toBeInstanceOf(FormData);
    await client.evaluate("sample-x", defaults, 3, false);
    expect(JSON.parse(String(calls[1]![1]!.body))).toEqual({
      config: defaults,
      question_index: 3,
      generate: false,
    });
    await expect(client.remove("abc")).resolves.toBeUndefined();
    await expect(client.ask("sample-x", defaults, "q?")).rejects.toThrow(DemoApiError);
    await expect(client.ask("sample-x", defaults, "q?")).rejects.toThrow(
      "isn't available any more",
    );
    expect(calls.map((c) => c[0])).toContain("https://api.test/api/v1/documents/abc");
  });
});
