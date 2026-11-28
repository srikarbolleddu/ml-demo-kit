import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMockClient, DemoApiError } from "../client";
import type { DemoSample, DemoSchema, Inputs, Prediction } from "../types";
import { ImageDemo } from "./ImageDemo";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const UPLOADED = "data:image/jpeg;base64,uploaded";

const schema: DemoSchema = {
  contract: "ml-demo-kit/v1",
  title: "Hard-hat check",
  description: "Is this worker wearing a hard hat?",
  task: "image",
  target: "no_helmet",
  groups: [],
  fields: [],
  model_version: "test",
  threshold: 0.3,
  image: { size: 112, max_upload_bytes: 5_000_000, accept: ["image/jpeg", "image/png"] },
};

const samples: DemoSample[] = [
  { title: "Worker in a white hard hat", inputs: { image: PIXEL }, actual: "Helmet" },
  { title: "Worker without a hard hat", inputs: { image: `${PIXEL}#2` }, actual: "No helmet" },
];

function prediction(score: number, extra: Partial<Prediction> = {}): Prediction {
  const positive = score >= 0.3;
  return {
    task: "classification",
    score,
    score_label: "Chance of no hard hat",
    threshold: 0.3,
    positive,
    positive_label: "no hard hat",
    outcome: positive ? "No hard hat" : "Hard hat",
    explanation: {
      kind: "heatmap",
      title: "Show where the model looked",
      value_label: "Coloured regions moved the answer most.",
      steps: [],
      grid: [
        [0.5, -0.2],
        [0.1, -1],
      ],
      legend: { positive: "no hard hat", negative: "hard hat" },
    },
    model_version: "test",
    ...extra,
  };
}

function client(extra: Partial<Prediction> = {}) {
  return createMockClient({
    schema,
    samples,
    explore: { contract: "ml-demo-kit/v1", headline: [], charts: [] },
    predict: (inputs: Inputs) => prediction(inputs.image === `${PIXEL}#2` ? 0.9 : 0.05, extra),
  });
}

describe("ImageDemo", () => {
  it("predicts the first example straight away and draws the heatmap", async () => {
    render(<ImageDemo client={client()} />);

    expect(await screen.findByText("Hard hat")).toBeVisible();
    expect(screen.getByText("Real outcome for this example:")).toBeVisible();
    expect(screen.getByTestId("heatmap").children).toHaveLength(4);
    expect(screen.getByText(/Predicted “no hard hat” at or above/)).toBeVisible();
  });

  it("colours the verdict by whether it is good news", async () => {
    render(<ImageDemo client={client({ positive_is_bad: true })} />);

    expect(await screen.findByText("Hard hat")).toHaveClass("mdk-outcome--positive");
  });

  it("switches examples in one click", async () => {
    const user = userEvent.setup();
    render(<ImageDemo client={client()} />);

    const examples = await screen.findByRole("group", { name: "Example images" });
    await user.click(within(examples).getByRole("button", { name: "Worker without a hard hat" }));

    expect(await screen.findByText("No hard hat")).toBeVisible();
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "90");
  });

  it("can hide the heatmap", async () => {
    const user = userEvent.setup();
    render(<ImageDemo client={client()} />);

    await screen.findByTestId("heatmap");
    await user.click(screen.getByRole("checkbox", { name: "Show where the model looked" }));
    expect(screen.queryByTestId("heatmap")).toBeNull();
  });

  it("sends the prepared upload, not the original file", async () => {
    const user = userEvent.setup();
    const c = client();
    const predict = vi.spyOn(c, "predict");
    const prepare = vi.fn().mockResolvedValue(UPLOADED);
    render(<ImageDemo client={c} prepareImage={prepare} />);
    await screen.findByText("Hard hat");

    const file = new File(["x"], "me.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("Upload your own photo"), file);

    expect(prepare).toHaveBeenCalledWith(file, schema.image);
    expect(predict).toHaveBeenLastCalledWith({ image: UPLOADED });
    expect(await screen.findByAltText("Your uploaded photo")).toBeVisible();
    expect(screen.queryByText("Real outcome for this example:")).toBeNull();
  });

  it("explains a rejected upload", async () => {
    const user = userEvent.setup();
    const prepare = vi
      .fn()
      .mockRejectedValue(new DemoApiError("invalid_input", "Please choose a photo under 5 MB."));
    render(<ImageDemo client={client()} prepareImage={prepare} />);
    await screen.findByText("Hard hat");

    await user.upload(
      screen.getByLabelText("Upload your own photo"),
      new File(["x"], "big.jpg", { type: "image/jpeg" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("under 5 MB");
  });
});
