BOOK.chapter({
  id: 'delivery',
  num: 4,
  part: 'II · SQS in depth',
  title: 'Delivery semantics and idempotency',
  blurb: 'Why exactly-once delivery does not exist, what FIFO actually promises, and the three idempotency patterns that make at-least-once boring.',
  html: function () {
    return '' +

    '<h2>Why exactly-once delivery is impossible</h2>' +

    '<p>The work and the acknowledgement are two separate network calls. Everything follows from that.</p>' +

    code('ts', 'the gap, in four lines',
'const msg = await receive();\n' +
'await doWork(msg);\n' +
'\n' +
'await deleteMessage(msg.ReceiptHandle);') +

    annot([
      ['the gap', 'Between line 2 and line 4 the work is committed but SQS does not know.'],
      ['if line 4 is lost', 'SQS cannot tell that apart from a consumer that died before line 2.'],
      ['two choices', 'Redeliver (risk a duplicate) or drop (risk a loss). SQS standard queues redeliver.']
    ]) +

    figure(
      (function () {
        var s = SVG.open(760, 230);
        s += SVG.box(40, 90, 110, 56, { title: 'Consumer', color: 'var(--lambda)' });
        s += SVG.box(560, 90, 130, 56, { title: 'SQS', color: 'var(--sqs)' });
        s += SVG.arrow(560, 105, 152, 105, { label: 'ReceiveMessage', color: 'var(--accent)' });
        s += SVG.arrow(152, 128, 558, 128, { label: 'DeleteMessage (lost)', color: 'var(--danger)', dashed: true });
        s += SVG.box(280, 20, 200, 44, { title: 'Work already committed', sub: 'thumbnail written to S3', color: 'var(--ok)' });
        s += SVG.box(250, 170, 260, 44, { title: 'SQS sees no ack, redelivers', sub: 'consumer is not consulted', color: 'var(--warn)' });
        s += SVG.close();
        return s;
      })(),
      'The ack is a separate network call from the work: that gap is where duplicates live'
    ) +

    table(['Guarantee', 'Means', 'Where you get it'], [
      ['At-most-once', 'Delete before processing. Losses on crash.', 'Rarely what you want.'],
      ['At-least-once', 'Delete after processing. Duplicates on crash.', 'SQS standard, EventBridge, SNS, Lambda ESM. The ecosystem default.'],
      ['Exactly-once <em>delivery</em>', 'The broker promises one delivery, ever.', 'Nowhere. Not implementable across a network partition.'],
      ['Exactly-once <em>processing</em>', 'Duplicates may arrive, effects happen once.', 'SQS FIFO within its dedup window, and your idempotent handler.']
    ]) +

    note('ok', 'The reframe that makes this easy',
      '<p>Stop preventing duplicate delivery. Make it <em>uninteresting</em>. A handler that is safe to run twice turns the hardest problem in your stack into a non-event.</p>') +

    '<h2>What FIFO actually gives you</h2>' +

    spec([
      ['Dedup window', 'Five minutes, fixed. A duplicate at 5 minutes and 1 second is a new message.'],
      ['Dedup key', 'Your <code>MessageDeduplicationId</code>, or a SHA-256 of the body if <code>contentBasedDeduplication</code> is on.'],
      ['Scope', 'Per queue. It does <em>not</em> protect against your consumer processing the same message twice after a lease lapse.'],
      ['Ordering', 'Per <code>MessageGroupId</code> only. Across groups, none.'],
      ['Cost', '300 msg/s baseline, and head-of-line blocking within a group.']
    ]) +

    note('danger', 'Content-based deduplication is a trap',
      '<p>Two genuinely different events that produce identical JSON within five minutes are deduplicated, and one is silently lost. Put something unique in the body, or set <code>MessageDeduplicationId</code> yourself.</p>') +

    code('ts', 'server/src/lib/queue-fifo.ts',
'import { SendMessageCommand } from "@aws-sdk/client-sqs";\n' +
'import { createHash } from "crypto";\n' +
'import { sqsClient } from "./aws";\n' +
'\n' +
'export async function enqueueInvalidation(bucket: string, key: string, etag: string) {\n' +
'  const dedupId = createHash("sha256")\n' +
'    .update(bucket + "|" + key + "|" + etag)\n' +
'    .digest("hex");\n' +
'\n' +
'  await sqsClient.send(\n' +
'    new SendMessageCommand({\n' +
'      QueueUrl: process.env.CDN_QUEUE_URL,\n' +
'      MessageBody: JSON.stringify({ bucket, key, etag }),\n' +
'      MessageGroupId: bucket,\n' +
'      MessageDeduplicationId: dedupId,\n' +
'    })\n' +
'  );\n' +
'}') +

    annot([
      ['bucket|key|etag', 'The ETag pins the id to <em>this version</em> of the object.'],
      ['same bytes again', 'Same ETag, same dedup id, message dropped. Correct: re-invalidating identical content is a no-op.'],
      ['different bytes', 'New ETag, new dedup id, message delivered. The key encodes the business rule.']
    ]) +

    '<h2>Three idempotency patterns</h2>' +

    DIA.idempotency() +

    '<h3>1. Naturally idempotent operations</h3>' +

    '<p>The cheapest option, and available far more often than people assume.</p>' +

    table(['Not idempotent', 'Idempotent equivalent'], [
      ['<code>counter = counter + 1</code>', 'Insert one row per event id, count rows'],
      ['<code>PutObject(key: uuid())</code>', '<code>PutObject(key: deterministicKey(source))</code>'],
      ['Append to a list', 'Write to a keyed map'],
      ['<code>sendEmail()</code>', '<code>sendEmail()</code> guarded by a claim row'],
      ['<code>chargeCard(amount)</code>', '<code>chargeCard(amount, idempotencyKey)</code>']
    ]) +

    code('ts', 'server/src/workers/derivative.ts',
'function derivativeKey(key: string, size: number) {\n' +
'  return `thumbs/${key}/${size}.webp`;\n' +
'}\n' +
'\n' +
'await s3Client.send(\n' +
'  new PutObjectCommand({\n' +
'    Bucket: job.bucket,\n' +
'    Key: derivativeKey(job.key, 512),\n' +
'    Body: resized,\n' +
'    ContentType: "image/webp",\n' +
'  })\n' +
');') +

    annot([
      ['derivativeKey', 'Deterministic. The same input always produces the same output key.'],
      ['PutObject', 'Overwrites. Running twice writes identical bytes to the same place.'],
      ['cost of a duplicate', 'Wasted CPU. Nothing else. Design the key first and half the problem disappears.']
    ]) +

    '<h3>2. The claim table</h3>' +

    '<p>For effects that genuinely cannot repeat: a webhook, an email, a payment. Claim before you work, with a conditional write only one attempt can win.</p>' +

    code('ts', 'server/src/lib/idempotency.ts',
'import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";\n' +
'\n' +
'const ddb = new DynamoDBClient({});\n' +
'const TABLE = process.env.IDEMPOTENCY_TABLE!;\n' +
'const TTL_SECONDS = 60 * 60 * 24 * 7;\n' +
'const STALE_MS = 15 * 60 * 1000;\n' +
'\n' +
'export class AlreadyProcessed extends Error {}\n' +
'\n' +
'export async function claim(key: string) {\n' +
'  try {\n' +
'    await ddb.send(\n' +
'      new PutItemCommand({\n' +
'        TableName: TABLE,\n' +
'        Item: {\n' +
'          pk: { S: key },\n' +
'          status: { S: "IN_PROGRESS" },\n' +
'          startedAt: { N: String(Date.now()) },\n' +
'          ttl: { N: String(Math.floor(Date.now() / 1000) + TTL_SECONDS) },\n' +
'        },\n' +
'        ConditionExpression:\n' +
'          "attribute_not_exists(pk) OR (#s = :inprog AND startedAt < :stale)",\n' +
'        ExpressionAttributeNames: { "#s": "status" },\n' +
'        ExpressionAttributeValues: {\n' +
'          ":inprog": { S: "IN_PROGRESS" },\n' +
'          ":stale": { N: String(Date.now() - STALE_MS) },\n' +
'        },\n' +
'      })\n' +
'    );\n' +
'  } catch (err: any) {\n' +
'    if (err.name === "ConditionalCheckFailedException") throw new AlreadyProcessed(key);\n' +
'    throw err;\n' +
'  }\n' +
'}') +

    annot([
      ['attribute_not_exists(pk)', 'Nobody has claimed this key. The normal path.'],
      ['OR startedAt &lt; :stale', 'Someone claimed it more than 15 minutes ago and never finished. Take it over.'],
      ['ttl', 'DynamoDB deletes the row after a week, so the table does not grow forever.'],
      ['ConditionalCheckFailedException', 'Somebody else owns this work. Not an error: swallow it and delete the message.']
    ]) +

    code('ts', 'server/src/lib/idempotency.ts',
'export async function complete(key: string) {\n' +
'  await ddb.send(\n' +
'    new UpdateItemCommand({\n' +
'      TableName: TABLE,\n' +
'      Key: { pk: { S: key } },\n' +
'      UpdateExpression: "SET #s = :done, finishedAt = :now",\n' +
'      ExpressionAttributeNames: { "#s": "status" },\n' +
'      ExpressionAttributeValues: {\n' +
'        ":done": { S: "COMPLETE" },\n' +
'        ":now": { N: String(Date.now()) },\n' +
'      },\n' +
'    })\n' +
'  );\n' +
'}') +

    '<p>Put together, a webhook handler is nine lines:</p>' +

    code('ts', 'server/src/workers/webhook.ts',
'const key = `webhook#${job.tenantId}#${job.objectKey}#${job.etag}`;\n' +
'\n' +
'try {\n' +
'  await claim(key);\n' +
'} catch (err) {\n' +
'  if (err instanceof AlreadyProcessed) return;\n' +
'  throw err;\n' +
'}\n' +
'\n' +
'await fetch(job.webhookUrl, { method: "POST", body: JSON.stringify(job.payload) });\n' +
'await complete(key);') +

    note('warn', 'The stale-claim clause is not optional',
      '<p>A bare <code>attribute_not_exists(pk)</code> deadlocks the moment a consumer crashes mid-work: the claim exists forever, every retry is rejected, and the message reaches the DLQ having never been processed. Set the staleness window comfortably above your maximum handler duration.</p>') +

    '<h3>3. Versioned state</h3>' +

    '<p>When messages carry state updates and order is not guaranteed, let the store enforce the ordering instead of the queue.</p>' +

    code('ts', 'server/src/workers/apply-metadata.ts',
'try {\n' +
'  await ddb.send(\n' +
'    new UpdateItemCommand({\n' +
'      TableName: TABLE,\n' +
'      Key: { pk: { S: "asset#" + key } },\n' +
'      UpdateExpression: "SET meta = :m, version = :v",\n' +
'      ConditionExpression: "attribute_not_exists(version) OR version < :v",\n' +
'      ExpressionAttributeValues: {\n' +
'        ":m": { S: JSON.stringify(meta) },\n' +
'        ":v": { N: String(event.version) },\n' +
'      },\n' +
'    })\n' +
'  );\n' +
'} catch (err: any) {\n' +
'  if (err.name !== "ConditionalCheckFailedException") throw err;\n' +
'}') +

    annot([
      ['version &lt; :v', 'Apply only if this update is newer than what is stored.'],
      ['the catch', 'A failed condition means a newer update already landed. That is success. Swallow it and delete the message.'],
      ['what you bought', 'A standard queue is now safe for state updates, with no FIFO throughput ceiling.']
    ]) +

    '<h2>Choosing an idempotency key</h2>' +

    table(['Key source', 'Good when', 'Watch out for'], [
      ['SQS <code>MessageId</code>', 'Retries of the same message', 'A republished event gets a new id, so it does not cover producer duplicates'],
      ['EventBridge <code>id</code>', 'Same, at the bus level', 'Same caveat, and EventBridge can deliver an event twice'],
      ['<code>bucket + key + etag</code>', 'Almost always the right answer', 'Needs the producer to include enough identity in the payload'],
      ['Producer-generated UUID', 'Producer controls its retries', 'Only works if it reuses the id across its own retries']
    ]) +

    note('ok', 'Rule',
      '<p>Derive the key from <strong>what happened</strong>, not from <strong>how it was transported</strong>. Transport ids protect against transport duplicates only.</p>') +

    '<h2>Check yourself</h2>' +

    quiz([
      {
        q: 'A FIFO queue has contentBasedDeduplication enabled. Two users upload different files that both produce {"bucket":"media","action":"reindex"} within one minute. What happens?',
        opts: [
          'Both are queued',
          'The second is silently discarded',
          'The second goes to the DLQ',
          'SQS returns an error to the producer'
        ],
        answer: 1,
        exp: 'Identical bodies inside the 5 minute window hash to the same dedup id. SQS accepts the send with a 200 and drops the message. Silent loss.'
      },
      {
        q: 'Which idempotency key best protects a "send webhook to tenant" handler?',
        opts: [
          'The SQS MessageId',
          'A UUID generated inside the handler',
          'A hash of tenantId + eventType + objectKey + etag',
          'The current timestamp rounded to the minute'
        ],
        answer: 2,
        exp: 'It identifies the business event, so it also collapses duplicates from the producer republishing or EventBridge delivering twice. MessageId only covers the last hop.'
      },
      {
        q: 'Your claim table uses attribute_not_exists(pk) with no staleness clause. A consumer OOM-kills halfway through. What happens to that message?',
        opts: [
          'It is retried successfully',
          'Every retry is rejected as already claimed, it is never processed, and it ends up in the DLQ',
          'DynamoDB releases the claim automatically',
          'The visibility timeout clears the claim'
        ],
        answer: 1,
        exp: 'The claim outlives the process that made it. Include a staleness window, or write the claim with a short TTL and refresh it while working.'
      }
    ]);
  }
});
