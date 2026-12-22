# System Design: the interview pass

> Status: built 2026-12-19, not deployed yet. Step 3 of [INTERVIEW-READINESS.md](./INTERVIEW-READINESS.md).

## Decision: deepen, don't split

20 steps become 32, in six short parts. Each new part answers one interview question family and has its own small diagram.
The existing scaling diagram stays as it is: it shows one request path, and zones, hash rings and stale reads don't fit on it.

| Part | Steps | Diagram |
|---|---|---|
| 1. Find the bottleneck | 1–13 (unchanged) | `system-scaling` |
| 2. The front door (new) | 14 L4/L7 and DNS · 15 who gets the next request · 16 noticing a dead server · 17 one noisy client | `system-edge`: a small discrete-event simulation of a load balancer, four servers and a token bucket |
| 3. When things go wrong | 18–21 (fix boxes added to the cold cache and the hot shard) | `system-scaling` |
| 4. Copies and splits (new) | 22 read your own write · 23 quorums and CAP · 24 adding a shard | `system-data`: message sequences, and keys moving between shards |
| 5. Zones and regions (new) | 25 a cloud layout · 26 a zone goes dark · 27 room to lose a zone · 28 autoscaling is late · 29 a second region | `system-zones`: a region with zones, and demand against capacity |
| 6. Design it | 30–32 | `system-scaling` |

## Lab: what the Architecture Lab gains

- **A plain diagnosis** above the board: what is failing, why, and "Fix it here" (opens the component and flashes the control, or adds the missing part).
- **One request, stage by stage:** where the milliseconds go for a read, a write or a file.
- **New settings:**
  - load balancer algorithm;
  - zones for services, workers and databases;
  - rate limit per client;
  - "read your own writes";
  - how keys map to shards;
  - autoscaling.
- **New failures:** lose a zone, one slow server, one noisy client.
- **New challenges:**
  - mechanisms: one slow server, a noisy client, the missing comment, add a shard live, lose a zone, the morning rush;
  - case studies: URL shortener, news feed, notification service.

### How the lab stays honest

- **The diagnosis is tested as a player:** a test follows its advice every four seconds and must win all 16 challenges. Another checks that doing nothing wins none, and the tempting wrong moves (a site-wide limit, removing the replicas, enough servers all day) lose.
- **Traffic is fixed during a challenge.** Before this pass you could win by turning it down.
- **The morning rush starts a fresh day after every change,** so a result always belongs to one design.
- **Simplified on purpose:**
  - a day takes a minute, and a server starts in 6 seconds;
  - a standby pair counts as two zones;
  - stale reads assume that people reload 300 ms after they write.

## Reference

Interview drill, how to run the interview, case studies (three worked designs), cloud provisioning, availability and recovery, rate limiting, consistency.

## Facts checked (official docs, 2026-12-19)

- ALB health checks: every 30 s, unhealthy after 2 failures, healthy after 5 successes; if every target is unhealthy it sends to all of them. Round robin is the default; least outstanding requests is an option. Deregistration delay: 300 s.
- Zones: at least 3 per AWS region, within 100 km of each other. A subnet lives in one zone.
- AWS's static stability article: with three zones, overprovision by 50%.
- RDS Multi-AZ: synchronous standby in another zone; it can't serve reads; failover is typically 60–120 s. Multi-AZ cluster: typically under 35 s.
- Recovery tiers: backup and restore (hours; up to 24 h), pilot light (RPO minutes, RTO tens of minutes), warm standby (RPO seconds, RTO minutes), active/active (near zero).
- Target tracking needs one-minute metrics; EC2 publishes five-minute ones by default. It scales in more gradually than out.
- API Gateway uses a token bucket: rate = tokens added per second, burst = bucket size. 429 may carry `Retry-After` (RFC 6585).
- Cassandra: W + R > RF. Redis Cluster: 16,384 slots, CRC16(key) mod 16384. It isn't a hash ring.
- Terraform: keep state in a remote backend with locking, not in git.
