// 요금제 사용량과 모델별 요금
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { DEVIN } = require('./config');

// 요금제 사용량은 Devin IDE 처럼 서버에 물어본다. 로그인할 때 이 PC 에 저장된 본인 키를 쓰며,
// 키는 아래 서버로만 보내고 화면·로그·파일에는 남기지 않는다. 응답에서도 사용량 값만 꺼낸다.
const USAGE_HOST = 'https://server.codeium.com';

async function fetchPlanStatus() {
  const file = path.join(process.env.APPDATA || '', 'devin', 'credentials.toml');
  const text = fs.readFileSync(file, 'utf8');
  const value = (key) => text.match(new RegExp('^\\s*' + key + '\\s*=\\s*"([^"]*)"', 'm'))?.[1];
  const apiKey = value('windsurf_api_key');
  // 다른 서버를 쓰도록 설정돼 있으면 키를 보내지 않는다.
  if (!apiKey || new URL(value('api_server_url') || USAGE_HOST).origin !== USAGE_HOST) return null;
  const res = await fetch(USAGE_HOST + '/exa.seat_management_pb.SeatManagementService/GetUserStatus', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'connect-protocol-version': '1' },
    body: JSON.stringify({ metadata: { apiKey, ideName: 'windsurf', ideVersion: '1.0.0', extensionName: 'windsurf', extensionVersion: '1.0.0', locale: 'en' } }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  return res.ok ? (await res.json()).userStatus?.planStatus : null;
}

let usageCache = { time: 0 };
function readPlanUsage() {
  if (Date.now() - usageCache.time < 30000) return usageCache.result;
  const result = fetchPlanStatus().then((plan) => {
    const quota = (kind) => {
      const remaining = plan?.[kind + 'QuotaRemainingPercent'];
      const resetAt = Number(plan?.[kind + 'QuotaResetAtUnix']) * 1000;
      // 남은 양이 0% 면 응답에서 항목이 빠지므로 0 으로 본다.
      return resetAt > Date.now() ? { used: 100 - (remaining || 0), resetAt } : null;
    };
    return { daily: quota('daily'), weekly: quota('weekly') };
  }).catch(() => ({}));
  usageCache = { time: Date.now(), result };
  return result;
}

// `devin models` 출력에서 모델별 요금 표시(Free 또는 단가)를 뽑는다.
let prices;
function readPrices() {
  prices ||= new Promise((resolve) => {
    execFile(DEVIN, ['models'], { maxBuffer: 4e6 }, (error, out = '') => {
      const map = {};
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s+(\S+)\s.*\[(.+)\]\s*$/);
        if (m) map[m[1]] = m[2].replace(/^[^,\[]*context, /, '');
      }
      if (error) prices = null;
      resolve(map);
    });
  });
  return prices;
}

module.exports = { readPlanUsage, readPrices };
