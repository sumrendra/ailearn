import Link from "next/link";
import { Callout, Prose, Term } from "../../components/content";
import { getTopic } from "../registry";
import type { TopicContent } from "../types";
import { drill } from "./interview";

export const content: TopicContent = {
  meta: getTopic("llm-internals")!,
  promise:
    "What happens between your prompt and the first word of the answer, and why models behave the way they do. One diagram, built up step by step.",
  facts: ["12 steps", "Model playground", "No ML background needed"],

  parts: [
    {
      title: "One step",
      scene: "llm-generation",
      steps: [
        {
          label: "Overview",
          title: "It only ever predicts the next token",
          state: { prompt: 0, play: true, temp: 0.8 },
          body: (
            <>
              <p>
                An LLM does one thing. Given some text, it outputs a probability for every possible next token. One
                token is picked and appended, and the whole process runs again.
              </p>
              <p>
                Chat, code and reasoning are all this loop. Watch a sentence get written one token at a time; new
                tokens are tinted blue.
              </p>
            </>
          ),
        },
        {
          label: "Tokens",
          title: "Text becomes tokens",
          state: { prompt: 0, focus: "tokens" },
          body: (
            <>
              <p>
                Models don&apos;t see characters or words. A{" "}
                <Term def="The program that splits text into tokens using a fixed vocabulary learned from data (usually byte-pair encoding).">
                  tokenizer
                </Term>{" "}
                cuts text into{" "}
                <Term def="A chunk of text from the model's vocabulary: a word, part of a word, a space plus a word, or punctuation.">
                  tokens
                </Term>
                : common words are one token, rare words split into pieces (<code>tokenization</code>{" "}might become{" "}
                <code>token</code>{" "}+{" "}<code>ization</code>). Leading spaces belong to the token, shown as{" "}
                <code>·</code>.
              </p>
              <p>
                Each token has an integer ID in a vocabulary of roughly 100,000–200,000 entries. In English, a token is
                about 4 characters.
              </p>
            </>
          ),
        },
        {
          label: "Embeddings",
          title: "Tokens become vectors",
          state: { prompt: 0, focus: "embed" },
          body: (
            <>
              <p>
                Each ID selects one row of a large learned table: the token&apos;s{" "}
                <Term def="The vector of numbers a token ID is mapped to before the first block. Learned during training.">
                  embedding
                </Term>
                , a list of numbers. Llama 3 8B uses 4,096 per token; we show 8. Related meanings end up with similar
                vectors.
              </p>
              <p>
                Position matters too. Most modern models add it inside attention (a technique called RoPE), so word
                order is known.
              </p>
            </>
          ),
        },
        {
          label: "Attention",
          title: "Each token looks back",
          state: { prompt: 0, focus: "attn" },
          body: (
            <>
              <p>
                Inside each block, every token asks which earlier tokens matter to it. For{" "}<strong>it</strong>, mostly{" "}
                <strong>soup</strong>. This is{" "}
                <Term def="A weighted mix of earlier tokens' information. The weights come from comparing one token's query vector with each earlier token's key vector.">
                  attention
                </Term>
                : a weighted mix of earlier tokens&apos; information, with weights computed from the vectors themselves.
              </p>
              <p>
                A token only looks{" "}<em>backwards</em>. Each block runs many heads side by side (32 in Llama 3 8B).{" "}
                <strong>Click any token</strong>{" "}in the diagram to see its attention.
              </p>
            </>
          ),
        },
        {
          label: "Blocks",
          title: "The same block, dozens of times",
          state: { prompt: 0, focus: "layers", pulse: true },
          body: (
            <>
              <p>
                A{" "}
                <Term def="Attention followed by a feed-forward network, each adding its result back onto the token's vector (the residual stream).">
                  transformer block
                </Term>{" "}
                is attention followed by a small neural network applied to each token. Blocks are stacked: 32 in Llama 3
                8B, 80 in the 70B.
              </p>
              <p>
                Each block reads every token&apos;s vector, adds a refinement, and passes it on; all tokens travel
                together (the pulse). By the top,{" "}<strong>it</strong>&apos;s vector carries what &quot;it&quot; refers
                to.
              </p>
            </>
          ),
        },
        {
          label: "Output",
          title: "A probability for every token",
          state: { prompt: 0, focus: "output" },
          body: (
            <>
              <p>
                Only the{" "}<strong>last</strong>{" "}token&apos;s final vector decides what comes next. It&apos;s scored
                against every vocabulary token (the{" "}
                <Term def="Raw scores, one per vocabulary token, before softmax turns them into probabilities.">
                  logits
                </Term>
                ), and{" "}
                <Term def="A function that turns any list of scores into probabilities that are all positive and sum to 1.">
                  softmax
                </Term>{" "}
                turns scores into probabilities that sum to 100%.
              </p>
              <p>
                The model doesn&apos;t output a word. It outputs this distribution; something else has to choose.
              </p>
            </>
          ),
        },
        {
          label: "Temperature",
          title: "Turning the dial",
          state: { prompt: 0, focus: "output", temp: 1 },
          predict: {
            question: "You set temperature to 0. What happens to these probabilities?",
            options: [
              "They flatten: every token equally likely",
              "The top token gets 100%, so it's always picked",
              "Nothing; temperature only affects speed",
              "The model gets more creative",
            ],
            answer: 1,
            whyTitle: "The top token takes everything.",
            why: (
              <>
                Temperature divides the scores before softmax. Low exaggerates differences; at 0 the top token always
                wins (&quot;greedy decoding&quot;). High flattens the distribution so unlikely tokens get picked more.
                Thin marks show the original probabilities.
              </>
            ),
            reveal: { prompt: 0, focus: "output", temp: 0 },
          },
        },
      ],
    },
    {
      title: "The loop",
      scene: "llm-generation",
      steps: [
        {
          label: "Sampling",
          title: "A weighted dice roll",
          state: { prompt: 0, play: true, temp: 1.3, topP: 0.9 },
          body: (
            <>
              <p>
                Choosing the next token is a weighted dice roll. Temperature reshapes the dice;{" "}
                <Term def="Keep the smallest set of most-likely tokens whose probabilities add up to p, drop the rest, and renormalise.">
                  top-p
                </Term>{" "}
                removes the unlikely tail, keeping the smallest set of tokens whose probabilities add up to{" "}
                <em>p</em>. Struck-through tokens can&apos;t be picked.
              </p>
              <p>Here: temperature 1.3, top-p 0.9. Let it run a few times and the sentence changes.</p>
            </>
          ),
        },
        {
          label: "The loop",
          title: "One token at a time",
          state: { prompt: 2, play: true, temp: 0.8 },
          body: (
            <>
              <p>
                The chosen token is appended and becomes input for the next step: that&apos;s what{" "}
                <Term def="Generating one token at a time, each conditioned on everything generated so far.">
                  autoregressive
                </Term>{" "}
                means.
              </p>
              <p>
                It&apos;s why answers stream. Every token needs a full pass through all the blocks, and can&apos;t start
                until the previous token is known. A 500-token answer is 500 passes in a row.
              </p>
            </>
          ),
        },
        {
          label: "KV cache",
          title: "Don't recompute the past",
          state: { prompt: 2, play: true, temp: 0.8, showKV: true, focus: "kv" },
          body: (
            <>
              <p>
                Earlier tokens never change: they can&apos;t see anything after themselves. So each block stores the
                keys and values it computed for them, the{" "}
                <Term def="Stored attention keys and values for every earlier token, per block, so each new token only computes its own.">
                  KV cache
                </Term>
                , and each step computes only one new row.
              </p>
              <p>
                The price is memory that grows with every token: about 128 KB per token for Llama 3 8B, or 1 GB for
                8,000 tokens.
              </p>
            </>
          ),
        },
        {
          label: "Context window",
          title: "A fixed amount of memory",
          state: { prompt: 2, play: true, temp: 0.8, ctx: 10 },
          body: (
            <>
              <p>
                A model attends to a fixed number of tokens: its{" "}
                <Term def="The maximum number of tokens (prompt plus output) a model can attend to in one call.">
                  context window
                </Term>
                . Llama 3 has 8,192; Llama 3.1 has 128K. Here it&apos;s 10, so the oldest tokens drop out (struck
                through).
              </p>
              <p>
                Everything the model knows about your conversation is in this window. Nothing persists between calls, so
                chat apps resend, trim or summarise history each time.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "That's all of inference",
          state: { prompt: 0, play: true, temp: 0.8 },
          body: (
            <>
              <p>
                Text → tokens → vectors → dozens of identical blocks where tokens look back at each other → a probability
                for every next token → pick one → repeat.
              </p>
              <p>
                The billions of parameters are the numbers in the embedding table and the blocks. Try it yourself in the{" "}
                <Link href="/llm-internals/lab">playground</Link>.
              </p>
            </>
          ),
        },
      ],
    },
  ],

  lab: {
    blurb: "Drive the model yourself: pick a prompt, turn temperature and top-p, generate token by token.",
    items: [
      "Same answer every time",
      "When temperature barely matters",
      "Cut the long tail",
      "One top-p, two prompts",
      "One unlikely word",
    ],
  },

  reference: [
    drill,
    {
      id: "phases",
      title: "Prefill vs decode",
      description:
        "Compare the compute-bound prefill phase and memory-bound decode phase that determine time to first token, streaming speed, and token pricing.",
      body: (
        <Prose>
          <p>
            A request has two phases with very different performance; most latency questions come down to which one
            you&apos;re in.
          </p>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>Prefill</th>
                <th>Decode</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>What runs</td>
                <td>The whole prompt, every row at once</td>
                <td>One new row per step</td>
              </tr>
              <tr>
                <td>Bottleneck</td>
                <td>Compute (lots of parallel maths)</td>
                <td>Memory bandwidth (reading the weights and KV cache per token)</td>
              </tr>
              <tr>
                <td>You feel it as</td>
                <td>Time to first token</td>
                <td>Tokens per second while streaming</td>
              </tr>
              <tr>
                <td>Grows with</td>
                <td>Prompt length</td>
                <td>Output length</td>
              </tr>
            </tbody>
          </table>
          <Callout kind="insight" title="Practical consequence">
            <p>
              Output tokens are slower and usually priced higher than input tokens. A long prompt with a short answer is
              often faster than a short prompt with a long one. Providers also cache repeated prompt prefixes, so
              putting stable content (system prompt, documents) first makes repeat calls cheaper.
            </p>
          </Callout>
        </Prose>
      ),
    },
    {
      id: "numbers",
      title: "Numbers worth knowing",
      description:
        "Model parameter counts, block depths, vector sizes, vocabularies, context windows, and memory rules of thumb for GPT and Llama architectures.",
      body: (
        <Prose>
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Parameters</th>
                <th>Blocks</th>
                <th>Vector size</th>
                <th>Vocabulary</th>
                <th>Context</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>GPT-2 small (2019)</td>
                <td>124M</td>
                <td>12</td>
                <td>768</td>
                <td>50,257</td>
                <td>1,024</td>
              </tr>
              <tr>
                <td>GPT-3 (2020)</td>
                <td>175B</td>
                <td>96</td>
                <td>12,288</td>
                <td>50,257</td>
                <td>2,048</td>
              </tr>
              <tr>
                <td>Llama 3 8B (2024)</td>
                <td>8B</td>
                <td>32</td>
                <td>4,096</td>
                <td>128,256</td>
                <td>8,192 (3.1: 128K)</td>
              </tr>
              <tr>
                <td>Llama 3 70B (2024)</td>
                <td>70B</td>
                <td>80</td>
                <td>8,192</td>
                <td>128,256</td>
                <td>8,192 (3.1: 128K)</td>
              </tr>
            </tbody>
          </table>
          <h4>Rules of thumb</h4>
          <table>
            <tbody>
              <tr>
                <td>Tokens per English word</td>
                <td>≈ 1.3 (1 token ≈ 4 characters)</td>
              </tr>
              <tr>
                <td>Memory for weights</td>
                <td>parameters × bytes each: 8B at 16-bit ≈ 16 GB; 4-bit quantised ≈ 5 GB</td>
              </tr>
              <tr>
                <td>KV cache per token</td>
                <td>2 × blocks × KV heads × head size × bytes: Llama 3 8B ≈ 128 KB</td>
              </tr>
              <tr>
                <td>Training data</td>
                <td>Llama 3 was pretrained on over 15 trillion tokens</td>
              </tr>
            </tbody>
          </table>
        </Prose>
      ),
    },
    {
      id: "training",
      title: "How the weights got there",
      description:
        "How pretraining, instruction tuning, and preference tuning create LLM weights, and why models do not learn from live conversations.",
      body: (
        <Prose>
          <p>
            The explainer shows{" "}<strong>inference</strong>: weights are fixed and nothing is learned. Training produced
            them in three stages, all with the same architecture.
          </p>
          <table>
            <thead>
              <tr>
                <th>Stage</th>
                <th>Data</th>
                <th>What it adds</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1. Pretraining</td>
                <td>Trillions of tokens of text and code</td>
                <td>
                  Predict the next token, measure how surprised the model was by the real one, nudge every weight to be
                  less surprised. Produces a{" "}<em>base model</em>{" "}that continues text but doesn&apos;t answer questions.
                </td>
              </tr>
              <tr>
                <td>2. Instruction tuning</td>
                <td>Thousands to millions of example conversations</td>
                <td>Same objective on curated dialogues, so the model responds like an assistant.</td>
              </tr>
              <tr>
                <td>3. Preference tuning</td>
                <td>Pairs of better and worse answers (RLHF, DPO)</td>
                <td>
                  Shifts probabilities towards helpful, harmless, well-formatted answers. Reasoning models add
                  reinforcement learning on checkable tasks.
                </td>
              </tr>
            </tbody>
          </table>
          <Callout kind="note" title="Common misconception">
            <p>
              A model doesn&apos;t learn from your conversation. Within one call, what it &quot;remembers&quot; is its
              context window. Across calls, nothing changes unless the provider trains a new version.
            </p>
          </Callout>
        </Prose>
      ),
    },
    {
      id: "sampling",
      title: "Sampling settings",
      description:
        "Reference guide to temperature, top_p, top_k, max_tokens, stop sequences, repetition penalties, and seed during token generation.",
      body: (
        <Prose>
          <table>
            <thead>
              <tr>
                <th>Setting</th>
                <th>What it does</th>
                <th>Typical use</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>temperature</code>
                </td>
                <td>Sharpens (low) or flattens (high) the distribution</td>
                <td>0–0.3 for extraction, classification, code; 0.7–1 for writing</td>
              </tr>
              <tr>
                <td>
                  <code>top_p</code>
                </td>
                <td>Drops the unlikely tail</td>
                <td>
                  0.9–1. Usually tune temperature{" "}<em>or</em>{" "}top-p, not both
                </td>
              </tr>
              <tr>
                <td>
                  <code>top_k</code>
                </td>
                <td>Keeps only the k most likely tokens</td>
                <td>Common in open-model servers; 40–100</td>
              </tr>
              <tr>
                <td>
                  <code>max_tokens</code>
                </td>
                <td>Hard cap on output length</td>
                <td>Bounds cost and latency; may stop mid-sentence</td>
              </tr>
              <tr>
                <td>
                  <code>stop</code>
                </td>
                <td>Strings that end generation early</td>
                <td>Structured output, delimiters</td>
              </tr>
              <tr>
                <td>Frequency / presence penalty</td>
                <td>Lowers the score of tokens already used</td>
                <td>Reduce repetition in long text</td>
              </tr>
              <tr>
                <td>
                  <code>seed</code>
                </td>
                <td>Fixes the dice</td>
                <td>Best-effort reproducibility only</td>
              </tr>
            </tbody>
          </table>
        </Prose>
      ),
    },
    {
      id: "failures",
      title: "Why LLMs fail the way they do",
      description:
        "How classic LLM failures like hallucinations, letter counting errors, prompt injection, and forgotten context arise from inference mechanics.",
      body: (
        <Prose>
          <p>Most famous failure modes come straight from one stage of the diagram.</p>
          <table>
            <thead>
              <tr>
                <th>Symptom</th>
                <th>Where it comes from</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Miscounts the r&apos;s in &quot;strawberry&quot;</td>
                <td>
                  <strong>Tokens.</strong>{" "}The model sees a few token IDs, not letters.
                </td>
              </tr>
              <tr>
                <td>Confident, wrong facts; invented citations</td>
                <td>
                  <strong>Output.</strong>{" "}It picks{" "}<em>plausible</em>{" "}tokens. Nothing in the loop checks truth.
                </td>
              </tr>
              <tr>
                <td>Different answers to the same question</td>
                <td>
                  <strong>Sampling.</strong>{" "}Temperature above 0 is a dice roll; even at 0, batching and
                  floating-point maths can vary slightly.
                </td>
              </tr>
              <tr>
                <td>Forgets the start of a long chat</td>
                <td>
                  <strong>Context window.</strong>{" "}Trimmed tokens are invisible.
                </td>
              </tr>
              <tr>
                <td>Obeys instructions hidden in a document</td>
                <td>
                  <strong>Tokens.</strong>{" "}Instructions and data are one token stream; there&apos;s no separate channel.
                </td>
              </tr>
              <tr>
                <td>Long answers slow, long prompts much less so</td>
                <td>
                  <strong>The loop.</strong>{" "}Every output token is a full pass.
                </td>
              </tr>
            </tbody>
          </table>
        </Prose>
      ),
    },
    {
      id: "glossary",
      title: "Glossary",
      description:
        "Concise definitions of core LLM inference terms from tokens, embeddings, and attention to logits, softmax, sampling, and the KV cache.",
      body: (
        <Prose>
          <dl>
            <dt>Token</dt>
            <dd>A chunk of text from the model&apos;s fixed vocabulary.</dd>
            <dt>Tokenizer</dt>
            <dd>Splits text into tokens and maps them to IDs.</dd>
            <dt>Embedding</dt>
            <dd>The vector a token ID is mapped to before the first block.</dd>
            <dt>Attention</dt>
            <dd>Each token&apos;s weighted mix of earlier tokens&apos; information.</dd>
            <dt>Attention head</dt>
            <dd>One of many parallel attention computations in a block.</dd>
            <dt>Causal mask</dt>
            <dd>The rule that a token can only attend to tokens before it.</dd>
            <dt>Transformer block</dt>
            <dd>Attention plus a feed-forward network; stacked dozens of times.</dd>
            <dt>Residual stream</dt>
            <dd>The per-token vector each block reads and adds its result back onto.</dd>
            <dt>Logits</dt>
            <dd>One raw score per vocabulary token for the next position.</dd>
            <dt>Softmax</dt>
            <dd>Turns logits into probabilities that sum to 1.</dd>
            <dt>Temperature</dt>
            <dd>Divides logits before softmax: low = sharper, high = flatter.</dd>
            <dt>Top-p</dt>
            <dd>Keeps the smallest set of likely tokens whose probabilities reach p.</dd>
            <dt>Greedy decoding</dt>
            <dd>Always picking the most likely token (temperature 0).</dd>
            <dt>Autoregressive</dt>
            <dd>Generating one token at a time, each conditioned on all before it.</dd>
            <dt>KV cache</dt>
            <dd>Stored keys and values for earlier tokens, reused at each step.</dd>
            <dt>Context window</dt>
            <dd>The maximum number of tokens the model can attend to.</dd>
            <dt>Prefill / decode</dt>
            <dd>Processing the prompt in parallel / generating output token by token.</dd>
            <dt>Parameters</dt>
            <dd>All learned numbers in the model: embeddings and block weights.</dd>
          </dl>
        </Prose>
      ),
    },
  ],

  quiz: [
    {
      label: "Tokens",
      question: <>Why does a strong model sometimes fail to count the letters in a word?</>,
      options: [
        {
          text: "It's bad at arithmetic",
          why: "Counting is easy for the model when it can see the items. The issue is what it sees.",
        },
        {
          text: "It sees token IDs, not individual letters",
          why: "The word arrives as one or a few token IDs. The letters inside aren't directly visible; the model has to have memorised spellings.",
          right: true,
        },
        {
          text: "The temperature is too high",
          why: "Temperature changes which token is picked, not what the model can perceive.",
        },
      ],
    },
    {
      label: "Sampling",
      question: <>You&apos;re extracting fields from invoices into JSON. Which temperature?</>,
      options: [
        {
          text: "0, or close to it",
          why: "You want the most likely token every time. Low temperature removes randomness that could produce a malformed field.",
          right: true,
        },
        {
          text: "About 1, the default",
          why: "Around 1 keeps the dice roll, so you may get a less likely, wrong value.",
        },
        {
          text: "Above 1.5, to explore more options",
          why: "High temperature makes unlikely tokens more likely: the opposite of what extraction needs.",
        },
      ],
    },
    {
      label: "The loop",
      question: (
        <>
          The prompt is 3,000 tokens and the answer 500 tokens. Roughly how many passes through the model run{" "}
          <em>one after another</em>?
        </>
      ),
      options: [
        {
          text: "About 3,500",
          why: "The prompt is processed in one parallel pass (prefill), so it doesn't count 3,000 times.",
        },
        {
          text: "About 500",
          why: "Prefill handles the prompt in parallel, then each output token needs its own pass: about 500 in sequence.",
          right: true,
        },
        {
          text: "One",
          why: "Each output token depends on the previous one, so they can't all be produced at once.",
        },
      ],
    },
    {
      label: "KV cache",
      question: <>During a long conversation, what keeps growing in GPU memory?</>,
      options: [
        {
          text: "The model's weights",
          why: "Weights are fixed during inference.",
        },
        {
          text: "The KV cache",
          why: "Every token adds its keys and values for every block. That's why long contexts are memory-hungry.",
          right: true,
        },
        {
          text: "The vocabulary",
          why: "The vocabulary is fixed by the tokenizer.",
        },
      ],
    },
    {
      label: "Output",
      question: <>A model cites a research paper that doesn&apos;t exist. Best explanation?</>,
      options: [
        {
          text: "Its database had a corrupt entry",
          why: "Inference involves no database lookup.",
        },
        {
          text: "It generated a plausible-looking sequence of tokens",
          why: "Author names, titles and years are each plausible tokens. The loop optimises for plausible continuations, and nothing verifies they exist.",
          right: true,
        },
        {
          text: "It's deliberately making things up",
          why: "Lying requires intent. This is the mechanics of next-token prediction.",
        },
      ],
    },
    {
      label: "Inference",
      question: <>Two identical requests at temperature 0.8 return different answers. Why?</>,
      options: [
        {
          text: "The model learned from the first request",
          why: "Weights don't change between calls; nothing is learned at inference time.",
        },
        {
          text: "Each token is sampled, so the paths diverge",
          why: "At temperature 0.8 each token is a weighted random choice, so paths diverge after the first different pick.",
          right: true,
        },
        {
          text: "The second request had less context",
          why: "Context is sent with each request; the two calls were identical.",
        },
      ],
    },
  ],

  footnote:
    "How an LLM writes, explained visually · The diagram's probabilities are hand-written for illustration; architecture numbers are from published model cards.",
};
