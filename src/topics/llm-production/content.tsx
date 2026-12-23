import Link from "next/link";
import { Term } from "@/components/content";
import type { CallSpec } from "@/engines/llmops/call-scene";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * The diagrams share their prices, speeds and limits with the LLM Service Lab (src/engines/llmops/sim.ts), so every number in the
 * text can be read off a picture. They are round numbers, not those of a real provider; what real providers do is in the reference.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */
const LARGE: CallSpec = { title: "Large model, reply shown when it’s finished", model: "large", fresh: 6800, out: 550, stream: false };
const STREAMED: CallSpec = { ...LARGE, title: "The same call, streamed", stream: true };

export const content: TopicContent = {
  meta: getTopic("llm-production")!,
  promise:
    "Follow one question through the support assistant of a payments app: past a card-number filter and an answer cache, into a prompt, to a model that is slow, costs money per word and sometimes doesn’t answer, and back to the customer. At each stop, see what goes wrong in production, and what keeps it working.",
  facts: ["30 steps", "LLM Service Lab with 13 challenges", "For any provider, checked against the docs of three"],
  parts: [
    {
      title: "One call",
      scene: "llm-call",
      steps: [
        {
          label: "The call",
          title: "A slow function that costs money",
          state: { calls: [LARGE] },
          body: (
            <>
              <p>
                To your code a model is one HTTP call: text in, text out. But it’s a strange one. It takes <strong>10 seconds</strong>, not 10 milliseconds. You pay for every{" "}
                <Term def="A piece of a word, about four characters of English. Models read and write tokens, and providers count and bill them.">token</Term> in both directions. And the same question can get two different answers.
              </p>
              <p>
                First the model reads your whole prompt (orange). Then it writes the reply, one token after the other (blue). The prompt is long, because the model remembers nothing: instructions, policies and examples go along every time.
              </p>
              <p>
                Why it writes one token at a time is the story of <Link href="/llm-internals">how an LLM writes</Link>. Here it’s about running it.
              </p>
            </>
          ),
        },
        {
          label: "Streaming",
          title: "What does streaming make faster?",
          state: { calls: [LARGE] },
          predict: {
            question: "You switch on streaming, so the provider sends each word as soon as it’s written. What changes?",
            options: ["The whole answer is finished sooner", "Only the first words arrive sooner", "It gets cheaper", "Nothing the customer notices"],
            answer: 1,
            whyTitle: "The first words after 1.8 seconds, the last still after 9.7.",
            why: (
              <>
                The model works exactly as before. You only stop hiding what is already there. For people that’s the difference between “it’s broken” and “it’s answering”. So measure two times:{" "}
                <strong>time to first token</strong> and the time to the last one.
              </>
            ),
            reveal: { calls: [LARGE, STREAMED] },
          },
          fix: (
            <ul>
              <li>
                <strong>Stream whatever a person reads.</strong> From your server to the browser, server-sent events are enough.
              </li>
              <li>
                <strong>Don’t stream what code reads.</strong> Half a JSON object is of no use to a parser.
              </li>
              <li>
                <strong>Check the way in between:</strong> a proxy that buffers responses quietly turns streaming off again.
              </li>
            </ul>
          ),
        },
        {
          label: "The bill",
          title: "Where does the money go?",
          state: { calls: [{ ...STREAMED, title: "6,800 tokens in, 550 out" }] },
          predict: {
            question: "One token out costs five times as much as one token in. This call has 6,800 tokens in and 550 out. What is the larger part of the bill?",
            options: ["The reply: output is five times the price", "The prompt", "Half and half"],
            answer: 1,
            whyTitle: "The prompt: 2.72 of 3.82 cents.",
            why: (
              <>
                There’s twelve times as much of it. But look at the time: nearly all of it goes into writing. A reply half as long saves 0.6 cents and more than four seconds. As a rule of thumb: <strong>input costs you money, output costs you time</strong>.
                Work out both for your own feature before you optimise.
              </>
            ),
            reveal: { calls: [{ ...STREAMED, title: "550 tokens out", bill: true }, { ...STREAMED, title: "Asked for a short answer: 250 tokens out", out: 250, bill: true }] },
          },
          fix: (
            <ul>
              <li>
                <strong>Shorter replies:</strong> ask for them in the prompt (“at most three sentences”). The output limit in the API is only a safety net: it cuts the reply off, it doesn’t make it shorter.
              </li>
              <li>
                <strong>Cheaper prompts:</strong> that’s the next part.
              </li>
              <li>
                <strong>Models that think first</strong> write tokens you don’t see. They are billed as output, and they come before the first word.
              </li>
            </ul>
          ),
        },
        {
          label: "Which model",
          title: "The smallest one that gets it right",
          state: { calls: [{ ...STREAMED, title: "Large model", bill: true }, { ...STREAMED, title: "Small model", model: "small", bill: true }] },
          body: (
            <>
              <p>
                The small model answers in half the time, for a tenth of the money. For “How do I change my PIN?” it’s just as good. For a dispute with three rules in it, in our lab it’s wrong one time in three.
              </p>
              <p>
                So don’t choose one model. <strong>Route</strong>: easy questions to the small one, hard ones to the large one. The router can be a rule, a small classifier, or the small model itself. Or go in steps, a <strong>cascade</strong>: the small
                one tries, a check looks at the answer, and only the failures go up.
              </p>
              <p>
                How do you know where “hard” begins? You measure it, with a set of questions. That’s part 6.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Pay once",
      scene: "llm-cache",
      steps: [
        {
          label: "Prompt caching",
          title: "The provider remembers the start",
          state: { mode: "prompt", order: "stable" },
          body: (
            <>
              <p>
                Of our 6,800 tokens, 6,000 are the same in every call: tools, instructions, examples. With <strong>prompt caching</strong> the provider keeps its work on them for some minutes. The next call that begins the same way pays about a tenth for that
                part, or less.
              </p>
              <p>
                Prompt 1 may cost a little more, because it stores the start. Prompt 2 already costs 0.56 cents instead of 2.72. The first word also comes sooner, because there’s less to read.
              </p>
              <p>
                Nothing changes in the answers. The model still sees every token, and writes a new reply each time. Some providers do this by themselves, others want a mark in the request.
              </p>
            </>
          ),
        },
        {
          label: "Order matters",
          title: "One friendly line at the top",
          state: { mode: "prompt", order: "stable" },
          predict: {
            question: "Somebody adds a line at the very top of the prompt: “It is 09:15. You are talking to Ben.” How much of the 6,000 fixed tokens still comes from the cache?",
            options: ["All of it: the text is the same", "About half", "Nothing", "All but the first line"],
            answer: 2,
            whyTitle: "Nothing. Every call costs the full 2.72 cents again.",
            why: (
              <>
                The cache compares from the first token on, and stops at the <strong>first difference</strong>. Here that’s the first line. No error, no warning: only the bill is five times as high. A changed tool, another order of the tools, or JSON keys
                that come in a random order do the same.
              </>
            ),
            reveal: { mode: "prompt", order: "mixed" },
          },
          fix: (
            <ul>
              <li>
                <strong>Fixed text first, changing text last:</strong> tools, instructions, examples, then the conversation, then time, name and question.
              </li>
              <li>
                <strong>Watch the number of cached tokens</strong> that each response reports. When it falls to zero after a release, somebody touched the start of the prompt.
              </li>
              <li>
                <strong>Know the minimum:</strong> prompts shorter than some 500 to 4,000 tokens, depending on the model, aren’t cached at all.
              </li>
            </ul>
          ),
        },
        {
          label: "Answer cache",
          title: "Not calling the model at all",
          state: { mode: "answers", ask: "same", threshold: 0.9 },
          body: (
            <>
              <p>
                Many customers ask the same thing in other words. A <strong>semantic cache</strong> turns each question into an{" "}
                <Term def="A list of numbers that stands for the meaning of a text. Texts with a similar meaning get similar numbers.">embedding</Term>, looks for the most similar stored one, and if it’s close enough returns that answer. No call, no cost,
                a tenth of a second.
              </p>
              <p>
                It’s a different thing from prompt caching. There, the provider saves work and the model still answers. Here, <strong>you</strong> skip the model, and decide that an old answer is good enough.
              </p>
              <p>“Close enough” is a number that you choose. The next two steps show what depends on it, and what doesn’t.</p>
            </>
          ),
        },
        {
          label: "Look-alikes",
          title: "Almost the same words",
          state: { mode: "answers", ask: "same", threshold: 0.85 },
          predict: {
            question: "The cache returns a stored answer from 85% similarity on. It knows “How do I cancel a card?”. Now somebody asks “How do I cancel a card payment?” What do they get?",
            options: ["A fresh answer from the model", "The steps to cancel their card", "Both answers", "An error"],
            answer: 1,
            whyTitle: "The steps to cancel their card. And they follow them.",
            why: (
              <>
                One more word, 91% similar, a completely different question. An embedding measures what a text is about, not what it wants. “With” and “without”, Germany and Georgia, cancel and don’t cancel: all of them end up close together.
              </>
            ),
            reveal: { mode: "answers", ask: "alike", threshold: 0.85 },
          },
          fix: (
            <ul>
              <li>
                <strong>Set the threshold with data:</strong> collect pairs of questions that look alike and need different answers, and choose a limit that keeps them apart. Fewer hits, but right ones.
              </li>
              <li>
                <strong>Let entries expire,</strong> and delete them when the policy behind the answer changes.
              </li>
              <li>
                <strong>Or don’t:</strong> with fewer than one hit in ten, the cache is often not worth its risk.
              </li>
            </ul>
          ),
        },
        {
          label: "Whose answer?",
          title: "100% similar, and still wrong",
          state: { mode: "answers", ask: "balance", threshold: 0.95 },
          body: (
            <>
              <p>
                Anna asks “What’s my balance?” Her answer is stored. A minute later Ben asks the same, word for word. 100% similar, so he gets <strong>Anna’s balance</strong>.
              </p>
              <p>
                No threshold helps, because the question really is the same. The right answer depends on something that isn’t in the text: who asks. In a payments app this isn’t a bug, it’s a data breach.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Decide what may be stored first:</strong> only answers that are the same for everybody. Any question that needed customer data skips the cache.
              </li>
              <li>
                <strong>Whatever changes the answer belongs in the key:</strong> customer, language, country, product version.
              </li>
              <li>Test it with two accounts, on every release.</li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Token limits",
      scene: "llm-limit",
      steps: [
        {
          label: "The limit",
          title: "A bucket that refills all the time",
          state: { traffic: "calm", retry: "none", tokens: 7000 },
          body: (
            <>
              <p>
                Providers limit how much you may use: requests per minute, and above all <strong>tokens per minute</strong>. It works like a bucket. Each call takes its tokens out, and it refills steadily.
              </p>
              <p>
                Here 240,000 tokens a minute sounds like plenty. With 7,000 per call it’s <strong>34 calls a minute</strong>. When the bucket is empty, you get status <code>429</code>.
              </p>
              <p>
                The limit counts for your whole organisation, for each model or group of models. So your chat, your tests and the script of a colleague all drink from the same bucket.
              </p>
            </>
          ),
        },
        {
          label: "Retry at once?",
          title: "Payday, 52 questions in 5 seconds",
          state: { traffic: "burst", retry: "none", tokens: 7000 },
          predict: {
            question: "Without retries, 17 customers get an error. You add three more tries, 0.2 seconds apart. How many get an error now?",
            options: ["None", "About 4", "Still 17", "More than 17"],
            answer: 2,
            whyTitle: "Still 17. You only turned 17 rejected calls into 68.",
            why: (
              <>
                In 0.6 seconds the bucket refills by 2,400 tokens, and one call needs 7,000. All tries come too early. It can get worse: with some providers, rejected calls count towards the limit too.
              </>
            ),
            reveal: { traffic: "burst", retry: "now", tokens: 7000 },
          },
          fix: (
            <ul>
              <li>
                <strong>Read the header:</strong> <code>retry-after</code> says how long to wait.
              </li>
              <li>
                <strong>Without it, back off:</strong> 2, 4, 8, 16 seconds, each with a random part, so that not everybody comes back at the same moment. In this picture that brings the 17 errors to 0. But the last customers wait for half a minute.
              </li>
              <li>
                <strong>Retry in one place.</strong> Most SDKs already try again twice. With your own loop around it, 3 tries become 9.
              </li>
            </ul>
          ),
        },
        {
          label: "Need less",
          title: "The same rush, with cached prompts",
          state: { traffic: "burst", retry: "none", tokens: 1000 },
          body: (
            <>
              <p>
                Waiting spreads the rush over time. The better question is why each call needs so much. 6,000 of its 7,000 tokens are the fixed text.
              </p>
              <p>
                Some providers don’t count tokens read from the prompt cache towards the limit. Claude’s API works like that by default. So each call takes 1,000 instead of 7,000, and the same limit carries <strong>seven times as many</strong>. Not one 429.
              </p>
              <p>
                Other levers: shorter prompts, a smaller model with its own limit, a queue in front with a fixed pace, or a higher limit. And say “busy, one moment” early, instead of letting everybody wait.
              </p>
            </>
          ),
        },
        {
          label: "The night job",
          title: "Somebody else empties the bucket",
          state: { traffic: "calm", retry: "none", tokens: 1000 },
          predict: {
            question: "Traffic is calm. At second 5, a colleague starts a job that sorts 4,500 old messages, with the same API key. What happens to the chat?",
            options: ["Nothing, the calls are small", "It gets a little slower", "Nearly every question fails", "The job fails, the chat goes on"],
            answer: 2,
            whyTitle: "14 of 15 questions fail.",
            why: (
              <>
                The job sends as fast as it can. It takes every token the moment it’s free, and finds nothing wrong with that. There’s no line of code in the chat that you could blame, and the same thing happens with a load test or one user’s script.
              </>
            ),
            reveal: { traffic: "calm", retry: "none", tokens: 1000, job: "live" },
          },
          fix: (
            <ul>
              <li>
                <strong>Use the batch API</strong> for work that nobody is waiting for. It has its own limits, costs half at the big providers, and delivers within 24 hours, often much sooner.
              </li>
              <li>
                <strong>Give each feature its own share:</strong> a key or project with its own limit, so that the chat always has room.
              </li>
              <li>
                <strong>Limit each user</strong> in your own service. The provider only knows you.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Provider down",
      scene: "llm-story",
      steps: [
        {
          label: "Which errors?",
          title: "Retry, or don’t",
          state: { story: "errors" },
          body: (
            <>
              <p>Ask one question about each error: can it be gone in a moment?</p>
              <ul>
                <li>
                  <strong>Yes:</strong> 429 (limit), 500, 503, 529 (overloaded), a broken connection, a timeout. Wait, then try again, two or three times.
                </li>
                <li>
                  <strong>No:</strong> 400 (your request is wrong), 401 and 403 (key), 413 (too large). It will fail each time. Raise an alarm, and don’t retry.
                </li>
                <li>
                  <strong>Not an error, but look:</strong> a 200 whose stop reason says “refused” or “out of tokens”.
                </li>
              </ul>
              <p>
                Trying twice is safe here, because a model call changes nothing. When it calls <em>tools</em> that do, you need idempotency keys: see <Link href="/agents">AI agents</Link>.
              </p>
            </>
          ),
        },
        {
          label: "One time limit",
          title: "Calls that never answer",
          state: { story: "errors" },
          predict: {
            question: "Some calls hang for a whole minute. To protect customers, somebody stops every call after 10 seconds. What happens?",
            options: ["Only the dead calls are stopped", "Long, good answers are cut off too", "Nothing: no call takes 10 seconds", "The provider slows down"],
            answer: 1,
            whyTitle: "Long answers stop in the middle of a sentence.",
            why: (
              <>
                A long answer takes 12 or 15 seconds, and is perfectly healthy. The time for the whole call says nothing about whether it’s alive. And a dead call still keeps the customer waiting for 10 seconds. In the lab, this limit cuts off 29 good
                answers.
              </>
            ),
            reveal: { story: "deadline" },
          },
          fix: (
            <p>
              What tells a dead call from a long one? A dead one sends <strong>nothing</strong>. So don’t limit the whole call, limit the silence. That’s the next step.
            </p>
          ),
        },
        {
          label: "Two time limits",
          title: "Limit the silence",
          state: { story: "first-word" },
          body: (
            <>
              <p>With streaming, you see that a call is alive. So use two limits:</p>
              <ul>
                <li>
                  <strong>Until the first word:</strong> 3 seconds here. Take what 99% of your calls need, and add a little.
                </li>
                <li>
                  <strong>Between two pieces:</strong> about 5 seconds. A call that starts and then goes quiet is dead too.
                </li>
              </ul>
              <p>
                When one runs out, cancel the call and send it again. The customer has the first words after 4 seconds, not after 60. A total limit can stay as a last safety net, at a minute or more.
              </p>
              <p>Models that think before they answer need more time until the first word, so set the limit for each model.</p>
            </>
          ),
        },
        {
          label: "Provider B",
          title: "Down for three minutes",
          state: { story: "first-word" },
          predict: {
            question: "Provider A returns 503 for minutes, so your code sends the same prompt to a model of provider B. What do customers get?",
            options: ["The same answers, from another model", "An answer each time, and some of them wrong", "Mostly errors", "Answers in the wrong language"],
            answer: 1,
            whyTitle: "An answer each time. In the lab, 15 of them wrong.",
            why: (
              <>
                You wrote and tuned that prompt for A, over weeks. B weighs the same sentences differently, and overlooks rules that A follows. No dashboard turns red, because every call returns 200. A fallback that nobody has tested is a release in the middle of
                an outage.
              </>
            ),
            reveal: { story: "same-prompt" },
          },
          fix: (
            <ul>
              <li>
                <strong>Keep a prompt for B,</strong> and run the same test questions against it on every change.
              </li>
              <li>
                <strong>Send B some traffic every day,</strong> 1% is enough. Then you know that key, limits and format work.
              </li>
              <li>
                <strong>Or go down a step:</strong> stored answers, a smaller model of A, a form, a person. Not every feature needs a second provider. And check first that you may send B this data.
              </li>
            </ul>
          ),
        },
        {
          label: "Circuit breaker",
          title: "Stop asking for a while",
          state: { story: "own-prompt" },
          body: (
            <>
              <p>
                With a tested prompt, B gives the right answers. One thing is left: if every customer first waits for two failed calls to A, everybody is slow for the whole outage.
              </p>
              <p>
                A <strong>circuit breaker</strong> remembers. After a few failures in a row it sends everything straight to B. After 30 seconds it lets one test call through to A, and goes back if that works. It’s the same pattern as between{" "}
                <Link href="/microservices">microservices</Link>.
              </p>
              <p>
                Don’t count 429 as a failure of the provider: there, you’re the one sending too much. Moving that load to B can be right, but it’s another decision.
              </p>
            </>
          ),
        },
        {
          label: "Half a reply",
          title: "An error after 200 OK",
          state: { story: "midstream" },
          body: (
            <>
              <p>
                With streaming, the status code comes first: <code>200</code>. If the provider fails after that, the error arrives as an event <strong>inside the stream</strong>, or the connection just ends. The customer has already read half an answer.
              </p>
              <p>Your HTTP client is happy, and SDKs usually don’t retry this. You have to notice it yourself.</p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>A reply is only complete with its end event.</strong> Without one, it’s broken, whatever the status code says.
              </li>
              <li>
                <strong>Show that it’s unfinished,</strong> ask again, and replace the text. Two halves of two different answers don’t fit together.
              </li>
              <li>
                <strong>Save the reply only when it’s complete,</strong> to the history as well as to the cache.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Usable JSON",
      scene: "llm-story",
      steps: [
        {
          label: "“JSON only”",
          title: "Asking nicely",
          state: { story: "json-text" },
          body: (
            <>
              <p>
                The assistant also reads dispute letters and fills in a form. So the prompt says: “Answer in JSON only.” It works in every demo.
              </p>
              <p>
                In production, one letter in some dozens comes back as <em>“Sure! Here is the JSON:”</em>, in a code block, or with a comma too many. The model writes what’s <strong>likely</strong>. Your parser needs what’s <strong>certain</strong>.
              </p>
            </>
          ),
          fix: (
            <p>
              Don’t repair it with regular expressions, and don’t write “ONLY JSON!!!” in capitals. All large providers can enforce the format. The next step shows how.
            </p>
          ),
        },
        {
          label: "A schema",
          title: "Only what fits",
          state: { story: "json-schema" },
          body: (
            <>
              <p>
                You send a <strong>JSON schema</strong> along with the call. While the model writes, the provider only allows tokens that still fit it. The word “Sure” can’t come out any more, because no JSON object begins with it.
              </p>
              <p>Two cases are left, so look at the stop reason before you parse:</p>
              <ul>
                <li>
                  <strong>Out of tokens:</strong> the JSON simply ends in the middle.
                </li>
                <li>
                  <strong>Refused:</strong> the model declined to answer.
                </li>
              </ul>
              <p>And give the model a way out. A required field without “not in the letter” as an option makes it invent something.</p>
            </>
          ),
        },
        {
          label: "Right shape, wrong value",
          title: "$12.00 instead of $1,200.00",
          state: { story: "json-schema" },
          predict: {
            question: "Every reply now fits the schema. What can still be wrong?",
            options: ["Nothing: the schema guarantees it", "The values themselves", "The names of the fields", "The order of the letters"],
            answer: 1,
            whyTitle: "The values. 12.00 is a perfectly valid number.",
            why: (
              <>
                A schema checks the <strong>shape</strong>, never the <strong>truth</strong>. The letter says 1,200.00, the model read 12.00, and the form is saved without a complaint. This mistake costs more than broken JSON, because nobody sees it.
              </>
            ),
            reveal: { story: "json-value" },
          },
          fix: (
            <ul>
              <li>
                <strong>Compare with the source:</strong> is this amount in the letter? Is the date in the past? Does the customer exist?
              </li>
              <li>
                <strong>Ask again once,</strong> with the exact error. After that, a person.
              </li>
              <li>
                <strong>Let your code decide what counts:</strong> the model reads the letter, your code checks the limit and moves the money.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Is it good?",
      scene: "llm-eval",
      steps: [
        {
          label: "Golden set",
          title: "Tests for answers",
          state: { view: "set" },
          body: (
            <>
              <p>
                You change one sentence in the prompt. Is it better now? Three tries by hand don’t tell you. A <strong>golden set</strong> does: real questions, each with what a right answer must contain. Run all of them, and count.
              </p>
              <p>Start with 50, taken from real traffic, not made up. Then add every complaint and every answer that went wrong. Cover each kind of question, also the ones the assistant should refuse.</p>
              <p>
                Check with code whatever code can check: is the amount there, does it link the right policy, is the JSON valid? That’s fast, cheap and never in a bad mood. Only the rest needs a judge.
              </p>
            </>
          ),
        },
        {
          label: "Better or worse?",
          title: "34 against 35",
          state: { view: "compare", by: "total" },
          predict: {
            question: "Prompt 2 sounds friendlier, and gets 35 of 40 right instead of 34. Do you release it?",
            options: ["Yes: it’s better", "No: look at each kind of question first", "Yes, but only on a Tuesday", "No: 40 questions are never enough"],
            answer: 1,
            whyTitle: "No. Refunds fell from 9 to 5 of 10.",
            why: (
              <>
                It gained on fees and disputes, and lost on refunds. The total hides that. For your customers, wrong refund answers cost real money. And one more right answer out of 40 is <strong>noise</strong> anyway: run the same prompt twice, and it can
                move by that much.
              </>
            ),
            reveal: { view: "compare", by: "kind" },
          },
          fix: (
            <ul>
              <li>
                <strong>A rule for each kind:</strong> none may fall by more than, say, two questions. Then a machine can block the release.
              </li>
              <li>
                <strong>More questions where it matters.</strong> With 10 per kind you see a crash. For small differences you need hundreds.
              </li>
              <li>
                <strong>Look at the changes, not only the score:</strong> read the five answers that broke.
              </li>
            </ul>
          ),
        },
        {
          label: "The judge",
          title: "A model that grades models",
          state: { view: "judge" },
          body: (
            <>
              <p>
                Is the answer friendly, complete, true to the policy? Code can’t tell, and people are too slow for every change. So another model judges. It works, if you know its habits:
              </p>
              <ul>
                <li>
                  <strong>Order:</strong> it may prefer the answer it sees first. Ask twice with the two swapped, and call it a tie if the choice changes.
                </li>
                <li>
                  <strong>Style:</strong> it likes long, confident, well-formatted answers. Tell it what to look for, one question at a time: “Does it name the 30-day limit? Yes or no.”
                </li>
                <li>
                  <strong>Family:</strong> it can prefer texts of its own model. Use another one as the judge.
                </li>
              </ul>
              <p>
                And test the judge: let people grade 50 answers, and see how often it agrees with them. Before you know that, its score means nothing.
              </p>
            </>
          ),
        },
        {
          label: "Release",
          title: "Three gates",
          state: { view: "release" },
          body: (
            <>
              <p>A prompt is code. It lives in git, has a version number, and goes the same way as code:</p>
              <ul>
                <li>
                  <strong>Golden set</strong> in the build. Worse means blocked.
                </li>
                <li>
                  <strong>A few percent of customers.</strong> Watch what they do: thumbs down, the same question again, “I want to talk to a person”. The set only knows yesterday’s questions.
                </li>
                <li>
                  <strong>Everybody,</strong> with the old version one switch away.
                </li>
              </ul>
              <p>
                In the lab a prompt that is worse gives wrong answers to 29 customers without gates, to one with a small first group, and to none with the golden set. Text, model, settings, search index: whichever you change, it takes the same way.
              </p>
            </>
          ),
        },
        {
          label: "“latest”",
          title: "Worse since three o’clock, and nobody did anything",
          state: { view: "latest" },
          body: (
            <>
              <p>
                No deploy, no new prompt, no errors. But since three o’clock, more and more customers complain. Your code asks for a model by a name such as <code>latest</code>, and the provider moved that name to a new version.
              </p>
              <p>
                The new model is better on average. Your prompt was tuned for the old one. All your gates stand at the release, and there was no release.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Pin the exact version,</strong> and save which one answered with every reply.
              </li>
              <li>
                <strong>Move on purpose:</strong> golden set, a few percent, everybody. Old versions get switched off one day, so note the date.
              </li>
              <li>
                <strong>Run the golden set every night too.</strong> It then also notices what you didn’t change.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Run it",
      scene: "llm-story",
      steps: [
        {
          label: "Traces",
          title: "Why did it say that?",
          state: { story: "trace" },
          body: (
            <>
              <p>
                A customer complains about yesterday’s answer. With normal logs you find “200, 9.7 s”. You need one <strong>trace</strong> per question, with every stop on its way and:
              </p>
              <ul>
                <li>
                  <strong>versions:</strong> prompt, exact model, search index
                </li>
                <li>
                  <strong>tokens:</strong> in, cached, out, and so the cost
                </li>
                <li>
                  <strong>times:</strong> first word, last word, tries, fallback yes or no
                </li>
                <li>
                  <strong>result:</strong> stop reason, checks, thumbs up or down
                </li>
              </ul>
              <p>
                OpenTelemetry has names for them, such as <code>gen_ai.usage.input_tokens</code>. They are still marked as “in development”, so keep them in one place in your code. A bad answer with its trace is your next golden question.
              </p>
            </>
          ),
        },
        {
          label: "Card numbers",
          title: "“Please ignore card numbers”",
          state: { story: "trace" },
          predict: {
            question: "Customers paste card numbers into the chat. You add to the prompt: “Ignore card numbers and never repeat them.” Where do the numbers still end up?",
            options: ["Nowhere: the model ignores them", "At the provider, and in your traces", "Only in the browser", "In the answer"],
            answer: 1,
            whyTitle: "At the provider, and in your own traces.",
            why: (
              <>
                To read your instruction, the model needs the prompt, and the number is in it. It has left your service before the model could ignore anything. And if your traces store prompts, you now have a second place with full card numbers.
              </>
            ),
            reveal: { story: "card-prompt" },
          },
          fix: (
            <ul>
              <li>
                <strong>Replace it in code, before the call:</strong> 13 to 19 digits with a valid check digit become <code>[CARD_1]</code>. If the answer needs the number, your code puts it back.
              </li>
              <li>
                <strong>Names and addresses</strong> are harder. Leave out what the task doesn’t need, and use a detector for the rest.
              </li>
              <li>
                <strong>Know the contract:</strong> how long does the provider keep prompts, in which region, and may it train on them?
              </li>
            </ul>
          ),
        },
        {
          label: "All together",
          title: "One question, all the way",
          state: { story: "path" },
          body: (
            <>
              <p>This is also your answer when somebody asks you to design an LLM feature. Walk along the path, and say at each stop what can go wrong:</p>
              <ol>
                <li>Filter private data, limit each user</li>
                <li>Answer cache, for general questions only</li>
                <li>Router, then a prompt with the fixed text first</li>
                <li>Provider: two time limits, retries that wait, a tested second one</li>
                <li>Stream to people, check for code</li>
                <li>Trace, and a golden set in front of every change</li>
              </ol>
              <p>
                Now break it yourself: the <Link href="/llm-production/lab">LLM Service Lab</Link> sends 240 questions through this path. How to find the right documents is in <Link href="/rag">RAG</Link>, how to act on the answer in{" "}
                <Link href="/agents">AI agents</Link>.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "Ten minutes of traffic through the support assistant of a payments app: 240 questions, one shared token limit, two providers. Each dot is one question. Change one thing, and the same ten minutes run again. Open a red dot to see what happened, second by second.",
    items: ["Twenty seconds of spinner", "The answer to another question", "Somebody else’s balance", "The job that silenced the chat", "The call that never answers", "“Sure! Here is your JSON”", "Nobody changed anything"],
  },
  reference,
  quiz,
  footnote:
    "LLM features in production, explained visually · Prices, speeds, limits and error rates in the diagrams and the lab are round, invented numbers, the same for all of them. What providers really do was checked against the docs of Anthropic, OpenAI and Google, and the OpenTelemetry conventions for generative AI, in December 2026. These change often: check the current page before you rely on a number.",
};
