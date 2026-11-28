/* Intro navideña — Clínica San José de Cúcuta
   Se muestra al abrir la app solo durante la temporada navideña.
   Para cambiar las fechas edite DESDE y HASTA (mes, día).
   Pruebas: agregue ?navidad=1 a la dirección para verla en cualquier fecha, o ?navidad=0 para ocultarla. */
(function () {
  'use strict';
  var DESDE = [11, 25];  // 25 de noviembre
  var HASTA = [1, 1];    // 1 de enero
  var DURACION = 5300;   // milisegundos

  var q = location.search;
  var forzar = /[?&]navidad=1/.test(q);
  if (/[?&]navidad=0/.test(q)) return;
  var hoy = new Date(), md = (hoy.getMonth() + 1) * 100 + hoy.getDate();
  var d = DESDE[0] * 100 + DESDE[1], h = HASTA[0] * 100 + HASTA[1];
  var enTemporada = d <= h ? (md >= d && md <= h) : (md >= d || md <= h);
  if (!enTemporada && !forzar) return;
  // Decoraciones navideñas en toda la app (ver "Decoración navideña" en styles.css)
  document.documentElement.classList.add('es-navidad');
  if (/[?&]intro=0/.test(q)) return; // decoraciones sí, intro no

  // La intro sale cada vez que se abre o se recarga la app, y también al volver a la app
  // después de haberla dejado en segundo plano (por lo menos 30 segundos).
  // Si la app se abrió tocando una notificación, va directo a la solicitud sin intro.
  if (forzar || location.hash.indexOf('#/solicitud/') !== 0) mostrarIntro();
  var oculta = 0, eligiendoArchivo = false;
  // Al elegir una foto o abrir la cámara la app queda en segundo plano: al volver no se muestra la intro
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var etiqueta = t.closest('label');
    if (t.closest('input[type=file], .avatar-editable, .campo-foto') || (etiqueta && etiqueta.querySelector('input[type=file]'))) eligiendoArchivo = true;
  }, true);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && eligiendoArchivo) { eligiendoArchivo = false; oculta = 0; return; }
    if (document.visibilityState === 'hidden') { oculta = Date.now(); return; }
    if (!oculta || Date.now() - oculta < 30000) return;
    oculta = 0;
    setTimeout(function () {
      if (location.hash.indexOf('#/solicitud/') === 0) return;               // vino de una notificación
      if (document.querySelector('#modal:not([hidden]) .modal-caja')) return; // tenía una ventana abierta
      mostrarIntro();
    }, 350);
  });

  function mostrarIntro() {
  if (document.getElementById('nv')) return;

  var css = [
    '#nv{position:fixed;inset:0;z-index:99999;overflow:hidden;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;',
    'background:radial-gradient(120% 80% at 50% 62%,#1b6fc0 0%,#0d4f97 32%,#0a3a74 60%,#05214a 100%);transition:opacity .6s ease}',
    '#nv.nv-fuera{opacity:0}',
    '#nv .nv-foto-fondo{position:absolute;inset:0;background:url(fondo-clinica.jpg) center/cover;opacity:.10;mix-blend-mode:screen}',
    '#nv canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}',
    '#nv .nv-estrellas i{position:absolute;width:3px;height:3px;border-radius:50%;background:#fff;opacity:.2;animation:nvTitila 1.8s ease-in-out infinite}',
    '@keyframes nvTitila{50%{opacity:1;transform:scale(1.6)}}',
    /* guirnalda */
    '#nv .nv-guirnalda{position:absolute;left:-2%;right:-2%;top:0;height:86px;transform:translateY(-100%);transition:transform .7s cubic-bezier(.2,1.4,.4,1)}',
    '#nv.nv-run .nv-guirnalda,#nv.nv-espera .nv-guirnalda{transform:none}',
    '#nv .nv-guirnalda svg{width:100%;height:100%;overflow:visible}',
    '#nv .nv-foco{animation:nvFoco 1.1s ease-in-out infinite alternate}',
    '@keyframes nvFoco{from{opacity:.35}to{opacity:1}}',
    /* escena */
    '#nv .nv-escena{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end}',
    '#nv .nv-textos{position:absolute;left:0;right:0;top:max(92px,11vh);text-align:center;padding:0 18px;z-index:3}',
    '#nv .nv-titulo{margin:0;font-weight:900;font-size:clamp(40px,11vw,92px);line-height:1;letter-spacing:-.5px;',
    'background:linear-gradient(100deg,#fff 0%,#fff 38%,#ffe6a3 46%,#ffc94d 50%,#ffe6a3 54%,#fff 62%,#fff 100%);background-size:250% 100%;',
    '-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 18px rgba(0,0,0,.35));',
    'opacity:0;transform:scale(.6)}',
    '#nv.nv-run .nv-titulo{animation:nvPop .8s .9s cubic-bezier(.2,1.5,.4,1) forwards,nvBrillo 2.2s 1.5s ease-in-out infinite}',
    '@keyframes nvPop{to{opacity:1;transform:none}}',
    '@keyframes nvBrillo{from{background-position:100% 0}to{background-position:-60% 0}}',
    '#nv .nv-sub{margin:10px 0 0;font-size:clamp(16px,4.4vw,26px);font-weight:600;opacity:0;transform:translateY(12px)}',
    '#nv .nv-clinica{margin:14px auto 0;display:inline-flex;align-items:center;gap:8px;padding:6px 14px 6px 6px;border-radius:999px;',
    'background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);font-size:clamp(12px,3.3vw,15px);font-weight:600;opacity:0;transform:translateY(12px);backdrop-filter:blur(4px)}',
    '#nv .nv-clinica img{width:26px;height:26px;border-radius:50%;background:#fff}',
    '#nv.nv-run .nv-sub{animation:nvSube .6s 1.6s ease-out forwards}',
    '#nv.nv-run .nv-clinica{animation:nvSube .6s 2.1s ease-out forwards}',
    '@keyframes nvSube{to{opacity:1;transform:none}}',
    /* foto */
    '#nv .nv-persona{position:relative;height:min(58vh,calc(88vw * 1.46));max-height:600px;z-index:2;opacity:0;transform:translateY(40px) scale(.92)}',
    '#nv.nv-run .nv-persona{animation:nvEntra 1s .25s cubic-bezier(.2,1.1,.3,1) forwards}',
    '@keyframes nvEntra{to{opacity:1;transform:none}}',
    '#nv .nv-persona .nv-arbol{height:100%;width:auto;display:block;position:relative;z-index:2;overflow:visible;filter:drop-shadow(0 0 24px rgba(255,255,255,.25))}',
    '#nv .nv-luz{animation:nvLuz 1s ease-in-out infinite alternate}',
    '@keyframes nvLuz{from{opacity:.25}to{opacity:1}}',
    '#nv .nv-estrella{transform-origin:150px 60px;animation:nvEstrella 1.6s ease-in-out infinite alternate}',
    '@keyframes nvEstrella{from{transform:scale(.92)}to{transform:scale(1.1)}}',
    '#nv .nv-halo{position:absolute;left:50%;top:42%;width:150%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;z-index:1;',
    'background:radial-gradient(circle,rgba(255,236,180,.55) 0%,rgba(120,190,255,.28) 35%,rgba(255,255,255,0) 68%)}',
    '#nv .nv-rayos{position:absolute;left:50%;top:42%;width:190%;aspect-ratio:1;transform:translate(-50%,-50%);z-index:0;opacity:.35;',
    'background:repeating-conic-gradient(rgba(255,255,255,.22) 0 6deg,rgba(255,255,255,0) 6deg 18deg);',
    '-webkit-mask:radial-gradient(circle,#000 0%,transparent 62%);mask:radial-gradient(circle,#000 0%,transparent 62%);animation:nvGira 14s linear infinite}',
    '@keyframes nvGira{to{transform:translate(-50%,-50%) rotate(360deg)}}',
    /* destellos */
    '#nv .nv-chispa{position:absolute;z-index:4;width:18px;height:18px;margin:-9px 0 0 -9px;pointer-events:none;opacity:0}',
    '#nv .nv-chispa:before,#nv .nv-chispa:after{content:"";position:absolute;left:50%;top:0;width:3px;height:100%;margin-left:-1.5px;border-radius:2px;background:linear-gradient(#fff0,#fff,#fff0)}',
    '#nv .nv-chispa:after{transform:rotate(90deg)}',
    '#nv .nv-chispa.nv-on{animation:nvChispa 1.1s ease-out forwards}',
    '@keyframes nvChispa{0%{opacity:0;transform:scale(.2) rotate(0)}30%{opacity:1;transform:scale(1.25) rotate(45deg)}100%{opacity:0;transform:scale(.4) rotate(120deg)}}',
    /* botones */
    '#nv .nv-saltar{position:absolute;right:max(14px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:6;',
    'border:1px solid rgba(255,255,255,.4);background:rgba(0,0,0,.18);color:#fff;font:600 14px/1 inherit;padding:10px 16px;border-radius:999px;cursor:pointer;backdrop-filter:blur(4px)}',
    '#nv .nv-puerta{position:absolute;inset:0;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px}',
    '#nv.nv-espera .nv-puerta{display:flex}',
    '#nv.nv-espera .nv-escena{display:none}',
    '#nv .nv-puerta img{width:84px;height:84px;border-radius:50%;background:#fff;box-shadow:0 0 0 6px rgba(255,255,255,.15),0 10px 30px rgba(0,0,0,.3)}',
    '#nv .nv-puerta p{margin:0;font-size:18px;font-weight:600;opacity:.92}',
    '#nv .nv-entrar{border:0;border-radius:999px;padding:16px 30px;font:800 18px/1 inherit;color:#0a3a74;cursor:pointer;',
    'background:linear-gradient(180deg,#fff,#ffe9ad);box-shadow:0 10px 30px rgba(0,0,0,.3);animation:nvLate 1.4s ease-in-out infinite}',
    '@keyframes nvLate{50%{transform:scale(1.06)}}',
    /* pantallas anchas: foto a la izquierda, textos a la derecha */
    '@media (min-aspect-ratio:5/4){',
    '#nv .nv-escena{flex-direction:row;justify-content:center;align-items:flex-end;gap:4vw}',
    '#nv .nv-textos{position:relative;top:auto;order:2;align-self:center;text-align:left;max-width:46vw;padding:0}',
    '#nv .nv-persona{order:1;height:78vh;max-height:none;margin-bottom:3vh}',
    '#nv .nv-titulo{font-size:clamp(48px,7vw,110px)}}',
    '@media (prefers-reduced-motion:reduce){#nv .nv-rayos{animation:none}}'
  ].join('\n');

  var est = document.createElement('style');
  est.textContent = css;
  document.head.appendChild(est);

  // Guirnalda de luces
  function guirnalda() {
    var colores = ['#ff4d5a', '#ffd34d', '#4dd68a', '#7fc8ff', '#ff9a3c'];
    var n = 15, s = '<svg viewBox="0 0 1000 86" preserveAspectRatio="none"><defs><filter id="nvG" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="4"/></filter></defs>';
    s += '<path d="M0 8 Q 83 62 166 14 T 333 14 T 500 14 T 666 14 T 833 14 T 1000 14" fill="none" stroke="#0f2c4d" stroke-width="3"/>';
    for (var i = 0; i < n; i++) {
      var x = 20 + i * (960 / (n - 1));
      var fase = ((x % 166.6) / 166.6);
      var y = 14 + Math.sin(fase * Math.PI) * 30;
      var c = colores[i % colores.length];
      var dl = (i % 3) * 0.37 + (i % 2) * 0.2;
      s += '<g class="nv-foco" style="animation-delay:' + dl + 's">' +
        '<circle cx="' + x + '" cy="' + (y + 14) + '" r="13" fill="' + c + '" filter="url(#nvG)"/>' +
        '<rect x="' + (x - 4) + '" y="' + (y - 1) + '" width="8" height="7" rx="1.5" fill="#33495f"/>' +
        '<ellipse cx="' + x + '" cy="' + (y + 14) + '" rx="6" ry="9" fill="' + c + '"/>' +
        '<ellipse cx="' + (x - 2) + '" cy="' + (y + 10) + '" rx="1.8" ry="3" fill="#fff" opacity=".7"/></g>';
    }
    return s + '</svg>';
  }

  // Árbol de Navidad dibujado (sin imágenes que descargar)
  var ARBOL = "<svg class='nv-arbol' viewBox='0 0 300 440' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><defs><linearGradient id='nvVerde' x1='0' x2='1'><stop offset='0' stop-color='#0f6b3a'/><stop offset='.55' stop-color='#1d9a52'/><stop offset='1' stop-color='#0c5a31'/></linearGradient><linearGradient id='nvOro' x1='0' x2='1'><stop offset='0' stop-color='#b8860b'/><stop offset='.5' stop-color='#ffe27a'/><stop offset='1' stop-color='#c99a1e'/></linearGradient><radialGradient id='nvBrilloE'><stop offset='0' stop-color='#fff6c8'/><stop offset='.4' stop-color='#ffd84d' stop-opacity='.7'/><stop offset='1' stop-color='#ffd84d' stop-opacity='0'/></radialGradient><filter id='nvSombra' x='-20%' y='-20%' width='140%' height='140%'><feDropShadow dx='0' dy='6' stdDeviation='6' flood-color='#021a3a' flood-opacity='.45'/></filter></defs><rect x='134' y='352' width='32' height='40' rx='4' fill='#6b3f22'/><rect x='134' y='352' width='10' height='40' fill='#8a5530'/><path d='M150 250 L278 372 Q256.7 386 235.3 372 Q214.0 386 192.7 372 Q171.3 386 150.0 372 Q128.7 386 107.3 372 Q86.0 386 64.7 372 Q43.3 386 22.0 372 Z' fill='url(#nvVerde)' filter='url(#nvSombra)'/><path d='M150 250 L278 372 L194.8 376 Z' fill='#063f22' opacity='.25'/><path d='M150 182 L258 296 Q240.0 310 222.0 296 Q204.0 310 186.0 296 Q168.0 310 150.0 296 Q132.0 310 114.0 296 Q96.0 310 78.0 296 Q60.0 310 42.0 296 Z' fill='url(#nvVerde)' filter='url(#nvSombra)'/><path d='M150 182 L258 296 L187.8 300 Z' fill='#063f22' opacity='.25'/><path d='M150 120 L236 226 Q221.7 240 207.3 226 Q193.0 240 178.7 226 Q164.3 240 150.0 226 Q135.7 240 121.3 226 Q107.0 240 92.7 226 Q78.3 240 64.0 226 Z' fill='url(#nvVerde)' filter='url(#nvSombra)'/><path d='M150 120 L236 226 L180.1 230 Z' fill='#063f22' opacity='.25'/><path d='M150 64 L212 160 Q201.7 174 191.3 160 Q181.0 174 170.7 160 Q160.3 174 150.0 160 Q139.7 174 129.3 160 Q119.0 174 108.7 160 Q98.3 174 88.0 160 Z' fill='url(#nvVerde)' filter='url(#nvSombra)'/><path d='M150 64 L212 160 L171.7 164 Z' fill='#063f22' opacity='.25'/><path d='M80 205 Q150 250 220 199' fill='none' stroke='url(#nvOro)' stroke-width='5' stroke-linecap='round'/><path d='M54 270 Q150 318 246 264' fill='none' stroke='url(#nvOro)' stroke-width='5' stroke-linecap='round'/><path d='M32 338 Q150 386 268 332' fill='none' stroke='url(#nvOro)' stroke-width='5' stroke-linecap='round'/><g class='nv-esfera'><circle cx='118' cy='140' r='11' fill='#e3263a' stroke='#7a1020' stroke-opacity='.25'/><circle cx='114.2' cy='136.2' r='3.3' fill='#fff' opacity='.75'/><rect x='115.5' y='126' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='178' cy='150' r='9' fill='#ffcf3f' stroke='#7a1020' stroke-opacity='.25'/><circle cx='174.8' cy='146.8' r='2.7' fill='#fff' opacity='.75'/><rect x='175.5' y='138' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='102' cy='200' r='9' fill='#3a8dff' stroke='#7a1020' stroke-opacity='.25'/><circle cx='98.8' cy='196.8' r='2.7' fill='#fff' opacity='.75'/><rect x='99.5' y='188' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='196' cy='212' r='11' fill='#ffffff' stroke='#7a1020' stroke-opacity='.25'/><circle cx='192.2' cy='208.2' r='3.3' fill='#fff' opacity='.75'/><rect x='193.5' y='198' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='150' cy='190' r='9' fill='#ff7ab6' stroke='#7a1020' stroke-opacity='.25'/><circle cx='146.8' cy='186.8' r='2.7' fill='#fff' opacity='.75'/><rect x='147.5' y='178' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='82' cy='262' r='9' fill='#e3263a' stroke='#7a1020' stroke-opacity='.25'/><circle cx='78.8' cy='258.9' r='2.7' fill='#fff' opacity='.75'/><rect x='79.5' y='250' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='132' cy='256' r='11' fill='#ffcf3f' stroke='#7a1020' stroke-opacity='.25'/><circle cx='128.2' cy='252.2' r='3.3' fill='#fff' opacity='.75'/><rect x='129.5' y='242' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='186' cy='270' r='9' fill='#e3263a' stroke='#7a1020' stroke-opacity='.25'/><circle cx='182.8' cy='266.9' r='2.7' fill='#fff' opacity='.75'/><rect x='183.5' y='258' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='222' cy='248' r='9' fill='#ffcf3f' stroke='#7a1020' stroke-opacity='.25'/><circle cx='218.8' cy='244.8' r='2.7' fill='#fff' opacity='.75'/><rect x='219.5' y='236' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='68' cy='330' r='11' fill='#3a8dff' stroke='#7a1020' stroke-opacity='.25'/><circle cx='64.2' cy='326.1' r='3.3' fill='#fff' opacity='.75'/><rect x='65.5' y='316' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='112' cy='320' r='9' fill='#ffffff' stroke='#7a1020' stroke-opacity='.25'/><circle cx='108.8' cy='316.9' r='2.7' fill='#fff' opacity='.75'/><rect x='109.5' y='308' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='162' cy='336' r='9' fill='#ff7ab6' stroke='#7a1020' stroke-opacity='.25'/><circle cx='158.8' cy='332.9' r='2.7' fill='#fff' opacity='.75'/><rect x='159.5' y='324' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='210' cy='322' r='11' fill='#e3263a' stroke='#7a1020' stroke-opacity='.25'/><circle cx='206.2' cy='318.1' r='3.3' fill='#fff' opacity='.75'/><rect x='207.5' y='308' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='240' cy='346' r='9' fill='#ffcf3f' stroke='#7a1020' stroke-opacity='.25'/><circle cx='236.8' cy='342.9' r='2.7' fill='#fff' opacity='.75'/><rect x='237.5' y='334' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='96' cy='356' r='9' fill='#e3263a' stroke='#7a1020' stroke-opacity='.25'/><circle cx='92.8' cy='352.9' r='2.7' fill='#fff' opacity='.75'/><rect x='93.5' y='344' width='5' height='4' rx='1' fill='#d9b44a'/></g><g class='nv-esfera'><circle cx='150' cy='292' r='11' fill='#ffcf3f' stroke='#7a1020' stroke-opacity='.25'/><circle cx='146.2' cy='288.1' r='3.3' fill='#fff' opacity='.75'/><rect x='147.5' y='278' width='5' height='4' rx='1' fill='#d9b44a'/></g><circle class='nv-luz' style='animation-delay:0.67s' cx='114.6' cy='214.8' r='3' fill='#9be7ff'/><circle class='nv-luz' style='animation-delay:1.12s' cx='118.5' cy='187.1' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.39s' cx='101.5' cy='315.4' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:1.32s' cx='118.9' cy='202.8' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:1.12s' cx='157.8' cy='174.9' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.12s' cx='134.4' cy='206.8' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.25s' cx='175.6' cy='285.1' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:0.01s' cx='97.6' cy='260.0' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:1.19s' cx='170.1' cy='225.5' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.60s' cx='138.5' cy='266.6' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.11s' cx='135.0' cy='200.7' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:0.98s' cx='212.5' cy='257.9' r='3' fill='#9be7ff'/><circle class='nv-luz' style='animation-delay:0.58s' cx='162.9' cy='197.6' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:0.26s' cx='161.1' cy='208.5' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:1.27s' cx='160.8' cy='252.8' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:0.39s' cx='120.5' cy='189.2' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:0.46s' cx='202.5' cy='280.6' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:0.50s' cx='146.7' cy='203.7' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:1.03s' cx='179.9' cy='185.7' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.45s' cx='50.7' cy='352.4' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.41s' cx='161.5' cy='199.1' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:0.35s' cx='145.4' cy='206.4' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:0.51s' cx='99.6' cy='283.8' r='3' fill='#fff3b0'/><circle class='nv-luz' style='animation-delay:1.40s' cx='133.2' cy='256.4' r='3' fill='#ffd166'/><circle class='nv-luz' style='animation-delay:0.59s' cx='141.3' cy='278.6' r='3' fill='#ffffff'/><circle class='nv-luz' style='animation-delay:1.03s' cx='112.7' cy='209.5' r='3' fill='#fff3b0'/><g class='nv-estrella'><circle cx='150' cy='60' r='46' fill='url(#nvBrilloE)'/><polygon points='150.0,34.0 156.5,51.1 174.7,52.0 160.5,63.4 165.3,81.0 150.0,71.0 134.7,81.0 139.5,63.4 125.3,52.0 143.5,51.1' fill='url(#nvOro)' stroke='#a8740a' stroke-width='2' stroke-linejoin='round'/><polygon points='150.0,50.0 152.6,56.4 159.5,56.9 154.3,61.4 155.9,68.1 150.0,64.5 144.1,68.1 145.7,61.4 140.5,56.9 147.4,56.4' fill='#fff8d6'/></g><g filter='url(#nvSombra)'><rect x='70' y='372' width='52' height='44' rx='3' fill='#d62839'/><rect x='67' y='364' width='58' height='12' rx='3' fill='#d62839'/><rect x='92.0' y='364' width='8' height='52' fill='#ffd166'/><rect x='67' y='369' width='58' height='5' fill='#ffd166' opacity='.0'/><path d='M96.0 364 C80.0 348 74.0 366 96.0 364 C112.0 348 118.0 366 96.0 364 Z' fill='#ffd166'/></g><g filter='url(#nvSombra)'><rect x='130' y='384' width='40' height='32' rx='3' fill='#2f74d0'/><rect x='127' y='376' width='46' height='12' rx='3' fill='#2f74d0'/><rect x='146.0' y='376' width='8' height='40' fill='#ffffff'/><rect x='127' y='381' width='46' height='5' fill='#ffffff' opacity='.0'/><path d='M150.0 376 C134.0 360 128.0 378 150.0 376 C166.0 360 172.0 378 150.0 376 Z' fill='#ffffff'/></g><g filter='url(#nvSombra)'><rect x='180' y='368' width='56' height='48' rx='3' fill='#1f9d55'/><rect x='177' y='360' width='62' height='12' rx='3' fill='#1f9d55'/><rect x='204.0' y='360' width='8' height='56' fill='#ff4d5a'/><rect x='177' y='365' width='62' height='5' fill='#ff4d5a' opacity='.0'/><path d='M208.0 360 C192.0 344 186.0 362 208.0 360 C224.0 344 230.0 362 208.0 360 Z' fill='#ff4d5a'/></g></svg>";

  var estrellas = '';
  for (var k = 0; k < 26; k++) {
    estrellas += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;top:' + (Math.random() * 60).toFixed(1) +
      '%;animation-delay:' + (Math.random() * 1.8).toFixed(2) + 's"></i>';
  }

  var nv = document.createElement('div');
  nv.id = 'nv';
  nv.setAttribute('role', 'dialog');
  nv.setAttribute('aria-label', 'Feliz Navidad');
  nv.innerHTML =
    '<div class="nv-foto-fondo"></div><div class="nv-estrellas">' + estrellas + '</div><canvas></canvas>' +
    '<div class="nv-guirnalda">' + guirnalda() + '</div>' +
    '<div class="nv-escena">' +
      '<div class="nv-textos"><h1 class="nv-titulo">¡Feliz Navidad!</h1>' +
      '<p class="nv-sub">y un próspero Año Nuevo</p>' +
      '<div class="nv-clinica"><img src="icon-192.png" alt="">Clínica San José de Cúcuta</div></div>' +
      '<div class="nv-persona"><div class="nv-rayos"></div><div class="nv-halo"></div>' + ARBOL + '</div>' +
    '</div>' +
    '<div class="nv-puerta"><img src="icon-192.png" alt=""><p>Clínica San José de Cúcuta</p>' +
      '<button class="nv-entrar" type="button">🎄 Toca para entrar</button></div>' +
    '<button class="nv-saltar" type="button">Saltar ›</button>';
  document.body.appendChild(nv);
  var overflowAntes = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  // Nieve
  var cv = nv.querySelector('canvas'), cx = cv.getContext('2d'), copos = [], W = 0, H = 0, dpr = 1, vivo = true, viento = 0;
  function medir() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = nv.clientWidth; H = nv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var total = Math.min(170, Math.round(W * H / 7000));
    while (copos.length < total) copos.push(nuevoCopo(true));
    copos.length = total;
  }
  function nuevoCopo(cualquierAltura) {
    var r = Math.random() < 0.15 ? 2.5 + Math.random() * 2.5 : 0.8 + Math.random() * 1.8;
    return { x: Math.random() * W, y: cualquierAltura ? Math.random() * H : -10, r: r,
      v: 0.4 + r * 0.35 + Math.random() * 0.4, f: Math.random() * 6.28, a: 0.5 + Math.random() * 0.5 };
  }
  function nevar(t) {
    if (!vivo) return;
    cx.clearRect(0, 0, W, H);
    viento = Math.sin(t / 1800) * 0.5;
    for (var i = 0; i < copos.length; i++) {
      var c = copos[i];
      c.y += c.v; c.f += 0.02; c.x += Math.sin(c.f) * 0.5 + viento;
      if (c.y > H + 10 || c.x < -20 || c.x > W + 20) { copos[i] = nuevoCopo(false); continue; }
      cx.globalAlpha = c.a;
      cx.beginPath();
      if (c.r > 2.4) { cx.shadowBlur = 8; cx.shadowColor = '#fff'; } else cx.shadowBlur = 0;
      cx.arc(c.x, c.y, c.r, 0, 6.283); cx.fillStyle = '#fff'; cx.fill();
    }
    requestAnimationFrame(nevar);
  }
  medir();
  window.addEventListener('resize', medir);
  requestAnimationFrame(nevar);

  // Destellos dorados alrededor de la foto
  function destellos(cuantos) {
    var p = nv.querySelector('.nv-persona').getBoundingClientRect();
    for (var i = 0; i < cuantos; i++) {
      (function (i) {
        setTimeout(function () {
          if (!vivo) return;
          var e = document.createElement('i');
          e.className = 'nv-chispa';
          var ang = Math.random() * 6.283, rad = 0.35 + Math.random() * 0.4;
          e.style.left = (p.left + p.width / 2 + Math.cos(ang) * p.width * rad) + 'px';
          e.style.top = (p.top + p.height * 0.38 + Math.sin(ang) * p.height * rad * 0.6) + 'px';
          var tam = 10 + Math.random() * 18;
          e.style.width = e.style.height = tam + 'px';
          e.style.margin = (-tam / 2) + 'px 0 0 ' + (-tam / 2) + 'px';
          if (Math.random() < 0.5) e.style.filter = 'drop-shadow(0 0 6px #ffd34d)';
          nv.appendChild(e);
          requestAnimationFrame(function () { e.classList.add('nv-on'); });
          setTimeout(function () { e.remove(); }, 1200);
        }, i * 70);
      })(i);
    }
  }

  // Música
  var audio = new Audio('intro-navidad.mp3');
  audio.preload = 'auto';
  audio.volume = 0.9;

  var cerrado = false, tCierre = null;
  function cerrar() {
    if (cerrado) return;
    cerrado = true;
    clearTimeout(tCierre);
    var vol = audio.volume, bajar = setInterval(function () {
      vol = Math.max(0, vol - 0.12); audio.volume = vol;
      if (vol <= 0) { clearInterval(bajar); audio.pause(); }
    }, 50);
    nv.classList.add('nv-fuera');
    setTimeout(function () {
      vivo = false;
      window.removeEventListener('resize', medir);
      nv.remove(); est.remove();
      document.documentElement.style.overflow = overflowAntes;
    }, 650);
  }

  function arrancar() {
    nv.classList.remove('nv-espera');
    nv.classList.add('nv-run');
    setTimeout(function () { destellos(10); }, 1300);
    setTimeout(function () { destellos(22); }, 3500);
    tCierre = setTimeout(cerrar, DURACION - 600);
  }

  nv.querySelector('.nv-saltar').addEventListener('click', cerrar);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrar(); });
  nv.querySelector('.nv-entrar').addEventListener('click', function () {
    audio.currentTime = 0;
    var p = audio.play(); if (p && p.catch) p.catch(function () {});
    arrancar();
  });

  // Esperar la foto y la música (máximo 2,5 s) y luego empezar
  var listaFoto = Promise.resolve();
  var listaAudio = new Promise(function (ok) {
    if (audio.readyState >= 3) return ok();
    audio.addEventListener('canplaythrough', ok, { once: true });
    audio.addEventListener('error', ok, { once: true });
  });
  var limite = new Promise(function (ok) { setTimeout(ok, 2500); });
  Promise.race([Promise.all([listaFoto, listaAudio]), limite]).then(function () {
    if (cerrado) return;
    var p;
    try { p = audio.play(); } catch (e) { p = Promise.reject(e); }
    if (p && p.then) {
      p.then(arrancar, function () {
        // El navegador no deja sonar música sin un toque: se pide un toque para entrar
        nv.classList.add('nv-espera');
      });
    } else arrancar();
  });
  }
})();
