import "./styles.css";

export { ChatDemo, type ChatDemoProps } from "./components/ChatDemo";
export { ExplorePanel, type ExplorePanelProps } from "./components/ExplorePanel";
export { ImageDemo, type ImageDemoProps } from "./components/ImageDemo";
export { prepareImage } from "./image";
export { PredictionResult } from "./components/PredictionResult";
export {
  RagLabDemo,
  summarise as summariseRagRun,
  type RagLabDemoProps,
  type RagRun,
  type RunSummary,
} from "./components/RagLabDemo";
export {
  configKey,
  createRagHttpClient,
  createRagReplayClient,
  type RagFixture,
} from "./rag/client";
export type * from "./rag/types";
export { TabularDemo, type DemoSource, type TabularDemoProps } from "./components/TabularDemo";
export {
  createHttpClient,
  createRequester,
  createMockClient,
  DemoApiError,
  type DemoErrorKind,
  type HttpClientOptions,
  type MockData,
} from "./client";
export { formatValue } from "./format";
export type * from "./types";
