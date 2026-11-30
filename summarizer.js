/* #NGXFlash post builder — facts only, written in the @TwitsByAloba / MintWise NGX style.
 *
 *   NGXFlash.build(text, meta) -> { full, compact, headline, kind, warnings }
 *
 * text: text extracted from the PDF (PDF.js).  meta: {company, ticker, title, date, cat, isin}
 * Every figure in a post comes from the document text. If a figure is not found, it is left out.
 */
(function (root) {
  'use strict';

  /* ---------------- text clean-up ---------------- */
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const MON = MONTHS.map(m => m.slice(0, 3));
  const MONTH_RE = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

  function squeezeNumbers(t) {
    // PDF.js often splits numbers: "N1 1. 60" -> "N11.60", "2 , 000,000" -> "2,000,000"
    const tok = t.split(' ');
    const out = [];
    for (const b of tok) {
      const a = out.length ? out[out.length - 1] : '';
      const aNum = /\d[.,]?$/.test(a) || /^(?:₦|N|NGN)$/.test(a), bNum = /^[.,]?\d/.test(b);
      const aRun = (a.match(/\d+$/) || [''])[0], bRun = (b.match(/^\d+/) || [''])[0];
      if (/^(?:₦|N|NGN)$/.test(a) && bNum) { out[out.length - 1] = a + b; continue; }
      // "November 10, 2026": never glue a day to the year that follows it
      if (/^\d{1,2},$/.test(a) && /^(?:19|20)\d\d\b/.test(b)) { out.push(b); continue; }
      if (aNum && bNum && (/[.,]$/.test(a) || /^[.,]/.test(b) || aRun.length === 1 || bRun.length === 1)) {
        // keep whole years apart: "2025 2026", "1. 2026"
        if (/^(?:19|20)\d\d$/.test(a) || /^(?:19|20)\d\d[.,]?$/.test(b) && !/[.,]$/.test(a)) { out.push(b); continue; }
        out[out.length - 1] = a + b; continue;
      }
      out.push(b);
    }
    return out.join(' ');
  }

  function clean(raw) {
    let t = String(raw || '')
      .replace(/--- Page \d+ ---/g, ' ')
      .replace(/[   ]/g, ' ')
      .replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/ﬃ/g, 'ffi')
      .replace(/[‐‑–—]/g, '-')
      .replace(/\s+/g, ' ').trim();
    // split years / days: "202 6" "20 2 6" -> 2026 ; "2 7 ," -> 27 ; "3 0 th" -> 30th
    // PDF.js splits words too: "D ecember", "Nov ember"
    MONTHS.forEach(mn => { t = t.replace(new RegExp('\\b' + mn.split('').join('\\s?') + '\\b', 'gi'), m => /\s/.test(m) ? mn : m); });
    t = t.replace(/([A-Za-z]),(?=[A-Za-z0-9])/g, '$1, ');
    t = t.replace(/\b(1|2)\s?(0|9)\s?(\d)\s?(\d)\b/g, (m, a, b, c, d) => a + b + c + d);
    t = t.replace(new RegExp('(' + MONTH_RE + ')\\.?\\s+(\\d)\\s(\\d)\\b', 'gi'), '$1 $2$3');
    t = t.replace(/\b(\d)\s(\d)\s?(st|nd|rd|th)\b/gi, '$1$2$3');
    t = t.replace(/\b(\d{1,3})\s(st|nd|rd|th)\b/gi, '$1$2');
    t = t.replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s+'s\b/g, "'s");
    t = t.replace(/\bs hares\b/gi, 'shares').replace(/\bShort - Term\b/g, 'Short-Term').replace(/\bNon - Executive\b/gi, 'Non-Executive');
    t = t.replace(/(\w) - (\w)/g, (m, a, b) => /\d/.test(a + b) ? m : a + '-' + b);
    t = t.replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty(?:-?\s?four)?|thirty|forty-?\s?eight)\s*\((\d+)\)/gi, '$1');
    t = squeezeNumbers(t);
    return t;
  }

  /* ---------------- formatting helpers ---------------- */
  function titleCase(s) {
    return String(s || '').replace(/\.$/, '').split(/\s+/).filter(Boolean).map(w => {
      if (/^plc\.?$/i.test(w)) return 'Plc';
      if ((/^[A-Z0-9&]{2,3}$/.test(w) || /^[BCDFGHJKLMNPQRSTVWXZ0-9&]{4,5}$/.test(w) || /^(IBTC|NREIT|NAHCO|NASCON|GTCO|UACN|MTNN|CHAMS|NCR|SUNU)$/.test(w)) && !/^(AND|OF|THE|FOR|OIL|GAS)$/.test(w)) return w;
      if (/^(and|of|the|for)$/i.test(w)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join(' ').replace(/^./, c => c.toUpperCase());
  }
  const num = s => Number(String(s).replace(/[,\s₦N]/g, ''));
  const naira = (n, dp) => '₦' + Number(n).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  function nairaPrice(v) { // ₦2.88, ₦50, ₦0.03
    const n = num(v);
    return '₦' + (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
  }
  function money(cur, amt, unit) {
    const u = (unit || '').toLowerCase();
    const map = { billion: 'bn', bn: 'bn', b: 'bn', million: 'm', m: 'm', mn: 'm', trillion: 'tn', tn: 'tn', t: 'tn' };
    const sym = /\$|usd/i.test(cur) ? '$' : /£|gbp/i.test(cur) ? '£' : '₦';
    const n = String(amt).replace(/\.$/, '');
    return sym + n + (map[u] || '');
  }

  // Parse a date written in any of the usual NGX ways; returns {d, m, y} or null
  function parseDate(s) {
    s = String(s || '');
    let m = s.match(new RegExp('(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?(' + MONTH_RE + ')\\.?,?\\s+(\\d{4})', 'i'));
    if (m) return { d: +m[1], m: monthIdx(m[2]), y: +m[3] };
    m = s.match(new RegExp('(' + MONTH_RE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', 'i'));
    if (m) return { d: +m[2], m: monthIdx(m[1]), y: +m[3] };
    m = s.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return { d: +m[1], m: +m[2] - 1, y: +m[3] };
    return null;
  }
  function monthIdx(name) { return MON.findIndex(x => name.toLowerCase().startsWith(x.toLowerCase())); }
  function fmtD(p) { return p && p.m >= 0 ? `${MON[p.m]} ${p.d}, ${p.y}` : ''; }           // Nov 30, 2026
  function fmtDealDate(p) { return p && p.m >= 0 ? `${p.d} ${MON[p.m]} ${p.y}` : ''; }       // 30 Nov 2026
  const DATE_SRC = '(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?' + MONTH_RE + '\\.?,?\\s+\\d{4}|' + MONTH_RE + '\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})';
  // find the first date that appears within `win` characters after a phrase matching `re`
  function dateAfter(t, re, win) {
    const rx = new RegExp('(?:' + re + ')[\\s\\S]{0,' + (win || 80) + '}?(' + DATE_SRC + ')', 'i');
    const m = t.match(rx);
    return m ? fmtD(parseDate(m[1])) : '';
  }
  const MONEY_SRC = '(₦|NGN|N|US\\$|USD|\\$|£|GBP)\\s?(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s?(billion|bn|million|mn|m|trillion|tn)\\b)?';

  function cut(s, n) {
    s = String(s || '').trim();
    if (s.length <= n) return s;
    let c = s.slice(0, n - 1);
    const sp = Math.max(c.lastIndexOf(', '), c.lastIndexOf('; '));
    if (sp > n * 0.6) c = c.slice(0, sp); else c = c.slice(0, c.lastIndexOf(' ') > 0 ? c.lastIndexOf(' ') : c.length);
    return c.replace(/[,;:\s]+$/, '') + '…';
  }
  const cap = s => String(s || '').replace(/^\s*[a-z]/, c => c.toUpperCase());
  const dot = s => /[.!?…)]$/.test(s) ? s : s + '.';

  /* ---------------- sentence tools ---------------- */
  const ABBR = /\b(?:Mr|Mrs|Ms|Dr|Prof|Engr|Hon|No|Nos|Plc|Ltd|Inc|St|Co|Rd|Ave|Messrs|Sen|Gen|Rtd|Arc|Pharm|Barr|Jr|Sr|i\.e|e\.g|viz|a\.m|p\.m|[A-Z])\.$/;
  function sentences(t) {
    const parts = t.split(/(?<=[.!?])\s+(?=[A-Z“"(₦0-9])/);
    const out = [];
    for (const p of parts) {
      if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += ' ' + p; else out.push(p);
    }
    return out.map(s => s.trim()).filter(Boolean);
  }
  const BOILER = /(e-?mail|telephone|tel:|fax|facsimile|www\.|https?:|P\.?\s?O\.?\s?Box|\bRC\s?\d|for further (inquiries|enquiries|information)|BY ORDER OF THE BOARD|company secretary|investors?['’]? relations?|dedicated investors|content classified|signed:|depicted by the image|yours faithfully|\bFRC\/)/i;

  function compress(s, company) {
    let x = ' ' + s + ' ';
    // drop letterhead / date line / ALL-CAPS headings that PDF text puts in front of the first sentence
    let hm, lastEnd = -1; const HEAD = /(?:RE:\s*)?\b[A-Z][A-Z0-9&'’(),.\-\/ ]{14,}[A-Z0-9)](?=\s+[A-Z][a-z]|\s+\d)/g;
    while ((hm = HEAD.exec(x)) && hm.index < 260) lastEnd = hm.index + hm[0].length;
    if (lastEnd > 0) x = ' ' + x.slice(lastEnd).replace(/^\s*\d{4},?\s*/, '');
    x = x.replace(new RegExp('^\\s*(?:[A-Z][A-Za-z.]+(?:\\s[A-Z][a-z]+)?,?\\s+(?:Nigeria\\s*[-,]?\\s*)?)?' + DATE_SRC + '\\.?\\s*,?\\s*', 'i'), ' ');
    x = x.replace(/\(\s*[“"‘'][^)]{0,80}?[”"’']\s*(?:or\s+(?:the\s+)?[“"‘'][^)]{0,40}?[”"’'])?\s*\)/g, ' ');   // ("the Company")
    x = x.replace(/\((?:the|hereinafter)[^)]{0,60}\)/gi, ' ');
    // "...hereby notifies NGX, its shareholders and the investing public of the appointment of Mr X" -> "Appointment of Mr X"
    const ofM = x.match(/\b(?:(?:we\s+)?(?:write|wish(?:es)?|would like)\s+to\s+)?(?:hereby\s+)?(?:notif(?:y|ies)|informs?|announces?)\b[^.]{0,160}?\bof\s+(?=the\s+(?:appointment|resignation|retirement|approval|completion|death|demise|passing|redeployment|exit|cessation|change|re-?designation|confirmation)\b)/i);
    if (ofM) x = ' ' + x.slice(ofM.index + ofM[0].length).replace(/^the\s+/i, '');
    x = x.replace(/(?:\b(?:we|I)\s+)?\b(?:hereby\s+)?(?:wishes|wish|would like|is pleased|are pleased|writes?)\s+to\s+(?:notify|inform|announce|advise)[^.]{0,160}?\bthat\b/i, ' ');
    x = x.replace(/\bhereby\s+(?:notifies|informs|announces|advises|wishes to inform)(?:\s+(?:to\s+)?(?:its|the|all)\b[^.]{0,140}?)?\s+that\b/i, ' ');
    x = x.replace(/\b(?:hereby\s+)?(?:notifies|informs|announces)\s+(?:to\s+)?(?:its|the|all)\b[^.]{0,140}?\bthat\b/i, ' ');
    x = x.replace(/\bIn (?:accordance|compliance) with [^,]{0,140},\s*/i, ' ');
    x = x.replace(/\bNOTICE IS HEREBY GIVEN that\b/i, ' ');
    x = x.replace(/^\s*(?:Consistent with|In line with|In keeping with|Pursuant to|As part of|Accordingly|Consequently|Furthermore|Additionally|In addition|Subsequently|Following this)\b[^,]{0,70},\s*/i, ' ');
    x = x.replace(/\b(?:Further to|Following) (?:our|its|the Company['’]s) (?:earlier |previous )?(?:announcement|notification|disclosure)[^,]{0,120},\s*/i, ' ');
    if (company) x = x.replace(new RegExp('^\\s*' + company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '\\.?\\s+its\\s+', 'i'), ' ');
    x = x.replace(/\bthe Company\b/g, company ? company : 'the Company');
    x = x.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
    return cap(x.replace(/^(?:[,;:]\s*)?(?:The Board of [^,]{2,60} (?:hereby )?)?/, ''));
  }

  function bestSentence(t, company, prefer) {
    const KEY = /(dividend|rights|buy ?back|suspen|delist|board|approv|appoint|resign|retire|merger|acqui|scheme|results?|profit|revenue|issue|offer|capital|shares|meeting|closed period|brand|logo|name|licen|unveil|complet|sign|agree|declar|recommend|transfer|dispos|elect|confirm)/gi;
    let best = null;
    sentences(t).forEach((s, i) => {
      if (s.length < 35 || BOILER.test(s)) return;
      if (/^(?:\d+\.\s)?To (?:lay|re-?elect|elect|authori[sz]e|approve|disclose|fix|consider|receive)/i.test(s)) return;
      let sc = (s.match(KEY) || []).length * 2 + (/\d/.test(s) ? 2 : 0) - i * 0.15;
      if (/hereby|pleased to|wishes to|notify|announce/i.test(s)) sc += 2;
      if (prefer && prefer.test(s)) sc += 6;
      if (s.length > 420) sc -= 4;
      if (!best || sc > best.sc) best = { s, sc };
    });
    return best ? cut(compress(best.s, company), 230) : '';
  }

  /* ---------------- kinds ---------------- */
  function detectKind(title, cat, t) {
    const T = (title || '').toUpperCase();
    if (cat === 'insider' || /DEALING|INSIDER/.test(T)) return 'dealing';
    if (/DELIST|SCHEME OF ARRANGEMENT|SCHEME CONSIDERATION/.test(T)) return 'delisting';
    if (/LIFTING OF (TRADING )?SUSPENSION|SUSPENSION LIFT|RESUMPTION OF TRADING/.test(T)) return 'resumption';
    if (/SUSPENSION/.test(T)) return 'suspension';
    if (/RIGHTS/.test(T)) return 'rights';
    if (/BUY ?BACK|OWN SHARES/.test(T)) return 'buyback';
    if (/DIVIDEND|CLOSURE OF REGISTER|BONUS/.test(T)) return 'dividend';
    if (/CLOSED PERIOD/.test(T)) return 'closed';
    if (/OUTCOME|RESOLUTION|RESULT OF (THE )?BOARD|BOARD (MEETING )?OUTCOME/.test(T)) return 'boardout';
    if (/NOTICE OF (A )?(MEETING OF THE )?BOARD|BOARD MEETING/.test(T)) return 'boardnotice';
    if (/\bAGM\b|\bEGM\b|GENERAL MEETING|COURT[- ]ORDERED/.test(T)) return 'agm';
    if (/FINANCIAL STATEMENT|RESULTS?\b|EARNINGS|UNAUDITED|AUDITED|QUARTER|\bQ[1-4]\b|\bH[12]\b|FULL YEAR|INVESTOR REPORT|MANAGEMENT ACCOUNT/.test(T)) return 'results';
    if (/APPOINT|RESIGN|RETIRE|CONFIRMATION|CESSATION|EXIT|DEMISE|CHANGE OF (DIRECTOR|MD|CEO|CHAIRMAN|COMPANY SECRETARY|GMD|AUDITOR)|\bGMD\b|\bCEO\b|DIRECTOR/.test(T)) return 'people';
    if (/BRAND|LOGO|NAME CHANGE|CHANGE OF NAME/.test(T)) return 'brand';
    if (/dividend of\s+(?:₦|N)/i.test(t)) return 'dividend';
    return 'generic';
  }

  const KIND_EMOJI = { delisting: '🏁', suspension: '🚫📈', resumption: '✅📈', rights: '📈', buyback: '🔁', dividend: '💰', closed: '🔒', boardout: '🏛️', boardnotice: '🗓️', agm: '👥', results: '📊', people: '👤', brand: '🎨', generic: '📋' };

  function registrar(t) {
    const m = t.match(/Registrars?\s*(?:,|:|is|are|-)?\s*((?:[A-Z][A-Za-z&'’]+\s){1,4}Registrars?(?:\s+(?:Limited|Ltd|Plc))?)/) ||
              t.match(/\b((?:[A-Z][A-Za-z&'’]+\s){1,3}Registrars?\s+(?:Limited|Ltd|Plc))/);
    return m ? m[1].trim() : '';
  }
  function perShare(t, near) {
    const m = t.match(new RegExp('(?:' + near + ')[^.]{0,80}?(?:₦|NGN|N)\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:k(?:obo)?\\s*)?(?:per|/|for each|for every)\\s*(?:ordinary\\s+)?(?:share|unit)', 'i')) ||
              t.match(new RegExp('(?:₦|NGN|N)\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:per|/)\\s*(?:ordinary\\s+)?(?:share|unit)[^.]{0,40}?(?:' + near + ')', 'i'));
    if (m) return nairaPrice(m[1]);
    const k = t.match(new RegExp('(?:' + near + ')[^.]{0,60}?(\\d{1,3})\\s*kobo\\s*(?:per|/)\\s*(?:ordinary\\s+)?share', 'i'));
    return k ? nairaPrice((+k[1] / 100).toFixed(2)) : '';
  }

  function analyse(kind, t, co, meta) {
    const facts = []; let head = '', ctx = [], generic = false;
    const F = (e, label, v) => { if (v) facts.push(`${e} ${label}: ${v}`); };

    if (kind === 'delisting') {
      const cons = perShare(t, 'Scheme Consideration|consideration|cash');
      const elig = dateAfter(t, 'Eligibility Date|Qualification Date|register of (?:members|shareholders)[^.]{0,40}?close of business on', 60) || dateAfter(t, 'close of business on', 10);
      const pay = dateAfter(t, '(?:disbursement|payment|e-?remittance)[^.]{0,120}?commence[sd]?(?: on)?', 40);
      const court = dateAfter(t, 'sanction of the (?:Federal )?(?:High )?Court', 40);
      const susp = dateAfter(t, 'suspension of trading[^.]{0,60}?effective', 10);
      const delisted = /delisted|delisting/i.test(t);
      head = (delisted ? 'Delisting from NGX under Scheme of Arrangement' : 'Scheme of Arrangement update') +
             (cons ? `; Scheme Consideration of ${cons}/share` + (pay ? ` payable from ${pay}` : '') : '');
      F('💰', 'Scheme Consideration', cons ? cons + '/share' : '');
      F('📅', 'Eligibility Date', elig);
      F('💳', 'Payment starts', pay);
      F('⚖️', 'Court sanction', court);
      F('🚫', 'Trading suspended', susp);
      if (/yet to mandate|update (?:their )?bank details|mandate/i.test(t)) {
        const r = registrar(t);
        ctx.push(`Shareholders without a mandated bank account should contact ${r || 'the Registrars'}.`);
      }
    }
    else if (kind === 'suspension' || kind === 'resumption') {
      const eff = dateAfter(t, kind === 'suspension' ? 'suspen[^.]{0,120}?(?:effective|with effect from|from|on)' : '(?:lift|resum|restor)[^.]{0,120}?(?:effective|with effect from|from|on)', 30);
      head = kind === 'suspension' ? `Trading in shares suspended on NGX${eff ? ' effective ' + eff : ''}` : `Trading in shares resumes on NGX${eff ? ' from ' + eff : ''}`;
      const ss = sentences(t).filter(s => !BOILER.test(s));
      const why = ss.map(s => s.match(/\b(?:This (?:follows|is (?:sequel|pursuant) to)|(?:pending|ahead of|following|due to|in view of|consequent upon|as a result of|owing to|for failure to))\b[^.]{8,220}/i)).find(Boolean);
      if (why) ctx.push(cap(dot(cut(compress(why[0].replace(/^This (?:follows|is (?:sequel|pursuant) to)\s+/i, 'Follows '), co), 190))));
      const aim = ss.map(s => s.match(/\bis (?:to enable|to allow|for)\b([^.]{8,200})/i)).find(Boolean);
      if (aim) ctx.push(cap(dot(cut('To' + (/^\s*to\b/i.test(aim[1]) ? aim[1].replace(/^\s*to/i, '') : ' enable' + aim[1]).replace(/\bthe Company,? and its Registrars\b/i, 'the Registrars').replace(/\bRegistrars determine\b/, 'Registrars to determine'), 170))));
    }
    else if (kind === 'dividend') {
      const typ = /\binterim\b/i.test(t) ? 'Interim' : /\bfinal\b/i.test(t) ? 'Final' : /\bspecial\b/i.test(t) ? 'Special' : '';
      const dps = perShare(t, 'dividend');
      const bonus = (t.match(/bonus[^.]{0,60}?(\d+)\s*(?:new\s+)?(?:ordinary\s+)?shares?\s+for\s+(?:every\s+)?(\d+)/i) || []);
      const fy = (t.match(/(?:financial )?year ended\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:[A-Za-z]+\s+)?(?:\d{1,2},?\s+)?(\d{4})/i) || t.match(/(?:half|period)[- ]year ended[^.]{0,20}?(\d{4})/i) || [])[1];
      const q = dateAfter(t, 'Qualification Date', 15) || dateAfter(t, 'register of (?:members|shareholders)[^.]{0,60}?close of business(?: on)?', 20);
      const cl = dateAfter(t, 'Closure of Register|register (?:of members )?will be closed(?: on)?|Register Closure', 25);
      const pay = dateAfter(t, 'Payment Date|(?:will be|shall be) paid(?: electronically)?(?: to [^.]{0,80}?)? on|payment[^.]{0,40}?(?:on|from)', 25);
      const agm = dateAfter(t, 'Annual General Meeting|\\bAGM\\b', 40);
      head = (dps ? `${typ ? typ + ' ' : ''}Dividend of ${dps} per share` : bonus[1] ? `Bonus of ${bonus[1]} for ${bonus[2]}` : 'Dividend / closure of register notice') + (fy ? ` (FY ${fy})` : '');
      if (dps && bonus[1]) F('🎁', 'Bonus', `${bonus[1]} new share(s) for every ${bonus[2]} held`);
      F('🔹', 'Dividend', dps ? dps + '/share' : '');
      F('🔹', 'Period', typ && fy ? `${typ.slice(0, 3).toUpperCase()} ${fy}` : '');
      F('📅', 'Qualification Date', q);
      F('📚', 'Closure of Register', cl);
      F('💳', 'Payment Date', pay);
      F('👥', 'AGM', agm);
      F('🏦', 'Registrar', registrar(t));
    }
    else if (kind === 'rights') {
      const amt = t.match(new RegExp(MONEY_SRC + '\\s+(?:\\w+\\s+)?rights issue', 'i')) || t.match(new RegExp('(?:gross proceeds|rights issue)[^.]{0,40}?' + MONEY_SRC, 'i')) || t.match(new RegExp('(?:raise|raising|size of|value of)[^.]{0,40}?' + MONEY_SRC, 'i'));
      const sh = t.match(/(\d[\d,.]*(?:\s?(?:billion|million))?)\s+(?:new\s+)?ordinary shares/i);
      const pr = perShare(t, 'at|price|offer');
      const ratio = t.match(/(\d+)\s+(?:new\s+)?(?:ordinary\s+)?shares?\s+for\s+(?:every\s+)?(\d+)\s+(?:existing\s+)?(?:ordinary\s+)?shares?/i) || t.match(/\b(\d+)[- ]for[- ](\d+)\b/i);
      const q = dateAfter(t, 'Qualification Date|close of business(?: on)?', 20);
      const open = dateAfter(t, '(?:Acceptance (?:List )?|offer |list )(?:opens|opening|open)[^.]{0,10}?(?:on)?', 25);
      const close = dateAfter(t, '(?:Acceptance (?:List )?|offer |list )(?:closes|closing|close)[^.]{0,10}?(?:on)?', 25);
      head = (amt ? money(amt[1], amt[2], amt[3]) + ' ' : '') + 'Rights Issue' + (sh ? ` of ${sh[1]} shares` : '') + (pr ? ` at ${pr}/share` : '') + (ratio ? ` (${ratio[1]}-for-${ratio[2]})` : '');
      F('💰', 'Size', amt ? money(amt[1], amt[2], amt[3]) : '');
      F('🔹', 'Price', pr ? pr + '/share' : '');
      F('🔹', 'Ratio', ratio ? `${ratio[1]} new for every ${ratio[2]} held` : '');
      F('📅', 'Qualification Date', q);
      F('🟢', 'Offer opens', open);
      F('🔴', 'Offer closes', close);
      if (!sh && !pr) { head = bestSentence(t, co, /rights issue/i) || head; generic = true; }
    }
    else if (kind === 'buyback') {
      const vol = t.match(/(?:number of (?:ordinary )?shares (?:purchased|bought|repurchased)|aggregate number of[^.]{0,30}?(?:purchased|bought))[^0-9]{0,20}(\d[\d,]{2,})/i) || t.match(/(?:purchased|bought|repurchased)\s+(\d[\d,]{2,})\s+(?:of its own\s+)?(?:ordinary\s+)?shares/i);
      const vwap = t.match(new RegExp('(?:volume[- ]weighted average price|average price)[^0-9₦$£]{0,40}?' + MONEY_SRC, 'i'));
      const max = t.match(new RegExp('(?:up to|maximum (?:aggregate )?(?:consideration|amount)|aggregate (?:amount|consideration) of)[^.]{0,30}?' + MONEY_SRC, 'i'));
      const pct = t.match(/up to\s+(\d+(?:\.\d+)?)\s*(?:%|per ?cent)\s+of\s+(?:its|the)\s+(?:issued\s+)?(?:share )?capital/i);
      const launching = /launch|commence|programme|program/i.test(meta.title || '') && !vol;
      head = launching ? 'Launches share buyback programme' + (pct ? ` (up to ${pct[1]}% of issued capital)` : '') :
             vol ? `Bought back ${vol[1]} own shares` + (vwap ? ` at avg ${money(vwap[1], vwap[2], vwap[3])}` : '') : (bestSentence(t, co, /buy ?back|own shares/i) || 'Share buyback update');
      F('🔹', 'Shares bought', !launching && vol ? vol[1] : '');
      F('💰', 'Avg price', !launching && vwap ? money(vwap[1], vwap[2], vwap[3]) : '');
      F('💰', 'Max size', max ? money(max[1], max[2], max[3]) : '');
      if (/cancel/i.test(t)) ctx.push(/to be cancelled|will be cancelled|for cancellation/i.test(t) ? 'Repurchased shares to be cancelled.' : '');
    }
    else if (kind === 'closed') {
      const start = dateAfter(t, 'closed period[^.]{0,80}?(?:commence|start|begin|effective)[^.]{0,20}?', 25);
      const till = (t.match(/closed period[^.]{0,200}?until\s+([^.]{5,160}?)(?:\s+(?:are|is|has been|have been)\s+(?:released|made public|published|filed)|\.)/i) || [])[1];
      const bm = dateAfter(t, 'meeting of the Board[^.]{0,60}?(?:will (?:be held|hold|take place)|scheduled|holds?)[^.]{0,20}?(?:on)?', 30);
      const purpose = (t.match(/(?:meeting of the Board|Board meeting)[^.]{0,160}?to consider\s+([^.]{5,140})/i) || [])[1];
      head = `Closed period ${start ? 'begins ' + start : 'in effect'}` + (till ? ` until ${cut(till.replace(/^the\s+/i, '').replace(/\s+of the Company/i, ''), 90)} ${/\b(results|statements|accounts)\b/i.test(till) ? 'are released' : ''}`.trimEnd() : '');
      F('🗓️', 'Board meeting', bm);
      if (purpose) ctx.push(cap(dot(cut('Board to consider ' + purpose.replace(/^the\s+/i, 'the '), 160))));
    }
    else if (kind === 'boardnotice') {
      const bm = dateAfter(t, '(?:meeting of (?:the )?Board|Board (?:of Directors )?meeting)', 240) || dateAfter(t, 'will (?:hold|be held|take place)', 200);
      const hybrid = /\bhybrid\b/i.test(t) ? 'Hybrid' : /\bvirtual(?:ly)?\b/i.test(t) ? 'Virtual' : '';
      const purpose = (t.match(/to consider(?: and(?: if thought fit,)? approve)?\s+([^.]{5,160})/i) || [])[1];
      head = `Board meeting${bm ? ' on ' + bm : ''}` + (purpose ? ` to consider ${cut(purpose.replace(/,?\s*amongst other.*$/i, ''), 110)}` : '');
      F('💻', 'Format', hybrid);
      if (/closed period/i.test(t)) { const s = dateAfter(t, 'closed period[^.]{0,60}?(?:commence|start|begin|effective|from)', 25); F('🔒', 'Closed period from', s); }
    }
    else if (kind === 'boardout') {
      const held = dateAfter(t, '(?:meeting[^.]{0,80}?held|held)[^.]{0,20}?on', 30);
      const items = [];
      const list = t.match(/(?:approved|resolved|ratified)(?: the following)?:\s*([\s\S]{5,600}?)(?:(?<!\b\d{1,2})\.\s+(?!The\b)[A-Z][a-z]+\s+[A-Z]|\s+(?:Signed|Dated|BY ORDER)|$)/i);
      if (list) (' ' + list[1].replace(/;\s*and\s+/gi, '; ')).split(/(?:^|\s|;)\s*(?:\d{1,2}\.|\([a-z]\)|\([ivx]+\))\s+|;\s*/i).map(x => x.replace(/^(?:and\s+)?(?:the\s+)?(?:Company['’]s|Bank['’]s|Group['’]s)\s+/i, '').replace(/[;,.]+$/, '').replace(/\s*;?\s*and$/i, '').trim()).filter(x => x.length > 3 && x.length < 160).forEach(x => items.push(cap(x)));
      if (!items.length) { const m = t.match(/(?:^|\.\s)(?:The\s+)?([A-Z][^.]{5,170}?),?\s+(?:amongst other (?:matters|things),?\s+)?(?:was|were)\s+(?:duly\s+)?(?:considered and\s+)?approved/); if (m) items.push(cap(m[1].replace(/,?\s*amongst other (?:matters|things)$/i, ''))); }
      if (!items.length) sentences(t).filter(s => /(approv|declar|recommend|resolv|ratif|appoint)/i.test(s) && !BOILER.test(s)).slice(0, 2).forEach(s => items.push(cut(compress(s, co), 170)));
      const filed = dateAfter(t, '(?:will be |shall be )?(?:filed|submitted|published|released)[^.]{0,40}?(?:on|by)', 20);
      const joined = items.map(x => x.replace(/\.$/, '')).join(' and ');
      if (items.length && items.length <= 3 && joined.length <= 150) head = `Board approved ${joined.replace(/^(?:The|Approved)\s+/i, '')}` + (held ? ` (meeting of ${held})` : '');
      else { head = 'Board meeting' + (held ? ` of ${held}` : '') + (items.length ? ' approved:' : ' held'); items.forEach(x => facts.push('✅ ' + cut(x.replace(/\.$/, ''), 120))); }
      if (!items.length) generic = true;
      F('📤', 'Filing with NGX', filed);
      if (/closed period[^.]{0,80}?(?:subsist|remain|continue|until)/i.test(t)) { const m = t.match(/closed period[^.]{0,80}?(?:subsist|remain|continue)[^.]{0,10}?until\s+([^.]{5,120})/i); if (m) ctx.push(cap(dot('Closed period stays until ' + cut(m[1].replace(/twenty-?\s?four\s*\(24\)/i, '24'), 100)))); }
    }
    else if (kind === 'agm') {
      const ord = (t.match(/(\d{1,3}(?:st|nd|rd|th))\s+(Annual|Extraordinary)/i) || []);
      const type = /extraordinary/i.test(meta.title + ' ' + t.slice(0, 300)) ? 'EGM' : /court[- ]ordered/i.test(meta.title + ' ' + t.slice(0, 300)) ? 'Court-Ordered Meeting' : 'AGM';
      const when = dateAfter(t, '(?:General Meeting|Meeting)[^.]{0,200}?(?:on|holding|hold)', 20) || dateAfter(t, 'will (?:hold|be held|take place)', 200);
      const tm = t.match(/\bat\s+(\d{1,2})(?:[.:](\d{2}))?\s?(a\.?\s?m|p\.?\s?m|noon)\.?/i);
      const time = tm ? `${tm[1]}:${tm[2] || '00'}${/noon/i.test(tm[3]) ? 'pm' : tm[3].replace(/[.\s]/g, '').toLowerCase()}` : '';
      let venue = (t.match(/(?:take place|be held|hold|holding)\s+(?:at|in)\s+(?:the\s+)?([^,]{3,60}(?:,[^,]{2,40}){0,6}?)\s*,?\s+on\b/i) || [])[1] ||
                    (t.match(/\bon\s+[^.]{6,40}?\d{4},?\s+at\s+[^,]{3,12}?(?:a\.?m\.?|p\.?m\.?),?\s+at\s+(?:the\s+)?([^,.]{3,60})/i) || [])[1];
      if (venue) { const seg = venue.split(/\s*,\s*/).filter(Boolean); if (seg.length > 2) venue = seg[0] + ', ' + seg[seg.length - 1]; }
      const dps = perShare(t, 'dividend');
      const virtual = /virtual|hybrid|zoom|livestream|live stream/i.test(t);
      head = `${ord[1] ? ord[1] + ' ' : ''}${type}${when ? ' on ' + when : ''}${time ? ', ' + time : ''}`;
      F('📍', 'Venue', venue ? cut(venue.replace(/\s+,/g, ','), 70) : '');
      F('💻', 'Format', virtual ? (/hybrid/i.test(t) ? 'Hybrid' : venue ? 'In person + live stream' : 'Virtual') : '');
      F('💰', 'Dividend to be proposed', dps ? dps + '/share' : '');
      const fs = (t.match(new RegExp('Financial Statements for the (?:financial )?year ended\\s+(?:the\\s+)?(' + DATE_SRC + ')', 'i')) || [])[1];
      F('📊', 'Accounts', fs ? 'year ended ' + (fmtD(parseDate(fs)) || fs) : '');
      const appts = (t.match(/appointments? of the following Director\s?s?\s*:?\s*([\s\S]{10,400}?)\s+\d+\.\s/i) || [])[1];
      if (appts) {
        const names = appts.split(/\([a-z]\)/).slice(appts.trim().startsWith('(') ? 0 : 1).map(x => x.trim()).filter(Boolean).map(x => x.replace(/\s+as\s+(?:the\s+|an?\s+)?/i, ' — ').replace(/\s*\/\s*/g, '/'));
        if (names.length) ctx.push('Director appointments for approval: ' + names.map(n => cut(n, 70)).join('; ') + '.');
      }
    }
    else if (kind === 'results') {
      const pe = dateAfter(t, '(?:period|year|quarter|months) ended', 12);
      const T = (meta.title || '').toUpperCase();
      const per = /QUARTER\s*(\d)|\bQ([1-4])\b/.exec(T); const half = /\bH([12])\b|HALF[- ]YEAR/.exec(T);
      const label = per ? `Q${per[1] || per[2]}` : half ? 'H' + (half[1] || '1') : /FULL[- ]YEAR|\bFY\b|ANNUAL|AUDITED/.test(T) && !/UNAUDITED/.test(T) ? 'Full-year' : '';
      const audited = /UNAUDITED/.test(T) || /unaudited/i.test(t.slice(0, 800)) ? 'unaudited ' : /AUDITED/.test(T) ? 'audited ' : '';
      const doc = /INVESTOR REPORT/.test(T) ? 'investor report' : 'financial statements';
      head = `${label ? label + ' ' : ''}${audited}${doc} released`.replace(/^./, c => c.toUpperCase()) + (pe ? ` (period ended ${pe})` : '');
    }
    else if (kind === 'people') {
      const s = sentences(t).find(x => /(appoint|resign|retire|confirm|cessation|exit|demise|step(?:ped|ping)? down|nominat)/i.test(x) && /\b(Mr|Mrs|Ms|Dr|Prof|Engr|Alhaji|Chief|Sir|Hon|Arc|Pharm|Barr)\.?\s/i.test(x) && !BOILER.test(x)) ||
                sentences(t).find(x => /(appoint|resign|retire|confirm)/i.test(x) && !BOILER.test(x));
      head = s ? cut(compress(s, co), 220).replace(/\.$/, '') : ''; generic = true;
      const eff = dateAfter(t, '(?:effective|with effect from)', 10);
      F('📅', 'Effective', eff);
      if (/subject to[^.]{0,40}(?:approval|CBN|SEC|NAICOM|PenCom)/i.test(t)) { const m = t.match(/subject to\s+([^.,;]{5,90})/i); if (m && !(head || '').includes('subject to')) ctx.push(cap(dot('Subject to ' + m[1]))); }
    }
    else if (kind === 'brand') {
      const by = (t.match(/approval of (?:the\s+)?(Central Bank of Nigeria|CBN|Securities and Exchange Commission|SEC|Corporate Affairs Commission|CAC|NAICOM|shareholders)/i) || [])[1];
      const short = { 'Central Bank of Nigeria': 'CBN', 'Securities and Exchange Commission': 'SEC', 'Corporate Affairs Commission': 'CAC' };
      const nm = (t.match(/(?:new name|change (?:of|its) name to|renamed(?: as)?|now (?:be )?known as)\s+[“"‘']?([A-Z][A-Za-z0-9&.\- ]{2,60}?)[”"’']?(?:[.,(]|\s+with|\s+effective)/) || [])[1];
      if (nm) head = `Changes name to ${nm.trim()}`;
      else if (/unveil|launch|adopt|introduc/i.test(t) && /logo|brand/i.test(t)) head = `Unveils new ${/logo/i.test(t) ? 'logo and ' : ''}brand identity`;
      else { head = bestSentence(t, co, /brand|logo|name/i); generic = true; }
      if (by) head += ` after ${short[by] || by} approval`;
      F('📅', 'Effective', dateAfter(t, '(?:effective|with effect from)', 10));
    }

    if (!head) generic = true;
    if (!head) head = bestSentence(t, co) || titleCase((meta.title || 'Corporate disclosure').replace(/^.*?\b(?:PLC|LIMITED|LTD|FUND|TRUST)\b\.?\s*[-–]?\s*/i, ''));
    return { head: head.replace(/\s+/g, ' ').trim(), facts, ctx: ctx.filter(Boolean), generic };
  }

  /* ---------------- Directors' / insider dealings ---------------- */
  function parseDealing(t) {
    const out = { side: '', actor: '', qty: null, price: null, total: null, totalComputed: false, tradeDate: '' };
    const money = '(?:₦|NGN|N)\\s?(\\d[\\d,]*(?:\\.\\d+)?)';
    const natRe = /[Nn]ature of (?:the )?[Tt]ransaction\S*\s+(.{0,40})/g; let m;
    while ((m = natRe.exec(t))) {
      const v = m[1];
      if (/purchas|\bbuy|acqui/i.test(v)) { out.side = 'BUY'; break; }
      if (/\bsal|\bsell|\bsold|dispos/i.test(v)) { out.side = 'SELL'; break; }
    }
    if (!out.side) {
      const b = /\b(purchased?|bought|buy|acquisition|acquired)\b/i.test(t), s = /\b(sale|sold|sell|disposal|disposed)\b/i.test(t);
      out.side = b && !s ? 'BUY' : (s && !b ? 'SELL' : '');
    }
    const pos = t.match(/Position\s*\/\s*status\s+(.{3,80}?)\s+(?:b\)|\d\.|Initial|Amendment|3\b)/i);
    const p = pos ? pos[1].replace(/\s*\(.*?\)\s*/g, ' ').replace(/\bRELAT\s+ED\b/gi, 'Related').replace(/[^A-Za-z &\-\/]/g, '').replace(/\s+/g, ' ').trim() : '';
    if (/substantial/i.test(p) || (!p && /substantial shareholder/i.test(t))) out.actor = 'Substantial Shareholder';
    else if (/closely associated|\bPCA\b/i.test(p)) out.actor = 'Person Closely Associated';
    else if (p && p.length <= 45) out.actor = p.replace(/\b\w+/g, w => /^(SME|CEO|CFO|COO|GMD|MD|ED|HR|ICT|IT|PCA)$/.test(w) ? w : (/^(of|and|the|for)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()));
    else if (/\bdirector\b/i.test(t)) out.actor = 'Director';
    else out.actor = 'Insider';
    const agg = (t.match(/[Aa]ggregat\w*\s+[Ii]nformation([\s\S]{0,220})/) || [])[1] || '';
    let q = agg.match(/[Vv]olume[^0-9]{0,30}(\d[\d,]{2,})/);
    if (q) out.qty = num(q[1]);
    const pr = agg.match(new RegExp('[Pp]rice[^0-9₦]{0,40}?' + money)) || agg.match(new RegExp(money + '(?!\\d)'));
    if (pr) { const v = num(pr[1]); if (v > 0 && v < 1e6) out.price = v; }
    if (!out.qty || !out.price) {
      const line = t.match(new RegExp('(\\d[\\d,]{2,})\\s*(?:ordinary\\s+)?(?:shares|units)\\s+at\\s+(?:an?\\s+average\\s+(?:price\\s+)?of\\s+)?' + money, 'i'));
      if (line) { if (!out.qty) out.qty = num(line[1]); if (!out.price) out.price = num(line[2]); }
    }
    if (!out.qty) { const v = t.match(/[Vv]olume\(?s?\)?[^0-9]{0,30}(\d[\d,]{2,})/); if (v) out.qty = num(v[1]); }
    if (!out.price) { const v = t.match(new RegExp(money + '\\s*per\\s+(?:share|unit)', 'i')); if (v) out.price = num(v[1]); }
    if (out.qty != null && !(out.qty > 0)) out.qty = null;
    if (out.price != null && !(out.price > 0)) out.price = null;
    const tot = t.match(new RegExp('(?:[Tt]otal\\s+(?:[Vv]alue|[Aa]mount|[Cc]onsideration)|[Vv]alue\\s+of\\s+(?:the\\s+)?[Tt]ransaction)[^0-9₦]{0,30}' + money));
    if (tot) { const v = num(tot[1]); if (v > 0) out.total = v; }
    if (!out.total && out.qty && out.price) { out.total = Math.round(out.qty * out.price * 100) / 100; out.totalComputed = true; }
    out.tradeDate = dateAfter(t, 'Date of (?:the )?transaction', 20);
    return out;
  }
  function shortNaira(n) {
    if (n >= 1e9) return '₦' + (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'bn';
    if (n >= 1e6) return '₦' + (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm';
    return naira(n, 2);
  }

  /* ---------------- build ---------------- */
  function build(rawText, meta) {
    meta = meta || {};
    const t = clean(rawText);
    const co = titleCase(meta.company || 'Company');
    const tk = meta.ticker && meta.ticker !== 'NGX' ? ' $' + meta.ticker : '';
    const kind = detectKind(meta.title, meta.cat, t);
    const dateP = parseDate(meta.date || '') || parseDate(t.slice(0, 400));
    const warnings = [];

    if (kind === 'dealing') {
      const d = parseDealing(t);
      const isinM = t.match(/\bNG[A-Z0-9]{9}\d\b/) || t.replace(/(NG[A-Z0-9 ]{10,16})/g, m => m.replace(/ /g, '')).match(/\bNG[A-Z0-9]{9}\d\b/);
      const isin = isinM ? isinM[0] : (meta.isin || '');
      const verb = d.side === 'SELL' ? 'sells' : 'buys';
      const what = d.qty && d.price ? `${d.actor} ${verb} ${d.qty} units at ${naira(d.price, 2)} per share` : d.qty ? `${d.actor} ${verb} ${d.qty} units` : `${d.actor} dealing disclosed`;
      const sideTag = d.side === 'BUY' ? 'BUY 🟢' : d.side === 'SELL' ? 'SELL 🔴' : '';
      const dd = fmtDealDate(dateP);
      const full = [
        '#DirectorsDealing 🚨', sideTag, '',
        `🏢 ${co}${tk} |`, dd ? `🗓️ ${dd} |` : '', '📍 NGX |', isin ? `🧾 ISIN: ${isin} |` : '', '',
        `🧍 ${what}`, '',
        d.qty ? `💼 ${d.side === 'SELL' ? 'Sold' : 'Purchased'}: ${d.qty} ordinary shares` : '',
        d.price ? `💰 Price: ${naira(d.price, 2)} per share` : '',
        d.total ? `📦 Total Value: ${naira(d.total, 2)}` : ''
      ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      const compact = fit([
        `#DirectorsDealing 🚨 ${sideTag}`.trim(), '',
        `🏢 ${co}${tk}${dd ? ' | ' + dd : ''}`,
        `🧍 ${what}`,
        d.total ? `📦 Total Value: ${naira(d.total, 2)}` : ''
      ]);
      const headline = cut(`#DirectorsDealing ${sideTag ? sideTag + ' ' : ''}| ${co}${tk}: ${what}${d.total ? ' (' + shortNaira(d.total) + ')' : ''}`, 280);
      if (!d.qty || !d.price) warnings.push('Quantity or price was not found in the PDF text — left out. Check the PDF and add it before posting.');
      if (d.totalComputed) warnings.push('Total Value was calculated as quantity × price (not stated in the PDF).');
      return { full, compact, headline, kind, warnings };
    }

    const a = analyse(kind, t, co, meta);
    const em = KIND_EMOJI[kind] || '📋';
    const lead = `${em} ${co}${tk}: ${dot(a.head)}`;
    const full = ['#NGXFlash', '', lead, a.facts.length ? '' : null, ...a.facts, a.ctx.length ? '' : null, ...a.ctx]
      .filter(x => x !== null).join('\n').trim();
    const compact = fit(['#NGXFlash', '', lead, '', ...a.facts, '', ...a.ctx], true);
    const headline = cut(`#NGXFlash ${em} ${co}${tk}: ${dot(a.head)}`, 280);

    if (!t) warnings.push('No text in this PDF (scanned image?) — the post is built from the title only.');
    if (kind === 'results') warnings.push('Results: key figures (revenue, profit) are not auto-extracted from tables — add them from the statements if you want them in the post.');
    if (a.generic) warnings.push('Free-text summary — read it against the PDF before posting.');
    return { full, compact, headline, kind, warnings };
  }

  // Fit lines into 280 chars: drop context lines first, then facts from the bottom, then shorten the lead.
  function fit(lines, ngx) {
    let L = lines.slice();
    const join = arr => arr.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '').trim();
    while (join(L).length > 280) {
      const lastBlank = L.lastIndexOf('');
      let idx = -1;
      for (let i = L.length - 1; i > 2; i--) if (L[i] !== '') { idx = i; break; }
      if (idx > 2) {
        const over = join(L).length - 280;
        if (L[idx].length - over - 1 >= 60) { L[idx] = cut(L[idx], L[idx].length - over - 1); continue; }
        L.splice(idx, 1); continue;
      }
      // only header + lead left: shorten lead
      const li = L.findIndex((x, i) => i > 0 && x);
      const room = 280 - (join(L).length - L[li].length);
      L[li] = cut(L[li], Math.max(room, 40));
      break;
    }
    return join(L);
  }

  const API = { build, clean, parseDealing, parseDate, fmtD, titleCase, detectKind };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.NGXFlash = API;
})(typeof window !== 'undefined' ? window : globalThis);
