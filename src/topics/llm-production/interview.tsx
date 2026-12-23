import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The questions GenAI and backend interviews ask about running LLM features: latency, cost, caching, rate limits, fallback, structured output, evals and observability, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="Your assistant takes 10 seconds to answer. What do you do?"
        tests="Whether you split the time before you optimise."
        follow="The first word alone takes 4 seconds. Why? (A long prompt without prompt caching, a model that thinks first, waiting for a rate limit, or slow steps before the call, such as search.)"
        href="/llm-production/explain#2"
        where="Explain: What does streaming make faster?"
      >
        I measure two times: until the first word, and until the last. The first depends on what happens before the call and on how much the model has to read. The second depends on how much it writes. So I stream first, because people then wait two seconds instead of ten. Then I
        ask for shorter answers, cache the fixed part of the prompt, and send easy questions to a smaller model.
      </Drill>

      <Drill
        q="The bill for your LLM feature doubled. How do you find out why?"
        tests="Whether you know what the cost is made of, and whether you measure it."
        follow="Traffic is the same, and cached tokens fell to zero. (Somebody put something that changes at the start of the prompt: a time, a name, or tools in another order.)"
        href="/llm-production/lab#c=prompt-cache"
        where="Lab: Paying for the same 6,000 tokens"
      >
        Cost is calls times tokens times price, so I look at each: more calls, for example from retries or one user’s script; more tokens per call, in or out; fewer tokens from the cache; or a more expensive model. That needs a trace per call with token counts, model and
        feature. Then I fix the largest part. Often that’s a long fixed prompt that isn’t cached.
      </Drill>

      <Drill
        q="Prompt caching and semantic caching: what’s the difference?"
        tests="Two things with nearly the same name. Many people mix them up."
        follow="Which one can give a wrong answer? (Only the semantic one. With prompt caching the model still sees the whole prompt and writes a new reply.)"
        href="/llm-production/explain#7"
        where="Explain: Not calling the model at all"
      >
        Prompt caching is at the provider. It keeps the work on the start of a prompt, so the next call with the same start is cheaper and starts sooner. The model still answers. A semantic cache is mine: I store whole answers, and return one when a new question is similar enough.
        That saves the whole call, but “similar” can be wrong, so I need a tested threshold, an expiry, and only answers that are the same for everybody.
      </Drill>

      <Drill
        q="How do you handle rate limits of the provider?"
        tests="Whether there’s more than “retry with backoff”."
        follow="Backoff works, but customers wait for 30 seconds. (Then I need fewer tokens or more limit: cached prompts where they don’t count, batch for jobs, a smaller model, a second provider.)"
        href="/llm-production/lab#c=rate-limit"
        where="Lab: 429 on payday"
      >
        The limit is mostly tokens per minute, shared by everything that uses my account. On a 429 I respect retry-after, or wait longer each time with a random part, two or three tries, in one place only. Then I lower the need: cached prompts, shorter output, batch jobs
        through the batch API. And I limit each user in my own service, so that one can’t use it up for all.
      </Drill>

      <Drill
        q="Your LLM provider is down. What do your users see?"
        tests="Fallback as a design decision, not as an if."
        follow="How do you know the second provider gives good answers? (Its own prompt, the same golden set on every change, and a little real traffic every day.)"
        href="/llm-production/lab#c=outage"
        where="Lab: The provider is down"
      >
        Retries cover a few seconds. For minutes I need a plan for each feature: a second provider with its own tested prompt, stored answers, or honest text with a form or a person. A circuit breaker stops asking the broken one after a few failures, and tries again after half a
        minute. I also check beforehand that the second provider may see this data.
      </Drill>

      <Drill
        q="Which timeouts do you set for an LLM call?"
        tests="Whether you’ve run one. A normal HTTP timeout is the wrong answer."
        follow="And if the stream breaks after 200 OK? (The reply only counts with its end event. Mark it as unfinished, ask again, replace it.)"
        href="/llm-production/lab#c=hang"
        where="Lab: The call that never answers"
      >
        I stream, and set two: one until the first token, a few seconds, and one between two pieces. A dead call is silent, a long one isn’t. One limit for the whole call either cuts good long answers or leaves people waiting for dead ones. I set the first one per model, because
        models that think first need longer.
      </Drill>

      <Drill
        q="How do you get reliable JSON out of a model?"
        tests="Shape against truth."
        follow="The schema is fulfilled, and the amount is wrong. (A schema can’t see that. Compare the value with the source in code, ask again once with the error, then a person.)"
        href="/llm-production/lab#c=bad-json"
        where="Lab: “Sure! Here is your JSON”"
      >
        I send a JSON schema with the call, so the provider only allows tokens that fit it. I check the stop reason, because a reply can still end early or be refused. Then my code validates the values: ranges, dates, does this customer exist, is the amount in the document. Fields
        may be “unknown”, otherwise the model invents something.
      </Drill>

      <Drill
        q="How do you test a prompt change?"
        tests="The most important question for senior roles. “I try a few examples” ends the interview."
        follow="The score went from 85% to 87%. Is it better? (Perhaps not. Look at each kind of question, at the answers that changed, and at how much the score moves when you run the same prompt twice.)"
        href="/llm-production/lab#c=bad-release"
        where="Lab: The small prompt fix"
      >
        With a golden set: real questions, and what a right answer must contain. Code checks whatever it can, a judge model grades the rest, and I’ve compared that judge with people. It runs in the build, and a drop in any kind of question blocks the release. Then a few percent of
        customers, then everybody, with a quick way back. Each wrong answer from production becomes a new test.
      </Drill>

      <Drill
        q="Can you trust an LLM as a judge?"
        tests="Whether you know its weaknesses and still get something out of it."
        follow="How would you compare two prompts with it? (Show both answers in both orders, and count a win only if the choice stays the same.)"
        href="/llm-production/explain#25"
        where="Explain: A model that grades models"
      >
        Within limits. It can prefer the first answer, longer ones, and texts of its own model. So I ask narrow yes-or-no questions with a clear rule, swap the order in comparisons, use another model than the one I test, and measure how often it agrees with people on about 50
        graded answers. If two people don’t agree with each other, the rule is unclear, not the judge.
      </Drill>

      <Drill
        q="Answers got worse overnight. Nobody deployed. Where do you look?"
        tests="Calm, and a list of what can change without you."
        follow="How would you have noticed it before your customers? (A golden set every night, and an alarm on thumbs down and handovers to people.)"
        href="/llm-production/lab#c=silent-upgrade"
        where="Lab: Nobody changed anything"
      >
        At what changes without a deploy: the model behind a name like “latest”, documents in the search index, a fallback that has been active since last night, other questions from customers. My traces hold the exact model version, prompt version and index version for each
        answer, so I compare a good one with a bad one. Then I pin the version.
      </Drill>

      <Drill
        q="May customer data go to an LLM provider?"
        tests="In a bank or fintech, this decides about the whole project."
        follow="A customer types a card number into the chat. (Find it in code, replace it before the call and before the trace, and put it back in the answer only if needed.)"
        href="/llm-production/lab#c=card-numbers"
        where="Lab: Card numbers in the prompt"
      >
        Only what the task needs, and only under a contract that says how long it’s kept, where, and that nobody trains on it. Card numbers and passwords never: my code replaces them before the call. An instruction in the prompt doesn’t help, because then the data has already
        left. The same goes for traces, which I store redacted, with access rights and an expiry date.
      </Drill>

      <Drill
        q="Design a support assistant for a payments app, 50,000 questions a day."
        tests="Structure, numbers, and what happens when things fail."
        follow="What do you build first? (One kind of question, one model, streaming, traces and a golden set of 50. Router, caches and a second provider come when the numbers ask for them.)"
        href="/llm-production/reference/design-answer"
        where="Reference: Design it in 45 minutes"
      >
        First numbers: 50,000 a day is about 0.6 a second, perhaps 3 at peak. With 7,000 tokens each, that’s 1.3 million tokens a minute at peak, so prompt caching isn’t optional. Then the path: filter private data, limit users, cache general answers, route by difficulty, search the
        documents, call with two time limits and a tested fallback, stream, check, trace. And a golden set in front of every change.
      </Drill>
    </Prose>
  ),
};
