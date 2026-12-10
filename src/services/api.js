/* ============================================================================
 * SafeShelf — Centralized Axios HTTP Client (Phase 4)
 * Uses root-relative URLs so requests work identically behind Vite's /api dev
 * proxy and the Express production server across nested routes.
 * ============================================================================ */

import axios from 'axios';

export const AUTH_TOKEN_KEY = 'safeshelf_auth_token';

// Extracts the most informative error message from an Axios error or server JSON response
export function getApiErrorMessage(error, fallback = 'Request failed.') {
  const serverMsg = error && error.response && error.response.data && error.response.data.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) {
    return serverMsg;
  }
  if (error && error.response) {
    return fallback;
  }
  if (error && typeof error.normalizedMessage === 'string' && error.normalizedMessage.trim()) {
    return error.normalizedMessage;
  }
  return fallback;
}

// Shared Axios client using root-relative URLs so calls work via Vite proxy in dev and Express in prod
export const apiClient = axios.create({
  baseURL: '',
  timeout: 15000,
  headers: {
    Accept: 'application/json'
  }
});

// Request interceptor: attach JWT token from existing storage key and keep FormData boundary safe
apiClient.interceptors.request.use(
  (config) => {
    const nextConfig = config;
    nextConfig.headers = nextConfig.headers || {};

    if (!nextConfig.skipAuth && typeof localStorage !== 'undefined') {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      if (token && !nextConfig.headers.Authorization) {
        nextConfig.headers.Authorization = `Bearer ${token}`;
      }
    }

    // Never force JSON Content-Type when sending multipart FormData
    if (typeof FormData !== 'undefined' && nextConfig.data instanceof FormData) {
      delete nextConfig.headers['Content-Type'];
    }

    return nextConfig;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: normalize backend error message without auto-logging out on every failure
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error && typeof error === 'object') {
      const status = error.response ? error.response.status : undefined;
      const serverMsg = error.response && error.response.data && error.response.data.error;
      error.normalizedMessage = typeof serverMsg === 'string' && serverMsg.trim()
        ? serverMsg
        : (error.message || 'Unable to connect to the server.');
      error.isNetworkError = !error.response && error.code !== 'ERR_CANCELED';
      error.isUnauthorized = status === 401;
      error.isOffline = status === 503 || error.isNetworkError;
    }
    return Promise.reject(error);
  }
);

export async function fetchProductCatalog(params = {}) {
  const { data } = await apiClient.get('/api/products', {
    params,
    timeout: 3500,
    skipAuth: true
  });
  return data;
}

export async function uploadProductImage(file) {
  const formData = new FormData();
  formData.append('image', file);
  const { data } = await apiClient.post('/api/uploads/image', formData, {
    timeout: 20000
  });
  return data;
}

export async function previewShoppingCsv(file) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiClient.post('/api/shopping-import/preview', formData, {
    timeout: 15000
  });
  return data;
}

export default apiClient;
