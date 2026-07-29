BOOK.chapter({
  id: 'dlq',
  num: 5,
  part: 'II · SQS in depth',
  title: 'Dead-letter queues and the retry budget',
  blurb: 'Poison messages, choosing maxReceiveCount, separating retryable from permanent failures, redriving safely, and the alarms that make a DLQ useful.',
  html: function () {
    return '' +

    '<h2>What a DLQ is for</h2>' +

    '<p>A second queue that receives messages received <code>maxReceiveCount</code> times without being deleted. One message your code cannot handle no longer blocks the queue forever, and you keep the evidence.</p>' +

    DIA.dlqRedrive() +

    note('warn', 'The DLQ does not know why',
      '<p>SQS moves a message because a counter crossed a threshold. It has no idea whether the handler threw, timed out, or succeeded slowly. Everything you want during an incident has to be put there by you.</p>') +

    '<h2>Choosing maxReceiveCount</h2>' +

    table(['Value', 'Effect', 'Use when'], [
      ['1', 'No retry. First failure is fatal.', 'Almost never. Even a perfect system sees transient network errors.'],
      ['3', 'Two retries, fails fast.', 'The default recommendation.'],
      ['5', 'A bit more patience.', 'A third party with known brief blips.'],
      ['10+', 'Long grind before giving up.', 'Rarely right. Mostly means "hammer a broken dependency, then discard".'],
      ['none', 'Retry until retention expires.', 'Never in production. This is how a poison message eats a week of Lambda concurrency.']
    ]) +

    note('ok', 'Better than picking a number',
      '<p>Set <code>maxReceiveCount</code> to 3, and decide "should I retry at all?" <em>inside</em> the handler by classifying the error.</p>') +

    '<h2>Step 1: two error types</h2>' +

    code('ts', 'cdk/lib/lambda/errors.ts',
'export class PermanentError extends Error {\n' +
'  constructor(message: string, readonly context?: Record<string, unknown>) {\n' +
'    super(message);\n' +
'    this.name = "PermanentError";\n' +
'  }\n' +
'}\n' +
'\n' +
'export class TransientError extends Error {\n' +
'  constructor(message: string, readonly retryAfterSeconds = 30) {\n' +
'    super(message);\n' +
'    this.name = "TransientError";\n' +
'  }\n' +
'}') +

    annot([
      ['PermanentError', 'Malformed JSON, an object that does not exist, a tenant that was deleted. Attempt 5 fails exactly like attempt 1.'],
      ['TransientError', 'Throttling, a 503, a reset connection. Worth another go.']
    ]) +

    '<h2>Step 2: classify what the SDK throws</h2>' +

    code('ts', 'cdk/lib/lambda/errors.ts',
'const TRANSIENT_CODES = new Set([\n' +
'  "ThrottlingException",\n' +
'  "TooManyRequestsException",\n' +
'  "ProvisionedThroughputExceededException",\n' +
'  "RequestTimeout",\n' +
'  "ServiceUnavailable",\n' +
'  "InternalError",\n' +
'  "SlowDown",\n' +
'  "ECONNRESET",\n' +
'  "ETIMEDOUT",\n' +
']);\n' +
'\n' +
'export function classify(err: any): PermanentError | TransientError {\n' +
'  const code = err?.name ?? err?.code ?? "";\n' +
'  const status = err?.$metadata?.httpStatusCode ?? 0;\n' +
'\n' +
'  if (TRANSIENT_CODES.has(code) || status === 429 || status >= 500) {\n' +
'    return new TransientError(code || "upstream " + status);\n' +
'  }\n' +
'  if (status >= 400 && status < 500) {\n' +
'    return new PermanentError(code || "client error " + status);\n' +
'  }\n' +
'  return new TransientError(code || "unknown");\n' +
'}') +

    annot([
      ['$metadata.httpStatusCode', 'Every AWS SDK v3 error carries this. It is the fastest reliable signal.'],
      ['4xx', 'Your request was wrong. Sending it again unchanged will be wrong again. Permanent.'],
      ['5xx and 429', 'Their side, temporarily. Transient.'],
      ['default transient', 'When in doubt, retry. A wrongly-retried permanent error costs three invocations; a wrongly-discarded transient error costs data.']
    ]) +

    '<h2>Step 3: use it in the handler</h2>' +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'import type { SQSEvent, SQSBatchResponse } from "aws-lambda";\n' +
'import { classify, PermanentError } from "./errors";\n' +
'import { recordPoison } from "./poison";\n' +
'\n' +
'export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {\n' +
'  const failures: { itemIdentifier: string }[] = [];\n' +
'\n' +
'  for (const record of event.Records) {\n' +
'    try {\n' +
'      await processRecord(record);\n' +
'    } catch (raw) {\n' +
'      const err = classify(raw);\n' +
'\n' +
'      if (err instanceof PermanentError) {\n' +
'        await recordPoison(record, err);\n' +
'        console.error(JSON.stringify({ msg: "permanent", id: record.messageId, err: err.message }));\n' +
'        continue;\n' +
'      }\n' +
'\n' +
'      console.warn(JSON.stringify({ msg: "transient", id: record.messageId, err: err.message }));\n' +
'      failures.push({ itemIdentifier: record.messageId });\n' +
'    }\n' +
'  }\n' +
'\n' +
'  return { batchItemFailures: failures };\n' +
'};') +

    annot([
      ['continue', 'Permanent failures are parked and acknowledged. They never reach the DLQ and never burn a retry.'],
      ['failures.push', 'Transient failures are reported by id, so only they come back. Chapter 6 covers this properly.'],
      ['batchItemFailures', 'Requires <code>reportBatchItemFailures</code> on the event source mapping. Without it, this return value is ignored.']
    ]) +

    note('warn', 'A trade-off, stated plainly',
      '<p>Acknowledging a permanent failure means the message never reaches the DLQ. Only safe if <code>recordPoison</code> is genuinely durable and genuinely alarmed on. If you will not build that, let permanent failures flow to the DLQ: an unread DLQ is bad, a silently discarded message is worse.</p>') +

    '<h2>Wiring the DLQ in CDK</h2>' +

    code('ts', 'cdk/lib/queue/index.ts',
'const dlq = new sqs.Queue(this, "SharedDlq", {\n' +
'  queueName: "easyws-shared-dlq",\n' +
'  retentionPeriod: cdk.Duration.days(14),\n' +
'  enforceSSL: true,\n' +
'});\n' +
'\n' +
'const derivatives = new sqs.Queue(this, "DerivativesQueue", {\n' +
'  visibilityTimeout: cdk.Duration.minutes(6),\n' +
'  receiveMessageWaitTime: cdk.Duration.seconds(20),\n' +
'  deadLetterQueue: { queue: dlq, maxReceiveCount: 3 },\n' +
'});') +

    '<p>A DLQ with no alarm is decoration. Two alarms make it useful.</p>' +

    code('ts', 'cdk/lib/queue/index.ts',
'import * as cw from "aws-cdk-lib/aws-cloudwatch";\n' +
'import * as actions from "aws-cdk-lib/aws-cloudwatch-actions";\n' +
'import * as sns from "aws-cdk-lib/aws-sns";\n' +
'\n' +
'const oncall = new sns.Topic(this, "OncallTopic");\n' +
'\n' +
'new cw.Alarm(this, "DlqNotEmpty", {\n' +
'  alarmName: "easyws-dlq-has-messages",\n' +
'  metric: dlq.metricApproximateNumberOfMessagesVisible({\n' +
'    period: cdk.Duration.minutes(1),\n' +
'    statistic: "Maximum",\n' +
'  }),\n' +
'  threshold: 0,\n' +
'  comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,\n' +
'  evaluationPeriods: 1,\n' +
'  treatMissingData: cw.TreatMissingData.NOT_BREACHING,\n' +
'}).addAlarmAction(new actions.SnsAction(oncall));\n' +
'\n' +
'new cw.Alarm(this, "BacklogAging", {\n' +
'  alarmName: "easyws-derivatives-backlog-aging",\n' +
'  metric: derivatives.metricApproximateAgeOfOldestMessage({\n' +
'    period: cdk.Duration.minutes(1),\n' +
'    statistic: "Maximum",\n' +
'  }),\n' +
'  threshold: 300,\n' +
'  evaluationPeriods: 3,\n' +
'}).addAlarmAction(new actions.SnsAction(oncall));') +

    annot([
      ['threshold: 0', 'One message in the DLQ is an incident. There is no acceptable non-zero level.'],
      ['treatMissingData', 'SQS stops emitting the metric on an empty queue. Without <code>NOT_BREACHING</code> the alarm sits in INSUFFICIENT_DATA forever.'],
      ['AgeOfOldestMessage', 'Liveness. 300 seconds means the oldest waiting message has been waiting five minutes.'],
      ['evaluationPeriods: 3', 'Three consecutive minutes, so a brief spike does not page anyone.']
    ]) +

    note('ok', 'Alarm on age, not only on depth',
      '<p>Depth tells you how much work is waiting. <strong>Age</strong> tells you whether it is moving. 40 000 messages draining in a minute is healthy. 3 messages, the oldest 45 minutes old, is a stuck consumer. Only one of those should page you.</p>') +

    '<h2>Redriving</h2>' +

    code('bash', 'redrive.sh',
'aws sqs receive-message \\\n' +
'  --queue-url "$DLQ_URL" \\\n' +
'  --max-number-of-messages 10 \\\n' +
'  --visibility-timeout 0 \\\n' +
'  --message-attribute-names All \\\n' +
'  --attribute-names All\n' +
'\n' +
'aws sqs start-message-move-task \\\n' +
'  --source-arn "$DLQ_ARN" \\\n' +
'  --max-number-of-messages-per-second 50\n' +
'\n' +
'aws sqs list-message-move-tasks --source-arn "$DLQ_ARN"\n' +
'\n' +
'aws sqs cancel-message-move-task --task-handle "$TASK_HANDLE"') +

    annot([
      ['receive-message', 'Look before you move. <code>--visibility-timeout 0</code> reads without leasing.'],
      ['start-message-move-task', 'The native redrive. SQS remembers which source queue each message came from.'],
      ['--max-...-per-second 50', 'Rate limit. Dumping 200 000 messages back at full speed re-creates the outage that caused them.'],
      ['cancel-message-move-task', 'The stop button, for when the fix was wrong.']
    ]) +

    steps([
      { t: 'Deploy the fix first', d: 'Redriving into the same broken consumer refills the DLQ and doubles the receive counts.' },
      { t: 'Sample before you move', d: 'Read a handful with visibility timeout 0.' },
      { t: 'Rate limit', d: 'Protect the dependency that was probably the cause.' },
      { t: 'Confirm the alarm cleared', d: 'A DLQ alarm that stays firing gets muted, and a muted alarm is worse than no alarm.' }
    ]) +

    '<h2>Partial batch failure, in one picture</h2>' +

    '<p>Without <code>reportBatchItemFailures</code>, one bad record in a batch of ten sends all ten back with incremented receive counts. Three rounds and nine good messages are in your DLQ.</p>' +

    widget('Batch failure blast radius', 'live', '<div data-widget="batch-failure"></div>',
      'Click records to toggle which ones throw, then invoke with the flag on and off. The difference is nine messages.') +

    '<h2>DLQ triage checklist</h2>' +

    steps([
      { t: 'How many, and still arriving?', d: 'A flat count is a past incident. A climbing count is a live one: fix the cause before reading any single message.' },
      { t: 'Same shape?', d: 'One tenant, one content type, one time window. A shared dimension usually names the bug.' },
      { t: 'Find the logs by messageId', d: '<code>fields @timestamp, @message | filter messageId = "..."</code> in Logs Insights.' },
      { t: 'Check receive counts', d: 'All exactly at maxReceiveCount means real failures. Anything else is usually a lease problem.' },
      { t: 'Redrive, transform, or discard', d: 'Discarding is legitimate. Write down what you discarded and why before you purge.' }
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'maxReceiveCount is 10 with a 30 second visibility timeout. A dependency goes down for 20 minutes. What happens to messages that arrive at minute 1?',
        opts: [
          'They wait until the dependency recovers',
          'They exhaust all 10 attempts in about 5 minutes and land in the DLQ while the dependency is still down',
          'SQS backs off automatically',
          'They stay in flight for 20 minutes'
        ],
        answer: 1,
        exp: 'The retry gap is the visibility timeout, so 10 attempts cost roughly 5 minutes. Either extend the gap with ChangeMessageVisibility backoff, or accept the DLQ and plan to redrive after recovery.'
      },
      {
        q: 'Which alarm most reliably catches a consumer that has silently stopped?',
        opts: [
          'ApproximateNumberOfMessagesVisible > 1000',
          'ApproximateAgeOfOldestMessage > 300s',
          'NumberOfMessagesSent < 1',
          'DLQ depth > 0'
        ],
        answer: 1,
        exp: 'Age catches a stopped consumer even at low volume, where a depth threshold would never trip. Depth is load; age is liveness.'
      }
    ]);
  }
});
