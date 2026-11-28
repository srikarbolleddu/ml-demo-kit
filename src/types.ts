/**
 * The ml-demo-kit/v1 API contract. Every demo service exposes:
 *   GET  {apiUrl}/schema   -> DemoSchema
 *   GET  {apiUrl}/samples  -> DemoSample[]
 *   GET  {apiUrl}/explore  -> ExploreData
 *   POST {apiUrl}/predict  -> Prediction   (body: Record<field name, value>)
 *
 * Image services (task "image") take one input, `image`: a JPEG/PNG data URL, which ImageDemo
 * center-crops and resizes to `schema.image.size` in the browser before sending.
 */

export type Format = "percent" | "number" | "integer" | "currency";

export interface FieldOption {
  value: string;
  label: string;
}

interface FieldBase {
  name: string;
  label: string;
  group: string;
  help: string;
  optional: boolean;
}

export interface NumberField extends FieldBase {
  kind: "number";
  min: number | null;
  max: number | null;
  step: number | null;
  unit: string | null;
}

export interface CategoryField extends FieldBase {
  kind: "category";
  options: FieldOption[];
}

export type DemoField = NumberField | CategoryField;

export interface DemoSchema {
  contract: string;
  title: string;
  description: string;
  task: "classification" | "regression" | "image" | "chat";
  target: string;
  groups: { id: string; label: string }[];
  fields: DemoField[];
  model_version: string;
  threshold?: number | null;
  /** Present when task is "image". */
  image?: ImageInputSpec | null;
  /** Present when task is "chat". */
  chat?: ChatSpec | null;
}

export interface ChatSpec {
  /** Shown above the conversation, always visible. */
  disclaimer: string;
  max_question_chars: number;
  max_history_messages: number;
  placeholder?: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** POST {apiUrl}/chat body. */
export interface ChatRequest {
  question: string;
  history: ChatTurn[];
}

export interface ChatSource {
  /** Citation number used in the answer text, e.g. [1]. */
  n: number;
  title: string;
  url: string;
  snippet: string;
  score: number;
}

export interface ChatReply {
  /** "answer": grounded LLM answer. "sources_only": passages without an answer. "safety": fixed message. */
  mode: "answer" | "sources_only" | "safety";
  answer: string | null;
  notice?: string | null;
  sources: ChatSource[];
  model_version: string;
}

export interface ImageInputSpec {
  /** Side, in pixels, of the square the browser resizes uploads to. */
  size: number;
  /** Largest accepted upload before resizing. */
  max_upload_bytes: number;
  /** Accepted MIME types, e.g. ["image/jpeg", "image/png"]. */
  accept: string[];
  /** Short advice shown next to the upload button, e.g. what kind of photo works best. */
  hint?: string;
}

export type InputValue = string | number | null;
export type Inputs = Record<string, InputValue>;

export interface DemoSample {
  title: string;
  inputs: Inputs;
  actual: string;
}

export interface ExplanationStep {
  label: string;
  field: string;
  value: number;
  count?: number;
}

export interface Explanation {
  /**
   * "path": ordered rules (decision tree). "contributions": signed per-feature effects.
   * "heatmap": signed evidence per image region (rows of `grid`, top to bottom), drawn over the
   * image; positive values push toward the positive class.
   */
  kind: "path" | "contributions" | "heatmap";
  title: string;
  value_label: string;
  steps: ExplanationStep[];
  grid?: number[][];
  /** Legend for heatmap colours: what positive and negative regions mean. */
  legend?: { positive: string; negative: string };
}

export interface Prediction {
  task: "classification" | "regression";
  /** Probability (0-1) for classification, predicted value for regression. */
  score: number;
  score_label: string;
  threshold?: number | null;
  positive?: boolean | null;
  /** Name of the positive outcome for the threshold note (default "yes"). */
  positive_label?: string | null;
  /**
   * True when the positive class is the bad outcome (e.g. "no hard hat"), so the verdict is
   * coloured as a warning instead of a success. Default false.
   */
  positive_is_bad?: boolean | null;
  outcome: string;
  unit?: string | null;
  explanation?: Explanation | null;
  model_version: string;
}

export interface Headline {
  label: string;
  value: number;
  format: Format;
  hint?: string;
}

interface ChartBase {
  id: string;
  title: string;
  caption: string;
}

export interface LineChartSpec extends ChartBase {
  kind: "line";
  x: { key: string; label: string; scale?: "linear" | "log" };
  y: { label: string; format: Format };
  series: { key: string; label: string }[];
  points: Record<string, number>[];
}

export interface BarChartSpec extends ChartBase {
  kind: "bar";
  format: Format;
  items: { label: string; value: number }[];
  reference?: { value: number; label: string };
}

export interface ThresholdPoint {
  threshold: number;
  tn: number;
  fp: number;
  fn: number;
  tp: number;
}

export interface ThresholdChartSpec extends ChartBase {
  kind: "threshold";
  positive_label: string;
  negative_label: string;
  selected: number;
  /** Badge shown at the selected cutoff. Default: "chosen on validation data". */
  selected_label?: string;
  sweep: ThresholdPoint[];
}

export interface TableChartSpec extends ChartBase {
  kind: "table";
  columns: { key: string; label: string; format?: Format }[];
  rows: Record<string, string | number>[];
  highlight?: { key: string; value: string | number };
}

export type ChartSpec = LineChartSpec | BarChartSpec | ThresholdChartSpec | TableChartSpec;

export interface ExploreData {
  contract: string;
  headline: Headline[];
  charts: ChartSpec[];
}

/** Anything that can answer the four contract calls: the HTTP client, or a mock. */
export interface DemoClient {
  schema(): Promise<DemoSchema>;
  samples(): Promise<DemoSample[]>;
  explore(): Promise<ExploreData>;
  predict(inputs: Inputs): Promise<Prediction>;
  /** Chat services only: POST /chat. */
  chat?(req: ChatRequest): Promise<ChatReply>;
}
