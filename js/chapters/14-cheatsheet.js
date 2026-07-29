BOOK.chapter({
  id: 'cheatsheet',
  num: 14,
  part: 'V · Operating it',
  title: 'Cheat sheet and migration plan',
  blurb: 'One page of defaults, the incident runbook, a staged migration for EasyWS, and a final exam.',
  html: function () {
    return '' +

    '<h2>Defaults to start from</h2>' +

    spec([
      ['Queue visibility timeout', '6× the Lambda function timeout, never less than it'],
      ['ReceiveMessageWaitTimeSeconds', '20, always'],
      ['maxReceiveCount', '3 for internal work, 5 when a third party is involved'],
      ['DLQ retention', '14 days'],
      ['Work queue retention', '4 days'],
      ['reportBatchItemFailures', 'true, on every SQS event source mapping'],
      ['batchSize', '1 to 2 for slow per-record work, 10 for fast work, 100 with a window for aggregation'],
      ['maxConcurrency on the ESM', 'Set it whenever a downstream has a capacity limit'],
      ['Event bus', 'A custom bus, never the default, for your own events'],
      ['Rule targets', 'SQS, not Lambda, unless the work is trivial and loss-tolerant'],
      ['Rule DLQ', 'Always'],
      ['Archive', 'Create on day one; it is not retroactive'],
      ['Idempotency key', 'Derived from the business event, not the transport id'],
      ['Payloads', 'JSON with a schemaVersion, references not blobs, under 256 KB by design']
    ]) +

    '<h2>Incident runbook</h2>' +

    table(['Symptom', 'Most likely cause', 'First move'], [
      ['DLQ filling up', 'Poison messages or a dependency outage', 'Sample the DLQ with visibility timeout 0. Do not redrive yet.'],
      ['Age of oldest climbing, depth flat', 'Consumer stuck or crash-looping', 'Check Lambda Errors and Duration; look for a FIFO group blocked by one message.'],
      ['Depth climbing fast', 'Producer spike or consumer scaled down', 'Check ESM maxConcurrency and account concurrency. Consider raising, or let the backlog drain.'],
      ['Work happening twice', 'Handler duration exceeds visibility timeout', 'Compare Duration p99 to the queue timeout. Raise the timeout, then add idempotency properly.'],
      ['Events vanishing', 'No rule matched, or wrong bus', 'Check MatchedEvents on the rule. Add a temporary catch-all rule to a log group.'],
      ['Rule matches, target empty', 'Delivery failure', 'Check FailedInvocations and the rule DLQ. Usually a resource policy.'],
      ['Downstream being hammered', 'No concurrency control', 'Set maxConcurrency, or disable the ESM and let the queue hold the work.'],
      ['Cost spike', 'Short polling, or a loop', 'Check empty receives, and check whether a worker writes into the bucket that triggers it.']
    ]) +

    note('danger', 'The loop check, because it is expensive',
      '<p>If a worker writes to the same bucket that produces its events, you have a loop unless a prefix guard prevents it. Symptoms: exponentially growing invocations, a queue that never drains, and a bill that does. Guard by prefix, or use a separate derivatives bucket so the loop cannot exist.</p>') +

    '<h2>API quick reference</h2>' +

    code('ts', 'SQS, the calls you will write',
'import {\n' +
'  SendMessageCommand, SendMessageBatchCommand,\n' +
'  ReceiveMessageCommand, DeleteMessageCommand,\n' +
'  ChangeMessageVisibilityCommand, GetQueueAttributesCommand,\n' +
'} from "@aws-sdk/client-sqs";\n' +
'\n' +
'await sqs.send(new SendMessageCommand({\n' +
'  QueueUrl,\n' +
'  MessageBody: JSON.stringify(job),\n' +
'  MessageAttributes: { contentType: { DataType: "String", StringValue: "image/png" } },\n' +
'  MessageGroupId: key,\n' +
'  MessageDeduplicationId: hash,\n' +
'}));\n' +
'\n' +
'const res = await sqs.send(new ReceiveMessageCommand({\n' +
'  QueueUrl,\n' +
'  MaxNumberOfMessages: 10,\n' +
'  WaitTimeSeconds: 20,\n' +
'  VisibilityTimeout: 60,\n' +
'  MessageSystemAttributeNames: ["ApproximateReceiveCount"],\n' +
'  MessageAttributeNames: ["All"],\n' +
'}));\n' +
'\n' +
'await sqs.send(new DeleteMessageCommand({ QueueUrl, ReceiptHandle }));\n' +
'await sqs.send(new ChangeMessageVisibilityCommand({ QueueUrl, ReceiptHandle, VisibilityTimeout: 0 }));') +

    annot([
      ['MessageGroupId / DeduplicationId', 'FIFO queues only. Omit both on a standard queue.'],
      ['MessageSystemAttributeNames', 'Without it, <code>ApproximateReceiveCount</code> is not returned.'],
      ['ReceiptHandle', 'Deletes and visibility changes both use it, never <code>MessageId</code>.'],
      ['VisibilityTimeout: 0', 'Release the lease immediately: fast retry, or graceful shutdown.']
    ]) +

    code('ts', 'EventBridge, the calls you will write',
'import { PutEventsCommand } from "@aws-sdk/client-eventbridge";\n' +
'\n' +
'const res = await eb.send(new PutEventsCommand({\n' +
'  Entries: [{\n' +
'    EventBusName: "easyws-bus",\n' +
'    Source: "easyws.api",\n' +
'    DetailType: "upload.completed",\n' +
'    Resources: ["arn:aws:s3:::easyws-media"],\n' +
'    Detail: JSON.stringify(detail),\n' +
'  }],\n' +
'}));\n' +
'\n' +
'if (res.FailedEntryCount) throw new Error(JSON.stringify(res.Entries));') +

    code('bash', 'CLI, the commands you will run',
'aws sqs get-queue-attributes --queue-url "$Q" --attribute-names \\\n' +
'  ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible\n' +
'\n' +
'aws sqs receive-message --queue-url "$DLQ" --visibility-timeout 0 \\\n' +
'  --max-number-of-messages 10 --attribute-names All\n' +
'\n' +
'aws sqs start-message-move-task --source-arn "$DLQ_ARN" \\\n' +
'  --max-number-of-messages-per-second 50\n' +
'\n' +
'aws lambda update-event-source-mapping --uuid "$UUID" --no-enabled\n' +
'\n' +
'aws cloudwatch get-metric-statistics --namespace AWS/Events \\\n' +
'  --metric-name MatchedEvents --dimensions Name=RuleName,Value=easyws-image-uploads \\\n' +
'  --start-time "$(date -v-1H -u +%Y-%m-%dT%H:%M:%SZ)" \\\n' +
'  --end-time "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --period 300 --statistics Sum\n' +
'\n' +
'aws events start-replay --replay-name fix-2026-07-27 \\\n' +
'  --event-source-arn "$ARCHIVE_ARN" \\\n' +
'  --event-start-time 2026-07-27T09:00:00Z --event-end-time 2026-07-27T14:00:00Z \\\n' +
'  --destination "{\\"Arn\\":\\"$BUS_ARN\\",\\"FilterArns\\":[\\"$RULE_ARN\\"]}"') +

    annot([
      ['get-queue-attributes', 'Depth and in-flight count, right now.'],
      ['receive-message --visibility-timeout 0', 'Peek at a DLQ without leasing anything.'],
      ['start-message-move-task', 'Redrive, rate limited. Deploy the fix first.'],
      ['update-event-source-mapping --no-enabled', 'The kill switch. Producers keep working, the queue absorbs everything.'],
      ['get-metric-statistics MatchedEvents', 'Zero means the pattern is wrong, not the target.'],
      ['start-replay', 'Always with <code>FilterArns</code>, or every rule fires again.']
    ]) +

    '<h2>Migrating EasyWS in five deploys</h2>' +

    '<p>Do not do this in one pull request. Each stage below is independently valuable and independently revertible.</p>' +

    steps([
      { t: 'Deploy 1: infrastructure only, nothing consuming', d: 'Bucket with <code>eventBridgeEnabled</code>, custom bus, archive, one catch-all rule to a log group. Upload files and read the real event shapes. Zero risk, and you finish with correct fixtures for your pattern tests.' },
      { t: 'Deploy 2: one queue, one worker, one non-critical job', d: 'CDN invalidation is ideal: it is idempotent, failure is invisible to users, and it exercises rules, queues, DLQs and an ESM end to end. Keep the synchronous path in place; you are running them in parallel.' },
      { t: 'Deploy 3: move derivatives', d: 'The queue and worker go live while the API still returns immediately. Update the client to show the original with a processing badge. This is the deploy users notice, because uploads get dramatically faster.' },
      { t: 'Deploy 4: scanning and webhooks', d: 'Now that the pattern is proven, adding consumers is a rule plus a queue plus a function. No producer changes at all, which is the payoff for everything in part III.' },
      { t: 'Deploy 5: delete the synchronous code', d: 'Remove the inline calls from the upload route, and delete the parallel paths from deploy 2. Do this last, after a week of watching the metrics, not on the same day.' }
    ]) +

    note('ok', 'What to watch after each deploy',
      '<p>Age of oldest message on the new queue, DLQ depth, and Lambda Duration p99 versus your visibility timeout. If the third one drifts upward as real traffic arrives, fix the timeout before the duplicates start.</p>') +

    '<h2>Final exam</h2>' +

    quiz([
      {
        q: 'Which single change most reduces the blast radius of a broken consumer?',
        opts: [
          'Raising maxReceiveCount',
          'Giving each consumer its own queue behind an EventBridge rule',
          'Switching to FIFO',
          'Increasing Lambda memory'
        ],
        answer: 1,
        exp: 'A queue per consumer means a broken thumbnail worker cannot delay webhooks, cannot consume their messages, and fills only its own DLQ. It is the structural fix; everything else is a tuning knob.'
      },
      {
        q: 'You must guarantee a customer webhook is delivered at most once. What do you build?',
        opts: [
          'A FIFO queue with content-based deduplication',
          'Deduplication in your own store keyed on the business event, checked before the HTTP call',
          'maxReceiveCount of 1',
          'An EventBridge rule targeting the endpoint directly'
        ],
        answer: 1,
        exp: 'FIFO dedup only covers a 5 minute window at the queue, and does not stop a redelivery after a lease lapse. At-most-once for an external side effect has to be enforced at the point of the effect, with a durable claim and preferably an idempotency key the receiver honours too.'
      },
      {
        q: 'Uploads succeed but no thumbnails appear, and the queue is empty. Where do you look first?',
        opts: [
          'The DLQ',
          'The rule MatchedEvents metric and which bus the producer publishes to',
          'Lambda logs',
          'The visibility timeout'
        ],
        answer: 1,
        exp: 'An empty queue with no DLQ entries means nothing was ever enqueued, so the problem is upstream of the queue. MatchedEvents at zero points at the pattern or the bus; publishing to the default bus while the rule sits on the custom bus is the most common version of this bug.'
      },
      {
        q: 'The scanner is down for two hours. maxReceiveCount is 5 and the visibility timeout is 12 minutes. What is the outcome?',
        opts: [
          'Everything waits and processes on recovery',
          'Each message exhausts 5 attempts in about an hour and lands in the DLQ, so you redrive after recovery',
          'Messages are lost',
          'SQS backs off automatically'
        ],
        answer: 1,
        exp: 'Five attempts at roughly twelve minutes apart is about an hour, so the first hour of messages reaches the DLQ. That is acceptable if, and only if, you have a DLQ alarm and you redrive. Alternatively, detect the outage and disable the ESM so the queue holds everything untouched.'
      },
      {
        q: 'You need to reprocess yesterday\'s uploads after fixing a resize bug. You never created an archive. Options?',
        opts: [
          'Start a replay',
          'Re-list the S3 objects and republish events yourself, then create the archive so next time you can replay',
          'Redrive the DLQ',
          'Nothing can be done'
        ],
        answer: 1,
        exp: 'Archives are not retroactive. Here S3 is the source of truth, so listing objects and republishing works, which is a nice property of using S3 as the producer. Create the archive now: it is one CDK block and it turns this from a scripting exercise into one CLI call.'
      }
    ]) +

    '<h2>Where to go next</h2>' +

    cards([
      { title: 'Step Functions', body: 'The moment your pipeline has an order that users ask about, orchestration will answer questions choreography cannot. Start with the express workflow type for high-volume, short-lived flows.' },
      { title: 'Powertools for AWS Lambda (TypeScript)', body: 'Structured logging, tracing, metrics, and a batch-processing utility that implements the partial-failure contract from chapter 6 correctly so you do not have to.' },
      { title: 'Kinesis and Kafka', body: 'When you need ordered, replayable, multi-consumer streams with retention, rather than work queues. Different tool, different problem.' },
      { title: 'The EventBridge pattern grammar', body: 'Re-read chapter 8 with your own events open. Almost every rule people write is simpler than the one they first reached for.' }
    ]) +

    note('easyws', 'The three things to remember',
      '<ol>' +
      '<li><strong>Make the handler idempotent.</strong> Everything else becomes tuning.</li>' +
      '<li><strong>Visibility timeout ≥ 6× handler p99.</strong> This one setting causes most of the duplicates.</li>' +
      '<li><strong>A queue per consumer, behind a router.</strong> Failure isolation is a structure, not a setting.</li>' +
      '</ol>');
  }
});
