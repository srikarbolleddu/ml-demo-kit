import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { useLoad } from "../hooks";
import { prepareImage as defaultPrepare } from "../image";
import type {
  DemoClient,
  DemoSample,
  DemoSchema,
  Explanation,
  ImageInputSpec,
  Prediction,
} from "../types";
import { PredictionResult } from "./PredictionResult";
import { ErrorNotice, Loading } from "./Status";
import { useClient, type DemoSource } from "./TabularDemo";

export interface ImageDemoProps extends DemoSource {
  className?: string;
  /** Hide the schema's title/description when the host page already shows them. */
  hideHeader?: boolean;
  /** Turn an uploaded file into the data URL sent to /predict. Defaults to a canvas resize. */
  prepareImage?: (file: File, spec: ImageInputSpec) => Promise<string>;
  onPredict?: (prediction: Prediction) => void;
}

type Setup = { schema: DemoSchema; samples: DemoSample[] };

export function ImageDemo({
  className,
  hideHeader,
  prepareImage = defaultPrepare,
  onPredict,
  ...source
}: ImageDemoProps) {
  const client = useClient(source);
  const [setup, retry] = useLoad<Setup>(async () => {
    const schema = await client.schema();
    const samples = await client.samples();
    return { schema, samples };
  }, [client]);

  return (
    <section className={["mdk-root", "mdk-image", className].filter(Boolean).join(" ")}>
      {setup.status === "loading" && <Loading label="Loading the demo…" />}
      {setup.status === "error" && <ErrorNotice error={setup.error} onRetry={retry} />}
      {setup.status === "ready" && (
        <ImagePicker
          client={client}
          schema={setup.data.schema}
          samples={setup.data.samples}
          hideHeader={hideHeader}
          prepareImage={prepareImage}
          onPredict={onPredict}
        />
      )}
    </section>
  );
}

type Run =
  | { status: "idle" }
  | { status: "running" }
  | { status: "error"; error: unknown }
  | { status: "done"; prediction: Prediction };

const FALLBACK_SPEC: ImageInputSpec = {
  size: 224,
  max_upload_bytes: 10_000_000,
  accept: ["image/jpeg", "image/png"],
};

function ImagePicker({
  client,
  schema,
  samples,
  hideHeader,
  prepareImage,
  onPredict,
}: {
  client: DemoClient;
  schema: DemoSchema;
  samples: DemoSample[];
  hideHeader?: boolean;
  prepareImage: (file: File, spec: ImageInputSpec) => Promise<string>;
  onPredict?: (prediction: Prediction) => void;
}) {
  const spec = schema.image ?? FALLBACK_SPEC;
  const uploadId = useId();
  const hintId = `${uploadId}-hint`;
  const [image, setImage] = useState<string | null>(null);
  const [sampleIndex, setSampleIndex] = useState<number | null>(null);
  const [run, setRun] = useState<Run>({ status: "idle" });
  const [showHeatmap, setShowHeatmap] = useState(true);

  const predict = async (dataUrl: string) => {
    setImage(dataUrl);
    setRun({ status: "running" });
    try {
      const prediction = await client.predict({ image: dataUrl });
      setRun({ status: "done", prediction });
      onPredict?.(prediction);
    } catch (error) {
      setRun({ status: "error", error });
    }
  };

  const chooseSample = (index: number) => {
    const value = samples[index]?.inputs.image;
    if (typeof value !== "string") return;
    setSampleIndex(index);
    void predict(value);
  };

  // Show a real prediction straight away instead of an empty result panel.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !samples.length) return;
    started.current = true;
    chooseSample(0);
  }, []);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // choosing the same file again should still trigger a prediction
    if (!file) return;
    setSampleIndex(null);
    try {
      await predict(await prepareImage(file, spec));
    } catch (error) {
      setImage(null);
      setRun({ status: "error", error });
    }
  };

  const sample = sampleIndex === null ? null : (samples[sampleIndex] ?? null);
  const explanation = run.status === "done" ? run.prediction.explanation : null;
  const heatmap = explanation?.kind === "heatmap" && explanation.grid?.length ? explanation : null;

  return (
    <>
      {!hideHeader && (
        <header className="mdk-header">
          <h3 className="mdk-title">{schema.title}</h3>
          {schema.description && <p className="mdk-muted">{schema.description}</p>}
        </header>
      )}

      {samples.length > 0 && (
        <div className="mdk-samples" role="group" aria-label="Example images">
          <span className="mdk-label">Try a real example</span>
          <div className="mdk-thumbs">
            {samples.map((s, index) => (
              <button
                key={s.title}
                type="button"
                className="mdk-thumb"
                aria-pressed={sampleIndex === index}
                aria-label={s.title}
                title={s.title}
                onClick={() => chooseSample(index)}
              >
                <img src={String(s.inputs.image)} alt="" width={64} height={64} />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mdk-upload">
        <label htmlFor={uploadId} className="mdk-button mdk-button--ghost">
          Upload your own photo
        </label>
        <input
          id={uploadId}
          className="mdk-visually-hidden"
          type="file"
          accept={spec.accept.join(",")}
          aria-describedby={hintId}
          onChange={(e) => void upload(e)}
        />
        <small id={hintId} className="mdk-help">
          {spec.hint ?? "JPEG or PNG."} It's resized in your browser and never stored.
        </small>
      </div>

      <div className="mdk-layout">
        <figure className="mdk-figure">
          {image ? (
            <div className="mdk-figure__frame">
              <img
                className="mdk-figure__img"
                src={image}
                alt={sample ? sample.title : "Your uploaded photo"}
              />
              {heatmap && showHeatmap && <HeatmapOverlay explanation={heatmap} />}
            </div>
          ) : (
            <div className="mdk-figure__frame mdk-figure__frame--empty" />
          )}
          {heatmap && (
            <figcaption className="mdk-figure__caption">
              <label className="mdk-check">
                <input
                  type="checkbox"
                  checked={showHeatmap}
                  onChange={(e) => setShowHeatmap(e.target.checked)}
                />
                <span>{heatmap.title}</span>
              </label>
              <span className="mdk-help">{heatmap.value_label}</span>
              {heatmap.legend && (
                <span className="mdk-heat-legend">
                  <span className="mdk-heat-swatch mdk-heat-swatch--pos" aria-hidden="true" />
                  {heatmap.legend.positive}
                  <span className="mdk-heat-swatch mdk-heat-swatch--neg" aria-hidden="true" />
                  {heatmap.legend.negative}
                </span>
              )}
            </figcaption>
          )}
        </figure>

        <div className="mdk-result" aria-live="polite">
          {run.status === "idle" && <p className="mdk-muted">Pick an example or upload a photo.</p>}
          {run.status === "running" && <Loading label="Asking the model…" />}
          {run.status === "error" && <ErrorNotice error={run.error} />}
          {run.status === "done" && (
            <PredictionResult prediction={run.prediction} actual={sample?.actual} />
          )}
        </div>
      </div>
    </>
  );
}

function HeatmapOverlay({ explanation }: { explanation: Explanation }) {
  const grid = explanation.grid ?? [];
  const max = Math.max(...grid.flat().map(Math.abs), 1e-9);
  const cols = grid[0]?.length ?? 0;
  return (
    <div
      className="mdk-heatmap"
      aria-hidden="true"
      data-testid="heatmap"
      style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
    >
      {grid.flatMap((row, r) =>
        row.map((v, c) => (
          <span
            key={`${r}-${c}`}
            className={`mdk-heatmap__cell mdk-heatmap__cell--${v >= 0 ? "pos" : "neg"}`}
            style={{ opacity: (Math.abs(v) / max) * 0.6 }}
          />
        )),
      )}
    </div>
  );
}
