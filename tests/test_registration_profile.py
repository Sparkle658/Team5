"""Registration saves a complete peer profile atomically while accepting old clients."""
from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend import auth, db
from backend.main import create_app


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        yield client


def registration(**changes):
    return {"email": "profile@example.com", "nickname": "회원", "password": "pass-word",
            "birth_year": 1980, "sex": "female", **changes}


def test_registration_profile_is_ready_on_first_authenticated_read(api):
    response = api.post("/auth/register", json=registration())
    assert response.status_code == 201, response.text
    account = response.json()
    headers = {"Authorization": f"Bearer {account['token']}"}
    assert api.get("/auth/me/peer-profile", headers=headers).json() == {"birth_year": 1980, "sex": "female"}
    # The existing member and session response contract is unchanged.
    assert set(account["user"]) == {"id", "email", "nickname"}
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT COUNT(*) FROM member_peer_profiles WHERE user_id=?", (account["user"]["id"],)).fetchone()[0] == 1
        assert connection.execute("SELECT COUNT(*) FROM auth_sessions WHERE user_id=?", (account["user"]["id"],)).fetchone()[0] == 1


def test_older_registration_without_profile_still_works(api):
    body = registration()
    del body["birth_year"], body["sex"]
    response = api.post("/auth/register", json=body)
    assert response.status_code == 201
    headers = {"Authorization": f"Bearer {response.json()['token']}"}
    assert api.get("/auth/me/peer-profile", headers=headers).json() == {"birth_year": None, "sex": None}
    assert api.put("/auth/me/peer-profile", headers=headers, json={"birth_year": 1990, "sex": "male"}).status_code == 200


@pytest.mark.parametrize("changes,omitted", [
    ({"birth_year": 1899}, None),
    ({"birth_year": date.today().year + 1}, None),
    ({"birth_year": "1980"}, None),
    ({"birth_year": 1980.0}, None),
    ({"birth_year": True}, None),
    ({"sex": "unknown"}, None),
    ({}, "birth_year"),
    ({}, "sex"),
    ({"birth_year": None, "sex": None}, None),
])
def test_invalid_or_partial_profile_never_creates_an_account(api, changes, omitted):
    body = registration(**changes)
    if omitted:
        del body[omitted]
    assert api.post("/auth/register", json=body).status_code == 422
    with db.reader(api.app.state.data_dir) as connection:
        for table in ("users", "member_peer_profiles", "auth_sessions"):
            assert connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0


def test_session_failure_rolls_back_account_participant_and_profile(api, monkeypatch):
    with db.reader(api.app.state.data_dir) as connection:
        participants_before = connection.execute("SELECT COUNT(*) FROM participants").fetchone()[0]

    def fail_session(connection, user):
        assert connection.execute("SELECT sex FROM member_peer_profiles WHERE user_id=?", (user["id"],)).fetchone()[0] == "female"
        raise RuntimeError("session persistence failed")

    monkeypatch.setattr(auth, "issue_session", fail_session)
    with pytest.raises(RuntimeError, match="session persistence failed"):
        api.post("/auth/register", json=registration())
    with db.reader(api.app.state.data_dir) as connection:
        for table in ("users", "member_peer_profiles", "auth_sessions"):
            assert connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        assert connection.execute("SELECT COUNT(*) FROM participants").fetchone()[0] == participants_before


def test_duplicate_registration_cannot_change_existing_profile(api):
    created = api.post("/auth/register", json=registration()).json()
    response = api.post("/auth/register", json=registration(birth_year=2000, sex="male"))
    assert response.status_code == 409
    headers = {"Authorization": f"Bearer {created['token']}"}
    assert api.get("/auth/me/peer-profile", headers=headers).json() == {"birth_year": 1980, "sex": "female"}
