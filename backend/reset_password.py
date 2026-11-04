"""Explicit local operator recovery; never exposed as an unauthenticated HTTP API."""
from __future__ import annotations

import argparse
from getpass import getpass
from pathlib import Path

from backend import db
from backend.auth import PASSWORD_HASH, revoke_all
from backend.schemas import EmailCredentials, PasswordChange
from backend.settings import DATA_DIR


def reset_password(data_dir: Path, email: str, new_password: str) -> None:
    normalized = str(EmailCredentials(email=email).email).lower()
    validated = PasswordChange(current_password="operator-local-reset", new_password=new_password)
    # This utility requires an already migrated application database.
    if not (data_dir / "app.sqlite3").is_file():
        raise ValueError("기존 앱 데이터베이스를 찾을 수 없습니다.")
    hashed = PASSWORD_HASH.hash(validated.new_password.get_secret_value())
    with db.transaction(data_dir) as connection:
        user = connection.execute("SELECT id FROM users WHERE email=?", (normalized,)).fetchone()
        if user is None:
            raise ValueError("해당 이메일의 회원이 없습니다.")
        connection.execute("UPDATE users SET password_hash=?,updated_at=? WHERE id=?", (hashed, db.now(), user["id"]))
        revoke_all(connection, user["id"])


def main() -> None:
    parser = argparse.ArgumentParser(description="팀 운영자용 로컬 비밀번호 복구: 기존 로그인은 모두 만료됩니다.")
    parser.add_argument("--email", required=True)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    args = parser.parse_args()
    password = getpass("새 비밀번호 (4–128자): ")
    confirmation = getpass("새 비밀번호 확인: ")
    if password != confirmation:
        raise SystemExit("비밀번호가 일치하지 않습니다. 변경하지 않았습니다.")
    try:
        reset_password(args.data_dir.expanduser().resolve(), args.email, password)
    except ValueError:
        # Validation exceptions may carry input values: never print their repr.
        raise SystemExit("회원 이메일과 비밀번호 길이(4–128자)를 확인하세요. 변경하지 않았습니다.") from None
    print("비밀번호를 변경하고 해당 회원의 모든 로그인 세션을 폐기했습니다.")


if __name__ == "__main__":
    main()
