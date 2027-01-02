/*
 * window-sky.js · the real-sky kit (windowsill)
 *
 * The sky over one window in kansas city, as data for your own pages and games. One plain
 * script with no dependencies: it sets window.WindowSky and asks for one file, data/now.json,
 * next to this script's own folder.
 *
 *   <script src="https://…/kit/window-sky.js"></script>
 *
 *   WindowSky.apply(document.body);
 *     sets --sky-top and --sky-bottom (#rrggbb) and --sky-brightness (0 to 1) on the element
 *     (or a selector's; with none, on <html>, so the whole page can use them), and data-day,
 *     data-snowing ("true" / "false"), data-phase ("night" / "twilight" / "day") and
 *     data-weather ("clear" "cloudy" "fog" "rain" "snow" "storm"; gone when there is none).
 *     apply(element, now) applies a reading you already have, at once.
 *
 *   const stop = WindowSky.watch((now) => { ... }, 5);
 *     calls back at once, then every 5 minutes (never more often, and not while the tab is
 *     hidden). now.changes lists what happened since the last call: 'visitor', 'snow-start',
 *     'snow-stop', 'sunrise', 'sunset', 'windy' (wind of 30 km/h or more).
 *
 *   WindowSky.get(url?) -> Promise of now. It never rejects.
 *   WindowSky.read(json, { at, since }) -> now, from a now.json you have (at: the moment to read
 *     it for, a Date or an ISO time; since: the last now, for changes).
 *   WindowSky.sun(at?) -> { altitude, azimuth, is_day, sunrise, sunset } over kansas city.
 *   WindowSky.model(altitude, cloudPercent?) -> { top, bottom, brightness }: the made-up sky.
 *
 * now is data/now.json plus:
 *   age_min       minutes since the reading (null: there is none)
 *   stale         true when the reading is over 45 minutes old, or there is none
 *   phase         'night' (the sun below -6 degrees), 'twilight' (below 0) or 'day'
 *   colours       'feed' (now.json's own) or 'model' (worked out here from the sun's height and
 *                 the cloud cover, when the reading is stale or did not load)
 *   weather_kind  'clear' 'cloudy' 'fog' 'rain' 'snow' 'storm', or null with no weather
 *   changes       what happened since the last reading (watch and read with since)
 * Once the kansas city day has turned since the reading, today is { visitors: 0, species: [] }:
 * nothing seen yet today. A stale reading has no weather and its sun is worked out for now; its
 * last_visitor stays (it has its own time). With no reading at all (none yet, or none has
 * loaded), generated, weather, last_visitor and today are null.
 *
 * The feed updates about every 15 minutes, with none from 3 to 5 am, and stops while the
 * computer at the window is off: the model covers those times.
 * Weather data by Open-Meteo.com (CC BY 4.0): credit them on your page too.
 * The live view is not part of the feed. No cookies, no storage, no other requests.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var LAT = 39.1;              // kansas city, as the feed works the sun out
  var LON = -94.58;
  var STALE_MIN = 45;          // a reading older than this is stale
  var EVERY_MIN = 5;           // read it at most this often
  var WINDY_KMH = 30;
  var CLOUD_KEEP_MIN = 360;    // a stale reading's cloud cover still helps the model this long
  var WAIT_MS = 15000;         // a read that takes longer than this has failed
  var HEX = /^#[0-9a-f]{6}$/i;
  var RAD = Math.PI / 180;

  /* ---- small helpers ---- */
  function num(x) {
    if (x === null || x === undefined || x === '' || typeof x === 'boolean') return null;
    var n = Number(x);
    return isFinite(n) ? n : null;
  }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function pmod(x, m) { return ((x % m) + m) % m; }
  function round1(x) { return Math.round(x * 10) / 10; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function copy(x) { return x === undefined ? null : JSON.parse(JSON.stringify(x)); }
  /** A Date, an ISO time or unix seconds / ms -> ms, or null. */
  function toMs(x) {
    if (x instanceof Date) return isFinite(x.getTime()) ? x.getTime() : null;
    if (typeof x === 'number') return isFinite(x) ? (x < 1e11 ? x * 1000 : x) : null;
    if (typeof x !== 'string' || !x.trim()) return null;
    var t = Date.parse(x.trim());
    return isFinite(t) ? t : null;
  }

  /* ---- kansas city time: UTC-5 from the second sunday in march to the first in november ---- */
  function sunday(year, month, n) {          // the n-th sunday of a month (month 0-11)
    return 1 + (7 - new Date(Date.UTC(year, month, 1)).getUTCDay()) % 7 + 7 * (n - 1);
  }
  function kcOffset(t) {                     // minutes from UTC at moment t (ms)
    var y = new Date(t).getUTCFullYear();
    var start = Date.UTC(y, 2, sunday(y, 2, 2), 8);
    var end = Date.UTC(y, 10, sunday(y, 10, 1), 7);
    return t >= start && t < end ? -300 : -360;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function kcISO(t) {                        // '2026-12-04T07:21:26-06:00', whole seconds
    var off = kcOffset(t);
    var d = new Date(Math.floor(t / 1000) * 1000 + off * 60000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) +
      '-' + pad(-off / 60) + ':00';
  }
  function kcDay(t) {                        // the kansas city calendar day of moment t: 20261204
    var d = new Date(t + kcOffset(t) * 60000);
    return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }

  /* ---- the sun (NOAA's solar calculator, as the feed's server works it out) ---- */
  function century(ts) { return (ts / 86400 + 2440587.5 - 2451545) / 36525; }

  function declEot(jc) {                     // [declination (deg), equation of time (min)]
    var meanLong = pmod(280.46646 + jc * (36000.76983 + jc * 0.0003032), 360);
    var meanAnom = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
    var eccent = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
    var m = meanAnom * RAD;
    var centre = Math.sin(m) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
      Math.sin(2 * m) * (0.019993 - 0.000101 * jc) + Math.sin(3 * m) * 0.000289;
    var omega = (125.04 - 1934.136 * jc) * RAD;
    var appLong = meanLong + centre - 0.00569 - 0.00478 * Math.sin(omega);
    var meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
    var obliq = meanObliq + 0.00256 * Math.cos(omega);
    var decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(appLong * RAD)) / RAD;
    var y = Math.pow(Math.tan(obliq * RAD / 2), 2);
    var l0 = meanLong * RAD;
    var eot = 4 / RAD * (y * Math.sin(2 * l0) - 2 * eccent * Math.sin(m) +
      4 * eccent * y * Math.sin(m) * Math.cos(2 * l0) - 0.5 * y * y * Math.sin(4 * l0) -
      1.25 * eccent * eccent * Math.sin(2 * m));
    return [decl, eot];
  }

  function refraction(alt) {                 // air lifts the sun a little near the horizon (deg)
    if (alt > 85) return 0;
    var t = Math.tan(alt * RAD);
    var arcsec = alt > 5 ? 58.1 / t - 0.07 / Math.pow(t, 3) + 0.000086 / Math.pow(t, 5)
      : alt > -0.575 ? 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)))
        : -20.772 / t;
    return arcsec / 3600;
  }

  function position(ts) {                    // [altitude without the air, azimuth] at unix ts
    var de = declEot(century(ts));
    var trueSolar = pmod(pmod(ts, 86400) / 60 + de[1] + 4 * LON, 1440);
    var hourAngle = trueSolar / 4 - 180;
    var lat = LAT * RAD;
    var decl = de[0] * RAD;
    var cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle * RAD);
    var zen = Math.acos(clamp(cosZen, -1, 1)) / RAD;
    var sinZen = Math.sin(zen * RAD);
    var az = 180;
    if (Math.abs(sinZen) >= 1e-9) {
      var cosAz = (Math.sin(lat) * Math.cos(zen * RAD) - Math.sin(decl)) / (Math.cos(lat) * sinZen);
      var a = Math.acos(clamp(cosAz, -1, 1)) / RAD;
      az = hourAngle > 0 ? pmod(a + 180, 360) : pmod(540 - a, 360);
    }
    return [90 - zen, az];
  }

  function sunTimes(t) {                     // sunrise and sunset of t's kansas city day
    var local = new Date(t + kcOffset(t) * 60000);
    var wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12);
    var noon = (wall - kcOffset(wall - kcOffset(t) * 60000) * 60000) / 1000;
    var dayStart = Math.floor(noon / 86400) * 86400;
    var at = function (ts, hourAngle) {
      return dayStart + (720 - 4 * (LON + hourAngle) - declEot(century(ts))[1]) * 60;
    };
    var noonTs = at(at(noon, 0), 0);
    var riseOrSet = function (sign) {
      var ts = noonTs;
      for (var i = 0; i < 3; i++) {
        var lat = LAT * RAD;
        var decl = declEot(century(ts))[0] * RAD;
        var cosHa = Math.cos(90.833 * RAD) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl);
        if (cosHa < -1 || cosHa > 1) return null;
        ts = at(ts, sign * Math.acos(cosHa) / RAD);
      }
      return kcISO(ts * 1000);
    };
    return { sunrise: riseOrSet(1), sunset: riseOrSet(-1) };
  }

  /** The sun over kansas city at a moment (a Date, an ISO time or ms; now when left out). */
  function sun(at) {
    var t = toMs(at);
    if (t === null) t = Date.now();
    var p = position(t / 1000);
    var times = sunTimes(t);
    return {
      altitude: round1(p[0] + refraction(p[0])),
      azimuth: round1(p[1]),
      is_day: p[0] > -0.833,
      sunrise: times.sunrise,
      sunset: times.sunset,
    };
  }

  /* ---- the made-up sky: clear and grey colours by the sun's height, greyer with cloud ---- */
  var ALTS = [-18, -12, -6, -2, 2, 8, 20, 60];
  var CLEAR_TOP = [[12, 16, 32], [16, 22, 46], [38, 52, 100], [70, 95, 150], [105, 140, 195], [100, 148, 210], [88, 140, 215], [75, 130, 215]];
  var CLEAR_BOTTOM = [[38, 34, 46], [44, 42, 70], [150, 100, 110], [238, 150, 100], [250, 190, 135], [215, 215, 220], [190, 210, 235], [175, 200, 235]];
  var GREY_TOP = [[26, 25, 30], [30, 30, 36], [55, 55, 62], [95, 97, 105], [140, 142, 150], [165, 168, 175], [182, 185, 191], [190, 193, 199]];
  var GREY_BOTTOM = [[55, 45, 42], [60, 50, 48], [95, 82, 80], [135, 128, 128], [165, 162, 165], [192, 194, 198], [206, 208, 212], [212, 214, 218]];

  function ramp(rows, alt) {
    var last = ALTS.length - 1;
    if (!(alt > ALTS[0])) return rows[0].slice();
    if (alt >= ALTS[last]) return rows[last].slice();
    var i = 1;
    while (alt > ALTS[i]) i++;
    var f = (alt - ALTS[i - 1]) / (ALTS[i] - ALTS[i - 1]);
    return [0, 1, 2].map(function (c) { return rows[i - 1][c] + (rows[i][c] - rows[i - 1][c]) * f; });
  }
  function mix(a, b, w) { return [0, 1, 2].map(function (c) { return a[c] * (1 - w) + b[c] * w; }); }
  function roundEven(x) {                    // like the server: a half goes to the even number
    var r = Math.round(x);
    return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
  }
  function hex(rgb) {
    return '#' + rgb.map(function (c) { return (256 + roundEven(clamp(c, 0, 255))).toString(16).slice(1); }).join('');
  }
  function rgbOf(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function brightnessOf(top, bottom) {
    var mid = mix(top, bottom, 0.5);
    return Math.round((0.2126 * mid[0] + 0.7152 * mid[1] + 0.0722 * mid[2]) / 255 * 100) / 100;
  }

  /** The sky made up from the sun's height (degrees) and the cloud cover (0-100; 30 when unknown). */
  function model(altitude, cloudPercent) {
    var alt = num(altitude);
    if (alt === null) alt = 0;
    var c = num(cloudPercent);
    var w = Math.pow(c === null ? 0.3 : clamp(c / 100, 0, 1), 1.4);
    var top = mix(ramp(CLEAR_TOP, alt), ramp(GREY_TOP, alt), w);
    var bottom = mix(ramp(CLEAR_BOTTOM, alt), ramp(GREY_BOTTOM, alt), w);
    return { top: hex(top), bottom: hex(bottom), brightness: brightnessOf(top, bottom) };
  }

  /* ---- reading a now.json ---- */
  function weatherKind(w) {                  // the same table as the site's weather sprite
    if (!w) return null;
    if (w.snowing === true) return 'snow';
    var c = num(w.code);
    c = c === null ? NaN : Math.round(c);
    if (c === 0 || c === 1) return 'clear';
    if (c === 45 || c === 48) return 'fog';
    if (c >= 95 && c <= 99) return 'storm';
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
    return 'cloudy';
  }

  function changes(a, b) {                   // what happened between reading a and reading b
    var out = [];
    if (!isObj(a) || !isObj(b)) return out;
    var ta = a.last_visitor ? toMs(a.last_visitor.ts) : null;
    var tb = b.last_visitor ? toMs(b.last_visitor.ts) : null;
    var ga = toMs(a.generated);
    var gb = toMs(b.generated);
    var countUp = a.today && b.today && ga !== null && gb !== null && kcDay(ga) === kcDay(gb) &&
      num(b.today.visitors) > num(a.today.visitors);
    if ((tb !== null && (ta === null ? ga !== null : tb > ta)) || countUp) out.push('visitor');
    var wa = a.weather;
    var wb = b.weather;
    if (wa && wb && typeof wa.snowing === 'boolean' && typeof wb.snowing === 'boolean' && wa.snowing !== wb.snowing) {
      out.push(wb.snowing ? 'snow-start' : 'snow-stop');
    }
    if (a.sun && b.sun && typeof a.sun.is_day === 'boolean' && typeof b.sun.is_day === 'boolean' &&
        a.sun.is_day !== b.sun.is_day) {
      out.push(b.sun.is_day ? 'sunrise' : 'sunset');
    }
    var ka = wa ? num(wa.wind_kmh) : null;
    var kb = wb ? num(wb.wind_kmh) : null;
    if (ka !== null && kb !== null && ka < WINDY_KMH && kb >= WINDY_KMH) out.push('windy');
    return out;
  }

  /** now from a now.json (or null: no reading), read for the moment opts.at (default: now). */
  function read(json, opts) {
    opts = opts || {};
    var t = toMs(opts.at);
    if (t === null) t = Date.now();
    var file = isObj(json) ? copy(json) : null;
    var gen = file ? toMs(file.generated) : null;
    if (gen === null) file = null;
    var age = file ? Math.max(0, Math.floor((t - gen) / 60000)) : null;
    var stale = !file || age > STALE_MIN;
    var w = file && isObj(file.weather) ? file.weather : null;
    var weather = stale ? null : w;

    var fs = file && isObj(file.sun) ? file.sun : null;
    var s;
    if (!stale && fs && num(fs.altitude) !== null && num(fs.azimuth) !== null && typeof fs.is_day === 'boolean') {
      var times = typeof fs.sunrise === 'string' && typeof fs.sunset === 'string' ? fs : sunTimes(t);
      s = { altitude: num(fs.altitude), azimuth: num(fs.azimuth), is_day: fs.is_day, sunrise: times.sunrise, sunset: times.sunset };
    } else {
      s = sun(t);
    }

    var fk = file && isObj(file.sky) ? file.sky : null;
    var feed = !stale && fk && HEX.test(fk.top) && HEX.test(fk.bottom);
    var sky;
    if (feed) {
      var b = num(fk.brightness);
      sky = {
        top: fk.top.toLowerCase(),
        bottom: fk.bottom.toLowerCase(),
        brightness: b !== null && b >= 0 && b <= 1 ? b : brightnessOf(rgbOf(fk.top), rgbOf(fk.bottom)),
      };
    } else {
      var cloud = weather ? num(weather.cloud_cover) : w && age <= CLOUD_KEEP_MIN ? num(w.cloud_cover) : null;
      sky = model(s.altitude, cloud);
    }

    // today: the reading's own while its kansas city day lasts (or while the clock is behind
    // it); once the day has turned, nothing seen yet today. null only with no reading
    var today = null;
    if (file) {
      var td = kcDay(gen) >= kcDay(t) && isObj(file.today) ? file.today : null;
      today = td ? { visitors: num(td.visitors) || 0, species: Array.isArray(td.species) ? td.species : [] }
        : { visitors: 0, species: [] };
    }
    var now = {
      generated: file ? file.generated : null,
      demo: !!(file && file.demo === true),
      sky: sky,
      sun: s,
      weather: weather,
      last_visitor: file && isObj(file.last_visitor) ? file.last_visitor : null,
      today: today,
      age_min: age,
      stale: stale,
      phase: s.altitude < -6 ? 'night' : s.altitude < 0 ? 'twilight' : 'day',
      colours: feed ? 'feed' : 'model',
      weather_kind: weatherKind(weather),
      changes: [],
    };
    now.changes = changes(opts.since, now);
    return now;
  }

  /* ---- the file: next to this script's folder, unless you name one ---- */
  var DEFAULT_URL = (function () {
    try {
      if (typeof document === 'undefined') return null;
      var s = document.currentScript;
      if (!s || !/window-sky/.test(s.src || '')) s = document.querySelector('script[src*="window-sky"]');
      return s && s.src ? new URL('../data/now.json', s.src).href : null;
    } catch (err) {
      return null;
    }
  })();

  function resolve(url) {
    if (!url) return DEFAULT_URL;
    try {
      var base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : undefined;
      return new URL(String(url), base).href;
    } catch (err) {
      return null;
    }
  }

  var lastGood = {};                         // url -> the last now.json that loaded

  function fetchNow(url) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, WAIT_MS) : 0;
    return fetch(url, { cache: 'no-cache', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
      .then(function (res) {
        if (res.status === 404) return null;            // no reading yet
        if (!res.ok) throw new Error('now.json: ' + res.status);
        return res.json().then(function (data) {
          if (!isObj(data)) throw new Error('now.json: not a reading');
          return data;
        });
      })
      .then(function (data) {
        clearTimeout(timer);
        return data;
      }, function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  function load(url, since) {
    var u = resolve(url);
    var safeRead = function (json) {
      try {
        return read(json, { since: since });
      } catch (err) {
        return read(null);
      }
    };
    if (!u || typeof fetch !== 'function') return Promise.resolve(safeRead(null));
    return fetchNow(u).then(function (data) {
      if (data) lastGood[u] = data;
      else delete lastGood[u];
      return safeRead(data);
    }, function () {
      return safeRead(lastGood[u] || null);         // offline: the last reading, older now
    });
  }

  /** now, from the file next to this script (or url). Never rejects. */
  function get(url) {
    return load(url, null);
  }

  /** Puts now's colours and words on an element (default: <html>). */
  function apply(target, now) {
    var node = null;
    try {
      node = typeof target === 'string' ? document.querySelector(target)
        : target || (typeof document !== 'undefined' ? document.documentElement : null);
    } catch (err) {
      node = null;
    }
    var put = function (n) {
      try {
        if (node && node.style && n) {
          node.style.setProperty('--sky-top', n.sky.top);
          node.style.setProperty('--sky-bottom', n.sky.bottom);
          node.style.setProperty('--sky-brightness', String(n.sky.brightness));
          node.setAttribute('data-day', String(!!n.sun.is_day));
          node.setAttribute('data-snowing', String(!!(n.weather && n.weather.snowing === true)));
          node.setAttribute('data-phase', n.phase);
          if (n.weather_kind) node.setAttribute('data-weather', n.weather_kind);
          else node.removeAttribute('data-weather');
        }
      } catch (err) {
        /* an element that takes no styles: nothing to paint */
      }
      return n;
    };
    if (isObj(now)) return Promise.resolve(put(now.phase && isObj(now.sky) ? now : read(now)));
    return get().then(put);
  }

  /** Calls cb(now) at once, then every `minutes` (5 at least). Returns stop(). */
  function watch(cb, minutes, url) {
    if (typeof cb !== 'function') return function () {};
    var every = Math.max(EVERY_MIN, num(minutes) || EVERY_MIN) * 60000;
    var last = null;
    var readAt = 0;
    var busy = false;
    var stopped = false;
    var hidden = function () { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; };
    var tick = function (first) {
      if (stopped || busy) return;
      if (!first && (hidden() || Date.now() - readAt < every)) return;
      busy = true;
      readAt = Date.now();
      load(url, last).then(function (now) {
        busy = false;
        if (stopped) return;
        last = now;
        try {
          cb(now);
        } catch (err) {
          setTimeout(function () { throw err; });   // shows in the console; the watch goes on
        }
      });
    };
    var timer = setInterval(tick, 30000);
    var onShow = function () { tick(false); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onShow);
    tick(true);
    return function stop() {
      stopped = true;
      clearInterval(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onShow);
    };
  }

  root.WindowSky = {
    version: VERSION,
    get: get,
    apply: apply,
    watch: watch,
    read: read,
    sun: sun,
    model: model,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
