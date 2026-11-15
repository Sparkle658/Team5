"""Birth year/sex for the peer-norm comparison: per member, validated, removed on withdrawal."""
from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.main import create_app

PASSWORD = "correct horse battery staple"


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        yield client


def register(api, email):
    response = api.post("/auth/register", json={"email": email, "nickname": "회원", "password": PASSWORD})
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


def test_profile_is_empty_until_saved_and_stays_per_member(api):
    a, b = register(api, "a@example.com"), register(api, "b@example.com")
    assert api.get("/auth/me/peer-profile", headers=a).json() == {"birth_year": None, "sex": None}
    saved = api.put("/auth/me/peer-profile", json={"birth_year": 1984, "sex": "male"}, headers=a)
    assert saved.status_code == 200, saved.text
    assert saved.json() == {"birth_year": 1984, "sex": "male"}
    assert api.put("/auth/me/peer-profile", json={"birth_year": 1990, "sex": "female"}, headers=a).json()["sex"] == "female"
    assert api.get("/auth/me/peer-profile", headers=a).json() == {"birth_year": 1990, "sex": "female"}
    assert api.get("/auth/me/peer-profile", headers=b).json() == {"birth_year": None, "sex": None}
    # The member response contract itself is unchanged.
    assert set(api.get("/auth/me", headers=a).json()) == {"id", "email", "nickname"}


@pytest.mark.parametrize("body", [
    {"birth_year": 1899, "sex": "male"}, {"birth_year": date.today().year + 1, "sex": "male"},
    {"birth_year": "1984", "sex": "male"}, {"birth_year": 1984, "sex": "other"}, {"birth_year": 1984},
    {"birth_year": 1984, "sex": "male", "extra": 1},
])
def test_invalid_profiles_are_rejected(api, body):
    assert api.put("/auth/me/peer-profile", json=body, headers=register(api, "c@example.com")).status_code == 422


def test_requires_login_and_is_deleted_with_the_account(api):
    assert api.get("/auth/me/peer-profile").status_code == 401
    a = register(api, "d@example.com")
    api.put("/auth/me/peer-profile", json={"birth_year": 1970, "sex": "female"}, headers=a)
    assert api.request("DELETE", "/auth/me", headers=a, json={"current_password": PASSWORD}).status_code == 204
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT count(*) FROM member_peer_profiles").fetchone()[0] == 0
