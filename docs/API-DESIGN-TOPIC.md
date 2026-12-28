# Topic 16: "API design: REST, GraphQL and gRPC"

> Status: built 2026-12-28. Slug `api-design`, engine `src/engines/api`, lab "API Lab". After System design in the menu.
> Gap 2 in `GAPS-2026-12.md`.

**One-sentence model:** an API is a promise to programs that you can't see. Decide what a repeated call does, what an old client sees after your change, and how much one call may cost. The style comes last.

One example runs through everything: a food delivery API with restaurants, dishes, orders and couriers.

## Is it asked?

Yes, but the evidence is thin: prep sites, no counts. They agree on three things: the expected answer to "REST, GraphQL or gRPC?" is a mix with reasons; senior candidates stand out with idempotency, versions, structured errors and limits; and payment companies ask for idempotency and cursors early.
[REST vs gRPC vs GraphQL](https://www.interviewsvector.com/decisions/rest-vs-grpc-vs-graphql), [senior REST questions](https://www.greatfrontend.com/blog/senior-rest-api-developer-interview-questions-advanced-topics-and-answers), [a mock interview](https://medium.com/system-design-interviews-simplified/system-design-mock-interview-rest-graphql-and-grpc-7a5a3964977c), [idempotency and cursors](https://prachub.com/concepts/api-design-idempotency-and-cursor-pagination), [paging questions](https://prachub.com/resources/api-pagination-interview-questions-cursors-consistency-and-rate-limits), [Stripe's round](https://www.tryexponent.com/blog/stripe-system-design-interview), [a walkthrough](https://dglearning.substack.com/p/api-design-interview-a-complete-walkthrough).

## The lab

Fourteen problems. Each is two or three settings, the real request, Java, GraphQL or .proto text for them, and **240 cases**. The first option of each setting is the broken start. The obvious fix fails for a reason you can read. The engine and the screen are shared with the Cloud Lab (`src/engines/setups`, `src/components/lab/SetupLab.tsx`).

`twice`, `pages`, `lost`, `errors`, `change`, `export`, `live`, `screen`, `nplus`, `deep`, `proto`, `deadline`, `balance`, `ship-it`.

## Facts read in primary sources, 2026-12-28

| Subject | Fact |
|---|---|
| HTTP, RFC 9110 | Safe: GET, HEAD, OPTIONS, TRACE. Idempotent: those, PUT and DELETE. A client shouldn't repeat others by itself unless it knows that it's safe. 409, 412, 422, 202 as in the reference page |
| RFC 6585 | 428: the request must be conditional. 429 may have Retry-After |
| RFC 9457 | problem+json (July 2023, replaces 7807): type, status, title, detail, instance, and own members |
| RFC 9745, 8594 | `Deprecation: @<Unix seconds>` (March 2025); `Sunset: <HTTP date>`, a hint |
| RFC 10008 | The QUERY method (June 2026): safe, idempotent, with a body |
| RFC 7396 | Merge patch: null removes a member |
| Idempotency-Key | Still a draft (-09, November 2026): 400 without a required key, 422 for another payload, 409 while the first is in progress |
| RateLimit headers | Still a draft (-12) |
| Stripe | Keys kept at least 24 hours; other parameters with the same key are an error; versions by date, pinned per account; pages of 10, 100 at most |
| Google AIP | 158: opaque page tokens, page size cut to the maximum, a short page isn't the end. 180: what is compatible. 151: an operation above about 10 seconds. 155: request_id |
| GitHub GraphQL | 5,000 points an hour; first or last from 1 to 100 required; 500,000 nodes per call; 10 seconds |
| Spring | Framework 7: API versions on mappings, a deprecation handler for the headers. ProblemDetail, `spring.mvc.problemdetails.enabled`. GraphQL: `@BatchMapping` with a DataLoader |
| Server-sent events | The browser reconnects and sends Last-Event-ID; a comment line about every 15 s for proxies; 6 connections per browser and domain with HTTP/1.1, 100 streams by default with HTTP/2 |
| GraphQL | Partial data comes with 2xx; mutations run one after the other, query fields may run side by side; trusted documents are an allowlist by hash, not for public APIs; evolve without versions |
| gRPC | No deadline by default; passed on by default in Java and Go; DEADLINE_EXCEEDED may mean that the work was done; one long HTTP/2 connection sticks to one pod behind an L4 balancer; browsers need gRPC-Web and a proxy |
| Protobuf | Never reuse a field number; reserve number and name; first enum value 0 is UNSPECIFIED |

**From general knowledge, not read in this research:** the gRPC to HTTP pairs in the reference table, the names of the breaking-change tools, `maxConnectionAge` making a gRPC Java client look up addresses again, GraphQL Java's two instrumentation classes, Spring Data's `Window` and `ScrollPosition`.

## Made up for the lab

- How often an answer gets lost, how long a trip takes (60 to 400 ms), how long a report takes (8 to 408 s), how large the home screen is (310 and 24 KB).
- 20,000 requests a second for the live updates, 1,500 calls a second for one gRPC server.
- The limits in the goals: 10,000 rows per query, one second for the screen, 2.5 seconds for a courier.
- The Java, GraphQL and .proto texts are written by hand and **not** compiled.

## Left out on purpose, or covered elsewhere

HATEOAS, SOAP, OData, GraphQL federation (one line at most in an interview), API gateways as products. Payment flows with a provider in between, webhooks and reconciliation are in Payments; OAuth and object permissions in Login and API security; rate limiting algorithms in System design; schema registries in Kafka.
