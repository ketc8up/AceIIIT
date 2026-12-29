// student-testimonials.js
document.addEventListener('DOMContentLoaded', () => {
  const DATA = [
    { text: "Guidance for UGEE is pretty rare and the way that you guys are doing it is very, very good. It's very helpful.", name: "Suchir Ghuwalewala, UGEE 2026 Rank 69, IIIT Hyderabad (CLD)", img: "/assets/images/suchir.jpg", video: "https://www.youtube.com/embed/uHeuyxekX2E" },
    { text: "I think they were very, very close to what the personal interview questions were, if not better. The interview guidance was peak.", name: "Tanya Gaur, UGEE Rank 162", img: "/assets/images/tanya.jpg", video: "https://www.youtube.com/embed/drzn0Np5l6w" },
    { text: "Going into my first ever interview, the AceIIIT mocks gave me the confidence I needed. Presentation matters a lot, and they taught me that.", name: "Dabeeru Piyush Patnaik, UGEE Rank 336", img: "/assets/images/piyush.jpg", link: "https://www.linkedin.com/in/dabeerupiyushpatnaik/" },
    { text: "The best part was that they actually discussed the solutions to their questions, in a very engaging manner that helped me understand how to approach a problem.", name: "Aarshiya Mittal, UGEE Rank 101", img: "/assets/images/aarshiya.jpg", link: "https://www.linkedin.com/in/aarshiya-mittal/" },
    { text: "The technical questions that you asked were very analytical, and those similar questions were asked in the actual interview.", name: "Akshit Goyal, UGEE Rank ~260, NIT Jalandhar", img: "/assets/images/akshit.jpg", video: "https://www.youtube.com/embed/JkIQSwOej6s" },
    { text: "AceIIIT really lived up to my expectations. Similar questions were also asked in my actual interview.", name: "Tanish Batra, CSE, BITS Pilani Hyderabad", img: "/assets/images/tanish.jpg", video: "https://www.youtube.com/embed/3kH1Gcefzko" },
  ];

  const P = 131, TOP = 99, STEP = 3 * P;
  const $ = id => document.getElementById(id);
  
  if (!$('tm-sl')) return;

  const sl = $('tm-sl'), sc = $('tm-sc'), sr = $('tm-sr'), q = $('tm-q'), who = $('tm-who');
  let cur = 0, busy = false, autoTimer = null, isVideoPlaying = false;

  // Only real testimonials are listed; with one entry there is nothing to rotate to.
  const single = DATA.length < 2;

  function startAuto() {
    clearInterval(autoTimer);
    if (single) return;
    if (!isVideoPlaying) {
      autoTimer = setInterval(() => go(1, false), 5000);
    }
  }

  function stopAuto() {
    clearInterval(autoTimer);
  }

  const avatar = n => "data:image/svg+xml;utf8," + encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>
     <stop offset='0' stop-color='#d9d9d9'/><stop offset='1' stop-color='${['#8a8a8a','#a8a8a8','#6e6e6e'][n%3]}'/></linearGradient></defs>
     <rect width='120' height='120' fill='url(#g)'/><circle cx='60' cy='46' r='19' fill='#3a3a3a'/>
     <path d='M18 120c2-28 18-40 42-40s40 12 42 40z' fill='#2a2a2a'/></svg>`);

  function tiles(strip, offset, from, to){
    for(let k = from; k <= to; k++){
      const t = document.createElement('div'); t.className = 'tm-tile'; t.style.top = (offset + k * P) + 'px'; strip.append(t);
    }
  }
  tiles(sl, 36, -8, 8); tiles(sr, 36, -8, 8); tiles(sc, TOP, -8, 8);

  function openVideo(url) {
    if (!url) return;
    isVideoPlaying = true;
    stopAuto();
    let pip = document.getElementById('tm-pip');
    if (!pip) {
      pip = document.createElement('div');
      pip.id = 'tm-pip';
      pip.className = 'tm-pip-player';
      pip.innerHTML = `<button class="tm-pip-close" aria-label="Close player">&times;</button><iframe allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>`;
      document.body.appendChild(pip);
      pip.querySelector('.tm-pip-close').onclick = () => {
        pip.style.opacity = 0;
        pip.style.transform = 'translateY(20px) scale(0.9)';
        setTimeout(() => { pip.remove(); isVideoPlaying = false; startAuto(); }, 300);
      };
    }
    pip.querySelector('iframe').src = `${url}?autoplay=1`;
    pip.style.opacity = 1;
    pip.style.transform = 'none';
  }

  function photo(n, top){
    const d = document.createElement('div'); d.className = 'tm-ph'; d.style.top = top + 'px';
    // `video` is optional: entries without one get no play overlay and no click.
    d.innerHTML = `<img alt="${DATA[n].name}" src="${DATA[n].img || avatar(n)}">${DATA[n].video ? '<div class="tm-play"></div>' : ''}<i></i>`;
    if (DATA[n].video) {
      d.classList.add('tm-has-video');
      d.onclick = () => openVideo(DATA[n].video);
    }
    // `link` is optional: the student's own LinkedIn page, added only when they agree.
    if (DATA[n].link) {
      d.classList.add('tm-has-link');
      const a = document.createElement('a');
      a.className = 'tm-link'; a.href = DATA[n].link; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', DATA[n].name.split(',')[0] + ' on LinkedIn (opens in a new tab)');
      a.innerHTML = '<div class="tm-play tm-in-mark"></div>';
      d.append(a);
    }
    return d;
  }

  // Long quotes: step the font down (min 16px) until the card body fits its fixed height.
  function fitQuote(){
    const body = q.parentElement;
    q.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(q).fontSize);
    if (getComputedStyle(body).flexDirection !== 'column' || !body.lastElementChild) return;
    const over = () => body.lastElementChild.getBoundingClientRect().bottom >
      body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom) + 1;
    while (over() && fs > 16) { fs -= 1; q.style.fontSize = fs + 'px'; }
  }

  function setText(n, animate){
    const words = DATA[n].text.split(' ');
    q.innerHTML = words.map((w, i) => `<span class="tm-w" style="--i:${i}">${w}</span>`).join(' ');
    if(!animate) {
      q.querySelectorAll('.tm-w').forEach(w => { 
        w.style.animation = 'none'; 
        w.style.opacity = '1'; 
        w.style.filter = 'none'; 
        w.style.transform = 'none'; 
      });
    }
    who.textContent = DATA[n].name;
    fitQuote();
    who.classList.remove('tm-in', 'tm-show'); void who.offsetWidth;
    if(animate){ who.style.setProperty('--d', (words.length * 42 + 250) + 'ms'); who.classList.add('tm-in'); }
    else who.classList.add('tm-show');
  }

  function go(dir, manual = true){
    if(busy) return; busy = true;
    if(manual) startAuto();
    const n = (cur + dir + DATA.length) % DATA.length;
    const old = sc.querySelector('.tm-ph');
    const inc = photo(n, TOP - dir * STEP); sc.append(inc);

    q.classList.add('tm-out'); who.classList.remove('tm-in', 'tm-show'); who.style.opacity = 0;
    
    // Fallbacks if CSS vars aren't perfectly applied at documentRoot
    let durStr = getComputedStyle(document.documentElement).getPropertyValue('--tm-dur').trim();
    if (!durStr) durStr = '900ms';
    let easeStr = getComputedStyle(document.documentElement).getPropertyValue('--tm-ease').trim();
    if (!easeStr) easeStr = 'cubic-bezier(.7,0,.2,1)';
    
    const opts = { duration: parseInt(durStr) || 900, easing: easeStr || 'cubic-bezier(.7,0,.2,1)', fill: 'forwards' };
    
    const mv = (el, dist) => el.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${dir * dist}px)` }], opts);
    const a = mv(sc, STEP), b = mv(sl, 2 * P), c = mv(sr, 4 * P);

    setTimeout(() => { q.classList.remove('tm-out'); who.style.opacity = ''; setText(n, true); }, opts.duration * .33);

    Promise.all([a.finished, b.finished, c.finished]).then(() => {
      old.remove(); inc.style.top = TOP + 'px';
      [a, b, c].forEach(x => x.cancel());
      cur = n; busy = false;
    });
  }

  sc.append(photo(0, TOP)); setText(0, false);
  $('tm-next').onclick = () => go(1, true);
  $('tm-prev').onclick = () => go(-1, true);
  if (single) { $('tm-next').style.display = 'none'; $('tm-prev').style.display = 'none'; }

  const wrapper = document.getElementById('student-testimonials');
  // Phones always keep sliding: a tap there counts as "hover" and never ends.
  const phone = window.matchMedia('(max-width: 767.98px)');
  const pauseAuto = () => { if (!phone.matches) stopAuto(); };
  if (wrapper) {
    wrapper.addEventListener('mouseenter', pauseAuto);
    wrapper.addEventListener('mouseleave', startAuto);
    // Keyboard users: don't rotate the quote they are reading/tabbing through
    wrapper.addEventListener('focusin', pauseAuto);
    wrapper.addEventListener('focusout', (e) => {
      if (!wrapper.contains(e.relatedTarget)) startAuto();
    });
  }
  window.addEventListener('resize', fitQuote);
  startAuto();
});
