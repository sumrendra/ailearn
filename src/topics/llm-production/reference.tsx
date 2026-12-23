import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { drill } from "./interview";

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const c = (s: string) => <code>{s}</code>;
const b = (s: string) => <strong>{s}</strong>;
const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

export const reference: RefSection[] = [
  drill,
  {
    id: "design-answer",
    title: "Design it in 45 minutes",
    description: "How to answer “design an LLM feature” in a system design interview: numbers first, then the path of one request, the failures, and how you know it’s good.",
    body: (
      <Prose>
        <p>The usual task: “Design a support assistant”, “add AI to our app”, “an LLM gateway for all teams”. The same five stops work for each.</p>
        <Table
          head={["Minutes", "What", "Say this"]}
          rows={[
            ["0–5", b("What may go wrong?"), "Who reads the answer, a person or code? What does a wrong one cost? May it act, or only talk? Which data may leave the company?"],
            ["5–10", b("Numbers"), "Questions per second at peak, tokens in and out, so tokens per minute and dollars a month. See the example below"],
            ["10–25", b("The path of one question"), "Filter, user limit, answer cache, router, prompt, provider, check, stream, trace. Draw it, one line each"],
            ["25–35", b("What fails"), "429, a dead call, an outage, broken output, a wrong but confident answer. For each: how you notice, what the user sees"],
            ["35–45", b("How you know it’s good"), "Golden set, release in steps, live signals, a budget with an alarm. Then what you would leave out of the first version"],
          ]}
        />
        <h3>The numbers, worked out</h3>
        <p>50,000 questions a day, 6,800 tokens in (6,000 of them fixed), 400 out, at $4 and $20 per million tokens:</p>
        <Table
          head={["", "Calculation", "Result"]}
          rows={[
            ["Average", "50,000 ÷ 86,400 s", "0.6 a second"],
            ["Peak", "about five times that", "3 a second, 180 a minute"],
            ["Tokens per minute at peak", "180 × 6,800", "1.2 million in"],
            ["… with cached prompts, where they don’t count", "180 × 800", "144,000 in"],
            ["Cost per question", "6,800 × $4 + 400 × $20, per million", "3.5¢"],
            ["… with cached prompts", "800 × $4 + 6,000 × $0.40 + 400 × $20", "1.4¢"],
            ["Per month", "1.5 million questions", "$52,800, or $20,400 cached"],
          ]}
        />
        <Callout kind="insight" title="What makes the answer senior">
          Say what you would leave out. One model, streaming, traces and 50 golden questions are a good first version. Router, answer cache and a second provider each need a number that asks for them.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "speed-cost",
    title: "Speed and cost",
    description: "What decides the time to first token, the total time and the price of an LLM call, and which lever changes which.",
    body: (
      <Prose>
        <pre>{`time to first token = your own steps + waiting for a limit + reading the prompt + thinking
total time          = time to first token + tokens out ÷ tokens per second
cost                = fresh in × price in + cached in × ~0.1 × price in + (out + thinking) × price out`}</pre>
        <Table
          head={["Lever", "First word", "Last word", "Cost", "Watch out"]}
          rows={[
            ["Stream", "much sooner", "same", "same", "Only for people. Proxies can buffer it away"],
            ["Shorter answers", "same", "sooner", "lower", "Ask for it in the prompt. The output limit only cuts"],
            ["Prompt caching", "sooner", "a bit sooner", "much lower", "One change at the start, and nothing is cached"],
            ["Shorter prompt", "sooner", "a bit sooner", "lower", "Test it: examples are often what makes it good"],
            ["Smaller model", "sooner", "much sooner", "much lower", "Only where the golden set says so"],
            ["Less thinking", "much sooner", "sooner", "lower", "Hard questions get worse"],
            ["Answer cache", "at once", "at once", "zero", "Wrong and private answers"],
            ["Batch API", "hours", "hours", "half", "Only when nobody is waiting"],
            ["Steps side by side", "sooner", "sooner", "same", "Search, user data and safety checks don’t need each other"],
          ]}
        />
        <h3>Router or cascade</h3>
        <ul>
          <li>
            {b("Router:")} decide before the call. Fast, one call. It can send a hard question to the small model, so test it with its own set.
          </li>
          <li>
            {b("Cascade:")} the small model tries, a check looks, failures go to the large one. Good when a check is easy, as with JSON or SQL. Hard questions take twice as long.
          </li>
          <li>
            {b("Neither:")} if 90% of your questions are hard, or if you have 1,000 a day. Then it’s one more thing to test and hardly saves anything.
          </li>
        </ul>
        <Callout kind="pitfall" title="Compare the price per solved question">
          A model at half the price that needs a second try, or a person, twice as often isn’t cheaper. Count what a solved question costs, with everything in it.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "caching",
    title: "Two caches",
    description: "Prompt caching at Anthropic, OpenAI and Google compared, what breaks it, and the rules for a semantic answer cache.",
    body: (
      <Prose>
        <Table
          head={["", "Prompt cache", "Answer cache"]}
          rows={[
            ["Whose", "The provider’s", "Yours"],
            ["Keeps", "Its work on the start of a prompt", "Whole answers"],
            ["Finds it by", "Exactly the same tokens, from the first on", "Similar meaning, above a threshold"],
            ["The model runs", "Yes", "No"],
            ["Can be wrong", "No", b("Yes")],
            ["Typical saving", "Up to 90% and more of the cached input", "The whole call, for the share that hits"],
          ]}
        />
        <h3>Prompt caching, December 2026</h3>
        <Table
          head={["", "Anthropic", "OpenAI", "Google Gemini"]}
          rows={[
            ["How", "Automatic, or with marks in the request", "On by default, marks possible on newer models", "On by default since 2.5"],
            ["Reading costs", "0.025 to 0.1 of the input price", "0.05 to 0.1 on current models", "0.05 to 0.1"],
            ["Writing costs", "1.25 for 5 minutes, 2 for one hour", "1.25 for 30 minutes, 2.5 for 12 hours, on current models", "Nothing extra. On Gemini 4, 1.25 from 12 January 2027"],
            ["Shortest prompt", "512 to 4,096 tokens, by model", "1,024 on current models", "4,096 on current models"],
            ["Counts towards the limit", "Not by default", "Not stated", "Not checked here"],
          ]}
        />
        <p>
          Sources: <Ext href="https://platform.claude.com/docs/en/build-with-claude/prompt-caching">Anthropic</Ext>, <Ext href="https://developers.openai.com/api/docs/guides/prompt-caching">OpenAI</Ext>,{" "}
          <Ext href="https://aistudio.google.com/docs/caching">Google</Ext>. The numbers differ by model and change often, so check them for yours.
        </p>
        <h3>What breaks it</h3>
        <ul>
          <li>A time, a request ID or a name near the top</li>
          <li>Tools added, changed, or in another order</li>
          <li>JSON written with keys in a random order</li>
          <li>Shortening or summarising the start of a long conversation</li>
          <li>Another model, or a change to settings such as the output format</li>
          <li>Too much time between two calls. Then the entry is gone, and you pay for writing it again</li>
          <li>Many calls at the same moment: the first has to start answering before the others can use its entry</li>
        </ul>
        <h3>Before you build an answer cache</h3>
        <ol>
          <li>Measure how many questions really repeat. Under 10%, stop here.</li>
          <li>Only general answers, or the customer in the key.</li>
          <li>Collect look-alike pairs with different answers, and set the threshold with them.</li>
          <li>Expiry, and a way to delete everything that came from one document.</li>
          <li>Store only complete answers that passed your checks.</li>
          <li>Mark cached answers in the trace, or you’ll look for the mistake in the model.</li>
        </ol>
        <p>
          The RAG Lab has a challenge on the same cache with documents that change: <Link href="/rag/lab#c=cache">open it</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "limits-errors",
    title: "Limits, errors, timeouts",
    description: "Which LLM API errors to retry, how token limits work, which timeouts to set for streaming, and when to use the batch API or a second provider.",
    body: (
      <Prose>
        <h3>Error by error</h3>
        <Table
          head={["You get", "It means", "Do"]}
          rows={[
            [c("400"), "The request is wrong, or too long for the model", "Don’t retry. Fix it, raise an alarm"],
            [<>{c("401")}, {c("403")}</>, "Key wrong, expired, or not allowed", "Don’t retry. Alarm at once"],
            [c("429"), "Too many tokens or requests, or the monthly budget is used up", <>Wait for {c("retry-after")}, else back off. For a used-up budget no retry helps: check the error code</>],
            [<>{c("500")}, {c("503")}</>, "The provider has a problem", "Back off, 2 or 3 tries, then fallback"],
            [c("529"), "Overloaded (Anthropic)", "The same"],
            ["Nothing for seconds", "A dead call, or a model that thinks", "Limit until the first word, set per model"],
            ["Error event after 200", "It broke while streaming", "Not complete. Ask again and replace"],
            ["200, stop reason: length", "The output limit was reached", "Raise the limit, or ask for less. Don’t parse it"],
            ["200, stop reason: refusal", "The model declined", "Show a clear message. Don’t retry the same text"],
          ]}
        />
        <h3>A retry that does no harm</h3>
        <pre>{`for attempt in 0..2:
  r = call(prompt, first_word_timeout = 3 s, silence_timeout = 5 s)
  if r.ok:                      return r
  if not r.can_be_retried:      raise          // 400, 401, 403, 413
  wait = r.retry_after or random(0.5, 1) * 2^(attempt + 1) s
  if now + wait > deadline:     break          // the customer won't wait that long
  sleep(wait)
return fallback(prompt_for_b)`}</pre>
        <ul>
          <li>Switch off the retries of your SDK, or your own. Not both.</li>
          <li>After a few failures in a row a circuit breaker skips the provider for a while.</li>
          <li>Limit retries overall, for example to 10% of all calls. During an outage they’d otherwise triple the load.</li>
        </ul>
        <h3>Token limits</h3>
        <ul>
          <li>Requests, input tokens and output tokens per minute can all be limited. Whichever runs out first stops you.</li>
          <li>It’s often a bucket that refills all the time, so even a short burst can empty it.</li>
          <li>A sudden jump in traffic can give 429 below your limit too. Raise load tests and launches step by step.</li>
          <li>At some providers a very high output limit in the request counts before a single word is written. Set it to what you need.</li>
        </ul>
        <h3>Batch</h3>
        <p>
          Half the price for input and output at <Ext href="https://platform.claude.com/docs/en/build-with-claude/batch-processing">Anthropic</Ext>, <Ext href="https://developers.openai.com/api/docs/guides/batch">OpenAI</Ext> and{" "}
          <Ext href="https://aistudio.google.com/docs/batch-api">Google</Ext>, with results within 24 hours, often much sooner. Give each entry an ID of your own, and expect single ones to fail or expire. Good for: sorting old data, embeddings, nightly
          golden sets, reports.
        </p>
      </Prose>
    ),
  },
  {
    id: "output",
    title: "Output for code",
    description: "JSON schemas, stop reasons, value checks and repair: how to use LLM output safely in a program.",
    body: (
      <Prose>
        <Table
          head={["Way", "Shape is certain", "When"]}
          rows={[
            ["“Answer in JSON” in the prompt", "No", "Never in production"],
            ["JSON mode", "Valid JSON, any fields", "Old APIs"],
            [b("Schema with the call"), "Yes, if the reply is complete", "The normal case"],
            ["A tool call with a strict schema", "Yes, the same", "When the model also chooses what to do"],
          ]}
        />
        <h3>A schema that helps the model</h3>
        <ul>
          <li>Clear field names and a sentence for each. The model reads them.</li>
          <li>Fixed lists for categories, with “other” among them.</li>
          <li>Let it say “not found”, or it will invent something.</li>
          <li>Ask for the words in the source next to the value: {c(`{"amount": 1200, "quote": "a total of $1,200.00"}`)}. Then code can check it.</li>
          <li>Keep it flat and small. A different schema can also empty your prompt cache.</li>
        </ul>
        <h3>Check in this order</h3>
        <ol>
          <li>Stop reason: complete, cut off, or refused?</li>
          <li>Shape: parse it into a typed object.</li>
          <li>Values: range, date, does the ID exist, is it in the source?</li>
          <li>Rules: may this customer do that? Your code decides, never the model.</li>
        </ol>
        <p>Failed? Ask again once, with the error text. Failed again? To a person, with everything filled in so far.</p>
        <Callout kind="pitfall" title="Model output is user input">
          Treat it like text from a stranger: no {c("eval")}, no SQL glued together from strings, escape it before you show it as HTML. Somebody may have written instructions into the letter that your model reads. See <Link href="/agents/reference/injection">prompt injection</Link>.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "evals",
    title: "Evals",
    description: "How to build a golden set, which checks to write, how to make an LLM judge reliable, how many questions you need, and what to watch in production.",
    body: (
      <Prose>
        <h3>Build the set</h3>
        <ol>
          <li>Take 50 real questions from traces, spread over all kinds. Remove private data.</li>
          <li>Write down what a right answer must contain, and what it mustn’t. Not the whole text: there are many good ones.</li>
          <li>Add the ugly ones: empty, in another language, two questions in one, not allowed, no answer in the documents.</li>
          <li>Every wrong answer from production becomes a question.</li>
          <li>Keep a part aside that you never look at while you tune the prompt. Otherwise you learn the set by heart.</li>
        </ol>
        <h3>Who checks what</h3>
        <Table
          head={["Check", "Good for", "Cost"]}
          rows={[
            [b("Code"), "Amounts, links, format, forbidden words, right tool called", "Nothing"],
            [b("Judge model"), "Complete? True to the source? Right tone?", "One call per question"],
            [b("People"), "New kinds of questions, testing the judge, disputes", "Minutes per question"],
          ]}
        />
        <h3>A judge you can trust</h3>
        <ul>
          <li>One question at a time, yes or no, with the rule and an example of each.</li>
          <li>Let it give the reason first, then the verdict.</li>
          <li>
            Comparing two answers: both orders, and a changed choice is a tie. Judges can favour the first one, depending on how close the two are (<Ext href="https://arxiv.org/abs/2406.07791">study</Ext>), and also style and their own family (
            <Ext href="https://arxiv.org/abs/2410.02736">twelve kinds of bias</Ext>).
          </li>
          <li>Another model than the one under test.</li>
          <li>Compare it with people on about 50 answers. Look at both mistakes: bad answers it lets through, good ones it rejects.</li>
          <li>Pin its version too. A new judge gives new scores.</li>
        </ul>
        <h3>How many questions?</h3>
        <p>The smaller the difference you want to see, the more you need. Roughly, for a score around 85%:</p>
        <Table
          head={["Questions", "Chance alone moves the score by about", "Enough to see"]}
          rows={[
            ["50", "± 10 points", "A crash"],
            ["200", "± 5 points", "A clearly worse prompt"],
            ["1,000", "± 2 points", "Fine tuning"],
          ]}
        />
        <p>Compare both prompts on the same questions and count only the ones that changed. That shows a difference much sooner.</p>
        <h3>In production</h3>
        <ul>
          <li>{b("What people do:")} thumbs down, the same question again, “a person, please”, an answer they copy.</li>
          <li>{b("Samples:")} let the judge grade 1% of live answers every day, per kind of question.</li>
          <li>{b("Every night:")} the golden set against production. It notices changes you didn’t make.</li>
        </ul>
        <p>
          How to grade search and answer separately is in <Link href="/rag/reference/evaluation">RAG: evaluation</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "observability",
    title: "Traces and alarms",
    description: "What to record for every LLM call, the OpenTelemetry names for it, and which alarms are worth waking up for.",
    body: (
      <Prose>
        <p>One trace per question, one span per step: filter, cache, search, each model call, each check. On every model call:</p>
        <Table
          head={["What", "OpenTelemetry name", "Why"]}
          rows={[
            ["Model you asked for", c("gen_ai.request.model"), "“latest” is not an answer"],
            ["Model that answered", c("gen_ai.response.model"), "Shows a silent change"],
            ["Prompt version", c("gen_ai.prompt.version"), "Compare before and after"],
            ["Tokens in and out", <>{c("gen_ai.usage.input_tokens")}, {c("gen_ai.usage.output_tokens")}</>, "Cost per feature and customer"],
            ["Tokens from the cache", c("gen_ai.usage.cache_read.input_tokens"), "Falls to zero: somebody touched the start of the prompt"],
            ["Time to the first piece", c("gen_ai.response.time_to_first_chunk"), "What people feel"],
            ["Why it stopped", c("gen_ai.response.finish_reasons"), "Cut off or refused"],
            ["Tries, fallback, cache hit, checks, thumbs", "Your own names", "Everything the provider doesn’t know"],
          ]}
        />
        <p>
          The <Ext href="https://github.com/open-telemetry/semantic-conventions-genai">conventions for generative AI</Ext> moved to their own repository in 2026 and are still marked “Development”: names can change. Set them in one place.
        </p>
        <h3>Alarms</h3>
        <Table
          head={["Alarm", "Usual reason"]}
          rows={[
            ["Time to first word, 95%, over 3 s", "Limit reached, cache lost, provider slow"],
            ["429 over 1%", "Traffic, a job, one user’s script"],
            ["Cached share falls by half", "A release changed the start of the prompt"],
            ["Cost per hour is twice the normal", "A loop, a script, longer answers"],
            ["Fallback is active", "Provider problem. Somebody should know"],
            ["Thumbs down, or handovers to people, up by half", "A new prompt, model or document"],
          ]}
        />
        <Callout kind="pitfall" title="Traces hold what customers wrote">
          Prompts and answers are personal data. Store them redacted, with access rights and an expiry date, and keep only the numbers for longer. OpenTelemetry leaves the texts out unless you switch them on.
        </Callout>
        <p>
          How a trace travels through several services is in <Link href="/microservices">microservices</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "gateway",
    title: "The LLM gateway",
    description: "What belongs in a shared LLM gateway, what should stay in each feature, and when to build or buy one.",
    body: (
      <Prose>
        <p>When a third team starts calling models, somebody proposes a gateway: one service between all features and all providers. A popular design question of its own.</p>
        <Table
          head={["In the gateway", "In the feature"]}
          rows={[
            ["Keys of the providers, never in the features", "The prompt and its versions"],
            ["Budgets and limits per team and user", "Which model for which question"],
            ["Retries, time limits, circuit breaker", "What the customer sees when all of it fails"],
            ["Filter for card numbers and secrets", "Which data the task needs at all"],
            ["Traces, tokens and cost, all in the same form", "The golden set, and what a right answer is"],
            ["Fallback to another provider", "The tested prompt for that provider"],
          ]}
        />
        <ul>
          <li>{b("It must pass streams through")} without collecting them first.</li>
          <li>{b("It becomes the one thing everybody depends on.")} Several copies, no state of its own except counters, and a plan for when the counters are gone.</li>
          <li>{b("An answer cache doesn’t belong here")} unless each feature says what may be stored. The gateway can’t see whose answer it is.</li>
          <li>{b("Not on day one.")} With one feature, a small library in your service does the same.</li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "symptoms",
    title: "Symptom, cause, fix",
    description: "Common production problems of LLM features and where to look first.",
    body: (
      <Prose>
        <Table
          head={["You see", "Look at", "Fix", "Try it"]}
          rows={[
            ["“It’s so slow”, last word after 10 s", "Is it streamed?", "Stream, ask for shorter answers", <Link key="1" href="/llm-production/lab#c=slow-start">Lab</Link>],
            ["The bill went up fivefold after a release", "Cached tokens", "Fixed text first", <Link key="2" href="/llm-production/lab#c=prompt-cache">Lab</Link>],
            ["An answer that fits another question", "Marked as cached?", "Stricter threshold", <Link key="3" href="/llm-production/lab#c=wrong-cache">Lab</Link>],
            ["A customer sees somebody else’s data", "Cache key", "Only general answers in the cache", <Link key="4" href="/llm-production/lab#c=cache-leak">Lab</Link>],
            ["Errors at 9:00, gone at 9:10", "429 and tokens per minute", "Back off, cached prompts", <Link key="5" href="/llm-production/lab#c=rate-limit">Lab</Link>],
            ["Errors all night, traffic is normal", "Who else uses the key?", "Batch API, own limits", <Link key="6" href="/llm-production/lab#c=night-job">Lab</Link>],
            ["A few people wait for exactly 60 s", "Dead calls", "Limit until the first word", <Link key="7" href="/llm-production/lab#c=hang">Lab</Link>],
            ["Wrong answers while everything is green", "Is the fallback active?", "Own, tested prompt", <Link key="8" href="/llm-production/lab#c=outage">Lab</Link>],
            ["JSON.parse fails now and then", "Schema and stop reason", "Schema, value checks", <Link key="9" href="/llm-production/lab#c=bad-json">Lab</Link>],
            ["Worse since the last release", "Score per kind of question", "Golden set as a gate", <Link key="10" href="/llm-production/lab#c=bad-release">Lab</Link>],
            ["Worse, and there was no release", "Model that answered", "Pin the version", <Link key="11" href="/llm-production/lab#c=silent-upgrade">Lab</Link>],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description: "The words of LLM operations in one line each.",
    body: (
      <Prose>
        <Table
          head={["Word", "Means"]}
          rows={[
            ["Time to first token (TTFT)", "From the request to the first piece of the reply"],
            ["Token bucket", "A limit that refills steadily. A burst can empty it, then you get what refills"],
            ["TPM, RPM", "Tokens and requests per minute"],
            ["Prompt caching", "The provider reuses its work on the same start of a prompt"],
            ["Semantic cache", "You reuse the answer of a similar question"],
            ["Router", "Chooses the model before the call"],
            ["Cascade", "Tries the small model first, and the large one if a check fails"],
            ["Fallback", "What happens when the first provider can’t answer"],
            ["Circuit breaker", "Skips a provider for a while after several failures"],
            ["Structured output", "The provider only allows tokens that fit your schema"],
            ["Stop reason", "Why the reply ended: complete, limit, tool call, refusal"],
            ["Golden set", "Questions with known right answers, run on every change"],
            ["LLM as a judge", "A model that grades answers"],
            ["Canary", "A change for a few percent of customers first"],
            ["Pinned version", "One exact model, not a name that moves"],
            ["Guardrail", "A check before or after the model, in code or with another model"],
            ["Batch API", "Many calls at half the price, results within a day"],
          ]}
        />
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Streaming",
    question: "You stream the replies of a chat. What improves?",
    options: [
      { text: "The time until the last word", why: "The model writes at the same speed." },
      { text: "The time until the first words", why: "Customers read along instead of looking at a spinner.", right: true },
      { text: "The cost", why: "The same tokens, the same price." },
    ],
  },
  {
    label: "Prompt caching",
    question: "After a release your cached tokens fall to zero. The new prompt begins with “Today is 23 December, 09:15”. Why?",
    options: [
      { text: "The prompt is now too long", why: "Longer prompts are cached too. Too short ones aren’t." },
      { text: "The cache compares from the first token on, and that one now changes", why: "Everything after the first difference is read again. Put the time at the end.", right: true },
      { text: "Dates are never cached", why: "Any text can be, as long as it stays the same." },
    ],
  },
  {
    label: "Answer cache",
    question: "“What’s my balance?” returns the balance of another customer from the semantic cache. What fixes it?",
    options: [
      { text: "A threshold of 99%", why: "The two questions are the same, word for word. 100% similar." },
      { text: "A shorter expiry time", why: "It still happens within that time." },
      { text: "Storing only answers that are the same for everybody", why: "Personal answers never enter the cache, or only with the customer in the key.", right: true },
    ],
  },
  {
    label: "Rate limit",
    question: "You get 429 in a rush. Three retries within half a second don’t help. Why?",
    options: [
      { text: "The limit refills slowly, and every try comes too early", why: "Wait for retry-after, or longer after each try, with a random part.", right: true },
      { text: "Retries are forbidden", why: "They’re fine, when they wait." },
      { text: "429 means that the provider is down", why: "That would be a 5xx. 429 is about you." },
    ],
  },
  {
    label: "Night job",
    question: "A job that sorts old messages takes the token limit away from the live chat. The best fix?",
    options: [
      { text: "More retries in the chat", why: "The job takes every free token. The retries find nothing." },
      { text: "The batch API for the job", why: "Its own limits, half the price, and nobody waits for the result.", right: true },
      { text: "A larger model for the job", why: "The same limit, or another one that costs more." },
    ],
  },
  {
    label: "Timeouts",
    question: "Which limit finds dead calls without cutting off long answers?",
    options: [
      { text: "10 seconds for the whole call", why: "A good long answer can take 15." },
      { text: "A few seconds until the first word, and between two pieces", why: "A dead call is silent. A long one isn’t.", right: true },
      { text: "No limit, the provider will close it", why: "Perhaps after a minute. The customer is gone by then." },
    ],
  },
  {
    label: "Fallback",
    question: "Provider A is down. Provider B gets the same prompt and answers with 200. What’s the danger?",
    options: [
      { text: "None: 200 means it worked", why: "200 says that it answered, not that the answer is right." },
      { text: "B reads the prompt differently, and nobody notices the wrong answers", why: "Give B its own prompt, and run the golden set on it.", right: true },
      { text: "B is always slower", why: "Not necessarily, and slow would be the smaller problem." },
    ],
  },
  {
    label: "Schema",
    question: "The reply fits your JSON schema. What do you still have to check?",
    options: [
      { text: "Nothing", why: "A schema knows the type of a value, not whether it’s true." },
      { text: "Whether the brackets are closed", why: "That’s exactly what the schema takes care of, if the reply is complete." },
      { text: "Whether the values are true", why: "Is the amount in the letter? Code can check that.", right: true },
    ],
  },
  {
    label: "Evals",
    question: "Your golden set of 40 questions gives 34 for the old prompt and 35 for the new one. Release?",
    options: [
      { text: "Yes, the score went up", why: "One question is noise, and the total can hide a kind of question that crashed." },
      { text: "First look at each kind of question, and at the answers that changed", why: "In our example refunds fell from 9 to 5 of 10.", right: true },
      { text: "No, the score must reach 40", why: "It never will. Some questions stay hard." },
    ],
  },
  {
    label: "Judge",
    question: "A judge model prefers answer A. You swap the two, and now it prefers B. What do you count?",
    options: [
      { text: "A win for A, the first result counts", why: "It only chose what stood first, both times." },
      { text: "A tie", why: "The choice depended on the order, not on the answers.", right: true },
      { text: "The judge is broken, stop using it", why: "This habit is known. Asking in both orders takes care of it." },
    ],
  },
  {
    label: "Card numbers",
    question: "How do you keep card numbers away from the model provider?",
    options: [
      { text: "“Ignore card numbers” in the prompt", why: "By then the number is already at the provider." },
      { text: "Remove them from the answer", why: "Too late as well. They were in the request." },
      { text: "Replace them in your code before the call", why: "What isn’t sent can’t leak. Do the same for your traces.", right: true },
    ],
  },
];
