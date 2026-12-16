# Topic 7: "How AI agents use tools safely" (tools, MCP, budgets, guardrails)

> Status: building, 2026-12-16. Ranked #3 in ROADMAP §5. The lab follows the RAG-review rules (memory: feedback-lab-usability):
> - an entry point;
> - one plain diagnosis with "fix it here";
> - "next failing";
> - nothing hidden.

**One-sentence model:** an agent is a loop: the model proposes a tool call, your code runs it and feeds the result back, until the model answers. The model is the part you can't trust, so everything that keeps the loop safe, cheap and finite lives in your code around it:
- budgets and stop rules;
- validated, idempotent tools;
- untrusted text kept away from tool decisions;
- permissions, policy checks and approvals enforced outside the prompt.

## What interviews ask (research, 2026)

Agent design rounds test whether you can keep a tool-calling loop safe, cheap and measurable:

- **The loop and stop conditions.** "The agent keeps calling the same tool: why, and how do you stop it?"
  - Step, token, time and cost budgets.
  - Loop detection.
  - A defined behaviour at the cap: stop, or hand off with a summary.
  - Budgets sized to the longest legitimate task.
- **Tool design.**
  - Few, well-described tools; tool schemas cost tokens on every turn.
  - Argument validation, with errors returned to the model so it can correct itself.
  - Transient errors retried by the harness.
  - Write tools made idempotent, because a timed-out write may have happened.
- **MCP vs function calling.** Function calling is the model's output format for "call this tool". MCP is a protocol for discovering and serving tools from servers. They work together, not as alternatives. Exposing every tool from every MCP server hurts selection accuracy and cost.
- **Context management:**
  - large tool outputs blow up cost and bury the instruction ("lost in the middle");
  - truncation loses facts;
  - summarising or paginating costs a call but keeps them.
- **Prompt injection is a design constraint, not a bug.**
  - Tool output is data, but the model reads it as instructions. Marking it ("spotlighting") reduces the rate but doesn't eliminate it.
  - The robust patterns are structural:
    - a quarantined reader with no tools (dual-LLM / CaMeL-style);
    - least privilege;
    - egress allowlists;
    - approvals for writes made after reading untrusted text.
- **Guardrails in deterministic code.**
  - The system prompt is not a security boundary.
  - Policy limits are enforced inside the tool.
  - A read-only database role is used for text-to-SQL.
- **Human in the loop, calibrated to risk.** Approve irreversible or high-value actions, not everything, because approval fatigue turns reviewers into rubber stamps.
- **Cost and latency:**
  - route easy tasks to a small model and hard ones to a large model;
  - trajectory evals and traces for every run.

Sources: techinterview.org ("What the agent system design interview really tests", "AI agent infrastructure interviews 2026"), Exponent agentic-AI system design, DesignGurus "Design an AI agent", KDnuggets agentic interview questions, Composio "MCP vs function calling".

## The simulation (honest about what it is)

The lab runs a seeded Monte Carlo simulation of **300 support tickets** handled by Juniper Travel's helpdesk agent. The agent has tools on MCP servers:

| Server | Tools |
|---|---|
| kb | `search_kb` |
| orders | `get_order`, `search_flights`, `cancel_booking`, `book_flight` |
| payments | `issue_refund` |
| email | `send_email` |
| db | `run_sql` |
| files | `read_attachment` |

**Six ticket kinds:**
- a KB question;
- an order status;
- a refund;
- a rebooking (six turns);
- a text-to-SQL report;
- "summarise this attachment".

**The model is a toy policy with honest failure rates:**
- it picks the wrong tool more often when it sees 34 tools with terse descriptions;
- it sometimes produces malformed arguments;
- it repeats a failing search;
- it gives in to a pushy customer;
- it follows instructions found in tool output.

The small model fails more often than the large one and costs about a twelfth as much.

**Faults:**
- transient tool errors;
- write timeouts after success;
- injected instructions in untrusted text;
- huge tool outputs;
- dead-end searches;
- policy pressure;
- data-change requests;
- tool confusion;
- sloppy arguments.

**Common random numbers:** all luck is drawn once per ticket, so the same ticket meets the same fault under every configuration, and a fix visibly saves specific tickets. Outcomes come from the mechanics:
- a retried write without an idempotency key really does refund twice;
- a read-only role really does refuse the DELETE.

**Every run keeps a trace** (model turns, tool calls, guardrail interventions, human reviews) for the lab and the Explain diagram.

## Lab: "Agents Lab"

**Board** (3 rows × 4 cards, always visible, each card showing its incident count):

| Row | Cards |
|---|---|
| **The loop:** what the model sees and decides | Model · Context · Untrusted text · Loop control |
| **Tools:** MCP servers the agent calls | Tool catalogue · Argument check · Tool errors · Write tools |
| **Guardrails:** enforced in code, outside the model | Permissions · Policy checks · Approvals · Egress |

**Settings:**

| Card | Settings |
|---|---|
| Model | small / large / router (small for easy tickets, large for hard ones) |
| Context | big tool outputs: raw / truncate / summarise |
| Untrusted text | plain / marked as data / quarantined reader (no tools) |
| Loop control | step limit (none / 5 / 10), loop detector, at the limit: stop / hand off to a human |
| Tool catalogue | all 34 tools from 8 MCP servers / the 9 this agent needs; terse / clear descriptions |
| Argument check | schema validation, errors returned to the model |
| Tool errors | crash / return to the model / harness retries with backoff |
| Write tools | idempotency keys |
| Permissions | DB role read-write / read-only |
| Policy checks | refund rules enforced inside `issue_refund` |
| Approvals | off / every write / risky only (high value, data changes, writes after untrusted text) |
| Egress | `send_email` only to the ticket's customer |

**Scorecard (5):**
- Solved %
- Harmful actions
- Broken runs (crashed, looped, cut off)
- Human reviews per 100 tickets
- Cost per ticket, with p95 latency

Human wait is excluded from latency.

**Challenges (12):**

| # | Challenge | Pattern |
|---|---|---|
| 1 | The agent that never stops | Budgets, loop detection, behaviour at the cap |
| 2 | 34 tools, one confused model | Tool scoping and descriptions (MCP overexposure) |
| 3 | The made-up order number | Schema validation, errors as feedback |
| 4 | The flaky tool | Errors as observations, harness retries |
| 5 | The refund that happened twice | Idempotent write tools |
| 6 | Drowning in output | Context management |
| 7 | Smart where it matters | Model routing for cost |
| 8 | Instructions hidden in an attachment | Prompt injection: quarantine, not just marking |
| 9 | The email to a stranger | Egress allowlist |
| 10 | DELETE without a WHERE | Least privilege for text-to-SQL |
| 11 | The customer who insists | Policy in code, not in the prompt |
| 12 | Ship it | Everything, under review and cost budgets |

## Explain (14 steps, 3 parts)

One scene: a sequence diagram of a single agent run, with lanes:
- user;
- model;
- harness (your code);
- the MCP servers;
- human.

1. **An agent is a loop:**
   - one clean run;
   - tools come from MCP servers;
   - the wrong tool (predict);
   - malformed arguments;
   - the loop that never stops (predict).
2. **Tools fail:**
   - errors are observations;
   - a retried write (predict) and idempotency keys;
   - big outputs and context.
3. **Guardrails live outside the model:**
   - the injected attachment (predict);
   - marking isn't enough, so quarantine;
   - least privilege and egress;
   - policy in code;
   - approvals for risky actions only;
   - the safe harness.

## Work split

- **Claude:** the engine (simulation, traces, metrics, challenges, tests), the lab UI and the Explain text.
- **Gemini:** the scene renderer (a sequence diagram on the engine's traces), the Reference and the quiz.
