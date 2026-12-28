/* L'écran de l'ordinateur, dans le dessin du bureau (css/ecran.css) : la mise au point.
   - Le petit écran : une forme courte est nette, la suivante et la précédente sont floues derrière elle ; toutes les
     cinq secondes le point passe à la suivante. Le script ne fait que changer des classes ; rien ne tourne quand l'écran
     n'est pas visible, ni en mouvement réduit (la première forme courte reste nette).
   - Un clic : la boîte de dialogue grandit depuis la place de l'écran dans le dessin, puis la scène prend ; à la
     fermeture (croix, Échap, clic à côté) elle retourne dans le dessin.
   - L'écran agrandi : la même scène, menée par le lecteur. Un élément net au milieu, à sa taille, avec sa suite ; trois
     de chaque côté, petits et flous, autour. Clic (à gauche : retour), molette, flèches, doigt qui glisse, élément flou
     que l'on touche, anneau du fil : le point passe à un autre. Elle s'ouvre sur l'élément que montrait le petit écran.
   - Les coupes de chaque forme courte sont figées dans son état le plus large, pour que rien ne saute quand elle
     s'élargit. */
(function (racine) {
  'use strict';
  var doc = racine.document, html = doc.documentElement, NS = 'http://www.w3.org/2000/svg';
  var bouton = doc.querySelector('.bureau-ecran'), boite = doc.getElementById('ecran');
  if (!bouton || !boite) return;
  if (typeof boite.showModal !== 'function') { html.classList.add('ecran-a-plat'); return; }
  var vue = bouton.querySelector('.ecran-vue'), defile = bouton.querySelector('.ecran-defile');
  var tete = boite.querySelector('.ecran-tete'), corps = boite.querySelector('.ecran-corps'), mur = boite.querySelector('.ecran-mur'), ferme = boite.querySelector('.ecran-ferme');
  var reduit = racine.matchMedia && racine.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var L = 300;                                   // largeur de l'écran, dans le repère de la feuille

  // Les coupes d'un texte : celles de son état le plus large (classe « mesure » sur le parent). Chaque ligne devient un
  // bloc insécable.
  function figer(liste, parent) {
    parent.classList.add('mesure');
    liste.forEach(function (i) {
      i.el.textContent = '';
      i.texte.split(' ').forEach(function (mot, n) {
        if (n) i.el.appendChild(doc.createTextNode(' '));
        var m = doc.createElement('span');
        m.textContent = mot;
        i.el.appendChild(m);
      });
    });
    var lignes = liste.map(function (i) {
      var suite = [], haut = null;
      [].forEach.call(i.el.children, function (m) {
        if (haut === null || m.offsetTop > haut + 2) { suite.push([]); haut = m.offsetTop; }
        suite[suite.length - 1].push(m.textContent);
      });
      return suite;
    });
    liste.forEach(function (i, n) {
      i.el.textContent = '';
      lignes[n].forEach(function (mots, k) {
        var ligne = doc.createElement('span');
        ligne.className = 'coupe';
        ligne.textContent = mots.join(' ') + (k < lignes[n].length - 1 ? ' ' : '');
        i.el.appendChild(ligne);
      });
    });
    parent.classList.remove('mesure');
  }
  // Rang d'un élément par rapport à celui qui est net, dans une ronde : 0 net, 1 le suivant, -1 le précédent…
  function ecart(k, net, n) { var d = ((k - net) % n + n) % n; return d > n / 2 ? d - n : d; }

  /* ---------- L'écran agrandi : ses éléments ---------- */
  var idees = [].map.call(mur.children, function (el) {
    var court = el.querySelector('.court');
    return { el: el, court: court, texte: court ? court.textContent : '', l: 0, h: 0 };
  });
  var N = idees.length, net = 0;
  var avecCourt = idees.filter(function (i) { return i.court; });

  /* ---------- Le petit écran ---------- */
  function echelle() { var l = bouton.clientWidth; if (l) vue.style.setProperty('--u', (l / L).toFixed(4)); }
  echelle();
  if (racine.ResizeObserver) new ResizeObserver(echelle).observe(bouton);
  else racine.addEventListener('resize', echelle);

  var minis = avecCourt.map(function (i) {
    var el = doc.createElement('span');
    el.className = 'mini';
    el.textContent = i.texte;
    defile.appendChild(el);
    return { el: el, texte: i.texte, idee: i };
  });
  var miniNet = 0, minuterie = 0, visible = false, ouvert = false, pret = false, PAUSE = 5200;
  function miniPlacer() {
    minis.forEach(function (m, k) {
      var d = ecart(k, miniNet, minis.length);
      m.el.className = 'mini' + (d === 0 ? ' net' : d === 1 ? ' apres' : d === -1 ? ' avant' : d < 0 ? ' passe' : '');
    });
  }
  function regler() {
    var doit = pret && visible && !ouvert && !doc.hidden && !reduit && minis.length > 1;
    if (doit && !minuterie) minuterie = racine.setInterval(function () { miniNet = (miniNet + 1) % minis.length; miniPlacer(); }, PAUSE);
    else if (!doit && minuterie) { racine.clearInterval(minuterie); minuterie = 0; }
  }
  if (minis.length) {
    var charge = doc.fonts && doc.fonts.load ? doc.fonts.load('430 27px "Bricolage Grotesque"').catch(function () {}) : Promise.resolve();
    charge.then(function () {
      figer(minis, defile);
      miniPlacer();
      pret = true;
      regler();
    });
    if (racine.IntersectionObserver) new IntersectionObserver(function (vues) { visible = vues[vues.length - 1].isIntersecting; regler(); }).observe(bouton);
    else visible = true;
    doc.addEventListener('visibilitychange', regler);
  }

  /* ---------- L'écran agrandi : la scène ---------- */
  boite.classList.add('scene');
  // Places des éléments flous, par rang : [gauche, haut] en parts de la scène, taille, flou (px), encre.
  var LARGE = { '1': [0.585, 0.78, 0.4, 2.4, 0.5], '2': [0.8, 0.1, 0.27, 5, 0.3], '3': [0.43, 0.02, 0.17, 8, 0.15], '-1': [0.035, 0.06, 0.33, 3.4, 0.36], '-2': [0.02, 0.78, 0.23, 6, 0.22], '-3': [0.3, 0.93, 0.15, 9, 0.1] };
  var ETROIT = { '1': [0.5, 0.9, 0.42, 2.4, 0.46], '2': [0.7, 0.015, 0.3, 4.6, 0.28], '3': [0.3, -0.01, 0.18, 8, 0.12], '-1': [0.03, 0.02, 0.36, 3.4, 0.32], '-2': [0.02, 0.93, 0.25, 6, 0.2], '-3': [0.86, 0.5, 0.15, 9, 0] };
  var AVENIR = [0.66, -0.08, 0.1, 10, 0], PASSE = [0.16, 1.02, 0.1, 10, 0];

  // Le fil et ses anneaux, et le rang de l'élément net à côté du titre.
  function signe(d) {
    var s = doc.createElementNS(NS, 'svg'), p = doc.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    p.setAttribute('d', d);
    s.appendChild(p);
    return s;
  }
  function pasBouton(classe, nom, d, sens) {
    var b = doc.createElement('button');
    b.type = 'button'; b.className = 'ecran-pas ' + classe; b.setAttribute('aria-label', nom);
    b.appendChild(signe(d));
    b.addEventListener('click', function () { pas(sens); });
    return b;
  }
  var rang = doc.createElement('span'), fil = doc.createElement('div'), anneaux = doc.createElement('div');
  rang.className = 'ecran-rang'; rang.setAttribute('aria-hidden', 'true');
  tete.insertBefore(rang, tete.firstChild);
  fil.className = 'ecran-fil'; anneaux.className = 'ecran-anneaux';
  idees.forEach(function (i, k) {
    var a = doc.createElement('button');
    a.type = 'button'; a.className = 'anneau'; a.tabIndex = -1;   // au clavier, les flèches suffisent
    a.setAttribute('aria-label', (i.court ? i.texte : i.el.textContent).replace(/\s+/g, ' ').trim().slice(0, 90));
    a.addEventListener('click', function () { aller(k); });
    anneaux.appendChild(a);
    i.anneau = a;
  });
  fil.appendChild(pasBouton('precedent', 'Précédent', 'M11.6 4.4L5.8 10l5.8 5.6M6.2 10h9', -1));
  fil.appendChild(anneaux);
  fil.appendChild(pasBouton('suivant', 'Suivant', 'M8.4 4.4l5.8 5.6-5.8 5.6M13.8 10h-9', 1));
  boite.appendChild(fil);

  var largeurFigee = 0;
  function mesurer() {
    var l = corps.clientWidth;
    if (!l) return;
    if (l !== largeurFigee) {
      largeurFigee = l;
      figer(avecCourt.map(function (i) { return { el: i.court, texte: i.texte }; }), mur);
    }
    idees.forEach(function (i) { i.l = i.el.offsetWidth; i.h = i.el.offsetHeight; });
  }
  function placer() {
    var W = corps.clientWidth, H = corps.clientHeight, places = W < 680 ? ETROIT : LARGE;
    if (!W || !H) return;
    idees.forEach(function (i, k) {
      var d = ecart(k, net, N), p, s = i.el.style;
      if (d === 0) {
        var e = Math.min(1, H * 0.94 / i.h);   // un élément plus haut que la scène y tient quand même
        p = [(W - i.l * e) / 2 / W, Math.max(0.03, (H - i.h * e) / 2 / H - 0.015), e, 0, 1];
      } else p = places[d] || (d > 0 ? AVENIR : PASSE);
      s.setProperty('--x', (p[0] * W).toFixed(1) + 'px');
      s.setProperty('--y', (p[1] * H).toFixed(1) + 'px');
      s.setProperty('--s', p[2].toFixed(3));
      s.setProperty('--b', p[3] + 'px');
      s.setProperty('--a', p[4]);
      s.setProperty('--p', (1 - p[2]).toFixed(2));
      i.el.classList.toggle('net', d === 0);
      i.el.classList.toggle('champ', Math.abs(d) <= 3);   // seuls ceux-là sont rendus : sept blocs, quel que soit le nombre d'éléments
      i.anneau.classList.toggle('ici', d === 0);
      if (d === 0) { i.anneau.classList.add('lu'); i.anneau.setAttribute('aria-current', 'true'); } else i.anneau.removeAttribute('aria-current');
    });
    rang.textContent = (net < 9 ? '0' : '') + (net + 1);
  }
  function sansMouvement(fn) {
    boite.classList.add('fige');
    fn();
    void corps.offsetWidth;
    boite.classList.remove('fige');
  }
  function aller(k) {
    k = ((k % N) + N) % N;
    if (k === net) return;
    net = k;
    placer();
  }
  function pas(sens) { aller(net + sens); }

  // Un clic sur un élément flou y porte le point ; ailleurs dans la scène : le suivant (au bord gauche : le précédent).
  // L'élément net, lui, se laisse sélectionner.
  corps.addEventListener('click', function (e) {
    var li = e.target.closest ? e.target.closest('.idee') : null;
    if (li) {
      if (li.classList.contains('net')) return;
      for (var k = 0; k < N; k++) if (idees[k].el === li) return aller(k);
    }
    var r = corps.getBoundingClientRect();
    pas(e.clientX < r.left + r.width * 0.26 ? -1 : 1);
  });
  boite.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var sens = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
    var cible = e.target;
    if (e.key === ' ' && cible.tagName !== 'BUTTON') sens = e.shiftKey ? -1 : 1;
    if (e.key === 'Home') { aller(0); e.preventDefault(); return; }
    if (e.key === 'End') { aller(N - 1); e.preventDefault(); return; }
    if (!sens) return;
    e.preventDefault();
    pas(sens);
  });
  // Molette et pavé tactile : un geste, un pas. La page, derrière, ne défile pas.
  var cumul = 0, verrou = 0;
  boite.addEventListener('wheel', function (e) {
    e.preventDefault();
    var t = performance.now(), d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (t < verrou) return;
    cumul += d;
    if (Math.abs(cumul) < 46) return;
    pas(cumul > 0 ? 1 : -1);
    cumul = 0;
    verrou = t + 720;
  }, { passive: false });
  // Le doigt : glisser vers la gauche ou vers le haut passe au suivant.
  var depart = null;
  boite.addEventListener('touchstart', function (e) { depart = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  boite.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  boite.addEventListener('touchend', function (e) {
    if (!depart || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - depart[0], dy = e.changedTouches[0].clientY - depart[1], d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    depart = null;
    if (Math.abs(d) < 34) return;
    e.preventDefault();          // ce geste n'est pas un clic
    pas(d < 0 ? 1 : -1);
  }, { passive: false });
  // Le pointeur de la souris déplace à peine ce qui est flou, selon sa profondeur.
  var vise = [0, 0], pose = [0, 0], suit = false;
  function suivre() {
    pose[0] += (vise[0] - pose[0]) * 0.08; pose[1] += (vise[1] - pose[1]) * 0.08;
    mur.style.setProperty('--px', (pose[0] * -26).toFixed(2) + 'px');
    mur.style.setProperty('--py', (pose[1] * -18).toFixed(2) + 'px');
    if (boite.open && (Math.abs(vise[0] - pose[0]) > 0.002 || Math.abs(vise[1] - pose[1]) > 0.002)) racine.requestAnimationFrame(suivre);
    else suit = false;
  }
  if (!reduit) corps.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var r = corps.getBoundingClientRect();
    vise = [(e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1];
    if (!suit) { suit = true; racine.requestAnimationFrame(suivre); }
  });
  if (racine.ResizeObserver) new ResizeObserver(function () { if (boite.open) sansMouvement(function () { mesurer(); placer(); }); }).observe(corps);

  // La boîte grandit depuis la place de l'écran dans le dessin, et y retourne.
  var mouvement = null, partant = false, auPointeur = false;
  function depuisLeDessin() {
    var a = bouton.getBoundingClientRect(), b = boite.getBoundingClientRect();
    return 'translate(' + (a.left - b.left).toFixed(1) + 'px,' + (a.top - b.top).toFixed(1) + 'px) scale(' + (a.width / b.width).toFixed(4) + ',' + (a.height / b.height).toFixed(4) + ')';
  }
  function ouvrir(e) {
    if (boite.open) return;
    auPointeur = !!(e && e.detail > 0);
    ouvert = true; regler();
    boite.classList.remove('part');
    boite.showModal();
    if (minis.length) net = idees.indexOf(minis[miniNet].idee);
    sansMouvement(function () { mesurer(); placer(); });
    bouton.classList.add('ouvert');
    if (!reduit && boite.animate) {
      boite.classList.add('vient');
      mouvement = boite.animate([{ transform: depuisLeDessin() }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2, .75, .2, 1)' });
      mouvement.onfinish = function () { mouvement = null; };
      racine.setTimeout(function () { boite.classList.remove('vient'); }, 1300);
    }
  }
  function fermer() {
    if (!boite.open || partant) return;
    function fin() {
      partant = false;
      boite.close();
      boite.classList.remove('part', 'vient');
      if (mouvement) { mouvement.cancel(); mouvement = null; }
      bouton.classList.remove('ouvert');
      if (auPointeur) bouton.blur();            // ouvert au pointeur : le contour du clavier ne reste pas sur l'écran
      // Le petit écran reprend sur l'élément qu'on lisait, s'il a une forme courte.
      for (var k = 0; k < minis.length; k++) if (minis[k].idee === idees[net]) { miniNet = k; miniPlacer(); }
      ouvert = false; regler();
    }
    if (reduit || !boite.animate) return fin();
    partant = true;
    if (mouvement) mouvement.cancel();
    boite.classList.remove('vient');
    boite.classList.add('part');
    mouvement = boite.animate([{ transform: 'none' }, { transform: depuisLeDessin() }], { duration: 360, easing: 'cubic-bezier(.5, 0, .7, .4)', fill: 'forwards' });
    mouvement.onfinish = fin;
  }
  bouton.addEventListener('click', ouvrir);
  ferme.addEventListener('click', fermer);
  boite.addEventListener('cancel', function (e) { e.preventDefault(); fermer(); });
  boite.addEventListener('click', function (e) {            // un clic à côté de l'écran le referme
    if (e.target !== boite) return;
    var r = boite.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fermer();
  });

  racine.Ecran = { ouvrir: ouvrir, fermer: fermer, aller: aller, etat: function () { return { pret: pret, tourne: !!minuterie, mini: miniNet, ouvert: boite.open, net: net, total: N }; } };
})(window);
