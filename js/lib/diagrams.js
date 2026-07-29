/* ============================================================
   SVG diagram toolkit + the book's named diagrams
   ============================================================ */

var SVG = (function () {

  function open(w, h, extra) {
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'style="min-width:' + Math.min(w, 680) + 'px" role="img">' + defs() + (extra || '');
  }
  function close() { return '</svg>'; }

  function defs() {
    return '<defs>' +
      '<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor"/></marker>' +
      '<marker id="ah-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent)"/></marker>' +
      '<marker id="ah-d" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="var(--danger)"/></marker>' +
      '<marker id="ah-o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="var(--ok)"/></marker>' +
      '</defs>';
  }

  /* box(x,y,w,h,{title, sub, color, icon}) */
  function box(x, y, w, h, o) {
    o = o || {};
    var col = o.color || 'var(--line-strong)';
    var s = '<g>';
    s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10" ' +
         'fill="color-mix(in srgb, ' + col + ' 10%, var(--bg-3))" stroke="' + col + '" stroke-width="1.3"/>';
    var cy = y + h / 2;
    if (o.sub) {
      s += text(x + w / 2, cy - 4, o.title, 'svg-label', 'middle');
      s += text(x + w / 2, cy + 11, o.sub, 'svg-sub', 'middle');
    } else {
      s += text(x + w / 2, cy + 4, o.title, 'svg-label', 'middle');
    }
    if (o.badge) {
      s += '<rect x="' + (x + 8) + '" y="' + (y - 9) + '" width="' + (o.badge.length * 6.2 + 12) + '" height="17" rx="8" fill="var(--bg)" stroke="' + col + '"/>';
      s += '<text x="' + (x + 14) + '" y="' + (y + 3) + '" class="svg-sub" fill="' + col + '">' + o.badge + '</text>';
    }
    s += '</g>';
    return s;
  }

  function text(x, y, t, cls, anchor) {
    return '<text x="' + x + '" y="' + y + '" class="' + (cls || 'svg-label') + '" text-anchor="' + (anchor || 'start') + '">' + t + '</text>';
  }

  /* arrow(x1,y1,x2,y2,{label, color, dashed, animate, curve}) */
  function arrow(x1, y1, x2, y2, o) {
    o = o || {};
    var col = o.color || 'var(--line-strong)';
    var marker = o.color === 'var(--accent)' ? 'ah-a' : o.color === 'var(--danger)' ? 'ah-d' : o.color === 'var(--ok)' ? 'ah-o' : 'ah';
    var d;
    if (o.curve) {
      var mx = (x1 + x2) / 2;
      d = 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2;
    } else if (o.elbow) {
      var mid = o.elbow;
      d = 'M ' + x1 + ' ' + y1 + ' H ' + mid + ' V ' + y2 + ' H ' + x2;
    } else {
      d = 'M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2;
    }
    var cls = o.animate ? ' class="svg-flow"' : '';
    var style = 'stroke:' + col + ';fill:none;stroke-width:' + (o.width || 1.6) + ';color:' + col +
      (o.dashed && !o.animate ? ';stroke-dasharray:5 4' : '');
    var s = '<path d="' + d + '"' + cls + ' style="' + style + '" marker-end="url(#' + marker + ')"/>';
    if (o.label) {
      var lx = o.lx != null ? o.lx : (x1 + x2) / 2;
      var ly = o.ly != null ? o.ly : (y1 + y2) / 2 - 7;
      var wid = o.label.length * 5.6 + 10;
      s += '<rect x="' + (lx - wid / 2) + '" y="' + (ly - 10) + '" width="' + wid + '" height="15" rx="4" fill="var(--bg)" opacity="0.92"/>';
      s += text(lx, ly + 1, o.label, 'svg-sub', 'middle');
    }
    return s;
  }

  /* queue glyph: stacked message slots */
  function queue(x, y, w, h, o) {
    o = o || {};
    var col = o.color || 'var(--sqs)';
    var s = box(x, y, w, h, { title: o.title || 'Queue', sub: o.sub, color: col, badge: o.badge });
    var slots = o.slots == null ? 4 : o.slots;
    var sw = 9, gap = 4;
    var total = slots * (sw + gap) - gap;
    var sx = x + w / 2 - total / 2;
    for (var i = 0; i < slots; i++) {
      s += '<rect x="' + (sx + i * (sw + gap)) + '" y="' + (y + h - 17) + '" width="' + sw + '" height="9" rx="2" ' +
        'fill="' + col + '" opacity="' + (0.9 - i * 0.16) + '">' +
        '<animate attributeName="opacity" values="' + (0.9 - i * 0.16) + ';0.3;' + (0.9 - i * 0.16) + '" dur="2.2s" begin="' + (i * 0.22) + 's" repeatCount="indefinite"/>' +
        '</rect>';
    }
    return s;
  }

  function pill(x, y, label, col) {
    var w = label.length * 6.3 + 18;
    return '<g><rect x="' + x + '" y="' + y + '" width="' + w + '" height="20" rx="10" ' +
      'fill="color-mix(in srgb, ' + col + ' 16%, transparent)" stroke="' + col + '"/>' +
      '<text x="' + (x + w / 2) + '" y="' + (y + 14) + '" class="svg-sub" fill="' + col + '" text-anchor="middle">' + label + '</text></g>';
  }

  function dot(cx, cy, r, col, animPath, dur, delay) {
    var s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + col + '">';
    if (animPath) {
      s += '<animateMotion path="' + animPath + '" dur="' + (dur || 3) + 's" begin="' + (delay || 0) + 's" repeatCount="indefinite"/>';
      s += '<animate attributeName="opacity" values="0;1;1;0" dur="' + (dur || 3) + 's" begin="' + (delay || 0) + 's" repeatCount="indefinite"/>';
    }
    s += '</circle>';
    return s;
  }

  return { open: open, close: close, box: box, arrow: arrow, text: text, queue: queue, pill: pill, dot: dot };
})();


var DIA = {};

/* ---- Today: synchronous EasyWS upload ---- */
DIA.currentArch = function () {
  var s = SVG.open(760, 250);
  s += SVG.box(20, 90, 110, 60, { title: 'React client', sub: 'file-input.tsx', color: 'var(--accent)' });
  s += SVG.box(180, 90, 120, 60, { title: 'Hono server', sub: 'routes/s3.ts', color: 'var(--accent)' });
  s += SVG.box(360, 30, 110, 55, { title: 'S3', sub: 'PutObject', color: 'var(--s3)' });
  s += SVG.box(360, 105, 110, 55, { title: 'CloudFront', sub: 'buildUrl()', color: 'var(--accent-2)' });
  s += SVG.box(360, 180, 110, 55, { title: 'Thumbnails?', sub: 'not built', color: 'var(--fg-dim)' });
  s += SVG.box(540, 105, 120, 55, { title: 'HTTP 200', sub: '{ Key, Url }', color: 'var(--ok)' });

  s += SVG.arrow(130, 120, 178, 120, { label: 'POST multipart', animate: true, color: 'var(--accent)' });
  s += SVG.arrow(300, 110, 358, 62, { label: 'await', curve: true });
  s += SVG.arrow(300, 128, 358, 132, { label: 'await' });
  s += SVG.arrow(300, 140, 358, 205, { label: 'blocked', curve: true, color: 'var(--danger)', dashed: true });
  s += SVG.arrow(470, 132, 538, 132, { color: 'var(--ok)' });
  s += SVG.text(180, 225, 'Every extra step lengthens the request the user is waiting on', 'svg-sub');
  s += SVG.close();
  return figure(s, 'EasyWS today: the browser holds the connection open for the whole pipeline');
};

/* ---- Target: event-driven ---- */
DIA.targetArch = function () {
  var s = SVG.open(820, 340);
  s += SVG.box(14, 130, 100, 56, { title: 'Hono API', sub: 'POST /s3/…', color: 'var(--accent)' });
  s += SVG.box(150, 130, 100, 56, { title: 'S3 bucket', sub: 'object created', color: 'var(--s3)' });
  s += SVG.box(292, 122, 118, 72, { title: 'EventBridge', sub: 'easyws-bus', color: 'var(--eb)', badge: 'router' });

  s += SVG.queue(460, 20, 118, 58, { title: 'thumbnails-q', color: 'var(--sqs)', slots: 4 });
  s += SVG.queue(460, 105, 118, 58, { title: 'scan-q', color: 'var(--sqs)', slots: 3 });
  s += SVG.queue(460, 190, 118, 58, { title: 'invalidation-q', sub: 'FIFO', color: 'var(--sqs)', slots: 3 });
  s += SVG.queue(460, 272, 118, 52, { title: 'analytics-q', color: 'var(--sqs)', slots: 2 });

  s += SVG.box(640, 22, 108, 54, { title: 'Sharp λ', sub: 'resize', color: 'var(--lambda)' });
  s += SVG.box(640, 107, 108, 54, { title: 'Scanner λ', sub: 'clamav', color: 'var(--lambda)' });
  s += SVG.box(640, 192, 108, 54, { title: 'CDN λ', sub: 'createInvalidation', color: 'var(--lambda)' });
  s += SVG.box(640, 272, 108, 52, { title: 'Metrics λ', sub: 'aggregate', color: 'var(--lambda)' });

  s += SVG.arrow(114, 158, 148, 158, { animate: true, color: 'var(--accent)' });
  s += SVG.arrow(250, 158, 290, 158, { label: 'S3 to EB', animate: true, color: 'var(--eb)' });
  s += SVG.arrow(410, 150, 458, 49, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(410, 155, 458, 134, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(410, 163, 458, 219, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(410, 170, 458, 298, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(578, 49, 638, 49, { color: 'var(--lambda)' });
  s += SVG.arrow(578, 134, 638, 134, { color: 'var(--lambda)' });
  s += SVG.arrow(578, 219, 638, 219, { color: 'var(--lambda)' });
  s += SVG.arrow(578, 298, 638, 298, { color: 'var(--lambda)' });
  s += SVG.pill(292, 210, 'rules filter here', 'var(--eb)');
  s += SVG.close();
  return figure(s, 'Target: one event, four independent consumers, none of them in the request path');
};

/* ---- SQS anatomy ---- */
DIA.sqsAnatomy = function () {
  var s = SVG.open(780, 300);
  s += SVG.box(20, 110, 108, 60, { title: 'Producer', sub: 'SendMessage', color: 'var(--accent)' });
  s += '<rect x="178" y="60" width="300" height="170" rx="14" fill="var(--panel)" stroke="var(--sqs)" stroke-dasharray="5 4"/>';
  s += SVG.text(328, 82, 'SQS queue', 'svg-label', 'middle');
  s += SVG.box(200, 100, 118, 52, { title: 'Available', sub: 'ApproxNumberOfMessages', color: 'var(--sqs)' });
  s += SVG.box(338, 100, 118, 52, { title: 'In flight', sub: '…NotVisible', color: 'var(--warn)' });
  s += SVG.box(268, 168, 130, 46, { title: 'Delayed', sub: '…DelayedSeconds', color: 'var(--fg-dim)' });
  s += SVG.box(530, 60, 108, 52, { title: 'Consumer A', sub: 'ReceiveMessage', color: 'var(--accent-3)' });
  s += SVG.box(530, 130, 108, 52, { title: 'Consumer B', sub: 'long poll 20s', color: 'var(--accent-3)' });
  s += SVG.queue(530, 210, 108, 52, { title: 'DLQ', color: 'var(--danger)', slots: 2 });

  s += SVG.arrow(128, 130, 198, 126, { label: 'send', animate: true, color: 'var(--accent)' });
  s += SVG.arrow(318, 126, 336, 126, { label: 'receive', color: 'var(--warn)' });
  s += SVG.arrow(456, 118, 528, 88, { label: 'batch ≤10', curve: true, color: 'var(--accent-3)' });
  s += SVG.arrow(456, 132, 528, 156, { curve: true, color: 'var(--accent-3)' });
  s += SVG.arrow(528, 176, 458, 140, { label: 'DeleteMessage', curve: true, color: 'var(--ok)' });
  s += SVG.arrow(400, 200, 528, 232, { label: 'maxReceiveCount', curve: true, color: 'var(--danger)' });
  s += SVG.close();
  return figure(s, 'A queue is three logical buckets: available, in flight, delayed, plus a redrive edge');
};

/* ---- visibility timeout ---- */
DIA.visibilityStates = function () {
  var s = SVG.open(760, 190);
  var y = 60;
  s += SVG.box(20, y, 120, 56, { title: 'Stored', sub: 'visible', color: 'var(--sqs)' });
  s += SVG.box(200, y, 120, 56, { title: 'In flight', sub: 'timer running', color: 'var(--warn)' });
  s += SVG.box(390, y - 55, 120, 52, { title: 'Deleted', sub: 'success', color: 'var(--ok)' });
  s += SVG.box(390, y + 62, 120, 52, { title: 'Re-queued', sub: 'timeout / failure', color: 'var(--danger)' });
  s += SVG.box(590, y, 130, 56, { title: 'DLQ', sub: 'receiveCount > N', color: 'var(--danger)' });

  s += SVG.arrow(140, y + 28, 198, y + 28, { label: 'Receive' });
  s += SVG.arrow(320, y + 20, 388, y - 25, { label: 'Delete', curve: true, color: 'var(--ok)' });
  s += SVG.arrow(320, y + 40, 388, y + 88, { label: 'no Delete', curve: true, color: 'var(--danger)' });
  s += SVG.arrow(390, y + 114, 200, y + 130, { elbow: 300, color: 'var(--danger)', label: 'back to visible', ly: y + 145 });
  s += SVG.arrow(510, y + 88, 588, y + 40, { curve: true, color: 'var(--danger)' });
  s += SVG.close();
  return figure(s, 'Message state machine: the only exit from "in flight" you control is DeleteMessage');
};

/* ---- standard vs fifo ---- */
DIA.standardVsFifo = function () {
  var s = SVG.open(760, 250);
  s += SVG.text(20, 24, 'Standard queue: best-effort order, at-least-once', 'svg-label');
  var order = ['3', '1', '2', '2', '4'];
  for (var i = 0; i < order.length; i++) {
    var col = order[i] === '2' && i === 3 ? 'var(--danger)' : 'var(--sqs)';
    s += '<rect x="' + (30 + i * 62) + '" y="40" width="50" height="34" rx="7" fill="color-mix(in srgb,' + col + ' 18%, var(--bg-3))" stroke="' + col + '"/>';
    s += SVG.text(55 + i * 62, 62, 'msg ' + order[i], 'svg-sub', 'middle');
  }
  s += SVG.text(360, 62, 'out of order, plus one duplicate', 'svg-sub');
  s += SVG.pill(30, 84, 'unlimited throughput', 'var(--ok)');

  s += SVG.text(20, 148, 'FIFO queue: strict order per MessageGroupId, exactly-once processing', 'svg-label');
  var g = [['A', '1'], ['A', '2'], ['B', '1'], ['A', '3'], ['B', '2']];
  for (var j = 0; j < g.length; j++) {
    var c2 = g[j][0] === 'A' ? 'var(--accent)' : 'var(--accent-3)';
    s += '<rect x="' + (30 + j * 62) + '" y="164" width="50" height="34" rx="7" fill="color-mix(in srgb,' + c2 + ' 18%, var(--bg-3))" stroke="' + c2 + '"/>';
    s += SVG.text(55 + j * 62, 186, g[j][0] + '·' + g[j][1], 'svg-sub', 'middle');
  }
  s += SVG.text(360, 186, 'A and B interleave, each group stays ordered', 'svg-sub');
  s += SVG.pill(30, 208, '300 msg/s (3 000 batched) · high-throughput mode: 70 000+', 'var(--warn)');
  s += SVG.close();
  return figure(s, 'Ordering guarantees are per message group, not per queue');
};

/* ---- DLQ redrive ---- */
DIA.dlqRedrive = function () {
  var s = SVG.open(760, 260);
  s += SVG.queue(30, 100, 130, 60, { title: 'main queue', sub: 'maxReceiveCount 5', color: 'var(--sqs)' });
  s += SVG.box(220, 100, 120, 60, { title: 'Consumer', sub: 'throws', color: 'var(--lambda)' });
  s += SVG.queue(410, 100, 130, 60, { title: 'DLQ', sub: 'retention 14d', color: 'var(--danger)' });
  s += SVG.box(600, 100, 130, 60, { title: 'Human / redrive', sub: 'StartMessageMoveTask', color: 'var(--accent)' });

  s += SVG.arrow(160, 130, 218, 130, { label: 'receive #1..#5' });
  s += SVG.arrow(280, 100, 160, 78, { elbow: 220, label: 'no delete, retry', color: 'var(--warn)', ly: 66 });
  s += SVG.arrow(340, 130, 408, 130, { label: 'attempt 6', color: 'var(--danger)' });
  s += SVG.arrow(540, 130, 598, 130, { label: 'inspect', color: 'var(--accent)' });
  s += SVG.arrow(660, 160, 95, 168, { elbow: 660, label: 'redrive after fix', color: 'var(--ok)', lx: 380, ly: 200 });
  s += SVG.close();
  return figure(s, 'The DLQ is a parking lot, not a graveyard: redrive closes the loop');
};

/* ---- Lambda event source mapping ---- */
DIA.esm = function () {
  var s = SVG.open(780, 280);
  s += SVG.queue(30, 105, 120, 62, { title: 'SQS queue', color: 'var(--sqs)' });
  s += '<rect x="200" y="60" width="200" height="160" rx="12" fill="var(--panel)" stroke="var(--accent)" stroke-dasharray="5 4"/>';
  s += SVG.text(300, 82, 'Event source mapping', 'svg-label', 'middle');
  s += SVG.text(300, 98, 'AWS-managed poller fleet', 'svg-sub', 'middle');
  s += SVG.box(218, 110, 164, 40, { title: 'ReceiveMessage ×5', color: 'var(--accent)' });
  s += SVG.box(218, 162, 164, 44, { title: 'batch window / size', sub: 'scale by backlog', color: 'var(--accent)' });
  s += SVG.box(450, 60, 130, 50, { title: 'λ invocation', sub: 'records[0..n]', color: 'var(--lambda)' });
  s += SVG.box(450, 125, 130, 50, { title: 'λ invocation', sub: 'concurrent', color: 'var(--lambda)' });
  s += SVG.box(450, 190, 130, 50, { title: 'λ invocation', sub: '+60/min scaling', color: 'var(--lambda)' });
  s += SVG.box(640, 125, 118, 50, { title: 'DeleteMessage', sub: 'on success', color: 'var(--ok)' });

  s += SVG.arrow(150, 136, 216, 132, { animate: true, color: 'var(--sqs)' });
  s += SVG.arrow(400, 140, 448, 85, { curve: true, color: 'var(--lambda)' });
  s += SVG.arrow(400, 145, 448, 150, { color: 'var(--lambda)' });
  s += SVG.arrow(400, 150, 448, 215, { curve: true, color: 'var(--lambda)' });
  s += SVG.arrow(580, 150, 638, 150, { color: 'var(--ok)' });
  s += SVG.arrow(700, 175, 95, 185, { elbow: 700, color: 'var(--ok)', label: 'batch item failures stay', lx: 400, ly: 205 });
  s += SVG.close();
  return figure(s, 'You never call ReceiveMessage: the ESM polls, batches, invokes and deletes for you');
};

/* ---- EventBridge anatomy ---- */
DIA.ebAnatomy = function () {
  var s = SVG.open(800, 320);
  s += SVG.box(20, 30, 118, 48, { title: 'AWS services', sub: 'S3, CodePipeline…', color: 'var(--s3)' });
  s += SVG.box(20, 95, 118, 48, { title: 'Your apps', sub: 'PutEvents', color: 'var(--accent)' });
  s += SVG.box(20, 160, 118, 48, { title: 'SaaS partners', sub: 'Stripe, Auth0…', color: 'var(--accent-3)' });
  s += SVG.box(20, 225, 118, 48, { title: 'Scheduler', sub: 'cron / rate', color: 'var(--warn)' });

  s += '<rect x="200" y="26" width="180" height="256" rx="14" fill="var(--panel)" stroke="var(--eb)"/>';
  s += SVG.text(290, 50, 'Event bus', 'svg-label', 'middle');
  s += SVG.text(290, 65, 'easyws-bus', 'svg-sub', 'middle');
  s += SVG.box(218, 80, 144, 44, { title: 'Rule: media', sub: 'pattern match', color: 'var(--eb)' });
  s += SVG.box(218, 136, 144, 44, { title: 'Rule: audit', sub: 'catch-all', color: 'var(--eb)' });
  s += SVG.box(218, 192, 144, 44, { title: 'Rule: cdn', sub: 'prefix filter', color: 'var(--eb)' });
  s += SVG.box(218, 244, 144, 30, { title: 'Archive + replay', color: 'var(--fg-dim)' });

  s += SVG.queue(450, 40, 122, 50, { title: 'SQS', color: 'var(--sqs)', slots: 3 });
  s += SVG.box(450, 105, 122, 50, { title: 'Lambda', color: 'var(--lambda)' });
  s += SVG.box(450, 170, 122, 50, { title: 'Step Functions', color: 'var(--accent)' });
  s += SVG.box(450, 235, 122, 50, { title: 'API destination', sub: 'any HTTPS', color: 'var(--accent-3)' });

  s += SVG.box(640, 105, 130, 50, { title: 'Target DLQ', sub: 'delivery failures', color: 'var(--danger)' });

  s += SVG.arrow(138, 54, 198, 90, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(138, 119, 198, 120, { color: 'var(--eb)', animate: true });
  s += SVG.arrow(138, 184, 198, 160, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(138, 249, 198, 200, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(362, 102, 448, 65, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(362, 158, 448, 130, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(362, 214, 448, 195, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(362, 220, 448, 260, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(572, 130, 638, 130, { color: 'var(--danger)', dashed: true });
  s += SVG.close();
  return figure(s, 'EventBridge: many publishers, content-based rules, up to five targets per rule');
};

/* ---- SQS vs SNS vs EventBridge ---- */
DIA.compare = function () {
  var s = SVG.open(780, 300);
  function panel(x, title, col) {
    var o = '<rect x="' + x + '" y="20" width="230" height="260" rx="14" fill="var(--panel)" stroke="' + col + '"/>';
    o += SVG.text(x + 115, 46, title, 'svg-label', 'middle');
    return o;
  }
  s += panel(20, 'SQS: buffer', 'var(--sqs)');
  s += SVG.box(45, 70, 80, 40, { title: 'producer', color: 'var(--accent)' });
  s += SVG.queue(45, 140, 180, 46, { title: 'queue', color: 'var(--sqs)', slots: 4 });
  s += SVG.box(145, 70, 80, 40, { title: 'producer', color: 'var(--accent)' });
  s += SVG.box(95, 216, 80, 40, { title: 'consumer', color: 'var(--lambda)' });
  s += SVG.arrow(85, 110, 100, 138, { color: 'var(--sqs)' });
  s += SVG.arrow(185, 110, 170, 138, { color: 'var(--sqs)' });
  s += SVG.arrow(135, 186, 135, 214, { color: 'var(--lambda)' });
  s += SVG.text(135, 275, 'pull · one consumer wins · durable', 'svg-sub', 'middle');

  s += panel(275, 'SNS: broadcast', 'var(--accent)');
  s += SVG.box(330, 70, 120, 40, { title: 'topic', color: 'var(--accent)' });
  s += SVG.box(292, 150, 76, 38, { title: 'email', color: 'var(--fg-dim)' });
  s += SVG.box(380, 150, 76, 38, { title: 'sqs', color: 'var(--sqs)' });
  s += SVG.box(336, 210, 76, 38, { title: 'lambda', color: 'var(--lambda)' });
  s += SVG.arrow(370, 110, 330, 148, { color: 'var(--accent)' });
  s += SVG.arrow(400, 110, 415, 148, { color: 'var(--accent)' });
  s += SVG.arrow(390, 110, 374, 208, { color: 'var(--accent)', curve: true });
  s += SVG.text(390, 275, 'push · fan-out · attribute filters', 'svg-sub', 'middle');

  s += panel(530, 'EventBridge: router', 'var(--eb)');
  s += SVG.box(585, 70, 120, 40, { title: 'bus', color: 'var(--eb)' });
  s += SVG.box(552, 132, 90, 34, { title: 'rule A', color: 'var(--eb)' });
  s += SVG.box(652, 132, 90, 34, { title: 'rule B', color: 'var(--eb)' });
  s += SVG.box(552, 190, 90, 34, { title: 'target', color: 'var(--sqs)' });
  s += SVG.box(652, 190, 90, 34, { title: 'target', color: 'var(--lambda)' });
  s += SVG.arrow(620, 110, 597, 130, { color: 'var(--eb)' });
  s += SVG.arrow(668, 110, 697, 130, { color: 'var(--eb)' });
  s += SVG.arrow(597, 166, 597, 188, { color: 'var(--eb)' });
  s += SVG.arrow(697, 166, 697, 188, { color: 'var(--eb)' });
  s += SVG.text(645, 250, 'push · content-based routing', 'svg-sub', 'middle');
  s += SVG.text(645, 266, 'archive · replay · schema registry', 'svg-sub', 'middle');
  s += SVG.close();
  return figure(s, 'Buffer, broadcast, route: three different jobs that all move messages');
};

/* ---- Pipes ---- */
DIA.pipes = function () {
  var s = SVG.open(780, 190);
  s += SVG.queue(20, 65, 118, 58, { title: 'Source', sub: 'SQS / DDB / Kinesis', color: 'var(--sqs)' });
  s += SVG.box(180, 65, 110, 58, { title: 'Filter', sub: 'same syntax as EB', color: 'var(--eb)' });
  s += SVG.box(330, 65, 110, 58, { title: 'Enrich', sub: 'λ / API dest', color: 'var(--lambda)' });
  s += SVG.box(480, 65, 110, 58, { title: 'Transform', sub: 'input template', color: 'var(--accent-3)' });
  s += SVG.box(630, 65, 118, 58, { title: 'Target', sub: 'bus / SFN / …', color: 'var(--accent)' });
  s += SVG.arrow(138, 94, 178, 94, { animate: true, color: 'var(--accent)' });
  s += SVG.arrow(290, 94, 328, 94, { animate: true, color: 'var(--accent)' });
  s += SVG.arrow(440, 94, 478, 94, { animate: true, color: 'var(--accent)' });
  s += SVG.arrow(590, 94, 628, 94, { animate: true, color: 'var(--accent)' });
  s += SVG.text(390, 155, 'EventBridge Pipes replaces the glue Lambda you were about to write', 'svg-sub', 'middle');
  s += SVG.close();
  return figure(s, 'Pipes: source, filter, enrich, transform, target, with no code in the middle');
};

/* ---- Choreography vs orchestration ---- */
DIA.choreoVsOrch = function () {
  var s = SVG.open(780, 280);
  s += SVG.text(20, 26, 'Choreography: services react to events', 'svg-label');
  s += SVG.box(30, 46, 96, 42, { title: 'Upload', color: 'var(--accent)' });
  s += SVG.box(180, 46, 96, 42, { title: 'Scan', color: 'var(--accent-3)' });
  s += SVG.box(330, 46, 96, 42, { title: 'Thumbnail', color: 'var(--lambda)' });
  s += SVG.box(480, 46, 96, 42, { title: 'Publish', color: 'var(--ok)' });
  s += SVG.arrow(126, 67, 178, 67, { label: 'uploaded', color: 'var(--eb)' });
  s += SVG.arrow(276, 67, 328, 67, { label: 'scanned', color: 'var(--eb)' });
  s += SVG.arrow(426, 67, 478, 67, { label: 'resized', color: 'var(--eb)' });
  s += SVG.text(600, 72, 'no central owner', 'svg-sub');
  s += SVG.text(20, 112, 'Easy to extend · hard to answer "where is my upload?"', 'svg-sub');

  s += SVG.text(20, 170, 'Orchestration: a state machine owns the flow', 'svg-label');
  s += SVG.box(30, 190, 110, 56, { title: 'Step Functions', sub: 'workflow', color: 'var(--accent-2)' });
  s += SVG.box(230, 178, 96, 34, { title: 'Scan', color: 'var(--accent-3)' });
  s += SVG.box(230, 222, 96, 34, { title: 'Thumbnail', color: 'var(--lambda)' });
  s += SVG.box(400, 200, 96, 34, { title: 'Publish', color: 'var(--ok)' });
  s += SVG.arrow(140, 205, 228, 195, { color: 'var(--accent-2)' });
  s += SVG.arrow(140, 232, 228, 239, { color: 'var(--accent-2)' });
  s += SVG.arrow(326, 195, 398, 210, { color: 'var(--accent-2)' });
  s += SVG.arrow(326, 239, 398, 224, { color: 'var(--accent-2)' });
  s += SVG.text(530, 218, 'visible state, compensation, retries', 'svg-sub');
  s += SVG.close();
  return figure(s, 'Choreography scales teams; orchestration scales your ability to debug');
};

/* ---- Full EasyWS pipeline ---- */
DIA.easywsPipeline = function () {
  var s = SVG.open(840, 430);
  s += SVG.box(20, 20, 110, 50, { title: 'React client', color: 'var(--accent)' });
  s += SVG.box(20, 100, 110, 50, { title: 'Hono API', sub: 'PutObject', color: 'var(--accent)' });
  s += SVG.box(20, 180, 110, 50, { title: 'S3 bucket', sub: 'EventBridge on', color: 'var(--s3)' });
  s += SVG.box(190, 100, 118, 66, { title: 'easyws-bus', sub: 'custom bus', color: 'var(--eb)', badge: 'rules' });
  s += SVG.box(190, 200, 118, 44, { title: 'default bus', sub: 'aws.s3 events', color: 'var(--fg-dim)' });

  s += SVG.queue(360, 20, 126, 52, { title: 'derivatives.fifo', sub: 'group = key', color: 'var(--sqs)', slots: 3 });
  s += SVG.queue(360, 92, 126, 52, { title: 'scan-queue', color: 'var(--sqs)', slots: 4 });
  s += SVG.queue(360, 164, 126, 52, { title: 'cdn-queue.fifo', sub: 'batched purge', color: 'var(--sqs)', slots: 3 });
  s += SVG.queue(360, 236, 126, 52, { title: 'webhook-queue', color: 'var(--sqs)', slots: 2 });
  s += SVG.queue(360, 320, 126, 52, { title: 'shared-dlq', sub: 'alarms on depth', color: 'var(--danger)', slots: 2 });

  s += SVG.box(550, 20, 120, 52, { title: 'derivative λ', sub: 'sharp resize', color: 'var(--lambda)' });
  s += SVG.box(550, 92, 120, 52, { title: 'scan λ', sub: 'quarantine', color: 'var(--lambda)' });
  s += SVG.box(550, 164, 120, 52, { title: 'invalidate λ', sub: 'CloudFront', color: 'var(--lambda)' });
  s += SVG.box(550, 236, 120, 52, { title: 'webhook λ', sub: 'API destination', color: 'var(--lambda)' });
  s += SVG.box(720, 92, 110, 52, { title: 'S3 + DDB', sub: 'results', color: 'var(--s3)' });
  s += SVG.box(720, 320, 110, 52, { title: 'Alarm to SNS', sub: 'on-call', color: 'var(--danger)' });

  s += SVG.arrow(75, 70, 75, 98, { color: 'var(--accent)' });
  s += SVG.arrow(75, 150, 75, 178, { color: 'var(--accent)' });
  s += SVG.arrow(130, 200, 188, 214, { color: 'var(--s3)', label: 'Object Created', ly: 200 });
  s += SVG.arrow(249, 200, 249, 168, { color: 'var(--eb)', label: 'forward', lx: 288 });
  s += SVG.arrow(130, 125, 188, 128, { color: 'var(--accent)', label: 'PutEvents', ly: 118 });
  s += SVG.arrow(308, 120, 358, 46, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(308, 128, 358, 118, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(308, 136, 358, 190, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(308, 144, 358, 262, { curve: true, color: 'var(--eb)' });
  s += SVG.arrow(486, 46, 548, 46, { color: 'var(--lambda)' });
  s += SVG.arrow(486, 118, 548, 118, { color: 'var(--lambda)' });
  s += SVG.arrow(486, 190, 548, 190, { color: 'var(--lambda)' });
  s += SVG.arrow(486, 262, 548, 262, { color: 'var(--lambda)' });
  s += SVG.arrow(670, 118, 718, 118, { color: 'var(--s3)' });
  s += SVG.arrow(423, 288, 423, 318, { color: 'var(--danger)', label: 'redrive', lx: 462 });
  s += SVG.arrow(486, 346, 718, 346, { color: 'var(--danger)' });
  s += SVG.arrow(610, 72, 249, 92, { elbow: 610, color: 'var(--ok)', label: 'derivative.created back to bus', lx: 430, ly: 86 });
  s += SVG.close();
  return figure(s, 'The pipeline you will build in chapter 11, end to end');
};

/* ---- Idempotency ---- */
DIA.idempotency = function () {
  var s = SVG.open(760, 220);
  s += SVG.box(20, 80, 110, 54, { title: 'Duplicate', sub: 'same messageId', color: 'var(--warn)' });
  s += SVG.box(180, 80, 130, 54, { title: 'Idempotency key', sub: 'hash(bucket,key,etag)', color: 'var(--accent)' });
  s += SVG.box(365, 30, 130, 50, { title: 'DynamoDB', sub: 'conditional put', color: 'var(--s3)' });
  s += SVG.box(365, 140, 130, 50, { title: 'Already seen?', sub: 'skip + delete', color: 'var(--ok)' });
  s += SVG.box(560, 80, 150, 54, { title: 'Do the work once', sub: 'then mark COMPLETE', color: 'var(--ok)' });
  s += SVG.arrow(130, 107, 178, 107, {});
  s += SVG.arrow(310, 95, 363, 60, { curve: true, label: 'attribute_not_exists', color: 'var(--accent)' });
  s += SVG.arrow(310, 118, 363, 160, { curve: true, color: 'var(--warn)' });
  s += SVG.arrow(495, 55, 558, 95, { curve: true, color: 'var(--ok)' });
  s += SVG.arrow(495, 165, 640, 140, { curve: true, color: 'var(--fg-dim)', label: 'no-op', ly: 175 });
  s += SVG.close();
  return figure(s, 'At-least-once delivery is fine once the handler is idempotent');
};
