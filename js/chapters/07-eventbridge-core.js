BOOK.chapter({
  id: 'eb-core',
  num: 7,
  part: 'III · EventBridge in depth',
  title: 'EventBridge from the ground up',
  blurb: 'Buses, the event envelope, rules, and the shift from "call the next service" to "announce what happened".',
  html: function () {
    return '' +

    '<h2>A router, not a queue</h2>' +

    '<p>SQS holds messages until someone takes them. EventBridge holds nothing: an event arrives, every matching rule fires, the event is gone.</p>' +

    DIA.ebAnatomy() +

    '<h2>The three bus types</h2>' +

    cards([
      { tag: 'default', tagClass: 'eb', title: 'The default bus', body: 'One per account per region. Every AWS service event lands here. Do not publish your own events to it.' },
      { tag: 'custom', tagClass: 'eb', title: 'Custom buses', body: 'Yours, for example <code>easyws-bus</code>. Own permissions, own rules, own quotas, own archive. Create one on day one; it costs nothing.' },
      { tag: 'partner', tagClass: 'eb', title: 'Partner buses', body: 'Stripe, Auth0, Datadog, Shopify publish straight into your account. No webhook endpoint, no signature verification, no retry logic to own.' }
    ]) +

    '<h2>The event envelope</h2>' +

    '<p>Nine top-level fields on every event. You control four of them.</p>' +

    code('json', 'an EasyWS event',
'{\n' +
'  "version": "0",\n' +
'  "id": "7bf7a1f6-2c62-4e8d-9d3f-1b2c3d4e5f60",\n' +
'  "detail-type": "upload.completed",\n' +
'  "source": "easyws.api",\n' +
'  "account": "123456789012",\n' +
'  "time": "2026-07-27T09:15:02Z",\n' +
'  "region": "ap-southeast-1",\n' +
'  "resources": ["arn:aws:s3:::easyws-media"],\n' +
'  "detail": {\n' +
'    "schemaVersion": 1,\n' +
'    "projectId": "easyws-media",\n' +
'    "key": "5f2c9a1b3d4e5f60718293a4b5c6d7e8",\n' +
'    "contentType": "image/png",\n' +
'    "size": 482112,\n' +
'    "etag": "9b2cf5f1a2b3c4d5e6f708192a3b4c5d",\n' +
'    "uploadedBy": "user_912",\n' +
'    "cdnUrl": "https://cdn.easyws.dev/5f2c9a1b3d4e5f60718293a4b5c6d7e8"\n' +
'  }\n' +
'}') +

    annot([
      ['id', 'EventBridge generates it. Useful as a last-resort idempotency key, but see chapter 4.'],
      ['detail-type + source', 'Yours. Almost every rule you write matches on these two.'],
      ['time', 'Publish time. Replay filters on this field.'],
      ['detail', 'Your payload. Everything under here is matchable by rules.'],
      ['no bytes', '256 KB limit per event, same discipline as SQS: send keys, not files.']
    ]) +

    widget('Event envelope explorer', 'try it', '<div data-widget="envelope"></div>',
      'Click any key to see what it is for and how rules use it.') +

    table(['Field', 'Convention', 'Example', 'Avoid'], [
      ['<code>source</code>', 'reverse-DNS-ish', '<code>easyws.api</code>', 'Anything starting <code>aws.</code>, which is reserved'],
      ['<code>detail-type</code>', 'noun.past-tense-verb', '<code>upload.completed</code>', '<code>ProcessUpload</code>, a command not an event'],
      ['<code>detail</code>', 'flat-ish, versioned, ids not blobs', '<code>{ schemaVersion, key, size }</code>', 'Base64 file contents'],
      ['<code>resources</code>', 'ARNs the event is about', '<code>arn:aws:s3:::easyws-media</code>', 'Leaving it empty when an obvious ARN exists']
    ]) +

    note('danger', 'Events are facts, commands are instructions',
      '<p><code>upload.completed</code> is true whether or not anyone listens. <code>generateThumbnail</code> presumes one handler and one outcome. Buses carry facts, queues carry commands.</p>') +

    '<h2>Publishing: the types first</h2>' +

    code('ts', 'server/src/lib/events.ts',
'export type UploadCompleted = {\n' +
'  schemaVersion: 1;\n' +
'  projectId: string;\n' +
'  key: string;\n' +
'  contentType: string;\n' +
'  size: number;\n' +
'  etag?: string;\n' +
'  cdnUrl: string;\n' +
'};\n' +
'\n' +
'export type ObjectDeleted = { schemaVersion: 1; projectId: string; key: string };\n' +
'export type ProjectCreated = { schemaVersion: 1; projectId: string };\n' +
'\n' +
'export type EasyWsEvent =\n' +
'  | { type: "upload.completed"; detail: UploadCompleted }\n' +
'  | { type: "object.deleted"; detail: ObjectDeleted }\n' +
'  | { type: "project.created"; detail: ProjectCreated };') +

    annot([
      ['discriminated union', 'TypeScript now refuses to pair <code>upload.completed</code> with the wrong detail shape.'],
      ['schemaVersion: 1', 'A literal type, not <code>number</code>. Bumping to 2 forces you to handle both.']
    ]) +

    '<h2>Publishing: the call</h2>' +

    code('ts', 'server/src/lib/events.ts',
'import { PutEventsCommand } from "@aws-sdk/client-eventbridge";\n' +
'import { eventsClient } from "./aws";\n' +
'import { env } from "./env";\n' +
'\n' +
'export async function publish(events: EasyWsEvent[]) {\n' +
'  const res = await eventsClient.send(\n' +
'    new PutEventsCommand({\n' +
'      Entries: events.map((e) => ({\n' +
'        EventBusName: env.eventBusName,\n' +
'        Source: "easyws.api",\n' +
'        DetailType: e.type,\n' +
'        Detail: JSON.stringify(e.detail),\n' +
'        Resources: ["arn:aws:s3:::" + e.detail.projectId],\n' +
'      })),\n' +
'    })\n' +
'  );\n' +
'\n' +
'  if (res.FailedEntryCount && res.FailedEntryCount > 0) {\n' +
'    const failed = (res.Entries ?? []).filter((entry) => entry.ErrorCode);\n' +
'    throw new Error("PutEvents partial failure: " + JSON.stringify(failed));\n' +
'  }\n' +
'}') +

    annot([
      ['Entries', 'Up to 10 per call, 256 KB total. Same shape as <code>SendMessageBatch</code>.'],
      ['Detail', 'Must be a JSON <em>string</em>. Passing an object is a common first-day error.'],
      ['FailedEntryCount', 'The whole reason this function exists. Read the warning below.']
    ]) +

    note('danger', 'PutEvents fails partially and silently',
      '<p>HTTP 200 with <code>FailedEntryCount: 2</code> means two events are not on the bus. No exception is thrown. Check the count every time.</p>') +

    '<h2>The upload route, rewritten</h2>' +

    code('ts', 'server/src/routes/s3.ts',
'const put = await s3Client.send(\n' +
'  new PutObjectCommand({\n' +
'    Bucket: param.name,\n' +
'    Key,\n' +
'    Body: new Uint8Array(await form.file.arrayBuffer()),\n' +
'    ContentType: form.file.type,\n' +
'  })\n' +
');\n' +
'\n' +
'const Url = await buildUrl(param.name, Key);\n' +
'\n' +
'await publish([\n' +
'  {\n' +
'    type: "upload.completed",\n' +
'    detail: {\n' +
'      schemaVersion: 1,\n' +
'      projectId: param.name,\n' +
'      key: Key,\n' +
'      contentType: form.file.type,\n' +
'      size: form.file.size,\n' +
'      etag: put.ETag?.replaceAll(\'"\', ""),\n' +
'      cdnUrl: Url,\n' +
'    },\n' +
'  },\n' +
']);\n' +
'\n' +
'return c.json({ Key, Url, status: "processing" });') +

    annot([
      ['put.ETag', 'S3 wraps the ETag in literal quote characters. Strip them, or your idempotency keys will not match.'],
      ['status: "processing"', 'Honest. The file exists; the derivatives do not yet.'],
      ['one await added', 'About 20 ms, in exchange for four background consumers.']
    ]) +

    note('warn', 'The dual-write problem, named honestly',
      '<p>S3 succeeds, <code>PutEvents</code> fails, and the object exists with no downstream processing. Three ways out:</p>' +
      '<ol>' +
      '<li><strong>Accept and reconcile.</strong> A nightly job finds objects with no derivative and republishes. Good enough for most asset services.</li>' +
      '<li><strong>Let S3 be the producer.</strong> Turn on <code>EventBridgeEnabled</code> on the bucket. One write, no gap. Chapter 11 uses this.</li>' +
      '<li><strong>Transactional outbox.</strong> Correct in all cases, more machinery than a file host needs.</li>' +
      '</ol>') +

    '<h2>Rules</h2>' +

    '<p>A rule is a pattern plus up to five targets. Unmatched events are discarded with no trace, which is the number one cause of "my event disappeared".</p>' +

    code('ts', 'cdk/lib/events/index.ts',
'import * as events from "aws-cdk-lib/aws-events";\n' +
'import * as targets from "aws-cdk-lib/aws-events-targets";\n' +
'\n' +
'this.bus = new events.EventBus(this, "Bus", { eventBusName: "easyws-bus" });\n' +
'\n' +
'new events.Rule(this, "ImageUploads", {\n' +
'  ruleName: "easyws-image-uploads",\n' +
'  description: "Image uploads under 25 MB go to the derivative pipeline",\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: {\n' +
'    source: ["easyws.api"],\n' +
'    detailType: ["upload.completed"],\n' +
'    detail: {\n' +
'      contentType: [{ prefix: "image/" }],\n' +
'      size: [{ numeric: ["<=", 26214400] }],\n' +
'    },\n' +
'  },\n' +
'  targets: [\n' +
'    new targets.SqsQueue(props.derivativesQueue, {\n' +
'      deadLetterQueue: props.dlq,\n' +
'      retryAttempts: 4,\n' +
'      maxEventAge: cdk.Duration.hours(2),\n' +
'    }),\n' +
'  ],\n' +
'});') +

    annot([
      ['eventBus', 'Omit this and the rule silently attaches to the <em>default</em> bus, where your events never arrive.'],
      ['every value is an array', 'Even single values. <code>source: "easyws.api"</code> is a type error; <code>["easyws.api"]</code> is correct.'],
      ['deadLetterQueue', 'Catches <em>delivery</em> failures: queue deleted, permission revoked, target down.'],
      ['maxEventAge', 'After 2 hours EventBridge stops retrying and dead-letters the event.']
    ]) +

    note('ok', 'Give every rule a DLQ',
      '<p>Without one, EventBridge exhausts its retries and drops the event permanently, leaving only a <code>FailedInvocations</code> metric. Chapter 13 turns that metric into an alarm.</p>') +

    '<h2>Where EventBridge sits</h2>' +

    DIA.compare() +

    table(['', 'SQS', 'SNS', 'EventBridge'], [
      ['Model', 'Pull, point to point', 'Push, pub/sub', 'Push, content-based routing'],
      ['Consumers per message', 'One', 'All subscribers', 'All matching rules, 5 targets each'],
      ['Filtering', 'ESM filters, or none', 'Attribute filter policies', 'Full pattern grammar over the whole event'],
      ['Buffering', 'Yes, that is the point', 'No', 'No'],
      ['Retention', 'Up to 14 days', 'None', 'None, unless archived'],
      ['Ordering', 'FIFO available', 'FIFO topics available', 'None'],
      ['Replay', 'Redrive from DLQ', 'No', 'Archive and replay by time window'],
      ['Price per million', '$0.40 (std)', '$0.50 + delivery', '$1.00 custom events'],
      ['Best at', 'Absorbing load, retrying work', 'Cheap high fan-out', 'Decoupling publishers from a changing set of consumers']
    ]) +

    note('ok', 'The combination almost everyone lands on',
      '<p><strong>EventBridge for routing, SQS behind every target.</strong> The bus decides who cares; the queue gives each consumer its own buffer, retry policy and DLQ. A slow thumbnail worker cannot delay a webhook.</p>') +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'You publish an event and no target receives it. No errors anywhere. Most likely cause?',
        opts: [
          'The bus was full',
          'No rule pattern matched, and unmatched events are silently discarded',
          'EventBridge throttled you',
          'The target queue rejected it'
        ],
        answer: 1,
        exp: 'Unmatched events are dropped with no metric and no log. Usual culprits: publishing to the default bus while the rule is on the custom bus, a case mismatch in detail-type, or forgetting that pattern values must be arrays.'
      },
      {
        q: 'Which is a fact, suitable as an EventBridge event?',
        opts: ['resizeImage', 'upload.completed', 'sendWebhookToTenant', 'startVirusScan'],
        answer: 1,
        exp: 'The other three name a specific action for a specific handler, which means the publisher already knows the consumer: exactly the coupling the bus removes.'
      },
      {
        q: 'PutEvents returns HTTP 200 with FailedEntryCount 3. What happened?',
        opts: [
          'Nothing, 200 means success',
          'Three entries were rejected and are not on the bus',
          'Three targets failed',
          'Three rules did not match'
        ],
        answer: 1,
        exp: 'PutEvents is a batch API: per-entry outcomes live in the response body, not the HTTP status. Ignoring FailedEntryCount loses events quietly.'
      }
    ]);
  }
});
