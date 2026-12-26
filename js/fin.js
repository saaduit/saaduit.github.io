/* La fin de la page : le bureau au lavis et l'adresse.
   - Le bureau (js/bureau.js) est monté ici. Sa lampe bascule la page par la tirette de la lampe du haut : même geste,
     même son, même mémoire. Sans la lampe du haut, par Tempo.regler.
   - L'adresse n'est écrite nulle part en clair (outils/textes-depuis-md.cjs) : ses deux moitiés sont à l'envers dans la
     page, sans arobase. Ce script recompose le texte, puis en fait un bouton : un clic, Entrée ou Espace la copie.
     Un signe à la plume (deux feuilles) dit qu'elle se copie ; au survol l'encre la souligne ; à la copie le signe devient
     une coche. Un lecteur d'écran entend une annonce.
   - Les signes des liens se tracent quand le bas de la page arrive à l'écran. */
(function () {
  'use strict';
  var T = window.Tempo, doc = document;

  /* ---------- Le bureau ---------- */
  var cadre = doc.querySelector('.contact .bureau');
  if (cadre && window.Bureau) {
    window.Bureau.monter(cadre, T && T.regler ? {
      basculer: function () {
        var tirette = doc.querySelector('.lampe-i-tirette');
        if (tirette) tirette.click(); else T.regler(!T.nuit());
      }
    } : {});
  }

  /* ---------- Les liens ---------- */
  var liens = doc.querySelector('.pied .liens');
  if (liens) {
    if (!('IntersectionObserver' in window)) liens.classList.add('vus');
    else {
      var guet = new IntersectionObserver(function (vues) {
        if (vues.some(function (v) { return v.isIntersecting; })) { liens.classList.add('vus'); guet.disconnect(); }
      }, { threshold: 0.6 });
      guet.observe(liens);
    }
  }

  /* ---------- L'adresse ---------- */
  var copie = doc.querySelector('.contact .adresse .copie');
  if (!copie) return;
  var moities = copie.querySelectorAll('span');
  if (moities.length !== 2) return;
  function endroit(t) { return t.split('').reverse().join(''); }
  var adresse = endroit(moities[1].textContent) + String.fromCharCode(64) + endroit(moities[0].textContent);

  var NS = 'http://www.w3.org/2000/svg';
  var COPIER = ['M12.3 9 C12.1 6.9 13 5.9 15 5.8 C18 5.6 21.2 5.6 24.2 5.8 C26.1 5.9 26.9 6.8 27 8.7 C27.2 12.4 27.2 16.2 27 19.8 C26.9 21.6 26 22.5 23.8 22.7',
    'M8.4 9.4 C11.4 9.2 14.8 9.3 18.1 9.6 C19.8 9.8 20.6 10.7 20.7 12.4 C20.9 16.3 20.9 20.3 20.7 24.1 C20.6 25.9 19.7 26.8 18 26.9 C14.6 27.1 11 27.1 7.6 26.9 C5.9 26.8 5 25.9 4.9 24.2 C4.7 20.3 4.7 16.3 4.9 12.4 C5 10.8 5.7 9.9 7.2 9.6'];
  var COCHE = 'M6.4 17.2 C8.6 19.2 10.4 21.6 11.8 24.4 C15.4 17.6 20 11.8 26.4 6.8';
  function svg(classe, vue) {
    var el = doc.createElementNS(NS, 'svg');
    el.setAttribute('class', classe);
    if (vue) el.setAttribute('viewBox', vue);
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('focusable', 'false');
    return el;
  }
  function trait(parent, classe, d) {
    var el = doc.createElementNS(NS, 'path');
    el.setAttribute('class', classe);
    el.setAttribute('pathLength', '1');
    if (d) el.setAttribute('d', d);
    parent.appendChild(el);
    return el;
  }
  // Le texte et son soulignement (tracé au survol, au clavier et à la copie), puis le signe : deux feuilles, qui
  // deviennent une coche quand l'adresse est copiée.
  var texte = doc.createElement('span'), plume = svg('copie-plume'), signe = svg('copie-signe', '0 0 32 32');
  var repasse = trait(plume, 'copie-repasse');
  var annonce = doc.createElement('span');
  texte.className = 'copie-texte';
  texte.textContent = adresse;
  texte.appendChild(plume);
  COPIER.forEach(function (d) { trait(signe, 'copie-feuille', d); });
  trait(signe, 'copie-coche', COCHE);
  annonce.className = 'copie-annonce';
  annonce.setAttribute('role', 'status');
  annonce.setAttribute('aria-live', 'polite');
  copie.textContent = '';
  copie.appendChild(texte);
  copie.appendChild(signe);
  copie.classList.add('claire');
  copie.setAttribute('role', 'button');
  copie.setAttribute('tabindex', '0');
  copie.setAttribute('aria-label', 'Copier l’adresse ' + adresse);
  copie.parentNode.appendChild(annonce);

  function tracer() {
    var l = texte.offsetWidth, h = texte.offsetHeight, c = parseFloat(getComputedStyle(copie).fontSize) || 16;
    var y = h - c * 0.1;
    repasse.setAttribute('d', 'M' + (-c * 0.02).toFixed(1) + ' ' + y.toFixed(1) + 'L' + (l + c * 0.03).toFixed(1) + ' ' + y.toFixed(1));
    repasse.style.strokeWidth = Math.max(1.6, c * 0.042).toFixed(1);
  }
  tracer();
  copie.addEventListener('pointerenter', tracer);
  copie.addEventListener('focus', tracer);
  window.addEventListener('resize', tracer);
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(tracer);

  var minuterie = [0, 0];
  function retour(mots) {
    clearTimeout(minuterie[0]); clearTimeout(minuterie[1]);
    tracer();
    copie.classList.remove('copiee', 'seche');
    void copie.offsetWidth;                       // l'encre repart de zéro si l'on copie deux fois de suite
    copie.classList.add('copiee');
    annonce.textContent = '';
    annonce.textContent = mots;
    minuterie[0] = setTimeout(function () { copie.classList.add('seche'); }, 2600);
    minuterie[1] = setTimeout(function () { copie.classList.remove('copiee', 'seche'); annonce.textContent = ''; }, 3200);
  }
  // Repli sans presse-papiers : l'adresse est sélectionnée, prête à être copiée à la main.
  function selectionner() {
    var plage = doc.createRange(), choix = window.getSelection();
    plage.selectNodeContents(texte);
    choix.removeAllRanges();
    choix.addRange(plage);
    var fait = false;
    try { fait = doc.execCommand('copy'); } catch (e) {}
    if (fait) { choix.removeAllRanges(); retour('Adresse copiée'); }
    else annonce.textContent = 'Adresse sélectionnée';
  }
  function copier() {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(adresse).then(function () { retour('Adresse copiée'); }, selectionner);
    } else selectionner();
  }
  copie.addEventListener('click', function () {
    // Le visiteur qui sélectionne le texte à la main ne déclenche pas la copie.
    var choix = window.getSelection();
    if (choix && !choix.isCollapsed && copie.contains(choix.anchorNode)) return;
    copier();
  });
  copie.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); if (!e.repeat) copier(); }
  });
})();
