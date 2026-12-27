# Topic 15: "Cloud services: AWS and GCP"

> Status: built 2026-12-28. Slug `cloud`, engine `src/engines/cloud`, lab "Cloud Lab". After System design in the menu.
> Why its own course and not parts inside others: `GAPS-2026-12.md`, last section.

**One-sentence model:** every cloud service is a building block you know already, with a limit and a price on it. Say which block and why, then the service, its limit, what happens when it's reached, and what it costs.

AWS first, because job ads name it most; the Google Cloud name and the real difference stand beside each service.

## Is it asked?

Yes, but the evidence is thin: prep sites and single reports, no counts. They agree that it comes up inside design rounds and stack deep dives ("which queue, and why?"), not as a list of services.
[AWS for Java developers](https://www.secondtalent.com/interview-guide/aws-java-developers/), [AWS](https://www.secondtalent.com/interview-guide/aws/), [a design question on Blind](https://www.teamblind.com/post/system-design-question-ua4ujfc4), [Design Gurus](https://www.designgurus.io/answers/detail/cloud-computing-services-frequently-discussed-in-system-design-interviews).

## The lab

Eleven set-ups. Each is a few settings, the real Terraform, SQL or Java for them, **240 cases** and the bill for a month. The obvious fix fails for a reason you can read; each has at least one real solution (tests play them all).

`keys`, `cold`, `burst`, `twice`, `poison`, `upload`, `standby`, `hot`, `nat`, `scan`, `ship-it`.

## Facts read in the official docs, 2026-12-28

Prices and limits change. Check this table about twice a year; the numbers live in `kit.ts` (`PRICE`), `content.tsx` and `reference.tsx`.

| Service | Fact |
|---|---|
| Lambda | 30 minutes at most; 128 to 10,240 MB; 1 vCPU at 1,769 MB; 1,000 at once per Region by default; 1,000 new environments per 10 s and function; 6 MB per synchronous call (200 MB streamed, 1 MB async) |
| Lambda, starts | SnapStart for Java 11+, Python 3.12+, .NET 8+, not together with provisioned concurrency. Reserved concurrency is a cap and a guarantee, and free |
| Lambda, price | $0.0000166667 per GB-s, $0.20 per million calls; free: 1M calls and 400,000 GB-s. Provisioned: $0.0000041667 per GB-s kept warm, $0.0000097222 per GB-s of work |
| Fargate | $0.000011244 per vCPU-s, $0.000001235 per GB-s |
| SQS | At least once. Visibility 30 s by default, 12 h at most. Kept 4 days, 14 at most. 1 MiB. With Lambda: visibility at least 6 × the function timeout, `maxReceiveCount` at least 5, `ReportBatchItemFailures` |
| SQS FIFO | 300 calls per second and action, 3,000 messages in batches; more in high-throughput mode |
| S3 | A new file is visible to every read at once. 3,500 writes and 11,000 reads per second and prefix. Signed links 7 days at most, and they end with temporary credentials. 5 GB in one PUT, 50 TB per file |
| RDS | The Multi-AZ standby is synchronous and takes no reads; failover 60 to 120 s. A Multi-AZ *cluster* has two that can be read. Read replicas are asynchronous. JVM DNS cache 60 s at most |
| DynamoDB | 3,000 read and 1,000 write units per second and partition; 400 KB per item |
| IAM | No by default; an explicit Deny wins. EKS Pod Identity is recommended over IRSA |
| Network | NAT gateway $0.045 per hour and per GB (Ohio); gateway endpoints for S3 and DynamoDB free; out to the internet $0.09 per GB after 100 GB; public IPv4 $0.005 per hour |
| Cloud Run | 80 requests per instance by default, 1,000 at most; 60 minutes per request; down to zero |
| Pub/Sub | 10 s to acknowledge by default, 600 at most; kept 7 days; dead letters after 5 to 100 tries |
| BigQuery | $6.25 per TiB read, the first each month free. LIMIT doesn't cut the cost. "Maximum bytes billed" stops a query before it costs anything |
| Cloud SQL | The standby takes no reads; about 60 s to switch |

Sources: docs.aws.amazon.com (Lambda: gettingstarted-limits, lambda-concurrency, snapstart, services-sqs-configure, services-sqs-errorhandling, services-rds; SQS: quotas-messages, sqs-visibility-timeout, FIFO-queues, sqs-dead-letter-queues; S3: Welcome, optimizing-performance, using-presigned-url, upload-objects; RDS: Concepts.MultiAZSingleStandby, Concepts.MultiAZ.Failover, USER_ReadRepl, rds-proxy; DynamoDB: bp-partition-key-design, Constraints; IAM: id_roles, best-practices; EKS: pod-identities), the AWS pricing pages for Lambda, Fargate and VPC, docs.cloud.google.com, and [Google's own AWS comparison](https://docs.cloud.google.com/docs/get-started/aws-azure-gcp-service-comparison).

**From general knowledge, not read in this research:** one request at a time per Lambda environment (the page read doesn't say it in so many words), the 5-minute de-duplication window of FIFO queues, multipart upload above 100 MB, Lambda's batch of 10, GitHub's OIDC login, the one-liners on Step Functions and EventBridge, commitment discounts. That SnapStart costs nothing extra for Java comes from a summary of the pricing page.

## Made up for the lab

- A Java function starts in 4.5 s at 512 MB and 2.4 s at 1,769 MB; with SnapStart 0.8 and 0.4 s. The work takes 0.4 or 0.12 s. 300,000 calls a month.
- The database takes 100 connections; the sale goes from 40 to 400 functions.
- 40,000 GB a month are read from S3; 225 dashboard looks a day on a 3 TB table.
- 240 cases show the failure clearly. Real cold starts are typically under 1% of calls, and the course says so.
- The Terraform is written by hand and **not** checked by a tool (it isn't installed here).

## Left out on purpose

Certificate topics, Azure, CloudFormation and CDK, Organizations and landing zones, Cognito, Glue and Athena, SageMaker and Bedrock in depth. Regions, zones, autoscaling and a second region are in System design.
