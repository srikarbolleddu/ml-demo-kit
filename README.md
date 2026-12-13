# ml-demo-kit

React components that turn a small ML inference API into an interactive live demo:

- **`TabularDemo`**: a prediction form generated from the model's schema. It offers one-click real
  examples and shows the result with the model's reasoning (a decision path or per-feature
  contributions).
- **`ImageDemo`**: one-click example images or an upload (center-cropped and resized in the
  browser, so only a small JPEG is sent), with the prediction and an optional heatmap of where the
  model looked.
- **`ChatDemo`**: a cited question-answering chat with suggested questions, an always-visible
  disclaimer, numbered source links and a "sources only" fallback.
- **`RagLabDemo`**: a RAG evaluation lab. Pick a sample or upload a document, choose the RAG type,
  vector database, chunking, embedder and top-k, then run a question-by-question evaluation (hit
  rate, MRR, context precision/recall, LLM-judged faithfulness) or ask your own question and see
  the answer, sources and pipeline trace. Runs collect into a side-by-side comparison.
- **`ExplorePanel`**: headline metrics and interactive charts: a line chart with a slider (e.g. a
  pruning curve), a threshold slider with a live confusion matrix, bar charts and comparison tables.

Every chart and form field is described by the API, so one kit renders any project that follows the
[API contract](#api-contract) below. It has no runtime dependencies besides React, and all styling
uses `--mdk-*` CSS variables.

Used by:

- [ml-purchase-prediction](https://github.com/srikarbolleddu/ml-purchase-prediction),
  [ml-visa-approval](https://github.com/srikarbolleddu/ml-visa-approval),
  [ml-repair-prediction](https://github.com/srikarbolleddu/ml-repair-prediction),
  [ml-sales-forecast](https://github.com/srikarbolleddu/ml-sales-forecast) (`TabularDemo`)
- [ml-helmet-classifier](https://github.com/srikarbolleddu/ml-helmet-classifier) (`ImageDemo`)
- [ml-medical-chat](https://github.com/srikarbolleddu/ml-medical-chat) (`ChatDemo`)
- [ml-end-to-end-rag](https://github.com/srikarbolleddu/ml-end-to-end-rag) (`RagLabDemo`)
- [srikarbolleddu.com](https://srikarbolleddu.com)

## Install

Releases are published as GitHub Release tarballs (no npm registry):

```bash
pnpm add https://github.com/srikarbolleddu/ml-demo-kit/releases/download/v0.3.0/srikarbolleddu-ml-demo-kit-0.3.0.tgz
```

## Use

```tsx
import { ExplorePanel, TabularDemo } from "@srikarbolleddu/ml-demo-kit";
import "@srikarbolleddu/ml-demo-kit/styles.css";

const API = "https://api.example.com/api/v1";

export function Demo() {
  return (
    <>
      <TabularDemo apiUrl={API} />
      <ExplorePanel apiUrl={API} only={["pruning", "threshold"]} />
    </>
  );
}
```

Pass `client` instead of `apiUrl` to use your own data source. `createMockClient({ schema, samples,
explore, predict?, chat? })` builds an in-memory client for tests and mock-API dev modes; a mock
function that throws rejects like a failed request.

### States handled for you

- **Cold start:** after 2 s the loading message explains that the model is waking up.
- **Rate limits (429):** shown as a friendly "the demo is busy" message.
- **Validation errors (422/413):** shown as a short per-field message.
- **Network failures and timeouts:** shown with a retry button.

### Theming

Set variables on any ancestor of the components (or on `.mdk-root`):

```css
.my-page {
  --mdk-accent: #7c3aed;
  --mdk-bg: transparent;
  --mdk-radius: 6px;
  --mdk-font: "Inter", sans-serif;
}
```

| Variable                                       | Controls                       |
| ---------------------------------------------- | ------------------------------ |
| `--mdk-bg` / `--mdk-surface`                   | Background and panel colours   |
| `--mdk-text` / `--mdk-muted`                   | Text colours                   |
| `--mdk-border`                                 | Borders                        |
| `--mdk-accent` / `--mdk-accent-contrast`       | Accent colour and text on it   |
| `--mdk-positive` / `--mdk-negative`            | Positive and negative outcomes |
| `--mdk-series-1` … `--mdk-series-4`            | Chart series colours           |
| `--mdk-radius` / `--mdk-gap` / `--mdk-padding` | Spacing and shape              |
| `--mdk-font` / `--mdk-mono`                    | Fonts                          |

Light and dark defaults follow `prefers-color-scheme`. Set `data-mdk-theme="light"` on `<html>` to
force light mode, or set your own colour variables for each theme.

## API contract

`ml-demo-kit/v1`. All paths are relative to `apiUrl`.

| Call            | Returns                                                                                                                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /schema`   | `{ contract, title, description, task, target, groups[], fields[], model_version, threshold? }`. Each field is `number` (`min`/`max`/`step`/`unit`, `optional`) or `category` (`options[{value,label}]`).            |
| `GET /samples`  | `[{ title, inputs, actual }]`: real held-out examples                                                                                                                                                                |
| `POST /predict` | `{ task, score, score_label, threshold?, positive?, outcome, unit?, explanation?, model_version }`. `explanation` is `{ kind: "path" \| "contributions", title, value_label, steps[{label, field, value, count?}] }` |
| `GET /explore`  | `{ contract, headline[{label,value,format,hint?}], charts[] }`. Chart kinds: `line`, `bar`, `threshold`, `table`                                                                                                     |

**Image services** (`task: "image"`): `/schema` adds `image: { size, max_upload_bytes, accept[],
hint? }`, `/predict` takes `{ image: "data:image/jpeg;base64,..." }`, and the explanation may be
`{ kind: "heatmap", grid: number[][], legend: { positive, negative } }` (signed values, top row
first), drawn over the image. `positive_label` names the positive class in the threshold note, and `positive_is_bad: true` colours
a positive verdict as a warning.

**Chat services** (`task: "chat"`): `/schema` adds `chat: { disclaimer, max_question_chars,
max_history_messages, placeholder? }`, `/samples` are suggested questions (`inputs.question`), and
`POST /chat` takes `{ question, history[{role, content}] }` and returns `{ mode: "answer" |
"sources_only" | "safety", answer, notice?, sources[{n, title, url, snippet, score}],
model_version }`. Answers cite sources as `[n]`; the kit renders plain text only, never HTML.

**RAG lab services** (`RagLabDemo`) use their own multi-call API, because an evaluation is a
sequence of requests the browser drives one question at a time (so no request outlives an API
gateway timeout, and the UI shows progress): `GET /schema`, `GET /samples`, `POST /documents`
(multipart upload), `POST /documents/{id}/testset`, `POST /documents/{id}/evaluate` (`{config,
question_index, generate}`), `POST /documents/{id}/ask` (`{config, question}`) and `DELETE
/documents/{id}`. `createRagHttpClient(apiUrl)` speaks it; `createRagReplayClient(fixture)`
replays recorded responses for previews and mock modes. Types: [`src/rag/types.ts`](src/rag/types.ts).

All TypeScript types are in [`src/types.ts`](src/types.ts).

## Develop

```bash
pnpm install
pnpm dev                                            # playground with fixture data
open "http://localhost:5173/?api=http://localhost:8010/api/v1"   # or against a running service
pnpm test && pnpm typecheck && pnpm build
```

Release: bump `version` in `package.json`, then tag `vX.Y.Z` and push the tag. The Release workflow
attaches the packed tarball.

## License

MIT

`fixtures/purchase.json` holds responses recorded from ml-purchase-prediction. Its six example
customers come from the UCI Bank Marketing dataset (Moro, Rita & Cortez, 2014, CC BY 4.0).
