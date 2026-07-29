BOOK.chapter({
  id: 'ops',
  num: 13,
  part: 'V · Operating it',
  title: 'Observability, cost, security, limits',
  blurb: 'The metrics that catch real incidents, tracing across a bus, what this actually costs, the IAM and encryption decisions, and the quotas you will meet.',
  html: function () {
    return '' +

    '<h2>Metrics that matter</h2>' +

    table(['Metric', 'Service', 'What it tells you', 'Alarm'], [
      ['<code>ApproximateAgeOfOldestMessage</code>', 'SQS', 'Liveness. The single best queue metric.', 'Yes. A few times your normal latency.'],
      ['<code>ApproximateNumberOfMessagesVisible</code>', 'SQS', 'Backlog size.', 'Dashboard line, or a very high threshold.'],
      ['<code>Received</code> minus <code>Deleted</code>', 'SQS', 'A persistent gap means duplicate delivery or failing deletes.', 'Yes, as a math expression.'],
      ['DLQ depth', 'SQS', 'Something gave up.', 'Yes. Greater than 0.'],
      ['<code>FailedInvocations</code>', 'EventBridge', 'A rule could not deliver to a target.', 'Yes. Greater than 0.'],
      ['<code>ThrottledRules</code>', 'EventBridge', 'You are past a quota.', 'Yes.'],
      ['<code>MatchedEvents</code>', 'EventBridge', 'The rule is firing at all.', 'Alarm on <em>zero</em> for rules that should always be busy.'],
      ['<code>Errors</code>, <code>Duration</code> p99, <code>Throttles</code>', 'Lambda', 'Handler health. p99 drives your visibility timeout.', 'Yes on Errors and Throttles.']
    ]) +

    note('ok', 'The four alarms to create first',
      '<ol>' +
      '<li>DLQ depth greater than 0.</li>' +
      '<li>Age of oldest message greater than 5 minutes on every work queue.</li>' +
      '<li>EventBridge <code>FailedInvocations</code> greater than 0.</li>' +
      '<li>Lambda <code>Errors</code> over a small threshold across 5 minutes.</li>' +
      '</ol>') +

    '<p>The one alarm nobody writes, and the one that finds the visibility-timeout bug:</p>' +

    code('ts', 'cdk/lib/queue/alarms.ts',
'const duplicateDelivery = new cw.MathExpression({\n' +
'  expression: "received - deleted",\n' +
'  usingMetrics: {\n' +
'    received: queue.metricNumberOfMessagesReceived({ statistic: "Sum" }),\n' +
'    deleted: queue.metricNumberOfMessagesDeleted({ statistic: "Sum" }),\n' +
'  },\n' +
'  period: cdk.Duration.minutes(5),\n' +
'  label: "receives without a matching delete",\n' +
'});\n' +
'\n' +
'new cw.Alarm(this, "DuplicateDelivery", {\n' +
'  alarmName: "easyws-derivatives-redelivery",\n' +
'  metric: duplicateDelivery,\n' +
'  threshold: 10,\n' +
'  evaluationPeriods: 3,\n' +
'  comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,\n' +
'  alarmDescription: "Received more often than deleted: usually a visibility timeout that is too short.",\n' +
'});') +

    annot([
      ['received - deleted', 'In a healthy queue these track each other. A persistent positive gap is redelivery.'],
      ['threshold 10', 'Not 0. Some redelivery is normal; a sustained gap is not.'],
      ['evaluationPeriods: 3', '15 minutes of sustained gap before anyone is woken up.']
    ]) +

    '<h2>Tracing across a bus</h2>' +

    '<p>X-Ray does not stitch a trace across EventBridge. Carry a correlation id yourself.</p>' +

    code('ts', 'server/src/lib/events.ts',
'import { randomUUID } from "crypto";\n' +
'\n' +
'export async function publish(events: EasyWsEvent[], correlationId = randomUUID()) {\n' +
'  return eventsClient.send(\n' +
'    new PutEventsCommand({\n' +
'      Entries: events.map((e) => ({\n' +
'        EventBusName: env.eventBusName,\n' +
'        Source: "easyws.api",\n' +
'        DetailType: e.type,\n' +
'        Detail: JSON.stringify({ ...e.detail, correlationId }),\n' +
'      })),\n' +
'    })\n' +
'  );\n' +
'}') +

    annot([
      ['default parameter', 'Callers that already have an id pass it through; everyone else gets a fresh one for free.'],
      ['inside Detail', 'It travels with the event, so every downstream consumer can log it.']
    ]) +

    code('ts', 'cdk/lib/lambda/shared/log.ts',
'export function logger(base: Record<string, unknown>) {\n' +
'  const write = (level: string, msg: string, extra?: Record<string, unknown>) =>\n' +
'    console.log(\n' +
'      JSON.stringify({ level, msg, ...base, ...extra, at: new Date().toISOString() })\n' +
'    );\n' +
'\n' +
'  return {\n' +
'    info: (msg: string, extra?: Record<string, unknown>) => write("info", msg, extra),\n' +
'    warn: (msg: string, extra?: Record<string, unknown>) => write("warn", msg, extra),\n' +
'    error: (msg: string, extra?: Record<string, unknown>) => write("error", msg, extra),\n' +
'  };\n' +
'}') +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'const log = logger({\n' +
'  correlationId: detail.correlationId,\n' +
'  messageId: record.messageId,\n' +
'  eventId: envelope.id,\n' +
'  key: detail.key,\n' +
'  attempts: Number(record.attributes.ApproximateReceiveCount),\n' +
'});\n' +
'\n' +
'log.info("processing");') +

    annot([
      ['one logger per record', 'Every subsequent line automatically carries all five fields.'],
      ['messageId', 'Without it you cannot connect a DLQ message back to its logs. Read the warning below.'],
      ['attempts', 'Values above 1 with no error log means the lease is too short.']
    ]) +

    code('bash', 'follow one upload through the whole pipeline',
'aws logs start-query \\\n' +
'  --log-group-names \\\n' +
'      /aws/lambda/LambdaStack-normalize \\\n' +
'      /aws/lambda/LambdaStack-derivative \\\n' +
'      /aws/lambda/LambdaStack-scan \\\n' +
'      /aws/lambda/LambdaStack-invalidate \\\n' +
'  --start-time $(date -v-1H +%s) \\\n' +
'  --end-time $(date +%s) \\\n' +
'  --query-string \'fields @timestamp, @log, msg, key, attempts\n' +
'    | filter correlationId = "7bf7a1f6-2c62-4e8d-9d3f-1b2c3d4e5f60"\n' +
'    | sort @timestamp asc\'') +

    note('warn', 'Log the messageId or you cannot debug the DLQ',
      '<p>When you pull a message out of a DLQ, its message id is the only handle you have. One structured line per record is the difference between a five minute investigation and an afternoon.</p>') +

    '<h2>What it costs</h2>' +

    widget('Cost estimator', 'live', '<div data-widget="cost"></div>',
      'Drag "consumers per upload" up and note how little messaging costs relative to compute. Then untick long polling.') +

    table(['Service', 'Price', 'What drives the bill'], [
      ['SQS standard', '$0.40 / million requests', 'Every send, receive (including empty receives) and delete.'],
      ['SQS FIFO', '$0.50 / million', 'Same, plus throughput ceilings that may force more queues.'],
      ['EventBridge', '$1.00 / million custom events', 'Only events you publish. Rule evaluations and AWS service events are free.'],
      ['EventBridge archive', 'storage + replay per event', 'Cheap for 30 days of a small bus.'],
      ['Lambda', '$0.20 / million + GB-seconds', 'Duration times memory. This is where the money is.'],
      ['CloudFront invalidation', '1 000 paths / month free, then per path', 'Why the CDN worker batches. A wildcard counts as one path.'],
      ['Data transfer', 'varies', 'Same-region S3 to Lambda is free. Keep the pipeline in one region.']
    ]) +

    note('ok', 'The three cost mistakes',
      '<ol>' +
      '<li><strong>Short polling.</strong> Empty receives are billed. The classic surprise line item.</li>' +
      '<li><strong>batchSize 1 everywhere.</strong> Ten times the invocations for work that batches fine.</li>' +
      '<li><strong>Undersized memory.</strong> 512 MB for image work often costs the same as 1536 MB while being three times slower.</li>' +
      '</ol>') +

    '<h2>Security</h2>' +

    code('ts', 'least privilege in CDK',
'bus.grantPutEventsTo(normalizeFn);\n' +
'\n' +
'derivativesQueue.grantConsumeMessages(derivativeFn);\n' +
'\n' +
'media.grantRead(derivativeFn);\n' +
'media.grantPut(derivativeFn, "thumbs/*");') +

    annot([
      ['grantPutEventsTo', 'One bus, not <code>events:PutEvents</code> on <code>*</code>.'],
      ['grantConsumeMessages', 'Receive, delete and change visibility, on one queue.'],
      ['grantPut with a prefix', 'The worker can write derivatives and cannot overwrite originals.'],
      ['what is missing', 'The queue resource policy that lets EventBridge write. <code>targets.SqsQueue</code> adds it; verify in <code>cdk synth</code>.']
    ]) +

    note('danger', 'The confused deputy on queue policies',
      '<p>A queue policy allowing <code>events.amazonaws.com</code> without an <code>aws:SourceArn</code> condition lets <em>any</em> EventBridge rule, in any account, send to your queue. CDK adds the condition; hand-written policies frequently do not.</p>') +

    spec([
      ['SSE-SQS', 'On by default, free, AWS-managed. Correct for almost everything.'],
      ['SSE-KMS with a customer key', 'For compliance regimes. Adds a KMS call per batch, which at volume is a cost and a throttling concern.'],
      ['EventBridge', 'Encrypted in transit and at rest. Custom keys available, worth it only when required.'],
      ['The real risk', 'Not encryption: it is what you put in the payload. A DLQ holds messages for 14 days. Reference PII, do not carry it.']
    ]) +

    '<h2>Quotas you will actually meet</h2>' +

    table(['Limit', 'Value', 'What happens', 'Workaround'], [
      ['Message size', '256 KB', 'Send rejected', 'Claim check: put it in S3'],
      ['In-flight messages', '120 000 standard', 'ReceiveMessage throttled', 'Faster consumers, or more queues'],
      ['FIFO throughput', '300/s (3 000 batched)', 'Throttled', 'High-throughput mode, or more message groups'],
      ['Retention', '14 days max', 'Messages deleted', 'Durable storage, not a longer queue'],
      ['Visibility timeout', '12 hours max', 'Cannot extend further', 'Step Functions or ECS'],
      ['<code>PutEvents</code>', '10 000/s per region (soft)', 'Throttled', 'Request an increase; batch 10 entries per call'],
      ['Targets per rule', '5', 'Deploy fails', 'A second rule with the same pattern'],
      ['Rules per bus', '300 (soft)', 'Deploy fails', 'Request an increase, or consolidate'],
      ['Event size', '256 KB', 'Entry rejected', 'Claim check again']
    ]) +

    note('warn', 'The in-flight ceiling sneaks up on you',
      '<p>120 000 sounds unreachable until a downstream slows and every message sits in flight for the full visibility timeout. Then receives throttle, the ESM stops scaling, and the backlog grows though nothing technically failed. Age of oldest message shows it first.</p>') +

    '<h2>A dashboard worth having</h2>' +

    code('ts', 'cdk/lib/queue/dashboard.ts',
'const dash = new cw.Dashboard(this, "Pipeline", { dashboardName: "easyws-pipeline" });\n' +
'const queues = [derivatives, scan, cdn, webhook];\n' +
'\n' +
'dash.addWidgets(\n' +
'  new cw.GraphWidget({\n' +
'    title: "Backlog age (the liveness signal)",\n' +
'    left: queues.map((q) =>\n' +
'      q.metricApproximateAgeOfOldestMessage({ statistic: "Maximum" })\n' +
'    ),\n' +
'    width: 12,\n' +
'  }),\n' +
'  new cw.GraphWidget({\n' +
'    title: "Depth",\n' +
'    left: queues.map((q) => q.metricApproximateNumberOfMessagesVisible()),\n' +
'    width: 12,\n' +
'  }),\n' +
'  new cw.SingleValueWidget({\n' +
'    title: "DLQ",\n' +
'    metrics: [dlq.metricApproximateNumberOfMessagesVisible()],\n' +
'    width: 6,\n' +
'  }),\n' +
'  new cw.GraphWidget({\n' +
'    title: "Rule health",\n' +
'    left: [\n' +
'      new cw.Metric({ namespace: "AWS/Events", metricName: "MatchedEvents", statistic: "Sum" }),\n' +
'      new cw.Metric({ namespace: "AWS/Events", metricName: "FailedInvocations", statistic: "Sum" }),\n' +
'    ],\n' +
'    width: 18,\n' +
'  })\n' +
');') +

    annot([
      ['age first', 'The top-left widget is the one you look at during an incident. Put liveness there.'],
      ['DLQ as a single value', 'It should read 0. Anything else is visible from across the room.'],
      ['MatchedEvents next to FailedInvocations', 'Together they tell you whether a problem is in the pattern or in the target.']
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'Queue depth is a steady 200 and the age of the oldest message is climbing past an hour. What is happening?',
        opts: [
          'Normal load',
          'The consumer is stuck or crash-looping: work arrives and leaves at the same rate, but a subset never completes',
          'The producer stopped',
          'The DLQ is full'
        ],
        answer: 1,
        exp: 'Steady depth with climbing age means throughput looks fine while specific messages never finish. Usually a poison message in a FIFO group, or handlers timing out forever. A depth-only alarm would never fire here.'
      },
      {
        q: 'Your SQS bill is dominated by requests but message volume is low. First thing to check?',
        opts: [
          'Message size',
          'ReceiveMessageWaitTimeSeconds: short polling bills every empty receive',
          'Encryption',
          'Retention period'
        ],
        answer: 1,
        exp: 'Idle consumers polling with a 0 second wait generate millions of billed empty receives per month. Setting it to 20 typically cuts request volume by more than an order of magnitude.'
      }
    ]);
  }
});
