// ============================================================================
// Oluwo of Iwoland - MongoDB Backend API Client
// ============================================================================
(function () {
  // Production deployed Render backend API URL (used on Vercel / live domains)
  const CUSTOM_API_URL = 'https://oluwobackend-ux93.onrender.com/api';

  const OLUWO_TOKEN_KEY = 'oluwo_admin_token';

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

    // Only attach Authorization when needed (avoids extra CORS preflights on public GETs)
    const isProtectedGet =
      path.startsWith('/auth') ||
      path.startsWith('/messages') ||
      path.startsWith('/analytics/summary');
    const needsAuth = options.auth === true || method !== 'GET' || isProtectedGet;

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
      // Skip admin dashboard visits
      if (window.location.pathname.toLowerCase().includes('admin')) return;
      const key = 'oluwo_visit_recorded_v1';
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');

      let timezone = '';
      try {
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {}

      apiRequest('/analytics/visit', {
        method: 'POST',
        body: JSON.stringify({ timezone }),
      }).catch(() => {
        // Never disrupt visitor experience if analytics call fails
      });
    } catch {
      // ignore storage errors
    }
  }

  window.OluwoAPI = {
    API_BASE,
    apiRequest,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    formatDisplayDate,
    toDateInputValue,
    formatRelativeTime,
  };

  // Smooth navbar shrink on scroll (runs on every page using api-config.js)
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
