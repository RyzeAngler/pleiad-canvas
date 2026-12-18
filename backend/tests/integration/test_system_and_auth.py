"""Integration tests for system health, security middleware, authentication, and RBAC."""

import allure

from tests.factories import CreateProjectFactory, LoginRequestFactory, SaveTextModelFactory


@allure.feature("System & Auth")
@allure.story("Health, Session & Security Boundaries")
async def test_health_session_capabilities_and_security_headers(api_client):
    health = (await api_client.get("/api/v1/health")).assert_metrics(max_sql=0, max_ms=100)
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["cache-control"] == "no-store"

    session = (await api_client.get("/api/v1/session")).assert_metrics(max_sql=0, max_ms=100)
    assert session.status_code == 200
    assert session.json()["auth_enabled"] is False
    assert session.json()["authenticated"] is True

    caps = (await api_client.get("/api/v1/capabilities")).assert_metrics(max_sql=5, max_ms=150)
    assert caps.status_code == 200
    assert caps.json()["export"] is True

    payload = CreateProjectFactory.build().model_dump(mode="json")

    bad_host = await api_client.get("/api/v1/projects", headers={"host": "evil.example"})
    assert bad_host.status_code == 400

    bad_origin = await api_client.post(
        "/api/v1/projects", json=payload, headers={"origin": "https://evil.example"}
    )
    assert bad_origin.status_code == 403
    assert bad_origin.json()["error"]["code"] == "forbidden_origin"

    bad_csrf = await api_client.post(
        "/api/v1/projects", json=payload, headers={"x-canvas-csrf": "invalid-csrf"}
    )
    assert bad_csrf.status_code == 403
    assert bad_csrf.json()["error"]["code"] == "forbidden_origin"

    oversized_cl = await api_client.post(
        "/api/v1/projects",
        content=b"large",
        headers={"content-length": "30000000", "content-type": "application/json"},
    )
    assert oversized_cl.status_code == 413
    assert oversized_cl.json()["error"]["code"] == "upload_too_large"


@allure.feature("System & Auth")
@allure.story("Authentication, Credits & Guest RBAC")
async def test_auth_login_rbac_rate_limit_and_logout(auth_client):
    unauth_projects = await auth_client.get("/api/v1/projects")
    assert unauth_projects.status_code == 401
    assert unauth_projects.json()["error"]["code"] == "unauthenticated"

    unauth_credits = await auth_client.get("/api/v1/credits")
    assert unauth_credits.status_code == 401

    bad_login = await auth_client.post(
        "/api/v1/auth/login",
        json=LoginRequestFactory.build(username="admin", password="wrong-password").model_dump(mode="json"),
    )
    assert bad_login.status_code == 401
    assert bad_login.json()["error"]["code"] == "invalid_credentials"

    # Admin sign-in
    admin_login = await auth_client.login("admin", "test-admin-password")
    assert admin_login.status_code == 200
    assert admin_login.json()["user"]["role"] == "admin"
    assert admin_login.json()["user"]["permissions"]["can_manage_models"] is True

    admin_credits = (await auth_client.get("/api/v1/credits")).assert_metrics(max_sql=3, max_ms=150)
    assert admin_credits.status_code == 200
    assert admin_credits.json()["unlimited"] is True

    # Logout invalidates session
    logout_resp = await auth_client.logout()
    assert logout_resp.status_code == 200
    assert logout_resp.json() == {"authenticated": False}
    assert (await auth_client.get("/api/v1/projects")).status_code == 401

    # Guest sign-in & RBAC enforcement
    guest_login = await auth_client.login("guest", "test-guest-password")
    assert guest_login.status_code == 200
    assert guest_login.json()["user"]["role"] == "guest"
    assert guest_login.json()["user"]["permissions"]["can_manage_models"] is False

    guest_credits = (await auth_client.get("/api/v1/credits")).assert_metrics(max_sql=3, max_ms=150)
    assert guest_credits.status_code == 200
    assert guest_credits.json()["remaining"] == 30

    # Guest can create a workspace project
    created = await auth_client.post(
        "/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json")
    )
    assert created.status_code == 201

    # Guest can read masked model settings but cannot mutate model settings
    models_read = (await auth_client.get("/api/v1/admin/models")).assert_metrics(max_sql=8, max_ms=200)
    assert models_read.status_code == 200

    draft_payload = SaveTextModelFactory.build().model_dump(mode="json")
    draft_payload["credential_change"]["api_key"] = "sk-test-polyfactory-key-1234"
    forbidden_write = await auth_client.post("/api/v1/admin/models/text/drafts", json=draft_payload)
    assert forbidden_write.status_code == 403
    assert forbidden_write.json()["error"]["code"] == "forbidden_role"

    # Rate limiting after repeated invalid credentials from a distinct client IP
    await auth_client.logout()
    rate_headers = {"x-forwarded-for": "203.0.113.77"}
    for _ in range(15):
        resp = await auth_client.post(
            "/api/v1/auth/login",
            json={"username": "admin", "password": "bad"},
            headers=rate_headers,
        )
        assert resp.status_code == 401
    throttled = await auth_client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "bad"},
        headers=rate_headers,
    )
    assert throttled.status_code == 429
    assert throttled.json()["error"]["code"] == "too_many_attempts"
