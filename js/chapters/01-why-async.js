BOOK.chapter({
  id: 'why-async',
  num: 1,
  part: 'I · Motivation',
  title: 'The request that got too long',
  blurb: 'Start from the upload route that exists today, add four realistic requirements, and watch the synchronous design collapse.',
  html: function () {
    return '' +

    '<h2>Step 1: the code as it stands</h2>' +

    '<p>Read it as a list of things the user is waiting for.</p>' +

    code('ts', 'server/src/routes/s3.ts',
'.post(\n' +
'  "/projects/:name",\n' +
'  zValidator("param", z.object({ name: z.string() })),\n' +
'  zValidator("form", z.object({ file: z.instanceof(File) })),\n' +
'  async (c) => {\n' +
'    const param = c.req.valid("param");\n' +
'    const form = c.req.valid("form");\n' +
'    const Key = randomBytes(32).toString("hex");\n' +
'\n' +
'    await s3Client.send(\n' +
'      new PutObjectCommand({\n' +
'        Bucket: param.name,\n' +
'        Key,\n' +
'        Body: new Uint8Array(await form.file.arrayBuffer()),\n' +
'        ContentType: form.file.type,\n' +
'      })\n' +
'    );\n' +
'\n' +
'    return c.json({ Key, Url: await buildUrl(param.name, Key) });\n' +
'  }\n' +
')') +

    annot([
      ['await #1', 'The S3 write. The client cannot use the file until this finishes, so it belongs in the request.'],
      ['await #2', '<code>buildUrl</code>, a local string operation. Microseconds.'],
      ['verdict', 'Two awaits, one response. At this size this is the correct design. Do not add a queue to it.']
    ]) +

    DIA.currentArch() +

    '<h2>Step 2: four requirements arrive</h2>' +

    steps([
      { t: 'Thumbnails', d: 'Three sizes with <code>sharp</code>. A 20 MB photo is 2 to 6 seconds of CPU.' },
      { t: 'Malware scan', d: 'A separate service. p99 12s, and sometimes down.' },
      { t: 'CDN invalidation', d: 'CloudFront rate limits invalidations, so paths must be batched.' },
      { t: 'Customer webhook', d: 'Somebody else\'s server, on the public internet, with their uptime.' }
    ]) +

    '<h2>Step 3: what happens if you just add awaits</h2>' +

    code('ts', 'server/src/routes/s3.ts (do not ship this)',
'await s3Client.send(new PutObjectCommand({ Bucket, Key, Body }));\n' +
'await generateThumbnails(buffer);\n' +
'await scanForMalware(buffer);\n' +
'await cloudFront.send(new CreateInvalidationCommand({ DistributionId, Paths }));\n' +
'await fetch(tenant.webhookUrl, { method: "POST", body: json });\n' +
'\n' +
'return c.json({ Key, Url });') +

    annot([
      ['line 2', '2 to 6 seconds of CPU on the event loop. Every other request queues behind it.'],
      ['line 3', 'Third party. p99 12s. Fails 0.3% of the time.'],
      ['line 4', 'Rate limited by CloudFront. Under load this starts throwing.'],
      ['line 5', 'If the tenant is down, the whole request throws.'],
      ['line 7', 'Reached only when all five succeed. So the client sees an error while the file sits happily in S3.']
    ]) +

    '<h2>Step 4: measure the damage</h2>' +

    table(['Step', 'p50', 'p99', 'Fails independently?'], [
      ['S3 put', '120 ms', '400 ms', 'no, it is the point of the request'],
      ['Thumbnails', '2 s', '6 s', 'yes, retryable'],
      ['Malware scan', '900 ms', '12 s', 'yes, retryable'],
      ['CDN invalidation', '200 ms', '2 s', 'yes, batchable'],
      ['Webhook', '300 ms', 'timeout', 'yes, needs long retries'],
      ['<strong>Total request</strong>', '<strong>3.5 s</strong>', '<strong>20 s+</strong>', '<strong>all-or-nothing</strong>']
    ]) +

    note('danger', 'The four bugs you just shipped', '<ul>' +
      '<li><strong>Latency</strong> is the sum of five dependencies, so any one being slow makes every upload slow.</li>' +
      '<li><strong>Failure is all-or-nothing.</strong> The client sees an error, the file exists. They disagree.</li>' +
      '<li><strong>Retries have nowhere to live.</strong> Retrying the request re-uploads the file.</li>' +
      '<li><strong>Every new consumer edits this function.</strong> The analytics team now sends pull requests against your upload path.</li>' +
      '</ul>') +

    '<h2>Step 5: the fix, in one diff</h2>' +

    code('ts', 'server/src/routes/s3.ts (target)',
'await s3Client.send(new PutObjectCommand({ Bucket, Key, Body }));\n' +
'\n' +
'await events.send(\n' +
'  new PutEventsCommand({\n' +
'    Entries: [\n' +
'      {\n' +
'        EventBusName: "easyws",\n' +
'        Source: "easyws.uploads",\n' +
'        DetailType: "asset.uploaded",\n' +
'        Detail: JSON.stringify({ bucket: param.name, key: Key, contentType: form.file.type }),\n' +
'      },\n' +
'    ],\n' +
'  })\n' +
');\n' +
'\n' +
'return c.json({ Key, Url });') +

    annot([
      ['what changed', 'Four awaits became one, and it is a 20 ms call to EventBridge.'],
      ['Source + DetailType', 'How subscribers find this event later. Chapter 8 covers the matching rules.'],
      ['Detail', 'A fact, not an instruction. "This happened", never "go do this".'],
      ['the trade', 'The response no longer means "everything is done". It means "the file is stored and the work is scheduled".']
    ]) +

    DIA.targetArch() +

    '<h2>The three forces</h2>' +

    '<p>Every SQS and EventBridge feature in this book answers one of these.</p>' +

    cards([
      { title: 'Temporal coupling', body: 'A must be up at the same instant as B. A queue removes it: the producer succeeds while the consumer is being deployed.' },
      { title: 'Rate coupling', body: 'A produces faster than B consumes. A queue turns a spike into a backlog, which is a far better problem.' },
      { title: 'Knowledge coupling', body: 'A must know B, C and D exist. A router removes it: A announces a fact, subscribers opt in.' }
    ]) +

    figure(
      (function () {
        var s = SVG.open(760, 210);
        s += SVG.box(30, 70, 120, 60, { title: 'Producer', sub: 'upload route', color: 'var(--accent)' });
        s += SVG.queue(240, 70, 140, 60, { title: 'Buffer', sub: 'absorbs the spike', color: 'var(--sqs)' });
        s += SVG.box(470, 30, 130, 48, { title: 'Consumer (fast)', color: 'var(--lambda)' });
        s += SVG.box(470, 100, 130, 48, { title: 'Consumer (slow)', color: 'var(--lambda)' });
        s += SVG.arrow(150, 100, 238, 100, { label: '500 msg/s burst', animate: true, color: 'var(--accent)' });
        s += SVG.arrow(380, 90, 468, 54, { label: '50 msg/s', curve: true, color: 'var(--lambda)' });
        s += SVG.arrow(380, 110, 468, 124, { label: '50 msg/s', curve: true, color: 'var(--lambda)' });
        s += SVG.text(240, 165, 'Depth grows, latency grows, nothing breaks, and the backlog drains when the burst ends.', 'svg-sub');
        s += SVG.close();
        return s;
      })(),
      'A queue trades latency for survivability'
    ) +

    '<h2>The bill</h2>' +

    table(['You gain', 'You pay'], [
      ['Fast, predictable API responses', 'The response no longer means "done". The client needs a status model.'],
      ['Independent retry per step', 'At-least-once delivery: every handler must be idempotent.'],
      ['Consumers scale separately', 'More infrastructure to deploy, monitor and pay for.'],
      ['New consumers without touching the producer', 'No single place to read the flow. Tracing becomes essential.'],
      ['Spikes become backlog', 'Ordering is best-effort unless you buy FIFO, which has throughput limits.'],
      ['Replay after a bug', 'Only if you enabled archiving before the bug.']
    ]) +

    note('ok', 'The line to draw',
      '<p><strong>Keep in the request:</strong> anything the caller reads from the response. For EasyWS that is the S3 write and the URL.</p>' +
      '<p><strong>Push out:</strong> everything else. Thumbnails, scanning, invalidation, webhooks, analytics.</p>') +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'The upload route writes to S3, then the webhook call throws. What is the actual bug?',
        opts: [
          'The webhook needs a longer timeout',
          'Two operations with different failure semantics share one transaction boundary',
          'S3 should be written last',
          'The client should retry the whole upload'
        ],
        answer: 1,
        exp: 'The S3 write is durable and already succeeded. The webhook is a best-effort call to somebody else\'s server. Binding them to one HTTP response means one of them is always reported wrongly.'
      },
      {
        q: 'Which requirement is the weakest reason to introduce SQS in EasyWS?',
        opts: [
          'CDN invalidations must be batched',
          'Thumbnail generation is CPU heavy',
          'Building the CloudFront URL for the response',
          'Customer webhooks must survive the customer being down'
        ],
        answer: 2,
        exp: 'buildUrl is a local string operation the client needs in the response. Making it asynchronous adds a status-polling problem and buys nothing.'
      }
    ]);
  }
});
