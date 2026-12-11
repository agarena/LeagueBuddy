const header = document.getElementById('header')
const nav = document.getElementById('nav')
const menuBtn = document.getElementById('menuBtn')
const year = document.getElementById('year')

function closeMenu() {
  if (!nav) return
  nav.classList.remove('open')
  menuBtn?.setAttribute('aria-expanded', 'false')
}

function syncHeader() {
  header?.classList.toggle('scrolled', window.scrollY > 8)
}

menuBtn?.addEventListener('click', (event) => {
  event.stopPropagation()
  const open = nav.classList.toggle('open')
  menuBtn.setAttribute('aria-expanded', String(open))
})

nav?.querySelectorAll('.nav-links a').forEach((link) => link.addEventListener('click', closeMenu))
document.addEventListener('click', (event) => {
  if (nav?.classList.contains('open') && !nav.contains(event.target)) closeMenu()
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu()
})
window.addEventListener('scroll', syncHeader, { passive: true })
syncHeader()

const revealItems = [...document.querySelectorAll('.reveal')]
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('in')
      observer.unobserve(entry.target)
    }
  }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' })
  revealItems.forEach((el) => observer.observe(el))
} else {
  revealItems.forEach((el) => el.classList.add('in'))
}

const demoScale = document.getElementById('demoScale')
const demoFrame = document.getElementById('demoFrame')
function fitDemo() {
  if (!demoScale || !demoFrame) return
  const scale = Math.min(1, demoScale.clientWidth / 1200)
  demoFrame.style.transform = `scale(${scale})`
  demoScale.style.height = `${Math.round(820 * scale)}px`
}
fitDemo()
window.addEventListener('resize', fitDemo)

if (year) year.textContent = String(new Date().getFullYear())
