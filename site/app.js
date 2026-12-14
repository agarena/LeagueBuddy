/* B 站视频链接：拿到后填在这里即可，页面上的两个入口会一起更新 */
const BILI = '';

const header = document.getElementById('header');
const nav = document.getElementById('nav');
const menuBtn = document.getElementById('menuBtn');
const toastEl = document.getElementById('toast');
let toastTimer = null;

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function closeMenu() {
  if (!nav) return;
  nav.classList.remove('open');
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
}

/* 顶栏滚动状态 */
function syncHeader() {
  if (!header) return;
  header.classList.toggle('scrolled', window.scrollY > 8);
}
syncHeader();
window.addEventListener('scroll', syncHeader, { passive: true });

/* 移动端菜单 */
if (menuBtn && nav) {
  menuBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = nav.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });

  nav.querySelectorAll('.nav-links a').forEach((link) => {
    link.addEventListener('click', closeMenu);
  });

  document.addEventListener('click', (event) => {
    if (nav.classList.contains('open') && !nav.contains(event.target)) closeMenu();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });
}

/* 滚动进场：只给首屏之外的元素加 pending，JS 失效时内容仍然可见 */
const revealItems = Array.from(document.querySelectorAll('.reveal'));
revealItems.forEach((el) => {
  if (el.getBoundingClientRect().top > window.innerHeight * 0.9) {
    el.classList.add('pending');
  }
});

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        entry.target.classList.remove('pending');
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -36px 0px' }
  );
  revealItems.forEach((el) => {
    if (el.classList.contains('pending')) observer.observe(el);
  });
} else {
  revealItems.forEach((el) => el.classList.remove('pending'));
}

/* 复制 SHA256 */
const copyBtn = document.getElementById('copySha');
const shaEl = document.getElementById('shaText');

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }
}

if (copyBtn && shaEl) {
  copyBtn.addEventListener('click', async () => {
    const ok = await copyText(shaEl.textContent.trim());
    if (!ok) {
      showToast('复制失败，请手动选择');
      return;
    }
    const original = copyBtn.textContent;
    copyBtn.textContent = '已复制';
    showToast('SHA256 已复制');
    setTimeout(() => {
      copyBtn.textContent = original;
    }, 1800);
  });
}

/* B 站入口：未配置时给提示，不跳空链接 */
const biliLinks = Array.from(document.querySelectorAll('[data-bili]'));
if (BILI) {
  biliLinks.forEach((link) => {
    link.href = BILI;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.removeAttribute('aria-disabled');
    link.removeAttribute('title');
    const soon = link.querySelector('.soon');
    if (soon) soon.textContent = '高清';
  });
} else {
  biliLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showToast('B 站链接稍后补充，先看站内演示');
    });
  });
}

/* 年份 */
const yearEl = document.getElementById('year');
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

/* ---------- 首屏：软件真实界面等比缩放 ---------- */
/* iframe 内部固定 1200×820（软件原始布局），外层按容器宽度整体缩放 */

const demoScale = document.getElementById('demoScale');
const demoFrame = document.getElementById('demoFrame');
const DEMO_W = 1200;
const DEMO_H = 820;

function fitDemo() {
  if (!demoScale || !demoFrame) return;
  const scale = Math.min(1, demoScale.clientWidth / DEMO_W);
  demoFrame.style.transform = 'scale(' + scale + ')';
  demoScale.style.height = Math.round(DEMO_H * scale) + 'px';
}

fitDemo();
window.addEventListener('resize', fitDemo);
