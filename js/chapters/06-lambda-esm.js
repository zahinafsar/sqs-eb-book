BOOK.chapter({
  id: 'esm',
  num: 6,
  part: 'II · SQS in depth',
  title: 'Lambda event source mappings',
  blurb: 'The managed poller between your queue and your function: how it batches, how it scales, how it decides what to delete, and every knob worth turning.',
  html: function () {
    return '' +

    '<h2>You are not the consumer</h2>' +

    '<p>Your code never calls <code>ReceiveMessage</code>. An AWS-managed poller, the <strong>event source mapping</strong>, polls, batches, invokes you, and deletes on success. Almost every surprising Lambda-plus-SQS behaviour comes from forgetting this layer exists.</p>' +

    DIA.esm() +

    '<h2>The contract</h2>' +

    spec([
      ['Success', 'Your function returns without throwing. The ESM deletes every message in the batch.'],
      ['Failure', 'Your function throws or times out. The ESM deletes <em>nothing</em>. The whole batch comes back.'],
      ['Partial success', 'Only with <code>reportBatchItemFailures</code> enabled and the right return shape.'],
      ['Retries', 'There is no Lambda-level retry for SQS. Redelivery is the retry.'],
      ['Ordering', 'Standard: none. FIFO: one concurrent invocation per message group.']
    ]) +

    note('danger', 'The default is all-or-nothing',
      '<p><code>reportBatchItemFailures</code> is off unless you enable it. With <code>batchSize: 10</code> and one poison record you reprocess nine good records on every retry.</p>') +

    '<h2>The handler contract, correctly implemented</h2>' +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'import type { SQSEvent, SQSBatchResponse, SQSRecord } from "aws-lambda";\n' +
'\n' +
'export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {\n' +
'  const batchItemFailures: { itemIdentifier: string }[] = [];\n' +
'\n' +
'  const results = await Promise.allSettled(\n' +
'    event.Records.map((record) => processRecord(record))\n' +
'  );\n' +
'\n' +
'  results.forEach((result, i) => {\n' +
'    if (result.status !== "rejected") return;\n' +
'\n' +
'    const record = event.Records[i];\n' +
'    console.error(\n' +
'      JSON.stringify({\n' +
'        msg: "record failed",\n' +
'        messageId: record.messageId,\n' +
'        attempts: record.attributes.ApproximateReceiveCount,\n' +
'        error: String(result.reason),\n' +
'      })\n' +
'    );\n' +
'    batchItemFailures.push({ itemIdentifier: record.messageId });\n' +
'  });\n' +
'\n' +
'  return { batchItemFailures };\n' +
'};') +

    annot([
      ['Promise.allSettled', 'Never rejects. Every record gets attempted even when an earlier one fails.'],
      ['itemIdentifier', 'The exact key name, holding the <code>messageId</code>. A typo yields an empty list, which means "all succeeded", which means silent loss.'],
      ['return, never throw', 'The response only reaches the ESM if the handler returns normally.'],
      ['empty array', 'A valid, common answer. It means the whole batch succeeded.']
    ]) +

    note('danger', 'Four ways to get this wrong', '<ul>' +
      '<li><strong>Forgetting the CDK flag.</strong> Your response is ignored, the whole batch retries, nothing warns you.</li>' +
      '<li><strong>Throwing at the end.</strong> The return value never happens, so the whole batch retries.</li>' +
      '<li><strong>Misspelling <code>itemIdentifier</code>.</strong> Silent message loss.</li>' +
      '<li><strong>Early <code>return</code> in a sequential loop.</strong> Remaining records are neither processed nor reported, so they are deleted.</li>' +
      '</ul>') +

    '<h2>Ordered handling inside a batch</h2>' +

    '<p>For FIFO, stop at the first failure and report that record <em>and every record after it</em>, or you break the ordering you paid for.</p>' +

    code('ts', 'cdk/lib/lambda/ordered.ts',
'export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {\n' +
'  const batchItemFailures: { itemIdentifier: string }[] = [];\n' +
'\n' +
'  for (let i = 0; i < event.Records.length; i++) {\n' +
'    try {\n' +
'      await processRecord(event.Records[i]);\n' +
'    } catch {\n' +
'      for (let j = i; j < event.Records.length; j++) {\n' +
'        batchItemFailures.push({ itemIdentifier: event.Records[j].messageId });\n' +
'      }\n' +
'      break;\n' +
'    }\n' +
'  }\n' +
'\n' +
'  return { batchItemFailures };\n' +
'};') +

    annot([
      ['j = i', 'Start reporting at the failed record, not after it.'],
      ['through the end', 'Records behind a failure must come back too, or record 7 lands before record 4 on the retry.'],
      ['break', 'Stop processing. Continuing would apply later records out of order.']
    ]) +

    '<h2>Every setting that matters</h2>' +

    table(['Setting', 'Default', 'Meaning', 'Guidance'], [
      ['<code>batchSize</code>', '10', 'Max records per invocation (10 000 with a window).', 'Small for slow per-record work. Large only when per-record cost is tiny.'],
      ['<code>maxBatchingWindow</code>', '0s', 'How long the poller waits to fill a batch.', '0 for latency-sensitive work. 5 to 20s to cut invocation count. Required if batchSize > 10.'],
      ['<code>reportBatchItemFailures</code>', 'false', 'Enables partial batch responses.', 'Turn on. Always.'],
      ['<code>maxConcurrency</code>', 'unset', 'Caps concurrent invocations for this mapping.', 'The correct way to protect a fragile downstream.'],
      ['<code>enabled</code>', 'true', 'Pause polling without deleting the mapping.', 'Your incident kill switch.'],
      ['<code>filterCriteria</code>', 'none', 'Server-side filtering before invocation.', 'Free. Filtered messages never invoke you and are not billed.']
    ]) +

    '<h2>Complete CDK for the derivative worker</h2>' +

    code('ts', 'cdk/lib/lambda/index.ts',
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { Construct } from "constructs";\n' +
'import * as Lambda from "aws-cdk-lib/aws-lambda";\n' +
'import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";\n' +
'import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";\n' +
'import * as sqs from "aws-cdk-lib/aws-sqs";\n' +
'import * as path from "path";\n' +
'\n' +
'type Props = cdk.StackProps & { derivativesQueue: sqs.IQueue };\n' +
'\n' +
'export class LambdaStack extends cdk.Stack {\n' +
'  get: Lambda.IFunction;\n' +
'  derivative: Lambda.IFunction;\n' +
'\n' +
'  constructor(scope: Construct, id: string, props: Props) {\n' +
'    super(scope, id, props);\n' +
'\n' +
'    this.get = new NodejsFunction(this, "storage", {\n' +
'      runtime: Lambda.Runtime.NODEJS_24_X,\n' +
'      entry: path.join(__dirname, "storage.ts"),\n' +
'      handler: "get",\n' +
'    });\n' +
'\n' +
'    this.derivative = new NodejsFunction(this, "derivative", {\n' +
'      runtime: Lambda.Runtime.NODEJS_24_X,\n' +
'      entry: path.join(__dirname, "derivative.ts"),\n' +
'      handler: "handler",\n' +
'      timeout: cdk.Duration.seconds(60),\n' +
'      memorySize: 1536,\n' +
'      environment: { DERIVATIVE_PREFIX: "thumbs/" },\n' +
'    });\n' +
'\n' +
'    this.derivative.addEventSource(\n' +
'      new SqsEventSource(props.derivativesQueue, {\n' +
'        batchSize: 2,\n' +
'        reportBatchItemFailures: true,\n' +
'        maxConcurrency: 25,\n' +
'      })\n' +
'    );\n' +
'  }\n' +
'}') +

    annot([
      ['timeout: 60s', 'Pairs with the 6 minute queue visibility timeout from chapter 3.'],
      ['memorySize: 1536', 'Lambda scales CPU with memory. An image resize at 1536 MB often costs the same as at 512 MB and finishes in a third of the time.'],
      ['batchSize: 2', 'Two records at 6 seconds each is 12 seconds, comfortably inside a 60 second timeout.'],
      ['maxConcurrency: 25', 'At most 25 concurrent invocations from this queue, whatever the backlog.']
    ]) +

    '<h2>Sizing batchSize honestly</h2>' +

    table(['Scenario', 'batchSize', 'Window', 'Why'], [
      ['Image resize, 3 to 6s each, 60s timeout', '1 to 2', '0s', 'Batch duration is the sum of record durations. Ten at 6s is a guaranteed timeout.'],
      ['CDN invalidation paths, ms each', '10', '20s', 'CloudFront charges per invalidation, so accumulating paths is the point.'],
      ['Webhook delivery', '5', '2s', 'Enough parallelism to be efficient, small enough that one slow tenant does not stall the batch.'],
      ['Analytics counters', '100+', '30s', 'Cheap per record, and one write per batch beats a hundred.']
    ]) +

    note('warn', 'The inequality to keep true',
      '<p><code>batchSize × p99 per-record duration &lt; function timeout &lt; visibility timeout</code>. Break it and you get timeouts that look like handler bugs but are configuration bugs.</p>') +

    '<h2>Scaling behaviour</h2>' +

    '<p>The ESM starts with 5 concurrent long polls and adds up to 300 concurrent invocations per minute while a backlog persists, until it hits account concurrency, <code>maxConcurrency</code>, or an empty queue.</p>' +

    figure(
      (function () {
        var s = SVG.open(720, 220);
        var pts = [[0, 190], [80, 186], [160, 150], [240, 96], [320, 56], [400, 44], [480, 44], [560, 90], [640, 150], [700, 180]];
        var d = 'M ' + pts.map(function (p) { return p[0] + ' ' + p[1]; }).join(' L ');
        s += '<path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2"/>';
        s += '<path d="' + d + ' L 700 200 L 0 200 Z" fill="color-mix(in srgb, var(--accent) 12%, transparent)"/>';
        s += '<line x1="0" y1="44" x2="700" y2="44" stroke="var(--danger)" stroke-dasharray="5 4"/>';
        s += SVG.text(560, 38, 'maxConcurrency ceiling', 'svg-sub');
        s += SVG.text(20, 178, 'burst starts', 'svg-sub');
        s += SVG.text(230, 130, '+300 invocations/min', 'svg-sub');
        s += SVG.text(560, 130, 'backlog drained, scales down', 'svg-sub');
        s += SVG.text(10, 214, 'concurrent invocations over time', 'svg-sub');
        s += SVG.close();
        return s;
      })(),
      'The ESM ramps up on backlog and scales back down when the queue drains'
    ) +

    note('warn', 'maxConcurrency beats reserved concurrency for queues',
      '<p>Reserved concurrency throttles the <em>function</em>, and to the ESM a throttle looks like a failure: receive counts climb and healthy messages drift into the DLQ. <code>maxConcurrency</code> makes the poller itself slow down, so nothing fails.</p>') +

    '<h2>Event filtering: free, and underused</h2>' +

    code('ts', 'cdk/lib/lambda/index.ts',
'import * as lambda from "aws-cdk-lib/aws-lambda";\n' +
'\n' +
'this.derivative.addEventSource(\n' +
'  new SqsEventSource(props.derivativesQueue, {\n' +
'    batchSize: 5,\n' +
'    maxBatchingWindow: cdk.Duration.seconds(5),\n' +
'    reportBatchItemFailures: true,\n' +
'    maxConcurrency: 20,\n' +
'    filters: [\n' +
'      lambda.FilterCriteria.filter({\n' +
'        body: {\n' +
'          contentType: [{ prefix: "image/" }],\n' +
'          size: [{ numeric: ["<=", 26214400] }],\n' +
'        },\n' +
'      }),\n' +
'    ],\n' +
'  })\n' +
');') +

    annot([
      ['body', 'The poller parses the JSON message body for you and matches against it.'],
      ['prefix', 'Same pattern grammar as EventBridge rules. Chapter 8 covers all of it.'],
      ['numeric', '26214400 is 25 MB. Anything larger never invokes the function.'],
      ['billing', 'Filtered-out messages cost zero invocations and zero GB-seconds.']
    ]) +

    note('danger', 'Filtered messages are deleted, not skipped',
      '<p>A message that fails the filter is removed from the queue. If another consumer needed it, it is gone. Filter at the ESM only when the queue is dedicated to that consumer; otherwise filter at the router.</p>') +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'batchSize 10, reportBatchItemFailures on, record 4 throws. Your handler catches it, pushes the id, then throws a summary error at the end. What does the ESM do?',
        opts: [
          'Deletes 9, retries 1',
          'Retries all 10, because the invocation failed and the return value never happened',
          'Deletes all 10',
          'Sends record 4 to the DLQ immediately'
        ],
        answer: 1,
        exp: 'Partial batch responses only work when the handler returns normally. Any throw makes the invocation a failure, and the failure path is all-or-nothing.'
      },
      {
        q: 'Your worker writes to an RDS instance with 20 connections. Which control protects it best?',
        opts: [
          'Reserved concurrency of 20 on the function',
          'maxConcurrency of 20 on the event source mapping',
          'batchSize of 20',
          'A 20 second batching window'
        ],
        answer: 1,
        exp: 'To the ESM a throttle looks like a failure, so reserved concurrency pushes healthy messages toward the DLQ. maxConcurrency slows the poller instead.'
      },
      {
        q: 'You add a filter for contentType prefix "image/" to a queue that also feeds a virus scanner. What breaks?',
        opts: [
          'Nothing',
          'Non-image messages are deleted by the poller, so the scanner never sees them',
          'The filter is ignored for SQS sources',
          'Non-image messages go to the DLQ'
        ],
        answer: 1,
        exp: 'ESM filters delete non-matching messages from the shared queue. One queue per consumer, with EventBridge doing the routing, is the design that avoids this.'
      }
    ]);
  }
});
