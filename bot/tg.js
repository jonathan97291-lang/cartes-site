/* Cartes — bot BIN Telegram de secours (v269)
   Quand la banque d'une carte n'est trouvée ni dans la base Curve Checker ni en ligne,
   l'app envoie « /bin 123456 » à @PegasusBIN_bot depuis le compte Telegram de l'utilisateur
   (connecté une fois sur la page bot/), puis lit la réponse.
   Seuls les 6 premiers chiffres partent, jamais le numéro complet.
   Données gardées sur l'iPhone uniquement :
     poche.tg.v1    { apiId, apiHash, session, me }
     poche.tgbin.v1 { "123456": { bank, brand, type, level, country, t } } */
(function () {
  "use strict";
  if (window.PCtg) return;
  var BOT = "PegasusBIN_bot", KEY = "poche.tg.v1", CACHE = "poche.tgbin.v1";
  var here = (document.currentScript && document.currentScript.src) || location.href;
  var GRAM = new URL("gramjs.js?v=2.26.22", here).href;

  function read(k) { try { return JSON.parse(localStorage.getItem(k)) || null } catch (e) { return null } }
  function write(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }
  function conf() { var c = read(KEY); return c && c.apiId && c.apiHash ? c : null }
  function ready() { var c = conf(); return !!(c && c.session) }

  var gramP = null;
  function loadGram() {
    if (window.PCgram) return Promise.resolve(window.PCgram);
    if (gramP) return gramP;
    gramP = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = GRAM; s.async = true;
      s.onload = function () { window.PCgram ? res(window.PCgram) : rej(new Error("Librairie Telegram illisible")) };
      s.onerror = function () { gramP = null; rej(new Error("Librairie Telegram introuvable (hors ligne ?)")) };
      document.head.appendChild(s);
    });
    return gramP;
  }

  var client = null, idle = 0;
  function makeClient(c, session) {
    return loadGram().then(function (G) {
      return new G.TelegramClient(new G.StringSession(session || ""), Number(c.apiId), String(c.apiHash), {
        connectionRetries: 3, useWSS: true, deviceModel: "Cartes", systemVersion: "iOS", appVersion: "269", langCode: "fr", systemLangCode: "fr"
      });
    });
  }
  function getClient() {
    var c = conf();
    if (!c || !c.session) return Promise.reject(new Error("Telegram non connecté"));
    clearTimeout(idle);
    idle = setTimeout(function () { if (client) { try { client.disconnect() } catch (e) {} client = null } }, 90000);
    if (client) return Promise.resolve(client);
    return makeClient(c, c.session).then(function (cl) { return cl.connect().then(function () { client = cl; return cl }) });
  }

  /* ---------- lecture de la réponse du bot ---------- */
  var EMO = /[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
  var NONE = /^(n\/?a|none|null|unknown|inconnu[e]?|not found|-+|\?+|—)$/i;
  function clean(v) { v = (v || "").replace(EMO, "").replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim(); return NONE.test(v) ? "" : v }
  function parse(text) {
    var t = (text || "").normalize("NFKC"), out = { raw: text || "", bank: "", brand: "", type: "", level: "", country: "" }, kv = [];
    t.split(/\r?\n+/).forEach(function (l) {
      l = l.replace(EMO, "").replace(/[*_`~]/g, "").trim();
      var m = l.match(/^[^\p{L}\p{N}]*([\p{L}][\p{L} .\/]{1,26}?)\s*(?:[:：=⇾➜➔➝→⟶»>|•]+|\s[-–—]+)\s*(.+)$/u);
      if (m) kv.push([m[1].trim().toLowerCase(), clean(m[2])]);
    });
    function get(re) { for (var i = 0; i < kv.length; i++) if (re.test(kv[i][0]) && kv[i][1]) return kv[i][1]; return "" }
    out.bank = get(/^(bank|bank name|issuer|issuing bank|banque|banco|[ée]metteur)$/);
    out.brand = get(/^(brand|card brand|scheme|network|vendor|marque|r[ée]seau)$/);
    out.type = get(/^(type|card type|funding)$/);
    out.level = get(/^(level|card level|category|niveau|tier|class)$/);
    out.country = get(/^(country|pays|country name)$/);
    var info = get(/^(info|bin info|card info|details|infos)$/);
    if (info) {
      var p = info.split(/\s*[-–—|•\/]\s*/).map(clean).filter(Boolean);
      if (!out.brand && p[0]) out.brand = p[0];
      if (!out.type && p[1]) out.type = p[1];
      if (!out.level && p[2]) out.level = p[2];
    }
    if (out.bank.length > 60) out.bank = out.bank.slice(0, 60);
    return out;
  }

  /* ---------- question au bot ---------- */
  var queue = Promise.resolve();
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
  function askRaw(bin) {
    return getClient().then(function (cl) {
      return cl.getMessages(BOT, { limit: 1 }).then(function (h) {
        return h && h.length ? null : cl.sendMessage(BOT, { message: "/start" }).then(function () { return wait(1500) });
      }).then(function () {
        return cl.sendMessage(BOT, { message: "/bin " + bin });
      }).then(function (sent) {
        var t0 = Date.now(), best = null;
        function poll() {
          return cl.getMessages(BOT, { limit: 6, minId: sent.id }).then(function (ms) {
            var mine = (ms || []).filter(function (m) { return !m.out && m.message });
            mine.sort(function (a, b) { return b.id - a.id });
            for (var i = 0; i < mine.length; i++) {
              var r = parse(mine[i].message);
              if (r.bank) return r;
              if (!best) best = r;
            }
            if (Date.now() - t0 > 20000) return best || { raw: "", bank: "" };
            return wait(1300).then(poll);
          });
        }
        return wait(1200).then(poll);
      });
    });
  }
  /* Une seule question à la fois, et jamais deux fois le même BIN */
  function ask(bin, force) {
    bin = String(bin || "").replace(/\D/g, "").slice(0, 6);
    if (bin.length < 6) return Promise.resolve(null);
    var C = read(CACHE) || {};
    if (!force && C[bin] && C[bin].bank) return Promise.resolve(C[bin]);
    if (!ready()) return Promise.resolve(null);
    var p = queue.then(function () { return askRaw(bin) }).then(function (r) {
      if (r && r.bank) { var C2 = read(CACHE) || {}; C2[bin] = { bank: r.bank, brand: r.brand, type: r.type, level: r.level, country: r.country, t: Date.now() }; write(CACHE, C2) }
      return r;
    });
    queue = p.catch(function () {});
    return p;
  }

  /* ---------- connexion (page bot/) ---------- */
  var login = null;
  function startLogin(apiId, apiHash, phone, hooks) {
    var c = { apiId: String(apiId).trim(), apiHash: String(apiHash).trim() };
    return makeClient(c, "").then(function (cl) {
      login = cl;
      return cl.start({
        phoneNumber: function () { return Promise.resolve(String(phone).replace(/[^\d+]/g, "")) },
        phoneCode: function () { return hooks.code() },
        password: function (hint) { return hooks.password(hint) },
        firstAndLastNames: function () { return Promise.reject(new Error("Ce numéro n'a pas de compte Telegram")) },
        onError: function (e) { hooks.error && hooks.error(e); return /PHONE_NUMBER_INVALID|API_ID_INVALID|API_ID_PUBLISHED_FLOOD|PHONE_NUMBER_BANNED|FLOOD/.test(String(e && (e.errorMessage || e.message))) }
      }).then(function () { return cl.getMe() }).then(function (me) {
        var name = [me.firstName, me.lastName].filter(Boolean).join(" ") || (me.username ? "@" + me.username : "Compte Telegram");
        write(KEY, { apiId: c.apiId, apiHash: c.apiHash, session: cl.session.save(), me: name });
        try { cl.disconnect() } catch (e) {}
        login = null;
        return name;
      });
    });
  }
  function logout() {
    var c = conf();
    var done = function () { write(KEY, null); client = null };
    if (!c || !c.session) { done(); return Promise.resolve() }
    return getClient().then(function (cl) {
      return loadGram().then(function (G) { return cl.invoke(new G.Api.auth.LogOut()) }).catch(function () {}).then(function () { try { cl.disconnect() } catch (e) {} });
    }).catch(function () {}).then(done);
  }

  window.PCtg = { ready: ready, conf: conf, ask: ask, parse: parse, startLogin: startLogin, logout: logout, cache: function () { return read(CACHE) || {} }, loadGram: loadGram };
})();
