/* Tempo : le texte se déroule au passage du lecteur. Tout se passe dans le navigateur.
   Ce fichier ouvre les sujets quand leur phrase entre dans la zone de lecture ; fil.js trace la ligne d'encre et les croquis. */
(function () {
  'use strict';
  window.__tempo = true;

  var racine = document.documentElement;
  var requete = new URLSearchParams(location.search);
  var mouvementReduit = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Réglages, en parts de la hauteur de fenêtre et en millisecondes. */
  var R = {
    ZONE: 0.64,          // la phrase d'un sujet entre dans la zone de lecture quand son haut passe au-dessus de cette part de l'écran
    YEUX: 0.5,           // un élément de liste est passé sous les yeux quand son haut atteint cette part de l'écran
    DUREE: [900, 1400],  // durée d'une ouverture : la plus courte, la plus longue ; entre les deux, selon la hauteur du texte
    TITRE: 0.45,         // la phrase a fini de se resserrer quand cette part du texte est déroulée
    VITE: [1.2, 2.4],    // vitesse de défilement, en hauteurs d'écran par seconde : au-dessus de la première l'ouverture se hâte, au-dessus de la seconde elle est immédiate
    ARRIVEE: 500,        // à l'arrivée, un sujet déjà dans la zone s'ouvre une fois le nom et le fil posés
    LISSAGE: 90,         // constante de temps du lissage de la vitesse
    VISITE: 30 * 60 * 1000, // au-delà, un nouveau chargement est un retour
    PENCHE: 15,          // inclinaison du téléphone, en degrés, qui porte la lumière presque à son plus grand écart
    SUIT: 8,             // raideur de la lumière qui suit la main, en radians par seconde (amortissement critique)
    REPOS: 5000          // tenu sans bouger, le téléphone fait de sa nouvelle pose le repos : constante de temps
  };
  var CLE = 'tempo:lecture:v3';
  var INCLINAISON_IPHONE = true;   // false : sur iPhone, l'accord du capteur d'inclinaison n'est jamais demandé

  /* Jeu de textes : celui du HTML par défaut ; un autre, chargé par ?texte=nom, le remplace avant tout calcul. */
  var cadre = document.getElementById('page');
  if (window.TEXTES && cadre && cadre.querySelector('main').getAttribute('data-jeu') !== window.TEXTES.jeu) cadre.innerHTML = window.TEXTES.html;
  racine.classList.remove('attente-textes');

  var sujets = [].map.call(document.querySelectorAll('.sujet'), function (el) {
    return {
      el: el, id: el.id, rev: +el.getAttribute('data-rev') || 1,
      ligne: el.querySelector('.ligne'), para: el.querySelector('.para'), detail: el.querySelector('.detail'), place: el.querySelector('.place'),
      items: [].slice.call(el.querySelectorAll('.detail li')), itemsLus: 0,
      blocs: [el.querySelector('.para'), el.querySelector('.detail')], titre: true,
      d: 1, av: 0, hFin: 0   // d : 1 fermé, 2 en train de se dérouler, 3 ouvert ; av : part du texte déroulée
    };
  });
  var contact = document.querySelector('.contact');
  var suite = { el: contact, blocs: [contact.querySelector('.para')], place: null, titre: false, d: 1, av: 0, hFin: 0 };

  var Tempo = window.Tempo = {
    R: R, sujets: sujets, contact: contact, reduit: mouvementReduit, requete: requete,
    rythme: { vitesse: 0, lent: 1, H: window.innerHeight, aDefile: false },
    mouvement: 0, retour: null, fil: null
  };

  /* ---------- Lignes : chaque bloc de texte est figé ligne par ligne, tel que le navigateur l'a composé. ---------- */

  // Le contenu d'un bloc, mis à plat : une suite de morceaux de texte, en graisse moyenne ou non.
  function morceauxDe(el) {
    if (!el.__morceaux) {
      var liste = [];
      (function lire(noeud, gras) {
        [].forEach.call(noeud.childNodes, function (n) {
          if (n.nodeType === 3) liste.push({ t: n.textContent.replace(/[ \n\r\t]+/g, ' '), gras: gras });
          else if (n.nodeType === 1) lire(n, gras || n.tagName === 'B');
        });
      })(el, false);
      if (liste.length) { liste[0].t = liste[0].t.replace(/^ /, ''); liste[liste.length - 1].t = liste[liste.length - 1].t.replace(/ $/, ''); }
      el.__morceaux = liste.filter(function (m) { return m.t.length; });
    }
    return el.__morceaux;
  }
  function poser(el, morceaux) {
    el.textContent = '';
    morceaux.forEach(function (m) {
      var n = document.createTextNode(m.t);
      if (m.gras) { var b = document.createElement('b'); b.appendChild(n); el.appendChild(b); } else el.appendChild(n);
      m.noeud = n;
    });
  }
  // Débuts de ligne d'un bloc tel que le navigateur vient de le composer : positions dans le texte mis à plat.
  function coupesDe(morceaux) {
    var plage = document.createRange(), coupes = [0], hautPrecedent = null, base = 0, total = '';
    morceaux.forEach(function (m) {
      for (var i = 0; i < m.t.length; i++) {
        if (m.t[i] === ' ') continue;
        plage.setStart(m.noeud, i); plage.setEnd(m.noeud, i + 1);
        var rects = plage.getClientRects();
        if (!rects.length) continue;
        var haut = rects[0].top;
        if (hautPrecedent !== null && haut > hautPrecedent + 3) coupes.push(base + i);
        hautPrecedent = haut;
      }
      base += m.t.length; total += m.t;
    });
    coupes.push(total.length);
    return { coupes: coupes, texte: total };
  }

  function decouper(el, point) {
    var morceaux = morceauxDe(el);
    if (!morceaux.length) return;
    poser(el, morceaux);
    var c = coupesDe(morceaux), fragment = document.createDocumentFragment();
    for (var n = 0; n < c.coupes.length - 1; n++) {
      var a = c.coupes[n], b = c.coupes[n + 1], ligne = document.createElement('span'), base = 0;
      ligne.className = n > 0 && /[A-Za-zÀ-ÿœŒ]/.test(c.texte[a - 1]) && /[A-Za-zÀ-ÿœŒ]/.test(c.texte[a]) ? 'l c' : 'l';
      morceaux.forEach(function (m) {
        var d = Math.max(a, base), f = Math.min(b, base + m.t.length);
        if (f > d) {
          var texte = document.createTextNode(m.t.slice(d - base, f - base));
          if (m.gras) { var gras = document.createElement('b'); gras.appendChild(texte); ligne.appendChild(gras); } else ligne.appendChild(texte);
        }
        base += m.t.length;
      });
      fragment.appendChild(ligne);
    }
    el.textContent = '';
    el.appendChild(fragment);
    if (point) {
      // Le point final d'une grande ligne devient une goutte d'encre (voir la feuille de style).
      var derniere = el.lastChild, fin = derniere.lastChild;
      if (fin && fin.nodeType === 3 && /\.$/.test(fin.textContent)) {
        fin.textContent = fin.textContent.slice(0, -1);
        var goutte = document.createElement('span');
        goutte.className = 'point';
        goutte.textContent = '.';
        derniere.appendChild(goutte);
      }
    }
  }

  // Une grande ligne se règle sur la longueur de sa phrase : le plus grand corps, pris dans une gamme courte, qui la fait
  // tenir sur trois lignes d'écran (quatre sous 1100 px), coupes équilibrées, sans laisser un mot seul sur une ligne.
  var GAMME_LARGE = [1, 0.86, 0.74, 0.64, 0.55];
  var GAMME_ETROITE = [1, 0.92, 0.84, 0.76, 0.69, 0.63];
  function ajuster(el) {
    var morceaux = morceauxDe(el), large = window.innerWidth >= 600, max = window.innerWidth >= 1100 ? 3 : 4, secours = null;
    if (!morceaux.length) return;
    poser(el, morceaux);
    var gamme = large ? GAMME_LARGE : GAMME_ETROITE;
    function regler(pas) { el.style.setProperty('--ech', pas); }
    for (var g = 0; g < gamme.length; g++) {
      regler(gamme[g]);
      var c = coupesDe(morceaux), lignes = c.coupes.length - 1, seul = false;
      if (lignes > max) continue;
      if (secours === null) secours = gamme[g];
      for (var n = 0; n < lignes && lignes > 1; n++) if (c.texte.slice(c.coupes[n], c.coupes[n + 1]).trim().split(/[ \u00a0]+/).length < 2) seul = true;
      if (!seul) return;
    }
    regler(secours || gamme[gamme.length - 1]);
  }

  function toutDecouper() {
    while (enCours.length) finir(enCours.pop());   // une ouverture en route se termine : ses lignes vont être recomposées
    [].forEach.call(document.querySelectorAll('.arrive'), function (bloc) { bloc.classList.remove('arrive'); });
    racine.classList.add('mesure');
    sujets.forEach(function (s) {
      ajuster(s.ligne);
      decouper(s.ligne, true);
      [].forEach.call(s.el.querySelectorAll('.pli p, .pli li'), function (bloc) {
        var parts = bloc.querySelectorAll('.quand, .quoi');
        if (parts.length) [].forEach.call(parts, function (part) { decouper(part); }); else decouper(bloc);
      });
    });
    [].forEach.call(contact.querySelectorAll('.ligne:not(.adresse)'), function (el) { ajuster(el); });
    [].forEach.call(contact.querySelectorAll('.para p'), function (p) { decouper(p); });
    racine.classList.remove('mesure');
    if (Tempo.fil) Tempo.fil.refaire();
  }

  /* ---------- Mémoire locale : sujets lus, date, tracé de la ligne. Rien ne quitte le navigateur. ---------- */

  function jourISO(date) {
    return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2);
  }

  function dateEnClair(iso) {
    var p = iso.split('-').map(Number);
    var mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    return (p[2] === 1 ? '1er' : p[2]) + '\u00a0' + mois[p[1] - 1] + '\u00a0' + p[0];
  }

  var simulation = requete.get('retour') === '1';
  var memoire = null;

  function lireMemoire() {
    if (requete.get('oubli') === '1') { try { localStorage.removeItem(CLE); } catch (e) {} return null; }
    if (simulation) {
      var avant = new Date(Date.now() - 14 * 24 * 3600 * 1000);
      // Visite simulée : les trois premiers sujets ouverts, le dernier ouvert dans une version antérieure, toute la page parcourue.
      var lus = {}, rythmes = ['5555', '13579753', '975312468', '2233445566', '864213', '1357', '97531', '2468'];
      sujets.forEach(function (s, i) { if (i < 3) lus[s.id] = s.rev; });
      lus[sujets[sujets.length - 1].id] = 0;
      var elements = {};
      sujets.forEach(function (s, i) { if (i < 3) elements[s.id] = i === 2 ? 2 : s.items.length; });
      return { jour: jourISO(avant), t: avant.getTime(), lus: lus, items: elements, fil: { pos: 99, lent: rythmes.slice(0, sujets.length + 1) } };
    }
    try {
      var m = JSON.parse(localStorage.getItem(CLE));
      return m && m.lus && m.jour ? m : null;
    } catch (e) { return null; }
  }

  var aEcrire = false;
  function enregistrer() {
    if (simulation || !aEcrire) return;
    aEcrire = false;
    try {
      var m = memoire || { lus: {} };
      m.jour = jourISO(new Date());
      m.t = Date.now();
      m.items = m.items || {};
      sujets.forEach(function (s) { if (s.itemsLus) m.items[s.id] = Math.max(m.items[s.id] || 0, s.itemsLus); });
      if (Tempo.fil) m.fil = Tempo.fil.trace();
      memoire = m;
      localStorage.setItem(CLE, JSON.stringify(m));
    } catch (e) {}
  }
  Tempo.aEcrire = function () { aEcrire = true; };

  function noterLu(o) {
    if (!memoire) memoire = { lus: {} };
    if (o === suite) memoire.contact = true; else memoire.lus[o.id] = o.rev;
    aEcrire = true;
    enregistrer();
  }

  function appliquerRetour() {
    memoire = lireMemoire();
    if (!memoire || Date.now() - memoire.t < R.VISITE) return;
    Tempo.retour = { jour: memoire.jour, fil: memoire.fil || null };
    sujets.forEach(function (s) {
      if (!(s.id in memoire.lus)) return;
      // Sujet ouvert à la visite précédente : il l'est déjà, sans mouvement. Modifié depuis : fermé, sa phrase à l'encre fraîche.
      if (memoire.lus[s.id] === s.rev) ouvrir(s, 0, false); else s.el.classList.add('change');
    });
    if (memoire.contact) ouvrir(suite, 0, false);
    // Les éléments de détail déjà passés sous les yeux gardent leur anneau plein.
    sujets.forEach(function (s) {
      var n = memoire.items && memoire.lus[s.id] === s.rev ? (memoire.items[s.id] || 0) : 0;
      for (var i = 0; i < n && i < s.items.length; i++) s.items[i].classList.add('lu');
      s.itemsLus = Math.min(n, s.items.length);
    });
    // La mention de retour vient du jeu de textes ; la date est celle de la visite précédente, en toutes lettres.
    var mention = document.querySelector('main').getAttribute('data-retour'), chapeau = document.querySelector('.fonction');
    if (mention && chapeau) {
      var regle = document.createElement('p');
      regle.className = 'regle retour';
      regle.textContent = mention.replace('{date}', dateEnClair(memoire.jour));
      chapeau.parentNode.insertBefore(regle, chapeau.nextSibling);
    }
  }

  /* ---------- Ouverture au passage. Dès que la phrase d'un sujet entre dans la zone de lecture, le sujet se déroule
     d'un seul mouvement : la phrase se resserre, le paragraphe vient, puis le détail, sans arrêt. Le croquis suit la même
     avancée (voir fil.js). Rien ne se referme. La zone est basse dans l'écran : ce qui s'ouvre pousse ce qui est dessous,
     jamais ce qui se lit. Un sujet qui s'ouvre au-dessus de l'écran (saut de page) ne déplace pas ce qui est à l'écran :
     le navigateur y veille (ancrage du défilement), sinon le script. ---------- */

  var DUREE_ENCRE = parseFloat(getComputedStyle(racine).getPropertyValue('--d-encre')) || 240;
  var COURBE = [0.33, 0.06, 0.38, 1];   // départ doux, arrivée douce
  var avancee = (function () {
    function bezier(u, a, b) { var v = 1 - u; return 3 * v * v * u * a + 3 * v * u * u * b + u * u * u; }
    var table = [];
    for (var n = 0; n <= 100; n++) {
      var t = n / 100, bas = 0, haut = 1;
      for (var k = 0; k < 24; k++) { var u = (bas + haut) / 2; if (bezier(u, COURBE[0], COURBE[2]) < t) bas = u; else haut = u; }
      table.push(bezier((bas + haut) / 2, COURBE[1], COURBE[3]));
    }
    return table;
  })();
  function courbe(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    var n = Math.floor(u * 100), f = u * 100 - n;
    return avancee[n] + (avancee[n + 1] - avancee[n]) * f;
  }
  function instantPour(part) {
    for (var n = 0; n <= 100; n++) if (avancee[n] >= part) return n / 100;
    return 1;
  }

  var enCours = [];   // ce qui se déroule en ce moment
  var ancrageNatif = !!(window.CSS && CSS.supports && CSS.supports('overflow-anchor', 'auto'));

  function poserEtat(o, d) {
    o.d = d;
    if (o === suite) contact.classList.toggle('lecteur', d !== 1); else o.el.setAttribute('data-d', d);
  }
  function etendre(o, e) {
    var h = e * o.total, cumul = 0;
    for (var k = 0; k < o.blocs.length; k++) {
      o.blocs[k].style.height = Math.max(0, Math.min(o.h[k], h - cumul)).toFixed(2) + 'px';
      cumul += o.h[k];
    }
    if (o.hPlace) o.place.style.height = (e * o.hPlace).toFixed(2) + 'px';
    // La phrase se resserre à mesure que le texte vient : ce qui est sous le sujet ne fait que descendre.
    if (o.titre) o.el.style.setProperty('--t', Math.min(1, e / R.TITRE).toFixed(4));
    o.av = e;
  }
  function finir(o) {
    o.blocs.forEach(function (b) { b.style.removeProperty('height'); });
    if (o.place) o.place.style.removeProperty('height');
    o.el.style.removeProperty('--t');
    poserEtat(o, 3);
    o.av = 1;
    var blocs = o.blocs;
    setTimeout(function () { blocs.forEach(function (b) { b.classList.remove('arrive'); }); }, DUREE_ENCRE + 300);
    noterLu(o);
  }

  function ouvrir(o, t, anime) {
    if (o.d !== 1) return;
    var avant = ancrageNatif ? 0 : o.el.offsetHeight;
    o.el.classList.remove('change');
    poserEtat(o, 3);   // l'état d'arrivée, lu sans être peint
    if (!anime || mouvementReduit.matches) {
      o.av = 1;
      // Au-dessus de l'écran : ce qui est à l'écran ne bouge pas.
      if (!ancrageNatif && o.el.getBoundingClientRect().bottom <= 0) window.scrollBy(0, o.el.offsetHeight - avant);
      if (anime) noterLu(o);
      return;
    }
    o.h = o.blocs.map(function (b) { return b.firstElementChild.offsetHeight; });
    o.total = o.h.reduce(function (a, b) { return a + b; }, 0) || 1;
    o.hPlace = o.place ? o.place.firstElementChild.offsetHeight : 0;
    o.hFin = o.el.offsetHeight;
    // Plus le texte est long, plus le mouvement dure ; un lecteur qui file le voit s'ouvrir plus vite.
    var hate = Math.min(1, Math.max(0, (rythme.vitesse / rythme.H - R.VITE[0]) / (R.VITE[1] - R.VITE[0])));
    o.duree = Math.min(R.DUREE[1], Math.max(R.DUREE[0], 620 + 1.15 * o.total)) * (1 - 0.5 * hate);
    o.t0 = t;
    o.passage = true;
    // L'encre de chaque ligne prend quand le texte qui se déroule la découvre.
    var cumul = 0;
    o.blocs.forEach(function (bloc, k) {
      var origine = bloc.firstElementChild.getBoundingClientRect().top;
      [].forEach.call(bloc.querySelectorAll('.l'), function (ligne) {
        var r = ligne.getBoundingClientRect(), bas = cumul + r.bottom - origine - r.height * 0.3;
        ligne.style.setProperty('--r', Math.round(Math.max(0, instantPour(Math.min(1, bas / o.total)) * o.duree - 30)) + 'ms');
      });
      bloc.classList.add('arrive');
      cumul += o.h[k];
    });
    poserEtat(o, 2);
    etendre(o, 0);
    enCours.push(o);
  }

  function derouler(t) {
    for (var n = enCours.length - 1; n >= 0; n--) {
      var o = enCours[n], u = (t - o.t0) / o.duree;
      // Sans ancrage du navigateur : un sujet qui finit de s'ouvrir au-dessus de l'écran ne pousse pas ce qui s'y lit.
      var dessus = !ancrageNatif && o.el.getBoundingClientRect().bottom <= 0, avant = dessus ? o.el.offsetHeight : 0;
      if (u >= 1) { enCours.splice(n, 1); finir(o); } else etendre(o, courbe(u));
      if (dessus) window.scrollBy(0, o.el.offsetHeight - avant);
    }
    Tempo.mouvement = enCours.length;
  }

  /* ---------- Passage : vitesse lissée (elle règle l'épaisseur du fil), sujets entrés dans la zone, éléments de liste
     passés sous les yeux. ---------- */

  var yDernier = window.scrollY, tDernier = performance.now(), yDepart = window.scrollY, tDebut = performance.now();
  var rythme = Tempo.rythme;

  function passer(t, H, y) {
    var auBas = y >= document.documentElement.scrollHeight - H - 2;   // tout en bas, ce qui est à l'écran est passé
    var zone = (auBas ? 1 : R.ZONE) * H, pret = rythme.aDefile || t - tDebut > R.ARRIVEE, i, r;
    // Un lecteur qui file ne regarde pas le texte se dérouler : ce qu'il traverse s'ouvre d'un coup, et rien ne bouge
    // plus sous ses yeux quand il s'arrête. De même pour ce qui est déjà au-dessus de l'écran (saut de page).
    var file = rythme.vitesse > R.VITE[1] * H;
    if (file && enCours.length) { while (enCours.length) finir(enCours.pop()); Tempo.mouvement = 0; }   // ce qui se déroulait aussi
    for (i = 0; i < sujets.length; i++) {
      if (sujets[i].d !== 1) continue;
      r = sujets[i].el.getBoundingClientRect();
      if (r.top > zone) break;
      if (r.bottom <= 0 || file) { ouvrir(sujets[i], t, false); noterLu(sujets[i]); } else if (pret) ouvrir(sujets[i], t, true);
    }
    if (suite.d === 1 && i === sujets.length) {
      r = contact.getBoundingClientRect();
      if (r.top <= zone && (pret || file)) { ouvrir(suite, t, !file); if (file) noterLu(suite); }
    }
    // Les anneaux de liste se remplissent quand leur élément passe sous les yeux.
    var yeux = (auBas ? 1 : R.YEUX) * H;
    for (i = 0; i < sujets.length; i++) {
      var s = sujets[i];
      if (s.d === 1) break;
      while (s.itemsLus < s.items.length) {
        var element = s.items[s.itemsLus];
        r = element.getBoundingClientRect();
        if (r.top > yeux || r.height < 2) break;
        element.classList.add('lu');
        element.__tLu = t;
        s.itemsLus++;
        aEcrire = true;
      }
    }
  }

  // Touche Fin : la page prend d'abord toute sa hauteur, pour que le navigateur aille bien jusqu'en bas.
  window.addEventListener('keydown', function (e) {
    if (e.key !== 'End' && !(e.key === 'ArrowDown' && e.metaKey)) return;
    var cible = e.target && e.target.tagName;
    if (cible === 'INPUT' || cible === 'TEXTAREA' || cible === 'SELECT') return;
    while (enCours.length) finir(enCours.pop());   // ce qui se déroulait finit d'un coup : rien ne pousse plus le bas de la page
    Tempo.mouvement = 0;
    sujets.concat([suite]).forEach(function (o) { if (o.d === 1) { ouvrir(o, performance.now(), false); noterLu(o); } });
  });

  function battre(t) {
    requestAnimationFrame(battre);
    var H = window.innerHeight, y = window.scrollY;
    var dt = Math.min(100, t - tDernier);
    if (dt <= 0) return;
    var v = Math.abs(y - yDernier) / dt * 1000;
    rythme.vitesse += (v - rythme.vitesse) * (1 - Math.exp(-dt / R.LISSAGE));
    yDernier = y; tDernier = t;
    rythme.H = H;
    if (!rythme.aDefile && Math.abs(y - yDepart) > 3) rythme.aDefile = true;
    // Lenteur de 0 (passage rapide) à 1 (arrêt) : c'est elle que la ligne d'encre écrit.
    rythme.lent = 1 - Math.min(1, rythme.vitesse / (1.25 * H));

    derouler(t);
    passer(t, H, y);
    eclairer(dt);

    if (Tempo.fil) Tempo.fil.image(t, dt);
    if (mesure) mesurer(dt);
  }

  /* ---------- Grain du papier : un motif calculé une fois, qui défile avec la page. ---------- */

  var grains = {};
  function poserGrain() {
    var nuit = racine.classList.contains('nuit'), cle = nuit ? 'nuit' : 'jour';
    if (!grains[cle]) {
      var densite = Math.min(2, window.devicePixelRatio || 1);
      var cote = Math.round(200 * densite);
      var toile = document.createElement('canvas');
      toile.width = toile.height = cote;
      var ctx = toile.getContext('2d');
      if (!ctx) return;
      var image = ctx.createImageData(cote, cote), px = image.data;
      for (var i = 0; i < px.length; i += 4) {
        var a = Math.random();
        // De jour, un grain d'encre sombre sur le papier ; la nuit, un grain clair, plus discret.
        px[i] = nuit ? 232 : 22; px[i + 1] = nuit ? 230 : 28; px[i + 2] = nuit ? 223 : 42;
        px[i + 3] = Math.round(a * a * (nuit ? 9 : 13));
      }
      ctx.putImageData(image, 0, 0);
      grains[cle] = 'url(' + toile.toDataURL('image/png') + ')';
    }
    document.body.style.setProperty('--grain', grains[cle]);
    var teinte = document.querySelector('meta[name="theme-color"]');
    if (teinte) teinte.setAttribute('content', nuit ? '#0B0D14' : '#ECEDE9');
  }
  Tempo.poserGrain = poserGrain;

  /* ---------- Ombres du jour. La lumière vient d'une fenêtre hors champ, d'un côté ou de l'autre selon l'heure locale.
     Devant la fenêtre, un feuillage : son ombre tombe sur le papier, sur trois plans, d'autant plus flous qu'ils sont loin,
     et bouge à peine. Un calque fixe, sans interaction, fondu en multiplication. La nuit il s'éteint : la seule lumière
     est celle de la lampe. Le feuillage est calculé une fois, à partir d'une graine fixe. ---------- */

  function hasard(graine) {   // suite pseudo-aléatoire reproductible
    var a = graine >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function feuille(ctx, x, y, angle, long, large) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(long * 0.28, -large, long * 0.74, -large * 0.78, long, 0);
    ctx.bezierCurveTo(long * 0.74, large * 0.62, long * 0.28, large * 0.9, 0, 0);
    ctx.fill();
    ctx.restore();
  }
  // Un rameau : une tige courbe, des feuilles alternées de part et d'autre, plus petites vers la pointe ; parfois un rameau fils.
  function rameau(ctx, alea, x, y, angle, long, taille, niveau) {
    var pas = taille * (0.5 + 0.2 * alea()), n = Math.max(3, Math.round(long / pas)), courbe = (alea() - 0.5) * 0.9 / n;
    var px = x, py = y, a = angle;
    ctx.lineWidth = Math.max(1, taille * 0.07 * (niveau ? 0.7 : 1));
    for (var i = 0; i < n; i++) {
      a += courbe + (alea() - 0.5) * 0.08;
      var nx = px + Math.cos(a) * pas, ny = py + Math.sin(a) * pas;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      var part = i / n, grandeur = taille * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, part * 1.15 + 0.12))) * (0.8 + 0.4 * alea());
      var cote = i % 2 ? 1 : -1, ecart = (0.75 + 0.45 * alea()) * cote;
      if (i > 0) feuille(ctx, nx, ny, a + ecart, grandeur, grandeur * (0.2 + 0.1 * alea()));
      if (!niveau && i > 1 && i < n - 2 && alea() < 0.3) rameau(ctx, alea, nx, ny, a - ecart * 0.8, long * (0.3 + 0.25 * alea()) * (1 - part), taille * 0.8, 1);
      px = nx; py = ny;
    }
    feuille(ctx, px, py, a, taille * 0.9, taille * 0.22);
  }
  function poserOmbres() {
    var simulee = parseFloat(requete.get('heure')), maintenant = new Date();
    var heure = isNaN(simulee) ? maintenant.getHours() + maintenant.getMinutes() / 60 : simulee;
    var h = Math.min(19, Math.max(7, heure));                       // hors du jour, la lumière garde sa position la plus basse
    var hauteur = Math.max(0.24, Math.sin(Math.PI * (h - 6) / 14)); // 0,24 au ras de l'horizon, 1 au zénith
    var cote = Math.max(-1, Math.min(1, (h - 13) / 6));             // matin : la lumière vient de la gauche ; soir : de la droite
    var longueur = Math.min(1.9, 1 / hauteur);                      // ombres longues matin et soir, courtes à midi
    Tempo.soleil = { cote: cote, hauteur: hauteur, longueur: longueur, heure: heure };
    var calque = document.createElement('div');
    calque.className = 'ombres' + (cote > 0 ? ' soir' : '');
    calque.setAttribute('aria-hidden', 'true');
    // Soleil bas : le feuillage s'allonge et se couche ; soleil haut : il tombe presque droit.
    calque.style.setProperty('--pente', (-(longueur - 1) * 16).toFixed(1) + 'deg');
    calque.style.setProperty('--etire', (1 + (longueur - 1) * 0.42).toFixed(3));
    var teinte = h >= 16.5 ? '62, 44, 36' : '26, 32, 50';           // fin de journée : l'ombre se réchauffe
    // Trois plans : [graine, rameaux, taille des feuilles, portée, opacité]. Le plus lointain d'abord.
    var plans = [[11, 5, 92, 0.95, 0.09], [23, 5, 62, 0.8, 0.085], [37, 5, 40, 0.5, 0.08]];
    plans.forEach(function (p) {
      var toile = document.createElement('canvas'), C = 900;
      toile.width = toile.height = C;
      var ctx = toile.getContext('2d');
      if (!ctx) return;
      var alea = hasard(p[0]);
      ctx.fillStyle = ctx.strokeStyle = 'rgba(' + teinte + ', ' + p[4] + ')';
      ctx.lineCap = 'round';
      for (var r = 0; r < p[1]; r++) {
        // Les rameaux partent du coin d'où vient la lumière, hors champ, et s'ouvrent en éventail vers la page.
        var angle = 0.12 + (r + alea() * 0.7) / p[1] * 1.25;
        rameau(ctx, alea, -20 + alea() * 60, -20 + alea() * 60, angle, C * p[3] * (0.7 + 0.5 * alea()), p[2], 0);
      }
      calque.appendChild(toile);
    });
    document.body.appendChild(calque);
  }

  /* ---------- La main qui tient le téléphone. Quand il penche, la lumière bouge comme sur une feuille que l'on penche :
     de jour les ombres du feuillage glissent et tournent, d'autant plus que leur plan est loin du papier ; de nuit la lumière
     de la lampe se déplace sur le nom et sur la photo. Le script publie deux nombres de -1 à 1 (--ix, --iy), la feuille de
     style en fait des déplacements. Une pose tenue devient le repos. Android : le capteur se lit sans demande. iPhone :
     le capteur ne livre rien sans l'accord du système, demandé au premier geste sur la lampe du haut ; refusé, rien ne
     change, et le refus est gardé. Ordinateur, mouvement réduit : rien. ---------- */

  var main = { a: 0, b: 0, a0: 0, b0: 0, recu: false, cx: 0, cy: 0, x: 0, y: 0, vx: 0, vy: 0, ecoute: false, demandes: 0, cibles: [] };
  function pencher(e) {
    if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
    // Dans le repère de l'écran : a, le bord droit descend ; b, le bord haut se lève vers le lecteur.
    var angle = screen.orientation ? screen.orientation.angle : +window.orientation || 0;
    angle = ((angle % 360) + 360) % 360;
    var a = angle === 90 ? e.beta : angle === 270 ? -e.beta : angle === 180 ? -e.gamma : e.gamma;
    var b = angle === 90 ? -e.gamma : angle === 270 ? e.gamma : angle === 180 ? -e.beta : e.beta;
    if (!main.recu || angle !== main.angle) { main.a = main.a0 = a; main.b = main.b0 = b; main.recu = true; main.angle = angle; }
    // Un saut du capteur (téléphone retourné, angle qui repasse par ses bornes) ne déplace pas la lumière.
    if (Math.abs(a - main.a) > 30) main.a0 += a - main.a;
    if (Math.abs(b - main.b) > 30) main.b0 += b - main.b;
    main.a = a; main.b = b;
  }
  function eclairer(dt) {
    if (!main.recu) return;
    var repos = 1 - Math.exp(-dt / R.REPOS), h = Math.min(0.05, dt / 1000), w = R.SUIT, i, c;
    main.a0 += (main.a - main.a0) * repos; main.b0 += (main.b - main.b0) * repos;
    var cx = mouvementReduit.matches ? 0 : Math.tanh((main.a - main.a0) / R.PENCHE), cy = mouvementReduit.matches ? 0 : Math.tanh((main.b - main.b0) / R.PENCHE);
    // Le tremblement de la main et le bruit du capteur ne font rien : près du repos la cible est le repos, ailleurs elle
    // ne change que d'un cran franc.
    if (Math.abs(cx) < 0.04) cx = 0;
    if (Math.abs(cy) < 0.04) cy = 0;
    if (Math.abs(cx - main.cx) > 0.012 || (cx === 0 && main.cx !== 0)) main.cx = cx;
    if (Math.abs(cy - main.cy) > 0.012 || (cy === 0 && main.cy !== 0)) main.cy = cy;
    main.vx += (w * w * (main.cx - main.x) - 2 * w * main.vx) * h; main.x += main.vx * h;
    main.vy += (w * w * (main.cy - main.y) - 2 * w * main.vy) * h; main.y += main.vy * h;
    if (main.cx === 0 && Math.abs(main.x) < 0.002 && Math.abs(main.vx) < 0.01) main.x = main.vx = 0;
    if (main.cy === 0 && Math.abs(main.y) < 0.002 && Math.abs(main.vy) < 0.01) main.y = main.vy = 0;
    for (i = 0; i < main.cibles.length; i++) {
      c = main.cibles[i];
      if (Math.abs(c.x - main.x) < 0.0015 && Math.abs(c.y - main.y) < 0.0015 && !((main.x === 0 && c.x !== 0) || (main.y === 0 && c.y !== 0))) continue;
      if (c.visible && !c.visible()) continue;
      c.x = main.x; c.y = main.y;
      c.el.style.setProperty('--ix', (c.sens * main.x).toFixed(4)); c.el.style.setProperty('--iy', main.y.toFixed(4));
    }
  }
  function suivreLaMain(lampe) {
    var E = window.DeviceOrientationEvent, scene = document.querySelector('.ouverture'), calque = document.querySelector('.ombres');
    if (!E || mouvementReduit.matches || !(navigator.maxTouchPoints > 0 || 'ontouchstart' in window)) return;
    // Le calque des ombres est retourné le soir : son axe horizontal l'est aussi. La scène du haut ne compte qu'à l'écran.
    if (calque) main.cibles.push({ el: calque, sens: calque.classList.contains('soir') ? -1 : 1, x: 0, y: 0 });
    if (scene) main.cibles.push({ el: scene, sens: 1, x: 0, y: 0, visible: function () { return scene.getBoundingClientRect().bottom > -0.4 * window.innerHeight; } });
    main.ecoute = true;
    window.addEventListener('deviceorientation', pencher);
    // Là où le capteur ne livre rien sans l'accord du système (iPhone), l'accord se demande dans un geste, une seule fois :
    // un toucher de la lampe, ou la tirette lâchée. Un défilement parti de la lampe n'est pas un geste sur elle.
    var refus = null;
    try { refus = localStorage.getItem('tempo:incline'); } catch (e) {}
    if (typeof E.requestPermission !== 'function' || !INCLINAISON_IPHONE || !lampe || refus === 'non') return;
    function demander(e) {
      if (e.type === 'touchend' && !(e.target && e.target.closest && e.target.closest('.lampe-i-tirette'))) return;
      lampe.removeEventListener('touchend', demander); lampe.removeEventListener('click', demander);
      if (main.recu) return;
      main.demandes++;
      try {
        E.requestPermission().then(function (reponse) {
          if (reponse !== 'granted') try { localStorage.setItem('tempo:incline', 'non'); } catch (e) {}
        }, function () {});
      } catch (e) {}
    }
    lampe.addEventListener('touchend', demander); lampe.addEventListener('click', demander);
  }

  /* ---------- Jour et nuit. Le choix est gardé dans le navigateur. Tant que la lampe n'est pas montée, il se fait
     au clavier : un bouton posé sur le « i » du nom, que le pointeur n'atteint pas. ---------- */

  var surMode = [];
  Tempo.nuit = function () { return racine.classList.contains('nuit'); };
  Tempo.auMode = function (fn) { surMode.push(fn); };
  Tempo.regler = function (nuit) {
    nuit = !!nuit;
    if (nuit === Tempo.nuit()) return;
    if (nuit) demanderPhotoDeNuit();
    racine.classList.toggle('nuit', nuit);
    try { localStorage.setItem('tempo:lampe', nuit ? 'nuit' : 'jour'); } catch (e) {}
    poserGrain();
    surMode.forEach(function (fn) { fn(nuit); });
  };
  /* La lampe : le « i » du nom, composant livré à part (js/lampe-i.js). On tire sa tirette : jour, nuit. Elle publie
     la place et la force de sa lumière ; la page s'en sert pour éclairer le nom et la photo, porter l'ombre des lettres
     la nuit, et porter l'ombre de la lampe elle-même sous la lumière du jour. Sans elle : l'interrupteur au clavier. */
  function monterLampe() {
    var titre = document.querySelector('h1'), scene = document.querySelector('.ouverture'), L = window.LampeI;
    if (!L || !titre || !scene || requete.get('lampe') === '0') return false;   // ?lampe=0 : la lettre de la police, pour mesurer l'alignement
    try {
      if (!L.monter(titre, { mode: Tempo.nuit() ? 'nuit' : 'jour', scene: scene, auBasculement: function (mode) { Tempo.regler(mode === 'nuit'); } })) return false;
    } catch (e) { return false; }
    racine.classList.add('avec-lampe');
    // Le nom prend son encre à l'ouverture : la lampe suit sa teinte pendant ce temps, et la relit à la fin.
    function suivreEncre() { L.regler(Tempo.nuit() ? 'nuit' : 'jour'); }
    suivreEncre();
    titre.addEventListener('animationend', suivreEncre);
    setTimeout(suivreEncre, 1100);
    // Le fil part du socle : bord droit du pied, sur la ligne de base (coordonnées de page).
    Tempo.accroche = function () { var a = L.accroches(); return a ? [a.socle.x + a.socle.l / 2 - 1.5, a.socle.y - 1.6] : null; };
    var ombre = document.createElement('span');
    ombre.className = 'ombre-lampe';
    ombre.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 3; i++) ombre.appendChild(document.createElement('i'));
    titre.appendChild(ombre);
    var photo = document.querySelector('.p-nuit');
    function reporter() {
      var a = L.accroches(titre), so = Tempo.soleil;
      if (!a) return;
      var s = ombre.style;
      s.setProperty('--sx', a.socle.x.toFixed(2) + 'px'); s.setProperty('--sy', a.socle.y.toFixed(2) + 'px'); s.setProperty('--sl', a.socle.l.toFixed(2) + 'px');
      s.setProperty('--gx', a.globe.x.toFixed(2) + 'px'); s.setProperty('--gy', a.globe.y.toFixed(2) + 'px'); s.setProperty('--gr', a.globe.r.toFixed(2) + 'px');
      // L'ombre tombe à l'opposé de la fenêtre, d'autant plus loin que la lumière est basse.
      if (so) { s.setProperty('--dx', (-so.cote * 0.05 * so.longueur + (so.cote === 0 ? 0.02 : 0)).toFixed(4)); s.setProperty('--dy', (0.012 + 0.016 * so.longueur).toFixed(4)); }
      if (photo) {
        var p = L.accroches(photo);
        if (p) { photo.style.setProperty('--lx', p.globe.x.toFixed(1) + 'px'); photo.style.setProperty('--ly', p.globe.y.toFixed(1) + 'px'); photo.style.setProperty('--lp', p.portee.toFixed(1) + 'px'); }
      }
      if (Tempo.fil) Tempo.fil.refaire();
    }
    titre.addEventListener('lampe:mesure', reporter);
    window.addEventListener('resize', function () { requestAnimationFrame(reporter); });
    reporter();
    return true;
  }

  function poserInterrupteur() {
    var titre = document.querySelector('h1');
    if (!titre || titre.querySelector('.interrupteur')) return;
    var bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'interrupteur';
    bouton.setAttribute('aria-label', 'Lumière');
    bouton.setAttribute('aria-pressed', Tempo.nuit() ? 'true' : 'false');
    bouton.addEventListener('click', function () { Tempo.regler(!Tempo.nuit()); });
    Tempo.auMode(function (nuit) { bouton.setAttribute('aria-pressed', nuit ? 'true' : 'false'); });
    titre.appendChild(bouton);
    Tempo.interrupteur = bouton;
  }

  /* ---------- Ce qui n'est pas nécessaire au premier écran se demande une fois la page arrivée : la photo de nuit
     (tout de suite si la page s'ouvre de nuit), le tracé de la signature. Une demande qui échoue
     est reprise, trois fois au plus. La police, si elle n'est pas arrivée, est redemandée de même. ---------- */

  function demanderPhotoDeNuit() {
    var img = document.querySelector('.p-nuit[data-src]');
    if (img) { img.src = img.getAttribute('data-src'); img.removeAttribute('data-src'); }
  }
  function reprendre(fn, essais) {   // fn(reussi, echoue)
    var n = 0;
    (function essayer() { fn(function () {}, function () { if (++n < (essais || 3)) setTimeout(essayer, 300 * n); }); })();
  }
  function demanderLaSuite() {
    demanderPhotoDeNuit();
    if (window.fetch && document.querySelector('.signature')) reprendre(function (ok, ko) {
      fetch('signature.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) { Tempo.signature = d; if (Tempo.fil && Tempo.fil.signer) Tempo.fil.signer(d); ok(); }).catch(function () { ko(); });
    });
  }
  function veillerSurLaPolice() {
    if (!document.fonts || !document.fonts.load || !window.FontFace) return;
    function encore(n) {
      if (n > 3) return;
      setTimeout(function () {
        new FontFace('Figtree', 'url(polices/figtree.woff2?essai=' + n + ') format("woff2")', { weight: '300 900', style: 'normal' }).load()
          .then(function (f) { document.fonts.add(f); toutDecouper(); if (window.LampeI && LampeI.mesurer) LampeI.mesurer(); }, function () { encore(n + 1); });
      }, 300 * n);
    }
    document.fonts.load('500 1em Figtree').then(function (f) { if (!f.length) encore(1); }, function () { encore(1); });
  }

  /* ---------- Mesure de fluidité : ?mesure=1 écrit le temps moyen d'image dans la console. ---------- */

  var mesure = requete.get('mesure') === '1', sommeImages = 0, nombreImages = 0, pireImage = 0;
  function mesurer(dt) {
    sommeImages += dt; nombreImages++; if (dt > pireImage) pireImage = dt;
    if (sommeImages >= 2000) {
      console.log('tempo mesure : image moyenne ' + (sommeImages / nombreImages).toFixed(2) + ' ms, pire ' + pireImage.toFixed(1) + ' ms, sur ' + nombreImages + ' images');
      sommeImages = 0; nombreImages = 0; pireImage = 0;
    }
  }

  /* ---------- Démarrage ---------- */

  function demarrer() {
    appliquerRetour();
    // Mouvement réduit : tout est ouvert d'emblée.
    if (mouvementReduit.matches) { sujets.forEach(function (s) { ouvrir(s, 0, false); }); ouvrir(suite, 0, false); }
    toutDecouper();
    poserGrain();
    poserOmbres();
    var lampe = monterLampe();
    if (!lampe) poserInterrupteur();
    suivreLaMain(lampe ? document.querySelector('h1 .i') : null);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(toutDecouper);
    veillerSurLaPolice();
    if (Tempo.nuit()) demanderPhotoDeNuit();
    if (document.readyState === 'complete') demanderLaSuite(); else window.addEventListener('load', function () { setTimeout(demanderLaSuite, 60); });
    var largeur = window.innerWidth, attente = 0;
    window.addEventListener('resize', function () {
      if (window.innerWidth === largeur) { if (Tempo.fil) Tempo.fil.refaire(); return; }
      largeur = window.innerWidth;
      cancelAnimationFrame(attente);
      attente = requestAnimationFrame(toutDecouper);
    });
    setInterval(enregistrer, 1500);
    window.addEventListener('pagehide', enregistrer);
    document.addEventListener('visibilitychange', function () { if (document.hidden) enregistrer(); });
    requestAnimationFrame(battre);
  }

  /* État lisible par les outils de contrôle. */
  window.__tempoEtat = function () {
    return {
      sujets: sujets.map(function (s) { return { id: s.id, d: s.d, av: +s.av.toFixed(4), duree: Math.round(s.duree || 0) }; }),
      contact: suite.d, vitesse: Math.round(rythme.vitesse), retour: !!Tempo.retour, zone: R.ZONE, yeux: R.YEUX,
      main: { x: +main.x.toFixed(4), y: +main.y.toFixed(4), ecoute: main.ecoute, recu: main.recu, demandes: main.demandes },
      fil: Tempo.fil ? Tempo.fil.etat() : null
    };
  };

  try { demarrer(); } catch (erreur) { racine.className = ''; throw erreur; }
})();
