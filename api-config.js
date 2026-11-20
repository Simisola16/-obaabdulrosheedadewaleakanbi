// ============================================================================
// Oluwo of Iwoland - MongoDB Backend API Client
// ============================================================================
(function () {
  // Deployed Render backend API URL
  const CUSTOM_API_URL = 'https://oluwobackend.onrender.com/api';

  const OLUWO_TOKEN_KEY = 'oluwo_admin_token';

  function resolveApiBase() {
    if (CUSTOM_API_URL) {
      return CUSTOM_API_URL.replace(/\/+$/, '');
    }
    if (window.OLUWO_API_URL) {
      return String(window.OLUWO_API_URL).replace(/\/+$/, '');
    }
    const { protocol, hostname, port, origin } = window.location;
    if (
      protocol === 'file:' ||
      ((hostname === 'localhost' || hostname === '127.0.0.1') && port && port !== '5000')
    ) {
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
    const headers = { ...(options.headers || {}) };

    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const token = getAuthToken();
    if (token && !headers.Authorization) {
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

  window.OluwoAPI = {
    API_BASE,
    apiRequest,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    formatDisplayDate,
    toDateInputValue,
  };

  // Smooth navbar shrink on scroll (runs on every page using api-config.js)
  function initStickyHeaderShrink() {
    const header = document.querySelector('header');
    if (!header) return;
    let isScrolled = false;

    function updateHeader() {
      const y = window.scrollY || window.pageYOffset || 0;
      if (!isScrolled && y > 50) {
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStickyHeaderShrink);
  } else {
    initStickyHeaderShrink();
  }
})();
