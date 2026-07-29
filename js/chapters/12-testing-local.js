BOOK.chapter({
  id: 'testing',
  num: 12,
  part: 'IV · Building it',
  title: 'Testing and local development',
  blurb: 'Unit tests for handlers, CDK assertions for infrastructure, contract tests for patterns, LocalStack for the whole pipeline, and how to test the failure paths.',
  html: function () {
    return '' +

    '<h2>The testing pyramid for event-driven code</h2>' +

    figure(
      (function () {
        var s = SVG.open(700, 260);
        var rows = [
          { w: 180, label: 'End to end (LocalStack / dev account)', sub: 'a handful, slow, high confidence', col: 'var(--danger)' },
          { w: 320, label: 'Contract: pattern matches event', sub: 'dozens, fast, catches the silent failures', col: 'var(--warn)' },
          { w: 460, label: 'Infrastructure: CDK Template assertions', sub: 'dozens, instant', col: 'var(--accent)' },
          { w: 600, label: 'Unit: handler logic with mocked clients', sub: 'hundreds, instant', col: 'var(--ok)' }
        ];
        rows.forEach(function (r, i) {
          var x = (700 - r.w) / 2;
          var y = 20 + i * 58;
          s += '<rect x="' + x + '" y="' + y + '" width="' + r.w + '" height="46" rx="8" fill="color-mix(in srgb,' + r.col + ' 15%, var(--bg-3))" stroke="' + r.col + '"/>';
          s += SVG.text(350, y + 22, r.label, 'svg-label', 'middle');
          s += SVG.text(350, y + 36, r.sub, 'svg-sub', 'middle');
        });
        s += SVG.close();
        return s;
      })(),
      'The second layer is the one most teams skip, and it is where event-driven bugs actually live'
    ) +

    '<h2>1. Unit tests: handlers with mocked clients</h2>' +

    code('bash', 'install',
'cd cdk\n' +
'npm i -D aws-sdk-client-mock aws-sdk-client-mock-jest @types/aws-lambda') +

    '<p>First a record factory, because an <code>SQSRecord</code> has a lot of fields you do not care about.</p>' +

    code('ts', 'cdk/test/helpers/record.ts',
'export const sqsRecord = (body: unknown, messageId = "m1") => ({\n' +
'  messageId,\n' +
'  receiptHandle: "rh",\n' +
'  body: JSON.stringify(body),\n' +
'  attributes: {\n' +
'    ApproximateReceiveCount: "1",\n' +
'    SentTimestamp: "0",\n' +
'    SenderId: "s",\n' +
'    ApproximateFirstReceiveTimestamp: "0",\n' +
'  },\n' +
'  messageAttributes: {},\n' +
'  md5OfBody: "",\n' +
'  eventSource: "aws:sqs",\n' +
'  eventSourceARN: "arn:aws:sqs:ap-southeast-1:1:easyws-derivatives",\n' +
'  awsRegion: "ap-southeast-1",\n' +
'}) as any;') +

    annot([
      ['ApproximateReceiveCount', 'A string, not a number, on the real record. Getting this wrong in a fixture hides real bugs.'],
      ['as any', 'The AWS Lambda types are strict about fields your handler never reads.']
    ]) +

    code('ts', 'cdk/test/derivative.test.ts',
'import { mockClient } from "aws-sdk-client-mock";\n' +
'import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";\n' +
'import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";\n' +
'import { sdkStreamMixin } from "@smithy/util-stream";\n' +
'import { Readable } from "stream";\n' +
'import { handler } from "../lib/lambda/derivative";\n' +
'import { sqsRecord } from "./helpers/record";\n' +
'\n' +
'const s3Mock = mockClient(S3Client);\n' +
'const ebMock = mockClient(EventBridgeClient);\n' +
'\n' +
'beforeEach(() => {\n' +
'  s3Mock.reset();\n' +
'  ebMock.reset();\n' +
'  ebMock.on(PutEventsCommand).resolves({ FailedEntryCount: 0 });\n' +
'});\n' +
'\n' +
'test("writes one derivative per configured size", async () => {\n' +
'  s3Mock.on(GetObjectCommand).resolves({\n' +
'    Body: sdkStreamMixin(Readable.from([PNG_1x1])) as any,\n' +
'    ETag: \'"abc"\',\n' +
'  });\n' +
'  s3Mock.on(PutObjectCommand).resolves({});\n' +
'\n' +
'  const res = await handler({\n' +
'    Records: [sqsRecord({ projectId: "easyws-media", key: "k", etag: "abc" })],\n' +
'  } as any);\n' +
'\n' +
'  expect(res.batchItemFailures).toHaveLength(0);\n' +
'  expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(3);\n' +
'  expect(ebMock.commandCalls(PutEventsCommand)).toHaveLength(1);\n' +
'});') +

    annot([
      ['mockClient', 'Intercepts every command sent through that client class. No network, no credentials.'],
      ['sdkStreamMixin', 'S3 bodies are streams with SDK-specific methods. This wraps a plain Readable so <code>transformToByteArray</code> works.'],
      ['commandCalls', 'Asserts on what your handler <em>sent</em>, which is the actual contract with AWS.']
    ]) +

    '<p>Two more tests, and the second is the one that matters most.</p>' +

    code('ts', 'cdk/test/derivative.test.ts',
'test("skips work when the object has been replaced since the event", async () => {\n' +
'  s3Mock.on(GetObjectCommand).resolves({\n' +
'    Body: sdkStreamMixin(Readable.from([PNG_1x1])) as any,\n' +
'    ETag: \'"newer"\',\n' +
'  });\n' +
'\n' +
'  await handler({\n' +
'    Records: [sqsRecord({ projectId: "easyws-media", key: "k", etag: "abc" })],\n' +
'  } as any);\n' +
'\n' +
'  expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(0);\n' +
'});\n' +
'\n' +
'test("reports only the failing record", async () => {\n' +
'  s3Mock\n' +
'    .on(GetObjectCommand)\n' +
'    .rejectsOnce(new Error("boom"))\n' +
'    .resolves({\n' +
'      Body: sdkStreamMixin(Readable.from([PNG_1x1])) as any,\n' +
'      ETag: \'"abc"\',\n' +
'    });\n' +
'\n' +
'  const res = await handler({\n' +
'    Records: [\n' +
'      sqsRecord({ projectId: "p", key: "bad", etag: "abc" }, "bad-1"),\n' +
'      sqsRecord({ projectId: "p", key: "good", etag: "abc" }, "good-1"),\n' +
'    ],\n' +
'  } as any);\n' +
'\n' +
'  expect(res.batchItemFailures).toEqual([{ itemIdentifier: "bad-1" }]);\n' +
'});') +

    annot([
      ['ETag "newer"', 'Simulates an overwrite between publish and processing. The handler must skip, not overwrite a newer derivative.'],
      ['rejectsOnce then resolves', 'First record fails, second succeeds. Exactly the partial-batch scenario.'],
      ['toEqual([bad-1])', 'The assertion that catches the chapter 6 bugs. Those bugs delete messages that were never processed.']
    ]) +

    '<h2>2. Infrastructure tests</h2>' +

    code('ts', 'cdk/test/infra.test.ts',
'import * as cdk from "aws-cdk-lib/core";\n' +
'import { Template, Match } from "aws-cdk-lib/assertions";\n' +
'import { QueueStack } from "../lib/queue";\n' +
'\n' +
'test("every work queue has a DLQ and long polling", () => {\n' +
'  const t = Template.fromStack(new QueueStack(new cdk.App(), "T"));\n' +
'\n' +
'  const queues = t.findResources("AWS::SQS::Queue");\n' +
'  const workQueues = Object.entries(queues).filter(\n' +
'    ([, q]: any) => !String(q.Properties.QueueName).includes("dlq")\n' +
'  );\n' +
'\n' +
'  expect(workQueues.length).toBeGreaterThan(0);\n' +
'\n' +
'  for (const [, q] of workQueues as any) {\n' +
'    expect(q.Properties.RedrivePolicy).toBeDefined();\n' +
'    expect(q.Properties.RedrivePolicy.maxReceiveCount).toBeLessThanOrEqual(5);\n' +
'    expect(q.Properties.ReceiveMessageWaitTimeSeconds).toBe(20);\n' +
'  }\n' +
'});\n' +
'\n' +
'test("every event source mapping reports batch item failures", () => {\n' +
'  const t = Template.fromStack(lambdaStackForTest());\n' +
'  const mappings = t.findResources("AWS::Lambda::EventSourceMapping");\n' +
'\n' +
'  for (const [, m] of Object.entries(mappings) as any) {\n' +
'    expect(m.Properties.FunctionResponseTypes).toEqual(["ReportBatchItemFailures"]);\n' +
'  }\n' +
'});') +

    annot([
      ['findResources', 'Returns every resource of a type. Loop over them so a new queue added next year is covered automatically.'],
      ['second test', 'Makes the most dangerous default in chapter 6 impossible to forget.']
    ]) +

    code('ts', 'cdk/test/infra.test.ts',
'test("the image rule filters on prefix and size", () => {\n' +
'  const t = Template.fromStack(eventsStackForTest());\n' +
'\n' +
'  t.hasResourceProperties("AWS::Events::Rule", {\n' +
'    Name: "easyws-image-uploads",\n' +
'    EventPattern: Match.objectLike({\n' +
'      source: ["easyws.api"],\n' +
'      "detail-type": ["upload.completed"],\n' +
'      detail: Match.objectLike({\n' +
'        contentType: [{ prefix: "image/" }],\n' +
'      }),\n' +
'    }),\n' +
'  });\n' +
'});') +

    annot([
      ['"detail-type"', 'Quoted and hyphenated. The synthesized template uses the wire format, not CDK\'s <code>detailType</code>.'],
      ['Match.objectLike', 'Partial match, so adding a field later does not break the test.']
    ]) +

    note('warn', 'Assert the visibility timeout invariant',
      '<p>Read each function timeout and each queue visibility timeout and assert the queue is at least six times the function. Three lines, and it prevents the most expensive misconfiguration in this book.</p>') +

    '<h2>3. Contract tests: does the pattern match the event?</h2>' +

    '<p>The layer everyone skips, and exactly where events silently vanish.</p>' +

    code('ts', 'cdk/test/patterns.test.ts',
'import { imageUploads, s3ObjectCreated } from "../lib/events/patterns";\n' +
'import { matches } from "./helpers/match";\n' +
'import uploadCompleted from "./fixtures/upload-completed.json";\n' +
'import s3Created from "./fixtures/s3-object-created.json";\n' +
'\n' +
'test("a 480 KB png matches the derivative rule", () => {\n' +
'  expect(matches(imageUploads, uploadCompleted)).toBe(true);\n' +
'});\n' +
'\n' +
'test("a 60 MB png does not", () => {\n' +
'  const big = {\n' +
'    ...uploadCompleted,\n' +
'    detail: { ...uploadCompleted.detail, size: 62914560 },\n' +
'  };\n' +
'  expect(matches(imageUploads, big)).toBe(false);\n' +
'});\n' +
'\n' +
'test("a video does not", () => {\n' +
'  const mp4 = {\n' +
'    ...uploadCompleted,\n' +
'    detail: { ...uploadCompleted.detail, contentType: "video/mp4" },\n' +
'  };\n' +
'  expect(matches(imageUploads, mp4)).toBe(false);\n' +
'});\n' +
'\n' +
'test("the S3 pattern matches a real S3 envelope", () => {\n' +
'  expect(matches(s3ObjectCreated, s3Created)).toBe(true);\n' +
'});') +

    annot([
      ['fixtures', 'Real events captured from a dev account, never hand-written. Hand-written fixtures encode your misunderstanding.'],
      ['matches()', 'A local implementation of the matching rules. The playground in chapter 8 is the same code.'],
      ['the last test', 'Guards against the <code>detail.object.key</code> nesting trap.']
    ]) +

    '<p>To capture fixtures, point a temporary catch-all rule at a log group, upload a file, copy the JSON.</p>' +

    code('ts', 'cdk/lib/events/debug.ts',
'new events.Rule(this, "DebugCatchAll", {\n' +
'  eventBus: this.bus,\n' +
'  eventPattern: { source: [{ prefix: "easyws." }] as any },\n' +
'  targets: [\n' +
'    new targets.CloudWatchLogGroup(\n' +
'      new logs.LogGroup(this, "EventDebug", {\n' +
'        retention: logs.RetentionDays.THREE_DAYS,\n' +
'        removalPolicy: cdk.RemovalPolicy.DESTROY,\n' +
'      })\n' +
'    ),\n' +
'  ],\n' +
'});') +

    annot([
      ['THREE_DAYS + DESTROY', 'Deliberately disposable. Delete this rule once you have the fixtures.']
    ]) +

    '<h2>4. LocalStack for the whole pipeline</h2>' +

    code('yaml', 'docker-compose.yml',
'services:\n' +
'  localstack:\n' +
'    image: localstack/localstack:latest\n' +
'    ports: ["4566:4566"]\n' +
'    environment:\n' +
'      - SERVICES=s3,sqs,events,lambda,cloudfront,iam,logs\n' +
'      - DEBUG=1') +

    code('bash', 'wire up a pipeline locally',
'docker compose up -d\n' +
'\n' +
'export AWS_ENDPOINT_URL=http://localhost:4566\n' +
'export AWS_ACCESS_KEY_ID=test\n' +
'export AWS_SECRET_ACCESS_KEY=test\n' +
'export AWS_REGION=ap-southeast-1\n' +
'\n' +
'aws s3 mb s3://easyws-media\n' +
'aws events create-event-bus --name easyws-bus\n' +
'aws sqs create-queue --queue-name easyws-derivatives\n' +
'\n' +
'aws events put-rule \\\n' +
'  --name image-uploads \\\n' +
'  --event-bus-name easyws-bus \\\n' +
'  --event-pattern \'{"source":["easyws.api"],"detail-type":["upload.completed"],"detail":{"contentType":[{"prefix":"image/"}]}}\'\n' +
'\n' +
'aws events put-targets \\\n' +
'  --rule image-uploads --event-bus-name easyws-bus \\\n' +
'  --targets \'Id=q,Arn=arn:aws:sqs:ap-southeast-1:000000000000:easyws-derivatives\'') +

    code('bash', 'prove it end to end',
'aws events put-events --entries \'[{\n' +
'  "EventBusName":"easyws-bus",\n' +
'  "Source":"easyws.api",\n' +
'  "DetailType":"upload.completed",\n' +
'  "Detail":"{\\"projectId\\":\\"easyws-media\\",\\"key\\":\\"k\\",\\"contentType\\":\\"image/png\\",\\"size\\":100}"\n' +
'}]\'\n' +
'\n' +
'aws sqs receive-message \\\n' +
'  --queue-url http://localhost:4566/000000000000/easyws-derivatives') +

    annot([
      ['put-events then receive-message', 'If the message is there, your pattern is right. If not, it is wrong, and you found out in two seconds instead of two days.'],
      ['escaped Detail', 'A JSON string inside JSON. The escaping is annoying and it is also exactly what the API expects.']
    ]) +

    '<p>The server needs one extra line, because all clients are built in one place.</p>' +

    code('ts', 'server/src/lib/aws.ts',
'const awsConfig = {\n' +
'  region: env.awsRegion,\n' +
'  endpoint: process.env.AWS_ENDPOINT_URL,\n' +
'  forcePathStyle: !!process.env.AWS_ENDPOINT_URL,\n' +
'  credentials: {\n' +
'    accessKeyId: env.awsAccesskey,\n' +
'    secretAccessKey: env.awsSecretKey,\n' +
'  },\n' +
'};') +

    annot([
      ['endpoint', '<code>undefined</code> in production, so the SDK uses the real AWS endpoints. No branching required.'],
      ['forcePathStyle', 'LocalStack S3 needs path-style URLs. Harmless when the endpoint is unset.']
    ]) +

    note('warn', 'What LocalStack will not teach you',
      '<p>Visibility timeout races, ESM scaling, real IAM denials, EventBridge delivery retry, throttling. Excellent for wiring and shape, misleading for timing and permissions.</p>') +

    '<h2>5. Testing the failure paths deliberately</h2>' +

    table(['Failure', 'How to cause it on purpose'], [
      ['Poison message', 'Send a malformed body and confirm it reaches the DLQ in exactly <code>maxReceiveCount</code> attempts.'],
      ['Duplicate delivery', 'Send the same logical event twice with different message ids and assert exactly one side effect.'],
      ['Slow handler', 'Visibility timeout 5s, a 10s sleep, and watch the double processing.'],
      ['Dependency down', 'Point the worker at a bad endpoint and confirm errors classify as transient.'],
      ['Backlog', 'Publish 50 000 events and watch <code>ApproximateAgeOfOldestMessage</code> and ESM scaling.'],
      ['Target permission removed', 'Delete the queue resource policy and confirm the rule DLQ catches it.']
    ]) +

    code('bash', 'load generator',
'seq 1 50000 | xargs -P 20 -I{} aws events put-events --entries "[{\n' +
'  \\"EventBusName\\":\\"easyws-bus\\",\n' +
'  \\"Source\\":\\"easyws.api\\",\n' +
'  \\"DetailType\\":\\"upload.completed\\",\n' +
'  \\"Detail\\":\\"{\\\\\\"projectId\\\\\\":\\\\\\"easyws-media\\\\\\",\\\\\\"key\\\\\\":\\\\\\"load-{}\\\\\\",\\\\\\"contentType\\\\\\":\\\\\\"image/png\\\\\\",\\\\\\"size\\\\\\":1000}\\"\n' +
'}]"') +

    note('ok', 'Run the chaos drill once, before you need it',
      '<p>Disable an event source mapping during a load test and watch the queue absorb it. Re-enable and watch it drain. Doing that once, calmly, is what makes it an obvious move at 3am.</p>');
  }
});
