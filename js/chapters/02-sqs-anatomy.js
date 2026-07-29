BOOK.chapter({
  id: 'sqs-anatomy',
  num: 2,
  part: 'II · SQS in depth',
  title: 'Anatomy of a queue',
  blurb: 'The three states a message can be in, the six API calls that matter, the full send-receive-delete loop in TypeScript, and the first EasyWS queue in CDK.',
  html: function () {
    return '' +

    '<h2>The mental model</h2>' +

    '<p>A durable buffer. One message goes to one successful consumer. No ordering promise unless you ask for it. A message is always in exactly one of three states.</p>' +

    DIA.sqsAnatomy() +

    spec([
      ['Available', 'Visible, waiting. <code>ApproximateNumberOfMessages</code>. This is your backlog.'],
      ['In flight', 'Leased to a consumer, invisible to everyone else. <code>ApproximateNumberOfMessagesNotVisible</code>. Capped at 120 000.'],
      ['Delayed', 'Not visible yet, because of <code>DelaySeconds</code>. <code>ApproximateNumberOfMessagesDelayed</code>.']
    ]) +

    note('warn', 'Every number in SQS is "approximate" on purpose',
      '<p>The queue is replicated across availability zones and a receive samples a subset of servers. Never write logic like "if depth is 0 then we are done".</p>') +

    '<h2>Your first message, end to end</h2>' +

    '<p>Three calls. Send, receive, delete. Everything else in this chapter is detail on top of these.</p>' +

    code('ts', 'scratch/send.ts',
'import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";\n' +
'\n' +
'const sqs = new SQSClient({ region: "ap-southeast-1" });\n' +
'const QueueUrl = process.env.DERIVATIVES_QUEUE_URL!;\n' +
'\n' +
'const res = await sqs.send(\n' +
'  new SendMessageCommand({\n' +
'    QueueUrl,\n' +
'    MessageBody: JSON.stringify({ bucket: "easyws-demo", key: "abc123" }),\n' +
'  })\n' +
');\n' +
'\n' +
'console.log(res.MessageId);') +

    annot([
      ['MessageBody', 'Always a string. JSON is the convention; SQS itself does not care.'],
      ['MessageId', 'Assigned by SQS. Useful for logs. It is <em>not</em> what you delete with.'],
      ['after this', 'The message is durable across three AZs and sits in <strong>Available</strong>.']
    ]) +

    code('ts', 'scratch/receive.ts',
'import { ReceiveMessageCommand, DeleteMessageCommand } from "@aws-sdk/client-sqs";\n' +
'\n' +
'const res = await sqs.send(\n' +
'  new ReceiveMessageCommand({\n' +
'    QueueUrl,\n' +
'    MaxNumberOfMessages: 10,\n' +
'    WaitTimeSeconds: 20,\n' +
'    VisibilityTimeout: 60,\n' +
'    MessageSystemAttributeNames: ["ApproximateReceiveCount"],\n' +
'  })\n' +
');\n' +
'\n' +
'for (const m of res.Messages ?? []) {\n' +
'  const job = JSON.parse(m.Body!);\n' +
'  await doWork(job);\n' +
'\n' +
'  await sqs.send(\n' +
'    new DeleteMessageCommand({\n' +
'      QueueUrl,\n' +
'      ReceiptHandle: m.ReceiptHandle!,\n' +
'    })\n' +
'  );\n' +
'}') +

    annot([
      ['MaxNumberOfMessages', '10 is the hard maximum. You may get fewer, even when the queue is full.'],
      ['WaitTimeSeconds: 20', 'Long polling. Always set this. Cheaper and lower latency than the default 0.'],
      ['res.Messages', 'Can be <code>undefined</code>. An empty receive is normal, not an error.'],
      ['ReceiptHandle', 'What you delete with, not <code>MessageId</code>. A fresh one is issued on every receive.'],
      ['no delete', 'If the loop throws before <code>DeleteMessage</code>, the lease lapses and the message comes back. That is the retry mechanism.']
    ]) +

    note('danger', 'The number one beginner bug',
      '<p>Calling <code>DeleteMessage</code> with <code>MessageId</code> instead of <code>ReceiptHandle</code>. The delete silently never lands, the message reappears after the visibility timeout, and it looks like a duplicate-processing bug.</p>') +

    '<h2>The six calls that matter</h2>' +

    table(['Call', 'What it does', 'The part people get wrong'], [
      ['<code>SendMessage</code> / <code>Batch</code>', 'Puts one message, or up to 10.', 'A batch is billed as one request and can <em>partially</em> fail. Check <code>Failed[]</code>: it does not throw.'],
      ['<code>ReceiveMessage</code>', 'Leases up to 10 messages, starts their timer.', 'Zero messages is normal. Always set <code>WaitTimeSeconds</code>.'],
      ['<code>DeleteMessage</code> / <code>Batch</code>', 'Acknowledges. The only way a message leaves successfully.', 'Takes the <code>ReceiptHandle</code>, valid for one lease only.'],
      ['<code>ChangeMessageVisibility</code>', 'Extends or shortens the current lease.', 'The best call in the API and the least used. Chapter 3.'],
      ['<code>GetQueueAttributes</code>', 'Depth, in-flight count, ARN, redrive policy.', 'Costs a request. Use CloudWatch for monitoring, not a polling loop.'],
      ['<code>StartMessageMoveTask</code>', 'Redrives a DLQ back to the source queue.', 'Replaces the old "write a drain script" ritual. Chapter 5.']
    ]) +

    '<h2>Attributes that change behaviour</h2>' +

    table(['Attribute', 'Default', 'Range', 'What to actually set'], [
      ['<code>VisibilityTimeout</code>', '30s', '0 to 12h', 'At least 6× your handler p99 for Lambda consumers. Chapter 3.'],
      ['<code>ReceiveMessageWaitTimeSeconds</code>', '0', '0 to 20', 'Always 20. There is no good reason for 0.'],
      ['<code>MessageRetentionPeriod</code>', '4 days', '60s to 14 days', '14 days on DLQs, so a Friday incident survives to Monday.'],
      ['<code>DelaySeconds</code>', '0', '0 to 15 min', 'Non-zero only when the downstream needs settling time.'],
      ['<code>MaximumMessageSize</code>', '256 KB', '1 KB to 256 KB', 'Leave it. Near the limit means: put the payload in S3, send the key.'],
      ['<code>RedrivePolicy</code>', 'none', '', '<code>maxReceiveCount</code> 3 to 5. Set it on day one.'],
      ['<code>KmsMasterKeyId</code>', 'SSE-SQS', '', 'SSE-SQS is on by default and free. CMK only when compliance demands it.']
    ]) +

    widget('SQS queue simulator', 'live', '<div data-widget="queue-sim"></div>',
      'Try: failure rate 100% and watch messages walk to the DLQ after maxReceiveCount. Then processing time 20s with a 10s lease, and watch two workers do the same job.') +

    '<h2>The first EasyWS queue, in CDK</h2>' +

    '<p>A <code>QueueStack</code> next to the existing <code>LambdaStack</code> and <code>ApiStack</code>. Start with the DLQ, because the main queue references it.</p>' +

    code('ts', 'cdk/lib/queue/index.ts',
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { Construct } from "constructs";\n' +
'import * as sqs from "aws-cdk-lib/aws-sqs";\n' +
'\n' +
'export class QueueStack extends cdk.Stack {\n' +
'  readonly derivatives: sqs.Queue;\n' +
'  readonly dlq: sqs.Queue;\n' +
'\n' +
'  constructor(scope: Construct, id: string, props?: cdk.StackProps) {\n' +
'    super(scope, id, props);\n' +
'\n' +
'    this.dlq = new sqs.Queue(this, "SharedDlq", {\n' +
'      queueName: "easyws-shared-dlq",\n' +
'      retentionPeriod: cdk.Duration.days(14),\n' +
'      enforceSSL: true,\n' +
'    });\n' +
'\n' +
'    this.derivatives = new sqs.Queue(this, "DerivativesQueue", {\n' +
'      queueName: "easyws-derivatives",\n' +
'      visibilityTimeout: cdk.Duration.minutes(6),\n' +
'      receiveMessageWaitTime: cdk.Duration.seconds(20),\n' +
'      retentionPeriod: cdk.Duration.days(4),\n' +
'      enforceSSL: true,\n' +
'      deadLetterQueue: { queue: this.dlq, maxReceiveCount: 3 },\n' +
'    });\n' +
'\n' +
'    new cdk.CfnOutput(this, "DerivativesQueueUrl", { value: this.derivatives.queueUrl });\n' +
'  }\n' +
'}') +

    annot([
      ['retentionPeriod (dlq)', '14 days, the maximum. A DLQ that expires messages has failed at its one job.'],
      ['visibilityTimeout', '6 minutes, for a Lambda with a 60 second timeout. The 6× rule from chapter 3.'],
      ['receiveMessageWaitTime', 'Long polling, set at the queue so every consumer inherits it.'],
      ['maxReceiveCount: 3', 'Three failed attempts, then the message moves to the DLQ.'],
      ['enforceSSL', 'Adds a queue policy denying non-TLS requests. Free, so always on.'],
      ['CfnOutput', 'Prints the URL after <code>cdk deploy</code>, so you can paste it into <code>.env</code>.']
    ]) +

    code('ts', 'cdk/lib/index.ts',
'#!/usr/bin/env node\n' +
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { LambdaStack } from "./lambda";\n' +
'import { ApiStack } from "./api";\n' +
'import { QueueStack } from "./queue";\n' +
'\n' +
'const app = new cdk.App();\n' +
'\n' +
'const queues = new QueueStack(app, "QueueStack");\n' +
'const storageLambda = new LambdaStack(app, "LambdaStack", { queue: queues.derivatives });\n' +
'new ApiStack(app, "ApiStack", { handler: storageLambda.get });') +

    note('warn', 'Cross-stack references are not free',
      '<p>Passing a construct between stacks creates a CloudFormation export. Once <code>LambdaStack</code> imports the queue ARN you cannot delete or rename that queue while the reference exists. Fine at this size; past a certain point, pass ARNs as strings through SSM instead.</p>') +

    '<h2>Sending from the Hono server</h2>' +

    '<p>The project already builds AWS clients in one place. Extend that file, do not build a client per route.</p>' +

    code('ts', 'server/src/lib/aws.ts',
'import { S3Client } from "@aws-sdk/client-s3";\n' +
'import { CloudFrontClient } from "@aws-sdk/client-cloudfront";\n' +
'import { SQSClient } from "@aws-sdk/client-sqs";\n' +
'import { EventBridgeClient } from "@aws-sdk/client-eventbridge";\n' +
'import { env } from "./env";\n' +
'\n' +
'const awsConfig = {\n' +
'  region: env.awsRegion,\n' +
'  credentials: {\n' +
'    accessKeyId: env.awsAccesskey,\n' +
'    secretAccessKey: env.awsSecretKey,\n' +
'  },\n' +
'};\n' +
'\n' +
'export const s3Client = new S3Client(awsConfig);\n' +
'export const cloudFrontClient = new CloudFrontClient(awsConfig);\n' +
'export const sqsClient = new SQSClient(awsConfig);\n' +
'export const eventsClient = new EventBridgeClient(awsConfig);') +

    code('ts', 'server/src/lib/env.ts',
'export const env = {\n' +
'  awsRegion: key("AWS_REGION").required(),\n' +
'  awsAccesskey: key("AWS_ACCESS_KEY").required(),\n' +
'  awsSecretKey: key("AWS_SECRET_KEY").required(),\n' +
'  cloudfrontUrl: key("CLOUDFRONT_URL").required(),\n' +
'  derivativesQueueUrl: key("DERIVATIVES_QUEUE_URL").required(),\n' +
'  eventBusName: key("EVENT_BUS_NAME").optional("easyws-bus"),\n' +
'};') +

    '<p>Now a typed producer. One job type, one function.</p>' +

    code('ts', 'server/src/lib/queue.ts',
'import { SendMessageCommand } from "@aws-sdk/client-sqs";\n' +
'import { sqsClient } from "./aws";\n' +
'import { env } from "./env";\n' +
'\n' +
'export type DerivativeJob = {\n' +
'  schemaVersion: 1;\n' +
'  bucket: string;\n' +
'  key: string;\n' +
'  contentType: string;\n' +
'  sizes: number[];\n' +
'};\n' +
'\n' +
'export async function enqueueDerivative(job: DerivativeJob) {\n' +
'  const res = await sqsClient.send(\n' +
'    new SendMessageCommand({\n' +
'      QueueUrl: env.derivativesQueueUrl,\n' +
'      MessageBody: JSON.stringify(job),\n' +
'      MessageAttributes: {\n' +
'        contentType: { DataType: "String", StringValue: job.contentType },\n' +
'      },\n' +
'    })\n' +
'  );\n' +
'  return res.MessageId;\n' +
'}') +

    annot([
      ['schemaVersion', 'Costs one field today, saves a migration later. Put it in every message body you design.'],
      ['MessageAttributes', 'Typed metadata beside the body. Consumers and filters read it without parsing JSON.'],
      ['no bytes', 'The job carries an S3 key, never the file. 256 KB is the hard message limit.']
    ]) +

    '<h2>Batching: 10 at a time, and the trap</h2>' +

    code('ts', 'server/src/lib/queue.ts',
'import { SendMessageBatchCommand } from "@aws-sdk/client-sqs";\n' +
'\n' +
'export async function enqueueMany(jobs: DerivativeJob[]) {\n' +
'  for (let i = 0; i < jobs.length; i += 10) {\n' +
'    const chunk = jobs.slice(i, i + 10);\n' +
'\n' +
'    const res = await sqsClient.send(\n' +
'      new SendMessageBatchCommand({\n' +
'        QueueUrl: env.derivativesQueueUrl,\n' +
'        Entries: chunk.map((job, n) => ({\n' +
'          Id: String(n),\n' +
'          MessageBody: JSON.stringify(job),\n' +
'        })),\n' +
'      })\n' +
'    );\n' +
'\n' +
'    if (res.Failed?.length) {\n' +
'      throw new Error("SQS batch partial failure: " + JSON.stringify(res.Failed));\n' +
'    }\n' +
'  }\n' +
'}') +

    annot([
      ['i += 10', '10 entries per batch, and the batch must stay under 256 KB in total.'],
      ['Id', 'Unique within the batch only. It correlates entries to results, nothing more.'],
      ['res.Failed', 'The whole point of this function. Read the warning below.']
    ]) +

    note('danger', 'SendMessageBatch does not throw on partial failure',
      '<p>It returns HTTP 200 with a <code>Failed</code> array. Ignore it and messages vanish silently, surfacing days later as "some uploads never get thumbnails". This is the most common SQS bug in Node codebases.</p>') +

    '<h2>Standard versus FIFO</h2>' +

    DIA.standardVsFifo() +

    table(['', 'Standard', 'FIFO'], [
      ['Ordering', 'Best effort, no promise.', 'Strict, per <code>MessageGroupId</code>.'],
      ['Duplicates', 'At-least-once. Duplicates happen.', 'Exactly-once within a 5 minute dedup window.'],
      ['Throughput', 'Effectively unlimited.', '300 msg/s, 3 000 batched. High throughput mode: 70 000+.'],
      ['Name', 'anything', 'must end in <code>.fifo</code>'],
      ['Required fields', 'none', '<code>MessageGroupId</code>, plus <code>MessageDeduplicationId</code> unless content-based dedup is on.'],
      ['Price', '$0.40 / million', '$0.50 / million']
    ]) +

    code('ts', 'server/src/lib/queue.ts (fifo variant)',
'await sqsClient.send(\n' +
'  new SendMessageCommand({\n' +
'    QueueUrl: env.derivativesFifoUrl,\n' +
'    MessageBody: JSON.stringify(job),\n' +
'    MessageGroupId: job.key,\n' +
'    MessageDeduplicationId: `${job.key}:${job.schemaVersion}`,\n' +
'  })\n' +
');') +

    annot([
      ['MessageGroupId', 'The ordering unit. Messages in the same group are strictly ordered; different groups run in parallel.'],
      ['why job.key', 'Highest cardinality that still preserves the order you need. One object\'s events stay ordered, different objects do not block each other.'],
      ['MessageDeduplicationId', 'Sending the same id twice inside 5 minutes is a no-op. Omit it only if content-based dedup is enabled on the queue.']
    ]) +

    widget('Ordering and duplicates, side by side', 'live', '<div data-widget="fifo-order"></div>',
      'Untick FIFO a few times. The reordering and the duplicate are randomised, exactly how it feels in production.') +

    note('danger', 'The FIFO trap that costs a weekend',
      '<p><strong>A stuck message blocks its whole group.</strong> Set <code>MessageGroupId</code> to a constant like <code>"uploads"</code> and you have built a single-threaded system with head-of-line blocking waiting to happen.</p>') +

    '<h2>Body versus attributes</h2>' +

    cards([
      { title: 'Body', body: 'The payload. JSON, with a <code>schemaVersion</code>. Reference S3 keys, never embed bytes.' },
      { title: 'Attributes', body: 'Routing and observability: content type, tenant id, trace id. Readable without deserialising. Max 10.' },
      { title: 'Neither', body: 'Secrets or PII. A DLQ holds messages for 14 days and CloudWatch logs them. Reference, do not carry.' }
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'A consumer processes a message in 2 seconds, then calls DeleteMessage with the MessageId. What happens?',
        opts: [
          'The message is deleted',
          'The call fails, and after the visibility timeout the message is redelivered',
          'The message goes straight to the DLQ',
          'Nothing, MessageId and ReceiptHandle are interchangeable'
        ],
        answer: 1,
        exp: 'DeleteMessage takes a ReceiptHandle, issued per receive. Passing a MessageId means the delete never lands and the message reappears when the lease expires.'
      },
      {
        q: 'Why is ReceiveMessageWaitTimeSeconds = 20 both cheaper and faster than 0?',
        opts: [
          'Long polling batches more messages per call',
          'Long polling queries all servers and returns as soon as any message arrives, instead of returning empty immediately',
          'It disables the approximate counters',
          'It increases the visibility timeout automatically'
        ],
        answer: 1,
        exp: 'Short polling samples a subset of servers and returns immediately, often empty, so you pay per empty request and wait for the next poll. Long polling holds the connection and returns the instant something lands.'
      },
      {
        q: 'You set MessageGroupId to the tenant id on a FIFO queue. One tenant uploads a file that makes the handler throw forever. What is the blast radius?',
        opts: [
          'Only that message',
          'That tenant\'s entire stream stalls until the message drains or hits the DLQ',
          'The whole queue stalls',
          'Nothing, FIFO skips failing messages'
        ],
        answer: 1,
        exp: 'FIFO will not deliver the next message in a group until the current one is deleted or exhausts maxReceiveCount. Group per object key instead, and keep maxReceiveCount low.'
      }
    ]);
  }
});
