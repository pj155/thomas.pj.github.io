import axios from 'axios';
import { supabase } from './supabase';

const http = axios.create({
  baseURL: `${(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')}/api`,
  timeout: 30_000,
});

http.interceptors.request.use(async (request) => {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (token) request.headers.Authorization = `Bearer ${token}`;
  return request;
});

export class ApiError extends Error {
  constructor(message, { status = null, code = 'error' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function toApiError(err) {
  if (err instanceof ApiError) return err;
  const res = err?.response;
  if (res?.data?.error?.message) {
    return new ApiError(res.data.error.message, { status: res.status, code: res.data.error.code });
  }
  if (res) return new ApiError(`The server returned an error (${res.status}).`, { status: res.status });
  if (err?.code === 'ECONNABORTED') return new ApiError('The request timed out. Please try again.', { code: 'timeout' });
  return new ApiError('Could not reach the Convoy server.', { code: 'network' });
}

const unwrap = (promise) =>
  promise.then(
    (res) => res.data,
    (err) => {
      throw toApiError(err);
    },
  );

export const api = {
  listGenerations: () => unwrap(http.get('/generations')).then((d) => d.generations),
  createGeneration: (body) => unwrap(http.post('/generations', body)).then((d) => d.generation),
  getGeneration: (id) => unwrap(http.get(`/generations/${id}`)),
  draftFilm: (id) => unwrap(http.post(`/films/${id}/draft`)),
  generateFilm: (id) => unwrap(http.post(`/films/${id}/generate`)).then((d) => d.generation),
  cancelGeneration: (id) => unwrap(http.post(`/generations/${id}/cancel`)).then((d) => d.generation),
};
