/* Le fil d'encre : un seul trait, du pied du « i » du nom au trait qui clôt le contact, tracé en temps réel (WebGL écrit à la main).
   Entre deux sujets il file ; son épaisseur et sa tension suivent le rythme du visiteur.
   En face de chaque sujet qui se déroule, il fait un croquis de ce que dit le texte, de la même avancée que le texte. */
(function () {
  'use strict';
  var T = window.Tempo;
  if (!T) return;
  var racine = document.documentElement, R = T.R, sujets = T.sujets, rythme = T.rythme;
  var N = sujets.length, TOTAL = 2 * N + 1; // pièces : trajet, croquis, trajet, croquis, ..., trajet final

  var conteneur = document.createElement('div');
  conteneur.className = 'fil';
  conteneur.setAttribute('aria-hidden', 'true');
  var toile = document.createElement('canvas');
  conteneur.appendChild(toile);
  var zone = document.createElement('div');
  zone.className = 'zone';
  var gl = null;
  try { gl = toile.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }); } catch (e) {}
  if (!gl) { racine.classList.add('sans-fil'); return; }
  document.body.insertBefore(conteneur, document.body.firstChild);
  document.body.appendChild(zone);

  /* ---------- Encre sur papier : le bord du trait est déplacé par les fibres du papier, l'encre se dépose au bord. ---------- */

  var SOMMETS = [
    'attribute vec2 a_pos; attribute vec2 a_uv; attribute float a_demi; attribute float a_k;',
    'uniform vec2 u_taille; uniform float u_haut;',
    'varying vec2 v_uv; varying float v_demi; varying vec2 v_doc; varying float v_k;',
    'void main() {',
    '  v_uv = a_uv; v_demi = a_demi; v_doc = a_pos; v_k = a_k;',
    '  gl_Position = vec4(a_pos.x / u_taille.x * 2.0 - 1.0, 1.0 - (a_pos.y - u_haut) / u_taille.y * 2.0, 0.0, 1.0);',
    '}'
  ].join('\n');
  var FRAGMENTS = [
    'precision highp float;',
    'uniform vec3 u_encre; uniform float u_alpha; uniform float u_plume;',
    'varying vec2 v_uv; varying float v_demi; varying vec2 v_doc; varying float v_k;',
    'float hasard(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }',
    'float bruit(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hasard(i), hasard(i + vec2(1.0, 0.0)), f.x), mix(hasard(i + vec2(0.0, 1.0)), hasard(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'void main() {',
    '  float d = (1.0 - length(v_uv)) * v_demi;',                     // distance au bord extérieur, en px
    '  float fibre = bruit(v_doc * vec2(0.55, 0.16)) * 0.65 + bruit(v_doc * vec2(0.21, 0.9)) * 0.35;',
    '  float grain = bruit(v_doc * 2.3);',
    '  float trait = (v_demi - u_plume) * 2.0;',
    '  float bord = d - u_plume + (fibre - 0.5) * min(1.5, 0.3 + 0.27 * trait) + (grain - 0.5) * min(0.7, 0.2 + 0.12 * trait);',
    '  float a = smoothstep(-0.55, 0.55, bord);',
    '  float coeur = smoothstep(0.0, 1.0 + 0.5 * v_demi, bord);',     // 0 au bord, 1 au cœur du trait
    '  float depot = mix(1.0, 0.78 + 0.22 * grain, coeur);',          // l'encre se dépose au bord, le cœur est plus clair et grenu
    '  vec3 c = u_encre * mix(0.8, 1.0, coeur);',
    '  float alpha = a * depot * u_alpha * v_k;',
    '  gl_FragColor = vec4(c * alpha, alpha);',
    '}'
  ].join('\n');

  function compiler(type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  }
  var prog, u = {}, tampon;
  var PLUME = 1.5;
  var donnees = new Float32Array(6 * 6 * 4096), nDonnees = 0;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, compiler(gl.VERTEX_SHADER, SOMMETS));
    gl.attachShader(prog, compiler(gl.FRAGMENT_SHADER, FRAGMENTS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('programme');
    gl.useProgram(prog);
    ['u_taille', 'u_haut', 'u_encre', 'u_alpha', 'u_plume'].forEach(function (n) { u[n] = gl.getUniformLocation(prog, n); });
    tampon = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
    [['a_pos', 2, 0], ['a_uv', 2, 2], ['a_demi', 1, 4], ['a_k', 1, 5]].forEach(function (a) {
      var l = gl.getAttribLocation(prog, a[0]);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, 24, a[2] * 4);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  } catch (e) {
    conteneur.parentNode.removeChild(conteneur); zone.parentNode.removeChild(zone);
    racine.classList.add('sans-fil');
    return;
  }
  racine.classList.add('avec-fil');
  var perdu = false;
  toile.addEventListener('webglcontextlost', function (e) { e.preventDefault(); perdu = true; racine.classList.remove('avec-fil'); });

  // Teintes lues dans la feuille de style : elles changent avec le jour et la nuit.
  var couleur = [0.13, 0.21, 0.85], couleurEncre = [0.09, 0.11, 0.16];
  function lireCouleurs() {
    var st = getComputedStyle(racine);
    function rvb(nom, defaut) {
      var m = st.getPropertyValue(nom).trim().match(/^#([0-9a-f]{6})$/i), n = m ? parseInt(m[1], 16) : defaut;
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }
    couleur = rvb('--fil', 0x2136D8); couleurEncre = rvb('--encre', 0x161C2A);
  }
  lireCouleurs();

  /* ---------- Outils de tracé ---------- */

  // Courbe lisse par des points (Catmull-Rom centripète) : rend une suite de points serrés avec la longueur cumulée.
  function lisser(P, pas) {
    var x = [], y = [], i, n = P.length;
    function d(a, b) { return Math.pow(Math.max(1e-4, Math.hypot(b[0] - a[0], b[1] - a[1])), 0.5); }
    for (i = 0; i < n - 1; i++) {
      var p1 = P[i], p2 = P[i + 1];
      var p0 = P[i - 1] || [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
      var p3 = P[i + 2] || [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      var t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
      var etapes = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / pas));
      for (var s = 0; s < etapes; s++) {
        var t = t1 + (t2 - t1) * s / etapes;
        for (var c = 0; c < 2; c++) {
          var a1 = (t1 - t) / (t1 - t0) * p0[c] + (t - t0) / (t1 - t0) * p1[c];
          var a2 = (t2 - t) / (t2 - t1) * p1[c] + (t - t1) / (t2 - t1) * p2[c];
          var a3 = (t3 - t) / (t3 - t2) * p2[c] + (t - t2) / (t3 - t2) * p3[c];
          var b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2;
          var b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3;
          (c ? y : x).push((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2);
        }
      }
    }
    x.push(P[n - 1][0]); y.push(P[n - 1][1]);
    return mesurer({ x: x, y: y });
  }
  function mesurer(c) {
    var l = [0];
    for (var i = 1; i < c.x.length; i++) l.push(l[i - 1] + Math.hypot(c.x[i] - c.x[i - 1], c.y[i] - c.y[i - 1]));
    c.l = l; c.n = c.x.length; c.len = l[c.n - 1];
    var tx = [], ty = [];
    for (i = 0; i < c.n; i++) {
      var a = Math.max(0, i - 1), b = Math.min(c.n - 1, i + 1), dx = c.x[b] - c.x[a], dy = c.y[b] - c.y[a], m = Math.hypot(dx, dy) || 1;
      tx.push(dx / m); ty.push(dy / m);
    }
    c.tx = tx; c.ty = ty;
    return c;
  }
  function mesurerTangentes(c) { var l = c.l, len = c.len; mesurer(c); c.l = l; c.len = len; return c; }
  // Échantillonne une fonction (u de a vers b) en points.
  function suite(fn, a, b, n) {
    var P = [];
    for (var i = 0; i <= n; i++) P.push(fn(a + (b - a) * i / n));
    return P;
  }
  function seuil(a, b, x) { var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  /* ---------- Les croquis. Le fil est une plume ; la partie droite est son carnet. En face de chaque sujet, elle fait
     un croquis de ce que dit le texte : des traits relevés sur un dessin à main levée (croquis/<nom>.json, écrits par
     outils/croquis.py). Le croquis vient avec le texte : il commence quand le paragraphe commence à se dérouler, avance
     de haut en bas à la même part que lui et finit avec lui. Le fil y entre par le haut et en ressort par le bas.
     Une fois le croquis fini, une de ses pièces bouge. ---------- */

  // Le croquis d'un sujet se choisit à son nom (2 points) et à sa ligne (3 points) ; un croquis ne sert qu'une fois par page.
  var MOTS = {
    boussole: [/filconducteur|boussole|cap/, /relier|terrain|sens/],
    gue: [/parcours|chemin|trajet/, /chemin|etapes|duterrain/],
    console: [/role|aujourdhui|jefais/, /ensembledesmetiers|innovation/],
    mur: [/construi|facon|methode|outils/, /calcul|code|regles|verifier/],
    seuil: [/conviction|valeur/, /confiance|honnetete|partage/],
    rayonnage: [/recherche|doctora|these/, /doctorat|recherche/],
    atelier: [/transm|partager/, /accessible|sansjargon|approprier/],
    cours: [/formationenligne|enligne|plateforme/, /plateforme|parcoursdeformation|formationenligne/]
  };
  var REPLI = 'carnet';   // sujet que le script ne reconnaît pas : un carnet ouvert
  function choisirCroquis() {
    var prises = {}, force = (T.requete.get('croquis') || '').replace(/[^a-z-]/g, '');   // ?croquis=nom : pour les outils de contrôle
    return sujets.map(function (su, rang) {
      var plat = function (t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, ''); };
      var nom = plat(su.id), ligne = plat(su.ligne.textContent), meilleur = null, note = 0;
      if (force && rang === 0) { prises[force] = true; return force; }
      Object.keys(MOTS).forEach(function (f) {
        if (prises[f]) return;
        var n = (MOTS[f][0].test(nom) ? 2 : 0) + (MOTS[f][1].test(ligne) ? 3 : 0);
        if (n > note) { note = n; meilleur = f; }
      });
      if (meilleur) prises[meilleur] = true;
      else if (prises[REPLI]) return '';
      else prises[REPLI] = true;
      return meilleur || REPLI;
    });
  }

  function hasardSuite(graine) {   // suite pseudo-aléatoire reproductible
    var a = graine >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // Un fichier de traits devient des courbes mesurées, en parts de la largeur du croquis. Chaque trait reçoit quatre
  // variantes d'un très léger écart : rendues à tour de rôle, elles font trembler le trait comme un dessin animé à la main.
  var PAS_CROQUIS = 0.012, VARIANTES = 4, LEVEE = 0.035, BANDES = 6;
  function preparerCroquis(d) {
    var k = 1 / d.l, cq = { h: d.h * k, traits: [], suite: [], fil: null, sortie: null, mobiles: [] };
    d.traits.forEach(function (tr, n) {
      var P = [], p = tr.p, i;
      for (i = 0; i + 1 < p.length; i += 2) P.push([p[i] * k, p[i + 1] * k]);
      if (P.length < 2) return;
      var c = lisser(P, PAS_CROQUIS), hz = hasardSuite(n * 7919 + 13);
      c.bx = []; c.by = [];
      for (var v = 0; v < VARIANTES; v++) {
        var bx = new Float32Array(c.n), by = new Float32Array(c.n), maille = 0.055, nb = Math.ceil(c.len / maille) + 2, gx = [], gy = [];
        for (var j = 0; j <= nb; j++) { gx.push(hz() * 2 - 1); gy.push(hz() * 2 - 1); }
        for (i = 0; i < c.n; i++) {
          var u = c.l[i] / maille, a = Math.floor(u), f = u - a; f = f * f * (3 - 2 * f);
          // Le fil reste attaché à ses deux bouts : l'écart s'y annule.
          var env = tr.e === 1 ? Math.min(1, c.l[i] / 0.06, (c.len - c.l[i]) / 0.06) : 1;
          bx[i] = (gx[a] + (gx[a + 1] - gx[a]) * f) * env; by[i] = (gy[a] + (gy[a + 1] - gy[a]) * f) * env;
        }
        c.bx.push(bx); c.by.push(by);
      }
      var o = { e: tr.e, c: c, m: tr.m === undefined ? -1 : tr.m, t0: 0, t1: 0, rang: n, bande: 0, bas: 0 };
      for (i = 0; i < c.n; i++) if (c.y[i] > o.bas) o.bas = c.y[i];
      if (tr.e === 1) { if (tr.x) cq.sortie = o; else cq.fil = o; return; }
      var milieu = 0;
      for (i = 0; i < c.n; i++) milieu += c.y[i];
      o.bande = Math.min(BANDES - 1, Math.floor(milieu / c.n / cq.h * BANDES));
      cq.traits.push(o);
    });
    if (!cq.fil) return null;
    // L'ordre du tracé : le trait par lequel le fil entre, puis le dessin de haut en bas, par bandes (dans une bande,
    // l'ordre de la main est gardé), enfin le trait par lequel le fil ressort. Le croquis descend comme le texte.
    cq.traits.sort(function (a, b) { return a.bande - b.bande || a.rang - b.rang; });
    cq.suite = [cq.fil].concat(cq.traits, cq.sortie ? [cq.sortie] : []);
    var long = 0;
    cq.suite.forEach(function (o) { o.t0 = long; o.t1 = long + o.c.len; long = o.t1 + LEVEE; });   // après chaque trait, la plume se lève
    long -= LEVEE;
    cq.suite.forEach(function (o) { o.t0 /= long; o.t1 /= long; });
    cq.mobiles = (d.mobiles || []).map(function (m, n) {
      var o = {}; Object.keys(m).forEach(function (c) { o[c] = m[c]; });
      if (o.pivot) o.pivot = [o.pivot[0] * k, o.pivot[1] * k];
      if (o.axe) o.axe = [o.axe[0] * k, o.axe[1] * k];
      o.rang = n;
      return o;
    });
    return cq;
  }
  var CROQUIS = {}, croquisDemandes = false;
  function chargerCroquis(liste) {   // l'un après l'autre, dans l'ordre de la page ; une demande manquée est reprise
    if (!window.fetch || !liste.length) { croquisDemandes = true; aRendre = true; return; }
    var nom = liste[0], essais = 0;
    (function essayer() {
      fetch('croquis/' + nom + '.json').then(function (r) { if (!r.ok) throw 0; return r.json(); })
        .then(function (d) {
          var cq = CROQUIS[nom] = preparerCroquis(d);
          // Sans colonne droite, la place qui s'ouvre sous le texte prend les proportions du croquis.
          if (cq) figures.forEach(function (fg, i) { if (fg.nom === nom && sujets[i].place) sujets[i].place.style.setProperty('--rapport', cq.h.toFixed(3)); });
          aRendre = true; setTimeout(function () { chargerCroquis(liste.slice(1)); }, 40);
        })
        .catch(function () { if (++essais < 3) setTimeout(essayer, 300 * essais); else chargerCroquis(liste.slice(1)); });
    })();
  }

  /* ---------- État du tracé ---------- */

  var M = 24; // échantillons de rythme gardés par trajet
  var trajets = [], figures = [];
  var k;
  for (k = 0; k <= N; k++) trajets.push({ lent: new Float32Array(M + 1).fill(-1), taches: [] });
  var noms = choisirCroquis();
  // a : part du croquis tracée, de 0 à 1 ; droit : le fil est passé sans croquis ; vie : instant où le croquis a été fini.
  for (k = 0; k < N; k++) figures.push({ nom: noms[k], a: 0, droit: false, lent: 0.5, ressorts: null, vie: 0 });
  // Les traits se demandent une fois l'ouverture jouée, un fichier après l'autre : le premier écran n'attend rien.
  setTimeout(function () { chargerCroquis(noms.filter(function (n) { return n; })); }, 620);
  var pos = 0, tension = 0, tDepart = performance.now(), ancien = null, repos = 0;
  var geo = null, aRefaire = true, aRendre = true, yRendu = -1e9, hautToile = 0, sale = false;

  // La ligne de la visite précédente : même chemin, états et rythme d'alors, en pâle.
  if (T.retour && T.retour.fil) {
    var f = T.retour.fil;
    ancien = { pos: f.pos >= TOTAL - 0.01 ? TOTAL : (+f.pos || 0), trajets: [], figures: [] };
    for (k = 0; k <= N; k++) {
      var chaine = (f.lent && f.lent[k]) || '5', tab = new Float32Array(M + 1);
      for (var j = 0; j <= M; j++) tab[j] = (+chaine.charAt(Math.min(chaine.length - 1, Math.round(j / M * (chaine.length - 1)))) || 0) / 9;
      ancien.trajets.push({ lent: tab, taches: [] });
      ancien.figures.push({ droit: false, lent: 0.5 });
    }
  }

  /* ---------- Géométrie : lue dans la page à chaque image, la ligne suit la mise en page qui s'ouvre. ---------- */

  var repereNom = document.createElement('span');
  repereNom.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  var titre = document.querySelector('h1');
  titre.appendChild(repereNom);
  var traitFin = document.querySelector('.contact .trait');
  var principal = document.querySelector('main'), portrait = document.querySelector('.portrait');

  // Le fil part du pied du « i » : bord droit du fût, sur la ligne de base. Quand la lampe est montée, son socle donne ce point.
  var lettreI = titre.querySelector('.i');
  var FUT_DROIT = 0.176;   // bord droit du fût du « i » de Figtree à la graisse 500, en parts de cadratin (lu dans la police)
  T.auMode(function () { lireCouleurs(); aRendre = true; });
  function lireGeometrie() {
    var y0 = window.scrollY, W = document.documentElement.clientWidth, H = window.innerHeight;
    var zr = zone.getBoundingClientRect(), colonne = zr.width > 150;
    var style = getComputedStyle(principal), padD = parseFloat(style.paddingRight), padG = parseFloat(style.paddingLeft);
    var xs = colonne ? zr.right : (W < 600 ? W - 10 : W - padD * 0.4);
    var colLarg = parseFloat(getComputedStyle(sujets[0].para.firstElementChild).maxWidth) || 720;
    var g = { W: W, H: H, colonne: colonne, xs: xs, boites: [], ech: colonne ? 1 : 0.8, etroit: W < 600 };
    var gauche = Math.min(zr.left, padG + colLarg + 0.034 * W);
    var rn = repereNom.getBoundingClientRect(), corpsNom = parseFloat(getComputedStyle(titre).fontSize);
    var depart = T.accroche ? T.accroche() : null;
    g.nom = depart ? depart : [(lettreI ? lettreI.getBoundingClientRect().left + corpsNom * FUT_DROIT : rn.left) - 1.5, rn.top + y0 - 1.6];
    var rph = portrait ? portrait.getBoundingClientRect() : null, photoBas = rph ? rph.top + y0 + rph.height * 0.955 : 0, photoGauche = rph ? rph.left + rph.width * 0.1 : 1e9;
    for (var i = 0; i < N; i++) {
      var s = sujets[i], r = s.el.getBoundingClientRect(), b;
      // hFin : hauteur de la boîte quand le sujet sera ouvert ; c'est elle qui donne sa taille au croquis.
      if (colonne) {
        // La boîte du croquis : la partie droite, sur toute la hauteur du sujet.
        var suivant = (i + 1 < N ? sujets[i + 1].el : T.contact).getBoundingClientRect().top;
        b = { x: gauche, y: r.top + y0 + 6, l: zr.right - 24 - gauche, h: Math.max(60, suivant - r.top - 34) };
        b.hFin = s.d === 2 ? Math.max(60, s.hFin - 34) : b.h;
        // Le croquis ne passe pas sur la photo : sa boîte commence sous elle.
        if (photoBas > b.y && b.x + b.l > photoGauche) {
          var haut = Math.min(b.y + Math.max(b.h, b.hFin), photoBas), retrait = haut - b.y;
          b.y = haut; b.h = Math.max(0, b.h - retrait); b.hFin = Math.max(0, b.hFin - retrait);
        }
      } else {
        // Pas de colonne droite : le croquis tient dans la place qui s'ouvre sous le texte du sujet.
        var rp = s.place.getBoundingClientRect(), droite = W - padD - 4, larg = Math.min(droite - padG, 520);
        b = { x: droite - larg, y: rp.top + y0 + 20, l: larg, h: Math.max(0, rp.height - 26) };
        b.hFin = s.d === 2 ? Math.max(0, s.hPlace - 26) : b.h;
      }
      b.ex = xs - b.x;
      g.boites.push(b);
    }
    var rt = traitFin.getBoundingClientRect();
    g.fin = { y: rt.top + y0, x0: rt.left };
    g.total = document.documentElement.scrollHeight;
    return g;
  }

  // Trajet entre deux points de la ligne : il file vers le bas, plus ou moins tendu selon le rythme d'alors.
  function trajet(kT, g, lentTab) {
    var c = { x: [], y: [] }, xs = g.xs, i, n;
    if (kT === 0) {
      // Départ : le fil quitte le pied du « i », court sur la ligne de base vers la droite, tourne et descend.
      var ray = Math.min(46, Math.max(14, (xs - g.nom[0]) * 0.4)), yE = g.boites[0].y - 10;
      for (i = 0, n = Math.max(2, Math.round((xs - ray - g.nom[0]) / 8)); i <= n; i++) { c.x.push(g.nom[0] + (xs - ray - g.nom[0]) * i / n); c.y.push(g.nom[1]); }
      for (i = 1; i <= 8; i++) { var a = Math.PI / 2 * i / 8; c.x.push(xs - ray + ray * Math.sin(a)); c.y.push(g.nom[1] + ray * (1 - Math.cos(a))); }
      for (i = 1, n = Math.max(1, Math.round((yE - g.nom[1] - ray) / 8)); i <= n; i++) { c.x.push(xs); c.y.push(g.nom[1] + ray + (yE - g.nom[1] - ray) * i / n); }
      c.debutDescente = (xs - g.nom[0]) + ray * 0.57;
    } else {
      var ya = g.boites[kT - 1].y + g.boites[kT - 1].h + 10;
      var yb = kT < N ? g.boites[kT].y - 10 : g.fin.y - 30;
      if (yb < ya + 4) yb = ya + 4;
      for (i = 0, n = Math.max(1, Math.round((yb - ya) / 7)); i <= n; i++) { c.x.push(xs); c.y.push(ya + (yb - ya) * i / n); }
      if (kT === N) {
        // Arrivée : la ligne tourne et passe sous tout le contact, de droite à gauche, puis s'arrête.
        var rr = 30;
        for (i = 1; i <= 8; i++) { var b = Math.PI / 2 * i / 8; c.x.push(xs - rr * (1 - Math.cos(b))); c.y.push(g.fin.y - rr + rr * Math.sin(b)); }
        for (i = 1, n = Math.max(2, Math.round((xs - rr - g.fin.x0) / 8)); i <= n; i++) { c.x.push(xs - rr - (xs - rr - g.fin.x0) * i / n); c.y.push(g.fin.y); }
        c.finDescente = yb - ya;
      }
    }
    mesurer(c);
    // Ondulation : relâchée où le visiteur allait lentement, tendue où il allait vite ; elle se retend en direct quand il accélère.
    var ampl = (g.colonne ? 11 : g.etroit ? 2.6 : 4) * (1 - 0.86 * tension), phase = kT * 2.4 + 0.7;
    var d0 = kT === 0 ? c.debutDescente : 0, d1 = kT === N ? c.finDescente : c.len;
    for (i = 0; i < c.n; i++) {
      var s = c.l[i];
      if (s <= d0 || s >= d1) continue;
      var mou = Math.pow(Math.max(0, lire(lentTab, s / c.len)), 1.4);
      var env = Math.min(1, (s - d0) / 46, (d1 - s) / 46);
      c.x[i] += ampl * mou * env * env * (3 - 2 * env) * (0.62 * Math.sin(s / 31 + phase) + 0.38 * Math.sin(s / 13.3 + 2.1 * phase));
    }
    return mesurerTangentes(c);
  }
  function lire(tab, uu) { // rythme enregistré à la fraction uu d'un trajet (interpolé) ; -1 : pas encore tracé
    var p = Math.min(M, Math.max(0, uu * M)), i = Math.floor(p), f = p - i, a = tab[i], b = tab[Math.min(M, i + 1)];
    if (a < 0) a = b; if (b < 0) b = a;
    return a < 0 ? 0.5 : a + (b - a) * f;
  }

  // Raccord entre le fil et le croquis : une courbe de Bézier, rendue en points mesurés.
  function raccord(ax, ay, bx, by, cx, cy, dx, dy) {
    var c = { x: [], y: [] };
    for (var i = 0; i <= 14; i++) {
      var t = i / 14, u = 1 - t, a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
      c.x.push(a * ax + b * bx + cc * cx + d * dx); c.y.push(a * ay + b * by + cc * cy + d * dy);
    }
    return mesurer(c);
  }
  // Le croquis du sujet i dans sa boîte, calé à droite, près du fil, en face de la phrase et du paragraphe. Sa taille
  // d'arrivée : la plus grande qui tient dans la boîte du sujet ouvert, un tiers de la largeur d'écran au plus. Pendant
  // l'ouverture il grandit un peu avec le texte (d'un cinquième), sans palier, et descend un peu du haut de la boîte.
  // Le fil entre par le haut (raccord) et ressort par le bas (raccord, puis tout droit jusqu'au bas du sujet).
  var PART_LARGEUR = 0.334, CROISSANCE = 0.2, DESCENTE = 0.06;
  function poserCroquis(i, b, g) {
    var su = sujets[i], cq = CROQUIS[figures[i].nom], gf = { ok: false, L: b.h + 20, fS: 1 };
    if (su.d === 1 || !cq) return gf;   // sujet fermé, ou traits pas encore arrivés : le fil passe tout droit
    var SF = Math.min(b.l, b.hFin / cq.h, g.colonne ? PART_LARGEUR * g.W : 1e9);
    if (SF < 96) return gf;   // pas assez de place pour un croquis lisible
    var av = su.av, S = SF * (1 - CROISSANCE * (1 - av));
    var ox = b.x + b.l - S, oy = b.y + Math.min(DESCENTE * g.H, Math.max(0, b.hFin - SF * cq.h) * 0.5) * av;
    var xs = g.xs, f = cq.fil.c, E = b.y - 10, X = b.y + b.h + 10;
    var px = ox + S * f.x[0], py = oy + S * f.y[0], k = 0.45 * Math.hypot(px - xs, py - E), kv = Math.max(6, Math.min(k, 0.6 * (py - E)));
    // Le raccord ne remonte jamais au-dessus de l'entrée (ni ne descend sous la sortie) : il reste hors du texte voisin.
    gf.entree = raccord(xs, E, xs, E + kv, px - f.tx[0] * k, Math.max(E + 2, py - f.ty[0] * k), px, py);
    var so = cq.sortie ? cq.sortie.c : f, m = so.n - 1;
    px = ox + S * so.x[m]; py = Math.min(X - 4, oy + S * so.y[m]);
    // Sous un sujet long, le fil regagne sa gouttière près du croquis, puis descend tout droit, à peine ondulé.
    var XR = Math.min(X, py + Math.max(110, 1.1 * Math.abs(px - xs)));
    k = 0.45 * Math.hypot(px - xs, XR - py); kv = Math.max(6, Math.min(k, 0.6 * (XR - py)));
    gf.sortie = raccord(px, py, px + so.tx[m] * k, Math.min(XR - 2, py + so.ty[m] * k), xs, XR - kv, xs, XR);
    if (X - XR > 8) {
      var sc = gf.sortie, nb = Math.max(1, Math.round((X - XR) / 7)), long = X - XR;
      for (var q = 1; q <= nb; q++) {
        var d = long * q / nb, env = Math.min(1, d / 46, (long - d) / 46);
        sc.x.push(xs + (g.colonne ? 4.2 : 1.6) * env * env * (3 - 2 * env) * Math.sin(d / 31 + i * 2.4)); sc.y.push(XR + d);
      }
      mesurer(sc);
    }
    gf.ok = true; gf.S = S; gf.SF = SF; gf.ox = ox; gf.oy = oy; gf.h = S * cq.h;
    gf.LA = gf.entree.len; gf.LX = gf.sortie.len;
    gf.L = gf.LA + gf.LX; gf.fS = gf.LA / gf.L;
    return gf;
  }

  function construire() {
    var g = lireGeometrie();
    g.trajets = [];
    for (var kT = 0; kT <= N; kT++) g.trajets.push(trajet(kT, g, trajets[kT].lent));
    if (ancien) { g.anciens = []; for (kT = 0; kT <= N; kT++) g.anciens.push(trajet(kT, g, ancien.trajets[kT].lent)); }
    g.figures = [];
    for (var i = 0; i < N; i++) g.figures.push(poserCroquis(i, g.boites[i], g));
    geo = g;
  }
  function longueurPiece(p) {
    if (p % 2 === 0) return geo.trajets[p / 2].len;
    return geo.figures[(p - 1) / 2].L;
  }

  /* ---------- Avance de la pointe ---------- */

  function cibleDefilement() {
    var H = geo.H, y = window.scrollY, fin = Math.max(1, geo.total - H);
    var part = R.ZONE + 0.04 + (1.02 - R.ZONE) * seuil(0.7 * H, 0, fin - y);    // la pointe précède la zone de lecture ; en bas de page, elle va jusqu'au bout
    var yT = y + part * H;
    if (yT >= geo.fin.y - 30) return TOTAL;
    for (var p = 0; p < TOTAL; p++) {
      if (p % 2 === 0) {
        var c = geo.trajets[p / 2], n = c.n, yFin = p === TOTAL - 1 ? geo.fin.y - 30 : c.y[n - 1];
        if (yT <= c.y[0]) return p;
        if (yT < yFin) {
          for (var i = 1; i < n; i++) if (c.y[i] >= yT) return p + Math.min(0.9999, c.l[i] / c.len);
          return p + 0.9999;
        }
      } else {
        var b = geo.boites[(p - 1) / 2];
        if (yT < b.y + b.h + 10) return p + Math.max(0, Math.min(0.9999, (yT - (b.y - 10)) / (b.h + 20)));
      }
    }
    return TOTAL;
  }

  // Sans colonne droite, le croquis est sous le paragraphe, souvent sous le bord de l'écran quand le sujet s'ouvre. Celui
  // d'un sujet ouvert au passage se trace sous les yeux : la plume ne trace que ce qui est entré dans l'écran, à l'allure
  // d'une main, jamais en avance sur le texte. Passé au-dessus de l'écran ou arrivé en bas de page, il est fini.
  var VUE = 0.93, MAIN = 1100;   // part de la hauteur d'écran où la plume s'arrête ; durée la plus courte d'un croquis, en ms
  function sousLesYeux(i, a, dt) {
    var gf = geo.figures[i], fg = figures[i], cq = CROQUIS[fg.nom], y = window.scrollY, part = 1;
    if (!gf.ok || !cq || gf.oy + gf.h < y) return a;
    if (y < geo.total - geo.H - 2) {
      var limite = y + VUE * geo.H;
      for (var n = 0; n < cq.suite.length && part === 1; n++) {
        var tr = cq.suite[n], c = tr.c;
        if (gf.oy + gf.S * tr.bas <= limite) continue;
        for (var k = 0; k < c.n; k++) if (gf.oy + gf.S * c.y[k] > limite) { part = tr.t0 + (tr.t1 - tr.t0) * c.l[k] / c.len; break; }
      }
    }
    return Math.max(fg.a, Math.min(a, part, fg.a + dt / MAIN));
  }

  function avancer(t, dt) {
    var reduit = T.reduit.matches, i, fg, gf;
    var hate = 1 + 1.6 * Math.min(1, rythme.vitesse / (0.6 * geo.H));   // la plume accélère quand le lecteur fait défiler
    // Croquis : sa part tracée est celle du texte déroulé.
    for (i = 0; i < N; i++) {
      fg = figures[i];
      var a = sujets[i].d === 1 ? 0 : reduit ? 1 : sujets[i].av;
      if (a > fg.a && !geo.colonne && sujets[i].passage) a = sousLesYeux(i, a, dt);
      if (a !== fg.a) { fg.a = a; aRendre = true; sale = true; }
      if (a >= 1 && !fg.vie) fg.vie = t;   // le croquis est fini : sa pièce mobile se met à bouger
    }
    if (reduit) { if (pos < TOTAL) { pos = TOTAL; aRendre = true; } return; }   // mouvement réduit : le fil est entier d'emblée
    // Cible : là où le défilement amène la pointe, retenue à l'entrée du premier sujet encore fermé.
    var cible = t - tDepart < 560 ? 0 : cibleDefilement();
    for (i = 0; i < N; i++) {
      var p = 2 * i + 1;
      fg = figures[i]; gf = geo.figures[i];
      if (pos >= p + 1 - 1e-6) continue;
      if (sujets[i].d === 1) { cible = Math.min(cible, p); break; }   // la pointe attend le sujet à son entrée
      if (pos < p - 1e-4) { cible = p; break; }                       // le sujet s'est ouvert : la pointe y va
      if (!fg.droit && !gf.ok) {
        // Le sujet se déroule encore, ou les traits arrivent : la pointe attend à l'entrée. Sinon le fil passe tout droit.
        if (sujets[i].d === 2 || (fg.nom && !CROQUIS[fg.nom] && !croquisDemandes)) { cible = pos; break; }
        fg.droit = true;
      }
      if (fg.droit) { cible = Math.max(cible, p + 1); continue; }
      var fin = p + gf.fS;
      if (pos < fin - 1e-6) {
        // Elle entre dans le croquis à sa vitesse de plume, sans attendre le défilement.
        pos = Math.min(fin, Math.max(pos, p) + dt * 1.9 * hate / gf.L);
        cible = pos; repos = 0; aRendre = true; sale = true; break;
      }
      if (fg.a < 1) { cible = pos; break; }   // elle fait le croquis ; elle en ressort par le bas quand il est fini
      cible = Math.max(cible, p + 1);
    }
    if (cible > pos + 1e-5) {
      // Longueur à parcourir : la pointe rattrape sa cible vite, sans saut.
      var reste = 0, q = Math.floor(pos), fr = pos - q;
      for (var pp = q; pp < TOTAL && pp <= Math.floor(cible - 1e-9); pp++) {
        var a = pp === q ? fr : 0, bb = pp === Math.floor(cible - 1e-9) ? cible - pp : 1;
        reste += longueurPiece(pp) * Math.max(0, bb - a);
      }
      var pasLong = Math.min(reste, reste * (1 - Math.exp(-dt / 42)) + dt * 0.5);
      // La fin se regarde : passé la descente, le fil tire son dernier trait à vitesse de plume.
      if (pos >= TOTAL - 1 && (pos - (TOTAL - 1)) * geo.trajets[N].len >= geo.trajets[N].finDescente - 1) pasLong = Math.min(pasLong, dt * 1.5);
      while (pasLong > 1e-6 && pos < cible - 1e-7) {
        q = Math.floor(pos); fr = pos - q;
        var lp = Math.max(1, longueurPiece(q)), finPiece = Math.min(1, cible - q);
        var possible = (finPiece - fr) * lp, fait = Math.min(pasLong, possible), nfr = fr + fait / lp;
        if (q % 2 === 0) noterRythme(q / 2, fr, nfr, t);
        else {
          var fq = figures[(q - 1) / 2];
          fq.lent = rythme.lent;
        }
        pos = nfr >= 1 - 1e-7 ? q + 1 : q + nfr;
        pasLong -= fait;
        if (possible <= 1e-9) break;
      }
      repos = 0; aRendre = true; sale = true;
    } else {
      // La pointe attend : l'encre se dépose.
      repos += dt;
      var qT = Math.floor(pos), kD = -1, uD = 0;
      if (pos >= TOTAL - 1e-6) { kD = N; uD = 1; }
      else if (qT % 2 === 0) { kD = qT / 2; uD = pos - qT; }
      else if (pos === qT) { kD = (qT - 1) / 2; uD = 1; }
      if (kD >= 0 && pos > 0.02) {
        var tj = trajets[kD], derniere = tj.taches[tj.taches.length - 1];
        if (!derniere || Math.abs(derniere.u - uD) > 0.004) { derniere = { u: uD, r: 0 }; tj.taches.push(derniere); if (tj.taches.length > 12) tj.taches.shift(); }
        var rMax = geo.etroit ? 0.3 : pos >= TOTAL - 1e-6 ? 2.6 : 3.3;
        if (derniere.r < rMax - 0.03) { derniere.r += (rMax - derniere.r) * (1 - Math.exp(-dt / 1100)); aRendre = true; }
      }
    }
    // Tension : elle répond à l'instant au geste, sur toute la ligne visible.
    var visee = Math.min(1, rythme.vitesse / (1.15 * geo.H));
    var avant = tension;
    tension += (visee - tension) * (1 - Math.exp(-dt / (visee > tension ? 70 : 190)));
    if (Math.abs(tension - avant) > 0.0015) aRendre = true; else if (visee === 0 && tension < 0.002) tension = 0;
  }

  function noterRythme(kT, a, b, t) {
    var tab = trajets[kT].lent, valeur = t - tDepart < 1700 && kT === 0 ? 0.5 : rythme.lent;
    for (var j = Math.floor(a * M); j <= Math.min(M, Math.ceil(b * M)); j++) if (tab[j] < 0) tab[j] = valeur;
  }

  /* ---------- Rendu ---------- */

  /* ---------- Le pouce. Sans colonne droite, le fil descend au bord droit de l'écran, là où passe le pouce. Un doigt posé
     près de lui le tire à lui, sur une courte longueur ; relâché, le fil vibre un instant et reprend sa place. Seul le
     rendu est déplacé : le chemin du fil, l'avance de la pointe et le défilement ne changent pas. ---------- */

  // Distances en px : portée du doigt, demi-longueur de fil déplacée, plus grand écart, largeur où le fil répond autour de
  // sa gouttière. Ressort : [fréquence en Hz, amortissement], doigt posé puis doigt levé.
  var POUCE = { PORTEE: 96, LONGUEUR: 54, ECART: 13, LARGEUR: 72, TENU: [3.4, 0.7], LIBRE: [5, 0.2] };
  var pouce = { tenu: false, x: 0, y: 0, q: 0, v: 0, yc: 0, rendu: 0, plie: false };
  function toucher(e) {
    var d = e.touches && e.touches[0];
    if (!d || T.reduit.matches) { pouce.tenu = false; return; }
    pouce.tenu = true; pouce.x = d.clientX; pouce.y = d.clientY + window.scrollY;
  }
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (type) { window.addEventListener(type, toucher, { passive: true }); });
  function animerPouce(dt) {
    if (!geo || geo.colonne) { pouce.q = pouce.v = 0; return false; }
    var cible = 0;
    if (pouce.tenu) {
      var dx = pouce.x - geo.xs;
      cible = POUCE.ECART * Math.tanh(0.5 * dx / POUCE.ECART) * Math.exp(-dx * dx / (POUCE.PORTEE * POUCE.PORTEE));
      if (Math.abs(cible) < 0.5) cible = 0;   // au-delà de la portée, le fil ne sent rien
      // Le fil encore en mouvement glisse jusqu'au doigt ; au repos, il est pris là où le doigt se pose.
      if (Math.abs(cible) > 0.03) pouce.yc = Math.abs(pouce.q) < 0.5 ? pouce.y : pouce.yc + (pouce.y - pouce.yc) * (1 - Math.exp(-dt / 70));
    }
    if (cible === 0 && pouce.q === 0 && pouce.v === 0) return false;
    var r = pouce.tenu ? POUCE.TENU : POUCE.LIBRE, w = 2 * Math.PI * r[0], reste = Math.min(0.05, dt / 1000);
    while (reste > 1e-5) {
      var h = Math.min(0.006, reste);
      pouce.v += (w * w * (cible - pouce.q) - 2 * r[1] * w * pouce.v) * h; pouce.q += pouce.v * h; reste -= h;
    }
    if (Math.abs(cible) < 0.03 && Math.abs(pouce.q) < 0.04 && Math.abs(pouce.v) < 1.5) pouce.q = pouce.v = 0;
    if (Math.abs(pouce.q - pouce.rendu) < 0.02 && pouce.q !== 0) return false;
    pouce.rendu = pouce.q;
    return true;
  }

  function pousser(x, y, uu, v, demi, kk) {
    if (pouce.plie) {
      var dy = (y - pouce.yc) / POUCE.LONGUEUR;
      if (dy > -3 && dy < 3) { var pres = 1 - Math.min(1, Math.abs(x - geo.xs) / POUCE.LARGEUR); x += pouce.q * Math.exp(-dy * dy) * pres * pres * (3 - 2 * pres); }
    }
    if (nDonnees + 6 > donnees.length) { var plus = new Float32Array(donnees.length * 2); plus.set(donnees); donnees = plus; }
    donnees[nDonnees++] = x; donnees[nDonnees++] = y; donnees[nDonnees++] = uu; donnees[nDonnees++] = v; donnees[nDonnees++] = demi; donnees[nDonnees++] = kk;
  }
  // Ruban le long d'une courbe, de la longueur l0 à la longueur l1 ; larg(s) rend l'épaisseur du trait en px.
  function ruban(c, ox, oy, l0, l1, larg, kk, yMin, yMax) {
    if (l1 <= l0 || c.n < 2) return;
    var i0 = 0, n = c.n, ax, ay, bx, by, ad, bd, premier = true, px = 0, py = 0, pnx = 0, pny = 0, pd = 0;
    while (i0 < n - 2 && c.l[i0 + 1] <= l0) i0++;
    function point(i, s) { // position, normale et demi-largeur au point d'indice i ou à la longueur s entre i et i+1
      var f = (s - c.l[i]) / Math.max(1e-6, c.l[i + 1] - c.l[i]);
      var x = c.x[i] + (c.x[i + 1] - c.x[i]) * f, y = c.y[i] + (c.y[i + 1] - c.y[i]) * f;
      var tx = c.tx[i] + (c.tx[i + 1] - c.tx[i]) * f, ty = c.ty[i] + (c.ty[i + 1] - c.ty[i]) * f;
      var m = Math.hypot(tx, ty) || 1;
      return [x + ox, y + oy, -ty / m, tx / m, larg(s) / 2 + PLUME];
    }
    for (var i = i0; i < n - 1; i++) {
      var sa = Math.max(l0, c.l[i]), sb = Math.min(l1, c.l[i + 1]);
      if (sb <= sa) { if (c.l[i] >= l1) break; continue; }
      var A = premier ? point(i, sa) : [px, py, pnx, pny, pd], B = point(i, sb);
      premier = false; px = B[0]; py = B[1]; pnx = B[2]; pny = B[3]; pd = B[4];
      if ((A[1] < yMin && B[1] < yMin) || (A[1] > yMax && B[1] > yMax)) continue;
      ax = A[0]; ay = A[1]; ad = A[4]; bx = B[0]; by = B[1]; bd = B[4];
      pousser(ax + A[2] * ad, ay + A[3] * ad, 1, 0, ad, kk); pousser(ax - A[2] * ad, ay - A[3] * ad, -1, 0, ad, kk); pousser(bx + B[2] * bd, by + B[3] * bd, 1, 0, bd, kk);
      pousser(ax - A[2] * ad, ay - A[3] * ad, -1, 0, ad, kk); pousser(bx - B[2] * bd, by - B[3] * bd, -1, 0, bd, kk); pousser(bx + B[2] * bd, by + B[3] * bd, 1, 0, bd, kk);
      if (c.l[i + 1] >= l1) break;
    }
  }
  function disque(x, y, rayon, kk) {
    var d = rayon + PLUME;
    pousser(x - d, y - d, -1, -1, d, kk); pousser(x + d, y - d, 1, -1, d, kk); pousser(x + d, y + d, 1, 1, d, kk);
    pousser(x - d, y - d, -1, -1, d, kk); pousser(x + d, y + d, 1, 1, d, kk); pousser(x - d, y + d, -1, 1, d, kk);
  }
  function pointA(c, s) {
    var i = 0; while (i < c.n - 2 && c.l[i + 1] < s) i++;
    var f = Math.min(1, Math.max(0, (s - c.l[i]) / Math.max(1e-6, c.l[i + 1] - c.l[i])));
    return [c.x[i] + (c.x[i + 1] - c.x[i]) * f, c.y[i] + (c.y[i + 1] - c.y[i]) * f];
  }
  function epaisseur(lent) {
    var l = Math.pow(Math.max(0, lent), 2.1);
    return (geo.etroit ? 1.4 + 2.4 * l : geo.colonne ? 1.5 + 3.1 * l : 1.4 + 2.8 * l) * (1 - 0.3 * tension);
  }

  /* ---------- Les pièces mobiles : chacune est un ressort amorti. Le croquis fini lui donne son élan, le défilement
     la bouscule, de loin en loin elle bouge d'elle-même ; puis elle revient au repos. ---------- */

  var yAnime = window.scrollY;
  function lancer(m, r, force) {
    if (m.mode === 'cible') { var bo = m.bornes || [-1, 1]; r.c = bo[0] + (bo[1] - bo[0]) * r.hasard(); }
    else if (m.mode !== 'houle') r.v += force * (m.elan === undefined ? 1 : m.elan) * 2 * Math.PI * (m.freq || 0.6) * (force < 1 && r.hasard() < 0.5 ? -1 : 1);
  }
  function animerCroquis(t, dt) {
    var y = window.scrollY, H = window.innerHeight, souffle = (y - yAnime) / H, bouge = false;
    yAnime = y;
    if (T.reduit.matches || !geo) return false;
    for (var i = 0; i < N; i++) {
      var fg = figures[i], cq = CROQUIS[fg.nom], b = geo.boites[i];
      if (!fg.vie || !cq || !cq.mobiles.length) continue;
      if (b.y + b.h < y - 40 || b.y > y + H + 40) continue;   // hors de l'écran : au repos
      if (!fg.ressorts) fg.ressorts = cq.mobiles.map(function (m, k) {
        var hz = hasardSuite((m.graine || k + 1) * 9973 + i * 131);
        return { q: 0, v: 0, c: 0, u: 0, hasard: hz, suite: fg.vie + (m.mode === 'cible' ? 260 * k : 0), parti: false };
      });
      var pas = Math.min(0.05, dt / 1000);
      for (var k = 0; k < cq.mobiles.length; k++) {
        var m = cq.mobiles[k], r = fg.ressorts[k];
        // Une pièce qui avance ou qui va et vient d'elle-même se rend à la cadence du tremblement : quelques images par seconde.
        if (m.mode === 'boucle') { r.u = ((t - fg.vie) / 1000 / (m.periode || 12)) % 1; continue; }
        var w = 2 * Math.PI * (m.freq || 0.6), z = m.amorti === undefined ? 0.2 : m.amorti;
        if (t >= r.suite) { lancer(m, r, r.parti ? 0.45 : 1); r.parti = true; r.suite = t + 5200 + 4200 * r.hasard(); }
        r.v += (m.vent || 0) * 1.3 * w * souffle;
        r.v += (-w * w * (r.q - r.c) - 2 * z * w * r.v) * pas;
        r.q += r.v * pas;
        if (m.mode !== 'cible' && Math.abs(r.q) > 1.7) { r.q = r.q > 0 ? 1.7 : -1.7; r.v = 0; }
        r.u = r.q;
        if (m.mode === 'houle') r.u += 0.5 * Math.sin(2 * Math.PI * t / 1000 / (m.periode || 5) + (m.phase || 0));
        if (Math.abs(r.v) > 0.004 * w || Math.abs(r.q - r.c) > 0.004) bouge = true;
      }
    }
    return bouge;
  }
  var MVT = { px: 0, py: 0, ca: 1, sa: 0, dx: 0, dy: 0, kx: 1 };
  function mouvement(m, r) {
    MVT.px = MVT.py = MVT.sa = MVT.dx = MVT.dy = 0; MVT.ca = MVT.kx = 1;
    if (m.type === 'tourne') { var a = (m.amp || 10) * r.u * Math.PI / 180; MVT.px = m.pivot[0]; MVT.py = m.pivot[1]; MVT.ca = Math.cos(a); MVT.sa = Math.sin(a); }
    else if (m.type === 'glisse') { MVT.dx = m.axe[0] * r.u; MVT.dy = m.axe[1] * r.u; }
    else if (m.type === 'etire') { MVT.px = m.pivot[0]; MVT.py = m.pivot[1]; MVT.kx = 1 + (m.amp || 0.15) * r.u; }
    return MVT;
  }

  // Un trait de croquis, de son début à la longueur l1 (en parts de la largeur du croquis) : mis à l'échelle S, posé en
  // (ox, oy), écarté de sa variante v (tremblement, B px), déplacé par sa pièce mobile M. Rend vrai s'il a tracé ; « bout » garde sa fin.
  var tmpX = new Float32Array(2048), tmpY = new Float32Array(2048), bout = [0, 0];
  function tracerTrait(c, S, ox, oy, l1, ep, v, B, M, yMin, yMax) {
    if (l1 <= 0 || c.n < 2) return false;
    if (c.n > tmpX.length) { tmpX = new Float32Array(c.n * 2); tmpY = new Float32Array(c.n * 2); }
    var n = 0, i, bx = c.bx[v], by = c.by[v];
    for (i = 0; i < c.n; i++) {
      var x = c.x[i], y = c.y[i], fini = false;
      if (c.l[i] > l1) {
        var f = (l1 - c.l[i - 1]) / Math.max(1e-9, c.l[i] - c.l[i - 1]);
        x = c.x[i - 1] + (x - c.x[i - 1]) * f; y = c.y[i - 1] + (y - c.y[i - 1]) * f; fini = true;
      }
      if (M) { var rx = (x - M.px) * M.kx, ry = y - M.py; x = M.px + rx * M.ca - ry * M.sa + M.dx; y = M.py + rx * M.sa + ry * M.ca + M.dy; }
      tmpX[n] = ox + S * x + B * bx[i]; tmpY[n] = oy + S * y + B * by[i]; n++;
      if (fini) break;
    }
    if (n < 2) return false;
    var d = ep / 2 + PLUME, pnx = 0, pny = 0;
    for (i = 0; i < n; i++) {
      var a = i ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1, tx = tmpX[b] - tmpX[a], ty = tmpY[b] - tmpY[a], m = Math.hypot(tx, ty) || 1;
      var nx = -ty / m * d, ny = tx / m * d;
      if (i && !((tmpY[i - 1] < yMin && tmpY[i] < yMin) || (tmpY[i - 1] > yMax && tmpY[i] > yMax))) {
        var ax = tmpX[i - 1], ay = tmpY[i - 1], qx = tmpX[i], qy = tmpY[i];
        pousser(ax + pnx, ay + pny, 1, 0, d, 1); pousser(ax - pnx, ay - pny, -1, 0, d, 1); pousser(qx + nx, qy + ny, 1, 0, d, 1);
        pousser(ax - pnx, ay - pny, -1, 0, d, 1); pousser(qx - nx, qy - ny, -1, 0, d, 1); pousser(qx + nx, qy + ny, 1, 0, d, 1);
      }
      pnx = nx; pny = ny;
    }
    bout[0] = tmpX[n - 1]; bout[1] = tmpY[n - 1];
    return true;
  }

  // Une ligne entière (celle de la visite en cours, ou la précédente) jusqu'à la position p.
  function tracerLigne(etat, p, yMin, yMax, vivante) {
    var i, kT;
    for (kT = 0; kT <= N; kT++) {
      var c = etat.geoTrajets[kT], pT = 2 * kT, tab = etat.trajets[kT].lent;
      if (p <= pT) break;
      if (!(c.y[c.n - 1] < yMin || c.y[0] > yMax)) {
        var fin = Math.min(1, p - pT) * c.len;
        (function (c, tab) {
          // Le dernier trait, sous le contact, est un délié : passé le tournant, la ligne s'affine.
          ruban(c, 0, 0, 0, fin, function (s) {
            var ep = epaisseur(lire(tab, s / c.len));
            return c.finDescente === undefined || s <= c.finDescente ? ep : ep + (Math.min(ep, 1.7) - ep) * Math.min(1, (s - c.finDescente) / 140);
          }, 1, yMin, yMax);
        })(c, tab);
        etat.trajets[kT].taches.forEach(function (tc) {
          if (tc.u * c.len > fin + 0.5) return;
          var pt = pointA(c, tc.u * c.len);
          if (pt[1] > yMin && pt[1] < yMax) disque(pt[0], pt[1], epaisseur(lire(tab, tc.u)) / 2 + tc.r, 1);
        });
      }
      if (kT === N) break;
      var pF = pT + 1;
      if (p <= pF) break;
      var b = geo.boites[kT], fg = etat.figures[kT], gf = geo.figures[kT];
      if (b.y + b.h + 20 < yMin || b.y - 20 > yMax) continue;
      var epAvant = epaisseur(lire(tab, 1)), epApres = epaisseur(lire(etat.trajets[kT + 1].lent, 0)), pf = Math.min(1, p - pF);
      disque(geo.xs, b.y - 10, epAvant / 2 - 0.15, 1);
      if (p >= pF + 1) disque(geo.xs, b.y + b.h + 10, epApres / 2 - 0.15, 1);
      if (!gf.ok || fg.droit) {
        // Pas de croquis ici : le fil descend tout droit.
        var ligne = { x: [geo.xs, geo.xs], y: [b.y - 10, b.y + b.h + 10] }; mesurer(ligne);
        (function (epD, long) {
          ruban(ligne, 0, 0, 0, pf * long, function (s) { var u = s / long; return u < 0.5 ? epAvant + (epD - epAvant) * seuil(0, 0.3, u) : epD + (epApres - epD) * seuil(0.7, 1, u); }, 1, yMin, yMax);
        })(epaisseur(fg.lent), ligne.len);
        if (vivante && pf < 1) disque(geo.xs, b.y - 10 + pf * ligne.len, epaisseur(rythme.lent) / 2 + 0.5, 1);
      } else {
        // Le fil entre dans le croquis par un raccord, et en ressort par un autre quand le croquis est fini.
        var ep = epaisseurCroquis(gf.S), lp = pf * gf.L, lx = lp - gf.LA;
        (function (LA, LX) {
          ruban(gf.entree, 0, 0, 0, Math.min(lp, LA), function (s) { return epAvant + (ep - epAvant) * seuil(0, Math.min(40, LA), s); }, 1, yMin, yMax);
          if (lx > 0) ruban(gf.sortie, 0, 0, 0, lx, function (s) { return ep + (epApres - ep) * seuil(Math.max(0, LX - 40), LX, s); }, 1, yMin, yMax);
        })(gf.LA, gf.LX);
        if (vivante && pf < 1) {
          var pt = lp < gf.LA - 0.5 ? pointA(gf.entree, lp) : lx > 0.5 ? pointA(gf.sortie, lx) : null;
          if (pt) disque(pt[0], pt[1], ep * 0.5 + 0.9, 1);
        }
      }
    }
    if (vivante && p > 0 && p < TOTAL) {
      // La pointe de la ligne.
      var q = Math.floor(p), fr = p - q;
      if (q % 2 === 0) { var cc = etat.geoTrajets[q / 2], pp = pointA(cc, fr * cc.len); disque(pp[0], pp[1], epaisseur(rythme.lent) / 2 + 0.5, 1); }
    }
  }

  // Les croquis de la visite en cours : chacun tracé jusqu'à sa part a, dans l'ordre de sa suite de traits.
  function epaisseurCroquis(S) { return (1.25 + 1.5 * Math.min(1, S / 600)) * (geo.colonne ? 1 : 0.9); }
  function tracerCroquis(yMin, yMax) {
    for (var i = 0; i < N; i++) {
      var fg = figures[i], gf = geo.figures[i], cq = CROQUIS[fg.nom];
      if (!(fg.a > 0) || !gf.ok || !cq) continue;
      if (gf.oy + gf.h + 20 < yMin || gf.oy - 20 > yMax) continue;
      var S = gf.S, ep = epaisseurCroquis(S), B = tremble * Math.max(0.4, Math.min(1, S / 520)), plume = null;
      // Pendant l'ouverture, rien n'est tracé plus bas que le sujet qui se déroule : le croquis ne passe jamais sur la phrase suivante.
      var bas = fg.a < 1 ? Math.min(yMax, geo.boites[i].y + geo.boites[i].h + (geo.colonne ? 10 : 2)) : yMax;
      for (var n = 0; n < cq.suite.length; n++) {
        var tr = cq.suite[n];
        if (fg.a <= tr.t0) break;
        var part = Math.min(1, (fg.a - tr.t0) / (tr.t1 - tr.t0));
        if (tracerTrait(tr.c, S, gf.ox, gf.oy, part * tr.c.len, ep, variante, B, fg.ressorts && tr.m >= 0 ? mouvement(cq.mobiles[tr.m], fg.ressorts[tr.m]) : null, yMin, bas) && part < 1) plume = [bout[0], bout[1]];
      }
      fg.plume = plume ? plume[1] : null;
      if (plume && plume[1] < bas) disque(plume[0], plume[1], ep * 0.5 + 0.9, 1);   // la plume : un point d'encre là où elle trace
    }
  }

  /* ---------- Listes de détail : un fil d'encre descend à gauche, chaque élément y est accroché par un anneau.
     L'anneau se remplit quand l'élément est passé sous les yeux. Pour le parcours, ce fil est la frise. ---------- */

  function anneau(cx, cy, r, graine) {
    var c = { x: [], y: [] }, n = 18, e = 0.1 * Math.sin(graine * 3.1), rot = graine * 1.7;
    for (var i = 0; i <= n + 1; i++) {   // un peu plus d'un tour : la plume ferme l'anneau en repassant sur son départ
      var a = 2 * Math.PI * i / n - Math.PI / 2, rr = r * (1 + e * Math.cos(2 * a + rot)) * (1 + 0.035 * Math.sin(3 * a + graine));
      c.x.push(cx + rr * Math.cos(a)); c.y.push(cy + rr * Math.sin(a));
    }
    return mesurer(c);
  }
  function tracerListes(t, yMin, yMax) {
    var y0 = window.scrollY, reduit = T.reduit.matches;
    for (var i = 0; i < N; i++) {
      var s = sujets[i];
      if (s.d === 1 || !s.items.length) continue;
      var rd = s.detail.getBoundingClientRect(), bas = rd.bottom + y0 - 3;
      if (bas < yMin || rd.top + y0 > yMax || rd.height < 4) continue;
      var liste = s.items[0].parentNode, inter = parseFloat(getComputedStyle(liste).lineHeight) || 26, centres = [], x = 0, j;
      var frise = !geo.etroit && liste.classList.contains('dates');
      var rayon = geo.etroit ? 4.2 : 4.8;
      for (j = 0; j < s.items.length; j++) {
        var r = s.items[j].getBoundingClientRect();
        if (j === 0) {
          // Liste datée : le fil passe entre la colonne des périodes et le texte. Sinon, dans la gouttière de gauche.
          var texte = frise ? s.items[0].querySelector('.quoi') : null;
          x = texte ? texte.getBoundingClientRect().left - (parseFloat(getComputedStyle(s.items[0]).columnGap) || 40) / 2 : r.left + rayon + 2.5;
        }
        centres.push(r.top + y0 + inter / 2);
      }
      var debut = centres[0] - inter * 0.62, total = centres[centres.length - 1] - debut;
      var long = Math.min(total + 30, bas - debut + (s.d === 2 ? 0 : 30));   // le fil descend avec le détail qui se déroule ; 30 px de plus : le dernier anneau se ferme lui aussi
      // Le fil s'interrompt dans chaque anneau : l'anneau est enfilé dessus.
      for (j = 0; j < centres.length && long > 1; j++) {
        var ya = j === 0 ? debut : centres[j - 1] + rayon + 1.2, yb = Math.min(centres[j] - rayon - 1.2, debut + long);
        if (yb - ya < 1.5) continue;
        var fil = { x: [], y: [] }, pas = Math.max(2, Math.round((yb - ya) / 7));
        for (var q = 0; q <= pas; q++) { var yy = ya + (yb - ya) * q / pas; fil.x.push(x + 0.6 * Math.sin(yy / 23 + i) * Math.min(1, (yy - ya) / 10, (yb - yy) / 10)); fil.y.push(yy); }
        mesurer(fil);
        ruban(fil, 0, 0, 0, fil.len, function () { return 1.15 * geo.ech; }, 1, yMin, yMax);
      }
      for (j = 0; j < centres.length; j++) {
        var arrive = long - (centres[j] - debut) + 5;
        if (arrive <= 0 || centres[j] > bas) break;
        var an = anneau(x, centres[j], rayon, j * 1.9 + i * 0.7), el = s.items[j];
        ruban(an, 0, 0, 0, Math.min(1, arrive / 26) * an.len, function () { return 1.25 * geo.ech; }, 1, yMin, yMax);
        if (el.classList.contains('lu')) {
          // L'anneau se remplit : l'encre gagne du centre vers le bord.
          var plein = reduit || el.__tLu === undefined ? 1 : Math.min(1, (t - el.__tLu) / 320);   // sans instant : plein depuis une visite précédente
          if (plein < 1) aRendre = true;
          disque(x, centres[j], Math.max(0.4, (rayon - 0.4) * plein - PLUME * 0.55), 1);
        }
      }
    }
  }

  /* ---------- La signature : le tracé livré (signature.json, copié tel quel), écrit par la même plume une fois le fil
     arrivé : traits dans l'ordre de la main, levées de plume, plein et délié mesurés sur l'original, pente gardée.
     Le signe du bas, marqué optionnel, n'est pas tracé. Rien n'est tracé tant que le fichier n'existe pas. ---------- */

  var signature = { donnees: null, place: document.querySelector('.signature'), av: 0, t0: 0, joue: false, faite: false, geo: null, cle: 0 };
  function recevoirSignature(d) {
    if (!d || !d.traits || !d.traits.length || !signature.place) return;
    var traits = d.traits.filter(function (tr) { return !tr.optionnel && tr.points && tr.points.length > 1; });
    if (!traits.length) return;
    // Cadre : celui des traits tracés. Les proportions de l'original sont gardées.
    var x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    traits.forEach(function (tr) { tr.points.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }); });
    var marge = (d.epaisseur_moyenne || 0.015) * 1.2;
    x0 -= marge; x1 += marge; y0 -= marge * d.largeur / d.hauteur; y1 += marge * d.largeur / d.hauteur;
    signature.donnees = { traits: traits, x0: x0, y0: y0, l: x1 - x0, h: y1 - y0, largeur: d.largeur, hauteur: d.hauteur,
      fin: d.t_fin_sans_optionnel || traits[traits.length - 1].points[traits[traits.length - 1].points.length - 1][2],
      duree: (d.duree_conseillee_s || 4) * 1000 * (d.t_fin_sans_optionnel || 1), epaisseur: d.epaisseur_moyenne || 0.015 };
    signature.place.style.aspectRatio = ((x1 - x0) * d.largeur) + ' / ' + ((y1 - y0) * d.hauteur);
    racine.classList.add('avec-signature');
    signature.place.addEventListener('click', function () { signature.joue = true; signature.faite = true; signature.t0 = 0; signature.av = 0; aRendre = true; });
    aRendre = true;
  }
  if (T.signature) recevoirSignature(T.signature);   // demandé par tempo.js une fois la page arrivée

  // Les traits à la taille de l'emplacement : points espacés d'un peu plus d'un pixel, instant et largeur d'encre de chacun.
  function geometrieSignature(larg) {
    var d = signature.donnees, ex = larg / d.l, ey = ex * d.hauteur / d.largeur;   // px par unité, en x et en y
    return d.traits.map(function (tr) {
      var c = { x: [], y: [], t: [], e: [] }, P = tr.points, E = tr.epaisseurs || [], px = -9, py = -9;
      for (var i = 0; i < P.length; i++) {
        var x = (P[i][0] - d.x0) * ex, y = (P[i][1] - d.y0) * ey;
        if (i > 0 && i < P.length - 1 && Math.hypot(x - px, y - py) < 1.15) continue;
        c.x.push(x); c.y.push(y); c.t.push(P[i][2] / d.fin); c.e.push((E[i] || d.epaisseur) * ex);
        px = x; py = y;
      }
      return mesurer(c);
    });
  }
  function tracerSignature(t, yMin, yMax) {
    var d = signature.donnees;
    if (!d) return;
    var r = signature.place.getBoundingClientRect(), y0 = window.scrollY;
    if (!r.width) return;
    if (T.reduit.matches) { signature.av = 1; signature.faite = true; signature.joue = false; }
    else {
      // Elle se joue une fois, au passage : le fil est arrivé, l'emplacement est à l'écran. Un clic la rejoue.
      if (!signature.faite && pos >= TOTAL - 1e-6 && r.top < geo.H * 0.94 && r.bottom > 0) { signature.joue = true; signature.faite = true; signature.t0 = 0; }
      if (signature.joue) {
        if (!signature.t0) signature.t0 = t + 120;
        signature.av = Math.max(0, Math.min(1, (t - signature.t0) / d.duree));
        if (signature.av >= 1) signature.joue = false;
        aRendre = true;
      }
    }
    if (signature.av <= 0 || r.bottom + y0 < yMin || r.top + y0 > yMax) return;
    if (!signature.geo || Math.abs(signature.cle - r.width) > 0.5) { signature.geo = geometrieSignature(r.width); signature.cle = r.width; }
    var plume = null, av = signature.av, ox = r.left, oy = r.top + y0;
    signature.geo.forEach(function (c) {
      if (c.t[0] > av) return;
      var fin = c.len, k = 0;
      if (c.t[c.n - 1] > av) {
        var i = 1; while (i < c.n - 1 && c.t[i] < av) i++;
        var f = (av - c.t[i - 1]) / Math.max(1e-6, c.t[i] - c.t[i - 1]);
        fin = c.l[i - 1] + (c.l[i] - c.l[i - 1]) * f;
        plume = [ox + c.x[i - 1] + (c.x[i] - c.x[i - 1]) * f, oy + c.y[i - 1] + (c.y[i] - c.y[i - 1]) * f];
      }
      // Plein et délié : la largeur d'encre mesurée sur l'original, à l'échelle ; le bord du trait la complète d'un demi-pixel.
      ruban(c, ox, oy, 0, fin, function (l) { while (k < c.n - 2 && c.l[k + 1] < l) k++; while (k > 0 && c.l[k] > l) k--; return Math.max(0.7, c.e[k] - 0.9); }, 1, yMin, yMax);
    });
    if (plume && signature.joue) disque(plume[0], plume[1], 1.3, 1);
  }

  var largeurToile = 0, hauteurToile = 0, densite = 1;
  function tailler() {
    var W = document.documentElement.clientWidth, H = window.innerHeight;
    densite = Math.min(2, window.devicePixelRatio || 1);
    var h = Math.ceil(H * 1.7);
    if (W !== largeurToile || h !== hauteurToile) {
      largeurToile = W; hauteurToile = h;
      toile.width = Math.round(W * densite); toile.height = Math.round(h * densite);
      toile.style.width = W + 'px'; toile.style.height = h + 'px';
      gl.viewport(0, 0, toile.width, toile.height);
    }
  }

  // Le tremblement : les croquis ouverts passent d'une variante à l'autre, quelques fois par seconde.
  var variante = 0, varianteRendue = -1, tremble = 0, CADENCE = 150;
  function croquisVivant(t) {
    if (T.reduit.matches || !geo || Math.floor(t / CADENCE) % VARIANTES === varianteRendue) return false;
    var y = window.scrollY;
    for (var i = 0; i < N; i++) {
      var b = geo.boites[i];
      if (figures[i].a > 0 && geo.figures[i].ok && b.y + b.h > y && b.y < y + geo.H) return true;
    }
    return false;
  }

  function rendre(t) {
    var y = window.scrollY, H = geo.H;
    variante = T.reduit.matches ? 0 : Math.floor(t / CADENCE) % VARIANTES; varianteRendue = variante;
    tremble = T.reduit.matches ? 0 : geo.colonne ? 0.62 : 0.5;
    hautToile = Math.round(y - 0.35 * H);
    toile.style.transform = 'translate3d(0,' + hautToile + 'px,0)';
    nDonnees = 0;
    var yMin = hautToile - 30, yMax = hautToile + hauteurToile + 30;
    pouce.plie = pouce.q !== 0 && !geo.colonne;
    if (ancien) tracerLigne({ geoTrajets: geo.anciens, trajets: ancien.trajets, figures: ancien.figures }, ancien.pos, yMin, yMax, false);
    var nAncien = nDonnees;
    tracerLigne({ geoTrajets: geo.trajets, trajets: trajets, figures: figures }, pos, yMin, yMax, true);
    pouce.plie = false;
    tracerCroquis(yMin, yMax);
    tracerListes(t, yMin, yMax);
    tracerSignature(t, yMin, yMax);
    gl.clear(gl.COLOR_BUFFER_BIT);
    yRendu = y;
    if (!nDonnees) return;
    gl.bufferData(gl.ARRAY_BUFFER, donnees.subarray(0, nDonnees), gl.DYNAMIC_DRAW);
    gl.uniform2f(u.u_taille, largeurToile, hauteurToile);
    gl.uniform1f(u.u_haut, hautToile);
    gl.uniform1f(u.u_plume, PLUME);
    function lot(debut, fin, teinte, alpha) {
      if (fin <= debut) return;
      gl.uniform3f(u.u_encre, teinte[0], teinte[1], teinte[2]);
      gl.uniform1f(u.u_alpha, alpha);
      gl.drawArrays(gl.TRIANGLES, debut / 6, (fin - debut) / 6);
    }
    lot(0, nAncien, couleur, 0.2);
    lot(nAncien, nDonnees, couleur, 0.94);
  }

  /* ---------- Interface avec tempo.js ---------- */

  var tMouvement = 0, eveil = 0;
  T.fil = {
    image: function (t, dt) {
      if (perdu) return;
      if (aRefaire) { tailler(); aRefaire = false; aRendre = true; }
      // La mise en page bouge pendant une ouverture : la ligne la suit.
      var y = window.scrollY;
      if (T.mouvement) tMouvement = t;
      var ouvre = t - tMouvement < 200;
      var bouge = animerCroquis(t, dt);
      if (animerPouce(dt)) aRendre = true;
      if (ouvre || aRendre || y !== yRendu || tension > 0 || !geo || t - tDepart < 2500) eveil = t + 2600;
      if (t > eveil) {
        // Rien ne bouge dans la page : aucune lecture de mise en page. Seuls les croquis vivent (tremblement, pièce mobile).
        if (bouge || croquisVivant(t)) rendre(t);
        return;
      }
      construire();
      avancer(t, dt);
      if (ouvre || aRendre || y !== yRendu || bouge || croquisVivant(t)) { aRendre = false; rendre(t); }
      if (sale) { sale = false; T.aEcrire(); }
    },
    refaire: function () { aRefaire = true; },
    signer: function (d) { if (!signature.donnees) recevoirSignature(d); },
    // Ce que le navigateur garde pour la prochaine visite : jusqu'où la ligne est allée, le rythme par trajet.
    trace: function () {
      return {
        pos: pos >= TOTAL - 1e-6 ? 99 : +pos.toFixed(3),
        lent: trajets.map(function (tj) { var s = ''; for (var j = 0; j <= M; j += 2) s += Math.round(Math.max(0, tj.lent[j] < 0 ? 0.5 : tj.lent[j]) * 9); return s; })
      };
    },
    etat: function () {
      return { pos: +pos.toFixed(3), total: TOTAL, colonne: geo ? geo.colonne : null, tension: +tension.toFixed(3), sommets: nDonnees / 6, figures: figures.map(function (fg) { return +fg.a.toFixed(4); }), tailles: geo ? geo.figures.map(function (gf) { return gf.ok ? [+gf.S.toFixed(1), +gf.SF.toFixed(1)] : null; }) : [], finis: figures.map(function (fg) { return fg.vie ? 1 : 0; }), noms: figures.map(function (fg) { return fg.nom; }), croquis: Object.keys(CROQUIS).length, droits: figures.map(function (fg) { return fg.droit ? 1 : 0; }), mobiles: figures.map(function (fg) { return fg.ressorts ? fg.ressorts.map(function (r) { return +r.u.toFixed(3); }) : null; }), depart: geo ? [Math.round(geo.nom[0]), Math.round(geo.nom[1])] : null, signature: signature.donnees ? +signature.av.toFixed(2) : null, boites: geo ? geo.boites.map(function (b, i) { var gf = geo.figures[i]; return gf.ok ? [Math.round(gf.ox), Math.round(gf.oy), Math.round(gf.S), Math.round(gf.h)] : [Math.round(b.x), Math.round(b.y), Math.round(b.l), Math.round(b.h)]; }) : [], xs: geo ? Math.round(geo.xs) : 0, ancien: !!ancien, plumes: figures.map(function (fg) { return typeof fg.plume === 'number' ? Math.round(fg.plume) : null; }), pouce: { q: +pouce.q.toFixed(2), y: Math.round(pouce.yc), tenu: pouce.tenu } };
    }
  };
})();
