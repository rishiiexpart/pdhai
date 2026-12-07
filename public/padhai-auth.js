const CONFIG_URL = "/api/auth/config";
let supabase = null;
let session = null;
let pendingReturn = "";
let mode = "login";
const el = (id) => document.getElementById(id);
const getStored = (key) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } };
const setStored = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

function buildModal() {
  if (el("padhai-auth-root")) return;
  const root = document.createElement("div");
  root.id = "padhai-auth-root";
  root.innerHTML = '<div class="padhai-auth-backdrop" id="padhai-auth-modal" hidden><section class="padhai-auth-card" role="dialog" aria-modal="true" aria-labelledby="padhai-auth-title"><div class="padhai-auth-head"><div><h2 id="padhai-auth-title">Welcome to PadhAI</h2><p class="padhai-auth-muted" id="padhai-auth-subtitle">Optional sign-in to sync your learning across devices.</p></div><button class="padhai-auth-close" id="padhai-auth-close" type="button" aria-label="Close">×</button></div><form id="padhai-auth-form"><label class="padhai-auth-field">Email address<input id="padhai-auth-email" type="email" autocomplete="email" required maxlength="254"></label><label class="padhai-auth-field">Password<input id="padhai-auth-password" type="password" autocomplete="current-password" required minlength="6" maxlength="128"></label><label class="padhai-auth-field" id="padhai-auth-confirm-wrap" hidden>Confirm password<input id="padhai-auth-confirm" type="password" autocomplete="new-password" minlength="6" maxlength="128"></label><button class="padhai-auth-primary" id="padhai-auth-submit" type="submit">Login</button></form><button class="padhai-auth-secondary" id="padhai-auth-google" type="button">Continue with Google</button><div class="padhai-auth-status" id="padhai-auth-status" role="status" aria-live="polite"></div><div><button class="padhai-auth-link" id="padhai-auth-toggle" type="button">Create account</button><button class="padhai-auth-link" id="padhai-auth-forgot" type="button">Forgot password?</button></div></section></div>';
  document.body.appendChild(root);
  el("padhai-auth-close").onclick = closeModal;
  el("padhai-auth-modal").addEventListener("click", (event) => { if (event.target === el("padhai-auth-modal")) closeModal(); });
  el("padhai-auth-toggle").onclick = () => setMode(mode === "login" ? "signup" : "login");
  el("padhai-auth-forgot").onclick = sendReset;
  el("padhai-auth-google").onclick = googleLogin;
  el("padhai-auth-form").onsubmit = submitAuth;
}

function setMode(next) {
  mode = next;
  const signup = mode === "signup";
  el("padhai-auth-title").textContent = signup ? "Create your account" : "Welcome to PadhAI";
  el("padhai-auth-subtitle").textContent = signup ? "Create a free account to keep your learning progress." : "Sign in to save your learning progress.";
  el("padhai-auth-submit").textContent = signup ? "Create account" : "Login";
  el("padhai-auth-confirm-wrap").hidden = !signup;
  el("padhai-auth-confirm").required = signup;
  el("padhai-auth-password").autocomplete = signup ? "new-password" : "current-password";
  el("padhai-auth-toggle").textContent = signup ? "Already have an account? Login" : "Create account";
  el("padhai-auth-forgot").hidden = signup;
  status("");
}
function status(message) { if (el("padhai-auth-status")) el("padhai-auth-status").textContent = message; }
function openModal(returnTo = "") { pendingReturn = returnTo; buildModal(); el("padhai-auth-modal").hidden = false; el("padhai-auth-email").focus({ preventScroll: true }); }
function closeModal() { if (el("padhai-auth-modal")) el("padhai-auth-modal").hidden = true; }
function goToReturn() {
  const params = new URL(location.href).searchParams;
  const target = pendingReturn || params.get("returnTo") || "";
  if (target.startsWith("/") && !target.startsWith("//")) {
    try { window.top.location.assign(target); } catch { location.assign(target); }
  }
}

async function submitAuth(event) {
  event.preventDefault();
  if (!supabase) return status("Student sign-in is not configured yet.");
  const email = el("padhai-auth-email").value.trim();
  const password = el("padhai-auth-password").value;
  const button = el("padhai-auth-submit");
  button.disabled = true;
  status("Please wait…");
  try {
    if (mode === "signup") {
      if (password !== el("padhai-auth-confirm").value) throw new Error("Passwords do not match.");
      const result = await supabase.auth.signUp({ email, password });
      if (result.error) throw result.error;
      if (!result.data.session) {
        status("Account created. Check your email to confirm it, then log in.");
        setMode("login");
        return;
      }
      session = result.data.session;
    } else {
      const result = await supabase.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      session = result.data.session;
    }
    await syncCloudData();
    closeModal();
    goToReturn();
    updateAccountButton();
    if (!pendingReturn) location.reload();
  } catch (error) {
    status(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
  } finally { button.disabled = false; }
}

async function googleLogin() {
  if (!supabase) return status("Student sign-in is not configured yet.");
  const params = new URL(location.href).searchParams;
  const target = pendingReturn || params.get("returnTo") || "";
  const redirect = new URL("/padhai.html", location.origin);
  if (target.startsWith("/") && !target.startsWith("//")) redirect.searchParams.set("returnTo", target);
  status("Opening Google sign-in…");
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirect.toString() } });
  if (error) status(error.message);
}

async function sendReset() {
  if (!supabase) return status("Student sign-in is not configured yet.");
  const email = el("padhai-auth-email").value.trim();
  if (!email) return status("Enter your email address first.");
  const redirectTo = new URL("/padhai.html?auth=recovery", location.origin).toString();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  status(error ? error.message : "Password reset email sent. Check your inbox.");
}

function mergeData(local, cloud) {
  if (Array.isArray(local) && Array.isArray(cloud)) {
    const merged = new Map();
    [...cloud, ...local].forEach((item) => merged.set(JSON.stringify(item), item));
    return [...merged.values()];
  }
  if (typeof local === "number" && typeof cloud === "number") return Math.max(local, cloud);
  if (local && cloud && typeof local === "object" && typeof cloud === "object" && !Array.isArray(local) && !Array.isArray(cloud)) {
    const result = { ...cloud };
    Object.keys(local).forEach((key) => { result[key] = key in result ? mergeData(local[key], result[key]) : local[key]; });
    return result;
  }
  return local ?? cloud;
}

async function syncCloudData() {
  if (!session?.access_token) return false;
  const profileKey = "padhai-student-profile-v1";
  const progressKey = "padhai-exam-progress-v1";
  const localProfile = getStored(profileKey);
  const localProgress = getStored(progressKey) || {};
  const headers = { authorization: "Bearer " + session.access_token, "content-type": "application/json" };
  try {
    const response = await fetch("/api/student/sync", { headers });
    if (!response.ok) { status("Signed in, but cloud sync is not ready yet. Your device data remains available."); return false; }
    const cloud = await response.json();
    const profile = localProfile || cloud.profile;
    const progress = mergeData(localProgress, cloud.progress || {});
    if (profile) setStored(profileKey, profile);
    setStored(progressKey, progress);
    const saved = await fetch("/api/student/sync", { method: "PUT", headers, body: JSON.stringify({ profile, progress }) });
    if (!saved.ok) { status("Signed in. Cloud sync could not finish; your device data remains available."); return false; }
    if (!localProfile && cloud.profile) location.reload();
    return true;
  } catch {
    status("Signed in. Cloud sync is temporarily unavailable; your device data remains available.");
    return false;
  }
}

let syncTimer = 0;
function scheduleCloudSync() {
  if (!session?.access_token) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void syncCloudData(), 900);
}

function updateAccountButton() {
  const header = el("hd");
  if (!header) return;
  let button = el("padhai-account");
  if (!button) {
    button = document.createElement("button");
    button.id = "padhai-account";
    button.type = "button";
    button.className = "pill";
    button.onclick = () => {
      const menu = el("padhai-more-menu"); if (menu) menu.hidden = true;
      session?.user ? signOutPrompt() : openModal();
    };
    const moreMenu = header.querySelector("#padhai-more-menu");
    if (moreMenu) moreMenu.appendChild(button);
  }
  const label = session?.user ? "My Account" : "Login";
  button.className = "more-menu-item";
  if (button.textContent !== label) button.textContent = label;
}
function restoreAccountLocalData() {
  const userId = session?.user?.id;
  if (!userId) return;
  const profileKey = "padhai-student-profile-v1";
  const progressKey = "padhai-exam-progress-v1";
  if (!getStored(profileKey)) {
    const saved = getStored("padhai-account-" + userId + "-profile");
    if (saved) setStored(profileKey, saved);
  }
  if (!getStored(progressKey)) {
    const saved = getStored("padhai-account-" + userId + "-progress");
    if (saved) setStored(progressKey, saved);
  }
}

function signOutPrompt() {
  const email = session?.user?.email || "Student";
  if (!window.confirm("Signed in as " + email + ". Sign out of PadhAI?")) return;
  void (async () => {
    const userId = session?.user?.id;
    if (userId) {
      const profile = getStored("padhai-student-profile-v1");
      const progress = getStored("padhai-exam-progress-v1");
      if (profile) setStored("padhai-account-" + userId + "-profile", profile);
      if (progress) setStored("padhai-account-" + userId + "-progress", progress);
    }
    await syncCloudData();
    try { localStorage.removeItem("padhai-student-profile-v1"); localStorage.removeItem("padhai-exam-progress-v1"); } catch {}
    await supabase.auth.signOut();
    session = null;
    updateAccountButton();
    location.reload();
  })();
}

// All existing learning features are available to guests. Authentication is optional.
async function init() {
  buildModal();
  const header = el("hd");
  if (header) new MutationObserver(updateAccountButton).observe(header, { childList: true, subtree: true });
  updateAccountButton();

  // Auth is optional. Static SPA fallbacks may return index.html for this API route,
  // so validate the response type and JSON shape before attempting to initialize Supabase.
  let config;
  try {
    const configResponse = await fetch(CONFIG_URL, { cache: "no-store" });
    const contentType = (configResponse.headers.get("content-type") || "").toLowerCase();
    if (!configResponse.ok || !contentType.includes("application/json")) {
      status("Guest mode is ready. Sign-in is temporarily unavailable.");
      window.PadhAIAuth = { open: openModal, sync: async () => false, getUser: () => null };
      return;
    }
    config = await configResponse.json();
  } catch {
    status("Guest mode is ready. Sign-in is temporarily unavailable.");
    window.PadhAIAuth = { open: openModal, sync: async () => false, getUser: () => null };
    return;
  }
  if (!config || typeof config.url !== "string" || typeof config.publishableKey !== "string" ||
      !/^https:\\/\\//i.test(config.url) || !config.publishableKey.trim()) {
    status("Guest mode is ready. Sign-in is temporarily unavailable.");
    window.PadhAIAuth = { open: openModal, sync: async () => false, getUser: () => null };
    return;
  }
  const module = await import("https://esm.sh/@supabase/supabase-js@2.119.2");
  supabase = module.createClient(config.url, config.publishableKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const current = await supabase.auth.getSession();
  session = current.data.session;
  restoreAccountLocalData();
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    session = nextSession;
    if (nextSession) restoreAccountLocalData();
    updateAccountButton();
    if (nextSession) void syncCloudData();
  });
  updateAccountButton();
  if (session) await syncCloudData();
      throw new Error("Auth config unavailable");
    }
    const config = await configResponse.json();
    if (!config.url || !config.publishableKey) throw new Error("Incomplete config");
    const module = await import("https://esm.sh/@supabase/supabase-js@2.119.2");
    supabase = module.createClient(config.url, config.publishableKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const current = await supabase.auth.getSession();
    session = current.data.session;
    restoreAccountLocalData();
    supabase.auth.onAuthStateChange((_event, nextSession) => {
      session = nextSession;
      restoreAccountLocalData();
      updateAccountButton();
    });
  } catch {
    status("Guest mode is ready. Sign-in is temporarily unavailable.");
    window.PadhAIAuth = { open: openModal, sync: async () => {}, getUser: () => null };
    return;
  }

  const params = new URL(location.href).searchParams;
  if (params.get("auth") === "login") openModal(params.get("returnTo") || "");
  if (params.get("auth") === "recovery") {
    setMode("login");
    el("padhai-auth-title").textContent = "Set a new password";
    el("padhai-auth-submit").textContent = "Update password";
    el("padhai-auth-confirm-wrap").hidden = false;
    el("padhai-auth-confirm").required = true;
    el("padhai-auth-form").onsubmit = async (event) => {
      event.preventDefault();
      const password = el("padhai-auth-password").value;
      if (password !== el("padhai-auth-confirm").value) return status("Passwords do not match.");
      const { error } = await supabase.auth.updateUser({ password });
      status(error ? error.message : "Password updated successfully.");
    };
    openModal();
  }
  if (session && params.has("returnTo")) goToReturn();

  const originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    originalSetItem.call(this, key, value);
    if (key === "padhai-student-profile-v1" || key === "padhai-exam-progress-v1") scheduleCloudSync();
  };
  window.PadhAIAuth = { open: openModal, sync: syncCloudData, getUser: () => session?.user || null };
}

void init().catch((error) => {
  console.error("[PadhAI auth]", error);
  status("Sign-in could not be initialized. Refresh and try again.");
});
