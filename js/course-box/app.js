// app.js - the page: course list, summary card, buttons. Talks to box.js.

const courses = [
  { id: "class", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M20.0002 15C20.0002 16.8638 20.0002 17.7956 19.6957 18.5307C19.2897 19.5108 18.511 20.2895 17.5309 20.6955C16.7958 21 15.8639 21 14.0002 21H11.0002C7.22898 21 5.34334 21 4.17177 19.8284C3.00019 18.6568 3.00021 16.7712 3.00024 12.9999L3.0003 6.99983C3.00032 4.79078 4.79112 3 7.00017 3C7.00017 3 7.00017 3 7.00017 3L14.0002 3C14.0002 3 14.0002 3 14.0002 3C16.2093 3 18.0001 4.79086 18.0002 6.99999V7.5L21.0002 7L20.5002 11.2692V11.2692C20.5002 11.2692 20.5002 11.2692 20.5002 11.2692L20.0002 15Z"/><path d="M10.4339 12.4689L10.0002 8.5L14.0002 10L18.0002 8.5L17.5666 12.4689C17.5252 12.8007 17.3213 13.0899 17.0141 13.2219C16.3281 13.5165 15.0433 14 14.0002 14C12.9572 14 11.6724 13.5165 10.9864 13.2219C10.6792 13.0899 10.4753 12.8007 10.4339 12.4689Z" fill="var(--surface-soft)" opacity="0.6"/><path d="M7.00017 3L14.0002 4L21.0002 7L14.0002 10L7.00017 7L7.00017 3Z" fill="var(--surface-soft)" opacity="0.5"/></svg>', tag: "FULL COURSE", title: "Class + Notes", price: 1499, desc: "Live classes with UGEE faculty + complete notes bundle" },
  { id: "mock", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M7 4.75C6.0572 4.75 5.5858 4.75 5.2929 4.4571C5 4.1642 5 3.6928 5 2.75V2.25C4.0572 2.25 3.5858 2.25 3.2929 2.5429C3 2.8358 3 3.3072 3 4.25V18.75C3 19.6928 3 20.1642 3.2929 20.4571C3.5858 20.75 4.0572 20.75 5 20.75H11.25V19.5C11.25 18.5268 11.6109 17.6295 12.2322 16.9393L17.453 11.7185C17.9127 11.2588 18.5 10.9952 19.1212 10.9365C19.0787 9.4835 18.9556 8.5693 18.7071 7.9571C18.4142 7.25 17.8284 6.6642 16.6569 5.4927L15.5429 4.3787C14.3714 3.2072 13.7856 2.6214 13.0784 2.3285C12.3712 2.0356 11.5808 2.0356 10 2.0356V2.75C10 3.6928 10 4.1642 9.7071 4.4571C9.4142 4.75 8.9428 4.75 8 4.75H7Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M7.5 2C7.5 1.5858 7.8358 1.25 8.25 1.25H13.75C14.1642 1.25 14.5 1.5858 14.5 2C14.5 2.4142 14.1642 2.75 13.75 2.75H8.25C7.8358 2.75 7.5 2.4142 7.5 2Z"/><path d="M12.7532 18.6754C12.2709 19.1576 12 19.8117 12 20.4937V22H13.5063C14.1883 22 14.8423 21.7291 15.3246 21.2468L20.5454 16.026C20.8365 15.7349 21 15.3402 21 14.9286C21 14.517 20.8365 14.1222 20.5454 13.8311L20.1689 13.4546C19.8778 13.1635 19.483 13 19.0714 13C18.6598 13 18.2651 13.1635 17.974 13.4546L12.7532 18.6754Z"/></svg>', tag: "MOCK TESTS", title: "Paid Mock Series", price: 599, desc: "2 free on signup + 4 full-length UGEE mocks with analytics", popular: true },
  { id: "interview", icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M7.7562 3.08819C5.3157 3.1926 4.09545 3.24481 3.13007 4.21745C2.16469 5.19009 2.12282 6.37683 2.03909 8.7503C2.01346 9.47679 2 10.2292 2 11C2 11.7708 2.01346 12.5232 2.03909 13.2497C2.12282 15.6232 2.16469 16.8099 3.13007 17.7825C4.09545 18.7552 5.31569 18.8074 7.75619 18.9118C7.83715 18.9153 7.91842 18.9186 8 18.9219V21.2701C8 21.6732 8.32679 22 8.72991 22C8.90419 22 9.07273 21.9376 9.20503 21.8242L11.3845 19.9553C11.9325 19.4855 12.2064 19.2506 12.532 19.1266C12.8576 19.0026 13.2282 18.9955 13.9693 18.9815C14.7498 18.9667 15.5098 18.9432 16.2437 18.9118C18.6843 18.8074 19.9046 18.7552 20.8699 17.7826C21.8353 16.8099 21.9163 15.6232 22 13.2497C21.9163 12.5232 22 12.5232 22 11C22 10.5 21.9163 9.47679 21.9609 8.7503C21.9163 8.7503 21.9163 8.7503 21.5 7.5C21.1 6.5 20.4737 6.80327 19.5 8C19.5 7.44772 19.9651 7.01856 20.4737 6.80327C21.3707 6.4236 22 5.53529 22 4.5C22 3.11929 20.8807 2 19.5 2C18.1193 2 17 3.11929 17 4.5V3.01851C16.3565 3.00631 15.6991 3 15.0307 3C13.5516 3 12.1259 3.0309 10.787 3.08819H7.7562Z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="11" r="1"/><circle cx="19.5" cy="11" r="1"/></svg>', tag: "INTERVIEW PREP", title: "Interview Guidance", price: 699, desc: "PI prep, portfolio review, SOP + mock interviews" }
];

const listDiv = document.getElementById("courseList");
const summaryDiv = document.getElementById("summary");
const continueBtn = document.getElementById("continueBtn");
const mobileContinueBtn = document.getElementById("mobileContinueBtn");
const mobileCount = document.getElementById("mobileCount");
const mobileTotal = document.getElementById("mobileTotal");
const boxCaption = document.getElementById("boxCaption");

let selected = [];
let rows = {};
let currentTotal = 0;

// Restore from local storage
try {
  const stored = localStorage.getItem("aceiiit_selected_courses");
  if (stored) {
    selected = JSON.parse(stored);
  }
} catch (e) {}

// A link can pre-tick a course: /?course=mock#packages (the mock portal's "Buy" buttons).
// The parameter is then removed, so unticking it and refreshing doesn't tick it again.
try {
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("course");
  if (wanted) {
    if (courses.some(function (c) { return c.id === wanted; }) && selected.indexOf(wanted) === -1) {
      selected.push(wanted);
      localStorage.setItem("aceiiit_selected_courses", JSON.stringify(selected));
    }
    params.delete("course");
    const query = params.toString();
    history.replaceState(history.state, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  }
} catch (e) {}

for (let i = 0; i < courses.length; i++) {
  const c = courses[i];
  const row = document.createElement("div");
  row.className = "course";
  row.setAttribute("role", "checkbox");
  row.setAttribute("aria-checked", selected.indexOf(c.id) !== -1 ? "true" : "false");
  row.setAttribute("tabindex", "0");
  
  let tagHtml = c.tag;
  if (c.popular) {
    tagHtml += '<span class="popular-badge">MOST POPULAR</span>';
  }
  
  row.innerHTML =
    '<div class="check">✓</div>' +
    '<div class="icon">' + c.icon + '</div>' +
    '<div class="mid"><div class="tag">' + tagHtml + '</div><div class="name">' + c.title + '</div><div class="desc">' + c.desc + '</div></div>' +
    '<div class="cost"><b>₹' + c.price + '</b><div>ONE-TIME</div></div>';
    
  if (selected.indexOf(c.id) !== -1) {
    row.classList.add("on");
  }
  
  row.addEventListener("click", function () {
    const boxMode = window.BoxDemo.getBoxMode();
    if (boxMode !== "open") {
      if (boxMode === "closed") {
        window.BoxDemo.reopenBox();
        setLocked(false);
        updateSummary();
      }
      return;
    }
    toggleCourse(c);
  });
  
  row.addEventListener("keydown", function(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const boxMode = window.BoxDemo.getBoxMode();
      if (boxMode !== "open") {
        if (boxMode === "closed") {
          window.BoxDemo.reopenBox();
          setLocked(false);
          updateSummary();
        }
        return;
      }
      toggleCourse(c);
    }
  });
  
  listDiv.appendChild(row);
  rows[c.id] = row;
}

// Same taped-paper sketch style as the guide covers, redrawn for a small size
const studyArt = '<svg class="study-art" viewBox="0 0 96 64" aria-hidden="true" focusable="false">' +
  '<defs><filter id="study-sketch" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".06" numOctaves="1" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" xChannelSelector="R" yChannelSelector="G"/></filter></defs>' +
  '<g filter="url(#study-sketch)" stroke-linecap="round" stroke-linejoin="round">' +
  '<g transform="rotate(-8 25 35)"><rect x="8.5" y="15.5" width="36" height="42" rx="1.5" fill="#1d1a17" fill-opacity=".1"/><rect x="7" y="14" width="36" height="42" rx="1.5" fill="#efe6d4" stroke="#1d1a17" stroke-width="1.2"/></g>' +
  '<g transform="rotate(2 46 31)"><rect x="29.5" y="9.5" width="36" height="45" rx="1.5" fill="#1d1a17" fill-opacity=".1"/><rect x="28" y="8" width="36" height="45" rx="1.5" fill="#fffaf0" stroke="#1d1a17" stroke-width="1.2"/></g>' +
  '<path d="M33 33h22M33 38h17M33 43h19" fill="none" stroke="#1d1a17" stroke-opacity=".35" stroke-width="1.1"/>' +
  '<g transform="rotate(9 70 35)"><rect x="54.5" y="15.5" width="34" height="42" rx="1.5" fill="#1d1a17" fill-opacity=".1"/><rect x="53" y="14" width="34" height="42" rx="1.5" fill="#f0dc9c" stroke="#1d1a17" stroke-width="1.2"/></g>' +
  '<path d="M32 26.5Q41 24.8 50 26" fill="none" stroke="#c4282c" stroke-width="1.6"/></g>' +
  '<text x="41" y="22.5" font-family="Caveat, cursive" font-size="11.5" font-weight="600" fill="#1d1a17" text-anchor="middle" transform="rotate(2 43 22)">UGEE</text></svg>';
// The same three sheets, simplified for the 18px summary row
const studyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" stroke="#1d1a17" stroke-width="1.3" stroke-linejoin="round">' +
  '<rect x="3" y="6" width="9" height="13" rx="1" fill="#efe6d4" transform="rotate(-10 7.5 12.5)"/><rect x="7.5" y="4" width="9" height="14" rx="1" fill="#fffaf0"/><rect x="12" y="6" width="9" height="13" rx="1" fill="#f0dc9c" transform="rotate(10 16.5 12.5)"/></svg>';

// Add the free study material card
const dashedRow = document.createElement("div");
dashedRow.className = "study-card";
dashedRow.innerHTML = studyArt + '<span class="study-text"><span class="study-name">Study Material</span><span class="study-note">included free with any course</span></span><span class="study-free">Free</span>';
listDiv.appendChild(dashedRow);


function animateTotal(start, end, duration) {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion) {
    updateTotalDOM(end);
    return;
  }
  
  const startTime = performance.now();
  function update(time) {
    let elapsed = time - startTime;
    if (elapsed > duration) elapsed = duration;
    const current = Math.round(start + (end - start) * (elapsed / duration));
    updateTotalDOM(current);
    if (elapsed < duration) requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
}

function updateTotalDOM(val) {
  const totSpans = summaryDiv.querySelectorAll(".total span:last-child");
  if (totSpans.length > 0) totSpans[0].textContent = "₹" + val;
  mobileTotal.textContent = "₹" + val;
}

function toggleCourse(c) {
  const index = selected.indexOf(c.id);
  if (index === -1) {
    selected.push(c.id);
    rows[c.id].classList.add("on");
    rows[c.id].setAttribute("aria-checked", "true");
    window.BoxDemo.addToBox(c.id, c.tag.replace(/<[^>]*>?/gm, ''), c.title, "₹" + c.price, false, 0, true);
    if (selected.length === 1) {
      window.BoxDemo.addToBox("study", "BONUS", "Study Material", "", true, 0.35);
    }
  } else {
    selected.splice(index, 1);
    rows[c.id].classList.remove("on");
    rows[c.id].setAttribute("aria-checked", "false");
    window.BoxDemo.removeFromBox(c.id);
    if (selected.length === 0) {
      window.BoxDemo.removeFromBox("study");
    }
  }
  updateSummary();
  saveSession();
  
  const badge = document.getElementById("badge");
  if (badge && selected.length > 0) {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReducedMotion) {
      badge.classList.remove("bump");
      void badge.offsetWidth;
      badge.classList.add("bump");
    }
  }
}

function saveSession() {
  try {
    localStorage.setItem("aceiiit_selected_courses", JSON.stringify(selected));
  } catch (e) {}
}

function updateSummary() {
  let newTotal = 0;
  let html = "";
  for (let i = 0; i < courses.length; i++) {
    const c = courses[i];
    if (selected.indexOf(c.id) !== -1) {
      newTotal += c.price;
      html += '<div class="row"><span>' + c.icon + ' ' + c.title + '</span><span>₹' + c.price + '</span></div>';
    }
  }
  if (selected.length > 0) {
    html += '<div class="row free"><span>' + studyIcon + ' Study Material</span><span class="pill">FREE</span></div>';
    if (boxCaption) boxCaption.classList.add("hidden");
  } else {
    html = '<div class="row">No courses selected yet</div>';
    if (boxCaption) boxCaption.classList.remove("hidden");
  }
  html += '<div class="total"><span>Total</span><span>₹<span class="total-num">' + currentTotal + '</span></span></div>';
  summaryDiv.innerHTML = html;
  listDiv.classList.toggle("inviting", selected.length === 0);

  const badge = document.getElementById("badge");
  if (badge) {
    badge.textContent = selected.length;
    // Visibility is controlled by box.js (.badge-visible class) — only show when count > 0
    badge.style.visibility = selected.length > 0 ? "visible" : "hidden";
  }

  mobileCount.textContent = selected.length + (selected.length === 1 ? " item" : " items");
  
  const canContinue = selected.length > 0;
  continueBtn.disabled = !canContinue;
  mobileContinueBtn.disabled = !canContinue;
  
  if (canContinue) {
    continueBtn.textContent = "CONTINUE — ₹" + newTotal + " →";
    continueBtn.setAttribute("aria-label", "Continue, total is ₹" + newTotal);
  } else {
    continueBtn.textContent = "CONTINUE →";
    continueBtn.setAttribute("aria-label", "Continue");
  }
  
  if (currentTotal !== newTotal) {
    animateTotal(currentTotal, newTotal, 300);
    currentTotal = newTotal;
  } else {
    updateTotalDOM(newTotal);
  }
}

function setLocked(locked) {
  for (const id in rows) {
    if (locked) {
      rows[id].classList.add("locked");
    } else {
      rows[id].classList.remove("locked");
    }
  }
  continueBtn.disabled = locked || selected.length === 0;
  mobileContinueBtn.disabled = locked || selected.length === 0;
}

function handleCheckout() {
  if (window.BoxDemo.getBoxMode() !== "open") return;
  setLocked(true);
  continueBtn.textContent = "PACKING YOUR ORDER...";
  mobileContinueBtn.textContent = "PACKING...";
  
  // Align page to show the packing animation properly. In one column (tablets
  // and phones) the section is taller than the screen, so centring it would
  // hide the box: bring the box itself into view, unless it already is.
  const packagesSec = document.getElementById("packages");
  if (window.matchMedia("(min-width: 1025px)").matches) {
    if (packagesSec) packagesSec.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (stageWrap && !stageFullyVisible()) {
    stageWrap.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  window.BoxDemo.checkoutBox(function () {
    continueBtn.textContent = "ORDER PACKED ✓";
    mobileContinueBtn.textContent = "PACKED ✓";
    // Real checkout flow — checkout.js reads localStorage first, sessionStorage as fallback
    saveSession();
    try {
      sessionStorage.setItem("aceiiit_selected_courses", JSON.stringify(selected));
    } catch (e) {
      console.warn("sessionStorage failed:", e);
    }
    window.location.href = "/checkout";
  });
}

// Coming back from checkout via the browser's Back button restores this page
// from the back/forward cache with the box still taped shut and the rows
// locked — reopen it so the selection can be edited straight away.
window.addEventListener("pageshow", function (e) {
  if (!e.persisted || !window.BoxDemo) return;
  if (window.BoxDemo.getBoxMode() === "closed") window.BoxDemo.reopenBox();
  setLocked(false);
  updateSummary();
});

continueBtn.addEventListener("click", handleCheckout);
mobileContinueBtn.addEventListener("click", handleCheckout);

// The phone bottom bar (packages.css) is fixed to the viewport — only slide it
// in while the packages section is actually on screen.
const mobileBottomBar = document.getElementById("mobileBottomBar");
const packagesSection = document.getElementById("packages");
if (mobileBottomBar && packagesSection && "IntersectionObserver" in window) {
  new IntersectionObserver(function (entries) {
    mobileBottomBar.classList.toggle("is-active", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -30% 0px" }).observe(packagesSection);
}

// Phones (packages.css): the box docks under the header while the course list
// scrolls beneath it. Mark the docked state so it gets a backdrop, and point
// the caption at the list below.
const phoneQuery = window.matchMedia("(max-width: 767.98px)");
const stageWrap = document.getElementById("stageWrap");
// Courses sit beside the box on wide screens and below it everywhere else
const stackedQuery = window.matchMedia("(max-width: 1024px)");
const CAPTION_BESIDE = "Tap a course to pack it";
const CAPTION_BELOW = "Tap a course below to pack it";

function stageFullyVisible() {
  const r = stageWrap.getBoundingClientRect();
  const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 44;
  return r.top >= header - 1 && r.bottom <= window.innerHeight;
}

function updateDock() {
  dockQueued = false;
  const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 44;
  const docked = phoneQuery.matches &&
    getComputedStyle(stageWrap).position === "sticky" &&
    stageWrap.getBoundingClientRect().top <= header + 1 &&
    packagesSection.getBoundingClientRect().bottom > header;
  stageWrap.classList.toggle("is-docked", docked);
}

let dockQueued = false;
function requestDock() {
  if (!dockQueued) {
    dockQueued = true;
    requestAnimationFrame(updateDock);
  }
}

function applyPhoneMode() {
  if (boxCaption) {
    boxCaption.firstElementChild.textContent = stackedQuery.matches ? CAPTION_BELOW : CAPTION_BESIDE;
    boxCaption.classList.toggle("points-down", stackedQuery.matches);
  }
  requestDock();
}

if (stageWrap && packagesSection) {
  window.addEventListener("scroll", requestDock, { passive: true });
  window.addEventListener("resize", requestDock);
  phoneQuery.addEventListener("change", applyPhoneMode);
  stackedQuery.addEventListener("change", applyPhoneMode);
  applyPhoneMode();
}

// ---- Loading the 3D box ----
// three.js is big, so it is fetched after the page itself is ready instead of
// holding it up. Everything works meanwhile: picks are kept and packed when the
// box arrives, and Continue waits for it so the packing still plays.
const BOX_SCRIPTS = ["/js/vendor/three/r128/three.min.js", "/saas/logo.js", "/js/course-box/box.js?v=8"];
let boxLoading = false;
let boxFailed = false;
let waitingCheckout = null;
let pickedEarly = null;

const waitingBox = {
  getBoxMode: function () { return waitingCheckout ? "closing" : "open"; },
  addToBox: function (id, tag, title, priceText, free) { if (!free) pickedEarly = id; loadBox(); },
  removeFromBox: function (id) { if (pickedEarly === id) pickedEarly = null; },
  reopenBox: function () {},
  checkoutBox: function (onDone) {
    waitingCheckout = onDone;
    if (boxFailed) { skipBox(); return; }
    loadBox();
    setTimeout(skipBox, 6000); // never let a stalled download block an order
  }
};
if (!window.BoxDemo) window.BoxDemo = waitingBox;

// The box cannot load: go on to checkout without the animation
function skipBox() {
  const go = waitingCheckout;
  waitingCheckout = null;
  if (go) go();
}

function boxUnavailable() {
  boxFailed = true;
  skipBox();
}

function loadBox() {
  if (boxLoading) return;
  boxLoading = true;
  Promise.all(BOX_SCRIPTS.map(function (src) {
    return new Promise(function (resolve, reject) {
      const el = document.createElement("script");
      el.src = src;
      el.async = false; // download together, run in this order
      el.onload = resolve;
      el.onerror = reject;
      document.head.appendChild(el);
    });
  })).then(function () {
    const logoImage = new Image();
    logoImage.onload = function () { startBox(logoImage); };
    logoImage.onerror = boxUnavailable;
    logoImage.src = LOGO_SRC;
  }).catch(boxUnavailable);
}

function startBox(logoImage) {
  if (window.BoxDemo === waitingBox) { boxUnavailable(); return; }
  const stage = document.getElementById("stage");
  window.BoxDemo.initBox(stage, logoImage, function () {
    setLocked(false);
  });

  if (selected.length > 0) {
    window.BoxDemo.addToBox("study", "BONUS", "Study Material", "", true, 0.1);
    selected.forEach((id, i) => {
      const c = courses.find(x => x.id === id);
      // A course ticked while the box was loading is still held up to the shopper
      if (c) window.BoxDemo.addToBox(c.id, c.tag.replace(/<[^>]*>?/gm, ''), c.title, "₹" + c.price, false, 0.3 + i * 0.2, id === pickedEarly && !waitingCheckout);
    });
  }

  window.BoxDemo.prepareCards(courses.map(function (c) {
    return { id: c.id, tag: c.tag.replace(/<[^>]*>?/gm, ''), title: c.title, priceText: "₹" + c.price, free: false };
  }).concat([{ id: "study", tag: "BONUS", title: "Study Material", priceText: "", free: true }]));

  if (waitingCheckout) {
    const go = waitingCheckout;
    waitingCheckout = null;
    window.BoxDemo.checkoutBox(go);
  }
}

updateSummary();

// Fetch it when the section is getting close, or else once the page has settled
if (packagesSection && "IntersectionObserver" in window) {
  const near = new IntersectionObserver(function (entries) {
    if (entries.some(function (e) { return e.isIntersecting; })) { near.disconnect(); loadBox(); }
  }, { rootMargin: "1000px 0px" });
  near.observe(packagesSection);
} else {
  loadBox();
}
function loadBoxWhenIdle() {
  // Not while the opening intro is still playing
  if (document.querySelector("[id^='entry-layer-']")) { setTimeout(loadBoxWhenIdle, 400); return; }
  setTimeout(function () {
    if ("requestIdleCallback" in window) requestIdleCallback(loadBox, { timeout: 3000 });
    else loadBox();
  }, 1200);
}
if (document.readyState === "complete") loadBoxWhenIdle();
else window.addEventListener("load", loadBoxWhenIdle);

window.selectCourse = function(id) {
  const c = courses.find(x => x.id === id);
  if (c && selected.indexOf(c.id) === -1) {
    toggleCourse(c);
  }
};
