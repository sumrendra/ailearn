import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The LLM questions AI engineering interviews ask most, each with what’s being tested, a 30-second answer, a follow-up and where to practise it.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or playground challenge where you can see it happen.</p>

      <Drill
        q="What happens between my prompt and the first word of the answer?"
        tests="The whole pipeline, in order, without hand-waving."
        follow="And the second word? (The first is added to the input and the model runs again, for one new token.)"
        href="/llm-internals/explain#1"
        where="Explain: It only ever predicts the next token"
      >
        The text is split into tokens, and each becomes a vector. The vectors pass through dozens of identical blocks, where attention lets each token look back
        at earlier ones and a small network then works on each token alone. The last vector becomes a probability for every token in the vocabulary, and
        the sampler picks one.
      </Drill>

      <Drill
        q="Explain attention without the formula."
        tests="Whether you understand it or memorised it."
        follow="Why can’t a token look ahead? (In training it would see the answer it has to predict, so later positions are masked.)"
        href="/llm-internals/explain#4"
        where="Explain: Each token looks back"
      >
        Each token asks a question (its query), and every earlier token offers a label (key) and content (value). The better a label matches the question, the
        more of that content flows in. So “it” can pull in the meaning of “soup”. Many heads do this side by side, each looking for something different.
      </Drill>

      <Drill
        q="The same prompt gives different answers. Is that a bug?"
        tests="Sampling, and what temperature 0 does and doesn’t promise."
        follow="Would you set a seed? (It helps with testing, but providers only offer it as best effort.)"
        href="/llm-internals/lab#c=greedy"
        where="Playground: Same answer every time"
      >
        No. The model gives probabilities and the sampler rolls a weighted dice. At temperature 0 it always takes the most likely token, which I’d use for
        extraction and classification. Even then outputs can differ slightly, because batching changes the floating-point maths. So my tests check the meaning
        or the structure, not the exact text.
      </Drill>

      <Drill
        q="Temperature or top-p: what’s the difference?"
        tests="That one reshapes the odds and the other removes options."
        follow="Why top-p over top-k? (Top-p adapts: one candidate when the model is sure, many when it isn’t.)"
        href="/llm-internals/lab#c=nucleus"
        where="Playground: One top-p, two prompts"
      >
        Temperature sharpens or flattens the whole distribution, but every token stays possible. Top-p cuts the unlikely tail: it keeps the smallest set of
        tokens whose probabilities add up to p. I’d usually tune one of them, not both, and start low for facts and code, higher for writing.
      </Drill>

      <Drill
        q="Why do models hallucinate, and what can you do about it?"
        tests="Whether you go to the mechanism, then to engineering."
        follow="Does temperature 0 fix it? (No. It picks the most likely token, which can be confidently wrong.)"
        href="/llm-internals/lab#c=surprise"
        where="Playground: One unlikely word"
      >
        The model picks plausible next tokens, and nothing in that loop checks the truth. Once it has written something wrong, the rest builds on it. I’d put the facts in
        the prompt with retrieval, let it say “I don’t know”, ask for quotes or citations and check them in code, and measure it all on a test set.
      </Drill>

      <Drill
        q="The first token takes 4 seconds, then text streams quickly. Where’s the time going?"
        tests="Prefill versus decode."
        follow="And if streaming itself is slow? (That’s decode: ask for shorter answers, use a smaller model, or look at speculative decoding.)"
        href="/llm-internals/reference/phases"
        where="Reference: Prefill vs decode"
      >
        In prefill: the model reads the whole prompt before the first token, so time to first token grows with prompt length, plus any queueing. I’d shorten the
        prompt, and put the stable part (instructions, documents) first so the provider can reuse its cached prefix. Then I’d check whether requests wait in a queue.
      </Drill>

      <Drill
        q="What does the KV cache do, and what does it cost?"
        tests="The main trade in inference: memory for speed."
        follow="How do you shrink it? (Share key and value heads (grouped-query attention), store them in fewer bits, or keep contexts shorter.)"
        href="/llm-internals/explain#10"
        where="Explain: Don’t recompute the past"
      >
        Keys and values of earlier tokens never change, so the model stores them instead of recomputing them at every step. The cost is memory that grows with
        every token of every conversation: about 128 KB per token for Llama 3 8B, so 1 GB at 8,000 tokens. That memory often limits how many users fit on one GPU.
      </Drill>

      <Drill
        q="Prompting, RAG or fine-tuning: how do you choose?"
        tests="Judgement: what kind of problem is it?"
        follow="Can fine-tuning add new facts? (Unreliably, and they go stale. Facts belong in retrieval, behaviour in fine-tuning.)"
        href="/llm-internals/reference/training"
        where="Reference: How the weights got there"
      >
        I start with a better prompt and a few examples, because it’s cheapest to change. If the model lacks knowledge that’s private or changes, RAG. If it
        knows enough but the style, format or a narrow skill is inconsistent, fine-tuning, which can also make a small model good enough. They combine
        well, and I need a test set before any of them.
      </Drill>

      <Drill
        q="The context window is a million tokens. Why not put everything in?"
        tests="That “fits” and “is used well” are different."
        follow="How do you handle a long chat? (Keep the recent turns, summarise older ones, and fetch details when needed.)"
        href="/llm-internals/explain#11"
        where="Explain: A fixed amount of memory"
      >
        You pay for every token on every call, the first token comes later, and models can miss details in the middle of long inputs. I’d send what the
        question needs. A long context is useful for one large document you ask about many times, together with prompt caching.
      </Drill>
    </Prose>
  ),
};
