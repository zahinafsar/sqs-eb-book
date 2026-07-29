BOOK.chapter({
  id: 'eb-targets',
  num: 9,
  part: 'III · EventBridge in depth',
  title: 'Targets, archives, Pipes and Scheduler',
  blurb: 'What a rule can deliver to, how delivery retries actually work, replaying history after a bug, and the two sibling services that delete most of your glue code.',
  html: function () {
    return '' +

    '<h2>Targets</h2>' +

    '<p>Five per rule. Need more? Add another rule with the same pattern. Rules are cheap and independently monitorable.</p>' +

    table(['Target', 'Use it for', 'Note'], [
      ['SQS queue', 'Nearly every asynchronous consumer', 'The default choice. Buffers, retries, isolates failure.'],
      ['Lambda', 'Fast, low-volume, failure-tolerant work', 'No buffer. A spike hits your function directly.'],
      ['Step Functions', 'Multi-step workflows with visible state', 'The right answer when you catch yourself building a state machine out of queues.'],
      ['SNS topic', 'Notifications, fan-out to email or SMS', 'Each extra hop adds latency and a failure mode.'],
      ['API destination', 'Any external HTTPS endpoint', 'Managed auth, retries and rate limiting. Replaces a webhook Lambda.'],
      ['EventBridge bus', 'Cross-account and cross-region', 'The clean way to reach another team\'s account.'],
      ['CloudWatch Logs', 'Debugging and audit', 'The fastest way to see what your events actually look like.'],
      ['ECS, Batch, SSM, Kinesis', 'Heavier or long-running compute', 'Escape hatches for work that does not fit in Lambda.']
    ]) +

    '<h3>Delivery retry, and what it does not cover</h3>' +

    spec([
      ['Retry policy', 'Exponential backoff up to 24 hours by default. Tune with <code>retryAttempts</code> and <code>maxEventAge</code>.'],
      ['Then what', 'The rule\'s target DLQ, if you configured one. Otherwise the event is dropped.'],
      ['Counts as failure', 'The target rejected delivery: 5xx, throttling, missing permission, deleted resource.'],
      ['Does not count', 'Your Lambda ran and threw. EventBridge already considers that delivered.']
    ]) +

    note('warn', 'The strongest argument for SQS behind every target',
      '<p>Lambda target plus handler bug means the event is gone. SQS target plus handler bug means the message retries under your visibility timeout and lands in your DLQ with the payload intact.</p>') +

    '<h2>Archive and replay</h2>' +

    code('ts', 'cdk/lib/events/index.ts',
'this.bus.archive("EasyWsArchive", {\n' +
'  archiveName: "easyws-all-events",\n' +
'  description: "All easyws.* events, for replay after consumer bugs",\n' +
'  eventPattern: { source: ["easyws.api", "easyws.workers"] },\n' +
'  retention: cdk.Duration.days(30),\n' +
'});') +

    annot([
      ['eventPattern', 'Same grammar as a rule. Archive broadly; storage is cheap and you cannot go back in time.'],
      ['retention', '30 days of history. Set it before you need it, not after.']
    ]) +

    code('bash', 'replay a bad afternoon',
'aws events start-replay \\\n' +
'  --replay-name fix-thumbnails-2026-07-27 \\\n' +
'  --event-source-arn "arn:aws:events:ap-southeast-1:123456789012:archive/easyws-all-events" \\\n' +
'  --event-start-time 2026-07-27T09:00:00Z \\\n' +
'  --event-end-time 2026-07-27T14:00:00Z \\\n' +
'  --destination \'{\n' +
'    "Arn": "arn:aws:events:ap-southeast-1:123456789012:event-bus/easyws-bus",\n' +
'    "FilterArns": ["arn:aws:events:ap-southeast-1:123456789012:rule/easyws-bus/easyws-image-uploads"]\n' +
'  }\'\n' +
'\n' +
'aws events describe-replay --replay-name fix-thumbnails-2026-07-27') +

    annot([
      ['start/end time', 'Filters on the original <code>time</code> field, not on when you replay.'],
      ['FilterArns', 'The most important flag here. Without it the replay fires <em>every</em> matching rule, so fixing thumbnails also re-sends every customer webhook.'],
      ['describe-replay', 'Replay is asynchronous and reports progress. Large windows take a while.']
    ]) +

    note('danger', 'Four things to know before you rely on replay', '<ul>' +
      '<li><strong>Not retroactive.</strong> Events published before the archive existed are not in it.</li>' +
      '<li><strong>Always use FilterArns.</strong> See above.</li>' +
      '<li><strong>Consumers must be idempotent.</strong> Replay is deliberate, large-scale duplicate delivery.</li>' +
      '<li><strong>Replayed events carry <code>replay-name</code>.</strong> Consumers can detect them and skip side effects like customer emails.</li>' +
      '</ul>') +

    '<h2>EventBridge Pipes</h2>' +

    '<p>One source, one target, with optional filter, enrichment and transform in between. It exists to delete the Lambda whose whole job was "read A, reshape, write B".</p>' +

    DIA.pipes() +

    table(['Stage', 'Optional', 'What it does'], [
      ['Source', 'no', 'SQS, Kinesis, DynamoDB Streams, Kafka, MQ, MSK. Pull-based, unlike rules.'],
      ['Filter', 'yes', 'Chapter 8 grammar. Filtered records are acknowledged without invoking anything.'],
      ['Enrichment', 'yes', 'A Lambda, Step Functions or API that receives the batch and returns an enriched batch.'],
      ['Transform', 'yes', 'A declarative template that reshapes the payload.'],
      ['Target', 'no', 'Any EventBridge target, including a bus.']
    ]) +

    code('ts', 'cdk/lib/events/pipe.ts',
'import * as pipes from "aws-cdk-lib/aws-pipes";\n' +
'import * as iam from "aws-cdk-lib/aws-iam";\n' +
'\n' +
'const role = new iam.Role(this, "PipeRole", {\n' +
'  assumedBy: new iam.ServicePrincipal("pipes.amazonaws.com"),\n' +
'});\n' +
'\n' +
'props.uploadsQueue.grantConsumeMessages(role);\n' +
'this.bus.grantPutEventsTo(role);\n' +
'\n' +
'new pipes.CfnPipe(this, "UploadsToBus", {\n' +
'  name: "easyws-uploads-to-bus",\n' +
'  roleArn: role.roleArn,\n' +
'  source: props.uploadsQueue.queueArn,\n' +
'  sourceParameters: {\n' +
'    sqsQueueParameters: { batchSize: 10, maximumBatchingWindowInSeconds: 5 },\n' +
'  },\n' +
'  filterCriteria: {\n' +
'    filters: [{ pattern: JSON.stringify({ body: { contentType: [{ prefix: "image/" }] } }) }],\n' +
'  },\n' +
'  target: this.bus.eventBusArn,\n' +
'  targetParameters: {\n' +
'    eventBridgeEventBusParameters: {\n' +
'      source: "easyws.pipes",\n' +
'      detailType: "upload.normalized",\n' +
'    },\n' +
'  },\n' +
'});') +

    annot([
      ['two grants', 'The pipe needs to consume from the source and publish to the target. Both, or it fails silently at runtime.'],
      ['pattern: JSON.stringify', 'Pipes take the filter as a JSON <em>string</em>, unlike rules.'],
      ['CfnPipe', 'Still an L1 construct. No L2 wrapper yet, so property names are raw CloudFormation.'],
      ['what you deleted', 'A Lambda, its IAM role, its log group, its tests and its cold starts.']
    ]) +

    cards([
      { tag: 'rule', tagClass: 'eb', title: 'Use a rule when', body: 'Something is pushed onto a bus and any number of consumers may care. Fan-out is the point.' },
      { tag: 'pipe', tagClass: 'sqs', title: 'Use a pipe when', body: 'You are polling a stream or queue and forwarding to exactly one place, reshaping on the way.' }
    ]) +

    '<h2>EventBridge Scheduler</h2>' +

    '<p>Not the old rule-with-a-cron-expression. A separate service: one-time schedules, real timezones, flexible windows, and millions of schedules instead of a few hundred rules.</p>' +

    code('ts', 'cdk/lib/events/scheduler.ts',
'import * as scheduler from "aws-cdk-lib/aws-scheduler";\n' +
'\n' +
'const role = new iam.Role(this, "SchedulerRole", {\n' +
'  assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),\n' +
'});\n' +
'props.reconcileFn.grantInvoke(role);\n' +
'\n' +
'new scheduler.CfnSchedule(this, "NightlyReconcile", {\n' +
'  name: "easyws-nightly-reconcile",\n' +
'  scheduleExpression: "cron(15 2 * * ? *)",\n' +
'  scheduleExpressionTimezone: "Asia/Dhaka",\n' +
'  flexibleTimeWindow: { mode: "FLEXIBLE", maximumWindowInMinutes: 15 },\n' +
'  target: {\n' +
'    arn: props.reconcileFn.functionArn,\n' +
'    roleArn: role.roleArn,\n' +
'    input: JSON.stringify({ task: "find-objects-without-derivatives" }),\n' +
'    retryPolicy: { maximumRetryAttempts: 3, maximumEventAgeInSeconds: 3600 },\n' +
'    deadLetterConfig: { arn: props.dlq.queueArn },\n' +
'  },\n' +
'});') +

    annot([
      ['scheduleExpressionTimezone', 'A real IANA zone, with daylight saving handled. Cron rules only ever ran in UTC.'],
      ['FLEXIBLE, 15 minutes', 'Fires somewhere in a 15 minute window, so ten thousand tenant schedules do not all hit 02:00 exactly.'],
      ['input', 'A fixed JSON payload passed to the target. This is how one function serves several schedules.'],
      ['deadLetterConfig', 'Even a scheduler needs a DLQ. Missed runs should be visible.']
    ]) +

    note('ok', 'One-time schedules',
      '<p><code>at(2026-07-28T04:30:00)</code> with <code>ActionAfterCompletion: DELETE</code> gives you "call this Lambda once, in 47 minutes" per object, with no polling loop. SQS delay caps at 15 minutes; this does not.</p>') +

    '<h2>API destinations: webhooks without a Lambda</h2>' +

    code('ts', 'cdk/lib/events/api-destination.ts',
'const connection = new events.Connection(this, "TenantWebhookConnection", {\n' +
'  authorization: events.Authorization.apiKey(\n' +
'    "X-EasyWS-Signature",\n' +
'    cdk.SecretValue.secretsManager("easyws/webhook-signing-key")\n' +
'  ),\n' +
'});\n' +
'\n' +
'const destination = new events.ApiDestination(this, "TenantWebhook", {\n' +
'  connection,\n' +
'  endpoint: "https://hooks.example.com/easyws",\n' +
'  httpMethod: events.HttpMethod.POST,\n' +
'  rateLimitPerSecond: 10,\n' +
'});') +

    annot([
      ['Connection', 'Holds the credentials. EventBridge stores them in Secrets Manager and injects them per request.'],
      ['apiKey', 'Also available: OAuth client credentials with automatic token refresh, and basic auth.'],
      ['rateLimitPerSecond', 'EventBridge throttles itself so you cannot flood the partner.']
    ]) +

    code('ts', 'cdk/lib/events/api-destination.ts',
'new events.Rule(this, "NotifyTenant", {\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: { source: ["easyws.workers"], detailType: ["derivative.created"] },\n' +
'  targets: [\n' +
'    new targets.ApiDestination(destination, {\n' +
'      retryAttempts: 5,\n' +
'      maxEventAge: cdk.Duration.hours(6),\n' +
'      deadLetterQueue: props.dlq,\n' +
'      event: events.RuleTargetInput.fromObject({\n' +
'        type: events.EventField.fromPath("$.detail-type"),\n' +
'        assetKey: events.EventField.fromPath("$.detail.key"),\n' +
'        url: events.EventField.fromPath("$.detail.cdnUrl"),\n' +
'        eventId: events.EventField.fromPath("$.id"),\n' +
'      }),\n' +
'    }),\n' +
'  ],\n' +
'});') +

    note('warn', 'The honest limitation',
      '<p>The endpoint is fixed per destination. Genuine multi-tenant webhooks, where the URL comes from the event, still need a Lambda or a lookup step. API destinations suit a handful of known partner endpoints.</p>') +

    '<h2>Schema registry</h2>' +

    cards([
      { title: 'Turn discovery on', body: 'It writes a schema per detail-type automatically and gives you a free inventory of what is actually on your bus, which is often surprising.' },
      { title: 'Prefer an explicit contract', body: 'Publish your event types from one module, version them with <code>schemaVersion</code>, and never remove a field: only add optional ones. Discovery documents reality; a contract constrains it.' }
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'A rule targets a Lambda directly. The function throws on every invocation for an hour. Where are those events afterwards?',
        opts: [
          'In the rule DLQ',
          'Gone, unless the function had an async failure destination or the rule targeted a queue instead',
          'Replayed automatically',
          'In the archive, replayed on demand'
        ],
        answer: 1,
        exp: 'EventBridge counts an accepted invocation as delivered, so the rule DLQ never sees it. Putting SQS between the rule and the function makes this class of loss impossible. An archive would let you replay, which is why it is worth creating early.'
      },
      {
        q: 'You need to delete a temporary upload exactly 24 hours after creation, for millions of objects. Best mechanism?',
        opts: [
          'A cron rule that scans the bucket every minute',
          'An EventBridge Scheduler one-time schedule created per object',
          'SQS DelaySeconds',
          'A Lambda that sleeps for 24 hours'
        ],
        answer: 1,
        exp: 'One-time schedules are built for this and scale to millions. SQS delay caps at 15 minutes, and so does Lambda. An S3 lifecycle rule is also a good answer when day-level granularity is acceptable.'
      },
      {
        q: 'When is a Pipe the better tool than a rule?',
        opts: [
          'When many consumers need the same event',
          'When you are forwarding a DynamoDB stream to one target with filtering and enrichment',
          'When you need archive and replay',
          'When you need cross-account delivery'
        ],
        answer: 1,
        exp: 'Pipes are point to point and can source from streams and queues, which rules cannot. Fan-out, archive and cross-account routing are bus and rule territory.'
      }
    ]);
  }
});
