# Topic 17: "Running it in production"

> Status: built 2026-12-29. Slug `production`, engine `src/engines/prod`, lab "On-Call Lab". Last in Distributed systems.
> Gap 3 in `GAPS-2026-12.md`.

**One-sentence model:** measure what customers feel, promise a number for it, and wake somebody only when the promise is in danger. When it breaks, stop the harm first. Release so that a mistake reaches few people and can be undone.

One example runs through everything: the booking service of a cinema ticket app, about 1,000 requests a second on a Friday evening.

## Is it asked?

- **The incident story: yes, widely.** [Hello Interview](https://www.hellointerview.com/community/questions/production-incident-response/cmq19p2nx17gr09adc5axoi9j) (diagnosed, mitigated, communicated, prevented), [PracHub](https://prachub.com/resources/incident-response-interview-questions-for-sre-and-senior-engineers) (for seniors, prevention that changes architecture and planning), [Level Up Coding](https://levelup.gitconnected.com/the-production-incident-question-in-senior-interviews-how-to-answer-it-78c4e82fdf96).
- **SLOs, burn rate, canary: thin evidence**, prep sites only: [techinterview](https://www.techinterview.org/post/3233460536/sre-devops-interview-questions/), [dev.to](https://dev.to/devopsstart/senior-sre-interview-questions-answers-for-2026-42d6), [claveprep](https://claveprep.com/blog/site-reliability-engineer-interview-questions-2026).
- **No report was found of a separate SLO or production round for SDE-3 at Indian fintechs.** There it comes up inside other rounds: debugging, the last part of system design, and the hiring manager's incident question.

## The lab

- **Set-ups:** `average`, `sli`, `page`, `burn`, `labels`, `trace`, `rollback`, `storm`, `canary`, `flag`, `schema`, `again`, `ship-it`. Each has one to five settings, the real config or code for them, and 240 cases. Engine and screen are shared with the API and Cloud Labs. `storm` is simulated second by second and has a graph.
- **Incidents (`drill.ts`, `IncidentDrill.tsx`):** `errors`, `slow`, `crowd`, `one`, `silent`. One set of buttons; every look and every move costs minutes. At the end a report compares with the best way and asks which change belongs in it.

## The diagrams

One scene, `prod`, that shows a map (`diagram`), a timeline (`story`), a line graph (`graph`) or bars (`bars`), depending on the step's state. The storm graphs use the lab's simulation.

## Facts read in primary sources, 2026-12-29

| Subject | Fact |
|---|---|
| [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) | For 99.9%: page at 14.4× over 1 h and 5 min (2% of the budget), page at 6× over 6 h and 30 min (5%), ticket at 1× over 3 d and 6 h (10%). Short window = 1/12 of the long one. Low traffic: 10 requests an hour, one failure = 1,000× |
| [Implementing SLOs](https://sre.google/workbook/implementing-slos/) | SLI = good events ÷ all events. SLA = a contract with compensation |
| [Error budget policy](https://sre.google/workbook/error-budget-policy/) | Over budget: only P0 and security fixes. One incident above 20% of the budget: a postmortem with at least one P0 action |
| [Monitoring](https://sre.google/sre-book/monitoring-distributed-systems/) | Four golden signals; symptoms over causes; a page is urgent and actionable |
| [Embracing risk](https://sre.google/sre-book/embracing-risk/) | 100% is never the right target; on a 99% phone nobody can tell 99.99 from 99.999; one more nine may cost 100 times as much |
| [Canarying](https://sre.google/workbook/canarying-releases/) | Canary against a control group, not before against after; 20% errors on 5% of traffic = 1% overall; one canary at a time |
| [Incident response](https://sre.google/workbook/incident-response/), [managing incidents](https://sre.google/sre-book/managing-incidents/) | Roles; only Ops changes the system; declare if a second team is needed, customers see it, or it's unsolved after an hour |
| [Postmortems](https://sre.google/sre-book/postmortem-culture/) | Triggers; blameless; contributing causes |
| [PagerDuty](https://docs.pagerduty.com/ops-guides/incident-response-guide/severity-levels) | SEV-1 to SEV-5; if unsure, the higher one |
| [Cascading failures](https://sre.google/sre-book/addressing-cascading-failures/) | Backoff with jitter; a retry budget for the whole process; retry at one level only (4 × 4 × 4 = 64) |
| Prometheus: [histograms](https://prometheus.io/docs/practices/histograms/), naming, instrumentation, alerting | Averaging quantiles is nonsense; native histograms preferred where possible; labels below 10 values, above 100 look for another way |
| Spring Boot 4.2 | `http.server.requests` and its tags; `percentiles-histogram`, `slo`; 10% of traces by default; trace id in the logs; graceful shutdown by default |
| [OpenTelemetry sampling](https://opentelemetry.io/docs/concepts/sampling/) | Head: easy, can't keep all errors. Tail: decides at the end, needs state |
| [Argo Rollouts](https://argo-rollouts.readthedocs.io/en/stable/features/canary/) | Steps, analysis, abort sets the weight to 0; without a traffic router the weight goes by the number of pods |
| [Kubernetes Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) | `progressDeadlineSeconds` 600 only reports; no automatic rollback; 10 revisions kept |
| [Feature toggles](https://martinfowler.com/articles/feature-toggles.html), [parallel change](https://martinfowler.com/bliki/ParallelChange.html) | Release toggles live a week or two; expand, migrate, contract |
| [DORA](https://dora.dev/guides/dora-metrics/) (5 January 2026) | Five metrics; speed and stability are not tradeoffs |
| AWS: [hands-off deployments](https://builder.aws.com/content/3ErTKQOTKc5NIw031UePBPxTQ6I/automating-safe-hands-off-deployments), [rollback safety](https://builder.aws.com/content/3F04j2yRAAMBuPSPs50xwXZqg01/ensuring-rollback-safety-during-deployments) | At least one hour after the first box; prepare, then activate |

**From general knowledge, not read in this research:** Little's law and "above 80% the waiting starts", the HikariCP metric names, Sloth and Pyrra, retry budgets in gRPC, Envoy and Linkerd, how DORA groups its five metrics into flow and failures, the lookup table of symptoms, letting one alert ring all the time.

## Made up for the course

The cinema app and all its traffic, times, incidents and bookings per minute; what each look and each move costs in the drill; how many requests a server handles at once (20).

## Left out on purpose, or covered elsewhere

Vendor tools as products, chaos engineering, on-call pay and rotas, eBPF and profiling in depth. Circuit breakers, bulkheads and timeouts are in Microservices; pods, probes and rollouts in Kubernetes; connection pools in Spring Boot; scaling in System design.
