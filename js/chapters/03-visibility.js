BOOK.chapter({
  id: 'visibility',
  num: 3,
  part: 'II · SQS in depth',
  title: 'The visibility timeout',
  blurb: 'The single setting that causes more production incidents than the rest of SQS combined. What it is, how to size it, and how to hold a lease for work you cannot time.',
  html: function () {
    return '' +

    '<h2>It is a lease, not a timeout</h2>' +

    '<p>Nothing times out. A receive grants an exclusive lease for N seconds. When the lease expires the message becomes visible again and <code>ApproximateReceiveCount</code> goes up by one.</p>' +

    DIA.visibilityStates() +

    note('ok', 'The one sentence version',
      '<p><strong>If the handler takes longer than the visibility timeout, the message is delivered again while the first handler is still working.</strong> Both copies run. Neither knows about the other.</p>') +

    '<h2>Watch it break</h2>' +

    code('ts', 'scratch/duplicate-demo.ts',
'await sqs.send(\n' +
'  new ReceiveMessageCommand({\n' +
'    QueueUrl,\n' +
'    VisibilityTimeout: 10,\n' +
'  })\n' +
');\n' +
'\n' +
'await sleep(15_000);\n' +
'\n' +
'await sqs.send(new DeleteMessageCommand({ QueueUrl, ReceiptHandle }));') +

    annot([
      ['VisibilityTimeout: 10', 'The lease. SQS holds the message invisible for 10 seconds.'],
      ['sleep(15_000)', 'Your work. At second 10 the lease lapses and another consumer receives the same message.'],
      ['DeleteMessage', 'Still succeeds. SQS never told you anything was wrong, because from its point of view nothing was.']
    ]) +

    widget('Lease versus handler duration', 'live', '<div data-widget="visibility-timeline"></div>',
      'Drag the handler duration past the lease. The red bar is a second consumer starting the same message while the first is still going.') +

    '<h2>Sizing it</h2>' +

    steps([
      { t: 'Measure p99, not average', d: 'Cold starts, a slow S3 GET on a 40 MB original, an SDK retry. Take the p99 from CloudWatch, then the worst value you have ever seen.' },
      { t: 'For Lambda consumers, start at 6× the function timeout', d: 'The documented AWS recommendation. The multiplier absorbs the event source mapping\'s own batching and retry behaviour.' },
      { t: 'Never set it below the Lambda timeout', d: 'If the function can run 5 minutes, the lease must exceed 5 minutes, or a slow-but-successful run guarantees a duplicate.' },
      { t: 'Cap the blast radius', d: 'A very long lease means a crashed consumer\'s messages are stuck for that long. Prefer a moderate lease plus heartbeats over a 2 hour lease.' }
    ]) +

    table(['Workload', 'Handler p99', 'Function timeout', 'Visibility timeout'], [
      ['CDN invalidation call', '900 ms', '30s', '3 min'],
      ['Thumbnail, images under 10 MB', '4s', '60s', '6 min'],
      ['Virus scan, third party', '12s', '2 min', '12 min'],
      ['Video transcode kickoff', '2s', '30s', '3 min'],
      ['Video transcode inline (do not)', '11 min', '15 min', 'use Step Functions instead']
    ]) +

    code('ts', 'cdk/lib/queue/index.ts',
'const derivativeFn = new lambdaNodejs.NodejsFunction(this, "DerivativeFn", {\n' +
'  timeout: cdk.Duration.seconds(60),\n' +
'});\n' +
'\n' +
'const queue = new sqs.Queue(this, "DerivativesQueue", {\n' +
'  visibilityTimeout: cdk.Duration.minutes(6),\n' +
'});') +

    annot([
      ['60s and 6 min', 'The 6× rule, written down. Change one and you must change the other.'],
      ['CDK check', 'CDK errors at synth time if the queue visibility timeout is shorter than the function timeout on an event source mapping. It does not enforce the 6×.']
    ]) +

    '<h2>Heartbeating: ChangeMessageVisibility</h2>' +

    '<p>When duration is genuinely unpredictable, take a modest lease and extend it while you work.</p>' +

    code('ts', 'server/src/workers/with-heartbeat.ts',
'import { ChangeMessageVisibilityCommand } from "@aws-sdk/client-sqs";\n' +
'import { sqsClient } from "../lib/aws";\n' +
'\n' +
'type HeartbeatOpts = {\n' +
'  queueUrl: string;\n' +
'  receiptHandle: string;\n' +
'  leaseSeconds?: number;\n' +
'};\n' +
'\n' +
'export async function withHeartbeat<T>(\n' +
'  opts: HeartbeatOpts,\n' +
'  work: () => Promise<T>\n' +
'): Promise<T> {\n' +
'  const lease = opts.leaseSeconds ?? 60;\n' +
'  const everyMs = Math.floor((lease * 1000) / 3);\n' +
'\n' +
'  const timer = setInterval(() => {\n' +
'    sqsClient\n' +
'      .send(\n' +
'        new ChangeMessageVisibilityCommand({\n' +
'          QueueUrl: opts.queueUrl,\n' +
'          ReceiptHandle: opts.receiptHandle,\n' +
'          VisibilityTimeout: lease,\n' +
'        })\n' +
'      )\n' +
'      .catch((err) => console.error("heartbeat failed", err));\n' +
'  }, everyMs);\n' +
'\n' +
'  try {\n' +
'    return await work();\n' +
'  } finally {\n' +
'    clearInterval(timer);\n' +
'  }\n' +
'}') +

    annot([
      ['lease / 3', 'Extend at a third of the lease, so you get two chances before it lapses.'],
      ['VisibilityTimeout: lease', 'Measured <strong>from now</strong>, not added to what remains. It is a set, not an add.'],
      ['.catch', 'A failed heartbeat must not crash the work. Log it; the next tick may succeed.'],
      ['finally', 'Clearing the timer is not optional. A leaked interval keeps extending a lease on a message you already deleted.'],
      ['12 hour ceiling', 'Total lease across all extensions. Work longer than that belongs in Step Functions or ECS.']
    ]) +

    code('ts', 'server/src/workers/derivative.ts',
'await withHeartbeat(\n' +
'  { queueUrl, receiptHandle: message.ReceiptHandle!, leaseSeconds: 60 },\n' +
'  async () => {\n' +
'    const original = await downloadOriginal(job);\n' +
'    await generateThumbnails(original, job.sizes);\n' +
'  }\n' +
');\n' +
'\n' +
'await sqsClient.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: message.ReceiptHandle! }));') +

    '<h2>The reverse trick: shrink the lease to retry now</h2>' +

    '<p><code>VisibilityTimeout: 0</code> makes the message immediately visible again.</p>' +

    code('ts', 'server/src/workers/release.ts',
'export async function releaseNow(queueUrl: string, receiptHandle: string) {\n' +
'  await sqsClient.send(\n' +
'    new ChangeMessageVisibilityCommand({\n' +
'      QueueUrl: queueUrl,\n' +
'      ReceiptHandle: receiptHandle,\n' +
'      VisibilityTimeout: 0,\n' +
'    })\n' +
'  );\n' +
'}\n' +
'\n' +
'process.on("SIGTERM", async () => {\n' +
'  await Promise.all(inFlight.map((m) => releaseNow(queueUrl, m.ReceiptHandle!)));\n' +
'  process.exit(0);\n' +
'});') +

    cards([
      { title: 'Fast retry on a known-transient error', body: 'A 429 or a connection reset from a dependency that recovers in milliseconds. Release the lease instead of holding it for the full timeout.' },
      { title: 'Graceful shutdown', body: 'On SIGTERM, release everything in flight. Otherwise your deploy adds a full visibility timeout of latency to every message the old process held.' }
    ]) +

    '<h2>Backoff, which SQS does not give you</h2>' +

    '<p>The retry gap is exactly your visibility timeout unless you write this.</p>' +

    code('ts', 'server/src/workers/backoff.ts',
'const BASE_SECONDS = 5;\n' +
'const MAX_SECONDS = 900;\n' +
'\n' +
'export function backoffFor(receiveCount: number) {\n' +
'  const exp = Math.min(MAX_SECONDS, BASE_SECONDS * 2 ** (receiveCount - 1));\n' +
'  const jitter = Math.random() * exp * 0.3;\n' +
'  return Math.floor(exp - jitter);\n' +
'}\n' +
'\n' +
'export async function retryLater(\n' +
'  queueUrl: string,\n' +
'  receiptHandle: string,\n' +
'  receiveCount: number\n' +
') {\n' +
'  await sqsClient.send(\n' +
'    new ChangeMessageVisibilityCommand({\n' +
'      QueueUrl: queueUrl,\n' +
'      ReceiptHandle: receiptHandle,\n' +
'      VisibilityTimeout: backoffFor(receiveCount),\n' +
'    })\n' +
'  );\n' +
'}') +

    annot([
      ['2 ** (n - 1)', 'Attempt 1 waits 5s, attempt 2 waits 10s, attempt 3 waits 20s.'],
      ['MAX_SECONDS 900', 'A ceiling stops the wait growing past useful. 15 minutes is a sane cap.'],
      ['jitter', 'Subtract up to 30% at random, so a thousand consumers that failed together do not all retry together.'],
      ['receiveCount', 'Comes from the <code>ApproximateReceiveCount</code> attribute on the message.']
    ]) +

    widget('Retry spacing', 'live', '<div data-widget="backoff"></div>',
      'Compare "SQS fixed" against "exponential with jitter" at 6 attempts. Fixed retries burn the whole retry budget while the dependency is still down.') +

    '<h2>Two failure modes you will meet</h2>' +

    '<h3>The silent duplicate</h3>' +

    spec([
      ['Symptom', 'Thumbnails occasionally generated twice, webhooks occasionally delivered twice, no errors anywhere.'],
      ['Cause', 'Handler p99 crept past the lease as files grew.'],
      ['Detection', 'Compare <code>NumberOfMessagesReceived</code> against <code>NumberOfMessagesDeleted</code>. A persistent gap is duplicate delivery, in one metric.']
    ]) +

    '<h3>The poison message with a slow handler</h3>' +

    spec([
      ['Symptom', 'Messages in the DLQ despite the handler never throwing.'],
      ['Cause', 'Every attempt exceeded the lease, so every attempt incremented the receive count while the work quietly succeeded.'],
      ['Result', 'A DLQ full of messages that were processed five times each.']
    ]) +

    '<p>Both are invisible unless you log the receive count.</p>' +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'import type { SQSEvent } from "aws-lambda";\n' +
'\n' +
'export const handler = async (event: SQSEvent) => {\n' +
'  for (const record of event.Records) {\n' +
'    const attempts = Number(record.attributes.ApproximateReceiveCount);\n' +
'    const firstSeen = Number(record.attributes.ApproximateFirstReceiveTimestamp);\n' +
'\n' +
'    console.log(\n' +
'      JSON.stringify({\n' +
'        msg: "processing",\n' +
'        messageId: record.messageId,\n' +
'        attempts,\n' +
'        ageMs: Date.now() - firstSeen,\n' +
'        suspiciousRedelivery: attempts > 1,\n' +
'      })\n' +
'    );\n' +
'\n' +
'    await process(record);\n' +
'  }\n' +
'};') +

    annot([
      ['attempts', 'A handler that regularly sees values above 1 with no matching error log is telling you the lease is too short.'],
      ['ageMs', 'Time since the message was first received. Growing age means you are falling behind.'],
      ['JSON.stringify', 'One line of JSON per log makes CloudWatch Logs Insights queries trivial. Chapter 13 uses these fields.']
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'A Lambda has a 5 minute timeout and its queue has a 5 minute visibility timeout. What is the flaw?',
        opts: [
          'None, they match',
          'A function that runs to its full timeout leaves no margin, so the message can be redelivered as the first invocation is finishing',
          'The queue timeout must always be smaller',
          'Lambda ignores visibility timeout entirely'
        ],
        answer: 1,
        exp: 'Matching them exactly means zero margin for the event source mapping\'s own delete latency. AWS recommends about 6× the function timeout, or better, cut the function timeout to what the work actually needs.'
      },
      {
        q: 'ChangeMessageVisibility with VisibilityTimeout: 45 is called when 20 seconds of a 60 second lease remain. When does the message become visible?',
        opts: ['In 45 seconds', 'In 65 seconds', 'In 20 seconds', 'Immediately'],
        answer: 0,
        exp: 'The value is measured from the moment of the call and replaces whatever remained. It is a set, not an add. Getting this backwards is why heartbeat loops drift and lapse.'
      },
      {
        q: 'Your DLQ contains messages whose handlers never logged an error. Most likely cause?',
        opts: [
          'SQS corrupted them',
          'maxReceiveCount is too high',
          'Handler duration exceeds the visibility timeout, so each successful run still counted as a receive',
          'The producer sent them twice'
        ],
        answer: 2,
        exp: 'Every redelivery increments ApproximateReceiveCount regardless of outcome. If the work always outlives the lease, the counter climbs on successes until the message is redriven.'
      }
    ]);
  }
});
