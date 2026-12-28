import type { QuizQuestion } from "../types";

export const quiz: QuizQuestion[] = [
  {
    label: "Errors",
    question: "Somebody orders from a restaurant that has just closed. What does the API answer?",
    options: [
      { text: "200 with { “error”: “closed” }", why: "Libraries, retries and monitoring read the status code. For them this was a success." },
      { text: "500 with a clear sentence", why: "500 means “our fault, try later”. The app would send the same order again and again." },
      { text: "422 with problem+json and a type", why: "The caller can’t succeed with this order right now, and the type tells the app what to show.", right: true },
    ],
  },
  {
    label: "Retries",
    question: "How does an idempotency key have to be made?",
    options: [
      { text: "A new random one for each try", why: "Then the second try looks like a new order. That’s the very problem." },
      { text: "One for each action, the same with every try", why: "Only then can the server see that it’s the same order.", right: true },
      { text: "From the customer’s id", why: "Then the customer could only ever order once." },
    ],
  },
  {
    label: "Methods",
    question: "DELETE /orders/7714 is sent twice. The second answer is 404. Is DELETE still idempotent?",
    options: [
      { text: "Yes, the state is the same", why: "Idempotent is about what’s on the server afterwards, not about the answer.", right: true },
      { text: "No, the answers differ", why: "They may differ. The order is gone after one call, and gone after two." },
      { text: "Only with an idempotency key", why: "A key is for POST. DELETE has this property by itself." },
    ],
  },
  {
    label: "Edits",
    question: "A PATCH comes without If-Match, and your API works with ETags. What’s the best answer?",
    options: [
      { text: "Save it, the caller will know", why: "One old script like that overwrites everybody else’s changes." },
      { text: "412 Precondition Failed", why: "412 means that a version was sent and is out of date. Here none was sent." },
      { text: "428 Precondition Required", why: "It says: tell me first which version you’ve seen.", right: true },
    ],
  },
  {
    label: "Lists",
    question: "A cursor holds only the time of the last order. When does an order get lost?",
    options: [
      { text: "When a new order comes in", why: "New ones come in at the top. The cursor points to a place further down, so they don’t matter." },
      { text: "When two orders have the same time and the page ends between them", why: "“Earlier than this time” leaves out the second one. Compare time and id together.", right: true },
      { text: "Never", why: "Times aren’t unique, above all when many rows are imported at once." },
    ],
  },
  {
    label: "Change",
    question: "Which change can go out without asking anybody?",
    options: [
      { text: "A new optional field in the answer", why: "Callers skip fields that they don’t know, if you’ve told them to.", right: true },
      { text: "A better name for a field", why: "For old callers, that’s a removed field." },
      { text: "A new required field in the request", why: "Old callers don’t send it, so all their calls fail." },
    ],
  },
  {
    label: "Waiting",
    question: "A report takes four minutes. What does POST /reports answer?",
    options: [
      { text: "200 after four minutes, with longer timeouts", why: "The connection would have to live that long. A tunnel or a release ends it." },
      { text: "202 at once, with the address of a job", why: "The work goes on without the connection, and has an address to ask.", right: true },
      { text: "503 with Retry-After: 240", why: "503 means that it was not accepted. The next try would start from zero." },
    ],
  },
  {
    label: "GraphQL",
    question: "Which limit stops a query for 100 restaurants, with 100 orders each, with 100 dishes each?",
    options: [
      { text: "At most 5 levels deep", why: "This one has only three levels." },
      { text: "At most 60 calls a minute", why: "It’s one call." },
      { text: "A cost worked out before it runs", why: "100 × 100 × 100 is a million rows. That can be known before the first one is read.", right: true },
    ],
  },
  {
    label: "gRPC",
    question: "A call ends with DEADLINE_EXCEEDED. What do you know?",
    options: [
      { text: "The work wasn’t done", why: "The server may have finished a moment too late. Two couriers come about like this." },
      { text: "Only that the answer didn’t come in time", why: "So a second try needs a request id, or you ask first how things stand.", right: true },
      { text: "The server is down", why: "That would be UNAVAILABLE." },
    ],
  },
  {
    label: "Protobuf",
    question: "A field isn’t needed any more. What happens to its number?",
    options: [
      { text: "The next new field takes it", why: "Old programs and stored messages would read the new value with the old meaning, without an error." },
      { text: "It’s reserved, together with the name", why: "Then the compiler refuses to give it to anybody else.", right: true },
      { text: "All later fields move up by one", why: "Then every one of them changes its meaning." },
    ],
  },
];
