BOOK.chapter({
  id: 'eb-patterns',
  num: 8,
  part: 'III · EventBridge in depth',
  title: 'The pattern-matching grammar',
  blurb: 'Every comparison operator EventBridge supports, the rules that govern AND and OR, the six ways patterns silently fail, and a playground to test yours.',
  html: function () {
    return '' +

    '<h2>Three rules that explain everything</h2>' +

    steps([
      { t: 'A pattern is a subset of the event, with arrays at the leaves', d: 'The pattern shape mirrors the event shape. Where the event has a value, the pattern has an array of matchers.' },
      { t: 'Array means OR, sibling keys mean AND', d: '<code>{"source": ["a", "b"]}</code> matches a or b. <code>{"source": ["a"], "region": ["x"]}</code> requires both.' },
      { t: 'Anything not mentioned is ignored', d: 'Extra fields in the event are always fine, which is what makes schema evolution painless.' }
    ]) +

    code('json', 'the pattern',
'{\n' +
'  "source": ["easyws.api"],\n' +
'  "detail-type": ["upload.completed"],\n' +
'  "detail": {\n' +
'    "contentType": [{ "prefix": "image/" }]\n' +
'  }\n' +
'}') +

    code('json', 'the event: MATCH',
'{\n' +
'  "source": "easyws.api",\n' +
'  "detail-type": "upload.completed",\n' +
'  "detail": {\n' +
'    "contentType": "image/png",\n' +
'    "size": 482112,\n' +
'    "uploadedBy": "user_912"\n' +
'  }\n' +
'}') +

    annot([
      ['source', 'Event value is a string, pattern value is an array containing it. Match.'],
      ['contentType', '<code>image/png</code> starts with <code>image/</code>. Match.'],
      ['size, uploadedBy', 'Not mentioned in the pattern, so never examined.']
    ]) +

    widget('Pattern matching playground', 'live', '<div data-widget="pattern-matcher"></div>',
      'When it says NO MATCH it names the first condition that failed, which is the diagnostic EventBridge itself will not give you.') +

    '<h2>Every operator</h2>' +

    table(['Operator', 'Example', 'Matches'], [
      ['exact', '<code>["image/png"]</code>', 'Exactly that string, case sensitive'],
      ['<code>prefix</code>', '<code>[{"prefix": "image/"}]</code>', '<code>image/png</code>, <code>image/webp</code>'],
      ['<code>prefix</code> + ignore case', '<code>[{"prefix": {"equals-ignore-case": "IMAGE/"}}]</code>', '<code>Image/PNG</code> too'],
      ['<code>suffix</code>', '<code>[{"suffix": ".png"}]</code>', 'Keys ending in <code>.png</code>'],
      ['<code>equals-ignore-case</code>', '<code>[{"equals-ignore-case": "upload.completed"}]</code>', '<code>Upload.Completed</code>'],
      ['<code>wildcard</code>', '<code>[{"wildcard": "thumbs/*/512.webp"}]</code>', 'One or more <code>*</code>, no character classes'],
      ['<code>anything-but</code>', '<code>[{"anything-but": ["video/mp4"]}]</code>', 'Everything except those values'],
      ['<code>anything-but</code> + prefix', '<code>[{"anything-but": {"prefix": "video/"}}]</code>', 'Everything not starting with <code>video/</code>'],
      ['<code>numeric</code>', '<code>[{"numeric": [">", 0, "&lt;=", 26214400]}]</code>', 'Ranges; <code>=</code> <code>&lt;</code> <code>&lt;=</code> <code>&gt;</code> <code>&gt;=</code>'],
      ['<code>exists</code>', '<code>[{"exists": true}]</code>', 'Key present (or absent with <code>false</code>)'],
      ['<code>cidr</code>', '<code>[{"cidr": "10.0.0.0/24"}]</code>', 'IP inside the block'],
      ['<code>$or</code>', '<code>{"$or": [{...}, {...}]}</code>', 'Either whole sub-pattern, across different keys']
    ]) +

    '<h3>$or, the operator that removes duplicate rules</h3>' +

    '<p>Arrays give OR within one field. <code>$or</code> gives OR across different fields.</p>' +

    code('json', 'route anything that needs human review',
'{\n' +
'  "source": ["easyws.api"],\n' +
'  "$or": [\n' +
'    { "detail": { "quarantined": [{ "exists": true }] } },\n' +
'    { "detail": { "size": [{ "numeric": [">", 26214400] }] } },\n' +
'    { "detail": { "contentType": [{ "anything-but": { "prefix": "image/" } }] } }\n' +
'  ]\n' +
'}') +

    annot([
      ['source outside $or', 'ANDed with the whole $or block. Every branch still requires this source.'],
      ['three branches', 'Quarantined, or too large, or not an image. Any one is enough.'],
      ['before $or existed', 'This was three rules with three identical target lists.']
    ]) +

    '<h2>Six ways a pattern silently fails</h2>' +

    cards([
      { title: '1. Bare value instead of an array', body: '<code>{"source": "easyws.api"}</code> is invalid. Leaves must be arrays.' },
      { title: '2. Case mismatch', body: 'Matching is case sensitive unless you ask for <code>equals-ignore-case</code>.' },
      { title: '3. Wrong bus', body: 'The rule is on <code>easyws-bus</code>, the producer omitted <code>EventBusName</code> and published to <code>default</code>.' },
      { title: '4. detailType versus detail-type', body: 'CDK uses <code>detailType</code>; the wire format and console use <code>detail-type</code>. Copying between them fails quietly.' },
      { title: '5. Numeric matcher on a string', body: '<code>{"numeric": [">", 100]}</code> against <code>"size": "482112"</code> never matches.' },
      { title: '6. Nesting mismatch', body: 'S3 puts the key at <code>detail.object.key</code>. A pattern on <code>detail.key</code> matches nothing, forever, with no error.' }
    ]) +

    note('warn', 'Debugging a rule that will not fire',
      '<ol>' +
      '<li>Check the rule\'s <code>MatchedEvents</code> metric. Zero means the pattern is wrong; non-zero with no effect means the <em>target</em> is wrong.</li>' +
      '<li>Add a temporary catch-all rule targeting a CloudWatch log group. You see the exact event shape in seconds.</li>' +
      '<li>Paste both into the playground above and let it name the failing condition.</li>' +
      '</ol>') +

    '<h2>Real patterns for EasyWS</h2>' +

    code('ts', 'cdk/lib/events/patterns.ts',
'import * as events from "aws-cdk-lib/aws-events";\n' +
'\n' +
'const MAX_INLINE_IMAGE_BYTES = 25 * 1024 * 1024;\n' +
'\n' +
'export const imageUploads: events.EventPattern = {\n' +
'  source: ["easyws.api"],\n' +
'  detailType: ["upload.completed"],\n' +
'  detail: {\n' +
'    contentType: [{ prefix: "image/" }],\n' +
'    size: [{ numeric: ["<=", MAX_INLINE_IMAGE_BYTES] }],\n' +
'  },\n' +
'};\n' +
'\n' +
'export const cacheAffecting: events.EventPattern = {\n' +
'  source: ["easyws.api"],\n' +
'  detailType: ["upload.completed", "object.deleted", "object.replaced"],\n' +
'};') +

    annot([
      ['imageUploads', 'Two conditions ANDed: an image, and small enough to resize inside a Lambda.'],
      ['cacheAffecting', 'Three detail types ORed. Any of them invalidates the CDN.']
    ]) +

    code('ts', 'cdk/lib/events/patterns.ts',
'export const largeOrUnusual: events.EventPattern = {\n' +
'  source: ["easyws.api"],\n' +
'  detailType: ["upload.completed"],\n' +
'  detail: {\n' +
'    $or: [\n' +
'      { size: [{ numeric: [">", MAX_INLINE_IMAGE_BYTES] }] },\n' +
'      { contentType: [{ "anything-but": { prefix: "image/" } }] },\n' +
'    ],\n' +
'  } as any,\n' +
'};\n' +
'\n' +
'export const auditAll: events.EventPattern = {\n' +
'  source: [{ prefix: "easyws." }] as any,\n' +
'};') +

    annot([
      ['as any', 'Load-bearing, not laziness. CDK\'s <code>EventPattern</code> type does not model <code>$or</code> or prefix-on-source yet.'],
      ['still correct', 'CDK passes the object straight through to CloudFormation. Run <code>cdk synth</code> and read the generated pattern to confirm.'],
      ['auditAll', 'Every event from any easyws source. Point it at a log group on day one; it is cheap and you will want the history.']
    ]) +

    '<h2>Matching S3 native events</h2>' +

    '<p>With <code>EventBridgeEnabled</code> on the bucket, S3 publishes to the <strong>default</strong> bus in its own shape.</p>' +

    code('ts', 'cdk/lib/events/patterns.ts',
'export const s3ObjectCreated: events.EventPattern = {\n' +
'  source: ["aws.s3"],\n' +
'  detailType: ["Object Created"],\n' +
'  detail: {\n' +
'    bucket: { name: ["easyws-media"] },\n' +
'    object: { key: [{ suffix: ".png" }, { suffix: ".jpg" }, { suffix: ".webp" }] },\n' +
'  },\n' +
'};') +

    table(['', 'Your event', 'S3 native event'], [
      ['Bus', '<code>easyws-bus</code>', '<code>default</code>'],
      ['<code>source</code>', '<code>easyws.api</code>', '<code>aws.s3</code>'],
      ['<code>detail-type</code>', '<code>upload.completed</code>', '<code>Object Created</code> (space, capitals)'],
      ['Bucket name', '<code>detail.projectId</code>', '<code>detail.bucket.name</code>'],
      ['Object key', '<code>detail.key</code>', '<code>detail.object.key</code>, URL-encoded'],
      ['Size', '<code>detail.size</code>', '<code>detail.object.size</code>'],
      ['Content type', 'present', '<strong>absent</strong>, you must HeadObject for it'],
      ['Reason', 'n/a', '<code>detail.reason</code>: PutObject, CompleteMultipartUpload, CopyObject']
    ]) +

    code('ts', 'cdk/lib/lambda/from-s3.ts',
'const raw = event.detail.object.key;\n' +
'const key = decodeURIComponent(raw.replace(/\\+/g, " "));\n' +
'\n' +
'const head = await s3Client.send(\n' +
'  new HeadObjectCommand({ Bucket: event.detail.bucket.name, Key: key })\n' +
');\n' +
'\n' +
'const contentType = head.ContentType;') +

    annot([
      ['the replace', 'S3 URL-encodes keys and encodes spaces as <code>+</code>. <code>my photo.png</code> arrives as <code>my+photo.png</code>.'],
      ['HeadObject', 'The extra call you pay for choosing S3 native events. They carry no content type.'],
      ['the lesson', 'A real argument for publishing your own event from the API, which already knows the content type.']
    ]) +

    widget('One event, four rules', 'live', '<div data-widget="fanout"></div>',
      'Publish each event type and watch which queues receive it. Dashed lines are rules that did not match, which in production is invisible.') +

    '<h2>Input transformers</h2>' +

    '<p>A target does not have to receive the whole envelope.</p>' +

    code('ts', 'cdk/lib/events/index.ts',
'new events.Rule(this, "CdnInvalidation", {\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: cacheAffecting,\n' +
'  targets: [\n' +
'    new targets.SqsQueue(props.cdnQueue, {\n' +
'      message: events.RuleTargetInput.fromObject({\n' +
'        bucket: events.EventField.fromPath("$.detail.projectId"),\n' +
'        path: "/" + events.EventField.fromPath("$.detail.key"),\n' +
'        reason: events.EventField.fromPath("$.detail-type"),\n' +
'        eventId: events.EventField.fromPath("$.id"),\n' +
'        occurredAt: events.EventField.fromPath("$.time"),\n' +
'      }),\n' +
'      messageGroupId: events.EventField.fromPath("$.detail.projectId"),\n' +
'    }),\n' +
'  ],\n' +
'});') +

    annot([
      ['fromPath', 'JSONPath into the event. The target receives only these five fields.'],
      ['$.id', 'Always carry it. It is your idempotency key and correlation id, and once transformed away it is gone.'],
      ['messageGroupId', 'For a FIFO target. Grouping by project keeps one project\'s invalidations ordered.'],
      ['the cost', 'Indirection your handler types cannot see. Transform for a reason, and put the reason in the rule description.']
    ]) +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'Which pattern matches an event where detail.size is 500 and detail.contentType is "image/png"?',
        opts: [
          '{"detail": {"size": 500}}',
          '{"detail": {"size": [500], "contentType": [{"prefix": "image/"}]}}',
          '{"detail": {"size": [{"numeric": ["=", "500"]}]}}',
          '{"detail": {"contentType": "image/png"}}'
        ],
        answer: 1,
        exp: 'Leaves must be arrays, which rules out 1 and 4. Option 3 compares a number against a quoted string, so the numeric matcher never fires.'
      },
      {
        q: 'Your rule targets a queue, MatchedEvents is 400 per hour, but the queue stays empty. Where is the problem?',
        opts: [
          'The pattern',
          'The target: permissions, a deleted queue, or a failing input transformer',
          'The producer',
          'The bus'
        ],
        answer: 1,
        exp: 'MatchedEvents counts pattern hits, so matching is fine. Check FailedInvocations and the target DLQ. A missing resource policy for events.amazonaws.com is the usual answer.'
      },
      {
        q: 'S3 native events arrive but your pattern on detail.key never matches. Why?',
        opts: [
          'S3 events are not supported by patterns',
          'The key lives at detail.object.key, and pattern nesting must mirror the event exactly',
          'You need a custom bus',
          'The key is encrypted'
        ],
        answer: 1,
        exp: 'A pattern shaped differently from the event never matches, with no error. This shape mismatch is the number one cause of "the rule does not work".'
      }
    ]);
  }
});
