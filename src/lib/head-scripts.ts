/**
 * Scripts inline anciennement présents dans index.html.
 * Ils doivent s'exécuter AVANT le rendu React (préchargement LCP + thème sans flash).
 *
 * IMPORTANT : aucune URL de projet ni clé anon codée en dur — sinon les remix
 * lisent les réglages de la boutique source.
 */

export const OWN_BACKEND_URL: string =
  (import.meta as unknown as { env?: Record<string, string> })?.env?.["VITE_SUPABASE_URL"] || "";

const OWN_ANON_KEY: string =
  (import.meta as unknown as { env?: Record<string, string> })?.env?.["VITE_SUPABASE_PUBLISHABLE_KEY"] || "";

export const preconnectSupabaseScript = `
(function(){
  var SUPA_BASE = ${JSON.stringify(OWN_BACKEND_URL)};
  var ANON = ${JSON.stringify(OWN_ANON_KEY)};
  if (!SUPA_BASE || !ANON) return;
  var OWN_HOST = '';
  try { OWN_HOST = new URL(SUPA_BASE).host.toLowerCase(); } catch(e){ return; }

  var IS_DISCORD = false;
  try {
    var params = new URLSearchParams(location.search);
    var host = location.hostname;
    var isLovablePreview = params.has('__lovable_token') || host === 'lovableproject.com' || /\\.lovableproject\\.com$/.test(host) || host === 'lovableproject-dev.com' || /\\.lovableproject-dev\\.com$/.test(host) || /^id-preview--/.test(host) || /^preview--/.test(host);
    var hasDiscordParams = ['instance_id', 'channel_id', 'guild_id', 'launch_id', 'platform'].some(function(k){ return params.has(k); });
    var hasDiscordHost = false;
    try { hasDiscordHost = document.referrer && /(^|\\.)discord(app)?\\.com$/i.test(new URL(document.referrer).hostname); } catch(e){}
    try {
      var origins = location.ancestorOrigins;
      if (origins) for (var i = 0; i < origins.length; i++) hasDiscordHost = hasDiscordHost || /(^|\\.)discord(app)?\\.com$/i.test(new URL(String(origins[i])).hostname);
    } catch(e){}
    IS_DISCORD = params.has('frame_id') && (isLovablePreview ? (hasDiscordParams || hasDiscordHost) : true);
  } catch(e){}
  var SUPA = IS_DISCORD ? (location.origin + '/.proxy/supabase') : SUPA_BASE;

  function isForeign(url){
    if (!url || typeof url !== 'string') return false;
    if (url.indexOf('/defaults/hero-banner') !== -1) return true;
    var h = '';
    try { h = new URL(url, location.origin).host.toLowerCase(); } catch(e){ return false; }
    if (!h) return false;
    if (!(/\\.supabase\\.co$/.test(h) || /\\.supabase\\.in$/.test(h))) return false;
    return h !== OWN_HOST;
  }
  function sanitize(s){
    if (!s || typeof s !== 'object') return s;
    if (isForeign(s.banner_url)) s.banner_url = null;
    if (isForeign(s.pwa_icon_url)) s.pwa_icon_url = null;
    if (Array.isArray(s.banner_videos)) s.banner_videos = s.banner_videos.filter(function(u){ return u && !isForeign(u); });
    return s;
  }
  function rewriteMedia(url){
    if (!url || !IS_DISCORD) return url;
    try {
      var u = new URL(url);
      if (u.host.toLowerCase() === OWN_HOST) {
        return location.origin + '/.proxy/supabase' + u.pathname + u.search + u.hash;
      }
    } catch(e){}
    return url;
  }
  var head = document.head;
  function preload(url, as){
    if (!url || isForeign(url)) return;
    var l = document.createElement('link');
    l.rel = 'preload'; l.as = as; l.href = url;
    l.setAttribute('fetchpriority', 'high');
    if (as === 'video') l.setAttribute('type', /\\.webm($|\\?)/i.test(url) ? 'video/webm' : 'video/mp4');
    head.appendChild(l);
  }
  function preloadFromSettings(s){
    if (!s) return;
    var v = s.updated_at ? '?v=' + encodeURIComponent(s.updated_at) : '';
    if (s.banner_url && !isForeign(s.banner_url)) preload(rewriteMedia(s.banner_url + v), 'image');
  }
  try {
    var raw = localStorage.getItem('site_settings_cache');
    if (raw) {
      var cached = sanitize(JSON.parse(raw));
      try { localStorage.setItem('site_settings_cache', JSON.stringify(cached)); } catch(e){}
      preloadFromSettings(cached);
    }
  } catch(e){}
  try {
    var p = fetch(SUPA + '/rest/v1/site_settings?id=eq.1&select=site_title,site_slogan,banner_url,banner_videos,pwa_icon_url,updated_at,default_view_mode,home_layout', {
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, Accept: 'application/vnd.pgrst.object+json' },
      credentials: 'omit'
    }).then(function(r){ return r.ok ? r.json() : null; }).then(function(s){
      if (!s) return null;
      s = sanitize(s);
      try {
        var prevRaw = localStorage.getItem('site_settings_cache');
        var prev = prevRaw ? sanitize(JSON.parse(prevRaw)) : {};
        localStorage.setItem('site_settings_cache', JSON.stringify(Object.assign({}, prev, s)));
      } catch(e){}
      preloadFromSettings(s);
      try { window.dispatchEvent(new Event('site-settings-cache-updated')); } catch(e){}
      return s;
    }).catch(function(){ return null; });
    window.__siteSettingsPromise__ = p;
  } catch(e){}
})();
`;


export const themeBootstrapScript = `
(function(){
  try {
    var v = localStorage.getItem('pmv2_active_theme');
    if (!v) {
      var ur = localStorage.getItem('plugs_market_user');
      if (ur) { try { v = (JSON.parse(ur) || {}).ui_skin; } catch(e){} }
    }
    if (v === 'neon' || v === 'minimal' || v === 'default') {
      var slug = v === 'default' ? 'neon' : v;
      document.documentElement.setAttribute('data-theme', slug);
    }
  } catch(e){}
})();
(function(){
  try {
    var raw = localStorage.getItem('theme_settings_cache');
    if (!raw) return;
    var t = JSON.parse(raw);
    var map = {
      background: '--background', foreground: '--foreground',
      primary_color: '--primary', primary_foreground: '--primary-foreground',
      secondary: '--secondary', accent: '--accent',
      muted: '--muted', muted_foreground: '--muted-foreground',
      border: '--border', glow_violet: '--glow-violet', glow_blue: '--glow-blue',
      gradient_from: '--gradient-from', gradient_to: '--gradient-to'
    };
    var s = document.documentElement.style;
    Object.keys(map).forEach(function(k){ if (t[k]) s.setProperty(map[k], t[k]); });
    if (t.primary_color) s.setProperty('--ring', t.primary_color);
  } catch(e){}
})();
`;
