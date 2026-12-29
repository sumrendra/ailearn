import type { QuizQuestion } from "../types";

export const quiz: QuizQuestion[] = [
  {
    label: "Latency",
    question: "p99 on three servers is 100 ms, 100 ms and 2.9 s. What’s the p99 of the whole service?",
    options: [
      { text: "About 1 s, the average", why: "Nobody has waited for one second. Percentiles can’t be averaged." },
      { text: "2.9 s, the highest", why: "That’s the most it can be. How much it really is depends on how many requests each server had." },
      { text: "You can’t tell from these three numbers", why: "Right. You need the counts in the buckets of each server. Add them up, then work out p99.", right: true },
    ],
  },
  {
    label: "SLI",
    question: "Which of these requests makes your SLI worse?",
    options: [
      { text: "402: the customer’s card was refused", why: "An honest answer to a card without money. The service did its job." },
      { text: "200 after six seconds, with a limit of 800 ms", why: "For the customer that’s a failure, whatever the code says.", right: true },
      { text: "404: a film that doesn’t exist", why: "The question was wrong, not the answer." },
    ],
  },
  {
    label: "Error budget",
    question: "The promise is 99.9% in 30 days. Yesterday 10% of requests failed for one hour. How much of the budget is gone?",
    options: [
      { text: "About 14%", why: "10% of 60 minutes is like 6 minutes of a full outage, and there are 43.", right: true },
      { text: "All of it, one hour is more than 43 minutes", why: "It would be, if everything had failed. Only one in ten did." },
      { text: "10%", why: "That’s the share of errors. You also need how long it lasted." },
    ],
  },
  {
    label: "Promises",
    question: "Your service can’t work without four others. Each of them promises 99.9%. What can you promise?",
    options: [
      { text: "99.9%, like everybody", why: "Each of the four may fail at another time, and each time you fail as well." },
      { text: "At most about 99.6%", why: "0.999 four times over is 0.996, and your own mistakes come on top.", right: true },
      { text: "99.99%, if your own code is good enough", why: "Your code can’t answer for the others. Only needing them less would help." },
    ],
  },
  {
    label: "Alerts",
    question: "Which of these should wake somebody at three in the morning?",
    options: [
      { text: "CPU above 90% on all servers", why: "It may be the nightly report. If customers notice something, another alert tells you." },
      { text: "The certificate runs out in ten days", why: "Important, but it can wait until the morning. That’s a ticket." },
      { text: "6% of bookings fail, for several minutes now", why: "Customers are hit, it’s urgent, and somebody can do something.", right: true },
    ],
  },
  {
    label: "Burn rate",
    question: "Why does a burn rate alert look at the last hour and at the last five minutes?",
    options: [
      { text: "So that it rings sooner", why: "It rings when both are true, so the second one can’t make it any sooner." },
      { text: "So that it stops soon after the repair", why: "The hour stays bad for a long time. The five minutes show that it’s over.", right: true },
      { text: "In case one of the two numbers is missing", why: "If one is missing, the alert doesn’t ring at all." },
    ],
  },
  {
    label: "Metrics",
    question: "You want to know which customers get errors. Where does the customer’s id go?",
    options: [
      { text: "Into the log line, beside the trace id", why: "There it costs nothing extra, and you get from it to the whole request.", right: true },
      { text: "As a label on the metric", why: "Then there’s a series in memory for each customer, times endpoints, times servers." },
      { text: "Into the name of the metric", why: "The same problem as a label, and much harder to query." },
    ],
  },
  {
    label: "Incident",
    question: "One of twelve servers fails, its memory is full. What’s the best first move?",
    options: [
      { text: "Restart it", why: "Customers would be fine, but what filled the memory is gone, and you’ll meet it again." },
      { text: "Take it out of rotation and leave it running", why: "Customers are fine at once, and you can look at its memory in peace.", right: true },
      { text: "Go back to the version before on all servers", why: "Slower, and nothing says that a release was the reason. The other eleven are fine." },
    ],
  },
  {
    label: "Retries",
    question: "Which rule keeps a short outage from becoming a long one?",
    options: [
      { text: "Three tries for each request", why: "When everything fails, that makes up to four times the traffic, exactly when you can’t bear it." },
      { text: "A larger queue", why: "It fills with requests that nobody waits for any more." },
      { text: "At most one extra request per ten, for the whole app", why: "So the repeats can never add more than a tenth, however bad it gets.", right: true },
    ],
  },
  {
    label: "Releases",
    question: "It’s Friday evening. The canary has more errors than the old version had yesterday. What do you do?",
    options: [
      { text: "Compare it with the old version in the same minutes", why: "Both have the same crowd and the same evening. What’s left is the difference between the versions.", right: true },
      { text: "Go back at once", why: "Perhaps the whole evening is worse, for the old version, too." },
      { text: "Give it more traffic to be sure", why: "First find out if it’s bad. More traffic means more customers who are hurt." },
    ],
  },
  {
    label: "Kubernetes",
    question: "The pods of a new version never get ready. What does a Deployment do after ten minutes?",
    options: [
      { text: "It goes back to the last version", why: "Many people think so. A Deployment never does that by itself." },
      { text: "It reports that there’s no progress, and leaves it as it is", why: "Going back is up to you, or to a tool such as Argo Rollouts.", right: true },
      { text: "It sends traffic to the pods anyway", why: "Pods that aren’t ready get no traffic. The old ones go on working." },
    ],
  },
  {
    label: "Going back",
    question: "Version 42 adds a column that must not be null, without a default. Then you go back to 41. What happens?",
    options: [
      { text: "Nothing, 41 ignores the column", why: "It ignores it when it reads. But when it writes a row, the column has no value." },
      { text: "The column is removed again", why: "Going back changes the program, never the table." },
      { text: "Every INSERT from 41 fails", why: "It doesn’t fill the new column, and the database refuses the row. Allow null first.", right: true },
    ],
  },
  {
    label: "Afterwards",
    question: "Which of these is the best action in a postmortem?",
    options: [
      { text: "Settings go to one server first, and the build checks their form", why: "Now the same mistake is either impossible or small, whoever makes it.", right: true },
      { text: "Everybody checks settings twice before sending them out", why: "It works for two weeks. Then somebody is in a hurry." },
      { text: "An alert for wrong settings", why: "You’d know sooner. It would still have hit everybody." },
    ],
  },
];
