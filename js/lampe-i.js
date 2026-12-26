/* lampe-i.js : la lettre « i » d'un nom composé en grand devient une petite lampe à tirette.
   Script classique, sans dépendance. Interface : LampeI.monter(nom, options), LampeI.regler(mode), LampeI.demonter().
   La lettre reste dans le texte. Sa géométrie est lue sur le glyphe réel, au corps courant, puis la lampe est
   calculée par un shader (lancer de rayons sur des volumes simples) dans un petit canvas posé sur la lettre. */
(function (racine) {
  'use strict';

  var TAN = 0.12;        // inclinaison de la vue : on voit un peu le dessus du fût et du socle
  var GLOBE = 1.2;       // diamètre du globe, en diamètres du point de la lettre (1,25 au plus)
  var DEBORD = 0.12;     // débord du socle de chaque côté, en largeurs de fût (0,15 au plus)
  var ECART = 0.55;      // distance de la chaînette au bord droit du fût, en largeurs de fût
  var N = 16;            // maillons simulés
  var NB = 24;           // billes dessinées au plus
  var PAS = 1 / 240;     // pas de la simulation, en secondes
  var PERIODE = 0.62;    // période du balancement, en secondes

  var inst = null;
  var son = { ctx: null, sortie: null, bruit: null, joues: 0 };

  /* ---------- Outils ---------- */

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }

  function lireCouleur(texte) {
    var n = (texte || '').match(/-?\d*\.?\d+(e-?\d+)?/g);
    if (!n || n.length < 3) return [0, 0, 0];
    var k = /^color\(/.test(texte) ? 1 : 1 / 255;
    return [borne(n[0] * k, 0, 1), borne(n[1] * k, 0, 1), borne(n[2] * k, 0, 1)];
  }

  function reduit() {
    return !!(racine.matchMedia && racine.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* Pas de la grille sur laquelle le navigateur cale les boîtes et les lignes de base, en px CSS.
     Une bordure plus fine qu'un pixel d'écran est ramenée à un pixel d'écran : sa hauteur donne le pas
     (0,5 sur un écran de densité 2, 1 quand la densité est simulée par les outils de test). */
  var grille = { dpr: 0, pas: 1 };
  function pasEcran() {
    var dpr = racine.devicePixelRatio || 1;
    if (grille.dpr === dpr) return grille.pas;
    var e = document.createElement('div');
    e.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;border:0 solid transparent;border-top-width:0.01px;visibility:hidden;pointer-events:none';
    document.body.appendChild(e);
    var h = e.getBoundingClientRect().height;
    document.body.removeChild(e);
    grille.dpr = dpr;
    grille.pas = h > 0.01 && h <= 1 ? h : 1 / dpr;
    return grille.pas;
  }
  function caler(v, pas, sens) { return (sens < 0 ? Math.floor(v / pas + 1e-4) : sens > 0 ? Math.ceil(v / pas - 1e-4) : Math.round(v / pas)) * pas; }
  // La ligne de base telle que le navigateur la dessine : calée sur la grille.
  function ligneDeBase(rl, m) { return caler(rl.top + m.dessus, pasEcran(), 0); }

  function poserStyles() {
    if (document.getElementById('lampe-i-styles')) return;
    var s = document.createElement('style');
    s.id = 'lampe-i-styles';
    s.textContent = [
      '.lampe-i{position:relative}',
      '.lampe-i[data-lampe-etat="lampe"]{-webkit-text-fill-color:transparent;text-shadow:none!important}',
      '.lampe-i>canvas{position:absolute;left:0;top:0;z-index:2;display:block;max-width:none;pointer-events:none}',
      '.lampe-i-tirette{position:absolute;left:0;top:0;z-index:3;box-sizing:border-box;margin:0;padding:0;border:0;',
      'border-radius:0;background:none;color:inherit;font:inherit;-webkit-appearance:none;appearance:none;outline:none;',
      'cursor:grab;touch-action:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}',
      '.lampe-i-tirette.tenue{cursor:grabbing}',
      '.lampe-i[data-lampe-etat="repli"] .lampe-i-tirette{cursor:pointer}',
      '.lampe-i-tirette::after{content:"";position:absolute;left:50%;top:50%;width:var(--lampe-anneau,18px);',
      'height:var(--lampe-anneau,18px);transform:translate(-50%,-50%);border-radius:50%;',
      'box-shadow:0 0 0 1.5px currentColor;opacity:0}',
      '.lampe-i-tirette:focus-visible::after{opacity:1}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ---------- La lettre ---------- */

  function trouverLettre(nom, donnee) {
    if (donnee) return { el: donnee, cree: false };
    var l = nom.querySelector('[data-lampe-i]') || nom.querySelector('.i');
    if (l) return { el: l, cree: false };
    var marcheur = document.createTreeWalker(nom, NodeFilter.SHOW_TEXT), n, dernier = null;
    while ((n = marcheur.nextNode())) if (n.nodeValue.indexOf('i') >= 0) dernier = n;
    if (!dernier) return null;
    var apres = dernier.splitText(dernier.nodeValue.lastIndexOf('i'));
    apres.splitText(1);
    var span = document.createElement('span');
    span.setAttribute('data-lampe-i', '');
    apres.parentNode.insertBefore(span, apres);
    span.appendChild(apres);
    return { el: span, cree: true };
  }

  function texteDe(lettre) {
    for (var c = lettre.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.nodeValue.trim()) return c;
    return null;
  }

  /* Lit le glyphe réel : la lettre est dessinée au corps courant dans un canvas agrandi, puis ses bords sont
     relevés sur les pixels. Résultat en px CSS, depuis l'origine du glyphe, y vers le haut depuis la ligne de base. */
  function mesurerGlyphe(lettre) {
    var noeud = texteDe(lettre);
    if (!noeud) return null;
    var car = noeud.nodeValue.trim().charAt(0);
    var cs = getComputedStyle(lettre);
    var corps = parseFloat(cs.fontSize);
    if (!(corps > 0)) return null;
    // Ce que la page a réellement composé : la chasse de la lettre et la place de sa ligne de base dans sa boîte.
    var plage = document.createRange();
    plage.selectNodeContents(noeud);
    var chasse = plage.getBoundingClientRect().width;
    var sonde = document.createElement('span');
    sonde.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    lettre.appendChild(sonde);
    var dessus = sonde.getBoundingClientRect().top - lettre.getBoundingClientRect().top;
    lettre.removeChild(sonde);
    var cle = [car, cs.fontStyle, cs.fontWeight, cs.fontStretch, cs.fontSize, cs.fontFamily, cs.fontVariationSettings, cs.fontOpticalSizing, chasse.toFixed(2), dessus.toFixed(2)].join('|');
    if (inst && inst.glyphe && inst.glyphe.cle === cle && !inst.glyphe.douteux) return inst.glyphe;

    // Le canvas est placé sous la lettre le temps de la mesure : il hérite de ses réglages de police.
    var c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;letter-spacing:0;word-spacing:0';
    lettre.appendChild(c);

    var police = cs.fontStyle + ' ' + cs.fontWeight + ' ' + corps + 'px ' + cs.fontFamily;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = police;
    var tm = ctx.measureText(car);
    var avance = tm.width, approche = parseFloat(cs.letterSpacing) || 0;
    // Si le canvas n'a pas dessiné avec la police de la page (police pas encore prête), sa chasse le trahit.
    var tolerance = Math.max(0.5, corps * 0.008);
    var douteux = Math.abs(avance + approche - chasse) > tolerance && Math.abs(avance - chasse) > tolerance;
    var monte = (tm.actualBoundingBoxAscent > 0 ? tm.actualBoundingBoxAscent : corps) + corps * 0.12 + 3;
    var descend = Math.max(tm.actualBoundingBoxDescent || 0, 0) + corps * 0.12 + 3;
    var marge = corps * 0.35 + 3;
    var E = borne(Math.round(1900 / (monte + descend)), 4, 16);
    var w = Math.ceil((avance + 2 * marge) * E), h = Math.ceil((monte + descend) * E);
    c.width = w; c.height = h;
    ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(E, 0, 0, E, marge * E, monte * E);
    ctx.font = police;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    ctx.fillText(car, 0, 0);
    var px = ctx.getImageData(0, 0, w, h).data;
    lettre.removeChild(c);

    function a(x, y) { return px[(y * w + x) * 4 + 3] / 255; }
    function somme(x0, x1, y0, y1, parRangee) {     // profil de couverture, par rangée ou par colonne
      var n = parRangee ? y1 - y0 : x1 - x0, p = new Float32Array(n), x, y;
      for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) p[parRangee ? y - y0 : x - x0] += a(x, y);
      var d = parRangee ? x1 - x0 : y1 - y0;
      for (x = 0; x < n; x++) p[x] /= d;
      return p;
    }
    function etendue(p, seuil) {                      // premier et dernier indices au-dessus du seuil
      var i = 0, j = p.length - 1;
      while (i < p.length && p[i] <= seuil) i++;
      while (j >= 0 && p[j] <= seuil) j--;
      return i > j ? null : [i, j + 1];
    }
    function masse(p, i0, i1) {                       // bords d'un créneau : barycentre plus ou moins la demi-masse
      var m = 0, b = 0, i;
      for (i = i0; i < i1; i++) { m += p[i]; b += p[i] * (i + 0.5); }
      return m > 0 ? [b / m - m / 2, b / m + m / 2] : null;
    }
    function franchit(p, i, sens) {                   // passage à mi-couverture, interpolé, en partant de l'intérieur
      for (; i >= 0 && i < p.length; i += sens) {
        var j = i + sens, v = j >= 0 && j < p.length ? p[j] : 0;
        if (p[i] >= 0.5 && v < 0.5) return i + 0.5 + sens * (p[i] - 0.5) / (p[i] - v);
      }
      return null;
    }

    // Deux masses séparées par un blanc : le point en haut, le fût en bas.
    var rang = somme(0, w, 0, h, true), blocs = [], debut = -1, y;
    for (y = 0; y <= h; y++) {
      var plein = y < h && rang[y] * w > 0.5;
      if (plein && debut < 0) debut = y;
      if (!plein && debut >= 0) { blocs.push([debut, y]); debut = -1; }
    }
    if (blocs.length < 2) return null;
    var bp = blocs[0], bf = blocs[blocs.length - 1];
    if (bf[1] - bf[0] < bp[1] - bp[0]) return null;

    // Le fût : bords relevés sur sa partie médiane, puis haut et bas relevés dans l'axe.
    var hf = bf[1] - bf[0];
    var col = somme(0, w, bf[0] + Math.round(hf * 0.35), bf[0] + Math.round(hf * 0.65), false);
    var ec = etendue(col, 0.02);
    if (!ec) return null;
    var fut = masse(col, ec[0], ec[1]);
    var lf = fut[1] - fut[0], axe = (fut[0] + fut[1]) / 2;
    var cx0 = Math.max(0, Math.round(axe - lf * 0.25)), cx1 = Math.min(w, Math.round(axe + lf * 0.25));
    var rf = somme(cx0, cx1, 0, h, true);
    var milieu = Math.round((bf[0] + bf[1]) / 2);
    var haut = franchit(rf, milieu, -1), bas = franchit(rf, milieu, 1);
    if (haut === null || bas === null) return null;

    // Le point : sa boîte, bord par bord.
    var pc = somme(0, w, bp[0], bp[1], false), ep = etendue(pc, 0.02);
    if (!ep) return null;
    var mi = Math.round((ep[0] + ep[1]) / 2);
    var pg = franchit(somme(ep[0], ep[1], Math.round(bp[0] + (bp[1] - bp[0]) * 0.4), Math.round(bp[0] + (bp[1] - bp[0]) * 0.6), false), mi - ep[0], -1);
    var pd = franchit(somme(ep[0], ep[1], Math.round(bp[0] + (bp[1] - bp[0]) * 0.4), Math.round(bp[0] + (bp[1] - bp[0]) * 0.6), false), mi - ep[0], 1);
    var bande = somme(Math.round(mi - (ep[1] - ep[0]) * 0.1), Math.round(mi + (ep[1] - ep[0]) * 0.1) + 1, Math.max(0, bp[0] - 2), Math.min(h, bp[1] + 2), true);
    var my = Math.round((bp[0] + bp[1]) / 2) - Math.max(0, bp[0] - 2);
    var ph = franchit(bande, my, -1), pb = franchit(bande, my, 1);
    if (pg === null || pd === null || ph === null || pb === null) return null;
    pg += ep[0]; pd += ep[0]; ph += Math.max(0, bp[0] - 2); pb += Math.max(0, bp[0] - 2);

    function X(v) { return v / E - marge; }
    function Y(v) { return monte - v / E; }
    return {
      cle: cle, car: car, corps: corps, chasse: chasse, dessus: dessus, douteux: douteux,
      x0: X(fut[0]), x1: X(fut[1]), xh: Y(haut), base: Y(bas),
      pcx: X((pg + pd) / 2), pcy: Y((ph + pb) / 2), pd: ((pd - pg) + (pb - ph)) / 2 / E
    };
  }

  /* La lampe, déduite du glyphe. Mêmes unités que la mesure. */
  function geometrie(m) {
    var W = m.x1 - m.x0, r = W / 2, ax = (m.x0 + m.x1) / 2;
    var Rg = GLOBE * m.pd / 2;
    var Rs = r + DEBORD * W, hs = Math.max(0.12 * W, 0.9);
    var ys = m.base + Rs * TAN * 0.96;                 // le bord avant du socle touche la ligne de base
    var vide = Math.max(m.pcy - Rg - m.xh, 0.5);       // jour entre le haut du fût et le globe
    var hd = Math.max(0.3 * vide, 0.1 * W);            // hauteur de la douille sous le globe
    var g = { W: W, ax: ax, r: r, Rg: Rg };
    g.socle = [ax, ys, ys + hs, Rs];
    g.fut = [ax, ys + hs * 0.5, m.xh - r * TAN * 0.74, r];   // le dessus du fût, vu d'en haut, encadre la hauteur d'x
    g.globe = [m.pcx, m.pcy, Rg];
    g.douille = [m.pcx, m.pcy - Rg - hd, m.pcy - 0.84 * Rg, 0.52 * Rg];
    g.col = [ax, m.xh - 0.3 * W, m.pcx, m.pcy - Rg - hd * 0.5, Math.max(0.14 * W, 0.45)];
    var yb = m.pcy - Rg - hd * 0.5, xa = m.x1 + ECART * W;
    var rEmbout = Math.max(0.085 * W, 0.6);
    g.bras = [xa, yb, Math.max(0.05 * W, 0.4), rEmbout];
    g.ancre = { x: xa, y: yb - rEmbout * 0.5 };
    g.perle = Math.max(0.27 * W, 1.5);
    g.L = g.ancre.y - (m.base + 0.47 * (m.xh - m.base));
    g.maillon = g.L / N;
    g.bille = Math.max(g.maillon / 2.3, 0.42);
    g.course = Math.max(0.55 * W, 5);                  // course de la tirette
    g.gravite = g.L * Math.pow(2 * Math.PI / PERIODE, 2);
    g.portee = (m.pcy - m.base) * 1.5;                 // distance où la lumière tombe de moitié
    var bras = g.L + g.course + g.perle + 3;
    g.zone = {
      gauche: Math.min(ax - Rs - 3, xa - bras), droite: xa + bras,
      bas: Math.min(m.base - 3, g.ancre.y - bras), haut: Math.max(m.pcy + Rg + 3, g.ancre.y + bras)
    };
    g.corps = [Math.min(ax - Rs, m.pcx - Rg) - 1.5, m.base - 1.5, xa + rEmbout + 1.5, m.pcy + Rg + 1.5];
    g.zmax = Math.max(Rs, Rg) + 1;
    return g;
  }

  /* ---------- Rendu ---------- */

  var SOMMET = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

  function fragment(aa) {
    return [
      '#ifdef GL_FRAGMENT_PRECISION_HIGH',
      'precision highp float;',
      '#else',
      'precision mediump float;',
      '#endif',
      '#define AA ' + aa,
      '#define NB ' + NB,
      'uniform vec2 u_o;',       // origine du glyphe dans le canvas (px du canvas, y vers le haut)
      'uniform float u_e;',      // px du canvas par px CSS
      'uniform vec4 u_fut;',     // axe, bas, haut, rayon
      'uniform vec4 u_socle;',   // axe, bas, haut, rayon
      'uniform vec4 u_globe;',   // x, y, rayon
      'uniform vec4 u_douille;', // axe, bas, haut, rayon
      'uniform vec4 u_col;',     // x et y du pied, x et y de la tête
      'uniform vec4 u_bras;',    // x du bout, y, rayon du bras, rayon de l'embout
      'uniform vec3 u_fin;',     // rayon du col, adouci des arêtes, pas de l'occlusion
      'uniform vec3 u_ch[NB];',  // billes de la chaînette : x, y, rayon
      'uniform vec4 u_bch;',     // boîte de la chaînette
      'uniform vec4 u_bco;',     // boîte du corps de la lampe
      'uniform vec3 u_encre;',
      'uniform float u_force;',
      'uniform float u_k;',
      'uniform float u_portee;',
      'uniform float u_zmax;',

      'float cyl(vec3 p, float r, float h, float a) {',
      '  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r - a, h - a);',
      '  return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - a;',
      '}',
      'float boite(vec2 p, vec4 b) {',
      '  vec2 d = abs(p - (b.xy + b.zw) * .5) - (b.zw - b.xy) * .5;',
      '  return length(max(d, 0.)) + min(max(d.x, d.y), 0.);',
      '}',
      'float cone(vec3 p, float h, float r1, float r2) {',     // tronc de cône d'axe y : rayon r1 en bas, r2 en haut
      '  vec2 q = vec2(length(p.xz), p.y), k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2. * h);',
      '  vec2 ca = vec2(q.x - min(q.x, q.y < 0. ? r1 : r2), abs(q.y) - h);',
      '  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0., 1.);',
      '  return (cb.x < 0. && ca.y < 0. ? -1. : 1.) * sqrt(min(dot(ca, ca), dot(cb, cb)));',
      '}',
      'float capsule(vec3 p, vec3 a, vec3 b, float r) {',
      '  vec3 pa = p - a, ba = b - a;',
      '  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)) - r;',
      '}',

      // Distance à la lampe et matière : 0 fût et socle, 1 col, douille et bras, 2 globe, 3 chaînette.
      'vec2 carte(vec3 p) {',
      '  float d = cyl(p - vec3(u_fut.x, (u_fut.y + u_fut.z) * .5, 0.), u_fut.w, (u_fut.z - u_fut.y) * .5, u_fin.y);',
      '  d = min(d, cyl(p - vec3(u_socle.x, (u_socle.y + u_socle.z) * .5, 0.), u_socle.w, (u_socle.z - u_socle.y) * .5, u_fin.y * .7));',
      '  vec2 r = vec2(d, 0.);',
      '  float m = capsule(p, vec3(u_col.xy, 0.), vec3(u_col.zw, 0.), u_fin.x);',
      '  m = min(m, cone(p - vec3(u_douille.x, (u_douille.y + u_douille.z) * .5, 0.), (u_douille.z - u_douille.y) * .5, u_fin.x * 1.45, u_douille.w));',
      '  m = min(m, capsule(p, vec3(u_douille.x, u_bras.y, 0.), vec3(u_bras.x, u_bras.y, 0.), u_bras.z));',
      '  m = min(m, length(p - vec3(u_bras.x, u_bras.y, 0.)) - u_bras.w);',
      '  if (m < r.x) r = vec2(m, 1.);',
      '  float g = length(p - vec3(u_globe.xy, 0.)) - u_globe.z;',
      '  if (g < r.x) r = vec2(g, 2.);',
      '  float c = length(vec2(max(boite(p.xy, u_bch), 0.), p.z));',
      '  if (c < .5) {',
      '    c = 1e3;',
      '    for (int i = 0; i < NB; i++) c = min(c, length(p - vec3(u_ch[i].xy, 0.)) - u_ch[i].z);',
      '  }',
      '  if (c < r.x) r = vec2(c, 3.);',
      '  return r;',
      '}',
      'vec3 normale(vec3 p) {',
      '  vec2 e = vec2(.5773, -.5773) * .03;',
      '  return normalize(e.xyy * carte(p + e.xyy).x + e.yyx * carte(p + e.yyx).x + e.yxy * carte(p + e.yxy).x + e.xxx * carte(p + e.xxx).x);',
      '}',

      'vec3 teinte(vec3 p, vec3 n, float m) {',
      '  vec3 v = normalize(vec3(0., u_k, 1.));',
      '  float occ = m == 3. ? 1. : .5 + .5 * clamp(carte(p + n * u_fin.z).x / u_fin.z, 0., 1.);',
      // Jour : la couleur d'encre, avec un modelé à peine sensible (lumière venue du haut à gauche).
      '  vec3 lj = normalize(vec3(-.5, .72, .62));',
      '  float dj = max(dot(n, lj), 0.);',
      '  float sj = pow(max(dot(n, normalize(lj + v)), 0.), m == 2. ? 9. : 30.);',
      '  float bord = pow(1. - max(dot(n, v), 0.), 3.);',
      '  float clair = (m == 2. ? .15 : .11) * sj + .05 * dj + (m == 2. ? .07 : .02) * bord;',
      '  vec3 jour = mix(u_encre, vec3(1.), clair) * (1. - .22 * (1. - dj) * (1. - dj)) * (.82 + .18 * occ);',
      // Nuit : la seule source est le globe. Même chute de lumière que celle publiée pour la page.
      '  vec3 L = vec3(u_globe.xy, 0.) - p;',
      '  float dist = length(L);',
      '  vec3 l = L / max(dist, .001);',
      '  float F = 1. / (1. + dist * dist / (u_portee * u_portee));',
      '  float face = clamp(dot(n, l), 0., 1.);',
      '  float rond = clamp(dot(n, normalize(l + vec3(-.18, .1, .9))), 0., 1.);',
      '  vec3 recu = mix(vec3(.58, .61, .68), vec3(1., .93, .79), F);',
      '  vec3 nuit = u_encre * recu * (.78 + .26 * rond + .4 * face) * occ;',
      '  nuit += vec3(1., .82, .55) * pow(max(dot(n, normalize(l + v)), 0.), 26.) * F * (m == 0. ? .16 : .42);',
      '  if (m == 2.) {',
      '    float c = pow(clamp(dot(n, v), 0., 1.), .65);',
      '    float bas = smoothstep(-1., .2, n.y);',
      '    nuit = mix(vec3(1., .70, .36), vec3(1., .975, .90), c * (.72 + .28 * bas));',
      '  }',
      '  float f = m == 2. ? u_force * u_force * (3. - 2. * u_force) : u_force;',
      '  return clamp(mix(jour, nuit, f), 0., 1.);',
      '}',

      'vec4 rayon(vec2 q) {',
      '  vec3 rd = normalize(vec3(0., -u_k, -1.));',
      '  vec3 ro = vec3(q.x, q.y + u_zmax * u_k, u_zmax);',
      '  float t = 0., fin = 2.1 * u_zmax * length(vec2(u_k, 1.));',
      '  vec2 h = vec2(1.);',
      '  for (int i = 0; i < 56; i++) {',
      '    h = carte(ro + rd * t);',
      '    if (h.x < .004 || t > fin) break;',
      '    t += h.x;',
      '  }',
      '  if (h.x > .03) return vec4(0.);',
      '  vec3 p = ro + rd * t;',
      '  return vec4(teinte(p, normale(p), h.y), 1.);',
      '}',

      'void main() {',
      '  vec2 q = (gl_FragCoord.xy - u_o) / u_e;',
      '  float marge = 1.5 / u_e + u_zmax * u_k;',
      '  if (boite(q, u_bco) > marge && boite(q, u_bch) > marge) { gl_FragColor = vec4(0.); return; }',
      '  vec4 s = vec4(0.);',
      '  for (int j = 0; j < AA; j++) for (int i = 0; i < AA; i++) {',
      '    vec2 o = (vec2(float(i), float(j)) + .5) / float(AA) - .5;',
      '    o += vec2(o.y, -o.x) / float(AA);',
      '    s += rayon((gl_FragCoord.xy + o - u_o) / u_e);',
      '  }',
      '  gl_FragColor = s / float(AA * AA);',
      '}'
    ].join('\n');
  }

  function creerGL(canvas) {
    var reglages = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
    var gl = null;
    try { gl = canvas.getContext('webgl', reglages) || canvas.getContext('experimental-webgl', reglages); } catch (e) {}
    return gl;
  }

  function programme(gl, aa) {
    function shader(type, source) {
      var s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    }
    var v = shader(gl.VERTEX_SHADER, SOMMET), f = shader(gl.FRAGMENT_SHADER, fragment(aa));
    if (!v || !f) return null;
    var p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    var u = {}, noms = ['u_o', 'u_e', 'u_fut', 'u_socle', 'u_globe', 'u_douille', 'u_col', 'u_bras', 'u_fin', 'u_ch', 'u_bch', 'u_bco', 'u_encre', 'u_force', 'u_k', 'u_portee', 'u_zmax'];
    for (var i = 0; i < noms.length; i++) u[noms[i]] = gl.getUniformLocation(p, noms[i]);
    var tampon = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(p);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    return { p: p, u: u };
  }

  function preparerGL() {
    var i = inst, dpr = racine.devicePixelRatio || 1, aa = dpr >= 2.5 ? 2 : 3;
    if (i.prog && i.aa === aa) return true;
    i.prog = programme(i.gl, aa);
    i.aa = aa;
    return !!i.prog;
  }

  /* Pose le canvas sur la lettre, calé sur les pixels de l'écran, et relève où tombe l'origine du glyphe. */
  function placer() {
    var i = inst, g = i.g, m = i.glyphe, dpr = racine.devicePixelRatio || 1, pas = pasEcran();
    var rl = i.lettre.getBoundingClientRect();
    var yBase = ligneDeBase(rl, m);
    var gauche = caler(rl.left + g.zone.gauche, pas, -1), haut = caler(yBase - g.zone.haut, pas, -1);
    var lc = caler(g.zone.droite - g.zone.gauche + pas, pas, 1), hc = caler(g.zone.haut - g.zone.bas + pas, pas, 1);
    var w = Math.round(lc * dpr), h = Math.round(hc * dpr);
    var c = i.canvas;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    c.style.display = 'block';
    c.style.width = lc + 'px';
    c.style.height = hc + 'px';
    c.style.left = (gauche - rl.left) + 'px';
    c.style.top = (haut - rl.top) + 'px';
    var rc = c.getBoundingClientRect();                              // corrige ce que le bloc contenant aurait décalé
    if (Math.abs(rc.left - gauche) > 0.01 || Math.abs(rc.top - haut) > 0.01) {
      c.style.left = (gauche - rl.left - (rc.left - gauche)) + 'px';
      c.style.top = (haut - rl.top - (rc.top - haut)) + 'px';
      rc = c.getBoundingClientRect();
    }
    var cx = caler(rc.left, pas, 0), cy = caler(rc.top, pas, 0);     // où le navigateur pose réellement le canvas
    i.pose = {
      dpr: dpr, w: w, h: h,
      ox: (rl.left - cx) * dpr, oy: h - (yBase - cy) * dpr,            // origine du glyphe, en px du canvas
      bx: 0, by: yBase - rl.top                                         // origine du glyphe dans la boîte de la lettre
    };
    i.taille = Math.max(44, Math.ceil(g.perle * 2 + 14));
    i.bouton.style.width = i.bouton.style.height = i.taille + 'px';
    i.bouton.style.setProperty('--lampe-anneau', Math.max(14, Math.round(g.perle * 2 + 8)) + 'px');
  }

  function dessiner() {
    var i = inst, gl = i.gl, u = i.prog.u, g = i.g, p = i.pose, k;
    gl.viewport(0, 0, p.w, p.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.u_o, p.ox, p.oy);
    gl.uniform1f(u.u_e, p.dpr);
    gl.uniform4fv(u.u_fut, g.fut);
    gl.uniform4fv(u.u_socle, g.socle);
    gl.uniform4f(u.u_globe, g.globe[0], g.globe[1], g.globe[2], 0);
    gl.uniform4fv(u.u_douille, g.douille);
    gl.uniform4f(u.u_col, g.col[0], g.col[1], g.col[2], g.col[3]);
    gl.uniform4fv(u.u_bras, g.bras);
    gl.uniform3f(u.u_fin, g.col[4], g.W * 0.035, g.W * 0.3);
    // Billes : une par nœud, et celles que la course fait sortir de l'embout.
    var b = i.billes, n = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    function bille(x, y, r) {
      b[n * 3] = x; b[n * 3 + 1] = y; b[n * 3 + 2] = r; n++;
      if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r;
    }
    for (k = 1; k < N; k++) bille(i.px[k], i.py[k], g.bille);
    bille(i.px[N], i.py[N], g.perle);
    var dx = i.px[0] - i.px[1], dy = i.py[0] - i.py[1], d = Math.sqrt(dx * dx + dy * dy) || 1;
    for (k = 1; k * g.maillon <= d + 0.01 && n < NB; k++) bille(i.px[1] + dx / d * k * g.maillon, i.py[1] + dy / d * k * g.maillon, g.bille);
    for (; n < NB;) bille(i.px[N], i.py[N], 0);
    gl.uniform3fv(u.u_ch, b);
    gl.uniform4f(u.u_bch, x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    gl.uniform4fv(u.u_bco, g.corps);
    gl.uniform3fv(u.u_encre, i.encre);
    gl.uniform1f(u.u_force, i.force);
    gl.uniform1f(u.u_k, TAN);
    gl.uniform1f(u.u_portee, g.portee);
    gl.uniform1f(u.u_zmax, g.zmax);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    i.images++;
  }

  /* ---------- Chaînette ---------- */

  function chaineAuRepos() {
    var i = inst, g = i.g, k;
    for (k = 0; k <= N; k++) {
      i.px[k] = i.ax[k] = g.ancre.x;
      i.py[k] = i.ay[k] = g.ancre.y - k * g.maillon;
    }
    i.course = 0; i.vCourse = 0; i.arme = true;
  }

  // Un nœud ne traverse ni le fût ni le globe.
  function heurter(x, y, r) {
    var i = inst, g = i.g, f = g.fut, gl = g.globe;
    if (y < f[2] && x > f[0] - f[3] - r && x < f[0] + f[3] + r) x = x >= f[0] ? f[0] + f[3] + r : f[0] - f[3] - r;
    var dx = x - gl[0], dy = y - gl[1], d = Math.sqrt(dx * dx + dy * dy), mini = gl[2] + r;
    if (d < mini && d > 0) { x = gl[0] + dx / d * mini; y = gl[1] + dy / d * mini; }
    return [x, y];
  }

  // La main lâche la perle. Tirée d'aplomb, elle repart un peu de côté : la chaînette sort d'un bras latéral.
  function lacherPerle() {
    var i = inst, g = i.g;
    i.main = null;
    if (Math.abs(i.px[N] - g.ancre.x) < 0.05 * g.L && i.course > 0) i.ax[N] = i.px[N] - 1.9 * g.L * (i.course / g.course) * PAS;
  }

  function pasDeTemps(h) {
    var i = inst, g = i.g, k, it, tenu = !!i.main;
    var px = i.px, py = i.py, ax = i.ax, ay = i.ay;
    var frein = 1 - 1.5 * h, chute = g.gravite * h * h;
    for (k = 1; k <= N; k++) {
      if (k === N && tenu) continue;
      var vx = (px[k] - ax[k]) * frein, vy = (py[k] - ay[k]) * frein;
      ax[k] = px[k]; ay[k] = py[k];
      px[k] += vx; py[k] += vy - chute;
    }
    if (tenu) {
      // La main tient la perle : la chaînette ne s'allonge que de la course de la tirette.
      var mx = i.main.x - g.ancre.x, my = i.main.y - g.ancre.y, md = Math.sqrt(mx * mx + my * my) || 1, maxi = g.L + g.course;
      if (md > maxi) { mx *= maxi / md; my *= maxi / md; md = maxi; }
      var c = heurter(g.ancre.x + mx, g.ancre.y + my, g.perle);
      ax[N] = px[N]; ay[N] = py[N];
      px[N] = c[0]; py[N] = c[1];
      var dd = Math.sqrt(Math.pow(px[N] - g.ancre.x, 2) + Math.pow(py[N] - g.ancre.y, 2));
      i.course = borne(dd - g.L, 0, g.course);
      i.vCourse = 0;
    } else if (i.course > 0 || i.vCourse !== 0) {
      // Lâchée : le ressort de la douille reprend la course.
      var w = 80;
      i.vCourse += (-w * w * i.course - 2 * 0.5 * w * i.vCourse) * h;
      i.course += i.vCourse * h;
      if (i.course <= 0) { i.course = 0; i.vCourse = 0; }
    }
    if (i.arme && i.course >= g.course * 0.62) { i.arme = false; cran(); }
    else if (!i.arme && i.course <= g.course * 0.2) { i.arme = true; transitoire('relache'); }
    var poidsPerle = tenu ? 0 : 0.1;
    for (it = 0; it < 14; it++) {
      for (k = 0; k < N; k++) {
        var repos = k === 0 ? g.maillon + i.course : g.maillon;
        var dx = px[k + 1] - px[k], dy = py[k + 1] - py[k], d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        var wa = k === 0 ? 0 : 1, wb = k + 1 === N ? poidsPerle : 1;
        if (wa + wb === 0) continue;
        var e = (d - repos) / d / (wa + wb);
        px[k] += dx * e * wa; py[k] += dy * e * wa;
        px[k + 1] -= dx * e * wb; py[k + 1] -= dy * e * wb;
      }
      for (k = 1; k <= N; k++) {
        if (k === N && tenu) continue;
        var q = heurter(px[k], py[k], k === N ? g.perle : g.bille);
        px[k] = q[0]; py[k] = q[1];
      }
    }
  }

  /* ---------- Son ---------- */

  // Le navigateur ne laisse démarrer le son qu'après un geste reconnu (au doigt : à la fin du premier toucher).
  function gesteReconnu() {
    var a = racine.navigator && racine.navigator.userActivation;
    return !a || a.hasBeenActive;
  }

  function audio() {
    if (!son.ctx) {
      if (!gesteReconnu()) return null;
      var C = racine.AudioContext || racine.webkitAudioContext;
      if (!C) return null;
      try { son.ctx = new C(); } catch (e) { return null; }
      son.sortie = son.ctx.createGain();
      son.sortie.gain.value = 0.5;
      son.sortie.connect(son.ctx.destination);
      var n = Math.floor(son.ctx.sampleRate * 0.06), k;
      son.bruit = son.ctx.createBuffer(1, n, son.ctx.sampleRate);
      var d = son.bruit.getChannelData(0);
      for (k = 0; k < n; k++) d[k] = Math.random() * 2 - 1;
    }
    if (son.ctx.state === 'suspended') son.ctx.resume();
    return son.ctx;
  }

  // Deux transitoires courts : le cran (sec, avec un peu de corps), puis le relâché (plus clair, plus faible).
  function transitoire(quoi, retard) {
    if (inst && inst.opt.son === false) return;
    var c = audio();
    if (!c) return;
    var t = c.currentTime + 0.002 + (retard || 0), estCran = quoi === 'cran';
    var s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = son.bruit;
    f.type = 'bandpass';
    f.frequency.value = estCran ? 2500 : 4700;
    f.Q.value = estCran ? 0.9 : 2.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(estCran ? 0.85 : 0.3, t + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (estCran ? 0.03 : 0.016));
    s.connect(f); f.connect(g); g.connect(son.sortie);
    s.start(t); s.stop(t + 0.06);
    var o = c.createOscillator(), go = c.createGain();
    o.type = 'sine';
    if (estCran) {
      o.frequency.setValueAtTime(230, t);
      o.frequency.exponentialRampToValueAtTime(115, t + 0.05);
    } else o.frequency.setValueAtTime(3150, t);
    go.gain.setValueAtTime(0.0001, t);
    go.gain.linearRampToValueAtTime(estCran ? 0.3 : 0.045, t + 0.001);
    go.gain.exponentialRampToValueAtTime(0.0001, t + (estCran ? 0.06 : 0.07));
    o.connect(go); go.connect(son.sortie);
    o.start(t); o.stop(t + 0.09);
    son.joues++;
  }

  /* ---------- Bascule ---------- */

  function cran() {
    transitoire('cran');
    basculer(inst.mode === 'nuit' ? 'jour' : 'nuit', true);
  }

  function basculer(mode, parGeste) {
    var i = inst;
    if (mode !== 'nuit') mode = 'jour';
    var change = mode !== i.mode;
    i.mode = mode;
    i.cible = mode === 'nuit' ? 1 : 0;
    i.bouton.setAttribute('aria-checked', mode === 'nuit' ? 'true' : 'false');
    i.suiviEncre = performance.now() + 1200;      // l'encre du nom change de teinte : on la suit
    if (i.etat !== 'lampe') { i.force = i.cible; publier(); }
    demander();
    if (change && parGeste) {
      if (typeof i.opt.auBasculement === 'function') i.opt.auBasculement(mode);
      i.nom.dispatchEvent(new CustomEvent('lampe:bascule', { bubbles: true, detail: { mode: mode } }));
    }
  }

  /* ---------- Ce que la page reçoit ---------- */

  function accroches(repere) {
    var i = inst;
    if (!i || !i.glyphe || !i.g) return null;
    var m = i.glyphe, g = i.g, rl = i.lettre.getBoundingClientRect();
    var yBase = ligneDeBase(rl, m);
    var ox = racine.pageXOffset || 0, oy = racine.pageYOffset || 0;
    if (repere) { var rr = repere.getBoundingClientRect(); ox = -rr.left; oy = -rr.top; }
    return {
      globe: { x: rl.left + m.pcx + ox, y: yBase - m.pcy + oy, r: g.Rg },
      socle: { x: rl.left + g.ax + ox, y: yBase - m.base + oy, l: g.socle[3] * 2 },
      portee: g.portee
    };
  }

  function publier() {
    var i = inst, cibles = [i.nom], k;
    if (i.opt.scene) cibles.push(i.opt.scene);
    for (k = 0; k < cibles.length; k++) {
      var a = accroches(cibles[k]), s = cibles[k].style;
      s.setProperty('--lampe-force', i.force.toFixed(4));
      if (!a) continue;
      s.setProperty('--lampe-x', a.globe.x.toFixed(2) + 'px');
      s.setProperty('--lampe-y', a.globe.y.toFixed(2) + 'px');
      s.setProperty('--lampe-rayon', a.globe.r.toFixed(2) + 'px');
      s.setProperty('--lampe-portee', a.portee.toFixed(2) + 'px');
      s.setProperty('--lampe-socle-x', a.socle.x.toFixed(2) + 'px');
      s.setProperty('--lampe-socle-y', a.socle.y.toFixed(2) + 'px');
    }
  }

  /* ---------- Boucle : rien n'est redessiné tant que rien ne bouge ---------- */

  function demander() {
    var i = inst;
    if (!i || i.rafId || i.etat !== 'lampe') return;
    i.dernier = 0;
    i.rafId = requestAnimationFrame(image);
  }

  function poserBouton() {
    var i = inst, p = i.pose, t = i.taille / 2;
    var x, y;
    if (i.etat === 'lampe') { x = p.bx + i.px[N]; y = p.by - i.py[N]; }
    else if (i.glyphe) { x = i.glyphe.pcx; y = i.glyphe.dessus - i.glyphe.pcy; }
    else { var r = i.lettre.getBoundingClientRect(); x = r.width / 2; y = r.height * 0.3; }
    i.bouton.style.transform = 'translate(' + (x - t).toFixed(2) + 'px,' + (y - t).toFixed(2) + 'px)';
  }

  function image(t) {
    var i = inst;
    if (!i) return;
    i.rafId = 0;
    if (!i.prog) return;
    var dt = i.dernier ? Math.min((t - i.dernier) / 1000, 0.05) : 1 / 60;
    i.dernier = t;
    var bouge = false, k;

    // Le geste joué seul : une main tire la perle vers le bas, tient, lâche. La suite est la même physique.
    if (i.geste) {
      var ge = i.geste, g = i.g;
      ge.t += dt;
      var u = borne(ge.t / 0.13, 0, 1);
      u = u * u * (3 - 2 * u);
      var bout = g.L + g.course * 0.94;                 // une main ne tire jamais tout à fait d'aplomb
      i.main = { x: ge.x + (g.ancre.x + bout * 0.17 - ge.x) * u, y: ge.y + (g.ancre.y - bout * 0.985 - ge.y) * u };
      if (ge.t > 0.2) { i.geste = null; lacherPerle(); }
      bouge = true;
    }

    if (!i.fige) {
      i.reste += dt;
      var avant = i.px[N], avantY = i.py[N], vmax = 0;
      for (k = 0; i.reste >= PAS && k < 14; k++) { pasDeTemps(PAS); i.reste -= PAS; }
      if (i.reste > PAS) i.reste = 0;
      for (k = 1; k <= N; k++) vmax = Math.max(vmax, Math.abs(i.px[k] - i.ax[k]) + Math.abs(i.py[k] - i.ay[k]));
      var calme = vmax < 0.0006 && i.course === 0 && !i.main && Math.abs(i.px[N] - i.g.ancre.x) < 0.05;
      i.calme = calme ? i.calme + 1 : 0;
      if (i.calme < 20) bouge = true;
      if (Math.abs(i.px[N] - avant) + Math.abs(i.py[N] - avantY) > 0.001) poserBouton();
    }

    // Le globe : il s'allume vite et s'éteint un peu moins vite, comme un filament.
    if (i.force !== i.cible) {
      var tau = i.cible > i.force ? 0.07 : 0.14;
      i.force += (i.cible - i.force) * (1 - Math.exp(-dt / tau));
      if (Math.abs(i.cible - i.force) < 0.003) i.force = i.cible;
      publier();
      bouge = true;
    }
    if (t < i.suiviEncre) {
      var e = lireCouleur(getComputedStyle(i.nom).color);
      if (e[0] !== i.encre[0] || e[1] !== i.encre[1] || e[2] !== i.encre[2]) i.encre = e;
      bouge = true;
    }

    dessiner();
    if (bouge) i.rafId = requestAnimationFrame(image);
  }

  /* ---------- Mesure et mise en place ---------- */

  function mesurer() {
    var i = inst;
    if (!i) return;
    i.aMesurer = false;
    var m = null;
    try { m = mesurerGlyphe(i.lettre); } catch (e) {}
    if (m && m.douteux && i.essais < 25) {
      // La police n'était pas prête : la lettre de la page reste visible, la mesure est reprise.
      i.essais++;
      setTimeout(function () { if (inst === i) remesurer(); }, 120);
      return;
    }
    var neuf = m && (!i.glyphe || i.glyphe.cle !== m.cle);
    i.glyphe = m || null;
    if (m && i.gl && preparerGL()) {
      if (neuf || !i.g) { i.g = geometrie(m); chaineAuRepos(); }
      i.encre = lireCouleur(getComputedStyle(i.nom).color);
      placer();
      i.etat = 'lampe';
      i.lettre.setAttribute('data-lampe-etat', 'lampe');
      poserBouton();
      publier();
      dessiner();
      demander();
    } else {
      // Repli : la lettre de la police reste visible, son point bascule le mode.
      i.etat = 'repli';
      i.g = m ? geometrie(m) : null;
      i.lettre.setAttribute('data-lampe-etat', 'repli');
      i.canvas.style.display = 'none';
      i.taille = 44;
      i.bouton.style.width = i.bouton.style.height = '44px';
      i.pose = { bx: 0, by: 0 };
      poserBouton();
      publier();
    }
    i.nom.dispatchEvent(new CustomEvent('lampe:mesure', { bubbles: true, detail: accroches() }));
  }

  function remesurer() {
    var i = inst;
    if (!i || i.aMesurer) return;
    i.aMesurer = true;
    requestAnimationFrame(function () { if (inst === i) mesurer(); });
  }

  /* ---------- Gestes ---------- */

  function local(e) {
    var i = inst, rl = i.lettre.getBoundingClientRect();
    return { x: e.clientX - rl.left, y: ligneDeBase(rl, i.glyphe) - e.clientY };
  }

  function gesteSeul() {
    var i = inst;
    if (!i) return;
    audio();
    if (i.etat !== 'lampe' || i.fige) {
      transitoire('cran');
      transitoire('relache', 0.09);
      basculer(i.mode === 'nuit' ? 'jour' : 'nuit', true);
      return;
    }
    if (i.geste) return;
    i.geste = { t: 0, x: i.px[N], y: i.py[N] };
    i.main = { x: i.px[N], y: i.py[N] };
    demander();
  }

  function brancher() {
    var i = inst, b = i.bouton;
    i.ecoutes = [];
    function sur(cible, type, f, o) { cible.addEventListener(type, f, o); i.ecoutes.push([cible, type, f, o]); }

    sur(b, 'pointerdown', function (e) {
      if (e.button > 0) return;
      audio();
      i.tPointeur = performance.now();
      if (i.etat !== 'lampe' || i.fige) return;
      try { b.setPointerCapture(e.pointerId); } catch (err) {}
      var l = local(e);
      i.geste = null;
      i.prise = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: i.px[N] - l.x, dy: i.py[N] - l.y, bouge: false, cran: i.arme };
      i.main = { x: i.px[N], y: i.py[N] };
      b.classList.add('tenue');
      demander();
    });
    sur(b, 'pointermove', function (e) {
      var p = i.prise;
      if (!p || p.id !== e.pointerId) return;
      if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 4) p.bouge = true;
      var l = local(e);
      i.main = { x: l.x + p.dx, y: l.y + p.dy };
      demander();
    });
    function lacher(e) {
      var p = i.prise;
      i.tPointeur = performance.now();
      if (!p || p.id !== e.pointerId) {
        if (e.type === 'pointerup' && (i.etat !== 'lampe' || i.fige)) gesteSeul();
        return;
      }
      i.prise = null;
      lacherPerle();
      b.classList.remove('tenue');
      // Un simple clic ou toucher, sans tirer : le geste se joue seul.
      if (e.type === 'pointerup' && !p.bouge && i.arme === p.cran) gesteSeul();
      demander();
    }
    sur(b, 'pointerup', lacher);
    sur(b, 'pointercancel', lacher);
    sur(b, 'click', function () {
      if (performance.now() - (i.tPointeur || -1e9) < 500) return;     // déjà traité par le pointeur
      gesteSeul();                                                      // Entrée, Espace, aide technique
    });
    sur(racine, 'resize', remesurer);
    if (racine.visualViewport) sur(racine.visualViewport, 'resize', remesurer);
    if (document.fonts && document.fonts.addEventListener) sur(document.fonts, 'loadingdone', remesurer);
    if (racine.ResizeObserver) {
      i.observe = new ResizeObserver(remesurer);
      i.observe.observe(i.nom);
      i.observe.observe(document.documentElement);
    }
    if (racine.matchMedia) {
      i.mouvement = racine.matchMedia('(prefers-reduced-motion: reduce)');
      var f = function () { i.fige = i.mouvement.matches; if (i.fige && i.g) { chaineAuRepos(); i.main = i.geste = i.prise = null; remesurer(); } };
      if (i.mouvement.addEventListener) sur(i.mouvement, 'change', f);
    }
    sur(i.canvas, 'webglcontextlost', function (e) { e.preventDefault(); if (i.rafId) cancelAnimationFrame(i.rafId); i.rafId = 0; i.prog = null; });
    sur(i.canvas, 'webglcontextrestored', function () { i.prog = null; remesurer(); });
  }

  /* ---------- Interface ---------- */

  function monter(nom, options) {
    if (inst) demonter();
    if (!nom) return null;
    var o = options || {}, l = trouverLettre(nom, o.lettre);
    if (!l) return null;
    poserStyles();
    var i = inst = {
      nom: nom, opt: o, lettre: l.el, lettreCree: l.cree,
      mode: o.mode === 'nuit' ? 'nuit' : 'jour', etat: 'attente',
      px: new Float32Array(N + 1), py: new Float32Array(N + 1), ax: new Float32Array(N + 1), ay: new Float32Array(N + 1),
      billes: new Float32Array(NB * 3), encre: [0, 0, 0],
      course: 0, vCourse: 0, arme: true, main: null, geste: null, prise: null,
      reste: 0, calme: 0, images: 0, essais: 0, rafId: 0, dernier: 0, suiviEncre: 0, fige: reduit()
    };
    i.force = i.cible = i.mode === 'nuit' ? 1 : 0;
    i.classeAvant = l.el.className;
    l.el.classList.add('lampe-i');

    i.canvas = document.createElement('canvas');
    i.canvas.setAttribute('aria-hidden', 'true');
    i.bouton = document.createElement('button');
    i.bouton.type = 'button';
    i.bouton.className = 'lampe-i-tirette';
    i.bouton.setAttribute('role', 'switch');
    i.bouton.setAttribute('aria-label', o.libelle || 'Mode nuit');
    i.bouton.setAttribute('aria-checked', i.mode === 'nuit' ? 'true' : 'false');
    l.el.appendChild(i.canvas);
    l.el.appendChild(i.bouton);
    // Le titre garde son nom pour les lecteurs d'écran : sans cela, le libellé de la tirette s'y ajouterait.
    if (/^H[1-6]$/.test(nom.tagName) && !nom.hasAttribute('aria-label') && !nom.hasAttribute('aria-labelledby')) {
      nom.setAttribute('aria-label', nom.textContent.replace(/\s+/g, ' ').trim());
      i.nomLibelle = true;
    }

    i.gl = o.sansWebGL ? null : creerGL(i.canvas);
    brancher();
    // La mesure attend la police : avant elle, la lettre de la police reste visible.
    var pret = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    var cs = getComputedStyle(l.el);
    var charge = document.fonts && document.fonts.load ? document.fonts.load(cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily, 'i').catch(function () {}) : Promise.resolve();
    Promise.all([pret, charge]).then(function () { if (inst === i) mesurer(); });
    return LampeI;
  }

  function regler(mode) {
    if (!inst) return;
    basculer(mode, false);
  }

  function demonter() {
    var i = inst, k;
    if (!i) return;
    if (i.rafId) cancelAnimationFrame(i.rafId);
    if (i.observe) i.observe.disconnect();
    for (k = 0; k < i.ecoutes.length; k++) i.ecoutes[k][0].removeEventListener(i.ecoutes[k][1], i.ecoutes[k][2], i.ecoutes[k][3]);
    if (i.canvas.parentNode) i.canvas.parentNode.removeChild(i.canvas);
    if (i.bouton.parentNode) i.bouton.parentNode.removeChild(i.bouton);
    i.lettre.className = i.classeAvant;
    i.lettre.removeAttribute('data-lampe-etat');
    if (i.nomLibelle) i.nom.removeAttribute('aria-label');
    var cibles = [i.nom].concat(i.opt.scene ? [i.opt.scene] : []);
    var noms = ['--lampe-force', '--lampe-x', '--lampe-y', '--lampe-rayon', '--lampe-portee', '--lampe-socle-x', '--lampe-socle-y'];
    for (k = 0; k < cibles.length; k++) {
      for (var n = 0; n < noms.length; n++) cibles[k].style.removeProperty(noms[n]);
      if (!cibles[k].getAttribute('style')) cibles[k].removeAttribute('style');
    }
    if (i.lettreCree && i.lettre.parentNode) {
      var p = i.lettre.parentNode;
      while (i.lettre.firstChild) p.insertBefore(i.lettre.firstChild, i.lettre);
      p.removeChild(i.lettre);
      p.normalize();
    }
    inst = null;
  }

  function etat() {
    var i = inst;
    if (!i) return null;
    var rl = i.lettre.getBoundingClientRect(), perle = null;
    if (i.etat === 'lampe') perle = { x: rl.left + i.px[N], y: ligneDeBase(rl, i.glyphe) - i.py[N], r: i.g.perle };   // à l'écran
    else if (i.glyphe) perle = { x: rl.left + i.glyphe.pcx, y: rl.top + i.glyphe.dessus - i.glyphe.pcy, r: i.glyphe.pd / 2 };
    return {
      mode: i.mode, force: i.force, etat: i.etat, anime: !!i.rafId, images: i.images, course: i.course, perle: perle,
      sons: son.joues, audio: son.ctx ? { etat: son.ctx.state, sortie: son.sortie } : null,
      glyphe: i.glyphe, lampe: i.g ? { fut: i.g.fut, socle: i.g.socle, globe: i.g.globe, L: i.g.L, perle: i.g.perle } : null
    };
  }

  var LampeI = {
    monter: monter,
    regler: regler,
    demonter: demonter,
    mesurer: remesurer,
    accroches: accroches,
    etat: etat
  };
  racine.LampeI = LampeI;
})(window);
