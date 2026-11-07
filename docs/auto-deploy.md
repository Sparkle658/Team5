# Azure 자동 배포

GitHub `main`의 CI가 성공하면 같은 커밋의 백엔드를 Azure에 배포한다.
맥의 `git pull`과 관계없이 동작한다. 프런트엔드는 기존 Expo 실행 방식을 유지한다.

## 실행 조건

- PR에서는 Python 테스트, 프런트엔드 타입 검사, 비밀키 없는 SSH 포트 연결 검사를 수행한다.
- `main` push 또는 `main`을 선택한 CI의 **Run workflow**에서만 배포한다.
- Python·프런트엔드 검사 중 하나라도 실패하면 배포하지 않는다.
- 동시 배포는 하나만 실행하며 진행 중인 배포를 새 커밋 때문에 취소하지 않는다.
- 배포 대기 중 새 main 커밋이 생기면 이전 커밋의 배포는 건너뛴다.
- 팀원 한 명의 PR 승인 후 squash merge하는 기존 협업 규칙을 유지한다.

## GitHub 설정

저장소 Settings → Secrets and variables → Actions에 등록한다.

| 종류 | 이름 | 값 |
| --- | --- | --- |
| Variable | `AZURE_DEPLOY_HOST` | `team5-api-ahn.japaneast.cloudapp.azure.com` |
| Variable | `AZURE_DEPLOY_USER` | `azureuser` |
| Variable | `AZURE_DEPLOY_KNOWN_HOSTS` | 검증된 서버 호스트 공개키를 포함하는 known_hosts 한 줄 |
| Secret | `AZURE_DEPLOY_SSH_KEY` | 전용 Ed25519 배포 개인키 전체 |

기존 관리자 개인키를 배포에 재사용하지 않는다. 배포 전용 공개키는 서버의
`authorized_keys`에서 `restrict,command="/usr/local/bin/team5-deploy"`로 제한한다.
이 키는 일반 SSH 셸, SFTP, 포트 포워딩을 허용하지 않는다.
호스트 키는 기존에 신뢰한 관리자 SSH 연결로 서버의 공개키를 읽어 등록한다.
Actions에서 `ssh-keyscan` 결과를 즉시 신뢰하거나 호스트 검사를 끄지 않는다.

GitHub 실행 환경에서 Azure 22번 포트에 접근할 수 있어야 한다. PR의
`Azure SSH connectivity` 실패는 배포 성공으로 간주하지 않는다. 기존 NSG가
관리자 IP만 허용한다면 별도의 승인된 접속 경로가 필요하다. 이 설정은
NSG나 방화벽을 자동으로 넓히지 않는다.

## 서버 최초 설치

기존 `/home/azureuser/Team5/.env.server`, `/srv/team5/data`, `/srv/team5/models`와
`team5.service`를 사용한다. 관리자 SSH로 설치 스크립트·수신기와 **공개키**를
서버의 임시 폴더에 전송한 뒤 실행한다.

```bash
sudo bash /임시폴더/install_azure_deploy.sh /임시폴더/deploy-key.pub
```

`deploy_azure.py`가 설치 스크립트와 같은 폴더에 있어야 한다. 설치기는 다음을 만든다.

- root 소유 수신기: `/usr/local/lib/team5/deploy_azure.py`
- root 소유 실행기: `/usr/local/bin/team5-deploy`
- 수신기 설정: `/etc/team5-deploy.json`
- 릴리스 폴더: `/home/azureuser/team5-deploy/releases/`
- 현재 릴리스 링크: `/home/azureuser/team5-deploy/current`
- systemd 설정: `/etc/systemd/system/team5.service.d/50-auto-deploy.conf`

초기 `current`는 기존 `/home/azureuser/Team5`를 가리킨다. 설치만으로 서비스를
중지하지 않는다. 수신기 변경은 검토 후 관리자가 이 설치기로 갱신해야 한다.
배포한 앱 코드가 root 소유 수신기를 자동 덮어쓰지는 않는다.

## 배포와 실패 복구

1. Actions가 검사한 커밋의 `backend`, `analysis`, `configs`, `scripts`, `pyproject.toml`만 묶는다.
2. 서버 수신기가 명령과 압축파일을 검사한다. 데이터·환경파일·심볼릭 링크·상위경로 이동을 거부한다.
3. 새 릴리스 전용 가상환경에 의존성을 설치한다. 기존 서비스는 계속 실행된다.
4. API·작업자 import와 기존 ONNX 모델의 해시·초기화를 확인한다. 모델을 자동 교체하지 않는다.
5. 처리 중인 분석이 끝나기를 최대 5분 기다린다. 끝나지 않으면 기존 서비스를 유지한 채 실패한다.
6. 서비스를 멈추고 SQLite 온라인 백업 API로 배포 직전 DB를 백업한다.
7. `current`를 새 릴리스로 바꾸고 API·작업자를 시작한다.
8. 로컬 `/health` 응답과 실제 API·작업자 자식 프로세스를 연속 확인한다.
9. 실패하면 이전 코드와 가상환경으로 돌아가 다시 시작한다. 작업은 실패로 보고한다.
10. Actions에서 공개 HTTPS `/health`도 확인하고 배포 커밋을 실행 요약에 남긴다.

코드와 환경의 자동 복구이며 **DB를 자동으로 과거 상태로 되돌리지는 않는다**.
DB 변경은 이전 코드와 호환되는 마이그레이션으로 설계해야 한다. 배포 전 백업은
`/home/azureuser/team5-deploy/database-backups/`에 있으며 원본 영상은 이동하지 않는다.
최신 성공 릴리스 세 개와 현재/직전 릴리스를 보존한다. DB 백업은 자동 삭제하지 않는다.
HTTPS 확인만 실패한 경우 Actions는 실패하지만, 로컬에서 건강한 새 서버를 자동 되돌리지 않는다.

## 현재 버전과 오류 확인

관리자 SSH로 서버에서 실행한다.

```bash
readlink -f /home/azureuser/team5-deploy/current
cat /home/azureuser/team5-deploy/current/.release-sha
sudo systemctl status team5 --no-pager
sudo journalctl -u team5 -n 80 --no-pager
```

첫 자동 배포 전에는 `.release-sha`가 없다. 배포 후에는 이전 고정 폴더에 수동
rsync하는 대신 Actions를 사용한다. 현재 활성 코드는 `current` 링크가 가리킨다.
실제 영상 분석 완료 여부는 별도로 검증한다. `/health`가 추론 정확도를 보증하지 않는다.

긴급 코드 복구는 `previous`가 존재하는지 확인한 뒤 서버에서 실행한다.

```bash
TEAM5_PREVIOUS=$(readlink -f /home/azureuser/team5-deploy/previous)
test -n "$TEAM5_PREVIOUS" && test -x "$TEAM5_PREVIOUS/.venv/bin/python"
# 위 확인이 성공한 경우에만 아래를 실행한다.
sudo systemctl stop team5
ln -sfn "$TEAM5_PREVIOUS" /home/azureuser/team5-deploy/current
sudo systemctl start team5
```

자동 배포를 다시 실행하기 전에 Git에서도 문제 커밋을 되돌리거나 수정한다.
