/* ============================================================
   Minimal syntax highlighter + book registry + content helpers
   Loaded first: every other script depends on these globals.
   ============================================================ */

window.BOOK = {
  chapters: [],
  chapter: function (def) { this.chapters.push(def); }
};

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

var KEYWORDS = {
  ts: ['import','from','export','default','const','let','var','function','return','await','async','new','class','extends','implements','interface','type','enum','if','else','for','of','in','while','try','catch','finally','throw','switch','case','break','continue','this','super','typeof','instanceof','as','void','public','private','readonly','static','constructor','yield','satisfies','declare','namespace'],
  js: ['import','from','export','default','const','let','var','function','return','await','async','new','class','extends','if','else','for','of','in','while','try','catch','finally','throw','switch','case','break','continue','this','super','typeof','instanceof','yield'],
  json: ['true','false','null'],
  bash: ['export','cd','if','then','fi','for','do','done','echo','set','source','function'],
  yaml: ['true','false','null']
};

var LITERALS = ['true','false','null','undefined','NaN','Infinity'];

function highlight(src, lang) {
  lang = lang || 'ts';
  var kw = KEYWORDS[lang] || KEYWORDS.ts;
  var out = '';
  var i = 0;
  var n = src.length;

  function isIdentStart(c) { return /[A-Za-z_$@]/.test(c); }
  function isIdent(c) { return /[A-Za-z0-9_$-]/.test(c); }

  while (i < n) {
    var c = src[i];
    var two = src.substr(i, 2);

    if (two === '//' || ((lang === 'bash' || lang === 'yaml') && c === '#')) {
      var end = src.indexOf('\n', i);
      if (end === -1) end = n;
      out += '<span class="tok-com">' + esc(src.slice(i, end)) + '</span>';
      i = end;
      continue;
    }
    if (two === '/*') {
      var e2 = src.indexOf('*/', i + 2);
      e2 = e2 === -1 ? n : e2 + 2;
      out += '<span class="tok-com">' + esc(src.slice(i, e2)) + '</span>';
      i = e2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      var q = c, j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === q) { j++; break; }
        j++;
      }
      out += '<span class="tok-str">' + esc(src.slice(i, j)) + '</span>';
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) && !(i > 0 && isIdent(src[i - 1]))) {
      var k = i;
      while (k < n && /[0-9a-fx._]/i.test(src[k])) k++;
      out += '<span class="tok-num">' + esc(src.slice(i, k)) + '</span>';
      i = k;
      continue;
    }
    if (isIdentStart(c)) {
      var m = i + 1;
      while (m < n && isIdent(src[m])) m++;
      var word = src.slice(i, m);
      var next = src.slice(m).match(/^\s*/)[0].length + m;
      var cls;
      if (kw.indexOf(word) !== -1) cls = 'tok-key';
      else if (LITERALS.indexOf(word) !== -1) cls = 'tok-num';
      else if (src[next] === '(') cls = 'tok-fn';
      else if (/^[A-Z]/.test(word)) cls = 'tok-type';
      else if (src[next] === ':' && lang === 'json') cls = 'tok-prop';
      else cls = 'tok-prop';
      out += '<span class="' + cls + '">' + esc(word) + '</span>';
      i = m;
      continue;
    }
    if (/[{}()[\];,.:=+\-*/<>!?&|]/.test(c)) {
      out += '<span class="tok-punc">' + esc(c) + '</span>';
      i++;
      continue;
    }
    out += esc(c);
    i++;
  }
  return out;
}

/* Split highlighted HTML into lines, reopening spans that cross a newline. */
function splitLines(html) {
  var lines = html.split('\n');
  var open = [];
  return lines.map(function (line) {
    var prefix = open.map(function (c) { return '<span class="' + c + '">'; }).join('');
    var re = /<span class="([^"]+)">|<\/span>/g;
    var m;
    while ((m = re.exec(line))) {
      if (m[0] === '</span>') open.pop();
      else open.push(m[1]);
    }
    var suffix = open.map(function () { return '</span>'; }).join('');
    return '<span class="cl">' + prefix + line + suffix + '</span>';
  }).join('');
}

/* code(lang, filename, source) -> HTML block */
function code(lang, filename, source) {
  var body = String(source).replace(/^\n/, '').replace(/\s+$/, '');
  return '' +
    '<div class="code">' +
      '<div class="code-head">' +
        '<span class="dot"></span>' +
        '<span>' + esc(filename || '') + '</span>' +
        '<span class="lang">' + esc(lang) + '</span>' +
        '<button class="code-copy" data-wrap>wrap</button>' +
        '<button class="code-copy" data-copy>copy</button>' +
      '</div>' +
      '<pre><code>' + splitLines(highlight(body, lang)) + '</code></pre>' +
    '</div>';
}

/* annot(pairs[[label, text]]) -> explanation list, pairs with a code block */
function annot(pairs) {
  return '<ul class="annot">' + pairs.map(function (p) {
    return '<li><span class="an-key">' + esc(p[0]) + '</span><span>' + p[1] + '</span></li>';
  }).join('') + '</ul>';
}

/* note(kind, title, htmlBody) */
function note(kind, title, body) {
  return '<div class="note ' + kind + '"><div class="note-title">' + esc(title) + '</div>' + body + '</div>';
}

/* table(headers[], rows[][]): cells are raw HTML */
function table(headers, rows) {
  var h = headers.map(function (x) { return '<th>' + x + '</th>'; }).join('');
  var b = rows.map(function (r) {
    return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
  }).join('');
  return '<div class="table-wrap"><table><thead><tr>' + h + '</tr></thead><tbody>' + b + '</tbody></table></div>';
}

/* spec(pairs[[k,v]]) */
function spec(pairs) {
  return '<div class="spec">' + pairs.map(function (p) {
    return '<div class="spec-row"><div>' + p[0] + '</div><div>' + p[1] + '</div></div>';
  }).join('') + '</div>';
}

/* figure(svgOrHtml, caption) */
function figure(inner, caption) {
  return '<figure><div class="fig-frame">' + inner + '</div>' +
    (caption ? '<figcaption>' + caption + '</figcaption>' : '') + '</figure>';
}

/* quiz([{q, opts:[], answer:index, exp}]) */
function quiz(items) {
  return '<div class="quiz" data-quiz>' + items.map(function (it, qi) {
    var opts = it.opts.map(function (o, oi) {
      return '<button class="q-opt" data-q="' + qi + '" data-o="' + oi + '" data-correct="' + (oi === it.answer) + '">' + o + '</button>';
    }).join('');
    return '<div class="q-item"><div class="q">' + (qi + 1) + '. ' + it.q + '</div>' + opts +
      '<div class="q-exp">' + it.exp + '</div></div>';
  }).join('') + '</div>';
}

/* widget(title, pill, bodyHtml, footHtml) */
function widget(title, pill, body, foot) {
  return '<div class="widget">' +
    '<div class="widget-head"><div class="widget-title">' +
      (pill ? '<span class="pill">' + esc(pill) + '</span>' : '') + esc(title) +
    '</div></div>' +
    '<div class="widget-body">' + body + '</div>' +
    (foot ? '<div class="widget-foot">' + foot + '</div>' : '') +
  '</div>';
}

/* cards([{tag, tagClass, title, body}]) */
function cards(items) {
  return '<div class="cards">' + items.map(function (c) {
    return '<div class="card"><h5>' +
      (c.tag ? '<span class="tag ' + (c.tagClass || '') + '">' + esc(c.tag) + '</span>' : '') +
      c.title + '</h5><p>' + c.body + '</p></div>';
  }).join('') + '</div>';
}

/* steps([{t, d}]) */
function steps(items) {
  return '<ol class="steps">' + items.map(function (s) {
    return '<li><strong>' + s.t + '</strong>' + s.d + '</li>';
  }).join('') + '</ol>';
}
