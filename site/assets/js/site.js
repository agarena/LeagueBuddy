(function () {
  'use strict';

  var reduceMotion = false;
  try { reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}

  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function closest(el, selector) {
    while (el && el.nodeType === 1) {
      if ((el.matches || el.msMatchesSelector || el.webkitMatchesSelector).call(el, selector)) return el;
      el = el.parentElement;
    }
    return null;
  }

  /* toast */
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }

  /* optional interaction sounds: CC0, muted by default, loaded only after a user action */
  var soundOn = false;
  try { soundOn = window.localStorage.getItem('lb-sound') === '1'; } catch (e) {}
  var SOUND_FILES = {
    click: 'assets/audio/click.mp3',
    select: 'assets/audio/select.mp3',
    confirm: 'assets/audio/confirm.mp3',
    launch: 'assets/audio/launch.mp3'
  };
  function playSound(name) {
    if (!soundOn) return;
    var AudioCtor = window.Audio || window.HTMLAudioElement;
    if (!AudioCtor) return;
    try {
      var audio = new AudioCtor(SOUND_FILES[name] || SOUND_FILES.click);
      audio.volume = 0.32;
      var promise = audio.play();
      if (promise && typeof promise.catch === 'function') promise.catch(function () {});
    } catch (e) {}
  }
  var soundBtn = document.getElementById('soundBtn');
  function renderSound() {
    if (!soundBtn) return;
    soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    soundBtn.setAttribute('aria-label', soundOn ? '关闭交互音效' : '开启交互音效');
    soundBtn.title = soundOn ? '关闭交互音效' : '开启交互音效';
  }
  renderSound();
  if (soundBtn) {
    soundBtn.addEventListener('click', function () {
      soundOn = !soundOn;
      try { window.localStorage.setItem('lb-sound', soundOn ? '1' : '0'); } catch (e) {}
      renderSound();
      playSound('select');
      showToast(soundOn ? '交互音效：开' : '交互音效：关');
    });
  }

  /* mobile navigation */
  var mobileMenu = document.getElementById('mobileMenu');
  function closeMobileMenu() {
    if (mobileMenu) mobileMenu.removeAttribute('open');
  }
  if (mobileMenu) {
    each(mobileMenu.querySelectorAll('.mobile-nav a'), function (link) {
      link.addEventListener('click', closeMobileMenu);
    });
    document.addEventListener('click', function (event) {
      if (mobileMenu.hasAttribute('open') && !mobileMenu.contains(event.target)) closeMobileMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' || event.keyCode === 27) closeMobileMenu();
    });
  }

  /* module tabs (only wired when JS is available; all panels stay readable without JS) */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('[role="tabpanel"]'));
  function activateTab(tab, withSound) {
    var name = tab.getAttribute('data-tab');
    tabs.forEach(function (item, index) {
      var on = item === tab;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-selected', on ? 'true' : 'false');
      item.setAttribute('tabindex', on ? '0' : '-1');
    });
    panels.forEach(function (panel) {
      var on = panel.getAttribute('data-panel') === name;
      panel.classList.toggle('is-active', on);
      if (on) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', '');
    });
    if (withSound) playSound('click');
  }
  if (tabs.length) {
    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () { activateTab(tab, true); });
      tab.addEventListener('keydown', function (event) {
        var next = -1;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        event.preventDefault();
        activateTab(tabs[next], true);
        tabs[next].focus();
      });
    });
    var initiallySelected = tabs.filter(function (tab) { return tab.getAttribute('aria-selected') === 'true'; })[0] || tabs[0];
    activateTab(initiallySelected, false);
  }

  /* interactive shelf demo: filter the eight synthetic demo skins */
  var filterButtons = Array.prototype.slice.call(document.querySelectorAll('.filter-chip'));
  var shelfCards = Array.prototype.slice.call(document.querySelectorAll('.shelf-card'));
  var shelfStatus = document.getElementById('shelfStatus');
  var FILTER_LABELS = { all: '全部', sale: '限时折扣', owned: '已拥有', limited: '限时销售' };
  function applyFilter(filter) {
    var count = 0;
    shelfCards.forEach(function (card) {
      var tags = card.getAttribute('data-tags') || '';
      var match = filter === 'all' || (' ' + tags + ' ').indexOf(' ' + filter + ' ') !== -1;
      if (match) { card.removeAttribute('hidden'); count += 1; } else { card.setAttribute('hidden', ''); }
    });
    filterButtons.forEach(function (button) {
      var on = button.getAttribute('data-filter') === filter;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (shelfStatus) {
      shelfStatus.textContent = filter === 'all'
        ? '显示全部 ' + count + ' 款演示皮肤'
        : '筛选「' + (FILTER_LABELS[filter] || filter) + '」：' + count + ' 款演示皮肤';
    }
  }
  filterButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      applyFilter(button.getAttribute('data-filter'));
      playSound('select');
    });
  });
  if (filterButtons.length) applyFilter('all');

  /* copy SHA256 with fallbacks for file:// and older browsers */
  var copyBtn = document.getElementById('copySha');
  var shaEl = document.getElementById('shaText');
  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }
  function copyText(text) {
    return new Promise(function (resolve) {
      function settled(ok) { resolve(ok); }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { settled(true); }, function () { settled(legacyCopy(text)); });
      } else {
        settled(legacyCopy(text));
      }
    });
  }
  if (copyBtn && shaEl) {
    var copyTimer = null;
    copyBtn.addEventListener('click', function () {
      var text = shaEl.textContent.trim();
      copyText(text).then(function (ok) {
        if (!ok) {
          try {
            var range = document.createRange();
            range.selectNodeContents(shaEl);
            var selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
          } catch (e) {}
          showToast('复制失败，已选中文本，请按 Ctrl+C');
          return;
        }
        copyBtn.textContent = '已复制';
        copyBtn.classList.add('is-done');
        playSound('confirm');
        showToast('SHA256 已复制');
        clearTimeout(copyTimer);
        copyTimer = setTimeout(function () {
          copyBtn.textContent = '复制';
          copyBtn.classList.remove('is-done');
        }, 1800);
      });
    });
  }

  /* download feedback: keep the native download behavior */
  var releaseVersionEl = document.querySelector('.meta-line b');
  var releaseSizeEl = document.querySelector('.dl-actions small');
  var releaseVersion = releaseVersionEl ? releaseVersionEl.textContent.trim() : '';
  var releaseSize = releaseSizeEl ? releaseSizeEl.textContent.trim() : '';
  each(document.querySelectorAll('[data-download]'), function (el) {
    el.addEventListener('click', function () {
      playSound('launch');
      showToast('开始下载 · LeagueBuddy' + (releaseVersion ? ' ' + releaseVersion : '') + (releaseSize ? ' · ' + releaseSize : ''));
    });
  });

  /* local demo video: click-to-load, chapters seek inside the clip */
  var video = document.getElementById('demoVideo');
  var videoFrame = document.getElementById('videoFrame');
  var videoPlay = document.querySelector('[data-video-play]');
  var videoLabel = document.querySelector('[data-video-label]');
  function syncVideo(playing) {
    if (videoFrame) videoFrame.classList.toggle('is-playing', playing);
  }
  function startVideo() {
    if (!video) return;
    video.controls = true;
    if (video.readyState === 0) video.load();
    var attempt = video.play();
    if (attempt && typeof attempt.catch === 'function') attempt.catch(function () { syncVideo(false); });
  }
  if (video && videoFrame && videoPlay) {
    video.removeAttribute('controls');
    videoPlay.addEventListener('click', startVideo);
    video.addEventListener('play', function () { video.controls = true; syncVideo(true); });
    video.addEventListener('pause', function () { if (!video.ended) syncVideo(false); });
    video.addEventListener('ended', function () {
      syncVideo(false);
      if (videoLabel) videoLabel.textContent = '重播 60 秒演示';
    });
    each(document.querySelectorAll('[data-seek]'), function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var target = parseFloat(link.getAttribute('data-seek')) || 0;
        var started = false;
        function seekAndPlay() {
          if (started) return;
          started = true;
          try { video.currentTime = target; } catch (e) {}
          startVideo();
        }
        if (video.readyState >= 1) seekAndPlay();
        else {
          if (video.readyState === 0) video.load();
          video.addEventListener('loadedmetadata', seekAndPlay);
          setTimeout(seekAndPlay, 1500);
        }
        var top = videoFrame.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop) - 86;
        if (top < 0) top = 0;
        try { window.scrollTo({ top: top, behavior: reduceMotion ? 'auto' : 'smooth' }); }
        catch (e) { window.scrollTo(0, top); }
        playSound('click');
      });
    });
  }

  /* slim header on scroll */
  var head = document.getElementById('siteHead');
  function onScroll() {
    if (!head) return;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    head.classList.toggle('scrolled', y > 12);
  }
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  /* reveal sections once; degrade to visible when IntersectionObserver is missing */
  var reveals = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  function revealAll() { reveals.forEach(function (el) { el.classList.add('in'); }); }
  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealAll();
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    reveals.forEach(function (el) { observer.observe(el); });
    setTimeout(function () {
      /* safety net for print, odd zoom levels or programmatic screenshots */
      reveals.forEach(function (el) {
        var rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) el.classList.add('in');
      });
    }, 900);
  }
})();
