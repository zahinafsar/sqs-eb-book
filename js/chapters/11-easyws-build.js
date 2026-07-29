BOOK.chapter({
  id: 'build',
  num: 11,
  part: 'IV · Building it',
  title: 'Building the EasyWS pipeline',
  blurb: 'The complete implementation: bucket with EventBridge enabled, custom bus, five rules, four queues with DLQs, four workers, IAM, and the client changes to show processing state.',
  html: function () {
    return '' +

    '<h2>What we are building</h2>' +

    DIA.easywsPipeline() +

    steps([
      { t: 'S3 publishes', d: '<code>eventBridgeEnabled</code> on the bucket, so <code>Object Created</code> lands on the default bus with no code and no dual-write gap.' },
      { t: 'A forwarder rule enriches', d: 'A small normaliser looks up the content type and republishes a clean <code>upload.completed</code> onto <code>easyws-bus</code>.' },
      { t: 'Four rules fan out', d: 'Derivatives (images only), scan (everything), CDN invalidation, webhooks.' },
      { t: 'Four queues buffer', d: 'Each with a visibility timeout sized for its handler, sharing one DLQ so there is one place to look.' },
      { t: 'Workers publish results', d: '<code>derivative.created</code> goes back onto the bus, which is how the webhook consumer learns the asset is ready.' }
    ]) +

    code('bash', 'cdk/ layout',
'cdk/\n' +
'  lib/\n' +
'    index.ts\n' +
'    api/index.ts\n' +
'    storage/index.ts\n' +
'    queue/index.ts\n' +
'    events/index.ts\n' +
'    lambda/\n' +
'      index.ts\n' +
'      storage.ts\n' +
'      normalize.ts\n' +
'      derivative.ts\n' +
'      scan.ts\n' +
'      invalidate.ts\n' +
'      webhook.ts\n' +
'      shared/\n' +
'        errors.ts\n' +
'        idempotency.ts\n' +
'        events.ts') +

    annot([
      ['index.ts, api/, lambda/storage.ts', 'Already in the repository.'],
      ['storage/, queue/, events/', 'New stacks, built in this chapter.'],
      ['lambda/shared/', 'The error classifier from chapter 5 and the claim table from chapter 4.']
    ]) +

    '<h2>Stack 1: storage</h2>' +

    code('ts', 'cdk/lib/storage/index.ts',
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { Construct } from "constructs";\n' +
'import * as s3 from "aws-cdk-lib/aws-s3";\n' +
'import * as cloudfront from "aws-cdk-lib/aws-cloudfront";\n' +
'import * as origins from "aws-cdk-lib/aws-cloudfront-origins";\n' +
'\n' +
'export class StorageStack extends cdk.Stack {\n' +
'  readonly media: s3.Bucket;\n' +
'  readonly distribution: cloudfront.Distribution;\n' +
'\n' +
'  constructor(scope: Construct, id: string, props?: cdk.StackProps) {\n' +
'    super(scope, id, props);\n' +
'\n' +
'    this.media = new s3.Bucket(this, "Media", {\n' +
'      bucketName: "easyws-media",\n' +
'      eventBridgeEnabled: true,\n' +
'      encryption: s3.BucketEncryption.S3_MANAGED,\n' +
'      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,\n' +
'      enforceSSL: true,\n' +
'      lifecycleRules: [\n' +
'        { prefix: "quarantine/", expiration: cdk.Duration.days(30) },\n' +
'        { abortIncompleteMultipartUploadAfter: cdk.Duration.days(1) },\n' +
'      ],\n' +
'    });\n' +
'\n' +
'    this.distribution = new cloudfront.Distribution(this, "Cdn", {\n' +
'      defaultBehavior: {\n' +
'        origin: origins.S3BucketOrigin.withOriginAccessControl(this.media),\n' +
'        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,\n' +
'        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,\n' +
'      },\n' +
'    });\n' +
'\n' +
'    new cdk.CfnOutput(this, "CloudfrontUrl", {\n' +
'      value: "https://" + this.distribution.distributionDomainName,\n' +
'    });\n' +
'  }\n' +
'}') +

    annot([
      ['eventBridgeEnabled', 'One boolean turns S3 into an event producer. This is the whole trick of the chapter.'],
      ['lifecycleRules', 'Quarantined files expire after 30 days. Abandoned multipart uploads clean themselves up after 1.'],
      ['withOriginAccessControl', 'CloudFront reaches S3 without the bucket ever being public.']
    ]) +

    note('ok', 'Why S3 publishes instead of your API',
      '<p>No <code>PutEvents</code> in the upload route, so no dual-write gap. And the event fires for uploads that never touched your API: console uploads, CLI syncs, replication. With an API-published event those are invisible.</p>') +

    '<h2>Stack 2: queues</h2>' +

    code('ts', 'cdk/lib/queue/index.ts',
'export class QueueStack extends cdk.Stack {\n' +
'  readonly dlq: sqs.Queue;\n' +
'  readonly derivatives: sqs.Queue;\n' +
'  readonly scan: sqs.Queue;\n' +
'  readonly cdn: sqs.Queue;\n' +
'  readonly webhook: sqs.Queue;\n' +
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
'    const base = {\n' +
'      receiveMessageWaitTime: cdk.Duration.seconds(20),\n' +
'      retentionPeriod: cdk.Duration.days(4),\n' +
'      enforceSSL: true,\n' +
'    };\n' +
'\n' +
'    this.derivatives = new sqs.Queue(this, "Derivatives", {\n' +
'      ...base,\n' +
'      queueName: "easyws-derivatives",\n' +
'      visibilityTimeout: cdk.Duration.minutes(6),\n' +
'      deadLetterQueue: { queue: this.dlq, maxReceiveCount: 3 },\n' +
'    });\n' +
'\n' +
'    this.scan = new sqs.Queue(this, "Scan", {\n' +
'      ...base,\n' +
'      queueName: "easyws-scan",\n' +
'      visibilityTimeout: cdk.Duration.minutes(12),\n' +
'      deadLetterQueue: { queue: this.dlq, maxReceiveCount: 5 },\n' +
'    });\n' +
'\n' +
'    this.webhook = new sqs.Queue(this, "Webhook", {\n' +
'      ...base,\n' +
'      queueName: "easyws-webhook",\n' +
'      visibilityTimeout: cdk.Duration.minutes(2),\n' +
'      deadLetterQueue: { queue: this.dlq, maxReceiveCount: 5 },\n' +
'    });\n' +
'  }\n' +
'}') +

    annot([
      ['derivatives, 6 min', 'Handler p99 about 6s, function timeout 60s, lease 6× that. Chapter 3.'],
      ['scan, 12 min + count 5', 'A third party with a slow tail deserves more patience.'],
      ['webhook, 2 min', 'Fast calls. A short lease means a crashed consumer releases work quickly.'],
      ['one shared DLQ', 'One place to look during an incident, one alarm to wire.']
    ]) +

    '<p>The CDN queue is FIFO, so it needs its own FIFO dead-letter queue.</p>' +

    code('ts', 'cdk/lib/queue/index.ts',
'const cdnDlq = new sqs.Queue(this, "CdnDlq", {\n' +
'  queueName: "easyws-cdn-dlq.fifo",\n' +
'  fifo: true,\n' +
'  retentionPeriod: cdk.Duration.days(14),\n' +
'  enforceSSL: true,\n' +
'});\n' +
'\n' +
'this.cdn = new sqs.Queue(this, "Cdn", {\n' +
'  queueName: "easyws-cdn.fifo",\n' +
'  fifo: true,\n' +
'  contentBasedDeduplication: false,\n' +
'  visibilityTimeout: cdk.Duration.minutes(3),\n' +
'  receiveMessageWaitTime: cdk.Duration.seconds(20),\n' +
'  enforceSSL: true,\n' +
'  deadLetterQueue: { queue: cdnDlq, maxReceiveCount: 3 },\n' +
'});') +

    annot([
      ['why FIFO here', 'Invalidation order per distribution matters, and dedup collapses repeated invalidations of the same path.'],
      ['contentBasedDeduplication: false', 'The producer sets an explicit dedup id. Chapter 4 explains why content-based is a trap.'],
      ['name ends .fifo', 'Required by SQS for both the queue and its DLQ.']
    ]) +

    note('danger', 'A FIFO queue cannot dead-letter to a standard queue',
      '<p>CloudFormation rejects the pairing with an unhelpful message. Plan for one extra DLQ per FIFO queue.</p>') +

    '<h2>Stack 3: bus, archive and rules</h2>' +

    code('ts', 'cdk/lib/events/index.ts',
'this.bus = new events.EventBus(this, "Bus", { eventBusName: "easyws-bus" });\n' +
'\n' +
'this.bus.archive("Archive", {\n' +
'  archiveName: "easyws-all-events",\n' +
'  eventPattern: { source: ["easyws.api", "easyws.workers"] },\n' +
'  retention: cdk.Duration.days(30),\n' +
'});\n' +
'\n' +
'const withDlq = (queue: sqs.IQueue, extra: any = {}) =>\n' +
'  new targets.SqsQueue(queue, {\n' +
'    deadLetterQueue: props.queues.dlq,\n' +
'    retryAttempts: 4,\n' +
'    maxEventAge: cdk.Duration.hours(2),\n' +
'    ...extra,\n' +
'  });') +

    annot([
      ['archive first', 'Create it before the rules. It cannot capture events published before it existed.'],
      ['withDlq', 'A tiny helper so no rule can accidentally ship without a delivery DLQ.']
    ]) +

    '<p>Rule 1 lives on the <strong>default</strong> bus, because that is where S3 publishes.</p>' +

    code('ts', 'cdk/lib/events/index.ts',
'new events.Rule(this, "S3ObjectCreated", {\n' +
'  ruleName: "easyws-s3-object-created",\n' +
'  eventPattern: {\n' +
'    source: ["aws.s3"],\n' +
'    detailType: ["Object Created"],\n' +
'    detail: { bucket: { name: [props.bucketName] } },\n' +
'  },\n' +
'  targets: [\n' +
'    new targets.LambdaFunction(props.normalizeFn, {\n' +
'      deadLetterQueue: props.queues.dlq,\n' +
'      retryAttempts: 3,\n' +
'    }),\n' +
'  ],\n' +
'});') +

    annot([
      ['no eventBus property', 'Deliberate. Omitting it attaches the rule to the default bus, which is exactly what we want here and exactly what breaks every other rule.']
    ]) +

    '<p>Rules 2 to 5 live on <code>easyws-bus</code>.</p>' +

    code('ts', 'cdk/lib/events/index.ts',
'new events.Rule(this, "ImageUploads", {\n' +
'  ruleName: "easyws-image-uploads",\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: {\n' +
'    source: ["easyws.api"],\n' +
'    detailType: ["upload.completed"],\n' +
'    detail: {\n' +
'      contentType: [{ prefix: "image/" }],\n' +
'      size: [{ numeric: ["<=", MAX_INLINE_IMAGE_BYTES] }],\n' +
'    },\n' +
'  },\n' +
'  targets: [withDlq(props.queues.derivatives)],\n' +
'});\n' +
'\n' +
'new events.Rule(this, "ScanAll", {\n' +
'  ruleName: "easyws-scan-all",\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: { source: ["easyws.api"], detailType: ["upload.completed"] },\n' +
'  targets: [withDlq(props.queues.scan)],\n' +
'});\n' +
'\n' +
'new events.Rule(this, "NotifyTenants", {\n' +
'  ruleName: "easyws-notify-tenants",\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: {\n' +
'    source: ["easyws.workers"],\n' +
'    detailType: ["derivative.created", "scan.failed"],\n' +
'  },\n' +
'  targets: [withDlq(props.queues.webhook)],\n' +
'});') +

    annot([
      ['ImageUploads', 'Two ANDed conditions: an image, small enough to resize inside a Lambda.'],
      ['ScanAll', 'No detail conditions. Everything gets scanned, including the things the resizer skips.'],
      ['NotifyTenants', 'Sources on <code>easyws.workers</code>, not <code>easyws.api</code>. Tenants hear about finished assets, not raw uploads.']
    ]) +

    code('ts', 'cdk/lib/events/index.ts',
'new events.Rule(this, "CdnInvalidation", {\n' +
'  ruleName: "easyws-cdn-invalidation",\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: {\n' +
'    source: ["easyws.api", "easyws.workers"],\n' +
'    detailType: ["object.deleted", "object.replaced", "derivative.created"],\n' +
'  },\n' +
'  targets: [\n' +
'    withDlq(props.queues.cdn, {\n' +
'      message: events.RuleTargetInput.fromObject({\n' +
'        projectId: events.EventField.fromPath("$.detail.projectId"),\n' +
'        key: events.EventField.fromPath("$.detail.key"),\n' +
'        eventId: events.EventField.fromPath("$.id"),\n' +
'      }),\n' +
'      messageGroupId: events.EventField.fromPath("$.detail.projectId"),\n' +
'    }),\n' +
'  ],\n' +
'});') +

    annot([
      ['message', 'The worker gets three fields instead of the whole envelope.'],
      ['messageGroupId', 'Required for a FIFO target. Grouping by project serialises invalidations per project, which is what CloudFront wants.'],
      ['if you forget it', 'Delivery fails at runtime, not at deploy time. You find out from <code>FailedInvocations</code>.']
    ]) +

    '<h2>The normaliser</h2>' +

    '<p>S3 events carry no content type. This function adds it and republishes as a domain event.</p>' +

    code('ts', 'cdk/lib/lambda/normalize.ts',
'import { S3Client, HeadObjectCommand } from "@aws-sdk/client-s3";\n' +
'import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";\n' +
'\n' +
'const s3 = new S3Client({});\n' +
'const eb = new EventBridgeClient({});\n' +
'const BUS = process.env.EVENT_BUS_NAME!;\n' +
'const CDN = process.env.CLOUDFRONT_URL!;\n' +
'const DERIVED_PREFIXES = ["thumbs/", "quarantine/"];\n' +
'\n' +
'type S3ObjectCreated = {\n' +
'  detail: {\n' +
'    bucket: { name: string };\n' +
'    object: { key: string; size: number; etag: string };\n' +
'    reason: string;\n' +
'  };\n' +
'};\n' +
'\n' +
'export const handler = async (event: S3ObjectCreated) => {\n' +
'  const bucket = event.detail.bucket.name;\n' +
'  const key = decodeURIComponent(event.detail.object.key.replace(/\\+/g, " "));\n' +
'\n' +
'  if (DERIVED_PREFIXES.some((p) => key.startsWith(p))) {\n' +
'    console.log(JSON.stringify({ msg: "skipping derived object", key }));\n' +
'    return;\n' +
'  }\n' +
'\n' +
'  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));\n' +
'\n' +
'  const res = await eb.send(\n' +
'    new PutEventsCommand({\n' +
'      Entries: [\n' +
'        {\n' +
'          EventBusName: BUS,\n' +
'          Source: "easyws.api",\n' +
'          DetailType: "upload.completed",\n' +
'          Resources: ["arn:aws:s3:::" + bucket],\n' +
'          Detail: JSON.stringify({\n' +
'            schemaVersion: 1,\n' +
'            projectId: bucket,\n' +
'            key,\n' +
'            contentType: head.ContentType ?? "application/octet-stream",\n' +
'            size: event.detail.object.size,\n' +
'            etag: event.detail.object.etag,\n' +
'            reason: event.detail.reason,\n' +
'            cdnUrl: CDN + "/" + key,\n' +
'          }),\n' +
'        },\n' +
'      ],\n' +
'    })\n' +
'  );\n' +
'\n' +
'  if (res.FailedEntryCount) {\n' +
'    throw new Error("PutEvents failed: " + JSON.stringify(res.Entries));\n' +
'  }\n' +
'};') +

    annot([
      ['decodeURIComponent', 'S3 URL-encodes keys and turns spaces into <code>+</code>. Chapter 8.'],
      ['DERIVED_PREFIXES guard', 'The loop breaker. Read the warning below before deploying this.'],
      ['HeadObject', 'The one extra call that buys every downstream rule a content type to filter on.'],
      ['throw on FailedEntryCount', 'Here throwing is correct: the rule retries the whole invocation, and the guard above makes that safe.']
    ]) +

    note('danger', 'The infinite loop you will create at least once',
      '<p>The derivative worker writes thumbnails into the same bucket. S3 emits <code>Object Created</code> for those too. Without the prefix guard, every upload generates thumbnails that generate thumbnails until your bill notices. A separate derivatives bucket makes the loop structurally impossible.</p>') +

    '<h2>The derivative worker</h2>' +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {\n' +
'  const batchItemFailures: { itemIdentifier: string }[] = [];\n' +
'\n' +
'  const settled = await Promise.allSettled(event.Records.map(processRecord));\n' +
'\n' +
'  settled.forEach((result, i) => {\n' +
'    if (result.status !== "rejected") return;\n' +
'\n' +
'    const record = event.Records[i];\n' +
'    const err = classify(result.reason);\n' +
'\n' +
'    console.error(\n' +
'      JSON.stringify({\n' +
'        msg: "derivative failed",\n' +
'        messageId: record.messageId,\n' +
'        attempts: record.attributes.ApproximateReceiveCount,\n' +
'        permanent: err instanceof PermanentError,\n' +
'        error: err.message,\n' +
'      })\n' +
'    );\n' +
'\n' +
'    batchItemFailures.push({ itemIdentifier: record.messageId });\n' +
'  });\n' +
'\n' +
'  return { batchItemFailures };\n' +
'};') +

    annot([
      ['permanent flag', 'Logged, but the message still goes to the DLQ. For image work the evidence is worth more than the saved retries.'],
      ['classify', 'From <code>shared/errors.ts</code>, chapter 5.']
    ]) +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'const SIZES = [256, 512, 1024];\n' +
'\n' +
'async function processRecord(record: SQSRecord) {\n' +
'  const envelope = JSON.parse(record.body);\n' +
'  const detail: UploadCompleted = envelope.detail ?? envelope;\n' +
'\n' +
'  const original = await s3.send(\n' +
'    new GetObjectCommand({ Bucket: detail.projectId, Key: detail.key })\n' +
'  );\n' +
'\n' +
'  const currentEtag = original.ETag?.replaceAll(\'"\', "");\n' +
'  if (detail.etag && currentEtag && currentEtag !== detail.etag) {\n' +
'    console.log(JSON.stringify({ msg: "stale event, skipping", key: detail.key }));\n' +
'    return;\n' +
'  }\n' +
'\n' +
'  const buffer = Buffer.from(await original.Body!.transformToByteArray());\n' +
'\n' +
'  for (const width of SIZES) {\n' +
'    const out = await sharp(buffer)\n' +
'      .rotate()\n' +
'      .resize({ width, withoutEnlargement: true })\n' +
'      .webp({ quality: 82 })\n' +
'      .toBuffer();\n' +
'\n' +
'    await s3.send(\n' +
'      new PutObjectCommand({\n' +
'        Bucket: detail.projectId,\n' +
'        Key: "thumbs/" + detail.key + "/" + width + ".webp",\n' +
'        Body: out,\n' +
'        ContentType: "image/webp",\n' +
'        CacheControl: "public, max-age=31536000, immutable",\n' +
'      })\n' +
'    );\n' +
'  }\n' +
'}') +

    annot([
      ['envelope.detail ?? envelope', 'Handles both raw EventBridge envelopes and input-transformed payloads.'],
      ['ETag check', 'Idempotency technique one: if the object changed since the event, this work is stale. Skip it rather than overwrite a newer derivative.'],
      ['.rotate()', 'Applies the EXIF orientation. Without it, phone photos come out sideways.'],
      ['deterministic key', 'Idempotency technique two: running twice writes the same bytes to the same place.'],
      ['immutable Cache-Control', 'The key contains the source key, so the content never changes. Cache it for a year.']
    ]) +

    '<p>Then announce the result, so the webhook consumer can react.</p>' +

    code('ts', 'cdk/lib/lambda/derivative.ts',
'await eb.send(\n' +
'  new PutEventsCommand({\n' +
'    Entries: [\n' +
'      {\n' +
'        EventBusName: process.env.EVENT_BUS_NAME,\n' +
'        Source: "easyws.workers",\n' +
'        DetailType: "derivative.created",\n' +
'        Detail: JSON.stringify({\n' +
'          schemaVersion: 1,\n' +
'          projectId: detail.projectId,\n' +
'          key: detail.key,\n' +
'          sizes: SIZES,\n' +
'        }),\n' +
'      },\n' +
'    ],\n' +
'  })\n' +
');') +

    note('ok', 'Two idempotency techniques, no database',
      '<p>The deterministic key makes a repeat run a harmless overwrite. The ETag check discards work whose input was superseded. Chapter 4, applied.</p>') +

    '<h2>The CDN invalidation worker</h2>' +

    '<p>This one exists specifically to <em>batch</em>. CloudFront gives 1 000 free paths per month and charges after that.</p>' +

    code('ts', 'cdk/lib/lambda/invalidate.ts',
'const cf = new CloudFrontClient({});\n' +
'const DISTRIBUTION_ID = process.env.DISTRIBUTION_ID!;\n' +
'\n' +
'export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {\n' +
'  const paths = new Set<string>();\n' +
'\n' +
'  for (const record of event.Records) {\n' +
'    const { key } = JSON.parse(record.body);\n' +
'    paths.add("/" + key);\n' +
'    paths.add("/thumbs/" + key + "/*");\n' +
'  }\n' +
'\n' +
'  try {\n' +
'    await cf.send(\n' +
'      new CreateInvalidationCommand({\n' +
'        DistributionId: DISTRIBUTION_ID,\n' +
'        InvalidationBatch: {\n' +
'          CallerReference: event.Records[0].messageId,\n' +
'          Paths: { Quantity: paths.size, Items: [...paths] },\n' +
'        },\n' +
'      })\n' +
'    );\n' +
'  } catch (err) {\n' +
'    console.error(JSON.stringify({ msg: "invalidation failed", error: String(err) }));\n' +
'    return { batchItemFailures: event.Records.map((r) => ({ itemIdentifier: r.messageId })) };\n' +
'  }\n' +
'\n' +
'  return { batchItemFailures: [] };\n' +
'};') +

    annot([
      ['Set', 'Collapses duplicate paths inside the batch. 100 messages often become 12 paths.'],
      ['CallerReference', 'CloudFront deduplicates retries of the same batch by this value.'],
      ['all-or-nothing catch', 'One invalidation covers the whole batch, so if it fails, every record must come back.']
    ]) +

    code('ts', 'cdk/lib/lambda/index.ts',
'this.invalidate.addEventSource(\n' +
'  new SqsEventSource(props.queues.cdn, {\n' +
'    batchSize: 100,\n' +
'    maxBatchingWindow: cdk.Duration.minutes(1),\n' +
'    reportBatchItemFailures: true,\n' +
'    maxConcurrency: 2,\n' +
'  })\n' +
');') +

    annot([
      ['batchSize: 100', 'Above 10, so <code>maxBatchingWindow</code> becomes mandatory.'],
      ['1 minute window', 'A minute of latency in exchange for roughly a hundredth of the invalidation cost.'],
      ['maxConcurrency: 2', 'CloudFront limits concurrent invalidations. Deliberately slow is correct here.']
    ]) +

    '<h2>IAM, minimally</h2>' +

    code('ts', 'cdk/lib/lambda/index.ts',
'props.bus.grantPutEventsTo(this.normalize);\n' +
'props.bus.grantPutEventsTo(this.derivative);\n' +
'props.media.grantRead(this.normalize);\n' +
'\n' +
'props.queues.derivatives.grantConsumeMessages(this.derivative);\n' +
'props.media.grantReadWrite(this.derivative);\n' +
'\n' +
'this.invalidate.addToRolePolicy(\n' +
'  new iam.PolicyStatement({\n' +
'    actions: ["cloudfront:CreateInvalidation"],\n' +
'    resources: [\n' +
'      "arn:aws:cloudfront::" + cdk.Stack.of(this).account + ":distribution/" + props.distributionId,\n' +
'    ],\n' +
'  })\n' +
');') +

    annot([
      ['grantConsumeMessages', 'Receive, delete and change visibility. The ESM assumes the function role, so this grant is what makes polling work.'],
      ['CreateInvalidation', 'No grant helper exists, so write the statement. Scope it to the one distribution.'],
      ['queue policies', '<code>targets.SqsQueue</code> adds the resource policy letting EventBridge write to each queue. Verify with <code>cdk synth</code>.']
    ]) +

    '<h2>Wiring the app together</h2>' +

    code('ts', 'cdk/lib/index.ts',
'#!/usr/bin/env node\n' +
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { StorageStack } from "./storage";\n' +
'import { QueueStack } from "./queue";\n' +
'import { LambdaStack } from "./lambda";\n' +
'import { EventsStack } from "./events";\n' +
'import { ApiStack } from "./api";\n' +
'\n' +
'const app = new cdk.App();\n' +
'const env = {\n' +
'  region: process.env.CDK_DEFAULT_REGION,\n' +
'  account: process.env.CDK_DEFAULT_ACCOUNT,\n' +
'};\n' +
'\n' +
'const storage = new StorageStack(app, "StorageStack", { env });\n' +
'const queues = new QueueStack(app, "QueueStack", { env });\n' +
'\n' +
'const lambdas = new LambdaStack(app, "LambdaStack", {\n' +
'  env,\n' +
'  media: storage.media,\n' +
'  distribution: storage.distribution,\n' +
'  queues,\n' +
'});\n' +
'\n' +
'new EventsStack(app, "EventsStack", {\n' +
'  env,\n' +
'  queues,\n' +
'  normalizeFn: lambdas.normalize,\n' +
'  bucketName: storage.media.bucketName,\n' +
'});\n' +
'\n' +
'new ApiStack(app, "ApiStack", { env, handler: lambdas.get });') +

    note('warn', 'A circular dependency you will hit',
      '<p><code>LambdaStack</code> needs the bus ARN to grant <code>PutEvents</code>; <code>EventsStack</code> needs the normaliser to target it. Two stacks referencing each other will not deploy. Simplest fix in a small app: put the bus and the functions in the same stack.</p>') +

    '<h2>Client: showing processing state</h2>' +

    '<p>The upload response now means "stored", not "ready".</p>' +

    code('ts', 'client/src/lib/hooks.ts',
'export type AssetStatus = "processing" | "ready" | "quarantined" | "failed";\n' +
'\n' +
'export function useAssetStatus(projectId: string, key: string) {\n' +
'  return useQuery({\n' +
'    queryKey: ["asset", projectId, key],\n' +
'    queryFn: () =>\n' +
'      api.s3.projects[":name"].assets[":key"]\n' +
'        .$get({ param: { name: projectId, key } })\n' +
'        .then((r) => r.json()),\n' +
'    refetchInterval: (query) => {\n' +
'      const status = query.state.data?.status as AssetStatus | undefined;\n' +
'      if (status === "processing") return 2000;\n' +
'      return false;\n' +
'    },\n' +
'    staleTime: 0,\n' +
'  });\n' +
'}') +

    annot([
      ['refetchInterval as a function', 'Poll every 2 seconds while processing, then stop. Returning <code>false</code> ends the polling.'],
      ['staleTime: 0', 'Never serve a cached status. It is the one thing that must be fresh.']
    ]) +

    cards([
      { title: 'Polling', body: 'Two lines of TanStack Query, which the client already uses. Good enough to a few thousand concurrent uploads.' },
      { title: 'Optimistic UI', body: 'Show the original immediately with an "optimising" badge, swap when the derivative appears. Usually the best experience, and no polling.' },
      { title: 'WebSocket push', body: 'API Gateway WebSocket plus a rule targeting a push Lambda. Right at scale, and a whole extra subsystem to own.' }
    ]) +

    '<h2>Deploy order</h2>' +

    code('bash', 'first deploy',
'cd cdk\n' +
'npm install\n' +
'npx cdk bootstrap\n' +
'npx cdk synth\n' +
'\n' +
'npx cdk deploy StorageStack QueueStack\n' +
'npx cdk deploy LambdaStack\n' +
'npx cdk deploy EventsStack ApiStack\n' +
'\n' +
'aws s3 cp ./sample.png s3://easyws-media/test-$(date +%s).png\n' +
'aws logs tail /aws/lambda/LambdaStack-normalize --follow') +

    annot([
      ['bootstrap', 'Once per account and region, ever.'],
      ['synth', 'Read the generated <code>EventPattern</code> blocks. A wrong pattern fails silently forever, so thirty seconds here saves an afternoon.'],
      ['deploy order', 'Storage and queues first: everything else references them.'],
      ['s3 cp then logs tail', 'Prove the wiring end to end before touching the UI.']
    ]);
  }
});
