/* ============================================================
   Interactive widgets. Each chapter emits <div data-widget="name">
   and app.js calls WIDGETS.mountAll() after rendering.
   ============================================================ */

var WIDGETS = (function () {

  function h(html) {
    var d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstElementChild;
  }
  function q(root, sel) { return root.querySelector(sel); }
  function qa(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }

  function logger(box, max) {
    max = max || 90;
    return function (msg, cls) {
      var line = document.createElement('div');
      var t = new Date();
      line.innerHTML = '<span class="t">' + String(t.getSeconds()).padStart(2, '0') + '.' +
        String(Math.floor(t.getMilliseconds() / 100)) + '</span>' +
        '<span class="' + (cls || '') + '">' + msg + '</span>';
      box.appendChild(line);
      while (box.children.length > max) box.removeChild(box.firstChild);
      box.scrollTop = box.scrollHeight;
    };
  }

  var registry = {};

  /* =========================================================
     1. SQS queue simulator
     ========================================================= */
  registry['queue-sim'] = function (root) {
    root.innerHTML =
      '<div class="ctl-row">' +
        '<button class="btn primary" data-send>Send message</button>' +
        '<button class="btn" data-burst>Send 5</button>' +
        '<button class="btn" data-toggle>Start consumer</button>' +
        '<button class="btn ghost" data-reset>Reset</button>' +
      '</div>' +
      '<div class="ctl-row">' +
        '<label class="field">visibility timeout <input type="range" data-vis min="2" max="30" value="10"><span class="val" data-vis-v>10s</span></label>' +
        '<label class="field">processing time <input type="range" data-work min="1" max="30" value="4"><span class="val" data-work-v>4s</span></label>' +
        '<label class="field">failure rate <input type="range" data-fail min="0" max="100" step="10" value="20"><span class="val" data-fail-v>20%</span></label>' +
        '<label class="field">workers <input type="range" data-conc min="1" max="4" value="2"><span class="val" data-conc-v>2</span></label>' +
        '<label class="field">maxReceiveCount <input type="number" data-mrc min="1" max="10" value="3" style="width:56px"></label>' +
      '</div>' +
      '<div class="stage"><div class="lane">' +
        '<div class="lane-col"><div class="lane-head">producer</div><div data-prod></div></div>' +
        '<div class="lane-col mid"><div class="lane-head">queue · available / in flight</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
            '<div data-avail></div><div data-flight></div>' +
          '</div></div>' +
        '<div class="lane-col"><div class="lane-head">outcome</div><div data-out></div></div>' +
      '</div></div>' +
      '<div class="stat-row">' +
        '<div class="stat"><div class="k">clock</div><div class="v" data-clock>0s</div></div>' +
        '<div class="stat"><div class="k">available</div><div class="v" data-s-avail>0</div></div>' +
        '<div class="stat"><div class="k">in flight</div><div class="v warn" data-s-flight>0</div></div>' +
        '<div class="stat"><div class="k">deleted</div><div class="v ok" data-s-done>0</div></div>' +
        '<div class="stat"><div class="k">to DLQ</div><div class="v danger" data-s-dead>0</div></div>' +
        '<div class="stat"><div class="k">double-processed</div><div class="v danger" data-s-dup>0</div></div>' +
      '</div>' +
      '<div class="logbox" data-log></div>';

    var log = logger(q(root, '[data-log]'));
    var st, timer = null, running = false;

    function reset() {
      st = { t: 0, seq: 0, msgs: [], workers: [], done: 0, dead: 0, dup: 0 };
      render();
    }

    function cfg() {
      return {
        vis: +q(root, '[data-vis]').value,
        work: +q(root, '[data-work]').value,
        fail: +q(root, '[data-fail]').value,
        conc: +q(root, '[data-conc]').value,
        mrc: +q(root, '[data-mrc]').value
      };
    }

    function send(n) {
      for (var i = 0; i < (n || 1); i++) {
        st.seq++;
        st.msgs.push({ id: st.seq, state: 'available', rc: 0, vis: 0, processedBy: 0 });
        log('SendMessage msg-' + st.seq, 'info');
      }
      render();
    }

    function tick() {
      var c = cfg();
      st.t++;

      st.workers.forEach(function (w) { w.left--; });

      st.msgs.forEach(function (m) {
        if (m.state === 'inflight') {
          m.vis--;
          if (m.vis <= 0) {
            m.state = 'available';
            log('visibility expired, msg-' + m.id + ' visible again (receiveCount ' + m.rc + ')', 'warn');
          }
        }
      });

      var finished = st.workers.filter(function (w) { return w.left <= 0; });
      st.workers = st.workers.filter(function (w) { return w.left > 0; });
      finished.forEach(function (w) {
        var m = st.msgs.filter(function (x) { return x.id === w.id; })[0];
        if (!m) return;
        if (w.ok) {
          if (m.state === 'available') {
            st.dup++;
            log('worker finished msg-' + m.id + ' but its lease had expired: another worker may repeat the work', 'err');
          }
          m.state = 'done';
          st.done++;
          log('DeleteMessage msg-' + m.id, 'ok');
        } else {
          log('handler threw on msg-' + m.id + ': no delete, waiting for visibility timeout', 'err');
          if (m.state === 'inflight') m.vis = 0;
        }
      });

      st.msgs.forEach(function (m) {
        if (m.state === 'available' && m.rc >= c.mrc) {
          m.state = 'dead';
          st.dead++;
          log('receiveCount ' + m.rc + ' ≥ maxReceiveCount ' + c.mrc + ', msg-' + m.id + ' moved to DLQ', 'err');
        }
      });

      var free = c.conc - st.workers.length;
      if (free > 0) {
        st.msgs.filter(function (m) { return m.state === 'available'; }).slice(0, free).forEach(function (m) {
          m.rc++;
          m.state = 'inflight';
          m.vis = c.vis;
          m.processedBy++;
          var ok = Math.random() * 100 >= c.fail;
          st.workers.push({ id: m.id, left: c.work, ok: ok });
          log('ReceiveMessage msg-' + m.id + ' (attempt ' + m.rc + '), lease ' + c.vis + 's, work ' + c.work + 's');
        });
      }
      render();
    }

    function msgHtml(m, extra) {
      return '<div class="msg ' + extra + '">' +
        '<span>msg-' + m.id + '</span>' +
        (m.state === 'inflight' ? '<span class="timer">' + m.vis + 's</span>' : '') +
        '<span class="rc">rc ' + m.rc + '</span></div>';
    }

    function render() {
      var avail = st.msgs.filter(function (m) { return m.state === 'available'; });
      var fl = st.msgs.filter(function (m) { return m.state === 'inflight'; });
      var out = st.msgs.filter(function (m) { return m.state === 'done' || m.state === 'dead'; }).slice(-7);
      q(root, '[data-prod]').innerHTML = '<div style="font-family:var(--mono);font-size:11px;color:var(--fg-dim)">sent<br><span style="font-size:22px;color:var(--fg)">' + st.seq + '</span></div>';
      q(root, '[data-avail]').innerHTML = avail.slice(0, 8).map(function (m) { return msgHtml(m, ''); }).join('') || '<div style="color:var(--fg-dim);font-size:11px;font-family:var(--mono)">empty</div>';
      q(root, '[data-flight]').innerHTML = fl.map(function (m) { return msgHtml(m, 'inflight'); }).join('') || '<div style="color:var(--fg-dim);font-size:11px;font-family:var(--mono)">none</div>';
      q(root, '[data-out]').innerHTML = out.map(function (m) { return msgHtml(m, m.state === 'done' ? 'done' : 'dead'); }).join('');
      q(root, '[data-clock]').textContent = st.t + 's';
      q(root, '[data-s-avail]').textContent = avail.length;
      q(root, '[data-s-flight]').textContent = fl.length;
      q(root, '[data-s-done]').textContent = st.done;
      q(root, '[data-s-dead]').textContent = st.dead;
      q(root, '[data-s-dup]').textContent = st.dup;
    }

    q(root, '[data-send]').onclick = function () { send(1); };
    q(root, '[data-burst]').onclick = function () { send(5); };
    q(root, '[data-reset]').onclick = function () { reset(); log('queue purged', 'info'); };
    q(root, '[data-toggle]').onclick = function () {
      running = !running;
      this.textContent = running ? 'Pause consumer' : 'Start consumer';
      this.classList.toggle('primary', !running);
      if (running) timer = setInterval(tick, 500);
      else clearInterval(timer);
    };
    ['vis', 'work', 'fail', 'conc'].forEach(function (k) {
      var input = q(root, '[data-' + k + ']');
      var out = q(root, '[data-' + k + '-v]');
      input.oninput = function () {
        out.textContent = k === 'fail' ? input.value + '%' : (k === 'conc' ? input.value : input.value + 's');
      };
    });
    reset();
  };

  /* =========================================================
     2. Visibility timeout timeline
     ========================================================= */
  registry['visibility-timeline'] = function (root) {
    root.innerHTML =
      '<div class="ctl-row">' +
        '<label class="field">handler duration <input type="range" data-work min="1" max="60" value="18"><span class="val" data-work-v>18s</span></label>' +
        '<label class="field">visibility timeout <input type="range" data-vis min="1" max="60" value="30"><span class="val" data-vis-v>30s</span></label>' +
      '</div>' +
      '<div class="tl" data-tl></div>' +
      '<div class="verdict" data-verdict></div>';

    function draw() {
      var work = +q(root, '[data-work]').value;
      var vis = +q(root, '[data-vis]').value;
      q(root, '[data-work-v]').textContent = work + 's';
      q(root, '[data-vis-v]').textContent = vis + 's';
      var span = Math.max(work, vis) * 1.35 + 4;
      var tl = q(root, '[data-tl]');
      var pct = function (v) { return (v / span) * 100; };

      var html = '<div class="tl-axis"></div>';
      for (var t = 0; t <= span; t += Math.max(5, Math.round(span / 10 / 5) * 5)) {
        html += '<div class="tl-tick" style="left:' + pct(t) + '%"><span>' + t + 's</span></div>';
      }
      html += '<div class="tl-bar vis" style="left:0;width:' + pct(vis) + '%">visibility lease ' + vis + 's</div>';
      html += '<div class="tl-bar work" style="left:0;width:' + pct(work) + '%">handler ' + work + 's</div>';

      var safe = work < vis;
      if (!safe) {
        html += '<div class="tl-marker" style="left:' + pct(vis) + '%"><span>lease expires: redelivered here</span></div>';
        html += '<div class="tl-bar dup" style="left:' + pct(vis) + '%;width:' + pct(work) + '%">duplicate consumer starts the same message</div>';
      }
      tl.innerHTML = html;

      var v = q(root, '[data-verdict]');
      if (safe && vis >= work * 1.5) {
        v.className = 'verdict match';
        v.innerHTML = 'SAFE: lease is ' + (vis / work).toFixed(1) + '× the handler duration.' +
          '<span class="reason">Rule of thumb: visibility timeout ≥ 6× the p99 handler duration for Lambda consumers, and never below the function timeout.</span>';
      } else if (safe) {
        v.className = 'verdict err';
        v.innerHTML = 'TIGHT: only ' + (vis - work) + 's of headroom.' +
          '<span class="reason">One cold start, one retried AWS SDK call, one slow S3 GET, and this becomes a duplicate. Widen the lease or call ChangeMessageVisibility as a heartbeat.</span>';
      } else {
        v.className = 'verdict nomatch';
        v.innerHTML = 'BROKEN: the message becomes visible ' + (work - vis) + 's before the handler finishes.' +
          '<span class="reason">A second consumer picks it up and does the work again. Every attempt also increments receiveCount, so the message eventually lands in the DLQ despite never actually failing.</span>';
      }
    }
    qa(root, 'input[type=range]').forEach(function (i) { i.oninput = draw; });
    draw();
  };

  /* =========================================================
     3. EventBridge pattern matcher
     ========================================================= */
  function matchPattern(pattern, event, path, trace) {
    path = path || '';
    for (var key in pattern) {
      if (!Object.prototype.hasOwnProperty.call(pattern, key)) continue;
      var pv = pattern[key];
      var here = path ? path + '.' + key : key;

      if (key === '$or') {
        var any = pv.some(function (sub) { return matchPattern(sub, event, path, []); });
        if (!any) { trace.push('$or at ' + (path || '<root>') + ': no branch matched'); return false; }
        continue;
      }

      var ev = event ? event[key] : undefined;

      if (Array.isArray(pv)) {
        var vals = Array.isArray(ev) ? ev : [ev];
        var ok = pv.some(function (rule) {
          return vals.some(function (v) { return matchLeaf(rule, v, ev !== undefined); });
        });
        if (!ok) {
          trace.push('"' + here + '": ' + JSON.stringify(ev === undefined ? null : ev) + ' did not match ' + JSON.stringify(pv));
          return false;
        }
      } else if (pv && typeof pv === 'object') {
        if (ev === undefined || ev === null || typeof ev !== 'object') {
          trace.push('"' + here + '": event has no object at this path');
          return false;
        }
        if (!matchPattern(pv, ev, here, trace)) return false;
      } else {
        trace.push('"' + here + '": pattern leaves must be arrays or nested objects');
        return false;
      }
    }
    return true;
  }

  function matchLeaf(rule, value, present) {
    if (rule === null) return value === null;
    if (typeof rule !== 'object') return value === rule;

    if ('exists' in rule) return rule.exists ? present && value !== undefined : !present || value === undefined;
    if ('prefix' in rule) {
      if (typeof rule.prefix === 'object' && rule.prefix['equals-ignore-case'] != null) {
        return typeof value === 'string' && value.toLowerCase().indexOf(String(rule.prefix['equals-ignore-case']).toLowerCase()) === 0;
      }
      return typeof value === 'string' && value.indexOf(rule.prefix) === 0;
    }
    if ('suffix' in rule) {
      if (typeof rule.suffix === 'object' && rule.suffix['equals-ignore-case'] != null) {
        var sv = String(rule.suffix['equals-ignore-case']).toLowerCase();
        return typeof value === 'string' && value.toLowerCase().slice(-sv.length) === sv;
      }
      return typeof value === 'string' && value.slice(-rule.suffix.length) === rule.suffix;
    }
    if ('equals-ignore-case' in rule) {
      return typeof value === 'string' && value.toLowerCase() === String(rule['equals-ignore-case']).toLowerCase();
    }
    if ('wildcard' in rule) {
      var rx = new RegExp('^' + String(rule.wildcard).split('*').map(function (p) {
        return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('.*') + '$');
      return typeof value === 'string' && rx.test(value);
    }
    if ('anything-but' in rule) {
      var ab = rule['anything-but'];
      if (Array.isArray(ab)) return ab.indexOf(value) === -1;
      if (ab && typeof ab === 'object') {
        if (ab.prefix) return !(typeof value === 'string' && value.indexOf(ab.prefix) === 0);
        if (ab.suffix) return !(typeof value === 'string' && value.slice(-ab.suffix.length) === ab.suffix);
        if (ab.wildcard) return !matchLeaf({ wildcard: ab.wildcard }, value, present);
      }
      return value !== ab;
    }
    if ('numeric' in rule) {
      var n = rule.numeric;
      if (typeof value !== 'number') return false;
      for (var i = 0; i < n.length; i += 2) {
        var op = n[i], operand = n[i + 1];
        if (op === '=' && !(value === operand)) return false;
        if (op === '>' && !(value > operand)) return false;
        if (op === '>=' && !(value >= operand)) return false;
        if (op === '<' && !(value < operand)) return false;
        if (op === '<=' && !(value <= operand)) return false;
      }
      return true;
    }
    if ('cidr' in rule) {
      var parts = String(rule.cidr).split('/');
      var bits = +parts[1];
      var toInt = function (ip) {
        return ip.split('.').reduce(function (a, o) { return (a << 8) + (+o); }, 0) >>> 0;
      };
      if (typeof value !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(value)) return false;
      var mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (toInt(value) & mask) === (toInt(parts[0]) & mask);
    }
    return false;
  }

  var PRESETS = {
    's3-upload': {
      label: 'S3 object created',
      pattern: {
        "source": ["aws.s3"],
        "detail-type": ["Object Created"],
        "detail": { "bucket": { "name": ["easyws-media"] }, "object": { "key": [{ "suffix": ".png" }] } }
      },
      event: {
        "version": "0", "id": "b4e9…", "detail-type": "Object Created", "source": "aws.s3",
        "account": "123456789012", "time": "2026-07-27T09:15:02Z", "region": "ap-southeast-1",
        "resources": ["arn:aws:s3:::easyws-media"],
        "detail": {
          "version": "0",
          "bucket": { "name": "easyws-media" },
          "object": { "key": "5f2c…9a.png", "size": 482_112, "etag": "9b2cf…" },
          "reason": "PutObject"
        }
      }
    },
    'custom': {
      label: 'EasyWS custom event',
      pattern: {
        "source": ["easyws.api"],
        "detail-type": ["upload.completed"],
        "detail": { "contentType": [{ "prefix": "image/" }], "size": [{ "numeric": [">", 0, "<=", 26214400] }] }
      },
      event: {
        "source": "easyws.api", "detail-type": "upload.completed",
        "detail": {
          "projectId": "easyws-media", "key": "5f2c…9a", "contentType": "image/png",
          "size": 482112, "uploadedBy": "user_912"
        }
      }
    },
    'anything-but': {
      label: 'Exclude with anything-but',
      pattern: {
        "source": ["easyws.api"],
        "detail": {
          "contentType": [{ "anything-but": { "prefix": "video/" } }],
          "region": [{ "anything-but": ["us-east-1", "us-west-2"] }]
        }
      },
      event: {
        "source": "easyws.api", "detail-type": "upload.completed",
        "detail": { "contentType": "video/mp4", "region": "ap-southeast-1" }
      }
    },
    'exists-or': {
      label: '$or + exists',
      pattern: {
        "source": ["easyws.api"],
        "$or": [
          { "detail": { "quarantined": [{ "exists": true }] } },
          { "detail": { "size": [{ "numeric": [">", 26214400] }] } }
        ]
      },
      event: {
        "source": "easyws.api", "detail-type": "upload.completed",
        "detail": { "key": "big.mov", "size": 91223344 }
      }
    }
  };

  registry['pattern-matcher'] = function (root) {
    var presetBtns = Object.keys(PRESETS).map(function (k) {
      return '<button class="btn btn-sm" data-preset="' + k + '">' + PRESETS[k].label + '</button>';
    }).join('');
    root.innerHTML =
      '<div class="preset-row">' + presetBtns + '</div>' +
      '<div class="pg-grid">' +
        '<div class="pg-cell"><label>Rule event pattern</label><textarea data-pattern spellcheck="false"></textarea></div>' +
        '<div class="pg-cell"><label>Incoming event</label><textarea data-event spellcheck="false"></textarea></div>' +
      '</div>' +
      '<div class="verdict" data-verdict></div>';

    var pt = q(root, '[data-pattern]'), evt = q(root, '[data-event]'), v = q(root, '[data-verdict]');

    function load(key) {
      pt.value = JSON.stringify(PRESETS[key].pattern, null, 2);
      evt.value = JSON.stringify(PRESETS[key].event, null, 2).replace(/482_112/, '482112');
      run();
    }

    function run() {
      var p, e;
      try { p = JSON.parse(pt.value); } catch (err) {
        v.className = 'verdict err'; v.innerHTML = 'Pattern is not valid JSON<span class="reason">' + err.message + '</span>'; return;
      }
      try { e = JSON.parse(evt.value); } catch (err2) {
        v.className = 'verdict err'; v.innerHTML = 'Event is not valid JSON<span class="reason">' + err2.message + '</span>'; return;
      }
      var trace = [];
      var ok = matchPattern(p, e, '', trace);
      if (ok) {
        v.className = 'verdict match';
        v.innerHTML = 'MATCH: the rule fires and every target receives this event.' +
          '<span class="reason">Remember: matching is exact and case-sensitive by default, arrays in a pattern mean OR, and sibling keys mean AND.</span>';
      } else {
        v.className = 'verdict nomatch';
        v.innerHTML = 'NO MATCH: the event is silently dropped.' +
          '<span class="reason">First failing condition: ' + (trace[0] || 'unknown') + '</span>';
      }
    }

    qa(root, '[data-preset]').forEach(function (b) {
      b.onclick = function () { load(b.getAttribute('data-preset')); };
    });
    pt.oninput = run; evt.oninput = run;
    load('s3-upload');
  };

  /* =========================================================
     4. Fan-out animation
     ========================================================= */
  registry['fanout'] = function (root) {
    var TARGETS = [
      { id: 'thumb', name: 'derivatives-queue', rule: 'detail-type = upload.completed AND contentType prefix image/', test: function (e) { return e.type === 'upload.completed' && /^image\//.test(e.ct); } },
      { id: 'scan', name: 'scan-queue', rule: 'detail-type = upload.completed (all types)', test: function (e) { return e.type === 'upload.completed'; } },
      { id: 'cdn', name: 'cdn-queue.fifo', rule: 'upload.completed OR object.deleted', test: function (e) { return e.type === 'upload.completed' || e.type === 'object.deleted'; } },
      { id: 'audit', name: 'audit-queue', rule: 'source = easyws.api (catch-all)', test: function () { return true; } }
    ];
    var EVENTS = [
      { label: 'PNG uploaded', type: 'upload.completed', ct: 'image/png' },
      { label: 'MP4 uploaded', type: 'upload.completed', ct: 'video/mp4' },
      { label: 'Object deleted', type: 'object.deleted', ct: 'image/png' },
      { label: 'Bucket created', type: 'project.created', ct: 'n/a' }
    ];

    root.innerHTML =
      '<div class="ctl-row">' + EVENTS.map(function (e, i) {
        return '<button class="btn ' + (i === 0 ? 'primary' : '') + '" data-ev="' + i + '">Publish: ' + e.label + '</button>';
      }).join('') + '</div>' +
      '<div class="stage fan" data-fan></div>' +
      '<div class="logbox" data-log style="height:110px"></div>';

    var fan = q(root, '[data-fan]');
    var log = logger(q(root, '[data-log]'));

    function draw(active) {
      var s = SVG.open(700, 260);
      s += SVG.box(20, 100, 110, 56, { title: 'easyws.api', sub: 'PutEvents', color: 'var(--accent)' });
      s += SVG.box(200, 92, 110, 72, { title: 'easyws-bus', sub: '4 rules', color: 'var(--eb)' });
      s += SVG.arrow(130, 128, 198, 128, { color: 'var(--accent)', animate: true });
      TARGETS.forEach(function (t, i) {
        var y = 14 + i * 62;
        var hit = active && active.hits.indexOf(t.id) !== -1;
        var col = hit ? 'var(--sqs)' : 'var(--fg-dim)';
        s += SVG.queue(430, y, 170, 46, { title: t.name, color: col, slots: hit ? 4 : 1 });
        s += SVG.arrow(310, 128, 428, y + 23, {
          curve: true,
          color: hit ? 'var(--eb)' : 'var(--line)',
          animate: hit,
          dashed: !hit
        });
        if (active && !hit) {
          s += SVG.text(618, y + 28, 'filtered out', 'svg-sub');
        } else if (hit) {
          s += SVG.text(618, y + 28, 'delivered', 'svg-sub');
        }
      });
      s += SVG.close();
      fan.innerHTML = s;
    }

    qa(root, '[data-ev]').forEach(function (b) {
      b.onclick = function () {
        qa(root, '[data-ev]').forEach(function (x) { x.classList.remove('primary'); });
        b.classList.add('primary');
        var e = EVENTS[+b.getAttribute('data-ev')];
        var hits = TARGETS.filter(function (t) { return t.test(e); }).map(function (t) { return t.id; });
        log('PutEvents { "detail-type": "' + e.type + '", contentType: "' + e.ct + '" }', 'info');
        TARGETS.forEach(function (t) {
          var ok = hits.indexOf(t.id) !== -1;
          log((ok ? '[matched] ' : '[skipped] ') + t.name + ': ' + (ok ? 'rule matched, message enqueued' : 'pattern did not match'), ok ? 'ok' : '');
        });
        draw({ hits: hits });
      };
    });
    draw(null);
    qa(root, '[data-ev]')[0].click();
  };

  /* =========================================================
     5. Partial batch failure
     ========================================================= */
  registry['batch-failure'] = function (root) {
    var N = 10;
    var failing = { 3: true, 7: true };
    root.innerHTML =
      '<div class="ctl-row">' +
        '<label class="switch"><input type="checkbox" data-rbif checked> ReportBatchItemFailures enabled</label>' +
        '<button class="btn primary" data-run>Invoke handler</button>' +
        '<span class="field">click a record to toggle failure</span>' +
      '</div>' +
      '<div data-recs style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px"></div>' +
      '<div class="verdict" data-verdict></div>' +
      '<div class="logbox" data-log style="height:130px"></div>';

    var log = logger(q(root, '[data-log]'));

    function drawRecs(result) {
      var html = '';
      for (var i = 0; i < N; i++) {
        var cls = failing[i] ? 'dead' : '';
        if (result) cls = result.retried.indexOf(i) !== -1 ? 'dead' : 'done';
        html += '<div class="msg ' + cls + '" data-rec="' + i + '" style="cursor:pointer;min-width:76px">' +
          '<span>rec ' + i + '</span><span class="rc">' + (failing[i] ? 'fail' : 'ok') + '</span></div>';
      }
      q(root, '[data-recs]').innerHTML = html;
      qa(root, '[data-rec]').forEach(function (el) {
        el.onclick = function () {
          var i = +el.getAttribute('data-rec');
          failing[i] = !failing[i];
          drawRecs(null);
        };
      });
    }

    q(root, '[data-run]').onclick = function () {
      var rbif = q(root, '[data-rbif]').checked;
      var failed = [];
      for (var i = 0; i < N; i++) if (failing[i]) failed.push(i);
      var retried, v = q(root, '[data-verdict]');

      log('handler invoked with ' + N + ' records', 'info');
      failed.forEach(function (i) { log('record ' + i + ' threw', 'err'); });

      if (failed.length === 0) {
        retried = [];
        v.className = 'verdict match';
        v.innerHTML = 'All ' + N + ' records deleted from the queue.';
        log('batch complete: ESM deleted all ' + N + ' messages', 'ok');
      } else if (rbif) {
        retried = failed;
        v.className = 'verdict err';
        v.innerHTML = 'Returned <code>batchItemFailures</code> with ' + failed.length + ' identifiers. ' +
          (N - failed.length) + ' records deleted, ' + failed.length + ' redelivered.' +
          '<span class="reason">Return { batchItemFailures: [{ itemIdentifier: messageId }] } and the ESM only re-queues those messages. Set the CDK flag reportBatchItemFailures: true or the response is ignored.</span>';
        log('returned batchItemFailures: [' + failed.join(', ') + ']', 'warn');
        log('ESM deleted ' + (N - failed.length) + ' messages, left ' + failed.length + ' in flight', 'ok');
      } else {
        retried = [];
        for (var k = 0; k < N; k++) retried.push(k);
        v.className = 'verdict nomatch';
        v.innerHTML = 'The whole batch of ' + N + ' is redelivered because the invocation errored.' +
          '<span class="reason">The ' + (N - failed.length) + ' records that already succeeded run a second time. Without idempotent handlers, this is where duplicate thumbnails and double-charged invoices come from.</span>';
        log('invocation failed, entire batch returns to the queue after visibility timeout', 'err');
      }
      drawRecs({ retried: retried });
    };
    drawRecs(null);
  };

  /* =========================================================
     6. FIFO vs standard ordering
     ========================================================= */
  registry['fifo-order'] = function (root) {
    root.innerHTML =
      '<div class="ctl-row">' +
        '<label class="switch"><input type="checkbox" data-fifo checked> FIFO queue</label>' +
        '<label class="switch"><input type="checkbox" data-groups checked> two message groups (A / B)</label>' +
        '<button class="btn primary" data-run>Send 8 messages &amp; consume</button>' +
      '</div>' +
      '<div class="pg-grid">' +
        '<div><div class="lane-head">sent order</div><div data-sent></div></div>' +
        '<div><div class="lane-head">received order</div><div data-recv></div></div>' +
      '</div>' +
      '<div class="verdict" data-verdict></div>';

    function pill(m, cls) {
      return '<div class="msg ' + cls + '"><span>' + m.group + '·' + m.n + '</span>' +
        '<span class="rc">' + m.op + '</span></div>';
    }

    q(root, '[data-run]').onclick = function () {
      var fifo = q(root, '[data-fifo]').checked;
      var groups = q(root, '[data-groups]').checked;
      var sent = [];
      var counters = { A: 0, B: 0 };
      for (var i = 0; i < 8; i++) {
        var g = groups ? (i % 3 === 2 ? 'B' : 'A') : 'A';
        counters[g]++;
        sent.push({ group: g, n: counters[g], op: 'set v' + (i + 1) });
      }
      var recv = sent.slice();
      var verdict = q(root, '[data-verdict]');

      if (fifo) {
        verdict.className = 'verdict match';
        verdict.innerHTML = 'Order preserved inside each MessageGroupId' + (groups ? ', so A and B interleave but never reorder internally.' : '.') +
          '<span class="reason">A stalled message blocks only its own group. Choose a group key with high cardinality (the object key), never a constant, or you serialise the whole queue.</span>';
      } else {
        for (var j = recv.length - 1; j > 0; j--) {
          if (Math.random() < 0.45) {
            var k = Math.max(0, j - 1 - Math.floor(Math.random() * 2));
            var tmp = recv[j]; recv[j] = recv[k]; recv[k] = tmp;
          }
        }
        var dupIdx = Math.floor(Math.random() * recv.length);
        recv.splice(dupIdx + 1, 0, Object.assign({}, recv[dupIdx], { op: 'DUPLICATE' }));
        verdict.className = 'verdict nomatch';
        verdict.innerHTML = 'Standard queue: order is best-effort and duplicates are normal.' +
          '<span class="reason">If these were "set metadata" commands, the last write wins would be wrong. Either move to FIFO, or make the payload carry a version so the consumer can discard stale writes.</span>';
      }
      q(root, '[data-sent]').innerHTML = sent.map(function (m) { return pill(m, ''); }).join('');
      q(root, '[data-recv]').innerHTML = recv.map(function (m) {
        return pill(m, m.op === 'DUPLICATE' ? 'dead' : (fifo ? 'done' : 'inflight'));
      }).join('');
    };
    q(root, '[data-run]').click();
  };

  /* =========================================================
     7. Retry / backoff chart
     ========================================================= */
  registry['backoff'] = function (root) {
    root.innerHTML =
      '<div class="ctl-row">' +
        '<label class="field">strategy <select data-strat>' +
          '<option value="fixed">SQS fixed (visibility timeout)</option>' +
          '<option value="exp" selected>Exponential + jitter (DelaySeconds)</option>' +
          '<option value="eb">EventBridge target retry (24h)</option>' +
        '</select></label>' +
        '<label class="field">base <input type="range" data-base min="1" max="60" value="5"><span class="val" data-base-v>5s</span></label>' +
        '<label class="field">attempts <input type="range" data-att min="3" max="12" value="6"><span class="val" data-att-v>6</span></label>' +
      '</div>' +
      '<div data-chart></div>' +
      '<div class="verdict" data-verdict></div>';

    function draw() {
      var strat = q(root, '[data-strat]').value;
      var base = +q(root, '[data-base]').value;
      var att = +q(root, '[data-att]').value;
      q(root, '[data-base-v]').textContent = base + 's';
      q(root, '[data-att-v]').textContent = att;

      var delays = [], cum = 0, i;
      for (i = 0; i < att; i++) {
        var d;
        if (strat === 'fixed') d = base;
        else if (strat === 'exp') d = Math.min(900, Math.round(base * Math.pow(2, i) * (0.7 + Math.random() * 0.6)));
        else d = Math.min(3600, Math.round(Math.pow(2, i) * 1.1 * base));
        cum += d;
        delays.push({ d: d, cum: cum });
      }
      var max = Math.max.apply(null, delays.map(function (x) { return x.d; }));
      var W = 700, H = 210, pad = 34, bw = (W - pad * 2) / att;
      var s = SVG.open(W, H);
      s += '<line x1="' + pad + '" y1="' + (H - 30) + '" x2="' + (W - pad) + '" y2="' + (H - 30) + '" stroke="var(--line-strong)"/>';
      delays.forEach(function (x, idx) {
        var bh = Math.max(4, (x.d / max) * (H - 80));
        var bx = pad + idx * bw + bw * 0.18;
        var by = H - 30 - bh;
        s += '<rect x="' + bx + '" y="' + by + '" width="' + bw * 0.64 + '" height="' + bh + '" rx="4" fill="color-mix(in srgb, var(--accent) 45%, transparent)" stroke="var(--accent)"/>';
        s += SVG.text(bx + bw * 0.32, by - 6, fmt(x.d), 'svg-sub', 'middle');
        s += SVG.text(bx + bw * 0.32, H - 14, '#' + (idx + 1), 'svg-sub', 'middle');
      });
      s += SVG.close();
      q(root, '[data-chart]').innerHTML = '<div class="fig-frame">' + s + '</div>';

      var total = delays[delays.length - 1].cum;
      var v = q(root, '[data-verdict]');
      v.className = 'verdict';
      var msg = 'Total time before the message reaches the DLQ: <strong>' + fmt(total) + '</strong>.';
      if (strat === 'fixed') {
        msg += '<span class="reason">SQS has no native backoff: the retry gap is exactly your visibility timeout. A poison message with a 30s timeout and maxReceiveCount 5 burns 5 invocations in 2.5 minutes, which is fine, but a dependency outage with the same settings hammers the dependency 5× fast and then discards real work.</span>';
      } else if (strat === 'exp') {
        msg += '<span class="reason">Implement it yourself: on failure call ChangeMessageVisibility with a computed backoff based on ApproximateReceiveCount, with jitter so a batch of failures does not retry in lockstep.</span>';
      } else {
        msg += '<span class="reason">EventBridge retries target delivery with exponential backoff for up to 24h (or the maximumEventAge you set) and then sends the event to the rule\'s DLQ. That is delivery retry, not handler retry: if your Lambda succeeded but did the wrong thing, EventBridge sees success.</span>';
      }
      v.innerHTML = msg;
    }
    function fmt(sec) {
      if (sec < 60) return sec + 's';
      if (sec < 3600) return (sec / 60).toFixed(1) + 'm';
      return (sec / 3600).toFixed(1) + 'h';
    }
    qa(root, 'input, select').forEach(function (i) { i.oninput = draw; i.onchange = draw; });
    draw();
  };

  /* =========================================================
     8. Cost estimator
     ========================================================= */
  registry['cost'] = function (root) {
    root.innerHTML =
      '<div class="ctl-row">' +
        '<label class="field">uploads / month <input type="range" data-up min="1" max="500" value="50"><span class="val" data-up-v>50k</span></label>' +
        '<label class="field">consumers per upload <input type="range" data-cons min="1" max="8" value="4"><span class="val" data-cons-v>4</span></label>' +
        '<label class="field">avg handler ms <input type="range" data-ms min="50" max="5000" step="50" value="800"><span class="val" data-ms-v>800</span></label>' +
        '<label class="switch"><input type="checkbox" data-lp checked> long polling (20s)</label>' +
      '</div>' +
      '<div class="stat-row" data-out></div>' +
      '<div class="verdict" data-verdict></div>';

    function draw() {
      var uploads = +q(root, '[data-up]').value * 1000;
      var cons = +q(root, '[data-cons]').value;
      var ms = +q(root, '[data-ms]').value;
      var lp = q(root, '[data-lp]').checked;
      q(root, '[data-up-v]').textContent = (+q(root, '[data-up]').value) + 'k';
      q(root, '[data-cons-v]').textContent = cons;
      q(root, '[data-ms-v]').textContent = ms;

      var ebEvents = uploads;
      var ebCost = (ebEvents / 1e6) * 1.00;

      var sqsPayload = uploads * cons * 3;
      var idlePolls = lp ? (cons * (60 * 60 * 24 * 30 / 20) * 5) : (cons * (60 * 60 * 24 * 30) * 5);
      var sqsRequests = sqsPayload + idlePolls;
      var billable = Math.max(0, sqsRequests - 1e6);
      var sqsCost = (billable / 1e6) * 0.40;

      var invocations = uploads * cons;
      var gbSec = invocations * (ms / 1000) * 0.5;
      var lambdaCost = (invocations / 1e6) * 0.20 + gbSec * 0.0000166667;

      var total = ebCost + sqsCost + lambdaCost;
      q(root, '[data-out]').innerHTML =
        stat('EventBridge', '$' + ebCost.toFixed(2), '') +
        stat('SQS requests', '$' + sqsCost.toFixed(2), sqsCost > 5 ? 'warn' : '') +
        stat('Lambda', '$' + lambdaCost.toFixed(2), '') +
        stat('monthly total', '$' + total.toFixed(2), 'ok') +
        stat('SQS API calls', (sqsRequests / 1e6).toFixed(1) + 'M', idlePolls > sqsPayload ? 'danger' : '');

      var v = q(root, '[data-verdict]');
      v.className = 'verdict';
      if (!lp) {
        v.innerHTML = 'Short polling dominates the bill.' +
          '<span class="reason">Empty receives are billed like any other request. With ' + cons + ' consumers polling continuously you pay for ' +
          (idlePolls / 1e6).toFixed(0) + 'M requests a month that carry zero messages. Setting ReceiveMessageWaitTimeSeconds to 20 cuts that by 20×, and it lowers latency instead of raising it.</span>';
      } else {
        v.innerHTML = 'Indicative only: public on-demand US pricing, no free-tier beyond the SQS 1M requests, no data transfer.' +
          '<span class="reason">The shape is what matters: at this scale messaging is cents and compute is dollars. Optimise handler duration and batch size long before you optimise queue count.</span>';
      }
    }
    function stat(k, v, cls) {
      return '<div class="stat"><div class="k">' + k + '</div><div class="v ' + cls + '">' + v + '</div></div>';
    }
    qa(root, 'input').forEach(function (i) { i.oninput = draw; });
    draw();
  };

  /* =========================================================
     9. Event envelope explorer
     ========================================================= */
  registry['envelope'] = function (root) {
    var FIELDS = {
      version: 'Always "0" today. EventBridge reserves it for envelope evolution.',
      id: 'Unique per event, generated by EventBridge. Use it as your idempotency key when the producer does not supply one.',
      'detail-type': 'The name of the thing that happened. Your primary routing key. Use past tense: upload.completed, not upload.complete.',
      source: 'Who published it. AWS services use aws.<service>; yours should use a reverse-DNS-ish namespace like easyws.api. Never publish with a source starting with "aws.", which is rejected.',
      account: 'Publishing account id. Matters for cross-account buses.',
      time: 'When the event occurred, ISO-8601. Used by archive replay windows and by Scheduler.',
      region: 'Region of the bus.',
      resources: 'ARNs the event relates to. Optional but very useful for filtering and for audit trails.',
      detail: 'Your payload. EventBridge does not validate it unless you attach a schema. Keep it under 256 KB; put big blobs in S3 and pass the key.'
    };
    root.innerHTML =
      '<div class="pg-grid">' +
        '<div><div class="lane-head">event envelope (click a field)</div><div data-json style="font-family:var(--mono);font-size:12.4px;line-height:1.75"></div></div>' +
        '<div><div class="lane-head">what it means</div><div class="verdict" data-desc style="min-height:120px">Click any highlighted key on the left.</div></div>' +
      '</div>';

    var sample = {
      version: '"0"', id: '"7bf7a1f6-…"', 'detail-type': '"upload.completed"', source: '"easyws.api"',
      account: '"123456789012"', time: '"2026-07-27T09:15:02Z"', region: '"ap-southeast-1"',
      resources: '["arn:aws:s3:::easyws-media"]',
      detail: '{ "projectId": "easyws-media", "key": "5f2c…9a", "contentType": "image/png", "size": 482112 }'
    };
    var html = '<span class="tok-punc">{</span><br>';
    Object.keys(sample).forEach(function (k, i, arr) {
      html += '&nbsp;&nbsp;<span class="tok-key" data-f="' + k + '" style="cursor:pointer;text-decoration:underline dotted">"' + k + '"</span>' +
        '<span class="tok-punc">: </span><span class="tok-str">' + esc(sample[k]) + '</span>' +
        (i < arr.length - 1 ? '<span class="tok-punc">,</span>' : '') + '<br>';
    });
    html += '<span class="tok-punc">}</span>';
    q(root, '[data-json]').innerHTML = html;

    qa(root, '[data-f]').forEach(function (el) {
      el.onclick = function () {
        qa(root, '[data-f]').forEach(function (x) { x.style.background = ''; });
        el.style.background = 'color-mix(in srgb, var(--accent) 25%, transparent)';
        var k = el.getAttribute('data-f');
        q(root, '[data-desc]').innerHTML = '<strong style="color:var(--accent);font-family:var(--mono)">' + k + '</strong><span class="reason">' + FIELDS[k] + '</span>';
      };
    });
  };

  /* =========================================================
     10. Decision helper: which service?
     ========================================================= */
  registry['decider'] = function (root) {
    var Qs = [
      { q: 'Do multiple independent consumers need the same message?', a: ['Yes', 'No'] },
      { q: 'Do consumers need to route on payload content, not just topic name?', a: ['Yes', 'No'] },
      { q: 'Does the consumer need to control its own pace / buffer a spike?', a: ['Yes', 'No'] },
      { q: 'Is strict ordering per entity required?', a: ['Yes', 'No'] },
      { q: 'Do you need to replay history after a bug?', a: ['Yes', 'No'] }
    ];
    root.innerHTML = Qs.map(function (x, i) {
      return '<div class="q-item"><div class="q">' + x.q + '</div>' +
        x.a.map(function (a, j) { return '<button class="q-opt" data-i="' + i + '" data-v="' + (j === 0 ? 1 : 0) + '">' + a + '</button>'; }).join('') +
        '</div>';
    }).join('') + '<div class="verdict" data-verdict>Answer the questions for a recommendation.</div>';

    var ans = {};
    qa(root, '.q-opt').forEach(function (b) {
      b.onclick = function () {
        var i = b.getAttribute('data-i');
        qa(root, '.q-opt[data-i="' + i + '"]').forEach(function (x) { x.classList.remove('right'); });
        b.classList.add('right');
        ans[i] = +b.getAttribute('data-v');
        decide();
      };
    });
    function decide() {
      if (Object.keys(ans).length < 5) return;
      var parts = [];
      if (ans[0] || ans[1]) parts.push('<strong>EventBridge</strong> as the router: content-based rules, many targets, no producer changes when you add a consumer');
      if (ans[2]) parts.push('<strong>SQS</strong> between the router and each worker: buffering, retries, DLQ, and per-consumer failure isolation');
      if (ans[3]) parts.push('<strong>SQS FIFO</strong> with MessageGroupId set to the entity id');
      if (ans[4]) parts.push('<strong>EventBridge archive + replay</strong> on the bus (turn it on before you need it, since it is not retroactive)');
      if (!parts.length) parts.push('a direct call or a single <strong>SQS</strong> queue is enough: do not add a bus you do not need');
      q(root, '[data-verdict]').className = 'verdict match';
      q(root, '[data-verdict]').innerHTML = 'Suggested shape:<span class="reason">' + parts.join('<br>') + '</span>';
    }
  };

  /* =========================================================
     mounting
     ========================================================= */
  function mountAll(scope) {
    qa(scope, '[data-widget]').forEach(function (el) {
      if (el.getAttribute('data-mounted')) return;
      var name = el.getAttribute('data-widget');
      if (registry[name]) {
        try { registry[name](el); el.setAttribute('data-mounted', '1'); }
        catch (e) { el.innerHTML = '<div class="verdict err">widget "' + name + '" failed: ' + e.message + '</div>'; }
      }
    });
  }

  return { mountAll: mountAll, registry: registry, matchPattern: matchPattern };
})();
