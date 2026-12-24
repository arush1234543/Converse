import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  withCredentials: true, // sends the refresh cookie
});

// The access token is kept in memory only; the refresh token is an httpOnly
// cookie that scripts can't read.
let accessToken = null;
let onSessionEnd = () => {};
let refreshing = null;

export const getAccessToken = () => accessToken;
export const setAccessToken = (token) => {
  accessToken = token;
};
export const setSessionEndHandler = (handler) => {
  onSessionEnd = handler;
};

// Web Locks make tabs take turns, so two don't rotate the same cookie at once.
const withTabLock = (task) =>
  navigator.locks ? navigator.locks.request("converse-refresh", task) : task();

// The user id inside a token.
const subjectOf = (token) =>
  JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))
    .sub;

export const refreshAccessToken = () => {
  refreshing ??= withTabLock(async () => {
    const { data } = await api.post("/auth/refresh-token");
    // Another tab signed in as someone else (the cookie is shared): reload, so
    // this tab never acts as one account while showing another.
    if (accessToken && subjectOf(data.accessToken) !== subjectOf(accessToken)) {
      window.location.reload();
      return new Promise(() => {}); // the page is going away
    }
    accessToken = data.accessToken;
    return accessToken;
  })
    .catch((error) => {
      if (error.response?.status === 401) onSessionEnd();
      throw error;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
};

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// Retries once when the 15-minute access token has expired, and turns server
// errors into readable messages.
api.interceptors.response.use(undefined, async (error) => {
  const { config, response } = error;

  if (
    response?.status === 401 &&
    !config.url.startsWith("/auth/") &&
    !config.retried
  ) {
    config.retried = true;
    await refreshAccessToken();
    return api(config);
  }

  error.message =
    response?.data?.message ??
    (response
      ? "Something went wrong. Please try again."
      : "Can't reach the server. Check your connection.");
  throw error;
});
