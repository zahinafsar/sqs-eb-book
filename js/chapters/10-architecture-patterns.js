BOOK.chapter({
  id: 'patterns',
  num: 10,
  part: 'IV · Building it',
  title: 'Architecture patterns',
  blurb: 'The eight compositions you will actually reach for: fan-out, claim check, saga, outbox, scatter-gather, circuit breaker, choreography versus orchestration, and the anti-patterns.',
  html: function () {
    return '' +

    '<h2>1. Fan-out with a queue per consumer</h2>' +

    '<p>The backbone pattern of this book. One event, several rules, one dedicated queue per consumer.</p>' +

    figure(
      (function () {
        var s = SVG.open(760, 250);
        s += SVG.box(20, 100, 110, 54, { title: 'Producer', color: 'var(--accent)' });
        s += SVG.box(180, 96, 110, 62, { title: 'Bus', sub: '4 rules', color: 'var(--eb)' });
        var names = ['derivatives', 'scan', 'cdn', 'audit'];
        for (var i = 0; i < 4; i++) {
          var y = 14 + i * 58;
          s += SVG.queue(370, y, 130, 44, { title: names[i] + '-q', color: 'var(--sqs)', slots: 3 });
          s += SVG.box(560, y, 120, 44, { title: names[i] + ' worker', color: 'var(--lambda)' });
          s += SVG.arrow(290, 127, 368, y + 22, { curve: true, color: 'var(--eb)' });
          s += SVG.arrow(500, y + 22, 558, y + 22, { color: 'var(--lambda)' });
        }
        s += SVG.arrow(130, 127, 178, 127, { color: 'var(--accent)', animate: true });
        s += SVG.close();
        return s;
      })(),
      'Each consumer owns its buffer, its retry policy, its DLQ and its failure blast radius'
    ) +

    table(['Alternative', 'Why not'], [
      ['One shared queue, several consumers', 'Whoever polls first wins. The others never see the message. This is competing consumers, not fan-out, and people build it by accident constantly.'],
      ['Bus straight to Lambda, no queue', 'No buffer, no inspection, no redrive. A handler bug loses the event.'],
      ['SNS instead of a bus', 'Fine for simple attribute filtering. You lose content filtering on the payload, archive and replay.']
    ]) +

    '<h2>2. Claim check</h2>' +

    '<p>256 KB limit. Never fight it: store the payload, pass the reference.</p>' +

    code('json', 'never this',
'{ "file": "iVBORw0KGgoAAAANSUhEUgAA... 12 MB of base64 ..." }') +

    code('json', 'always this',
'{\n' +
'  "schemaVersion": 1,\n' +
'  "bucket": "easyws-media",\n' +
'  "key": "5f2c9a1b3d4e5f60",\n' +
'  "etag": "9b2cf5f1a2b3c4d5",\n' +
'  "contentType": "image/png",\n' +
'  "size": 482112\n' +
'}') +

    annot([
      ['bucket + key', 'The claim. The worker does a GetObject when it is ready.'],
      ['etag', 'Lets the worker detect that the object was overwritten since the event, and skip stale work.'],
      ['size', 'Lets rules filter before any worker is invoked. Metadata in the message saves compute.']
    ]) +

    '<h2>3. Saga (compensating transactions)</h2>' +

    '<p>There is no cross-service transaction. A saga is a sequence of local commits, each with an undo.</p>' +

    figure(
      (function () {
        var s = SVG.open(760, 240);
        var names = ['Reserve quota', 'Store object', 'Scan', 'Publish URL'];
        for (var i = 0; i < 4; i++) {
          s += SVG.box(25 + i * 185, 40, 150, 46, { title: names[i], color: 'var(--accent)' });
          if (i < 3) s += SVG.arrow(175 + i * 185, 63, 208 + i * 185, 63, { color: 'var(--accent)' });
        }
        var comps = ['Release quota', 'Delete object', 'Quarantine', ''];
        for (var j = 0; j < 3; j++) {
          s += SVG.box(25 + j * 185, 150, 150, 46, { title: comps[j], color: 'var(--danger)' });
          s += SVG.arrow(100 + j * 185, 88, 100 + j * 185, 148, { color: 'var(--danger)', dashed: true });
        }
        s += SVG.arrow(580, 88, 175, 175, { elbow: 580, color: 'var(--danger)', label: 'scan failed: compensate backwards', lx: 380, ly: 128 });
        s += SVG.close();
        return s;
      })(),
      'Every forward step needs an undo, and the undo must be idempotent too'
    ) +

    note('warn', 'Sagas are harder than they look',
      '<p>Compensations fail, arrive out of order, and some steps cannot be undone at all (an email is sent). Order the saga so irreversible steps come last. If you are hand-rolling one across four queues, use Step Functions.</p>') +

    '<h2>4. Transactional outbox</h2>' +

    steps([
      { t: 'Write the event with the business data, in one transaction', d: 'A DynamoDB <code>TransactWriteItems</code> containing both items. Either both exist or neither does.' },
      { t: 'Relay it asynchronously', d: 'DynamoDB Streams as a Pipes source, targeting the bus. No code, no cron, no polling loop.' },
      { t: 'Accept at-least-once', d: 'The relay can publish twice. Fine: chapter 4.' }
    ]) +

    code('ts', 'server/src/lib/outbox.ts',
'await ddb.send(\n' +
'  new TransactWriteItemsCommand({\n' +
'    TransactItems: [\n' +
'      {\n' +
'        Put: {\n' +
'          TableName: ASSETS_TABLE,\n' +
'          Item: { pk: { S: "asset#" + key }, status: { S: "STORED" } },\n' +
'        },\n' +
'      },\n' +
'      {\n' +
'        Put: {\n' +
'          TableName: OUTBOX_TABLE,\n' +
'          Item: {\n' +
'            pk: { S: "outbox#" + randomUUID() },\n' +
'            detailType: { S: "upload.completed" },\n' +
'            detail: { S: JSON.stringify(detail) },\n' +
'            ttl: { N: String(Math.floor(Date.now() / 1000) + 86400) },\n' +
'          },\n' +
'        },\n' +
'      },\n' +
'    ],\n' +
'  })\n' +
');') +

    annot([
      ['TransactWriteItems', 'All or nothing across both tables. This is the whole point of the pattern.'],
      ['ttl', 'The outbox row is a relay buffer, not a record. One day is plenty.'],
      ['the relay', 'A Pipe from the outbox table\'s stream to the bus. Chapter 9 has the CDK.']
    ]) +

    note('ok', 'When EasyWS needs this: probably never',
      '<p>S3 can publish the event itself. The outbox earns its complexity when your own database is the source of truth.</p>') +

    '<h2>5. Scatter-gather</h2>' +

    '<p>One event, N parallel jobs, and something must know when all N are done. Queues do not aggregate.</p>' +

    code('ts', 'cdk/lib/lambda/gather.ts',
'const res = await ddb.send(\n' +
'  new UpdateItemCommand({\n' +
'    TableName: TABLE,\n' +
'    Key: { pk: { S: "job#" + jobId } },\n' +
'    UpdateExpression: "ADD done :size",\n' +
'    ExpressionAttributeValues: {\n' +
'      ":size": { SS: [String(size)] },\n' +
'    },\n' +
'    ReturnValues: "ALL_NEW",\n' +
'  })\n' +
');\n' +
'\n' +
'const done = res.Attributes?.done?.SS ?? [];\n' +
'\n' +
'if (done.length === EXPECTED_SIZES.length) {\n' +
'  await publish([{ type: "derivatives.ready", detail: { jobId, key } }]);\n' +
'}') +

    annot([
      ['ADD with a string set', 'Adding the same size twice is a no-op. A raw counter would go wrong on the first redelivery.'],
      ['ALL_NEW', 'Returns the set after the update, so this invocation can see whether it was the last one.'],
      ['done.length', 'Completion derived from the set, not from a count. Duplicate-safe by construction.'],
      ['the alternative', 'A Step Functions <code>Map</code> state, which does all of this for you.']
    ]) +

    '<h2>6. Circuit breaker with a kill switch</h2>' +

    cards([
      { title: 'Disable the event source mapping', body: 'One API call. Polling stops, the queue accumulates safely, nothing fails, nothing reaches the DLQ. The single most useful incident lever in the stack.' },
      { title: 'Turn maxConcurrency down', body: 'Reduces pressure while still making progress, and unlike throttling it does not manufacture failures.' }
    ]) +

    code('bash', 'the incident lever',
'aws lambda list-event-source-mappings --function-name easyws-webhook\n' +
'\n' +
'aws lambda update-event-source-mapping --uuid "$UUID" --no-enabled\n' +
'\n' +
'aws lambda update-event-source-mapping \\\n' +
'  --uuid "$UUID" \\\n' +
'  --enabled \\\n' +
'  --scaling-config MaximumConcurrency=5') +

    annot([
      ['list-...-mappings', 'Get the UUID. Do this now and put it in your runbook, not during the incident.'],
      ['--no-enabled', 'Stop consuming. Producers keep succeeding, the queue absorbs everything.'],
      ['MaximumConcurrency=5', 'Resume gently. Ramp it back up as the dependency recovers.']
    ]) +

    '<h2>7. Choreography versus orchestration</h2>' +

    DIA.choreoVsOrch() +

    table(['', 'Choreography (events)', 'Orchestration (Step Functions)'], [
      ['Adding a step', 'Add a rule and a consumer. No existing code changes.', 'Edit the state machine.'],
      ['Understanding the flow', 'Read every consumer, or a trace.', 'Look at one diagram.'],
      ['Where is my upload?', 'Query several systems and hope.', 'DescribeExecution.'],
      ['Failure handling', 'Per consumer, per queue, per DLQ.', 'Catch, Retry and compensation in one place.'],
      ['Coupling', 'Low. Producers do not know consumers.', 'Higher. The orchestrator knows every step.'],
      ['Best for', 'Independent reactions to a fact.', 'A business process someone asks about.']
    ]) +

    note('ok', 'The split EasyWS uses',
      '<p>Choreography for independent reactions: audit, analytics, CDN invalidation, webhooks. Orchestration for the pipeline a user waits on: scan, derive, publish, notify. That one has an outcome a support ticket will ask about.</p>') +

    '<h2>8. Anti-patterns</h2>' +

    cards([
      { title: 'The distributed monolith', body: 'Services that must all be up, but now with queues between them so failures are also invisible. If adding a consumer requires editing the producer, you have coupling with extra latency.' },
      { title: 'Queue as a database', body: 'Long retention, browsing the queue to answer questions, sending "get me X" messages. Put state in a store; put work in a queue.' },
      { title: 'Chatty events', body: 'Ten events per user action, each carrying a fragment. Publish coarse-grained facts.' },
      { title: 'Shared queue, many consumers', body: 'Competing consumers dressed up as fan-out. Each message goes to exactly one of them, non-deterministically.' },
      { title: 'The god event', body: 'One <code>something.happened</code> with a <code>type</code> field inside <code>detail</code>. Every consumer now parses everything. Use <code>detail-type</code>.' },
      { title: 'Sync over async', body: 'Publish an event, then poll a queue for the reply inside an HTTP request. That is RPC with worse latency and worse errors.' }
    ]) +

    widget('Which shape do you need?', 'try it', '<div data-widget="decider"></div>',
      'Answer honestly. "No" to everything is a legitimate outcome and means you should not add a bus yet.') +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'Three Lambdas poll the same SQS queue, each doing a different job. Symptom?',
        opts: [
          'All three process every message',
          'Each message is processed by exactly one of them at random, so two of the three jobs are skipped per message',
          'Messages go to the DLQ',
          'It works fine'
        ],
        answer: 1,
        exp: 'A queue delivers each message to one successful consumer. Correct for scaling one job, completely wrong for doing three different jobs. Fan-out needs one queue per consumer behind a router.'
      },
      {
        q: 'A user asks "why is my upload still processing?". Which design answers that in one call?',
        opts: [
          'Choreography with four independent consumers',
          'A Step Functions execution per upload',
          'A shared queue',
          'An EventBridge archive'
        ],
        answer: 1,
        exp: 'DescribeExecution returns the exact state, input, error and elapsed time. With pure choreography you must correlate logs across four consumers.'
      }
    ]);
  }
});
