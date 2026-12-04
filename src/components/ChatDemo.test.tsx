import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMockClient, DemoApiError } from "../client";
import type { ChatReply, ChatRequest, DemoSchema } from "../types";
import { ChatDemo } from "./ChatDemo";

const schema: DemoSchema = {
  contract: "ml-demo-kit/v1",
  title: "Ask a health question",
  description: "Answers from MedlinePlus.",
  task: "chat",
  target: "answer",
  groups: [],
  fields: [],
  model_version: "test",
  chat: {
    disclaimer: "Not medical advice.",
    max_question_chars: 200,
    max_history_messages: 2,
    placeholder: "Ask something",
  },
};

const source = {
  n: 1,
  title: "A1C",
  url: "https://medlineplus.gov/a1c.html",
  snippet: "A1C is a blood test…",
  score: 0.8,
};

function reply(req: ChatRequest): ChatReply {
  if (req.question.includes("sources")) {
    return {
      mode: "sources_only",
      answer: null,
      notice: "The language model isn't available.",
      sources: [source],
      model_version: "test",
    };
  }
  return {
    mode: "answer",
    answer: "It measures average blood sugar [1].\n\n- Over 3 months [1]\n- Used for diagnosis",
    sources: [source],
    model_version: "test",
  };
}

function client(chat = reply) {
  return createMockClient(
    {
      schema,
      samples: [{ title: "What is A1C?", inputs: { question: "What is A1C?" }, actual: "" }],
      explore: { contract: "ml-demo-kit/v1", headline: [], charts: [] },
      chat,
    },
    0,
  );
}

describe("ChatDemo", () => {
  it("always shows the disclaimer", async () => {
    render(<ChatDemo client={client()} />);

    expect(await screen.findByRole("note")).toHaveTextContent("Not medical advice.");
  });

  it("answers a suggested question with citation links and sources", async () => {
    const user = userEvent.setup();
    render(<ChatDemo client={client()} />);

    const suggestions = await screen.findByRole("group", { name: "Suggested questions" });
    await user.click(within(suggestions).getByRole("button", { name: "What is A1C?" }));

    expect(await screen.findByText(/It measures average blood sugar/)).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Source 1" })).toHaveLength(2);
    expect(screen.getByText("Used for diagnosis").tagName).toBe("LI");
    expect(screen.getByRole("link", { name: /\[1\] A1C/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
  });

  it("sends typed questions with recent history, and Enter submits", async () => {
    const user = userEvent.setup();
    const c = client();
    const chat = vi.spyOn(c, "chat" as never) as unknown as ReturnType<typeof vi.fn>;
    render(<ChatDemo client={c} />);

    const box = await screen.findByRole("textbox", { name: "Your question" });
    await user.type(box, "What is A1C?{Enter}");
    await screen.findByText(/It measures average blood sugar/);
    await user.type(box, "And how often?{Enter}");

    expect(chat).toHaveBeenLastCalledWith({
      question: "And how often?",
      history: [
        { role: "user", content: "What is A1C?" },
        {
          role: "assistant",
          content:
            "It measures average blood sugar [1].\n\n- Over 3 months [1]\n- Used for diagnosis",
        },
      ],
    });
  });

  it("shows passages and the notice when no answer is available", async () => {
    const user = userEvent.setup();
    render(<ChatDemo client={client()} />);

    await user.type(await screen.findByRole("textbox"), "just sources please{Enter}");

    expect(await screen.findByText("The language model isn't available.")).toBeVisible();
    expect(screen.getByText("Most relevant MedlinePlus passages")).toBeVisible();
  });

  it("explains errors", async () => {
    const user = userEvent.setup();
    const failing = client(() => {
      throw new DemoApiError("rate_limited", "The demo is busy.");
    });
    render(<ChatDemo client={failing} />);

    await user.type(await screen.findByRole("textbox"), "hello there{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("The demo is busy.");
  });

  it("renders a source with an unsafe URL as plain text, not a link", async () => {
    const user = userEvent.setup();
    const evil = { ...source, url: "javascript:alert(1)" };
    render(
      <ChatDemo
        client={client(() => ({
          mode: "answer",
          answer: "Yes [1].",
          sources: [evil],
          model_version: "t",
        }))}
      />,
    );

    await user.type(await screen.findByRole("textbox"), "hi{Enter}");

    expect(await screen.findByText("[1] A1C")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /\[1\] A1C/ })).toBeNull();
  });
});
