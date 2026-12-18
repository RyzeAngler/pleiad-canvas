import http from "k6/http";
import { check } from "k6";

const manifest = JSON.parse(open("./perf_seed_manifest.json"));
const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:8766";
const ADMIN_USERNAME = __ENV.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || "perf-admin-pass";

export const options = {
  stages: [
    { duration: "30s", target: 20 },
    { duration: "1m", target: 50 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<250", "p(99)<500"],
  },
};

export function setup() {
  const sessionResp = http.get(`${BASE_URL}/api/v1/session`);
  const session = sessionResp.json();
  const loginResp = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD }),
    {
      headers: {
        "Content-Type": "application/json",
        "X-Canvas-CSRF": session.csrf_token,
      },
    },
  );
  if (loginResp.status !== 200) {
    throw new Error(`Perf setup login failed: ${loginResp.status} ${loginResp.body}`);
  }
  const cookies = loginResp.cookies.pleiad_canvas_session;
  const cookieHeader = cookies && cookies.length ? `pleiad_canvas_session=${cookies[0].value}` : "";
  return { cookieHeader };
}

function pickRandom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

export default function (data) {
  const headers = data.cookieHeader ? { Cookie: data.cookieHeader } : {};
  const roll = Math.random();

  if (roll < 0.25) {
    const res = http.get(`${BASE_URL}/api/v1/projects?limit=50`, { headers });
    check(res, {
      "list projects 200": (r) => r.status === 200,
      "list projects has items": (r) => r.json("items").length > 0,
    });
    return;
  }

  // 50% of traffic targets the 5% hot projects (hot-key skew)
  const useHot = Math.random() < 0.67;
  const projectId = useHot
    ? pickRandom(manifest.hot_project_ids)
    : pickRandom(manifest.cold_project_ids);

  if (roll < 0.65) {
    const res = http.get(
      `${BASE_URL}/api/v1/projects/${projectId}/messages?after_chat_sequence=0&limit=50`,
      { headers },
    );
    check(res, {
      "messages page 200": (r) => r.status === 200,
    });
  } else {
    const res = http.get(`${BASE_URL}/api/v1/projects/${projectId}/snapshot`, { headers });
    check(res, {
      "snapshot 200": (r) => r.status === 200,
    });
  }
}
