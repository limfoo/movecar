addEventListener('fetch', event => {
  event.respondWith(handleRequest(event.request))
})

const CONFIG = { KV_TTL: 3600 }
const DEFAULT_PROFILE = 'him'
const ACTIVE_PROFILE_KEY = 'active_profile'

function getProfiles() {
  return {
    him: {
      key: 'him',
      phone: typeof PHONE_NUMBER_HIM !== 'undefined'
        ? PHONE_NUMBER_HIM
        : (typeof PHONE_NUMBER !== 'undefined' ? PHONE_NUMBER : ''),
      barkUrl: typeof BARK_URL_HIM !== 'undefined'
        ? BARK_URL_HIM
        : (typeof BARK_URL !== 'undefined' ? BARK_URL : ''),
      themeColor: '#121a2f',
      colors: {
        accent: '#1d4ed8',
        accentDark: '#0f172a',
        success: '#059669',
        warn: '#b45309',
        danger: '#dc2626',
        bodyGlowStart: 'rgba(59, 130, 246, 0.18)',
        bodyGlowEnd: 'rgba(16, 185, 129, 0.14)',
        bodyBgStart: '#eef2f8',
        bodyBgMid: '#f8fafc',
        bodyBgEnd: '#eef3f8',
        bodyBlobTop: 'rgba(37, 99, 235, 0.12)',
        bodyBlobBottom: 'rgba(16, 185, 129, 0.10)',
        headerBgStart: '#dbeafe',
        headerBgEnd: '#ecfeff',
        headerGlow: 'rgba(29, 78, 216, 0.12)',
        tagBg: '#eff6ff',
        tagText: '#1e3a8a',
        tagBorder: 'rgba(59, 130, 246, 0.12)',
        mapPrimary: '#1677ff',
        mapSecondary: '#111827',
        retryBg: '#fff7ed',
        retryText: '#9a3412',
        phoneBg: '#111827',
        phoneShadow: 'rgba(15, 23, 42, 0.18)',
        modalIconBg: '#eff6ff',
        infoItemBg: 'rgba(248, 250, 252, 0.92)',
        ownerMapBg: '#f8fafc'
      },
      copy: {
        mainLead: '直接一点，清楚一点，尽快解决。',
        heroNote: '共享位置后，对方会更快确认你在现场',
        successPillPrimary: '提醒已发出',
        successPillSecondary: '状态会自动更新',
        ownerSubtitle: '对方正在等你的反馈。确认后，系统会立刻通知对方你已看到消息。',
        ownerInfoPrimaryTitle: '尽快确认',
        ownerInfoPrimaryBody: '对方很可能就在附近等处理结果。',
        ownerInfoSecondaryTitle: '可选共享位置',
        ownerInfoSecondaryBody: '授权后，对方会知道你正在赶来。'
      }
    },
    her: {
      key: 'her',
      phone: typeof PHONE_NUMBER_HER !== 'undefined' ? PHONE_NUMBER_HER : '',
      barkUrl: typeof BARK_URL_HER !== 'undefined' ? BARK_URL_HER : '',
      themeColor: '#b83280',
      colors: {
        accent: '#db2777',
        accentDark: '#831843',
        success: '#db2777',
        warn: '#c2410c',
        danger: '#be185d',
        bodyGlowStart: 'rgba(244, 114, 182, 0.24)',
        bodyGlowEnd: 'rgba(251, 207, 232, 0.28)',
        bodyBgStart: '#fff1f7',
        bodyBgMid: '#fff8fb',
        bodyBgEnd: '#fdf2f8',
        bodyBlobTop: 'rgba(236, 72, 153, 0.16)',
        bodyBlobBottom: 'rgba(244, 114, 182, 0.14)',
        headerBgStart: '#ffe4ef',
        headerBgEnd: '#fff1f7',
        headerGlow: 'rgba(236, 72, 153, 0.14)',
        tagBg: '#fdf2f8',
        tagText: '#9d174d',
        tagBorder: 'rgba(244, 114, 182, 0.18)',
        mapPrimary: '#ec4899',
        mapSecondary: '#831843',
        retryBg: '#fff1f7',
        retryText: '#9d174d',
        phoneBg: '#831843',
        phoneShadow: 'rgba(131, 24, 67, 0.22)',
        modalIconBg: '#fdf2f8',
        infoItemBg: 'rgba(255, 244, 248, 0.96)',
        ownerMapBg: '#fff7fb'
      },
      copy: {
        mainLead: '轻轻提醒一下，把事情温柔解决。',
        heroNote: '共享位置后，对方会更快找到你',
        successPillPrimary: '提醒已经送达',
        successPillSecondary: '页面会自动更新',
        ownerSubtitle: '对方正在等你的反馈。确认后，系统会马上告诉对方你已经看到消息。',
        ownerInfoPrimaryTitle: '尽快回应一下',
        ownerInfoPrimaryBody: '对方多半就在附近，正在等你的答复。',
        ownerInfoSecondaryTitle: '位置可以共享',
        ownerInfoSecondaryBody: '如果你愿意授权，对方会知道你正在过来。'
      }
    }
  }
}

function getProfileConfig(profileKey) {
  const profiles = getProfiles()
  return profiles[profileKey] || profiles[DEFAULT_PROFILE]
}

async function getActiveProfileKey() {
  const active = await MOVE_CAR_STATUS.get(ACTIVE_PROFILE_KEY)
  return getProfileConfig(active).key
}

function getProfileKeyFromUrl(url) {
  return getProfileConfig(url.searchParams.get('profile')).key
}

function getStorageKey(profileKey, key) {
  return `${profileKey}:${key}`
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

async function handleAdminSwitch(url) {
  const requestedProfile = getProfileConfig(url.searchParams.get('profile')).key
  const providedKey = url.searchParams.get('key') || ''
  const expectedKey = typeof ADMIN_SWITCH_KEY !== 'undefined' ? ADMIN_SWITCH_KEY : ''

  if (!expectedKey) {
    return json({ success: false, error: 'ADMIN_SWITCH_KEY 未配置' }, 500)
  }

  if (providedKey !== expectedKey) {
    return json({ success: false, error: '无效密钥' }, 403)
  }

  await MOVE_CAR_STATUS.put(ACTIVE_PROFILE_KEY, requestedProfile)
  return json({ success: true, activeProfile: requestedProfile })
}

async function handleRequest(request) {
  const url = new URL(request.url)
  const path = url.pathname

  if (path === '/admin/switch') {
    return handleAdminSwitch(url)
  }

  if (path === '/api/notify' && request.method === 'POST') {
    return handleNotify(request, url, getProfileKeyFromUrl(url));
  }

  if (path === '/api/get-location') {
    return handleGetLocation(getProfileKeyFromUrl(url));
  }

  if (path === '/api/owner-confirm' && request.method === 'POST') {
    return handleOwnerConfirmAction(request, getProfileKeyFromUrl(url));
  }

  if (path === '/api/check-status') {
    const profileKey = getProfileKeyFromUrl(url);
    const status = await MOVE_CAR_STATUS.get(getStorageKey(profileKey, 'notify_status'));
    const ownerLocation = await MOVE_CAR_STATUS.get(getStorageKey(profileKey, 'owner_location'));
    const notifiedAt = await MOVE_CAR_STATUS.get(getStorageKey(profileKey, 'notified_at'));
    const lastReminderAt = await MOVE_CAR_STATUS.get(getStorageKey(profileKey, 'last_reminder_at'));
    return json({
      status: status || 'waiting',
      ownerLocation: ownerLocation ? JSON.parse(ownerLocation) : null,
      notifiedAt: notifiedAt ? Number(notifiedAt) : null,
      lastReminderAt: lastReminderAt ? Number(lastReminderAt) : null
    });
  }

  if (path === '/owner-confirm') {
    return renderOwnerPage(getProfileConfig(getProfileKeyFromUrl(url)));
  }

  const activeProfileKey = await getActiveProfileKey()
  return renderMainPage(url.origin, getProfileConfig(activeProfileKey));
}

// WGS-84 转 GCJ-02 (中国国测局坐标系)
function wgs84ToGcj02(lat, lng) {
  const a = 6378245.0;
  const ee = 0.00669342162296594323;

  if (outOfChina(lat, lng)) return { lat, lng };

  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = lat / 180.0 * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI);
  dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * Math.PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

function outOfChina(lat, lng) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
  ret += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
  return ret;
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
  ret += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
  return ret;
}

function generateMapUrls(lat, lng) {
  const gcj = wgs84ToGcj02(lat, lng);
  return {
    amapUrl: `https://uri.amap.com/marker?position=${gcj.lng},${gcj.lat}&name=位置`,
    appleUrl: `https://maps.apple.com/?ll=${gcj.lat},${gcj.lng}&q=位置`
  };
}

async function handleNotify(request, url, profileKey) {
  try {
    const profile = getProfileConfig(profileKey)
    const body = await request.json();
    const message = body.message || '车旁有人等待';
    const location = body.location || null;
    const delayed = body.delayed || false;
    const isRetry = body.isRetry === true;
    const now = Date.now();

    const confirmUrl = encodeURIComponent(`${url.origin}/owner-confirm?profile=${profile.key}`);

    let notifyBody = '🚗 挪车请求';
    if (message) notifyBody += `\\n💬 留言: ${message}`;

    if (location && location.lat && location.lng) {
      const urls = generateMapUrls(location.lat, location.lng);
      notifyBody += '\\n📍 已附带位置信息，点击查看';

      await MOVE_CAR_STATUS.put(getStorageKey(profile.key, 'requester_location'), JSON.stringify({
        lat: location.lat,
        lng: location.lng,
        ...urls
      }), { expirationTtl: CONFIG.KV_TTL });
    } else {
      notifyBody += '\\n⚠️ 未提供位置信息';
    }

    if (!isRetry) {
      await MOVE_CAR_STATUS.put(getStorageKey(profile.key, 'notified_at'), String(now), { expirationTtl: 600 });
      await MOVE_CAR_STATUS.delete(getStorageKey(profile.key, 'owner_location'));
    }
    await MOVE_CAR_STATUS.put(getStorageKey(profile.key, 'last_reminder_at'), String(now), { expirationTtl: 600 });
    await MOVE_CAR_STATUS.put(getStorageKey(profile.key, 'notify_status'), 'waiting', { expirationTtl: 600 });

    if (delayed) {
      await new Promise(resolve => setTimeout(resolve, 30000));
    }

    if (!profile.barkUrl) {
      throw new Error(`未配置 ${profile.key} 的 Bark URL`);
    }

    const barkApiUrl = `${profile.barkUrl}/挪车请求/${encodeURIComponent(notifyBody)}?group=MoveCar&level=critical&call=1&sound=minuet&icon=https://cdn-icons-png.flaticon.com/512/741/741407.png&url=${confirmUrl}`;

    const barkResponse = await fetch(barkApiUrl);
    if (!barkResponse.ok) throw new Error('Bark API Error');

    return json({ success: true, profile: profile.key });
  } catch (error) {
    return json({ success: false, error: error.message }, 500);
  }
}

async function handleGetLocation(profileKey) {
  const data = await MOVE_CAR_STATUS.get(getStorageKey(profileKey, 'requester_location'));
  if (data) {
    return new Response(data, { headers: { 'Content-Type': 'application/json' } });
  }
  return json({ error: 'No location' }, 404);
}

async function handleOwnerConfirmAction(request, profileKey) {
  try {
    const body = await request.json();
    const ownerLocation = body.location || null;

    if (ownerLocation) {
      const urls = generateMapUrls(ownerLocation.lat, ownerLocation.lng);
      await MOVE_CAR_STATUS.put(getStorageKey(profileKey, 'owner_location'), JSON.stringify({
        lat: ownerLocation.lat,
        lng: ownerLocation.lng,
        ...urls,
        timestamp: Date.now()
      }), { expirationTtl: CONFIG.KV_TTL });
    }

    await MOVE_CAR_STATUS.put(getStorageKey(profileKey, 'notify_status'), 'confirmed', { expirationTtl: 600 });
    return json({ success: true, profile: profileKey });
  } catch (error) {
    await MOVE_CAR_STATUS.put(getStorageKey(profileKey, 'notify_status'), 'confirmed', { expirationTtl: 600 });
    return json({ success: true, profile: profileKey });
  }
}

function renderMainPage(origin, profile) {
  const phone = profile.phone || '';
  const c = profile.colors;
  const copy = profile.copy;

  const html = `
  <!DOCTYPE html>
  <html lang="zh-CN">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="${profile.themeColor}">
    <title>通知车主挪车</title>
    <style>
      :root {
        --sat: env(safe-area-inset-top, 0px);
        --sar: env(safe-area-inset-right, 0px);
        --sab: env(safe-area-inset-bottom, 0px);
        --sal: env(safe-area-inset-left, 0px);
        --panel: rgba(255, 255, 255, 0.82);
        --panel-strong: rgba(255, 255, 255, 0.94);
        --text: #0f172a;
        --muted: #64748b;
        --line: rgba(148, 163, 184, 0.18);
        --accent: ${c.accent};
        --accent-dark: ${c.accentDark};
        --success: ${c.success};
        --warn: ${c.warn};
        --danger: ${c.danger};
        --shadow: 0 24px 60px rgba(15, 23, 42, 0.14);
      }
      * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; margin: 0; padding: 0; }
      html {
        font-size: 16px;
        -webkit-text-size-adjust: 100%;
      }
      html, body { height: 100%; }
      body {
        font-family: "Avenir Next", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
        color: var(--text);
        background:
          radial-gradient(circle at top left, ${c.bodyGlowStart}, transparent 28%),
          radial-gradient(circle at top right, ${c.bodyGlowEnd}, transparent 24%),
          linear-gradient(180deg, ${c.bodyBgStart} 0%, ${c.bodyBgMid} 38%, ${c.bodyBgEnd} 100%);
        min-height: 100vh;
        min-height: -webkit-fill-available;
        padding: clamp(16px, 4vw, 24px);
        padding-top: calc(clamp(16px, 4vw, 24px) + var(--sat));
        padding-bottom: calc(clamp(16px, 4vw, 24px) + var(--sab));
        padding-left: calc(clamp(16px, 4vw, 24px) + var(--sal));
        padding-right: calc(clamp(16px, 4vw, 24px) + var(--sar));
        display: flex;
        justify-content: center;
        align-items: flex-start;
      }
      body::before {
        content: '';
        position: fixed;
        width: 220px;
        height: 220px;
        top: -56px;
        right: -40px;
        border-radius: 999px;
        background: ${c.bodyBlobTop};
        filter: blur(24px);
        z-index: -1;
      }
      body::after {
        content: '';
        position: fixed;
        width: 180px;
        height: 180px;
        left: -32px;
        bottom: 12%;
        border-radius: 999px;
        background: ${c.bodyBlobBottom};
        filter: blur(24px);
        z-index: -1;
      }

      .container {
        width: 100%;
        max-width: 520px;
        display: flex;
        flex-direction: column;
        gap: clamp(14px, 3vw, 18px);
      }

      .card {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: clamp(24px, 5vw, 30px);
        padding: clamp(18px, 4vw, 28px);
        box-shadow: var(--shadow);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }
      @media (hover: hover) {
        .card:hover { transform: translateY(-2px); box-shadow: 0 28px 70px rgba(15, 23, 42, 0.16); }
      }
      .card:active { transform: scale(0.98); }

      .header {
        text-align: left;
        padding: clamp(22px, 5vw, 34px);
        background:
          linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(255, 255, 255, 0.78)),
          linear-gradient(135deg, ${c.headerBgStart}, ${c.headerBgEnd});
        position: relative;
        overflow: hidden;
      }
      .header::after {
        content: '';
        position: absolute;
        width: 180px;
        height: 180px;
        right: -44px;
        bottom: -72px;
        border-radius: 999px;
        background: radial-gradient(circle, ${c.headerGlow}, transparent 70%);
      }
      .hero-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
      }
      .icon-wrap {
        width: clamp(62px, 16vw, 82px);
        height: clamp(62px, 16vw, 82px);
        background: linear-gradient(135deg, var(--accent-dark) 0%, var(--accent) 100%);
        border-radius: clamp(20px, 5vw, 26px);
        display: flex; align-items: center; justify-content: center;
        margin: 0 0 clamp(18px, 3vw, 24px);
        box-shadow: 0 16px 36px ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.28)' : 'rgba(29, 78, 216, 0.28)'};
      }
      .icon-wrap span { font-size: clamp(30px, 8vw, 42px); }
      .header h1 {
        font-size: clamp(28px, 7vw, 40px);
        font-weight: 700;
        color: var(--text);
        margin-bottom: 8px;
        letter-spacing: -0.04em;
        line-height: 1.06;
      }
      .header p {
        font-size: clamp(14px, 3.5vw, 16px);
        color: var(--muted);
        font-weight: 500;
        line-height: 1.6;
      }
      .hero-note {
        margin-top: 16px;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.76);
        border: 1px solid rgba(148, 163, 184, 0.14);
        color: var(--muted);
        font-size: 13px;
        font-weight: 600;
      }
      .section-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 0 18px 10px;
      }
      .section-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--text);
      }
      .section-copy {
        font-size: 13px;
        color: var(--muted);
      }

      .input-card {
        padding: 0;
        overflow: hidden;
        background: var(--panel-strong);
      }
      .input-card textarea {
        width: 100%;
        min-height: clamp(112px, 24vw, 144px);
        border: none;
        padding: clamp(18px, 4vw, 24px) clamp(18px, 4vw, 24px) 12px;
        font-size: clamp(15px, 4vw, 17px);
        font-family: inherit;
        resize: none;
        outline: none;
        color: var(--text);
        background: transparent;
        line-height: 1.7;
      }
      .input-card textarea::placeholder { color: #94a3b8; }
      .tags {
        display: flex;
        gap: clamp(8px, 2vw, 10px);
        padding: 0 clamp(14px, 3vw, 18px) clamp(16px, 3vw, 18px);
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .tags::-webkit-scrollbar { display: none; }
      .tag {
        background: ${c.tagBg};
        color: ${c.tagText};
        padding: clamp(9px, 2vw, 12px) clamp(12px, 3vw, 16px);
        border-radius: 999px;
        font-size: clamp(13px, 3.5vw, 14px);
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        transition: all 0.2s;
        border: 1px solid ${c.tagBorder};
        min-height: 42px;
        display: flex;
        align-items: center;
      }
      .tag:active { transform: scale(0.98); }

      .loc-card {
        display: flex;
        align-items: center;
        gap: clamp(10px, 3vw, 16px);
        padding: clamp(14px, 3.5vw, 22px) clamp(16px, 4vw, 24px);
        cursor: pointer;
        min-height: 64px;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.88), rgba(248, 250, 252, 0.96));
      }
      .loc-icon {
        width: clamp(44px, 11vw, 56px);
        height: clamp(44px, 11vw, 56px);
        border-radius: clamp(14px, 3.5vw, 18px);
        display: flex; align-items: center; justify-content: center;
        font-size: clamp(22px, 5.5vw, 28px);
        transition: all 0.3s;
        flex-shrink: 0;
      }
      .loc-icon.loading { background: #fff7ed; color: var(--warn); }
      .loc-icon.success { background: ${profile.key === 'her' ? '#fdf2f8' : '#ecfdf5'}; color: var(--success); }
      .loc-icon.error { background: #fef2f2; color: var(--danger); }
      .loc-content { flex: 1; min-width: 0; }
      .loc-title {
        font-size: clamp(15px, 4vw, 18px);
        font-weight: 600;
        color: var(--text);
      }
      .loc-status {
        font-size: clamp(12px, 3.2vw, 14px);
        color: var(--muted);
        margin-top: 3px;
        line-height: 1.5;
      }
      .loc-status.success { color: var(--success); }
      .loc-status.error { color: var(--danger); }

      .btn-main {
        background: linear-gradient(135deg, var(--accent-dark) 0%, var(--accent) 100%);
        color: white;
        border: none;
        padding: clamp(18px, 4vw, 22px);
        border-radius: clamp(18px, 4vw, 24px);
        font-size: clamp(16px, 4.2vw, 18px);
        font-weight: 700;
        cursor: pointer;
        display: flex; align-items: center; justify-content: center; gap: 10px;
        box-shadow: 0 20px 34px ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.24)' : 'rgba(29, 78, 216, 0.25)'};
        transition: all 0.2s;
        min-height: 60px;
      }
      .btn-main:active { transform: translateY(1px) scale(0.99); }
      .btn-main:disabled {
        background: linear-gradient(135deg, #94a3b8 0%, #64748b 100%);
        box-shadow: none;
        cursor: not-allowed;
      }

      .toast {
        position: fixed;
        top: calc(20px + var(--sat));
        left: 50%;
        transform: translateX(-50%) translateY(-100px);
        background: rgba(15, 23, 42, 0.92);
        padding: clamp(12px, 3vw, 16px) clamp(20px, 5vw, 32px);
        border-radius: 999px;
        font-size: clamp(13px, 3.5vw, 15px);
        font-weight: 600;
        color: white;
        box-shadow: 0 18px 34px rgba(15, 23, 42, 0.22);
        opacity: 0;
        transition: all 0.28s ease;
        z-index: 100;
        max-width: calc(100vw - 40px);
      }
      .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

      #successView { display: none; }
      .success-card {
        text-align: left;
        background:
          linear-gradient(135deg, rgba(255, 255, 255, 0.94), rgba(255, 255, 255, 0.82)),
          linear-gradient(135deg, ${profile.key === 'her' ? '#ffe4ef, #fff1f7' : '#dcfce7, #ecfdf5'});
        border: 1px solid ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.18)' : 'rgba(5, 150, 105, 0.18)'};
      }
      .success-icon {
        width: 58px;
        height: 58px;
        border-radius: 20px;
        display: grid;
        place-items: center;
        background: linear-gradient(135deg, ${profile.key === 'her' ? '#db2777, #f472b6' : '#059669, #10b981'});
        color: white;
        font-size: clamp(28px, 8vw, 32px);
        margin-bottom: clamp(12px, 3vw, 20px);
        box-shadow: 0 16px 30px ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.24)' : 'rgba(5, 150, 105, 0.26)'};
      }
      .success-card h2 {
        color: var(--text);
        margin-bottom: 8px;
        font-size: clamp(24px, 6vw, 30px);
        letter-spacing: -0.04em;
      }
      .success-card p {
        color: var(--muted);
        font-size: clamp(14px, 3.5vw, 16px);
        line-height: 1.6;
      }
      .success-meta {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 16px;
      }
      .success-pill {
        padding: 10px 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.72);
        border: 1px solid ${profile.key === 'her' ? 'rgba(244, 114, 182, 0.18)' : 'rgba(5, 150, 105, 0.14)'};
        color: ${profile.key === 'her' ? '#9d174d' : '#065f46'};
        font-size: 13px;
        font-weight: 700;
      }

      .owner-card {
        background: rgba(255, 255, 255, 0.94);
        border: 1px solid var(--line);
        text-align: left;
      }
      .owner-card.hidden { display: none; }
      .owner-card h3 {
        color: var(--text);
        margin-bottom: 8px;
        font-size: clamp(19px, 4.5vw, 24px);
        letter-spacing: -0.03em;
      }
      .owner-card p {
        color: var(--muted);
        margin-bottom: 16px;
        font-size: clamp(14px, 3.5vw, 16px);
        line-height: 1.6;
      }
      .owner-card .map-links {
        display: flex;
        gap: clamp(8px, 2vw, 14px);
        flex-wrap: wrap;
      }
      .owner-card .map-btn {
        flex: 1;
        min-width: 120px;
        padding: clamp(12px, 3vw, 16px);
        border-radius: clamp(12px, 3vw, 16px);
        text-decoration: none;
        font-weight: 600;
        font-size: clamp(13px, 3.5vw, 15px);
        text-align: center;
        min-height: 48px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .map-btn.amap { background: ${c.mapPrimary}; color: white; }
      .map-btn.apple { background: ${c.mapSecondary}; color: white; }

      .action-card {
        display: flex;
        flex-direction: column;
        gap: clamp(10px, 2.5vw, 14px);
        background: var(--panel-strong);
      }
      .action-hint {
        text-align: left;
        font-size: clamp(13px, 3.5vw, 15px);
        color: var(--muted);
        margin-bottom: 4px;
        line-height: 1.6;
      }
      .action-hint strong {
        display: block;
        color: var(--text);
        font-size: 16px;
        margin-bottom: 6px;
        letter-spacing: -0.02em;
      }
      .btn-retry, .btn-phone {
        color: white;
        border: none;
        padding: clamp(14px, 3.5vw, 18px);
        border-radius: clamp(14px, 3.5vw, 18px);
        font-size: clamp(15px, 4vw, 17px);
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: all 0.2s;
        min-height: 52px;
        text-decoration: none;
      }
      .btn-retry {
        background: ${c.retryBg};
        color: ${c.retryText};
        box-shadow: none;
      }
      .btn-retry:active { transform: scale(0.98); }
      .btn-retry:disabled {
        background: linear-gradient(135deg, #9ca3af 0%, #6b7280 100%);
        box-shadow: none;
        cursor: not-allowed;
      }
      .btn-phone {
        background: ${c.phoneBg};
        box-shadow: 0 18px 30px ${c.phoneShadow};
      }
      .btn-phone:active { transform: scale(0.98); }

      @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
      .loading-text { animation: pulse 1.5s ease-in-out infinite; }
      .loading-text.is-alert {
        animation: none;
        color: var(--danger);
        font-weight: 700;
      }

      /* 弹窗样式 */
      .modal-overlay {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.46);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 200;
        padding: 20px;
        opacity: 0;
        visibility: hidden;
        transition: all 0.28s ease;
      }
      .modal-overlay.show {
        opacity: 1;
        visibility: visible;
      }
      .modal-box {
        background: rgba(255, 255, 255, 0.96);
        border-radius: 28px;
        padding: clamp(24px, 6vw, 32px);
        max-width: 340px;
        width: 100%;
        text-align: center;
        box-shadow: var(--shadow);
        transform: translateY(12px) scale(0.96);
        transition: transform 0.28s ease;
      }
      .modal-overlay.show .modal-box {
        transform: translateY(0) scale(1);
      }
      .modal-icon {
        width: 64px;
        height: 64px;
        border-radius: 22px;
        display: grid;
        place-items: center;
        margin: 0 auto 16px;
        background: ${c.modalIconBg};
        color: var(--accent);
        font-size: 30px;
        margin-bottom: 16px;
      }
      .modal-title {
        font-size: 20px;
        font-weight: 700;
        color: var(--text);
        margin-bottom: 8px;
        letter-spacing: -0.03em;
      }
      .modal-desc {
        font-size: 14px;
        color: var(--muted);
        margin-bottom: 24px;
        line-height: 1.65;
      }
      .modal-buttons {
        display: flex;
        gap: 12px;
      }
      .modal-btn {
        flex: 1;
        padding: 14px 16px;
        border-radius: 12px;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
        border: none;
        transition: all 0.2s;
      }
      .modal-btn:active { transform: scale(0.96); }
      .modal-btn-primary {
        background: linear-gradient(135deg, var(--accent-dark) 0%, var(--accent) 100%);
        color: white;
      }
      .modal-btn-secondary {
        background: #f1f5f9;
        color: #64748b;
      }

      /* iPad / 平板适配 */
      @media (min-width: 768px) {
        body {
          align-items: center;
        }
      }

      @media (min-width: 1024px) {
        .card {
          padding: 32px;
        }
      }

      /* 横屏适配 */
      @media (orientation: landscape) and (max-height: 500px) {
        body {
          align-items: flex-start;
          padding-top: calc(12px + var(--sat));
        }
        .header {
          padding: 18px;
        }
        .icon-wrap {
          width: 60px;
          height: 60px;
          margin-bottom: 12px;
        }
        .icon-wrap span { font-size: 32px; }
        .input-card textarea {
          min-height: 84px;
        }
        .success-icon {
          width: 48px;
          height: 48px;
          font-size: 24px;
          margin-bottom: 10px;
        }
      }

      /* 小屏手机适配 */
      @media (max-width: 350px) {
        .container {
          gap: 10px;
        }
        .card {
          padding: 14px;
          border-radius: 18px;
        }
        .hero-top {
          flex-direction: column;
          align-items: flex-start;
        }
      .tags {
          gap: 6px;
        }
        .tag {
          padding: 8px 10px;
          font-size: 12px;
        }
      }
    </style>
  </head>
  <body>
    <div id="toast" class="toast"></div>

    <!-- 页面加载时的位置提示弹窗 -->
    <div id="locationTipModal" class="modal-overlay">
      <div class="modal-box">
        <div class="modal-icon">📍</div>
        <div class="modal-title">共享位置会更高效</div>
        <div class="modal-desc">如果允许定位，车主会更快确认你在现场等待；如果不分享，系统会延迟 30 秒后再发出通知。</div>
        <div class="modal-buttons">
          <button class="modal-btn modal-btn-primary" onclick="hideModal('locationTipModal');requestLocation()">继续</button>
        </div>
      </div>
    </div>

    <div class="container" id="mainView">
      <div class="card header">
        <div class="hero-top">
          <div>
            <h1>呼叫车主挪车</h1>
            <p>${copy.mainLead}</p>
          </div>
          <div class="icon-wrap"><span>🚗</span></div>
        </div>
        <div class="hero-note">${copy.heroNote}</div>
      </div>

      <div class="card input-card">
        <div class="section-bar">
          <div class="section-title">给车主留一句话</div>
          <div class="section-copy">可选，但建议写清楚</div>
        </div>
        <textarea id="msgInput" placeholder="例如：您好，您的车暂时挡住通道了，麻烦挪一下，谢谢。"></textarea>
        <div class="tags">
          <div class="tag" onclick="addTag('您好，您的车挡住我了，麻烦挪一下。')">挡住通道</div>
          <div class="tag" onclick="addTag('我就在车旁，麻烦尽快处理，谢谢。')">我在现场</div>
          <div class="tag" onclick="addTag('电话暂时联系不上，看到后请尽快挪车。')">联系不上</div>
          <div class="tag" onclick="addTag('只是临时停一下的话，也麻烦帮忙挪开。')">临停提醒</div>
        </div>
      </div>

      <div class="card loc-card">
        <div id="locIcon" class="loc-icon loading">📍</div>
        <div class="loc-content">
          <div class="loc-title">我的位置</div>
          <div id="locStatus" class="loc-status">等待获取定位，用于帮助车主快速确认你的位置。</div>
        </div>
      </div>

      <button id="notifyBtn" class="card btn-main" onclick="sendNotify()">
        <span>发送通知</span>
        <span>→</span>
      </button>
    </div>

    <div class="container" id="successView">
      <div class="card success-card">
        <span class="success-icon">✓</span>
        <h2>通知已发出</h2>
        <p id="waitingText" class="loading-text">正在等待车主确认，请保持页面开启。</p>
        <div class="success-meta">
          <span class="success-pill">${copy.successPillPrimary}</span>
          <span class="success-pill">${copy.successPillSecondary}</span>
        </div>
      </div>

      <div id="ownerFeedback" class="card owner-card hidden">
        <h3>车主已确认，正在赶来</h3>
        <p>如果车主共享了位置，你可以直接打开地图查看对方的大致方向。</p>
        <div id="ownerMapLinks" class="map-links" style="display:none">
          <a id="ownerAmapLink" href="#" class="map-btn amap">高德地图</a>
          <a id="ownerAppleLink" href="#" class="map-btn apple">Apple Maps</a>
        </div>
      </div>

      <div id="actionCard" class="card action-card">
        <p id="actionHint" class="action-hint"><strong>等待车主确认</strong>1 分钟内先观察是否已查看，避免连续提醒。</p>
        <button id="retryBtn" class="btn-retry" onclick="retryNotify()">
          <span>再次通知车主</span>
        </button>
        <a id="phoneBtn" href="tel:${phone}" class="btn-phone" style="display:none">
          <span>直接拨打电话</span>
        </a>
      </div>
    </div>

    <script>
      let userLocation = null;
      let checkTimer = null;
      let uiTimer = null;
      let notificationStartedAt = null;
      let lastReminderAt = null;
      const activeProfile = '${profile.key}';
      const FOLLOW_UP = {
        noResponseMs: 60 * 1000,
        retryEnableMs: 3 * 60 * 1000,
        callEnableMs: 5 * 60 * 1000,
        retryCooldownMs: 60 * 1000
      };

      // 页面加载时显示提示弹窗
      window.onload = () => {
        showModal('locationTipModal');
      };

      function showModal(id) {
        document.getElementById(id).classList.add('show');
      }

      function hideModal(id) {
        document.getElementById(id).classList.remove('show');
      }

      // 用户点击"我知道了"后请求位置
      function requestLocation() {
        const icon = document.getElementById('locIcon');
        const txt = document.getElementById('locStatus');

        icon.className = 'loc-icon loading';
        txt.className = 'loc-status';
        txt.innerText = '正在获取定位，请稍候...';

        if ('geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              icon.className = 'loc-icon success';
              txt.className = 'loc-status success';
              txt.innerText = '已获取位置，发送通知时会一并附带。';
            },
            () => {
              icon.className = 'loc-icon error';
              txt.className = 'loc-status error';
              txt.innerText = '未获取到位置，仍可发送通知，但会延迟 30 秒。';
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
          );
        } else {
          icon.className = 'loc-icon error';
          txt.className = 'loc-status error';
          txt.innerText = '当前浏览器不支持定位，可直接发送通知。';
        }
      }

      function addTag(text) {
        document.getElementById('msgInput').value = text;
      }

      // 发送通知
      async function sendNotify() {
        const btn = document.getElementById('notifyBtn');
        const msg = document.getElementById('msgInput').value;
        const delayed = !userLocation;

        btn.disabled = true;
        btn.innerHTML = '<span>发送中</span><span>···</span>';

        try {
          const res = await fetch('/api/notify?profile=' + encodeURIComponent(activeProfile), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg, location: userLocation, delayed: delayed })
          });

          if (res.ok) {
            showToast(delayed ? '未共享位置，通知将在 30 秒后发出' : '通知发送成功');
            document.getElementById('mainView').style.display = 'none';
            document.getElementById('successView').style.display = 'flex';
            notificationStartedAt = Date.now();
            lastReminderAt = notificationStartedAt;
            startFollowUpTimeline();
            startPolling();
          } else {
            throw new Error('API Error');
          }
        } catch (e) {
          showToast('发送失败，请稍后重试');
          btn.disabled = false;
          btn.innerHTML = '<span>发送通知</span><span>→</span>';
        }
      }

      function startPolling() {
        let count = 0;
        checkTimer = setInterval(async () => {
          count++;
          if (count > 120) { clearInterval(checkTimer); return; }
          try {
            const res = await fetch('/api/check-status?profile=' + encodeURIComponent(activeProfile));
            const data = await res.json();
            syncTimelineState(data);
            if (data.status === 'confirmed') {
              const fb = document.getElementById('ownerFeedback');
              fb.classList.remove('hidden');
              document.getElementById('actionCard').style.display = 'none';

              if (data.ownerLocation && data.ownerLocation.amapUrl) {
                document.getElementById('ownerMapLinks').style.display = 'flex';
                document.getElementById('ownerAmapLink').href = data.ownerLocation.amapUrl;
                document.getElementById('ownerAppleLink').href = data.ownerLocation.appleUrl;
              }

              clearInterval(checkTimer);
              if (uiTimer) clearInterval(uiTimer);
              if(navigator.vibrate) navigator.vibrate([200, 100, 200]);
            }
          } catch(e) {}
        }, 3000);
      }

      function syncTimelineState(data) {
        if (data.notifiedAt) {
          notificationStartedAt = data.notifiedAt;
        }
        if (data.lastReminderAt) {
          lastReminderAt = data.lastReminderAt;
        }
        updateFollowUpUI();
      }

      function startFollowUpTimeline() {
        updateFollowUpUI();
        if (uiTimer) clearInterval(uiTimer);
        uiTimer = setInterval(updateFollowUpUI, 1000);
      }

      function formatRemaining(ms) {
        const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return minutes + ':' + String(seconds).padStart(2, '0');
      }

      function updateFollowUpUI() {
        if (!notificationStartedAt) return;

        const waitingText = document.getElementById('waitingText');
        const actionHint = document.getElementById('actionHint');
        const retryBtn = document.getElementById('retryBtn');
        const phoneBtn = document.getElementById('phoneBtn');
        const now = Date.now();
        const elapsed = now - notificationStartedAt;
        const retryElapsed = lastReminderAt ? now - lastReminderAt : elapsed;
        const retryReady = elapsed >= FOLLOW_UP.retryEnableMs && retryElapsed >= FOLLOW_UP.retryCooldownMs;
        const retryCountdown = Math.max(
          FOLLOW_UP.retryEnableMs - elapsed,
          FOLLOW_UP.retryCooldownMs - retryElapsed,
          0
        );

        waitingText.classList.remove('is-alert');
        phoneBtn.style.display = 'none';

        if (elapsed >= FOLLOW_UP.callEnableMs) {
          waitingText.innerText = '5 分钟未确认，建议直接电话联系。';
          waitingText.classList.add('is-alert');
          actionHint.innerHTML = '<strong>建议直接电话联系</strong>已经等待较久，如仍无回应，电话通常更直接。';
          phoneBtn.style.display = 'flex';
        } else if (elapsed >= FOLLOW_UP.retryEnableMs) {
          waitingText.innerText = '3 分钟未确认，可以再次提醒车主。';
          actionHint.innerHTML = '<strong>可以再次提醒</strong>如果仍未回应，可以补发一次提醒。';
        } else if (elapsed >= FOLLOW_UP.noResponseMs) {
          waitingText.innerText = '1 分钟未确认，暂未回应。';
          actionHint.innerHTML = '<strong>暂未回应</strong>先稍等一下，3 分钟后可再次提醒。';
        } else {
          waitingText.innerText = '正在等待车主确认，请保持页面开启。';
          actionHint.innerHTML = '<strong>等待车主确认</strong>1 分钟内先观察是否已查看，避免连续提醒。';
        }

        retryBtn.disabled = !retryReady;
        retryBtn.innerText = retryReady
          ? '再次通知车主'
          : '再次通知车主（' + formatRemaining(retryCountdown) + '）';
      }

      function showToast(text) {
        const t = document.getElementById('toast');
        t.innerText = text;
        t.classList.add('show');
        setTimeout(() => t.classList.remove('show'), 2600);
      }

      async function retryNotify() {
        const btn = document.getElementById('retryBtn');
        if (!notificationStartedAt) return;

        const now = Date.now();
        const elapsed = now - notificationStartedAt;
        const retryElapsed = lastReminderAt ? now - lastReminderAt : elapsed;
        if (elapsed < FOLLOW_UP.retryEnableMs || retryElapsed < FOLLOW_UP.retryCooldownMs) {
          updateFollowUpUI();
          showToast('请稍后再试，当前还在提醒冷却中');
          return;
        }

        btn.disabled = true;
        btn.innerText = '发送中...';

        try {
          const res = await fetch('/api/notify?profile=' + encodeURIComponent(activeProfile), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: '再次通知：请尽快挪车', location: userLocation, isRetry: true })
          });

          if (res.ok) {
            showToast('再次提醒已发送');
            lastReminderAt = Date.now();
            document.getElementById('waitingText').innerText = '已再次提醒车主，正在等待对方回应。';
            updateFollowUpUI();
          } else {
            throw new Error('API Error');
          }
        } catch (e) {
          showToast('发送失败，请重试');
        }

        updateFollowUpUI();
      }
    </script>
  </body>
  </html>
  `;
  return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
}

function renderOwnerPage(profile) {
  const c = profile.colors;
  const copy = profile.copy;
  const html = `
  <!DOCTYPE html>
  <html lang="zh-CN">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="${profile.themeColor}">
    <title>确认挪车</title>
    <style>
      :root {
        --sat: env(safe-area-inset-top, 0px);
        --sar: env(safe-area-inset-right, 0px);
        --sab: env(safe-area-inset-bottom, 0px);
        --sal: env(safe-area-inset-left, 0px);
        --text: #0f172a;
        --muted: #64748b;
        --line: rgba(148, 163, 184, 0.18);
        --shadow: 0 24px 60px rgba(15, 23, 42, 0.14);
      }
      * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
      html {
        font-size: 16px;
        -webkit-text-size-adjust: 100%;
      }
      body {
        font-family: "Avenir Next", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
        color: var(--text);
        background:
          radial-gradient(circle at top left, ${c.bodyGlowStart}, transparent 28%),
          radial-gradient(circle at bottom right, ${c.bodyGlowEnd}, transparent 28%),
          linear-gradient(180deg, ${c.bodyBgStart} 0%, ${c.bodyBgMid} 44%, ${c.bodyBgEnd} 100%);
        min-height: 100vh;
        min-height: -webkit-fill-available;
        padding: clamp(16px, 4vw, 24px);
        padding-top: calc(clamp(16px, 4vw, 24px) + var(--sat));
        padding-bottom: calc(clamp(16px, 4vw, 24px) + var(--sab));
        padding-left: calc(clamp(16px, 4vw, 24px) + var(--sal));
        padding-right: calc(clamp(16px, 4vw, 24px) + var(--sar));
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
      }
      .card {
        background: rgba(255,255,255,0.86);
        border: 1px solid var(--line);
        padding: clamp(24px, 6vw, 36px);
        border-radius: clamp(26px, 6vw, 32px);
        text-align: center;
        width: 100%;
        max-width: 440px;
        box-shadow: var(--shadow);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        overflow: hidden;
      }
      .emoji {
        width: 64px;
        height: 64px;
        display: grid;
        place-items: center;
        margin: 0 auto clamp(16px, 4vw, 24px);
        border-radius: 22px;
        background: linear-gradient(135deg, ${c.accentDark}, ${c.accent});
        color: white;
        font-size: clamp(28px, 8vw, 34px);
        margin-bottom: clamp(16px, 4vw, 24px);
        box-shadow: 0 18px 34px ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.22)' : 'rgba(29, 78, 216, 0.22)'};
      }
      h1 {
        font-size: clamp(28px, 7vw, 34px);
        color: var(--text);
        margin-bottom: 8px;
        line-height: 1.08;
        letter-spacing: -0.04em;
      }
      .subtitle {
        color: var(--muted);
        font-size: clamp(14px, 3.5vw, 16px);
        margin-bottom: clamp(20px, 5vw, 28px);
        line-height: 1.65;
      }
      .info-strip {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 20px;
      }
      .info-item {
        padding: 12px 14px;
        border-radius: 18px;
        background: ${c.infoItemBg};
        border: 1px solid rgba(148, 163, 184, 0.14);
        text-align: left;
      }
      .info-item strong {
        display: block;
        margin-bottom: 4px;
        font-size: 14px;
      }
      .info-item span {
        color: var(--muted);
        font-size: 12px;
        line-height: 1.5;
      }

      .map-section {
        background: ${c.ownerMapBg};
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: clamp(14px, 3.5vw, 18px);
        padding: clamp(14px, 3.5vw, 20px);
        margin-bottom: clamp(16px, 4vw, 24px);
        display: none;
      }
      .map-section.show { display: block; }
      .map-section p {
        font-size: clamp(12px, 3.2vw, 14px);
        color: var(--muted);
        margin-bottom: 12px;
        font-weight: 600;
        line-height: 1.6;
      }
      .map-links {
        display: flex;
        gap: clamp(8px, 2vw, 12px);
        flex-wrap: wrap;
      }
      .map-btn {
        flex: 1;
        min-width: 110px;
        padding: clamp(12px, 3vw, 16px);
        border-radius: clamp(10px, 2.5vw, 14px);
        text-decoration: none;
        font-weight: 600;
        font-size: clamp(13px, 3.5vw, 15px);
        text-align: center;
        transition: transform 0.2s;
        min-height: 48px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .map-btn:active { transform: scale(0.96); }
      .map-btn.amap { background: ${c.mapPrimary}; color: white; }
      .map-btn.apple { background: ${c.mapSecondary}; color: white; }

      .loc-status {
        background: #fef3c7;
        border-radius: clamp(10px, 2.5vw, 14px);
        padding: clamp(10px, 2.5vw, 14px) clamp(14px, 3.5vw, 18px);
        margin-bottom: clamp(16px, 4vw, 24px);
        font-size: clamp(13px, 3.5vw, 15px);
        color: #92400e;
        display: none;
      }
      .loc-status.show { display: block; }
      .loc-status.success { background: ${profile.key === 'her' ? '#fdf2f8' : '#d1fae5'}; color: ${profile.key === 'her' ? '#9d174d' : '#065f46'}; }
      .loc-status.error { background: ${profile.key === 'her' ? '#fce7f3' : '#fee2e2'}; color: ${profile.key === 'her' ? '#9d174d' : '#991b1b'}; }

      .btn {
        background: linear-gradient(135deg, ${c.accentDark} 0%, ${c.accent} 100%);
        color: white;
        border: none;
        width: 100%;
        padding: clamp(16px, 4vw, 20px);
        border-radius: clamp(18px, 3.5vw, 20px);
        font-size: clamp(16px, 4.2vw, 18px);
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 18px 30px ${profile.key === 'her' ? 'rgba(219, 39, 119, 0.24)' : 'rgba(29, 78, 216, 0.24)'};
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        transition: all 0.2s;
        min-height: 56px;
      }
      .btn:active { transform: scale(0.98); }
      .btn:disabled {
        background: linear-gradient(135deg, #9ca3af 0%, #6b7280 100%);
        box-shadow: none;
        cursor: not-allowed;
      }

      .done-msg {
        background: ${profile.key === 'her' ? '#fff1f7' : '#ecfdf5'};
        border-radius: clamp(14px, 3.5vw, 18px);
        padding: clamp(16px, 4vw, 24px);
        margin-top: clamp(16px, 4vw, 24px);
        display: none;
      }
      .done-msg.show { display: block; }
      .done-msg p {
        color: ${profile.key === 'her' ? '#9d174d' : '#065f46'};
        font-weight: 600;
        font-size: clamp(15px, 4vw, 17px);
      }

      /* iPad / 平板适配 */
      @media (min-width: 768px) {
        .card {
          padding: 40px;
        }
      }

      /* 横屏适配 */
      @media (orientation: landscape) and (max-height: 500px) {
        body {
          justify-content: flex-start;
          padding-top: calc(12px + var(--sat));
        }
        .card {
          padding: 20px 28px;
        }
        .emoji {
          width: 52px;
          height: 52px;
          font-size: 24px;
          margin-bottom: 12px;
        }
        .subtitle {
          margin-bottom: 16px;
        }
      }

      /* 小屏手机适配 */
      @media (max-width: 350px) {
        .card {
          padding: 20px;
          border-radius: 20px;
        }
        .map-btn {
          min-width: 100px;
          padding: 10px;
        }
        .info-strip {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <div class="card">
      <span class="emoji">🚘</span>
      <h1>收到挪车请求</h1>
      <p class="subtitle">${copy.ownerSubtitle}</p>
      <div class="info-strip">
        <div class="info-item">
          <strong>${copy.ownerInfoPrimaryTitle}</strong>
          <span>${copy.ownerInfoPrimaryBody}</span>
        </div>
        <div class="info-item">
          <strong>${copy.ownerInfoSecondaryTitle}</strong>
          <span>${copy.ownerInfoSecondaryBody}</span>
        </div>
      </div>

      <div id="mapArea" class="map-section">
        <p>如果请求方共享了位置，你可以直接打开地图查看对方大致所在位置。</p>
        <div class="map-links">
          <a id="amapLink" href="#" class="map-btn amap">高德地图</a>
          <a id="appleLink" href="#" class="map-btn apple">Apple Maps</a>
        </div>
      </div>

      <button id="confirmBtn" class="btn" onclick="confirmMove()">我已知晓，正在前往</button>

      <div id="doneMsg" class="done-msg">
        <p>已通知对方你正在赶来。</p>
      </div>
    </div>

    <script>
      let ownerLocation = null;
      const activeProfile = '${profile.key}';

      window.onload = async () => {
        try {
          const res = await fetch('/api/get-location?profile=' + encodeURIComponent(activeProfile));
          if(res.ok) {
            const data = await res.json();
            if(data.amapUrl) {
              document.getElementById('mapArea').classList.add('show');
              document.getElementById('amapLink').href = data.amapUrl;
              document.getElementById('appleLink').href = data.appleUrl;
            }
          }
        } catch(e) {}
      }

      async function confirmMove() {
        const btn = document.getElementById('confirmBtn');
        btn.disabled = true;
        btn.innerText = '正在获取位置...';

        if ('geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            async (pos) => {
              ownerLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              await doConfirm();
            },
            async () => {
              ownerLocation = null;
              await doConfirm();
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
          );
        } else {
          ownerLocation = null;
          await doConfirm();
        }
      }

      async function doConfirm() {
        const btn = document.getElementById('confirmBtn');
        btn.innerText = '确认中...';

        try {
          await fetch('/api/owner-confirm?profile=' + encodeURIComponent(activeProfile), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ location: ownerLocation })
          });

          btn.innerText = '已确认';
          btn.style.background = 'linear-gradient(135deg, #9ca3af 0%, #6b7280 100%)';
          document.getElementById('doneMsg').classList.add('show');
        } catch(e) {
          btn.disabled = false;
          btn.innerText = '我已知晓，正在前往';
        }
      }
    </script>
  </body>
  </html>
  `;
  return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
}
