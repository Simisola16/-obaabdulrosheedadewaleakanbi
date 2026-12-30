// ============================================================================
// Oluwo of Iwoland - High-Speed MongoDB Backend API Client (SWR + Media URLs)
// ============================================================================
(function () {
  // Production deployed Render backend API URL (used on Vercel / live domains)
  const CUSTOM_API_URL = 'https://oluwobackend-ux93.onrender.com/api';

  const OLUWO_TOKEN_KEY = 'oluwo_admin_token';
  const CACHE_PREFIX = 'oluwo_swr_v2:';
  const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours stale-while-revalidate

  function resolveApiBase() {
    if (window.OLUWO_API_URL) {
      return String(window.OLUWO_API_URL).replace(/\/+$/, '');
    }
    const { protocol, hostname, port, origin } = window.location;
    // When running on the local Express backend (localhost:5000), use same-origin /api
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && port === '5000') {
      return `${origin}/api`;
    }
    if (CUSTOM_API_URL) {
      return CUSTOM_API_URL.replace(/\/+$/, '');
    }
    if (protocol === 'file:' || ['localhost', '127.0.0.1'].includes(hostname)) {
      return 'http://localhost:5000/api';
    }
    return `${origin}/api`;
  }

  const API_BASE = resolveApiBase();
  const API_ORIGIN = API_BASE.replace(/\/api\/?$/, '');

  function resolveMediaUrl(value, fallback = '') {
    if (!value || typeof value !== 'string') return fallback;
    if (value.startsWith('/api/media/')) {
      return `${API_ORIGIN}${value}`;
    }
    return value;
  }

  function getAuthToken() {
    try {
      return localStorage.getItem(OLUWO_TOKEN_KEY);
    } catch {
      return null;
    }
  }

  function setAuthToken(token) {
    try {
      if (token) {
        localStorage.setItem(OLUWO_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(OLUWO_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  function clearAuthToken() {
    setAuthToken(null);
  }

  async function apiRequest(endpoint, options = {}) {
    const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };

    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    // Only attach Authorization when needed (avoids extra CORS preflights on public routes)
    const isProtectedGet =
      path.startsWith('/auth') ||
      path.startsWith('/messages') ||
      path.startsWith('/analytics/summary');
    const isPublicPost =
      method === 'POST' &&
      (path === '/analytics/visit' ||
        path === '/messages' ||
        path === '/auth/login' ||
        /^\/news\/[^/]+\/view$/.test(path));
    const needsAuth =
      options.auth === true ||
      (method !== 'GET' && !isPublicPost) ||
      isProtectedGet;

    const token = getAuthToken();
    if (token && needsAuth && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });

    let data = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      const text = await response.text();
      data = text ? { message: text } : null;
    }

    if (!response.ok) {
      const error = new Error(
        (data && (data.error || data.message)) || `Request failed (${response.status})`
      );
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  }

  // Stale-While-Revalidate cache for tiny `?lite=1` JSON responses (instant paint!)
  async function fetchWithCache(endpoint, onData, options = {}) {
    const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const cacheKey = `${CACHE_PREFIX}${API_BASE}${path}`;
    const ttlMs = options.ttlMs || DEFAULT_CACHE_TTL_MS;
    let servedFromCache = false;
    let cachedRaw = null;

    try {
      const stored = localStorage.getItem(cacheKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.ts && Date.now() - parsed.ts < ttlMs && parsed.data) {
          cachedRaw = JSON.stringify(parsed.data);
          servedFromCache = true;
          if (typeof onData === 'function') {
            onData(parsed.data, { fromCache: true });
          }
        }
      }
    } catch {
      // ignore corrupted storage
    }

    try {
      const fresh = await apiRequest(path);
      const freshRaw = JSON.stringify(fresh);
      // Only store lightweight payloads (< 300 KB) in localStorage
      if (freshRaw.length < 300000) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: fresh }));
        } catch {
          // ignore storage quota errors
        }
      }
      if (!servedFromCache || freshRaw !== cachedRaw) {
        if (typeof onData === 'function') {
          onData(fresh, { fromCache: false });
        }
      }
      return fresh;
    } catch (err) {
      if (servedFromCache) {
        return null; // Keep cached content visible silently
      }
      throw err;
    }
  }

  // Client-side HD image compressor for faster uploads & smaller MongoDB docs
  function compressImageFile(file, maxDimension = 1400, quality = 0.82) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/gif') {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = (err) => reject(err);
        return;
      }

      const reader = new FileReader();
      reader.onerror = (err) => reject(err);
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => resolve(ev.target.result);
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            const ratio = Math.min(maxDimension / width, maxDimension / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          // Keep PNG alpha if PNG, otherwise convert to crisp high-efficiency JPEG
          const outMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
          let compressed = canvas.toDataURL(outMime, quality);
          if (!compressed || compressed.length > ev.target.result.length) {
            compressed = ev.target.result;
          }
          resolve(compressed);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function formatDisplayDate(value, fallback = 'No date') {
    if (!value) return fallback;
    try {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString();
      }
      return String(value);
    } catch {
      return fallback;
    }
  }

  function toDateInputValue(value) {
    if (!value) return '';
    try {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().split('T')[0];
      }
    } catch {
      // ignore
    }
    return '';
  }

  function formatRelativeTime(value) {
    if (!value) return 'Recently';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 'Recently';
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days === 1) return 'Yesterday';
    if (days < 30) return `${days}d ago`;
    return d.toLocaleDateString();
  }

  function recordSiteVisitOnce() {
    try {
      if (window.location.pathname.toLowerCase().includes('admin')) return;
      const key = 'oluwo_visit_recorded_v1';
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');

      let timezone = '';
      try {
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {}

      // Defer analytics ping slightly so critical hero/news requests get priority
      setTimeout(() => {
        apiRequest('/analytics/visit', {
          method: 'POST',
          body: JSON.stringify({ timezone }),
        }).catch(() => {
          try { sessionStorage.removeItem(key); } catch {}
        });
      }, 1200);
    } catch {
      // ignore storage errors
    }
  }

  function formatCompactViews(count, addPlus = false) {
    const n = Number(count) || 0;
    const suffix = addPlus ? '+' : '';
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M${suffix}`;
    if (n >= 100000) return `${Math.floor(n / 1000)}K${suffix}`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K${suffix}`;
    return `${n.toLocaleString()}${suffix}`;
  }

  window.OluwoAPI = {
    API_BASE,
    API_ORIGIN,
    resolveMediaUrl,
    apiRequest,
    fetchWithCache,
    compressImageFile,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    formatDisplayDate,
    toDateInputValue,
    formatRelativeTime,
    formatCompactViews,
  };

  // Smooth navbar shrink on scroll
  function initStickyHeaderShrink() {
    const header = document.querySelector('header');
    if (!header) return;
    let isScrolled = false;

    function updateHeader() {
      const y = window.scrollY || window.pageYOffset || 0;
      if (!isScrolled && y > 45) {
        isScrolled = true;
        header.classList.add('scrolled');
      } else if (isScrolled && y < 15) {
        isScrolled = false;
        header.classList.remove('scrolled');
      }
    }

    window.addEventListener('scroll', updateHeader, { passive: true });
    updateHeader();
  }

  // Smooth scroll-reveal observer for `.reveal` blocks
  function initScrollReveal() {
    const nodes = document.querySelectorAll('.reveal');
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window)) {
      nodes.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -30px 0px' }
    );
    nodes.forEach((el) => observer.observe(el));
  }

  window.OluwoAPI.initScrollReveal = initScrollReveal;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initStickyHeaderShrink();
      initScrollReveal();
      recordSiteVisitOnce();
    });
  } else {
    initStickyHeaderShrink();
    initScrollReveal();
    recordSiteVisitOnce();
  }
})();
