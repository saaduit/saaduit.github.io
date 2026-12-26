/* Le bureau au lavis du bas de page (css/bureau.css). Ce script fait quatre choses :
   - quelques objets du dessin répondent au pointeur par des traits d'encre (calque .bureau-encre) ;
   - la lampe du bureau bascule la page entre jour et nuit, par la fonction que la page lui donne ;
   - au survol ou au focus de la lampe, sa lumière point (de jour) ou faiblit (de nuit), jusqu'au clic ;
   - le dessin vient une seule fois, quand le lecteur arrive en bas.
   Bureau.monter(cadre, { basculer: function () {…}, libelle: 'Mode nuit' })
   Sans « basculer », la lampe bascule la classe « nuit » de la page (démonstration). L'état lu est toujours cette classe. */
(function (racine) {
  'use strict';

  var DUREE = 2400;

  function monter(cadre, options) {
    var o = options || {}, doc = racine.document, html = doc.documentElement;
    if (!cadre || cadre.bureauMonte) return null;
    cadre.bureauMonte = true;
    var lampe = cadre.querySelector('.bureau-lampe');
    var images = cadre.querySelectorAll('img');
    function nuit() { return html.classList.contains('nuit'); }

    /* ---------- L'interrupteur ---------- */
    if (lampe) {
      if (o.libelle) lampe.setAttribute('aria-label', o.libelle);
      var dire = function () { lampe.setAttribute('aria-checked', nuit() ? 'true' : 'false'); };
      dire();
      // La page change de mode par la lampe du haut comme par celle-ci : l'état suit la classe de la page.
      if (racine.MutationObserver) new MutationObserver(dire).observe(html, { attributes: true, attributeFilter: ['class'] });
      lampe.addEventListener('click', function (e) {
        if (e.detail > 0) lampe.blur();            // clic au pointeur : le contour du clavier ne reste pas sur la lampe
        cadre.classList.remove('survol');          // la lumière prend son plein état ; le survol reprend à la prochaine entrée
        if (typeof o.basculer === 'function') o.basculer();
        else html.classList.toggle('nuit');
        dire();
      });
      var zone = lampe.querySelector('.zone') || lampe;
      zone.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') cadre.classList.add('survol'); });
      zone.addEventListener('pointerleave', function () { if (doc.activeElement !== lampe || !visibleAuClavier()) cadre.classList.remove('survol'); });
      lampe.addEventListener('focus', function () { if (visibleAuClavier()) cadre.classList.add('survol'); });
      lampe.addEventListener('blur', function () { cadre.classList.remove('survol'); });
    }
    function visibleAuClavier() {
      try { return lampe.matches(':focus-visible'); } catch (e) { return true; }
    }

    /* ---------- Les objets qui répondent : le pointeur qui passe, ou un toucher, lance leurs traits d'encre ---------- */
    [].forEach.call(cadre.querySelectorAll('.bureau-encre .objet'), function (objet) {
      var prise = objet.querySelector('.prise');
      if (!prise) return;
      function jouer() {
        if (objet.classList.contains('joue')) return;
        objet.classList.add('joue');
        racine.setTimeout(function () { objet.classList.remove('joue'); }, +objet.getAttribute('data-duree') || 3000);
      }
      prise.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') jouer(); });
      prise.addEventListener('click', jouer);
    });

    /* ---------- L'apparition ---------- */
    var reduit = racine.matchMedia && racine.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function fin() {
      cadre.classList.remove('attend', 'vient');
      cadre.classList.add('pris');
      cadre.style.removeProperty('--prise');
    }
    function venir() {
      var debut = null;
      cadre.classList.remove('attend');
      cadre.classList.add('vient');
      cadre.style.setProperty('--prise', '0');
      function pas(t) {
        if (debut === null) debut = t;
        var k = Math.min(1, (t - debut) / DUREE);
        // Départ franc, fin lente : l'encre s'étend vite puis finit de prendre.
        var v = 1 - Math.pow(1 - k, 1.6);
        cadre.style.setProperty('--prise', v.toFixed(4));
        if (k < 1) racine.requestAnimationFrame(pas); else fin();
      }
      racine.requestAnimationFrame(pas);
    }
    function quandImagePrete(suite) {
      var img = cadre.querySelector(nuit() ? '.bureau-nuit' : '.bureau-jour') || images[0], fait = false;
      function une() { if (!fait) { fait = true; suite(); } }
      if (!img) return une();
      // L'image est demandée tout de suite (elle est à l'écran), et l'encre ne part que lorsqu'elle est là.
      for (var i = 0; i < images.length; i++) images[i].loading = 'eager';
      if (img.complete && img.naturalWidth) return une();
      img.addEventListener('load', une);
      img.addEventListener('error', une);
      racine.setTimeout(une, 4000);
    }
    if (reduit || !racine.IntersectionObserver || !racine.requestAnimationFrame) {
      cadre.classList.add('pris');
    } else {
      cadre.classList.add('attend');
      var veille = new IntersectionObserver(function (entrees) {
        for (var i = 0; i < entrees.length; i++) {
          if (entrees[i].isIntersecting) { veille.disconnect(); quandImagePrete(venir); return; }
        }
      }, { threshold: 0.28 });
      veille.observe(cadre);
    }
    return { lampe: lampe, venir: function () { if (cadre.classList.contains('attend')) quandImagePrete(venir); } };
  }

  racine.Bureau = { monter: monter };
})(window);
