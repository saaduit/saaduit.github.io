/* Le bureau au lavis du bas de page (css/bureau.css). Ce script fait quatre choses :
   - des objets du dessin répondent : le ballon (jongles), les lunettes (la page floue sauf à travers les verres), la
     fenêtre (coup de vent ou étoile filante), le casque (un verset, comme à la radio), le paperboard (on y dessine), le café (vapeur) ;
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

    /* ---------- Les objets qui répondent ---------- */
    var reduit = racine.matchMedia && racine.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var NS = 'http://www.w3.org/2000/svg', L = 1616, H = 1104;   // repère de la feuille
    var encre = cadre.querySelector('.bureau-encre');
    function objet(nom) { return encre ? encre.querySelector('[data-objet="' + nom + '"]') : null; }
    function trait(parent, classe, d) {
      var el = doc.createElementNS(NS, 'path');
      el.setAttribute('class', classe);
      if (d) el.setAttribute('d', d);
      parent.appendChild(el);
      return el;
    }
    function enFeuille(e) {
      var r = cadre.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width * L, (e.clientY - r.top) / r.height * H];
    }
    function enEcran(x, y) {
      var r = cadre.getBoundingClientRect();
      return [r.left + x / L * r.width, r.top + y / H * r.height];
    }
    function hasard(a, b) { return a + Math.random() * (b - a); }
    function n1(v) { return v.toFixed(1); }
    var son = null;
    function audio() {
      var C = racine.AudioContext || racine.webkitAudioContext;
      if (!son && C) { try { son = new C(); } catch (e) { son = null; } }
      if (son && son.state === 'suspended') son.resume();
      return son;
    }

    // Le café : ses traits de vapeur sont dans la feuille de style ; le script ne fait que les lancer.
    (function (cafe) {
      if (!cafe) return;
      var prise = cafe.querySelector('.prise');
      function fumer() {
        if (cafe.classList.contains('joue')) return;
        cafe.classList.add('joue');
        racine.setTimeout(function () { cafe.classList.remove('joue'); }, +cafe.getAttribute('data-duree') || 3000);
      }
      prise.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') fumer(); });
      prise.addEventListener('click', fumer);
    })(objet('cafe'));

    // Le ballon : gravité, rebonds amortis, retour à sa place en roulant. Un coup le lance ; un coup en l'air compte une
    // touche de plus, marquée d'un bâton sur le mur (par cinq, le cinquième barre les quatre autres).
    var ballon = (function () {
      var sprites = cadre.querySelectorAll('.bureau-ballon'), cible = sprites[sprites.length - 1];
      if (!cible || reduit) return null;
      var G = 2400, RAYON = 47, GAUCHE = -1270, DROITE = 100;
      var b = { x: 0, y: 0, vx: 0, vy: 0, a: 0, t: 0, actif: false }, touches = 0, enJeu = false, minuterie = 0;
      var compte = objet('ballon') && objet('ballon').querySelector('.compte');
      function poser() {
        var e = cadre.clientWidth / L;
        cadre.style.setProperty('--bx', (b.x * e).toFixed(2) + 'px');
        cadre.style.setProperty('--by', (b.y * e).toFixed(2) + 'px');
        cadre.style.setProperty('--br', (b.a * 57.2958).toFixed(1) + 'deg');
      }
      function pas(t) {
        var dt = Math.min(0.032, Math.max(0, (t - b.t) / 1000));
        b.t = t;
        b.vy += G * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.vx / RAYON * dt;
        if (b.x < GAUCHE) { b.x = GAUCHE; b.vx = Math.abs(b.vx) * 0.6; }
        if (b.x > DROITE) { b.x = DROITE; b.vx = -Math.abs(b.vx) * 0.6; }
        var pose = false;
        if (b.y >= 0) {
          b.y = 0;
          if (b.vy < 110) { b.vy = 0; pose = true; } else { b.vy = -b.vy * 0.52; b.vx *= 0.84; }
        }
        if (pose) {
          if (enJeu) { enJeu = false; atterrir(); }
          b.vx += (-b.x * 7 - b.vx * 4.2) * dt;      // le sol le ramène à sa place
          if (Math.abs(b.x) < 0.6 && Math.abs(b.vx) < 5) { b.x = 0; b.vx = 0; b.actif = false; }
        }
        poser();
        if (b.actif) racine.requestAnimationFrame(pas);
      }
      function lancer() {
        if (b.actif) return;
        b.actif = true; b.t = performance.now();
        racine.requestAnimationFrame(pas);
      }
      function vider() {
        racine.clearTimeout(minuterie);
        if (compte) { compte.textContent = ''; compte.classList.remove('part'); }
      }
      function atterrir() {
        racine.clearTimeout(minuterie);
        minuterie = racine.setTimeout(function () {
          if (!compte) return;
          compte.classList.add('part');
          minuterie = racine.setTimeout(vider, 900);
        }, 5200);
      }
      function marquer(n) {
        if (!compte || n > 30) return;
        var i = n - 1, groupe = Math.floor(i / 5), rang = i % 5;
        var x0 = 1452 + (groupe % 2) * 58, y0 = 668 + Math.floor(groupe / 2) * 46, d;
        if (rang < 4) {
          var x = x0 + rang * 10 + hasard(-1.2, 1.2);
          d = 'M' + n1(x) + ' ' + n1(y0 + hasard(-2, 2)) + 'L' + n1(x - 2 + hasard(-1.5, 1.5)) + ' ' + n1(y0 + 30 + hasard(-2, 2));
        } else d = 'M' + n1(x0 - 7) + ' ' + n1(y0 + 23 + hasard(-2, 2)) + 'L' + n1(x0 + 38) + ' ' + n1(y0 + 7 + hasard(-2, 2));
        var m = trait(compte, 'encre marque', d);
        m.setAttribute('pathLength', '1');
        void m.getBoundingClientRect();
        m.classList.add('la');
      }
      function bruit() {
        var c = audio();
        if (!c) return;
        var o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
        o.type = 'sine';
        o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.09);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        o.connect(g); g.connect(c.destination);
        o.start(t); o.stop(t + 0.16);
      }
      cible.addEventListener('pointerdown', function (e) {
        if (!cadre.classList.contains('pris')) return;
        e.preventDefault();
        var r = cible.getBoundingClientRect(), cote = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        if (enJeu && b.y < -6) touches++; else { touches = 1; vider(); }
        enJeu = true;
        b.vy = -hasard(940, 1150) * Math.max(0.3, 1 + b.y / 640);   // plus il est haut, moins le coup le porte : il reste dans la pièce
        b.vx = b.vx * 0.4 - cote * 460 + hasard(-50, 50);
        marquer(touches);
        bruit();
        lancer();
      });
      return {
        // À la fin de l'apparition du dessin : le ballon tombe à sa place et rebondit.
        tomber: function () { b.x = 0; b.y = -640; b.vx = 0; b.vy = 0; poser(); lancer(); },
        etat: function () { return { x: b.x, y: b.y, touches: touches, actif: b.actif }; }
      };
    })();

    // Le paperboard : le pointeur y laisse de l'encre, dans les limites de la feuille. Double-clic : la feuille est tournée.
    (function (board) {
      if (!board) return;
      var prise = board.querySelector('.prise'), main = board.querySelector('.main'), courant = null, points = 0;
      prise.addEventListener('pointerdown', function (e) {
        if (main.childNodes.length > 80) return;
        var p = enFeuille(e);
        courant = trait(main, '', 'M' + n1(p[0]) + ' ' + n1(p[1]) + 'l0.1 0.1');
        points = 1;
        try { prise.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      prise.addEventListener('pointermove', function (e) {
        if (!courant || points > 600) return;
        var p = enFeuille(e);
        courant.setAttribute('d', courant.getAttribute('d') + 'L' + n1(p[0]) + ' ' + n1(p[1]));
        points++;
      });
      function lever() { courant = null; }
      prise.addEventListener('pointerup', lever);
      prise.addEventListener('pointercancel', lever);
      prise.addEventListener('dblclick', function () {
        main.classList.add('tourne');
        racine.setTimeout(function () { main.textContent = ''; main.classList.remove('tourne'); }, 480);
      });
    })(objet('paperboard'));

    // La fenêtre. De jour : un coup de vent. Les ombres de feuillage de toute la page (calque .ombres) se balancent plus
    // fort puis se calment, et quelques feuilles traversent la pièce et sortent du dessin. De nuit : une étoile filante.
    (function (fenetre) {
      if (!fenetre) return;
      var prise = fenetre.querySelector('.prise'), vol = fenetre.querySelector('.vol'), occupe = false;
      function vent() {
        var calque = doc.querySelector('.ombres'), plans = calque ? calque.querySelectorAll('canvas') : [];
        var base = calque ? parseFloat(getComputedStyle(calque).getPropertyValue('--pente')) || 0 : 0;
        var debut = performance.now(), DUREE = 5200, PRISE = [0.7, 1, 1.5];
        (function souffler(t) {
          var u = (t - debut) / 1000, fin = u * 1000 >= DUREE;
          var force = 3.4 * Math.min(1, u / 0.35) * Math.exp(-u / 1.5) * Math.sin(u * 5.2);
          for (var i = 0; i < plans.length; i++) {
            if (fin) plans[i].style.removeProperty('--pente');
            else plans[i].style.setProperty('--pente', (base + force * (PRISE[i] || 1)).toFixed(3) + 'deg');
          }
          if (!fin) racine.requestAnimationFrame(souffler); else occupe = false;
        })(debut);
        for (var k = 0; k < 11; k++) feuille(k);
        souffle();
      }
      function feuille(k) {
        var el = trait(vol, 'feuille', 'M-15 0C-9 -10 5 -11 15 -1C6 9 -8 10 -15 0ZM-15 0L-21 2');
        if (!el.animate) { el.parentNode.removeChild(el); return; }
        var x0 = hasard(720, 880), y0 = hasard(190, 400), dx = -hasard(520, 1250), dy = hasard(140, 430), tours = hasard(-2.2, 2.2) * 360;
        var taille = hasard(1.7, 3.1), ton = hasard(0.24, 0.46), etapes = [];
        for (var j = 0; j <= 6; j++) {
          var u = j / 6, flotte = Math.sin(u * Math.PI * hasard(1.6, 2.4)) * 34;
          etapes.push({
            transform: 'translate(' + n1(x0 + dx * u) + 'px,' + n1(y0 + dy * u * u * 0.6 + dy * u * 0.4 + flotte) + 'px) rotate(' + n1(tours * u) + 'deg) scale(' + taille.toFixed(2) + ')',
            opacity: j === 0 || j === 6 ? 0 : ton
          });
        }
        el.animate(etapes, { duration: hasard(2600, 4300), delay: k * 130 + hasard(0, 160), easing: 'cubic-bezier(.2, .5, .5, 1)', fill: 'backwards' })
          .onfinish = function () { if (el.parentNode) el.parentNode.removeChild(el); };
      }
      function souffle() {
        var c = audio();
        if (!c) return;
        var duree = 2.4, tampon = c.createBuffer(1, Math.floor(c.sampleRate * duree), c.sampleRate), d = tampon.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        var source = c.createBufferSource(), filtre = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
        source.buffer = tampon;
        filtre.type = 'bandpass'; filtre.Q.value = 0.7;
        filtre.frequency.setValueAtTime(380, t); filtre.frequency.exponentialRampToValueAtTime(950, t + 0.7); filtre.frequency.exponentialRampToValueAtTime(420, t + duree);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
        source.connect(filtre); filtre.connect(g); g.connect(c.destination);
        source.start(t);
      }
      function etoile() {
        var x0 = hasard(720, 770), y0 = hasard(138, 180), x1 = x0 + hasard(150, 200), y1 = y0 + hasard(85, 125);
        var queue = trait(vol, 'filante', 'M' + n1(x0) + ' ' + n1(y0) + 'L' + n1(x1) + ' ' + n1(y1));
        var tete = doc.createElementNS(NS, 'circle');
        tete.setAttribute('class', 'filante-tete'); tete.setAttribute('r', '3.4');
        vol.appendChild(tete);
        queue.setAttribute('pathLength', '1');
        if (!queue.animate) { vol.textContent = ''; occupe = false; return; }
        var reglage = { duration: 900, easing: 'cubic-bezier(.3, 0, .6, 1)' };
        queue.animate([{ strokeDashoffset: 0.4, opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0.9, offset: 0.7 }, { strokeDashoffset: -1, opacity: 0 }], reglage);
        tete.animate([
          { transform: 'translate(' + n1(x0) + 'px,' + n1(y0) + 'px)', opacity: 0 },
          { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 },
          { transform: 'translate(' + n1(x1) + 'px,' + n1(y1) + 'px)', opacity: 0 }
        ], reglage).onfinish = function () { vol.textContent = ''; occupe = false; };
      }
      prise.addEventListener('click', function () {
        if (occupe) return;
        occupe = true;
        if (nuit()) etoile(); else vent();
      });
    })(objet('fenetre'));

    // Le casque : il fait entendre la fin du verset 20:114, « wa qul rabbi zidni 'ilma » (audio/zidni-ilma.mp3, préparé par
    // outils/verset.sh), comme sur un vieux poste de radio : on cherche la station dans le souffle, la voix vient, bande
    // étroite et légèrement saturée, puis le poste se tait. Le son joué se lit sur le bord du bureau, qui vibre comme un
    // oscilloscope. La récitation elle-même n'est ni coupée ni déformée dans son débit. Un second clic l'arrête.
    (function (casque) {
      if (!casque) return;
      var prise = casque.querySelector('.prise'), onde = casque.querySelector('.onde-son');
      var X0 = 575, X1 = 1235, Y = 682, POINTS = 110, jeu = null, voix = null, attente = false;
      function charger(c, suite) {
        if (voix) return suite(voix);
        if (attente || !racine.fetch) return;
        attente = true;
        var adresse = (doc.querySelector('script[src*="js/bureau.js"]') || {}).src || '';
        fetch(adresse.replace(/js\/bureau\.js.*$/, '') + 'audio/zidni-ilma.mp3')
          .then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); })
          .then(function (octets) { return new Promise(function (oui, non) { c.decodeAudioData(octets, oui, non); }); })
          .then(function (tampon) { voix = tampon; attente = false; suite(voix); }, function () { attente = false; });
      }
      function souffle(c, duree) {
        var tampon = c.createBuffer(1, Math.floor(c.sampleRate * duree), c.sampleRate), d = tampon.getChannelData(0), craque = 0;
        for (var i = 0; i < d.length; i++) {
          if (Math.random() < 0.0009) craque = hasard(-0.9, 0.9);      // de rares craquements
          d[i] = (Math.random() * 2 - 1) * 0.5 + craque;
          craque *= 0.86;
        }
        var source = c.createBufferSource();
        source.buffer = tampon;
        return source;
      }
      function saturer(c) {
        var forme = c.createWaveShaper(), n = 512, courbe = new Float32Array(n);
        for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; courbe[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
        forme.curve = courbe;
        return forme;
      }
      function jouer() {
        var c = audio();
        if (!c) return;
        charger(c, function (tampon) {
          if (jeu) return;
          var t = c.currentTime + 0.05, CHERCHE = 0.85, duree = CHERCHE + tampon.duration + 0.7;
          var sortie = c.createGain(), analyse = c.createAnalyser();
          sortie.gain.value = 0.55;
          analyse.fftSize = 1024;
          sortie.connect(analyse); analyse.connect(c.destination);
          // La voix : bande d'un petit haut-parleur, un peu de présence, une saturation douce.
          var source = c.createBufferSource(), bas = c.createBiquadFilter(), haut = c.createBiquadFilter(), nez = c.createBiquadFilter(), gv = c.createGain();
          source.buffer = tampon;
          bas.type = 'highpass'; bas.frequency.value = 340; bas.Q.value = 0.7;
          haut.type = 'lowpass'; haut.frequency.value = 3100; haut.Q.value = 0.8;
          nez.type = 'peaking'; nez.frequency.value = 1500; nez.Q.value = 0.9; nez.gain.value = 5;
          gv.gain.setValueAtTime(0.0001, t); gv.gain.setValueAtTime(0.0001, t + CHERCHE - 0.1); gv.gain.exponentialRampToValueAtTime(0.85, t + CHERCHE + 0.12);
          source.connect(bas); bas.connect(haut); haut.connect(nez); nez.connect(saturer(c)).connect(gv); gv.connect(sortie);
          source.start(t + CHERCHE);
          // Le souffle du poste : fort pendant qu'on cherche la station (le filtre balaie la bande), bas sous la voix.
          var bruit = souffle(c, duree), bande = c.createBiquadFilter(), gb = c.createGain();
          bande.type = 'bandpass'; bande.Q.value = 1.1;
          bande.frequency.setValueAtTime(700, t); bande.frequency.exponentialRampToValueAtTime(3600, t + CHERCHE * 0.55); bande.frequency.exponentialRampToValueAtTime(1700, t + CHERCHE);
          gb.gain.setValueAtTime(0.0001, t); gb.gain.exponentialRampToValueAtTime(0.16, t + 0.12); gb.gain.setValueAtTime(0.16, t + CHERCHE - 0.1);
          gb.gain.exponentialRampToValueAtTime(0.022, t + CHERCHE + 0.25); gb.gain.setValueAtTime(0.022, t + duree - 0.5); gb.gain.exponentialRampToValueAtTime(0.0001, t + duree);
          bruit.connect(bande); bande.connect(gb); gb.connect(sortie);
          bruit.start(t);
          jeu = { c: c, sortie: sortie, analyse: analyse, sources: [source, bruit], fin: t + duree, tampon: new Float32Array(analyse.fftSize) };
          onde.classList.add('sonne');
          racine.requestAnimationFrame(dessiner);
        });
      }
      function dessiner() {
        if (!jeu) return;
        if (jeu.c.currentTime >= jeu.fin) { arreter(false); return; }
        var s = jeu.tampon, d = '';
        jeu.analyse.getFloatTimeDomainData(s);
        var depart = 0;
        for (var z = 1; z < s.length / 2; z++) if (s[z - 1] < 0 && s[z] >= 0) { depart = z; break; }   // la trace part d'un passage par zéro
        for (var j = 0; j <= POINTS; j++) {
          var u = j / POINTS, v = s[depart + Math.floor(u * (s.length / 2 - 1))] || 0;
          d += (j ? 'L' : 'M') + n1(X0 + (X1 - X0) * u) + ' ' + n1(Y - Math.max(-1, Math.min(1, v * 2.6)) * 30 * Math.sin(Math.PI * u));
        }
        onde.setAttribute('d', d);
        racine.requestAnimationFrame(dessiner);
      }
      function arreter(net) {
        if (!jeu) return;
        var j = jeu;
        jeu = null;
        if (net) { j.sortie.gain.cancelScheduledValues(j.c.currentTime); j.sortie.gain.setTargetAtTime(0, j.c.currentTime, 0.04); }
        onde.classList.remove('sonne');
        racine.setTimeout(function () {
          j.sources.forEach(function (source) { try { source.stop(); } catch (e) {} });
          try { j.analyse.disconnect(); } catch (e) {}
          if (!jeu) onde.setAttribute('d', '');
        }, 700);
      }
      prise.addEventListener('click', function () { if (jeu) arreter(true); else jouer(); });
      casque.ecoute = function () { return { joue: !!jeu, charge: !!voix }; };
    })(objet('casque'));

    // Les lunettes : on les prend sur le bureau. Sans elles la page est floue ; elles suivent le pointeur et l'on voit net
    // à travers les verres. Un clic, Échap ou quelques secondes sans bouger les reposent.
    (function (lunettes) {
      if (!lunettes) return;
      var prise = lunettes.querySelector('.prise'), voile = null, monture = null;
      var actif = false, k = 0, pos = [0, 0], main = [0, 0], tourne = false, depuis = 0, bouge = 0, repose = 0, tactile = false;
      function bureau() { return enEcran(548, 637); }
      function monter() {
        voile = doc.createElement('div');
        voile.className = 'myope';
        voile.setAttribute('aria-hidden', 'true');
        monture = doc.createElementNS(NS, 'svg');
        monture.setAttribute('class', 'monture');
        monture.setAttribute('viewBox', '-140 -65 280 130');
        monture.setAttribute('aria-hidden', 'true');
        [-57, 57].forEach(function (cx) {
          var verre = doc.createElementNS(NS, 'circle');
          verre.setAttribute('cx', cx); verre.setAttribute('cy', 0); verre.setAttribute('r', 50);
          monture.appendChild(verre);
        });
        trait(monture, '', 'M-7 -9Q0 -17 7 -9');
        trait(monture, '', 'M-106 -11L-132 -20');
        trait(monture, '', 'M106 -11L132 -20');
        doc.body.appendChild(voile);
        doc.body.appendChild(monture);
      }
      function image(t) {
        var but = actif ? main : bureau(), taille = Math.min(1, Math.max(0.62, racine.innerWidth / 900));
        k += ((actif ? 1 : 0) - k) * 0.14;
        pos[0] += (but[0] - pos[0]) * 0.26; pos[1] += (but[1] - pos[1]) * 0.26;
        var e = (0.3 + 0.7 * k) * taille, s = voile.style;
        s.setProperty('--flou', (4.6 * k).toFixed(2) + 'px');
        s.setProperty('--vr', (50 * e).toFixed(1) + 'px');
        s.setProperty('--vx1', (pos[0] - 57 * e).toFixed(1) + 'px');
        s.setProperty('--vx2', (pos[0] + 57 * e).toFixed(1) + 'px');
        s.setProperty('--vy', pos[1].toFixed(1) + 'px');
        monture.style.transform = 'translate(' + pos[0].toFixed(1) + 'px,' + pos[1].toFixed(1) + 'px) scale(' + e.toFixed(3) + ')';
        monture.style.opacity = Math.min(1, k * 3).toFixed(2);
        if (actif && (t - depuis > (tactile ? 2600 : 16000) || t - bouge > 7000)) poserLunettes();
        if (!actif && k < 0.015) {
          tourne = false;
          voile.parentNode.removeChild(voile); monture.parentNode.removeChild(monture);
          voile = monture = null;
          return;
        }
        racine.requestAnimationFrame(image);
      }
      function suivre(e) {
        var demi = 125 * Math.min(1, Math.max(0.62, racine.innerWidth / 900));   // la monture reste entière dans l'écran
        main = [Math.min(racine.innerWidth - demi, Math.max(demi, e.clientX)), Math.max(70, e.clientY - (e.pointerType === 'touch' ? 76 : 0))];
        bouge = performance.now();
      }
      function clavier(e) { if (e.key === 'Escape') poserLunettes(); }
      function ailleurs() { if (performance.now() - depuis > 300) poserLunettes(); }
      function poserLunettes() {
        if (!actif) return;
        actif = false;
        repose = performance.now();
        racine.removeEventListener('pointermove', suivre);
        racine.removeEventListener('pointerdown', ailleurs, true);
        racine.removeEventListener('keydown', clavier);
      }
      prise.addEventListener('click', function (e) {
        if (actif || performance.now() - repose < 400) return;   // le clic qui les repose ne les reprend pas
        if (!voile) monter();
        actif = true;
        tactile = e.pointerType === 'touch' || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) || false;
        depuis = bouge = performance.now();
        if (!tourne) { pos = bureau(); k = 0; }
        suivre(e);
        racine.addEventListener('pointermove', suivre);
        racine.addEventListener('pointerdown', ailleurs, true);
        racine.addEventListener('keydown', clavier);
        if (!tourne) { tourne = true; racine.requestAnimationFrame(image); }
      });
    })(reduit ? null : objet('lunettes'));

    /* ---------- L'apparition ---------- */
    function fin() {
      cadre.classList.remove('attend', 'vient');
      cadre.classList.add('pris');
      cadre.style.removeProperty('--prise');
      if (ballon) ballon.tomber();
    }
    // Au téléphone le dessin dépasse l'écran (rail qui glisse) : pendant qu'il vient, la vue glisse de sa gauche vers son
    // milieu, ce qui montre qu'il se parcourt du doigt. Un toucher arrête ce mouvement.
    var rail = cadre.parentNode && cadre.parentNode.classList.contains('bureau-rail') ? cadre.parentNode : null, railLibre = true;
    function course() { return rail ? Math.max(0, rail.scrollWidth - rail.clientWidth) : 0; }
    if (rail) rail.addEventListener('pointerdown', function () { railLibre = false; });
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
        if (railLibre && course() > 1) rail.scrollLeft = course() * 0.52 * (k * k * (3 - 2 * k));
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
      if (course() > 1) rail.scrollLeft = course() * 0.52;
    } else {
      cadre.classList.add('attend');
      var veille = new IntersectionObserver(function (entrees) {
        for (var i = 0; i < entrees.length; i++) {
          if (entrees[i].isIntersecting) { veille.disconnect(); quandImagePrete(venir); return; }
        }
      }, { threshold: 0.28 });
      veille.observe(cadre);
    }
    return { lampe: lampe, ballon: ballon, venir: function () { if (cadre.classList.contains('attend')) quandImagePrete(venir); } };
  }

  racine.Bureau = { monter: monter };
})(window);
