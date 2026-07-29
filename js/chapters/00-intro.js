BOOK.chapter({
  id: 'intro',
  num: null,
  part: 'Front matter',
  title: 'Event-Driven EasyWS',
  blurb: 'A deep, practical book on Amazon SQS and Amazon EventBridge, written against the code that is already in this repository: a Hono API talking to S3 and CloudFront, a React client, and a CDK app that deploys a Lambda behind API Gateway.',
  html: function () {
    return '' +

    '<p>Every chapter is built around code you can paste into this repository. EasyWS is a small asset-hosting service: the React client uploads a file, the Hono server writes it to S3, builds a CloudFront URL, returns JSON. A CDK app deploys a Node 24 Lambda behind API Gateway.</p>' +

    '<p>It works today. It stops working the moment you want a thumbnail, a virus scan, a CDN invalidation and a customer webhook off the same upload. This book is the path from there to an event-driven pipeline.</p>' +

    note('easyws', 'What you already have', '<ul>' +
      '<li><code>server/src/routes/s3.ts</code>: bucket and object CRUD over the AWS SDK v3</li>' +
      '<li><code>server/src/lib/cdn.ts</code> + <code>lib/aws.ts</code>: CloudFront URL building, shared clients</li>' +
      '<li><code>cdk/lib/lambda/index.ts</code>: a <code>NodejsFunction</code> construct (<code>LambdaStack</code>)</li>' +
      '<li><code>cdk/lib/api/index.ts</code>: <code>LambdaRestApi</code> wired to that function (<code>ApiStack</code>)</li>' +
      '<li><code>cdk/lib/index.ts</code>: the app, passing the handler across stacks</li>' +
      '</ul>') +

    '<h2>How this book is organised</h2>' +

    '<p>Five parts. Read them in order the first time; after that the cheat sheet at the end is the page you will keep open.</p>' +

    cards([
      { tag: 'part i', tagClass: 'sns', title: 'Motivation', body: 'Why the synchronous upload path fails, and the vocabulary of asynchronous systems: coupling, backpressure, delivery guarantees.' },
      { tag: 'part ii', tagClass: 'sqs', title: 'SQS in depth', body: 'Queue anatomy, visibility timeouts, delivery semantics, FIFO vs standard, DLQs and redrive, and Lambda event source mappings.' },
      { tag: 'part iii', tagClass: 'eb', title: 'EventBridge in depth', body: 'Buses, the event envelope, the full pattern-matching grammar, targets, transformers, Pipes, Scheduler, archive and replay.' },
      { tag: 'part iv', tagClass: 'lam', title: 'Building it', body: 'Architecture patterns, then the complete CDK and TypeScript implementation of the EasyWS upload pipeline, plus local testing.' },
      { tag: 'part v', tagClass: 'sns', title: 'Operating it', body: 'Metrics that matter, alarms that catch real incidents, cost shape, security, quotas, and a one-page reference.' }
    ]) +

    '<h2>The system you will end up with</h2>' +
    DIA.easywsPipeline() +

    '<h2>How to read the interactive parts</h2>' +

    '<p>Live simulators, not decoration. Some AWS behaviours are hard to believe until you watch them happen.</p>' +

    widget('Which service does this job?', 'try it', '<div data-widget="decider"></div>',
      'A five-question sanity check. It is the same reasoning you will do in chapter 10, and the answer is often "fewer moving parts than you think".') +

    '<h2>Conventions</h2>' +

    spec([
      ['Region', 'Examples use <code>ap-southeast-1</code>, matching the <code>AWS_REGION</code> env var the server already reads in <code>lib/env.ts</code>.'],
      ['CDK', 'v2, TypeScript, imports in the style already used in <code>cdk/lib</code>: <code>aws-cdk-lib/core</code> plus per-service modules.'],
      ['SDK', 'AWS SDK v3, command objects, matching <code>server/src/lib/aws.ts</code>.'],
      ['Runtime', 'Node.js 24, as configured in <code>LambdaStack</code>.'],
      ['Pricing', 'Public on-demand US pricing at the time of writing. Treat every number as a shape, not a quote.']
    ]) +

    note('warn', 'One habit worth forming now',
      '<p>Everything in this book pushes toward one discipline: <strong>make the handler idempotent, then stop worrying about duplicates</strong>. Almost every horror story about queues is really a story about a non-idempotent consumer meeting an at-least-once delivery system.</p>') +

    '<p>Use the <span class="kbd">left</span> and <span class="kbd">right</span> arrow keys or <span class="kbd">j</span> / <span class="kbd">k</span> to move between chapters, and <span class="kbd">/</span> to search the table of contents.</p>';
  }
});
